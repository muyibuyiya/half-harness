import { expect, it } from 'vitest';
import { usageRange } from '../src/utils/usageRange';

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
