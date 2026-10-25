import { AppError } from '../config/errors';
import type { PremiereCandidate } from '../images/sources/anilist';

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

export interface IsoDate {
  year: number;
  month: number;
  day: number;
}

/** "2006-10-03" -> parts, or null for anything that is not a real calendar day. */
export function parseIsoDate(text: string): IsoDate | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text.trim());
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])] as const;
  const check = new Date(Date.UTC(year, month - 1, day));
  const real =
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day;
  return real ? { year, month, day } : null;
}

/** Today as "YYYY-MM-DD" in the studio's local time, which is the day the page's posts are about. */
export function todayIso(now: Date = new Date()): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

/** Whole years from the premiere to the day being remembered. */
export function yearsSince(premiered: string, forDate: string): number {
  const from = parseIsoDate(premiered);
  const to = parseIsoDate(forDate);
  if (!from || !to) throw new AppError(`Not a calendar date: ${premiered} / ${forDate}`);
  return to.year - from.year;
}

/** Anniversaries worth a post of their own: the first one, then every fifth. */
export const isMilestone = (years: number) => years === 1 || (years > 0 && years % 5 === 0);

/** "October 3, 2006"; computed from the parts, so no time zone can shift the day. */
export function formatPremiere(iso: string): string {
  const date = parseIsoDate(iso);
  if (!date) throw new AppError(`Not a calendar date: ${iso}`);
  return `${MONTHS[date.month - 1]} ${date.day}, ${date.year}`;
}

/** "October 3" (no year). */
export function formatMonthDay(iso: string): string {
  const date = parseIsoDate(iso);
  if (!date) throw new AppError(`Not a calendar date: ${iso}`);
  return `${MONTHS[date.month - 1]} ${date.day}`;
}

export interface RankedPremiere extends PremiereCandidate {
  years: number;
  milestone: boolean;
}

/**
 * Candidates that premiered in an earlier year than `forDate`, with their age and milestone flag.
 * Keeps the incoming (popularity) order.
 */
export function rankCandidates(candidates: PremiereCandidate[], forDate: string): RankedPremiere[] {
  const target = parseIsoDate(forDate);
  if (!target) throw new AppError(`Not a calendar date: ${forDate}`);
  return candidates
    .filter((c) => c.startDate.year < target.year)
    .map((c) => {
      const years = target.year - c.startDate.year;
      return { ...c, years, milestone: isMilestone(years) };
    });
}

/**
 * "Pick for me": the most popular milestone anniversary that has no poster this year, else the most
 * popular one without a poster.
 */
export function choosePremiere(
  ranked: RankedPremiere[],
  alreadyPosted: ReadonlySet<number>,
  forDate: string,
): RankedPremiere {
  if (ranked.length === 0) {
    throw new AppError(`No popular anime on MyAnimeList premiered on ${formatMonthDay(forDate)}.`);
  }
  const open = ranked.filter((c) => !alreadyPosted.has(c.malId));
  const pick = open.find((c) => c.milestone) ?? open[0];
  if (!pick) {
    throw new AppError(
      `Every anime that premiered on ${formatMonthDay(forDate)} already has a poster this year. Pick one by hand to make another.`,
    );
  }
  return pick;
}
