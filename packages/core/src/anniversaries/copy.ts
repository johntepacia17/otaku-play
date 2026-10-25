import { AppError } from '../config/errors';
import { MAX_CAPTION_LENGTH } from '../rankings/copy';
import { titleHashtag } from '../recommendations/copy';
import { anniversarySchema, type Anniversary } from './schema';
import { formatPremiere, yearsSince } from './select';

export const ANNIVERSARY_TAG = 'ON THIS DAY';

const truncate = (text: string, max: number) =>
  text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** "20 YEARS AGO TODAY" and the phrase of it that is rendered in blue. */
export function anniversaryHeadline(years: number) {
  const age = plural(years, 'year').toUpperCase();
  return { headline: `${age} AGO TODAY`, highlight: age };
}

/** Anime with a single showing are "released", not "premiered". */
export const isMovie = (type: string | null) => type?.toUpperCase() === 'MOVIE';

/**
 * Headline, highlight, caption and hashtags for an anniversary poster (house rules: no hashtags in the
 * caption, no score, no source credit). The blurb line is left out while Claude Code has not written it yet.
 */
export function buildAnniversaryCopy(entry: Anniversary) {
  const { anime, premiered, forDate } = entry;
  if (!anime || !premiered) throw new AppError('The anime is not loaded yet.');
  const years = yearsSince(premiered, forDate);
  if (years < 1) throw new AppError('An anniversary needs a premiere in an earlier year.');

  const movie = isMovie(anime.type);
  const facts = [
    formatPremiere(premiered),
    anime.type,
    !movie && anime.episodes ? plural(anime.episodes, 'episode') : null,
    anime.studio,
  ]
    .filter(Boolean)
    .join(' · ');
  const question = movie ? 'Did you catch it on the big screen?' : 'Did you watch it back then?';

  // Long English titles can push the caption past Facebook-friendly length; shorten them until it fits.
  let caption = '';
  for (const maxTitle of [60, 48, 40, 32, 26, 20]) {
    const title = truncate(anime.displayTitle, maxTitle);
    const intro = `${plural(years, 'year')} ago today, ${title} ${movie ? 'hit theaters' : 'premiered'}.`;
    caption = [intro, entry.summary, facts, question]
      .filter((part): part is string => !!part)
      .join('\n\n');
    if (caption.length <= MAX_CAPTION_LENGTH) break;
  }

  const seen = new Set<string>();
  const hashtags = [
    titleHashtag(anime.displayTitle) ?? titleHashtag(anime.title),
    '#OnThisDay',
    '#AnimeAnniversary',
    '#OtakuPlay',
    '#anime',
  ].filter((tag): tag is string => {
    if (!tag || seen.has(tag.toLowerCase())) return false;
    seen.add(tag.toLowerCase());
    return true;
  });

  return {
    tag: ANNIVERSARY_TAG,
    ...anniversaryHeadline(years),
    caption: truncate(caption, MAX_CAPTION_LENGTH),
    hashtags,
  };
}

/** "D.Gray-man · 20 years" for post lists; null until the build job has loaded the anime. */
export function anniversaryLabel(json: unknown): string | null {
  const parsed = anniversarySchema.safeParse(json);
  if (!parsed.success || !parsed.data.anime || !parsed.data.premiered) return null;
  const years = yearsSince(parsed.data.premiered, parsed.data.forDate);
  return `${parsed.data.anime.displayTitle} · ${plural(years, 'year')}`;
}
