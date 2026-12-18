import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import { describe, expect, it, vi } from 'vitest';
import {
  RedditMemeSource,
  buildMemeCaption,
  buildSceneCaption,
  buildSceneCollage,
  memeLabel,
  parseSceneMeme,
  pickBackground,
  validateSceneLayout,
  findMemeCandidates,
  parseSubredditFeed,
  redditPermalink,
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

  it('drops a non-Latin title slug from the permalink (WIN1252 dev database)', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <entry>
    <author><name>/u/someone</name></author>
    <category term="goodanimemes" label="r/goodanimemes"/>
    <content type="html">&lt;a href="https://i.redd.it/abc123.jpeg"&gt;[link]&lt;/a&gt;</content>
    <id>t3_1xvkmgb</id>
    <link href="https://www.reddit.com/r/goodanimemes/comments/1xvkmgb/中文标题/"/>
    <published>2026-11-13T21:41:08+00:00</published>
    <title>中文标题</title>
  </entry>
</feed>`;
    const [meme] = parseSubredditFeed(xml);
    expect(meme?.permalink).toBe('https://www.reddit.com/r/goodanimemes/comments/1xvkmgb/');
    expect(redditPermalink('Animemes', 'x1')).toMatch(/^[\x20-\x7e]+$/);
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

  it('uses the hook line or the Reddit title, with no credit line', () => {
    expect(buildMemeCaption(meme)).toBe('Meme x1');
    expect(buildMemeCaption({ ...meme, line: 'Mood.' })).toBe('Mood.');
  });

  it('validates the hook line', () => {
    expect(validateMemeLine('Every Monday.')).toEqual([]);
    expect(validateMemeLine('')).not.toEqual([]);
    expect(validateMemeLine('see #anime')).not.toEqual([]);
    expect(validateMemeLine('go to https://x.com')).not.toEqual([]);
    expect(validateMemeLine('a\nb')).not.toEqual([]);
  });
});

describe('scene memes', () => {
  const solid = (r: number, g: number, b: number, width = 1280, height = 720) =>
    sharp({ create: { width, height, channels: 3, background: { r, g, b } } })
      .png()
      .toBuffer();

  it('accepts 1-2 screenshots per row, each used once', () => {
    expect(validateSceneLayout([[0], [1], [2, 3]], 4)).toEqual([]);
    expect(validateSceneLayout([[0], [1, 2]], 3)).toEqual([]);
    expect(validateSceneLayout([[0, 1, 2]], 3).length).toBeGreaterThan(0);
    expect(validateSceneLayout([[0], [0], [1]], 3).length).toBeGreaterThan(0);
    expect(validateSceneLayout([[0], [1], [5]], 3).length).toBeGreaterThan(0);
    expect(validateSceneLayout([[0], [1]], 3).length).toBeGreaterThan(0);
    expect(validateSceneLayout([[0], [1]], 2).length).toBeGreaterThan(0);
  });

  it('writes the hook then the source line', () => {
    expect(buildSceneCaption(' Giga chad ', 'Shio Ama')).toBe('Giga chad\nSource: Shio Ama');
  });

  it('takes the background from the scene and keeps it out of pure black', async () => {
    const blue = await pickBackground([await solid(30, 60, 200), await solid(40, 70, 210)]);
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(blue.slice(i, i + 2), 16));
    expect(b).toBeGreaterThan(r!);
    expect(b).toBeGreaterThan(g!);
    const dark = await pickBackground([await solid(0, 0, 0)]);
    expect(parseInt(dark.slice(1, 3), 16)).toBeGreaterThan(20);
  });

  it('builds a 1080x1350 collage on the background colour', async () => {
    const images = [
      await solid(250, 180, 100),
      await solid(240, 170, 90),
      await solid(10, 10, 10),
      await solid(200, 200, 200),
    ];
    const { png, background } = await buildSceneCollage(images, [[0], [1], [2, 3]]);
    const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true });
    expect([info.width, info.height]).toEqual([1080, 1350]);
    const at = (x: number, y: number) => {
      const i = (y * info.width + x) * info.channels;
      return `#${[data[i], data[i + 1], data[i + 2]].map((v) => v!.toString(16).padStart(2, '0')).join('')}`;
    };
    expect(at(5, 5)).toBe(background);
    expect(at(540, 675)).not.toBe(background);
  });

  it('labels scene memes and leaves Reddit memes as they were', () => {
    const scene = {
      kind: 'scene',
      animeTitle: 'Chiramune',
      malId: null,
      line: 'Yes maam',
      layout: [[0], [1], [2, 3]],
      background: '#f7b968',
      files: ['1.png', '2.png', '3.png', '4.png'],
      width: 1080,
      height: 1350,
    };
    expect(parseSceneMeme(scene)?.animeTitle).toBe('Chiramune');
    expect(memeLabel(scene)).toBe('Scene · Chiramune');
    expect(parseSceneMeme({ ...candidate('abc'), width: 800, height: 800, line: null })).toBeNull();
    expect(memeLabel({ ...candidate('abc'), width: 800, height: 800, line: null })).toBe(
      'r/Animemes · u/someone',
    );
  });
});
