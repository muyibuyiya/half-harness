import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowRight,
  BookOpen,
  Brain,
  Check,
  Code2,
  Database,
  ExternalLink,
  FolderPlus,
  GitBranch,
  Globe,
  Layers,
  Plug,
  Plus,
  RefreshCw,
  Search,
  Shield,
  Sparkles,
  Trash2,
  X
} from 'lucide-react';
import { useI18n } from '../i18n';
import type {
  ExternalPluginCandidate,
  InstalledPluginRecord,
  MarketplacePluginItem,
  McpStatusItem,
  PluginComponentStats,
  PluginSourceKind,
  SkillsSnapshot
} from '../types';

const SOURCE_LABELS: Record<PluginSourceKind, { label: string; bg: string; fg: string }> = {
  marketplace: { label: '市场', bg: 'var(--hh-accent-soft)', fg: 'var(--hh-accent)' },
  antigravity: { label: 'Antigravity', bg: 'rgba(59, 130, 246, 0.14)', fg: '#2563eb' },
  claude: { label: 'Claude Code', bg: 'rgba(217, 119, 87, 0.16)', fg: '#c85a35' },
  codex: { label: 'Codex', bg: 'rgba(16, 163, 127, 0.14)', fg: '#0f8a6c' },
  cursor: { label: 'Cursor', bg: 'rgba(139, 92, 246, 0.14)', fg: '#7c3aed' },
  local: { label: '本地目录', bg: 'var(--hh-well)', fg: 'var(--hh-fg-secondary)' }
};

function renderPluginIcon(icon?: string): React.ReactNode {
  const cls = 'h-5 w-5';
  switch (icon) {
    case 'book':
      return <BookOpen className={cls} style={{ color: '#2563eb' }} />;
    case 'globe':
      return <Globe className={cls} style={{ color: '#0ea5e9' }} />;
    case 'brain':
      return <Brain className={cls} style={{ color: '#8b5cf6' }} />;
    case 'git':
      return <GitBranch className={cls} style={{ color: '#10b981' }} />;
    case 'database':
      return <Database className={cls} style={{ color: '#f59e0b' }} />;
    case 'code':
      return <Code2 className={cls} style={{ color: '#6366f1' }} />;
    case 'shield':
      return <Shield className={cls} style={{ color: '#ef4444' }} />;
    case 'sparkles':
      return <Sparkles className={cls} style={{ color: '#ec4899' }} />;
    default:
      return <Plug className={cls} style={{ color: 'var(--hh-accent)' }} />;
  }
}

function formatStatsPills(stats: PluginComponentStats): string[] {
  const out: string[] = [];
  if (stats.skills > 0) out.push(`${stats.skills} 技能`);
  if (stats.commands > 0) out.push(`${stats.commands} 指令`);
  if (stats.mcpServers > 0) out.push(`${stats.mcpServers} MCP`);
  if (stats.rules > 0) out.push(`${stats.rules} 规则`);
  if ((stats.tools ?? 0) > 0) out.push(`${stats.tools} 自定义工具`);
  if ((stats.panels ?? 0) > 0) out.push(`${stats.panels} UI 面板`);
  return out;
}

export const PluginsView: React.FC<{
  onPluginsUpdated: (res: {
    installed: InstalledPluginRecord[];
    mcpStatus: McpStatusItem[];
    skills: SkillsSnapshot;
  }) => void;
  onOpenFolder: (dirPath: string) => void;
  onOpenMcpSettings: () => void;
  onOpenPluginPanel?: (pluginId: string) => void;
  onToast: (msg: string) => void;
}> = ({ onPluginsUpdated, onOpenFolder, onOpenMcpSettings, onOpenPluginPanel, onToast }) => {
  const { t } = useI18n();
  const [subTab, setSubTab] = useState<'marketplace' | 'external' | 'installed'>('marketplace');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [selectedSource, setSelectedSource] = useState<'all' | ExternalPluginCandidate['source']>('all');
  const [externalNoticeDismissed, setExternalNoticeDismissed] = useState(false);
  const [detailItem, setDetailItem] = useState<MarketplacePluginItem | null>(null);
  const [search, setSearch] = useState('');
  const [installed, setInstalled] = useState<InstalledPluginRecord[]>([]);
  const [marketplace, setMarketplace] = useState<MarketplacePluginItem[]>([]);
  const [external, setExternal] = useState<ExternalPluginCandidate[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadAll = async () => {
    setLoading(true);
    try {
      const data = await window.halfHarness.listPlugins();
      setInstalled(data.installed);
      setMarketplace(data.marketplace);
      setExternal(data.external);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const installedMarketplaceIds = useMemo(
    () => new Set(installed.map((i) => i.marketplaceId).filter(Boolean)),
    [installed]
  );

  const q = search.trim().toLowerCase();

  const allCategoryNames = useMemo(() => {
    const names: string[] = [];
    for (const m of marketplace) {
      if (!names.includes(m.category)) names.push(m.category);
    }
    return names;
  }, [marketplace]);

  const filteredMarketplace = useMemo(
    () =>
      marketplace.filter(
        (m) =>
          (selectedCategory === 'all' || m.category === selectedCategory) &&
          (!q ||
            m.name.toLowerCase().includes(q) ||
            m.description.toLowerCase().includes(q) ||
            m.category.toLowerCase().includes(q) ||
            m.tags.some((t) => t.toLowerCase().includes(q)))
      ),
    [marketplace, q, selectedCategory]
  );

  // Deduplicate same-name external candidates across harnesses (e.g. sprite-stacking in AGY & Codex)
  const groupedExternal = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        primary: ExternalPluginCandidate;
        variants: ExternalPluginCandidate[];
        sources: ExternalPluginCandidate['source'][];
        anyInstalled: boolean;
      }
    >();
    for (const cand of external) {
      const key = cand.name.trim().toLowerCase();
      const existing = map.get(key);
      if (!existing) {
        map.set(key, {
          key,
          primary: cand,
          variants: [cand],
          sources: [cand.source],
          anyInstalled: cand.alreadyInstalled
        });
      } else {
        existing.variants.push(cand);
        if (!existing.sources.includes(cand.source)) existing.sources.push(cand.source);
        if (cand.alreadyInstalled) existing.anyInstalled = true;
      }
    }
    return Array.from(map.values());
  }, [external]);

  const availableExternalSources = useMemo(() => {
    const set = new Set<ExternalPluginCandidate['source']>();
    for (const e of external) set.add(e.source);
    return Array.from(set);
  }, [external]);

  const filteredExternalGroups = useMemo(
    () =>
      groupedExternal.filter((g) => {
        if (selectedSource !== 'all' && !g.sources.includes(selectedSource)) return false;
        if (!q) return true;
        return (
          g.primary.name.toLowerCase().includes(q) ||
          g.primary.description.toLowerCase().includes(q) ||
          g.sources.some((s) => s.toLowerCase().includes(q) || SOURCE_LABELS[s].label.toLowerCase().includes(q))
        );
      }),
    [groupedExternal, selectedSource, q]
  );

  const unmountedExternalCount = useMemo(
    () => groupedExternal.filter((g) => !g.anyInstalled).length,
    [groupedExternal]
  );

  const filteredInstalled = useMemo(
    () =>
      installed.filter(
        (i) =>
          !q ||
          i.name.toLowerCase().includes(q) ||
          i.description.toLowerCase().includes(q) ||
          i.source.toLowerCase().includes(q)
      ),
    [installed, q]
  );

  const featured = useMemo(() => marketplace.find((m) => m.featured) ?? marketplace[0], [marketplace]);
  const showHero = Boolean(featured && !q && selectedCategory === 'all');

  const categories = useMemo(() => {
    const map = new Map<string, MarketplacePluginItem[]>();
    for (const item of filteredMarketplace) {
      if (showHero && featured && item.id === featured.id) continue;
      const list = map.get(item.category) ?? [];
      list.push(item);
      map.set(item.category, list);
    }
    return Array.from(map.entries());
  }, [filteredMarketplace, showHero, featured]);

  const handleInstallMarketplace = async (item: MarketplacePluginItem) => {
    setBusyId(item.id);
    try {
      const res = await window.halfHarness.installMarketplacePlugin(item.id);
      setInstalled(res.installed);
      onPluginsUpdated(res);
      onToast(`已安装插件「${item.name}」`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : '安装插件失败');
    } finally {
      setBusyId(null);
    }
  };

  const handleMountExternal = async (cand: ExternalPluginCandidate) => {
    setBusyId(cand.id);
    try {
      const res = await window.halfHarness.mountPluginDirectory({
        dirPath: cand.dirPath,
        source: cand.source,
        name: cand.name
      });
      if (res) {
        setInstalled(res.installed);
        setExternal((prev) =>
          prev.map((x) => (x.id === cand.id ? { ...x, alreadyInstalled: true } : x))
        );
        onPluginsUpdated(res);
        onToast(`已兼容挂载「${cand.name}」`);
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : '挂载失败');
    } finally {
      setBusyId(null);
    }
  };

  const handlePickLocalDir = async () => {
    setBusyId('__local__');
    try {
      const res = await window.halfHarness.mountPluginDirectory();
      if (res) {
        setInstalled(res.installed);
        onPluginsUpdated(res);
        setSubTab('installed');
        onToast('已添加本地插件目录');
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : '添加失败');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggle = async (plugin: InstalledPluginRecord, nextEnabled: boolean) => {
    setBusyId(plugin.id);
    try {
      const res = await window.halfHarness.togglePlugin(plugin.id, nextEnabled);
      setInstalled(res.installed);
      onPluginsUpdated(res);
      onToast(nextEnabled ? `已启用「${plugin.name}」` : `已停用「${plugin.name}」`);
    } finally {
      setBusyId(null);
    }
  };

  const handleUninstall = async (plugin: InstalledPluginRecord) => {
    setBusyId(plugin.id);
    try {
      const res = await window.halfHarness.uninstallPlugin(plugin.id);
      setInstalled(res.installed);
      onPluginsUpdated(res);
      void loadAll();
      onToast(`已移除插件「${plugin.name}」`);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="mx-auto w-full max-w-[920px] px-8 py-7">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[20px] font-semibold tracking-tight" style={{ color: 'var(--hh-fg)' }}>
            {t('plg.title')}
          </h1>
          <p className="mt-0.5 text-[12.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
            {t('plg.subtitle')}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="hh-segmented p-0.5 text-[12px]">
            <button
              type="button"
              data-active={subTab === 'marketplace'}
              onClick={() => setSubTab('marketplace')}
              className="hh-segmented-item px-3.5 py-1"
            >
              {t('plg.marketplace')}
            </button>
            <button
              type="button"
              data-active={subTab === 'external'}
              onClick={() => setSubTab('external')}
              className="hh-segmented-item px-3.5 py-1"
            >
              本机兼容{groupedExternal.length > 0 ? ` (${groupedExternal.length})` : ''}
            </button>
            <button
              type="button"
              data-active={subTab === 'installed'}
              onClick={() => setSubTab('installed')}
              className="hh-segmented-item px-3.5 py-1"
            >
              {t('plg.installed')}{installed.length > 0 ? ` (${installed.length})` : ''}
            </button>
          </div>

          <button
            type="button"
            disabled={busyId === '__local__'}
            onClick={() => void handlePickLocalDir()}
            className="hh-btn-secondary px-3.5 py-1.5 text-[12px]"
          >
            <FolderPlus className="h-3.5 w-3.5" />
            {t('plg.localDir')}
          </button>
        </div>
      </div>

      {/* Search Bar */}
      <div className="mt-5 flex items-center gap-2">
        <div
          className="flex flex-1 items-center gap-2 rounded-full px-3.5 py-2"
          style={{
            backgroundColor: 'var(--hh-well)',
            border: '1px solid var(--hh-border)'
          }}
        >
          <Search className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--hh-fg-subtle)' }} />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('plg.searchPlaceholder')}
            className="w-full bg-transparent text-[13px] outline-none"
            style={{ color: 'var(--hh-fg)' }}
          />
        </div>
        <button
          type="button"
          onClick={() => void loadAll()}
          title={t('plg.refresh')}
          className="hh-btn-secondary px-3 py-2 text-[12px]"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          {t('plg.refresh')}
        </button>
      </div>

      {subTab === 'marketplace' ? (
        <div className="mt-5 space-y-6">
          {/* Category Filter Pills */}
          {allCategoryNames.length > 1 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSelectedCategory('all')}
                className="rounded-full px-3 py-1 text-[12px] font-medium transition"
                style={{
                  backgroundColor: selectedCategory === 'all' ? 'var(--hh-accent-soft)' : 'var(--hh-well)',
                  color: selectedCategory === 'all' ? 'var(--hh-accent)' : 'var(--hh-fg-secondary)',
                  border:
                    selectedCategory === 'all'
                      ? '1px solid var(--hh-accent)'
                      : '1px solid var(--hh-border)'
                }}
              >
                全部
              </button>
              {allCategoryNames.map((catName) => {
                const active = selectedCategory === catName;
                return (
                  <button
                    key={catName}
                    type="button"
                    onClick={() => setSelectedCategory(catName)}
                    className="rounded-full px-3 py-1 text-[12px] font-medium transition"
                    style={{
                      backgroundColor: active ? 'var(--hh-accent-soft)' : 'var(--hh-well)',
                      color: active ? 'var(--hh-accent)' : 'var(--hh-fg-secondary)',
                      border: active ? '1px solid var(--hh-accent)' : '1px solid var(--hh-border)'
                    }}
                  >
                    {catName}
                  </button>
                );
              })}
            </div>
          )}

          {/* Featured Hero Banner */}
          {showHero && featured && (
            <div
              className="grid grid-cols-1 items-center gap-5 overflow-hidden rounded-[22px] p-5 sm:grid-cols-12"
              style={{
                background:
                  'linear-gradient(135deg, rgba(47, 117, 195, 0.08) 0%, rgba(139, 92, 246, 0.08) 55%, rgba(16, 185, 129, 0.07) 100%)',
                border: '1px solid var(--hh-border)'
              }}
            >
              <div className="flex items-center justify-center gap-3 sm:col-span-4">
                {(['book', 'globe', 'brain', 'code'] as const).map((ic, idx) => (
                  <div
                    key={ic}
                    className="flex h-11 w-11 items-center justify-center rounded-2xl shadow-sm"
                    style={{
                      backgroundColor: 'var(--hh-card)',
                      border: '1px solid var(--hh-border)',
                      transform: idx % 2 === 0 ? 'translateY(-3px)' : 'translateY(5px)'
                    }}
                  >
                    {renderPluginIcon(ic)}
                  </div>
                ))}
              </div>
              <div className="sm:col-span-8">
                <div className="flex items-center gap-2">
                  <span
                    className="text-[11px] font-semibold uppercase tracking-wider"
                    style={{ color: 'var(--hh-accent)' }}
                  >
                    {t('plg.featured')}
                  </span>
                  <div className="flex flex-wrap gap-1">
                    {featured.tags.map((tag) => (
                      <span
                        key={tag}
                        className="whitespace-nowrap rounded-full px-2 py-0.5 text-[10px]"
                        style={{ backgroundColor: 'var(--hh-card)', color: 'var(--hh-fg-muted)' }}
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                </div>
                <div className="mt-1 text-[17px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
                  {featured.name}
                </div>
                <p className="mt-1 text-[12.5px] leading-5" style={{ color: 'var(--hh-fg-muted)' }}>
                  {featured.description}
                </p>
                <div className="mt-3.5 flex items-center gap-2">
                  {installedMarketplaceIds.has(featured.id) ? (
                    <button
                      type="button"
                      onClick={() => setSubTab('installed')}
                      className="hh-btn-secondary px-4 py-1.5 text-[12.5px]"
                      style={{ color: 'var(--hh-green)' }}
                    >
                      <Check className="h-3.5 w-3.5" />
                      {t('plg.added')}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={busyId === featured.id}
                      onClick={() => void handleInstallMarketplace(featured)}
                      className="hh-btn-primary px-4 py-1.5 text-[12.5px]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {busyId === featured.id ? '…' : t('plg.add')}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onOpenMcpSettings}
                    className="hh-btn-secondary px-3.5 py-1.5 text-[12px]"
                  >
                    {t('plg.manageMcp')}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Subtle Single-Line Notice for Local Compatible Plugins */}
          {!q && !externalNoticeDismissed && unmountedExternalCount > 0 && (
            <div
              className="flex items-center justify-between gap-3 rounded-2xl px-4 py-2.5 text-[12px]"
              style={{
                backgroundColor: 'var(--hh-well)',
                border: '1px solid var(--hh-border)'
              }}
            >
              <div className="flex min-w-0 items-center gap-2" style={{ color: 'var(--hh-fg-secondary)' }}>
                <Plug className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--hh-accent)' }} />
                <span className="truncate">
                  检测到本机 {unmountedExternalCount} 个来自{' '}
                  {availableExternalSources.map((s) => SOURCE_LABELS[s].label).join(' / ')} 的兼容扩展
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setSubTab('external')}
                  className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11.5px] font-medium transition hover:opacity-90"
                  style={{ backgroundColor: 'var(--hh-accent-soft)', color: 'var(--hh-accent)' }}
                >
                  <span>前往挂载</span>
                  <ArrowRight className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  title="暂不提示"
                  onClick={() => setExternalNoticeDismissed(true)}
                  className="rounded-md p-1 opacity-55 transition hover:opacity-100"
                  style={{ color: 'var(--hh-fg-muted)' }}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Categorized Marketplace Shelves */}
          {categories.length === 0 ? (
            <div
              className="rounded-2xl p-10 text-center text-[12.5px]"
              style={{
                backgroundColor: 'var(--hh-well)',
                border: '1px dashed var(--hh-border-strong)',
                color: 'var(--hh-fg-muted)'
              }}
            >
              没有匹配「{search}」的市场插件
              {groupedExternal.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSubTab('external')}
                  className="ml-2 font-medium hover:underline"
                  style={{ color: 'var(--hh-accent)' }}
                >
                  查看本机兼容扩展 →
                </button>
              )}
            </div>
          ) : (
            categories.map(([cat, items]) => (
              <div key={cat}>
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="text-[14px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
                    {cat}
                  </h2>
                  <span className="text-[11px]" style={{ color: 'var(--hh-fg-subtle)' }}>
                    {items.length} 项
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {items.map((item) => {
                    const isAdded = installedMarketplaceIds.has(item.id);
                    return (
                      <div
                        key={item.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => setDetailItem(item)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setDetailItem(item);
                          }
                        }}
                        className="group flex cursor-pointer items-start justify-between gap-3 rounded-2xl p-3.5 transition"
                        style={{
                          backgroundColor: 'var(--hh-card)',
                          border: '1px solid var(--hh-border)'
                        }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.borderColor = 'var(--hh-border-strong)';
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.borderColor = 'var(--hh-border)';
                        }}
                      >
                        <div className="flex min-w-0 flex-1 items-start gap-3">
                          <div
                            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
                            style={{
                              backgroundColor: 'var(--hh-well)',
                              border: '1px solid var(--hh-divider)'
                            }}
                          >
                            {renderPluginIcon(item.icon)}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div
                              className="truncate text-[13.5px] font-semibold"
                              style={{ color: 'var(--hh-fg)' }}
                              title={item.name}
                            >
                              {item.name}
                            </div>
                            <p
                              className="mt-1 line-clamp-2 text-[11.5px] leading-4"
                              style={{ color: 'var(--hh-fg-muted)' }}
                            >
                              {item.description}
                            </p>
                            {item.tags.length > 0 && (
                              <div className="mt-2 flex flex-wrap gap-1">
                                {item.tags.map((tag) => (
                                  <span
                                    key={tag}
                                    className="whitespace-nowrap rounded-full px-2 py-0.5 text-[10px]"
                                    style={{ backgroundColor: 'var(--hh-well)', color: 'var(--hh-fg-secondary)' }}
                                  >
                                    {tag}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>

                        {isAdded ? (
                          <span
                            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full"
                            title="已安装"
                            style={{ backgroundColor: 'var(--hh-green-bg)', color: 'var(--hh-green)' }}
                          >
                            <Check className="h-4 w-4" />
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={busyId === item.id}
                            title={`添加 ${item.name}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleInstallMarketplace(item);
                            }}
                            className="hh-btn-icon h-8 w-8 shrink-0"
                          >
                            <Plus className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>
      ) : subTab === 'external' ? (
        /* Local Compatible Extensions Tab (Deduplicated across AGY / Claude Code / Codex / Cursor) */
        <div className="mt-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
              {t('plg.externalDesc')}（同名扩展已自动聚合去重）
            </p>
            {availableExternalSources.length > 1 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setSelectedSource('all')}
                  className="rounded-full px-2.5 py-0.5 text-[11.5px] font-medium transition"
                  style={{
                    backgroundColor: selectedSource === 'all' ? 'var(--hh-accent-soft)' : 'var(--hh-well)',
                    color: selectedSource === 'all' ? 'var(--hh-accent)' : 'var(--hh-fg-secondary)',
                    border:
                      selectedSource === 'all'
                        ? '1px solid var(--hh-accent)'
                        : '1px solid var(--hh-border)'
                  }}
                >
                  全部来源
                </button>
                {availableExternalSources.map((src) => {
                  const active = selectedSource === src;
                  const meta = SOURCE_LABELS[src];
                  return (
                    <button
                      key={src}
                      type="button"
                      onClick={() => setSelectedSource(src)}
                      className="rounded-full px-2.5 py-0.5 text-[11.5px] font-medium transition"
                      style={{
                        backgroundColor: active ? meta.bg : 'var(--hh-well)',
                        color: active ? meta.fg : 'var(--hh-fg-secondary)',
                        border: active ? `1px solid ${meta.fg}` : '1px solid var(--hh-border)'
                      }}
                    >
                      {meta.label}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {filteredExternalGroups.length === 0 ? (
            <div
              className="rounded-2xl p-12 text-center"
              style={{
                backgroundColor: 'var(--hh-well)',
                border: '1px dashed var(--hh-border-strong)'
              }}
            >
              <Plug className="mx-auto mb-2.5 h-6 w-6 opacity-45" style={{ color: 'var(--hh-fg-muted)' }} />
              <div className="text-[13.5px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                未检测到可挂载的本机扩展
              </div>
              <p className="mt-1 text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
                你也可以点击右上角「{t('plg.localDir')}」手动选择任意技能或插件目录。
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {filteredExternalGroups.map((group) => {
                const targetCand =
                  selectedSource !== 'all'
                    ? group.variants.find((v) => v.source === selectedSource) ?? group.primary
                    : group.primary;
                const pills = formatStatsPills(targetCand.stats);
                return (
                  <div
                    key={group.key}
                    className="flex items-start justify-between gap-3 rounded-2xl p-3.5 transition"
                    style={{
                      backgroundColor: 'var(--hh-card)',
                      border: '1px solid var(--hh-border)'
                    }}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13.5px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
                        {targetCand.name}
                      </div>
                      <div className="mt-1 line-clamp-2 text-[11.5px] leading-4" style={{ color: 'var(--hh-fg-muted)' }}>
                        {targetCand.description}
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-1">
                        {group.sources.map((src) => {
                          const badge = SOURCE_LABELS[src];
                          return (
                            <span
                              key={src}
                              className="whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-medium"
                              style={{ backgroundColor: badge.bg, color: badge.fg }}
                            >
                              {badge.label}
                            </span>
                          );
                        })}
                        {pills.map((p) => (
                          <span
                            key={p}
                            className="whitespace-nowrap rounded-full px-2 py-0.5 text-[10px]"
                            style={{ backgroundColor: 'var(--hh-well)', color: 'var(--hh-fg-secondary)' }}
                          >
                            {p}
                          </span>
                        ))}
                      </div>
                    </div>

                    {group.anyInstalled ? (
                      <span
                        className="inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium"
                        style={{ backgroundColor: 'var(--hh-green-bg)', color: 'var(--hh-green)' }}
                      >
                        <Check className="h-3 w-3" />
                        已挂载
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={busyId === targetCand.id}
                        onClick={() => void handleMountExternal(targetCand)}
                        className="hh-btn-secondary shrink-0 px-3 py-1 text-[11.5px]"
                        style={{ color: 'var(--hh-accent)' }}
                      >
                        <Plus className="h-3.5 w-3.5" />
                        {busyId === targetCand.id ? '挂载中…' : '挂载'}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        /* Installed Plugins Tab */
        <div className="mt-6 space-y-3">
          {filteredInstalled.length === 0 ? (
            <div
              className="rounded-2xl p-12 text-center"
              style={{
                backgroundColor: 'var(--hh-well)',
                border: '1px dashed var(--hh-border-strong)'
              }}
            >
              <Layers className="mx-auto mb-2.5 h-6 w-6 opacity-45" style={{ color: 'var(--hh-fg-muted)' }} />
              <div className="text-[13.5px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                {t('plg.emptyInstalled')}
              </div>
              <p className="mt-1 text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
                {t('plg.emptyInstalledDesc')}
              </p>
            </div>
          ) : (
            filteredInstalled.map((plg) => {
              const badge = SOURCE_LABELS[plg.source];
              const pills = formatStatsPills(plg.stats);
              return (
                <div
                  key={plg.id}
                  className="flex flex-wrap items-center justify-between gap-4 rounded-2xl p-4"
                  style={{
                    backgroundColor: 'var(--hh-card)',
                    border: '1px solid var(--hh-border)',
                    opacity: plg.enabled ? 1 : 0.68
                  }}
                >
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <div
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
                      style={{
                        backgroundColor: 'var(--hh-well)',
                        border: '1px solid var(--hh-divider)'
                      }}
                    >
                      {renderPluginIcon(plg.icon)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[13.5px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
                          {plg.name}
                        </span>
                        <span
                          className="rounded-full px-2 py-0.5 text-[10px] font-medium"
                          style={{ backgroundColor: badge.bg, color: badge.fg }}
                        >
                          {badge.label}
                        </span>
                        {plg.version && (
                          <span className="hh-code-font text-[10.5px]" style={{ color: 'var(--hh-fg-subtle)' }}>
                            v{plg.version}
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
                        {plg.description}
                      </p>
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        {pills.map((p) => (
                          <span
                            key={p}
                            className="rounded-full px-2 py-0.5 text-[10.5px]"
                            style={{ backgroundColor: 'var(--hh-well)', color: 'var(--hh-fg-secondary)' }}
                          >
                            {p}
                          </span>
                        ))}
                        <span
                          className="hh-code-font truncate text-[10.5px]"
                          style={{ color: 'var(--hh-fg-subtle)' }}
                          title={plg.dirPath}
                        >
                          {plg.dirPath}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    {plg.enabled && (plg.stats.panels ?? 0) > 0 && onOpenPluginPanel && (
                      <button
                        type="button"
                        onClick={() => onOpenPluginPanel(plg.id)}
                        className="rounded-full px-3 py-1 text-[11.5px] font-medium transition"
                        style={{
                          backgroundColor: 'var(--hh-accent-soft)',
                          color: 'var(--hh-accent)'
                        }}
                      >
                        打开面板
                      </button>
                    )}

                    <button
                      type="button"
                      role="switch"
                      aria-checked={plg.enabled}
                      disabled={busyId === plg.id}
                      onClick={() => void handleToggle(plg, !plg.enabled)}
                      className="relative inline-flex h-[22px] w-[40px] shrink-0 cursor-pointer items-center rounded-full transition-colors duration-200"
                      style={{
                        backgroundColor: plg.enabled ? 'var(--hh-accent)' : 'var(--hh-border-strong)'
                      }}
                    >
                      <span
                        className="inline-block h-[18px] w-[18px] transform rounded-full bg-white shadow-sm transition-transform duration-200"
                        style={{ transform: plg.enabled ? 'translateX(20px)' : 'translateX(2px)' }}
                      />
                    </button>

                    <button
                      type="button"
                      title="在文件管理器中打开"
                      onClick={() => onOpenFolder(plg.dirPath)}
                      className="hh-btn-icon"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                    </button>

                    <button
                      type="button"
                      title="卸载插件"
                      disabled={busyId === plg.id}
                      onClick={() => void handleUninstall(plg)}
                      className="hh-btn-icon"
                      style={{ color: 'var(--hh-red)' }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })
          )}

          <div className="pt-2 text-right">
            <button
              type="button"
              onClick={onOpenMcpSettings}
              className="text-[12px] font-medium hover:underline"
              style={{ color: 'var(--hh-accent)' }}
            >
              {t('plg.goToMcp')}
            </button>
          </div>
        </div>
      )}

      {/* Marketplace Plugin Detail Modal */}
      {detailItem &&
        createPortal(
          <div
            className="fixed inset-0 z-[1500] flex items-center justify-center bg-black/35 p-4 backdrop-blur-[2px]"
            onClick={() => setDetailItem(null)}
          >
            <div
              className="hh-popover-surface w-full max-w-[460px] rounded-2xl p-5"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-start gap-3">
                  <div
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl"
                    style={{
                      backgroundColor: 'var(--hh-well)',
                      border: '1px solid var(--hh-border)'
                    }}
                  >
                    {renderPluginIcon(detailItem.icon)}
                  </div>
                  <div className="min-w-0">
                    <div className="text-[15.5px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
                      {detailItem.name}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      <span
                        className="rounded-full px-2 py-0.5 text-[10.5px] font-medium"
                        style={{ backgroundColor: 'var(--hh-accent-soft)', color: 'var(--hh-accent)' }}
                      >
                        {detailItem.category}
                      </span>
                      {detailItem.tags.map((tag) => (
                        <span
                          key={tag}
                          className="whitespace-nowrap rounded-full px-2 py-0.5 text-[10.5px]"
                          style={{ backgroundColor: 'var(--hh-well)', color: 'var(--hh-fg-secondary)' }}
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setDetailItem(null)}
                  className="hh-btn-icon h-7 w-7 shrink-0"
                  title="关闭"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <p
                className="mt-4 text-[13px] leading-6"
                style={{ color: 'var(--hh-fg-secondary)' }}
              >
                {detailItem.description}
              </p>

              <div
                className="mt-5 flex items-center justify-end gap-2 pt-3.5"
                style={{ borderTop: '1px solid var(--hh-divider)' }}
              >
                <button
                  type="button"
                  onClick={() => setDetailItem(null)}
                  className="hh-btn-secondary px-3.5 py-1.5 text-[12px]"
                >
                  关闭
                </button>
                {installedMarketplaceIds.has(detailItem.id) ? (
                  <button
                    type="button"
                    onClick={() => {
                      setDetailItem(null);
                      setSubTab('installed');
                    }}
                    className="hh-btn-secondary px-4 py-1.5 text-[12px]"
                    style={{ color: 'var(--hh-green)' }}
                  >
                    <Check className="h-3.5 w-3.5" />
                    已安装 · 去管理
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busyId === detailItem.id}
                    onClick={async () => {
                      await handleInstallMarketplace(detailItem);
                      setDetailItem(null);
                    }}
                    className="hh-btn-primary px-4 py-1.5 text-[12px]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {busyId === detailItem.id ? '安装中…' : t('plg.add')}
                  </button>
                )}
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
