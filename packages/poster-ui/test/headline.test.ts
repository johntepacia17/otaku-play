import { describe, expect, it } from 'vitest';
import { fitFontSize, segmentHeadline } from '../src/headline';

describe('segmentHeadline', () => {
  it('splits around the highlight, case-insensitively', () => {
    expect(
      segmentHeadline('THE AUTHOR IS HOSPITALIZED DUE TO POOR HEALTH', 'author is hospitalized'),
    ).toEqual([
      { text: 'THE ', highlighted: false },
      { text: 'AUTHOR IS HOSPITALIZED', highlighted: true },
      { text: ' DUE TO POOR HEALTH', highlighted: false },
    ]);
  });

  it('omits empty segments when the highlight is at an edge', () => {
    expect(segmentHeadline('SEASON 2 ANNOUNCED', 'SEASON 2')).toEqual([
      { text: 'SEASON 2', highlighted: true },
      { text: ' ANNOUNCED', highlighted: false },
    ]);
  });

  it('falls back to plain text when the highlight is missing or not found', () => {
    expect(segmentHeadline('HELLO', null)).toEqual([{ text: 'HELLO', highlighted: false }]);
    expect(segmentHeadline('HELLO', 'WORLD')).toEqual([{ text: 'HELLO', highlighted: false }]);
  });
});

describe('fitFontSize', () => {
  it('finds the largest size that fits', () => {
    expect(fitFontSize((s) => s <= 97, 64, 132)).toBe(97);
  });

  it('returns max when everything fits and min when nothing does', () => {
    expect(fitFontSize(() => true, 64, 132)).toBe(132);
    expect(fitFontSize(() => false, 64, 132)).toBe(64);
  });
});
