import { describe, expect, it } from 'vitest';
import { dateLabelSize } from '../src/curated-list-layout';

describe('dateLabelSize', () => {
  it('is as big as the score for short labels and shrinks for longer ones', () => {
    expect(dateLabelSize('TBA')).toBe(66);
    expect(dateLabelSize('Jan 10')).toBeLessThan(66);
    expect(dateLabelSize('Jan 10')).toBeGreaterThan(dateLabelSize('January'));
    expect(dateLabelSize('January')).toBeGreaterThan(dateLabelSize('September'));
  });

  it('never goes below the minimum or above the maximum', () => {
    expect(dateLabelSize('X'.repeat(40))).toBe(38);
    expect(dateLabelSize('')).toBe(66);
  });
});
