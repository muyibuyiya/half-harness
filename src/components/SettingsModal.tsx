import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRightLeft,
  BarChart3,
  Bell,
  BookOpen,
  Crown,
  Fingerprint,
  Folder,
  Globe,
  HardDrive,
  Keyboard,
  Mic,
  Palette,
  Plug,
  Search,
  Settings,
  Shield,
  SlidersHorizontal,
  Smartphone,
  SquareTerminal,
  Sparkles,
  X
} from 'lucide-react';
import type {
  ApiEndpointConfig,
  HarnessConfig,
  ProjectRecord,
  SkillsSnapshot,
  UpdateCheckResult
} from '../types';
import { APP_VERSION } from '../../shared/version';
import { useI18n } from '../i18n';
import { protocolShortLabel } from '../utils/reasoning';
import type { PopoverOption } from './PopoverMenu';
import { ProjectDetailTab } from './ProjectDetailTab';
import { ProviderEditorModal } from './ProviderEditorModal';
import { ShortcutsTab } from './ShortcutsTab';
import { SkillsTab } from './SkillsTab';
import { UsageTab } from './UsageTab';
import { AppearanceSettingsTab } from './settings/AppearanceSettingsTab';
import { EnsembleSettingsTab, OrchestratorSettingsTab } from './settings/CollabSettingsTabs';
import { RemoteSettingsTab } from './settings/RemoteSettingsTab';
import { RuntimeSettings } from './RuntimeControls';
import { ToggleSwitch } from './settings/shared';
import { WindowsShellSettingsCard } from './WindowsShellSettingsCard';
import { HalfSkyIcon } from './HalfSkyIcon';
import { GeneralSettingsTab } from './settings/GeneralSettingsTab';
import { AssistSettingsTab } from './settings/AssistantSettings';
import { McpSettingsTab } from './settings/McpSettingsTab';
import { ModelsSettingsTab } from './settings/ModelsSettingsTab';
import { ModelVerifyTab } from './settings/ModelVerifyTab';
import { NotificationsSettingsTab } from './settings/NotificationsSettingsTab';
import { PromptsSettingsTab } from './settings/PromptsSettingsTab';
import { BrowserSettingsTab, PermissionsSettingsTab } from './settings/SecurityBrowserTabs';
import { StorageSettingsTab } from './settings/StorageSettingsTab';
import { VoiceSettingsTab } from './settings/VoiceSettingsTab';
import type { SettingsTab } from './settings/shared';

export type { SettingsTab };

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
  initialUpdateCheck?: UpdateCheckResult | null;
  onUpdateFound?: (res: UpdateCheckResult) => void;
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
  const { t, locale } = useI18n();
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [remote,setRemote]=useState(false);
  useEffect(()=>{void window.halfHarness.remotePanel('available').then(setRemote).catch(()=>setRemote(false))},[]);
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
          { id: 'voice' as SettingsTab, label: locale === 'en-US' ? 'Voice' : locale === 'ja-JP' ? '音声' : locale === 'zh-TW' ? '語音' : '语音', icon: Mic, keywords: '语音 麦克风 听写 whisper 离线 voice mic speech' },
          { id: 'shortcuts' as SettingsTab, label: t('set.shortcuts'), icon: Keyboard, keywords: '快捷键 搜索 录制 自定义 导航 shortcuts' },
          { id: 'notifications' as SettingsTab, label: t('set.notifications'), icon: Bell, keywords: '通知 提示音 音量 系统弹窗 notifications' }
        ]
      },
      {
        title: locale === 'en-US' ? 'Models & Usage' : locale === 'ja-JP' ? 'モデルと使用量' : locale === 'zh-TW' ? '模型與用量' : '模型与用量',
        items: [
          { id: 'models' as SettingsTab, label: t('set.models'), icon: Sparkles, keywords: 'openai responses anthropic api 提供商 手动添加 models' },
          { id: 'usage' as SettingsTab, label: t('set.usage'), icon: BarChart3, keywords: '用量 历史 token 费用 统计 csv usage' },
          { id: 'assist' as SettingsTab, label: locale === 'en-US' ? 'AI Assist' : locale === 'ja-JP' ? 'AI アシスト' : locale === 'zh-TW' ? '智慧輔助' : '智能辅助', icon: HalfSkyIcon, keywords: '辅助模型 智能辅助 预测 视觉 识图 halfsky computer use prediction vision assist' }
        ]
      },
      {
        title: locale === 'en-US' ? 'Agents & Collab' : locale === 'ja-JP' ? 'エージェントと協調' : locale === 'zh-TW' ? '智能體與協作' : '智能体与协作',
        items: [
          { id: 'prompts' as SettingsTab, label: t('set.prompts'), icon: SlidersHorizontal, keywords: '内置提示词 方案 标准工程 代码审查 prompts' },
          { id: 'orchestrator' as SettingsTab, label: t('set.orchestrator'), icon: Crown, keywords: '编排 规划模型 执行模型 轻量 orchestrator' },
          { id: 'ensemble' as SettingsTab, label: t('set.ensemble'), icon: ArrowRightLeft, keywords: '多模型协同 分屏 总线 熔断 白板 协奏模型池 协奏建议 智能推荐 suggestions ensemble' },
          { id: 'skills' as SettingsTab, label: t('set.skills'), icon: BookOpen, keywords: 'skills commands 技能包 自定义指令 斜杠' },
          { id: 'permissions' as SettingsTab, label: t('set.permissions'), icon: Shield, keywords: '审批 只读 自动 hooks 白名单 黑名单 permissions' }
        ]
      },
      {
        title: locale === 'en-US' ? 'Tools & System' : locale === 'ja-JP' ? 'ツールとシステム' : locale === 'zh-TW' ? '工具與系統' : '工具与系统',
        items: [
          { id: 'mcp' as SettingsTab, label: t('set.mcp'), icon: Plug, keywords: 'gdbox claude codex mcp stdio 导入' },
          { id: 'browser' as SettingsTab, label: t('set.browser'), icon: Globe, keywords: '浏览器 链接 下载 cookie 规则 browser url' },
          {
            id: 'environment' as SettingsTab,
            label: '运行环境',
            icon: SquareTerminal,
            keywords: '运行环境 并发 上限 分屏 调度 后台 pwsh powershell 终端 shell'
          },
          ...(remote
            ? [
                {
                  id: 'remote' as SettingsTab,
                  label:
                    locale === 'en-US'
                      ? 'Remote Control'
                      : locale === 'ja-JP'
                        ? 'リモート操作'
                        : locale === 'zh-TW'
                          ? '遠端控制'
                          : '远程控制',
                  icon: Smartphone,
                  keywords: 'remote beta 手机 远程控制 远程访问 扫码 设备 配对 邀请码 中继 网络'
                }
              ]
            : []),
          {
            id: 'storage' as SettingsTab,
            label: locale === 'en-US' ? 'Device Storage' : locale === 'ja-JP' ? 'デバイスストレージ' : locale === 'zh-TW' ? '裝置儲存空間' : '设备存储',
            icon: HardDrive,
            keywords: '存储 空间 清理 缓存 快照 工作树 归档 storage disk cache'
          }
        ]
      },
      {
        title: locale === 'en-US' ? 'Lab & Diagnostics' : locale === 'ja-JP' ? 'ラボ・診断' : locale === 'zh-TW' ? '實驗室與診斷' : '实验室与诊断',
        items: [
          {
            id: 'verify' as SettingsTab,
            label: locale === 'en-US' ? 'Model Verification' : locale === 'ja-JP' ? 'モデル検証' : locale === 'zh-TW' ? '模型驗真' : '模型验真',
            icon: Fingerprint,
            keywords: '指纹 检测 验真 掺水 降智 替换 中转站 能力体检 fingerprint verify dubias modeltrace'
          }
        ]
      }
    ],
    [t, locale, remote]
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

  return (
    <>
      <div
        className="hh-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/28 p-6 backdrop-blur-xs"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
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

              {tab === 'environment' && (
                <div className="space-y-6">
                  <div className="pr-10">
                    <h2 className="text-[18px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
                      运行环境
                    </h2>
                    <p className="mt-1 text-[12.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
                      管理后台推理调度并发上限、关闭提醒及本机运行态扩展能力。
                    </p>
                  </div>
                  <div
                    className="overflow-hidden rounded-2xl"
                    style={{
                      backgroundColor: 'var(--hh-card)',
                      border: '1px solid var(--hh-border)'
                    }}
                  >
                    <RuntimeSettings
                      Toggle={ToggleSwitch}
                      config={config}
                      update={onUpdateConfig}
                    />
                  </div>
                  <WindowsShellSettingsCard config={config} onUpdateConfig={onUpdateConfig} />
                </div>
              )}
              {tab === 'remote' && remote && <RemoteSettingsTab />}
              {tab === 'general' && (
                <GeneralSettingsTab
                  config={config}
                  initialUpdateCheck={initialUpdateCheck}
                  onUpdateConfig={onUpdateConfig}
                  onOpenProjectFolder={onOpenProjectFolder}
                  onUpdateFound={onUpdateFound}
                  onReopenOnboarding={onReopenOnboarding}
                  onClose={onClose}
                  onNotice={setNotice}
                />
              )}

              {tab === 'appearance' && (
                <AppearanceSettingsTab config={config} onUpdateConfig={onUpdateConfig} />
              )}

              {tab === 'voice' && (
                <VoiceSettingsTab config={config} onUpdateConfig={onUpdateConfig} />
              )}

              {tab === 'shortcuts' && (
                <ShortcutsTab
                  shortcuts={config.shortcuts}
                  sendShortcut={config.sendShortcut}
                  onUpdate={(next) => void onUpdateConfig({ shortcuts: next })}
                />
              )}

              {tab === 'notifications' && (
                <NotificationsSettingsTab config={config} onUpdateConfig={onUpdateConfig} />
              )}

              {tab === 'models' && (
                <ModelsSettingsTab
                  config={config}
                  catalogInfo={catalogInfo}
                  syncingCatalog={syncingCatalog}
                  securityStatus={securityStatus}
                  onUpdateConfig={onUpdateConfig}
                  onOpenEditor={(endpoint) => setEditingProvider({ open: true, endpoint })}
                  onRemoveEndpoint={removeEndpoint}
                  onSyncCatalog={() => void handleSyncCatalog()}
                />
              )}

              {tab === 'assist' && (
                <AssistSettingsTab config={config} update={onUpdateConfig} />
              )}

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

              {tab === 'skills' && (
                <SkillsTab
                  hasWorkspace={Boolean(config.workspaceDir)}
                  onChanged={onSkillsChanged}
                  onNotice={setNotice}
                />
              )}

              {tab === 'prompts' && (
                <PromptsSettingsTab config={config} onUpdateConfig={onUpdateConfig} />
              )}

              {tab === 'orchestrator' && (
                <OrchestratorSettingsTab
                  config={config}
                  allEnabledModelOptions={allEnabledModelOptions}
                  onUpdateConfig={onUpdateConfig}
                />
              )}

              {tab === 'ensemble' && (
                <EnsembleSettingsTab config={config} onUpdateConfig={onUpdateConfig} />
              )}

              {tab === 'permissions' && (
                <PermissionsSettingsTab config={config} onUpdateConfig={onUpdateConfig} />
              )}

              {tab === 'browser' && (
                <BrowserSettingsTab
                  config={config}
                  onUpdateConfig={onUpdateConfig}
                  onNotice={setNotice}
                />
              )}

              {tab === 'mcp' && (
                <McpSettingsTab
                  config={config}
                  onUpdateConfig={onUpdateConfig}
                  onImportLocalMcp={onImportLocalMcp}
                  onNotice={setNotice}
                />
              )}

              {tab === 'storage' && (
                <StorageSettingsTab
                  config={config}
                  onUpdateConfig={onUpdateConfig}
                  onNotice={setNotice}
                />
              )}

              {tab === 'verify' && <ModelVerifyTab config={config} onNotice={setNotice} />}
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
