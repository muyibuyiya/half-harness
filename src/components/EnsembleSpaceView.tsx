import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FileExtBadge, parseAttachedFilesBlock, splitDisplayPath } from './FileTypeIcon';
import { MarkdownRenderer } from './MarkdownRenderer';
import {
  AlertTriangle,
  ArrowUp,
  Check,
  CheckCircle2,
  ClipboardList,
  Copy,
  CornerUpLeft,
  ExternalLink,
  FileDiff,
  GitBranch,
  Loader2,
  PanelRight,
  PauseCircle,
  PlayCircle,
  Plug,
  Plus,
  Radio,
  RotateCcw,
  Send,
  Square,
  Terminal,
  Trash2,
  Users,
  X,
  XCircle
} from 'lucide-react';
import type {
  HarnessConfig,
  PaneState,
  SpaceDeliverable,
  SpaceDeliverableStatus,
  SpaceMember,
  SpaceMessage,
  SpaceSnapshot
} from '../types';
import { ModelBrandIcon } from './ModelBrandIcon';
import { VoiceMicButton } from './VoiceMicButton';

const KIND_META: Record<
  SpaceMember['kind'],
  { label: string; bg: string; fg: string; title: string }
> = {
  api: {
    label: 'API',
    bg: 'var(--hh-accent-soft)',
    fg: 'var(--hh-accent)',
    title: 'Half Harness 内置 API 模型'
  },
  cli: {
    label: 'CLI',
    bg: 'var(--hh-green-bg)',
    fg: 'var(--hh-green)',
    title: '本机官方订阅 CLI（Claude Code / Codex / Gemini CLI）'
  },
  mcp: {
    label: 'MCP',
    bg: 'rgba(139, 92, 246, 0.14)',
    fg: '#8b5cf6',
    title: '外部 IDE / Harness 通过本地 MCP 接入'
  }
};

const DELIVERABLE_STATUS_META: Record<
  SpaceDeliverableStatus,
  { label: string; bg: string; fg: string }
> = {
  draft: { label: '编写中', bg: 'var(--hh-well)', fg: 'var(--hh-fg-muted)' },
  delivered: { label: '已交付', bg: 'var(--hh-accent-soft)', fg: 'var(--hh-accent)' },
  reviewing: { label: '评审中', bg: 'var(--hh-amber-bg)', fg: 'var(--hh-amber)' },
  changes_requested: { label: '请求修改', bg: 'var(--hh-red-bg)', fg: 'var(--hh-red)' },
  approved: { label: '验收通过', bg: 'var(--hh-green-bg)', fg: 'var(--hh-green)' }
};

function formatTime(ts: number): string {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export const EnsembleSpaceView: React.FC<{
  spaceId: string;
  title: string;
  workspaceDir: string;
  panes: PaneState[];
  config: HarnessConfig;
  sharedBoard: string;
  snapshot: SpaceSnapshot | null;
  onSnapshotChange: (next: SpaceSnapshot) => void;
  onUpdateBoard: (content: string) => void;
  onAddPane: () => void;
  onFocusPane: (paneId: string) => void;
  onAbortPane: (paneId: string) => void;
  onOpenGitDiff: () => void;
  onToast: (msg: string) => void;
}> = ({
  spaceId,
  title,
  workspaceDir,
  panes,
  config,
  sharedBoard,
  snapshot,
  onSnapshotChange,
  onUpdateBoard,
  onAddPane,
  onFocusPane,
  onAbortPane,
  onOpenGitDiff,
  onToast
}) => {
  const [input, setInput] = useState('');
  const [attachedFiles, setAttachedFiles] = useState<Array<{ id: string; name: string; filePath: string }>>([]);
  const [dragActive, setDragActive] = useState(false);
  const [sending, setSending] = useState(false);
  const [mcpLoading, setMcpLoading] = useState(false);
  const [mcpSnippetTab, setMcpSnippetTab] = useState<'json' | 'cli'>('json');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [showDeliverableForm, setShowDeliverableForm] = useState(false);
  const [delivTitle, setDelivTitle] = useState('');
  const [delivSummary, setDelivSummary] = useState('');
  const [delivReviewer, setDelivReviewer] = useState('');
  const [replyTarget, setReplyTarget] = useState<SpaceMessage | null>(null);
  const [panelOpen, setPanelOpen] = useState(true);
  const [confirmClear, setConfirmClear] = useState(false);
  const [reviewPickerDelivId, setReviewPickerDelivId] = useState<string | null>(null);

  // @mention autocomplete state
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [mentionIdx, setMentionIdx] = useState(0);

  const feedEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const paneSyncKey = useMemo(
    () =>
      panes
        .map((p) => `${p.id}:${p.handle}:${p.title}:${p.protocol}:${p.model}:${p.role}:${p.running ? 1 : 0}`)
        .join('|'),
    [panes]
  );

  useEffect(() => {
    let cancelled = false;
    void window.halfHarness
      .spaceSyncPanes({
        spaceId,
        title,
        workspaceDir,
        panes: panes.map((p) => ({
          id: p.id,
          handle: p.handle,
          title: p.title,
          protocol: p.protocol,
          model: p.model,
          role: p.role,
          running: p.running
        }))
      })
      .then((snap) => {
        if (!cancelled) onSnapshotChange(snap);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [spaceId, title, workspaceDir, paneSyncKey]);

  const members = snapshot?.members ?? [];
  const messages = snapshot?.messages ?? [];
  const mcp = snapshot?.mcpServer ?? null;
  const runningPanes = useMemo(() => panes.filter((p) => p.running), [panes]);

  useEffect(() => {
    feedEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, runningPanes.length]);

  const mentionCandidates = useMemo(() => {
    if (mentionQuery === null) return [];
    const q = mentionQuery.toLowerCase();
    const allItem = {
      handle: 'all',
      label: '所有成员',
      sub: '唤醒全体在线成员',
      kind: null as SpaceMember['kind'] | null
    };
    const items = [
      allItem,
      ...members.map((m) => ({
        handle: m.handle,
        label: m.displayName || m.handle,
        sub: m.clientName || m.model || m.kind.toUpperCase(),
        kind: m.kind as SpaceMember['kind'] | null
      }))
    ];
    if (!q) return items;
    return items.filter(
      (it) =>
        it.handle.toLowerCase().includes(q) ||
        it.label.toLowerCase().includes(q) ||
        it.sub.toLowerCase().includes(q)
    );
  }, [mentionQuery, members]);

  const handleInputChange = (val: string) => {
    setInput(val);
    const el = textareaRef.current;
    const caret = el ? el.selectionStart : val.length;
    const before = val.slice(0, caret);
    const m = /(?:^|\s)@([^\s@]{0,24})$/.exec(before);
    if (m) {
      setMentionQuery(m[1]);
      setMentionIdx(0);
    } else {
      setMentionQuery(null);
    }
  };

  const applyMentionCandidate = (handle: string) => {
    const el = textareaRef.current;
    const caret = el ? el.selectionStart : input.length;
    const before = input.slice(0, caret);
    const after = input.slice(caret);
    const replaced = before.replace(/@([^\s@]{0,24})$/, `@${handle} `);
    setInput(replaced + after);
    setMentionQuery(null);
    requestAnimationFrame(() => {
      if (el) {
        el.focus();
        el.setSelectionRange(replaced.length, replaced.length);
      }
    });
  };

  const insertMention = (handle: string) => {
    const token = `@${handle} `;
    setInput((prev) => {
      if (!prev) return token;
      return prev.endsWith(' ') ? `${prev}${token}` : `${prev} ${token}`;
    });
    setMentionQuery(null);
    textareaRef.current?.focus();
  };

  const addFilePaths = (paths: string[]) => {
    const clean = paths.map((p) => p.trim()).filter(Boolean);
    if (clean.length === 0) return;
    setAttachedFiles((prev) => {
      const next = [...prev];
      for (const fp of clean) {
        if (next.some((item) => item.filePath === fp)) continue;
        const { baseName } = splitDisplayPath(fp);
        next.push({ id: `sfile-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, name: baseName, filePath: fp });
      }
      return next;
    });
    textareaRef.current?.focus();
  };

  const handleSpaceFiles = (fileList: FileList | File[]): boolean => {
    const paths: string[] = [];
    for (const f of Array.from(fileList)) {
      const diskPath =
        window.halfHarness.getPathForFile?.(f) ||
        (f as File & { path?: string }).path ||
        f.name;
      if (diskPath) paths.push(diskPath);
    }
    if (paths.length > 0) {
      addFilePaths(paths);
      return true;
    }
    return false;
  };

  const handleSend = async (overrideText?: string) => {
    const raw = (overrideText ?? input).trim();
    const docs = overrideText ? [] : attachedFiles;
    if ((!raw && docs.length === 0) || sending) return;
    const text =
      docs.length > 0
        ? `[附带文件]\n${docs.map((f) => `- ${f.filePath}`).join('\n')}${raw ? `\n\n${raw}` : ''}`
        : raw;
    setSending(true);
    try {
      const next = await window.halfHarness.spacePostUserMessage({
        spaceId,
        text,
        replyToSeq: overrideText ? undefined : replyTarget?.seq
      });
      onSnapshotChange(next);
      if (!overrideText) {
        setInput('');
        setAttachedFiles([]);
        setReplyTarget(null);
        setMentionQuery(null);
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : '发送消息失败');
    } finally {
      setSending(false);
    }
  };

  const handleToggleMcp = async () => {
    setMcpLoading(true);
    try {
      if (mcp?.running) {
        await window.halfHarness.spaceStopMcpServer();
        const next = await window.halfHarness.spaceGetSnapshot(spaceId);
        onSnapshotChange(next);
        onToast('已停止本地协奏空间 MCP 服务');
      } else {
        await window.halfHarness.spaceStartMcpServer(spaceId);
        const next = await window.halfHarness.spaceGetSnapshot(spaceId);
        onSnapshotChange(next);
        onToast('已启动本地协奏空间 MCP 服务，可接入外部 Agent');
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : '切换 MCP 服务失败');
    } finally {
      setMcpLoading(false);
    }
  };

  const copyText = async (key: string, text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      onToast(`已复制${label}`);
      setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 1800);
    } catch {
      onToast('复制失败');
    }
  };

  const mcpConfigJson = useMemo(() => {
    if (!mcp?.running) return '';
    return JSON.stringify(
      {
        mcpServers: {
          'half-harness-space': {
            url: `${mcp.url}?token=${mcp.token}`,
            headers: {
              Authorization: `Bearer ${mcp.token}`
            }
          }
        }
      },
      null,
      2
    );
  }, [mcp]);

  const mcpCliCmd = useMemo(() => {
    if (!mcp?.running) return '';
    return `claude mcp add --transport http half-harness-space "${mcp.url}?token=${mcp.token}"`;
  }, [mcp]);

  const externalJoinPrompt = useMemo(() => {
    return `请使用 half-harness-space MCP 工具加入当前协奏空间：先调用 space_join（自定义你的 handle、client_name 与角色），再调用 space_info 和 space_read_messages 同步上下文；完成后调用 space_wait_for_mention 等待 @ 提及并参与协作。`;
  }, []);

  const handlePublishDeliverable = async () => {
    if (!delivTitle.trim()) {
      onToast('请填写交付标题');
      return;
    }
    try {
      const next = await window.halfHarness.spacePublishDeliverable({
        spaceId,
        authorHandle: 'user',
        title: delivTitle.trim(),
        summary: delivSummary.trim() || delivTitle.trim(),
        reviewerHandle: delivReviewer || undefined
      });
      onSnapshotChange(next);
      setDelivTitle('');
      setDelivSummary('');
      setDelivReviewer('');
      setShowDeliverableForm(false);
      onToast('已发布文件交付卡');
    } catch (err) {
      onToast(err instanceof Error ? err.message : '发布交付卡失败');
    }
  };

  const handleUpdateDeliverable = async (
    deliverable: SpaceDeliverable,
    status: SpaceDeliverableStatus,
    reviewerHandle?: string
  ) => {
    try {
      const next = await window.halfHarness.spaceUpdateDeliverableStatus({
        spaceId,
        deliverableId: deliverable.id,
        status,
        reviewerHandle
      });
      onSnapshotChange(next);
      if (reviewerHandle) {
        const afterMsg = await window.halfHarness.spacePostUserMessage({
          spaceId,
          text: `@${reviewerHandle} 请评审交付「${deliverable.title}」并给出修改建议或验收意见。`
        });
        onSnapshotChange(afterMsg);
        onToast(`已指派 @${reviewerHandle} 评审`);
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : '更新交付状态失败');
    }
  };

  const findEndpointForPane = (paneId?: string) => {
    if (!paneId) return undefined;
    const p = panes.find((item) => item.id === paneId);
    if (!p) return undefined;
    return config.endpoints.find((e) => e.id === p.endpointId);
  };

  const scrollToSeq = (seq: number) => {
    const el = document.getElementById(`space-msg-${seq}`);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.animate(
      [{ outline: '2px solid var(--hh-accent)' }, { outline: '2px solid transparent' }],
      { duration: 1200 }
    );
  };

  return (
    <div className="flex min-h-0 flex-1 gap-2 overflow-hidden">
      {/* Main Group Chat Column */}
      <div className="hh-sheet-surface flex min-w-0 flex-1 flex-col overflow-hidden rounded-[14px]">
        {/* Top Space Status Strip */}
        <div
          className="flex shrink-0 flex-wrap items-center justify-between gap-2 px-4 py-2"
          style={{ borderBottom: '1px solid var(--hh-border)' }}
        >
          <div className="flex min-w-0 items-center gap-2">
            <Radio className="h-4 w-4 shrink-0" style={{ color: 'var(--hh-accent)' }} />
            <span className="truncate text-[13px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
              协奏空间 · {title}
            </span>
            <span
              className="rounded-full px-2 py-0.5 text-[11px] font-medium"
              style={{ backgroundColor: 'var(--hh-well)', color: 'var(--hh-fg-muted)' }}
            >
              {members.length} 个成员
            </span>
            {mcp?.running && (
              <span
                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium"
                style={{ backgroundColor: 'rgba(139, 92, 246, 0.14)', color: '#8b5cf6' }}
              >
                <span className="h-1.5 w-1.5 rounded-full bg-[#8b5cf6]" />
                MCP :{mcp.port}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-[11.5px]">
            <label
              className="inline-flex items-center gap-1 rounded-full px-2 py-0.5"
              style={{
                backgroundColor: snapshot?.paused ? 'var(--hh-amber-bg)' : 'var(--hh-well)',
                color: snapshot?.paused ? 'var(--hh-amber)' : 'var(--hh-fg-muted)'
              }}
              title="模型间连续自动接力轮次上限（防无限互聊烧 Token）"
            >
              <span className="hh-code-font">接力 {snapshot?.relayCount ?? 0}/</span>
              <select
                value={snapshot?.maxRelayHops ?? 6}
                onChange={async (e) => {
                  const hops = Number(e.target.value);
                  const next = await window.halfHarness.spaceSetMaxRelayHops({ spaceId, hops });
                  onSnapshotChange(next);
                }}
                className="hh-code-font cursor-pointer bg-transparent font-semibold outline-none"
              >
                {[2, 4, 6, 10, 15].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>

            <button
              type="button"
              onClick={async () => {
                const next = await window.halfHarness.spaceSetPaused({
                  spaceId,
                  paused: !(snapshot?.paused ?? false)
                });
                onSnapshotChange(next);
              }}
              className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11.5px] font-medium transition hover:opacity-90"
              style={{
                backgroundColor: snapshot?.paused ? 'var(--hh-accent-soft)' : 'var(--hh-well)',
                color: snapshot?.paused ? 'var(--hh-accent)' : 'var(--hh-fg-secondary)',
                border: '1px solid var(--hh-border)'
              }}
            >
              {snapshot?.paused ? <PlayCircle className="h-3.5 w-3.5" /> : <PauseCircle className="h-3.5 w-3.5" />}
              {snapshot?.paused ? '恢复' : '暂停'}
            </button>

            {messages.length > 0 &&
              (confirmClear ? (
                <div className="inline-flex items-center gap-1 rounded-full px-2 py-0.5" style={{ backgroundColor: 'var(--hh-red-bg)' }}>
                  <button
                    type="button"
                    onClick={async () => {
                      const next = await window.halfHarness.spaceClearMessages(spaceId);
                      onSnapshotChange(next);
                      setConfirmClear(false);
                      onToast('已清空本空间群聊记录');
                    }}
                    className="text-[11px] font-semibold"
                    style={{ color: 'var(--hh-red)' }}
                  >
                    确认清空
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="text-[11px] opacity-70 hover:opacity-100"
                  >
                    取消
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11.5px] transition hover:opacity-90"
                  style={{
                    backgroundColor: 'var(--hh-well)',
                    color: 'var(--hh-fg-muted)',
                    border: '1px solid var(--hh-border)'
                  }}
                  title="清空当前协奏空间的群聊与交付记录"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              ))}

            <button
              type="button"
              onClick={() => setPanelOpen((v) => !v)}
              className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11.5px] transition hover:opacity-90"
              style={{
                backgroundColor: panelOpen ? 'var(--hh-selected)' : 'var(--hh-well)',
                color: panelOpen ? 'var(--hh-accent)' : 'var(--hh-fg-secondary)',
                border: '1px solid var(--hh-border)'
              }}
              title={panelOpen ? '收起成员与 MCP 面板' : '展开成员与 MCP 面板'}
            >
              <PanelRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Relay Circuit Breaker Banner */}
        {snapshot?.paused && (
          <div
            className="flex shrink-0 items-center justify-between gap-2 px-4 py-2 text-[12px]"
            style={{
              backgroundColor: 'var(--hh-amber-bg)',
              color: 'var(--hh-amber)',
              borderBottom: '1px solid var(--hh-border)'
            }}
          >
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>自动接力已暂停（当前 {snapshot.relayCount}/{snapshot.maxRelayHops} 轮），直接发言或点击继续可重置计数器。</span>
            </div>
            <button
              type="button"
              onClick={async () => {
                const next = await window.halfHarness.spaceResetRelay(spaceId);
                onSnapshotChange(next);
              }}
              className="inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11.5px] font-semibold"
              style={{ backgroundColor: 'var(--hh-accent)', color: 'var(--hh-accent-fg)' }}
            >
              <RotateCcw className="h-3 w-3" />
              继续接力
            </button>
          </div>
        )}

        {/* Group Chat Feed */}
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4">
          {messages.length === 0 && runningPanes.length === 0 ? (
            <div
              className="mx-auto my-8 max-w-[520px] rounded-2xl p-6 text-center"
              style={{ backgroundColor: 'var(--hh-well)', border: '1px solid var(--hh-border)' }}
            >
              <div
                className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-2xl"
                style={{ backgroundColor: 'var(--hh-accent-soft)', color: 'var(--hh-accent)' }}
              >
                <Users className="h-5 w-5" />
              </div>
              <div className="text-[14.5px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
                欢迎进入协奏空间
              </div>
              <p className="mt-1.5 text-[12.5px] leading-6" style={{ color: 'var(--hh-fg-muted)' }}>
                在这里，HH 内置 API 模型、本机官方订阅 CLI（Claude Code / Codex / Gemini CLI）以及通过右侧 MCP 接入的外部 IDE Agent（Antigravity / Cursor 等）可以在同一个群聊中互相 @ 协作并自动流转文件交付卡。
              </p>
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleSend('@all 请各位成员用 2 句话说明自己的专长，准备开始协作。')}
                  className="rounded-full px-3 py-1.5 text-[12px] font-medium transition hover:opacity-90"
                  style={{ backgroundColor: 'var(--hh-accent)', color: 'var(--hh-accent-fg)' }}
                >
                  @all 发起全员碰头
                </button>
                <button
                  type="button"
                  onClick={() => setShowDeliverableForm(true)}
                  className="rounded-full px-3 py-1.5 text-[12px] font-medium transition hover:opacity-90"
                  style={{
                    backgroundColor: 'var(--hh-surface)',
                    color: 'var(--hh-fg)',
                    border: '1px solid var(--hh-border)'
                  }}
                >
                  发布当前变更交付卡
                </button>
              </div>
            </div>
          ) : (
            <>
              {messages.map((msg) => {
                if (msg.senderKind === 'system') {
                  return (
                    <div key={msg.id} id={`space-msg-${msg.seq}`} className="flex justify-center">
                      <span
                        className="rounded-full px-3 py-1 text-[11.5px]"
                        style={{ backgroundColor: 'var(--hh-well)', color: 'var(--hh-fg-muted)' }}
                      >
                        {msg.text}
                      </span>
                    </div>
                  );
                }

                const isUser = msg.senderKind === 'user';
                const member = members.find(
                  (m) => m.handle.toLowerCase() === msg.senderHandle.toLowerCase()
                );
                const kindBadge = msg.senderKind !== 'user' ? KIND_META[msg.senderKind] : null;
                const ep = findEndpointForPane(member?.paneId);
                const quotedMsg =
                  typeof msg.replyToSeq === 'number'
                    ? messages.find((m) => m.seq === msg.replyToSeq)
                    : undefined;

                return (
                  <div
                    key={msg.id}
                    id={`space-msg-${msg.seq}`}
                    className={`group flex flex-col rounded-2xl ${isUser ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`mb-1 flex items-center gap-1.5 text-[11.5px] ${
                        isUser ? 'flex-row-reverse' : ''
                      }`}
                    >
                      {!isUser && member?.model && (
                        <ModelBrandIcon modelId={member.model} providerName={ep?.name} size={14} />
                      )}
                      <span className="font-semibold" style={{ color: 'var(--hh-fg)' }}>
                        {isUser ? '你' : `@${msg.senderHandle}`}
                      </span>
                      {kindBadge && (
                        <span
                          className="rounded-full px-1.5 py-0.2 text-[10px] font-semibold"
                          style={{ backgroundColor: kindBadge.bg, color: kindBadge.fg }}
                          title={kindBadge.title}
                        >
                          {kindBadge.label}
                        </span>
                      )}
                      {!isUser && (member?.clientName || member?.model) && (
                        <span
                          className="max-w-[160px] truncate text-[11px]"
                          style={{ color: 'var(--hh-fg-subtle)' }}
                        >
                          {member.clientName || member.model}
                        </span>
                      )}
                      <span className="text-[10.5px]" style={{ color: 'var(--hh-fg-subtle)' }}>
                        #{msg.seq} · {formatTime(msg.createdAt)}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setReplyTarget(msg);
                          if (!isUser && !input.includes(`@${msg.senderHandle}`)) {
                            insertMention(msg.senderHandle);
                          } else {
                            textareaRef.current?.focus();
                          }
                        }}
                        className="inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10.5px] opacity-0 transition group-hover:opacity-80 hover:!opacity-100"
                        style={{ backgroundColor: 'var(--hh-well)', color: 'var(--hh-fg-muted)' }}
                        title="引用回复此消息"
                      >
                        <CornerUpLeft className="h-3 w-3" />
                        回复
                      </button>
                    </div>

                    <div
                      className="max-w-[85%] rounded-2xl px-3.5 py-2.5 text-[13px] leading-6"
                      style={{
                        backgroundColor: isUser ? 'var(--hh-accent-soft)' : 'var(--hh-well)',
                        color: 'var(--hh-fg)',
                        border: isUser ? '1px solid var(--hh-accent)' : '1px solid var(--hh-border)'
                      }}
                    >
                      {quotedMsg && (
                        <button
                          type="button"
                          onClick={() => scrollToSeq(quotedMsg.seq)}
                          className="mb-2 flex w-full items-center gap-1.5 rounded-lg px-2 py-1 text-left text-[11.5px] transition hover:opacity-90"
                          style={{
                            backgroundColor: 'var(--hh-surface)',
                            borderLeft: '2px solid var(--hh-accent)',
                            color: 'var(--hh-fg-muted)'
                          }}
                        >
                          <span className="shrink-0 font-semibold" style={{ color: 'var(--hh-fg-secondary)' }}>
                            #{quotedMsg.seq} {quotedMsg.senderKind === 'user' ? '你' : `@${quotedMsg.senderHandle}`}:
                          </span>
                          <span className="truncate">{quotedMsg.text}</span>
                        </button>
                      )}

                      {msg.mentions.length > 0 && (
                        <div className="mb-1.5 flex flex-wrap gap-1">
                          {msg.mentions.map((h) => (
                            <span
                              key={h}
                              className="hh-code-font rounded-md px-1.5 py-0.5 text-[10.5px] font-semibold"
                              style={{ backgroundColor: 'var(--hh-accent-soft)', color: 'var(--hh-accent)' }}
                            >
                              @{h}
                            </span>
                          ))}
                        </div>
                      )}

                      {(() => {
                        const { attachedPaths, body } = parseAttachedFilesBlock(msg.text);
                        return (
                          <div className="break-words text-[13.5px]">
                            {attachedPaths.length > 0 && (
                              <div className={`${body ? 'mb-2' : ''} flex flex-wrap gap-1.5`}>
                                {attachedPaths.map((fp) => {
                                  const { baseName } = splitDisplayPath(fp);
                                  return (
                                    <span
                                      key={fp}
                                      title={fp}
                                      data-hh-file-path={fp}
                                      className="inline-flex max-w-[200px] items-center gap-1.5 rounded-xl px-2.5 py-1 text-[12px]"
                                      style={{
                                        backgroundColor: 'var(--hh-well)',
                                        border: '1px solid var(--hh-border)',
                                        color: 'var(--hh-fg)'
                                      }}
                                    >
                                      <FileExtBadge filePath={fp} />
                                      <span className="truncate font-medium">{baseName}</span>
                                    </span>
                                  );
                                })}
                              </div>
                            )}
                            {body && (
                              <MarkdownRenderer
                                content={body}
                                onOpenLink={(url) => void window.halfHarness.openExternalUrl(url)}
                              />
                            )}
                          </div>
                        );
                      })()}

                      {msg.deliverable && (
                        <div
                          className="mt-2.5 rounded-xl p-3"
                          style={{
                            backgroundColor: 'var(--hh-surface)',
                            border: '1px solid var(--hh-border)'
                          }}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 text-[12.5px] font-semibold">
                              <FileDiff className="h-3.5 w-3.5" style={{ color: 'var(--hh-accent)' }} />
                              <span>{msg.deliverable.title}</span>
                            </div>
                            <span
                              className="rounded-full px-2 py-0.5 text-[10.5px] font-semibold"
                              style={{
                                backgroundColor: DELIVERABLE_STATUS_META[msg.deliverable.status].bg,
                                color: DELIVERABLE_STATUS_META[msg.deliverable.status].fg
                              }}
                            >
                              {DELIVERABLE_STATUS_META[msg.deliverable.status].label}
                              {msg.deliverable.reviewerHandle ? ` · @${msg.deliverable.reviewerHandle}` : ''}
                            </span>
                          </div>

                          {msg.deliverable.files.length > 0 ? (
                            <div className="mt-2 max-h-32 space-y-1 overflow-y-auto font-mono text-[11px]">
                              {msg.deliverable.files.map((f) => (
                                <div key={f.path} className="flex items-center justify-between gap-2">
                                  <span className="truncate" style={{ color: 'var(--hh-fg-secondary)' }}>
                                    [{f.status}] {f.path}
                                  </span>
                                  <span className="shrink-0 space-x-1.5">
                                    {typeof f.added === 'number' && (
                                      <span style={{ color: 'var(--hh-green)' }}>+{f.added}</span>
                                    )}
                                    {typeof f.removed === 'number' && (
                                      <span style={{ color: 'var(--hh-red)' }}>-{f.removed}</span>
                                    )}
                                  </span>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <div className="mt-1.5 text-[11.5px]" style={{ color: 'var(--hh-fg-subtle)' }}>
                              当前工作区暂无未提交 Git 差异
                            </div>
                          )}

                          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={onOpenGitDiff}
                              className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium transition hover:opacity-90"
                              style={{
                                backgroundColor: 'var(--hh-well)',
                                color: 'var(--hh-fg)',
                                border: '1px solid var(--hh-border)'
                              }}
                            >
                              <GitBranch className="h-3 w-3" />
                              查看差异
                            </button>

                            <div className="relative">
                              <button
                                type="button"
                                onClick={() =>
                                  setReviewPickerDelivId((cur) =>
                                    cur === msg.deliverable!.id ? null : msg.deliverable!.id
                                  )
                                }
                                className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium transition hover:opacity-90"
                                style={{
                                  backgroundColor: 'var(--hh-amber-bg)',
                                  color: 'var(--hh-amber)'
                                }}
                              >
                                交给评审 ▾
                              </button>
                              {reviewPickerDelivId === msg.deliverable.id && (
                                <div
                                  className="hh-popover-surface absolute left-0 bottom-full z-30 mb-1 min-w-[160px] rounded-xl p-1 text-[11.5px]"
                                >
                                  {members
                                    .filter(
                                      (m) => m.handle.toLowerCase() !== msg.deliverable!.authorHandle.toLowerCase()
                                    )
                                    .map((m) => (
                                      <button
                                        key={m.handle}
                                        type="button"
                                        onClick={() => {
                                          setReviewPickerDelivId(null);
                                          void handleUpdateDeliverable(msg.deliverable!, 'reviewing', m.handle);
                                        }}
                                        className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left transition hover:bg-black/5 dark:hover:bg-white/10"
                                      >
                                        <span className="hh-code-font font-semibold">@{m.handle}</span>
                                        <span className="text-[10px] opacity-65">{m.kind.toUpperCase()}</span>
                                      </button>
                                    ))}
                                </div>
                              )}
                            </div>

                            {msg.deliverable.status !== 'approved' && (
                              <button
                                type="button"
                                onClick={() => void handleUpdateDeliverable(msg.deliverable!, 'approved')}
                                className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium transition hover:opacity-90"
                                style={{ backgroundColor: 'var(--hh-green-bg)', color: 'var(--hh-green)' }}
                              >
                                <CheckCircle2 className="h-3 w-3" />
                                验收通过
                              </button>
                            )}
                            {msg.deliverable.status !== 'changes_requested' && (
                              <button
                                type="button"
                                onClick={() => void handleUpdateDeliverable(msg.deliverable!, 'changes_requested')}
                                className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium transition hover:opacity-90"
                                style={{ backgroundColor: 'var(--hh-red-bg)', color: 'var(--hh-red)' }}
                              >
                                <XCircle className="h-3 w-3" />
                                请求修改
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}

              {/* Live Streaming / Working Placeholder Cards */}
              {runningPanes.map((p) => {
                const ep = config.endpoints.find((e) => e.id === p.endpointId);
                const lastAssistant = [...p.messages].reverse().find((m) => m.role === 'assistant');
                const preview = lastAssistant?.content?.trim().slice(-160) || '';
                const kindBadge = KIND_META[p.protocol === 'local-cli' ? 'cli' : 'api'];
                return (
                  <div key={`live-${p.id}`} className="flex flex-col items-start">
                    <div className="mb-1 flex items-center gap-1.5 text-[11.5px]">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" style={{ color: 'var(--hh-accent)' }} />
                      {p.model && <ModelBrandIcon modelId={p.model} providerName={ep?.name} size={13} />}
                      <span className="font-semibold" style={{ color: 'var(--hh-fg)' }}>
                        @{p.handle}
                      </span>
                      <span
                        className="rounded-full px-1.5 text-[10px] font-semibold"
                        style={{ backgroundColor: kindBadge.bg, color: kindBadge.fg }}
                      >
                        {kindBadge.label}
                      </span>
                      <span className="text-[11px]" style={{ color: 'var(--hh-accent)' }}>
                        {p.focus || '正在思考与处理…'}
                      </span>
                    </div>
                    <div
                      className="flex max-w-[85%] items-center gap-3 rounded-2xl px-3.5 py-2 text-[12px]"
                      style={{
                        backgroundColor: 'var(--hh-well)',
                        border: '1px dashed var(--hh-accent)',
                        color: 'var(--hh-fg-muted)'
                      }}
                    >
                      <span className="line-clamp-2 flex-1">
                        {preview ? `…${preview}` : '正在执行并整理回复，完成后将自动同步到群聊…'}
                      </span>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onFocusPane(p.id)}
                          className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium transition hover:opacity-90"
                          style={{ backgroundColor: 'var(--hh-surface)', color: 'var(--hh-fg)', border: '1px solid var(--hh-border)' }}
                        >
                          <ExternalLink className="h-3 w-3" />
                          实时过程
                        </button>
                        <button
                          type="button"
                          onClick={() => onAbortPane(p.id)}
                          className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium transition hover:opacity-90"
                          style={{ backgroundColor: 'var(--hh-red-bg)', color: 'var(--hh-red)' }}
                          title="停止该成员当前运行"
                        >
                          <Square className="h-2.5 w-2.5 fill-current" />
                          停止
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </>
          )}
          <div ref={feedEndRef} />
        </div>

        {/* Inline Deliverable Form (Optional) */}
        {showDeliverableForm && (
          <div
            className="mx-3 mb-2 space-y-2 rounded-2xl p-3 text-[12px]"
            style={{ backgroundColor: 'var(--hh-well)', border: '1px solid var(--hh-border)' }}
          >
            <div className="flex items-center justify-between">
              <span className="font-semibold" style={{ color: 'var(--hh-fg)' }}>
                发布工作区文件交付卡（自动抓取当前 Git 变更）
              </span>
              <button
                type="button"
                onClick={() => setShowDeliverableForm(false)}
                className="text-[11px] opacity-70 hover:opacity-100"
              >
                取消
              </button>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <input
                type="text"
                value={delivTitle}
                onChange={(e) => setDelivTitle(e.target.value)}
                placeholder="交付标题，例如：完成登录页与鉴权接口"
                className="hh-input px-2.5 py-1.5 text-[12px]"
              />
              <select
                value={delivReviewer}
                onChange={(e) => setDelivReviewer(e.target.value)}
                className="hh-input px-2.5 py-1.5 text-[12px]"
              >
                <option value="">不指定评审人（仅发布）</option>
                {members.map((m) => (
                  <option key={m.handle} value={m.handle}>
                    交给 @{m.handle} 评审（{m.kind.toUpperCase()}）
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={delivSummary}
                onChange={(e) => setDelivSummary(e.target.value)}
                placeholder="补充说明（可选）"
                className="hh-input flex-1 px-2.5 py-1.5 text-[12px]"
              />
              <button
                type="button"
                onClick={() => void handlePublishDeliverable()}
                className="inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[12px] font-semibold"
                style={{ backgroundColor: 'var(--hh-accent)', color: 'var(--hh-accent-fg)' }}
              >
                <Send className="h-3 w-3" />
                发布
              </button>
            </div>
          </div>
        )}

        {/* Bottom Group Composer */}
        <div className="relative shrink-0 p-3 pt-2" style={{ borderTop: '1px solid var(--hh-border)' }}>
          {/* @Mention Autocomplete Popover */}
          {mentionQuery !== null && mentionCandidates.length > 0 && (
            <div className="hh-popover-surface absolute bottom-full left-3 z-40 mb-1.5 w-[260px] rounded-2xl p-1.5 text-[12px]">
              <div className="px-2 py-1 text-[10.5px]" style={{ color: 'var(--hh-fg-subtle)' }}>
                选择要 @ 唤醒的成员（↑↓ 选择，Enter 插入）
              </div>
              {mentionCandidates.map((cand, idx) => {
                const active = idx === mentionIdx;
                const badge = cand.kind ? KIND_META[cand.kind] : null;
                return (
                  <button
                    key={cand.handle}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      applyMentionCandidate(cand.handle);
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left transition"
                    style={{
                      backgroundColor: active ? 'var(--hh-accent-soft)' : 'transparent',
                      color: active ? 'var(--hh-accent)' : 'var(--hh-fg)'
                    }}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="hh-code-font font-semibold">@{cand.handle}</span>
                        {badge && (
                          <span
                            className="rounded-full px-1.5 text-[9.5px] font-semibold"
                            style={{ backgroundColor: badge.bg, color: badge.fg }}
                          >
                            {badge.label}
                          </span>
                        )}
                      </div>
                      <div className="truncate text-[10.5px] opacity-70">{cand.sub}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {/* Reply Quote Bar */}
          {replyTarget && (
            <div
              className="mb-2 flex items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-[11.5px]"
              style={{
                backgroundColor: 'var(--hh-well)',
                borderLeft: '3px solid var(--hh-accent)',
                color: 'var(--hh-fg-muted)'
              }}
            >
              <div className="min-w-0 flex-1 truncate">
                <span className="font-semibold" style={{ color: 'var(--hh-fg)' }}>
                  回复 #{replyTarget.seq} {replyTarget.senderKind === 'user' ? '你' : `@${replyTarget.senderHandle}`}：
                </span>
                {replyTarget.text}
              </div>
              <button
                type="button"
                onClick={() => setReplyTarget(null)}
                className="shrink-0 opacity-65 hover:opacity-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          <div className="mb-2 flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => insertMention('all')}
              className="hh-code-font rounded-full px-2 py-0.5 text-[11px] font-medium transition hover:opacity-90"
              style={{
                backgroundColor: 'var(--hh-accent-soft)',
                color: 'var(--hh-accent)'
              }}
            >
              @all
            </button>
            {members.map((m) => (
              <button
                key={m.handle}
                type="button"
                onClick={() => insertMention(m.handle)}
                className="hh-code-font inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium transition hover:opacity-90"
                style={{
                  backgroundColor: 'var(--hh-well)',
                  color: 'var(--hh-fg-secondary)',
                  border: '1px solid var(--hh-border)'
                }}
                title={`点击插入 @${m.handle}（${m.kind.toUpperCase()}）`}
              >
                <span>@{m.handle}</span>
                <span className="text-[9.5px] opacity-65">{m.kind.toUpperCase()}</span>
              </button>
            ))}
            <button
              type="button"
              onClick={() => setShowDeliverableForm((v) => !v)}
              className="ml-auto inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium transition hover:opacity-90"
              style={{
                backgroundColor: showDeliverableForm ? 'var(--hh-accent-soft)' : 'var(--hh-well)',
                color: showDeliverableForm ? 'var(--hh-accent)' : 'var(--hh-fg-secondary)',
                border: '1px solid var(--hh-border)'
              }}
            >
              <FileDiff className="h-3 w-3" />
              交付卡
            </button>
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              if (e.dataTransfer?.files?.length) {
                handleSpaceFiles(e.dataTransfer.files);
              }
            }}
            className="flex flex-col gap-1.5 rounded-2xl px-3 py-2 transition"
            style={{
              backgroundColor: 'var(--hh-well)',
              border: `1px solid ${dragActive ? 'var(--hh-accent)' : 'var(--hh-border)'}`
            }}
          >
            {attachedFiles.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                {attachedFiles.map((f) => (
                  <div
                    key={f.id}
                    title={f.filePath}
                    data-hh-file-path={f.filePath}
                    className="group relative inline-flex max-w-[180px] items-center gap-2 rounded-xl px-2.5 py-1.5 text-[12px]"
                    style={{
                      backgroundColor: 'var(--hh-card)',
                      border: '1px solid var(--hh-border)',
                      color: 'var(--hh-fg)'
                    }}
                  >
                    <FileExtBadge filePath={f.filePath} />
                    <span className="truncate font-medium">{f.name}</span>
                    <button
                      type="button"
                      title="移除附件"
                      onClick={() => setAttachedFiles((prev) => prev.filter((x) => x.id !== f.id))}
                      className="absolute -right-1.5 -top-1.5 flex h-4 w-4 items-center justify-center rounded-full shadow-xs transition hover:scale-105"
                      style={{
                        backgroundColor: 'var(--hh-card)',
                        border: '1px solid var(--hh-border-strong)',
                        color: 'var(--hh-fg-muted)'
                      }}
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
            <div className="flex items-end gap-2">
            <textarea
              ref={textareaRef}
              rows={2}
              value={input}
              onChange={(e) => handleInputChange(e.target.value)}
              onPaste={(e) => {
                const dtFiles = e.clipboardData?.files;
                if (dtFiles && dtFiles.length > 0) {
                  e.preventDefault();
                  handleSpaceFiles(dtFiles);
                  return;
                }
                const plainText = e.clipboardData?.getData('text/plain');
                if (!plainText && window.halfHarness.readClipboardFilePaths) {
                  void window.halfHarness.readClipboardFilePaths().then((paths) => {
                    if (paths.length > 0) addFilePaths(paths);
                  });
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Backspace' && !input && attachedFiles.length > 0 && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  setAttachedFiles((prev) => prev.slice(0, -1));
                  return;
                }
                if (mentionQuery !== null && mentionCandidates.length > 0) {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setMentionIdx((i) => (i + 1) % mentionCandidates.length);
                    return;
                  }
                  if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setMentionIdx((i) => (i - 1 + mentionCandidates.length) % mentionCandidates.length);
                    return;
                  }
                  if (e.key === 'Enter' || e.key === 'Tab') {
                    e.preventDefault();
                    applyMentionCandidate(mentionCandidates[mentionIdx]?.handle ?? mentionCandidates[0].handle);
                    return;
                  }
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    setMentionQuery(null);
                    return;
                  }
                }
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              placeholder="向协奏空间发送消息… 输入 @ 触发成员补全，唤醒内置模型 / 订阅 CLI / 外部 MCP Agent"
              className="max-h-36 min-h-[40px] flex-1 resize-none bg-transparent text-[13px] leading-5 outline-none"
              style={{ color: 'var(--hh-fg)' }}
            />
            <VoiceMicButton
              voice={config.voice}
              disabled={sending}
              onTranscribed={(spoken) => {
                setInput((prev) => (prev.trim() ? `${prev.trimEnd()} ${spoken}` : spoken));
                textareaRef.current?.focus();
              }}
              onError={onToast}
            />
            <button
              type="button"
              disabled={(!input.trim() && attachedFiles.length === 0) || sending}
              onClick={() => void handleSend()}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition disabled:opacity-40"
              style={{ backgroundColor: 'var(--hh-accent)', color: 'var(--hh-accent-fg)' }}
              title="发送（Enter）"
            >
              {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowUp className="h-4 w-4" />}
            </button>
            </div>
          </div>
        </div>
      </div>

      {/* Right Space Info Panel: Members + External MCP Bridge + Shared Board */}
      {panelOpen && (
        <div className="hh-sheet-surface flex w-[292px] shrink-0 flex-col gap-3 overflow-y-auto rounded-[14px] p-3">
          {/* Members Section */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-[12px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
                <Users className="h-3.5 w-3.5" style={{ color: 'var(--hh-accent)' }} />
                成员（{members.length}）
              </span>
              {panes.length < 4 && (
                <button
                  type="button"
                  onClick={onAddPane}
                  className="inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[11px] font-medium transition hover:opacity-90"
                  style={{
                    backgroundColor: 'var(--hh-well)',
                    color: 'var(--hh-fg-secondary)',
                    border: '1px solid var(--hh-border)'
                  }}
                >
                  <Plus className="h-3 w-3" />
                  席位
                </button>
              )}
            </div>
            <div className="space-y-1.5">
              {members.map((m) => {
                const badge = KIND_META[m.kind];
                return (
                  <div
                    key={m.handle}
                    className="flex items-center justify-between gap-2 rounded-xl px-2.5 py-2"
                    style={{ backgroundColor: 'var(--hh-well)', border: '1px solid var(--hh-border)' }}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        {m.status === 'busy' ? (
                          <Loader2 className="h-3 w-3 shrink-0 animate-spin" style={{ color: 'var(--hh-accent)' }} />
                        ) : (
                          <span
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{
                              backgroundColor:
                                m.status === 'waiting'
                                  ? '#8b5cf6'
                                  : m.status === 'online'
                                    ? 'var(--hh-green)'
                                    : 'var(--hh-fg-subtle)'
                            }}
                            title={m.status === 'waiting' ? '正在等待 @ 提及' : m.status}
                          />
                        )}
                        <span className="hh-code-font truncate text-[12px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
                          @{m.handle}
                        </span>
                        <span
                          className="rounded-full px-1.5 text-[9.5px] font-semibold"
                          style={{ backgroundColor: badge.bg, color: badge.fg }}
                        >
                          {badge.label}
                        </span>
                      </div>
                      <div className="mt-0.5 truncate text-[11px]" style={{ color: 'var(--hh-fg-muted)' }}>
                        {m.clientName || m.model || m.displayName}
                        {m.status === 'waiting' ? ' · 监听中' : ''}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      {m.paneId && (
                        <button
                          type="button"
                          onClick={() => onFocusPane(m.paneId!)}
                          className="rounded-lg p-1 opacity-65 transition hover:opacity-100"
                          title="切到聚焦单窗查看该席位详细过程"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </button>
                      )}
                      {m.kind === 'mcp' && (
                        <button
                          type="button"
                          onClick={async () => {
                            const next = await window.halfHarness.spaceRemoveMember({
                              spaceId,
                              handle: m.handle
                            });
                            onSnapshotChange(next);
                          }}
                          className="rounded-lg p-1 opacity-65 transition hover:opacity-100"
                          title="移除该外部成员"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* External Agent MCP Bridge Section */}
          <div
            className="rounded-xl p-3"
            style={{ backgroundColor: 'var(--hh-well)', border: '1px solid var(--hh-border)' }}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-[12px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
                <Plug className="h-3.5 w-3.5" style={{ color: '#8b5cf6' }} />
                接入外部订阅 Agent
              </span>
              <button
                type="button"
                disabled={mcpLoading}
                onClick={() => void handleToggleMcp()}
                className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition hover:opacity-90"
                style={{
                  backgroundColor: mcp?.running ? 'var(--hh-red-bg)' : 'var(--hh-accent)',
                  color: mcp?.running ? 'var(--hh-red)' : 'var(--hh-accent-fg)'
                }}
              >
                {mcpLoading ? '处理中…' : mcp?.running ? '停止服务' : '启动 MCP'}
              </button>
            </div>
            <p className="mt-1.5 text-[11px] leading-5" style={{ color: 'var(--hh-fg-muted)' }}>
              无需反代订阅：本机官方 CLI 可直接作为席位加入；Antigravity / Cursor / Claude Desktop 可用固定端口本地 MCP 持久接入。
            </p>

            {mcp?.running && (
              <div className="mt-2.5 space-y-2">
                <div className="hh-segmented w-full text-[10.5px]">
                  <button
                    type="button"
                    data-active={mcpSnippetTab === 'json'}
                    onClick={() => setMcpSnippetTab('json')}
                    className="hh-segmented-item flex-1 py-0.5"
                  >
                    JSON (AGY/Cursor)
                  </button>
                  <button
                    type="button"
                    data-active={mcpSnippetTab === 'cli'}
                    onClick={() => setMcpSnippetTab('cli')}
                    className="hh-segmented-item flex-1 py-0.5"
                  >
                    CLI 一行接入
                  </button>
                </div>

                <div
                  className="hh-code-font truncate rounded-lg px-2 py-1 text-[10.5px]"
                  style={{
                    backgroundColor: 'var(--hh-surface)',
                    color: 'var(--hh-fg-secondary)',
                    border: '1px solid var(--hh-border)'
                  }}
                  title={mcpSnippetTab === 'json' ? mcp.url : mcpCliCmd}
                >
                  {mcpSnippetTab === 'json' ? mcp.url : mcpCliCmd}
                </div>

                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      void copyText(
                        'mcp-cfg',
                        mcpSnippetTab === 'json' ? mcpConfigJson : mcpCliCmd,
                        mcpSnippetTab === 'json' ? ' MCP 配置 JSON' : ' CLI 接入命令'
                      )
                    }
                    className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-medium transition hover:opacity-90"
                    style={{
                      backgroundColor: 'var(--hh-surface)',
                      color: 'var(--hh-fg)',
                      border: '1px solid var(--hh-border)'
                    }}
                  >
                    {copiedKey === 'mcp-cfg' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    {mcpSnippetTab === 'json' ? '复制配置' : '复制命令'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void copyText('mcp-prompt', externalJoinPrompt, '加入指令')}
                    className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-medium transition hover:opacity-90"
                    style={{
                      backgroundColor: 'var(--hh-surface)',
                      color: 'var(--hh-fg)',
                      border: '1px solid var(--hh-border)'
                    }}
                  >
                    {copiedKey === 'mcp-prompt' ? <Check className="h-3 w-3" /> : <Terminal className="h-3 w-3" />}
                    加入指令
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Shared Board Section */}
          <div className="flex min-h-[140px] flex-1 flex-col">
            <div className="mb-1.5 flex items-center gap-1.5 text-[12px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
              <ClipboardList className="h-3.5 w-3.5" style={{ color: 'var(--hh-accent)' }} />
              共享白板（项目决策）
            </div>
            <textarea
              value={sharedBoard}
              onChange={(e) => onUpdateBoard(e.target.value)}
              placeholder="记录已达成的接口约定、约束条件与重要结论（自动同步给所有成员与外部 MCP Agent）…"
              className="hh-input min-h-[120px] flex-1 resize-none p-2.5 text-[11.5px] leading-5"
            />
          </div>
        </div>
      )}
    </div>
  );
};
