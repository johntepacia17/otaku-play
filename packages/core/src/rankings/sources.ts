import type { Logger } from '../config/logger';
import { JikanClient } from '../images/sources/jikan';
import { MalApiClient } from './mal-api';
import type { SeasonQuery, SeasonResult, SeasonSource } from './types';

export class JikanSeasonSource implements SeasonSource {
  constructor(private readonly jikan: JikanClient) {}

  async season({ year, season, types }: SeasonQuery): Promise<SeasonResult> {
    return { entries: await this.jikan.season(year, season, types), source: 'jikan' };
  }
}

/** Tries the primary source and falls back to the secondary once when it fails. */
export class FallbackSeasonSource implements SeasonSource {
  constructor(
    private readonly primary: SeasonSource,
    private readonly secondary: SeasonSource,
    private readonly log?: Logger,
  ) {}

  async season(query: SeasonQuery): Promise<SeasonResult> {
    try {
      return await this.primary.season(query);
    } catch (err) {
      this.log?.warn({ err }, 'primary season source failed; falling back');
      return this.secondary.season(query);
    }
  }
}

/** The official MAL API when MAL_CLIENT_ID is set (it is faster and rarely down), otherwise Jikan. */
export function createSeasonSource(opts: {
  malClientId?: string;
  jikan?: JikanClient;
  log?: Logger;
}): SeasonSource {
  const jikan = new JikanSeasonSource(opts.jikan ?? new JikanClient());
  return opts.malClientId
    ? new FallbackSeasonSource(new MalApiClient(opts.malClientId), jikan, opts.log)
    : jikan;
}
