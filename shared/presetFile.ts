import { cleanPreset, models, type Preset } from './ensemblePresets';
import type { HarnessConfig } from './types';

export const maxFileBytes = 64 * 1024;
const format = 'half-harness/ensemble';
export type ExportPreset = (preset: Preset) => Promise<boolean>;

function checkSize(text: string) {
  if (new TextEncoder().encode(text).length > maxFileBytes) throw Error('Preset too large');
}

// Portable data never includes credentials, local bindings or permission grants.
export function encodePreset(input: Preset) {
  const { name, description, unified, seats } = cleanPreset(input);
  const text = JSON.stringify(
    {
      format,
      version: 1,
      name,
      description,
      unified,
      seats: seats.map(
        ({
          handle,
          title,
          model,
          role,
          promptProfileId,
          reasoningEffort,
          executionMode,
          isolation
        }) => ({
          handle,
          title,
          model,
          role,
          promptProfileId,
          reasoningEffort,
          executionMode,
          isolation
        })
      )
    },
    null,
    2
  );
  checkSize(text);
  return text;
}

export function decodePreset(text: string, config: HarnessConfig, projectId: string | null): Preset {
  checkSize(text);
  const raw = JSON.parse(text.replace(/^\uFEFF/, ''));
  if (
    raw?.format !== format ||
    raw.version !== 1 ||
    !Array.isArray(raw.seats) ||
    raw.seats.length < 2 ||
    raw.seats.length > 4
  )
    throw Error('Unsupported preset');
  const preset = cleanPreset({
    id: crypto.randomUUID(),
    projectId,
    name: raw.name,
    description: raw.description,
    unified: raw.unified,
    seats: raw.seats.map((s: Record<string, unknown>) => ({
      ...s,
      endpointId: 'unbound',
      approvalMode: 'read-only'
    }))
  });
  const pool = models(config).filter(({ ep }) => ep.protocol !== 'local-cli');
  for (const seat of preset.seats) {
    const matches = pool.filter(({ m }) => m.id === seat.model);
    seat.endpointId = matches.length === 1 ? matches[0].ep.id : null;
  }
  return preset;
}
