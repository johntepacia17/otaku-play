import type { PrismaClient } from '@otakuplay/db';
import { PublishError } from '../config/errors';
import type { FacebookClient } from '../publish/facebook.client';
import { fetchImage } from '../images/image-fetcher';
import { toDbSafeText } from '../news/html';
import { RANKING_TAG } from '../rankings/copy';
import { ANNIVERSARY_TAG } from '../anniversaries/copy';
import { anniversarySchema } from '../anniversaries/schema';
import { CURATED_LIST_TAG } from '../curated-lists/copy';
import { curatedListSchema } from '../curated-lists/schema';
import { rankingSchema } from '../rankings/schema';
import { RECOMMENDATION_TAG } from '../recommendations/copy';
import { recommendationSchema } from '../recommendations/schema';
import { MEME_TAG } from '../memes/copy';
import { UPCOMING_TAG } from '../upcoming/copy';
import { upcomingSchema } from '../upcoming/schema';

/** What a post's tag falls back to when the editor leaves it blank. */
const DEFAULT_TAG = {
  NEWS: 'NEWS',
  RANKING: RANKING_TAG,
  RECOMMENDATION: RECOMMENDATION_TAG,
  ANNIVERSARY: ANNIVERSARY_TAG,
  CURATED_LIST: CURATED_LIST_TAG,
  UPCOMING: UPCOMING_TAG,
  MEME: MEME_TAG,
} as const;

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
  /** Season rankings only: edited display titles by MAL id. Blank values keep the current title. */
  rankingTitles?: Record<number, string>;
  /** Recommendation posters only: edited display titles. Blank values keep the current title. */
  recommendationTitles?: { liked?: string; pick?: string };
  /** Anniversary posters only: the edited display title. Blank keeps the current title. */
  anniversaryTitle?: string;
  /** Curated list posters only: edited display titles by MAL id. Blank values keep the current title. */
  listTitles?: Record<number, string>;
  /** Upcoming-season posters only: edited display titles by MAL id. Blank values keep the current title. */
  upcomingTitles?: Record<number, string>;
}

/** Applies human edits from the review screen. The poster must be re-rendered afterwards. */
export async function updatePostFields(db: PrismaClient, postId: string, input: PostEdits) {
  const {
    rankingTitles,
    recommendationTitles,
    anniversaryTitle,
    listTitles,
    upcomingTitles,
    ...rawEdits
  } = input;
  // A WIN1252 dev database rejects emoji and symbols typed into the editor (see `toDbSafeText`).
  const edits = {
    ...rawEdits,
    tag: toDbSafeText(rawEdits.tag),
    headline: toDbSafeText(rawEdits.headline),
    highlight: toDbSafeText(rawEdits.highlight),
    subtitle: toDbSafeText(rawEdits.subtitle),
    caption: toDbSafeText(rawEdits.caption).trim(),
    imageCredit: toDbSafeText(rawEdits.imageCredit),
    hashtags: rawEdits.hashtags.map(toDbSafeText),
  };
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

  const post = await db.post.findUniqueOrThrow({ where: { id: postId } });

  let ranking: object | undefined;
  if (rankingTitles && post.template === 'RANKING') {
    const current = rankingSchema.parse(post.ranking);
    ranking = {
      ...current,
      items: current.items.map((item) => ({
        ...item,
        displayTitle: rankingTitles[item.malId]?.trim() || item.displayTitle,
      })),
    };
  }

  let recommendation: object | undefined;
  if (recommendationTitles && post.template === 'RECOMMENDATION') {
    const current = recommendationSchema.parse(post.recommendation);
    const liked = recommendationTitles.liked?.trim();
    const pick = recommendationTitles.pick?.trim();
    recommendation = {
      ...current,
      liked: current.liked && liked ? { ...current.liked, displayTitle: liked } : current.liked,
      pick: current.pick && pick ? { ...current.pick, displayTitle: pick } : current.pick,
    };
  }

  let anniversary: object | undefined;
  if (anniversaryTitle?.trim() && post.template === 'ANNIVERSARY') {
    const current = anniversarySchema.parse(post.anniversary);
    anniversary = {
      ...current,
      anime: current.anime ? { ...current.anime, displayTitle: anniversaryTitle.trim() } : null,
    };
  }

  let curatedList: object | undefined;
  if (listTitles && post.template === 'CURATED_LIST') {
    const current = curatedListSchema.parse(post.curatedList);
    curatedList = {
      ...current,
      items: current.items.map((item) => ({
        ...item,
        displayTitle: listTitles[item.malId]?.trim() || item.displayTitle,
      })),
    };
  }

  let upcoming: object | undefined;
  if (upcomingTitles && post.template === 'UPCOMING') {
    const current = upcomingSchema.parse(post.upcoming);
    upcoming = {
      ...current,
      items: current.items.map((item) => ({
        ...item,
        displayTitle: upcomingTitles[item.malId]?.trim() || item.displayTitle,
      })),
    };
  }

  await db.$transaction([
    db.post.update({
      where: { id: postId },
      data: {
        ...edits,
        ...(ranking ? { ranking } : {}),
        ...(recommendation ? { recommendation } : {}),
        ...(anniversary ? { anniversary } : {}),
        ...(curatedList ? { curatedList } : {}),
        ...(upcoming ? { upcoming } : {}),
        imageWidth: size?.width ?? null,
        imageHeight: size?.height ?? null,
        headline,
        highlight,
        tag: edits.tag.trim().toUpperCase() || DEFAULT_TAG[post.template],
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

/** Marks a rendered post as approved for publishing, now or (with `scheduledFor`) at a set time. */
export async function approvePost(
  db: PrismaClient,
  postId: string,
  options: { scheduledFor?: Date | null } = {},
): Promise<void> {
  const post = await db.post.findUniqueOrThrow({ where: { id: postId } });
  if (post.status !== 'READY' && post.status !== 'FAILED') {
    throw new PublishError(`Post is ${post.status}; only READY posts can be approved`, true);
  }
  if (!post.posterPath) throw new PublishError('Post has no rendered poster yet', true);
  await db.post.update({
    where: { id: postId },
    data: { status: 'APPROVED', error: null, scheduledFor: options.scheduledFor ?? null },
  });
}

/**
 * Takes a scheduled post back from Facebook (deleting the held post there) and returns it to review,
 * so it can be edited and scheduled again.
 */
export async function cancelSchedule(
  db: PrismaClient,
  facebook: Pick<FacebookClient, 'deletePost'>,
  postId: string,
): Promise<void> {
  const post = await db.post.findUniqueOrThrow({ where: { id: postId } });
  if (post.status !== 'SCHEDULED') {
    throw new PublishError(`Post is ${post.status}; only SCHEDULED posts can be unscheduled`, true);
  }
  if (post.fbPostId) await facebook.deletePost(post.fbPostId);
  await db.post.update({
    where: { id: postId },
    data: { status: 'READY', fbPostId: null, scheduledFor: null, error: null },
  });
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
