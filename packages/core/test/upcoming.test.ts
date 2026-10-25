import type { PrismaClient } from '@otakuplay/db';
import { describe, expect, it, vi } from 'vitest';
import { JikanClient } from '../src/images/sources/jikan';
import type { Logger } from '../src/config/logger';
import { MalApiClient, type SeasonEntry, type SeasonSource } from '../src/rankings';
import {
  buildUpcomingCopy,
  formatBroadcast,
  formatPremiere,
  formatPremiereShort,
  nextSeason,
  orderForPoster,
  listItemOf,
  MAX_UPCOMING_CAPTION_LENGTH,
  MAX_UPCOMING_ITEMS,
  parseStartDate,
  selectUpcoming,
  UpcomingService,
  upcomingSchema,
  type Upcoming,
  type UpcomingItem,
} from '../src/upcoming';

const entry = (malId: number, over: Partial<SeasonEntry> = {}): SeasonEntry => ({
  malId,
  url: `https://myanimelist.net/anime/${malId}`,
  title: `Title ${malId}`,
  titleEnglish: null,
  type: 'tv',
  score: null,
  scoredBy: null,
  coverUrl: `https://cdn.myanimelist.net/images/anime/${malId}l.jpg`,
  studio: 'Studio',
  season: 'winter',
  year: 2027,
  startDate: '2027-01-08',
  broadcast: { day: 'friday', time: '23:00' },
  members: 1000,
  episodes: 12,
  genres: ['Action', 'Fantasy'],
  airing: false,
  ...over,
});

const item = (malId: number, over: Partial<UpcomingItem> = {}): UpcomingItem => ({
  malId,
  title: `Title ${malId}`,
  titleEnglish: null,
  displayTitle: `Title ${malId}`,
  coverUrl: null,
  type: 'TV',
  studio: null,
  genres: [],
  bannerUrl: null,
  episodes: 12,
  members: 1000,
  startDate: '2027-01-08',
  broadcast: null,
  url: `https://myanimelist.net/anime/${malId}`,
  ...over,
});

describe('nextSeason', () => {
  it('is the season after the one the date falls in', () => {
    expect(nextSeason(new Date('2026-10-06T12:00:00Z'))).toEqual({ year: 2027, season: 'winter' });
    expect(nextSeason(new Date('2026-12-31T12:00:00Z'))).toEqual({ year: 2027, season: 'winter' });
    expect(nextSeason(new Date('2027-01-01T12:00:00Z'))).toEqual({ year: 2027, season: 'spring' });
    expect(nextSeason(new Date('2027-03-31T12:00:00Z'))).toEqual({ year: 2027, season: 'spring' });
    expect(nextSeason(new Date('2027-05-10T12:00:00Z'))).toEqual({ year: 2027, season: 'summer' });
    expect(nextSeason(new Date('2027-08-10T12:00:00Z'))).toEqual({ year: 2027, season: 'fall' });
  });
});

describe('selectUpcoming', () => {
  const params = { year: 2027, season: 'winter' } as const;

  it('keeps new TV and ONA anime of the season, most anticipated first', () => {
    const items = selectUpcoming(
      [
        entry(1, { members: 5_000 }),
        entry(2, { members: 90_000 }),
        entry(3, { members: 90_000 }), // same members: lower id first
        entry(4, { type: 'ona', members: 7_000 }),
        entry(5, { type: 'movie', members: 200_000 }),
        entry(6, { season: 'fall', year: 2026, members: 300_000 }), // continuing from last season
        entry(7, { year: 2026, members: 300_000 }),
        entry(8, { members: null }),
      ],
      params,
    );
    expect(items.map((i) => i.malId)).toEqual([2, 3, 4, 1, 8]);
    expect(items[0]).toMatchObject({ type: 'TV', members: 90_000, displayTitle: 'Title 2' });
    expect(items[4]!.members).toBe(0);
    expect(items[2]!.type).toBe('ONA');
  });

  it('drops repeated entries and prefers the English title for display', () => {
    const items = selectUpcoming(
      [entry(1, { titleEnglish: 'English One' }), entry(1, { titleEnglish: 'Other' })],
      params,
    );
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ displayTitle: 'English One', title: 'Title 1' });
  });
});

describe('dates', () => {
  it('parses full, month-only and year-only dates', () => {
    expect(parseStartDate('2027-01-08')).toEqual({ year: 2027, month: 1, day: 8 });
    expect(parseStartDate('2027-02')).toEqual({ year: 2027, month: 2, day: null });
    expect(parseStartDate('2027')).toEqual({ year: 2027, month: null, day: null });
    expect(parseStartDate('2027-13-01')).toBeNull();
    expect(parseStartDate('soon')).toBeNull();
    expect(parseStartDate(null)).toBeNull();
  });

  it('formats premieres with the weekday of the exact date', () => {
    expect(formatPremiere('2027-01-08')).toBe('Jan 8 (Fri)');
    expect(formatPremiere('2027-04-04')).toBe('Apr 4 (Sun)');
    expect(formatPremiere('2027-02')).toBe('February');
    expect(formatPremiere('2027')).toBe('TBA');
    expect(formatPremiere(null)).toBe('TBA');
    expect(formatPremiereShort('2027-01-08')).toBe('Jan 8');
    expect(formatPremiereShort('2027-02')).toBe('Feb');
    expect(formatPremiereShort(null)).toBe('TBA');
  });

  it('formats the Japan broadcast slot', () => {
    expect(formatBroadcast({ day: 'friday', time: '23:00' })).toBe('Fridays 23:00 JST');
    expect(formatBroadcast({ day: 'sunday', time: null })).toBe('Sundays');
    expect(formatBroadcast(null)).toBeNull();
  });
});

describe('orderForPoster', () => {
  it('orders exact dates first, then month-only, then undated, ties by members', () => {
    const ordered = orderForPoster([
      item(1, { startDate: null }),
      item(2, { startDate: '2027-02' }),
      item(3, { startDate: '2027-01-15' }),
      item(4, { startDate: '2027-01-08', members: 10 }),
      item(5, { startDate: '2027-01-08', members: 99 }),
      item(6, { startDate: '2027-01' }),
      item(7, { startDate: '2027' }),
    ]);
    expect(ordered.map((i) => i.malId)).toEqual([5, 4, 3, 6, 2, 1, 7]);
  });

  it('does not change the input', () => {
    const input = [item(1, { startDate: null }), item(2)];
    orderForPoster(input);
    expect(input.map((i) => i.malId)).toEqual([1, 2]);
  });
});

describe('listItemOf', () => {
  it('shows an exact date with its weekday and Japan time in place of the score', () => {
    const card = listItemOf(item(1, { broadcast: { day: 'friday', time: '23:00' } }), 2027);
    expect(card).toMatchObject({
      score: null,
      dateLabel: 'Jan 8',
      dateSub: 'Fri · 23:00 JST',
      displayTitle: 'Title 1',
      type: 'TV',
      year: 2027,
      episodes: 12,
    });
  });

  it('leaves the time out when no slot is known', () => {
    expect(listItemOf(item(1), 2027).dateSub).toBe('Fri');
  });

  it('shows the month and "Date TBA" while only the month is known', () => {
    expect(listItemOf(item(1, { startDate: '2027-02' }), 2027)).toMatchObject({
      dateLabel: 'February',
      dateSub: 'Date TBA',
    });
  });

  it('shows TBA when no month is known', () => {
    for (const startDate of [null, '2027']) {
      expect(listItemOf(item(1, { startDate }), 2027)).toMatchObject({
        dateLabel: 'TBA',
        dateSub: 'Not announced',
      });
    }
  });

  it('passes the genres, banner and cover through for the card art and chips', () => {
    const card = listItemOf(
      item(1, {
        genres: ['Action', 'Comedy'],
        bannerUrl: 'https://s4.anilist.co/banner.jpg',
        coverUrl: 'https://cdn.myanimelist.net/c.jpg',
      }),
      2027,
    );
    expect(card).toMatchObject({
      genres: ['Action', 'Comedy'],
      bannerUrl: 'https://s4.anilist.co/banner.jpg',
      coverUrl: 'https://cdn.myanimelist.net/c.jpg',
    });
  });
});

describe('buildUpcomingCopy', () => {
  const upcoming = (titleLength: number, count = 10): Upcoming => ({
    year: 2027,
    season: 'winter',
    malIds: Array.from({ length: count }, (_, i) => i + 1),
    items: Array.from({ length: count }, (_, i) =>
      item(i + 1, {
        displayTitle: 'A'.repeat(titleLength),
        startDate: `2027-01-${String(i + 1).padStart(2, '0')}`,
      }),
    ),
  });
  const now = new Date('2026-10-06T12:00:00Z');

  it('writes the headline, highlight and house hashtags', () => {
    const copy = buildUpcomingCopy(upcoming(10), now);
    expect(copy.headline).toBe('WINTER 2027 ANIME TO WATCH');
    expect(copy.highlight).toBe('WINTER 2027');
    expect(copy.headline).toContain(copy.highlight);
    expect(copy.hashtags[0]).toBe('#WinterAnime2027');
    expect(copy.hashtags.slice(-2)).toEqual(['#OtakuPlay', '#anime']);
    expect(copy.caption).toContain('Jan 1 - AAAAAAAAAA (TV)');
    expect(copy.caption).toContain('as of Oct 6, 2026');
    expect(copy.caption).not.toContain('#');
    expect(copy.caption).not.toContain('★');
  });

  it('shortens very long titles to stay within the caption limit', () => {
    const copy = buildUpcomingCopy(upcoming(120), now);
    expect(copy.caption.length).toBeLessThanOrEqual(MAX_UPCOMING_CAPTION_LENGTH);
    expect(copy.caption).toContain('…');
  });

  it('keeps a full set of 20 anime within the caption limit', () => {
    for (const titleLength of [10, 40, 120]) {
      const copy = buildUpcomingCopy(upcoming(titleLength, 20), now);
      expect(copy.caption.length).toBeLessThanOrEqual(MAX_UPCOMING_CAPTION_LENGTH);
      expect(copy.caption).toContain('Jan 1 - ');
    }
  });
});

describe('upcomingSchema', () => {
  const base = { year: 2027, season: 'winter', items: [] };

  it('needs 3 to 20 picked anime', () => {
    expect(MAX_UPCOMING_ITEMS).toBe(20);
    expect(upcomingSchema.safeParse({ ...base, malIds: [1, 2] }).success).toBe(false);
    expect(upcomingSchema.safeParse({ ...base, malIds: [1, 2, 3] }).success).toBe(true);
    expect(
      upcomingSchema.safeParse({ ...base, malIds: Array.from({ length: 20 }, (_, i) => i + 1) })
        .success,
    ).toBe(true);
    expect(
      upcomingSchema.safeParse({ ...base, malIds: Array.from({ length: 21 }, (_, i) => i + 1) })
        .success,
    ).toBe(false);
  });

  it('still parses an item saved before genres and banners existed', () => {
    const old = Object.fromEntries(
      Object.entries(item(1)).filter(([key]) => key !== 'genres' && key !== 'bannerUrl'),
    );
    const parsed = upcomingSchema.parse({ ...base, malIds: [1, 2, 3], items: [old] });
    expect(parsed.items[0]).toMatchObject({ genres: [], bannerUrl: null });
  });
});

describe('UpcomingService banners', () => {
  const log = { warn: vi.fn(), error: vi.fn(), info: vi.fn() } as unknown as Logger;
  const entries = [1, 2, 3, 4].map((id) => entry(id, { startDate: `2027-01-0${id}` }));
  const source: SeasonSource = {
    season: async () => ({ entries, source: 'mal' }),
  };

  type ArtStub = { lookup: ReturnType<typeof vi.fn> };

  /** A minimal Prisma stand-in: one stored post, and the updates written back to it. */
  const setup = (previousItems: UpcomingItem[], art?: ArtStub) => {
    const update = vi.fn(async (_args: { data: { upcoming?: Upcoming } }) => ({}));
    const db = {
      post: {
        findUniqueOrThrow: async () => ({
          template: 'UPCOMING',
          headline: null,
          highlight: null,
          tag: 'UPCOMING SEASON',
          hashtags: [],
          imageUrl: null,
          imageWidth: null,
          imageHeight: null,
          upcoming: { year: 2027, season: 'winter', malIds: [1, 2, 3], items: previousItems },
        }),
        update,
      },
    } as unknown as PrismaClient;
    const render = vi.fn(async () => {});
    const service = new UpcomingService({
      db,
      source,
      art,
      posts: { render },
      log,
      artDelayMs: 0,
      now: () => new Date('2026-10-06T12:00:00Z'),
    });
    const stored = () => {
      const written = update.mock.calls.map(([args]) => args.data.upcoming).find((u) => !!u);
      if (!written) throw new Error('the build never wrote the poster data');
      return written;
    };
    return { service, render, stored };
  };

  it('stores an AniList banner for each picked anime', async () => {
    const art: ArtStub = {
      lookup: vi.fn(async ({ malId }: { malId: number }) => ({
        bannerUrl: `https://s4.anilist.co/${malId}.jpg`,
      })),
    };
    const { service, render, stored } = setup([], art);
    await service.build('post1');
    expect(stored().items.map((i) => i.bannerUrl)).toEqual([
      'https://s4.anilist.co/1.jpg',
      'https://s4.anilist.co/2.jpg',
      'https://s4.anilist.co/3.jpg',
    ]);
    expect(render).toHaveBeenCalledTimes(1);
  });

  it('keeps going without a banner when AniList fails or has none', async () => {
    const art: ArtStub = {
      lookup: vi.fn(async ({ malId }: { malId: number }) => {
        if (malId === 1) throw new Error('AniList down');
        return malId === 2 ? { bannerUrl: null } : { bannerUrl: 'https://s4.anilist.co/3.jpg' };
      }),
    };
    const { service, render, stored } = setup([], art);
    await service.build('post1');
    expect(stored().items.map((i) => i.bannerUrl)).toEqual([
      null,
      null,
      'https://s4.anilist.co/3.jpg',
    ]);
    expect(render).toHaveBeenCalledTimes(1);
  });

  it('reuses a banner found earlier instead of asking AniList again', async () => {
    const art: ArtStub = {
      lookup: vi.fn(async () => ({ bannerUrl: 'https://s4.anilist.co/new.jpg' })),
    };
    const earlier = item(1, { bannerUrl: 'https://s4.anilist.co/old.jpg' });
    const { service, stored } = setup([earlier], art);
    await service.build('post1');
    expect(stored().items[0]!.bannerUrl).toBe('https://s4.anilist.co/old.jpg');
    expect(art.lookup).toHaveBeenCalledTimes(2); // only the two without a banner
  });

  it('builds without banners when no AniList client is configured', async () => {
    const { service, stored } = setup([]);
    await service.build('post1');
    expect(stored().items.every((i) => i.bannerUrl === null)).toBe(true);
    expect(stored().items.map((i) => i.genres)).toEqual([
      ['Action', 'Fantasy'],
      ['Action', 'Fantasy'],
      ['Action', 'Fantasy'],
    ]);
  });
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('season sources carry the air dates', () => {
  it('Jikan: maps the premiere date, broadcast, members and episodes', async () => {
    const fetchImpl = vi.fn(async () =>
      json({
        pagination: { has_next_page: false },
        data: [
          {
            mal_id: 1,
            url: 'https://myanimelist.net/anime/1',
            title: 'Romaji 1',
            type: 'TV',
            season: 'winter',
            year: 2027,
            members: 123_456,
            episodes: 12,
            genres: [{ name: 'Action' }, { name: 'Fantasy' }],
            aired: { prop: { from: { year: 2027, month: 1, day: 8 } } },
            broadcast: { day: 'Fridays', time: '23:00', timezone: 'Asia/Tokyo' },
          },
          {
            mal_id: 2,
            url: 'https://myanimelist.net/anime/2',
            title: 'Romaji 2',
            type: 'TV',
            season: 'winter',
            year: 2027,
            members: 5,
            episodes: null,
            aired: { prop: { from: { year: 2027, month: 2, day: null } } },
            broadcast: { day: null, time: null },
          },
        ],
      }),
    );
    const [first, second] = await new JikanClient(fetchImpl as typeof fetch).season(
      2027,
      'winter',
      ['tv'],
    );
    expect(first).toMatchObject({
      startDate: '2027-01-08',
      broadcast: { day: 'friday', time: '23:00' },
      members: 123_456,
      episodes: 12,
      genres: ['Action', 'Fantasy'],
    });
    expect(second).toMatchObject({
      startDate: '2027-02',
      broadcast: null,
      members: 5,
      episodes: null,
    });
  });

  it('MAL API: asks for and maps the date fields', async () => {
    const urls: string[] = [];
    const fetchImpl = vi.fn(async (url: string | URL | Request) => {
      urls.push(String(url));
      return json({
        data: [
          {
            node: {
              id: 1,
              title: 'Romaji 1',
              media_type: 'tv',
              start_season: { year: 2027, season: 'winter' },
              start_date: '2027-01-08',
              broadcast: { day_of_the_week: 'friday', start_time: '23:00' },
              num_list_users: 50_000,
              num_episodes: 0,
              genres: [{ id: 1, name: 'Comedy' }],
            },
          },
          {
            node: {
              id: 2,
              title: 'Romaji 2',
              media_type: 'ona',
              start_season: { year: 2027, season: 'winter' },
              num_list_users: 10,
              num_episodes: 24,
            },
          },
        ],
        paging: {},
      });
    });
    const { entries } = await new MalApiClient('abc123', fetchImpl as typeof fetch).season({
      year: 2027,
      season: 'winter',
      types: ['tv', 'ona'],
    });

    expect(urls[0]).toMatch(/fields=[^&]*start_date/);
    expect(urls[0]).toMatch(/fields=[^&]*broadcast/);
    expect(urls[0]).toMatch(/fields=[^&]*num_list_users/);
    expect(urls[0]).toMatch(/fields=[^&]*genres/);
    expect(entries[0]).toMatchObject({
      startDate: '2027-01-08',
      broadcast: { day: 'friday', time: '23:00' },
      members: 50_000,
      episodes: null, // MAL reports 0 while the count is unknown
      genres: ['Comedy'],
    });
    expect(entries[1]).toMatchObject({
      startDate: null,
      broadcast: null,
      members: 10,
      episodes: 24,
    });
  });
});
