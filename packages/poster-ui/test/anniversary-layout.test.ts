import { describe, expect, it } from 'vitest';
import {
  calendarParts,
  factsLine,
  premiereLine,
  timelineTicks,
  yearsBetween,
} from '../src/anniversary-layout';

describe('calendarParts', () => {
  it('names the month and weekday without a time zone shift', () => {
    expect(calendarParts('2006-10-03')).toEqual({
      month: 'OCTOBER',
      day: '3',
      weekday: 'TUESDAY',
      year: '2006',
    });
    expect(calendarParts('2000-01-01').weekday).toBe('SATURDAY');
  });

  it('returns blanks for anything that is not a date', () => {
    expect(calendarParts('soon')).toEqual({ month: '', day: '', weekday: '', year: '' });
  });
});

describe('yearsBetween', () => {
  it('counts calendar years', () => {
    expect(yearsBetween('2006-10-03', '2026-10-03')).toBe(20);
    expect(yearsBetween('nope', '2026-10-03')).toBe(0);
  });
});

describe('factsLine', () => {
  it('joins type, episodes and studio', () => {
    expect(factsLine({ type: 'TV', episodes: 103, studio: 'TMS Entertainment' })).toBe(
      'TV · 103 EPS · TMS Entertainment',
    );
  });

  it('leaves out what is unknown, uses EP for one, and never lists movie episodes', () => {
    expect(factsLine({ type: 'ONA', episodes: 1, studio: null })).toBe('ONA · 1 EP');
    expect(factsLine({ type: 'Movie', episodes: 1, studio: 'Ghibli' })).toBe('MOVIE · Ghibli');
    expect(factsLine({ type: null, episodes: null, studio: null })).toBe('');
  });
});

describe('premiereLine', () => {
  it('says premiered for series and released for movies', () => {
    expect(premiereLine('2006-10-03', 'TV')).toBe('Premiered October 3, 2006');
    expect(premiereLine('2001-07-20', 'MOVIE')).toBe('Released July 20, 2001');
    expect(premiereLine('garbage', 'TV')).toBe('');
  });
});

describe('timelineTicks', () => {
  it('ticks every five years between the endpoints', () => {
    expect(timelineTicks(2006, 2026).map((t) => t.year)).toEqual([2010, 2015, 2020, 2025]);
    expect(timelineTicks(2006, 2026)[0]!.at).toBeCloseTo(0.2);
  });

  it('widens the step for long spans and skips tiny ones', () => {
    expect(timelineTicks(1963, 2026).length).toBeLessThanOrEqual(9);
    expect(timelineTicks(2025, 2026)).toEqual([]);
    expect(timelineTicks(2024, 2026).every((t) => t.year > 2024 && t.year < 2026)).toBe(true);
  });
});
