import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUp,
  CornerDownRight,
  ListPlus,
  AtSign,
  Brain,
  Check,
  ChevronDown,
  Clipboard,
  ClipboardList,
  Command,
  Copy,
  Crown,
  Database,
  Download,
  Eraser,
  FileCode2,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  FolderX,
  Gauge,
  Layers,
  Monitor,
  Paperclip,
  Plug,
  Plus,
  Scissors,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  SlidersHorizontal,
  Sparkles,
  Square,
  Trash2,
  X,
  ZoomIn
} from 'lucide-react';
import { copyImageDataUrl, downloadImageDataUrl } from '../utils/imageActions';
import { formatCompactTokens } from '../utils/formatTokens';
import { projectContextOccupancy } from '../../shared/tokenEstimate';
import { useI18n } from '../i18n';
import type {
  ApprovalDecision,
  ApprovalMode,
  ApprovalRequest,
  ContextInspectionResult,
  CustomCommandEntry,
  ExecutionMode,
  HarnessConfig,
  ImageAttachment,
  PaneState,
  ProjectRecord,
  ReasoningEffort,
  TextFileAttachment
} from '../types';
import {
  clampEffortForProfile,
  CONTEXT_WINDOW_PRESETS,
  formatContextWindow,
  getEffortOptionsForProfile,
  inferReasoningProfile,
  parseContextWindowInput,
  protocolShortLabel
} from '../utils/reasoning';
import { useContextMenu } from './ContextMenu';
import { DiffView } from './DiffView';
import { Questions } from './DecisionInbox';
import { ModelBrandIcon } from './ModelBrandIcon';
import { PopoverMenu, type PopoverOption } from './PopoverMenu';
import { VoiceMicButton } from './VoiceMicButton';

const BUILTIN_SLASH_COMMANDS = [
  { cmd: '/plan', desc: '切换规划模式（Plan Mode：只读分析并生成可审批计划）', custom: false },
  { cmd: '/compact', desc: '压缩早期对话上下文，释放上下文窗口', custom: false },
  { cmd: '/clear', desc: '清空当前对话', custom: false },
  { cmd: '/undo', desc: '撤销最近一次文件修改', custom: false },
  { cmd: '/orchestrator', desc: '将当前席位设为唯一 Orchestrator 总控', custom: false },
  { cmd: '/mode ask', desc: '切换到询问审批模式', custom: false },
  { cmd: '/mode auto', desc: '切换到自动执行模式（保留高危拦截）', custom: false },
  { cmd: '/mode unrestricted', desc: '切换到无限制模式（跳过所有拦截）', custom: false },
  { cmd: '/mode read-only', desc: '切换到仅只读模式', custom: false },
  { cmd: '/mcp', desc: '重连 MCP 服务器', custom: false },
  { cmd: '/settings', desc: '打开设置面板', custom: false }
];

const APPROVAL_OPTIONS: PopoverOption[] = [
  { value: 'ask', label: '询问审批', description: '写入文件与运行命令前征得同意' },
  { value: 'auto', label: '自动执行', description: '自动执行常规操作，仅拦截高危命令' },
  { value: 'unrestricted', label: '无限制', description: '跳过全部拦截（含高危黑名单，请谨慎）' },
  { value: 'read-only', label: '仅只读', description: '禁止修改文件与执行命令' }
];

export interface ComposerDraft {
  text: string;
  images: ImageAttachment[];
  attachedFiles: TextFileAttachment[];
}

export const EMPTY_COMPOSER_DRAFT: ComposerDraft = {
  text: '',
  images: [],
  attachedFiles: []
};

import {allowedModel} from '../../shared/team';
import { FileExtBadge, parseAttachedFilesBlock, splitDisplayPath } from './FileTypeIcon';
import { DescribeImages, usePrediction } from './ComposerAssist';
import { paneHistory } from '../utils/promptQueue';

export const FloatingComposer: React.FC<{
  pane: PaneState;
  peers: PaneState[];
  config: HarnessConfig;
  projects?: ProjectRecord[];
  boundProjectId?: string | null;
  conversationId: string | null;
  draft: ComposerDraft;
  workspaceFiles: string[];
  customCommands: CustomCommandEntry[];
  sharedBoard: string;
  projectMemory: string;
  compact?: boolean;
  externalDraft?: { text: string; images?: ImageAttachment[]; nonce: number } | null;
  onDraftChange: (updater: (prev: ComposerDraft) => ComposerDraft) => void;
  onSelectProject?: (projectId: string | null) => void;
  onOpenCreateProject?: () => void;
  onPreviewImages: (images: ImageAttachment[], index: number) => void;
  onOpenFile?: (relPath: string) => void;
  onToast?: (msg: string) => void;
  onIgnoreDenyRule?: (rule: string, requestId: string) => void;
  onUpdatePane: (patch: Partial<PaneState>) => void;
  onToggleOrchestrator?: () => void;
  onSend: (text: string, images?: ImageAttachment[]) => void;
  onQueuePrompt: (text:string,images?:ImageAttachment[],draft?:import('../types').QueuedPrompt['draft'],behavior?:import('../../shared/types').QueueBehavior)=>void;
  onAbort: () => void;
  onDecideApproval: (requestId: string, decision: ApprovalDecision) => void;
  onOpenApiSettings: () => void;
  onAddProject: () => void;
  onOpenMcpDrawer: () => void;
  onOpenMcpSettings: () => void;
}> = ({
  pane,
  peers,
  config,
  projects = [],
  boundProjectId = null,
  conversationId,
  draft,
  workspaceFiles,
  customCommands,
  sharedBoard,
  projectMemory,
  compact = false,
  externalDraft,
  onDraftChange,
  onSelectProject,
  onOpenCreateProject,
  onPreviewImages,
  onOpenFile,
  onToast,
  onIgnoreDenyRule,
  onUpdatePane,
  onToggleOrchestrator,
  onSend,
  onQueuePrompt,
  onAbort,
  onDecideApproval,
  onOpenApiSettings,
  onAddProject,
  onOpenMcpDrawer,
  onOpenMcpSettings
}) => {
  const { t } = useI18n();
  const { openContextMenu } = useContextMenu();
  const { text, images, attachedFiles } = draft;
  const setText = (next: string | ((prev: string) => string)) =>
    onDraftChange((prev) => ({
      ...prev,
      text: typeof next === 'function' ? next(prev.text) : next
    }));
  const setImages = (next: ImageAttachment[] | ((prev: ImageAttachment[]) => ImageAttachment[])) =>
    onDraftChange((prev) => ({
      ...prev,
      images: typeof next === 'function' ? next(prev.images) : next
    }));
  const setAttachedFiles = (
    next: TextFileAttachment[] | ((prev: TextFileAttachment[]) => TextFileAttachment[])
  ) =>
    onDraftChange((prev) => ({
      ...prev,
      attachedFiles: typeof next === 'function' ? next(prev.attachedFiles) : next
    }));

  const [dragActive, setDragActive] = useState(false);
  const [contextMenuOpen, setContextMenuOpen] = useState(false);
  const [compactParamsOpen, setCompactParamsOpen] = useState(false);
  const [projectMenuOpen, setProjectMenuOpen] = useState(false);
  const [projectSearch, setProjectSearch] = useState('');
  const [confirmUnrestricted, setConfirmUnrestricted] = useState(false);
  const [openMetricPopover, setOpenMetricPopover] = useState<'stats' | 'tokens' | 'context' | null>(null);
  const [contextSnap, setContextSnap] = useState<ContextInspectionResult | null>(null);
  const [customCtxOpen, setCustomCtxOpen] = useState(false);
  const [customCtxDraft, setCustomCtxDraft] = useState('');
  const [customCtxErr, setCustomCtxErr] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const prediction = usePrediction(config, pane, conversationId, !text && !images.length && !attachedFiles.length);
  const [visionActive, setVisionActive] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const voiceErrTimerRef = useRef<number | null>(null);
  const showVoiceError = (msg: string) => {
    setVoiceError(msg);
    if (voiceErrTimerRef.current) window.clearTimeout(voiceErrTimerRef.current);
    voiceErrTimerRef.current = window.setTimeout(() => setVoiceError(null), 5000);
  };
  const contextMenuRef = useRef<HTMLDivElement | null>(null);
  const compactParamsRef = useRef<HTMLDivElement | null>(null);
  const projectMenuRef = useRef<HTMLDivElement | null>(null);
  const telemetryBarRef = useRef<HTMLDivElement | null>(null);

  // Auto-grow composer textarea smoothly up to ~9 lines (single) / ~6 lines (compact)
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    const syncHeight = () => {
      const minH = compact ? 40 : 48;
      const maxH = compact ? 132 : 220;
      el.style.height = 'auto';
      const nextH = Math.min(maxH, Math.max(minH, el.scrollHeight));
      el.style.height = `${nextH}px`;
      el.style.overflowY = el.scrollHeight > maxH ? 'auto' : 'hidden';
    };
    syncHeight();
    window.addEventListener('resize', syncHeight);
    return () => window.removeEventListener('resize', syncHeight);
  }, [text, compact]);

  useEffect(() => {
    if (!openMetricPopover) return;
    const onDown = (e: MouseEvent) => {
      if (telemetryBarRef.current && !telemetryBarRef.current.contains(e.target as Node)) {
        setOpenMetricPopover(null);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [openMetricPopover]);

  const inspecting = openMetricPopover === 'context';
  useEffect(() => {
    setContextSnap(null);
  }, [conversationId, boundProjectId, pane.id, pane.workspaceId, pane.model, pane.endpointId]);

  useEffect(() => {
    if (compact || config.layoutDensity !== 'engineering') return;
    // While streaming, liveStepInputTokens already drives the context ring from real API usage;
    // skip repeated full-history IPC serialization unless the user explicitly opens the popover.
    if (pane.running && !inspecting) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const snapshot = await window.halfHarness.inspectContext(
          {
            id: pane.id, handle: pane.handle, title: pane.title, workspaceId: pane.workspaceId,
            endpointId: pane.endpointId, protocol: pane.protocol, model: pane.model,
            reasoningEffort: pane.reasoningEffort, approvalMode: pane.approvalMode,
            executionMode: pane.executionMode ?? 'execute',
            contextWindowOverride: pane.contextWindowOverride,
            promptProfileId: pane.promptProfileId,
            role: pane.role, running: pane.running
          },
          paneHistory(pane),
          { projectId: boundProjectId, conversationId }
        );
        if (!cancelled) setContextSnap(snapshot ?? null);
      } catch {
        if (!cancelled) setContextSnap(null);
      }
    }, inspecting ? 0 : 240);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [conversationId, boundProjectId, pane.id, pane.handle, pane.workspaceId, pane.messages.length, pane.running,
    pane.endpointId, pane.protocol, pane.model, pane.reasoningEffort, pane.approvalMode, pane.executionMode,
    pane.contextWindowOverride, pane.promptProfileId, pane.role, sharedBoard, projectMemory, config, compact, inspecting]);

  const liveStepAnchor = useMemo(() => {
    for (let i = pane.messages.length - 1; i >= 0; i--) {
      const m = pane.messages[i];
      if (m.isCompactionSummary) return null;
      if (m.role !== 'assistant') continue;
      if (m.traceSteps && m.traceSteps.length > 0) {
        for (let j = m.traceSteps.length - 1; j >= 0; j--) {
          const tIn = m.traceSteps[j].inputTokens;
          if (typeof tIn === 'number' && tIn > 0) {
            return { key: `${conversationId ?? ''}:${pane.id}:${m.id}:step:${j}`, inputTokens: tIn };
          }
        }
      }
      if (typeof m.usage?.inputTokens === 'number' && m.usage.inputTokens > 0 && (m.usage.steps ?? 1) <= 1) {
        return { key: `${conversationId ?? ''}:${pane.id}:${m.id}:usage`, inputTokens: m.usage.inputTokens };
      }
    }
    return null;
  }, [pane.messages, conversationId, pane.id]);

  const anchorSampleRef = useRef<{ key: string; surfaceTokens: number } | null>(null);
  const ctxWin = contextSnap?.contextWindow;
  const staticEst = contextSnap?.totalTokens;
  if (!liveStepAnchor) {
    anchorSampleRef.current = null;
  } else if (staticEst != null && anchorSampleRef.current?.key !== liveStepAnchor.key) {
    anchorSampleRef.current = { key: liveStepAnchor.key, surfaceTokens: staticEst };
  }

  const totalEst =
    staticEst != null
      ? projectContextOccupancy({
          currentSurfaceTokens: staticEst,
          anchorInputTokens: liveStepAnchor?.inputTokens,
          anchorSurfaceTokens: anchorSampleRef.current?.surfaceTokens
        })
      : (liveStepAnchor?.inputTokens ?? null);
  const liveDelta =
    totalEst != null && staticEst != null && totalEst > staticEst
      ? totalEst - staticEst
      : 0;
  const usedPct = ctxWin && totalEst != null
    ? Math.min(100, Math.round((totalEst / ctxWin) * 1000) / 10)
    : null;

  useEffect(() => {
    if (!contextMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (contextMenuRef.current && !contextMenuRef.current.contains(e.target as Node)) {
        setContextMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [contextMenuOpen]);

  useEffect(() => {
    if (!compactParamsOpen) return;
    const onDown = (e: MouseEvent) => {
      if (compactParamsRef.current && !compactParamsRef.current.contains(e.target as Node)) {
        setCompactParamsOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [compactParamsOpen]);

  useEffect(() => {
    if (!projectMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (projectMenuRef.current && !projectMenuRef.current.contains(e.target as Node)) {
        setProjectMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [projectMenuOpen]);

  const boundProject = useMemo(
    () => projects.find((p) => p.id === boundProjectId) ?? null,
    [projects, boundProjectId]
  );

  const filteredProjects = useMemo(() => {
    const q = projectSearch.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter(
      (p) => p.name.toLowerCase().includes(q) || p.path.toLowerCase().includes(q)
    );
  }, [projects, projectSearch]);

  const MAX_ATTACHMENTS = 10;

  const handlePickFilesOrImages = async () => {
    setContextMenuOpen(false);
    const res = await window.halfHarness.pickAttachments();
    if (res.notices && res.notices.length > 0) {
      onToast?.(res.notices[0]);
    }
    if (res.images.length > 0) {
      setImages((prev) => {
        const merged = [...prev, ...res.images];
        if (merged.length > MAX_ATTACHMENTS) {
          onToast?.(`单次最多附带 ${MAX_ATTACHMENTS} 个图片/视频，已自动保留前 ${MAX_ATTACHMENTS} 个`);
        }
        return merged.slice(0, MAX_ATTACHMENTS);
      });
    }
    if (res.files.length > 0) {
      setAttachedFiles((prev) => {
        const merged = [...prev, ...res.files];
        if (merged.length > MAX_ATTACHMENTS) {
          onToast?.(`单次最多附带 ${MAX_ATTACHMENTS} 个文件，已自动保留前 ${MAX_ATTACHMENTS} 个`);
        }
        return merged.slice(0, MAX_ATTACHMENTS);
      });
    }
    textareaRef.current?.focus();
  };

  const insertFilePathRefs = (paths: string[]) => {
    const cleanPaths = paths.map((p) => p.trim()).filter(Boolean);
    if (cleanPaths.length === 0) return;
    setAttachedFiles((prev) => {
      const next = [...prev];
      let truncated = false;
      for (const fullPath of cleanPaths) {
        if (next.some((item) => item.filePath === fullPath)) continue;
        if (next.length >= MAX_ATTACHMENTS) {
          truncated = true;
          break;
        }
        const { baseName } = splitDisplayPath(fullPath);
        next.push({
          id: `file-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: baseName,
          filePath: fullPath,
          content: ''
        });
      }
      if (truncated) {
        onToast?.(`单次最多附带 ${MAX_ATTACHMENTS} 个文件，已自动保留前 ${MAX_ATTACHMENTS} 个`);
      }
      return next;
    });
    textareaRef.current?.focus();
  };

  const handleIncomingFiles = (fileList: FileList | File[]): boolean => {
    const files = Array.from(fileList);
    if (files.length === 0) return false;
    const mediaFiles: Array<{ file: File; diskPath?: string }> = [];
    const filePaths: string[] = [];
    const MAX_INLINE_IMAGE_BYTES = 8 * 1024 * 1024;
    const MAX_INLINE_VIDEO_BYTES = 20 * 1024 * 1024;
    for (const f of files) {
      const diskPath =
        window.halfHarness.getPathForFile?.(f) ||
        (f as File & { path?: string }).path ||
        undefined;
      if (f.type.startsWith('image/') && f.size <= MAX_INLINE_IMAGE_BYTES) {
        mediaFiles.push({ file: f, diskPath });
      } else if (f.type.startsWith('video/') && f.size <= MAX_INLINE_VIDEO_BYTES) {
        mediaFiles.push({ file: f, diskPath });
      } else {
        if (f.type.startsWith('image/') && f.size > MAX_INLINE_IMAGE_BYTES) {
          onToast?.(`${f.name} 超过 8 MB 直传上限，已改为路径芯片附带`);
        } else if (f.type.startsWith('video/') && f.size > MAX_INLINE_VIDEO_BYTES) {
          onToast?.(`${f.name} 超过 20 MB 视频直传上限，已改为路径芯片附带`);
        }
        const refPath = diskPath || f.name;
        if (refPath) filePaths.push(refPath);
      }
    }
    if (mediaFiles.length > 0) appendMediaFiles(mediaFiles);
    if (filePaths.length > 0) insertFilePathRefs(filePaths);
    return mediaFiles.length > 0 || filePaths.length > 0;
  };

  const appendMediaFiles = (items: Array<{ file: File; diskPath?: string }>) => {
    if (items.length > MAX_ATTACHMENTS) {
      onToast?.(`单次最多附带 ${MAX_ATTACHMENTS} 个图片/视频，已自动保留前 ${MAX_ATTACHMENTS} 个`);
    }
    for (const { file, diskPath } of items.slice(0, MAX_ATTACHMENTS)) {
      const isVideo = file.type.startsWith('video/');
      const maxBytes = isVideo ? 20 * 1024 * 1024 : 8 * 1024 * 1024;
      if (file.size > maxBytes) continue;
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = typeof reader.result === 'string' ? reader.result : '';
        if (!dataUrl) return;
        setImages((prev) => {
          if (prev.length >= MAX_ATTACHMENTS) return prev;
          return [
            ...prev,
            {
              id: `${isVideo ? 'vid' : 'img'}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              name: file.name || (isVideo ? 'video.mp4' : 'clipboard-image.png'),
              mimeType: file.type || (isVideo ? 'video/mp4' : 'image/png'),
              dataUrl,
              ...(diskPath ? { filePath: diskPath } : {})
            }
          ];
        });
      };
      reader.readAsDataURL(file);
    }
  };

  const appendImageFiles = (files: FileList | File[]) => {
    const arr = Array.from(files)
      .filter((f) => f.type.startsWith('image/'))
      .map((file) => ({
        file,
        diskPath: window.halfHarness.getPathForFile?.(file) || (file as File & { path?: string }).path || undefined
      }));
    if (arr.length > 0) appendMediaFiles(arr);
  };

  const consumedExternalNoncesRef = useRef<Set<number>>(new Set());

  useEffect(() => {
    if (
      externalDraft &&
      (externalDraft.text || (externalDraft.images && externalDraft.images.length > 0)) &&
      !consumedExternalNoncesRef.current.has(externalDraft.nonce)
    ) {
      consumedExternalNoncesRef.current.add(externalDraft.nonce);
      if (externalDraft.text) {
        const { attachedPaths, body } = parseAttachedFilesBlock(externalDraft.text);
        if (attachedPaths.length > 0) {
          insertFilePathRefs(attachedPaths);
        }
        if (body) {
          setText((prev) => (prev ? `${prev}\n${body}` : body));
        }
      }
      if (externalDraft.images && externalDraft.images.length > 0) {
        const incoming = externalDraft.images;
        setImages((prev) => {
          const existingIds = new Set(prev.map((img) => img.id));
          const deduped = incoming.map((img, i) =>
            existingIds.has(img.id) ? { ...img, id: `${img.id}-rev-${Date.now()}-${i}` } : img
          );
          return [...prev, ...deduped];
        });
      }
      textareaRef.current?.focus();
    }
  }, [externalDraft?.nonce]);

  // Real enabled models from configured providers only
  const modelOptions: PopoverOption[] = useMemo(() => {
    const opts: PopoverOption[] = [];
    for (const ep of config.endpoints) {
      if (!ep.enabled) continue;
      for (const m of ep.models) {
        if (!m.enabled || (pane.temporary && !allowedModel(config,ep.id,m.id))) continue;
        opts.push({
          value: `${ep.id}::${m.id}`,
          label: m.id,
          group: `${ep.name} · ${protocolShortLabel(ep.protocol)}`,
          icon: <ModelBrandIcon modelId={m.id} providerName={ep.name} size={14} />
        });
      }
    }
    return opts;
  }, [config.endpoints,config.ensemble.workerPool,pane.temporary]);

  const currentEndpoint = useMemo(
    () => config.endpoints.find((e) => e.id === pane.endpointId),
    [config.endpoints, pane.endpointId]
  );

  const activeModelMeta = useMemo(
    () => (pane.model ? currentEndpoint?.models.find((m) => m.id === pane.model) : undefined),
    [currentEndpoint, pane.model]
  );

  // Dynamically derive reasoning effort options strictly from the currently selected model!
  const currentReasoningProfile = useMemo(() => {
    if (!pane.model) return 'none';
    if (activeModelMeta) return activeModelMeta.reasoningProfile;
    return inferReasoningProfile(pane.model, currentEndpoint?.protocol ?? pane.protocol);
  }, [activeModelMeta, currentEndpoint, pane.model, pane.protocol]);

  const approvalOptions: PopoverOption[] = useMemo(
    () => [
      { value: 'ask', label: t('comp.ask'), description: t('comp.askDesc') },
      { value: 'auto', label: t('comp.auto'), description: t('comp.autoDesc') },
      { value: 'unrestricted', label: t('comp.unrestricted'), description: t('comp.unrestrictedDesc') },
      { value: 'read-only', label: t('comp.readOnly'), description: t('comp.readOnlyDesc') }
    ].filter(x=>!pane.temporary||x.value===pane.approvalMode||x.value==='read-only'),
    [t,pane.temporary,pane.approvalMode]
  );

  const effortOptions = useMemo(
    () => getEffortOptionsForProfile(currentReasoningProfile, t),
    [currentReasoningProfile, t]
  );

  const clampedEffort = clampEffortForProfile(pane.reasoningEffort, currentReasoningProfile);

  const currentModelValue =
    pane.endpointId && pane.model ? `${pane.endpointId}::${pane.model}` : '';
  const hasModels = modelOptions.length > 0;

  const promptOptions: PopoverOption[] = useMemo(
    () =>
      config.promptProfiles.map((p) => ({
        value: p.id,
        label: p.name,
        description: p.description
      })),
    [config.promptProfiles]
  );

  const allSlashCommands = useMemo(
    () => [
      ...BUILTIN_SLASH_COMMANDS,
      ...customCommands.map((c) => ({ cmd: c.cmd, desc: c.description, custom: true }))
    ],
    [customCommands]
  );

  const slashMatches = useMemo(() => {
    const trimmed = text.trimStart();
    if (!trimmed.startsWith('/')) return [];
    const q = trimmed.toLowerCase();
    return allSlashCommands.filter((c) => c.cmd.startsWith(q));
  }, [text, allSlashCommands]);

  const fileQuery = useMemo(() => {
    const match = text.match(/(?:^|\s)@([^\s@]*)$/);
    return match ? match[1] : null;
  }, [text]);

  const peerMatches = useMemo(() => {
    if (fileQuery === null) return [];
    const q = fileQuery.toLowerCase();
    return peers
      .filter((p) => p.id !== pane.id && (!q || p.handle.toLowerCase().includes(q)))
      .map((p) => p.handle);
  }, [fileQuery, peers, pane.id]);

  const fileMatches = useMemo(() => {
    if (fileQuery === null) return [];
    const q = fileQuery.toLowerCase();
    return workspaceFiles.filter((f) => (q ? f.toLowerCase().includes(q) : true)).slice(0, 10);
  }, [fileQuery, workspaceFiles]);

  const insertFileRef = (filePath: string) => {
    setText((prev) => prev.replace(/(^|\s)@[^\s@]*$/, `$1@${filePath} `));
    textareaRef.current?.focus();
  };

  const canAppend = pane.running && !!pane.activeRunId && !pane.dispatching &&
    !pane.temporary && pane.protocol !== 'local-cli';
  const sendBehavior = config.queueBehavior === 'append' && !canAppend ? 'queue' : config.queueBehavior;
  const handleSubmit = (override?: string, behavior = sendBehavior) => {
    if (visionActive && !override) return;
    const rawVal = (override ?? text).trim();
    const attachedImgs = override ? [] : images;
    const attachedDocs = override ? [] : attachedFiles;
    if (!rawVal && attachedImgs.length === 0 && attachedDocs.length === 0) return;

    let finalVal = rawVal;
    if (attachedDocs.length > 0) {
      const pathDocs = attachedDocs.filter((f) => Boolean(f.filePath));
      const inlineDocs = attachedDocs.filter((f) => !f.filePath);
      if (inlineDocs.length > 0) {
        const blocks = inlineDocs
          .map((f) => `--- Attached File: ${f.name} ---\n\`\`\`\n${f.content}\n\`\`\``)
          .join('\n\n');
        finalVal = finalVal ? `${finalVal}\n\n${blocks}` : blocks;
      }
      if (pathDocs.length > 0) {
        const header = `[附带文件]\n${pathDocs.map((f) => `- ${f.filePath}`).join('\n')}`;
        finalVal = finalVal ? `${header}\n\n${finalVal}` : header;
      }
    }

    if (!override) {
      onDraftChange(() => EMPTY_COMPOSER_DRAFT);
    } else {
      setText('');
    }
    if (pane.running && !finalVal.startsWith('/')) {
      onQueuePrompt(finalVal,attachedImgs.length?attachedImgs:undefined,
        {text:rawVal,attachedFiles:attachedDocs},behavior);
    } else {
      onSend(finalVal, attachedImgs.length ? attachedImgs : undefined);
    }
  };

  const telemetry = useMemo(() => {
    let turns = 0;
    let steps = 0;
    let totalIn = 0;
    let totalOut = 0;
    let cachedIn = 0;
    let cacheWrite = 0;
    let totalDurationMs = 0;
    let ttftSumMs = 0;
    let ttftCount = 0;
    let lastTps = 0;
    let toolCallsCount = 0;

    for (const m of pane.messages) {
      if (m.role === 'assistant') {
        turns++;
        toolCallsCount += m.toolCalls?.length ?? 0;
        if (m.usage) {
          steps += m.usage.steps;
          totalIn += m.usage.inputTokens;
          totalOut += m.usage.outputTokens;
          cachedIn += m.usage.cachedInputTokens ?? 0;
          cacheWrite += m.usage.cacheWriteTokens ?? 0;
          totalDurationMs += m.usage.durationMs ?? 0;
          if (typeof m.usage.ttftMs === 'number' && m.usage.ttftMs > 0) {
            ttftSumMs += m.usage.ttftMs;
            ttftCount++;
          }
          if (m.usage.tokPerSec > 0) lastTps = m.usage.tokPerSec;
        }
      }
    }
    const cumulativeTokens = totalIn + totalOut;
    const uncachedIn = Math.max(0, totalIn - cachedIn);
    const cacheHitPct = totalIn > 0 ? Math.round((cachedIn / totalIn) * 100) : 0;
    const avgTtftMs = ttftCount > 0 ? Math.round(ttftSumMs / ttftCount) : 0;
    return {
      turns,
      steps,
      toolCallsCount,
      totalIn,
      totalOut,
      uncachedIn,
      cachedIn,
      cacheWrite,
      cacheHitPct,
      totalDurationMs,
      avgTtftMs,
      cumulativeTokens,
      lastTps
    };
  }, [pane.messages]);

  if (pane.pendingApproval) {
    const req: ApprovalRequest = pane.pendingApproval;
    return (
      <div className={`pointer-events-auto mx-auto w-full ${compact ? '' : 'max-w-[768px]'}`}>
        <div className="hh-popover-surface rounded-[22px] p-4">
          <div className="flex items-start gap-2.5">
            <div
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl"
              style={{ backgroundColor: 'var(--hh-amber-bg)', color: 'var(--hh-amber)' }}
            >
              <ShieldAlert className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="text-[13px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
                请求执行权限 · {req.toolName}
              </div>
              <div className="hh-code-font mt-0.5 text-[12px]" style={{ color: 'var(--hh-fg-secondary)' }}>
                {req.summary}
              </div>
            </div>
          </div>

          <div className="mt-3">
            {req.diff ? (
              <DiffView diff={req.diff} maxHeightClass="max-h-52" />
            ) : (
              <pre
                className="hh-code-font max-h-36 overflow-auto rounded-xl p-2.5 text-[11.5px]"
                style={{
                  backgroundColor: 'var(--hh-well)',
                  border: '1px solid var(--hh-border)',
                  color: 'var(--hh-fg-secondary)'
                }}
              >
                {JSON.stringify(req.args, null, 2)}
              </pre>
            )}
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
            {req.matchedDenyRule && onIgnoreDenyRule && (
              <button
                type="button"
                onClick={() => onIgnoreDenyRule(req.matchedDenyRule!, req.requestId)}
                className="mr-auto inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[11.5px] font-medium transition"
                style={{
                  backgroundColor: 'var(--hh-well)',
                  border: '1px solid var(--hh-border)',
                  color: 'var(--hh-fg-secondary)'
                }}
              >
                <ShieldOff className="h-3.5 w-3.5" />
                不再拦截「{req.matchedDenyRule.trim()}」
              </button>
            )}
            <button
              type="button"
              onClick={() => onDecideApproval(req.requestId, 'reject')}
              className="inline-flex items-center gap-1 rounded-full px-3.5 py-1.5 text-[12px] font-medium"
              style={{
                backgroundColor: 'var(--hh-muted)',
                border: '1px solid var(--hh-border)',
                color: 'var(--hh-fg-secondary)'
              }}
            >
              <X className="h-3.5 w-3.5" />
              拒绝
            </button>
            <button
              type="button"
              onClick={() => onDecideApproval(req.requestId, 'approve_session')}
              className="inline-flex items-center gap-1 rounded-full px-3.5 py-1.5 text-[12px] font-medium"
              style={{ backgroundColor: 'var(--hh-accent-soft)', color: 'var(--hh-accent)' }}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              本会话持续允许
            </button>
            <button
              type="button"
              onClick={() => onDecideApproval(req.requestId, 'approve')}
              className="inline-flex items-center gap-1 rounded-full px-4 py-1.5 text-[12px] font-semibold"
              style={{ backgroundColor: 'var(--hh-accent)', color: 'var(--hh-accent-fg)' }}
            >
              <Check className="h-3.5 w-3.5" />
              确认允许
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (pane.questions && pane.questions.length > 0 && conversationId) {
    return (
      <div className={`pointer-events-auto mx-auto w-full ${compact ? '' : 'max-w-[768px]'}`}>
        <div className="space-y-2.5">
          {pane.questions.map((set) => (
            <Questions key={set.id} inline cid={conversationId} set={set} panes={[pane]} />
          ))}
        </div>
      </div>
    );
  }

  const ringRadius = 5.5;
  const ringCirc = 2 * Math.PI * ringRadius;
  const ringOffset = ringCirc * (1 - (usedPct ?? 0) / 100);

  return (
    <div className={`pointer-events-none relative mx-auto w-full ${compact ? '' : 'max-w-[768px]'}`}>
      {slashMatches.length > 0 && (
        <div className="hh-popover-surface pointer-events-auto absolute bottom-full left-0 right-0 z-30 mb-2 overflow-hidden rounded-2xl p-1.5">
          <div
            className="flex items-center gap-1.5 px-2.5 py-1 text-[10.5px] font-semibold"
            style={{ color: 'var(--hh-fg-subtle)' }}
          >
            <Command className="h-3 w-3" />
            快捷指令
          </div>
          <div className="max-h-48 overflow-auto">
            {slashMatches.map((item) => (
              <button
                key={item.cmd}
                type="button"
                onClick={() => handleSubmit(item.cmd)}
                className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left text-[12.5px] transition"
                onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--hh-muted)')}
                onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
              >
                <span className="flex items-center gap-1.5">
                  <span className="hh-code-font font-medium" style={{ color: 'var(--hh-accent)' }}>
                    {item.cmd}
                  </span>
                  {item.custom && (
                    <span
                      className="rounded-full px-1.5 py-0.5 text-[9.5px]"
                      style={{ backgroundColor: 'var(--hh-accent-soft)', color: 'var(--hh-accent)' }}
                    >
                      自定义
                    </span>
                  )}
                </span>
                <span className="truncate text-[11.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
                  {item.desc}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {slashMatches.length === 0 && (fileMatches.length > 0 || peerMatches.length > 0) && (
        <div className="hh-popover-surface pointer-events-auto absolute bottom-full left-0 right-0 z-30 mb-2 overflow-hidden rounded-2xl p-1.5">
          <div
            className="flex items-center gap-1.5 px-2.5 py-1 text-[10.5px] font-semibold"
            style={{ color: 'var(--hh-accent)' }}
          >
            <FileText className="h-3 w-3" />
            提及文件或同屏席位（支持 @path#行号）
          </div>
          <div className="max-h-48 overflow-auto">
            {peerMatches.map((handle) => (
              <button
                key={`peer-${handle}`}
                type="button"
                onClick={() => insertFileRef(handle)}
                className="hh-code-font flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left text-[12px] transition"
                style={{ color: 'var(--hh-accent)' }}
                onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--hh-muted)')}
                onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
              >
                <span>@{handle}</span>
                <span className="text-[10.5px] opacity-75">同屏协奏席位</span>
              </button>
            ))}
            {fileMatches.map((file) => (
              <button
                key={file}
                type="button"
                onClick={() => insertFileRef(file)}
                className="hh-code-font flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-[12px] transition"
                style={{ color: 'var(--hh-fg)' }}
                onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--hh-muted)')}
                onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
              >
                <span className="truncate">{file}</span>
              </button>
            ))}
          </div>
        </div>
      )}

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
            handleIncomingFiles(e.dataTransfer.files);
          }
        }}
        data-drag-active={dragActive ? 'true' : undefined}
        className="hh-composer-shell pointer-events-auto relative rounded-[24px] p-[2px] transition"
      >
        {/* AGY-style New-Chat Workspace Selector Header Bar */}
        {!compact && pane.messages.length === 0 && onSelectProject && (
          <div className="flex items-center gap-2 px-3 py-1.5 text-[12px]">
            <span
              className="inline-flex items-center gap-1.5 px-1.5 py-0.5"
              style={{ color: 'var(--hh-fg-muted)' }}
            >
              <Monitor className="h-3.5 w-3.5 opacity-75" />
              <span>{t('comp.thisComputer')}</span>
            </span>

            <div ref={projectMenuRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  setProjectMenuOpen((v) => !v);
                  setProjectSearch('');
                }}
                className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[12px] font-medium transition"
                style={{
                  color: boundProject ? 'var(--hh-fg)' : 'var(--hh-fg-muted)',
                  backgroundColor: projectMenuOpen ? 'var(--hh-muted)' : 'transparent'
                }}
                onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--hh-muted)')}
                onMouseLeave={(e) => {
                  if (!projectMenuOpen) e.currentTarget.style.backgroundColor = 'transparent';
                }}
              >
                {boundProject ? (
                  <Folder className="h-3.5 w-3.5 opacity-80" />
                ) : (
                  <FolderX className="h-3.5 w-3.5 opacity-70" />
                )}
                <span className="max-w-[200px] truncate">{boundProject?.name ?? t('comp.noProject')}</span>
                <ChevronDown className="h-3 w-3 opacity-60" />
              </button>

              {projectMenuOpen && (
                <div className="hh-popover-surface absolute bottom-full left-0 z-40 mb-2 w-[264px] overflow-hidden rounded-2xl p-1.5 text-[12.5px]">
                  <div
                    className="mb-1 flex items-center gap-2 rounded-xl px-2.5 py-1.5"
                    style={{
                      backgroundColor: 'var(--hh-well)',
                      border: '1px solid var(--hh-border)'
                    }}
                  >
                    <Search className="h-3.5 w-3.5 shrink-0 opacity-60" />
                    <input
                      autoFocus
                      value={projectSearch}
                      onChange={(e) => setProjectSearch(e.target.value)}
                      placeholder={t('comp.searchProjects')}
                      className="w-full bg-transparent text-[12px] outline-none"
                      style={{ color: 'var(--hh-fg)' }}
                    />
                  </div>

                  <div className="max-h-52 overflow-y-auto py-0.5">
                    {filteredProjects.map((p) => {
                      const active = p.id === boundProjectId;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            onSelectProject(p.id);
                            setProjectMenuOpen(false);
                          }}
                          className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left transition"
                          style={{
                            color: 'var(--hh-fg)',
                            backgroundColor: active ? 'var(--hh-selected)' : 'transparent'
                          }}
                          onMouseEnter={(e) => {
                            if (!active) e.currentTarget.style.backgroundColor = 'var(--hh-muted)';
                          }}
                          onMouseLeave={(e) => {
                            if (!active) e.currentTarget.style.backgroundColor = 'transparent';
                          }}
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <Folder className="h-3.5 w-3.5 shrink-0 opacity-70" />
                            <span className="truncate">{p.name}</span>
                          </span>
                          {active && <Check className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--hh-accent)' }} />}
                        </button>
                      );
                    })}
                    {filteredProjects.length === 0 && (
                      <div className="px-2.5 py-3 text-center text-[11.5px]" style={{ color: 'var(--hh-fg-subtle)' }}>
                        {t('comp.noMatchingProjects')}
                      </div>
                    )}
                  </div>

                  <div
                    className="mt-1 space-y-0.5 pt-1"
                    style={{ borderTop: '1px solid var(--hh-divider)' }}
                  >
                    {onOpenCreateProject && (
                      <button
                        type="button"
                        onClick={() => {
                          setProjectMenuOpen(false);
                          onOpenCreateProject();
                        }}
                        className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left font-medium transition"
                        style={{ color: 'var(--hh-fg)' }}
                        onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--hh-muted)')}
                        onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                      >
                        <FolderPlus className="h-3.5 w-3.5 opacity-80" />
                        <span>{t('comp.newProject')}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        onSelectProject(null);
                        setProjectMenuOpen(false);
                      }}
                      className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left transition"
                      style={{
                        color: 'var(--hh-fg)',
                        backgroundColor: !boundProjectId ? 'var(--hh-selected)' : 'transparent'
                      }}
                      onMouseEnter={(e) => {
                        if (boundProjectId) e.currentTarget.style.backgroundColor = 'var(--hh-muted)';
                      }}
                      onMouseLeave={(e) => {
                        if (boundProjectId) e.currentTarget.style.backgroundColor = 'transparent';
                      }}
                    >
                      <span className="flex items-center gap-2">
                        <FolderX className="h-3.5 w-3.5 opacity-70" />
                        <span>{t('comp.noProject')}</span>
                      </span>
                      {!boundProjectId && (
                        <Check className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--hh-accent)' }} />
                      )}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        <div className="hh-composer-inner rounded-[22px] px-3.5 pb-2 pt-3">
          {(images.length > 0 || attachedFiles.length > 0) && (
            <div className="mb-2 flex flex-wrap items-center gap-2">
              {images.map((img, imgIdx) => {
                const isVideo = img.mimeType.startsWith('video/');
                if (isVideo) {
                  return (
                    <div
                      key={img.id}
                      title={img.filePath ? `${img.filePath}（原生视频直传）` : `${img.name}（原生视频直传）`}
                      className="group relative inline-flex max-w-[200px] items-center gap-2 rounded-xl px-2.5 py-1.5 text-[12px]"
                      style={{
                        backgroundColor: 'var(--hh-well)',
                        border: '1px solid var(--hh-border-strong)',
                        color: 'var(--hh-fg)'
                      }}
                    >
                      <div className="relative h-8 w-11 shrink-0 overflow-hidden rounded-md bg-black/80">
                        <video
                          src={img.dataUrl}
                          muted
                          playsInline
                          preload="metadata"
                          className="h-full w-full object-cover"
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium">{img.name}</div>
                        <div className="text-[10px]" style={{ color: 'var(--hh-fg-muted)' }}>
                          视频直传
                        </div>
                      </div>
                      <button
                        type="button"
                        title="移除视频"
                        onClick={(e) => {
                          e.stopPropagation();
                          setImages((prev) => prev.filter((x) => x.id !== img.id));
                        }}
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
                  );
                }
                const onlyImgs = images.filter((m) => !m.mimeType.startsWith('video/'));
                const onlyIdx = Math.max(0, onlyImgs.findIndex((m) => m.id === img.id));
                return (
                <div
                  key={img.id}
                  onClick={() => onPreviewImages(onlyImgs, onlyIdx)}
                  onContextMenu={(e) => {
                    e.stopPropagation();
                    openContextMenu(e, [
                      {
                        id: 'copy-img',
                        label: '复制图片',
                        icon: <Copy className="h-3.5 w-3.5" />,
                        onClick: () => void copyImageDataUrl(img.dataUrl)
                      },
                      {
                        id: 'save-img',
                        label: '保存图片',
                        icon: <Download className="h-3.5 w-3.5" />,
                        onClick: () => downloadImageDataUrl(img.dataUrl, img.name)
                      },
                      {
                        id: 'preview-img',
                        label: '查看大图',
                        icon: <ZoomIn className="h-3.5 w-3.5" />,
                        dividerBefore: true,
                        onClick: () => onPreviewImages(onlyImgs, onlyIdx)
                      },
                      {
                        id: 'remove-img',
                        label: '移除图片',
                        icon: <Trash2 className="h-3.5 w-3.5" />,
                        onClick: () => setImages((prev) => prev.filter((item) => item.id !== img.id))
                      }
                    ]);
                  }}
                  title="点击查看大图 · 右键复制或保存"
                  className="group relative h-14 w-14 cursor-zoom-in overflow-hidden rounded-xl transition hover:opacity-95"
                  style={{ border: '1px solid var(--hh-border-strong)' }}
                >
                  <img
                    src={img.dataUrl}
                    alt={img.name}
                    className="h-full w-full object-cover"
                  />
                  <button
                    type="button"
                    title="移除图片"
                    onClick={(e) => {
                      e.stopPropagation();
                      setImages((prev) => prev.filter((x) => x.id !== img.id));
                    }}
                    className="absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded-full bg-black/65 text-white opacity-0 transition group-hover:opacity-100"
                  >
                    <X className="h-2.5 w-2.5" />
                  </button>
                </div>
                );
              })}
              {attachedFiles.map((f) => (
                <div
                  key={f.id}
                  title={f.filePath ? `${f.filePath}（点击预览）` : f.name}
                  data-hh-file-path={f.filePath}
                  onClick={() => {
                    if (f.filePath && onOpenFile) onOpenFile(f.filePath);
                  }}
                  className={`group relative inline-flex max-w-[180px] items-center gap-2 rounded-xl px-2.5 py-1.5 text-[12px] transition ${
                    f.filePath && onOpenFile ? 'cursor-pointer hover:opacity-90' : ''
                  }`}
                  style={{
                    backgroundColor: 'var(--hh-well)',
                    border: '1px solid var(--hh-border)',
                    color: 'var(--hh-fg)'
                  }}
                >
                  <FileExtBadge filePath={f.filePath || f.name} />
                  <span className="truncate font-medium">{f.name}</span>
                  <button
                    type="button"
                    title="移除附件"
                    onClick={(e) => {
                      e.stopPropagation();
                      setAttachedFiles((prev) => prev.filter((x) => x.id !== f.id));
                    }}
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

          {!!images.length && !pane.temporary && config.assistantModels?.vision && (
            <DescribeImages
              key={JSON.stringify([conversationId,pane.id,config.assistantModels.vision,images.map(i=>i.id)])}
              config={config} cid={conversationId} paneId={pane.id} images={images} onActive={setVisionActive}
              replace={description => {
                onDraftChange(prev => prev.images !== images ? prev : {
                  ...prev, images: [], text: [prev.text, description].filter(Boolean).join('\n\n')
                });
                textareaRef.current?.focus();
              }}/>
          )}
          <div className="relative">
          {prediction.line && <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start gap-2 text-[var(--hh-fg-subtle)]"
            data-prediction title={prediction.line}>
            <span className={compact ? 'line-clamp-2 text-[13px] leading-5' : 'line-clamp-2 text-[14px] leading-6'}>{prediction.line}</span>
            <button type="button" tabIndex={-1} className="pointer-events-auto mt-0.5 shrink-0 rounded-md bg-[var(--hh-well)] px-1.5 py-0.5 text-[11px] hover:text-[var(--hh-accent)]"
              onMouseDown={e => e.preventDefault()} onClick={() => { setText(prediction.line); prediction.dismiss(); }}>
              Tab {prediction.accept}
            </button>
          </div>}
          <textarea
            ref={textareaRef}
            onFocus={() => prediction.focus(true)}
            onBlur={() => prediction.focus(false)}
            onCompositionStart={prediction.dismiss}
            aria-description={prediction.line ? prediction.line + ' · Tab ' + prediction.accept : undefined}
            value={text}
            onChange={(e) => {
              prediction.dismiss();
              setText(e.target.value);
            }}
            onPaste={(e) => {
              const dtFiles = e.clipboardData?.files;
              if (dtFiles && dtFiles.length > 0) {
                e.preventDefault();
                handleIncomingFiles(dtFiles);
                return;
              }
              const items = e.clipboardData?.items;
              if (items && items.length > 0) {
                const pastedFiles: File[] = [];
                for (const item of Array.from(items)) {
                  if (item.kind === 'file') {
                    const f = item.getAsFile();
                    if (f) pastedFiles.push(f);
                  }
                }
                if (pastedFiles.length > 0) {
                  e.preventDefault();
                  handleIncomingFiles(pastedFiles);
                  return;
                }
              }
              // Windows Explorer Ctrl+C on files often puts CF_HDROP/FileNameW on the native
              // clipboard without populating clipboardData.files or text/plain.
              const plainText = e.clipboardData?.getData('text/plain');
              if (!plainText && window.halfHarness.readClipboardFilePaths) {
                void window.halfHarness.readClipboardFilePaths().then((paths) => {
                  if (paths.length > 0) insertFilePathRefs(paths);
                });
              }
            }}
            onContextMenu={(e) =>
              openContextMenu(e, [
                {
                  id: 'cut',
                  label: '剪切',
                  icon: <Scissors className="h-3.5 w-3.5" />,
                  shortcut: 'Ctrl+X',
                  onClick: () => document.execCommand('cut')
                },
                {
                  id: 'copy',
                  label: '复制',
                  icon: <Copy className="h-3.5 w-3.5" />,
                  shortcut: 'Ctrl+C',
                  onClick: () => document.execCommand('copy')
                },
                {
                  id: 'paste',
                  label: '粘贴',
                  icon: <Clipboard className="h-3.5 w-3.5" />,
                  shortcut: 'Ctrl+V',
                  onClick: () => {
                    void (async () => {
                      try {
                        if (navigator.clipboard?.read) {
                          const clipItems = await navigator.clipboard.read();
                          const imgFiles: File[] = [];
                          for (const item of clipItems) {
                            const imgType = item.types.find((tp) => tp.startsWith('image/'));
                            if (imgType) {
                              const blob = await item.getType(imgType);
                              const ext = imgType.split('/')[1]?.replace('jpeg', 'jpg') || 'png';
                              imgFiles.push(
                                new File([blob], `pasted-${Date.now()}-${imgFiles.length + 1}.${ext}`, {
                                  type: imgType
                                })
                              );
                            }
                          }
                          if (imgFiles.length > 0) {
                            appendImageFiles(imgFiles);
                            textareaRef.current?.focus();
                            return;
                          }
                        }
                      } catch {
                        // fall back to file paths or readText below
                      }
                      try {
                        const filePaths = await window.halfHarness.readClipboardFilePaths?.();
                        if (filePaths && filePaths.length > 0) {
                          insertFilePathRefs(filePaths);
                          return;
                        }
                      } catch {
                        // ignore
                      }
                      try {
                        const clip = await navigator.clipboard.readText();
                        if (!clip) return;
                        const el = textareaRef.current;
                        if (el && typeof el.selectionStart === 'number' && typeof el.selectionEnd === 'number') {
                          const start = el.selectionStart;
                          const end = el.selectionEnd;
                          setText((prev) => prev.slice(0, start) + clip + prev.slice(end));
                          requestAnimationFrame(() => {
                            el.focus();
                            el.setSelectionRange(start + clip.length, start + clip.length);
                          });
                        } else {
                          setText((prev) => prev + clip);
                        }
                      } catch {
                        // ignore clipboard read failure
                      }
                    })();
                  }
                },
                {
                  id: 'insert-at',
                  label: '插入 @文件 引用',
                  icon: <FileText className="h-3.5 w-3.5" />,
                  dividerBefore: true,
                  onClick: () => {
                    setText((prev) => (prev ? `${prev} @` : '@'));
                    textareaRef.current?.focus();
                  }
                },
                {
                  id: 'clear-input',
                  label: '清空输入框',
                  icon: <Eraser className="h-3.5 w-3.5" />,
                  danger: true,
                  onClick: () => setText('')
                }
              ])
            }
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              if (e.key === 'Backspace' && !text && attachedFiles.length > 0) {
                e.preventDefault();
                setAttachedFiles((prev) => prev.slice(0, -1));
                return;
              }
              if (e.key === 'Escape' && !text) prediction.dismiss();
              if (prediction.line && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey &&
                  (e.key === 'Tab' || e.key === 'Escape')) {
                e.preventDefault();
                e.stopPropagation();
                if (e.key === 'Tab') setText(prediction.line);
                prediction.dismiss();
                return;
              }
              const sendByCtrlEnter = config.sendShortcut === 'ctrl+enter';
              const isSendTrigger = sendByCtrlEnter
                ? e.key === 'Enter' && (e.ctrlKey || e.metaKey)
                : e.key === 'Enter' && !e.shiftKey;
              if (isSendTrigger) {
                e.preventDefault();
                handleSubmit();
              }
            }}
            rows={compact ? 2 : 2}
            placeholder={
              prediction.line ? '' : pane.running
                ? config.queueBehavior === 'steer'
                  ? t('comp.placeholderSteer')
                  : sendBehavior === 'append'
                    ? t('comp.placeholderAppend')
                    : t('comp.placeholderQueue')
                : compact
                  ? `向 @${pane.handle} 提问，@ 引用，/ 指令`
                  : config.sendShortcut === 'ctrl+enter'
                    ? t('comp.placeholderCtrlEnter')
                    : t('comp.placeholderEnter')
            }
            className={`w-full resize-none bg-transparent outline-none ${
              compact ? 'min-h-[40px] max-h-[132px] text-[13px] leading-5' : 'min-h-[48px] max-h-[220px] text-[14px] leading-6'
            }`}
            style={{ color: 'var(--hh-fg)' }}
          />
          </div>

          <div
            className={`mt-1.5 flex items-center justify-between gap-1.5 ${
              compact ? 'flex-nowrap' : 'flex-wrap'
            }`}
          >
            <div className={`flex min-w-0 items-center gap-0.5 ${compact ? 'flex-nowrap' : 'flex-wrap'}`}>
              {/* Antigravity-style unified "+" Add Context Popover Menu */}
              <div ref={contextMenuRef} className="relative shrink-0">
                <button
                  type="button"
                  data-active={contextMenuOpen}
                  title="添加上下文（图片 / 文件 / 文件夹 / @提及 / 指令 / MCP）"
                  onClick={() => setContextMenuOpen((v) => !v)}
                  className="hh-btn-icon"
                >
                  <Plus className="h-4 w-4" />
                </button>

                {contextMenuOpen && (
                  <div
                    className="hh-popover-surface absolute bottom-full left-0 z-40 mb-2 w-[228px] overflow-hidden rounded-2xl p-1.5 text-[12.5px]"
                  >
                    <div
                      className="px-2.5 py-1.5 text-[11px] font-medium"
                      style={{ color: 'var(--hh-fg-subtle)' }}
                    >
                      {t('comp.addContext')}
                    </div>

                    <button
                      type="button"
                      onClick={() => void handlePickFilesOrImages()}
                      className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition"
                      style={{ color: 'var(--hh-fg)' }}
                      onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--hh-muted)')}
                      onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                    >
                      <Paperclip className="h-4 w-4 opacity-75" />
                      <span>{t('comp.filesImages')}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setContextMenuOpen(false);
                        onAddProject();
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition"
                      style={{ color: 'var(--hh-fg)' }}
                      onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--hh-muted)')}
                      onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                    >
                      <FolderOpen className="h-4 w-4 opacity-75" />
                      <span>{t('comp.folder')}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setContextMenuOpen(false);
                        setText((prev) => (prev ? `${prev} @` : '@'));
                        textareaRef.current?.focus();
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition"
                      style={{ color: 'var(--hh-fg)' }}
                      onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--hh-muted)')}
                      onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                    >
                      <AtSign className="h-4 w-4 opacity-75" />
                      <span>{t('comp.mention')}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setContextMenuOpen(false);
                        setText('/');
                        textareaRef.current?.focus();
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition"
                      style={{ color: 'var(--hh-fg)' }}
                      onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--hh-muted)')}
                      onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                    >
                      <Command className="h-4 w-4 opacity-75" />
                      <span>{t('comp.commands')}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setContextMenuOpen(false);
                        const parts: string[] = [];
                        if (sharedBoard.trim()) parts.push(`[公共白板]\n${sharedBoard.trim()}`);
                        if (projectMemory.trim()) parts.push(`[项目记忆]\n${projectMemory.trim()}`);
                        if (parts.length > 0) {
                          const block = parts.join('\n\n');
                          setText((prev) => (prev ? `${prev}\n\n${block}` : block));
                        } else {
                          setText((prev) =>
                            prev ? `${prev}\n请先查看公共白板或项目记忆。` : '请先查看公共白板或项目记忆。'
                          );
                        }
                        textareaRef.current?.focus();
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition"
                      style={{ color: 'var(--hh-fg)' }}
                      onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--hh-muted)')}
                      onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                    >
                      <ClipboardList className="h-4 w-4 opacity-75" />
                      <span>{t('comp.boardMemory')}</span>
                    </button>

                    <div
                      className="mt-1 flex items-center justify-between rounded-xl px-2.5 py-2 transition"
                      style={{ borderTop: '1px solid var(--hh-divider)', color: 'var(--hh-fg)' }}
                      onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--hh-muted)')}
                      onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setContextMenuOpen(false);
                          onOpenMcpDrawer();
                        }}
                        className="flex flex-1 items-center gap-2.5 text-left"
                      >
                        <Plug className="h-4 w-4 opacity-75" />
                        <span>{t('comp.mcpTools')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setContextMenuOpen(false);
                          onOpenMcpSettings();
                        }}
                        className="text-[11.5px] font-medium hover:underline"
                        style={{ color: 'var(--hh-accent)' }}
                      >
                        {t('comp.settingsLink')}
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {hasModels ? (
                <PopoverMenu
                  value={currentModelValue}
                  options={modelOptions}
                  searchable
                  placeholder={t('comp.selectModel')}
                  widthClass="w-72"
                  maxLabelWidthClass={compact ? 'max-w-[96px]' : 'max-w-[180px]'}
                  triggerClassName={compact ? '!px-2 !py-1 !text-[11.5px]' : ''}
                  icon={
                    <ModelBrandIcon
                      modelId={pane.model}
                      providerName={currentEndpoint?.name}
                      size={compact ? 14 : 15}
                    />
                  }
                  onChange={(val) => {
                    const [epId, ...rest] = val.split('::');
                    const modelId = rest.join('::');
                    const ep = config.endpoints.find((x) => x.id === epId);
                    if (ep) {
                      const meta = ep.models.find((m) => m.id === modelId);
                      const profile = meta?.reasoningProfile ?? inferReasoningProfile(modelId, ep.protocol);
                      onUpdatePane({
                        endpointId: ep.id,
                        protocol: ep.protocol,
                        model: modelId,
                        reasoningEffort: clampEffortForProfile(pane.reasoningEffort, profile)
                      });
                    }
                  }}
                />
              ) : (
                <button
                  type="button"
                  onClick={onOpenApiSettings}
                  className="inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-1 text-[11.5px] font-medium transition"
                  style={{ backgroundColor: 'var(--hh-accent-soft)', color: 'var(--hh-accent)' }}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>{compact ? '配置模型' : '未配置模型 · 添加提供商'}</span>
                </button>
              )}

              {/* Compact Multi-Pane Unified Parameters Popover (keeps narrow split panes strictly single-row!) */}
              {compact ? (
                <div ref={compactParamsRef} className="relative shrink-0">
                  <button
                    type="button"
                    onClick={() => setCompactParamsOpen((v) => !v)}
                    title="调整本席位的思考等级、提示词方案、执行/规划模式与权限"
                    className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-medium transition"
                    style={{
                      backgroundColor:
                        pane.approvalMode === 'unrestricted'
                          ? 'var(--hh-red-bg)'
                          : compactParamsOpen
                            ? 'var(--hh-muted)'
                            : 'var(--hh-well)',
                      color:
                        pane.approvalMode === 'unrestricted'
                          ? 'var(--hh-red)'
                          : 'var(--hh-fg-secondary)',
                      border: '1px solid var(--hh-border)'
                    }}
                  >
                    <SlidersHorizontal className="h-3 w-3 opacity-75" />
                    <span className="max-w-[78px] truncate">
                      {(pane.executionMode ?? 'execute') === 'plan' ? '规划' : approvalOptions.find((o) => o.value === pane.approvalMode)?.label.slice(0, 2) ?? '自动'}
                      {effortOptions.length > 0 ? `·${effortOptions.find((e) => e.value === clampedEffort)?.label.replace(/^思考：\s*/, '') ?? ''}` : ''}
                    </span>
                  </button>

                  {compactParamsOpen && (
                    <div className="hh-popover-surface absolute bottom-full right-0 z-50 mb-2 w-[264px] space-y-3 rounded-2xl p-3 text-[12px]">
                      <div className="flex items-center justify-between">
                        <span className="text-[11.5px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
                          @{pane.handle} 席位参数
                        </span>
                        <button
                          type="button"
                          onClick={() => setCompactParamsOpen(false)}
                          className="opacity-60 hover:opacity-100"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      {hasModels && effortOptions.length > 0 && (
                        <div className="space-y-1">
                          <div className="text-[11px]" style={{ color: 'var(--hh-fg-subtle)' }}>
                            思考强度
                          </div>
                          <div className="flex flex-wrap gap-1">
                            {effortOptions.map((opt) => {
                              const active = opt.value === clampedEffort;
                              return (
                                <button
                                  key={opt.value}
                                  type="button"
                                  onClick={() => onUpdatePane({ reasoningEffort: opt.value as ReasoningEffort })}
                                  className="rounded-lg px-2 py-1 text-[11px] font-medium transition"
                                  style={{
                                    backgroundColor: active ? 'var(--hh-accent-soft)' : 'var(--hh-well)',
                                    color: active ? 'var(--hh-accent)' : 'var(--hh-fg-secondary)',
                                    border: active ? '1px solid var(--hh-accent)' : '1px solid var(--hh-border)'
                                  }}
                                >
                                  {opt.label.replace(/^思考：\s*/, '')}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      <div className="space-y-1">
                        <div className="text-[11px]" style={{ color: 'var(--hh-fg-subtle)' }}>
                          工作模式
                        </div>
                        <div className="hh-segmented w-full text-[11.5px]">
                          {(
                            [
                              ['execute', t('comp.execute')],
                              ['plan', t('comp.plan')]
                            ] as Array<[ExecutionMode, string]>
                          ).map(([mode, label]) => (
                            <button
                              key={mode}
                              type="button"
                              data-active={(pane.executionMode ?? 'execute') === mode}
                              onClick={() => onUpdatePane({ executionMode: mode })}
                              className="hh-segmented-item flex-1 py-1"
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-1">
                        <div className="text-[11px]" style={{ color: 'var(--hh-fg-subtle)' }}>
                          工具权限
                        </div>
                        <div className="grid grid-cols-2 gap-1">
                          {approvalOptions.map((opt) => {
                            const active = opt.value === pane.approvalMode;
                            const isDanger = opt.value === 'unrestricted';
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                onClick={() => {
                                  const nextMode = opt.value as ApprovalMode;
                                  if (nextMode === 'unrestricted' && pane.approvalMode !== 'unrestricted') {
                                    setCompactParamsOpen(false);
                                    setConfirmUnrestricted(true);
                                  } else {
                                    onUpdatePane({ approvalMode: nextMode });
                                  }
                                }}
                                className="rounded-lg px-2 py-1 text-left text-[11px] font-medium transition"
                                style={{
                                  backgroundColor: active
                                    ? isDanger
                                      ? 'var(--hh-red-bg)'
                                      : 'var(--hh-accent-soft)'
                                    : 'var(--hh-well)',
                                  color: active
                                    ? isDanger
                                      ? 'var(--hh-red)'
                                      : 'var(--hh-accent)'
                                    : 'var(--hh-fg-secondary)',
                                  border: active
                                    ? `1px solid ${isDanger ? 'var(--hh-red)' : 'var(--hh-accent)'}`
                                    : '1px solid var(--hh-border)'
                                }}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="space-y-1">
                        <div className="text-[11px]" style={{ color: 'var(--hh-fg-subtle)' }}>
                          提示词方案
                        </div>
                        <div className="max-h-28 space-y-1 overflow-y-auto">
                          {promptOptions.map((opt) => {
                            const active = opt.value === pane.promptProfileId;
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                onClick={() => onUpdatePane({ promptProfileId: opt.value })}
                                className="flex w-full items-center justify-between rounded-lg px-2 py-1 text-left text-[11.5px] transition"
                                style={{
                                  backgroundColor: active ? 'var(--hh-accent-soft)' : 'var(--hh-well)',
                                  color: active ? 'var(--hh-accent)' : 'var(--hh-fg-secondary)'
                                }}
                              >
                                <span className="truncate">{opt.label}</span>
                                {active && <Check className="h-3 w-3 shrink-0" />}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                /* Full single-pane toolbar: dynamic per-model reasoning effort picker */
                hasModels &&
                effortOptions.length > 0 && (
                  <PopoverMenu
                    value={clampedEffort}
                    options={effortOptions}
                    widthClass="w-56"
                    icon={<Brain className="h-3.5 w-3.5 opacity-70" />}
                    onChange={(v) => onUpdatePane({ reasoningEffort: v as ReasoningEffort })}
                  />
                )
              )}
            </div>

            <div className="flex shrink-0 items-center gap-1">
              {!compact && (
                <>
                  {/* Single-pane Headless Orchestrator toggle (distinct from multi-window Ensemble) */}
                  {config.orchestrator.enabled && !pane.temporary && onToggleOrchestrator && (
                    <button
                      type="button"
                      onClick={onToggleOrchestrator}
                      title={
                        pane.role === 'orchestrator'
                          ? '编排器已开启（无头子代理模式）：当前单窗口可直接调度后台子代理并行调研或分步执行，不切换分屏；点击关闭'
                          : '开启编排器（无头子代理模式）：在当前单窗口内调度后台无头子代理协作，不强制分屏'
                      }
                      className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium transition"
                      style={{
                        backgroundColor:
                          pane.role === 'orchestrator' ? 'var(--hh-accent-soft)' : 'var(--hh-well)',
                        color:
                          pane.role === 'orchestrator' ? 'var(--hh-accent)' : 'var(--hh-fg-secondary)',
                        border:
                          pane.role === 'orchestrator'
                            ? '1px solid var(--hh-accent)'
                            : '1px solid var(--hh-border)'
                      }}
                    >
                      <Crown className="h-3 w-3" />
                      <span>{pane.role === 'orchestrator' ? '编排中' : '编排'}</span>
                    </button>
                  )}

                  {/* Plan Mode vs Execute Mode compact pill */}
                  <div className="hh-segmented text-[11px]" title="切换规划模式（只读出计划）与执行模式">
                    {(
                      [
                        ['execute', t('comp.execute')],
                        ['plan', t('comp.plan')]
                      ] as Array<[ExecutionMode, string]>
                    ).map(([mode, label]) => (
                      <button
                        key={mode}
                        type="button"
                        data-active={(pane.executionMode ?? 'execute') === mode}
                        onClick={() => onUpdatePane({ executionMode: mode })}
                        className="hh-segmented-item px-2 py-0.5"
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  <div
                    className="rounded-full transition"
                    style={
                      pane.approvalMode === 'unrestricted'
                        ? { backgroundColor: 'var(--hh-red-bg)', color: 'var(--hh-red)' }
                        : undefined
                    }
                  >
                    <PopoverMenu
                      value={pane.approvalMode}
                      options={approvalOptions}
                      align="right"
                      widthClass="w-60"
                      icon={
                        pane.approvalMode === 'unrestricted' ? (
                          <ShieldAlert className="h-3.5 w-3.5" style={{ color: 'var(--hh-red)' }} />
                        ) : (
                          <Shield className="h-3.5 w-3.5 opacity-70" />
                        )
                      }
                      onChange={(v) => {
                        const nextMode = v as ApprovalMode;
                        if (nextMode === 'unrestricted' && pane.approvalMode !== 'unrestricted') {
                          setConfirmUnrestricted(true);
                        } else {
                          onUpdatePane({ approvalMode: nextMode });
                        }
                      }}
                    />
                  </div>
                </>
              )}

              {canAppend && !visionActive && !text.trim().startsWith('/') && (text.trim() || images.length || attachedFiles.length) ? (
                <button type="button" className="hh-btn-secondary h-8 w-8 shrink-0 !p-0"
                  title={sendBehavior === 'append' ? t('set.queueOption') : t('set.appendOption')}
                  aria-label={sendBehavior === 'append' ? t('set.queueOption') : t('set.appendOption')}
                  onClick={() => handleSubmit(undefined, sendBehavior === 'append' ? 'queue' : 'append')}>
                  {sendBehavior === 'append' ? <ListPlus size={16} /> : <CornerDownRight size={16} />}
                </button>
              ) : null}
              <VoiceMicButton
                voice={config.voice}
                onTranscribed={(spoken) => {
                  setVoiceError(null);
                  setText((prev) => (prev.trim() ? `${prev.trimEnd()} ${spoken}` : spoken));
                  textareaRef.current?.focus();
                }}
                onError={showVoiceError}
              />

              {pane.running && !text.trim() && images.length === 0 && attachedFiles.length === 0 ? (
                <button
                  type="button"
                  onClick={onAbort}
                  title="停止生成"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition"
                  style={{ backgroundColor: 'var(--hh-fg)', color: 'var(--hh-sheet)' }}
                >
                  <Square className="h-3 w-3 fill-current" />
                </button>
              ) : (
                <button
                  type="button"
                  disabled={visionActive || (!text.trim() && images.length === 0 && attachedFiles.length === 0)}
                  onClick={() => {
                    handleSubmit();
                    textareaRef.current?.focus();
                  }}
                  title={pane.running ? sendBehavior==='steer'?t('set.steerOption'):sendBehavior==='append'?t('set.appendOption'):t('set.queueOption') : '发送'}
                  className="hh-btn-primary h-8 w-8 shrink-0"
                >
                  <ArrowUp className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
      {voiceError && (
        <div
          className="mt-1.5 flex items-center justify-between gap-2 rounded-xl px-3 py-1.5 text-[11.5px]"
          style={{
            backgroundColor: 'var(--hh-amber-bg)',
            color: 'var(--hh-amber)',
            border: '1px solid var(--hh-border)'
          }}
        >
          <span>{voiceError}</span>
          <button type="button" onClick={() => setVoiceError(null)} className="opacity-70 hover:opacity-100">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {!compact && config.layoutDensity === 'engineering' && (
        <div
          ref={telemetryBarRef}
          className="tabular-nums pointer-events-none relative mt-2 flex justify-center text-[11px]"
        >
          <div
            className="pointer-events-auto relative inline-flex h-[26px] items-center justify-center gap-1.5 rounded-full px-2.5"
            style={{ color: 'var(--hh-fg-subtle)' }}
          >
          <div className="hh-telemetry-pill pointer-events-none absolute inset-0 rounded-full" />
          {/* 1. Session Stats Button + Popover */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setOpenMetricPopover((v) => (v === 'stats' ? null : 'stats'))}
              className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 transition"
              style={{
                backgroundColor: openMetricPopover === 'stats' ? 'var(--hh-muted)' : 'transparent',
                color: openMetricPopover === 'stats' ? 'var(--hh-fg)' : 'var(--hh-fg-subtle)'
              }}
              onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--hh-muted)')}
              onMouseLeave={(e) => {
                if (openMetricPopover !== 'stats') e.currentTarget.style.backgroundColor = 'transparent';
              }}
            >
              <Gauge className="h-3 w-3 opacity-75" />
              <span>
                {telemetry.turns} 轮 {telemetry.steps} 步
                {telemetry.lastTps > 0 ? ` · ${telemetry.lastTps} tok/s` : ''}
              </span>
            </button>

            {openMetricPopover === 'stats' && (
              <div className="hh-popover-surface absolute bottom-full left-1/2 z-40 mb-2 w-[252px] -translate-x-1/2 rounded-2xl p-3.5 text-[12px]">
                <div
                  className="flex items-center justify-between pb-2.5"
                  style={{ borderBottom: '1px solid var(--hh-divider)' }}
                >
                  <span className="inline-flex items-center gap-1.5 font-semibold" style={{ color: 'var(--hh-fg)' }}>
                    <Gauge className="h-3.5 w-3.5 opacity-80" />
                    {t('comp.sessionStats')}
                  </span>
                  <span className="font-semibold" style={{ color: 'var(--hh-fg)' }}>
                    {telemetry.turns} · {telemetry.steps}
                  </span>
                </div>
                <div className="mt-2.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span style={{ color: 'var(--hh-fg-muted)' }}>{t('comp.modelTime')}</span>
                    <span style={{ color: 'var(--hh-fg)' }}>
                      {(telemetry.totalDurationMs / 1000).toFixed(1)} s
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span style={{ color: 'var(--hh-fg-muted)' }}>{t('comp.avgTtft')}</span>
                    <span style={{ color: 'var(--hh-fg)' }}>
                      {telemetry.avgTtftMs > 0
                        ? telemetry.avgTtftMs >= 1000
                          ? `${(telemetry.avgTtftMs / 1000).toFixed(1)} s`
                          : `${telemetry.avgTtftMs} ms`
                        : '—'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span style={{ color: 'var(--hh-fg-muted)' }}>{t('comp.outputSpeed')}</span>
                    <span style={{ color: 'var(--hh-fg)' }}>
                      {telemetry.lastTps > 0 ? `${telemetry.lastTps} tok/s` : '—'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span style={{ color: 'var(--hh-fg-muted)' }}>{t('comp.toolCalls')}</span>
                    <span style={{ color: 'var(--hh-fg)' }}>{telemetry.toolCallsCount}</span>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* 2. Token Usage & Cache Hit Button + Popover */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setOpenMetricPopover((v) => (v === 'tokens' ? null : 'tokens'))}
              className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 transition"
              style={{
                backgroundColor: openMetricPopover === 'tokens' ? 'var(--hh-muted)' : 'transparent',
                color: openMetricPopover === 'tokens' ? 'var(--hh-fg)' : 'var(--hh-fg-subtle)'
              }}
              onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--hh-muted)')}
              onMouseLeave={(e) => {
                if (openMetricPopover !== 'tokens') e.currentTarget.style.backgroundColor = 'transparent';
              }}
            >
              <Database className="h-3 w-3 opacity-75" />
              <span title={`${telemetry.cumulativeTokens.toLocaleString()} tok`}>
                {t('comp.cumulative')} {formatCompactTokens(telemetry.cumulativeTokens)} tok
                {telemetry.cacheHitPct > 0 ? ` · 缓存命中 ${telemetry.cacheHitPct}%` : ''}
              </span>
            </button>

            {openMetricPopover === 'tokens' && (
              <div className="hh-popover-surface absolute bottom-full left-1/2 z-40 mb-2 w-[252px] -translate-x-1/2 rounded-2xl p-3.5 text-[12px]">
                <div
                  className="flex items-center justify-between pb-2.5"
                  style={{ borderBottom: '1px solid var(--hh-divider)' }}
                >
                  <span className="inline-flex items-center gap-1.5 font-semibold" style={{ color: 'var(--hh-fg)' }}>
                    <Database className="h-3.5 w-3.5 opacity-80" />
                    {t('comp.tokenUsage')}
                  </span>
                  <span
                    className="tabular-nums font-semibold"
                    style={{ color: 'var(--hh-fg)' }}
                    title={`${telemetry.cumulativeTokens.toLocaleString()} tok`}
                  >
                    {formatCompactTokens(telemetry.cumulativeTokens)} tok
                  </span>
                </div>
                <div className="mt-2.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span style={{ color: 'var(--hh-fg-muted)' }}>{t('comp.cacheHit')}</span>
                    <span className="tabular-nums" style={{ color: telemetry.cacheHitPct > 0 ? 'var(--hh-green)' : 'var(--hh-fg)' }}>
                      {telemetry.cacheHitPct}%
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span style={{ color: 'var(--hh-fg-muted)' }}>{t('comp.uncachedIn')}</span>
                    <span
                      className="tabular-nums"
                      style={{ color: 'var(--hh-fg)' }}
                      title={`${telemetry.uncachedIn.toLocaleString()} tok`}
                    >
                      {formatCompactTokens(telemetry.uncachedIn)} tok
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span style={{ color: 'var(--hh-fg-muted)' }}>{t('comp.cacheRead')}</span>
                    <span
                      className="tabular-nums"
                      style={{ color: 'var(--hh-fg)' }}
                      title={`${telemetry.cachedIn.toLocaleString()} tok`}
                    >
                      {formatCompactTokens(telemetry.cachedIn)} tok
                    </span>
                  </div>
                  {telemetry.cacheWrite > 0 && (
                    <div className="flex items-center justify-between">
                      <span style={{ color: 'var(--hh-fg-muted)' }}>{t('comp.cacheWrite')}</span>
                      <span
                        className="tabular-nums"
                        style={{ color: 'var(--hh-fg)' }}
                        title={`${telemetry.cacheWrite.toLocaleString()} tok`}
                      >
                        {formatCompactTokens(telemetry.cacheWrite)} tok
                      </span>
                    </div>
                  )}
                  <div className="flex items-center justify-between">
                    <span style={{ color: 'var(--hh-fg-muted)' }}>{t('comp.output')}</span>
                    <span
                      className="tabular-nums"
                      style={{ color: 'var(--hh-fg)' }}
                      title={`${telemetry.totalOut.toLocaleString()} tok`}
                    >
                      {formatCompactTokens(telemetry.totalOut)} tok
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* 3. Context Window Breakdown Ring Button + Popover */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setOpenMetricPopover((v) => (v === 'context' ? null : 'context'))}
              className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 transition"
              style={{
                backgroundColor: openMetricPopover === 'context' ? 'var(--hh-muted)' : 'transparent',
                color: openMetricPopover === 'context' ? 'var(--hh-fg)' : 'var(--hh-fg-subtle)'
              }}
              onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--hh-muted)')}
              onMouseLeave={(e) => {
                if (openMetricPopover !== 'context') e.currentTarget.style.backgroundColor = 'transparent';
              }}
            >
              <svg width="14" height="14" viewBox="0 0 14 14" className="-rotate-90">
                <circle
                  cx="7"
                  cy="7"
                  r={ringRadius}
                  fill="none"
                  stroke="var(--hh-border-strong)"
                  strokeWidth="1.6"
                />
                <circle
                  cx="7"
                  cy="7"
                  r={ringRadius}
                  fill="none"
                  stroke="var(--hh-accent)"
                  strokeWidth="1.6"
                  strokeDasharray={ringCirc}
                  strokeDashoffset={ringOffset}
                  strokeLinecap="round"
                />
              </svg>
              <span>
                {usedPct == null ? '—' : `${usedPct}%`}
                {ctxWin && (pane.contextWindowOverride || activeModelMeta?.contextWindow)
                  ? ` / ${formatContextWindow(ctxWin)}`
                  : ''}
              </span>
            </button>

            {openMetricPopover === 'context' && (
              <div className="hh-popover-surface absolute bottom-full right-0 z-40 mb-2 w-[320px] rounded-2xl p-3.5 text-[12px]">
                {(() => {
                  const fmtK = (n: number) =>
                    n >= 1000 ? `~${(n / 1000).toFixed(1)}K` : `~${n}`;
                  const sessionOptions: Array<{ label: string; value: number | undefined }> = [
                    { label: '自动', value: undefined },
                    ...CONTEXT_WINDOW_PRESETS.map((tokens) => ({
                      label: formatContextWindow(tokens) ?? String(tokens),
                      value: tokens
                    }))
                  ];
                  const isCustomOverride =
                    !!pane.contextWindowOverride &&
                    !(CONTEXT_WINDOW_PRESETS as readonly number[]).includes(pane.contextWindowOverride);
                  const applyCustomCtx = () => {
                    const parsed = parseContextWindowInput(customCtxDraft);
                    if (!parsed) {
                      setCustomCtxErr(true);
                      return;
                    }
                    onUpdatePane({ contextWindowOverride: parsed });
                    setCustomCtxErr(false);
                    setCustomCtxOpen(false);
                  };
                  return (
                    <>
                      {ctxWin && totalEst != null ? (
                        <>
                          <div className="flex items-center justify-between">
                            <span className="font-semibold" style={{ color: 'var(--hh-fg)' }}>
                              {t('comp.contextUsed')} {usedPct}%
                            </span>
                            <span style={{ color: 'var(--hh-fg-muted)' }}>
                              {fmtK(totalEst)} / {formatContextWindow(ctxWin) ?? ctxWin}
                            </span>
                          </div>

                          {/* Segmented progress bar */}
                          <div
                            className="mt-2 flex h-1.5 w-full overflow-hidden rounded-full"
                            style={{ backgroundColor: 'var(--hh-well)' }}
                          >
                            {(contextSnap?.sections ?? []).map((sec) => {
                              const w = Math.max(0, Math.min(100, (sec.tokens / Math.max(1, ctxWin)) * 100));
                              if (w < 0.2) return null;
                              return (
                                <div
                                  key={sec.id}
                                  style={{ width: `${w}%`, backgroundColor: sec.color }}
                                  title={`${sec.label}: ${sec.tokens.toLocaleString()} tok`}
                                />
                              );
                            })}
                            {liveDelta > 0 && (
                              <div
                                style={{
                                  width: `${Math.max(0.4, Math.min(100, (liveDelta / Math.max(1, ctxWin)) * 100))}%`,
                                  backgroundColor: '#f59e0b'
                                }}
                                title={`工具结果与思考增量（服务端实测）: ${liveDelta.toLocaleString()} tok`}
                              />
                            )}
                          </div>

                          <div className="mt-3 space-y-2">
                            {(contextSnap?.sections ?? []).map((sec) => (
                              <div key={sec.id} className="flex items-center justify-between gap-2">
                                <span className="flex min-w-0 items-center gap-2 truncate" style={{ color: 'var(--hh-fg-secondary)' }}>
                                  <span
                                    className="h-2 w-2 shrink-0 rounded-[3px]"
                                    style={{ backgroundColor: sec.color }}
                                  />
                                  <span className="truncate">{sec.label}</span>
                                </span>
                                <span className="shrink-0" style={{ color: 'var(--hh-fg)' }}>
                                  {fmtK(sec.tokens)}
                                </span>
                              </div>
                            ))}
                            {liveDelta > 0 && (
                              <div className="flex items-center justify-between gap-2">
                                <span className="flex min-w-0 items-center gap-2 truncate" style={{ color: 'var(--hh-fg-secondary)' }}>
                                  <span
                                    className="h-2 w-2 shrink-0 rounded-[3px]"
                                    style={{ backgroundColor: '#f59e0b' }}
                                  />
                                  <span className="truncate">工具结果与思考增量 (实测)</span>
                                </span>
                                <span className="shrink-0" style={{ color: 'var(--hh-fg)' }}>
                                  {fmtK(liveDelta)}
                                </span>
                              </div>
                            )}
                          </div>
                        </>
                      ) : (
                        <div className="font-semibold" style={{ color: 'var(--hh-fg)' }}>
                          {t('comp.contextUsed')} —
                        </div>
                      )}

                      {/* Session context capacity selector */}
                      <div
                        className="mt-3 pt-2.5"
                        style={{ borderTop: '1px solid var(--hh-divider)' }}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11.5px] font-medium" style={{ color: 'var(--hh-fg-secondary)' }}>
                            当前会话容量
                          </span>
                          <div className="flex items-center gap-1.5">
                            <span
                              className="hh-code-font text-[10.5px]"
                              style={{
                                color: pane.contextWindowOverride ? 'var(--hh-accent)' : 'var(--hh-fg-muted)'
                              }}
                            >
                              {pane.contextWindowOverride
                                ? `已设为 ${formatContextWindow(pane.contextWindowOverride)}`
                                : ctxWin
                                  ? `自动 (${formatContextWindow(ctxWin)})`
                                  : '自动'}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setCustomCtxOpen((prev) => {
                                  const next = !prev;
                                  if (next) {
                                    setCustomCtxDraft(
                                      formatContextWindow(pane.contextWindowOverride ?? ctxWin ?? undefined) ?? ''
                                    );
                                    setCustomCtxErr(false);
                                  }
                                  return next;
                                });
                              }}
                              className="rounded-md px-1.5 py-0.5 text-[10.5px] font-medium transition"
                              style={{
                                backgroundColor:
                                  customCtxOpen || isCustomOverride
                                    ? 'var(--hh-accent-soft)'
                                    : 'var(--hh-well)',
                                color:
                                  customCtxOpen || isCustomOverride
                                    ? 'var(--hh-accent)'
                                    : 'var(--hh-fg-muted)',
                                border:
                                  customCtxOpen || isCustomOverride
                                    ? '1px solid var(--hh-accent)'
                                    : '1px solid var(--hh-border)'
                              }}
                            >
                              自定义
                            </button>
                          </div>
                        </div>
                        <div className="mt-1.5 flex flex-nowrap items-center gap-1">
                          {sessionOptions.map((opt) => {
                            const active =
                              opt.value === undefined
                                ? !pane.contextWindowOverride
                                : pane.contextWindowOverride === opt.value;
                            return (
                              <button
                                key={opt.label}
                                type="button"
                                onClick={() => {
                                  onUpdatePane({ contextWindowOverride: opt.value });
                                  setCustomCtxOpen(false);
                                  setCustomCtxErr(false);
                                }}
                                className="hh-code-font flex-1 whitespace-nowrap rounded-full px-1.5 py-0.5 text-center text-[10.5px] font-medium transition"
                                style={{
                                  backgroundColor: active ? 'var(--hh-accent-soft)' : 'var(--hh-well)',
                                  color: active ? 'var(--hh-accent)' : 'var(--hh-fg-secondary)',
                                  border: active
                                    ? '1px solid var(--hh-accent)'
                                    : '1px solid var(--hh-border)'
                                }}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                        {customCtxOpen && (
                          <div className="mt-2 flex items-center gap-1.5">
                            <input
                              type="text"
                              value={customCtxDraft}
                              onChange={(e) => {
                                setCustomCtxDraft(e.target.value);
                                if (customCtxErr) setCustomCtxErr(false);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  applyCustomCtx();
                                } else if (e.key === 'Escape') {
                                  e.preventDefault();
                                  setCustomCtxOpen(false);
                                  setCustomCtxErr(false);
                                }
                              }}
                              placeholder="如 258K、272k、2M"
                              autoFocus
                              className="hh-code-font min-w-0 flex-1 rounded-lg px-2 py-1 text-[11px] outline-none"
                              style={{
                                backgroundColor: 'var(--hh-card)',
                                color: 'var(--hh-fg)',
                                border: customCtxErr
                                  ? '1px solid var(--hh-danger)'
                                  : '1px solid var(--hh-border-strong)'
                              }}
                            />
                            <button
                              type="button"
                              onClick={applyCustomCtx}
                              className="shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-medium transition"
                              style={{
                                backgroundColor: 'var(--hh-accent)',
                                color: '#ffffff'
                              }}
                            >
                              应用
                            </button>
                          </div>
                        )}
                        <div className="mt-1.5 text-[10.5px]" style={{ color: 'var(--hh-fg-subtle)' }}>
                          仅当前会话生效 · 达到 80% 时自动压缩早期历史
                        </div>
                      </div>

                      {pane.messages.length >= 4 && !pane.running && (
                        <div
                          className="mt-3 pt-2.5"
                          style={{ borderTop: '1px solid var(--hh-divider)' }}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMetricPopover(null);
                              handleSubmit('/compact');
                            }}
                            className="hh-btn-secondary w-full justify-center py-1 text-[11.5px]"
                          >
                            <Layers className="h-3.5 w-3.5" />
                            {t('comp.compactEarly')}
                          </button>
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>
            )}
          </div>
          </div>
        </div>
      )}

      {/* Confirm dialog before enabling Unrestricted / YOLO mode */}
      {confirmUnrestricted && (
        <div
          className="pointer-events-auto fixed inset-0 z-[95] flex items-center justify-center p-4"
          style={{
            backgroundColor: 'rgba(15, 23, 42, 0.36)',
            backdropFilter: 'blur(6px)',
            WebkitBackdropFilter: 'blur(6px)'
          }}
          onClick={() => setConfirmUnrestricted(false)}
        >
          <div
            className="hh-popover-surface w-full max-w-[400px] rounded-[22px] p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
                style={{ backgroundColor: 'var(--hh-red-bg)', color: 'var(--hh-red)' }}
              >
                <ShieldAlert className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-[14.5px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
                  确认开启「无限制」权限？
                </h3>
                <p className="mt-1 text-[12.5px] leading-5" style={{ color: 'var(--hh-fg-muted)' }}>
                  开启后，智能体执行所有文件修改、终端命令及高危命令黑名单都将<strong>不再弹窗拦截</strong>。建议仅在可信环境或可控工作区下启用。
                </p>
              </div>
            </div>
            <div className="mt-4 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmUnrestricted(false)}
                className="hh-btn-secondary px-3.5 py-1.5 text-[12px]"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => {
                  onUpdatePane({ approvalMode: 'unrestricted' });
                  setConfirmUnrestricted(false);
                }}
                className="inline-flex items-center gap-1 rounded-full px-4 py-1.5 text-[12px] font-semibold text-white transition hover:opacity-90"
                style={{ backgroundColor: 'var(--hh-red)' }}
              >
                <ShieldAlert className="h-3.5 w-3.5" />
                确认开启无限制
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
