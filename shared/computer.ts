import type { ModelRef } from './assistantModels';

export type SourceKind = 'window' | 'screen';
export type ComputerPermission = 'observe' | 'step' | 'scroll' | 'foreground' | 'pointer' | 'task';
export type ComputerMode = 'observe' | 'guide' | 'execute';
export const pointerActions = ['hover','buttonClick','rightClick','doubleClick','drag'] as const;
export const keyboardActions = ['keyPress','hotkey'] as const;
export const foregroundActions = ['activate','pageUp','pageDown','homeKey','endKey','wheelUp','wheelDown'] as const;
export interface ObservationTarget {
  permission?: ComputerPermission;
  cid: string | null;
  paneId: string;
  vision: ModelRef;
}
export interface ObservationSource {
  token: string;
  label: string;
}
export interface LocalPreview {
  image: string;
  receiver: string;
}
export type ComputerAction = 'click' | 'type' | 'up' | 'down' | 'left' | 'right' | 'check' | 'uncheck' | 'select' | (typeof foregroundActions)[number] | (typeof pointerActions)[number] | (typeof keyboardActions)[number];
export interface ControlChoice {
  action: ComputerAction;
  label: string;
  x: number;
  y: number;
}
export interface ActionMenu {
  app: string;
  title: string;
  controls: ControlChoice[];
  bounds?: { x: number; y: number; width: number; height: number };
}
export type ActionResult = 'paused' | 'issued' | 'blocked' | 'uncertain' | 'shortcut';
export interface ComputerProposal { id: string; cid: string; paneId: string; goal: string }
export interface OcrBox {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
}
export type ActionRisk = 'safe' | 'sensitive' | 'unclassified';
export interface ComputerAPI {
  onProposal(listener: (proposal: ComputerProposal) => void): () => void;
  onDismiss(listener: (id: string) => void): () => void;
  decline(id: string): void;
  controls(id: string): Promise<ActionMenu | null>;
  suggest(id: string, goal: string): Promise<number | null>;
  next(id: string, round: number): Promise<{ preview: LocalPreview; menu: ActionMenu } | null>;
  execute(id: string, index: number, text: string, round?: number, count?: number): Promise<ActionResult>;
  ocr?(id: string, locale: string): Promise<OcrBox[]>;
  classify?(action: ComputerAction, label: string, text: string): Promise<ActionRisk>;
  instant?(id: string, goal: string): Promise<number | null>;
  highlight?(id: string, targetX?: number, targetY?: number, label?: string): void;
  available(): Promise<boolean>;
  list(id: string, kind: SourceKind, target: ObservationTarget, proposalId?: string): Promise<ObservationSource[] | null>;
  preview(id: string, token: string): Promise<LocalPreview | null>;
  describe(id: string, locale: string): Promise<string>;
  stop(id: string): void;
  onStop(listener: (id: string) => void): () => void;
}
