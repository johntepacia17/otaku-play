import { describe, expect, it } from 'vitest';
import { SCHEDULE_MAX_MS, SCHEDULE_MIN_MS, parseScheduleTime } from '../src/posts/schedule';

const now = new Date('2026-10-04T10:00:00.000Z');
const at = (ms: number) => new Date(now.getTime() + ms).toISOString();

describe('parseScheduleTime', () => {
  it('treats a blank field as "publish now"', () => {
    expect(parseScheduleTime('', now)).toBeNull();
    expect(parseScheduleTime('   ', now)).toBeNull();
  });

  it('accepts a time inside the window', () => {
    expect(parseScheduleTime(at(60 * 60 * 1000), now)?.toISOString()).toBe(at(60 * 60 * 1000));
    expect(parseScheduleTime(at(SCHEDULE_MIN_MS), now)).not.toBeNull();
    expect(parseScheduleTime(at(SCHEDULE_MAX_MS), now)).not.toBeNull();
  });

  it('rejects a time that is too soon, in the past or too far ahead', () => {
    expect(() => parseScheduleTime(at(5 * 60 * 1000), now)).toThrow(/15 minutes/);
    expect(() => parseScheduleTime(at(-60 * 1000), now)).toThrow(/15 minutes/);
    expect(() => parseScheduleTime(at(SCHEDULE_MAX_MS + 1000), now)).toThrow(/30 days/);
  });

  it('rejects text that is not a date', () => {
    expect(() => parseScheduleTime('next tuesday-ish', now)).toThrow(/valid date/);
  });
});
