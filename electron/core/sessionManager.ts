import crypto from 'node:crypto';
import { AgentRunner, summarizeHistoryForCompaction } from './agent';
import type { ModelCatalog } from './catalog';
import type { McpManager } from './mcp';
import type { SnapshotStore } from './snapshots';
import type {
  AgentEvent,
  ApprovalDecision,
  ApprovalMode,
  ChatMessage,
  CollabBusMessage,
  HarnessConfig,
  LlmMessage,
  PaneDescriptor,
  UsageRecord
} from './types';

interface ManagedPane {
  descriptor: PaneDescriptor;
  conversationId: string | null;
  runner: AgentRunner;
  history: LlmMessage[];
  lastAssistantText: string;
}

export class SessionManager {
  private panes = new Map<string, ManagedPane>();
  private sharedBoardsByConv = new Map<string, string>();
  private sharedBoard = '';
  private busLog: CollabBusMessage[] = [];

  constructor(
    private getConfig: () => HarnessConfig,
    private mcpManager: McpManager,
    private snapshotStore: SnapshotStore,
    private emit: (event: AgentEvent) => void,
    private getCatalog?: () => ModelCatalog | undefined,
    private onUsageRecord?: (record: UsageRecord) => void,
    private getConversationContextMeta?: (conversationId?: string | null) => {
      projectId: string | null;
      projectName: string;
      workspaceDir: string;
      conversationId: string | null;
      approvalModeOverride?: 'inherit' | ApprovalMode;
      extraDirectories?: string[];
    },
    private onAutoBindProjectForWrite?: (conversationId: string | null) => {
      workspaceDir: string;
    } | null
  ) {}

  syncPaneDescriptor(descriptor: PaneDescriptor, conversationId?: string | null): void {
    const existing = this.panes.get(descriptor.id);
    if (existing) {
      existing.descriptor = { ...descriptor, running: existing.runner.isRunning };
      // A draft acquires a conversation ID on its first send. Collaboration
      // callbacks capture this ID when the runner is constructed.
      if (conversationId !== undefined && existing.conversationId !== conversationId) {
        existing.runner.abort();
        existing.runner = this.createRunner(conversationId);
        existing.conversationId = conversationId;
        existing.descriptor.running = false;
      }
      return;
    }
    const convId = conversationId ?? null;
    const runner = this.createRunner(convId);
    this.panes.set(descriptor.id, {
      descriptor: { ...descriptor, running: false },
      conversationId: convId,
      runner,
      history: [],
      lastAssistantText: ''
    });
  }

  removePane(paneId: string): void {
    const pane = this.panes.get(paneId);
    if (!pane) return;
    pane.runner.abort();
    this.panes.delete(paneId);
  }

  listPanes(conversationId?: string | null): PaneDescriptor[] {
    return Array.from(this.panes.values())
      .filter((p) => (conversationId === undefined ? true : p.conversationId === conversationId))
      .map((p) => ({
        ...p.descriptor,
        running: p.runner.isRunning
      }));
  }

  getSharedBoard(conversationId?: string | null): string {
    return conversationId ? this.sharedBoardsByConv.get(conversationId) ?? '' : this.sharedBoard;
  }

  setSharedBoard(content: string, conversationId?: string | null): void {
    if (conversationId) this.sharedBoardsByConv.set(conversationId, content);
    else this.sharedBoard = content;
    this.emit({ type: 'board_updated', conversationId: conversationId ?? undefined, content });
  }

  async runPane(
    paneId: string,
    descriptor: PaneDescriptor,
    history: LlmMessage[],
    relayDepth = 0,
    userMessageId?: string,
    conversationId?: string | null
  ): Promise<void> {
    this.syncPaneDescriptor(descriptor, conversationId);
    const pane = this.panes.get(paneId)!;
    pane.history = [...history];
    const effectiveConvId = conversationId ?? pane.conversationId;
    const meta = this.getConversationContextMeta?.(effectiveConvId);
    const effectiveApprovalMode: ApprovalMode =
      meta?.approvalModeOverride && meta.approvalModeOverride !== 'inherit'
        ? meta.approvalModeOverride
        : pane.descriptor.approvalMode;
    const text = await pane.runner.run(
      {
        paneId: pane.descriptor.id,
        handle: pane.descriptor.handle,
        endpointId: pane.descriptor.endpointId,
        protocol: pane.descriptor.protocol,
        model: pane.descriptor.model,
        reasoningEffort: pane.descriptor.reasoningEffort,
        approvalMode: effectiveApprovalMode,
        executionMode: pane.descriptor.executionMode ?? 'execute',
        promptProfileId: pane.descriptor.promptProfileId,
        role: pane.descriptor.role,
        relayDepth,
        userMessageId,
        projectId: meta?.projectId ?? null,
        projectName: meta?.projectName,
        workspaceDir: meta?.workspaceDir,
        extraDirectories: meta?.extraDirectories,
        conversationId: meta?.conversationId ?? effectiveConvId ?? null
      },
      history
    );
    if (text) {
      pane.lastAssistantText = text;
      pane.history = [...pane.history, { role: 'assistant', content: text }];
    }
  }

  abortPane(paneId: string): void {
    this.panes.get(paneId)?.runner.abort();
  }

  clearPaneHistory(paneId: string): void {
    const pane = this.panes.get(paneId);
    if (!pane) return;
    pane.runner.abort();
    pane.runner.resetSessionApprovals();
    pane.history = [];
    pane.lastAssistantText = '';
  }

  async compactPane(
    paneId: string,
    descriptor: PaneDescriptor,
    history: LlmMessage[]
  ): Promise<{ ok: boolean; summaryText?: string; compactedCount?: number; error?: string }> {
    if (history.length < 3) {
      return { ok: false, error: '当前对话消息较少，无需压缩。' };
    }
    const cfg = this.getConfig();
    const endpoint =
      cfg.endpoints.find((e) => e.id === descriptor.endpointId && e.enabled) ??
      cfg.endpoints.find((e) => e.id === cfg.defaultEndpointId && e.enabled) ??
      cfg.endpoints.find((e) => e.enabled && e.apiKey.trim());
    if (!endpoint) {
      return { ok: false, error: '尚未配置可用 API，无法调用模型压缩上下文。' };
    }
    const model =
      descriptor.model || endpoint.models.find((m) => m.enabled)?.id || cfg.defaultModel;
    if (!model) {
      return { ok: false, error: '未选择可用模型。' };
    }

    const estBefore = Math.round(
      history.reduce((s, m) => s + (m.content?.length ?? 0), 0) / 3.2
    );
    const keepTail = Math.min(2, history.length - 1);
    const toSummarize = history.slice(0, history.length - keepTail);
    const summaryText = await summarizeHistoryForCompaction({
      endpoint,
      model,
      messages: toSummarize,
      signal: AbortSignal.timeout(45_000)
    });
    const estAfter = Math.round(summaryText.length / 3.2);
    this.emit({
      type: 'compacted',
      paneId,
      summaryText,
      compactedCount: toSummarize.length,
      estimatedBefore: estBefore,
      estimatedAfter: estAfter
    });
    return { ok: true, summaryText, compactedCount: toSummarize.length };
  }

  resolveApproval(paneId: string, requestId: string, decision: ApprovalDecision): void {
    this.panes.get(paneId)?.runner.resolveApproval(paneId, requestId, decision);
  }

  async humanForward(opts: {
    fromHandle: string;
    targetPaneId: string;
    content: string;
    autoRun: boolean;
  }): Promise<void> {
    const target = this.panes.get(opts.targetPaneId);
    if (!target) throw new Error('Target pane not found.');

    const busMsg: CollabBusMessage = {
      id: `bus-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      fromHandle: opts.fromHandle,
      toHandle: target.descriptor.handle,
      content: opts.content,
      relayDepth: 0,
      autoTriggered: opts.autoRun,
      createdAt: Date.now()
    };
    this.busLog.push(busMsg);
    this.emit({ type: 'bus_message', message: busMsg });

    const formatted = `[Forwarded from @${opts.fromHandle}]\n${opts.content}`;
    const chatMsg: ChatMessage = {
      id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      role: 'user',
      content: formatted,
      createdAt: Date.now(),
      fromPaneHandle: opts.fromHandle,
      relayDepth: 0
    };

    this.emit({
      type: 'pane_incoming',
      conversationId: target.conversationId,
      paneId: target.descriptor.id,
      message: chatMsg,
      autoRun: opts.autoRun
    });

    if (opts.autoRun) {
      const nextHistory: LlmMessage[] = [...target.history, { role: 'user', content: formatted }];
      void this.runPane(
        target.descriptor.id,
        target.descriptor,
        nextHistory,
        0,
        chatMsg.id,
        target.conversationId
      );
    }
  }

  private createRunner(forConversationId: string | null): AgentRunner {
    return new AgentRunner(
      this.getConfig,
      this.mcpManager,
      this.snapshotStore,
      {
        listPanes: () => this.listPanes(forConversationId),
        getSharedBoard: () => this.getSharedBoard(forConversationId),
        updateSharedBoard: (content, mode) => {
          const cur = this.getSharedBoard(forConversationId);
          const next =
            mode === 'append' && cur.trim()
              ? `${cur.trimEnd()}\n\n${content}`
              : content;
          this.setSharedBoard(next, forConversationId);
          return `Shared Board updated (${next.length} chars).`;
        },
        sendToPane: async ({ fromHandle, targetHandle, message, relayDepth, autoTrigger }) => {
          const target = this.findPaneByHandle(targetHandle, forConversationId);
          if (!target) {
            const handles = this.listPanes(forConversationId)
              .map((p) => `@${p.handle}`)
              .join(', ');
            throw new Error(`Pane @${targetHandle} not found. Active panes: ${handles}`);
          }

          const cfg = this.getConfig();
          const nextDepth = relayDepth + 1;
          const allowedAuto =
            autoTrigger && cfg.ensemble.busEnabled && nextDepth <= cfg.ensemble.maxAutoRelayHops;
          const blockedByLimit = autoTrigger && !allowedAuto;

          const busMsg: CollabBusMessage = {
            id: `bus-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            fromHandle,
            toHandle: target.descriptor.handle,
            content: message,
            relayDepth: nextDepth,
            autoTriggered: allowedAuto,
            blockedByLimit,
            createdAt: Date.now()
          };
          this.busLog.push(busMsg);
          this.emit({ type: 'bus_message', message: busMsg });

          const formatted = `[Message from @${fromHandle} · hop ${nextDepth}/${cfg.ensemble.maxAutoRelayHops}]\n${message}`;
          const chatMsg: ChatMessage = {
            id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            role: 'user',
            content: formatted,
            createdAt: Date.now(),
            fromPaneHandle: fromHandle,
            relayDepth: nextDepth
          };

          this.emit({
            type: 'pane_incoming',
            paneId: target.descriptor.id,
            message: chatMsg,
            autoRun: allowedAuto
          });

          if (allowedAuto) {
            const nextHistory: LlmMessage[] = [...target.history, { role: 'user', content: formatted }];
            void this.runPane(target.descriptor.id, target.descriptor, nextHistory, nextDepth, chatMsg.id);
            return `Delivered message to @${target.descriptor.handle} and triggered execution (hop ${nextDepth}/${cfg.ensemble.maxAutoRelayHops}).`;
          }

          const reason = !cfg.ensemble.busEnabled
            ? 'Ensemble auto-relay bus is paused'
            : `reached max auto-relay hops (${cfg.ensemble.maxAutoRelayHops})`;
          return `Delivered message to @${target.descriptor.handle}'s inbox, paused (${reason}).`;
        },
        spawnPane: async ({
          handle,
          title,
          model,
          approvalMode,
          promptProfileId,
          initialTask,
          relayDepth,
          fromHandle
        }) => {
          if (this.panes.size >= 4) {
            throw new Error('Maximum of 4 simultaneous panes reached.');
          }
          const cleanHandle =
            handle
              .toLowerCase()
              .replace(/[^a-z0-9_-]+/g, '-')
              .replace(/^-|-$/g, '') || `worker-${this.panes.size + 1}`;
          const uniqueHandle = this.findPaneByHandle(cleanHandle)
            ? `${cleanHandle}-${this.panes.size + 1}`
            : cleanHandle;

          const cfg = this.getConfig();
          // Orchestrator spawns lightweight worker using dedicated Orchestrator Worker model if configured!
          const workerEp =
            cfg.endpoints.find((e) => e.id === cfg.orchestrator.workerEndpointId && e.enabled) ??
            cfg.endpoints.find((e) => e.id === cfg.defaultEndpointId && e.enabled) ??
            cfg.endpoints.find((e) => e.enabled) ??
            null;

          const workerModel =
            model?.trim() ||
            cfg.orchestrator.workerModel ||
            workerEp?.models.find((m) => m.enabled)?.id ||
            cfg.defaultModel ||
            '';

          const descriptor: PaneDescriptor = {
            id: `pane-${crypto.randomUUID().slice(0, 8)}`,
            handle: uniqueHandle,
            title: title || uniqueHandle,
            endpointId: workerEp?.id ?? null,
            protocol: workerEp?.protocol ?? 'openai-responses',
            model: workerModel,
            reasoningEffort: 'low',
            approvalMode: approvalMode ?? cfg.orchestrator.workerApprovalMode ?? 'read-only',
            promptProfileId: promptProfileId ?? 'engineering',
            role: 'standard',
            running: false
          };

          this.syncPaneDescriptor(descriptor, forConversationId);

          let initialMessage: ChatMessage | undefined;
          if (initialTask?.trim()) {
            const formatted = `[Task delegated by Orchestrator @${fromHandle}]\n${initialTask.trim()}`;
            initialMessage = {
              id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              role: 'user',
              content: formatted,
              createdAt: Date.now(),
              fromPaneHandle: fromHandle,
              relayDepth: relayDepth + 1
            };
          }

          this.emit({
            type: 'pane_spawned',
            conversationId: forConversationId,
            pane: descriptor,
            initialMessage
          });

          if (initialMessage) {
            const nextDepth = relayDepth + 1;
            const allowedAuto = cfg.ensemble.busEnabled && nextDepth <= cfg.ensemble.maxAutoRelayHops;
            if (allowedAuto) {
              void this.runPane(
                descriptor.id,
                descriptor,
                [{ role: 'user', content: initialMessage.content }],
                nextDepth,
                initialMessage.id,
                forConversationId
              );
            }
          }

          return `Spawned worker pane @${uniqueHandle} (${workerModel || 'default'}).`;
        },
        readPaneSummary: (targetHandle) => {
          const target = this.findPaneByHandle(targetHandle, forConversationId);
          if (!target) return `Pane @${targetHandle} not found.`;
          const status = target.runner.isRunning ? 'RUNNING' : 'IDLE';
          const text = target.lastAssistantText
            ? target.lastAssistantText.slice(-3000)
            : '(No assistant response yet)';
          return `Pane @${target.descriptor.handle} [${status}] (${target.descriptor.model}):\n${text}`;
        }
      },
      this.emit,
      this.getCatalog,
      this.onUsageRecord,
      this.onAutoBindProjectForWrite
    );
  }

  private findPaneByHandle(handle: string, conversationId?: string | null): ManagedPane | undefined {
    const clean = handle.trim().replace(/^@/, '').toLowerCase();
    for (const pane of this.panes.values()) {
      if (
        (conversationId === undefined || pane.conversationId === conversationId) &&
        pane.descriptor.handle.toLowerCase() === clean
      ) {
        return pane;
      }
    }
    return undefined;
  }
}
