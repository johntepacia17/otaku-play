import { toDbSafeText } from '../news/html';
import type { Ranking } from './schema';
import { seasonLabel } from './select';

export const RANKING_TAG = 'SEASON RANKING';
export const MAX_CAPTION_LENGTH = 700;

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
export const rankingSourceNote = (date: Date) => `Scores: MyAnimeList · as of ${asOf(date)}`;

/** Headline, highlight, caption and hashtags for a ranking poster (house rules: no hashtags in the caption). */
export function buildRankingCopy(ranking: Ranking, now: Date) {
  const label = seasonLabel(ranking);
  const headline = `TOP ${ranking.size} ANIME OF ${label}`.toUpperCase();
  const intro = `The top ${ranking.size} anime of ${label}, ranked by MyAnimeList score:`;
  const footer = `Scores from MyAnimeList as of ${asOf(now)}. Which one is your pick?`;

  // Long English titles can push ten lines past Facebook-friendly length; shorten them until it fits.
  let caption = '';
  for (const maxTitle of [48, 40, 32, 26, 20]) {
    const lines = ranking.items.map(
      (item) => `${item.rank}. ${truncate(item.displayTitle, maxTitle)} (${item.score.toFixed(2)})`,
    );
    caption = [intro, '', ...lines, '', footer].join('\n');
    if (caption.length <= MAX_CAPTION_LENGTH) break;
  }

  const seasonTag = `#${label.split(' ')[0]}Anime${ranking.year}`;
  return {
    tag: RANKING_TAG,
    headline,
    highlight: label.toUpperCase(),
    caption,
    hashtags: [seasonTag, '#AnimeRanking', '#MyAnimeList', '#OtakuPlay', '#anime'],
    sourceNote: rankingSourceNote(now),
  };
}

export const WEEKLY_RANKING_TAG = 'WEEKLY RANKING';

/** "+0.03" / "-0.06"; nothing for no change or no earlier week. Plain ASCII so the caption is database-safe. */
const signed = (delta: number | null) =>
  delta === null || delta === 0 ? '' : `${delta > 0 ? '+' : '-'}${Math.abs(delta).toFixed(2)}`;

/** Headline, highlight, caption and hashtags for a weekly ranking poster (house rules: no hashtags in the caption). */
export function buildWeeklyCopy(ranking: Ranking, now: Date) {
  const label = seasonLabel(ranking);
  const week = ranking.week ?? 1;
  const date = ranking.asOf ? new Date(ranking.asOf) : now;
  const headline = `${label} TOP ANIME: WEEK ${week}`.toUpperCase();
  const intro =
    `The top ${ranking.size} ${ranking.excludeSequels ? 'new (no sequels) ' : 'new '}anime of ${label} ` +
    `this week, ranked by MAL score:`;
  const footer = `MAL scores as of ${asOf(date)}. Which one is your pick this week?`;

  // Long English titles can push ten lines past Facebook-friendly length; shorten them until it fits.
  let caption = '';
  for (const maxTitle of [48, 40, 32, 26, 20]) {
    const lines = ranking.items.map((item) => {
      const change = signed(item.delta);
      const details = change ? `${item.score.toFixed(2)}, ${change}` : item.score.toFixed(2);
      return `${item.rank}. ${truncate(item.displayTitle, maxTitle)} (${details})`;
    });
    caption = toDbSafeText([intro, '', ...lines, '', footer].join('\n'));
    if (caption.length <= MAX_CAPTION_LENGTH) break;
  }

  return {
    tag: WEEKLY_RANKING_TAG,
    headline,
    highlight: `WEEK ${week}`,
    caption,
    hashtags: [
      `#${label.split(' ')[0]}Anime${ranking.year}`,
      '#WeeklyAnimeRanking',
      ...(ranking.excludeSequels ? ['#NewAnime'] : []),
      '#OtakuPlay',
      '#anime',
    ],
  };
}
