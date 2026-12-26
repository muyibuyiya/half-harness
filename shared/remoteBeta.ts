export interface RemoteIntent {
  kind: 'queue' | 'send' | 'create' | 'stop' | 'approve' | 'reject' | 'withdraw' | 'interrupt';
  cid: string;
  projectId: string | null;
  pid: string;
  owner: string;
  model: string;
  text?: string;
  item?: string;
  run?: string;
  request?: string;
  target?: { endpointId: string; model: string };
}
export interface RemoteReceipt {
  ok: boolean;
  queued?: string;
  runs?: { pid: string; run: string }[];
  items?: { pid: string; id: string; text: string }[];
  created?: string;
}
