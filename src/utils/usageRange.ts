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

export interface HeatmapCell {
  key: string;
  ts: number;
  month: number;
  dayOfMonth: number;
  weekday: number; // 0 = Mon .. 6 = Sun
  isFuture: boolean;
}

/**
 * Builds a Monday-aligned calendar grid spanning `weeks` weeks (default 26 ≈ 6 months) ending on the current week.
 */
export function buildHeatmapCalendar(now: number, weeks = 26): {
  columns: HeatmapCell[][];
  monthLabels: Array<{ colIndex: number; label: string }>;
} {
  const today = new Date(now);
  const todayMidnight = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  // Monday = 0, ..., Sunday = 6
  const todayWeekday = (today.getDay() + 6) % 7;
  const thisMonday = new Date(
    today.getFullYear(),
    today.getMonth(),
    today.getDate() - todayWeekday
  );
  const startMonday = new Date(
    thisMonday.getFullYear(),
    thisMonday.getMonth(),
    thisMonday.getDate() - (weeks - 1) * 7
  );

  const columns: HeatmapCell[][] = [];
  const monthLabels: Array<{ colIndex: number; label: string }> = [];
  let lastMonth = -1;

  for (let w = 0; w < weeks; w++) {
    const col: HeatmapCell[] = [];
    for (let d = 0; d < 7; d++) {
      const cellDate = new Date(
        startMonday.getFullYear(),
        startMonday.getMonth(),
        startMonday.getDate() + w * 7 + d
      );
      const ts = cellDate.getTime();
      const key = `${cellDate.getFullYear()}-${String(cellDate.getMonth() + 1).padStart(2, '0')}-${String(cellDate.getDate()).padStart(2, '0')}`;
      col.push({
        key,
        ts,
        month: cellDate.getMonth() + 1,
        dayOfMonth: cellDate.getDate(),
        weekday: d,
        isFuture: ts > todayMidnight
      });
    }
    const rep = col[0];
    if (rep.month !== lastMonth) {
      monthLabels.push({ colIndex: w, label: `${rep.month}月` });
      lastMonth = rep.month;
    }
    columns.push(col);
  }
  return { columns, monthLabels };
}
