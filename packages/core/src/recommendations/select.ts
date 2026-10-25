import { AppError } from '../config/errors';
import { collapseWhitespace, toDbSafeText } from '../news/html';
import type { AnimeCard } from './schema';
import type { AnimeDetails, RecommendationEntry } from './types';

/**
 * Reads a MyAnimeList anime id from a pasted link (".../anime/52991/Sousou_no_Frieren") or a bare number.
 * Null for anything else, so the caller can treat the input as a title to search for.
 */
export function parseMalAnimeId(input: string): number | null {
  const text = input.trim();
  const id = /^\d+$/.test(text) ? text : /myanimelist\.net\/anime\/(\d+)/i.exec(text)?.[1];
  const malId = id ? Number(id) : NaN;
  return Number.isSafeInteger(malId) && malId > 0 ? malId : null;
}

/** MAL appends credits like "[Written by MAL Rewrite]" or "(Source: ANN)"; they are not part of the story. */
export function cleanSynopsis(text: string | null): string | null {
  if (!text) return null;
  const cleaned = toDbSafeText(text)
    .replace(/\r/g, '')
    .replace(/\s*\[Written by [^\]]*\]\s*$/i, '')
    .replace(/\s*\(Source:[^)]*\)\s*$/i, '')
    .replace(/\s*\[Written by [^\]]*\]\s*$/i, '') // either credit can come first
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return cleaned || null;
}

/** One line of MAL text that a WIN1252 dev database can store (see `toDbSafeText`). */
const safeLine = (text: string) => collapseWhitespace(toDbSafeText(text));

/** Maps what MyAnimeList reports to the card stored on the post. */
export function toAnimeCard(details: AnimeDetails): AnimeCard {
  const title = safeLine(details.title) || `Anime ${details.malId}`;
  const titleEnglish = details.titleEnglish ? safeLine(details.titleEnglish) || null : null;
  return {
    malId: details.malId,
    url: details.url,
    title,
    titleEnglish,
    displayTitle: titleEnglish ?? title,
    type: details.type,
    episodes: details.episodes,
    year: details.year,
    score: details.score,
    scoredBy: details.scoredBy,
    coverUrl: details.coverUrl,
    genres: details.genres.map(safeLine).filter(Boolean).slice(0, 3),
    studio: details.studio ? safeLine(details.studio) || null : null,
    synopsis: cleanSynopsis(details.synopsis),
  };
}

/**
 * The most-recommended anime that has not been posted for this "liked" anime yet.
 * `recommendations` must be sorted by votes, which `JikanClient.recommendations` does.
 */
export function choosePick(
  recommendations: RecommendationEntry[],
  alreadyPosted: ReadonlySet<number>,
  likedTitle: string,
): RecommendationEntry {
  if (recommendations.length === 0) {
    throw new AppError(
      `MyAnimeList has no recommendations for ${likedTitle} yet. Try a more popular title.`,
    );
  }
  const pick = recommendations.find((entry) => !alreadyPosted.has(entry.malId));
  if (!pick) {
    throw new AppError(
      `Every MyAnimeList recommendation for ${likedTitle} already has a poster. Pick one by hand to make another.`,
    );
  }
  return pick;
}
