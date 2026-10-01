import { describe, expect, it, vi } from 'vitest';
import { PublishError } from '../src/config/errors';
import { FacebookClient, buildFacebookMessage } from '../src/publish/facebook.client';

const png = Buffer.from('fake-png');

const client = (fetchImpl: typeof fetch, dryRun = false) =>
  new FacebookClient({
    pageId: '123',
    accessToken: 'secret-token',
    graphVersion: 'v23.0',
    dryRun,
    fetchImpl,
    sleep: async () => {},
  });

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('FacebookClient.publishPhoto', () => {
  it('posts multipart data to the page photos edge and returns ids', async () => {
    const fetchImpl = vi.fn(async () => json(200, { id: 'photo1', post_id: '123_456' }));
    const result = await client(fetchImpl as unknown as typeof fetch).publishPhoto(png, 'hello');

    expect(result).toEqual({ photoId: 'photo1', postId: '123_456', published: true });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://graph.facebook.com/v23.0/123/photos');
    expect(url).not.toContain('secret-token');
    const form = init.body as FormData;
    expect(form.get('published')).toBe('true');
    expect(form.get('message')).toBe('hello');
    expect(form.get('access_token')).toBe('secret-token');
  });

  it('uploads unpublished in dry-run mode', async () => {
    const fetchImpl = vi.fn(async () => json(200, { id: 'photo1' }));
    const result = await client(fetchImpl as unknown as typeof fetch, true).publishPhoto(png, 'hi');
    expect(result.published).toBe(false);
    const form = (fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1].body as FormData;
    expect(form.get('published')).toBe('false');
  });

  it('fails fast with a clear message on an expired token (code 190)', async () => {
    const fetchImpl = vi.fn(async () =>
      json(400, { error: { code: 190, message: 'Session expired' } }),
    );
    const promise = client(fetchImpl as unknown as typeof fetch).publishPhoto(png, 'x');
    await expect(promise).rejects.toMatchObject({
      fatal: true,
      message: expect.stringContaining('code 190'),
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('retries transient errors and then succeeds', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(json(500, { error: { code: 2, message: 'temporary' } }))
      .mockResolvedValueOnce(json(200, { id: 'photo9' }));
    const result = await client(fetchImpl as unknown as typeof fetch).publishPhoto(png, 'x');
    expect(result.photoId).toBe('photo9');
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('gives up after the retry limit on persistent transient errors', async () => {
    const fetchImpl = vi.fn(async () => json(500, { error: { code: 2, message: 'temporary' } }));
    await expect(
      client(fetchImpl as unknown as typeof fetch).publishPhoto(png, 'x'),
    ).rejects.toBeInstanceOf(PublishError);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });
});

describe('buildFacebookMessage', () => {
  it('joins caption, hashtags and source link', () => {
    expect(
      buildFacebookMessage({
        caption: ' Big news. ',
        hashtags: ['#anime', '#Thunder3'],
        sourceUrl: 'https://myanimelist.net/news/1',
        imageCredit: 'Official website',
      }),
    ).toBe(
      'Big news.\n\n#anime #Thunder3\n\nRead more: https://myanimelist.net/news/1\n\nImage: Official website',
    );
  });
});
