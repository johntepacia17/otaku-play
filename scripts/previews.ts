/**
 * Adds "more preview images" pages (sample scenes / trailer stills) to an existing news poster, so it
 * goes out as one multi-photo Facebook post: the poster first, then pages of stacked stills.
 *
 *   npx tsx --env-file=.env scripts/previews.ts add <postId> <imageUrl> <imageUrl> ... (5-12 images)
 *   npx tsx --env-file=.env scripts/previews.ts remove <postId>
 *
 * Every image must be at least 600px wide. Look at each one first (`scripts/art.ts inspect <url>`):
 * only stills with no third-party watermark/logo, no spoilers and from the right anime. Stills are
 * cropped to fill (never edited to hide anything). Needs `db:dev`; no web server needed.
 */
import { readFileSync } from 'node:fs';
import { getEnv } from '@otakuplay/core/config';
import { MIN_POSTER_WIDTH, fetchImage } from '@otakuplay/core/images';
import { posterKey, posterPageKey } from '@otakuplay/core/posts';
import { LocalDiskStorage } from '@otakuplay/core/storage';
import { getPrisma } from '@otakuplay/db';
import sharp from 'sharp';

const [command, postId, ...urls] = process.argv.slice(2);
const W = 1080;
const H = 1350;
const GAP = 6;
const MIN_IMAGES = 5;
const MAX_IMAGES = 12;

if (!postId || (command !== 'add' && command !== 'remove')) {
  console.error('Usage: previews.ts add <postId> <imageUrl>x5-12 | remove <postId>');
  process.exit(1);
}

const env = getEnv();
const db = getPrisma();
const storage = new LocalDiskStorage(env.STORAGE_DIR);
const post = await db.post.findUniqueOrThrow({
  where: { id: postId },
  select: { template: true, status: true, posterPath: true, posterPages: true },
});
if (post.template === 'CURATED_LIST' || post.template === 'UPCOMING' || post.template === 'MEME') {
  throw new Error(`Preview pages only work on news posters, not ${post.template}.`);
}
if (post.posterPath !== posterKey(postId)) throw new Error('Post has no rendered poster yet.');
if (post.status === 'PUBLISHED' || post.status === 'PUBLISHING') {
  throw new Error(`Post is ${post.status}; too late to change it.`);
}

/** Balanced rows per page, at most 3 per page: 5 -> 3+2, 6 -> 3+3, 7 -> 3+2+2. */
function split(n: number): number[] {
  const pages = Math.ceil(n / 3);
  const base = Math.floor(n / pages);
  const extra = n % pages;
  return Array.from({ length: pages }, (_, i) => base + (i < extra ? 1 : 0));
}

async function dropOldPages() {
  for (let p = 1; p < post.posterPages; p++) {
    try {
      await storage.delete(posterPageKey(postId!, p));
    } catch {
      // already gone
    }
  }
}

if (command === 'remove') {
  await dropOldPages();
  await db.post.update({ where: { id: postId }, data: { posterPages: 1 } });
  console.log('preview pages removed; the post is a single poster again');
} else {
  if (urls.length < MIN_IMAGES || urls.length > MAX_IMAGES) {
    throw new Error(`Give ${MIN_IMAGES}-${MAX_IMAGES} preview image URLs (got ${urls.length}).`);
  }
  if (new Set(urls).size !== urls.length) throw new Error('Duplicate image URLs.');
  const stills: Buffer[] = [];
  for (const url of urls) {
    // A local file (e.g. a frame cut from a trailer with ffmpeg) works as well as a URL.
    if (!/^https?:\/\//i.test(url)) {
      const data = readFileSync(url);
      const meta = await sharp(data).metadata();
      if ((meta.width ?? 0) < MIN_POSTER_WIDTH) throw new Error(`${url} is too small.`);
      stills.push(data);
      continue;
    }
    const image = await fetchImage(url);
    if (image.width < MIN_POSTER_WIDTH) {
      throw new Error(`${url} is only ${image.width}px wide (need ${MIN_POSTER_WIDTH}+).`);
    }
    stills.push(image.data);
  }

  const badge = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="190" height="38"><rect width="190" height="38" rx="19" fill="#000" fill-opacity="0.55"/><text x="95" y="25" font-family="Arial, Helvetica, sans-serif" font-size="17" font-weight="700" fill="#fff" text-anchor="middle">@otakuplay11</text></svg>`,
  );

  await dropOldPages();
  const layout = split(stills.length);
  let next = 0;
  for (let page = 0; page < layout.length; page++) {
    const rows = layout[page]!;
    const rowH = Math.floor((H - GAP * (rows - 1)) / rows);
    const layers: sharp.OverlayOptions[] = [];
    for (let row = 0; row < rows; row++) {
      const top = row * (rowH + GAP);
      const height = row === rows - 1 ? H - top : rowH;
      const tile = await sharp(stills[next++]!)
        .resize(W, height, { fit: 'cover', position: 'centre' })
        .toBuffer();
      layers.push({ input: tile, top, left: 0 });
      layers.push({ input: badge, top: top + height - 38 - 14, left: W - 190 - 14 });
    }
    const png = await sharp({
      create: { width: W, height: H, channels: 3, background: '#c9a24a' },
    })
      .composite(layers)
      .png()
      .toBuffer();
    await storage.put(posterPageKey(postId, page + 1), png);
    console.log(`page ${page + 1}: ${rows} stills -> storage/${posterPageKey(postId, page + 1)}`);
  }
  await db.post.update({ where: { id: postId }, data: { posterPages: 1 + layout.length } });
  console.log(`post ${postId}: ${1 + layout.length} images, ${stills.length} previews`);
}
await db.$disconnect();
