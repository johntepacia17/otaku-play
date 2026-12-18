import type { PrismaClient } from '@otakuplay/db';
import { describe, expect, it, vi } from 'vitest';
import {
  CuratedListService,
  LIST_PAGE_SIZE,
  assertListSize,
  buildCuratedListCopy,
  curatedListSchema,
  isRestrictedRating,
  listPageCount,
  pageItems,
  parseMalIdList,
  setCuratedListIntro,
  type CuratedList,
} from '../src/curated-lists';
import { toAnimeCard, type AnimeDetails, type AnimeLookup } from '../src/recommendations';

const details = (malId: number, over: Partial<AnimeDetails> = {}): AnimeDetails => ({
  malId,
  url: `https://myanimelist.net/anime/${malId}`,
  title: `Romaji ${malId}`,
  titleEnglish: `English ${malId}`,
  type: 'TV',
  episodes: 12,
  score: 8.45,
  scoredBy: 100_000,
  year: 2019,
  startDate: '2019-04-01',
  synopsis: 'A story.',
  coverUrl: `https://cdn.myanimelist.net/images/anime/${malId}l.jpg`,
  genres: ['Drama', 'Romance', 'Slice of Life', 'Comedy'],
  studio: 'Studio',
  rating: 'PG-13 - Teens 13 or older',
  ...over,
});

const list = (count: number, over: Partial<CuratedList> = {}): CuratedList => ({
  malIds: Array.from({ length: count }, (_, i) => i + 1),
  items: Array.from({ length: count }, (_, i) => toAnimeCard(details(i + 1))),
  intro: null,
  fetchedAt: '2026-10-04T00:00:00.000Z',
  ...over,
});

const INTRO =
  'These are quiet stories for nights when you want the room to yourself. Each one rewards your full attention. Pick the mood that fits.';

describe('list size and pages', () => {
  it('counts the cover plus one page per anime', () => {
    expect(listPageCount(3)).toBe(4);
    expect(listPageCount(20)).toBe(21);
    expect(listPageCount(5, 4)).toBe(3);
  });

  it('slices the anime shown on each page; the cover shows none', () => {
    const items = Array.from({ length: 12 }, (_, i) => i + 1);
    expect(LIST_PAGE_SIZE).toBe(1);
    expect(pageItems(items, 0)).toEqual([]);
    expect(pageItems(items, 1)).toEqual([1]);
    expect(pageItems(items, 12)).toEqual([12]);
    expect(pageItems(items, 13)).toEqual([]);
    expect(pageItems(items, 3, 4)).toEqual([9, 10, 11, 12]);
  });

  it('accepts 3 to 20 anime and refuses anything else', () => {
    expect(() => assertListSize([1, 2])).toThrow(/3-20/);
    expect(() => assertListSize([1, 2, 3])).not.toThrow();
    expect(() => assertListSize(Array.from({ length: 21 }, (_, i) => i + 1))).toThrow(/3-20/);
  });

  it('accepts items stored before banners existed, and with a banner', () => {
    const legacy = list(3);
    expect(legacy.items[0]).not.toHaveProperty('bannerUrl');
    expect(curatedListSchema.safeParse(legacy).success).toBe(true);
    const withBanner = list(3);
    withBanner.items[0]!.bannerUrl = 'https://s4.anilist.co/banner/1.jpg';
    withBanner.items[1]!.bannerUrl = null;
    expect(curatedListSchema.parse(withBanner).items[0]!.bannerUrl).toBe(
      'https://s4.anilist.co/banner/1.jpg',
    );
  });

  it('validates the stored shape', () => {
    expect(curatedListSchema.safeParse(list(5)).success).toBe(true);
    expect(curatedListSchema.safeParse({ malIds: [1, 2], items: [], intro: null }).success).toBe(
      false,
    );
  });
});

describe('parseMalIdList', () => {
  it('reads links and ids separated by spaces, commas and new lines, in order', () => {
    expect(parseMalIdList('52991, https://myanimelist.net/anime/457/Mushishi\n  1535 ')).toEqual([
      52991, 457, 1535,
    ]);
  });

  it('keeps the first position of a duplicate', () => {
    expect(parseMalIdList('1 2 1 3')).toEqual([1, 2, 3]);
  });

  it('names the entry it cannot read', () => {
    expect(() => parseMalIdList('1 Frieren 3')).toThrow(/"Frieren"/);
  });
});

describe('isRestrictedRating', () => {
  it('flags the adult rating in Jikan and MAL wording only', () => {
    expect(isRestrictedRating('Rx - Hentai')).toBe(true);
    expect(isRestrictedRating('rx')).toBe(true);
    expect(isRestrictedRating('R+ - Mild Nudity')).toBe(false);
    expect(isRestrictedRating('r+')).toBe(false);
    expect(isRestrictedRating('R - 17+ (violence & profanity)')).toBe(false);
    expect(isRestrictedRating(null)).toBe(false);
    expect(isRestrictedRating(undefined)).toBe(false);
  });
});

describe('buildCuratedListCopy', () => {
  it('numbers every anime with year, episodes and score', () => {
    const { caption } = buildCuratedListCopy(list(3), 'ANIME YOU SHOULD WATCH ALONE');
    expect(caption).toContain('ANIME YOU SHOULD WATCH ALONE:');
    expect(caption).toContain('1. English 1 (2019 · 12 eps · MAL 8.45)');
    expect(caption).toContain('3. English 3 (2019 · 12 eps · MAL 8.45)');
    expect(caption).toMatch(/Which one are you watching first\?$/);
  });

  it('puts the intro first once Claude Code has written it', () => {
    const { caption } = buildCuratedListCopy(list(3, { intro: INTRO }), 'MY LIST');
    expect(caption.startsWith(INTRO)).toBe(true);
    expect(caption.indexOf('MY LIST:')).toBeGreaterThan(INTRO.length);
  });

  it('leaves out facts MyAnimeList does not know', () => {
    const items = [
      toAnimeCard(details(1, { year: null, episodes: null, score: null })),
      toAnimeCard(details(2, { episodes: 1 })),
      toAnimeCard(details(3)),
    ];
    const { caption } = buildCuratedListCopy(list(3, { items }), 'X');
    expect(caption).toContain('1. English 1\n');
    expect(caption).toContain('2. English 2 (2019 · 1 ep · MAL 8.45)');
  });

  it('keeps a 20-title list inside the caption limit', () => {
    const items = Array.from({ length: 20 }, (_, i) =>
      toAnimeCard(
        details(i + 1, { titleEnglish: `A very long anime title number ${i + 1} `.repeat(3) }),
      ),
    );
    const { caption } = buildCuratedListCopy(list(20, { items }), 'LONG LIST');
    expect(caption.length).toBeLessThanOrEqual(1400);
  });

  it('adds fixed hashtags and the first titles, without duplicates', () => {
    const { hashtags } = buildCuratedListCopy(list(3), 'X');
    expect(hashtags).toContain('#OtakuPlay');
    expect(hashtags).toContain('#AnimeRecommendation');
    expect(new Set(hashtags.map((h) => h.toLowerCase())).size).toBe(hashtags.length);
  });
});

/** Just enough of Prisma for the services: one post row held in memory. */
function fakeDb(post: Record<string, unknown>) {
  const row = { ...post };
  const db = {
    post: {
      findMany: vi.fn(async () => []),
      findUniqueOrThrow: vi.fn(async () => ({ ...row })),
      update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        Object.assign(row, data);
        return { ...row };
      }),
    },
  };
  return { db: db as unknown as PrismaClient, row, update: db.post.update };
}

const basePost = (curatedList: unknown, over: Record<string, unknown> = {}) => ({
  id: 'p1',
  template: 'CURATED_LIST',
  status: 'GENERATING',
  headline: 'ANIME YOU SHOULD WATCH ALONE',
  highlight: null,
  tag: 'RECOMMENDATIONS',
  hashtags: [] as string[],
  imageUrl: null,
  imageWidth: null,
  imageHeight: null,
  curatedList,
  ...over,
});

const lookupOf = (byId: Record<number, AnimeDetails | null>): AnimeLookup => ({
  anime: vi.fn(async (malId: number) => byId[malId] ?? null),
  recommendations: vi.fn(async () => []),
  searchAnime: vi.fn(async () => []),
});

const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } as never;

describe('CuratedListService.build', () => {
  const draft = (malIds: number[], items: CuratedList['items'] = []) => ({
    malIds,
    items,
    intro: null,
  });

  it('loads the anime in the picked order, writes the copy and renders', async () => {
    const { db, row } = fakeDb(basePost(draft([3, 1, 2])));
    const render = vi.fn(async () => {});
    const lookup = lookupOf({ 1: details(1), 2: details(2), 3: details(3) });
    await new CuratedListService({ db, lookup, posts: { render }, log }).build('p1');

    const stored = curatedListSchema.parse(row.curatedList);
    expect(stored.items.map((item) => item.malId)).toEqual([3, 1, 2]);
    expect(stored.items[0]!.genres).toHaveLength(3);
    expect(row.caption).toContain('1. English 3');
    // The cover's background is the art of one of the list's anime.
    expect(stored.items.map((item) => item.artUrl ?? item.coverUrl)).toContain(row.imageUrl);
    expect(render).toHaveBeenCalledWith('p1');
  });

  it('keeps titles edited by hand and the intro on a refresh', async () => {
    const items = [1, 2, 3].map((id) => toAnimeCard(details(id)));
    items[1]!.displayTitle = 'My own title';
    const { db, row } = fakeDb(
      basePost({ malIds: [1, 2, 3], items, intro: INTRO }, { imageUrl: items[0]!.coverUrl }),
    );
    const lookup = lookupOf({ 1: details(1), 2: details(2), 3: details(3) });
    await new CuratedListService({ db, lookup, posts: { render: async () => {} }, log }).build(
      'p1',
    );

    const stored = curatedListSchema.parse(row.curatedList);
    expect(stored.items[1]!.displayTitle).toBe('My own title');
    expect(stored.intro).toBe(INTRO);
    expect(row.caption).toContain('2. My own title');
  });

  it('keeps a hero image the user picked', async () => {
    const items = [1, 2, 3].map((id) => toAnimeCard(details(id)));
    const { db, row } = fakeDb(
      basePost(
        { malIds: [1, 2, 3], items, intro: null },
        { imageUrl: 'https://example.com/hero.jpg', imageWidth: 1920, imageHeight: 1080 },
      ),
    );
    const lookup = lookupOf({ 1: details(1), 2: details(2), 3: details(3) });
    await new CuratedListService({ db, lookup, posts: { render: async () => {} }, log }).build(
      'p1',
    );
    expect(row.imageUrl).toBe('https://example.com/hero.jpg');
    expect(row.imageWidth).toBe(1920);
  });

  it('refuses an Rx title, marks the post FAILED and does not render', async () => {
    const { db, row } = fakeDb(basePost(draft([1, 2, 3])));
    const render = vi.fn(async () => {});
    const lookup = lookupOf({
      1: details(1),
      2: details(2, { title: 'Spicy', rating: 'Rx - Hentai' }),
      3: details(3),
    });
    // A domain problem is reported on the post, not retried by the queue.
    await new CuratedListService({ db, lookup, posts: { render }, log }).build('p1');

    expect(row.status).toBe('FAILED');
    expect(row.error).toMatch(/Spicy .*rated Rx/);
    expect(render).not.toHaveBeenCalled();
  });

  it('fails clearly for a missing anime or one without a cover', async () => {
    const missing = fakeDb(basePost(draft([1, 2, 3])));
    await new CuratedListService({
      db: missing.db,
      lookup: lookupOf({ 1: details(1), 3: details(3) }),
      posts: { render: async () => {} },
      log,
    }).build('p1');
    expect(missing.row.error).toMatch(/no anime with id 2/);

    const noCover = fakeDb(basePost(draft([1, 2, 3])));
    await new CuratedListService({
      db: noCover.db,
      lookup: lookupOf({ 1: details(1), 2: details(2, { coverUrl: null }), 3: details(3) }),
      posts: { render: async () => {} },
      log,
    }).build('p1');
    expect(noCover.row.error).toMatch(/no cover art/);
  });

  it('rethrows source outages so the queue retries them', async () => {
    const { db, row } = fakeDb(basePost(draft([1, 2, 3])));
    const lookup: AnimeLookup = {
      ...lookupOf({}),
      anime: vi.fn(async () => {
        throw new Error('Jikan responded 503');
      }),
    };
    await expect(
      new CuratedListService({ db, lookup, posts: { render: async () => {} }, log }).build('p1'),
    ).rejects.toThrow('503');
    expect(row.status).toBe('FAILED');
  });

  it('refuses a post of another template', async () => {
    const { db } = fakeDb(basePost(draft([1, 2, 3]), { template: 'RANKING' }));
    await expect(
      new CuratedListService({
        db,
        lookup: lookupOf({}),
        posts: { render: async () => {} },
        log,
      }).build('p1'),
    ).rejects.toThrow(/not a list post/);
  });
});

describe('CuratedListService.build banners', () => {
  const draft = { malIds: [1, 2, 3], items: [], intro: null };
  const lookup = lookupOf({ 1: details(1), 2: details(2), 3: details(3) });
  const artwork = (malId: number, bannerUrl: string | null) =>
    ({
      anilistId: malId,
      malId,
      title: 't',
      format: null,
      year: null,
      studio: null,
      coverUrl: null,
      bannerUrl,
    }) as never;

  it('stores the AniList banner of each anime, and null where there is none', async () => {
    const { db, row } = fakeDb(basePost(draft));
    const art = {
      lookup: vi.fn(async ({ malId }: { malId?: number }) =>
        malId === 2
          ? artwork(2, null)
          : artwork(malId!, `https://s4.anilist.co/banner/${malId}.jpg`),
      ),
    };
    await new CuratedListService({
      db,
      lookup,
      art,
      artDelayMs: 0,
      posts: { render: async () => {} },
      log,
    }).build('p1');

    const items = curatedListSchema.parse(row.curatedList).items;
    expect(items.map((item) => item.bannerUrl)).toEqual([
      'https://s4.anilist.co/banner/1.jpg',
      null,
      'https://s4.anilist.co/banner/3.jpg',
    ]);
    expect(art.lookup).toHaveBeenCalledWith({ malId: 1 });
  });

  it('still builds when AniList fails or is missing', async () => {
    const failing = fakeDb(basePost(draft));
    const render = vi.fn(async () => {});
    await new CuratedListService({
      db: failing.db,
      lookup,
      art: {
        lookup: vi.fn(async () => {
          throw new Error('AniList responded 429');
        }),
      },
      artDelayMs: 0,
      posts: { render },
      log,
    }).build('p1');
    expect(failing.row.status).not.toBe('FAILED');
    expect(
      curatedListSchema
        .parse(failing.row.curatedList)
        .items.every((item) => item.bannerUrl === null),
    ).toBe(true);
    expect(render).toHaveBeenCalled();

    const none = fakeDb(basePost(draft));
    await new CuratedListService({
      db: none.db,
      lookup,
      artDelayMs: 0,
      posts: { render: async () => {} },
      log,
    }).build('p1');
    expect(curatedListSchema.parse(none.row.curatedList).items).toHaveLength(3);
  });
});

describe('setCuratedListIntro', () => {
  const built = () => fakeDb(basePost(list(3), { status: 'READY' }));

  it('stores the intro and rebuilds the caption around it', async () => {
    const { db, row } = built();
    const caption = await setCuratedListIntro(db, 'p1', INTRO);
    expect(caption.startsWith(INTRO)).toBe(true);
    expect(curatedListSchema.parse(row.curatedList).intro).toBe(INTRO);
    expect(row.caption).toBe(caption);
  });

  it('rejects an intro that breaks the house rules', async () => {
    const { db } = built();
    await expect(setCuratedListIntro(db, 'p1', 'One sentence only.')).rejects.toThrow(/use 2-4/);
    await expect(
      setCuratedListIntro(db, 'p1', `${INTRO} Watch at https://example.com now.`),
    ).rejects.toThrow(/links/);
  });

  it('refuses once the post is approved or published', async () => {
    const { db } = fakeDb(basePost(list(3), { status: 'APPROVED' }));
    await expect(setCuratedListIntro(db, 'p1', INTRO)).rejects.toThrow(/can no longer change/);
  });

  it('refuses before the list has been built', async () => {
    const { db } = fakeDb(basePost({ malIds: [1, 2, 3], items: [], intro: null }));
    await expect(setCuratedListIntro(db, 'p1', INTRO)).rejects.toThrow(/not been built/);
  });
});
