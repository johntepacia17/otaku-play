const MONTHS = [
  'JANUARY',
  'FEBRUARY',
  'MARCH',
  'APRIL',
  'MAY',
  'JUNE',
  'JULY',
  'AUGUST',
  'SEPTEMBER',
  'OCTOBER',
  'NOVEMBER',
  'DECEMBER',
];
const WEEKDAYS = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];

const parse = (iso: string) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return match ? { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) } : null;
};

export interface CalendarParts {
  month: string;
  day: string;
  weekday: string;
  year: string;
}

/** The tear-off calendar page for a "YYYY-MM-DD" date; the weekday comes from UTC so no time zone shifts it. */
export function calendarParts(iso: string): CalendarParts {
  const date = parse(iso);
  if (!date || date.month < 1 || date.month > 12) {
    return { month: '', day: '', weekday: '', year: '' };
  }
  const weekday = new Date(Date.UTC(date.year, date.month - 1, date.day)).getUTCDay();
  return {
    month: MONTHS[date.month - 1]!,
    day: String(date.day),
    weekday: WEEKDAYS[weekday]!,
    year: String(date.year),
  };
}

/** Whole years between the premiere and the day being remembered. */
export function yearsBetween(premiered: string, forDate: string): number {
  const from = parse(premiered);
  const to = parse(forDate);
  return from && to ? to.year - from.year : 0;
}

/** "TV · 103 EPS · TMS Entertainment"; parts that MyAnimeList does not know are left out. */
export function factsLine(anime: {
  type: string | null;
  episodes: number | null;
  studio: string | null;
}): string {
  const movie = anime.type?.toUpperCase() === 'MOVIE';
  return [
    anime.type?.toUpperCase(),
    !movie && anime.episodes ? `${anime.episodes} ${anime.episodes === 1 ? 'EP' : 'EPS'}` : null,
    anime.studio,
  ]
    .filter((part) => part !== null && part !== undefined && part !== '')
    .join(' · ');
}

/** "Premiered October 3, 2006", or "Released …" for movies. */
export function premiereLine(iso: string, type: string | null): string {
  const date = parse(iso);
  if (!date || date.month < 1 || date.month > 12) return '';
  const month = MONTHS[date.month - 1]!;
  const name = `${month[0]}${month.slice(1).toLowerCase()}`;
  const verb = type?.toUpperCase() === 'MOVIE' ? 'Released' : 'Premiered';
  return `${verb} ${name} ${date.day}, ${date.year}`;
}

export interface TimelineTick {
  year: number;
  /** Position along the line, 0 (premiere) to 1 (this year). */
  at: number;
}

/**
 * Years between the two endpoints that get a tick: every 5 years, or every 10 / 25 / 50 when the span is
 * so long that there would be more than eight. Endpoints are not included (they carry labels).
 */
export function timelineTicks(from: number, to: number): TimelineTick[] {
  const span = to - from;
  if (span < 2) return [];
  const step = [5, 10, 25, 50].find((s) => span / s <= 9) ?? 50;
  const ticks: TimelineTick[] = [];
  for (let year = Math.ceil((from + 1) / step) * step; year < to; year += step) {
    ticks.push({ year, at: (year - from) / span });
  }
  return ticks;
}
