import { z } from 'zod';
import { AppError } from '../../config/errors';

const BASE = 'https://api.jikan.moe/v4';

const picturesSchema = z.object({
  data: z.array(
    z.object({
      jpg: z.object({ image_url: z.string().nullable(), large_image_url: z.string().nullable() }),
      webp: z
        .object({ image_url: z.string().nullable(), large_image_url: z.string().nullable() })
        .optional(),
    }),
  ),
});

export class JikanClient {
  private lastRequestAt = 0;

  constructor(private readonly fetchImpl: typeof fetch = fetch) {}

  /** Official MAL pictures for a title (covers / promo art uploaded by the community). */
  async pictures(malId: number, type: 'anime' | 'manga' = 'anime'): Promise<string[]> {
    const res = await this.getWithRetry(`${BASE}/${type}/${malId}/pictures`);
    if (res.status === 404) return [];
    if (!res.ok) throw new AppError(`Jikan responded ${res.status}`);

    const parsed = picturesSchema.safeParse(await res.json());
    if (!parsed.success) throw new AppError('Unexpected Jikan response shape', parsed.error);
    return parsed.data.data
      .map((p) => p.jpg.large_image_url ?? p.jpg.image_url)
      .filter((url): url is string => !!url);
  }

  /** Jikan is a free community API; retry transient 429/5xx responses with backoff. */
  private async getWithRetry(url: string, attempts = 3): Promise<Response> {
    let res: Response | undefined;
    for (let attempt = 1; attempt <= attempts; attempt++) {
      await this.throttle();
      res = await this.fetchImpl(url, { signal: AbortSignal.timeout(15_000) });
      if (res.status !== 429 && res.status < 500) break;
      if (attempt < attempts) await new Promise((r) => setTimeout(r, attempt * 1500));
    }
    return res!;
  }

  /** Jikan allows ~3 requests/second; keep a safe gap. */
  private async throttle(): Promise<void> {
    const wait = this.lastRequestAt + 400 - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    this.lastRequestAt = Date.now();
  }
}
