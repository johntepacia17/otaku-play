import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import type { PrismaClient } from '@otakuplay/db';
import type { Storage } from '../storage/storage';
import { CanvaError, type CanvaClient, type CanvaTokens } from './canva.client';

const TOKEN_KEY = 'canva.tokens';
const REFRESH_MARGIN_MS = 60_000;

/** AES-256-GCM using a key derived from the app secret; tokens are never stored in plaintext. */
export function encryptJson(value: unknown, secret: string): string {
  const key = createHash('sha256').update(secret).digest();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64');
}

export function decryptJson<T>(payload: string, secret: string): T {
  const raw = Buffer.from(payload, 'base64');
  const key = createHash('sha256').update(secret).digest();
  const decipher = createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12));
  decipher.setAuthTag(raw.subarray(12, 28));
  const text = Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString(
    'utf8',
  );
  return JSON.parse(text) as T;
}

/** Keeps the Canva connection alive and exports rendered posters as editable Canva designs. */
export class CanvaService {
  constructor(
    private readonly deps: {
      db: PrismaClient;
      client: CanvaClient;
      storage: Storage;
      secret: string;
    },
  ) {}

  async isConnected(): Promise<boolean> {
    return !!(await this.deps.db.setting.findUnique({ where: { key: TOKEN_KEY } }));
  }

  async connect(code: string, verifier: string): Promise<void> {
    await this.saveTokens(await this.deps.client.exchangeCode(code, verifier));
  }

  async disconnect(): Promise<void> {
    await this.deps.db.setting.deleteMany({ where: { key: TOKEN_KEY } });
  }

  /** Uploads the post's rendered PNG to Canva and creates a 1080x1350 design from it. */
  async exportPost(postId: string): Promise<string> {
    const { db, client, storage } = this.deps;
    const post = await db.post.findUniqueOrThrow({ where: { id: postId } });
    if (!post.posterPath) throw new CanvaError('Render the poster before exporting it to Canva');

    const accessToken = await this.getAccessToken();
    const png = await storage.get(post.posterPath);
    const assetId = await client.uploadAsset(accessToken, `otakuplay-${postId}`, png);
    const { editUrl } = await client.createDesign(accessToken, {
      assetId,
      title: post.headline ?? 'OtakuPlay poster',
      width: 1080,
      height: 1350,
    });
    await db.post.update({ where: { id: postId }, data: { canvaDesignUrl: editUrl } });
    return editUrl;
  }

  private async getAccessToken(): Promise<string> {
    const tokens = await this.loadTokens();
    if (!tokens) throw new CanvaError('Canva is not connected. Connect it on the Settings page.');
    if (tokens.expiresAt - REFRESH_MARGIN_MS > Date.now()) return tokens.accessToken;

    // Refresh tokens are single use, so persist the new pair before using it.
    const fresh = await this.deps.client.refresh(tokens.refreshToken);
    await this.saveTokens(fresh);
    return fresh.accessToken;
  }

  private async loadTokens(): Promise<CanvaTokens | null> {
    const row = await this.deps.db.setting.findUnique({ where: { key: TOKEN_KEY } });
    return row ? decryptJson<CanvaTokens>(String(row.value), this.deps.secret) : null;
  }

  private async saveTokens(tokens: CanvaTokens): Promise<void> {
    const value = encryptJson(tokens, this.deps.secret);
    await this.deps.db.setting.upsert({
      where: { key: TOKEN_KEY },
      create: { key: TOKEN_KEY, value },
      update: { value },
    });
  }
}
