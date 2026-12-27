import type { ReasoningEffort } from './types';

export interface RemotePaneInfo {
  pid: string;
  locked: boolean;
  questions?: import('./questions').QuestionSet[];
  waiting?: 'answer' | 'retry' | 'slot';
  attention?: { review: number; paused: number; approval: boolean; plan: boolean };
  context?: { total: number; limit: number; sections: { id: string; tokens: number }[] };
}

export interface RemoteIntent {
  kind: 'queue' | 'send' | 'create' | 'stop' | 'approve' | 'reject' | 'withdraw' | 'interrupt' | 'configure' | 'append' | 'answer';
  cid: string;
  projectId: string | null;
  pid: string;
  owner: string;
  model: string;
  text?: string;
  item?: string;
  run?: string;
  request?: string;
  answers?: import('./questions').AnswerInput['answers'];
  note?: string;
  expected?: { endpointId: string | null; effort?: ReasoningEffort };
  target?: { endpointId: string; model: string; effort?: ReasoningEffort };
}
export interface RemoteReceipt {
  ok: boolean;
  queued?: string;
  runs?: { pid: string; run: string }[];
  info?: RemotePaneInfo[];
  items?: { pid: string; id: string; text: string; adding?: boolean }[];
  created?: string;
}
