import { z } from 'zod';
import { AppError } from '../config/errors';
import type { AnimeDetails, AnimeLookup, AnimeSearchHit, RecommendationEntry } from './types';

const BASE = 'https://api.myanimelist.net/v2';
const DETAIL_FIELDS =
  'id,title,main_picture,alternative_titles,start_date,start_season,synopsis,mean,num_scoring_users,media_type,num_episodes,genres,studios,rating';
const SEARCH_FIELDS = 'alternative_titles,start_date,start_season,media_type,mean,main_picture';

const pictureSchema = z
  .object({ medium: z.string().nullish(), large: z.string().nullish() })
  .nullish();

const searchNodeSchema = z.object({
  id: z.number(),
  title: z.string(),
  main_picture: pictureSchema,
  alternative_titles: z.object({ en: z.string().nullish() }).nullish(),
  start_date: z.string().nullish(),
  start_season: z.object({ year: z.number() }).nullish(),
  media_type: z.string().nullish(),
  mean: z.number().nullish(),
});

const detailSchema = searchNodeSchema.extend({
  synopsis: z.string().nullish(),
  num_scoring_users: z.number().nullish(),
  num_episodes: z.number().nullish(),
  genres: z.array(z.object({ name: z.string() })).nullish(),
  studios: z.array(z.object({ name: z.string() })).nullish(),
  rating: z.string().nullish(),
});

const recommendationsSchema = z.object({
  recommendations: z
    .array(
      z.object({
        node: z.object({ id: z.number(), title: z.string(), main_picture: pictureSchema }),
        num_recommendations: z.number().nullish(),
      }),
    )
    .nullish(),
});

const searchSchema = z.object({ data: z.array(z.object({ node: searchNodeSchema })) });

const coverOf = (picture: z.infer<typeof pictureSchema>) =>
  picture?.large ?? picture?.medium ?? null;

/** "2005-10-23", "2005-10" or "2005" -> 2005. */
const yearOf = (node: z.infer<typeof searchNodeSchema>) => {
  const fromDate = Number(node.start_date?.slice(0, 4));
  return node.start_season?.year ?? (Number.isInteger(fromDate) && fromDate > 0 ? fromDate : null);
};

/** MAL says "tv", "tv_special", "unknown"; Jikan says "TV", "TV Special". Match Jikan's, uppercase. */
const typeOf = (mediaType: string | null | undefined) =>
  !mediaType || mediaType === 'unknown' ? null : mediaType.replace(/_/g, ' ').toUpperCase();

/** Official MyAnimeList API v2 (needs a free client id from myanimelist.net/apiconfig). */
export class MalAnimeApi implements AnimeLookup {
  constructor(
    private readonly clientId: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async anime(malId: number): Promise<AnimeDetails | null> {
    const res = await this.get(`/anime/${malId}?fields=${DETAIL_FIELDS}`);
    if (res.status === 404) return null;
    if (!res.ok) throw new AppError(`MyAnimeList API responded ${res.status}`);

    const parsed = detailSchema.safeParse(await res.json());
    if (!parsed.success) {
      throw new AppError('Unexpected MyAnimeList API response shape', parsed.error);
    }
    const node = parsed.data;
    return {
      malId: node.id,
      url: `https://myanimelist.net/anime/${node.id}`,
      title: node.title,
      titleEnglish: node.alternative_titles?.en?.trim() || null,
      type: typeOf(node.media_type),
      // MAL reports 0 episodes while the count is unknown.
      episodes: node.num_episodes || null,
      score: node.mean ?? null,
      scoredBy: node.num_scoring_users ?? null,
      year: yearOf(node),
      startDate: node.start_date?.trim() || null,
      synopsis: node.synopsis?.trim() || null,
      coverUrl: coverOf(node.main_picture),
      genres: (node.genres ?? []).map((genre) => genre.name),
      studio: node.studios?.[0]?.name ?? null,
      rating: node.rating?.trim() || null,
    };
  }

  async recommendations(malId: number): Promise<RecommendationEntry[]> {
    const res = await this.get(`/anime/${malId}?fields=recommendations`);
    if (res.status === 404) return [];
    if (!res.ok) throw new AppError(`MyAnimeList API responded ${res.status}`);

    const parsed = recommendationsSchema.safeParse(await res.json());
    if (!parsed.success) {
      throw new AppError('Unexpected MyAnimeList API response shape', parsed.error);
    }
    return (parsed.data.recommendations ?? [])
      .map(({ node, num_recommendations }) => ({
        malId: node.id,
        title: node.title,
        coverUrl: coverOf(node.main_picture),
        url: `https://myanimelist.net/anime/${node.id}`,
        recUrl: null, // the API does not expose the page of a single pair
        votes: num_recommendations ?? 0,
      }))
      .sort((a, b) => b.votes - a.votes || a.malId - b.malId);
  }

  async searchAnime(query: string, limit = 8): Promise<AnimeSearchHit[]> {
    const res = await this.get(
      `/anime?q=${encodeURIComponent(query)}&limit=${limit}&fields=${SEARCH_FIELDS}`,
    );
    if (!res.ok) throw new AppError(`MyAnimeList API responded ${res.status}`);

    const parsed = searchSchema.safeParse(await res.json());
    if (!parsed.success) {
      throw new AppError('Unexpected MyAnimeList API response shape', parsed.error);
    }
    return parsed.data.data.map(({ node }) => ({
      malId: node.id,
      title: node.title,
      titleEnglish: node.alternative_titles?.en?.trim() || null,
      year: yearOf(node),
      type: typeOf(node.media_type),
      score: node.mean ?? null,
      coverUrl: coverOf(node.main_picture),
    }));
  }

  /** The client id is a credential: paths are always joined onto the MAL API host, never a caller's URL. */
  private get(path: string): Promise<Response> {
    return this.fetchImpl(`${BASE}${path}`, {
      headers: { 'X-MAL-CLIENT-ID': this.clientId },
      signal: AbortSignal.timeout(15_000),
    });
  }
}
