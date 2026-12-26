import type { RuntimeLimits } from './types';

export const defaultLimits: RuntimeLimits = {
  agents: 6,
  endpoint: 3,
  workers: 4,
  automation: 2,
  shell: 4
};
export function runtimeLimits(raw?: Partial<RuntimeLimits>): RuntimeLimits {
  const limits = { ...defaultLimits };
  for (const k of Object.keys(limits) as (keyof RuntimeLimits)[]) {
    const n = raw?.[k];
    if (typeof n === 'number' && Number.isFinite(n))
      limits[k] = Math.max(1, Math.min(64, Math.floor(n)));
  }
  return limits;
}
