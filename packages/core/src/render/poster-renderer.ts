import { createHmac, timingSafeEqual } from 'node:crypto';
import { chromium, type Browser } from 'playwright-core';
import { RenderError } from '../config/errors';

export const POSTER_SIZE = { width: 1080, height: 1350 } as const;

/** HMAC token that authorises the headless browser to load /render/{postId}. */
export function signRenderToken(postId: string, secret: string): string {
  return createHmac('sha256', secret).update(`render:${postId}`).digest('hex');
}

export function verifyRenderToken(postId: string, token: string, secret: string): boolean {
  const expected = Buffer.from(signRenderToken(postId, secret));
  const given = Buffer.from(token);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

export interface PosterRendererOptions {
  appUrl: string;
  secret: string;
  /** Chromium channel for local dev ("chrome" / "msedge"); omit in Docker to use bundled Chromium. */
  channel?: string;
}

/** Screenshots the web app's /render/{postId} page (1080x1350) into a PNG. */
export class PosterRenderer {
  private browser?: Browser;

  constructor(private readonly opts: PosterRendererOptions) {}

  async render(postId: string): Promise<Buffer> {
    const browser = await this.getBrowser();
    const page = await browser.newPage({ viewport: POSTER_SIZE, deviceScaleFactor: 1 });
    try {
      const token = signRenderToken(postId, this.opts.secret);
      const url = `${this.opts.appUrl}/render/${postId}?token=${token}`;
      const response = await page.goto(url, { waitUntil: 'networkidle', timeout: 45_000 });
      if (!response?.ok()) throw new RenderError(`Render page responded ${response?.status()}`);

      await page.waitForSelector('[data-poster-ready="true"]', { timeout: 15_000 });
      await page.evaluate(async () => {
        await document.fonts.ready;
        await Promise.all(
          Array.from(document.images).map((img) =>
            img.complete ? null : img.decode().catch(() => null),
          ),
        );
      });
      // Allow the headline fit effect (which re-runs after fonts load) to settle.
      await page.waitForTimeout(250);

      return await page.screenshot({
        type: 'png',
        clip: { x: 0, y: 0, ...POSTER_SIZE },
      });
    } catch (error) {
      if (error instanceof RenderError) throw error;
      throw new RenderError('Poster render failed', error);
    } finally {
      await page.close();
    }
  }

  async close(): Promise<void> {
    await this.browser?.close();
    this.browser = undefined;
  }

  private async getBrowser(): Promise<Browser> {
    if (!this.browser?.isConnected()) {
      this.browser = await chromium.launch({
        channel: this.opts.channel,
        args: ['--no-sandbox', '--font-render-hinting=none'],
      });
    }
    return this.browser;
  }
}
