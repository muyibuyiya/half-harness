import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  ArrowRightLeft,
  ArrowDown,
  BookmarkPlus,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Crown,
  Download,
  ExternalLink,
  FileCode2,
  FileText,
  FolderOpen,
  FolderPlus,
  GitFork,
  Globe,
  Layers,
  Link2,
  Play,
  Quote,
  RotateCcw,
  RotateCw,
  Search,
  Send,
  ThumbsDown,
  ThumbsUp,
  X,
  ZoomIn
} from 'lucide-react';
import { copyImageDataUrl, downloadImageDataUrl } from '../utils/imageActions';
import { formatCompactTokens } from '../utils/formatTokens';
import { useI18n } from '../i18n';
import type {
  ApprovalDecision,
  ChatMessage,
  CustomCommandEntry,
  FileChangeItem,
  HarnessConfig,
  ImageAttachment,
  PaneState,
  ProjectRecord
} from '../types';
import { BrandLogo } from './BrandLogo';
import { ChangedFilesCard } from './ChangedFilesCard';
import { FileExtBadge, parseAttachedFilesBlock, splitDisplayPath } from './FileTypeIcon';
import { useContextMenu } from './ContextMenu';
import { PromptQueue } from './PromptQueue';
import type {QueuedPrompt, QueueAction} from '../types';
import { FloatingComposer, type ComposerDraft } from './FloatingComposer';
import { MarkdownRenderer } from './MarkdownRenderer';
import { MinimapRail } from './MinimapRail';
import { PlanCard } from './PlanCard';
import { ThinkingBlock } from './ThinkingBlock';
import { WorkedForBlock } from './WorkedForBlock';

function parseFriendlyApiError(raw: string): {
  title: string;
  message: string;
  hint?: string;
  code?: string;
  raw: string;
} {
  const statusMatch = raw.match(/HTTP\s+(\d{3})/i);
  const status = statusMatch ? Number(statusMatch[1]) : null;

  let jsonMsg = '';
  let jsonCode = '';
  const braceIdx = raw.indexOf('{');
  if (braceIdx !== -1) {
    try {
      const parsed = JSON.parse(raw.slice(braceIdx)) as {
        error?: { message?: string; code?: string; type?: string } | string;
        message?: string;
      };
      if (typeof parsed.error === 'string') {
        jsonMsg = parsed.error;
      } else if (parsed.error && typeof parsed.error === 'object') {
        jsonMsg = parsed.error.message || '';
        jsonCode = parsed.error.code || parsed.error.type || '';
      } else if (parsed.message) {
        jsonMsg = parsed.message;
      }
    } catch {
      // keep raw fallback
    }
  }

  const combined = `${jsonCode} ${jsonMsg} ${raw}`;
  const isInsufficientBalance =
    status === 402 ||
    /insufficient[_\s-]*(balance|quota|funds|credit)|billing|arrears|out of credit|余额不足|欠费|额度不足/i.test(
      combined
    );
  const isContextOverflow =
    /context[_\s-]*length[_\s-]*exceeded|maximum context length|prompt is too long|too many tokens|context window|输入过长|上下文.*超/i.test(
      combined
    );
  const isContentFilter =
    /content[_\s-]*(policy|filter|management)|safety|sensitive|moderation|inappropriate|内容.*安全|敏感内容/i.test(
      combined
    );
  const isNetworkError =
    /fetch failed|ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|UND_ERR_|socket hang up|network error|timed out|超时|无法连接/i.test(
      combined
    );

  let title = '请求失败';
  let hint: string | undefined;

  if (jsonCode === 'client_not_allowed' || /仅支持.*官方.*客户端/.test(jsonMsg)) {
    title = status ? `客户端受限 (${status})` : '客户端受限';
    hint =
      '该服务端限制了第三方客户端直连。你可以切换支持通用 API 的接口，或在「设置 → 模型与 API」中选择「本地 CLI」桥接本机已安装的官方客户端。';
  } else if (jsonCode === 'chat_completions_disabled' || /\/v1\/responses/.test(jsonMsg)) {
    title = status ? `接口协议不匹配 (${status})` : '接口协议不匹配';
    hint = '请在「设置 → 模型与 API」中将该提供商的连接协议切换为 Responses。';
  } else if (isInsufficientBalance) {
    title = status ? `服务商账户余额不足 (${status})` : '服务商账户余额不足';
    hint =
      '当前所选 API 服务商账户余额或额度已耗尽（非软件故障）。请前往服务商后台充值后点击「重试」，或在左下角切换其他可用模型继续。';
  } else if (isContextOverflow) {
    title = status ? `对话上下文超出模型上限 (${status})` : '对话上下文超出模型上限';
    hint =
      '当前历史消息或附件体积超过该模型的窗口限制。可点击顶部「压缩上下文」精简历史，或新开对话继续。';
  } else if (isContentFilter) {
    title = status ? `内容被服务商安全策略拦截 (${status})` : '内容被服务商安全策略拦截';
    hint = '模型服务商拒绝处理本次请求内容，请调整表述或移除敏感片段后重试。';
  } else if (status === 401 || /invalid[_\s-]*api[_\s-]*key|authentication[_\s-]*error|unauthorized/i.test(combined)) {
    title = 'API Key 认证失败 (401)';
    hint = '请前往「设置 → 模型与 API」检查该端点的 API Key 是否填写正确、未过期或未多出空格。';
  } else if (status === 403 || /permission[_\s-]*error|forbidden/i.test(combined)) {
    title = '无权访问该模型或接口 (403)';
    hint = '请确认你的账号已开通该模型权限、当前地区未被服务商限制，或检查网络代理设置。';
  } else if (status === 404 || /model[_\s-]*not[_\s-]*found/i.test(combined)) {
    title = '接口地址或模型不存在 (404)';
    hint = '请检查「设置 → 模型与 API」中的 Base URL（如是否缺少 /v1）及模型 ID 是否拼写正确。';
  } else if (status === 429 || /rate[_\s-]*limit|too many requests/i.test(combined)) {
    title = '触发服务商限流 (429)';
    hint = '当前请求频率或并发超出服务商限制，请稍等几秒后重试，或在「设置 → 运行环境」适当调低单端点并发上限。';
  } else if (status === 400) {
    title = '请求参数或模型能力不兼容 (400)';
    hint = '当前模型可能不支持该参数（例如视觉图片、工具调用或思考强度档位），可调整参数或更换模型后重试。';
  } else if (status === 529 || /overloaded/i.test(combined)) {
    title = status ? `服务商服务器过载 (${status})` : '服务商服务器过载';
    hint = '当前模型服务商负载过高，请稍后点击「重试」，或临时切换其他备用模型。';
  } else if (status && status >= 500) {
    title = `服务商服务器暂时不可用 (${status})`;
    hint = '模型服务商侧出现临时故障或网关超时，请稍后点击「重试」，或切换其他备用模型。';
  } else if (isNetworkError) {
    title = '无法连接到模型服务商';
    hint = '请检查网络连接与系统代理/VPN 设置；若连接本地模型（如 Ollama），请确认本地服务已启动且端口一致。';
  }

  return {
    title,
    message: jsonMsg || raw,
    hint,
    code: jsonCode || undefined,
    raw
  };
}

function formatTimeAgo(ts: number): string {
  const diff = Math.max(0, Date.now() - ts);
  const mins = Math.floor(diff / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

const USER_MSG_COLLAPSE_THRESHOLD_PX = 180;

const CollapsibleUserText: React.FC<{ content: string; locale: string }> = React.memo(
  ({ content, locale }) => {
    const textRef = useRef<HTMLDivElement | null>(null);
    const [expanded, setExpanded] = useState(false);
    const [isOverflowing, setIsOverflowing] = useState(false);

    React.useLayoutEffect(() => {
      const el = textRef.current;
      if (!el) return;
      const measure = () => {
        setIsOverflowing(el.scrollHeight > USER_MSG_COLLAPSE_THRESHOLD_PX);
      };
      measure();
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }, [content]);

    const expandLabel =
      ({ 'zh-CN': '展开', 'zh-TW': '展開', 'en-US': 'Expand', 'ja-JP': '展開' } as Record<string, string>)[
        locale
      ] ?? '展开';
    const collapseLabel =
      ({ 'zh-CN': '收起', 'zh-TW': '收起', 'en-US': 'Collapse', 'ja-JP': '折りたたむ' } as Record<string, string>)[
        locale
      ] ?? '收起';

    const collapsed = isOverflowing && !expanded;

    return (
      <div>
        <div
          ref={textRef}
          onClick={
            collapsed
              ? () => {
                  if (!window.getSelection()?.toString()) setExpanded(true);
                }
              : undefined
          }
          title={collapsed ? expandLabel : undefined}
          className={`whitespace-pre-wrap break-words ${
            collapsed
              ? 'max-h-[144px] cursor-pointer overflow-hidden'
              : isOverflowing
                ? 'hh-chat-scroll max-h-[420px] overflow-y-auto pr-1.5'
                : ''
          }`}
          style={
            collapsed
              ? {
                  maskImage: 'linear-gradient(to bottom, #000 62%, transparent 100%)',
                  WebkitMaskImage: 'linear-gradient(to bottom, #000 62%, transparent 100%)'
                }
              : undefined
          }
        >
          {content}
        </div>
        {isOverflowing && (
          <div
            className={`mt-1 flex items-center justify-end ${expanded ? 'pt-1' : ''}`}
            style={expanded ? { borderTop: '1px solid var(--hh-divider)' } : undefined}
          >
            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              className="inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[11.5px] font-medium transition"
              style={{ color: 'var(--hh-fg-muted)' }}
              onMouseEnter={(e) => {
                e.currentTarget.style.backgroundColor = 'var(--hh-muted)';
                e.currentTarget.style.color = 'var(--hh-fg)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.backgroundColor = 'transparent';
                e.currentTarget.style.color = 'var(--hh-fg-muted)';
              }}
            >
              {expanded ? (
                <>
                  <ChevronUp className="h-3 w-3" />
                  <span>{collapseLabel}</span>
                </>
              ) : (
                <>
                  <ChevronDown className="h-3 w-3" />
                  <span>{expandLabel}</span>
                </>
              )}
            </button>
          </div>
        )}
      </div>
    );
  }
);

import {teamText} from './TeamDialog';
import {SuggestionCard,type SuggestionAction} from './EnsembleSuggestion';
export const ChatPane: React.FC<{
  pane: PaneState;
  peers: PaneState[];
  config: HarnessConfig;
  projects: ProjectRecord[];
  boundProjectId: string | null;
  conversationId: string | null;
  onSuggestion?: SuggestionAction;
  draft: ComposerDraft;
  workspaceFiles: string[];
  customCommands: CustomCommandEntry[];
  sharedBoard: string;
  projectMemory: string;
  isSplitMode: boolean;
  fullWidthFocus?: boolean;
  hideComposer?: boolean;
  canClose: boolean;
  externalDraft?: { text: string; images?: ImageAttachment[]; nonce: number } | null;
  onDraftChange: (updater: (prev: ComposerDraft) => ComposerDraft) => void;
  onSelectProject: (projectId: string | null) => void;
  onOpenCreateProject: () => void;
  onQuickCreateDatedProject: () => void;
  onPreviewImages: (images: ImageAttachment[], index: number) => void;
  onIgnoreDenyRule: (rule: string, requestId: string) => void;
  onUpdatePane: (paneId: string, patch: Partial<PaneState>) => void;
  onToggleOrchestrator: (paneId: string) => void;
  onApprovePlan: (paneId: string) => void;
  onForkFromMessage: (paneId: string, messageId: string) => void;
  onFeedbackMessage: (paneId: string, messageId: string, feedback: 'up' | 'down' | null) => void;
  onRegenerateMessage: (paneId: string, messageId: string) => void;
  onSaveToMemory: (content: string) => void;
  onClosePane: (paneId: string) => void;
  onSend: (paneId: string, text: string, images?: ImageAttachment[]) => void;
  onQueuePrompt: (paneId:string,text:string,images?:ImageAttachment[],draft?:QueuedPrompt['draft'],behavior?:import('../../shared/types').QueueBehavior)=>void;
  onQueueAction:(paneId:string,item:QueuedPrompt,action:QueueAction)=>void;
  onAbort: (paneId: string) => void;
  onDecideApproval: (paneId: string, requestId: string, decision: ApprovalDecision) => void;
  onForward: (fromHandle: string, targetPaneId: string, content: string) => void;
  onResumePausedInbox: (paneId: string) => void;
  onRequestRevert: (paneId: string, message: ChatMessage) => void;
  onQuoteToComposer: (paneId: string, snippet: string) => void;
  onReviewFile: (file?: FileChangeItem, turnId?: string) => void;
  onUndo: () => void;
  onOpenApiSettings: () => void;
  onAddProject: () => void;
  onBindWorkspace: () => void;
  onOpenMcpDrawer: () => void;
  onOpenMcpSettings: () => void;
  onOpenLink: (url: string) => void;
  onOpenLinkInBuiltinBrowser?: (url: string) => void;
  onDismissUnboundBanner?: () => void;
  onInspectTrace?: (paneId: string, messageId: string, toolCallId?: string) => void;
  onOpenWorkspaceFile?: (relPath: string) => void;
  onToast?: (msg: string) => void;
}> = ({
  pane,
  peers,
  config,
  projects,
  boundProjectId,
  conversationId,
  onSuggestion,
  draft,
  workspaceFiles,
  customCommands,
  sharedBoard,
  projectMemory,
  isSplitMode,
  fullWidthFocus = false,
  hideComposer = false,
  canClose,
  externalDraft,
  onDraftChange,
  onSelectProject,
  onOpenCreateProject,
  onQuickCreateDatedProject,
  onPreviewImages,
  onIgnoreDenyRule,
  onUpdatePane,
  onToggleOrchestrator,
  onApprovePlan,
  onForkFromMessage,
  onFeedbackMessage,
  onRegenerateMessage,
  onSaveToMemory,
  onClosePane,
  onSend,
  onQueuePrompt,
  onQueueAction,
  onAbort,
  onDecideApproval,
  onForward,
  onResumePausedInbox,
  onRequestRevert,
  onQuoteToComposer,
  onReviewFile,
  onUndo,
  onOpenApiSettings,
  onAddProject,
  onBindWorkspace,
  onOpenMcpDrawer,
  onOpenMcpSettings,
  onOpenLink,
  onOpenLinkInBuiltinBrowser,
  onDismissUnboundBanner,
  onInspectTrace,
  onOpenWorkspaceFile,
  onToast
}) => {
  const { t,locale } = useI18n();
  const { openContextMenu } = useContextMenu();
  const streamRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLDivElement | null>(null);
  const following = useRef(true);
  const previousTop = useRef(0);
  const [away, setAway] = useState(false);
  const latest = { 'zh-CN':'回到最新', 'zh-TW':'回到最新', 'en-US':'Jump to latest', 'ja-JP':'最新へ' }[locale];
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const scrollRafRef = useRef<number | null>(null);
  const [activeTurnId, setActiveTurnId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchMatchIdx, setSearchMatchIdx] = useState(0);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const searchMatchIds = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [] as string[];
    const ids: string[] = [];
    for (const m of pane.messages) {
      if (m.role !== 'user' && m.role !== 'assistant') continue;
      const haystack = [
        m.content || '',
        m.reasoning || '',
        ...(m.toolCalls ?? []).map((tc) => `${tc.name} ${tc.result || ''}`)
      ]
        .join('\n')
        .toLowerCase();
      if (haystack.includes(q)) ids.push(m.id);
    }
    return ids;
  }, [pane.messages, searchQuery]);

  const activeSearchMatchId =
    searchOpen && searchMatchIds.length > 0
      ? searchMatchIds[((searchMatchIdx % searchMatchIds.length) + searchMatchIds.length) % searchMatchIds.length]
      : null;

  useEffect(() => {
    setSearchMatchIdx(0);
  }, [searchQuery, conversationId]);

  useEffect(() => {
    if (!activeSearchMatchId) return;
    const el = document.getElementById(`msg-${pane.id}-${activeSearchMatchId}`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [activeSearchMatchId, pane.id]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'f') {
        const paneEl = document.getElementById(`chat-pane-${pane.id}`);
        const focusedInside = paneEl?.contains(document.activeElement);
        if (isSplitMode && !fullWidthFocus && !focusedInside && pane.role !== 'orchestrator') return;
        e.preventDefault();
        setSearchOpen(true);
        requestAnimationFrame(() => {
          searchInputRef.current?.focus();
          searchInputRef.current?.select();
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pane.id, pane.role, isSplitMode, fullWidthFocus]);

  const syncActiveTurnFromScroll = () => {
    const container = scrollContainerRef.current;
    if (!container) return;
    const userTurns = pane.messages.filter((m) => m.role === 'user');
    if (userTurns.length === 0) return;

    const { scrollTop, scrollHeight, clientHeight } = container;
    if (scrollTop <= 16) {
      setActiveTurnId(userTurns[0].id);
      return;
    }
    if (scrollTop + clientHeight >= scrollHeight - 24) {
      setActiveTurnId(userTurns[userTurns.length - 1].id);
      return;
    }

    const containerRect = container.getBoundingClientRect();
    const anchorY = containerRect.top + containerRect.height * 0.35;
    let bestId = userTurns[0].id;
    for (const m of userTurns) {
      const el = document.getElementById(`msg-${pane.id}-${m.id}`);
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      if (rect.top <= anchorY) {
        bestId = m.id;
      } else {
        break;
      }
    }
    setActiveTurnId(bestId);
  };

  const handleMessageScroll = () => {
    const el = scrollContainerRef.current;
    if (el) {
      // A scroll event queued by the previous render can arrive after more tokens.
      // Only an upward move should detach a reader already following the stream.
      const nearEnd = el.scrollHeight - el.clientHeight - el.scrollTop < 48;
      following.current = nearEnd || (following.current && el.scrollTop >= previousTop.current);
      previousTop.current = el.scrollTop;
      setAway(!following.current);
    }
    if (scrollRafRef.current !== null) return;
    scrollRafRef.current = window.requestAnimationFrame(() => {
      scrollRafRef.current = null;
      syncActiveTurnFromScroll();
    });
  };

  useEffect(() => {
    return () => {
      if (scrollRafRef.current !== null) window.cancelAnimationFrame(scrollRafRef.current);
    };
  }, []);

  // Observe rendered height, including lazy Markdown and the variable-height composer.
  // A stream can grow without changing the message count.
  const hasMessages = pane.messages.length > 0;
  React.useLayoutEffect(() => {
    const viewport = scrollContainerRef.current;
    const stream = streamRef.current;
    const composer = composerRef.current;
    following.current = true;
    setAway(false);
    if (!viewport || !stream || !composer) return;
    const resize = () => {
      viewport.style.paddingBottom = (composer.offsetHeight + 28) + 'px';
      if (following.current) {
        viewport.scrollTop = viewport.scrollHeight;
        previousTop.current = viewport.scrollTop;
      }
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(stream);
    observer.observe(viewport);
    observer.observe(composer);
    return () => {
      observer.disconnect();
      viewport.style.paddingBottom = '';
    };
  }, [pane.id, conversationId, hasMessages]);

  useEffect(() => {
    if (!following.current) return;
    const lastUser = [...pane.messages].reverse().find((m) => m.role === 'user');
    if (lastUser) setActiveTurnId(lastUser.id);
  }, [pane.id, conversationId, pane.messages.length]);

  const otherPeers = peers.filter((p) => p.id !== pane.id);

  const jumpToMessage = (id: string) => {
    following.current = false;
    setActiveTurnId(id);
    const el = document.getElementById(`msg-${pane.id}-${id}`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const copyMessage = (id: string, content: string) => {
    void navigator.clipboard.writeText(content);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  return (
    <div
      id={'chat-pane-' + pane.id}
      className={`relative flex min-h-0 flex-1 flex-col ${
        isSplitMode ? 'hh-sheet-surface min-w-[290px] rounded-[14px]' : 'min-w-0'
      }`}
    >
      {searchOpen && (
        <div
          className="hh-popover-surface absolute right-5 top-3 z-30 flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[12px] shadow-md"
          style={{ minWidth: 260, maxWidth: 360 }}
        >
          <Search className="h-3.5 w-3.5 shrink-0 opacity-60" />
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                setSearchOpen(false);
              } else if (e.key === 'Enter' && searchMatchIds.length > 0) {
                e.preventDefault();
                setSearchMatchIdx((i) =>
                  e.shiftKey
                    ? (i - 1 + searchMatchIds.length) % searchMatchIds.length
                    : (i + 1) % searchMatchIds.length
                );
              }
            }}
            placeholder="在当前会话中搜索..."
            className="min-w-0 flex-1 bg-transparent text-[12.5px] outline-none"
            style={{ color: 'var(--hh-fg)' }}
          />
          {searchQuery.trim() && (
            <span className="hh-code-font shrink-0 text-[11px]" style={{ color: 'var(--hh-fg-muted)' }}>
              {searchMatchIds.length > 0
                ? `${((searchMatchIdx % searchMatchIds.length) + searchMatchIds.length) % searchMatchIds.length + 1}/${searchMatchIds.length}`
                : '0/0'}
            </span>
          )}
          <button
            type="button"
            title="上一条 (Shift+Enter)"
            disabled={searchMatchIds.length === 0}
            onClick={() =>
              setSearchMatchIdx((i) => (i - 1 + searchMatchIds.length) % searchMatchIds.length)
            }
            className="rounded-md p-1 transition hover:opacity-80 disabled:opacity-35"
            style={{ color: 'var(--hh-fg-muted)' }}
          >
            <ChevronUp className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="下一条 (Enter)"
            disabled={searchMatchIds.length === 0}
            onClick={() => setSearchMatchIdx((i) => (i + 1) % searchMatchIds.length)}
            className="rounded-md p-1 transition hover:opacity-80 disabled:opacity-35"
            style={{ color: 'var(--hh-fg-muted)' }}
          >
            <ChevronDown className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="关闭搜索 (Esc)"
            onClick={() => setSearchOpen(false)}
            className="rounded-md p-1 transition hover:opacity-80"
            style={{ color: 'var(--hh-fg-muted)' }}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
      {/* Ultra-minimal Split Pane Sub-header (clean Orchestrator badge; set-orchestrator only on hover) */}
      {(isSplitMode || pane.temporary) && (
        <div
          className="group/panehead flex items-center justify-between px-3.5 py-2"
          style={{ borderBottom: '1px solid var(--hh-border)' }}
        >
          <div className="flex min-w-0 items-center gap-1.5">
            <span
              className="hh-code-font inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold"
              style={{
                backgroundColor:
                  pane.role === 'orchestrator' ? 'var(--hh-accent)' : 'var(--hh-accent-soft)',
                color: pane.role === 'orchestrator' ? 'var(--hh-accent-fg)' : 'var(--hh-accent)'
              }}
            >
              {pane.role === 'orchestrator' && <Crown className="h-3 w-3" />}
              @{pane.handle}{pane.temporary?' · '+teamText[locale][1]:''}
              {pane.role === 'orchestrator' && <span className="ml-0.5 text-[10px] font-medium">· 总控</span>}
            </span>
            <button
              type="button"
              disabled={pane.temporary}
              hidden={pane.temporary}
              onClick={() => onToggleOrchestrator(pane.id)}
              title={
                pane.role === 'orchestrator'
                  ? '点击取消总控身份（恢复平等协奏）'
                  : '设为同屏唯一总控 Orchestrator（其他席位自动降级）'
              }
              className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] transition ${
                pane.role === 'orchestrator'
                  ? 'opacity-0 group-hover/panehead:opacity-100'
                  : 'opacity-0 group-hover/panehead:opacity-100'
              }`}
              style={{ color: 'var(--hh-fg-muted)' }}
              onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--hh-muted)')}
              onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
            >
              {pane.role === 'orchestrator' ? '取消总控' : t('chat.setOrchestrator')}
            </button>
          </div>

          <div className="flex items-center gap-1">
            {pane.temporary&&<button className="hh-btn-secondary text-[11px] px-1" disabled={pane.running} onClick={()=>onUpdatePane(pane.id,{temporary:false})}>{teamText[locale][2]}</button>}
            {pane.running && pane.focus && (
              <span className="max-w-[160px] truncate text-[11px]" style={{ color: 'var(--hh-accent)' }}>
                {pane.focus}
              </span>
            )}
            {canClose && (
              <button
                type="button"
                onClick={() => onClosePane(pane.id)}
                className="rounded-md p-1 transition"
                style={{ color: 'var(--hh-fg-muted)' }}
                onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--hh-muted)')}
                onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Circuit Breaker Paused Inbox Notice */}
      {pane.hasPausedInbox && !pane.running && (
        <div
          className="flex items-center justify-between gap-2 px-4 py-2 text-[12px]"
          style={{
            backgroundColor: 'var(--hh-amber-bg)',
            borderBottom: '1px solid var(--hh-border)',
            color: 'var(--hh-amber)'
          }}
        >
          <span>收到跨栏协同消息（已触发自动接力熔断或总线暂停）</span>
          <button
            type="button"
            onClick={() => onResumePausedInbox(pane.id)}
            className="inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11.5px] font-semibold"
            style={{ backgroundColor: 'var(--hh-accent)', color: 'var(--hh-accent-fg)' }}
          >
            <Play className="h-3 w-3" />
            继续执行
          </button>
        </div>
      )}

      {/* Subtle Unassigned Scratch Sandbox Banner (dismissed permanently once closed) */}
      {!isSplitMode &&
        pane.messages.length > 0 &&
        !config.workspaceDir &&
        !config.hideUnboundProjectBanner && (
        <div
          className="flex items-center justify-between gap-2 px-5 py-1.5 text-[11.5px]"
          style={{
            backgroundColor: 'var(--hh-well)',
            borderBottom: '1px solid var(--hh-divider)',
            color: 'var(--hh-fg-muted)'
          }}
        >
          <span className="truncate">
            未关联项目 · 新建文件时将自动创建日期文件夹
          </span>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={onQuickCreateDatedProject}
              className="hh-btn-secondary px-2.5 py-0.5 text-[11px]"
              style={{ color: 'var(--hh-accent)' }}
            >
              <FolderPlus className="h-3 w-3" />
              按日期新建项目
            </button>
            <button
              type="button"
              onClick={onBindWorkspace}
              className="hh-btn-secondary px-2.5 py-0.5 text-[11px]"
            >
              关联已有目录
            </button>
            <button
              type="button"
              onClick={() => onDismissUnboundBanner?.()}
              title="不再显示此提示"
              className="hh-btn-icon !h-5 !w-5"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        </div>
      )}

      {/* Left-edge Turn Minimap Rail */}
      {!isSplitMode && (
        <MinimapRail messages={pane.messages} activeId={activeTurnId} onJump={jumpToMessage} />
      )}

      {/* Main Scrollable Document Stream — extends cleanly behind the floating composer */}
      <div
        ref={scrollContainerRef}
        onScroll={handleMessageScroll}
        className={`hh-chat-scroll min-h-0 flex-1 overflow-y-auto ${
          isSplitMode
            ? hideComposer
              ? 'px-4 pb-10 pt-4'
              : 'px-4 pb-40 pt-4'
            : hideComposer
              ? 'px-10 pb-12 pt-6'
              : 'px-10 pb-48 pt-6'
        }`}
      >
        {pane.messages.length === 0 ? (
          <div className="mx-auto flex h-full max-w-[680px] flex-col items-center justify-center pb-10 text-center">
            <div className="mb-4">
              <BrandLogo variant="badge" size={50} />
            </div>
            <h1 className="text-[22px] font-semibold tracking-tight" style={{ color: 'var(--hh-fg)' }}>
              {isSplitMode ? `@${pane.handle}` : t('chat.emptyTitle')}
            </h1>
            <p className="mt-1.5 max-w-md text-[13px] leading-6" style={{ color: 'var(--hh-fg-muted)' }}>
              {isSplitMode
                ? `分屏协同席位，可独立对话或与同屏其他模型互通上下文。`
                : config.endpoints.length === 0
                  ? '连接模型 API 或本机 CLI 客户端后即可开始工作。'
                  : t('chat.emptyDesc')}
            </p>

            {!isSplitMode && (
              <div className="mt-7 grid w-full max-w-xl grid-cols-3 gap-2.5 text-left">
                {config.endpoints.length === 0 ? (
                  <>
                    <button
                      type="button"
                      onClick={onOpenApiSettings}
                      className="rounded-2xl p-3.5 transition"
                      style={{ backgroundColor: 'var(--hh-well)', border: '1px solid var(--hh-border)' }}
                    >
                      <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                        添加模型提供商
                      </div>
                      <div className="mt-1 text-[11.5px] leading-4" style={{ color: 'var(--hh-fg-muted)' }}>
                        配置 API 接口或桥接本机 CLI 客户端
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => onSend(pane.id, '/settings')}
                      className="rounded-2xl p-3.5 transition"
                      style={{ backgroundColor: 'var(--hh-well)', border: '1px solid var(--hh-border)' }}
                    >
                      <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                        自定义外观
                      </div>
                      <div className="mt-1 text-[11.5px] leading-4" style={{ color: 'var(--hh-fg-muted)' }}>
                        选择浅色、深色或通透玻璃主题与字体
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => onSend(pane.id, '/settings')}
                      className="rounded-2xl p-3.5 transition"
                      style={{ backgroundColor: 'var(--hh-well)', border: '1px solid var(--hh-border)' }}
                    >
                      <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                        连接 MCP 工具
                      </div>
                      <div className="mt-1 text-[11.5px] leading-4" style={{ color: 'var(--hh-fg-muted)' }}>
                        导入或添加本地与远程扩展工具服务
                      </div>
                    </button>
                  </>
                ) : (
                  [
                    ['梳理项目结构', '列出当前工作区目录并总结架构与关键文件'],
                    ['检查代码变更', '运行 git status 并审查当前未提交改动'],
                    ['制定实现方案', '请先分析需求并给出分步实现计划']
                  ].map(([title, prompt]) => (
                    <button
                      key={title}
                      type="button"
                      onClick={() => onSend(pane.id, prompt)}
                      className="rounded-2xl p-3.5 transition"
                      style={{ backgroundColor: 'var(--hh-well)', border: '1px solid var(--hh-border)' }}
                    >
                      <div className="text-[13px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                        {title}
                      </div>
                      <div className="mt-1 line-clamp-2 text-[11.5px] leading-4" style={{ color: 'var(--hh-fg-muted)' }}>
                        {prompt}
                      </div>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>
        ) : (
          <div ref={streamRef} className={`mx-auto w-full space-y-6 ${isSplitMode ? '' : 'max-w-[768px]'}`}>
            {pane.messages.map((msg, idx) => {
              const proposal=msg.toolCalls?.find(c=>(c.name==='propose_ensemble'||c.name==='spawn_pane')&&c.status==='done'&&c.ensembleSuggestion)?.ensembleSuggestion;
              const isLast = idx === pane.messages.length - 1;
              const isStreamingThis = isLast && msg.role === 'assistant' && pane.running;

              if (msg.isCompactionSummary) {
                return (
                  <details
                    key={msg.id}
                    id={`msg-${pane.id}-${msg.id}`}
                    className="rounded-2xl px-4 py-2.5 text-[12px]"
                    style={{
                      backgroundColor: 'var(--hh-well)',
                      border: '1px dashed var(--hh-border-strong)',
                      color: 'var(--hh-fg-muted)'
                    }}
                  >
                    <summary className="flex cursor-pointer list-none items-center gap-2 font-medium">
                      <Layers className="h-3.5 w-3.5" style={{ color: 'var(--hh-accent)' }} />
                      <span>已压缩早期对话上下文（点击展开摘要）</span>
                    </summary>
                    <div className="mt-2 pt-2" style={{ borderTop: '1px solid var(--hh-divider)' }}>
                      <MarkdownRenderer content={msg.content} onOpenLink={onOpenLink} />
                    </div>
                  </details>
                );
              }

              if (msg.role === 'user') {
                return (
                  <div
                    key={msg.id}
                    id={`msg-${pane.id}-${msg.id}`}
                    className={`group flex flex-col ${msg.fromPaneHandle ? 'items-start' : 'items-end'}`}
                    onContextMenu={(e) =>
                      openContextMenu(e, [
                        {
                          id: 'copy-user',
                          label: '复制消息',
                          icon: <Copy className="h-3.5 w-3.5" />,
                          onClick: () => copyMessage(msg.id, msg.content)
                        },
                        {
                          id: 'quote-user',
                          label: '引用到输入框',
                          icon: <Quote className="h-3.5 w-3.5" />,
                          onClick: () => onQuoteToComposer(pane.id, `> ${msg.content.slice(0, 300)}\n\n`)
                        },
                        {
                          id: 'revert-user',
                          label: pane.running ? '中止并撤回此轮消息…' : '撤回此轮消息…',
                          icon: <RotateCcw className="h-3.5 w-3.5" />,
                          danger: true,
                          dividerBefore: true,
                          onClick: () => onRequestRevert(pane.id, msg)
                        }
                      ])
                    }
                  >
                    <div
                      className="max-w-[85%] rounded-[20px] px-4 py-2.5 text-[14px] leading-6 transition-shadow"
                      style={{
                        backgroundColor: msg.fromPaneHandle
                          ? 'var(--hh-accent-soft)'
                          : 'var(--hh-user-bubble)',
                        color: 'var(--hh-fg)',
                        border: '1px solid var(--hh-border)',
                        boxShadow: activeSearchMatchId === msg.id ? '0 0 0 2px var(--hh-accent)' : undefined
                      }}
                    >
                      {msg.instructionFor && <div className="mb-1 text-xs text-[var(--hh-accent)]">
                        {/^(remote-)?answer-/.test(msg.id) ?
                          {'zh-CN':'已回答','zh-TW':'已回答','en-US':'Answered','ja-JP':'回答済み'}[locale] :
                          {'zh-CN':'已追加到当前轮次','zh-TW':'已附加至當前回合','en-US':'Added to this turn','ja-JP':'このターンに追加済み'}[locale]}
                      </div>}
                      {msg.fromPaneHandle && (
                        <div
                          className="hh-code-font mb-1 flex items-center gap-1 text-[11px] font-semibold"
                          style={{ color: 'var(--hh-accent)' }}
                        >
                          <ArrowRightLeft className="h-3 w-3" />
                          <span>From @{msg.fromPaneHandle}</span>
                        </div>
                      )}
                      {msg.images && msg.images.length > 0 && (
                        <div className="mb-2 flex flex-wrap gap-2">
                          {msg.images.map((img, imgIdx) => {
                            if (img.mimeType.startsWith('video/')) {
                              return (
                                <div
                                  key={img.id}
                                  className="overflow-hidden rounded-xl bg-black/90"
                                  style={{ border: '1px solid var(--hh-border)' }}
                                >
                                  <video
                                    src={img.dataUrl}
                                    controls
                                    playsInline
                                    preload="metadata"
                                    className="max-h-56 max-w-[300px] block"
                                  />
                                  <div
                                    className="truncate px-2 py-1 text-[11px]"
                                    style={{
                                      backgroundColor: 'var(--hh-card)',
                                      color: 'var(--hh-fg-secondary)'
                                    }}
                                  >
                                    {img.name}
                                  </div>
                                </div>
                              );
                            }
                            const onlyImgs = msg.images!.filter((m) => !m.mimeType.startsWith('video/'));
                            const onlyIdx = Math.max(0, onlyImgs.findIndex((m) => m.id === img.id));
                            return (
                            <img
                              key={img.id}
                              src={img.dataUrl}
                              alt={img.name}
                              title="点击查看大图 · 右键复制或保存"
                              onClick={() => onPreviewImages(onlyImgs, onlyIdx)}
                              onContextMenu={(e) => {
                                e.stopPropagation();
                                openContextMenu(e, [
                                  {
                                    id: 'copy-msg-img',
                                    label: '复制图片',
                                    icon: <Copy className="h-3.5 w-3.5" />,
                                    onClick: () => void copyImageDataUrl(img.dataUrl)
                                  },
                                  {
                                    id: 'save-msg-img',
                                    label: '保存图片',
                                    icon: <Download className="h-3.5 w-3.5" />,
                                    onClick: () => downloadImageDataUrl(img.dataUrl, img.name)
                                  },
                                  {
                                    id: 'preview-msg-img',
                                    label: '查看大图',
                                    icon: <ZoomIn className="h-3.5 w-3.5" />,
                                    dividerBefore: true,
                                    onClick: () => onPreviewImages(onlyImgs, onlyIdx)
                                  }
                                ]);
                              }}
                              className="max-h-44 max-w-[220px] cursor-zoom-in rounded-xl object-cover transition hover:opacity-90"
                              style={{ border: '1px solid var(--hh-border)' }}
                            />
                            );
                          })}
                        </div>
                      )}
                      {msg.content && (() => {
                        const { attachedPaths, body } = parseAttachedFilesBlock(msg.content);
                        return (
                          <>
                            {attachedPaths.length > 0 && (
                              <div className={`${body ? 'mb-2' : ''} flex flex-wrap gap-1.5`}>
                                {attachedPaths.map((fp) => {
                                  const { baseName } = splitDisplayPath(fp);
                                  return (
                                    <button
                                      key={fp}
                                      type="button"
                                      title={fp}
                                      data-hh-file-path={fp}
                                      onClick={() => onOpenWorkspaceFile?.(fp)}
                                      className="inline-flex max-w-[200px] cursor-pointer items-center gap-1.5 rounded-xl px-2.5 py-1 text-[12px] transition hover:opacity-90"
                                      style={{
                                        backgroundColor: 'var(--hh-card)',
                                        border: '1px solid var(--hh-border)',
                                        color: 'var(--hh-fg)'
                                      }}
                                    >
                                      <FileExtBadge filePath={fp} />
                                      <span className="truncate font-medium">{baseName}</span>
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                            {body && <CollapsibleUserText content={body} locale={locale} />}
                          </>
                        );
                      })()}
                    </div>

                    {/* Hover Revert & Copy controls (also available immediately while generating) */}
                    <div className="mt-1 flex items-center gap-1 opacity-0 transition-opacity duration-150 group-hover:opacity-100">
                      <button
                        type="button"
                        onClick={() => copyMessage(msg.id, msg.content)}
                        title="复制"
                        className="rounded-md p-1 transition"
                        style={{ color: 'var(--hh-fg-muted)' }}
                        onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--hh-muted)')}
                        onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                      >
                        {copiedId === msg.id ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => onRequestRevert(pane.id, msg)}
                        title={
                          pane.running
                            ? '中止当前回复并撤回此轮消息'
                            : '撤回此轮消息（可选回滚文件改动）'
                        }
                        className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] transition"
                        style={{ color: 'var(--hh-fg-muted)' }}
                        onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--hh-muted)')}
                        onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                      >
                        <RotateCcw className="h-3 w-3" />
                        <span>撤回</span>
                      </button>
                    </div>
                  </div>
                );
              }

              // Assistant message
              return (
                <div
                  key={msg.id}
                  id={`msg-${pane.id}-${msg.id}`}
                  className="group rounded-2xl transition-shadow"
                  style={{
                    ...(isStreamingThis
                      ? {}
                      : { contentVisibility: 'auto', containIntrinsicSize: 'auto 180px' }),
                    ...(activeSearchMatchId === msg.id
                      ? { boxShadow: '0 0 0 2px var(--hh-accent)', padding: '6px 8px', margin: '-6px -8px' }
                      : {})
                  }}
                  onContextMenu={(e) => {
                    const targetEl = e.target as HTMLElement | null;
                    const fileEl = targetEl?.closest<HTMLElement>('[data-hh-file-path]');
                    const filePath = fileEl?.dataset.hhFilePath?.trim();
                    const linkEl = targetEl?.closest<HTMLAnchorElement>('a[href]');
                    const linkUrl =
                      linkEl?.dataset.hhLinkUrl?.trim() ||
                      (linkEl?.href && /^https?:\/\//i.test(linkEl.href) ? linkEl.href : undefined);
                    const selectedText = window.getSelection()?.toString().trim();

                    const baseReplyItems = [
                      {
                        id: 'copy-asst',
                        label: selectedText ? '复制选中文本' : '复制整条回复',
                        icon: <Copy className="h-3.5 w-3.5" />,
                        dividerBefore: Boolean(filePath || linkUrl),
                        onClick: () => copyMessage(msg.id, selectedText || msg.content)
                      },
                      {
                        id: 'quote-asst',
                        label: selectedText ? '引用选中内容到输入框' : '引用到输入框',
                        icon: <Quote className="h-3.5 w-3.5" />,
                        onClick: () =>
                          onQuoteToComposer(
                            pane.id,
                            `> ${(selectedText || msg.content).slice(0, 400)}\n\n`
                          )
                      },
                      ...otherPeers.map((peer, pIdx) => ({
                        id: `fwd-${peer.id}`,
                        label: `转发给 @${peer.handle}`,
                        icon: <Send className="h-3.5 w-3.5" />,
                        dividerBefore: pIdx === 0,
                        onClick: () => onForward(pane.handle, peer.id, selectedText || msg.content)
                      }))
                    ];

                    if (filePath) {
                      openContextMenu(e, [
                        {
                          id: 'file-preview',
                          label: '打开文件',
                          icon: <FileCode2 className="h-3.5 w-3.5" />,
                          onClick: () => {
                            if (onOpenWorkspaceFile) onOpenWorkspaceFile(filePath);
                            else void window.halfHarness.openFileWithDefaultApp(filePath);
                          }
                        },
                        {
                          id: 'file-default-app',
                          label: '用系统默认程序打开',
                          icon: <ExternalLink className="h-3.5 w-3.5" />,
                          onClick: () => void window.halfHarness.openFileWithDefaultApp(filePath)
                        },
                        {
                          id: 'file-ide',
                          label: '在外部编辑器中打开',
                          icon: <FileText className="h-3.5 w-3.5" />,
                          onClick: () => void window.halfHarness.openInIde(filePath)
                        },
                        {
                          id: 'file-copy-path',
                          label: '复制路径',
                          icon: <Link2 className="h-3.5 w-3.5" />,
                          dividerBefore: true,
                          onClick: () => void navigator.clipboard.writeText(filePath)
                        },
                        {
                          id: 'file-copy-content',
                          label: '复制文件内容',
                          icon: <Copy className="h-3.5 w-3.5" />,
                          onClick: () => {
                            void window.halfHarness.readWorkspaceFile(filePath).then((res) => {
                              if (res.ok && typeof res.content === 'string') {
                                void navigator.clipboard.writeText(res.content);
                              }
                            });
                          }
                        },
                        {
                          id: 'file-reveal',
                          label: '在资源管理器中打开',
                          icon: <FolderOpen className="h-3.5 w-3.5" />,
                          onClick: () => void window.halfHarness.revealInExplorer(filePath)
                        },
                        ...baseReplyItems
                      ]);
                      return;
                    }

                    if (linkUrl) {
                      openContextMenu(e, [
                        {
                          id: 'link-builtin',
                          label: '在内置浏览器中打开',
                          icon: <Globe className="h-3.5 w-3.5" />,
                          onClick: () => {
                            if (onOpenLinkInBuiltinBrowser) onOpenLinkInBuiltinBrowser(linkUrl);
                            else onOpenLink?.(linkUrl);
                          }
                        },
                        {
                          id: 'link-external',
                          label: '在外部浏览器中打开',
                          icon: <ExternalLink className="h-3.5 w-3.5" />,
                          onClick: () => void window.halfHarness.openExternalUrl(linkUrl)
                        },
                        {
                          id: 'link-copy',
                          label: '复制链接',
                          icon: <Link2 className="h-3.5 w-3.5" />,
                          onClick: () => void navigator.clipboard.writeText(linkUrl)
                        },
                        ...baseReplyItems
                      ]);
                      return;
                    }

                    openContextMenu(e, baseReplyItems);
                  }}
                >
                  {msg.reasoning && (
                    <ThinkingBlock
                      reasoning={msg.reasoning}
                      durationMs={msg.reasoningDurationMs}
                      isStreaming={isStreamingThis && !msg.content && !msg.toolCalls?.length}
                    />
                  )}

                  {onSuggestion && proposal && <SuggestionCard suggestion={proposal} act={action=>onSuggestion(msg.id,proposal,action)}/>}
                  <WorkedForBlock
                    toolCalls={msg.toolCalls ?? []}
                    traceSteps={msg.traceSteps}
                    compactionEvents={msg.compactionEvents}
                    isRunning={isStreamingThis}
                    focus={pane.focus}
                    durationMs={msg.usage?.durationMs}
                    defaultExpanded={config.stepDetailLevel === 'detailed'}
                    onPreviewImages={onPreviewImages}
                    onOpenLink={onOpenLink}
                    onOpenFile={onOpenWorkspaceFile}
                    allowBareFilenames={Boolean(boundProjectId || workspaceFiles.length > 0)}
                    onInspectTool={
                      onInspectTrace
                        ? (toolCallId) => onInspectTrace(pane.id, msg.id, toolCallId)
                        : undefined
                    }
                    onInspectTurn={
                      onInspectTrace ? () => onInspectTrace(pane.id, msg.id) : undefined
                    }
                  />

                  {isStreamingThis &&
                    ((!msg.content && !msg.reasoning) || pane.focus?.includes('自动重试') || pane.focus === '等待你的回答') &&
                    (msg.toolCalls?.length ?? 0) === 0 && (
                    <div
                      className="flex items-center gap-2 py-1 text-[13px]"
                      style={{ color: 'var(--hh-fg-muted)' }}
                    >
                      <span
                        className="h-2 w-2 animate-pulse rounded-full"
                        style={{ backgroundColor: 'var(--hh-accent)' }}
                      />
                      <span>{pane.focus || '正在思考…'}</span>
                    </div>
                  )}

                  {msg.content && (
                    <MarkdownRenderer
                      content={msg.content}
                      onOpenLink={onOpenLink}
                      onOpenFile={onOpenWorkspaceFile}
                      allowBareFilenames={Boolean(boundProjectId || workspaceFiles.length > 0)}
                    />
                  )}

                  {msg.pausedAtStepLimit && !isStreamingThis && (
                    <div
                      className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl px-4 py-2.5 text-[12.5px]"
                      style={{
                        backgroundColor: 'var(--hh-accent-soft)',
                        border: '1px solid var(--hh-border)',
                        color: 'var(--hh-fg)'
                      }}
                    >
                      <span>
                        已执行 {msg.usage?.steps ?? config.maxStepsPerTurn ?? 200} 步并暂停，任务尚未全部完成。
                      </span>
                      <button
                        type="button"
                        onClick={() => onSend(pane.id, '请继续执行未完成的任务。')}
                        className="hh-btn-primary px-3 py-1 text-[12px]"
                      >
                        继续执行
                      </button>
                    </div>
                  )}

                  {msg.error && (() => {
                    const parsedErr = parseFriendlyApiError(msg.error);
                    return (
                      <div
                        className="mt-3 rounded-2xl px-4 py-3 text-[12.5px]"
                        style={{
                          backgroundColor: 'var(--hh-red-bg)',
                          border: '1px solid rgba(239, 68, 68, 0.2)',
                          color: 'var(--hh-red)'
                        }}
                      >
                        <div className="flex items-center justify-between gap-2 font-semibold">
                          <span>{parsedErr.title}</span>
                          {parsedErr.code && (
                            <span className="hh-code-font rounded-full bg-black/5 px-2 py-0.5 text-[10.5px] opacity-80">
                              {parsedErr.code}
                            </span>
                          )}
                        </div>
                        {parsedErr.hint ? (
                          <>
                            <div className="mt-1 leading-5" style={{ color: 'var(--hh-fg)' }}>
                              {parsedErr.hint}
                            </div>
                            <div
                              className="mt-1 text-[11.5px] leading-5"
                              style={{ color: 'var(--hh-fg-muted)' }}
                            >
                              {parsedErr.message}
                            </div>
                          </>
                        ) : (
                          <div className="mt-1 leading-5" style={{ color: 'var(--hh-fg)' }}>
                            {parsedErr.message}
                          </div>
                        )}
                        {parsedErr.raw !== parsedErr.message && (
                          <details className="mt-2">
                            <summary
                              className="cursor-pointer text-[11px] opacity-75 hover:opacity-100"
                              style={{ color: 'var(--hh-fg-muted)' }}
                            >
                              查看原始错误信息
                            </summary>
                            <pre
                              className="hh-code-font mt-1.5 overflow-x-auto whitespace-pre-wrap break-all rounded-xl p-2 text-[11px]"
                              style={{
                                backgroundColor: 'var(--hh-card)',
                                color: 'var(--hh-fg-secondary)'
                              }}
                            >
                              {parsedErr.raw}
                            </pre>
                          </details>
                        )}
                      </div>
                    );
                  })()}

                  {(msg.changedFiles?.length ?? 0) > 0 && (
                    <ChangedFilesCard
                      files={msg.changedFiles!}
                      onReview={(file) => onReviewFile(file, msg.id)}
                      onUndo={onUndo}
                    />
                  )}

                  {!isStreamingThis && (msg.content || msg.error) && (
                    <div
                      className={`mt-2 flex flex-wrap items-center gap-1 transition-opacity duration-150 ${
                        msg.feedback ? 'opacity-100' : 'opacity-70 group-hover:opacity-100'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => copyMessage(msg.id, msg.content)}
                        title="复制内容"
                        className="hh-btn-icon"
                      >
                        {copiedId === msg.id ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      </button>

                      <button
                        type="button"
                        disabled={pane.running}
                        onClick={() => onForkFromMessage(pane.id, msg.id)}
                        title="Fork 对话（从此处分叉新建独立分支会话）"
                        className="hh-btn-icon"
                      >
                        <GitFork className="h-3.5 w-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          onFeedbackMessage(pane.id, msg.id, msg.feedback === 'up' ? null : 'up')
                        }
                        title="点赞（本地标记优质回复）"
                        className="hh-btn-icon"
                        style={
                          msg.feedback === 'up'
                            ? { color: 'var(--hh-green)', backgroundColor: 'var(--hh-green-bg)' }
                            : undefined
                        }
                      >
                        <ThumbsUp className="h-3.5 w-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          onFeedbackMessage(pane.id, msg.id, msg.feedback === 'down' ? null : 'down')
                        }
                        title="点踩（本地标记待改进回复）"
                        className="hh-btn-icon"
                        style={
                          msg.feedback === 'down'
                            ? { color: 'var(--hh-red)', backgroundColor: 'var(--hh-red-bg)' }
                            : undefined
                        }
                      >
                        <ThumbsDown className="h-3.5 w-3.5" />
                      </button>

                      <button
                        type="button"
                        disabled={pane.running}
                        onClick={() => onRegenerateMessage(pane.id, msg.id)}
                        title="重新生成此条回复"
                        className="hh-btn-icon"
                      >
                        <RotateCw className="h-3.5 w-3.5" />
                      </button>

                      {config.workspaceDir && msg.content && (
                        <button
                          type="button"
                          onClick={() => onSaveToMemory(msg.content)}
                          title="将要点追加存入项目记忆 (.halfharness/MEMORY.md)"
                          className="hh-btn-icon"
                        >
                          <BookmarkPlus className="h-3.5 w-3.5" />
                        </button>
                      )}

                      {onInspectTrace && (
                        <button
                          type="button"
                          onClick={() => onInspectTrace(pane.id, msg.id)}
                          title="在轨迹视图中检查此条回复的执行步骤与计时"
                          className="hh-btn-icon"
                        >
                          <Activity className="h-3.5 w-3.5" />
                        </button>
                      )}

                      <span
                        className="tabular-nums ml-1 text-[11px]"
                        style={{ color: 'var(--hh-fg-subtle)' }}
                      >
                        {formatTimeAgo(msg.createdAt)}
                      </span>

                      {otherPeers.map((peer) => (
                        <button
                          key={peer.id}
                          type="button"
                          onClick={() => onForward(pane.handle, peer.id, msg.content)}
                          className="hh-code-font ml-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px]"
                          style={{ backgroundColor: 'var(--hh-accent-soft)', color: 'var(--hh-accent)' }}
                        >
                          <Send className="h-2.5 w-2.5" />
                          转发给 @{peer.handle}
                        </button>
                      ))}

                      {msg.usage && (() => {
                        const turnTotal = msg.usage.inputTokens + msg.usage.outputTokens;
                        return (
                          <span
                            className="tabular-nums ml-auto text-[11px]"
                            style={{ color: 'var(--hh-fg-subtle)' }}
                            title={`${turnTotal.toLocaleString()} tok`}
                          >
                            {msg.model} · {formatCompactTokens(turnTotal)} tok
                          </span>
                        );
                      })()}
                    </div>
                  )}
                </div>
              );
            })}

          </div>
        )}
      </div>

      {/* True Floating Bottom Overlay — zero horizontal slab bar; chat content scrolls behind */}
      <div
        ref={composerRef}
        className={`pointer-events-none absolute inset-x-0 bottom-0 z-20 ${
          isSplitMode ? 'px-3 pb-2.5 pt-1' : 'px-8 pb-3 pt-1'
        }`}
      >
        {away && <button type="button" title={latest} aria-label={latest}
          className="pointer-events-auto absolute bottom-full left-1/2 mb-1 -translate-x-1/2 rounded-full border border-[var(--hh-border)] bg-[var(--hh-card)] p-2 shadow-md"
          onClick={() => {
            following.current = true;
            setAway(false);
            const el = scrollContainerRef.current;
            if (el) el.scrollTop = el.scrollHeight;
          }}><ArrowDown size={16}/></button>}
        {pane.plan && pane.plan.steps.length > 0 && (
          <div className="pointer-events-auto">
            <PlanCard
              title={pane.plan.title}
              steps={pane.plan.steps}
              executionMode={pane.executionMode ?? 'execute'}
              running={pane.running}
              onApproveAndExecute={() => onApprovePlan(pane.id)}
              onDismiss={() => onUpdatePane(pane.id, { plan: null })}
            />
          </div>
        )}
        <div className={`pointer-events-auto mx-auto w-full ${isSplitMode && !fullWidthFocus ? '' : 'max-w-[800px]'}`}>
          <PromptQueue pane={pane} onAction={onQueueAction}/>
        </div>
        {(!hideComposer || pane.pendingApproval) && (
          <FloatingComposer
            conversationId={conversationId}
            pane={pane}
            peers={peers}
            config={config}
            projects={projects}
            boundProjectId={boundProjectId}
            draft={draft}
            workspaceFiles={workspaceFiles}
            customCommands={customCommands}
            sharedBoard={sharedBoard}
            projectMemory={projectMemory}
            compact={isSplitMode && !fullWidthFocus}
            externalDraft={externalDraft}
            onDraftChange={onDraftChange}
            onSelectProject={onSelectProject}
            onOpenCreateProject={onOpenCreateProject}
            onPreviewImages={onPreviewImages}
            onOpenFile={onOpenWorkspaceFile}
            onToast={onToast}
            onIgnoreDenyRule={onIgnoreDenyRule}
            onUpdatePane={(patch) => onUpdatePane(pane.id, patch)}
            onToggleOrchestrator={() => onToggleOrchestrator(pane.id)}
            onSend={(txt, imgs) => onSend(pane.id, txt, imgs)}
            onQueuePrompt={(...args) => onQueuePrompt(pane.id,...args)}
            onAbort={() => onAbort(pane.id)}
            onDecideApproval={(reqId, d) => onDecideApproval(pane.id, reqId, d)}
            onOpenApiSettings={onOpenApiSettings}
            onAddProject={onAddProject}
            onOpenMcpDrawer={onOpenMcpDrawer}
            onOpenMcpSettings={onOpenMcpSettings}
          />
        )}
      </div>
    </div>
  );
};
