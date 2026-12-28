import { useEffect, useRef } from 'react';
import type { RightDrawerTab, TerminalChunk } from '../components/RightDrawer';
import { resolveEffectiveLocale } from '../i18n';
import type {
  AgentEvent,
  ArtifactItem,
  AutomationTask,
  BackgroundProcessInfo,
  ChatMessage,
  CollabBusMessage,
  ConversationRecord,
  FileSnapshotItem,
  GitStatusSnapshot,
  HarnessConfig,
  PaneState,
  PluginPanelDescriptor,
  QueuedPrompt,
  SpaceSnapshot,
  WorkspaceStoreData
} from '../types';
import { applyInstructions, takeQueuedPrompt } from '../utils/promptQueue';
import { playNotificationChime } from '../utils/sound';

export interface AgentEventHandlers {
  activeConvIdRef: React.MutableRefObject<string | null>;
  configRef: React.MutableRefObject<HarnessConfig | null>;
  storeRef: React.MutableRefObject<WorkspaceStoreData | null>;
  panesRef: React.MutableRefObject<PaneState[]>;
  draftProjectIdRef: React.MutableRefObject<string | null>;
  sharedBoardRef: React.MutableRefObject<string>;
  livePanesByConvRef: React.MutableRefObject<Map<string, PaneState[]>>;
  termChunkIdRef: React.MutableRefObject<number>;
  updateConvPanes: (
    conversationId: string | null | undefined,
    updater: (prev: PaneState[]) => PaneState[],
    opts?: { persist?: boolean }
  ) => PaneState[];
  persistCurrentConversation: (nextPanes: PaneState[], boardOverride?: string) => Promise<void>;
  persistConversationById: (
    convId: string,
    nextPanes: PaneState[],
    opts?: { boardOverride?: string; keepActive?: boolean; mute?: boolean }
  ) => Promise<void>;
  sendQueued: (
    cid: string,
    pane: PaneState,
    next: PaneState,
    item: QueuedPrompt
  ) => void;
  loadConversationIntoView: (conv: ConversationRecord, cfg: HarnessConfig) => Promise<void>;
  refreshWorkspaceMeta: () => Promise<void>;
  showToast: (msg: string) => void;
  setStore: React.Dispatch<React.SetStateAction<WorkspaceStoreData | null>>;
  setConfig: React.Dispatch<React.SetStateAction<HarnessConfig | null>>;
  setDraftProjectId: React.Dispatch<React.SetStateAction<string | null>>;
  setTerminalLogs: React.Dispatch<React.SetStateAction<TerminalChunk[]>>;
  setTerminalStatus: React.Dispatch<
    React.SetStateAction<{ running: boolean; cwd: string; mode?: 'pty' | 'pipe' }>
  >;
  setBackgroundProcesses: React.Dispatch<React.SetStateAction<BackgroundProcessInfo[]>>;
  setPluginPanels: React.Dispatch<React.SetStateAction<PluginPanelDescriptor[]>>;
  setActivePluginPanelId: React.Dispatch<React.SetStateAction<string | null>>;
  setAutomations: React.Dispatch<React.SetStateAction<AutomationTask[]>>;
  setBrowserUrl: React.Dispatch<React.SetStateAction<string>>;
  onIdeSendToChat?: (text: string) => void;
  onSpaceUpdated?: (spaceId: string, snapshot: SpaceSnapshot) => void;
  setRightTab: React.Dispatch<React.SetStateAction<RightDrawerTab>>;
  setRightDrawerOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setArtifacts: React.Dispatch<React.SetStateAction<ArtifactItem[]>>;
  setBusMessages: React.Dispatch<React.SetStateAction<CollabBusMessage[]>>;
  setSharedBoard: React.Dispatch<React.SetStateAction<string>>;
  setSnapshots: React.Dispatch<React.SetStateAction<FileSnapshotItem[]>>;
  setGitStatus: React.Dispatch<React.SetStateAction<GitStatusSnapshot>>;
}

/**
 * Subscribes once to `window.halfHarness.onAgentEvent`, deduplicating sequenced run events
 * and dispatching streaming chunks, tool updates, approvals, notifications, and workspace events.
 */
export function useAgentEvents(handlers: AgentEventHandlers): void {
  const ref = useRef(handlers);
  ref.current = handlers;

  useEffect(() => {
    const streams = new Map<string, { run: string; sequence: number }>();
    const pendingDeltas = new Map<
      string,
      {
        conversationId: string | null | undefined;
        paneId: string;
        messageId: string;
        text: string;
        reasoning: string;
      }
    >();
    let flushTimer: number | null = null;

    const flushDeltas = () => {
      if (flushTimer !== null) {
        window.clearTimeout(flushTimer);
        flushTimer = null;
      }
      if (pendingDeltas.size === 0) return;
      const byConv = new Map<
        string | null | undefined,
        Array<{ paneId: string; messageId: string; text: string; reasoning: string }>
      >();
      for (const item of pendingDeltas.values()) {
        const list = byConv.get(item.conversationId) ?? [];
        list.push(item);
        byConv.set(item.conversationId, list);
      }
      pendingDeltas.clear();
      const h = ref.current;
      for (const [cid, items] of byConv.entries()) {
        h.updateConvPanes(cid, (prev) =>
          prev.map((p) => {
            const paneItems = items.filter((it) => it.paneId === p.id);
            if (paneItems.length === 0) return p;
            return {
              ...p,
              messages: p.messages.map((m) => {
                const hit = paneItems.find((it) => it.messageId === m.id);
                if (!hit) return m;
                return {
                  ...m,
                  content: hit.text ? m.content + hit.text : m.content,
                  reasoning: hit.reasoning ? (m.reasoning ?? '') + hit.reasoning : m.reasoning
                };
              })
            };
          })
        );
      }
    };

    const queueDelta = (
      conversationId: string | null | undefined,
      paneId: string,
      messageId: string,
      kind: 'text' | 'reasoning',
      delta: string
    ) => {
      const key = `${conversationId ?? ''}::${paneId}::${messageId}`;
      const existing = pendingDeltas.get(key) ?? {
        conversationId,
        paneId,
        messageId,
        text: '',
        reasoning: ''
      };
      if (kind === 'text') existing.text += delta;
      else existing.reasoning += delta;
      pendingDeltas.set(key, existing);
      if (flushTimer === null) {
        flushTimer = window.setTimeout(flushDeltas, 50);
      }
    };

    const off = window.halfHarness.onAgentEvent((ev: AgentEvent) => {
      const h = ref.current;

      if (ev.stamp && 'paneId' in ev) {
        const key = JSON.stringify([ev.conversationId, ev.paneId]);
        const current = streams.get(key);
        const { runId, sequence } = ev.stamp;
        if (
          current &&
          ((current.run !== runId && ev.type !== 'run_start') ||
            (current.run === runId && current.sequence >= sequence))
        ) {
          return;
        }
        streams.set(key, { run: runId, sequence: ev.type === 'run_end' ? Infinity : sequence });
        if (streams.size > 1000) streams.delete(streams.keys().next().value!);
      }

      if (ev.type === 'reasoning_delta') {
        queueDelta(ev.conversationId, ev.paneId, ev.messageId, 'reasoning', ev.delta);
        return;
      }
      if (ev.type === 'text_delta') {
        queueDelta(ev.conversationId, ev.paneId, ev.messageId, 'text', ev.delta);
        return;
      }
      // Flush any buffered streaming deltas before applying structural state transitions
      if (pendingDeltas.size > 0) flushDeltas();

      switch (ev.type) {
        case 'memory_proposed':
          if (ev.conversationId === h.activeConvIdRef.current) {
            h.showToast(
              {
                'zh-CN': '收到笔记建议，请在「上下文 → 项目上下文」中审阅',
                'zh-TW': '收到筆記建議，請在「上下文 → 專案上下文」中審閱',
                'en-US': 'Review the new note suggestion in Context → Project context.',
                'ja-JP': 'コンテキストのプロジェクト情報でノートの提案を確認してください。'
              }[resolveEffectiveLocale(h.configRef.current?.language)]
            );
          }
          break;

        case 'questions':
          h.updateConvPanes(ev.conversationId, prev => prev.map(p =>
            p.id === ev.paneId && p.activeRunId === ev.stamp?.runId ? { ...p,
              questions: ev.questions.map(s => p.questions?.find(q => q.id === s.id) ?? s)
            } : p));
          break;

        case 'instructions_applied':
          h.updateConvPanes(ev.conversationId,
            prev => prev.map(p => applyInstructions(p, ev)), { persist: true });
          break;

        case 'run_start':
          h.updateConvPanes(ev.conversationId, (prev) =>
            prev.map((p) =>
              p.id === ev.paneId
                ? {
                    ...p,
                    running: true,
                    activeRunId: ev.runId,
                    predictionFor: undefined,
                    dispatching: undefined,
                    hasPausedInbox: false,
                    messages: [
                      ...p.messages,
                      {
                        id: ev.messageId,
                        role: 'assistant',
                        content: '',
                        toolCalls: [],
                        createdAt: Date.now(),
                        endpointId: ev.endpointId,
                        protocol: ev.protocol,
                        model: ev.model,
                        reasoningEffort: ev.reasoningEffort
                      }
                    ]
                  }
                : p
            )
          );
          break;

        case 'focus':
          h.updateConvPanes(ev.conversationId, (prev) =>
            prev.map((p) => (p.id === ev.paneId ? { ...p, focus: ev.focus } : p))
          );
          break;

        case 'compacted':
          if (ev.inLoop && ev.messageId) {
            h.updateConvPanes(
              ev.conversationId,
              (prev) =>
                prev.map((p) =>
                  p.id === ev.paneId
                    ? {
                        ...p,
                        messages: p.messages.map((m) =>
                          m.id === ev.messageId
                            ? {
                                ...m,
                                compactionEvents: [
                                  ...(m.compactionEvents ?? []),
                                  {
                                    id: `compact-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                                    afterStepIndex: ev.stepIndex ?? (m.traceSteps?.length ?? 0),
                                    stage: ev.stage ?? 'summary',
                                    beforeTokens: ev.estimatedBefore,
                                    afterTokens: ev.estimatedAfter,
                                    compactedCount: ev.compactedCount,
                                    timestamp: Date.now()
                                  }
                                ]
                              }
                            : m
                        )
                      }
                    : p
                ),
              { persist: true }
            );
            break;
          }
          h.updateConvPanes(
            ev.conversationId,
            (prev) =>
              prev.map((p) => {
                if (p.id !== ev.paneId) return p;
                const keepTail = Math.min(4, Math.max(1, p.messages.length - ev.compactedCount));
                const tail = p.messages.slice(-keepTail);
                const summaryMsg: ChatMessage = {
                  id: `compact-${Date.now()}`,
                  role: 'assistant',
                  content: ev.summaryText,
                  isCompactionSummary: true,
                  createdAt: Date.now()
                };
                return { ...p, messages: [summaryMsg, ...tail] };
              }),
            { persist: true }
          );
          h.showToast(
            `已压缩 ${ev.compactedCount} 条早期消息（约 ${ev.estimatedBefore.toLocaleString()} → ${ev.estimatedAfter.toLocaleString()} tok）`
          );
          break;

        case 'terminal_data':
          h.setTerminalLogs((prev) => {
            const next = [
              ...prev,
              { id: h.termChunkIdRef.current++, text: ev.data, stream: ev.stream }
            ];
            return next.length > 600 ? next.slice(-600) : next;
          });
          break;

        case 'terminal_status':
          h.setTerminalStatus({ running: ev.running, cwd: ev.cwd, mode: ev.mode });
          break;

        case 'processes_updated':
          h.setBackgroundProcesses(ev.processes);
          break;

        case 'plugins_updated':
          h.setPluginPanels(ev.panels);
          if (ev.panels.length > 0) {
            h.setActivePluginPanelId((cur) =>
              cur && ev.panels.some((p) => p.id === cur) ? cur : ev.panels[ev.panels.length - 1].id
            );
          }
          break;

        case 'plan_updated':
          h.updateConvPanes(ev.conversationId, (prev) =>
            prev.map((p) =>
              p.id === ev.paneId ? { ...p, plan: { title: ev.title, steps: ev.steps } } : p
            )
          );
          break;

        case 'automations_updated':
          h.setAutomations(ev.tasks);
          break;

        case 'automation_triggered':
          h.setStore(ev.store);
          h.storeRef.current = ev.store;
          h.showToast('自动化任务已结束，请查看结果对话。');
          break;

        case 'project_auto_bound':
          h.setStore(ev.store);
          h.storeRef.current = ev.store;
          h.setConfig((prev) => (prev ? { ...prev, workspaceDir: ev.workspaceDir } : prev));
          h.setDraftProjectId(ev.project.id);
          h.draftProjectIdRef.current = ev.project.id;
          void h.refreshWorkspaceMeta();
          h.showToast(`已自动在默认目录新建项目「${ev.project.name}」并关联当前对话`);
          break;

        case 'focus_conversation': {
          const targetConv = h.storeRef.current?.conversations.find(
            (c) => c.id === ev.conversationId
          );
          if (targetConv && h.configRef.current) {
            void h.loadConversationIntoView(targetConv, h.configRef.current);
          }
          break;
        }

        case 'browser_open_url':
          h.setBrowserUrl(ev.url);
          h.setRightTab('browser');
          h.setRightDrawerOpen(true);
          break;

        case 'ide_send_to_chat':
          h.onIdeSendToChat?.(ev.text);
          break;

        case 'step_start':
          h.updateConvPanes(ev.conversationId, (prev) =>
            prev.map((p) =>
              p.id === ev.paneId
                ? {
                    ...p,
                    messages: p.messages.map((m) => {
                      if (m.id !== ev.messageId) return m;
                      const steps = [...(m.traceSteps ?? [])];
                      const exists = steps.findIndex((s) => s.stepIndex === ev.stepIndex);
                      const draftStep = {
                        stepIndex: ev.stepIndex,
                        startedAt: ev.startedAt,
                        toolCallIds: [] as string[]
                      };
                      if (exists >= 0) steps[exists] = { ...steps[exists], ...draftStep };
                      else steps.push(draftStep);
                      return {
                        ...m,
                        traceSteps: steps
                      };
                    })
                  }
                : p
            )
          );
          break;

        case 'step_end':
          h.updateConvPanes(ev.conversationId, (prev) =>
            prev.map((p) =>
              p.id === ev.paneId
                ? {
                    ...p,
                    messages: p.messages.map((m) => {
                      if (m.id !== ev.messageId) return m;
                      const steps = [...(m.traceSteps ?? [])];
                      const idx = steps.findIndex((s) => s.stepIndex === ev.step.stepIndex);
                      if (idx >= 0) steps[idx] = ev.step;
                      else steps.push(ev.step);
                      // If this step has tool calls, its narration now lives inside traceSteps[idx].content
                      const archivedToTimeline =
                        ev.step.toolCallIds.length > 0 && Boolean(ev.step.content?.trim());
                      return {
                        ...m,
                        content: archivedToTimeline ? '' : m.content,
                        traceSteps: steps
                      };
                    })
                  }
                : p
            )
          );
          break;

        case 'tool_start':
          h.updateConvPanes(ev.conversationId, (prev) =>
            prev.map((p) =>
              p.id === ev.paneId
                ? {
                    ...p,
                    messages: p.messages.map((m) => {
                      if (m.id !== ev.messageId) return m;
                      const steps = [...(m.traceSteps ?? [])];
                      let nextContent = m.content;
                      if (steps.length > 0) {
                        const lastIdx = steps.length - 1;
                        const last = steps[lastIdx];
                        const nextIds = last.toolCallIds.includes(ev.toolCall.id)
                          ? last.toolCallIds
                          : [...last.toolCallIds, ev.toolCall.id];
                        const existingText = last.content?.trim() ?? '';
                        const pendingText = nextContent.trim();
                        const movedNarration = pendingText
                          ? !existingText || existingText === pendingText
                            ? pendingText
                            : `${existingText}\n\n${pendingText}`
                          : last.content;
                        steps[lastIdx] = {
                          ...last,
                          toolCallIds: nextIds,
                          content: movedNarration
                        };
                        if (nextContent.trim()) {
                          nextContent = '';
                        }
                      }
                      return {
                        ...m,
                        content: nextContent,
                        traceSteps: steps,
                        toolCalls: [...(m.toolCalls ?? []), ev.toolCall]
                      };
                    })
                  }
                : p
            )
          );
          break;

        case 'tool_update':
          h.updateConvPanes(ev.conversationId, (prev) =>
            prev.map((p) =>
              p.id === ev.paneId
                ? {
                    ...p,
                    messages: p.messages.map((m) =>
                      m.id === ev.messageId
                        ? {
                            ...m,
                            toolCalls: (m.toolCalls ?? []).map((t) =>
                              t.id === ev.toolCall.id ? ev.toolCall : t
                            )
                          }
                        : m
                    )
                  }
                : p
            )
          );
          break;

        case 'approval_request': {
          const targetCid = ev.conversationId ?? h.activeConvIdRef.current;
          h.updateConvPanes(targetCid, (prev) =>
            prev.map((p) => (p.id === ev.paneId ? { ...p, pendingApproval: ev.request } : p))
          );
          if (h.configRef.current?.notifications.soundEnabled) {
            playNotificationChime(h.configRef.current.notifications.volume, 'alert');
          }
          const st = h.storeRef.current;
          const curConv = st?.conversations.find((c) => c.id === targetCid);
          const curProj = st?.projects.find(
            (p) => p.id === (curConv?.projectId ?? h.draftProjectIdRef.current)
          );
          const scopeName = curProj?.name || curConv?.title || '当前会话';
          const req = ev.request;
          const actionLabel =
            req.toolName === 'run_command'
              ? '运行终端命令'
              : req.toolName === 'edit_file'
                ? '修改文件'
                : req.toolName === 'write_file'
                  ? '写入文件'
                  : req.toolName === 'delete_file'
                    ? '删除文件'
                    : req.toolName.startsWith('mcp_')
                      ? '调用 MCP 工具'
                      : `执行工具 (${req.toolName})`;
          let humanBody = `「${scopeName}」请求${actionLabel}，点击返回查看详情。`;
          if (req.toolName === 'run_command') {
            if (req.matchedDenyRule) {
              humanBody = `「${scopeName}」请求执行终端命令（触发安全规则：${req.matchedDenyRule.trim()}），点击返回查看详情并审批。`;
            } else {
              const rawCmd = String(req.args?.command ?? '').trim();
              const shortCmd = rawCmd.split(/[\r\n;]+/)[0].slice(0, 36);
              humanBody = `「${scopeName}」请求执行命令${shortCmd ? `（${shortCmd}${rawCmd.length > 36 ? '…' : ''}）` : ''}，点击返回审批。`;
            }
          } else if (req.filePath) {
            const base = req.filePath.split(/[\\/]/).pop() || req.filePath;
            humanBody = `「${scopeName}」请求改动 ${base}，点击查看差异并决定是否允许。`;
          }
          if (targetCid && targetCid !== h.activeConvIdRef.current) {
            h.showToast(`后台会话「${curConv?.title || scopeName}」等待执行审批`);
          }
          void window.halfHarness.showNotification({
            title: `等待审批 · ${actionLabel}`,
            body: humanBody,
            conversationId: targetCid
          });
          break;
        }

        case 'approval_resolved':
          h.updateConvPanes(ev.conversationId, (prev) =>
            prev.map((p) =>
              p.id === ev.paneId && p.pendingApproval?.requestId === ev.requestId
                ? { ...p, pendingApproval: null }
                : p
            )
          );
          break;

        case 'artifact':
          if (ev.conversationId && ev.conversationId !== h.activeConvIdRef.current) break;
          h.setArtifacts((prev) => [
            ...prev,
            {
              id: `art-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              paneId: ev.paneId,
              title: ev.title,
              kind: ev.kind,
              content: ev.content,
              filePath: ev.filePath,
              createdAt: Date.now()
            }
          ]);
          break;

        case 'bus_message':
          if (ev.conversationId && ev.conversationId !== h.activeConvIdRef.current) break;
          h.setBusMessages((prev) => [...prev, ev.message]);
          break;

        case 'board_updated':
          if ((ev.conversationId ?? null) === h.activeConvIdRef.current) {
            h.sharedBoardRef.current = ev.content;
            h.setSharedBoard(ev.content);
            void h.persistCurrentConversation(h.panesRef.current, ev.content);
          } else if (ev.conversationId) {
            const background = h.livePanesByConvRef.current.get(ev.conversationId);
            if (background) {
              void h.persistConversationById(ev.conversationId, background, {
                boardOverride: ev.content,
                keepActive: true
              });
            }
          }
          break;

        case 'space_updated':
          h.onSpaceUpdated?.(ev.spaceId, ev.snapshot);
          break;

        case 'snapshots_updated':
          h.setSnapshots(ev.snapshots);
          break;

        case 'pane_incoming':
          h.updateConvPanes(
            ev.conversationId,
            (prev) =>
              prev.map((p) =>
                p.id === ev.paneId
                  ? {
                      ...p,
                      messages: [...p.messages, ev.message],
                      hasPausedInbox: !ev.autoRun
                    }
                  : p
              ),
            { persist: true }
          );
          break;

        case 'run_end': {
          const targetCid = ev.conversationId ?? h.activeConvIdRef.current;
          const isBackground = Boolean(targetCid && targetCid !== h.activeConvIdRef.current);
          let missedAppend = false;
          const finished = h.updateConvPanes(
            targetCid,
            (prev) =>
              prev.map((p) => {
                if (p.id !== ev.paneId) return p;
                // An instruction racing the end of a run must never be replayed as a new request.
                missedAppend = p.queuedPrompts[0]?.appendRun === ev.runId;
                return {
                  ...p,
                  running: !!p.dispatching,
                  queuedPrompts: p.queuedPrompts.map(q =>
                    q.appendRun === ev.runId ? { ...q, appendRun: undefined } : q),
                  activeRunId: undefined,
                  predictionFor: !isBackground && !ev.error && !ev.aborted && !ev.stamp?.taskId &&
                    !p.queuedPrompts.length && h.configRef.current?.assistantModels?.predictionEnabled
                    ? ev.messageId : undefined,
                  questions: undefined,
                  focus: null,
                  pendingApproval: null,
                  messages: p.messages.map((m) => {
                    if (m.id !== ev.messageId) return m;
                    let resolvedContent = m.content;
                    if (!resolvedContent.trim() && m.traceSteps && m.traceSteps.length > 0) {
                      const lastTextStep = [...m.traceSteps]
                        .reverse()
                        .find((s) => s.content && s.content.trim());
                      if (lastTextStep?.content) resolvedContent = lastTextStep.content;
                    }
                    return {
                      ...m,
                      content: resolvedContent,
                      usage: ev.usage ?? m.usage,
                      reasoningDurationMs: ev.reasoningDurationMs ?? m.reasoningDurationMs,
                      changedFiles:
                        ev.changedFiles && ev.changedFiles.length > 0
                          ? ev.changedFiles
                          : m.changedFiles,
                      pausedAtStepLimit: ev.pausedAtStepLimit ?? m.pausedAtStepLimit,
                      error: ev.error ?? m.error
                    };
                  })
                };
              }),
            { persist: true }
          );

          const pane = finished.find((p) => p.id === ev.paneId);
          const next = pane && targetCid && !missedAppend ? takeQueuedPrompt(pane, ev) : pane;
          if (targetCid && pane && next && next !== pane) {
            h.sendQueued(targetCid, pane, next, pane.queuedPrompts[0]);
          } else if (!ev.aborted) {
            if (h.configRef.current?.notifications.soundEnabled) {
              playNotificationChime(
                h.configRef.current.notifications.volume,
                ev.error ? 'alert' : 'done'
              );
            }
            const targetTitle =
              h.storeRef.current?.conversations.find((c) => c.id === targetCid)?.title || '当前会话';
            const secs = ev.usage ? Math.max(1, Math.round(ev.usage.durationMs / 1000)) : null;
            if (isBackground) {
              h.showToast(
                ev.error
                  ? `后台会话「${targetTitle}」执行出错`
                  : `后台会话「${targetTitle}」已完成`
              );
            }
            void window.halfHarness.showNotification({
              title: ev.error ? '执行遇到问题' : '任务已完成',
              body: ev.error
                ? `「${targetTitle}」执行中断，点击返回查看错误信息。`
                : `「${targetTitle}」已回复完毕${ev.usage ? `（${ev.usage.steps} 步 · ${secs}s）` : ''}。`,
              conversationId: targetCid
            });
          }
          if (ev.changedFiles && ev.changedFiles.length > 0) {
            void window.halfHarness.getGitStatus().then(h.setGitStatus).catch(() => undefined);
          }

          // Background AI auto-title generation after the first completed turn
          if (
            targetCid &&
            pane &&
            !ev.error &&
            !ev.aborted &&
            h.configRef.current?.assistantModels?.titleEnabled !== false
          ) {
            const userMsgs = pane.messages.filter(
              (m) => m.role === 'user' && !m.isCompactionSummary && m.content.trim().length > 0
            );
            const finishedMsg = pane.messages.find((m) => m.id === ev.messageId);
            const conv = h.storeRef.current?.conversations.find((c) => c.id === targetCid);
            if (userMsgs.length === 1 && finishedMsg?.content.trim() && conv) {
              const autoDerived = userMsgs[0].content.trim().replace(/\s+/g, ' ').slice(0, 36);
              if (conv.title === '新对话' || conv.title === autoDerived) {
                void window.halfHarness
                  .generateConversationTitle({
                    conversationId: targetCid,
                    paneId: pane.id,
                    userText: userMsgs[0].content,
                    assistantText: finishedMsg.content
                  })
                  .then((res) => {
                    if (res.store) {
                      h.setStore(res.store);
                      h.storeRef.current = res.store;
                    }
                  })
                  .catch(() => undefined);
              }
            }
          }
          break;
        }
      }
    });

    return () => {
      if (flushTimer !== null) window.clearTimeout(flushTimer);
      pendingDeltas.clear();
      off();
    };
  }, []);
}
