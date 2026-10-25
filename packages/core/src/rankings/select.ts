import { AppError } from '../config/errors';
import type { RankingItem, RankingParams, RankingType, Season } from './schema';
import type { SeasonEntry } from './types';

/** Fewer ratings than this and a score is too noisy to rank (new shows start with a handful of votes). */
export const MIN_SCORED_BY = 1000;

const SEASON_BY_QUARTER: Season[] = ['winter', 'spring', 'summer', 'fall'];
const NEW_SEASON_GRACE_DAYS = 28;

export const seasonLabel = ({ year, season }: { year: number; season: Season }) =>
  `${season[0]!.toUpperCase()}${season.slice(1)} ${year}`;

/**
 * The season to rank by default: the current one, except in the first weeks of a new season, when
 * almost nothing has enough votes yet and the season that just ended is the useful one.
 */
export function currentOrLastSeason(now: Date): { year: number; season: Season } {
  const quarter = Math.floor(now.getUTCMonth() / 3);
  const seasonStart = Date.UTC(now.getUTCFullYear(), quarter * 3, 1);
  const daysIn = (now.getTime() - seasonStart) / 86_400_000;
  if (daysIn >= NEW_SEASON_GRACE_DAYS)
    return { year: now.getUTCFullYear(), season: SEASON_BY_QUARTER[quarter]! };
  return quarter === 0
    ? { year: now.getUTCFullYear() - 1, season: 'fall' }
    : { year: now.getUTCFullYear(), season: SEASON_BY_QUARTER[quarter - 1]! };
}

/** Entries of the season that can be ranked, best score first (then most votes). Repeats are dropped. */
export function rankedPool(
  entries: SeasonEntry[],
  params: Pick<RankingParams, 'year' | 'season' | 'types'> & {
    minScoredBy?: number;
    /** Leave out anime the source says are not airing (finished or not yet started). */
    airingOnly?: boolean;
  },
): SeasonEntry[] {
  const minScoredBy = params.minScoredBy ?? MIN_SCORED_BY;
  const seen = new Set<number>();
  const pool = entries.filter((entry) => {
    if (seen.has(entry.malId)) return false; // Jikan occasionally repeats an entry across pages
    seen.add(entry.malId);
    return (
      entry.season === params.season &&
      entry.year === params.year &&
      entry.type !== null &&
      params.types.includes(entry.type.toLowerCase() as RankingType) &&
      entry.score !== null &&
      (entry.scoredBy ?? 0) >= minScoredBy &&
      (!params.airingOnly || entry.airing !== false)
    );
  });
  return pool.sort(
    (a, b) => b.score! - a.score! || (b.scoredBy ?? 0) - (a.scoredBy ?? 0) || a.malId - b.malId,
  );
}

/** A ranked entry as the poster shows it; weekly extras (change, badge) start empty. */
export function toRankingItem(entry: SeasonEntry, rank: number): RankingItem {
  return {
    rank,
    malId: entry.malId,
    title: entry.title,
    titleEnglish: entry.titleEnglish,
    displayTitle: entry.titleEnglish ?? entry.title,
    score: entry.score!,
    scoredBy: entry.scoredBy ?? 0,
    coverUrl: entry.coverUrl,
    type: (entry.type ?? 'tv').toUpperCase(),
    studio: entry.studio,
    url: entry.url,
    delta: null,
    rankChange: null,
    badge: null,
  };
}

/**
 * Picks the top `size` anime that premiered in the season, by score then by number of votes.
 * Throws when too few have enough votes, so a half-empty ranking is never posted.
 */
export function selectTop(
  entries: SeasonEntry[],
  params: RankingParams & { minScoredBy?: number },
): RankingItem[] {
  const pool = rankedPool(entries, params);

  if (pool.length < params.size) {
    throw new AppError(
      `Only ${pool.length} ${seasonLabel(params)} anime have ${(params.minScoredBy ?? MIN_SCORED_BY).toLocaleString('en-US')}+ ratings yet, ` +
        `so a Top ${params.size} would not be reliable. Try again later or choose a smaller list.`,
    );
  }

  return pool.slice(0, params.size).map((entry, index) => toRankingItem(entry, index + 1));
}
