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

describe('FacebookClient.publishPhotos', () => {
  const formOf = (fetchImpl: ReturnType<typeof vi.fn>, call: number) =>
    (fetchImpl.mock.calls[call] as unknown as [string, RequestInit])[1].body as FormData;

  it('uploads each image unpublished, then attaches them all to one feed post', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(json(200, { id: 'p1' }))
      .mockResolvedValueOnce(json(200, { id: 'p2' }))
      .mockResolvedValueOnce(json(200, { id: '123_999' }));
    const result = await client(fetchImpl as unknown as typeof fetch).publishPhotos(
      [png, png],
      'hello',
    );

    expect(result).toEqual({ photoIds: ['p1', 'p2'], postId: '123_999', published: true });
    const urls = fetchImpl.mock.calls.map((call) => (call as unknown as [string])[0]);
    expect(urls).toEqual([
      'https://graph.facebook.com/v23.0/123/photos',
      'https://graph.facebook.com/v23.0/123/photos',
      'https://graph.facebook.com/v23.0/123/feed',
    ]);
    expect(formOf(fetchImpl, 0).get('published')).toBe('false');
    const feed = formOf(fetchImpl, 2);
    expect(feed.get('message')).toBe('hello');
    expect(feed.get('attached_media[0]')).toBe(JSON.stringify({ media_fbid: 'p1' }));
    expect(feed.get('attached_media[1]')).toBe(JSON.stringify({ media_fbid: 'p2' }));
    expect(feed.get('access_token')).toBe('secret-token');
  });

  it('only uploads unpublished photos in dry-run mode', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(json(200, { id: 'p1' }))
      .mockResolvedValueOnce(json(200, { id: 'p2' }));
    const result = await client(fetchImpl as unknown as typeof fetch, true).publishPhotos(
      [png, png],
      'hi',
    );
    expect(result).toEqual({ photoIds: ['p1', 'p2'], postId: null, published: false });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('retries one failed upload without repeating the earlier ones', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(json(200, { id: 'p1' }))
      .mockResolvedValueOnce(json(500, { error: { code: 2, message: 'temporary' } }))
      .mockResolvedValueOnce(json(200, { id: 'p2' }))
      .mockResolvedValueOnce(json(200, { id: '123_999' }));
    const result = await client(fetchImpl as unknown as typeof fetch).publishPhotos(
      [png, png],
      'x',
    );
    expect(result.photoIds).toEqual(['p1', 'p2']);
    expect(fetchImpl).toHaveBeenCalledTimes(4);
  });

  it('refuses an empty set', async () => {
    const fetchImpl = vi.fn();
    await expect(
      client(fetchImpl as unknown as typeof fetch).publishPhotos([], 'x'),
    ).rejects.toMatchObject({ fatal: true });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe('buildFacebookMessage', () => {
  it('joins caption and hashtags only', () => {
    expect(
      buildFacebookMessage({ caption: ' Big news. ', hashtags: ['#anime', '#Thunder3'] }),
    ).toBe('Big news.\n\n#anime #Thunder3');
  });
});

describe('FacebookClient scheduling', () => {
  const formOf = (fetchImpl: ReturnType<typeof vi.fn>, call: number) =>
    (fetchImpl.mock.calls[call] as unknown as [string, RequestInit])[1].body as FormData;
  const scheduledAt = new Date('2026-10-10T12:00:00.000Z');
  const unix = String(scheduledAt.getTime() / 1000);

  it('schedules a single photo instead of publishing it', async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(json(200, { id: 'ph1', post_id: '123_77' }));
    const result = await client(fetchImpl as unknown as typeof fetch).publishPhoto(png, 'hello', {
      scheduledAt,
    });
    expect(result).toEqual({ photoId: 'ph1', postId: '123_77', published: false, scheduled: true });
    const form = formOf(fetchImpl, 0);
    expect(form.get('published')).toBe('false');
    expect(form.get('scheduled_publish_time')).toBe(unix);
    expect(form.get('unpublished_content_type')).toBe('SCHEDULED');
  });

  it('schedules a photo set: temporary uploads, then a scheduled feed post', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(json(200, { id: 'p1' }))
      .mockResolvedValueOnce(json(200, { id: 'p2' }))
      .mockResolvedValueOnce(json(200, { id: '123_999' }));
    const result = await client(fetchImpl as unknown as typeof fetch).publishPhotos(
      [png, png],
      'hello',
      { scheduledAt },
    );
    expect(result).toEqual({
      photoIds: ['p1', 'p2'],
      postId: '123_999',
      published: false,
      scheduled: true,
    });
    expect(formOf(fetchImpl, 0).get('temporary')).toBe('true');
    const feed = formOf(fetchImpl, 2);
    expect(feed.get('published')).toBe('false');
    expect(feed.get('scheduled_publish_time')).toBe(unix);
    expect(feed.get('unpublished_content_type')).toBe('SCHEDULED');
  });

  it('ignores the schedule in dry-run mode', async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(json(200, { id: 'ph1' }));
    const result = await client(fetchImpl as unknown as typeof fetch, true).publishPhoto(
      png,
      'hi',
      { scheduledAt },
    );
    expect(result.scheduled).toBeUndefined();
    expect(formOf(fetchImpl, 0).get('scheduled_publish_time')).toBeNull();
  });

  it('deletes a held post and treats an already-deleted one as done', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(json(200, { success: true }))
      .mockResolvedValueOnce(json(400, { error: { code: 100, message: 'does not exist' } }));
    const fb = client(fetchImpl as unknown as typeof fetch);
    await fb.deletePost('123_77');
    await fb.deletePost('123_78');
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://graph.facebook.com/v23.0/123_77');
    expect(init.method).toBe('DELETE');
  });

  it('surfaces other delete failures', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(json(400, { error: { code: 190, message: 'expired' } }));
    await expect(client(fetchImpl as unknown as typeof fetch).deletePost('1_2')).rejects.toThrow(
      /code 190/,
    );
  });
});
