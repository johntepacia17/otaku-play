/**
 * Artwork helper for Claude Code's /make-poster skill (the CLI twin of the agent's image tools).
 *
 *   npx tsx scripts/art.ts lookup <title | malId> [anime|manga]   # AniList: cover + banner URLs, studio, MAL id
 *   npx tsx scripts/art.ts pictures <malId> [anime|manga]         # Jikan: picture URLs MyAnimeList has
 *   npx tsx scripts/art.ts inspect <imageUrl>                     # download, size check, save for viewing
 *
 * `inspect` saves the file under storage/_inspect/ and prints its path; open it with the Read tool to
 * look at it before using the URL in a poster spec.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  AniListClient,
  JikanClient,
  MIN_POSTER_WIDTH,
  describeImage,
  fetchImage,
} from '@otakuplay/core/images';

const [command, arg, kind] = process.argv.slice(2);
const type = kind?.toLowerCase() === 'manga' ? 'manga' : 'anime';

if (command === 'lookup' && arg) {
  const isId = /^\d+$/.test(arg);
  const result = await new AniListClient().lookup({
    search: isId ? undefined : arg,
    malId: isId ? Number(arg) : undefined,
    type: type === 'manga' ? 'MANGA' : 'ANIME',
  });
  console.log(result ? JSON.stringify(result, null, 2) : 'No AniList match found.');
} else if (command === 'pictures' && arg) {
  const urls = (await new JikanClient().pictures(Number(arg), type)).slice(0, 8);
  console.log(urls.length ? urls.join('\n') : 'No pictures found for that id.');
} else if (command === 'inspect' && arg) {
  const image = await fetchImage(arg);
  const usable = image.width >= MIN_POSTER_WIDTH;
  const ext = image.contentType.split('/')[1]?.replace('jpeg', 'jpg') ?? 'img';
  const dir = join('storage', '_inspect');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${createHash('sha1').update(arg).digest('hex').slice(0, 12)}.${ext}`);
  writeFileSync(file, image.data);
  console.log(`${describeImage(image)}`);
  console.log(
    usable
      ? 'USABLE as a poster background.'
      : `TOO SMALL: needs at least ${MIN_POSTER_WIDTH}px wide. Do not use it.`,
  );
  console.log(`saved: ${file}  (open it with the Read tool to check it shows the right anime)`);
} else {
  console.error('Usage: art.ts lookup <title|malId> | pictures <malId> | inspect <imageUrl>');
  process.exit(1);
}
