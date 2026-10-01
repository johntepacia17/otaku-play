import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { AppError } from '../config/errors';

const AUTHORIZE_URL = 'https://www.canva.com/api/oauth/authorize';
const API = 'https://api.canva.com/rest/v1';
export const CANVA_SCOPES = ['asset:write', 'design:content:write'] as const;

export class CanvaError extends AppError {}

export interface CanvaTokens {
  accessToken: string;
  refreshToken: string;
  /** Epoch milliseconds. */
  expiresAt: number;
}

export interface PkcePair {
  verifier: string;
  challenge: string;
  state: string;
}

const base64Url = (buf: Buffer) => buf.toString('base64url');

/** Creates the PKCE verifier/challenge (S256) and a CSRF state value. */
export function createPkcePair(): PkcePair {
  const verifier = base64Url(randomBytes(48));
  return {
    verifier,
    challenge: base64Url(createHash('sha256').update(verifier).digest()),
    state: base64Url(randomBytes(24)),
  };
}

const tokenSchema = z.object({
  access_token: z.string(),
  refresh_token: z.string(),
  expires_in: z.number(),
});

const jobSchema = z.object({
  job: z.object({
    id: z.string(),
    status: z.enum(['in_progress', 'success', 'failed']),
    asset: z.object({ id: z.string() }).optional(),
    error: z.object({ code: z.string(), message: z.string() }).optional(),
  }),
});

const designSchema = z.object({
  design: z.object({ id: z.string(), urls: z.object({ edit_url: z.string() }) }),
});

export interface CanvaClientOptions {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

/** Thin client for the Canva Connect REST API (works on any Canva plan; no Autofill). */
export class CanvaClient {
  private readonly fetchImpl: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(private readonly opts: CanvaClientOptions) {
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  buildAuthorizeUrl({ challenge, state }: Pick<PkcePair, 'challenge' | 'state'>): string {
    const url = new URL(AUTHORIZE_URL);
    url.search = new URLSearchParams({
      code_challenge: challenge,
      code_challenge_method: 's256',
      scope: CANVA_SCOPES.join(' '),
      response_type: 'code',
      client_id: this.opts.clientId,
      state,
      redirect_uri: this.opts.redirectUri,
    }).toString();
    return url.toString();
  }

  exchangeCode(code: string, verifier: string): Promise<CanvaTokens> {
    return this.requestToken({
      grant_type: 'authorization_code',
      code,
      code_verifier: verifier,
      redirect_uri: this.opts.redirectUri,
    });
  }

  /** Refresh tokens are single-use: always persist the returned pair. */
  refresh(refreshToken: string): Promise<CanvaTokens> {
    return this.requestToken({ grant_type: 'refresh_token', refresh_token: refreshToken });
  }

  /** Uploads an image and waits for the import job; returns the Canva asset id. */
  async uploadAsset(accessToken: string, name: string, data: Buffer): Promise<string> {
    const res = await this.fetchImpl(`${API}/asset-uploads`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/octet-stream',
        'Asset-Upload-Metadata': JSON.stringify({
          name_base64: Buffer.from(name).toString('base64'),
        }),
      },
      body: new Uint8Array(data),
    });
    let job = jobSchema.parse(await this.json(res, 'asset upload')).job;

    for (let attempt = 0; job.status === 'in_progress' && attempt < 20; attempt++) {
      await this.sleep(1000);
      const poll = await this.fetchImpl(`${API}/asset-uploads/${job.id}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      job = jobSchema.parse(await this.json(poll, 'asset upload status')).job;
    }

    if (job.status === 'failed')
      throw new CanvaError(`Canva rejected the upload: ${job.error?.message ?? 'unknown error'}`);
    if (job.status !== 'success' || !job.asset)
      throw new CanvaError('Canva upload did not finish in time');
    return job.asset.id;
  }

  /** Creates a custom-size design containing the uploaded asset; returns its edit URL (valid 30 days). */
  async createDesign(
    accessToken: string,
    input: { assetId: string; title: string; width: number; height: number },
  ): Promise<{ designId: string; editUrl: string }> {
    const res = await this.fetchImpl(`${API}/designs`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        design_type: { type: 'custom', width: input.width, height: input.height },
        asset_id: input.assetId,
        title: input.title.slice(0, 255),
      }),
    });
    const { design } = designSchema.parse(await this.json(res, 'create design'));
    return { designId: design.id, editUrl: design.urls.edit_url };
  }

  private async requestToken(params: Record<string, string>): Promise<CanvaTokens> {
    const basic = Buffer.from(`${this.opts.clientId}:${this.opts.clientSecret}`).toString('base64');
    const res = await this.fetchImpl(`${API}/oauth/token`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basic}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams(params).toString(),
    });
    const body = tokenSchema.parse(await this.json(res, 'token request'));
    return {
      accessToken: body.access_token,
      refreshToken: body.refresh_token,
      expiresAt: Date.now() + body.expires_in * 1000,
    };
  }

  private async json(res: Response, what: string): Promise<unknown> {
    const body: unknown = await res.json().catch(() => ({}));
    if (!res.ok) {
      const message = (body as { message?: string }).message ?? `HTTP ${res.status}`;
      throw new CanvaError(`Canva ${what} failed: ${message}`);
    }
    return body;
  }
}
