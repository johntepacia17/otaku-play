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
}
