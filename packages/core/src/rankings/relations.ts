import { z } from 'zod';
import { AppError } from '../config/errors';
import type { Logger } from '../config/logger';
import { JikanClient } from '../images/sources/jikan';
import type { RelationSource } from './types';

const BASE = 'https://api.myanimelist.net/v2';

/** MAL relation types that make an anime a sequel or spin-off rather than an original. */
const MAL_SEQUEL_RELATIONS = new Set(['prequel', 'parent_story', 'alternative_version']);

const detailSchema = z.object({
  related_anime: z.array(z.object({ relation_type: z.string() })).nullish(),
});

/** Official MyAnimeList API v2: one request per anime, asking only for its relations. */
export class MalRelationSource implements RelationSource {
  constructor(
    private readonly clientId: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async isSequel(malId: number): Promise<boolean> {
    const url = `${BASE}/anime/${malId}?fields=related_anime`;
    const res = await this.fetchImpl(url, {
      headers: { 'X-MAL-CLIENT-ID': this.clientId },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new AppError(`MyAnimeList API responded ${res.status}`);

    const parsed = detailSchema.safeParse(await res.json());
    if (!parsed.success) {
      throw new AppError('Unexpected MyAnimeList API response shape', parsed.error);
    }
    return (parsed.data.related_anime ?? []).some((relation) =>
      MAL_SEQUEL_RELATIONS.has(relation.relation_type),
    );
  }
}

export class JikanRelationSource implements RelationSource {
  constructor(private readonly jikan: JikanClient) {}

  isSequel(malId: number): Promise<boolean> {
    return this.jikan.isSequel(malId);
  }
}

/** Tries the primary source and falls back to the secondary once when it fails. */
export class FallbackRelationSource implements RelationSource {
  constructor(
    private readonly primary: RelationSource,
    private readonly secondary: RelationSource,
    private readonly log?: Logger,
  ) {}

  async isSequel(malId: number): Promise<boolean> {
    try {
      return await this.primary.isSequel(malId);
    } catch (err) {
      this.log?.warn({ err, malId }, 'primary relation source failed; falling back');
      return this.secondary.isSequel(malId);
    }
  }
}

/** The official MAL API when MAL_CLIENT_ID is set, otherwise Jikan (the same rule as the season source). */
export function createRelationSource(opts: {
  malClientId?: string;
  jikan?: JikanClient;
  log?: Logger;
}): RelationSource {
  const jikan = new JikanRelationSource(opts.jikan ?? new JikanClient());
  return opts.malClientId
    ? new FallbackRelationSource(new MalRelationSource(opts.malClientId), jikan, opts.log)
    : jikan;
}
