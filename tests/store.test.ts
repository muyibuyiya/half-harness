import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { WorkspaceStore } from '../electron/core/store';
import type { ConversationRecord } from '../shared/types';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignore cleanup error
    }
  }
});

// 1x1 transparent PNG
const SAMPLE_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

function makeConv(id: string, title: string, withImage = false): ConversationRecord {
  return {
    id,
    projectId: null,
    title,
    createdAt: 1000,
    updatedAt: 2000,
    sharedBoard: '',
    panes: [
      {
        id: 'pane-1',
        handle: 'main',
        title: 'Main',
        endpointId: null,
        protocol: 'openai-responses',
        model: 'gpt-5',
        reasoningEffort: 'medium',
        approvalMode: 'ask',
        promptProfileId: 'engineering',
        role: 'standard',
        messages: [
          {
            id: 'm1',
            role: 'user',
            content: 'Hello',
            createdAt: 1000,
            images: withImage
              ? [{ id: 'img-1', name: 'shot.png', mimeType: 'image/png', dataUrl: SAMPLE_PNG_DATA_URL }]
              : undefined
          }
        ]
      }
    ]
  };
}

describe('WorkspaceStore — Split Storage & Image Blob Deduplication', () => {
  it('stores each conversation in its own file and deduplicates binary image attachments', () => {
    const dir = makeTempDir('hh-store-');
    const legacyPath = path.join(dir, 'sessions-v2.json');
    const store = new WorkspaceStore(legacyPath);

    store.saveConversation(makeConv('conv-a', 'First Chat', true));
    store.saveConversation(makeConv('conv-b', 'Second Chat', true));

    // Separate conversation files exist
    const convDir = path.join(dir, 'conversations');
    expect(existsSync(path.join(convDir, 'conv-a.json'))).toBe(true);
    expect(existsSync(path.join(convDir, 'conv-b.json'))).toBe(true);

    // Same PNG in two conversations is stored only once via SHA-1 deduplication
    const attDir = path.join(dir, 'attachments');
    const attFiles = readdirSync(attDir);
    expect(attFiles.length).toBe(1);

    // Conversation JSON on disk stores attachmentRef, NOT raw base64 dataUrl
    const rawOnDisk = readFileSync(path.join(convDir, 'conv-a.json'), 'utf8');
    expect(rawOnDisk).not.toContain('iVBORw0KGgo');
    expect(rawOnDisk).toContain('attachmentRef');

    // Reloading into a fresh WorkspaceStore hydrates original dataUrl seamlessly
    const reloaded = new WorkspaceStore(legacyPath);
    const data = reloaded.getData();
    expect(data.conversations.length).toBe(2);
    const convA = data.conversations.find((c) => c.id === 'conv-a')!;
    expect(convA.panes[0].messages[0].images?.[0].dataUrl).toBe(SAMPLE_PNG_DATA_URL);

    // Deleting conversation removes its individual JSON file
    reloaded.deleteConversation('conv-a');
    expect(existsSync(path.join(convDir, 'conv-a.json'))).toBe(false);
    expect(existsSync(path.join(convDir, 'conv-b.json'))).toBe(true);
  });

  it('auto-migrates legacy monolithic sessions-v2.json cleanly with backup', () => {
    const dir = makeTempDir('hh-migrate-');
    const legacyPath = path.join(dir, 'sessions-v2.json');
    writeFileSync(
      legacyPath,
      JSON.stringify({
        projects: [],
        conversations: [makeConv('legacy-1', 'Legacy Chat', true)],
        activeProjectId: null,
        activeConversationId: 'legacy-1'
      }),
      'utf8'
    );

    const store = new WorkspaceStore(legacyPath);
    expect(existsSync(`${legacyPath}.migrated.bak`)).toBe(true);
    expect(existsSync(path.join(dir, 'sessions-index.json'))).toBe(true);
    expect(existsSync(path.join(dir, 'conversations', 'legacy-1.json'))).toBe(true);
    expect(store.getData().conversations[0].panes[0].messages[0].images?.[0].dataUrl).toBe(
      SAMPLE_PNG_DATA_URL
    );
  });
});
