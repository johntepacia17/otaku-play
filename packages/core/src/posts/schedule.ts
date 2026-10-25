/** Facebook only accepts a scheduled time 10 minutes to 30 days ahead; the margins absorb queue delay. */
export const FACEBOOK_MIN_LEAD_MS = 10 * 60 * 1000;
export const SCHEDULE_MIN_MS = 15 * 60 * 1000;
export const SCHEDULE_MAX_MS = 30 * 24 * 60 * 60 * 1000 - 60 * 60 * 1000;

const WINDOW_MESSAGE = 'Pick a time at least 15 minutes and at most 30 days from now.';

/** Reads the schedule field (an ISO instant). Blank means "publish now" (null); anything else must fit the window. */
export function parseScheduleTime(raw: string, now: Date = new Date()): Date | null {
  const value = raw.trim();
  if (!value) return null;
  const time = new Date(value);
  if (Number.isNaN(time.getTime())) throw new Error('Enter a valid date and time.');
  const lead = time.getTime() - now.getTime();
  if (lead < SCHEDULE_MIN_MS || lead > SCHEDULE_MAX_MS) throw new Error(WINDOW_MESSAGE);
  return time;
}
