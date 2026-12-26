import { expect, it } from 'vitest';
import { brandAccent } from '../src/brandColor';

it('keeps already readable brand colors', () => {
  expect(brandAccent('#4f46e5')).toBe('#4f46e5');
  expect(brandAccent('#ffff00', true)).toBe('#ffff00');
});

it('protects pale accents on light glass and dark accents on obsidian', () => {
  expect(brandAccent('#ffff00')).toBe('#696900');
  expect(brandAccent('#000000', true)).not.toBe('#000000');
  expect(brandAccent('')).toBe('#245bd3');
  expect(brandAccent('invalid', true)).toBe('#70aaff');
});
