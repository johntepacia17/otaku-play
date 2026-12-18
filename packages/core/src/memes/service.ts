import type { PrismaClient } from '@otakuplay/db';
import { AppError } from '../config/errors';
import { fetchImage } from '../images/image-fetcher';
import { toDbSafeText } from '../news/html';
import { posterKey } from '../posts/post.service';
import type { Storage } from '../storage/storage';
import { MEME_HASHTAGS, MEME_TAG, buildMemeCaption, validateMemeLine } from './copy';
import { MEME_SUBREDDITS, redditPermalink, type MemeSource } from './reddit';
import { memeSchema, sceneMemeSchema, type Meme, type MemeCandidate } from './schema';
import { buildSceneCaption } from './scene';

const SKIPPED_KEY = 'memes.skipped';
const MAX_SKIPPED = 500;
/** Narrower memes look blurry on a phone feed. */
export const MIN_MEME_WIDTH = 500;
export const DEFAULT_MAX_AGE_HOURS = 48;

async function skippedIds(db: PrismaClient): Promise<string[]> {
  const row = await db.setting.findUnique({ where: { key: SKIPPED_KEY } });
  return Array.isArray(row?.value) ? (row.value as string[]) : [];
}

/** Remembers a meme Claude Code rejected (watermark, spoiler, not anime...) so it is never offered again. */
export async function skipMeme(db: PrismaClient, redditId: string): Promise<void> {
  const ids = [...new Set([...(await skippedIds(db)), redditId])].slice(-MAX_SKIPPED);
  await db.setting.upsert({
    where: { key: SKIPPED_KEY },
    create: { key: SKIPPED_KEY, value: ids },
    update: { value: ids },
  });
}

/** The same meme is often cross-posted to several subreddits under the same title by the same user. */
const crossPostKey = (c: Pick<MemeCandidate, 'author' | 'title'>) =>
  `${c.author.toLowerCase()}|${c.title.trim().toLowerCase()}`;

/** Reddit ids that already have a meme post, whatever its status, so a rejected draft is not made again. */
export async function usedMemeIds(db: PrismaClient): Promise<Set<string>> {
  return (await usedMemes(db)).ids;
}

async function usedMemes(db: PrismaClient) {
  const posts = await db.post.findMany({ where: { template: 'MEME' }, select: { meme: true } });
  const ids = new Set<string>();
  const keys = new Set<string>();
  for (const post of posts) {
    const parsed = memeSchema.safeParse(post.meme);
    if (!parsed.success) continue;
    ids.add(parsed.data.redditId);
    keys.add(crossPostKey(parsed.data));
  }
  return { ids, keys };
}

/**
 * Today's top image memes of the anime subreddits that have not been used or skipped, newest 48 hours only,
 * interleaved by rank so the first entries come from different subreddits. A subreddit that fails to load
 * is reported in `errors` and does not stop the others.
 */
export async function findMemeCandidates(deps: {
  db: PrismaClient;
  source: MemeSource;
  now?: Date;
  maxAgeHours?: number;
  subreddits?: readonly string[];
}): Promise<{ candidates: MemeCandidate[]; errors: string[] }> {
  const now = deps.now ?? new Date();
  const oldest = now.getTime() - (deps.maxAgeHours ?? DEFAULT_MAX_AGE_HOURS) * 3_600_000;
  const used = await usedMemes(deps.db);
  const excluded = new Set([...(await skippedIds(deps.db)), ...used.ids]);
  const seen = new Set(used.keys);

  const lists: MemeCandidate[][] = [];
  const errors: string[] = [];
  for (const subreddit of deps.subreddits ?? MEME_SUBREDDITS) {
    try {
      const fresh = (await deps.source.topOfDay(subreddit)).filter(
        (c) => !excluded.has(c.redditId) && new Date(c.postedAt).getTime() >= oldest,
      );
      lists.push(fresh);
    } catch (error) {
      errors.push(`r/${subreddit}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  const ordered: MemeCandidate[] = [];
  for (let i = 0; lists.some((list) => i < list.length); i++) {
    for (const list of lists) {
      const next = list[i];
      if (!next || seen.has(crossPostKey(next))) continue;
      seen.add(crossPostKey(next));
      ordered.push(next);
    }
  }
  return { candidates: ordered, errors };
}

/** Downloads the image and makes a READY post of it: no poster is rendered, the meme is posted as it is. */
export async function createMemePost(
  deps: { db: PrismaClient; storage: Storage },
  candidate: MemeCandidate,
  line?: string,
): Promise<string> {
  const { db, storage } = deps;
  if ((await usedMemeIds(db)).has(candidate.redditId)) {
    throw new AppError(`Meme ${candidate.redditId} already has a post.`);
  }
  const cleanLine = line ? toDbSafeText(line).trim() : null;
  if (cleanLine) {
    const problems = validateMemeLine(cleanLine);
    if (problems.length > 0) throw new AppError(problems.join(' '));
  }

  const image = await fetchImage(candidate.imageUrl);
  if (image.width < MIN_MEME_WIDTH) {
    throw new AppError(`Meme image is only ${image.width}px wide; at least ${MIN_MEME_WIDTH}px.`);
  }
  const meme: Meme = {
    ...candidate,
    title: toDbSafeText(candidate.title),
    // A candidate cached by an older run may still carry the title slug.
    permalink: redditPermalink(candidate.subreddit, candidate.redditId),
    width: image.width,
    height: image.height,
    line: cleanLine,
  };

  const post = await db.post.create({
    data: {
      template: 'MEME',
      status: 'GENERATING',
      tag: MEME_TAG,
      headline: toDbSafeText(candidate.title).slice(0, 120).toUpperCase() || 'ANIME MEME',
      caption: buildMemeCaption(meme),
      hashtags: MEME_HASHTAGS,
      imageUrl: candidate.imageUrl,
      imageWidth: image.width,
      imageHeight: image.height,
      imageCredit: `u/${candidate.author} (Reddit)`,
      meme: meme as unknown as object,
    },
  });
  await storage.put(posterKey(post.id), image.data);
  await db.$transaction([
    db.imageCandidate.create({
      data: {
        postId: post.id,
        url: candidate.imageUrl,
        source: 'WEB',
        width: image.width,
        height: image.height,
        selected: true,
      },
    }),
    db.post.update({
      where: { id: post.id },
      data: { posterPath: posterKey(post.id), status: 'READY' },
    }),
  ]);
  return post.id;
}

/** Stores OtakuPlay's own hook line and rebuilds the caption. Refused once approved or published. */
export async function setMemeLine(db: PrismaClient, postId: string, line: string): Promise<string> {
  const post = await db.post.findUniqueOrThrow({ where: { id: postId } });
  if (post.template !== 'MEME') throw new AppError(`Post ${postId} is not a meme post.`);
  if (!['GENERATING', 'READY', 'FAILED'].includes(post.status)) {
    throw new AppError(`Post ${postId} is ${post.status}; its caption can no longer change.`);
  }
  const clean = toDbSafeText(line).trim();
  const problems = validateMemeLine(clean);
  if (problems.length > 0) throw new AppError(problems.join(' '));

  const scene = sceneMemeSchema.safeParse(post.meme);
  if (scene.success) {
    const caption = buildSceneCaption(clean, scene.data.animeTitle);
    await db.post.update({
      where: { id: postId },
      data: { meme: { ...scene.data, line: clean } as unknown as object, caption },
    });
    return caption;
  }
  const next: Meme = { ...memeSchema.parse(post.meme), line: clean };
  const caption = buildMemeCaption(next);
  await db.post.update({
    where: { id: postId },
    data: { meme: next as unknown as object, caption },
  });
  return caption;
}
