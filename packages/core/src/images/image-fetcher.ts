import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { imageSize } from 'image-size';
import { AppError } from '../config/errors';

/** Hard floor: below this the poster would look visibly blurry. */
export const MIN_POSTER_WIDTH = 600;
/** Images at least this wide are considered sharp for the 1080px poster. */
export const SHARP_POSTER_WIDTH = 1000;
const MAX_BYTES = 15 * 1024 * 1024;

export interface FetchedImage {
  url: string;
  data: Buffer;
  contentType: string;
  width: number;
  height: number;
}

export class ImageError extends AppError {}

function isPrivateAddress(ip: string): boolean {
  if (ip === '::1' || ip.startsWith('fc') || ip.startsWith('fd') || ip.startsWith('fe80'))
    return true;
  const m = /^(\d+)\.(\d+)\./.exec(ip.replace(/^::ffff:/, ''));
  if (!m) return false;
  const a = Number(m[1]);
  const b = Number(m[2]);
  return (
    a === 10 ||
    a === 127 ||
    a === 0 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 169 && b === 254)
  );
}

/** Rejects non-http(s) URLs and hosts resolving to private/loopback addresses (SSRF guard). */
export async function assertPublicUrl(raw: string): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new ImageError(`Invalid image URL: ${raw}`);
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new ImageError(`Unsupported image URL protocol: ${url.protocol}`);
  }
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const addresses = isIP(host) ? [host] : (await lookup(host, { all: true })).map((a) => a.address);
  if (addresses.some(isPrivateAddress)) throw new ImageError(`Image host is not public: ${host}`);
  return url;
}

/** Downloads an image with size and type limits and reads its dimensions. */
export async function fetchImage(
  rawUrl: string,
  fetchImpl: typeof fetch = fetch,
): Promise<FetchedImage> {
  const url = await assertPublicUrl(rawUrl);
  const res = await fetchImpl(url, {
    headers: { 'User-Agent': 'OtakuPlayBot/0.1 (+https://www.facebook.com/otakuplay11)' },
    redirect: 'follow',
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new ImageError(`Image ${rawUrl} responded ${res.status}`);

  const contentType = res.headers.get('content-type')?.split(';')[0]?.trim() ?? '';
  if (!contentType.startsWith('image/')) {
    throw new ImageError(`URL is not an image (content-type: ${contentType || 'unknown'})`);
  }
  const data = Buffer.from(await res.arrayBuffer());
  if (data.length > MAX_BYTES) throw new ImageError('Image exceeds 15 MB');

  const { width, height } = imageSize(data);
  if (!width || !height) throw new ImageError('Could not read image dimensions');
  return { url: rawUrl, data, contentType, width, height };
}

/** Rejects images too small to use as a poster background. */
export function assertPosterQuality(image: Pick<FetchedImage, 'width' | 'height'>): void {
  if (image.width < MIN_POSTER_WIDTH) {
    throw new ImageError(
      `Image is only ${image.width}px wide; at least ${MIN_POSTER_WIDTH}px is required for a usable poster`,
    );
  }
}

export function describeImage(image: Pick<FetchedImage, 'width' | 'height'>): string {
  const orientation =
    image.width > image.height * 1.2
      ? 'landscape'
      : image.height > image.width * 1.1
        ? 'portrait'
        : 'square';
  const sharpness = image.width >= SHARP_POSTER_WIDTH ? 'sharp' : 'acceptable (some upscaling)';
  return `${image.width}x${image.height}px, ${orientation}, ${sharpness}`;
}

export function toDataUrl(image: Pick<FetchedImage, 'data' | 'contentType'>): string {
  return `data:${image.contentType};base64,${image.data.toString('base64')}`;
}

/** Width and height of image bytes already on disk (0 when unreadable). */
export function readImageSize(data: Buffer): { width: number; height: number } {
  try {
    const { width, height } = imageSize(data);
    return { width: width ?? 0, height: height ?? 0 };
  } catch {
    return { width: 0, height: 0 };
  }
}
