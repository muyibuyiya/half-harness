import { runtimeLimits } from '../../shared/runtimeLimits';
import type { RuntimeLimits } from './types';
export type Slot =
  | { type: 'agent'; group?: string; automation?: boolean }
  | { type: 'endpoint'; id: string }
  | { type: 'shell'; background?: boolean };
type Release = () => void;
interface Job {
  slot: Slot;
  priority: number;
  created: number;
  start: () => void;
  cancel: () => void;
}

// Acquire each agent's constraints together. No endpoint is held while waiting
// for a tool, user approval or a nested research request.
export class Scheduler {
  private limits = runtimeLimits();
  private running = new Set<Job>();
  private queue: Job[] = [];
  constructor(private now = () => Date.now()) {}
  configure(raw?: Partial<RuntimeLimits>) {
    this.limits = runtimeLimits(raw);
    this.drain();
  }
  get size() {
    return this.queue.length + this.running.size;
  }
  private available(slot: Slot) {
    let total = 0,
      workers = 0,
      automation = 0;
    for (const { slot: other } of this.running) {
      if (other.type !== slot.type) continue;
      if (slot.type === 'endpoint' && other.type === 'endpoint' && other.id !== slot.id) continue;
      total++;
      if (other.type === 'agent' && slot.type === 'agent') {
        if (slot.group && slot.group === other.group) workers++;
        if (other.automation) automation++;
      }
    }
    if (slot.type === 'agent')
      return (
        total < this.limits.agents &&
        workers < this.limits.workers &&
        (!slot.automation || automation < this.limits.automation)
      );
    return total < this.limits[slot.type];
  }
  acquire(slot: Slot, signal?: AbortSignal, priority = 0): Promise<Release> {
    return new Promise((resolve, reject) => {
      if (
        slot.type === 'shell' &&
        !this.available(slot) &&
        (slot.background ||
          [...this.running].filter((j) => j.slot.type === 'shell' && j.slot.background).length >=
            this.limits.shell)
      ) {
        reject(Error('Shell 并发已满，请先停止不再需要的后台命令。'));
        return;
      }
      const detach = () => signal?.removeEventListener('abort', job.cancel);
      const job: Job = {
        slot,
        priority,
        created: this.now(),
        cancel: () => {
          this.queue = this.queue.filter((x) => x !== job);
          detach();
          reject(new Error('Execution cancelled'));
        },
        start: () => {
          detach();
          this.running.add(job);
          resolve(() => {
            if (this.running.delete(job)) this.drain();
          });
        }
      };
      if (signal?.aborted) return job.cancel();
      signal?.addEventListener('abort', job.cancel, { once: true });
      this.queue.push(job);
      this.drain();
    });
  }
  private drain() {
    const now = this.now();
    // After each 30 seconds of waiting, promote one priority tier.
    const score = (j: Job) => Math.max(0, j.priority - Math.floor((now - j.created) / 30000));
    this.queue.sort((a, b) => score(a) - score(b) || a.created - b.created);
    for (const job of [...this.queue]) {
      if (!this.available(job.slot)) continue;
      this.queue.splice(this.queue.indexOf(job), 1);
      job.start();
    }
  }
  async withSlot<T>(slot: Slot, signal: AbortSignal | undefined, run: () => Promise<T>, priority = 0) {
    const done = await this.acquire(slot, signal, priority);
    try {
      signal?.throwIfAborted();
      return await run();
    } finally {
      done();
    }
  }
}
export const scheduler = new Scheduler();
