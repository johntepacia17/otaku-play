import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { CanvaClient, CanvaError, createPkcePair } from '../src/publish/canva.client';
import { decryptJson, encryptJson } from '../src/publish/canva.service';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const client = (fetchImpl: typeof fetch) =>
  new CanvaClient({
    clientId: 'cid',
    clientSecret: 'secret',
    redirectUri: 'http://127.0.0.1:3000/api/canva/callback',
    fetchImpl,
    sleep: async () => {},
  });

describe('PKCE', () => {
  it('derives the challenge as base64url(sha256(verifier))', () => {
    const { verifier, challenge, state } = createPkcePair();
    expect(verifier.length).toBeGreaterThanOrEqual(43);
    expect(challenge).toBe(createHash('sha256').update(verifier).digest('base64url'));
    expect(state.length).toBeGreaterThan(20);
  });
});

describe('CanvaClient', () => {
  it('builds an authorize URL with scopes, S256 challenge and redirect', () => {
    const url = new URL(client(fetch).buildAuthorizeUrl({ challenge: 'abc', state: 'xyz' }));
    expect(url.origin + url.pathname).toBe('https://www.canva.com/api/oauth/authorize');
    expect(url.searchParams.get('code_challenge_method')).toBe('s256');
    expect(url.searchParams.get('scope')).toBe('asset:write design:content:write');
    expect(url.searchParams.get('state')).toBe('xyz');
    expect(url.searchParams.get('client_id')).toBe('cid');
  });

  it('sends client credentials as Basic auth when exchanging a code', async () => {
    const fetchImpl = vi.fn(async () =>
      json(200, { access_token: 'a', refresh_token: 'r', expires_in: 3600 }),
    );
    const tokens = await client(fetchImpl as unknown as typeof fetch).exchangeCode('code1', 'ver1');
    const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect((init.headers as Record<string, string>).Authorization).toBe(
      `Basic ${Buffer.from('cid:secret').toString('base64')}`,
    );
    expect(String(init.body)).toContain('code_verifier=ver1');
    expect(tokens.accessToken).toBe('a');
    expect(tokens.expiresAt).toBeGreaterThan(Date.now());
  });

  it('uploads an asset, polls until success, and creates a design', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(json(200, { job: { id: 'j1', status: 'in_progress' } }))
      .mockResolvedValueOnce(
        json(200, { job: { id: 'j1', status: 'success', asset: { id: 'asset1' } } }),
      )
      .mockResolvedValueOnce(
        json(200, { design: { id: 'd1', urls: { edit_url: 'https://canva.com/edit/d1' } } }),
      );
    const c = client(fetchImpl as unknown as typeof fetch);

    const assetId = await c.uploadAsset('tok', 'poster', Buffer.from('png'));
    expect(assetId).toBe('asset1');
    const design = await c.createDesign('tok', { assetId, title: 'T', width: 1080, height: 1350 });
    expect(design).toEqual({ designId: 'd1', editUrl: 'https://canva.com/edit/d1' });

    const [, uploadInit] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    const meta = JSON.parse(
      (uploadInit.headers as Record<string, string>)['Asset-Upload-Metadata']!,
    ) as { name_base64: string };
    expect(Buffer.from(meta.name_base64, 'base64').toString()).toBe('poster');
  });

  it('surfaces failed upload jobs', async () => {
    const fetchImpl = vi.fn(async () =>
      json(200, {
        job: { id: 'j', status: 'failed', error: { code: 'file_too_big', message: 'too big' } },
      }),
    );
    await expect(
      client(fetchImpl as unknown as typeof fetch).uploadAsset('t', 'n', Buffer.from('x')),
    ).rejects.toThrow(CanvaError);
  });
});

describe('token encryption', () => {
  it('round-trips and rejects the wrong secret', () => {
    const payload = encryptJson({ accessToken: 'a' }, 'a-long-enough-secret');
    expect(payload).not.toContain('accessToken');
    expect(decryptJson(payload, 'a-long-enough-secret')).toEqual({ accessToken: 'a' });
    expect(() => decryptJson(payload, 'another-secret-value!')).toThrow();
  });
});
