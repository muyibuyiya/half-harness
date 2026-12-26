export type Grant = 'read' | 'chat' | 'review';
export type RemoteCommand =
  | { kind: 'state' | 'stop' | 'renew' | 'copy' | 'copyAddress' }
  | { kind: 'rename' | 'revoke' | 'enroll'; value: string }
  | { kind: 'revokeBrowser'; value: string; confirmed: true }
  | { kind: 'start'; confirmedScope: 'all-projects-and-independent'; access: Grant };
export interface RemoteState {
  enabled: boolean;
  reconnecting?: boolean;
  needsEnrollment?: boolean;
  device: string;
  scope?: string;
  address?: string;
  image?: string;
  until?: number;
  code?: string;
  devices: string[];
  browsers?: { id: string; permissions: string[] }[];
  grantError?: boolean;
  error?: string;
  message?: string;
}
