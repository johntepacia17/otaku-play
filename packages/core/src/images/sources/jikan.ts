import { z } from 'zod';
import { AppError } from '../../config/errors';
import { SEASONS, type RankingType, type Season } from '../../rankings/schema';
import type { SeasonEntry } from '../../rankings/types';
import type {
  AnimeDetails,
  AnimeSearchHit,
  RecommendationEntry,
} from '../../recommendations/types';

const BASE = 'https://api.jikan.moe/v4';

const picturesSchema = z.object({
  data: z.array(
    z.object({
      jpg: z.object({ image_url: z.string().nullable(), large_image_url: z.string().nullable() }),
      webp: z
        .object({ image_url: z.string().nullable(), large_image_url: z.string().nullable() })
        .optional(),
    }),
  ),
});

const seasonSchema = z.object({
  pagination: z.object({ has_next_page: z.boolean() }),
  data: z.array(
    z.object({
      mal_id: z.number(),
      url: z.string(),
      title: z.string(),
      title_english: z.string().nullish(),
      type: z.string().nullish(),
      score: z.number().nullish(),
      scored_by: z.number().nullish(),
      season: z.string().nullish(),
      year: z.number().nullish(),
      images: z
        .object({
          jpg: z.object({
            large_image_url: z.string().nullish(),
            image_url: z.string().nullish(),
          }),
        })
        .optional(),
      studios: z.array(z.object({ name: z.string() })).optional(),
      genres: z.array(z.object({ name: z.string() })).optional(),
      episodes: z.number().nullish(),
      members: z.number().nullish(),
      airing: z.boolean().nullish(),
      aired: z
        .object({
          prop: z.object({
            from: z.object({
              year: z.number().nullish(),
              month: z.number().nullish(),
              day: z.number().nullish(),
            }),
          }),
        })
        .optional(),
      broadcast: z.object({ day: z.string().nullish(), time: z.string().nullish() }).nullish(),
    }),
  ),
});

const relationsSchema = z.object({ data: z.array(z.object({ relation: z.string() })) });

/** Jikan's relation names that make an anime a sequel or spin-off rather than an original. */
const SEQUEL_RELATIONS = new Set(['prequel', 'parent story', 'alternative version']);

const imagesSchema = z
  .object({
    jpg: z.object({
      large_image_url: z.string().nullish(),
      image_url: z.string().nullish(),
    }),
  })
  .optional();

const animeSchema = z.object({
  data: z.object({
    mal_id: z.number(),
    url: z.string(),
    title: z.string(),
    title_english: z.string().nullish(),
    type: z.string().nullish(),
    episodes: z.number().nullish(),
    score: z.number().nullish(),
    scored_by: z.number().nullish(),
    year: z.number().nullish(),
    aired: z
      .object({
        prop: z.object({
          from: z.object({
            year: z.number().nullish(),
            month: z.number().nullish(),
            day: z.number().nullish(),
          }),
        }),
      })
      .optional(),
    synopsis: z.string().nullish(),
    images: imagesSchema,
    genres: z.array(z.object({ name: z.string() })).optional(),
    studios: z.array(z.object({ name: z.string() })).optional(),
    rating: z.string().nullish(),
  }),
});

const recommendationsSchema = z.object({
  data: z.array(
    z.object({
      entry: z.object({
        mal_id: z.number(),
        url: z.string(),
        title: z.string(),
        images: imagesSchema,
      }),
      url: z.string().nullish(),
      votes: z.number().nullish(),
    }),
  ),
});

const searchSchema = z.object({
  data: z.array(
    z.object({
      mal_id: z.number(),
      title: z.string(),
      title_english: z.string().nullish(),
      type: z.string().nullish(),
      score: z.number().nullish(),
      year: z.number().nullish(),
      aired: z
        .object({ prop: z.object({ from: z.object({ year: z.number().nullish() }) }) })
        .optional(),
      images: imagesSchema,
    }),
  ),
});

/**
 * Jikan sometimes reports an upstream failure inside an HTTP 200, as `{"status":500,"type":"UpstreamException",…}`
 * with no `data`. Give such a response its real status so it is retried and reported like any other 5xx.
 */
async function withEnvelopeStatus(res: Response): Promise<Response> {
  if (!res.ok || res.status === 204) return res;
  const text = await res.text();
  let status = res.status;
  try {
    const body: unknown = JSON.parse(text);
    if (typeof body === 'object' && body !== null && !('data' in body) && 'status' in body) {
      const reported = Number(body.status);
      if (reported >= 400 && reported <= 599) status = reported;
    }
  } catch {
    // Not JSON: leave it to the caller's own parsing to report.
  }
  return new Response(text, { status, headers: res.headers });
}

/** "2006-10-03" from Jikan's split air date; partial dates ("2006-10", "2006") when that is all MyAnimeList knows. */
function premiereDate(
  from: { year?: number | null; month?: number | null; day?: number | null } | undefined,
): string | null {
  if (!from?.year) return null;
  if (!from.month) return String(from.year);
  const two = (n: number) => String(n).padStart(2, '0');
  const month = `${from.year}-${two(from.month)}`;
  return from.day ? `${month}-${two(from.day)}` : month;
}

/** Jikan writes the weekday as "Fridays"; the rest of the app uses lowercase singular ("friday"). */
function broadcastOf(
  broadcast: { day?: string | null; time?: string | null } | null | undefined,
): { day: string; time: string | null } | null {
  const day = broadcast?.day?.trim().toLowerCase().replace(/s$/, '');
  return day ? { day, time: broadcast?.time?.trim() || null } : null;
}

const coverOf = (images: z.infer<typeof imagesSchema>) =>
  images?.jpg.large_image_url ?? images?.jpg.image_url ?? null;

/** A season has roughly 60-100 TV anime at 25 per page; the cap only guards against a runaway loop. */
const MAX_SEASON_PAGES = 12;

export class JikanClient {
  private lastRequestAt = 0;

  constructor(private readonly fetchImpl: typeof fetch = fetch) {}

  /** Official MAL pictures for a title (covers / promo art uploaded by the community). */
  async pictures(malId: number, type: 'anime' | 'manga' = 'anime'): Promise<string[]> {
    const res = await this.getWithRetry(`${BASE}/${type}/${malId}/pictures`);
    if (res.status === 404) return [];
    if (!res.ok) throw new AppError(`Jikan responded ${res.status}`);

    const parsed = picturesSchema.safeParse(await res.json());
    if (!parsed.success) throw new AppError('Unexpected Jikan response shape', parsed.error);
    return parsed.data.data
      .map((p) => p.jpg.large_image_url ?? p.jpg.image_url)
      .filter((url): url is string => !!url);
  }

  /** Every anime of a season for the given media types, with MAL scores (one request per page of 25). */
  async season(year: number, season: Season, types: RankingType[]): Promise<SeasonEntry[]> {
    const entries: SeasonEntry[] = [];
    for (const type of types) {
      for (let page = 1; page <= MAX_SEASON_PAGES; page++) {
        const url = `${BASE}/seasons/${year}/${season}?filter=${type}&sfw=true&limit=25&page=${page}`;
        const res = await this.getWithRetry(url);
        if (res.status === 404) break;
        if (!res.ok) {
          throw new AppError(`Jikan responded ${res.status} while loading ${season} ${year}`);
        }

        const parsed = seasonSchema.safeParse(await res.json());
        if (!parsed.success) throw new AppError('Unexpected Jikan response shape', parsed.error);
        for (const item of parsed.data.data) {
          entries.push({
            malId: item.mal_id,
            url: item.url,
            title: item.title,
            titleEnglish: item.title_english?.trim() || null,
            type: item.type?.toLowerCase() ?? null,
            score: item.score ?? null,
            scoredBy: item.scored_by ?? null,
            coverUrl: item.images?.jpg.large_image_url ?? item.images?.jpg.image_url ?? null,
            studio: item.studios?.[0]?.name ?? null,
            genres: (item.genres ?? []).map((genre) => genre.name),
            season: SEASONS.find((name) => name === item.season) ?? null,
            year: item.year ?? null,
            startDate: premiereDate(item.aired?.prop.from),
            broadcast: broadcastOf(item.broadcast),
            members: item.members ?? null,
            episodes: item.episodes || null,
            airing: item.airing ?? null,
          });
        }
        if (!parsed.data.pagination.has_next_page) break;
      }
    }
    return entries;
  }

  /** True when MyAnimeList lists a prequel, parent story or alternative version for the anime. */
  async isSequel(malId: number): Promise<boolean> {
    const res = await this.getWithRetry(`${BASE}/anime/${malId}/relations`);
    if (res.status === 404) return false;
    if (!res.ok) throw new AppError(`Jikan responded ${res.status} while loading relations`);

    const parsed = relationsSchema.safeParse(await res.json());
    if (!parsed.success) throw new AppError('Unexpected Jikan response shape', parsed.error);
    return parsed.data.data.some((relation) =>
      SEQUEL_RELATIONS.has(relation.relation.toLowerCase()),
    );
  }

  /** One anime with its MAL score, premiere year, genres and synopsis. Null when MyAnimeList has no such id. */
  async anime(malId: number): Promise<AnimeDetails | null> {
    const res = await this.getWithRetry(`${BASE}/anime/${malId}`);
    if (res.status === 404) return null;
    if (!res.ok) throw new AppError(`Jikan responded ${res.status} while loading anime ${malId}`);

    const parsed = animeSchema.safeParse(await res.json());
    if (!parsed.success) throw new AppError('Unexpected Jikan response shape', parsed.error);
    const item = parsed.data.data;
    return {
      malId: item.mal_id,
      url: item.url,
      title: item.title,
      titleEnglish: item.title_english?.trim() || null,
      type: item.type?.toUpperCase() ?? null,
      episodes: item.episodes ?? null,
      score: item.score ?? null,
      scoredBy: item.scored_by ?? null,
      year: item.year ?? item.aired?.prop.from.year ?? null,
      startDate: premiereDate(item.aired?.prop.from),
      synopsis: item.synopsis?.trim() || null,
      coverUrl: coverOf(item.images),
      genres: (item.genres ?? []).map((genre) => genre.name),
      studio: item.studios?.[0]?.name ?? null,
      rating: item.rating?.trim() || null,
    };
  }

  /** What MyAnimeList users recommend to fans of an anime, most-recommended first. Empty when there are none. */
  async recommendations(malId: number): Promise<RecommendationEntry[]> {
    const res = await this.getWithRetry(`${BASE}/anime/${malId}/recommendations`);
    if (res.status === 404) return [];
    if (!res.ok) {
      throw new AppError(
        `Jikan responded ${res.status} while loading recommendations for ${malId}`,
      );
    }

    const parsed = recommendationsSchema.safeParse(await res.json());
    if (!parsed.success) throw new AppError('Unexpected Jikan response shape', parsed.error);
    return parsed.data.data
      .map((item) => ({
        malId: item.entry.mal_id,
        title: item.entry.title,
        coverUrl: coverOf(item.entry.images),
        url: item.entry.url,
        recUrl: item.url ?? null,
        votes: item.votes ?? 0,
      }))
      .sort((a, b) => b.votes - a.votes || a.malId - b.malId);
  }

  /** Title search for the dashboard's "If you liked…" box. */
  async searchAnime(query: string, limit = 8): Promise<AnimeSearchHit[]> {
    const url = `${BASE}/anime?q=${encodeURIComponent(query)}&limit=${limit}&sfw=true`;
    const res = await this.getWithRetry(url);
    if (!res.ok) throw new AppError(`Jikan responded ${res.status} while searching for "${query}"`);

    const parsed = searchSchema.safeParse(await res.json());
    if (!parsed.success) throw new AppError('Unexpected Jikan response shape', parsed.error);
    return parsed.data.data.map((item) => ({
      malId: item.mal_id,
      title: item.title,
      titleEnglish: item.title_english?.trim() || null,
      year: item.year ?? item.aired?.prop.from.year ?? null,
      type: item.type?.toUpperCase() ?? null,
      score: item.score ?? null,
      coverUrl: coverOf(item.images),
    }));
  }

  /** Jikan is a free community API; retry transient 429/5xx responses with backoff. */
  private async getWithRetry(url: string, attempts = 3): Promise<Response> {
    let res: Response | undefined;
    for (let attempt = 1; attempt <= attempts; attempt++) {
      await this.throttle();
      res = await withEnvelopeStatus(
        await this.fetchImpl(url, { signal: AbortSignal.timeout(15_000) }),
      );
      if (res.status !== 429 && res.status < 500) break;
      if (attempt < attempts) await new Promise((r) => setTimeout(r, attempt * 1500));
    }
    return res!;
  }

  /** Jikan allows ~3 requests/second; keep a safe gap. */
  private async throttle(): Promise<void> {
    const wait = this.lastRequestAt + 400 - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    this.lastRequestAt = Date.now();
  }
}
