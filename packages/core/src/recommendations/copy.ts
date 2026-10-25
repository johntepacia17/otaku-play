import { AppError } from '../config/errors';
import { MAX_CAPTION_LENGTH } from '../rankings/copy';
import type { Recommendation } from './schema';

export const RECOMMENDATION_TAG = 'WATCH NEXT';
export const RECOMMENDATION_HEADLINE = 'YOU MIGHT LIKE';
/** Must stay a contiguous phrase of `RECOMMENDATION_HEADLINE` (the editor enforces that). */
export const RECOMMENDATION_HIGHLIGHT = 'MIGHT LIKE';
export const MAX_SUMMARY_LENGTH = 450;

const truncate = (text: string, max: number) =>
  text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;

/**
 * "#FrierenBeyondJourneysEnd": PascalCase letters and digits only (accents folded), or null when nothing
 * usable is left, e.g. an all-Japanese title.
 */
export function titleHashtag(title: string): string | null {
  const words = title
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/['’`]/g, '') // "Journey's" is one word, not "Journey" + "s"
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean);
  const tag = words
    .map((word) => `${word[0]!.toUpperCase()}${word.slice(1)}`)
    .join('')
    .slice(0, 30);
  return tag ? `#${tag}` : null;
}

/**
 * Checks a summary written by Claude Code against the house rules and returns the problems found
 * (empty when it is fine): 2-4 sentences, short, no hashtags, no links, no "Source:" line.
 */
export function validateSummary(summary: string): string[] {
  const text = summary.trim();
  const problems: string[] = [];
  const sentences = text.split(/[.!?]+(?:\s+|$)/).filter((part) => part.trim().length > 0);
  if (sentences.length < 2 || sentences.length > 4) {
    problems.push(`Summary has ${sentences.length} sentences; use 2-4.`);
  }
  if (text.length > MAX_SUMMARY_LENGTH) {
    problems.push(`Summary is ${text.length} characters; the limit is ${MAX_SUMMARY_LENGTH}.`);
  }
  if (/#\w+/.test(text)) problems.push('Summary must not contain hashtags.');
  if (/https?:\/\/|www\./i.test(text)) problems.push('Summary must not contain links.');
  if (/\bsource\s*:/i.test(text)) problems.push('Summary must not contain a "Source:" line.');
  return problems;
}

const unique = (tags: (string | null)[]) => {
  const seen = new Set<string>();
  return tags.filter((tag): tag is string => {
    if (!tag || seen.has(tag.toLowerCase())) return false;
    seen.add(tag.toLowerCase());
    return true;
  });
};

/**
 * Headline, highlight, caption and hashtags for a recommendation poster (house rules: no hashtags in the
 * caption). The summary line is left out while Claude Code has not written it yet.
 */
export function buildRecommendationCopy(rec: Recommendation) {
  const { liked, pick } = rec;
  if (!liked || !pick) throw new AppError('The liked and recommended anime are not loaded yet.');

  const facts = [
    pick.score !== null ? `Score ${pick.score.toFixed(2)}` : null,
    pick.year !== null ? String(pick.year) : null,
    pick.type,
    pick.episodes ? `${pick.episodes} ${pick.episodes === 1 ? 'episode' : 'episodes'}` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  // Long English titles can push the caption past Facebook-friendly length; shorten them until it fits.
  let caption = '';
  for (const maxTitle of [60, 48, 40, 32, 26, 20]) {
    const likedTitle = truncate(liked.displayTitle, maxTitle);
    const pickTitle = truncate(pick.displayTitle, maxTitle);
    caption = [
      `If you liked ${likedTitle}, you might like ${pickTitle}.`,
      rec.summary,
      facts,
      'Have you seen it?',
    ]
      .filter((part): part is string => !!part)
      .join('\n\n');
    if (caption.length <= MAX_CAPTION_LENGTH) break;
  }

  return {
    tag: RECOMMENDATION_TAG,
    headline: RECOMMENDATION_HEADLINE,
    highlight: RECOMMENDATION_HIGHLIGHT,
    caption: truncate(caption, MAX_CAPTION_LENGTH),
    hashtags: unique([
      titleHashtag(pick.displayTitle) ?? titleHashtag(pick.title),
      titleHashtag(liked.displayTitle) ?? titleHashtag(liked.title),
      '#AnimeRecommendation',
      '#OtakuPlay',
      '#anime',
    ]),
  };
}
