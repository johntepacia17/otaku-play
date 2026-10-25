import { toDbSafeText } from '../news/html';
import { seasonLabel } from '../rankings/select';
import type { Upcoming } from './schema';
import { formatPremiereShort } from './select';

export const UPCOMING_TAG = 'UPCOMING SEASON';
/** A set holds up to 20 anime, one caption line each, so it gets a longer caption than a single poster (as lists do). */
export const MAX_UPCOMING_CAPTION_LENGTH = 1400;

const truncate = (text: string, max: number) =>
  text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;

const asOf = (date: Date) =>
  date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });

/** Small footer line on the poster. */
export const upcomingSourceNote = (date: Date) => `Dates (JST): MyAnimeList · as of ${asOf(date)}`;

/** Headline, highlight, caption and hashtags for an upcoming-season poster (house rules: no hashtags in the caption). */
export function buildUpcomingCopy(upcoming: Upcoming, now: Date) {
  const label = seasonLabel(upcoming);
  const intro = `The most anticipated anime of ${label}, by premiere date:`;
  const footer = `Dates are Japan air dates from MyAnimeList as of ${asOf(now)} and can change. Which one are you watching first?`;

  // Ten long English titles can run past Facebook-friendly length; shorten them until it fits.
  let caption = '';
  for (const maxTitle of [44, 36, 30, 24, 18]) {
    const lines = upcoming.items.map(
      (item) =>
        `${formatPremiereShort(item.startDate)} - ${truncate(item.displayTitle, maxTitle)} (${item.type})`,
    );
    caption = toDbSafeText([intro, '', ...lines, '', footer].join('\n'));
    if (caption.length <= MAX_UPCOMING_CAPTION_LENGTH) break;
  }

  return {
    tag: UPCOMING_TAG,
    headline: `${label} anime to watch`.toUpperCase(),
    highlight: label.toUpperCase(),
    caption,
    hashtags: [
      `#${label.split(' ')[0]}Anime${upcoming.year}`,
      '#UpcomingAnime',
      '#NewAnime',
      '#OtakuPlay',
      '#anime',
    ],
    sourceNote: upcomingSourceNote(now),
  };
}
