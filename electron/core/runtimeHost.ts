import { fork, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import type { Reply, Request, TurnOptions } from './runtimeProtocol';
import type { LlmTurnResult } from './types';
import { runProviderTurn } from './providers';
import { scheduler } from './scheduler';

// Main-process guard. Never serialize callbacks into the runtime protocol.
type GuardedTurn = TurnOptions & {
  beforeSend?: () => void;
  maxSteps?: number;
  replaceMessages?: boolean;
};

export class RuntimeInterrupted extends Error {}
type Client = { reply: (data: Reply) => void; lost: (error: RuntimeInterrupted) => void };

export class RuntimeHost {
  private child?: ChildProcess;
  private clients = new Map<string, Client>();
  private generation = '';
  private file?: string;
  private stopped = false;
  configure(file: string) {
    this.file = file;
  }
  get configured() {
    return !!this.file;
  }
  get pid() {
    return this.child?.pid;
  }
  private fail(child: ChildProcess) {
    if (this.child !== child) return;
    this.child = undefined;
    if (child.exitCode === null && !child.killed) child.kill();
    const clients = [...this.clients.values()];
    this.clients.clear();
    for (const client of clients)
      client.lost(new RuntimeInterrupted('执行引擎意外中断，请检查已有改动后再继续。'));
  }
  connect(id: string, client: Client) {
    if (!this.file || this.stopped) throw new RuntimeInterrupted('执行引擎已停止');
    if (!this.child) {
      const child = fork(this.file, [], {
        serialization: 'advanced',
        execArgv: [],
        env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
        stdio: ['ignore', 'ignore', 'ignore', 'ipc']
      });
      this.child = child;
      this.generation = randomUUID();
      child.on('message', (event: Reply) => {
        if (this.child === child && event.runtimeId === this.generation)
          this.clients.get(event.runId)?.reply(event);
      });
      child.on('error', () => this.fail(child));
      child.on('disconnect', () => this.fail(child));
      child.on('exit', () => this.fail(child));
    }
    const child = this.child,
      runtimeId = this.generation;
    if (this.clients.has(id)) throw Error('Duplicate execution ID');
    this.clients.set(id, client);
    return {
      runtimeId,
      send: (data: Request) => {
        if (this.child !== child || this.clients.get(id) !== client) return;
        try {
          child.send(data, (error) => {
            if (error) this.fail(child);
          });
        } catch {
          this.fail(child);
        }
      },
      detach: () => {
        if (this.clients.get(id) === client) this.clients.delete(id);
      }
    };
  }
  stop() {
    this.stopped = true;
    const child = this.child;
    if (child) this.fail(child);
  }
}
export const runtimeHost = new RuntimeHost();

export class InferenceRun {
  private channel?: ReturnType<RuntimeHost['connect']>;
  private pending?: {
    resolve: (turn: LlmTurnResult) => void;
    reject: (error: Error) => void;
    options: TurnOptions;
  };
  private step = 0;
  private offset = 0;
  private sequence = 0;
  private lost?: RuntimeInterrupted;
  constructor(private id: string, private interrupt: () => void, private host = runtimeHost) {}
  private receive = (data: Reply) => {
    const p = this.pending;
    if (!p || data.step !== this.step || data.sequence <= this.sequence) return;
    if (data.sequence !== this.sequence + 1) {
      this.fail(new RuntimeInterrupted('执行事件缺失'));
      return;
    }
    this.sequence = data.sequence;
    if (data.kind === 'text') p.options.onTextDelta(data.delta);
    else if (data.kind === 'reasoning') p.options.onReasoningDelta?.(data.delta);
    else if (data.kind === 'retry') p.options.onRetry?.(data.notice);
    else if (data.kind === 'turn') {
      this.pending = undefined;
      this.step++;
      p.resolve(data.turn);
    } else if (data.kind === 'failure') {
      this.pending = undefined;
      p.reject(Error(data.error));
    }
  };
  private fail = (error: RuntimeInterrupted) => {
    this.lost = error;
    this.pending?.reject(error);
    this.pending = undefined;
    this.interrupt();
  };
  get interruption() {
    return this.lost;
  }
  private lastPrompt?: string;
  async turn(options: GuardedTurn, priority = 0) {
    const { signal, endpoint, messages, model, systemPrompt, promptCacheKey, tools, reasoningEffort } = options;
    return scheduler.withSlot(
      { type: 'endpoint', id: endpoint.id },
      signal,
      async () => {
        options.beforeSend?.();
        if (!this.host.configured || endpoint.protocol === 'local-cli') return runProviderTurn(options);
        if (this.lost) throw this.lost;
        this.channel ??= this.host.connect(this.id, { reply: this.receive, lost: this.fail });
        const channel = this.channel;
        const header = { runtimeId: channel.runtimeId, runId: this.id, step: this.step };
        const abort = () => this.close();
        signal.addEventListener('abort', abort, { once: true });
        try {
          return await new Promise<LlmTurnResult>((resolve, reject) => {
            this.pending = { resolve, reject, options };
            const shouldReplace = Boolean(options.replaceMessages) || messages.length < this.offset;
            const request: Request =
              this.step === 0
                ? {
                    ...header,
                    kind: 'start',
                    input: { endpoint, model, messages, systemPrompt, promptCacheKey, tools, reasoningEffort },
                    maxSteps: options.maxSteps
                  }
                : {
                    ...header,
                    kind: 'results',
                    messages: shouldReplace ? messages : messages.slice(this.offset),
                    replaceMessages: shouldReplace || undefined,
                    systemPrompt: systemPrompt !== this.lastPrompt ? systemPrompt : undefined
                  };
            this.lastPrompt = systemPrompt;
            this.offset = messages.length + 1;
            channel.send(request);
          });
        } finally {
          signal.removeEventListener('abort', abort);
        }
      },
      priority
    );
  }
  close() {
    this.pending?.reject(new Error('Execution cancelled'));
    this.pending = undefined;
    this.channel?.send({
      kind: 'cancel',
      runId: this.id,
      runtimeId: this.channel.runtimeId,
      step: this.step
    });
    this.channel?.detach();
    this.channel = undefined;
  }
}

export async function singleInference(options: GuardedTurn) {
  const run = new InferenceRun(randomUUID(), () => {});
  try {
    return await run.turn(options);
  } finally {
    run.close();
  }
}
