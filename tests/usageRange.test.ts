import { expect, it } from 'vitest';
import { buildHeatmapCalendar, usageRange } from '../src/utils/usageRange';

it.each([1, 7, 30])('uses the same %i local calendar days for totals and bars', count => {
  const now = new Date(2026, 0, 3, 14, 35);
  const range = usageRange(count === 1 ? 'today' : count === 7 ? '7d' : '30d', +now);
  const start = +new Date(2026, 0, 4 - count);
  expect(range.days).toHaveLength(count);
  expect(range.days[0]).toBe(start);
  expect(range.includes(start - 1)).toBe(false);
  expect(range.includes(start)).toBe(true);
  expect(range.includes(+new Date(2026, 0, 4))).toBe(false);
  expect(range.days.every(t => range.includes(t) && new Date(t).getHours() === 0)).toBe(true);
});

it('builds a Monday-aligned 26-week heatmap calendar with month labels and future flags', () => {
  const now = new Date(2026, 11, 28, 2, 15); // Mon Dec 28 2026
  const cal = buildHeatmapCalendar(+now, 26);
  expect(cal.columns).toHaveLength(26);
  expect(cal.columns.every(col => col.length === 7)).toBe(true);
  const lastCol = cal.columns[25];
  expect(lastCol[0].key).toBe('2026-12-28');
  expect(lastCol[0].isFuture).toBe(false);
  expect(lastCol[1].isFuture).toBe(true);
  expect(cal.monthLabels.length).toBeGreaterThanOrEqual(6);
});
