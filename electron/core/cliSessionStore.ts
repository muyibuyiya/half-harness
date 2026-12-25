import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

interface CliSessionRecord {
  sessionId: string;
  updatedAt: number;
}

/**
 * Persists native session/thread IDs for local CLI bridges (`claude`, `codex`, `dsh`)
 * keyed by `<conversationId>::<paneId>::<endpointId>` so multi-turn chats resume cleanly
 * across turns and app restarts without losing native CLI context.
 */
export class CliSessionStore {
  private map: Record<string, CliSessionRecord> = {};
  private filePath: string | null = null;

  configure(filePath: string): void {
    this.filePath = filePath;
    if (existsSync(filePath)) {
      try {
        const parsed = JSON.parse(readFileSync(filePath, 'utf8')) as Record<string, CliSessionRecord>;
        if (parsed && typeof parsed === 'object') {
          this.map = parsed;
        }
      } catch {
        this.map = {};
      }
    }
  }

  private key(conversationId: string | null | undefined, paneId: string, endpointId: string): string {
    return `${conversationId || 'default'}::${paneId}::${endpointId}`;
  }

  get(conversationId: string | null | undefined, paneId: string, endpointId: string): string | undefined {
    return this.map[this.key(conversationId, paneId, endpointId)]?.sessionId;
  }

  set(
    conversationId: string | null | undefined,
    paneId: string,
    endpointId: string,
    sessionId: string
  ): void {
    if (!sessionId || !sessionId.trim()) return;
    this.map[this.key(conversationId, paneId, endpointId)] = {
      sessionId: sessionId.trim(),
      updatedAt: Date.now()
    };
    this.save();
  }

  clear(conversationId: string | null | undefined, paneId: string, endpointId?: string): void {
    if (endpointId) {
      delete this.map[this.key(conversationId, paneId, endpointId)];
    } else {
      const prefix = `${conversationId || 'default'}::${paneId}::`;
      for (const k of Object.keys(this.map)) {
        if (k.startsWith(prefix)) delete this.map[k];
      }
    }
    this.save();
  }

  clearConversation(conversationId: string): void {
    const prefix = `${conversationId}::`;
    let changed = false;
    for (const k of Object.keys(this.map)) {
      if (k.startsWith(prefix)) {
        delete this.map[k];
        changed = true;
      }
    }
    if (changed) this.save();
  }

  private save(): void {
    if (!this.filePath) return;
    try {
      mkdirSync(path.dirname(this.filePath), { recursive: true });
      writeFileSync(this.filePath, JSON.stringify(this.map, null, 2), 'utf8');
    } catch {
      // ignore
    }
  }
}

export const cliSessionStore = new CliSessionStore();
