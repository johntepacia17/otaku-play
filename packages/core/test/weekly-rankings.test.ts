import { describe, expect, it, vi } from 'vitest';
import { JikanClient } from '../src/images/sources/jikan';
import { toDbSafeText } from '../src/news/html';
import {
  FallbackRelationSource,
  MalRelationSource,
  buildWeekly,
  buildWeeklyCopy,
  createWeeklyRankingDraft,
  currentSeason,
  rankingSchema,
  runWeeklyRankings,
  seasonWeek,
  type Ranking,
  type SeasonEntry,
} from '../src/rankings';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const entry = (malId: number, over: Partial<SeasonEntry> = {}): SeasonEntry => ({
  malId,
  url: `https://myanimelist.net/anime/${malId}`,
  title: `Title ${malId}`,
  titleEnglish: null,
  type: 'tv',
  score: 8,
  scoredBy: 5000,
  coverUrl: `https://cdn.myanimelist.net/images/anime/${malId}l.jpg`,
  studio: 'Studio',
  season: 'fall',
  year: 2026,
  startDate: '2026-10-02',
  broadcast: null,
  members: 50_000,
  episodes: 12,
  genres: ['Action'],
  airing: true,
  ...over,
});

const params = {
  year: 2026,
  season: 'fall' as const,
  types: ['tv' as const],
  size: 5 as const,
  excludeSequels: false,
};
const asOf = new Date('2026-10-11T03:00:00Z');

/** A finished weekly chart whose pool holds the given scores, best first. */
const lastWeek = (scores: Record<number, number>, over: Partial<Ranking> = {}): Ranking => {
  const pool = Object.entries(scores)
    .map(([id, score]) => ({ malId: Number(id), score }))
    .sort((a, b) => b.score - a.score);
  return rankingSchema.parse({
    ...params,
    kind: 'weekly',
    week: 1,
    asOf: '2026-10-04T03:00:00Z',
    pool,
    weeksAtTop: 1,
    items: pool.slice(0, 5).map((p, i) => ({
      rank: i + 1,
      malId: p.malId,
      title: `Title ${p.malId}`,
      titleEnglish: null,
      displayTitle: `Title ${p.malId}`,
      score: p.score,
      scoredBy: 5000,
      coverUrl: null,
      type: 'TV',
      studio: null,
      url: `https://myanimelist.net/anime/${p.malId}`,
    })),
    ...over,
  });
};

describe('seasonWeek and currentSeason', () => {
  it('counts weeks from the first day of the season', () => {
    expect(seasonWeek(new Date('2026-10-01T00:00:00Z'))).toBe(1);
    expect(seasonWeek(new Date('2026-10-07T23:59:59Z'))).toBe(1);
    expect(seasonWeek(new Date('2026-10-11T03:00:00Z'))).toBe(2);
    expect(seasonWeek(new Date('2026-12-31T12:00:00Z'))).toBe(14);
    expect(seasonWeek(new Date('2027-01-04T00:00:00Z'))).toBe(1);
  });

  it('is the season the date falls in, with no grace period', () => {
    expect(currentSeason(new Date('2026-10-01T00:00:00Z'))).toEqual({ year: 2026, season: 'fall' });
    expect(currentSeason(new Date('2026-03-31T23:00:00Z'))).toEqual({
      year: 2026,
      season: 'winter',
    });
  });
});

describe('buildWeekly', () => {
  const entries = [
    entry(1, { score: 8.81 }),
    entry(2, { score: 8.66 }),
    entry(3, { score: 8.36, startDate: '2026-10-09' }),
    entry(4, { score: 8.29 }),
    entry(5, { score: 8.17 }),
    entry(6, { score: 7.9 }),
  ];

  it('ranks the airing anime and works out the change since last week', async () => {
    const result = await buildWeekly({
      entries,
      params,
      previous: lastWeek({ 1: 8.84, 2: 8.65, 3: 8.4, 5: 8.17 }),
      asOf,
    });
    expect(result.items.map((i) => [i.malId, i.delta])).toEqual([
      [1, -0.03],
      [2, 0.01],
      [3, -0.04],
      [4, null], // not in last week's pool: new, so no change to show
      [5, 0],
    ]);
  });

  it('works out how many places each anime moved since last week', async () => {
    // Last week by score: 2 (8.9), 1 (8.8), 3 (8.5), 5 (8.1); 4 is new.
    const result = await buildWeekly({
      entries,
      params,
      previous: lastWeek({ 2: 8.9, 1: 8.8, 3: 8.5, 5: 8.1 }),
      asOf,
    });
    expect(result.items.map((i) => [i.malId, i.rankChange])).toEqual([
      [1, 1], // was 2nd, now 1st
      [2, -1], // was 1st, now 2nd
      [3, 0],
      [4, null],
      [5, -1], // was 4th, now 5th
    ]);
  });

  it('shows no change at all in the first week', async () => {
    const result = await buildWeekly({ entries, params, previous: null, asOf });
    expect(result.items.every((i) => i.delta === null)).toBe(true);
    expect(result.weeksAtTop).toBe(1);
  });

  it('keeps every eligible anime in the pool, not only the top of the chart', async () => {
    const result = await buildWeekly({ entries, params, previous: null, asOf });
    expect(result.pool.map((p) => p.malId)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('flags the anime whose first episode aired in the last 7 days', async () => {
    const result = await buildWeekly({
      entries: [
        ...entries.slice(0, 4),
        entry(5, { score: 8.1, startDate: '2026-10-04' }), // exactly a week earlier: not new
        entry(7, { score: 8.2, startDate: '2026-10' }), // date not known to the day: never flagged
      ],
      params,
      previous: null,
      asOf,
    });
    expect(Object.fromEntries(result.items.map((i) => [i.malId, i.badge]))).toEqual({
      1: null,
      2: null,
      3: 'first-ep',
      4: null,
      7: null,
    });
  });

  it('counts the weeks the same anime stays at #1, and restarts when it changes', async () => {
    const held = await buildWeekly({
      entries,
      params,
      previous: lastWeek({ 1: 8.9, 2: 8.5 }, { weeksAtTop: 3 }),
      asOf,
    });
    expect(held.weeksAtTop).toBe(4);

    const changed = await buildWeekly({
      entries,
      params,
      previous: lastWeek({ 2: 8.9, 1: 8.5 }, { weeksAtTop: 3 }),
      asOf,
    });
    expect(changed.weeksAtTop).toBe(1);
  });

  it('leaves out continuing shows, anime that are not airing, and ones with too few ratings', async () => {
    const result = await buildWeekly({
      entries: [
        ...entries,
        entry(8, { score: 9.5, season: 'summer' }), // continuing from an earlier season
        entry(9, { score: 9.4, airing: false }), // finished or not started
        entry(10, { score: 9.3, scoredBy: 299 }), // too few votes
        entry(11, { score: 9.2, airing: null, scoredBy: 300 }), // source does not say: kept
      ],
      params,
      previous: null,
      asOf,
    });
    expect(result.items.map((i) => i.malId)).toEqual([11, 1, 2, 3, 4]);
  });

  it('refuses a half-empty chart', async () => {
    await expect(
      buildWeekly({ entries: entries.slice(0, 3), params, previous: null, asOf }),
    ).rejects.toThrow(/Only 3 airing Fall 2026 anime/);
  });

  describe('excluding sequels', () => {
    const sequels = new Set([2, 4]);
    const sequelParams = { ...params, excludeSequels: true };

    it('skips sequels and stops looking once the chart is full', async () => {
      const many = [...entries, entry(12, { score: 7.5 }), entry(13, { score: 7.4 })];
      const isSequel = vi.fn(async (id: number) => sequels.has(id));
      const result = await buildWeekly({
        entries: many,
        params: sequelParams,
        previous: null,
        asOf,
        isSequel,
      });
      expect(result.items.map((i) => i.malId)).toEqual([1, 3, 5, 6, 12]);
      expect(result.items.map((i) => i.rank)).toEqual([1, 2, 3, 4, 5]);
      expect(isSequel.mock.calls.map(([id]) => id)).toEqual([1, 2, 3, 4, 5, 6, 12]); // 13 never checked
      expect([...result.originals].sort((a, b) => a - b)).toEqual([1, 3, 5, 6, 12]);
    });

    it('reuses the originals found by earlier builds', async () => {
      const isSequel = vi.fn(async (id: number) => sequels.has(id));
      const many = [...entries, entry(12, { score: 7.5 })];
      await buildWeekly({
        entries: many,
        params: { ...sequelParams, originals: [1, 3] },
        previous: null,
        asOf,
        isSequel,
      });
      expect(isSequel.mock.calls.map(([id]) => id)).toEqual([2, 4, 5, 6, 12]);
    });

    it('says so when too few originals remain', async () => {
      await expect(
        buildWeekly({
          entries,
          params: sequelParams,
          previous: null,
          asOf,
          isSequel: async () => true,
        }),
      ).rejects.toThrow(/that are not sequels/);
    });
  });
});

describe('relation sources', () => {
  it('MAL: a prequel, parent story or alternative version makes a sequel, and the client id goes only to MAL', async () => {
    const calls: { url: string; headers: HeadersInit | undefined }[] = [];
    const source = (types: string[]) =>
      new MalRelationSource(
        'id123',
        vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
          calls.push({ url: String(url), headers: init?.headers });
          return json({ related_anime: types.map((relation_type) => ({ relation_type })) });
        }) as typeof fetch,
      );

    expect(await source(['sequel', 'side_story']).isSequel(1)).toBe(false);
    expect(await source(['prequel']).isSequel(2)).toBe(true);
    expect(await source(['parent_story']).isSequel(3)).toBe(true);
    expect(await source(['alternative_version']).isSequel(4)).toBe(true);
    expect(calls[0]!.url).toBe('https://api.myanimelist.net/v2/anime/1?fields=related_anime');
    expect(calls[0]!.headers).toMatchObject({ 'X-MAL-CLIENT-ID': 'id123' });
  });

  it('MAL: reports an API error', async () => {
    const source = new MalRelationSource('id', vi.fn(async () => json({}, 403)) as typeof fetch);
    await expect(source.isSequel(1)).rejects.toThrow(/responded 403/);
  });

  it('Jikan: reads the relation names', async () => {
    const jikan = (names: string[]) =>
      new JikanClient(
        vi.fn(async () =>
          json({ data: names.map((relation) => ({ relation, entry: [] })) }),
        ) as typeof fetch,
      );
    expect(await jikan(['Sequel', 'Adaptation']).isSequel(1)).toBe(false);
    expect(await jikan(['Prequel']).isSequel(1)).toBe(true);
    expect(await jikan(['Parent story']).isSequel(1)).toBe(true);
    expect(await jikan(['Alternative version']).isSequel(1)).toBe(true);
  });

  it('falls back to the secondary source when the primary fails', async () => {
    const primary = { isSequel: vi.fn(async () => Promise.reject(new Error('MAL down'))) };
    const secondary = { isSequel: vi.fn(async () => true) };
    expect(await new FallbackRelationSource(primary, secondary).isSequel(7)).toBe(true);
    expect(secondary.isSequel).toHaveBeenCalledWith(7);
  });
});

describe('rankingSchema', () => {
  it('still parses a season ranking saved before weekly charts existed', () => {
    const parsed = rankingSchema.parse({
      year: 2026,
      season: 'summer',
      types: ['tv'],
      size: 10,
      items: [
        {
          rank: 1,
          malId: 1,
          title: 'A',
          titleEnglish: null,
          displayTitle: 'A',
          score: 8,
          scoredBy: 4000,
          coverUrl: null,
          type: 'TV',
          studio: null,
          url: 'https://myanimelist.net/anime/1',
        },
      ],
    });
    expect(parsed.kind).toBe('season');
    expect(parsed.excludeSequels).toBe(false);
    expect(parsed.items[0]).toMatchObject({ delta: null, badge: null });
  });
});

describe('buildWeeklyCopy', () => {
  const ranking = (over: Partial<Ranking> = {}, titleLength = 12): Ranking => ({
    ...lastWeek({ 1: 8.81 }, { week: 2, asOf: asOf.toISOString(), weeksAtTop: 2, ...over }),
    size: 10,
    items: Array.from({ length: 10 }, (_, i) => ({
      rank: i + 1,
      malId: i + 1,
      title: 'x',
      titleEnglish: null,
      displayTitle: 'A'.repeat(titleLength),
      score: 8.81 - i * 0.1,
      scoredBy: 5000,
      coverUrl: null,
      type: 'TV',
      studio: null,
      url: `https://myanimelist.net/anime/${i + 1}`,
      delta: i === 0 ? -0.03 : i === 1 ? 0.01 : null,
      rankChange: null,
      badge: null,
    })),
    ...over,
  });
  const now = new Date('2026-10-11T12:00:00Z');

  it('writes the headline, highlight and weekly hashtags', () => {
    const copy = buildWeeklyCopy(ranking(), now);
    expect(copy.tag).toBe('WEEKLY RANKING');
    expect(copy.headline).toBe('FALL 2026 TOP ANIME: WEEK 2');
    expect(copy.highlight).toBe('WEEK 2');
    expect(copy.headline).toContain(copy.highlight);
    expect(copy.hashtags).toEqual([
      '#FallAnime2026',
      '#WeeklyAnimeRanking',
      '#OtakuPlay',
      '#anime',
    ]);
  });

  it('lists the score and signed change per line, with no source branding', () => {
    const { caption, hashtags } = buildWeeklyCopy(ranking(), now);
    expect(caption).toContain('1. AAAAAAAAAAAA (8.81, -0.03)');
    expect(caption).toContain('2. AAAAAAAAAAAA (8.71, +0.01)');
    expect(caption).toContain('3. AAAAAAAAAAAA (8.61)');
    expect(caption).not.toMatch(/myanimelist/i);
    expect(hashtags.join(' ')).not.toMatch(/myanimelist/i);
    expect(caption).not.toMatch(/#/);
  });

  it('marks the no-sequels chart', () => {
    const copy = buildWeeklyCopy(ranking({ excludeSequels: true }), now);
    expect(copy.caption).toContain('no sequels');
    expect(copy.hashtags).toContain('#NewAnime');
  });

  it('shortens long titles to stay within the caption limit and stays database-safe', () => {
    const { caption } = buildWeeklyCopy(ranking({}, 90), now);
    expect(caption.length).toBeLessThanOrEqual(700);
    expect(toDbSafeText(caption)).toBe(caption);
  });
});

describe('weekly drafts and the scheduled job', () => {
  /** An in-memory stand-in for the Post table: just what the weekly code touches. */
  function fakeDb() {
    const posts: { id: string; status: string; ranking: unknown }[] = [];
    return {
      posts,
      db: {
        post: {
          create: vi.fn(async ({ data }: { data: { status: string; ranking: unknown } }) => {
            const post = { id: `p${posts.length + 1}`, status: data.status, ranking: data.ranking };
            posts.unshift(post);
            return post;
          }),
          findMany: vi.fn(async () => posts),
        },
      },
    };
  }
  const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() } as never;

  it('pins the week and date when the draft is created', async () => {
    const { db, posts } = fakeDb();
    await createWeeklyRankingDraft(db as never, { ...params }, asOf);
    expect(rankingSchema.parse(posts[0]!.ranking)).toMatchObject({
      kind: 'weekly',
      week: 2,
      asOf: '2026-10-11T03:00:00.000Z',
      excludeSequels: false,
      items: [],
    });
  });

  it('makes and builds both variants, and does not double up the same week', async () => {
    const { db, posts } = fakeDb();
    const build = vi.fn(async (id: string) => {
      posts.find((p) => p.id === id)!.status = 'READY';
    });

    const first = await runWeeklyRankings(
      { db: db as never, rankings: { build }, log },
      { withoutSequels: true, now: asOf },
    );
    expect(first).toHaveLength(2);
    expect(posts.map((p) => (p.ranking as Ranking).excludeSequels).sort()).toEqual([false, true]);

    const second = await runWeeklyRankings(
      { db: db as never, rankings: { build }, log },
      { withoutSequels: true, now: asOf },
    );
    expect(second).toEqual([]);
    expect(posts).toHaveLength(2);
    expect(build).toHaveBeenCalledTimes(2);
  });

  it('makes only the main chart when the no-sequels variant is off', async () => {
    const { db, posts } = fakeDb();
    await runWeeklyRankings(
      { db: db as never, rankings: { build: async () => undefined }, log },
      { withoutSequels: false, now: asOf },
    );
    expect(posts).toHaveLength(1);
  });

  it('rebuilds a draft that failed instead of making a second one, and still tries the other variant', async () => {
    const { db, posts } = fakeDb();
    const build = vi
      .fn<(id: string) => Promise<void>>()
      .mockImplementationOnce(async (id) => {
        posts.find((p) => p.id === id)!.status = 'FAILED';
        throw new Error('Jikan down');
      })
      .mockImplementation(async (id) => {
        posts.find((p) => p.id === id)!.status = 'READY';
      });

    await expect(
      runWeeklyRankings(
        { db: db as never, rankings: { build }, log },
        { withoutSequels: true, now: asOf },
      ),
    ).rejects.toThrow('Jikan down');
    expect(posts).toHaveLength(2); // the second variant was still made

    const retried = await runWeeklyRankings(
      { db: db as never, rankings: { build }, log },
      { withoutSequels: true, now: asOf },
    );
    expect(retried).toHaveLength(1);
    expect(posts).toHaveLength(2);
    expect(posts.every((p) => p.status === 'READY')).toBe(true);
  });
});
