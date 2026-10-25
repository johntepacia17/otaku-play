import { AppError } from '../config/errors';
import { parseMalAnimeId } from '../recommendations/select';
import { MAX_LIST_ITEMS, MIN_LIST_ITEMS } from './schema';

/** MyAnimeList's adult rating: "Rx - Hentai" from Jikan, "rx" from the official API. */
export const isRestrictedRating = (rating: string | null | undefined) =>
  !!rating && /^rx\b/i.test(rating.trim());

/**
 * Reads the ids from pasted links and bare numbers (one per line, space or comma separated).
 * Duplicates keep their first position; anything that is not a MyAnimeList anime is reported.
 */
export function parseMalIdList(input: string): number[] {
  const seen = new Set<number>();
  for (const token of input.split(/[\s,]+/).filter(Boolean)) {
    const malId = parseMalAnimeId(token);
    if (malId === null) throw new AppError(`"${token}" is not a MyAnimeList anime link or id.`);
    seen.add(malId);
  }
  return [...seen];
}

/** Throws a message the dashboard can show when the list is too short or too long. */
export function assertListSize(malIds: readonly number[]) {
  if (malIds.length < MIN_LIST_ITEMS || malIds.length > MAX_LIST_ITEMS) {
    throw new AppError(
      `A list needs ${MIN_LIST_ITEMS}-${MAX_LIST_ITEMS} anime; this one has ${malIds.length}.`,
    );
  }
}
