import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildPortableConfigExport,
  buildSanitizedDiagnosticBundle,
  mergeImportedConfig
} from '../electron/core/diagnostics';
import { PluginRuntime, writeProgrammablePluginFiles } from '../electron/core/pluginRuntime';
import { toolRegistry } from '../electron/core/toolRegistry';
import type { HarnessConfig } from '../shared/types';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  toolRegistry.unregisterByPlugin('plg-creator-test');
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
});

describe('Programmable PluginRuntime — Custom Tools & Sandboxed UI Panels', () => {
  it('scaffolds, loads, executes custom JS tools and collects UI panels cleanly', async () => {
    const root = makeTempDir('hh-plg-root-');
    const { dirPath } = writeProgrammablePluginFiles({
      pluginsRootDir: root,
      slug: 'math-helper',
      name: 'Math Helper',
      description: 'Test programmable plugin',
      tool: {
        name: 'custom_add_numbers',
        description: 'Adds a + b',
        risk: 'read',
        inputSchema: {
          type: 'object',
          properties: { a: { type: 'number' }, b: { type: 'number' } }
        },
        code: `module.exports = async function execute(args) { return { output: String(Number(args.a) + Number(args.b)) }; };`
      },
      panel: {
        id: 'calc',
        title: '计算器面板',
        html: '<div>Calculator UI</div>'
      }
    });

    const runtime = new PluginRuntime();
    const panels = runtime.sync([
      { id: 'plg-creator-test', name: 'Math Helper', dirPath, enabled: true }
    ]);

    expect(panels.length).toBe(1);
    expect(panels[0].title).toBe('计算器面板');
    expect(panels[0].html).toContain('Calculator UI');
    expect(toolRegistry.has('custom_add_numbers')).toBe(true);

    const out = await toolRegistry.execute(
      'custom_add_numbers',
      { a: 19, b: 23 },
      { workspaceDir: root, paneHandle: 'test' }
    );
    expect(out.output).toBe('42');

    // Disabling plugin unregisters tools and removes panels cleanly
    const panelsAfterDisable = runtime.sync([
      { id: 'plg-creator-test', name: 'Math Helper', dirPath, enabled: false }
    ]);
    expect(panelsAfterDisable.length).toBe(0);
    expect(toolRegistry.has('custom_add_numbers')).toBe(false);
  });
});

describe('Diagnostics & Portable Config Import/Export', () => {
  const sampleCfg: HarnessConfig = {
    theme: 'frosted',
    layoutDensity: 'engineering',
    sendShortcut: 'enter',
    queueBehavior: 'queue',
    approvalMode: 'ask',
    workspaceDir: '/tmp/ws',
    defaultProjectsDir: '/tmp/proj',
    defaultScratchDir: '/tmp/scratch',
    onboardingCompleted: true,
    activePromptProfileId: 'custom-1',
    promptProfiles: [
      {
        id: 'custom-1',
        name: 'My Profile',
        description: 'Custom',
        includeCorePrinciples: true,
        includeToolGuidelines: true,
        includeWorkspaceRules: true,
        customPrompt: 'Be crisp.'
      }
    ],
    endpoints: [
      {
        id: 'ep-1',
        name: 'OpenAI',
        protocol: 'openai-responses',
        apiKey: 'sk-super-secret-token-123456',
        baseUrl: 'https://api.openai.com/v1',
        maxTokens: 4096,
        models: [],
        enabled: true
      }
    ],
    defaultEndpointId: 'ep-1',
    defaultModel: 'gpt-5',
    defaultReasoningEffort: 'medium',
    orchestrator: {
      enabled: true,
      plannerEndpointId: null,
      plannerModel: '',
      workerEndpointId: null,
      workerModel: '',
      workerApprovalMode: 'read-only',
      plannerInstruction: 'Plan'
    },
    ensemble: { busEnabled: true, maxAutoRelayHops: 3, injectSharedBoard: true },
    mcpServers: [
      {
        id: 'm1',
        name: 'my-mcp',
        transport: 'http',
        url: 'https://mcp.example.com',
        headers: { Authorization: 'Bearer secret-xyz' },
        enabled: true
      }
    ],
    preventSleep: false,
    minimizeToTray: false,
    stepDetailLevel: 'concise',
    language: 'zh-CN',
    fontFamily: 'misans',
    customFontFamily: '',
    fontSize: 14,
    fontWeight: 400,
    highContrast: false,
    accentColor: '#2f75c3',
    notifications: { enabled: true, soundEnabled: false, volume: 80 },
    shortcuts: {
      search: 'Ctrl+K',
      newChat: 'Ctrl+N',
      settings: 'Ctrl+,',
      toggleSidebar: 'Ctrl+B',
      toggleTerminal: 'Ctrl+J',
      navBack: 'Alt+ArrowLeft',
      navForward: 'Alt+ArrowRight',
      prevConv: 'Alt+ArrowUp',
      nextConv: 'Alt+ArrowDown'
    },
    permissions: { allowCommandPrefixes: ['git status'], denyCommandPatterns: ['rm -rf /'] },
    hooks: { enabled: false, afterFileEditCommand: '', afterTurnCommand: '' },
    browser: { linkOpenMode: 'builtin', downloadDir: '', allowUrlPatterns: [], denyUrlPatterns: [] }
  };

  it('redacts all API keys and secret headers in diagnostic bundle', () => {
    const diag = buildSanitizedDiagnosticBundle({
      appVersion: '0.3.0',
      config: sampleCfg,
      plugins: [],
      mcpStatus: []
    });
    const serialized = JSON.stringify(diag);
    expect(serialized).not.toContain('sk-super-secret-token-123456');
    expect(serialized).not.toContain('Bearer secret-xyz');
    expect(serialized).toContain('[REDACTED]');
  });

  it('exports portable config without secrets and merges cleanly on import', () => {
    const exported = buildPortableConfigExport(sampleCfg);
    const serialized = JSON.stringify(exported);
    expect(serialized).not.toContain('sk-super-secret-token-123456');
    expect(serialized).not.toContain('Bearer secret-xyz');

    const baseTarget: HarnessConfig = {
      ...sampleCfg,
      theme: 'light',
      promptProfiles: [],
      mcpServers: []
    };
    const merged = mergeImportedConfig(baseTarget, exported);
    expect(merged.ok).toBe(true);
    expect(merged.config?.theme).toBe('frosted');
    expect(merged.config?.promptProfiles.length).toBe(1);
    expect(merged.config?.endpoints[0].apiKey).toBe('sk-super-secret-token-123456');
  });
});
