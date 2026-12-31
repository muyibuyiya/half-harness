import React, { useEffect, useMemo, useState } from 'react';
import { Check, Loader2, Plus, Radar, Search, Terminal, Trash2, X } from 'lucide-react';
import type {
  ApiEndpointConfig,
  ApiProtocol,
  DetectedCliInfo,
  DiscoveredModelInfo,
  LocalCliKind,
  ModelConfigItem,
  ReasoningProfileKind
} from '../types';
import {
  CONTEXT_WINDOW_PRESETS,
  formatContextWindow,
  inferDefaultContextWindow,
  inferReasoningProfile,
  parseContextWindowInput,
  REASONING_PROFILE_OPTIONS
} from '../utils/reasoning';
import { PopoverMenu } from './PopoverMenu';

interface ProviderTemplate {
  id: string;
  label: string;
  name: string;
  protocol: ApiProtocol;
  baseUrl: string;
}

const PROVIDER_TEMPLATES: ProviderTemplate[] = [
  { id: 'custom', label: '自定义', name: '自定义服务', protocol: 'openai-responses', baseUrl: '' },
  {
    id: 'openai-resp',
    label: 'OpenAI (Responses)',
    name: 'OpenAI',
    protocol: 'openai-responses',
    baseUrl: 'https://api.openai.com/v1'
  },
  {
    id: 'openai-chat',
    label: 'OpenAI (Chat)',
    name: 'OpenAI Chat',
    protocol: 'openai-chat',
    baseUrl: 'https://api.openai.com/v1'
  },
  {
    id: 'anthropic',
    label: 'Anthropic',
    name: 'Anthropic',
    protocol: 'anthropic',
    baseUrl: 'https://api.anthropic.com'
  },
  {
    id: 'bigmodel',
    label: 'BigModel / Z.ai',
    name: 'BigModel',
    protocol: 'anthropic',
    baseUrl: 'https://open.bigmodel.cn/api/anthropic'
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    name: 'DeepSeek',
    protocol: 'openai-chat',
    baseUrl: 'https://api.deepseek.com/v1'
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    name: 'OpenRouter',
    protocol: 'openai-chat',
    baseUrl: 'https://openrouter.ai/api/v1'
  },
  {
    id: 'ollama',
    label: 'Ollama 本地',
    name: 'Ollama',
    protocol: 'openai-chat',
    baseUrl: 'http://127.0.0.1:11434/v1'
  }
];

export const ProviderEditorModal: React.FC<{
  initial?: ApiEndpointConfig | null;
  onSave: (endpoint: ApiEndpointConfig) => void;
  onClose: () => void;
}> = ({ initial, onSave, onClose }) => {
  const isEditing = Boolean(initial);
  const [name, setName] = useState(initial?.name ?? '自定义服务');
  const [protocol, setProtocol] = useState<ApiProtocol>(initial?.protocol ?? 'openai-responses');
  const [baseUrl, setBaseUrl] = useState(initial?.baseUrl ?? '');
  const [apiKey, setApiKey] = useState(initial?.apiKey ?? '');
  const [cliKind, setCliKind] = useState<LocalCliKind>(initial?.cliKind ?? 'dsh');
  const [cliBinaryPath, setCliBinaryPath] = useState(initial?.cliBinaryPath ?? '');
  const [cliArgsTemplate, setCliArgsTemplate] = useState(initial?.cliArgsTemplate ?? '');
  const [detectedClis, setDetectedClis] = useState<DetectedCliInfo[]>([]);
  const [maxTokens, setMaxTokens] = useState(initial?.maxTokens ?? 8192);
  const [models, setModels] = useState<ModelConfigItem[]>(initial?.models ?? []);
  const [manualModelId, setManualModelId] = useState('');
  const [filterText, setFilterText] = useState('');
  const [discovering, setDiscovering] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [sourceMap, setSourceMap] = useState<Record<string, DiscoveredModelInfo['source']>>({});
  const [customCtxModelId, setCustomCtxModelId] = useState<string | null>(null);
  const [customCtxInput, setCustomCtxInput] = useState('');
  const [customCtxError, setCustomCtxError] = useState(false);

  useEffect(() => {
    if (protocol !== 'local-cli') return;
    void window.halfHarness
      .detectLocalClis()
      .then((list) => {
        setDetectedClis(list);
        if (!isEditing && !cliBinaryPath) {
          const firstFound = list.find((c) => c.found) ?? list[0];
          if (firstFound) {
            setCliKind(firstFound.kind);
            setCliBinaryPath(firstFound.binaryPath);
            setName(firstFound.name);
            if (models.length === 0) {
              setModels([{ id: firstFound.defaultModel, enabled: true, reasoningProfile: 'none' }]);
            }
          }
        }
      })
      .catch(() => undefined);
  }, [protocol]);

  const inputStyle: React.CSSProperties = {
    backgroundColor: 'var(--hh-card)',
    border: '1px solid var(--hh-border-strong)',
    color: 'var(--hh-fg)'
  };

  const applyTemplate = (tpl: ProviderTemplate) => {
    setName(tpl.name);
    setProtocol(tpl.protocol);
    if (tpl.baseUrl) setBaseUrl(tpl.baseUrl);
    setNotice(null);
  };

  const handleDiscover = async () => {
    if (!apiKey.trim()) {
      setNotice('请先填写 API Key。');
      return;
    }
    setDiscovering(true);
    setNotice(null);
    try {
      const res = await window.halfHarness.discoverModels({
        protocol,
        baseUrl: baseUrl.trim(),
        apiKey: apiKey.trim()
      });
      if (!res.ok) {
        setNotice(res.error ?? '模型识别失败，你也可以在下方手动添加模型 ID。');
        return;
      }
      if (res.models.length === 0) {
        setNotice('接口返回了空列表，请在下方手动输入模型 ID 添加。');
        return;
      }
      const discoveredList: DiscoveredModelInfo[] =
        res.discovered && res.discovered.length > 0
          ? res.discovered
          : res.models.map((id) => ({
              id,
              reasoningProfile: inferReasoningProfile(id, protocol),
              source: 'heuristic' as const
            }));

      const nextSources: Record<string, DiscoveredModelInfo['source']> = {};
      let apiCount = 0;
      let catalogCount = 0;
      for (const info of discoveredList) {
        nextSources[info.id] = info.source;
        if (info.source === 'api') apiCount++;
        else if (info.source === 'catalog') catalogCount++;
      }
      setSourceMap((prev) => ({ ...prev, ...nextSources }));

      setModels((prev) => {
        const discoveredById = new Map(discoveredList.map((d) => [d.id, d]));
        const existingMap = new Map(prev.map((m) => [m.id, m]));
        const autoEnable = discoveredList.length <= 12;
        // Enrich existing models with contextWindow if previously missing
        const merged: ModelConfigItem[] = prev.map((m) => {
          const hit = discoveredById.get(m.id);
          if (hit && !m.contextWindow && hit.contextWindow) {
            return { ...m, contextWindow: hit.contextWindow };
          }
          return m;
        });
        for (const info of discoveredList) {
          if (!existingMap.has(info.id)) {
            merged.push({
              id: info.id,
              enabled: autoEnable || (prev.length === 0 && merged.length === 0),
              reasoningProfile: info.reasoningProfile,
              contextWindow: info.contextWindow
            });
          }
        }
        return merged;
      });
      const sourceHints: string[] = [];
      if (apiCount > 0) sourceHints.push(`API 元数据 ${apiCount}`);
      if (catalogCount > 0) sourceHints.push(`开源目录 ${catalogCount}`);
      const hintStr = sourceHints.length > 0 ? `（含 ${sourceHints.join(' · ')}）` : '';
      setNotice(
        discoveredList.length > 12
          ? `已识别 ${discoveredList.length} 个模型${hintStr}，请勾选你想在对话中使用的模型。`
          : `已自动识别并勾选 ${discoveredList.length} 个模型${hintStr}。`
      );
    } finally {
      setDiscovering(false);
    }
  };

  const handleAddManualModel = () => {
    const id = manualModelId.trim();
    if (!id) return;
    if (models.some((m) => m.id === id)) {
      setModels((prev) => prev.map((m) => (m.id === id ? { ...m, enabled: true } : m)));
    } else {
      setModels((prev) => [
        { id, enabled: true, reasoningProfile: inferReasoningProfile(id, protocol) },
        ...prev
      ]);
    }
    setManualModelId('');
  };

  const visibleModels = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    return models.filter((m) => (!q ? true : m.id.toLowerCase().includes(q)));
  }, [models, filterText]);

  const enabledCount = models.filter((m) => m.enabled).length;

  const handleConfirm = () => {
    if (!name.trim()) {
      setNotice('请填写提供商名称。');
      return;
    }
    if (protocol === 'local-cli' && !cliBinaryPath.trim()) {
      setNotice('请选择或填写本地 CLI 可执行文件路径。');
      return;
    }
    const finalModels =
      protocol === 'local-cli' && models.length === 0
        ? [
            {
              id:
                cliKind === 'dsh'
                  ? 'dsh-headless'
                  : cliKind === 'codex'
                    ? 'codex-cli'
                    : cliKind === 'claude'
                      ? 'claude-code-cli'
                      : cliKind === 'gemini'
                        ? 'gemini-cli'
                        : cliKind === 'opencode'
                          ? 'opencode-cli'
                          : cliKind === 'custom'
                            ? 'custom-cli'
                            : 'local-cli',
              enabled: true,
              reasoningProfile: 'none' as ReasoningProfileKind
            }
          ]
        : models;
    const endpoint: ApiEndpointConfig = {
      id: initial?.id ?? `ep-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      name: name.trim(),
      protocol,
      baseUrl: protocol === 'local-cli' ? cliBinaryPath.trim() : baseUrl.trim(),
      apiKey: protocol === 'local-cli' ? '' : apiKey.trim(),
      maxTokens: Math.max(256, Number(maxTokens) || 8192),
      models: finalModels,
      enabled: initial?.enabled ?? true,
      cliKind: protocol === 'local-cli' ? cliKind : undefined,
      cliBinaryPath: protocol === 'local-cli' ? cliBinaryPath.trim() : undefined,
      cliArgsTemplate:
        protocol === 'local-cli' && cliKind === 'custom'
          ? cliArgsTemplate.trim() || undefined
          : undefined
    };
    onSave(endpoint);
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/32 p-4 backdrop-blur-xs"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="hh-popover-surface flex max-h-[84vh] w-[680px] max-w-[94vw] flex-col overflow-hidden rounded-[22px]">
        {/* Header */}
        <div
          className="flex items-center justify-between px-6 py-4"
          style={{ borderBottom: '1px solid var(--hh-divider)' }}
        >
          <div>
            <h3 className="text-[15px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
              {isEditing ? `编辑提供商 · ${initial?.name}` : '添加模型提供商'}
            </h3>
            <p className="mt-0.5 text-[11.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
              连接标准 API 接口或桥接本机已安装的官方 CLI 客户端
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1.5"
            style={{ color: 'var(--hh-fg-muted)' }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5 text-[12.5px]">
          {!isEditing && (
            <div>
              <div className="mb-1.5 text-[11.5px] font-medium" style={{ color: 'var(--hh-fg-muted)' }}>
                快捷模板
              </div>
              <div className="flex flex-wrap gap-1.5">
                {PROVIDER_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => applyTemplate(tpl)}
                    className="rounded-full px-3 py-1 text-[11.5px] font-medium transition"
                    style={{
                      backgroundColor: 'var(--hh-well)',
                      border: '1px solid var(--hh-border)',
                      color: 'var(--hh-fg-secondary)'
                    }}
                    onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--hh-muted)')}
                    onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'var(--hh-well)')}
                  >
                    {tpl.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Protocol Picker inside form */}
          <div>
            <div className="mb-1.5 text-[11.5px] font-medium" style={{ color: 'var(--hh-fg-muted)' }}>
              连接协议
            </div>
            <div
              className="grid grid-cols-4 gap-1.5 rounded-2xl p-1"
              style={{ backgroundColor: 'var(--hh-well)', border: '1px solid var(--hh-border)' }}
            >
              {(
                [
                  ['openai-responses', 'Responses', '/v1/responses'],
                  ['openai-chat', 'OpenAI Chat', '/v1/chat/completions'],
                  ['anthropic', 'Anthropic', '/v1/messages'],
                  ['local-cli', '本地 CLI', 'Codex / Claude / Gemini / OpenCode / dsh']
                ] as const
              ).map(([id, title, pathHint]) => {
                const active = protocol === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setProtocol(id)}
                    className="rounded-xl px-2.5 py-2 text-left transition"
                    style={{
                      backgroundColor: active ? 'var(--hh-card)' : 'transparent',
                      color: active ? 'var(--hh-fg)' : 'var(--hh-fg-muted)',
                      boxShadow: active ? '0 1px 3px rgba(0,0,0,0.08)' : undefined
                    }}
                  >
                    <div className="text-[12px] font-semibold">{title}</div>
                    <div className="hh-code-font mt-0.5 truncate text-[10px] opacity-75">{pathHint}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {protocol === 'local-cli' ? (
            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-2">
                {detectedClis.map((cli) => {
                  const selected = cliKind === cli.kind;
                  return (
                    <button
                      key={cli.kind}
                      type="button"
                      onClick={() => {
                        setCliKind(cli.kind);
                        setName(cli.name);
                        if (cli.binaryPath) setCliBinaryPath(cli.binaryPath);
                        if (!models.some((m) => m.id === cli.defaultModel)) {
                          setModels([{ id: cli.defaultModel, enabled: true, reasoningProfile: 'none' }]);
                        }
                      }}
                      className="rounded-2xl p-3 text-left transition"
                      style={{
                        backgroundColor: selected ? 'var(--hh-accent-soft)' : 'var(--hh-card)',
                        border: selected
                          ? '1.5px solid var(--hh-accent)'
                          : '1px solid var(--hh-border)'
                      }}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <Terminal className="h-3.5 w-3.5 opacity-75" />
                        <span
                          className="rounded-full px-1.5 py-0.5 text-[10px] font-medium"
                          style={{
                            backgroundColor: cli.found ? 'var(--hh-green-bg)' : 'var(--hh-well)',
                            color: cli.found ? 'var(--hh-green)' : 'var(--hh-fg-subtle)'
                          }}
                        >
                          {cli.found ? '已检测到' : '未检测到'}
                        </span>
                      </div>
                      <div className="mt-2 text-[12px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
                        {cli.name}
                      </div>
                      <div className="mt-0.5 line-clamp-2 text-[10.5px] leading-4" style={{ color: 'var(--hh-fg-muted)' }}>
                        {cli.description}
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span style={{ color: 'var(--hh-fg-muted)' }}>显示名称</span>
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="例如：DeepSeek Harness CLI"
                    className="w-full rounded-xl px-3 py-2 outline-none"
                    style={inputStyle}
                  />
                </label>
                <label className="space-y-1">
                  <span style={{ color: 'var(--hh-fg-muted)' }}>CLI 类型</span>
                  <input
                    value={cliKind}
                    readOnly
                    className="hh-code-font w-full rounded-xl px-3 py-2 opacity-75 outline-none"
                    style={inputStyle}
                  />
                </label>
                <label className="col-span-2 space-y-1">
                  <span style={{ color: 'var(--hh-fg-muted)' }}>可执行文件路径</span>
                  <input
                    value={cliBinaryPath}
                    onChange={(e) => setCliBinaryPath(e.target.value)}
                    placeholder="例如：C:\Program Files\DeepSeek Harness\resources\runtime\cli\bin\dsh.cmd"
                    className="hh-code-font w-full rounded-xl px-3 py-2 outline-none"
                    style={inputStyle}
                  />
                </label>
                {cliKind === 'custom' && (
                  <label className="col-span-2 space-y-1">
                    <span style={{ color: 'var(--hh-fg-muted)' }}>
                      自定义参数模板（可选，支持 {'{{prompt}}'} / {'{{model}}'}；留空则通过 stdin 传入）
                    </span>
                    <input
                      value={cliArgsTemplate}
                      onChange={(e) => setCliArgsTemplate(e.target.value)}
                      placeholder="例如：run --format json --prompt {{prompt}}"
                      className="hh-code-font w-full rounded-xl px-3 py-2 outline-none"
                      style={inputStyle}
                    />
                  </label>
                )}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <label className="space-y-1">
                <span style={{ color: 'var(--hh-fg-muted)' }}>名称</span>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="例如：OpenAI / Anthropic"
                  className="w-full rounded-xl px-3 py-2 outline-none"
                  style={inputStyle}
                />
              </label>
              <label className="space-y-1">
                <span style={{ color: 'var(--hh-fg-muted)' }}>最大输出 Token</span>
                <input
                  type="number"
                  value={maxTokens}
                  onChange={(e) => setMaxTokens(Number(e.target.value) || 8192)}
                  className="hh-code-font w-full rounded-xl px-3 py-2 outline-none"
                  style={inputStyle}
                />
              </label>
              <label className="col-span-2 space-y-1">
                <span style={{ color: 'var(--hh-fg-muted)' }}>接口地址 (Base URL)</span>
                <input
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                  placeholder="https://api.openai.com/v1"
                  className="hh-code-font w-full rounded-xl px-3 py-2 outline-none"
                  style={inputStyle}
                />
              </label>
              <label className="col-span-2 space-y-1">
                <span style={{ color: 'var(--hh-fg-muted)' }}>API Key</span>
                <div className="flex gap-2">
                  <input
                    type="password"
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    placeholder="sk-..."
                    className="hh-code-font flex-1 rounded-xl px-3 py-2 outline-none"
                    style={inputStyle}
                  />
                  <button
                    type="button"
                    disabled={discovering}
                    onClick={() => void handleDiscover()}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-2 text-[12px] font-medium disabled:opacity-50"
                    style={{ backgroundColor: 'var(--hh-accent-soft)', color: 'var(--hh-accent)' }}
                  >
                    {discovering ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Radar className="h-3.5 w-3.5" />
                    )}
                    自动识别模型
                  </button>
                </div>
              </label>
            </div>
          )}

          {notice && (
            <div
              className="rounded-xl px-3 py-2 text-[12px]"
              style={{ backgroundColor: 'var(--hh-accent-soft)', color: 'var(--hh-accent)' }}
            >
              {notice}
            </div>
          )}

          {/* Model Management: Manual Add + Enable Checkboxes + Per-Model Reasoning Profile */}
          <div
            className="rounded-2xl p-3.5"
            style={{ backgroundColor: 'var(--hh-well)', border: '1px solid var(--hh-border)' }}
          >
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold" style={{ color: 'var(--hh-fg)' }}>
                模型列表（已启用 {enabledCount} / {models.length}）
              </span>
              <div
                className="flex items-center gap-1.5 rounded-full px-2.5 py-1"
                style={{ backgroundColor: 'var(--hh-card)', border: '1px solid var(--hh-border)' }}
              >
                <Search className="h-3 w-3" style={{ color: 'var(--hh-fg-subtle)' }} />
                <input
                  value={filterText}
                  onChange={(e) => setFilterText(e.target.value)}
                  placeholder="筛选模型…"
                  className="w-28 bg-transparent text-[11.5px] outline-none"
                  style={{ color: 'var(--hh-fg)' }}
                />
              </div>
            </div>

            {/* Manual Model Add Bar */}
            <div className="mb-3 flex gap-2">
              <input
                value={manualModelId}
                onChange={(e) => setManualModelId(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddManualModel();
                  }
                }}
                placeholder="手动输入模型 ID（例如 gpt-5.3-codex / claude-sonnet-4）回车添加…"
                className="hh-code-font flex-1 rounded-xl px-3 py-1.5 text-[12px] outline-none"
                style={inputStyle}
              />
              <button
                type="button"
                onClick={handleAddManualModel}
                className="inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-[12px] font-medium"
                style={{ backgroundColor: 'var(--hh-card)', border: '1px solid var(--hh-border)', color: 'var(--hh-fg)' }}
              >
                <Plus className="h-3.5 w-3.5" />
                手动添加
              </button>
            </div>

            {visibleModels.length === 0 ? (
              <div className="py-5 text-center text-[11.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
                点击上方「自动识别模型」拉取列表，或直接手动输入模型 ID 添加。
              </div>
            ) : (
              <div
                className="max-h-52 overflow-y-auto rounded-xl"
                style={{ backgroundColor: 'var(--hh-card)', border: '1px solid var(--hh-border)' }}
              >
                {visibleModels.map((item, idx) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 px-3 py-2"
                    style={{
                      borderTop: idx > 0 ? '1px solid var(--hh-divider)' : undefined
                    }}
                  >
                    <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
                      <input
                        type="checkbox"
                        checked={item.enabled}
                        onChange={(e) =>
                          setModels((prev) =>
                            prev.map((m) =>
                              m.id === item.id ? { ...m, enabled: e.target.checked } : m
                            )
                          )
                        }
                      />
                      <span
                        className="hh-code-font truncate text-[12px] font-medium"
                        style={{ color: item.enabled ? 'var(--hh-fg)' : 'var(--hh-fg-muted)' }}
                      >
                        {item.id}
                      </span>
                      {sourceMap[item.id] && (
                        <span
                          className="shrink-0 rounded-full px-1.5 py-0.5 text-[10px]"
                          style={{
                            backgroundColor:
                              sourceMap[item.id] === 'api'
                                ? 'var(--hh-green-bg)'
                                : sourceMap[item.id] === 'catalog'
                                  ? 'var(--hh-accent-soft)'
                                  : 'var(--hh-well)',
                            color:
                              sourceMap[item.id] === 'api'
                                ? 'var(--hh-green)'
                                : sourceMap[item.id] === 'catalog'
                                  ? 'var(--hh-accent)'
                                  : 'var(--hh-fg-subtle)'
                          }}
                        >
                          {sourceMap[item.id] === 'api'
                            ? 'API'
                            : sourceMap[item.id] === 'catalog'
                              ? '目录'
                              : '推断'}
                        </span>
                      )}
                    </label>

                    <div className="flex shrink-0 items-center gap-1">
                      {customCtxModelId === item.id ? (
                        <div className="flex items-center gap-1">
                          <input
                            type="text"
                            value={customCtxInput}
                            onChange={(e) => {
                              setCustomCtxInput(e.target.value);
                              if (customCtxError) setCustomCtxError(false);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                const parsed = parseContextWindowInput(customCtxInput);
                                if (!parsed) {
                                  setCustomCtxError(true);
                                  return;
                                }
                                setModels((prev) =>
                                  prev.map((m) =>
                                    m.id === item.id ? { ...m, contextWindow: parsed } : m
                                  )
                                );
                                setCustomCtxModelId(null);
                                setCustomCtxError(false);
                              } else if (e.key === 'Escape') {
                                e.preventDefault();
                                setCustomCtxModelId(null);
                                setCustomCtxError(false);
                              }
                            }}
                            placeholder="如 258K / 2M"
                            autoFocus
                            className="hh-code-font w-24 rounded-md px-2 py-1 text-[11px] outline-none"
                            style={{
                              backgroundColor: 'var(--hh-card)',
                              color: 'var(--hh-fg)',
                              border: customCtxError
                                ? '1px solid var(--hh-danger)'
                                : '1px solid var(--hh-accent)'
                            }}
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const parsed = parseContextWindowInput(customCtxInput);
                              if (!parsed) {
                                setCustomCtxError(true);
                                return;
                              }
                              setModels((prev) =>
                                prev.map((m) =>
                                  m.id === item.id ? { ...m, contextWindow: parsed } : m
                                )
                              );
                              setCustomCtxModelId(null);
                              setCustomCtxError(false);
                            }}
                            className="rounded-md px-1.5 py-1 text-[11px] font-medium"
                            style={{ backgroundColor: 'var(--hh-accent)', color: '#ffffff' }}
                            title="确认自定义容量"
                          >
                            <Check size={12} />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setCustomCtxModelId(null);
                              setCustomCtxError(false);
                            }}
                            className="rounded-md px-1 py-1 text-[11px]"
                            style={{ color: 'var(--hh-fg-muted)' }}
                            title="取消"
                          >
                            <X size={12} />
                          </button>
                        </div>
                      ) : (
                        <PopoverMenu
                          value={item.contextWindow ? String(item.contextWindow) : 'auto'}
                          options={[
                            {
                              value: 'auto',
                              label: '容量：自动',
                              description: `按目录或模型族识别（约 ${formatContextWindow(inferDefaultContextWindow(item.id)) ?? '200K'}）`
                            },
                            ...(item.contextWindow &&
                            !(CONTEXT_WINDOW_PRESETS as readonly number[]).includes(item.contextWindow)
                              ? [
                                  {
                                    value: String(item.contextWindow),
                                    label: `容量：${formatContextWindow(item.contextWindow) ?? item.contextWindow}`,
                                    description: '服务端/自定义值'
                                  }
                                ]
                              : []),
                            ...CONTEXT_WINDOW_PRESETS.map((tokens) => ({
                              value: String(tokens),
                              label: `容量：${formatContextWindow(tokens) ?? tokens}`,
                              description: `${tokens.toLocaleString()} tokens`
                            })),
                            {
                              value: '__custom__',
                              label: '自定义容量…',
                              description: '手动输入如 258K、272K、2M'
                            }
                          ]}
                          align="right"
                          direction="up"
                          widthClass="w-48"
                          onChange={(val) => {
                            if (val === '__custom__') {
                              setCustomCtxModelId(item.id);
                              setCustomCtxInput(
                                formatContextWindow(item.contextWindow ?? inferDefaultContextWindow(item.id)) ?? ''
                              );
                              setCustomCtxError(false);
                              return;
                            }
                            setModels((prev) =>
                              prev.map((m) =>
                                m.id === item.id
                                  ? {
                                      ...m,
                                      contextWindow: val === 'auto' ? undefined : Number(val)
                                    }
                                  : m
                              )
                            );
                          }}
                        />
                      )}
                      <PopoverMenu
                        value={item.reasoningProfile}
                        options={REASONING_PROFILE_OPTIONS}
                        align="right"
                        direction="up"
                        widthClass="w-56"
                        onChange={(val) =>
                          setModels((prev) =>
                            prev.map((m) =>
                              m.id === item.id
                                ? { ...m, reasoningProfile: val as ReasoningProfileKind }
                                : m
                            )
                          )
                        }
                      />
                      <button
                        type="button"
                        title="移除此模型"
                        onClick={() => setModels((prev) => prev.filter((m) => m.id !== item.id))}
                        className="rounded-md p-1 opacity-60 transition hover:opacity-100"
                        style={{ color: 'var(--hh-red)' }}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div
          className="flex items-center justify-end gap-2 px-6 py-3.5"
          style={{ borderTop: '1px solid var(--hh-divider)' }}
        >
          <button
            type="button"
            onClick={onClose}
            className="rounded-full px-4 py-1.5 text-[12.5px] font-medium"
            style={{ backgroundColor: 'var(--hh-muted)', color: 'var(--hh-fg-secondary)' }}
          >
            取消
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            className="inline-flex items-center gap-1.5 rounded-full px-5 py-1.5 text-[12.5px] font-semibold"
            style={{ backgroundColor: 'var(--hh-accent)', color: 'var(--hh-accent-fg)' }}
          >
            <Check className="h-3.5 w-3.5" />
            {isEditing ? '保存修改' : '保存提供商'}
          </button>
        </div>
      </div>
    </div>
  );
};
