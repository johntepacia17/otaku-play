import type { PrismaClient } from '@otakuplay/db';
import { PublishError } from '../config/errors';
import { fetchImage } from '../images/image-fetcher';

export interface PostEdits {
  tag: string;
  headline: string;
  highlight: string;
  subtitle: string;
  caption: string;
  hashtags: string[];
  imageUrl: string;
  imageCredit: string;
  focusX: number;
  focusY: number;
  zoom: number;
}

/** Applies human edits from the review screen. The poster must be re-rendered afterwards. */
export async function updatePostFields(db: PrismaClient, postId: string, edits: PostEdits) {
  const highlight = edits.highlight.trim().toUpperCase();
  const headline = edits.headline.trim().replace(/\s+/g, ' ').toUpperCase();
  if (highlight && !headline.includes(highlight)) {
    throw new Error('The highlight must be a phrase that appears in the headline.');
  }
  const known = await db.imageCandidate.findFirst({ where: { postId, url: edits.imageUrl } });
  const size =
    known?.width && known.height
      ? { width: known.width, height: known.height }
      : await measureImage(edits.imageUrl);
  await db.$transaction([
    db.post.update({
      where: { id: postId },
      data: {
        ...edits,
        imageWidth: size?.width ?? null,
        imageHeight: size?.height ?? null,
        headline,
        highlight,
        tag: edits.tag.trim().toUpperCase() || 'NEWS',
        hashtags: edits.hashtags.map((h) => (h.startsWith('#') ? h : `#${h}`)),
        status: 'GENERATING',
        error: null,
      },
    }),
    db.imageCandidate.updateMany({ where: { postId }, data: { selected: false } }),
    db.imageCandidate.updateMany({
      where: { postId, url: edits.imageUrl },
      data: { selected: true },
    }),
  ]);
}

/** Marks a rendered post as approved for publishing. */
export async function approvePost(db: PrismaClient, postId: string): Promise<void> {
  const post = await db.post.findUniqueOrThrow({ where: { id: postId } });
  if (post.status !== 'READY' && post.status !== 'FAILED') {
    throw new PublishError(`Post is ${post.status}; only READY posts can be approved`, true);
  }
  if (!post.posterPath) throw new PublishError('Post has no rendered poster yet', true);
  await db.post.update({ where: { id: postId }, data: { status: 'APPROVED', error: null } });
}

export async function rejectPost(db: PrismaClient, postId: string): Promise<void> {
  await db.post.update({ where: { id: postId }, data: { status: 'REJECTED' } });
}

/** Pixel size of a custom image URL; null when it cannot be fetched (the poster then falls back to centred cover). */
async function measureImage(url: string): Promise<{ width: number; height: number } | null> {
  try {
    const { width, height } = await fetchImage(url);
    return { width, height };
  } catch {
    return null;
  }
}
