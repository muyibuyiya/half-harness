export type TimeRange = 'today' | '7d' | '30d' | 'all';

export function usageRange(range: TimeRange, now: number) {
  const today = new Date(now);
  const midnight = (offset: number) =>
    new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset).getTime();
  const count = range === '7d' ? 7 : range === '30d' ? 30 : range === 'today' ? 1 : 14;
  const days = Array.from({ length: count }, (_, i) => midnight(i + 1 - count));
  const end = midnight(1);
  return {
    days,
    includes: (ts: number) => range === 'all' || (ts >= days[0] && ts < end)
  };
}
