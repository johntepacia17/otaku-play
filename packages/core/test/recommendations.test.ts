import { describe, expect, it, vi } from 'vitest';
import { JikanClient } from '../src/images/sources/jikan';
import {
  FallbackAnimeLookup,
  MalAnimeApi,
  buildRecommendationCopy,
  choosePick,
  cleanSynopsis,
  parseMalAnimeId,
  recommendationLabel,
  titleHashtag,
  toAnimeCard,
  validateSummary,
  type AnimeCard,
  type AnimeLookup,
  type AnimeDetails,
  type Recommendation,
  type RecommendationEntry,
} from '../src/recommendations';

const details = (malId: number, over: Partial<AnimeDetails> = {}): AnimeDetails => ({
  malId,
  url: `https://myanimelist.net/anime/${malId}`,
  title: `Romaji ${malId}`,
  titleEnglish: `English ${malId}`,
  type: 'TV',
  episodes: 26,
  score: 8.66,
  scoredBy: 400_000,
  year: 2005,
  startDate: '2005-10-23',
  synopsis: 'A traveller studies strange creatures.',
  coverUrl: `https://cdn.myanimelist.net/images/anime/${malId}l.jpg`,
  genres: ['Adventure', 'Fantasy', 'Mystery', 'Slice of Life'],
  studio: 'Artland',
  ...over,
});

const card = (malId: number, over: Partial<AnimeCard> = {}): AnimeCard => ({
  ...toAnimeCard(details(malId)),
  ...over,
});

const rec = (over: Partial<Recommendation> = {}): Recommendation => ({
  likedMalId: 1,
  pickMalId: 2,
  liked: card(1, { displayTitle: "Frieren: Beyond Journey's End" }),
  pick: card(2, { displayTitle: 'Mushishi' }),
  votes: 152,
  recUrl: 'https://myanimelist.net/recommendations/anime/1-2',
  summary: null,
  fetchedAt: '2026-10-03T00:00:00.000Z',
  ...over,
});

const entry = (malId: number, votes: number): RecommendationEntry => ({
  malId,
  title: `Title ${malId}`,
  coverUrl: null,
  url: `https://myanimelist.net/anime/${malId}`,
  recUrl: null,
  votes,
});

const GOOD_SUMMARY =
  'A wandering healer travels a quiet countryside. He studies the strange creatures that live beside people. Each village he visits holds a new mystery.';

describe('parseMalAnimeId', () => {
  it('reads a bare id or a MyAnimeList link', () => {
    expect(parseMalAnimeId('52991')).toBe(52991);
    expect(parseMalAnimeId(' 52991 ')).toBe(52991);
    expect(parseMalAnimeId('https://myanimelist.net/anime/52991/Sousou_no_Frieren')).toBe(52991);
    expect(parseMalAnimeId('myanimelist.net/anime/457')).toBe(457);
  });

  it('returns null for titles and other links, so they are searched instead', () => {
    expect(parseMalAnimeId('Frieren')).toBeNull();
    expect(parseMalAnimeId('Re:Zero 2nd Season')).toBeNull();
    expect(parseMalAnimeId('https://myanimelist.net/manga/2')).toBeNull();
    expect(parseMalAnimeId('0')).toBeNull();
    expect(parseMalAnimeId('')).toBeNull();
  });
});

describe('cleanSynopsis', () => {
  it('drops MAL credits at the end', () => {
    expect(cleanSynopsis('A story.\n\n[Written by MAL Rewrite]')).toBe('A story.');
    expect(cleanSynopsis('A story. (Source: ANN)')).toBe('A story.');
    expect(cleanSynopsis('A story. (Source: ANN)\n\n[Written by MAL Rewrite]')).toBe('A story.');
    expect(cleanSynopsis('A story. [Written by MAL Rewrite] (Source: ANN)')).toBe('A story.');
  });

  it('keeps ordinary text and maps empty input to null', () => {
    expect(cleanSynopsis('Source: it was a dark night.')).toBe('Source: it was a dark night.');
    expect(cleanSynopsis(null)).toBeNull();
    expect(cleanSynopsis('  [Written by MAL Rewrite]')).toBeNull();
  });
});

describe('toAnimeCard', () => {
  it('prefers the English title and keeps at most three genres', () => {
    const c = toAnimeCard(details(7));
    expect(c.displayTitle).toBe('English 7');
    expect(c.title).toBe('Romaji 7');
    expect(c.genres).toEqual(['Adventure', 'Fantasy', 'Mystery']);
  });

  it('falls back to the romaji title', () => {
    expect(toAnimeCard(details(7, { titleEnglish: null })).displayTitle).toBe('Romaji 7');
  });

  it('keeps text a WIN1252 dev database can store and swaps the rest for spaces', () => {
    const c = toAnimeCard(
      details(7, {
        titleEnglish: 'Comic Earth☆Star',
        genres: ['Slice of Life', '日常'],
        studio: 'スタジオ',
        synopsis: 'A café opens ☆ in town.\n\n[Written by MAL Rewrite]',
      }),
    );
    expect(c.titleEnglish).toBe('Comic Earth Star');
    expect(c.displayTitle).toBe('Comic Earth Star');
    expect(c.genres).toEqual(['Slice of Life']);
    expect(c.studio).toBeNull();
    expect(c.synopsis).toBe('A café opens in town.');
  });

  it('drops an English title that is nothing but unsupported characters', () => {
    const c = toAnimeCard(details(7, { titleEnglish: '葬送のフリーレン' }));
    expect(c.titleEnglish).toBeNull();
    expect(c.displayTitle).toBe('Romaji 7');
  });
});

describe('choosePick', () => {
  const recs = [entry(10, 90), entry(11, 50), entry(12, 20)];

  it('takes the most-recommended anime', () => {
    expect(choosePick(recs, new Set(), 'Liked').malId).toBe(10);
  });

  it('skips anime that already have a poster for this liked anime', () => {
    expect(choosePick(recs, new Set([10, 11]), 'Liked').malId).toBe(12);
  });

  it('explains when there is nothing to pick', () => {
    expect(() => choosePick([], new Set(), 'Liked')).toThrow(/no recommendations for Liked/);
    expect(() => choosePick(recs, new Set([10, 11, 12]), 'Liked')).toThrow(/already has a poster/);
  });
});

describe('titleHashtag', () => {
  it('builds a PascalCase tag without punctuation', () => {
    expect(titleHashtag("Frieren: Beyond Journey's End")).toBe('#FrierenBeyondJourneysEnd');
    expect(titleHashtag('Re:Zero kara Hajimeru')).toBe('#ReZeroKaraHajimeru');
  });

  it('folds accents and caps the length', () => {
    expect(titleHashtag('Pokémon')).toBe('#Pokemon');
    expect(titleHashtag('a '.repeat(40))!.length).toBeLessThanOrEqual(31);
  });

  it('gives up on titles with no Latin letters', () => {
    expect(titleHashtag('葬送のフリーレン')).toBeNull();
    expect(titleHashtag('')).toBeNull();
  });

  it('only ever produces tags the house rules accept', () => {
    for (const title of ["Frieren: Beyond Journey's End", '86 -Eighty Six-', 'K-On!!', 'Pokémon']) {
      expect(titleHashtag(title)).toMatch(/^#\w+$/);
    }
  });
});

describe('validateSummary', () => {
  it('accepts two to four short sentences', () => {
    expect(validateSummary(GOOD_SUMMARY)).toEqual([]);
    expect(validateSummary('One thing happens. Then another!')).toEqual([]);
  });

  it('counts sentences, not full stops inside numbers', () => {
    expect(validateSummary('It scored 8.66 on the site. People love it.')).toEqual([]);
  });

  it('rejects a single sentence and more than four', () => {
    expect(validateSummary('Only one sentence here.')).toEqual([
      expect.stringContaining('1 sentences'),
    ]);
    expect(validateSummary('One. Two. Three. Four. Five.')).toEqual([
      expect.stringContaining('5 sentences'),
    ]);
  });

  it('rejects hashtags, links and source lines', () => {
    expect(validateSummary('A good show. Watch it #anime.')).toEqual([
      expect.stringContaining('hashtags'),
    ]);
    expect(validateSummary('A good show. See https://myanimelist.net/anime/1.')).toEqual([
      expect.stringContaining('links'),
    ]);
    expect(validateSummary('A good show. It is calm. Source: MyAnimeList')).toEqual([
      expect.stringContaining('Source'),
    ]);
  });

  it('rejects summaries over the length limit', () => {
    const long = `${'A calm quiet story about a healer. '.repeat(3)}Fin. ${'x'.repeat(400)}`;
    expect(validateSummary(long).some((p) => /characters/.test(p))).toBe(true);
  });
});

describe('buildRecommendationCopy', () => {
  it('writes the house headline and tag', () => {
    const copy = buildRecommendationCopy(rec());
    expect(copy.tag).toBe('WATCH NEXT');
    expect(copy.headline).toBe('YOU MIGHT LIKE');
    expect(copy.headline).toContain(copy.highlight);
    expect(copy).not.toHaveProperty('sourceNote');
  });

  it('leaves the summary out while it is pending, but keeps the facts, and never shows vote counts', () => {
    const { caption } = buildRecommendationCopy(rec());
    expect(caption).toBe(
      [
        "If you liked Frieren: Beyond Journey's End, you might like Mushishi.",
        'Score 8.66 · 2005 · TV · 26 episodes',
        'Have you seen it?',
      ].join('\n\n'),
    );
  });

  it('puts the summary between the intro and the facts', () => {
    const { caption } = buildRecommendationCopy(rec({ summary: GOOD_SUMMARY }));
    const parts = caption.split('\n\n');
    expect(parts).toHaveLength(4);
    expect(parts[1]).toBe(GOOD_SUMMARY);
    expect(parts[2]).toMatch(/^Score 8\.66/);
  });

  it('copes with missing score, year, type and episodes', () => {
    const { caption } = buildRecommendationCopy(
      rec({
        pick: card(2, {
          displayTitle: 'Mushishi',
          score: null,
          year: null,
          type: null,
          episodes: null,
        }),
      }),
    );
    expect(caption).toBe(
      "If you liked Frieren: Beyond Journey's End, you might like Mushishi.\n\nHave you seen it?",
    );
  });

  it('uses the singular for one episode', () => {
    const { caption } = buildRecommendationCopy(
      rec({ pick: card(2, { displayTitle: 'Film', episodes: 1 }) }),
    );
    expect(caption).toContain('1 episode');
    expect(caption).not.toContain('1 episodes');
    expect(caption).not.toMatch(/recommend(s)? it/);
  });

  it('never contains hashtags and stays within the caption limit, even with long titles and summary', () => {
    const long = 'T'.repeat(120);
    const summary = `${'Sentence number one is a reasonably long one. '.repeat(2)}And another to finish with ${'x'.repeat(300)}.`;
    const { caption } = buildRecommendationCopy(
      rec({
        summary,
        liked: card(1, { displayTitle: long }),
        pick: card(2, { displayTitle: long }),
      }),
    );
    expect(caption).not.toMatch(/#\w+/);
    expect(caption.length).toBeLessThanOrEqual(700);
  });

  it('builds clean, unique hashtags: pick first, then liked, then the house tags', () => {
    const { hashtags } = buildRecommendationCopy(rec());
    expect(hashtags).toEqual([
      '#Mushishi',
      '#FrierenBeyondJourneysEnd',
      '#AnimeRecommendation',
      '#OtakuPlay',
      '#anime',
    ]);
    for (const tag of hashtags) expect(tag).toMatch(/^#\w+$/);
  });

  it('drops a title tag that would only duplicate another, and falls back to romaji for Japanese titles', () => {
    const same = buildRecommendationCopy(
      rec({ pick: card(2, { displayTitle: 'Anime' }), liked: card(1, { displayTitle: 'anime' }) }),
    ).hashtags;
    expect(same.filter((t) => t.toLowerCase() === '#anime')).toHaveLength(1);

    const japanese = buildRecommendationCopy(
      rec({ pick: card(2, { displayTitle: '蟲師', title: 'Mushishi' }) }),
    ).hashtags;
    expect(japanese[0]).toBe('#Mushishi');
  });

  it('refuses to write copy before both anime are loaded', () => {
    expect(() => buildRecommendationCopy(rec({ pick: null }))).toThrow(/not loaded/);
  });
});

describe('recommendationLabel', () => {
  it('names the pair once loaded and is null before', () => {
    expect(recommendationLabel(rec())).toBe("Frieren: Beyond Journey's End → Mushishi");
    expect(recommendationLabel(rec({ liked: null, pick: null }))).toBeNull();
    expect(recommendationLabel({ nonsense: true })).toBeNull();
  });
});

describe('JikanClient recommendation lookups', () => {
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const images = (id: number) => ({
    jpg: { image_url: `https://cdn/${id}.jpg`, large_image_url: `https://cdn/${id}l.jpg` },
  });

  describe('anime', () => {
    const body = (over: Record<string, unknown> = {}) => ({
      data: {
        mal_id: 457,
        url: 'https://myanimelist.net/anime/457/Mushishi',
        title: 'Mushishi',
        title_english: 'Mushi-Shi',
        type: 'TV',
        episodes: 26,
        score: 8.66,
        scored_by: 480_000,
        year: 2005,
        aired: { prop: { from: { year: 2005, month: 10, day: 23 } } },
        synopsis: ' Ginko studies mushi. ',
        images: images(457),
        genres: [{ name: 'Adventure' }, { name: 'Mystery' }],
        studios: [{ name: 'Artland' }],
        rating: ' PG-13 - Teens 13 or older ',
        ...over,
      },
    });

    it('maps the fields', async () => {
      const urls: string[] = [];
      const fetchImpl = vi.fn(async (url: string | URL | Request) => {
        urls.push(String(url));
        return json(body());
      });
      const anime = await new JikanClient(fetchImpl as typeof fetch).anime(457);

      expect(urls).toEqual(['https://api.jikan.moe/v4/anime/457']);
      expect(anime).toEqual({
        malId: 457,
        url: 'https://myanimelist.net/anime/457/Mushishi',
        title: 'Mushishi',
        titleEnglish: 'Mushi-Shi',
        type: 'TV',
        episodes: 26,
        score: 8.66,
        scoredBy: 480_000,
        year: 2005,
        startDate: '2005-10-23',
        synopsis: 'Ginko studies mushi.',
        coverUrl: 'https://cdn/457l.jpg',
        genres: ['Adventure', 'Mystery'],
        studio: 'Artland',
        rating: 'PG-13 - Teens 13 or older',
      });
    });

    it('takes the year from the air date when MyAnimeList leaves it empty, and tolerates gaps', async () => {
      const fetchImpl = vi.fn(async () =>
        json(
          body({
            year: null,
            aired: { prop: { from: { year: 1998 } } },
            title_english: ' ',
            score: null,
            episodes: null,
            synopsis: null,
            images: undefined,
            genres: undefined,
            studios: undefined,
          }),
        ),
      );
      const anime = await new JikanClient(fetchImpl as typeof fetch).anime(457);
      expect(anime).toMatchObject({
        year: 1998,
        titleEnglish: null,
        score: null,
        episodes: null,
        synopsis: null,
        coverUrl: null,
        genres: [],
        studio: null,
      });
    });

    it('retries when Jikan hides an upstream failure inside an HTTP 200', async () => {
      const envelope = () =>
        json({
          status: 500,
          type: 'UpstreamException',
          message: 'Request to MyAnimeList.net timed out',
        });
      const fetchImpl = vi
        .fn()
        .mockResolvedValueOnce(envelope())
        .mockResolvedValueOnce(json(body()));
      const anime = await new JikanClient(fetchImpl as typeof fetch).anime(457);

      expect(fetchImpl).toHaveBeenCalledTimes(2);
      expect(anime?.title).toBe('Mushishi');
    }, 15_000);

    it('reports a persistent hidden failure as an outage, not as a bad response shape', async () => {
      const fetchImpl = vi.fn(async () =>
        json({ status: 500, type: 'UpstreamException', message: 'Request timed out' }),
      );
      await expect(new JikanClient(fetchImpl as typeof fetch).anime(1)).rejects.toThrow(
        /Jikan responded 500 while loading anime 1/,
      );
      expect(fetchImpl).toHaveBeenCalledTimes(3);
    }, 15_000);

    it('returns null for an unknown id and reports an outage', async () => {
      expect(
        await new JikanClient((async () => json({}, 404)) as typeof fetch).anime(1),
      ).toBeNull();
      await expect(
        new JikanClient((async () => json({}, 504)) as typeof fetch).anime(1),
      ).rejects.toThrow(/Jikan responded 504 while loading anime 1/);
    }, 15_000);
  });

  describe('recommendations', () => {
    const item = (id: number, votes: number | null) => ({
      entry: {
        mal_id: id,
        url: `https://myanimelist.net/anime/${id}`,
        title: `Title ${id}`,
        images: images(id),
      },
      url: `https://myanimelist.net/recommendations/anime/457-${id}`,
      votes,
    });

    it('lists the most-recommended anime first', async () => {
      const urls: string[] = [];
      const fetchImpl = vi.fn(async (url: string | URL | Request) => {
        urls.push(String(url));
        return json({ data: [item(3, 5), item(1, 40), item(2, null), item(4, 5)] });
      });
      const recs = await new JikanClient(fetchImpl as typeof fetch).recommendations(457);

      expect(urls).toEqual(['https://api.jikan.moe/v4/anime/457/recommendations']);
      expect(recs.map((r) => [r.malId, r.votes])).toEqual([
        [1, 40],
        [3, 5],
        [4, 5],
        [2, 0],
      ]);
      expect(recs[0]).toEqual({
        malId: 1,
        title: 'Title 1',
        coverUrl: 'https://cdn/1l.jpg',
        url: 'https://myanimelist.net/anime/1',
        recUrl: 'https://myanimelist.net/recommendations/anime/457-1',
        votes: 40,
      });
    });

    it('returns an empty list for a 404 and reports an outage', async () => {
      expect(
        await new JikanClient((async () => json({}, 404)) as typeof fetch).recommendations(1),
      ).toEqual([]);
      await expect(
        new JikanClient((async () => json({}, 503)) as typeof fetch).recommendations(1),
      ).rejects.toThrow(/Jikan responded 503 while loading recommendations for 1/);
    }, 15_000);
  });

  describe('searchAnime', () => {
    it('encodes the query and maps the hits', async () => {
      const urls: string[] = [];
      const fetchImpl = vi.fn(async (url: string | URL | Request) => {
        urls.push(String(url));
        return json({
          data: [
            {
              mal_id: 52991,
              title: 'Sousou no Frieren',
              title_english: "Frieren: Beyond Journey's End",
              type: 'TV',
              score: 9.3,
              year: null,
              aired: { prop: { from: { year: 2023 } } },
              images: images(52991),
            },
          ],
        });
      });
      const hits = await new JikanClient(fetchImpl as typeof fetch).searchAnime(
        'Re:Zero & more',
        5,
      );

      expect(urls[0]).toBe(
        'https://api.jikan.moe/v4/anime?q=Re%3AZero%20%26%20more&limit=5&sfw=true',
      );
      expect(hits).toEqual([
        {
          malId: 52991,
          title: 'Sousou no Frieren',
          titleEnglish: "Frieren: Beyond Journey's End",
          year: 2023,
          type: 'TV',
          score: 9.3,
          coverUrl: 'https://cdn/52991l.jpg',
        },
      ]);
    });
  });
});

describe('MalAnimeApi', () => {
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const pic = (id: number) => ({
    medium: `https://cdn/${id}.jpg`,
    large: `https://cdn/${id}l.jpg`,
  });

  const make = (body: unknown, status = 200) => {
    const calls: { url: string; headers: Record<string, string> }[] = [];
    const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), headers: init?.headers as Record<string, string> });
      return json(body, status);
    });
    return { api: new MalAnimeApi('secret-id', fetchImpl as typeof fetch), calls };
  };

  it('maps an anime and sends the client id only to the MAL API host', async () => {
    const { api, calls } = make({
      id: 457,
      title: 'Mushishi',
      main_picture: pic(457),
      alternative_titles: { en: 'Mushi-Shi' },
      start_date: '2005-10-23',
      synopsis: ' Ginko studies mushi. ',
      mean: 8.66,
      num_scoring_users: 480000,
      media_type: 'tv_special',
      num_episodes: 0,
      genres: [{ id: 2, name: 'Adventure' }],
      studios: [{ id: 1, name: 'Artland' }],
      rating: 'pg_13',
    });
    expect(await api.anime(457)).toEqual({
      malId: 457,
      url: 'https://myanimelist.net/anime/457',
      title: 'Mushishi',
      titleEnglish: 'Mushi-Shi',
      type: 'TV SPECIAL',
      episodes: null,
      score: 8.66,
      scoredBy: 480000,
      year: 2005,
      startDate: '2005-10-23',
      synopsis: 'Ginko studies mushi.',
      coverUrl: 'https://cdn/457l.jpg',
      genres: ['Adventure'],
      studio: 'Artland',
      rating: 'pg_13',
    });
    expect(calls[0]!.url.startsWith('https://api.myanimelist.net/v2/anime/457?fields=')).toBe(true);
    expect(calls[0]!.headers).toEqual({ 'X-MAL-CLIENT-ID': 'secret-id' });
  });

  it('prefers the season year, copes with gaps and maps unknown types to null', async () => {
    const { api } = make({
      id: 1,
      title: 'X',
      start_season: { year: 1998 },
      start_date: '1997',
      media_type: 'unknown',
    });
    expect(await api.anime(1)).toMatchObject({
      year: 1998,
      type: null,
      titleEnglish: null,
      score: null,
      genres: [],
      studio: null,
      coverUrl: null,
    });
  });

  it('returns null / [] for an unknown id and reports other errors', async () => {
    expect(await make({}, 404).api.anime(1)).toBeNull();
    expect(await make({}, 404).api.recommendations(1)).toEqual([]);
    await expect(make({}, 403).api.anime(1)).rejects.toThrow(/MyAnimeList API responded 403/);
  });

  it('lists recommendations most-recommended first', async () => {
    const node = (id: number) => ({ id, title: `Title ${id}`, main_picture: pic(id) });
    const { api, calls } = make({
      recommendations: [
        { node: node(3), num_recommendations: 5 },
        { node: node(1), num_recommendations: 40 },
        { node: node(2) },
      ],
    });
    const recs = await api.recommendations(457);
    expect(calls[0]!.url).toContain('/anime/457?fields=recommendations');
    expect(recs.map((r) => [r.malId, r.votes])).toEqual([
      [1, 40],
      [3, 5],
      [2, 0],
    ]);
    expect(recs[0]).toMatchObject({ recUrl: null, url: 'https://myanimelist.net/anime/1' });
    expect(await make({}).api.recommendations(1)).toEqual([]);
  });

  it('encodes the search query and maps the hits', async () => {
    const { api, calls } = make({
      data: [
        {
          node: {
            id: 52991,
            title: 'Sousou no Frieren',
            main_picture: pic(52991),
            alternative_titles: { en: "Frieren: Beyond Journey's End" },
            start_season: { year: 2023 },
            media_type: 'tv',
            mean: 9.3,
          },
        },
      ],
    });
    const hits = await api.searchAnime('Re:Zero & more', 5);
    expect(calls[0]!.url).toContain('/anime?q=Re%3AZero%20%26%20more&limit=5&fields=');
    expect(hits).toEqual([
      {
        malId: 52991,
        title: 'Sousou no Frieren',
        titleEnglish: "Frieren: Beyond Journey's End",
        year: 2023,
        type: 'TV',
        score: 9.3,
        coverUrl: 'https://cdn/52991l.jpg',
      },
    ]);
  });
});

describe('FallbackAnimeLookup', () => {
  const lookup = (over: Partial<AnimeLookup>): AnimeLookup => ({
    anime: vi.fn(async () => null),
    recommendations: vi.fn(async () => []),
    searchAnime: vi.fn(async () => []),
    ...over,
  });

  it('falls back to the secondary source when the primary fails', async () => {
    const secondary = lookup({ searchAnime: vi.fn(async () => [{ malId: 1 } as never]) });
    const primary = lookup({
      searchAnime: vi.fn(async () => {
        throw new Error('MAL down');
      }),
    });
    const hits = await new FallbackAnimeLookup(primary, secondary).searchAnime('x', 3);
    expect(hits).toHaveLength(1);
    expect(secondary.searchAnime).toHaveBeenCalledWith('x', 3);
  });

  it('treats null and [] as answers and does not ask the secondary', async () => {
    const secondary = lookup({});
    const fallback = new FallbackAnimeLookup(lookup({}), secondary);
    expect(await fallback.anime(1)).toBeNull();
    expect(await fallback.recommendations(1)).toEqual([]);
    expect(secondary.anime).not.toHaveBeenCalled();
    expect(secondary.recommendations).not.toHaveBeenCalled();
  });

  it('reports the secondary error when both fail', async () => {
    const boom = (message: string) =>
      vi.fn(async () => {
        throw new Error(message);
      });
    const fallback = new FallbackAnimeLookup(
      lookup({ anime: boom('primary') }),
      lookup({ anime: boom('secondary') }),
    );
    await expect(fallback.anime(1)).rejects.toThrow('secondary');
  });
});
