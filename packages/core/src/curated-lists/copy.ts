import { AppError } from '../config/errors';
import { MAX_CAPTION_LENGTH } from '../rankings/copy';
import { titleHashtag } from '../recommendations/copy';
import type { CuratedList } from './schema';

export const CURATED_LIST_TAG = 'RECOMMENDATIONS';
/** Facebook cuts a long post behind "See more"; a 20-title list still has to stay under this. */
export const MAX_LIST_CAPTION_LENGTH = MAX_CAPTION_LENGTH * 2;

const truncate = (text: string, max: number) =>
  text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;

/** "Character - Anime" falls back to the character name alone before it would be cut off with an ellipsis. */
const captionTitle = (title: string, max: number) => {
  if (title.length <= max) return title;
  const at = title.indexOf(' - ');
  return truncate(at > 0 ? title.slice(0, at) : title, max);
};

const unique = (tags: (string | null)[]) => {
  const seen = new Set<string>();
  return tags.filter((tag): tag is string => {
    if (!tag || seen.has(tag.toLowerCase())) return false;
    seen.add(tag.toLowerCase());
    return true;
  });
};

/** "2019 · 12 eps · MAL 8.45", leaving out whatever MyAnimeList does not know. */
function factsLine(item: CuratedList['items'][number]) {
  return [
    item.year !== null ? String(item.year) : null,
    item.episodes ? `${item.episodes} ${item.episodes === 1 ? 'ep' : 'eps'}` : null,
    item.score !== null ? `MAL ${item.score.toFixed(2)}` : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

/**
 * Caption and hashtags for a list poster (house rules: no hashtags in the caption). The intro line is
 * left out while Claude Code has not written it yet.
 */
export function buildCuratedListCopy(list: CuratedList, headline: string) {
  if (list.items.length === 0) throw new AppError('The anime in this list are not loaded yet.');

  // A 20-title list can run past the limit; shorten the titles until it fits.
  let caption = '';
  for (const maxTitle of [60, 44, 34, 26, 20]) {
    const lines = list.items.map((item, index) => {
      const facts = factsLine(item);
      return `${index + 1}. ${captionTitle(item.displayTitle, maxTitle)}${facts ? ` (${facts})` : ''}`;
    });
    caption = [
      list.intro ?? `${headline}:`,
      ...(list.intro ? [`${headline}:`] : []),
      lines.join('\n'),
      'Which one are you watching first?',
    ].join('\n\n');
    if (caption.length <= MAX_LIST_CAPTION_LENGTH) break;
  }

  return {
    caption: truncate(caption, MAX_LIST_CAPTION_LENGTH),
    hashtags: unique([
      '#AnimeRecommendation',
      '#OtakuPlay',
      '#anime',
      ...list.items.slice(0, 2).map((item) => titleHashtag(item.displayTitle)),
    ]),
  };
}
