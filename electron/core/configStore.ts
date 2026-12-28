import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { validWorkerPool } from '../../shared/team';
import { DEFAULT_ORCHESTRATOR_INSTRUCTION, DEFAULT_PROMPT_PROFILES } from './prompts';
import { inferReasoningProfile } from './reasoning';
import { decryptSecret, encryptSecret, isSecretEncryptionAvailable } from './secretStore';
import type {
  ApiEndpointConfig,
  ApiProtocol,
  HarnessConfig,
  ModelConfigItem,
  ShortcutActionId,
  ThemeMode
} from './types';

export const DEFAULT_SHORTCUTS: Record<ShortcutActionId, string> = {
  search: 'Ctrl+K',
  newChat: 'Ctrl+N',
  settings: 'Ctrl+,',
  toggleSidebar: 'Ctrl+B',
  toggleTerminal: 'Ctrl+J',
  navBack: 'Alt+ArrowLeft',
  navForward: 'Alt+ArrowRight',
  prevConv: 'Alt+ArrowUp',
  nextConv: 'Alt+ArrowDown'
};

export function getConfigPath(userDataDir: string): string {
  return path.join(userDataDir, 'config-v3.json');
}

export function getLegacyConfigPath(userDataDir: string): string {
  return path.join(userDataDir, 'config.json');
}

export function defaultConfig(): HarnessConfig {
  return {
    theme: 'light',
    glassTint: 'prism',
    layoutDensity: 'engineering',
    sendShortcut: 'enter',
    queueBehavior: 'queue',
    assistantModels: { predictionEnabled: false },
    approvalMode: 'ask',
    workspaceDir: '',
    defaultProjectsDir: path.join(os.homedir(), 'HalfHarnessProjects'),
    defaultScratchDir: path.join(os.homedir(), '.halfharness', 'scratch'),
    onboardingCompleted: false,
    autoCheckUpdates: true,
    hideUnboundProjectBanner: false,
    activePromptProfileId: 'engineering',
    promptProfiles: structuredClone(DEFAULT_PROMPT_PROFILES),
    endpoints: [],
    defaultEndpointId: null,
    defaultModel: '',
    defaultReasoningEffort: 'medium',
    orchestrator: {
      enabled: true,
      plannerEndpointId: null,
      plannerModel: '',
      workerEndpointId: null,
      workerModel: '',
      workerApprovalMode: 'read-only',
      plannerInstruction: DEFAULT_ORCHESTRATOR_INSTRUCTION
    },
    ensemble: {
      busEnabled: true,
      maxAutoRelayHops: 3,
      injectSharedBoard: true
    },
    mcpServers: [],
    preventSleep: false,
    minimizeToTray: false,
    stepDetailLevel: 'concise',
    language: 'system',
    fontFamily: 'misans',
    customFontFamily: '',
    fontSize: 14,
    fontWeight: 400,
    highContrast: false,
    accentColor: '',
    notifications: {
      enabled: true,
      onlyWhenUnfocused: true,
      soundEnabled: false,
      volume: 80
    },
    shortcuts: { ...DEFAULT_SHORTCUTS },
    permissions: {
      allowCommandPrefixes: ['git status', 'git diff', 'git log', 'npm run typecheck', 'tsc --noEmit'],
      denyCommandPatterns: ['rm -rf /', 'Remove-Item -Recurse -Force', 'format c:', 'diskpart', 'del /s /q', 'shutdown /s']
    },
    hooks: {
      enabled: false,
      afterFileEditCommand: '',
      afterTurnCommand: ''
    },
    browser: {
      linkOpenMode: 'builtin',
      downloadDir: path.join(os.homedir(), 'Downloads'),
      allowUrlPatterns: [],
      denyUrlPatterns: ['*bank*', '*paypal*', '*stripe.com/checkout*']
    },
    voice: {
      enabled: true,
      engine: 'auto',
      deviceId: '',
      language: 'auto',
      localModel: 'base',
      cloudEndpointId: '',
      cloudModel: 'whisper-1'
    }
  };
}

export function saveConfig(userDataDir: string, cfg: HarnessConfig): void {
  const file = getConfigPath(userDataDir);
  mkdirSync(path.dirname(file), { recursive: true });
  const toPersist: HarnessConfig = {
    ...cfg,
    endpoints: cfg.endpoints.map((ep) => ({
      ...ep,
      apiKey: ep.apiKey ? encryptSecret(ep.apiKey) : ''
    }))
  };
  writeFileSync(file, JSON.stringify(toPersist, null, 2), 'utf8');
}

export function loadConfig(userDataDir: string): HarnessConfig {
  const file = getConfigPath(userDataDir);
  const base = defaultConfig();

  if (existsSync(file)) {
    try {
      const preGaBackup = `${file}.pre-1.0.0.bak`;
      if (!existsSync(preGaBackup)) {
        try {
          writeFileSync(preGaBackup, readFileSync(file));
        } catch {
          // ignore backup failure
        }
      }
      const parsed = JSON.parse(readFileSync(file, 'utf8')) as Partial<HarnessConfig>;
      const theme: ThemeMode =
        parsed.theme === 'dark' || parsed.theme === 'frosted' || parsed.theme === 'liquid'
          ? parsed.theme
          : 'light';
      const profiles =
        Array.isArray(parsed.promptProfiles) && parsed.promptProfiles.length > 0
          ? parsed.promptProfiles
          : base.promptProfiles;
      const rawEndpoints = Array.isArray(parsed.endpoints) ? parsed.endpoints : [];
      let hadPlaintextSecret = false;
      const endpoints: ApiEndpointConfig[] = rawEndpoints.map((ep) => {
        const rawKey = typeof ep.apiKey === 'string' ? ep.apiKey : '';
        if (rawKey.trim() && !rawKey.startsWith('enc:v1:')) {
          hadPlaintextSecret = true;
        }
        return {
          ...ep,
          apiKey: decryptSecret(rawKey)
        };
      });
      const loaded: HarnessConfig = {
        ...base,
        ...parsed,
        theme,
        defaultProjectsDir: parsed.defaultProjectsDir || base.defaultProjectsDir,
        defaultScratchDir: parsed.defaultScratchDir || base.defaultScratchDir,
        onboardingCompleted:
          typeof parsed.onboardingCompleted === 'boolean'
            ? parsed.onboardingCompleted
            : Boolean(endpoints.length > 0),
        promptProfiles: profiles,
        activePromptProfileId: parsed.activePromptProfileId ?? profiles[0].id,
        endpoints,
        orchestrator: { ...base.orchestrator, ...(parsed.orchestrator ?? {}) },
        ensemble: {
          ...base.ensemble,
          ...parsed.ensemble,
          workerPool: validWorkerPool(parsed.ensemble?.workerPool) ? parsed.ensemble.workerPool : []
        },
        mcpServers: Array.isArray(parsed.mcpServers) ? parsed.mcpServers : [],
        notifications: { ...base.notifications, ...(parsed.notifications ?? {}) },
        shortcuts: { ...base.shortcuts, ...(parsed.shortcuts ?? {}) },
        permissions: { ...base.permissions, ...(parsed.permissions ?? {}) },
        hooks: { ...base.hooks, ...(parsed.hooks ?? {}) },
        browser: { ...base.browser, ...(parsed.browser ?? {}) },
        voice: { ...base.voice!, ...(parsed.voice ?? {}) }
      };
      if (hadPlaintextSecret && isSecretEncryptionAvailable()) {
        saveConfig(userDataDir, loaded);
      }
      return loaded;
    } catch {
      return base;
    }
  }

  // Migrate smoothly from RC2 config.json if present
  const legacyFile = getLegacyConfigPath(userDataDir);
  if (existsSync(legacyFile)) {
    try {
      const old = JSON.parse(readFileSync(legacyFile, 'utf8')) as {
        theme?: ThemeMode;
        layoutDensity?: HarnessConfig['layoutDensity'];
        sendShortcut?: HarnessConfig['sendShortcut'];
        queueBehavior?: HarnessConfig['queueBehavior'];
        approvalMode?: HarnessConfig['approvalMode'];
        workspaceDir?: string;
        endpoints?: Array<{
          id: string;
          name: string;
          kind?: 'openai' | 'anthropic';
          apiKey: string;
          baseUrl: string;
          maxTokens?: number;
          availableModels?: string[];
          enabled?: boolean;
        }>;
        defaultEndpointId?: string | null;
        defaultModel?: string;
        mcpServers?: HarnessConfig['mcpServers'];
        collab?: { busEnabled?: boolean; maxAutoRelayHops?: number };
      };
      const migratedEndpoints: ApiEndpointConfig[] = (old.endpoints ?? []).map((ep) => {
        const protocol: ApiProtocol = ep.kind === 'anthropic' ? 'anthropic' : 'openai-responses';
        const models: ModelConfigItem[] = (ep.availableModels ?? []).map((id) => ({
          id,
          enabled: true,
          reasoningProfile: inferReasoningProfile(id, protocol)
        }));
        return {
          id: ep.id,
          name: ep.name,
          protocol,
          apiKey: ep.apiKey,
          baseUrl: ep.baseUrl,
          maxTokens: ep.maxTokens || 4096,
          models,
          enabled: ep.enabled !== false
        };
      });
      const migrated: HarnessConfig = {
        ...base,
        theme: old.theme ?? 'light',
        layoutDensity: old.layoutDensity ?? 'engineering',
        sendShortcut: old.sendShortcut ?? 'enter',
        queueBehavior: old.queueBehavior ?? 'queue',
        approvalMode: old.approvalMode ?? 'ask',
        workspaceDir: old.workspaceDir ?? '',
        endpoints: migratedEndpoints,
        defaultEndpointId: old.defaultEndpointId ?? migratedEndpoints[0]?.id ?? null,
        defaultModel: old.defaultModel ?? migratedEndpoints[0]?.models[0]?.id ?? '',
        mcpServers: Array.isArray(old.mcpServers) ? old.mcpServers : [],
        ensemble: {
          busEnabled: old.collab?.busEnabled ?? true,
          maxAutoRelayHops: old.collab?.maxAutoRelayHops ?? 3,
          injectSharedBoard: true
        }
      };
      saveConfig(userDataDir, migrated);
      return migrated;
    } catch {
      return base;
    }
  }

  return base;
}
