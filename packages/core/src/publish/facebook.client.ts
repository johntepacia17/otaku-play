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
  /** Id of the feed post (`{pageId}_{postId}`) when the photo was published or scheduled. */
  postId: string | null;
  published: boolean;
  /** True when Facebook holds it and will publish it at the requested time. */
  scheduled?: boolean;
}

export interface PublishedPhotoSet {
  /** Ids of the uploaded photo objects, in order. */
  photoIds: string[];
  /** Id of the feed post (`{pageId}_{postId}`) when it was published or scheduled. */
  postId: string | null;
  published: boolean;
  /** True when Facebook holds it and will publish it at the requested time. */
  scheduled?: boolean;
}

export interface PublishOptions {
  /** Let Facebook publish at this time instead of now (10 minutes to 30 days ahead). Ignored in dry run. */
  scheduledAt?: Date;
}

/** Form fields that make Facebook hold a post until `at`. */
function scheduleFields(form: FormData, at: Date) {
  form.set('published', 'false');
  form.set('scheduled_publish_time', String(Math.floor(at.getTime() / 1000)));
  form.set('unpublished_content_type', 'SCHEDULED');
}

interface GraphError {
  error?: { message?: string; type?: string; code?: number; error_subcode?: number };
}

type GraphBody = GraphError & { id?: string; post_id?: string; success?: boolean };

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
  async publishPhoto(
    image: Buffer,
    message: string,
    options: PublishOptions = {},
    attempts = 3,
  ): Promise<PublishedPhoto> {
    const published = !this.opts.dryRun;
    const scheduledAt = this.opts.dryRun ? undefined : options.scheduledAt;
    let lastError: PublishError | undefined;

    for (let attempt = 1; attempt <= attempts; attempt++) {
      try {
        return await this.postOnce(image, message, published, scheduledAt);
      } catch (error) {
        if (!(error instanceof PublishError) || error.fatal) throw error;
        lastError = error;
        if (attempt < attempts) await this.sleep(attempt * 2000);
      }
    }
    throw lastError ?? new PublishError('Facebook publish failed');
  }

  /**
   * Posts several photos as one multi-photo feed post: each image is uploaded unpublished, then one feed
   * post attaches them all. In dry run only the unpublished uploads happen (visible in Meta Business Suite).
   */
  async publishPhotos(
    images: Buffer[],
    message: string,
    options: PublishOptions = {},
    attempts = 3,
  ): Promise<PublishedPhotoSet> {
    if (images.length === 0) throw new PublishError('No images to publish', true);
    const scheduledAt = this.opts.dryRun ? undefined : options.scheduledAt;
    const photoIds: string[] = [];
    for (const image of images) {
      // Every upload is retried on its own, so one flaky image does not repeat the ones before it.
      const form = () => {
        const f = new FormData();
        f.set('source', imageBlob(image), imageFileName(image));
        f.set('published', 'false');
        // Photos of a scheduled post must not appear on their own before the post goes live.
        if (scheduledAt) f.set('temporary', 'true');
        return f;
      };
      const body = await this.withRetries(() => this.graphPost('photos', form()), attempts);
      photoIds.push(body.id!);
    }
    if (this.opts.dryRun) return { photoIds, postId: null, published: false };

    const form = () => {
      const f = new FormData();
      f.set('message', message);
      if (scheduledAt) scheduleFields(f, scheduledAt);
      photoIds.forEach((id, index) =>
        f.set(`attached_media[${index}]`, JSON.stringify({ media_fbid: id })),
      );
      return f;
    };
    const body = await this.withRetries(() => this.graphPost('feed', form()), attempts);
    return scheduledAt
      ? { photoIds, postId: body.id!, published: false, scheduled: true }
      : { photoIds, postId: body.id!, published: true };
  }

  private async withRetries<T>(call: () => Promise<T>, attempts: number): Promise<T> {
    let lastError: PublishError | undefined;
    for (let attempt = 1; attempt <= attempts; attempt++) {
      try {
        return await call();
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
    scheduledAt?: Date,
  ): Promise<PublishedPhoto> {
    const form = new FormData();
    form.set('source', imageBlob(image), imageFileName(image));
    form.set('message', message);
    form.set('published', String(published));
    if (scheduledAt) scheduleFields(form, scheduledAt);
    const body = await this.graphPost('photos', form);
    return scheduledAt
      ? { photoId: body.id!, postId: body.post_id ?? body.id!, published: false, scheduled: true }
      : { photoId: body.id!, postId: body.post_id ?? null, published };
  }

  /**
   * Deletes a post that Facebook is holding (a scheduled post), so it never goes live. The id is the
   * `fbPostId` saved when it was scheduled. A post that is already gone counts as deleted.
   */
  async deletePost(postId: string): Promise<void> {
    const url = `https://graph.facebook.com/${this.opts.graphVersion}/${postId}`;
    try {
      await this.withRetries(
        () => this.graphRequest(url, 'DELETE', new FormData(), (body) => body.success === true),
        3,
      );
    } catch (error) {
      // Code 100 / 803 = the object does not exist (already deleted in Meta Business Suite).
      if (error instanceof PublishError && /code (100|803)\b/.test(error.message)) return;
      throw error;
    }
  }

  /** POSTs a form to `/{pageId}/{edge}`; the token goes in the body. Throws a classified PublishError. */
  private graphPost(edge: 'photos' | 'feed', form: FormData) {
    const url = `https://graph.facebook.com/${this.opts.graphVersion}/${this.opts.pageId}/${edge}`;
    return this.graphRequest(url, 'POST', form, (body) => !!body.id);
  }

  private async graphRequest(
    url: string,
    method: 'POST' | 'DELETE',
    form: FormData,
    succeeded: (body: GraphBody) => boolean,
  ): Promise<GraphBody> {
    form.set('access_token', this.opts.accessToken);
    let res: Response;
    try {
      res = await this.fetchImpl(url, {
        method,
        body: form,
        signal: AbortSignal.timeout(60_000),
      });
    } catch (cause) {
      throw new PublishError('Could not reach the Facebook Graph API', false, cause);
    }

    const body = (await res.json().catch(() => ({}))) as GraphBody;
    if (res.ok && succeeded(body)) return body;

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
}

/** Builds the final Facebook text: the caption followed by the hashtags (no source link or image credit). */
export function buildFacebookMessage({ caption, hashtags }: MessageParts): string {
  return [caption.trim(), hashtags.join(' ')].filter(Boolean).join('\n\n');
}

/** Posters are PNGs; a reposted meme keeps its original JPEG, so the upload type follows the bytes. */
const isJpeg = (image: Buffer) => image[0] === 0xff && image[1] === 0xd8;
const imageBlob = (image: Buffer) =>
  new Blob([new Uint8Array(image)], { type: isJpeg(image) ? 'image/jpeg' : 'image/png' });
const imageFileName = (image: Buffer) => (isJpeg(image) ? 'poster.jpg' : 'poster.png');
