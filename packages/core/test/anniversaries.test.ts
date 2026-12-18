import { describe, expect, it, vi } from 'vitest';
import {
  anniversaryHeadline,
  buildAnniversaryCopy,
  choosePremiere,
  formatMonthDay,
  formatPremiere,
  isMilestone,
  parseIsoDate,
  rankCandidates,
  yearsSince,
  type Anniversary,
} from '../src/anniversaries';
import { AniListClient, type PremiereCandidate } from '../src/images/sources/anilist';
import { MAX_CAPTION_LENGTH } from '../src/rankings/copy';
import { toAnimeCard } from '../src/recommendations';

const candidate = (
  malId: number,
  year: number,
  over: Partial<PremiereCandidate> = {},
): PremiereCandidate => ({
  anilistId: malId,
  malId,
  title: `Romaji ${malId}`,
  titleEnglish: `English ${malId}`,
  format: 'TV',
  episodes: 12,
  popularity: 1000 - malId,
  startDate: { year, month: 10, day: 3 },
  coverUrl: `https://s4.anilist.co/${malId}.jpg`,
  bannerUrl: null,
  ...over,
});

const entry = (over: Partial<Anniversary> = {}, animeOver = {}): Anniversary => ({
  malId: 1482,
  forDate: '2026-10-03',
  premiered: '2006-10-03',
  summary: null,
  anime: {
    ...toAnimeCard({
      malId: 1482,
      url: 'https://myanimelist.net/anime/1482',
      title: 'D.Gray-man',
      titleEnglish: null,
      type: 'TV',
      episodes: 103,
      score: 8.0,
      scoredBy: 100_000,
      year: 2006,
      startDate: '2006-10-03',
      synopsis: 'An exorcist fights akuma.',
      coverUrl: 'https://s4.anilist.co/1482.jpg',
      genres: ['Action'],
      studio: 'TMS Entertainment',
    }),
    ...animeOver,
  },
  ...over,
});

describe('date helpers', () => {
  it('parses real calendar days only', () => {
    expect(parseIsoDate('2006-10-03')).toEqual({ year: 2006, month: 10, day: 3 });
    expect(parseIsoDate('2026-02-30')).toBeNull();
    expect(parseIsoDate('2006-10')).toBeNull();
  });

  it('counts years and flags milestones', () => {
    expect(yearsSince('2006-10-03', '2026-10-03')).toBe(20);
    expect([1, 5, 10, 20, 25].every(isMilestone)).toBe(true);
    expect([0, 2, 3, 7, 12].some(isMilestone)).toBe(false);
  });

  it('formats dates from their parts, so no time zone can move the day', () => {
    expect(formatPremiere('2006-10-03')).toBe('October 3, 2006');
    expect(formatPremiere('2000-01-01')).toBe('January 1, 2000');
    expect(formatMonthDay('2026-12-31')).toBe('December 31');
  });
});

describe('rankCandidates / choosePremiere', () => {
  const ranked = rankCandidates(
    [candidate(1, 2026), candidate(2, 2023), candidate(3, 2006), candidate(4, 2021)],
    '2026-10-03',
  );

  it('drops premieres from this year or later and annotates age and milestones', () => {
    expect(ranked.map((c) => [c.malId, c.years, c.milestone])).toEqual([
      [2, 3, false],
      [3, 20, true],
      [4, 5, true],
    ]);
  });

  it('prefers the most popular unposted milestone', () => {
    expect(choosePremiere(ranked, new Set(), '2026-10-03').malId).toBe(3);
    expect(choosePremiere(ranked, new Set([3]), '2026-10-03').malId).toBe(4);
  });

  it('falls back to a non-milestone, and explains when nothing is left', () => {
    expect(choosePremiere(ranked, new Set([3, 4]), '2026-10-03').malId).toBe(2);
    expect(() => choosePremiere(ranked, new Set([2, 3, 4]), '2026-10-03')).toThrow(
      /already has a poster/,
    );
    expect(() => choosePremiere([], new Set(), '2026-10-03')).toThrow(/October 3/);
  });
});

describe('anniversaryHeadline', () => {
  it('uses the singular for one year', () => {
    expect(anniversaryHeadline(20)).toEqual({
      headline: '20 YEARS AGO TODAY',
      highlight: '20 YEARS',
    });
    expect(anniversaryHeadline(1).headline).toBe('1 YEAR AGO TODAY');
  });
});

describe('buildAnniversaryCopy', () => {
  it('writes the house headline, tag and a caption without a score or a source', () => {
    const copy = buildAnniversaryCopy(entry());
    expect(copy.tag).toBe('ON THIS DAY');
    expect(copy.headline).toBe('20 YEARS AGO TODAY');
    expect(copy.caption).toBe(
      [
        '20 years ago today, D.Gray-man premiered.',
        'October 3, 2006 · TV · 103 episodes · TMS Entertainment',
        'Did you watch it back then?',
      ].join('\n\n'),
    );
    expect(copy.caption).not.toMatch(/MyAnimeList|MAL\b|score|★|#/i);
  });

  it('puts the summary between the intro and the facts', () => {
    const parts = buildAnniversaryCopy(
      entry({ summary: 'A hooded exorcist. A long war.' }),
    ).caption.split('\n\n');
    expect(parts).toHaveLength(4);
    expect(parts[1]).toBe('A hooded exorcist. A long war.');
  });

  it('words movies as released in theaters and leaves out their episode count', () => {
    const copy = buildAnniversaryCopy(
      entry({ premiered: '2001-10-03', forDate: '2026-10-03' }, { type: 'MOVIE', episodes: 1 }),
    );
    expect(copy.caption).toContain('25 years ago today, D.Gray-man hit theaters.');
    expect(copy.caption).toContain('October 3, 2001 · MOVIE · TMS Entertainment');
    expect(copy.caption).not.toMatch(/episode/);
    expect(copy.caption).toContain('Did you catch it on the big screen?');
  });

  it('says "1 year ago" for a first anniversary', () => {
    const copy = buildAnniversaryCopy(entry({ premiered: '2025-10-03' }));
    expect(copy.headline).toBe('1 YEAR AGO TODAY');
    expect(copy.caption).toMatch(/^1 year ago today/);
  });

  it('stays within the caption limit with a long title and summary', () => {
    const long = 'A'.repeat(120);
    const copy = buildAnniversaryCopy(
      entry({ summary: 'One sentence here. Another one follows.' }, { displayTitle: long }),
    );
    expect(copy.caption.length).toBeLessThanOrEqual(MAX_CAPTION_LENGTH);
  });

  it('builds unique hashtags: title first, then the house tags', () => {
    expect(buildAnniversaryCopy(entry()).hashtags).toEqual([
      '#DGrayMan',
      '#OnThisDay',
      '#AnimeAnniversary',
      '#OtakuPlay',
      '#anime',
    ]);
  });

  it('refuses before the anime is loaded or when the premiere is not in an earlier year', () => {
    expect(() => buildAnniversaryCopy(entry({ anime: null }))).toThrow(/not loaded/);
    expect(() => buildAnniversaryCopy(entry({ premiered: '2026-10-03' }))).toThrow(/earlier year/);
  });
});

describe('AniListClient.premieredOn', () => {
  const media = (idMal: number | null, startDate: object, relations: object[] = []) => ({
    id: idMal ?? 99,
    idMal,
    title: { romaji: 'Romaji', english: ' English ' },
    format: 'TV',
    episodes: 12,
    popularity: 500,
    startDate,
    coverImage: { extraLarge: 'https://s4.anilist.co/x.jpg', large: null },
    bannerImage: null,
    relations: { edges: relations },
  });

  const clientFor = (medias: object[], ok = true) => {
    const calls: { body: string }[] = [];
    const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      calls.push({ body: String(init?.body) });
      return new Response(JSON.stringify({ data: { Page: { media: medias } } }), {
        status: ok ? 200 : 500,
      });
    });
    return { client: new AniListClient(fetchImpl as typeof fetch), calls };
  };

  it('asks for the zero-padded month and day and maps the candidates', async () => {
    const { client, calls } = clientFor([
      media(1482, { year: 2006, month: 10, day: 3 }),
      media(7, { year: 2001, month: 4, day: 5 }),
    ]);
    const hits = await client.premieredOn(4, 5);

    const body = JSON.parse(calls[0]!.body);
    expect(body.variables).toEqual({ pattern: '%0405', perPage: 50 });
    expect(body.query).toMatch(/format: TV\)/);
    expect(hits).toHaveLength(2);
    expect(hits[0]).toMatchObject({
      malId: 1482,
      title: 'Romaji',
      titleEnglish: 'English',
      startDate: { year: 2006, month: 10, day: 3 },
      coverUrl: 'https://s4.anilist.co/x.jpg',
    });
  });

  it('drops entries without a MAL id or a complete start date', async () => {
    const { client } = clientFor([
      media(null, { year: 2006, month: 10, day: 3 }),
      media(5, { year: 2006, month: 10, day: null }),
      media(6, { year: null, month: 10, day: 3 }),
      media(8, { year: 2010, month: 10, day: 3 }),
    ]);
    expect((await client.premieredOn(10, 3)).map((hit) => hit.malId)).toEqual([8]);
  });

  it('keeps only first seasons: anything with an anime prequel is dropped', async () => {
    const date = { year: 2010, month: 10, day: 3 };
    const { client } = clientFor([
      media(1, date, [{ relationType: 'PREQUEL', node: { type: 'ANIME' } }]),
      media(2, date, [
        { relationType: 'SEQUEL', node: { type: 'ANIME' } },
        { relationType: 'ADAPTATION', node: { type: 'MANGA' } },
        { relationType: 'PREQUEL', node: { type: 'MANGA' } },
      ]),
      media(3, date),
    ]);
    expect((await client.premieredOn(10, 3)).map((hit) => hit.malId)).toEqual([2, 3]);
  });

  it('caps the result at the limit after dropping sequels', async () => {
    const date = { year: 2010, month: 10, day: 3 };
    const { client } = clientFor([
      media(1, date, [{ relationType: 'PREQUEL', node: { type: 'ANIME' } }]),
      media(2, date),
      media(3, date),
      media(4, date),
    ]);
    expect((await client.premieredOn(10, 3, 2)).map((hit) => hit.malId)).toEqual([2, 3]);
  });

  it('rejects impossible days and reports an outage', async () => {
    const { client } = clientFor([], false);
    await expect(client.premieredOn(13, 1)).rejects.toThrow(/calendar day/);
    await expect(client.premieredOn(10, 3)).rejects.toThrow(/AniList responded 500/);
  });
});
