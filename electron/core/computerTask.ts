import { randomUUID } from 'node:crypto';
import type { ToolDefinition } from '../../shared/types';
import type { ComputerProposal } from '../../shared/computer';

export const computerTool: ToolDefinition = {
  name: 'computer_use', source: 'collab', risk: 'collab',
  description: 'Propose a desktop task only when the user asks to use a Windows application. The local user chooses the window and approves each step. Never include secrets. Issued does not mean completed. Never repeat a cancelled or uncertain action.',
  inputSchema: { type: 'object', additionalProperties: false, required: ['goal'],
    properties: { goal: { type: 'string', minLength: 1, maxLength: 300 } } }
};

export type ProposalResult = 'blocked' | 'cancelled' | 'issued' | 'uncertain';
export interface ProposalReport {
  status: ProposalResult;
  reason: ProposalResult | 'timeout' | 'aborted';
  reservedSteps: number;
  issuedBatches: number;
}
interface Pending {
  id: string;
  reserved: number;
  issued: number;
  running: boolean;
  uncertain: boolean;
  finish(reason: ProposalReport['reason']): void;
}
type Host = {
  present: (proposal: ComputerProposal) => boolean;
  dismiss: (id: string) => void;
};
export class ComputerTaskBroker {
  host?: Host;
  private pending?: Pending;

  // A new window or a new preview never resets the proposal's total budget.
  reserve(id: string, count: number) {
    const task = this.pending;
    if (!task || task.id !== id || task.running || task.uncertain || !Number.isInteger(count) ||
        count < 1 || count > 3 || task.reserved + count > 8) return;
    task.reserved += count;
    task.running = true;
    let settled = false;
    return (result: ProposalResult) => {
      if (settled || this.pending !== task) return;
      settled = true;
      task.running = false;
      if (result === 'uncertain') task.uncertain = true;
      if (result === 'issued') task.issued++;
    };
  }
  finish(id: string, result: ProposalResult) {
    if (this.pending?.id === id) this.pending.finish(result);
  }
  cancel() { this.pending?.finish('cancelled'); }
  async propose(cid: string, paneId: string, goal: unknown, signal: AbortSignal): Promise<ProposalReport> {
    const host = this.host;
    if (!host || this.pending || !cid || !paneId || signal.aborted ||
        typeof goal !== 'string' || !goal.trim() || goal.length > 300 ||
        /[\p{Cc}\p{Cf}]/u.test(goal)) return { status:'blocked', reason:'blocked', reservedSteps:0, issuedBatches:0 };
    const id = randomUUID();
    return new Promise<ProposalReport>((resolve) => {
      const cancel = () => task.finish('aborted');
      const timer = setTimeout(() => task.finish('timeout'), 120000);
      signal.addEventListener('abort', cancel, { once: true });
      const task: Pending = { id, reserved:0, issued:0, running:false, uncertain:false, finish: (reason) => {
        if (this.pending !== task) return;
        clearTimeout(timer);
        signal.removeEventListener('abort', cancel);
        this.pending = undefined;
        const status = task.running || task.uncertain || reason === 'uncertain' ? 'uncertain'
          : task.issued || reason === 'issued' ? 'issued' : reason === 'blocked' ? 'blocked' : 'cancelled';
        resolve({status, reason, reservedSteps:task.reserved, issuedBatches:task.issued});
        host.dismiss(id);
      }};
      this.pending = task;
      try {
        if (!host.present({id, cid, paneId, goal})) this.finish(id, 'blocked');
      } catch { this.finish(id, 'blocked'); }
    });
  }
}
export const computerTasks = new ComputerTaskBroker();
