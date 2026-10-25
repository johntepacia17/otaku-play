import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import {
  RedditMemeSource,
  buildMemeCaption,
  findMemeCandidates,
  parseSubredditFeed,
  validateMemeLine,
  type Meme,
  type MemeCandidate,
  type MemeSource,
} from '../src/memes';

const feed = readFileSync(new URL('./fixtures/reddit-animemes.xml', import.meta.url), 'utf8');

const candidate = (id: string, over: Partial<MemeCandidate> = {}): MemeCandidate => ({
  redditId: id,
  subreddit: 'Animemes',
  title: `Meme ${id}`,
  author: 'someone',
  permalink: `https://www.reddit.com/r/Animemes/comments/${id}/meme/`,
  imageUrl: `https://i.redd.it/${id}.jpeg`,
  postedAt: '2026-10-25T01:00:00.000Z',
  rank: 1,
  ...over,
});

describe('parseSubredditFeed', () => {
  it('keeps only plain image posts and reads their credit', () => {
    const memes = parseSubredditFeed(feed);
    expect(memes.length).toBeGreaterThan(0);
    for (const meme of memes) {
      expect(meme.imageUrl).toMatch(/^https:\/\/i\.redd\.it\/[\w-]+\.(jpe?g|png)$/);
      expect(meme.author).not.toContain('/');
      expect(meme.permalink).toContain(`/comments/${meme.redditId}/`);
    }
    // The video post at the top of the feed (v.redd.it) is not a photo.
    expect(memes.some((m) => m.redditId === '1xe7lcn')).toBe(false);
  });

  it('rejects something that is not an Atom feed', () => {
    expect(() => parseSubredditFeed('<html></html>')).toThrow(/Atom/);
  });
});

describe('findMemeCandidates', () => {
  const now = new Date('2026-10-25T08:00:00Z');
  const source = (lists: Record<string, MemeCandidate[]>): MemeSource => ({
    topOfDay: async (sub) => {
      if (!lists[sub]) throw new Error('down');
      return lists[sub]!;
    },
  });
  const db = (skipped: string[] = [], used: string[] = []) =>
    ({
      setting: { findUnique: async () => ({ value: skipped }) },
      post: {
        findMany: async () =>
          used.map((id) => ({ meme: { ...candidate(id), width: 1, height: 1, line: null } })),
      },
    }) as never;

  it('drops used, skipped and stale memes and interleaves subreddits', async () => {
    const { candidates, errors } = await findMemeCandidates({
      db: db(['s1'], ['u1']),
      now,
      subreddits: ['A', 'B', 'C'],
      source: source({
        A: [candidate('a1'), candidate('s1'), candidate('a2')],
        B: [
          candidate('u1'),
          candidate('b1'),
          candidate('old', { postedAt: '2026-10-20T00:00:00Z' }),
        ],
      }),
    });
    expect(candidates.map((c) => c.redditId)).toEqual(['a1', 'b1', 'a2']);
    expect(errors).toEqual(['r/C: down']);
  });
});

describe('RedditMemeSource', () => {
  it('retries an empty 200 response (rate limiting)', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(new Response('', { status: 200 }))
      .mockResolvedValueOnce(new Response(feed, { status: 200 }));
    const source = new RedditMemeSource(fetchImpl as never, async () => undefined);
    expect((await source.topOfDay('Animemes')).length).toBeGreaterThan(0);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});

describe('meme caption', () => {
  const meme: Meme = { ...candidate('x1'), width: 800, height: 800, line: null };

  it('credits the original poster', () => {
    expect(buildMemeCaption(meme)).toBe('Meme x1\n\nCredit: u/someone on r/Animemes');
    expect(buildMemeCaption({ ...meme, line: 'Mood.' })).toBe(
      'Mood.\n\nCredit: u/someone on r/Animemes',
    );
  });

  it('validates the hook line', () => {
    expect(validateMemeLine('Every Monday.')).toEqual([]);
    expect(validateMemeLine('')).not.toEqual([]);
    expect(validateMemeLine('see #anime')).not.toEqual([]);
    expect(validateMemeLine('go to https://x.com')).not.toEqual([]);
    expect(validateMemeLine('a\nb')).not.toEqual([]);
  });
});
