import type { PostStatus, PrismaClient } from '@otakuplay/db';
import { AppError } from '../config/errors';
import type { Storage } from '../storage/storage';
import { posterPageKey } from './post.service';

/** Statuses a post can be deleted in. APPROVED, PUBLISHING and SCHEDULED are excluded: a publish is under way or Facebook holds the post. */
export const DELETABLE_STATUSES: readonly PostStatus[] = [
  'GENERATING',
  'READY',
  'FAILED',
  'REJECTED',
  'PUBLISHED',
];
/** What "Delete all" removes: rejected and published posts, plus ones stuck generating. Drafts under review (ready, failed) are left alone. */
export const FINISHED_STATUSES = ['REJECTED', 'PUBLISHED', 'GENERATING'] as const;

export const isDeletable = (status: PostStatus) => DELETABLE_STATUSES.includes(status);

export function countFinishedPosts(db: PrismaClient): Promise<number> {
  return db.post.count({ where: { status: { in: [...FINISHED_STATUSES] } } });
}

/**
 * Deletes a post for good: its poster files, the row, and (by cascade) its transcripts and image
 * candidates. A published post stays live on Facebook; only the local copy goes. The news story it came
 * from is moved to SKIPPED when nothing else uses it, so it does not sit as QUEUED/DRAFTED with no post.
 */
export async function deletePost(
  db: PrismaClient,
  storage: Pick<Storage, 'delete'>,
  postId: string,
): Promise<void> {
  const post = await db.post.findUnique({
    where: { id: postId },
    select: { id: true, status: true, posterPages: true, newsItemId: true },
  });
  if (!post) return;
  if (!isDeletable(post.status)) {
    throw new AppError(`Post is ${post.status}; wait until it finishes, or unschedule it first.`);
  }
  for (let pageIndex = 0; pageIndex < Math.max(1, post.posterPages); pageIndex++) {
    await storage.delete(posterPageKey(post.id, pageIndex));
  }
  await db.post.delete({ where: { id: post.id } });
  if (post.newsItemId) {
    const remaining = await db.post.count({ where: { newsItemId: post.newsItemId } });
    if (remaining === 0) {
      await db.newsItem.updateMany({
        where: { id: post.newsItemId, status: { in: ['QUEUED', 'DRAFTED'] } },
        data: { status: 'SKIPPED' },
      });
    }
  }
}

/** Deletes every post in FINISHED_STATUSES; see deletePost. */
export async function deleteFinishedPosts(
  db: PrismaClient,
  storage: Pick<Storage, 'delete'>,
): Promise<number> {
  const posts = await db.post.findMany({
    where: { status: { in: [...FINISHED_STATUSES] } },
    select: { id: true },
  });
  for (const { id } of posts) await deletePost(db, storage, id);
  return posts.length;
}

/** Published posts whose poster files and working data have not been cleared yet. */
const reclaimable = { status: 'PUBLISHED', posterPath: { not: null } } as const;

export function countReclaimablePosts(db: PrismaClient): Promise<number> {
  return db.post.count({ where: reclaimable });
}

/**
 * Frees disk and database space taken by posts that are already live on Facebook: deletes their poster
 * PNGs, agent transcripts and image candidates. The Post row itself stays (headline, caption, template
 * data, fbPostId, publishedAt) because the daily cap, "already posted" checks for recommendations and
 * anniversaries, and weekly ranking comparisons read it. Published posts can no longer be edited or
 * re-rendered, so nothing here is needed again.
 */
export async function clearPublishedPosts(
  db: PrismaClient,
  storage: Pick<Storage, 'delete'>,
): Promise<{ posts: number; files: number }> {
  const posts = await db.post.findMany({
    where: reclaimable,
    select: { id: true, posterPages: true },
  });
  let files = 0;
  for (const post of posts) {
    for (let pageIndex = 0; pageIndex < Math.max(1, post.posterPages); pageIndex++) {
      await storage.delete(posterPageKey(post.id, pageIndex));
      files++;
    }
    // Files first: if this fails the row still points at the poster and the next run retries.
    await db.$transaction([
      db.agentRun.deleteMany({ where: { postId: post.id } }),
      db.imageCandidate.deleteMany({ where: { postId: post.id } }),
      db.post.update({ where: { id: post.id }, data: { posterPath: null } }),
    ]);
  }
  return { posts: posts.length, files };
}
