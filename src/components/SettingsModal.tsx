import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRightLeft,
  BarChart3,
  Bell,
  BookOpen,
  Briefcase,
  Check,
  Code2,
  Copy,
  Crown,
  Database,
  Download,
  Edit3,
  Folder,
  Globe,
  Keyboard,
  Palette,
  Plug,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Volume2,
  X
} from 'lucide-react';
import type {
  ApiEndpointConfig,
  ApprovalMode,
  BrowserSiteCookieSummary,
  HarnessConfig,
  LanguageMode,
  LinkOpenMode,
  McpServerConfig,
  ProjectRecord,
  PromptProfile,
  SkillsSnapshot,
  StepDetailLevel,
  ThemeMode
} from '../types';
import { APP_VERSION } from '../../shared/version';
import { RuntimeSettings } from './RuntimeControls';
import {WorkerPool} from './TeamDialog';
import {SuggestionSettings} from './EnsembleSuggestion';
import { useI18n } from '../i18n';
import { protocolShortLabel } from '../utils/reasoning';
import { playNotificationChime } from '../utils/sound';
import { FontSettingsCard } from './FontSettingsCard';
import { PopoverMenu, type PopoverOption } from './PopoverMenu';
import { ProjectDetailTab } from './ProjectDetailTab';
import { ProviderEditorModal } from './ProviderEditorModal';
import { ShortcutsTab } from './ShortcutsTab';
import { SkillsTab } from './SkillsTab';
import { UpdateCard } from './UpdateCard';
import { UsageTab } from './UsageTab';

export type SettingsTab =
  | 'general'
  | 'appearance'
  | 'shortcuts'
  | 'notifications'
  | 'models'
  | 'usage'
  | 'prompts'
  | 'skills'
  | 'orchestrator'
  | 'ensemble'
  | 'permissions'
  | 'browser'
  | 'mcp'
  | `project:${string}`;

const ACCENT_PRESETS: Array<{ label: string; value: string }> = [
  { label: '主题默认', value: '' },
  { label: '经典钴蓝', value: '#2f75c3' },
  { label: '极光靛蓝', value: '#4f46e5' },
  { label: '翡翠青绿', value: '#0d9488' },
  { label: '琥珀暖橙', value: '#d97706' },
  { label: '绯红莓果', value: '#e11d48' }
];

const ToggleSwitch: React.FC<{ checked: boolean; onChange: (val: boolean) => void }> = ({
  checked,
  onChange
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    onClick={() => onChange(!checked)}
    className="relative inline-flex h-[22px] w-[40px] shrink-0 cursor-pointer items-center rounded-full transition-colors duration-200"
    style={{
      backgroundColor: checked ? 'var(--hh-accent)' : 'var(--hh-border-strong)'
    }}
  >
    <span
      className="inline-block h-[18px] w-[18px] transform rounded-full bg-white shadow-sm transition-transform duration-200"
      style={{ transform: checked ? 'translateX(20px)' : 'translateX(2px)' }}
    />
  </button>
);

const SegmentedPill: React.FC<{
  value: string;
  options: Array<{ value: string; label: string }>;
  onChange: (value: string) => void;
}> = ({ value, options, onChange }) => (
  <div
    className="inline-flex rounded-full p-0.5 text-[12px]"
    style={{ backgroundColor: 'var(--hh-well)', border: '1px solid var(--hh-border)' }}
  >
    {options.map((opt) => {
      const active = opt.value === value;
      return (
        <button
          key={opt.value}
          type="button"
          onClick={() => onChange(opt.value)}
          className="rounded-full px-3 py-1 font-medium transition"
          style={{
            backgroundColor: active ? 'var(--hh-card)' : 'transparent',
            color: active ? 'var(--hh-fg)' : 'var(--hh-fg-muted)',
            boxShadow: active ? '0 1px 2px rgba(0,0,0,0.08)' : undefined
          }}
        >
          {opt.label}
        </button>
      );
    })}
  </div>
);

const THEME_CARDS: Array<{
  id: ThemeMode;
  name: string;
  desc: string;
  previewBg: string;
  previewSheet: string;
  previewDot: string;
}> = [
  {
    id: 'light',
    name: '浅色',
    desc: '简洁明亮，适合日间阅读与写作',
    previewBg: '#f5f6f8',
    previewSheet: '#ffffff',
    previewDot: '#2f75c3'
  },
  {
    id: 'dark',
    name: '深色',
    desc: '低饱和深灰，减轻夜间用眼疲劳',
    previewBg: '#111114',
    previewSheet: '#18181e',
    previewDot: '#4c8dff'
  },
  {
    id: 'frosted',
    name: '毛玻璃',
    desc: '柔和半透明磨砂质感',
    previewBg: 'linear-gradient(135deg, #dce8fc 0%, #ede6fc 55%, #dcf1f8 100%)',
    previewSheet: 'rgba(255,255,255,0.72)',
    previewDot: '#2563eb'
  },
  {
    id: 'liquid',
    name: '液态玻璃',
    desc: '通透轻盈的折射层次感',
    previewBg: 'linear-gradient(135deg, #b8d8ff 0%, #d9c4ff 50%, #b8efff 100%)',
    previewSheet: 'rgba(255,255,255,0.52)',
    previewDot: '#1d6bf3'
  }
];

function extractHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url || '未填写地址';
  }
}

export const SettingsModal: React.FC<{
  config: HarnessConfig;
  projects: ProjectRecord[];
  initialTab?: SettingsTab;
  onUpdateConfig: (patch: Partial<HarnessConfig>) => Promise<void>;
  onImportLocalMcp: () => Promise<{ importedCount: number; sources: string[] }>;
  onSkillsChanged: (snap: SkillsSnapshot) => void;
  onOpenProjectFolder: (path: string) => void;
  onUpdateProject?: (
    projectId: string,
    patch: Partial<Pick<ProjectRecord, 'name' | 'approvalModeOverride' | 'extraDirectories'>>
  ) => Promise<void>;
  onDeleteProject?: (projectId: string) => Promise<void>;
  onJumpToConversation?: (conversationId: string) => void;
  onReopenOnboarding?: () => void;
  initialUpdateCheck?: import('../types').UpdateCheckResult | null;
  onUpdateFound?: (res: import('../types').UpdateCheckResult) => void;
  onClose: () => void;
}> = ({
  config,
  projects,
  initialTab = 'general',
  onUpdateConfig,
  onImportLocalMcp,
  onSkillsChanged,
  onOpenProjectFolder,
  onUpdateProject,
  onDeleteProject,
  onJumpToConversation,
  onReopenOnboarding,
  initialUpdateCheck,
  onUpdateFound,
  onClose
}) => {
  const { t } = useI18n();
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [search, setSearch] = useState('');
  const [showAllProjects, setShowAllProjects] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [editingProvider, setEditingProvider] = useState<{
    open: boolean;
    endpoint: ApiEndpointConfig | null;
  }>({ open: false, endpoint: null });
  const [catalogInfo, setCatalogInfo] = useState<{
    count: number;
    updatedAt: number | null;
    source: string | null;
  }>({ count: 0, updatedAt: null, source: null });
  const [syncingCatalog, setSyncingCatalog] = useState(false);
  const [securityStatus, setSecurityStatus] = useState<{
    secretEncryptionAvailable: boolean;
    storageMode: string;
  } | null>(null);
  const [browserCookiesOpen, setBrowserCookiesOpen] = useState(false);
  const [browserCookies, setBrowserCookies] = useState<BrowserSiteCookieSummary[]>([]);
  const [browserRulesOpen, setBrowserRulesOpen] = useState(false);

  const loadBrowserCookies = async () => {
    const list = await window.halfHarness.listBrowserCookies().catch(() => []);
    setBrowserCookies(list);
  };

  useEffect(() => {
    void window.halfHarness
      .getCatalogInfo()
      .then((info) => setCatalogInfo(info))
      .catch(() => undefined);
    void window.halfHarness
      .getSecurityStatus()
      .then((st) => setSecurityStatus(st))
      .catch(() => undefined);
  }, []);

  const handleSyncCatalog = async () => {
    setSyncingCatalog(true);
    setNotice(null);
    try {
      const res = await window.halfHarness.syncCatalog();
      if (res.ok) {
        setCatalogInfo({
          count: res.count,
          updatedAt: res.updatedAt ?? Date.now(),
          source: res.source ?? null
        });
        setNotice(`已从 ${res.source ?? '开源目录'} 同步 ${res.count} 条模型能力与上下文窗口元数据。`);
      } else {
        setNotice(res.error ?? '目录同步失败，已保留本地版本号前向推断。');
      }
    } catch (err) {
      setNotice(err instanceof Error ? err.message : String(err));
    } finally {
      setSyncingCatalog(false);
    }
  };

  const [selectedPromptId, setSelectedPromptId] = useState<string>(
    config.activePromptProfileId || config.promptProfiles[0]?.id || ''
  );

  const selectedPrompt = useMemo(
    () => config.promptProfiles.find((p) => p.id === selectedPromptId) ?? config.promptProfiles[0],
    [config.promptProfiles, selectedPromptId]
  );

  const allEnabledModelOptions: PopoverOption[] = useMemo(() => {
    const out: PopoverOption[] = [];
    for (const ep of config.endpoints) {
      if (!ep.enabled) continue;
      for (const m of ep.models) {
        if (!m.enabled) continue;
        out.push({
          value: `${ep.id}::${m.id}`,
          label: m.id,
          group: `${ep.name} · ${protocolShortLabel(ep.protocol)}`
        });
      }
    }
    return out;
  }, [config.endpoints]);

  const navGroups = useMemo(
    () => [
      {
        title: t('set.groupPref'),
        items: [
          { id: 'general' as SettingsTab, label: t('set.general'), icon: Settings, keywords: '布局 发送 排队 休眠 托盘 版本 general' },
          { id: 'appearance' as SettingsTab, label: t('set.appearance'), icon: Palette, keywords: '主题 纸感 暗黑 毛玻璃 液态玻璃 字体 字号 字重 对比度 强调色 步骤 语言 misans language appearance' },
          { id: 'shortcuts' as SettingsTab, label: t('set.shortcuts'), icon: Keyboard, keywords: '快捷键 搜索 录制 自定义 导航 shortcuts' },
          { id: 'notifications' as SettingsTab, label: t('set.notifications'), icon: Bell, keywords: '通知 提示音 音量 系统弹窗 notifications' }
        ]
      },
      {
        title: t('set.groupAgent'),
        items: [
          { id: 'models' as SettingsTab, label: t('set.models'), icon: Sparkles, keywords: 'openai responses anthropic api 提供商 手动添加 models' },
          { id: 'usage' as SettingsTab, label: t('set.usage'), icon: BarChart3, keywords: '用量 历史 token 费用 统计 csv usage' },
          { id: 'prompts' as SettingsTab, label: t('set.prompts'), icon: SlidersHorizontal, keywords: '内置提示词 方案 标准工程 代码审查 prompts' },
          { id: 'skills' as SettingsTab, label: t('set.skills'), icon: BookOpen, keywords: 'skills commands 技能包 自定义指令 斜杠' },
          { id: 'orchestrator' as SettingsTab, label: t('set.orchestrator'), icon: Crown, keywords: '编排 规划模型 执行模型 轻量 协奏建议 智能推荐 suggestions orchestrator' },
          { id: 'ensemble' as SettingsTab, label: t('set.ensemble'), icon: ArrowRightLeft, keywords: '多模型协同 分屏 总线 熔断 白板 ensemble' },
          { id: 'permissions' as SettingsTab, label: t('set.permissions'), icon: Shield, keywords: '审批 只读 自动 hooks 白名单 黑名单 permissions' },
          { id: 'browser' as SettingsTab, label: t('set.browser'), icon: Globe, keywords: '浏览器 链接 下载 cookie 规则 browser url' }
        ]
      },
      {
        title: t('set.groupSystem'),
        items: [
          { id: 'mcp' as SettingsTab, label: t('set.mcp'), icon: Plug, keywords: 'gdbox claude codex mcp stdio 导入' }
        ]
      }
    ],
    [t]
  );

  const filteredNavGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return navGroups;
    return navGroups
      .map((g) => ({
        ...g,
        items: g.items.filter(
          (i) => i.label.toLowerCase().includes(q) || i.keywords.toLowerCase().includes(q)
        )
      }))
      .filter((g) => g.items.length > 0);
  }, [navGroups, search]);

  const inputStyle: React.CSSProperties = {
    backgroundColor: 'var(--hh-card)',
    border: '1px solid var(--hh-border-strong)',
    color: 'var(--hh-fg)'
  };

  const handleSaveProvider = (saved: ApiEndpointConfig) => {
    const exists = config.endpoints.some((e) => e.id === saved.id);
    const nextEndpoints = exists
      ? config.endpoints.map((e) => (e.id === saved.id ? saved : e))
      : [...config.endpoints, saved];

    const firstEnabledModel = saved.models.find((m) => m.enabled)?.id ?? '';
    const needDefault = !config.defaultEndpointId || !config.defaultModel;

    void onUpdateConfig({
      endpoints: nextEndpoints,
      defaultEndpointId: needDefault && firstEnabledModel ? saved.id : config.defaultEndpointId,
      defaultModel: needDefault && firstEnabledModel ? firstEnabledModel : config.defaultModel
    });
    setEditingProvider({ open: false, endpoint: null });
    setNotice(`已保存提供商「${saved.name}」（启用 ${saved.models.filter((m) => m.enabled).length} 个模型）。`);
  };

  const removeEndpoint = (id: string) => {
    const next = config.endpoints.filter((ep) => ep.id !== id);
    const fallbackEp = next.find((e) => e.enabled && e.models.some((m) => m.enabled));
    const fallbackModel = fallbackEp?.models.find((m) => m.enabled)?.id ?? '';
    void onUpdateConfig({
      endpoints: next,
      defaultEndpointId: config.defaultEndpointId === id ? fallbackEp?.id ?? null : config.defaultEndpointId,
      defaultModel: config.defaultEndpointId === id ? fallbackModel : config.defaultModel
    });
  };

  const updateSelectedPrompt = (patch: Partial<PromptProfile>) => {
    if (!selectedPrompt) return;
    void onUpdateConfig({
      promptProfiles: config.promptProfiles.map((p) =>
        p.id === selectedPrompt.id ? { ...p, ...patch } : p
      )
    });
  };

  const createPromptProfile = (dup?: PromptProfile) => {
    const id = `prompt-${Date.now()}`;
    const item: PromptProfile = dup
      ? { ...structuredClone(dup), id, name: `${dup.name} (副本)`, builtin: false }
      : {
          id,
          name: '自定义方案',
          description: '自定义系统提示词方案',
          includeCorePrinciples: false,
          includeToolGuidelines: true,
          includeWorkspaceRules: true,
          customPrompt: '',
          builtin: false
        };
    void onUpdateConfig({ promptProfiles: [...config.promptProfiles, item] });
    setSelectedPromptId(id);
  };

  const deletePromptProfile = (id: string) => {
    if (config.promptProfiles.length <= 1) return;
    const remaining = config.promptProfiles.filter((p) => p.id !== id);
    void onUpdateConfig({
      promptProfiles: remaining,
      activePromptProfileId:
        config.activePromptProfileId === id ? remaining[0].id : config.activePromptProfileId
    });
    setSelectedPromptId(remaining[0].id);
  };

  const addMcp = (transport: 'http' | 'stdio' = 'http') => {
    const item: McpServerConfig =
      transport === 'stdio'
        ? {
            id: `mcp-stdio-${Date.now()}`,
            name: 'local-stdio-mcp',
            transport: 'stdio',
            url: '',
            command: 'npx',
            args: ['-y', '@modelcontextprotocol/server-filesystem', '.'],
            enabled: true,
            source: 'manual'
          }
        : {
            id: `mcp-${Date.now()}`,
            name: 'custom-mcp',
            transport: 'http',
            url: 'http://127.0.0.1:8080/mcp',
            headers: {},
            enabled: true,
            source: 'manual'
          };
    void onUpdateConfig({ mcpServers: [...config.mcpServers, item] });
  };

  const updateMcp = (id: string, patch: Partial<McpServerConfig>) => {
    void onUpdateConfig({
      mcpServers: config.mcpServers.map((m) => (m.id === id ? { ...m, ...patch } : m))
    });
  };

  const handleImportLocal = async () => {
    setNotice(null);
    try {
      const res = await onImportLocalMcp();
      setNotice(
        res.importedCount > 0
          ? `已从 ${res.sources.join('、')} 自动导入 ${res.importedCount} 个本机 MCP 服务并尝试连接。`
          : '未在 GDBox / ~/.claude / ~/.codex 中发现可导入的 HTTP MCP 配置。'
      );
    } catch (err) {
      setNotice(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <>
      <div
        className="hh-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/28 p-6 backdrop-blur-xs"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        {/* Fixed-size Antigravity two-column modal */}
        <div className="hh-popover-surface hh-modal-panel flex h-[640px] max-h-[88vh] w-[920px] max-w-[92vw] overflow-hidden rounded-[22px]">
          {/* Left Navigation Sidebar */}
          <aside
            className="flex w-[216px] shrink-0 flex-col p-3"
            style={{
              backgroundColor: 'var(--hh-well)',
              borderRight: '1px solid var(--hh-divider)'
            }}
          >
            <div
              className="mb-3 flex items-center gap-2 rounded-full px-3 py-1.5"
              style={{ backgroundColor: 'var(--hh-card)', border: '1px solid var(--hh-border)' }}
            >
              <Search className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--hh-fg-subtle)' }} />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t('set.search')}
                className="w-full bg-transparent text-[12.5px] outline-none"
                style={{ color: 'var(--hh-fg)' }}
              />
            </div>

            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-0.5">
              {filteredNavGroups.map((group) => (
                <div key={group.title}>
                  <div
                    className="mb-1 px-2.5 text-[11px] font-medium"
                    style={{ color: 'var(--hh-fg-subtle)' }}
                  >
                    {group.title}
                  </div>
                  <div className="space-y-0.5">
                    {group.items.map((item) => {
                      const Icon = item.icon;
                      const active = tab === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            setTab(item.id);
                            setNotice(null);
                          }}
                          className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left text-[13px] transition"
                          style={{
                            backgroundColor: active ? 'var(--hh-selected)' : 'transparent',
                            color: active ? 'var(--hh-fg)' : 'var(--hh-fg-secondary)',
                            fontWeight: active ? 500 : 400
                          }}
                          onMouseEnter={(e) => {
                            if (!active) e.currentTarget.style.backgroundColor = 'var(--hh-muted)';
                          }}
                          onMouseLeave={(e) => {
                            if (!active) e.currentTarget.style.backgroundColor = 'transparent';
                          }}
                        >
                          <Icon className="h-4 w-4 shrink-0 opacity-75" />
                          <span>{item.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}

              {projects.length > 0 && !search.trim() && (
                <div>
                  <div
                    className="mb-1 px-2.5 text-[11px] font-medium"
                    style={{ color: 'var(--hh-fg-subtle)' }}
                  >
                    {t('set.mountedProjects')}
                  </div>
                  <div className="space-y-0.5">
                    {(showAllProjects ? projects : projects.slice(0, 5)).map((p) => {
                      const projTab: SettingsTab = `project:${p.id}`;
                      const active = tab === projTab;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            setTab(projTab);
                            setNotice(null);
                          }}
                          title={`管理项目设置: ${p.path}`}
                          className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-[12.5px] transition"
                          style={{
                            backgroundColor: active ? 'var(--hh-selected)' : 'transparent',
                            color: active ? 'var(--hh-fg)' : 'var(--hh-fg-secondary)',
                            fontWeight: active ? 500 : 400
                          }}
                          onMouseEnter={(e) => {
                            if (!active) e.currentTarget.style.backgroundColor = 'var(--hh-muted)';
                          }}
                          onMouseLeave={(e) => {
                            if (!active) e.currentTarget.style.backgroundColor = 'transparent';
                          }}
                        >
                          <Folder className="h-3.5 w-3.5 shrink-0 opacity-70" />
                          <span className="truncate">{p.name}</span>
                        </button>
                      );
                    })}
                    {projects.length > 5 && (
                      <button
                        type="button"
                        onClick={() => setShowAllProjects((v) => !v)}
                        className="w-full rounded-xl px-2.5 py-1 text-left text-[11.5px] transition"
                        style={{ color: 'var(--hh-fg-subtle)' }}
                        onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--hh-muted)')}
                        onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                      >
                        {showAllProjects ? '收起项目' : `显示全部 (${projects.length})`}
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            <div
              className="mt-2 flex items-center justify-between pt-2.5 text-[11px]"
              style={{ borderTop: '1px solid var(--hh-divider)', color: 'var(--hh-fg-subtle)' }}
            >
              <span>Half Harness</span>
              <span className="hh-code-font">{APP_VERSION}</span>
            </div>
          </aside>

          {/* Right Scrollable Settings Content */}
          <div
            className="relative flex min-w-0 flex-1 flex-col"
            style={{ backgroundColor: 'var(--hh-sheet)' }}
          >
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭设置"
              className="absolute right-4 top-4 z-10 rounded-full p-1.5 transition"
              style={{ color: 'var(--hh-fg-muted)' }}
              onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--hh-muted)')}
              onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
            >
              <X className="h-4 w-4" />
            </button>

            <div className="min-h-0 flex-1 overflow-y-auto px-8 py-7">
              {notice && (
                <div
                  className="mb-4 mr-8 rounded-xl px-3.5 py-2.5 text-[12.5px]"
                  style={{ backgroundColor: 'var(--hh-accent-soft)', color: 'var(--hh-accent)' }}
                >
                  {notice}
                </div>
              )}

              {/* TAB: GENERAL */}
              {tab === 'general' && (
                <div className="space-y-6">
                  <div className="pr-10">
                    <h2 className="text-[18px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
                      {t('set.general')}
                    </h2>
                    <p className="mt-1 text-[12.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
                      {t('set.generalDesc')}
                    </p>
                  </div>

                  <div>
                    <div className="mb-2.5 text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                      {t('set.layout')}
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      {(
                        [
                          ['knowledge', Briefcase, t('set.layoutKnowledge'), t('set.layoutKnowledgeDesc')],
                          ['engineering', Code2, t('set.layoutEngineering'), t('set.layoutEngineeringDesc')]
                        ] as const
                      ).map(([id, Icon, title, desc]) => {
                        const active = config.layoutDensity === id;
                        return (
                          <button
                            key={id}
                            type="button"
                            onClick={() => void onUpdateConfig({ layoutDensity: id })}
                            className="rounded-2xl p-4 text-left transition"
                            style={{
                              backgroundColor: active ? 'var(--hh-accent-soft)' : 'var(--hh-card)',
                              border: active
                                ? '1.5px solid var(--hh-accent)'
                                : '1px solid var(--hh-border)'
                            }}
                          >
                            <Icon
                              className="mb-2.5 h-5 w-5"
                              style={{ color: active ? 'var(--hh-accent)' : 'var(--hh-fg-muted)' }}
                            />
                            <div className="text-[13.5px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
                              {title}
                            </div>
                            <div className="mt-1 text-[12px] leading-5" style={{ color: 'var(--hh-fg-muted)' }}>
                              {desc}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <div className="mb-2.5 text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                      {t('set.inputSection')}
                    </div>
                    <div
                      className="rounded-2xl"
                      style={{ backgroundColor: 'var(--hh-card)', border: '1px solid var(--hh-border)' }}
                    >
                      <div className="flex items-center justify-between gap-4 px-4 py-3.5">
                        <div>
                          <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                            {t('set.queueMsg')}
                          </div>
                          <div className="mt-0.5 text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
                            {t('set.queueMsgDesc')}
                          </div>
                        </div>
                        <SegmentedPill
                          value={config.queueBehavior}
                          options={[
                            { value: 'queue', label: t('set.queueOption') },
                            { value: 'steer', label: t('set.steerOption') }
                          ]}
                          onChange={(v) =>
                            void onUpdateConfig({ queueBehavior: v as 'queue' | 'steer' })
                          }
                        />
                      </div>

                      <div
                        className="flex items-center justify-between gap-4 px-4 py-3.5"
                        style={{ borderTop: '1px solid var(--hh-divider)' }}
                      >
                        <div>
                          <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                            {t('set.sendKey')}
                          </div>
                          <div className="mt-0.5 text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
                            {t('set.sendKeyDesc')}
                          </div>
                        </div>
                        <SegmentedPill
                          value={config.sendShortcut}
                          options={[
                            { value: 'enter', label: 'Enter' },
                            { value: 'ctrl+enter', label: 'Ctrl+Enter' }
                          ]}
                          onChange={(v) =>
                            void onUpdateConfig({ sendShortcut: v as 'enter' | 'ctrl+enter' })
                          }
                        />
                      </div>
                    </div>
                  </div>

                  <div>
                    <div className="mb-2.5 text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                      {t('set.appSection')}
                    </div>
                    <div
                      className="rounded-2xl"
                      style={{ backgroundColor: 'var(--hh-card)', border: '1px solid var(--hh-border)' }}
                    >
                      <div className="flex items-center justify-between gap-4 px-4 py-3.5">
                        <div>
                          <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                            {t('set.preventSleep')}
                          </div>
                          <div className="mt-0.5 text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
                            {t('set.preventSleepDesc')}
                          </div>
                        </div>
                        <ToggleSwitch
                          checked={config.preventSleep}
                          onChange={(v) => void onUpdateConfig({ preventSleep: v })}
                        />
                      </div>

                      <div
                        className="flex items-center justify-between gap-4 px-4 py-3.5"
                        style={{ borderTop: '1px solid var(--hh-divider)' }}
                      >
                        <div>
                          <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                            {t('set.tray')}
                          </div>
                          <div className="mt-0.5 text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
                            {t('set.trayDesc')}
                          </div>
                        </div>
                        <ToggleSwitch
                          checked={config.minimizeToTray}
                          onChange={(v) => void onUpdateConfig({ minimizeToTray: v })}
                        />
                      </div>
                      <RuntimeSettings Toggle={ToggleSwitch} config={config} update={onUpdateConfig}/>

                      <div
                        className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5"
                        style={{ borderTop: '1px solid var(--hh-divider)' }}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                            {t('set.projectsRoot')}
                          </div>
                          <div
                            className="hh-code-font mt-0.5 truncate text-[11.5px]"
                            style={{ color: 'var(--hh-fg-muted)' }}
                            title={config.defaultProjectsDir}
                          >
                            {config.defaultProjectsDir}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onOpenProjectFolder(config.defaultProjectsDir)}
                            className="hh-btn-secondary px-2.5 py-1 text-[11.5px]"
                          >
                            {t('set.open')}
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              const nextCfg = await window.halfHarness.pickProjectsDir();
                              if (nextCfg) {
                                void onUpdateConfig({ defaultProjectsDir: nextCfg.defaultProjectsDir });
                                setNotice(`${t('set.projectsRoot')}: ${nextCfg.defaultProjectsDir}`);
                              }
                            }}
                            className="hh-btn-secondary px-2.5 py-1 text-[11.5px]"
                          >
                            {t('set.change')}
                          </button>
                        </div>
                      </div>

                      <div
                        className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5"
                        style={{ borderTop: '1px solid var(--hh-divider)' }}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                            {t('set.scratchDir')}
                          </div>
                          <div
                            className="hh-code-font mt-0.5 truncate text-[11.5px]"
                            style={{ color: 'var(--hh-fg-muted)' }}
                            title={config.defaultScratchDir}
                          >
                            {config.defaultScratchDir}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onOpenProjectFolder(config.defaultScratchDir)}
                            className="hh-btn-secondary px-2.5 py-1 text-[11.5px]"
                          >
                            {t('set.open')}
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              const nextCfg = await window.halfHarness.pickScratchDir();
                              if (nextCfg) {
                                void onUpdateConfig({ defaultScratchDir: nextCfg.defaultScratchDir });
                                setNotice(`${t('set.scratchDir')}: ${nextCfg.defaultScratchDir}`);
                              }
                            }}
                            className="hh-btn-secondary px-2.5 py-1 text-[11.5px]"
                          >
                            {t('set.change')}
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div>
                    <div className="mb-2.5 text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                      数据与诊断
                    </div>
                    <div
                      className="rounded-2xl"
                      style={{ backgroundColor: 'var(--hh-card)', border: '1px solid var(--hh-border)' }}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
                        <div>
                          <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                            配置与提示词方案备份
                          </div>
                          <div className="mt-0.5 text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
                            导出或导入主题、提示词方案、快捷键、权限规则与 MCP 列表（不含 API 密钥）
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={async () => {
                              const res = await window.halfHarness.exportPortableConfig();
                              if (res.ok && res.filePath) {
                                setNotice(`已导出配置包至：${res.filePath}`);
                              }
                            }}
                            className="hh-btn-secondary px-3 py-1 text-[11.5px]"
                          >
                            导出配置
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              const res = await window.halfHarness.importPortableConfig();
                              if (res.ok && res.config) {
                                void onUpdateConfig(res.config);
                                setNotice(res.summary ?? '已导入配置包。');
                              } else if (!res.canceled && res.error) {
                                setNotice(res.error);
                              }
                            }}
                            className="hh-btn-secondary px-3 py-1 text-[11.5px]"
                          >
                            导入配置
                          </button>
                        </div>
                      </div>

                      <div
                        className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5"
                        style={{ borderTop: '1px solid var(--hh-divider)' }}
                      >
                        <div>
                          <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                            导出脱敏诊断报告
                          </div>
                          <div className="mt-0.5 text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
                            自动隐去所有 API Key 与认证头，打包当前环境、插件与近期工具轨迹用于排错
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await window.halfHarness.exportDiagnostics();
                            if (res.ok && res.filePath) {
                              setNotice(`已导出脱敏诊断报告至：${res.filePath}`);
                            }
                          }}
                          className="hh-btn-secondary px-3 py-1 text-[11.5px]"
                        >
                          导出诊断包
                        </button>
                      </div>
                    </div>
                  </div>

                  <div>
                    <div className="mb-2.5 text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                      {t('set.versionSection')}与自动更新
                    </div>
                    <UpdateCard
                      autoCheckUpdates={config.autoCheckUpdates !== false}
                      initialResult={initialUpdateCheck}
                      onToggleAutoCheck={(next) => void onUpdateConfig({ autoCheckUpdates: next })}
                      onUpdateFound={onUpdateFound}
                      onReopenOnboarding={
                        onReopenOnboarding
                          ? () => {
                              onClose();
                              onReopenOnboarding();
                            }
                          : undefined
                      }
                    />
                  </div>
                </div>
              )}

              {/* TAB: APPEARANCE */}
              {tab === 'appearance' && (
                <div className="space-y-6">
                  <div className="pr-10">
                    <h2 className="text-[18px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
                      {t('set.appearance')}
                    </h2>
                    <p className="mt-1 text-[12.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
                      {t('set.appearanceDesc')}
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-3.5">
                    {THEME_CARDS.map((card) => {
                      const active = config.theme === card.id;
                      return (
                        <button
                          key={card.id}
                          type="button"
                          onClick={() => void onUpdateConfig({ theme: card.id })}
                          className="overflow-hidden rounded-2xl p-3.5 text-left transition"
                          style={{
                            backgroundColor: active ? 'var(--hh-accent-soft)' : 'var(--hh-card)',
                            border: active
                              ? '1.5px solid var(--hh-accent)'
                              : '1px solid var(--hh-border)'
                          }}
                        >
                          <div
                            className="relative mb-3 flex h-20 items-center gap-2 overflow-hidden rounded-xl p-2.5"
                            style={{ background: card.previewBg, border: '1px solid var(--hh-border)' }}
                          >
                            {(card.id === 'frosted' || card.id === 'liquid') && (
                              <>
                                <span
                                  aria-hidden="true"
                                  className="pointer-events-none absolute -left-3 -top-3 h-14 w-14 rounded-full"
                                  style={{
                                    background:
                                      card.id === 'liquid'
                                        ? 'radial-gradient(circle, rgba(59,130,246,0.62) 0%, transparent 72%)'
                                        : 'radial-gradient(circle, rgba(99,102,241,0.42) 0%, transparent 72%)'
                                  }}
                                />
                                <span
                                  aria-hidden="true"
                                  className="pointer-events-none absolute -bottom-3 right-6 h-14 w-16 rounded-full"
                                  style={{
                                    background:
                                      card.id === 'liquid'
                                        ? 'radial-gradient(circle, rgba(14,165,233,0.58) 0%, transparent 72%)'
                                        : 'radial-gradient(circle, rgba(236,72,153,0.34) 0%, transparent 72%)'
                                  }}
                                />
                                <span
                                  aria-hidden="true"
                                  className="pointer-events-none absolute right-1 top-1 h-10 w-10 rounded-full"
                                  style={{
                                    background:
                                      card.id === 'liquid'
                                        ? 'radial-gradient(circle, rgba(168,85,247,0.52) 0%, transparent 72%)'
                                        : 'radial-gradient(circle, rgba(56,189,248,0.38) 0%, transparent 72%)'
                                  }}
                                />
                              </>
                            )}
                            <div
                              className="relative z-10 h-full w-10 rounded-lg"
                              style={{
                                background: card.previewSheet,
                                backdropFilter:
                                  card.id === 'liquid'
                                    ? 'blur(10px) saturate(1.5)'
                                    : card.id === 'frosted'
                                      ? 'blur(8px)'
                                      : undefined,
                                border:
                                  card.id === 'liquid'
                                    ? '1px solid rgba(255,255,255,0.85)'
                                    : card.id === 'frosted'
                                      ? '1px solid rgba(255,255,255,0.7)'
                                      : '1px solid rgba(128,128,128,0.16)',
                                boxShadow:
                                  card.id === 'liquid'
                                    ? 'inset 0 1px 0 rgba(255,255,255,0.9), 0 4px 12px rgba(29,78,216,0.16)'
                                    : undefined
                              }}
                            />
                            <div
                              className="relative z-10 flex h-full flex-1 flex-col justify-between rounded-lg p-2"
                              style={{
                                background: card.previewSheet,
                                backdropFilter:
                                  card.id === 'liquid'
                                    ? 'blur(10px) saturate(1.5)'
                                    : card.id === 'frosted'
                                      ? 'blur(8px)'
                                      : undefined,
                                border:
                                  card.id === 'liquid'
                                    ? '1px solid rgba(255,255,255,0.9)'
                                    : card.id === 'frosted'
                                      ? '1px solid rgba(255,255,255,0.75)'
                                      : '1px solid rgba(128,128,128,0.16)',
                                boxShadow:
                                  card.id === 'liquid'
                                    ? 'inset 0 1px 0 rgba(255,255,255,0.95), 0 4px 14px rgba(29,78,216,0.18)'
                                    : undefined
                              }}
                            >
                              <div
                                className="h-2 w-16 rounded-full opacity-35"
                                style={{ backgroundColor: card.previewDot }}
                              />
                              <div className="flex justify-end">
                                <span
                                  className="h-3.5 w-3.5 rounded-full"
                                  style={{ backgroundColor: card.previewDot }}
                                />
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center justify-between">
                            <span className="text-[13.5px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
                              {card.id === 'light'
                                ? t('set.themeLight')
                                : card.id === 'dark'
                                  ? t('set.themeDark')
                                  : card.id === 'frosted'
                                    ? t('set.themeFrosted')
                                    : t('set.themeLiquid')}
                            </span>
                            {active && <Check className="h-4 w-4" style={{ color: 'var(--hh-accent)' }} />}
                          </div>
                          <p className="mt-1 text-[12px] leading-5" style={{ color: 'var(--hh-fg-muted)' }}>
                            {card.id === 'light'
                              ? t('set.themeLightDesc')
                              : card.id === 'dark'
                                ? t('set.themeDarkDesc')
                                : card.id === 'frosted'
                                  ? t('set.themeFrostedDesc')
                                  : t('set.themeLiquidDesc')}
                          </p>
                        </button>
                      );
                    })}
                  </div>

                  {/* Glass Backdrop / Tint selector when Frosted or Liquid Glass is active */}
                  {(config.theme === 'frosted' || config.theme === 'liquid') && (
                    <div
                      className="rounded-2xl p-3.5"
                      style={{ backgroundColor: 'var(--hh-well)', border: '1px solid var(--hh-border)' }}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                            玻璃底色与氛围
                          </div>
                          <div className="mt-0.5 text-[11.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
                            自定义毛玻璃 / 液态玻璃的底层背景色调，支持极简纯白或深色冰墨
                          </div>
                        </div>
                      </div>
                      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                        {(
                          [
                            {
                              id: 'snow',
                              name: '极简纯白',
                              desc: '素白银灰，零彩噪',
                              swatch: 'linear-gradient(145deg, #ffffff 0%, #f1f4f8 55%, #eef2f7 100%)'
                            },
                            {
                              id: 'prism',
                              name: '晴空棱镜',
                              desc: '冰蓝淡紫空气感',
                              swatch: 'linear-gradient(145deg, #b8d8ff 0%, #dcd0ff 50%, #baefff 100%)'
                            },
                            {
                              id: 'warm',
                              name: '暖雾米白',
                              desc: '象牙米白淡暖光',
                              swatch: 'linear-gradient(145deg, #fbf5ea 0%, #f7ece4 55%, #f5efe6 100%)'
                            },
                            {
                              id: 'obsidian',
                              name: '深邃冰墨',
                              desc: '暗黑透光玻璃',
                              swatch: 'linear-gradient(145deg, #0f172a 0%, #1c2038 52%, #0c1f2e 100%)'
                            }
                          ] as const
                        ).map((opt) => {
                          const currentTint = config.glassTint || 'prism';
                          const selected = currentTint === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => onUpdateConfig({ glassTint: opt.id })}
                              className="flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition"
                              style={{
                                backgroundColor: selected ? 'var(--hh-card)' : 'transparent',
                                border: selected
                                  ? '1.5px solid var(--hh-accent)'
                                  : '1px solid var(--hh-border)'
                              }}
                            >
                              <span
                                className="h-6 w-6 shrink-0 rounded-full shadow-sm"
                                style={{
                                  background: opt.swatch,
                                  border: '1px solid rgba(128, 138, 155, 0.28)'
                                }}
                              />
                              <div className="min-w-0">
                                <div className="truncate text-[12px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
                                  {opt.name}
                                </div>
                                <div className="truncate text-[10.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
                                  {opt.desc}
                                </div>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* HyperOS-style MiSans VF Typography & Dual Size/Weight Sliders */}
                  <div className="space-y-2">
                    <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                      {t('set.fontSection')}
                    </div>
                    <FontSettingsCard
                      fontFamily={config.fontFamily}
                      customFontFamily={config.customFontFamily}
                      fontSize={config.fontSize}
                      fontWeight={config.fontWeight}
                      onChange={(patch) => void onUpdateConfig(patch)}
                    />
                  </div>

                  {/* Fine-grained Language, Contrast, Step Detail & Accent Controls */}
                  <div
                    className="rounded-2xl"
                    style={{ backgroundColor: 'var(--hh-card)', border: '1px solid var(--hh-border)' }}
                  >
                    <div className="flex items-center justify-between gap-4 px-4 py-3">
                      <div>
                        <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                          {t('set.language')}
                        </div>
                        <div className="mt-0.5 text-[11.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
                          {t('set.languageDesc')}
                        </div>
                      </div>
                      <PopoverMenu
                        value={config.language}
                        align="right"
                        widthClass="w-44"
                        options={[
                          { value: 'system', label: t('set.langSystem') },
                          { value: 'zh-CN', label: '简体中文' },
                          { value: 'zh-TW', label: '繁體中文' },
                          { value: 'en-US', label: 'English' },
                          { value: 'ja-JP', label: '日本語' }
                        ]}
                        onChange={(v) => void onUpdateConfig({ language: v as LanguageMode })}
                      />
                    </div>

                    <div
                      className="flex items-center justify-between gap-4 px-4 py-3"
                      style={{ borderTop: '1px solid var(--hh-divider)' }}
                    >
                      <div>
                        <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                          {t('set.stepDetail')}
                        </div>
                        <div className="mt-0.5 text-[11.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
                          {t('set.stepDetailDesc')}
                        </div>
                      </div>
                      <SegmentedPill
                        value={config.stepDetailLevel}
                        options={[
                          { value: 'concise', label: t('set.concise') },
                          { value: 'detailed', label: t('set.detailed') }
                        ]}
                        onChange={(v) =>
                          void onUpdateConfig({ stepDetailLevel: v as StepDetailLevel })
                        }
                      />
                    </div>

                    <div
                      className="flex items-center justify-between gap-4 px-4 py-3"
                      style={{ borderTop: '1px solid var(--hh-divider)' }}
                    >
                      <div>
                        <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                          {t('set.contrast')}
                        </div>
                        <div className="mt-0.5 text-[11.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
                          {t('set.contrastDesc')}
                        </div>
                      </div>
                      <SegmentedPill
                        value={config.highContrast ? 'high' : 'default'}
                        options={[
                          { value: 'default', label: t('set.default') },
                          { value: 'high', label: t('set.enhanced') }
                        ]}
                        onChange={(v) => void onUpdateConfig({ highContrast: v === 'high' })}
                      />
                    </div>

                    <div
                      className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                      style={{ borderTop: '1px solid var(--hh-divider)' }}
                    >
                      <div>
                        <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                          {t('set.accentColor')}
                        </div>
                        <div className="mt-0.5 text-[11.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
                          {t('set.accentColorDesc')}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {ACCENT_PRESETS.map((p) => {
                          const active = (config.accentColor || '') === p.value;
                          return (
                            <button
                              key={p.label}
                              type="button"
                              title={p.label}
                              onClick={() => void onUpdateConfig({ accentColor: p.value })}
                              className="flex h-6 w-6 items-center justify-center rounded-full transition"
                              style={{
                                backgroundColor: p.value || 'var(--hh-well)',
                                border: active
                                  ? '2px solid var(--hh-fg)'
                                  : '1px solid var(--hh-border-strong)'
                              }}
                            >
                              {!p.value && (
                                <span className="text-[9px] font-semibold" style={{ color: 'var(--hh-fg-muted)' }}>
                                  默
                                </span>
                              )}
                            </button>
                          );
                        })}
                        <input
                          value={config.accentColor}
                          onChange={(e) => void onUpdateConfig({ accentColor: e.target.value.trim() })}
                          placeholder="#2F75C3"
                          className="hh-code-font ml-1 w-20 rounded-full px-2.5 py-1 text-[11.5px] outline-none"
                          style={inputStyle}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB: SHORTCUTS (Searchable & Customizable Recorder) */}
              {tab === 'shortcuts' && (
                <ShortcutsTab
                  shortcuts={config.shortcuts}
                  sendShortcut={config.sendShortcut}
                  onUpdate={(next) => void onUpdateConfig({ shortcuts: next })}
                />
              )}

              {/* TAB: NOTIFICATIONS (Desktop Alert + Chime Sound + Volume) */}
              {tab === 'notifications' && (
                <div className="space-y-6">
                  <div className="pr-10">
                    <h2 className="text-[18px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
                      {t('set.notifications')}
                    </h2>
                    <p className="mt-1 text-[12.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
                      {t('set.notifDesc')}
                    </p>
                  </div>

                  <div
                    className="rounded-2xl"
                    style={{ backgroundColor: 'var(--hh-card)', border: '1px solid var(--hh-border)' }}
                  >
                    <div className="flex items-center justify-between gap-4 px-4 py-3.5">
                      <div>
                        <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                          {t('set.notifEnable')}
                        </div>
                        <div className="mt-0.5 text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
                          {t('set.notifEnableDesc')}
                        </div>
                      </div>
                      <ToggleSwitch
                        checked={config.notifications.enabled}
                        onChange={(v) =>
                          void onUpdateConfig({
                            notifications: { ...config.notifications, enabled: v }
                          })
                        }
                      />
                    </div>

                    <div
                      className="flex items-center justify-between gap-4 px-4 py-3.5"
                      style={{ borderTop: '1px solid var(--hh-divider)' }}
                    >
                      <div>
                        <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                          {t('set.notifBackgroundOnly')}
                        </div>
                        <div className="mt-0.5 text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
                          {t('set.notifBackgroundOnlyDesc')}
                        </div>
                      </div>
                      <ToggleSwitch
                        checked={config.notifications.onlyWhenUnfocused !== false}
                        onChange={(v) =>
                          void onUpdateConfig({
                            notifications: { ...config.notifications, onlyWhenUnfocused: v }
                          })
                        }
                      />
                    </div>

                    <div
                      className="flex items-center justify-between gap-4 px-4 py-3.5"
                      style={{ borderTop: '1px solid var(--hh-divider)' }}
                    >
                      <div>
                        <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                          {t('set.notifSound')}
                        </div>
                        <div className="mt-0.5 text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
                          {t('set.notifSoundDesc')}
                        </div>
                      </div>
                      <ToggleSwitch
                        checked={config.notifications.soundEnabled}
                        onChange={(v) =>
                          void onUpdateConfig({
                            notifications: { ...config.notifications, soundEnabled: v }
                          })
                        }
                      />
                    </div>

                    <div
                      className="flex items-center justify-between gap-4 px-4 py-3.5"
                      style={{ borderTop: '1px solid var(--hh-divider)' }}
                    >
                      <div>
                        <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                          提示音音量
                        </div>
                        <div className="mt-0.5 text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
                          调节完成与审批提示音的响度
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <input
                          type="range"
                          min={10}
                          max={100}
                          step={5}
                          value={config.notifications.volume}
                          onChange={(e) =>
                            void onUpdateConfig({
                              notifications: {
                                ...config.notifications,
                                volume: Number(e.target.value)
                              }
                            })
                          }
                          className="w-32 accent-[var(--hh-accent)]"
                        />
                        <span className="tabular-nums w-9 text-right text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
                          {config.notifications.volume}%
                        </span>
                        <button
                          type="button"
                          onClick={() => playNotificationChime(config.notifications.volume, 'done')}
                          className="hh-btn-secondary px-2.5 py-1 text-[11px]"
                        >
                          <Volume2 className="h-3 w-3" />
                          试听
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB: MODELS & API (Unified "+ 添加提供商" + Compact Provider Capsules!) */}
              {tab === 'models' && (
                <div className="space-y-5">
                  <div className="flex items-start justify-between gap-3 pr-10">
                    <div>
                      <h2 className="text-[18px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
                        {t('set.models')}
                      </h2>
                      <p className="mt-1 text-[12.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
                        {t('set.modelsDesc')}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setEditingProvider({ open: true, endpoint: null })}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-full px-4 py-1.5 text-[12px] font-semibold transition"
                      style={{ backgroundColor: 'var(--hh-accent)', color: 'var(--hh-accent-fg)' }}
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {t('set.addProvider')}
                    </button>
                  </div>

                  {config.endpoints.length === 0 ? (
                    <div
                      className="rounded-2xl p-10 text-center"
                      style={{
                        backgroundColor: 'var(--hh-well)',
                        border: '1px dashed var(--hh-border-strong)'
                      }}
                    >
                      <Sparkles className="mx-auto mb-2.5 h-6 w-6 opacity-50" style={{ color: 'var(--hh-accent)' }} />
                      <div className="text-[13.5px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                        尚未添加任何模型提供商
                      </div>
                      <p className="mx-auto mt-1 max-w-sm text-[12px] leading-5" style={{ color: 'var(--hh-fg-muted)' }}>
                        点击右上角「添加提供商」，配置 API 接口或桥接本机 CLI 客户端。
                      </p>
                    </div>
                  ) : (
                    /* Sleek Folded Provider Capsules */
                    <div className="space-y-2.5">
                      {config.endpoints.map((ep) => {
                        const enabledModels = ep.models.filter((m) => m.enabled);
                        return (
                          <div
                            key={ep.id}
                            className="flex items-center justify-between gap-3 rounded-full px-4 py-2.5 transition"
                            style={{
                              backgroundColor: 'var(--hh-card)',
                              border: '1px solid var(--hh-border)',
                              boxShadow: 'var(--hh-bevel)'
                            }}
                          >
                            <button
                              type="button"
                              onClick={() => setEditingProvider({ open: true, endpoint: ep })}
                              className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                            >
                              <span
                                className="h-2.5 w-2.5 shrink-0 rounded-full"
                                style={{
                                  backgroundColor:
                                    ep.enabled && enabledModels.length > 0
                                      ? 'var(--hh-green)'
                                      : 'var(--hh-fg-subtle)'
                                }}
                              />
                              <span className="truncate text-[13px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
                                {ep.name}
                              </span>
                              <span
                                className="hh-code-font shrink-0 rounded-full px-2 py-0.5 text-[10.5px]"
                                style={{
                                  backgroundColor: 'var(--hh-accent-soft)',
                                  color: 'var(--hh-accent)'
                                }}
                              >
                                {protocolShortLabel(ep.protocol)}
                              </span>
                              <span
                                className="hh-code-font hidden truncate text-[11.5px] sm:inline"
                                style={{ color: 'var(--hh-fg-muted)' }}
                              >
                                {extractHost(ep.baseUrl)}
                              </span>
                              <span
                                className="tabular-nums shrink-0 rounded-full px-2 py-0.5 text-[10.5px]"
                                style={{
                                  backgroundColor: 'var(--hh-well)',
                                  color: 'var(--hh-fg-secondary)'
                                }}
                              >
                                {enabledModels.length} 个模型
                              </span>
                            </button>

                            <div className="flex shrink-0 items-center gap-2">
                              <ToggleSwitch
                                checked={ep.enabled}
                                onChange={(v) =>
                                  void onUpdateConfig({
                                    endpoints: config.endpoints.map((x) =>
                                      x.id === ep.id ? { ...x, enabled: v } : x
                                    )
                                  })
                                }
                              />
                              <button
                                type="button"
                                title="编辑提供商与模型列表"
                                onClick={() => setEditingProvider({ open: true, endpoint: ep })}
                                className="rounded-full p-1.5 transition"
                                style={{ color: 'var(--hh-fg-muted)' }}
                                onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--hh-muted)')}
                                onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                title="删除提供商"
                                onClick={() => removeEndpoint(ep.id)}
                                className="rounded-full p-1.5 transition"
                                style={{ color: 'var(--hh-red)' }}
                                onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--hh-red-bg)')}
                                onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Layer-2 Open-Source Model Capability Catalog Sync Bar */}
                  <div
                    className="flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3"
                    style={{
                      backgroundColor: 'var(--hh-well)',
                      border: '1px solid var(--hh-border)'
                    }}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <Database className="h-4 w-4 shrink-0" style={{ color: 'var(--hh-accent)' }} />
                      <div className="min-w-0">
                        <div className="text-[12.5px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                          模型能力目录
                        </div>
                        <div className="mt-0.5 text-[11.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
                          {catalogInfo.count > 0
                            ? `已同步 ${catalogInfo.count} 条模型元数据，自动匹配思考强度与上下文容量`
                            : '同步公开模型目录以获取更准确的思考强度与上下文容量'}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={syncingCatalog}
                      onClick={() => void handleSyncCatalog()}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12px] font-medium transition disabled:opacity-50"
                      style={{
                        backgroundColor: 'var(--hh-card)',
                        border: '1px solid var(--hh-border-strong)',
                        color: 'var(--hh-fg)'
                      }}
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${syncingCatalog ? 'animate-spin' : ''}`} />
                      {syncingCatalog ? '同步中…' : '同步目录'}
                    </button>
                  </div>

                  {/* OS-level API Key Encryption & Split Storage Status */}
                  {securityStatus && (
                    <div
                      className="flex items-center justify-between gap-3 rounded-2xl px-4 py-2.5 text-[11.5px]"
                      style={{
                        backgroundColor: 'var(--hh-well)',
                        border: '1px solid var(--hh-border)',
                        color: 'var(--hh-fg-muted)'
                      }}
                    >
                      <div className="flex items-center gap-2">
                        <Shield
                          className="h-3.5 w-3.5 shrink-0"
                          style={{
                            color: securityStatus.secretEncryptionAvailable
                              ? 'var(--hh-green)'
                              : 'var(--hh-fg-subtle)'
                          }}
                        />
                        <span>
                          {securityStatus.secretEncryptionAvailable
                            ? 'API 密钥已通过系统安全存储加密保存'
                            : '当前系统不支持原生密钥库加密，密钥以本地配置文件保存'}
                        </span>
                      </div>
                      <span className="hh-code-font shrink-0 text-[10.5px] opacity-75">
                        {securityStatus.secretEncryptionAvailable ? 'OS Keystore' : 'Local'} · Split Store
                      </span>
                    </div>
                  )}
                </div>
              )}

              {/* TAB: USAGE HISTORY */}
              {tab === 'usage' && (
                <UsageTab
                  config={config}
                  onUpdateConfig={onUpdateConfig}
                  onJumpToConversation={(convId) => {
                    onJumpToConversation?.(convId);
                    onClose();
                  }}
                  onNotice={setNotice}
                />
              )}

              {/* TAB: PROJECT DETAIL (Antigravity-style project management) */}
              {tab.startsWith('project:') &&
                (() => {
                  const projectId = tab.slice('project:'.length);
                  const proj = projects.find((p) => p.id === projectId);
                  if (!proj) {
                    return (
                      <div className="py-12 text-center text-[13px]" style={{ color: 'var(--hh-fg-muted)' }}>
                        该项目已被移除，请从左侧选择其他项目或设置项。
                      </div>
                    );
                  }
                  return (
                    <ProjectDetailTab
                      project={proj}
                      onUpdateProject={async (id, patch) => {
                        if (onUpdateProject) await onUpdateProject(id, patch);
                      }}
                      onDeleteProject={async (id) => {
                        if (onDeleteProject) {
                          await onDeleteProject(id);
                          setTab('general');
                        }
                      }}
                      onOpenFolder={onOpenProjectFolder}
                      onNotice={setNotice}
                    />
                  );
                })()}

              {/* TAB: SKILLS & CUSTOM SLASH COMMANDS */}
              {tab === 'skills' && (
                <SkillsTab
                  hasWorkspace={Boolean(config.workspaceDir)}
                  onChanged={onSkillsChanged}
                  onNotice={setNotice}
                />
              )}

              {/* TAB: SYSTEM PROMPTS (Professional naming, cleanly separated from Orchestrator) */}
              {tab === 'prompts' && selectedPrompt && (
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-2 pr-10">
                    <div>
                      <h2 className="text-[18px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
                        {t('set.prompts')}
                      </h2>
                      <p className="mt-1 text-[12.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
                        {t('set.promptsDesc')}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => createPromptProfile()}
                      className="inline-flex shrink-0 items-center gap-1 rounded-full px-3.5 py-1.5 text-[12px] font-medium"
                      style={{ backgroundColor: 'var(--hh-accent-soft)', color: 'var(--hh-accent)' }}
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {t('set.newProfile')}
                    </button>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {config.promptProfiles.map((p) => {
                      const active = selectedPrompt.id === p.id;
                      const isDef = config.activePromptProfileId === p.id;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => setSelectedPromptId(p.id)}
                          className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12px] font-medium transition"
                          style={{
                            backgroundColor: active ? 'var(--hh-accent-soft)' : 'var(--hh-well)',
                            color: active ? 'var(--hh-accent)' : 'var(--hh-fg-secondary)',
                            border: active
                              ? '1px solid var(--hh-accent)'
                              : '1px solid var(--hh-border)'
                          }}
                        >
                          <span>{p.name}</span>
                          {isDef && (
                            <span
                              className="rounded-full px-1.5 py-0.5 text-[9.5px]"
                              style={{ backgroundColor: 'var(--hh-green-bg)', color: 'var(--hh-green)' }}
                            >
                              生效中
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  <div
                    className="space-y-3.5 rounded-2xl p-4"
                    style={{ backgroundColor: 'var(--hh-well)', border: '1px solid var(--hh-border)' }}
                  >
                    <div className="flex items-center gap-2">
                      <input
                        value={selectedPrompt.name}
                        onChange={(e) => updateSelectedPrompt({ name: e.target.value })}
                        className="flex-1 rounded-xl px-3 py-1.5 text-[13px] font-semibold outline-none"
                        style={inputStyle}
                      />
                      <button
                        type="button"
                        onClick={() =>
                          void onUpdateConfig({ activePromptProfileId: selectedPrompt.id })
                        }
                        className="rounded-full px-3 py-1.5 text-[11.5px] font-medium"
                        style={{ backgroundColor: 'var(--hh-green-bg)', color: 'var(--hh-green)' }}
                      >
                        设为全局生效
                      </button>
                      <button
                        type="button"
                        title="复制方案"
                        onClick={() => createPromptProfile(selectedPrompt)}
                        className="rounded-full p-1.5"
                        style={inputStyle}
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                      {config.promptProfiles.length > 1 && (
                        <button
                          type="button"
                          title="删除方案"
                          onClick={() => deletePromptProfile(selectedPrompt.id)}
                          className="rounded-full p-1.5"
                          style={{ backgroundColor: 'var(--hh-red-bg)', color: 'var(--hh-red)' }}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>

                    <div
                      className="rounded-xl text-[12.5px]"
                      style={{ backgroundColor: 'var(--hh-card)', border: '1px solid var(--hh-border)' }}
                    >
                      {(
                        [
                          ['includeCorePrinciples', '内置核心工程原则', '先调查后修改、最小化改动、改后验证'],
                          ['includeToolGuidelines', '内置工具与审批环境说明', '告知模型当前平台、工作区路径与权限模式'],
                          ['includeWorkspaceRules', '自动加载项目规则文件', '自动读取根目录 AGENTS.md / CLAUDE.md / GEMINI.md']
                        ] as const
                      ).map(([key, title, desc], idx) => (
                        <div
                          key={key}
                          className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                          style={{ borderTop: idx > 0 ? '1px solid var(--hh-divider)' : undefined }}
                        >
                          <div>
                            <div className="font-medium" style={{ color: 'var(--hh-fg)' }}>
                              {title}
                            </div>
                            <div className="text-[11px]" style={{ color: 'var(--hh-fg-muted)' }}>
                              {desc}
                            </div>
                          </div>
                          <ToggleSwitch
                            checked={selectedPrompt[key]}
                            onChange={(v) => updateSelectedPrompt({ [key]: v })}
                          />
                        </div>
                      ))}
                    </div>

                    <div className="space-y-1">
                      <div className="text-[12px] font-medium" style={{ color: 'var(--hh-fg-secondary)' }}>
                        自定义提示词
                      </div>
                      <textarea
                        rows={6}
                        value={selectedPrompt.customPrompt}
                        onChange={(e) => updateSelectedPrompt({ customPrompt: e.target.value })}
                        placeholder="编写自定义系统提示词…"
                        className="hh-code-font w-full rounded-xl p-3 text-[12px] leading-5 outline-none"
                        style={inputStyle}
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* TAB: ORCHESTRATOR */}
              {tab === 'orchestrator' && (
                <div className="space-y-6">
                  <div className="pr-10">
                    <h2 className="text-[18px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
                      {t('set.orchestratorHeading')}
                    </h2>
                    <p className="mt-1 text-[12.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
                      {t('set.orchestratorDesc')}
                    </p>
                  </div>
                  <WorkerPool config={config} update={workerPool=>void onUpdateConfig({ensemble:{...config.ensemble,workerPool}})}/>
                  <SuggestionSettings value={config.ensemble} update={ensemble=>void onUpdateConfig({ensemble})}/>

                  <div
                    className="rounded-2xl"
                    style={{ backgroundColor: 'var(--hh-card)', border: '1px solid var(--hh-border)' }}
                  >
                    <div className="flex items-center justify-between gap-4 px-4 py-3.5">
                      <div>
                        <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                          {t('set.orchEnable')}
                        </div>
                        <div className="mt-0.5 text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
                          {t('set.orchEnableDesc')}
                        </div>
                      </div>
                      <ToggleSwitch
                        checked={config.orchestrator.enabled}
                        onChange={(v) =>
                          void onUpdateConfig({
                            orchestrator: { ...config.orchestrator, enabled: v }
                          })
                        }
                      />
                    </div>

                    <div
                      className="flex items-center justify-between gap-4 px-4 py-3.5"
                      style={{ borderTop: '1px solid var(--hh-divider)' }}
                    >
                      <div>
                        <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                          {t('set.orchPlanner')}
                        </div>
                        <div className="mt-0.5 text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
                          {t('set.orchPlannerDesc')}
                        </div>
                      </div>
                      <PopoverMenu
                        value={
                          config.orchestrator.plannerEndpointId && config.orchestrator.plannerModel
                            ? `${config.orchestrator.plannerEndpointId}::${config.orchestrator.plannerModel}`
                            : ''
                        }
                        options={allEnabledModelOptions}
                        placeholder="选择规划模型"
                        searchable
                        align="right"
                        direction="down"
                        widthClass="w-64"
                        onChange={(val) => {
                          const [epId, ...rest] = val.split('::');
                          void onUpdateConfig({
                            orchestrator: {
                              ...config.orchestrator,
                              plannerEndpointId: epId,
                              plannerModel: rest.join('::')
                            }
                          });
                        }}
                      />
                    </div>

                    <div
                      className="flex items-center justify-between gap-4 px-4 py-3.5"
                      style={{ borderTop: '1px solid var(--hh-divider)' }}
                    >
                      <div>
                        <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                          {t('set.orchWorker')}
                        </div>
                        <div className="mt-0.5 text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
                          {t('set.orchWorkerDesc')}
                        </div>
                      </div>
                      <PopoverMenu
                        value={
                          config.orchestrator.workerEndpointId && config.orchestrator.workerModel
                            ? `${config.orchestrator.workerEndpointId}::${config.orchestrator.workerModel}`
                            : ''
                        }
                        options={allEnabledModelOptions}
                        placeholder="选择执行模型"
                        searchable
                        align="right"
                        direction="down"
                        widthClass="w-64"
                        onChange={(val) => {
                          const [epId, ...rest] = val.split('::');
                          void onUpdateConfig({
                            orchestrator: {
                              ...config.orchestrator,
                              workerEndpointId: epId,
                              workerModel: rest.join('::')
                            }
                          });
                        }}
                      />
                    </div>

                    <div
                      className="flex items-center justify-between gap-4 px-4 py-3.5"
                      style={{ borderTop: '1px solid var(--hh-divider)' }}
                    >
                      <div>
                        <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                          {t('set.orchWorkerPerm')}
                        </div>
                        <div className="mt-0.5 text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
                          {t('set.orchWorkerPermDesc')}
                        </div>
                      </div>
                      <SegmentedPill
                        value={config.orchestrator.workerApprovalMode}
                        options={[
                          { value: 'read-only', label: t('comp.readOnly') },
                          { value: 'ask', label: t('comp.ask') },
                          { value: 'auto', label: t('comp.auto') }
                        ]}
                        onChange={(v) =>
                          void onUpdateConfig({
                            orchestrator: {
                              ...config.orchestrator,
                              workerApprovalMode: v as ApprovalMode
                            }
                          })
                        }
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="text-[12.5px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                      {t('set.orchInstruction')}
                    </div>
                    <textarea
                      rows={5}
                      value={config.orchestrator.plannerInstruction}
                      onChange={(e) =>
                        void onUpdateConfig({
                          orchestrator: {
                            ...config.orchestrator,
                            plannerInstruction: e.target.value
                          }
                        })
                      }
                      className="hh-code-font w-full rounded-2xl p-3 text-[12px] leading-5 outline-none"
                      style={inputStyle}
                    />
                  </div>
                </div>
              )}

              {/* TAB: ENSEMBLE */}
              {tab === 'ensemble' && (
                <div className="space-y-6">
                  <div className="pr-10">
                    <h2 className="text-[18px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
                      {t('set.ensembleHeading')}
                    </h2>
                    <p className="mt-1 text-[12.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
                      {t('set.ensembleDesc')}
                    </p>
                  </div>

                  <div
                    className="rounded-2xl"
                    style={{ backgroundColor: 'var(--hh-card)', border: '1px solid var(--hh-border)' }}
                  >
                    <div className="flex items-center justify-between gap-4 px-4 py-3.5">
                      <div>
                        <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                          {t('set.ensBus')}
                        </div>
                        <div className="mt-0.5 text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
                          {t('set.ensBusDesc')}
                        </div>
                      </div>
                      <ToggleSwitch
                        checked={config.ensemble.busEnabled}
                        onChange={(v) =>
                          void onUpdateConfig({ ensemble: { ...config.ensemble, busEnabled: v } })
                        }
                      />
                    </div>

                    <div
                      className="flex items-center justify-between gap-4 px-4 py-3.5"
                      style={{ borderTop: '1px solid var(--hh-divider)' }}
                    >
                      <div>
                        <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                          {t('set.ensHops')}
                        </div>
                        <div className="mt-0.5 text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
                          {t('set.ensHopsDesc')}
                        </div>
                      </div>
                      <SegmentedPill
                        value={String(config.ensemble.maxAutoRelayHops)}
                        options={[
                          { value: '2', label: '2' },
                          { value: '3', label: '3' },
                          { value: '5', label: '5' },
                          { value: '8', label: '8' }
                        ]}
                        onChange={(v) =>
                          void onUpdateConfig({
                            ensemble: { ...config.ensemble, maxAutoRelayHops: Number(v) }
                          })
                        }
                      />
                    </div>

                    <div
                      className="flex items-center justify-between gap-4 px-4 py-3.5"
                      style={{ borderTop: '1px solid var(--hh-divider)' }}
                    >
                      <div>
                        <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                          {t('set.ensBoard')}
                        </div>
                        <div className="mt-0.5 text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
                          {t('set.ensBoardDesc')}
                        </div>
                      </div>
                      <ToggleSwitch
                        checked={config.ensemble.injectSharedBoard}
                        onChange={(v) =>
                          void onUpdateConfig({
                            ensemble: { ...config.ensemble, injectSharedBoard: v }
                          })
                        }
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* TAB: PERMISSIONS & LIFECYCLE HOOKS */}
              {tab === 'permissions' && (
                <div className="space-y-5">
                  <div className="pr-10">
                    <h2 className="text-[18px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
                      {t('set.permissions')}
                    </h2>
                    <p className="mt-1 text-[12.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
                      {t('set.permDesc')}
                    </p>
                  </div>

                  <div
                    className="rounded-2xl"
                    style={{ backgroundColor: 'var(--hh-card)', border: '1px solid var(--hh-border)' }}
                  >
                    <div className="flex items-center justify-between gap-4 px-4 py-3.5">
                      <div>
                        <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                          {t('set.defaultPerm')}
                        </div>
                        <div className="mt-0.5 text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
                          {t('set.defaultPermDesc')}
                        </div>
                      </div>
                      <SegmentedPill
                        value={config.approvalMode}
                        options={[
                          { value: 'read-only', label: t('comp.readOnly') },
                          { value: 'ask', label: t('comp.ask') },
                          { value: 'auto', label: t('comp.auto') },
                          { value: 'unrestricted', label: t('comp.unrestricted') }
                        ]}
                        onChange={(v) => void onUpdateConfig({ approvalMode: v as ApprovalMode })}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3 text-[12px]">
                    <div className="space-y-1.5">
                      <div className="font-medium" style={{ color: 'var(--hh-fg)' }}>
                        {t('set.allowCmds')}
                      </div>
                      <textarea
                        rows={4}
                        value={config.permissions.allowCommandPrefixes.join('\n')}
                        onChange={(e) =>
                          void onUpdateConfig({
                            permissions: {
                              ...config.permissions,
                              allowCommandPrefixes: e.target.value
                                .split(/\r?\n/)
                                .map((s) => s.trim())
                                .filter(Boolean)
                            }
                          })
                        }
                        placeholder="git status&#10;git diff&#10;npm run typecheck"
                        className="hh-code-font w-full rounded-2xl p-3 text-[11.5px] leading-5 outline-none"
                        style={inputStyle}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <div className="font-medium" style={{ color: 'var(--hh-red)' }}>
                        {t('set.denyCmds')}
                      </div>
                      <textarea
                        rows={4}
                        value={config.permissions.denyCommandPatterns.join('\n')}
                        onChange={(e) =>
                          void onUpdateConfig({
                            permissions: {
                              ...config.permissions,
                              denyCommandPatterns: e.target.value
                                .split(/\r?\n/)
                                .map((s) => s.trim())
                                .filter(Boolean)
                            }
                          })
                        }
                        placeholder="rm -rf&#10;Remove-Item -Recurse -Force"
                        className="hh-code-font w-full rounded-2xl p-3 text-[11.5px] leading-5 outline-none"
                        style={inputStyle}
                      />
                    </div>
                  </div>

                  {/* Lifecycle Hooks */}
                  <div
                    className="space-y-3 rounded-2xl p-4 text-[12.5px]"
                    style={{ backgroundColor: 'var(--hh-card)', border: '1px solid var(--hh-border)' }}
                  >
                    <div className="flex items-center justify-between gap-4">
                      <div>
                        <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                          启用生命周期钩子（Hooks）
                        </div>
                        <div className="mt-0.5 text-[11.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
                          在 Agent 改写文件或结束带改动的一轮后自动执行校验命令（如 lint / typecheck）
                        </div>
                      </div>
                      <ToggleSwitch
                        checked={config.hooks.enabled}
                        onChange={(v) =>
                          void onUpdateConfig({ hooks: { ...config.hooks, enabled: v } })
                        }
                      />
                    </div>

                    {config.hooks.enabled && (
                      <div className="grid grid-cols-1 gap-2.5 pt-1">
                        <label className="space-y-1">
                          <span className="text-[11.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
                            after_file_edit（每次写入/编辑文件后运行，留空跳过）
                          </span>
                          <input
                            value={config.hooks.afterFileEditCommand}
                            onChange={(e) =>
                              void onUpdateConfig({
                                hooks: { ...config.hooks, afterFileEditCommand: e.target.value }
                              })
                            }
                            placeholder="例如：npx eslint --quiet ."
                            className="hh-code-font w-full rounded-xl px-3 py-1.5 text-[12px] outline-none"
                            style={inputStyle}
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="text-[11.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
                            after_turn（本轮有文件改动结束后自动运行，留空跳过）
                          </span>
                          <input
                            value={config.hooks.afterTurnCommand}
                            onChange={(e) =>
                              void onUpdateConfig({
                                hooks: { ...config.hooks, afterTurnCommand: e.target.value }
                              })
                            }
                            placeholder="例如：npm.cmd run typecheck"
                            className="hh-code-font w-full rounded-xl px-3 py-1.5 text-[12px] outline-none"
                            style={inputStyle}
                          />
                        </label>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* TAB: BROWSER (Built-in Chromium, Downloads, Site Cookies & Subagent URL Rules) */}
              {tab === 'browser' && (
                <div className="space-y-6">
                  <div className="pr-10">
                    <h2 className="text-[18px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
                      {t('set.browser')}
                    </h2>
                    <p className="mt-1 text-[12.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
                      {t('set.browserDesc')}
                    </p>
                  </div>

                  <div>
                    <div className="mb-2.5 text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                      {t('set.browserBuiltinSection')}
                    </div>
                    <div
                      className="rounded-2xl"
                      style={{ backgroundColor: 'var(--hh-card)', border: '1px solid var(--hh-border)' }}
                    >
                      <div className="flex items-center justify-between gap-4 px-4 py-3.5">
                        <div>
                          <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                            {t('set.linkOpenMode')}
                          </div>
                          <div className="mt-0.5 text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
                            {t('set.linkOpenModeDesc')}
                          </div>
                        </div>
                        <SegmentedPill
                          value={config.browser.linkOpenMode}
                          options={[
                            { value: 'external', label: t('set.externalBrowser') },
                            { value: 'builtin', label: t('set.builtinBrowser') }
                          ]}
                          onChange={(v) =>
                            void onUpdateConfig({
                              browser: { ...config.browser, linkOpenMode: v as LinkOpenMode }
                            })
                          }
                        />
                      </div>

                      <div
                        className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5"
                        style={{ borderTop: '1px solid var(--hh-divider)' }}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                            {t('set.downloadDir')}
                          </div>
                          <div className="mt-0.5 text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
                            {t('set.downloadDirDesc')}
                          </div>
                          <div
                            className="hh-code-font mt-1 truncate text-[11.5px]"
                            style={{ color: 'var(--hh-fg)' }}
                            title={config.browser.downloadDir}
                          >
                            {config.browser.downloadDir}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            const nextCfg = await window.halfHarness.pickBrowserDownloadDir();
                            if (nextCfg) {
                              void onUpdateConfig({ browser: nextCfg.browser });
                              setNotice(`${t('set.downloadDir')}: ${nextCfg.browser.downloadDir}`);
                            }
                          }}
                          className="hh-btn-secondary shrink-0 px-3 py-1.5 text-[12px]"
                        >
                          {t('set.change')}…
                        </button>
                      </div>

                      <div
                        className="px-4 py-3.5"
                        style={{ borderTop: '1px solid var(--hh-divider)' }}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                              {t('set.browsingData')}
                            </div>
                            <div className="mt-0.5 text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
                              {t('set.browsingDataDesc')}
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                const nextOpen = !browserCookiesOpen;
                                setBrowserCookiesOpen(nextOpen);
                                if (nextOpen) void loadBrowserCookies();
                              }}
                              className="hh-btn-secondary px-3 py-1 text-[12px]"
                            >
                              {t('set.manage')}
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                await window.halfHarness.clearBrowserAllData();
                                setBrowserCookies([]);
                                setNotice(`${t('set.browsingData')} ✓`);
                              }}
                              className="hh-btn-secondary px-3 py-1 text-[12px]"
                              style={{ color: 'var(--hh-red)' }}
                            >
                              {t('set.clear')}
                            </button>
                          </div>
                        </div>

                        {browserCookiesOpen && (
                          <div
                            className="mt-3 max-h-44 overflow-y-auto rounded-xl p-2"
                            style={{
                              backgroundColor: 'var(--hh-well)',
                              border: '1px solid var(--hh-border)'
                            }}
                          >
                            {browserCookies.length === 0 ? (
                              <div
                                className="py-4 text-center text-[11.5px]"
                                style={{ color: 'var(--hh-fg-muted)' }}
                              >
                                {t('set.noCookies')}
                              </div>
                            ) : (
                              browserCookies.map((site, idx) => (
                                <div
                                  key={site.domain}
                                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-[12px]"
                                  style={{
                                    borderTop: idx > 0 ? '1px solid var(--hh-divider)' : undefined
                                  }}
                                >
                                  <span className="hh-code-font truncate" style={{ color: 'var(--hh-fg)' }}>
                                    {site.domain}
                                    <span className="ml-2 text-[11px]" style={{ color: 'var(--hh-fg-subtle)' }}>
                                      ({site.count})
                                    </span>
                                  </span>
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      const next = await window.halfHarness.clearBrowserDomainCookies(
                                        site.domain
                                      );
                                      setBrowserCookies(next);
                                    }}
                                    className="rounded-md p-1 transition hover:bg-red-500/10"
                                    style={{ color: 'var(--hh-red)' }}
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              ))
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  <div>
                    <div className="mb-2.5 text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                      {t('set.browserAgentSection')}
                    </div>
                    <div
                      className="rounded-2xl px-4 py-3.5"
                      style={{ backgroundColor: 'var(--hh-card)', border: '1px solid var(--hh-border)' }}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                            {t('set.browserRules')}
                          </div>
                          <div className="mt-0.5 text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
                            {t('set.browserRulesDesc')}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setBrowserRulesOpen((v) => !v)}
                          className="hh-btn-secondary shrink-0 px-3 py-1 text-[12px]"
                        >
                          {browserRulesOpen ? t('set.done') : t('set.edit')}
                        </button>
                      </div>

                      {browserRulesOpen && (
                        <div className="mt-3.5 grid grid-cols-1 gap-3 text-[12px] sm:grid-cols-2">
                          <div className="space-y-1.5">
                            <div className="font-medium" style={{ color: 'var(--hh-fg)' }}>
                              {t('set.allowUrls')}
                            </div>
                            <textarea
                              rows={4}
                              value={config.browser.allowUrlPatterns.join('\n')}
                              onChange={(e) =>
                                void onUpdateConfig({
                                  browser: {
                                    ...config.browser,
                                    allowUrlPatterns: e.target.value
                                      .split(/\r?\n/)
                                      .map((s) => s.trim())
                                      .filter(Boolean)
                                  }
                                })
                              }
                              placeholder="localhost&#10;127.0.0.1&#10;*.github.com"
                              className="hh-code-font w-full rounded-xl p-2.5 text-[11.5px] leading-5 outline-none"
                              style={inputStyle}
                            />
                          </div>
                          <div className="space-y-1.5">
                            <div className="font-medium" style={{ color: 'var(--hh-red)' }}>
                              {t('set.denyUrls')}
                            </div>
                            <textarea
                              rows={4}
                              value={config.browser.denyUrlPatterns.join('\n')}
                              onChange={(e) =>
                                void onUpdateConfig({
                                  browser: {
                                    ...config.browser,
                                    denyUrlPatterns: e.target.value
                                      .split(/\r?\n/)
                                      .map((s) => s.trim())
                                      .filter(Boolean)
                                  }
                                })
                              }
                              placeholder="*bank*&#10;*paypal*&#10;*stripe.com/checkout*"
                              className="hh-code-font w-full rounded-xl p-2.5 text-[11.5px] leading-5 outline-none"
                              style={inputStyle}
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* TAB: PLUGINS & MCP (HTTP + Stdio) */}
              {tab === 'mcp' && (
                <div className="space-y-5">
                  <div className="flex flex-wrap items-start justify-between gap-3 pr-10">
                    <div>
                      <h2 className="text-[18px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
                        {t('set.mcp')}
                      </h2>
                      <p className="mt-1 text-[12.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
                        {t('set.mcpDesc')}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleImportLocal()}
                        className="hh-btn-secondary px-3 py-1.5 text-[11.5px]"
                        style={{ color: 'var(--hh-accent)' }}
                      >
                        <Download className="h-3.5 w-3.5" />
                        一键导入本机 MCP
                      </button>
                      <button
                        type="button"
                        onClick={() => addMcp('http')}
                        className="hh-btn-secondary px-3 py-1.5 text-[11.5px]"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        HTTP MCP
                      </button>
                      <button
                        type="button"
                        onClick={() => addMcp('stdio')}
                        className="hh-btn-secondary px-3 py-1.5 text-[11.5px]"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Stdio MCP
                      </button>
                    </div>
                  </div>

                  {config.mcpServers.length === 0 ? (
                    <div
                      className="rounded-2xl p-10 text-center text-[12.5px]"
                      style={{
                        backgroundColor: 'var(--hh-well)',
                        border: '1px dashed var(--hh-border-strong)',
                        color: 'var(--hh-fg-muted)'
                      }}
                    >
                      尚未配置 MCP 服务。点击右上角「一键导入本机 MCP」可自动读取 GDBox、Claude Code 或 Codex 的 HTTP 与 Stdio 服务配置。
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {config.mcpServers.map((srv) => {
                        const transport = srv.transport ?? (srv.command && !srv.url ? 'stdio' : 'http');
                        return (
                          <div
                            key={srv.id}
                            className="space-y-2 rounded-2xl p-3.5 text-[12px]"
                            style={{ backgroundColor: 'var(--hh-well)', border: '1px solid var(--hh-border)' }}
                          >
                            <div className="flex flex-wrap items-center gap-2">
                              <ToggleSwitch
                                checked={srv.enabled}
                                onChange={(v) => updateMcp(srv.id, { enabled: v })}
                              />
                              <input
                                value={srv.name}
                                onChange={(e) => updateMcp(srv.id, { name: e.target.value })}
                                className="hh-code-font w-36 rounded-xl px-2.5 py-1.5 outline-none"
                                style={inputStyle}
                              />
                              <SegmentedPill
                                value={transport}
                                options={[
                                  { value: 'http', label: 'HTTP' },
                                  { value: 'stdio', label: 'Stdio' }
                                ]}
                                onChange={(v) =>
                                  updateMcp(srv.id, { transport: v as 'http' | 'stdio' })
                                }
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  void onUpdateConfig({
                                    mcpServers: config.mcpServers.filter((x) => x.id !== srv.id)
                                  })
                                }
                                className="hh-btn-icon ml-auto"
                                style={{ color: 'var(--hh-red)' }}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>

                            {transport === 'stdio' ? (
                              <div className="grid grid-cols-3 gap-2">
                                <input
                                  value={srv.command ?? ''}
                                  onChange={(e) => updateMcp(srv.id, { command: e.target.value })}
                                  placeholder="命令（如 npx / uvx / node）"
                                  className="hh-code-font rounded-xl px-2.5 py-1.5 outline-none"
                                  style={inputStyle}
                                />
                                <input
                                  value={(srv.args ?? []).join(' ')}
                                  onChange={(e) =>
                                    updateMcp(srv.id, {
                                      args: e.target.value.trim()
                                        ? e.target.value.trim().split(/\s+/)
                                        : []
                                    })
                                  }
                                  placeholder="参数（空格分隔，如 -y @modelcontextprotocol/server-filesystem .）"
                                  className="hh-code-font col-span-2 rounded-xl px-2.5 py-1.5 outline-none"
                                  style={inputStyle}
                                />
                              </div>
                            ) : (
                              <>
                                <input
                                  value={srv.url}
                                  onChange={(e) => updateMcp(srv.id, { url: e.target.value })}
                                  placeholder="http://127.0.0.1:17871/"
                                  className="hh-code-font w-full rounded-xl px-2.5 py-1.5 outline-none"
                                  style={inputStyle}
                                />
                                <input
                                  type="password"
                                  value={srv.headers?.Authorization ?? ''}
                                  onChange={(e) => {
                                    const auth = e.target.value.trim();
                                    updateMcp(srv.id, {
                                      headers: auth ? { ...(srv.headers ?? {}), Authorization: auth } : {}
                                    });
                                  }}
                                  placeholder="Authorization Header（可选，例如 Bearer xxx）"
                                  className="hh-code-font w-full rounded-xl px-2.5 py-1.5 outline-none"
                                  style={inputStyle}
                                />
                              </>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {editingProvider.open && (
        <ProviderEditorModal
          initial={editingProvider.endpoint}
          onSave={handleSaveProvider}
          onClose={() => setEditingProvider({ open: false, endpoint: null })}
        />
      )}
    </>
  );
};
