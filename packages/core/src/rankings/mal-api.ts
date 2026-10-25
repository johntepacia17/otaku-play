import { z } from 'zod';
import { AppError } from '../config/errors';
import { SEASONS } from './schema';
import type { SeasonEntry, SeasonQuery, SeasonResult, SeasonSource } from './types';

const BASE = 'https://api.myanimelist.net/v2';
const FIELDS =
  'mean,num_scoring_users,alternative_titles,media_type,start_season,main_picture,studios,start_date,broadcast,num_list_users,num_episodes,genres,status';
const MAX_PAGES = 8;

const pageSchema = z.object({
  data: z.array(
    z.object({
      node: z.object({
        id: z.number(),
        title: z.string(),
        main_picture: z
          .object({ medium: z.string().nullish(), large: z.string().nullish() })
          .nullish(),
        alternative_titles: z.object({ en: z.string().nullish() }).nullish(),
        mean: z.number().nullish(),
        num_scoring_users: z.number().nullish(),
        media_type: z.string().nullish(),
        start_season: z.object({ year: z.number(), season: z.string() }).nullish(),
        studios: z.array(z.object({ name: z.string() })).nullish(),
        start_date: z.string().nullish(),
        broadcast: z
          .object({ day_of_the_week: z.string(), start_time: z.string().nullish() })
          .nullish(),
        num_list_users: z.number().nullish(),
        num_episodes: z.number().nullish(),
        genres: z.array(z.object({ name: z.string() })).nullish(),
        status: z.string().nullish(),
      }),
    }),
  ),
  paging: z.object({ next: z.string().nullish() }).nullish(),
});

/** Official MyAnimeList API v2 (needs a free client id from myanimelist.net/apiconfig). */
export class MalApiClient implements SeasonSource {
  constructor(
    private readonly clientId: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async season({ year, season }: SeasonQuery): Promise<SeasonResult> {
    const entries: SeasonEntry[] = [];
    let url: string | null =
      `${BASE}/anime/season/${year}/${season}?sort=anime_score&limit=100&fields=${FIELDS}`;

    for (let page = 0; url && page < MAX_PAGES; page++) {
      // The client id is a credential; never send it anywhere but the MAL API host.
      if (!url.startsWith(`${BASE}/`)) throw new AppError('Unexpected MAL API paging URL');
      const res: Response = await this.fetchImpl(url, {
        headers: { 'X-MAL-CLIENT-ID': this.clientId },
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) throw new AppError(`MyAnimeList API responded ${res.status}`);

      const parsed = pageSchema.safeParse(await res.json());
      if (!parsed.success) {
        throw new AppError('Unexpected MyAnimeList API response shape', parsed.error);
      }
      for (const { node } of parsed.data.data) {
        entries.push({
          malId: node.id,
          url: `https://myanimelist.net/anime/${node.id}`,
          title: node.title,
          titleEnglish: node.alternative_titles?.en?.trim() || null,
          type: node.media_type?.toLowerCase() ?? null,
          score: node.mean ?? null,
          scoredBy: node.num_scoring_users ?? null,
          coverUrl: node.main_picture?.large ?? node.main_picture?.medium ?? null,
          studio: node.studios?.[0]?.name ?? null,
          genres: (node.genres ?? []).map((genre) => genre.name),
          season: SEASONS.find((name) => name === node.start_season?.season) ?? null,
          year: node.start_season?.year ?? null,
          startDate: node.start_date?.trim() || null,
          broadcast: node.broadcast
            ? {
                day: node.broadcast.day_of_the_week.toLowerCase(),
                time: node.broadcast.start_time?.trim() || null,
              }
            : null,
          members: node.num_list_users ?? null,
          episodes: node.num_episodes || null, // MAL reports 0 while the count is unknown
          airing: node.status ? node.status === 'currently_airing' : null,
        });
      }
      url = parsed.data.paging?.next ?? null;
    }
    return { entries, source: 'mal' };
  }
}
