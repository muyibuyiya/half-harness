import { describe, expect, it } from 'vitest';
import {
  countFingerprintNumbers,
  parseFingerprintNumbers,
  scoreFingerprintCounts
} from '../electron/core/modelVerify';
import rawBank from '../electron/core/fingerprintBank.json';

describe('modelVerify fingerprinting', () => {
  it('parses longest valid 1..355 integer run and ignores prose', () => {
    const nums = parseFingerprintNumbers('Here are 3 numbers: 12, 355, 1, 999, 42, 77.');
    expect(nums).toEqual([12, 355, 1, 42, 77]);
  });

  it('scores a reference model counts vector back to itself at #1', () => {
    const sample = (rawBank as { models: Array<{ id: string; counts: number[] }> }).models[0];
    const matches = scoreFingerprintCounts(sample.counts);
    expect(matches.length).toBeGreaterThan(0);
    expect(matches[0].id).toBe(sample.id);
    expect(matches[0].confidence).toBeGreaterThan(20);
  });

  it('matches a saved local baseline at #1 when given identical counts', () => {
    const nums = Array.from({ length: 300 }, (_, i) => ((i * 37 + 13) % 355) + 1);
    const counts = countFingerprintNumbers(nums);
    const matches = scoreFingerprintCounts(counts, [
      {
        id: 'b1',
        label: 'Official Test',
        endpointName: 'Official',
        declaredModel: 'gpt-6.3-astra',
        counts,
        validNumbers: 300,
        createdAt: Date.now()
      }
    ]);
    expect(matches[0].isLocalBaseline).toBe(true);
    expect(matches[0].id).toBe('local:b1');
  });
});
