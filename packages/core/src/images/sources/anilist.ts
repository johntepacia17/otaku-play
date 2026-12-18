import { z } from 'zod';
import { AppError } from '../../config/errors';

const ENDPOINT = 'https://graphql.anilist.co';

const QUERY = `
query ($search: String, $idMal: Int, $type: MediaType) {
  Media(search: $search, idMal: $idMal, type: $type, sort: SEARCH_MATCH) {
    id
    idMal
    title { romaji english native }
    synonyms
    format
    seasonYear
    studios(isMain: true) { nodes { name } }
    coverImage { extraLarge large }
    bannerImage
  }
}`;

const mediaSchema = z.object({
  id: z.number(),
  idMal: z.number().nullable(),
  title: z.object({
    romaji: z.string().nullable(),
    english: z.string().nullable(),
    native: z.string().nullable(),
  }),
  synonyms: z.array(z.string()),
  format: z.string().nullable(),
  seasonYear: z.number().nullable(),
  studios: z.object({ nodes: z.array(z.object({ name: z.string() })) }),
  coverImage: z.object({ extraLarge: z.string().nullable(), large: z.string().nullable() }),
  bannerImage: z.string().nullable(),
});

const responseSchema = z.object({ data: z.object({ Media: mediaSchema.nullable() }) });

export interface AnimeArtwork {
  anilistId: number;
  malId: number | null;
  title: string;
  format: string | null;
  year: number | null;
  studio: string | null;
  /** Portrait cover art (usually ~460x650). */
  coverUrl: string | null;
  /** Wide banner (often 1900px wide but very short; crops poorly into 4:5). */
  bannerUrl: string | null;
}

export interface AnimeLookupQuery {
  search?: string;
  malId?: number;
  type?: 'ANIME' | 'MANGA';
}

export class AniListClient {
  constructor(private readonly fetchImpl: typeof fetch = fetch) {}

  /** Finds a title by name or MAL id. Returns null when AniList has no match. */
  async lookup({ search, malId, type = 'ANIME' }: AnimeLookupQuery): Promise<AnimeArtwork | null> {
    if (!search && !malId) throw new AppError('AniList lookup needs a search term or MAL id');
    const res = await this.fetchImpl(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ query: QUERY, variables: { search, idMal: malId, type } }),
      signal: AbortSignal.timeout(15_000),
    });
    // AniList answers 404 when Media(...) matches nothing.
    if (res.status === 404) return null;
    if (!res.ok) throw new AppError(`AniList responded ${res.status}`);

    const parsed = responseSchema.safeParse(await res.json());
    if (!parsed.success) throw new AppError('Unexpected AniList response shape', parsed.error);
    const media = parsed.data.data.Media;
    if (!media) return null;

    return {
      anilistId: media.id,
      malId: media.idMal,
      title: media.title.english ?? media.title.romaji ?? media.title.native ?? 'Unknown',
      format: media.format,
      year: media.seasonYear,
      studio: media.studios.nodes[0]?.name ?? null,
      coverUrl: media.coverImage.extraLarge ?? media.coverImage.large,
      bannerUrl: media.bannerImage,
    };
  }

  /**
   * TV anime that premiered on a calendar day in any year, most popular first. Only the first season
   * counts: anything with an anime prequel is dropped. Entries without a MAL id or a
   * complete start date are dropped (the poster needs both). AniList can be a day off for premieres near
   * midnight in Japan, so the caller confirms the date against MyAnimeList before posting.
   */
  async premieredOn(month: number, day: number, limit = 30): Promise<PremiereCandidate[]> {
    if (
      !Number.isInteger(month) ||
      month < 1 ||
      month > 12 ||
      !Number.isInteger(day) ||
      day < 1 ||
      day > 31
    ) {
      throw new AppError(`Not a calendar day: ${month}/${day}`);
    }
    const two = (n: number) => String(n).padStart(2, '0');
    const res = await this.fetchImpl(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        query: PREMIERED_QUERY,
        variables: { pattern: `%${two(month)}${two(day)}`, perPage: PREMIERE_PAGE_SIZE },
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new AppError(`AniList responded ${res.status}`);

    const parsed = premieredSchema.safeParse(await res.json());
    if (!parsed.success) throw new AppError('Unexpected AniList response shape', parsed.error);

    const candidates: PremiereCandidate[] = [];
    for (const media of parsed.data.data.Page.media) {
      const { year, month: m, day: d } = media.startDate;
      if (!media.idMal || !year || !m || !d) continue;
      // A prequel means this is season 2 or later (or a continuation); only the first one is an anniversary.
      const isSequel = (media.relations?.edges ?? []).some(
        (edge) => edge.relationType === 'PREQUEL' && edge.node?.type === 'ANIME',
      );
      if (isSequel) continue;
      candidates.push({
        anilistId: media.id,
        malId: media.idMal,
        title: media.title.romaji ?? media.title.english ?? 'Unknown',
        titleEnglish: media.title.english?.trim() || null,
        format: media.format,
        episodes: media.episodes,
        popularity: media.popularity ?? 0,
        startDate: { year, month: m, day: d },
        coverUrl: media.coverImage.extraLarge ?? media.coverImage.large,
        bannerUrl: media.bannerImage,
      });
    }
    return candidates.slice(0, limit);
  }
}

const PREMIERED_QUERY = `
query ($pattern: String, $perPage: Int) {
  Page(perPage: $perPage) {
    media(type: ANIME, startDate_like: $pattern, sort: POPULARITY_DESC, isAdult: false, format: TV) {
      id
      idMal
      title { romaji english }
      format
      episodes
      popularity
      startDate { year month day }
      coverImage { extraLarge large }
      bannerImage
      relations { edges { relationType node { type } } }
    }
  }
}`;

const premieredSchema = z.object({
  data: z.object({
    Page: z.object({
      media: z.array(
        z.object({
          id: z.number(),
          idMal: z.number().nullable(),
          title: z.object({ romaji: z.string().nullable(), english: z.string().nullable() }),
          format: z.string().nullable(),
          episodes: z.number().nullable(),
          popularity: z.number().nullable(),
          startDate: z.object({
            year: z.number().nullable(),
            month: z.number().nullable(),
            day: z.number().nullable(),
          }),
          coverImage: z.object({ extraLarge: z.string().nullable(), large: z.string().nullable() }),
          bannerImage: z.string().nullable(),
          relations: z
            .object({
              edges: z.array(
                z.object({
                  relationType: z.string().nullable(),
                  node: z.object({ type: z.string().nullable() }).nullable(),
                }),
              ),
            })
            .nullable()
            .optional(),
        }),
      ),
    }),
  }),
});

/** Most AniList allows per page; asked for so the sequels dropped afterwards do not leave the list short. */
const PREMIERE_PAGE_SIZE = 50;

/** One anime that premiered on the day being looked up, as reported by AniList. */
export interface PremiereCandidate {
  anilistId: number;
  malId: number;
  /** Romaji title (MyAnimeList's main title). */
  title: string;
  titleEnglish: string | null;
  /** AniList format; the lookup only asks for TV. */
  format: string | null;
  episodes: number | null;
  popularity: number;
  startDate: { year: number; month: number; day: number };
  /** Sharp portrait cover (AniList's extraLarge, often 460x650). */
  coverUrl: string | null;
  bannerUrl: string | null;
}
