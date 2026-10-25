import type { PrismaClient } from '@otakuplay/db';
import { AppError } from '../config/errors';
import { rankingSchema, type Ranking, type RankingItem, type Season } from './schema';
import { rankedPool, seasonLabel, toRankingItem } from './select';
import type { SeasonEntry } from './types';

/** Weekly charts run in the first weeks of a season, when few anime have 1,000 votes; 300 is still a real signal. */
export const WEEKLY_MIN_SCORED_BY = 300;

const DAY_MS = 86_400_000;
const WEEK_MS = 7 * DAY_MS;
const SEASON_BY_QUARTER: Season[] = ['winter', 'spring', 'summer', 'fall'];

/** The season `now` falls in. Unlike `currentOrLastSeason` there is no grace period: a weekly chart covers what airs now. */
export function currentSeason(now: Date): { year: number; season: Season } {
  return {
    year: now.getUTCFullYear(),
    season: SEASON_BY_QUARTER[Math.floor(now.getUTCMonth() / 3)]!,
  };
}

/** Week of the season, counted from the first day of its quarter (Oct 1-7 is week 1, Oct 8-14 week 2). */
export function seasonWeek(asOf: Date): number {
  const quarterStart = Date.UTC(asOf.getUTCFullYear(), Math.floor(asOf.getUTCMonth() / 3) * 3, 1);
  return Math.floor((asOf.getTime() - quarterStart) / WEEK_MS) + 1;
}

const round2 = (value: number) => Math.round(value * 100) / 100;

/** True when the anime's first episode aired in the 7 days up to `asOf`. Partial dates ("2026-10") never count. */
function premieredThisWeek(startDate: string | null, asOf: Date): boolean {
  if (!startDate || !/^\d{4}-\d{2}-\d{2}$/.test(startDate)) return false;
  const age = asOf.getTime() - Date.parse(`${startDate}T00:00:00Z`);
  return age >= 0 && age < WEEK_MS;
}

export interface WeeklyBuildInput {
  entries: SeasonEntry[];
  /** The draft being built: season, types, size, sequel setting and the originals found on earlier builds. */
  params: Pick<Ranking, 'year' | 'season' | 'types' | 'size' | 'excludeSequels' | 'originals'>;
  /** Last week's chart, when there is one; the source of every score change and of "weeks at #1". */
  previous: Ranking | null;
  asOf: Date;
  /** Needed (and only called) when sequels are excluded. */
  isSequel?: (malId: number) => Promise<boolean>;
  /** Pause between relation lookups; Jikan allows about three requests a second. Injectable for tests. */
  lookupDelayMs?: number;
}

export interface WeeklyBuild {
  items: RankingItem[];
  pool: { malId: number; score: number }[];
  originals: number[];
  weeksAtTop: number;
}

/** Ranks the airing anime of the season and works out each one's change since last week. */
export async function buildWeekly(input: WeeklyBuildInput): Promise<WeeklyBuild> {
  const { params, previous, asOf } = input;
  const ranked = rankedPool(input.entries, {
    ...params,
    minScoredBy: WEEKLY_MIN_SCORED_BY,
    airingOnly: true,
  });

  let picked = ranked.slice(0, params.size);
  const originals = new Set(params.originals ?? []);
  if (params.excludeSequels) {
    if (!input.isSequel) throw new Error('Excluding sequels needs a relation source');
    picked = [];
    let lookedUp = false;
    for (const entry of ranked) {
      if (picked.length >= params.size) break;
      if (!originals.has(entry.malId)) {
        if (lookedUp && (input.lookupDelayMs ?? 0) > 0) {
          await new Promise((resolve) => setTimeout(resolve, input.lookupDelayMs));
        }
        lookedUp = true;
        if (await input.isSequel(entry.malId)) continue;
        originals.add(entry.malId);
      }
      picked.push(entry);
    }
  }

  if (picked.length < params.size) {
    throw new AppError(
      `Only ${picked.length} airing ${seasonLabel(params)} anime${params.excludeSequels ? ' that are not sequels' : ''} ` +
        `have ${WEEKLY_MIN_SCORED_BY}+ ratings yet, so a Top ${params.size} would not be reliable. Try again later or choose a smaller list.`,
    );
  }

  const before = new Map((previous?.pool ?? []).map((entry) => [entry.malId, entry.score]));
  // Last week's places. The pool holds every eligible anime in score order; on the no-sequels chart only the
  // originals found by then count, so a place there means the same thing as on the chart that was posted.
  const lastOriginals = previous?.excludeSequels ? new Set(previous.originals ?? []) : null;
  const lastRank = new Map(
    (previous?.pool ?? [])
      .filter((entry) => !lastOriginals || lastOriginals.has(entry.malId))
      .map((entry, index) => [entry.malId, index + 1] as const),
  );
  const items = picked.map((entry, index) => {
    const item = toRankingItem(entry, index + 1);
    const last = before.get(entry.malId);
    const lastPlace = lastRank.get(entry.malId);
    return {
      ...item,
      delta: last === undefined ? null : round2(entry.score! - last),
      rankChange: lastPlace === undefined ? null : lastPlace - (index + 1),
      badge: premieredThisWeek(entry.startDate, asOf) ? ('first-ep' as const) : null,
    };
  });

  const sameLeader = previous?.items[0]?.malId === items[0]!.malId;
  return {
    items,
    pool: ranked.map((entry) => ({ malId: entry.malId, score: entry.score! })),
    originals: [...originals],
    weeksAtTop: sameLeader ? (previous?.weeksAtTop ?? 1) + 1 : 1,
  };
}

/** The weekly rankings made so far for a season, newest first. Unparseable or non-weekly posts are skipped. */
async function weeklyRankings(db: PrismaClient, year: number, season: Season) {
  const posts = await db.post.findMany({
    where: { template: 'RANKING' },
    orderBy: { createdAt: 'desc' },
    take: 100,
    select: { id: true, status: true, ranking: true },
  });
  return posts.flatMap((post) => {
    const parsed = rankingSchema.safeParse(post.ranking);
    return parsed.success &&
      parsed.data.kind === 'weekly' &&
      parsed.data.year === year &&
      parsed.data.season === season &&
      parsed.data.asOf
      ? [{ id: post.id, status: post.status, ranking: parsed.data }]
      : [];
  });
}

/**
 * Last week's chart for the same variant (sequels excluded or not): the newest weekly ranking made 5 to 13
 * days before `asOf`. Drafts that were rejected still count; their scores are a valid snapshot.
 */
export async function findPreviousWeek(
  db: PrismaClient,
  params: Pick<Ranking, 'year' | 'season' | 'types' | 'excludeSequels'>,
  asOf: Date,
): Promise<Ranking | null> {
  const found = (await weeklyRankings(db, params.year, params.season)).find(({ ranking }) => {
    const days = (asOf.getTime() - Date.parse(ranking.asOf!)) / DAY_MS;
    return (
      days >= 5 &&
      days <= 13 &&
      ranking.excludeSequels === params.excludeSequels &&
      ranking.types.join() === params.types.join() &&
      !!ranking.pool
    );
  });
  return found?.ranking ?? null;
}

/** The weekly draft of this variant already made for the week, if any, so the schedule never doubles up. */
export async function findWeeklyDraft(
  db: PrismaClient,
  params: Pick<Ranking, 'year' | 'season' | 'excludeSequels'> & { week: number },
): Promise<{ id: string; status: string } | null> {
  const found = (await weeklyRankings(db, params.year, params.season)).find(
    ({ ranking }) =>
      ranking.week === params.week && ranking.excludeSequels === params.excludeSequels,
  );
  return found ? { id: found.id, status: found.status } : null;
}
