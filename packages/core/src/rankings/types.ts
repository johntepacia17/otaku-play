import type { RankingType, Season } from './schema';

/** Weekly broadcast slot in Japan time: lowercase English weekday ("friday") and "HH:MM" when known. */
export interface Broadcast {
  day: string;
  time: string | null;
}

/** One anime of a season as reported by a source, before ranking. */
export interface SeasonEntry {
  malId: number;
  url: string;
  title: string;
  titleEnglish: string | null;
  /** Lowercase MAL media type, e.g. "tv", "ona", "movie". */
  type: string | null;
  score: number | null;
  scoredBy: number | null;
  coverUrl: string | null;
  studio: string | null;
  /** MAL genres ("Action", "Fantasy"), for the chips on list cards; empty when unknown. */
  genres: string[];
  /** The season the anime premiered in; continuing shows from earlier seasons carry their own. */
  season: Season | null;
  year: number | null;
  /** First air date as MAL knows it: "2027-01-08", or partial ("2027-01", "2027") while unannounced. */
  startDate: string | null;
  broadcast: Broadcast | null;
  /** How many MAL users have it on a list; the hype signal before anything has aired. */
  members: number | null;
  episodes: number | null;
  /** Whether the anime is currently airing; null when the source does not say. */
  airing: boolean | null;
}

export interface SeasonQuery {
  year: number;
  season: Season;
  types: RankingType[];
}

export interface SeasonResult {
  entries: SeasonEntry[];
  source: 'jikan' | 'mal';
}

export interface SeasonSource {
  season(query: SeasonQuery): Promise<SeasonResult>;
}

/** Tells whether an anime is a sequel or spin-off (it has a prequel, parent story or alternative version). */
export interface RelationSource {
  isSequel(malId: number): Promise<boolean>;
}
