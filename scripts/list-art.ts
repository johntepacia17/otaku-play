/**
 * Puts the user's own character art on a list post (e.g. "Best female yandere"): the i-th spec entry
 * replaces the page art and title of the i-th anime, then every image of the set is re-rendered.
 *
 *   npx tsx --env-file=.env scripts/list-art.ts <postId> <spec.json>
 *
 * spec.json: { "folder": "C:/path/with/images", "cropBottom": 0.2, "hero": 3,
 *              "entries": [{ "file": "1-name.png", "title": "Kotonoha Katsura – School Days" }, ...] }
 * `entries` follow the list order; `cropBottom` trims that fraction off the bottom of every image (cards that
 * carry their own name banner); `hero` is the entry whose art backs the cover. Images are stored inline as
 * JPEGs under storage/art (`storage://art/<file>`), so nothing has to be hosted. Needs `db:dev` and `dev:web`. Never approves or publishes.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createLogger, getEnv } from '@otakuplay/core/config';
import {
  buildCuratedListCopy,
  curatedListSchema,
  listPageCount,
} from '@otakuplay/core/curated-lists';
import { posterKey, posterPageKey } from '@otakuplay/core/posts';
import { PosterRenderer } from '@otakuplay/core/render';
import { LocalDiskStorage } from '@otakuplay/core/storage';
import { getPrisma } from '@otakuplay/db';
import sharp from 'sharp';

const [postId, specFile] = process.argv.slice(2);
if (!postId || !specFile) {
  console.error('Usage: list-art.ts <postId> <spec.json>');
  process.exit(1);
}
const spec = JSON.parse(await readFile(specFile, 'utf8')) as {
  folder: string;
  cropBottom?: number;
  hero?: number;
  entries: { file: string; title: string }[];
};

const env = getEnv();
const db = getPrisma();
const storage = new LocalDiskStorage(env.STORAGE_DIR);
const renderer = new PosterRenderer({ appUrl: env.APP_URL, secret: env.RENDER_SECRET, channel: 'chrome' });
try {
  const post = await db.post.findUniqueOrThrow({ where: { id: postId } });
  if (post.template !== 'CURATED_LIST') throw new Error('Not a list post.');
  if (post.status === 'PUBLISHED' || post.status === 'PUBLISHING') throw new Error(`Post is ${post.status}.`);
  const list = curatedListSchema.parse(post.curatedList);
  if (spec.entries.length !== list.items.length) {
    throw new Error(`Spec has ${spec.entries.length} entries but the list has ${list.items.length} anime.`);
  }

  const urls: string[] = [];
  let heroSize = { width: 0, height: 0 };
  for (const [i, entry] of spec.entries.entries()) {
    const input = sharp(await readFile(join(spec.folder, entry.file)));
    const meta = await input.metadata();
    const height = Math.round(meta.height! * (1 - (spec.cropBottom ?? 0)));
    const jpeg = await input
      .extract({ left: 0, top: 0, width: meta.width!, height })
      .jpeg({ quality: 86 })
      .toBuffer();
    const name = `${postId}-${String(i + 1).padStart(2, '0')}.jpg`;
    await mkdir(join(env.STORAGE_DIR, 'art'), { recursive: true });
    await writeFile(join(env.STORAGE_DIR, 'art', name), jpeg);
    urls.push(`storage://art/${name}`);
    list.items[i]!.artUrl = urls[i]!;
    list.items[i]!.displayTitle = entry.title;
    if (i === (spec.hero ?? 0)) heroSize = { width: meta.width!, height };
  }

  const copy = buildCuratedListCopy(list, post.headline!);
  const hero = spec.hero ?? 0;
  await db.post.update({
    where: { id: postId },
    data: {
      curatedList: list as unknown as object,
      caption: copy.caption,
      imageUrl: urls[hero]!,
      imageWidth: heroSize.width,
      imageHeight: heroSize.height,
      status: 'GENERATING',
    },
  });
  const pages = listPageCount(list.items.length);
  for (let page = 0; page < pages; page++) {
    await storage.put(posterPageKey(postId, page), await renderer.render(postId, page));
  }
  await db.post.update({
    where: { id: postId },
    data: { posterPath: posterKey(postId), posterPages: pages, status: 'READY', error: null },
  });
  createLogger('list-art').info({ postId, pages }, 'list art applied');
  console.log(`post ${postId} READY: ${pages} images re-rendered`);
} finally {
  await renderer.close();
  await db.$disconnect();
}
