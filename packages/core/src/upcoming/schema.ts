import { z } from 'zod';
import { SEASONS } from '../rankings/schema';

/** Fewest and most anime a poster shows; the dashboard table lists the whole season. */
export const MIN_UPCOMING_ITEMS = 3;
export const MAX_UPCOMING_ITEMS = 20;

export const upcomingItemSchema = z.object({
  malId: z.number().int(),
  /** Romaji title as listed on MyAnimeList. */
  title: z.string().min(1),
  titleEnglish: z.string().nullable(),
  /** What the poster shows as the main line; editable in the dashboard. */
  displayTitle: z.string().min(1),
  coverUrl: z.string().url().nullable(),
  /** Uppercase MAL media type, e.g. "TV" or "ONA". */
  type: z.string(),
  studio: z.string().nullable(),
  /** MAL genres for the chips on list cards. Defaults keep drafts made before this field parseable. */
  genres: z.array(z.string()).default([]),
  /** Wide AniList art behind the card; the cover (blurred) is used when absent. */
  bannerUrl: z.string().url().nullable().default(null),
  episodes: z.number().int().nullable(),
  members: z.number().int(),
  /** First air date in Japan: "2027-01-08", or partial ("2027-01", "2027") while unannounced. */
  startDate: z.string().nullable(),
  broadcast: z.object({ day: z.string(), time: z.string().nullable() }).nullable(),
  url: z.string().url(),
});
export type UpcomingItem = z.infer<typeof upcomingItemSchema>;

/** Stored in `Post.upcoming`: the season, the anime the user picked, and their data in poster order. */
export const upcomingSchema = z.object({
  year: z.number().int().min(1960).max(2100),
  season: z.enum(SEASONS),
  /** MAL ids picked for the poster; `items` holds them with fresh data, in premiere order. */
  malIds: z.array(z.number().int()).min(MIN_UPCOMING_ITEMS).max(MAX_UPCOMING_ITEMS),
  source: z.enum(['jikan', 'mal']).optional(),
  fetchedAt: z.string().optional(),
  items: z.array(upcomingItemSchema),
});
export type Upcoming = z.infer<typeof upcomingSchema>;
export type UpcomingParams = Pick<Upcoming, 'year' | 'season' | 'malIds'>;

export function parseUpcoming(json: unknown): Upcoming {
  return upcomingSchema.parse(json);
}
