import { z } from 'zod';

export const SEASONS = ['winter', 'spring', 'summer', 'fall'] as const;
export type Season = (typeof SEASONS)[number];

export const RANKING_TYPES = ['tv', 'ona'] as const;
export type RankingType = (typeof RANKING_TYPES)[number];

export const rankingItemSchema = z.object({
  rank: z.number().int().min(1),
  malId: z.number().int(),
  /** Romaji title as listed on MyAnimeList. */
  title: z.string().min(1),
  titleEnglish: z.string().nullable(),
  /** What the poster shows as the main line; editable in the dashboard. */
  displayTitle: z.string().min(1),
  score: z.number(),
  scoredBy: z.number().int(),
  coverUrl: z.string().url().nullable(),
  type: z.string(),
  studio: z.string().nullable(),
  url: z.string().url(),
  /** Weekly charts: score change since last week; null when there is no earlier week or the anime is new. */
  delta: z.number().nullable().default(null),
  /** Weekly charts: places moved since last week (positive = up, negative = down); null when new or no earlier week. */
  rankChange: z.number().int().nullable().default(null),
  /** Weekly charts: "first-ep" for anime that premiered in the last 7 days. */
  badge: z.enum(['first-ep']).nullable().default(null),
});
export type RankingItem = z.infer<typeof rankingItemSchema>;

/** Stored in `Post.ranking` for RANKING posters: the season parameters plus the ranked items. */
export const rankingSchema = z.object({
  year: z.number().int().min(1960).max(2100),
  season: z.enum(SEASONS),
  types: z.array(z.enum(RANKING_TYPES)).min(1),
  size: z.union([z.literal(5), z.literal(10)]),
  /** "season" ranks a whole season once; "weekly" is the recurring chart with week-over-week changes. */
  kind: z.enum(['season', 'weekly']).default('season'),
  /** Weekly: the week of the season (1 = the week the season starts). Pinned when the draft is created. */
  week: z.number().int().min(1).optional(),
  /** Weekly: the date the chart is for (ISO). Pinned when the draft is created so a refresh never shifts it. */
  asOf: z.string().optional(),
  /** Weekly: leave out sequels and spin-offs. */
  excludeSequels: z.boolean().default(false),
  /** Weekly: how many weeks in a row the current #1 has been #1. */
  weeksAtTop: z.number().int().min(1).optional(),
  /** Weekly: score of every eligible anime, so next week can show a change for shows that climb in from outside the list. */
  pool: z.array(z.object({ malId: z.number().int(), score: z.number() })).optional(),
  /** Weekly: MAL ids already confirmed not to be sequels, so refreshes skip the relation lookups. */
  originals: z.array(z.number().int()).optional(),
  source: z.enum(['jikan', 'mal']).optional(),
  fetchedAt: z.string().optional(),
  items: z.array(rankingItemSchema),
});
export type Ranking = z.infer<typeof rankingSchema>;
export type RankingParams = Pick<Ranking, 'year' | 'season' | 'types' | 'size'> &
  Partial<Pick<Ranking, 'kind' | 'week' | 'asOf' | 'excludeSequels'>>;

export function parseRanking(json: unknown): Ranking {
  return rankingSchema.parse(json);
}
