/** One anime as reported by MyAnimeList (via Jikan), with everything a recommendation card needs. */
export interface AnimeDetails {
  malId: number;
  url: string;
  /** Romaji title as listed on MyAnimeList. */
  title: string;
  titleEnglish: string | null;
  /** Uppercase MAL media type, e.g. "TV", "MOVIE", "ONA". */
  type: string | null;
  episodes: number | null;
  score: number | null;
  scoredBy: number | null;
  /** Premiere year; falls back to the first air date because MAL leaves `year` empty for many titles. */
  year: number | null;
  /** MAL premiere date: "2006-10-03", or a partial "2006-10" / "2006" when MAL only knows that much. */
  startDate: string | null;
  /** MyAnimeList's own synopsis. Reference material only: it is never posted as written. */
  synopsis: string | null;
  coverUrl: string | null;
  genres: string[];
  studio: string | null;
  /** MAL age rating, e.g. "PG-13" or "Rx - Hentai"; absent when the source does not report it. */
  rating?: string | null;
}

/** One community recommendation for an anime ("users who liked X also liked Y"). */
export interface RecommendationEntry {
  malId: number;
  title: string;
  coverUrl: string | null;
  url: string;
  /** The MyAnimeList page for this specific recommendation pair, when Jikan reports it. */
  recUrl: string | null;
  /** How many MyAnimeList users made this recommendation. */
  votes: number;
}

export interface AnimeSearchHit {
  malId: number;
  title: string;
  titleEnglish: string | null;
  year: number | null;
  type: string | null;
  score: number | null;
  coverUrl: string | null;
}

/** What the recommendation feature needs from MyAnimeList; `JikanClient` satisfies it structurally. */
export interface AnimeLookup {
  anime(malId: number): Promise<AnimeDetails | null>;
  recommendations(malId: number): Promise<RecommendationEntry[]>;
  searchAnime(query: string, limit?: number): Promise<AnimeSearchHit[]>;
}
