import type { Logger } from '../config/logger';
import { JikanClient } from '../images/sources/jikan';
import { MalAnimeApi } from './mal-api';
import type { AnimeLookup } from './types';

/**
 * Asks the primary source and asks the secondary once when the primary fails. An answer such as
 * "no such anime" (null) or "no recommendations" ([]) is an answer, not a failure.
 */
export class FallbackAnimeLookup implements AnimeLookup {
  constructor(
    private readonly primary: AnimeLookup,
    private readonly secondary: AnimeLookup,
    private readonly log?: Logger,
  ) {}

  anime(malId: number) {
    return this.ask('anime', (source) => source.anime(malId));
  }

  recommendations(malId: number) {
    return this.ask('recommendations', (source) => source.recommendations(malId));
  }

  searchAnime(query: string, limit?: number) {
    return this.ask('search', (source) => source.searchAnime(query, limit));
  }

  private async ask<T>(what: string, call: (source: AnimeLookup) => Promise<T>): Promise<T> {
    try {
      return await call(this.primary);
    } catch (err) {
      this.log?.warn({ err }, `primary ${what} source failed; falling back`);
      return call(this.secondary);
    }
  }
}

/** The official MAL API when MAL_CLIENT_ID is set (it is faster and rarely down), with Jikan as backup. */
export function createAnimeLookup(opts: {
  malClientId?: string;
  jikan?: JikanClient;
  log?: Logger;
}): AnimeLookup {
  const jikan = opts.jikan ?? new JikanClient();
  return opts.malClientId
    ? new FallbackAnimeLookup(new MalAnimeApi(opts.malClientId), jikan, opts.log)
    : jikan;
}
