import { describe, expect, it } from 'vitest';
import { normalisePosterSpec, validatePosterSpec, type PosterSpec } from '../src/agent/schemas';
import { AgentSession, classifySource, createAgentTools } from '../src/agent/tools';
import { AniListClient, JikanClient } from '../src/images';

const baseSpec: PosterSpec = {
  tag: 'news',
  headline: 'thunder 3 second season announced for 2027',
  highlight: 'second season',
  subtitle: 'The supernatural mystery anime returns after 12 episodes',
  animeTitle: 'Thunder 3',
  imageUrl: 'https://93.184.216.34/key-visual.png',
  focus: { x: 0.74, y: 0.57, zoom: 1.4 },
  imageCredit: 'Official website',
  caption: 'Thunder 3 is getting a second season in 2027. Source: MyAnimeList',
  hashtags: ['Thunder3', '#anime', '#Season2'],
};

/** Minimal valid PNG header (signature + IHDR) with the given size; enough for image-size. */
function pngOfSize(width: number, height: number): Buffer {
  const header = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(header, 0);
  header.writeUInt32BE(13, 8);
  header.write('IHDR', 12, 'ascii');
  header.writeUInt32BE(width, 16);
  header.writeUInt32BE(height, 20);
  header[24] = 8;
  header[25] = 6;
  return header;
}

const fakeFetch = (width: number, height: number) =>
  (async () =>
    new Response(new Uint8Array(pngOfSize(width, height)), {
      headers: { 'content-type': 'image/png' },
    })) as typeof fetch;

describe('validatePosterSpec', () => {
  it('accepts a normalised, well-formed spec', () => {
    expect(validatePosterSpec(normalisePosterSpec(baseSpec))).toEqual([]);
  });

  it('normalises casing, tag and hashtags', () => {
    const spec = normalisePosterSpec(baseSpec);
    expect(spec.headline).toBe('THUNDER 3 SECOND SEASON ANNOUNCED FOR 2027');
    expect(spec.tag).toBe('NEWS');
    expect(spec.hashtags).toContain('#Thunder3');
  });

  it('rejects a highlight that is not in the headline', () => {
    const problems = validatePosterSpec(
      normalisePosterSpec({ ...baseSpec, highlight: 'third season' }),
    );
    expect(problems.join()).toMatch(/highlight must be an exact contiguous phrase/);
  });

  it('rejects hashtags inside the caption and over-long subtitles', () => {
    const problems = validatePosterSpec(
      normalisePosterSpec({
        ...baseSpec,
        caption: 'Big news #anime',
        subtitle:
          'one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen',
      }),
    );
    expect(problems.some((p) => p.includes('caption'))).toBe(true);
    expect(problems.some((p) => p.includes('subtitle'))).toBe(true);
  });
});

describe('classifySource', () => {
  it('maps hosts to candidate sources', () => {
    expect(classifySource('https://s4.anilist.co/file/a.jpg')).toBe('ANILIST');
    expect(classifySource('https://cdn.myanimelist.net/images/anime/1/2l.jpg')).toBe('JIKAN');
    expect(classifySource('https://cdn.myanimelist.net/s/common/uploaded_files/1.jpeg')).toBe(
      'MAL_ARTICLE',
    );
    expect(classifySource('https://example.com/a.jpg')).toBe('WEB');
  });
});

describe('agent tools', () => {
  const setup = (width: number, height: number) => {
    const session = new AgentSession();
    const tools = createAgentTools(session, {
      anilist: new AniListClient(),
      jikan: new JikanClient(),
      fetchImpl: fakeFetch(width, height),
    });
    return { session, inspect: tools.inspectImage, submit: tools.submitPoster };
  };

  it('refuses to submit an image that was never inspected', async () => {
    const { submit, session } = setup(1200, 1600);
    const result = await submit.run(baseSpec);
    expect(result).toMatch(/has not been checked with inspect_image/);
    expect(session.submitted).toBeUndefined();
  });

  it('accepts a submission after the image was inspected and is large enough', async () => {
    const { submit, inspect, session } = setup(1200, 1600);
    const inspected = await inspect.run({ url: baseSpec.imageUrl });
    expect(JSON.stringify(inspected)).toContain('1200x1600px, portrait, sharp');

    const result = await submit.run(baseSpec);
    expect(result).toBe('accepted');
    expect(session.submitted?.headline).toBe('THUNDER 3 SECOND SEASON ANNOUNCED FOR 2027');
  });

  it('rejects images below the minimum width', async () => {
    const { submit, inspect } = setup(300, 450);
    expect(JSON.stringify(await inspect.run({ url: baseSpec.imageUrl }))).toContain('TOO SMALL');
    expect(await submit.run(baseSpec)).toMatch(/too small/);
  });

  it('does not fetch private-network image URLs', async () => {
    const { inspect } = setup(1200, 1600);
    const result = await inspect.run({ url: 'http://127.0.0.1/secret.png' });
    expect(result).toMatch(/not public/);
  });
});
