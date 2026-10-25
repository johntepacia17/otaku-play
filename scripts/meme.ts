/**
 * Anime meme reposts for Claude Code's /make-poster skill ("meme" mode: one Reddit meme a day).
 *
 *   npx tsx --env-file=.env scripts/meme.ts candidates [N]          # today's top memes, images saved for you to look at
 *   npx tsx --env-file=.env scripts/meme.ts create <redditId> [line.txt]   # download it and make a READY draft
 *   npx tsx --env-file=.env scripts/meme.ts skip <redditId>         # never offer this one again (watermark, spoiler...)
 *   npx tsx --env-file=.env scripts/meme.ts line <postId> <line.txt>       # set OtakuPlay's own hook line
 *   npx tsx --env-file=.env scripts/meme.ts list                    # recent meme posts
 *
 * `candidates` reads Reddit's public RSS feeds (no login) and writes each image to storage/memes/preview/ so it
 * can be inspected for watermarks. `create` needs `npm run db:dev`. Never approves or publishes, and never
 * edits an image: a meme with a watermark is skipped, not cropped.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { getEnv } from '@otakuplay/core/config';
import { fetchImage } from '@otakuplay/core/images';
import {
  RedditMemeSource,
  createMemePost,
  findMemeCandidates,
  memeLabel,
  memeSchema,
  setMemeLine,
  skipMeme,
  type MemeCandidate,
  MAX_MEME_LINE_LENGTH,
} from '@otakuplay/core/memes';
import { LocalDiskStorage } from '@otakuplay/core/storage';
import { getPrisma } from '@otakuplay/db';

const [command, first, second] = process.argv.slice(2);
const env = getEnv();
const memeDir = join(env.STORAGE_DIR, 'memes');
const cacheFile = join(memeDir, 'candidates.json');

function usage(text: string): never {
  console.error(`Usage: ${text}`);
  process.exit(1);
}

const extension = (contentType: string) => (contentType.includes('png') ? 'png' : 'jpg');

try {
  if (command === 'candidates') {
    const count = Math.max(1, Math.min(Number(first ?? 8) || 8, 20));
    const db = getPrisma();
    try {
      const { candidates, errors } = await findMemeCandidates({
        db,
        source: new RedditMemeSource(),
      });
      for (const error of errors) console.error(`warning: ${error}`);
      if (candidates.length === 0) {
        console.log('No new image memes right now.');
        process.exitCode = errors.length > 0 ? 1 : 0;
      } else {
        await mkdir(join(memeDir, 'preview'), { recursive: true });
        const shown: MemeCandidate[] = [];
        for (const candidate of candidates) {
          if (shown.length >= count) break;
          try {
            const image = await fetchImage(candidate.imageUrl);
            const file = join(
              memeDir,
              'preview',
              `${candidate.redditId}.${extension(image.contentType)}`,
            );
            await writeFile(file, image.data);
            shown.push(candidate);
            console.log(
              `${candidate.redditId}  r/${candidate.subreddit} #${candidate.rank}  u/${candidate.author}  ${image.width}x${image.height}`,
            );
            console.log(`  title: ${candidate.title}`);
            console.log(`  image: ${file}`);
          } catch (error) {
            console.error(
              `skipping ${candidate.redditId}: ${error instanceof Error ? error.message : String(error)}`,
            );
          }
        }
        await writeFile(cacheFile, JSON.stringify(shown, null, 2));
        console.log(
          `\n${shown.length} candidates. Read each image file and check it for watermarks.`,
        );
      }
    } finally {
      await db.$disconnect();
    }
  } else if (command === 'create') {
    const redditId = first ?? usage('meme.ts create <redditId> [line.txt]');
    const cached = JSON.parse(
      await readFile(cacheFile, 'utf8').catch(() => '[]'),
    ) as MemeCandidate[];
    const candidate = cached.find((c) => c.redditId === redditId);
    if (!candidate) {
      console.error(`${redditId} is not in the last "candidates" list; run candidates again.`);
      process.exit(1);
    }
    const line = second ? (await readFile(second, 'utf8')).trim() : undefined;
    const db = getPrisma();
    try {
      const postId = await createMemePost(
        { db, storage: new LocalDiskStorage(env.STORAGE_DIR) },
        candidate,
        line,
      );
      console.log(`meme draft ${postId} is READY`);
      console.log(`review at http://localhost:3000/posts/${postId}`);
    } catch (error) {
      console.error(`create failed: ${error instanceof Error ? error.message : String(error)}`);
      process.exitCode = 1;
    } finally {
      await db.$disconnect();
    }
  } else if (command === 'skip') {
    const redditId = first ?? usage('meme.ts skip <redditId>');
    const db = getPrisma();
    await skipMeme(db, redditId);
    console.log(`skipped ${redditId}; it will not be offered again`);
    await db.$disconnect();
  } else if (command === 'line') {
    const postId = first ?? usage('meme.ts line <postId> <line.txt>');
    const file = second ?? usage('meme.ts line <postId> <line.txt>');
    const db = getPrisma();
    try {
      const caption = await setMemeLine(db, postId, await readFile(file, 'utf8'));
      console.log(`line saved for ${postId}\n\n${caption}`);
      console.log(`Limit: one line, ${MAX_MEME_LINE_LENGTH} characters, no hashtags or links.`);
    } catch (error) {
      console.error(`line rejected: ${error instanceof Error ? error.message : String(error)}`);
      process.exitCode = 1;
    } finally {
      await db.$disconnect();
    }
  } else if (command === 'list') {
    const db = getPrisma();
    const posts = await db.post.findMany({
      where: { template: 'MEME' },
      orderBy: { createdAt: 'desc' },
      take: 15,
    });
    for (const post of posts) {
      const parsed = memeSchema.safeParse(post.meme);
      console.log(
        `${post.id}  [${post.status}]  ${memeLabel(post.meme) ?? '?'}  ${parsed.success ? parsed.data.title : ''}`,
      );
    }
    if (posts.length === 0) console.log('No meme posts yet.');
    await db.$disconnect();
  } else {
    usage('meme.ts <candidates|create|skip|line|list> ...');
  }
} catch (error) {
  console.error(`meme failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
