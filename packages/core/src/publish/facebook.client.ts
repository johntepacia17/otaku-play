import { PublishError } from '../config/errors';

export interface FacebookClientOptions {
  pageId: string;
  accessToken: string;
  graphVersion: string;
  /** Upload the photo unpublished (visible only in Meta Business Suite) instead of posting it. */
  dryRun?: boolean;
  fetchImpl?: typeof fetch;
  /** Delay between retries; injectable for tests. */
  sleep?: (ms: number) => Promise<void>;
}

export interface PublishedPhoto {
  /** Id of the photo object. */
  photoId: string;
  /** Id of the feed post (`{pageId}_{postId}`) when the photo was published. */
  postId: string | null;
  published: boolean;
}

interface GraphError {
  error?: { message?: string; type?: string; code?: number; error_subcode?: number };
}

/** Codes where retrying the same request can never succeed. */
const FATAL_CODES = new Set([102, 190, 200, 368, 10]);
/** Temporary / rate-limit codes worth retrying. */
const TRANSIENT_CODES = new Set([1, 2, 4, 17, 32, 341, 613]);

const isPermissionCode = (code: number) => code >= 200 && code < 300;

export class FacebookClient {
  private readonly fetchImpl: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(private readonly opts: FacebookClientOptions) {
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  /** Posts a photo with a caption to the page feed. The token is sent in the body, never in the URL. */
  async publishPhoto(image: Buffer, message: string, attempts = 3): Promise<PublishedPhoto> {
    const published = !this.opts.dryRun;
    let lastError: PublishError | undefined;

    for (let attempt = 1; attempt <= attempts; attempt++) {
      try {
        return await this.postOnce(image, message, published);
      } catch (error) {
        if (!(error instanceof PublishError) || error.fatal) throw error;
        lastError = error;
        if (attempt < attempts) await this.sleep(attempt * 2000);
      }
    }
    throw lastError ?? new PublishError('Facebook publish failed');
  }

  private async postOnce(
    image: Buffer,
    message: string,
    published: boolean,
  ): Promise<PublishedPhoto> {
    const form = new FormData();
    form.set('source', new Blob([new Uint8Array(image)], { type: 'image/png' }), 'poster.png');
    form.set('message', message);
    form.set('published', String(published));
    form.set('access_token', this.opts.accessToken);

    const url = `https://graph.facebook.com/${this.opts.graphVersion}/${this.opts.pageId}/photos`;
    let res: Response;
    try {
      res = await this.fetchImpl(url, {
        method: 'POST',
        body: form,
        signal: AbortSignal.timeout(60_000),
      });
    } catch (cause) {
      throw new PublishError('Could not reach the Facebook Graph API', false, cause);
    }

    const body = (await res.json().catch(() => ({}))) as GraphError & {
      id?: string;
      post_id?: string;
    };
    if (res.ok && body.id) {
      return { photoId: body.id, postId: body.post_id ?? null, published };
    }

    const code = body.error?.code ?? 0;
    const text = body.error?.message ?? `HTTP ${res.status}`;
    const fatal =
      FATAL_CODES.has(code) ||
      isPermissionCode(code) ||
      (res.status >= 400 && res.status < 500 && !TRANSIENT_CODES.has(code));
    throw new PublishError(
      code === 190
        ? `Facebook access token is invalid or expired (code 190): ${text}`
        : `Facebook rejected the post (code ${code || res.status}): ${text}`,
      fatal,
    );
  }
}

export interface MessageParts {
  caption: string;
  hashtags: string[];
  sourceUrl: string;
  imageCredit?: string | null;
}

/** Builds the final Facebook text: caption, hashtags, and a link back to the news source. */
export function buildFacebookMessage({
  caption,
  hashtags,
  sourceUrl,
  imageCredit,
}: MessageParts): string {
  const lines = [caption.trim(), hashtags.join(' '), `Read more: ${sourceUrl}`];
  if (imageCredit) lines.push(`Image: ${imageCredit}`);
  return lines.filter(Boolean).join('\n\n');
}
