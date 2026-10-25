import { z } from 'zod';
import { animeCardSchema } from '../recommendations/schema';

/**
 * Stored in `Post.anniversary` for ANNIVERSARY posters ("20 years ago today, X premiered"). `anime` and
 * `premiered` stay null until the build job has loaded the anime from MyAnimeList.
 */
export const anniversarySchema = z.object({
  malId: z.number().int().min(1),
  /** The day the post is for, "YYYY-MM-DD". Its month and day are the premiere's month and day. */
  forDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  anime: animeCardSchema.nullable(),
  /** Full premiere date as MyAnimeList lists it, "YYYY-MM-DD"; null until built. */
  premiered: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable(),
  /** Short nostalgic blurb about the anime, written in OtakuPlay's own words by Claude Code; null while pending. */
  summary: z.string().nullable(),
  fetchedAt: z.string().optional(),
});
export type Anniversary = z.infer<typeof anniversarySchema>;
export type AnniversaryParams = Pick<Anniversary, 'malId' | 'forDate'>;

export function parseAnniversary(json: unknown): Anniversary {
  return anniversarySchema.parse(json);
}
