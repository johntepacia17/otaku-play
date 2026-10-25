import { z } from 'zod';

export const animeCardSchema = z.object({
  malId: z.number().int(),
  url: z.string().url(),
  /** Romaji title as listed on MyAnimeList. */
  title: z.string().min(1),
  titleEnglish: z.string().nullable(),
  /** What the poster shows as the main line; editable in the dashboard. */
  displayTitle: z.string().min(1),
  type: z.string().nullable(),
  episodes: z.number().int().nullable(),
  year: z.number().int().nullable(),
  score: z.number().nullable(),
  scoredBy: z.number().int().nullable(),
  coverUrl: z.string().url().nullable(),
  /** At most three, so the chips fit on the poster. */
  genres: z.array(z.string()).max(3),
  studio: z.string().nullable(),
  /** MyAnimeList's synopsis, kept so Claude Code can read it. Never shown on the poster or in the caption. */
  synopsis: z.string().nullable(),
});
export type AnimeCard = z.infer<typeof animeCardSchema>;

/**
 * Stored in `Post.recommendation` for RECOMMENDATION posters. `liked` and `pick` stay null until the
 * build job has loaded them; `pickMalId` stays null until a pick was chosen ("pick for me").
 */
export const recommendationSchema = z.object({
  likedMalId: z.number().int().min(1),
  pickMalId: z.number().int().min(1).nullable(),
  liked: animeCardSchema.nullable(),
  pick: animeCardSchema.nullable(),
  /** How many MyAnimeList users recommend the pick to fans of the liked anime. */
  votes: z.number().int().nullable(),
  /** The MyAnimeList page for this recommendation pair. */
  recUrl: z.string().url().nullable(),
  /** Short summary of the pick, written in OtakuPlay's own words by Claude Code; null while pending. */
  summary: z.string().nullable(),
  fetchedAt: z.string().optional(),
});
export type Recommendation = z.infer<typeof recommendationSchema>;
export type RecommendationParams = Pick<Recommendation, 'likedMalId' | 'pickMalId'>;

export function parseRecommendation(json: unknown): Recommendation {
  return recommendationSchema.parse(json);
}

/** "Frieren → Mushishi" for post lists; null until the build job has loaded both anime. */
export function recommendationLabel(json: unknown): string | null {
  const parsed = recommendationSchema.safeParse(json);
  if (!parsed.success || !parsed.data.liked || !parsed.data.pick) return null;
  return `${parsed.data.liked.displayTitle} → ${parsed.data.pick.displayTitle}`;
}
