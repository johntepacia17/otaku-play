import { describe, expect, it } from 'vitest';
import {
  championWeeksLabel,
  estimateHeadlineSize,
  formatDelta,
  formatRankChange,
  ordinal,
  rankingSubTitle,
  rowMetrics,
} from '../src/ranking-layout';
import { POSTER, RANKING } from '../src/tokens';

describe('rankingSubTitle', () => {
  it('shows the romaji title when it differs from the main line', () => {
    expect(
      rankingSubTitle('Love Unseen Beneath the Clear Night Sky', 'Toumei na Yoru ni Kakeru'),
    ).toBe('Toumei na Yoru ni Kakeru');
  });

  it('hides it when it only repeats the main line', () => {
    expect(rankingSubTitle('Grand Blue Season 3', 'grand blue season 3 ')).toBeNull();
    expect(rankingSubTitle('Anything', '  ')).toBeNull();
  });
});

describe('rowMetrics', () => {
  it('fits the nine rows of a Top 10 under the hero and above the footer', () => {
    const { rowHeight, scale } = rowMetrics(9);
    expect(rowHeight).toBe(70);
    expect(scale).toBe(1);
    const bottom = RANKING.rows.top + rowHeight * 9;
    expect(bottom).toBeLessThanOrEqual(
      POSTER.height - RANKING.footer.bottom - RANKING.footer.fontSize,
    );
    expect(RANKING.rows.top).toBeGreaterThanOrEqual(RANKING.hero.height);
  });

  it('gives a Top 5 taller rows with larger type, within the cap', () => {
    const full = rowMetrics(9);
    const { rowHeight, scale, thumb } = rowMetrics(4);
    expect(rowHeight).toBe(RANKING.rows.maxRowHeight);
    expect(scale).toBeGreaterThan(1);
    expect(scale).toBeLessThanOrEqual(1.4);
    expect(thumb.height).toBeGreaterThan(full.thumb.height);
    expect(thumb.height).toBeLessThan(rowHeight);
  });

  it('copes with an empty list', () => {
    expect(rowMetrics(0).rowHeight).toBeGreaterThan(0);
  });
});

describe('estimateHeadlineSize', () => {
  it('stays within the headline size range', () => {
    expect(estimateHeadlineSize('TOP 10 ANIME OF SUMMER 2026')).toBeLessThanOrEqual(
      RANKING.headline.maxSize,
    );
    expect(estimateHeadlineSize('TOP 10 ANIME OF SUMMER 2026')).toBeGreaterThanOrEqual(
      RANKING.headline.minSize,
    );
    expect(estimateHeadlineSize('X'.repeat(200))).toBe(RANKING.headline.minSize);
    expect(estimateHeadlineSize('')).toBe(RANKING.headline.maxSize);
  });

  it('shrinks for longer headlines', () => {
    expect(estimateHeadlineSize('TOP 5 ANIME OF FALL 2026 BY MAL SCORE')).toBeLessThan(
      estimateHeadlineSize('TOP 5 ANIME OF FALL 2026'),
    );
  });
});

describe('formatRankChange', () => {
  it('prints places moved with a tone, and nothing when unchanged or new', () => {
    expect(formatRankChange(2)).toEqual({ text: '2', tone: 'up' });
    expect(formatRankChange(-3)).toEqual({ text: '3', tone: 'down' });
    expect(formatRankChange(0)).toEqual({ text: '', tone: 'flat' });
    expect(formatRankChange(null)).toEqual({ text: '', tone: 'flat' });
  });
});

describe('formatDelta', () => {
  it('prints a signed change, and a dash when unchanged or new', () => {
    expect(formatDelta(0.14)).toEqual({ text: '+0.14', tone: 'up' });
    expect(formatDelta(-0.06)).toEqual({ text: '-0.06', tone: 'down' });
    expect(formatDelta(0)).toEqual({ text: '—', tone: 'flat' });
    expect(formatDelta(null)).toEqual({ text: '—', tone: 'flat' });
    expect(formatDelta(undefined)).toEqual({ text: '—', tone: 'flat' });
  });
});

describe('ordinal and championWeeksLabel', () => {
  it('writes ordinals', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 101, 111].map(ordinal)).toEqual([
      '1st',
      '2nd',
      '3rd',
      '4th',
      '11th',
      '12th',
      '13th',
      '21st',
      '22nd',
      '101st',
      '111th',
    ]);
  });

  it('labels the champion', () => {
    expect(championWeeksLabel(1)).toBe('1ST WEEK AT #1');
    expect(championWeeksLabel(2)).toBe('2ND WEEK AT #1');
  });
});
