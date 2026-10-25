import { RANKING } from './tokens';

/** Romaji line under a title; omitted when it only repeats the main line. */
export function rankingSubTitle(displayTitle: string, title: string): string | null {
  const same = displayTitle.trim().toLowerCase() === title.trim().toLowerCase();
  return same || !title.trim() ? null : title.trim();
}

export interface RowMetrics {
  rowHeight: number;
  /** Multiplier for row type; 1 for a full Top 10, up to MAX_TYPE_SCALE for shorter lists (titles must still fit). */
  scale: number;
  thumb: { width: number; height: number };
}

const MAX_TYPE_SCALE = 1.4;
const MAX_THUMB_HEIGHT = 120;

/** Rows share the space under the hero evenly; a Top 5 gets taller rows with proportionally larger type. */
export function rowMetrics(rowCount: number): RowMetrics {
  const rowHeight = Math.min(
    RANKING.rows.maxRowHeight,
    Math.floor(RANKING.rows.height / Math.max(1, rowCount)),
  );
  const thumbHeight = Math.min(rowHeight - 4, MAX_THUMB_HEIGHT);
  return {
    rowHeight,
    scale: Math.min(rowHeight / 70, MAX_TYPE_SCALE),
    thumb: { width: Math.round(thumbHeight * 0.7), height: thumbHeight },
  };
}

/** Width of the hero text column (beside the cover, minus accent bar and its gap). */
const HERO_TEXT_WIDTH =
  1080 - RANKING.padding * 2 - RANKING.hero.coverWidth - RANKING.hero.gap - 8 - 28;

/**
 * Headline size that fits two lines for typical condensed uppercase text, used before the measured fit
 * has run (server render, slow hydration). It errs small; the measured fit then grows it to the real fit.
 */
export function estimateHeadlineSize(headline: string): number {
  const { minSize, maxSize, maxLines } = RANKING.headline;
  const charWidth = 0.52; // em, Barlow Semi Condensed ExtraBold uppercase incl. spaces
  const size = Math.floor(
    (HERO_TEXT_WIDTH * maxLines * 0.82) / (Math.max(1, headline.length) * charWidth),
  );
  return Math.min(maxSize, Math.max(minSize, size));
}

export type DeltaTone = 'up' | 'down' | 'flat';

/** The week-over-week change as the poster prints it: "+0.14", "-0.06", or a dash when unchanged or new. */
export function formatDelta(delta: number | null | undefined): { text: string; tone: DeltaTone } {
  if (delta === null || delta === undefined || Math.abs(delta) < 0.005) {
    return { text: '—', tone: 'flat' };
  }
  return delta > 0
    ? { text: `+${delta.toFixed(2)}`, tone: 'up' }
    : { text: `-${Math.abs(delta).toFixed(2)}`, tone: 'down' };
}

/** Places moved since last week as the poster prints it: the count with an up or down tone, or no text when unchanged or new. */
export function formatRankChange(change: number | null | undefined): {
  text: string;
  tone: DeltaTone;
} {
  if (change === null || change === undefined || change === 0) return { text: '', tone: 'flat' };
  return { text: String(Math.abs(change)), tone: change > 0 ? 'up' : 'down' };
}

/** 1 -> "1st", 2 -> "2nd", 3 -> "3rd", 4 -> "4th", 11 -> "11th", 21 -> "21st". */
export function ordinal(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${{ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] ?? 'th'}`;
}

/** "2ND WEEK AT #1" for the champion of a weekly chart. */
export const championWeeksLabel = (weeks: number) => `${ordinal(weeks)} week at #1`.toUpperCase();
