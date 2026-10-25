import type { RankingType, Season } from '../rankings/schema';
import type { Broadcast, SeasonEntry } from '../rankings/types';
import type { UpcomingItem } from './schema';

const SEASON_BY_QUARTER: Season[] = ['winter', 'spring', 'summer', 'fall'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const UPCOMING_TYPES: RankingType[] = ['tv', 'ona'];

/** The season after the one `now` falls in (October 2026 -> Winter 2027). */
export function nextSeason(now: Date): { year: number; season: Season } {
  const quarter = Math.floor(now.getUTCMonth() / 3);
  return quarter === 3
    ? { year: now.getUTCFullYear() + 1, season: 'winter' }
    : { year: now.getUTCFullYear(), season: SEASON_BY_QUARTER[quarter + 1]! };
}

/**
 * Every new TV/ONA anime of a season, most anticipated first (by how many MAL users listed it).
 * Continuing shows from earlier seasons, movies and repeated entries are dropped.
 */
export function selectUpcoming(
  entries: SeasonEntry[],
  params: { year: number; season: Season; types?: RankingType[] },
): UpcomingItem[] {
  const types = params.types ?? UPCOMING_TYPES;
  const seen = new Set<number>();
  return entries
    .filter((entry) => {
      if (seen.has(entry.malId)) return false; // Jikan occasionally repeats an entry across pages
      seen.add(entry.malId);
      return (
        entry.season === params.season &&
        entry.year === params.year &&
        entry.type !== null &&
        types.includes(entry.type.toLowerCase() as RankingType)
      );
    })
    .map((entry): UpcomingItem => ({
      malId: entry.malId,
      title: entry.title,
      titleEnglish: entry.titleEnglish,
      displayTitle: entry.titleEnglish ?? entry.title,
      coverUrl: entry.coverUrl,
      type: (entry.type ?? 'tv').toUpperCase(),
      studio: entry.studio,
      genres: entry.genres,
      bannerUrl: null,
      episodes: entry.episodes,
      members: entry.members ?? 0,
      startDate: entry.startDate,
      broadcast: entry.broadcast,
      url: entry.url,
    }))
    .sort((a, b) => b.members - a.members || a.malId - b.malId);
}

interface DateParts {
  year: number;
  /** 1-12, or null when only the year is known. */
  month: number | null;
  day: number | null;
}

export function parseStartDate(startDate: string | null): DateParts | null {
  const match = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(startDate?.trim() ?? '');
  if (!match) return null;
  const month = match[2] ? Number(match[2]) : null;
  const day = match[3] ? Number(match[3]) : null;
  if (month !== null && (month < 1 || month > 12)) return null;
  return { year: Number(match[1]), month, day: month === null ? null : day };
}

/** Sort key: exact dates in order, then month-only dates (after the month's exact ones), then the rest. */
export function premiereSortKey(startDate: string | null): string {
  const parts = parseStartDate(startDate);
  if (!parts?.month) return '9999-99-99';
  const two = (n: number) => String(n).padStart(2, '0');
  return `${parts.year}-${two(parts.month)}-${parts.day ? two(parts.day) : '99'}`;
}

/** Premiere order for the poster: soonest first, undated last, ties by most anticipated. */
export function orderForPoster(items: UpcomingItem[]): UpcomingItem[] {
  return [...items].sort(
    (a, b) =>
      premiereSortKey(a.startDate).localeCompare(premiereSortKey(b.startDate)) ||
      b.members - a.members ||
      a.malId - b.malId,
  );
}

const weekdayOf = ({ year, month, day }: DateParts) =>
  month && day ? WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()]! : null;

/** "Jan 8 (Fri)" for an exact date, "January" when only the month is known, otherwise "TBA". */
export function formatPremiere(startDate: string | null): string {
  const parts = parseStartDate(startDate);
  if (!parts?.month) return 'TBA';
  const month = MONTHS[parts.month - 1]!;
  if (!parts.day) return month;
  return `${month.slice(0, 3)} ${parts.day} (${weekdayOf(parts)!.slice(0, 3)})`;
}

/** Short date for captions: "Jan 8", "Jan", or "TBA". */
export function formatPremiereShort(startDate: string | null): string {
  const parts = parseStartDate(startDate);
  if (!parts?.month) return 'TBA';
  const month = MONTHS[parts.month - 1]!.slice(0, 3);
  return parts.day ? `${month} ${parts.day}` : month;
}

/** "Fridays 23:00 JST" (Japan time, as MAL lists it); null when no slot is known. */
export function formatBroadcast(broadcast: Broadcast | null): string | null {
  if (!broadcast) return null;
  const day = `${broadcast.day[0]!.toUpperCase()}${broadcast.day.slice(1)}s`;
  return broadcast.time ? `${day} ${broadcast.time} JST` : day;
}

/**
 * What a list card shows for one stored item: the premiere date in the panel where the score would be,
 * with the weekday and Japan time under it, or "Date TBA" / "Not announced" while the date is open.
 */
export function listItemOf(item: UpcomingItem, year: number) {
  const parts = parseStartDate(item.startDate);
  const time = item.broadcast?.time ? `${item.broadcast.time} JST` : null;
  let dateLabel = 'TBA';
  let dateSub: string | null = 'Not announced';
  if (parts?.month && parts.day) {
    dateLabel = formatPremiereShort(item.startDate);
    dateSub = [weekdayOf(parts)!.slice(0, 3), time].filter(Boolean).join(' · ');
  } else if (parts?.month) {
    dateLabel = MONTHS[parts.month - 1]!;
    dateSub = 'Date TBA';
  }
  return {
    displayTitle: item.displayTitle,
    title: item.title,
    year,
    type: item.type,
    episodes: item.episodes,
    score: null,
    coverUrl: item.coverUrl,
    bannerUrl: item.bannerUrl,
    genres: item.genres,
    dateLabel,
    dateSub,
  };
}
