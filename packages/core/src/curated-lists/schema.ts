import { z } from 'zod';
import { animeCardSchema } from '../recommendations/schema';

/** Curated lists: one anime per full page. */
export const LIST_PAGE_SIZE = 1;
/** Upcoming-season sets share the list layout but keep four compact cards per page. */
export const UPCOMING_PAGE_SIZE = 4;
export const MIN_LIST_ITEMS = 3;
export const MAX_LIST_ITEMS = 20;

/**
 * One anime in a list: the shared card plus the wide AniList banner used as the card background.
 * The banner is optional so lists stored before banners existed still parse.
 */
export const curatedListItemSchema = animeCardSchema.extend({
  bannerUrl: z.string().url().nullable().optional(),
  /** The art that fills this anime's page; chosen so it differs from art used in earlier lists. */
  artUrl: z.string().url().nullable().optional(),
});
export type CuratedListItem = z.infer<typeof curatedListItemSchema>;

/**
 * Stored in `Post.curatedList` for CURATED_LIST posters. `malIds` is the order the user picked;
 * `items` stays empty until the build job has loaded them from MyAnimeList.
 */
export const curatedListSchema = z.object({
  malIds: z.array(z.number().int().min(1)).min(MIN_LIST_ITEMS).max(MAX_LIST_ITEMS),
  items: z.array(curatedListItemSchema).max(MAX_LIST_ITEMS),
  /** Short intro for the caption, written in OtakuPlay's own words by Claude Code; null while pending. */
  intro: z.string().nullable(),
  fetchedAt: z.string().optional(),
});
export type CuratedList = z.infer<typeof curatedListSchema>;

export interface CuratedListParams {
  headline: string;
  highlight: string | null;
  tag: string;
  malIds: number[];
}

/** Cover page plus one page per `LIST_PAGE_SIZE` anime. */
export const listPageCount = (itemCount: number, pageSize: number = LIST_PAGE_SIZE) =>
  1 + Math.ceil(itemCount / pageSize);

/** The anime shown on list page `page` (1-based; page 0 is the cover and shows none). */
export function pageItems<T>(items: readonly T[], page: number, pageSize: number = LIST_PAGE_SIZE): T[] {
  if (page < 1) return [];
  return items.slice((page - 1) * pageSize, page * pageSize);
}

export function parseCuratedList(json: unknown): CuratedList {
  return curatedListSchema.parse(json);
}

/** "Anime you should watch alone" for post lists; null while the draft has no headline. */
export function curatedListLabel(headline: string | null, json: unknown): string | null {
  const parsed = curatedListSchema.safeParse(json);
  if (!headline || !parsed.success) return null;
  return `${headline} (${parsed.data.malIds.length} titles)`;
}
