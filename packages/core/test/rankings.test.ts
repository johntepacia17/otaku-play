import { describe, expect, it, vi } from 'vitest';
import { JikanClient } from '../src/images/sources/jikan';
import {
  FallbackSeasonSource,
  MalApiClient,
  buildRankingCopy,
  currentOrLastSeason,
  selectTop,
  type Ranking,
  type RankingParams,
  type SeasonEntry,
  type SeasonQuery,
} from '../src/rankings';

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
  season: 'summer',
  year: 2026,
  startDate: '2026-07-04',
  broadcast: null,
  members: 50_000,
  episodes: 12,
  genres: ['Action'],
  airing: true,
  ...over,
});

const params: RankingParams = { year: 2026, season: 'summer', types: ['tv'], size: 5 };

describe('selectTop', () => {
  it('sorts by score, then votes, and numbers the ranks', () => {
    const items = selectTop(
      [
        entry(1, { score: 8.1 }),
        entry(2, { score: 9.0 }),
        entry(3, { score: 8.1, scoredBy: 9000 }),
        entry(4, { score: 7.5 }),
        entry(5, { score: 7.4 }),
        entry(6, { score: 7.3 }),
      ],
      params,
    );
    expect(items.map((i) => [i.rank, i.malId])).toEqual([
      [1, 2],
      [2, 3],
      [3, 1],
      [4, 4],
      [5, 5],
    ]);
  });

  it('keeps only premieres of the season with a score, enough votes and a wanted type', () => {
    const items = selectTop(
      [
        entry(1),
        entry(2, { season: 'spring' }), // continuing from an earlier season
        entry(3, { year: 2025 }),
        entry(4, { type: 'movie' }),
        entry(5, { score: null }),
        entry(6, { scoredBy: 999 }),
        entry(7, { type: 'ona' }),
        entry(8),
        entry(9),
        entry(10),
        entry(11),
      ],
      params,
    );
    expect(items.map((i) => i.malId).sort((a, b) => a - b)).toEqual([1, 8, 9, 10, 11]);
  });

  it('includes ONA only when asked and ignores a repeated entry', () => {
    const entries = [
      entry(1),
      entry(1),
      entry(2, { type: 'ona', score: 9 }),
      entry(3),
      entry(4),
      entry(5),
      entry(6, { type: 'ona', score: 5 }),
    ];
    const items = selectTop(entries, { ...params, types: ['tv', 'ona'] });
    expect(items.map((i) => i.malId)).toEqual([2, 1, 3, 4, 5]);
    expect(items[0]!.type).toBe('ONA');
  });

  it('uses the English title as the display title and falls back to romaji', () => {
    const [first, second] = selectTop(
      [
        entry(1, { score: 9, titleEnglish: 'English One' }),
        entry(2, { score: 8.9 }),
        entry(3),
        entry(4),
        entry(5),
      ],
      params,
    );
    expect(first).toMatchObject({ displayTitle: 'English One', title: 'Title 1' });
    expect(second).toMatchObject({ displayTitle: 'Title 2', titleEnglish: null });
  });

  it('refuses to build a half-empty ranking', () => {
    expect(() => selectTop([entry(1), entry(2)], params)).toThrow(/Only 2 Summer 2026 anime/);
  });
});

describe('currentOrLastSeason', () => {
  it('uses the season that just ended during the first weeks of a new one', () => {
    expect(currentOrLastSeason(new Date('2026-10-03T12:00:00Z'))).toEqual({
      year: 2026,
      season: 'summer',
    });
    expect(currentOrLastSeason(new Date('2027-01-10T12:00:00Z'))).toEqual({
      year: 2026,
      season: 'fall',
    });
  });

  it('uses the current season once it is a month old', () => {
    expect(currentOrLastSeason(new Date('2026-11-15T12:00:00Z'))).toEqual({
      year: 2026,
      season: 'fall',
    });
    expect(currentOrLastSeason(new Date('2026-08-20T12:00:00Z'))).toEqual({
      year: 2026,
      season: 'summer',
    });
  });
});

describe('buildRankingCopy', () => {
  const ranking = (titleLength: number): Ranking => ({
    ...params,
    kind: 'season',
    excludeSequels: false,
    size: 10,
    items: Array.from({ length: 10 }, (_, i) => ({
      rank: i + 1,
      malId: i + 1,
      title: 'x',
      titleEnglish: null,
      displayTitle: 'A'.repeat(titleLength),
      score: 9 - i * 0.1,
      scoredBy: 5000,
      coverUrl: null,
      type: 'TV',
      studio: null,
      url: `https://myanimelist.net/anime/${i + 1}`,
      delta: null,
      rankChange: null,
      badge: null,
    })),
  });
  const now = new Date('2026-10-03T12:00:00Z');

  it('writes the headline, highlight and house hashtags', () => {
    const copy = buildRankingCopy(ranking(10), now);
    expect(copy.headline).toBe('TOP 10 ANIME OF SUMMER 2026');
    expect(copy.highlight).toBe('SUMMER 2026');
    expect(copy.headline).toContain(copy.highlight);
    expect(copy.hashtags.slice(-2)).toEqual(['#OtakuPlay', '#anime']);
    expect(copy.hashtags[0]).toBe('#SummerAnime2026');
    expect(copy.caption).toContain('1. AAAAAAAAAA (9.00)');
    expect(copy.caption).toContain('as of Oct 3, 2026');
    expect(copy.caption).not.toContain('#');
  });

  it('shortens very long titles to stay within the caption limit', () => {
    const copy = buildRankingCopy(ranking(120), now);
    expect(copy.caption.length).toBeLessThanOrEqual(700);
    expect(copy.caption).toContain('…');
  });
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const jikanItem = (id: number, over: Record<string, unknown> = {}) => ({
  mal_id: id,
  url: `https://myanimelist.net/anime/${id}`,
  title: `Romaji ${id}`,
  title_english: id % 2 ? `English ${id}` : null,
  type: 'TV',
  score: 8.5,
  scored_by: 4000,
  season: 'summer',
  year: 2026,
  images: { jpg: { image_url: 'https://cdn/s.jpg', large_image_url: `https://cdn/${id}l.jpg` } },
  studios: [{ name: 'Pierrot' }],
  ...over,
});

describe('JikanClient.season', () => {
  it('walks every page and maps the fields', async () => {
    const urls: string[] = [];
    const fetchImpl = vi.fn(async (url: string | URL | Request) => {
      urls.push(String(url));
      return String(url).includes('page=1')
        ? json({ pagination: { has_next_page: true }, data: [jikanItem(1), jikanItem(2)] })
        : json({ pagination: { has_next_page: false }, data: [jikanItem(3, { season: null })] });
    });
    const entries = await new JikanClient(fetchImpl as typeof fetch).season(2026, 'summer', ['tv']);

    expect(urls).toHaveLength(2);
    expect(urls[0]).toContain('/seasons/2026/summer?filter=tv&sfw=true');
    expect(entries.map((e) => e.malId)).toEqual([1, 2, 3]);
    expect(entries[0]).toMatchObject({
      title: 'Romaji 1',
      titleEnglish: 'English 1',
      type: 'tv',
      score: 8.5,
      scoredBy: 4000,
      coverUrl: 'https://cdn/1l.jpg',
      studio: 'Pierrot',
      season: 'summer',
      year: 2026,
    });
    expect(entries[1]!.titleEnglish).toBeNull();
    expect(entries[2]!.season).toBeNull();
  });

  it('reports a Jikan outage clearly', async () => {
    const fetchImpl = vi.fn(async () => json({}, 504));
    await expect(
      new JikanClient(fetchImpl as typeof fetch).season(2026, 'summer', ['tv']),
    ).rejects.toThrow(/Jikan responded 504 while loading summer 2026/);
  }, 15_000);
});

describe('MalApiClient', () => {
  const node = (id: number) => ({
    node: {
      id,
      title: `Romaji ${id}`,
      main_picture: { medium: 'https://cdn/m.jpg', large: `https://cdn/${id}l.jpg` },
      alternative_titles: { en: id === 1 ? 'English 1' : '' },
      mean: 8.7,
      num_scoring_users: 12_000,
      media_type: 'tv',
      start_season: { year: 2026, season: 'summer' },
      studios: [{ id: 1, name: 'Bones' }],
    },
  });

  it('sends the client id, follows paging and maps the fields', async () => {
    const calls: { url: string; headers: HeadersInit | undefined }[] = [];
    const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), headers: init?.headers });
      return calls.length === 1
        ? json({
            data: [node(1)],
            paging: { next: 'https://api.myanimelist.net/v2/anime/season/2026/summer?offset=100' },
          })
        : json({ data: [node(2)], paging: {} });
    });
    const { entries, source } = await new MalApiClient('abc123', fetchImpl as typeof fetch).season({
      year: 2026,
      season: 'summer',
      types: ['tv'],
    });

    expect(source).toBe('mal');
    expect(calls[0]!.url).toContain('/anime/season/2026/summer?sort=anime_score');
    expect(calls[0]!.headers).toEqual({ 'X-MAL-CLIENT-ID': 'abc123' });
    expect(entries.map((e) => e.malId)).toEqual([1, 2]);
    expect(entries[0]).toMatchObject({
      titleEnglish: 'English 1',
      score: 8.7,
      scoredBy: 12_000,
      coverUrl: 'https://cdn/1l.jpg',
      studio: 'Bones',
      season: 'summer',
      year: 2026,
    });
    expect(entries[1]!.titleEnglish).toBeNull();
  });

  it('never sends the client id to a different host', async () => {
    const fetchImpl = vi.fn(async () =>
      json({ data: [node(1)], paging: { next: 'https://evil.example/steal' } }),
    );
    await expect(
      new MalApiClient('abc123', fetchImpl as typeof fetch).season({
        year: 2026,
        season: 'summer',
        types: ['tv'],
      }),
    ).rejects.toThrow(/paging URL/);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});

describe('FallbackSeasonSource', () => {
  const query: SeasonQuery = { year: 2026, season: 'summer', types: ['tv'] };

  it('falls back to the secondary source when the primary fails', async () => {
    const secondary = {
      season: vi.fn(async () => ({ entries: [entry(1)], source: 'jikan' as const })),
    };
    const primary = { season: vi.fn(async () => Promise.reject(new Error('MAL down'))) };
    const result = await new FallbackSeasonSource(primary, secondary).season(query);
    expect(result.source).toBe('jikan');
    expect(secondary.season).toHaveBeenCalledWith(query);
  });

  it('does not touch the secondary source when the primary works', async () => {
    const primary = { season: vi.fn(async () => ({ entries: [], source: 'mal' as const })) };
    const secondary = { season: vi.fn() };
    await new FallbackSeasonSource(primary, secondary).season(query);
    expect(secondary.season).not.toHaveBeenCalled();
  });
});
