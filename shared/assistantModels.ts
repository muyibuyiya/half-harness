import type { HarnessConfig, ImageAttachment } from './types';

export interface ModelRef { endpointId: string; model: string }
export interface AssistantModels {
  predictionEnabled: boolean;
  // Unset prediction follows the pane. Unset vision means no image delegation.
  prediction?: ModelRef;
  vision?: ModelRef;
}

export type AssistantRequest = {
  id: string;
  cid: string | null;
  paneId: string;
  target: ModelRef;
  locale: string;
} & (
  | { kind: 'prediction'; messageId: string }
  | { kind: 'vision'; images: ImageAttachment[] }
);

export function assistantRoute(config: HarnessConfig, kind: AssistantRequest['kind'],
  pane?: {endpointId: string | null; model: string}) {
  const settings = config.assistantModels;
  if (kind === 'prediction' && settings?.predictionEnabled !== true) return;
  const ref = settings?.[kind] ?? (kind === 'prediction' ? pane : undefined);
  if (!ref?.endpointId || !ref.model) return;
  const endpoint = config.endpoints.find(ep => ep.id === ref.endpointId);
  if (!endpoint?.enabled || endpoint.protocol === 'local-cli' ||
      !endpoint.models.some(m => m.id === ref.model && m.enabled)) return;
  return { endpoint, model: ref.model };
}
