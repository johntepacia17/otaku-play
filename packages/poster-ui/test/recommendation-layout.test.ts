import { describe, expect, it } from 'vitest';
import { animeMetaLine, estimateTitleSize, formatScore } from '../src/recommendation-layout';
import { POSTER, RECOMMENDATION } from '../src/tokens';

describe('animeMetaLine', () => {
  it('joins year, type and episodes', () => {
    expect(animeMetaLine({ year: 2005, type: 'TV', episodes: 26 })).toBe('2005 · TV · 26 EPS');
  });

  it('uses the singular for a single episode', () => {
    expect(animeMetaLine({ year: 2019, type: 'MOVIE', episodes: 1 })).toBe('2019 · MOVIE · 1 EP');
  });

  it('leaves out what MyAnimeList does not know', () => {
    expect(animeMetaLine({ year: null, type: 'TV', episodes: null })).toBe('TV');
    expect(animeMetaLine({ year: 2005, type: null, episodes: null })).toBe('2005');
    expect(animeMetaLine({ year: null, type: null, episodes: null })).toBe('');
  });
});

describe('formatScore', () => {
  it('shows two decimals like MyAnimeList', () => {
    expect(formatScore(8.6)).toBe('8.60');
    expect(formatScore(9.3)).toBe('9.30');
  });

  it('shows N/A for anime without a score', () => {
    expect(formatScore(null)).toBe('N/A');
    expect(formatScore(undefined)).toBe('N/A');
    expect(formatScore(Number.NaN)).toBe('N/A');
  });
});

describe('estimateTitleSize', () => {
  const pick = {
    width:
      POSTER.width -
      RECOMMENDATION.padding * 2 -
      RECOMMENDATION.pick.coverWidth -
      RECOMMENDATION.pick.gap,
    ...RECOMMENDATION.pickTitle,
  };

  it('stays within the configured bounds', () => {
    for (const title of ['A', 'Mushishi', 'x'.repeat(500)]) {
      const size = estimateTitleSize(title, pick);
      expect(size).toBeGreaterThanOrEqual(RECOMMENDATION.pickTitle.minSize);
      expect(size).toBeLessThanOrEqual(RECOMMENDATION.pickTitle.maxSize);
    }
    expect(estimateTitleSize('', pick)).toBe(RECOMMENDATION.pickTitle.maxSize);
  });

  it('shrinks for longer titles', () => {
    expect(estimateTitleSize('Mushishi', pick)).toBeGreaterThanOrEqual(
      estimateTitleSize("Frieren: Beyond Journey's End", pick),
    );
    expect(estimateTitleSize("Frieren: Beyond Journey's End", pick)).toBeGreaterThan(
      estimateTitleSize(
        'The 100 Girlfriends Who Really, Really, Really, Really, Really Love You',
        pick,
      ),
    );
  });
});

describe('RECOMMENDATION tokens', () => {
  it('keeps the strip and the pick block inside the canvas with room below', () => {
    const stripBottom = RECOMMENDATION.liked.top + RECOMMENDATION.liked.height;
    expect(stripBottom).toBeLessThan(RECOMMENDATION.flow.top);
    const flowBottom = POSTER.height - RECOMMENDATION.flow.bottom;
    expect(RECOMMENDATION.flow.top + RECOMMENDATION.pick.coverHeight).toBeLessThan(flowBottom);
    expect(flowBottom).toBeLessThanOrEqual(POSTER.height);
  });

  it('fits the liked thumbnail inside its strip', () => {
    const { height, thumbHeight, padding } = RECOMMENDATION.liked;
    expect(thumbHeight + padding * 2).toBeLessThanOrEqual(height);
  });
});
