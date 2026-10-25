import { championWeeksLabel } from '@otakuplay/poster-ui';
import { rankingSourceNote, type Ranking } from '@otakuplay/core/rankings';

/**
 * What a ranking poster needs beyond its items, for both the season and the weekly chart: the footer
 * lines, the "Nth week at #1" badge and the per-anime change and badge. Season rankings show none of
 * the weekly extras.
 */
export function rankingPosterExtras(ranking: Ranking, fallbackDate: Date) {
  const weekly = ranking.kind === 'weekly';
  const date = new Date(ranking.fetchedAt ?? fallbackDate);
  return {
    // The weekly poster has no footer line; its header already says what it is.
    sourceNote: weekly ? '' : rankingSourceNote(date),
    footerNote: weekly ? '' : undefined,
    championBadge: weekly ? championWeeksLabel(ranking.weeksAtTop ?? 1) : undefined,
    /** Per-anime weekly extras; empty for season rankings so no change column appears. */
    itemExtras: (item: Ranking['items'][number]) =>
      weekly
        ? { rankChange: item.rankChange, badge: item.badge === 'first-ep' ? 'FIRST EP' : null }
        : {},
  };
}
