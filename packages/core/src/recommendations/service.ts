import type { PrismaClient } from '@otakuplay/db';
import { AppError } from '../config/errors';
import type { Logger } from '../config/logger';
import { toDbSafeText } from '../news/html';
import { buildRecommendationCopy, RECOMMENDATION_TAG, validateSummary } from './copy';
import { recommendationSchema, type Recommendation, type RecommendationParams } from './schema';
import { choosePick, toAnimeCard } from './select';
import type { AnimeLookup } from './types';

export interface RecommendationRenderPort {
  render(postId: string): Promise<void>;
}

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Creates the empty draft right away so the dashboard can show progress while the build job runs. */
export async function createRecommendationDraft(
  db: PrismaClient,
  params: RecommendationParams,
): Promise<string> {
  const recommendation: Recommendation = {
    ...params,
    liked: null,
    pick: null,
    votes: null,
    recUrl: null,
    summary: null,
  };
  const post = await db.post.create({
    data: {
      template: 'RECOMMENDATION',
      status: 'GENERATING',
      tag: RECOMMENDATION_TAG,
      imageCredit: 'Cover art: MyAnimeList',
      recommendation: recommendation as unknown as object,
    },
  });
  return post.id;
}

/** MAL ids already recommended for this "liked" anime on other posters (rejected ones don't count). */
export async function postedPicks(
  db: PrismaClient,
  likedMalId: number,
  exceptPostId?: string,
): Promise<Set<number>> {
  const posts = await db.post.findMany({
    where: {
      template: 'RECOMMENDATION',
      status: { not: 'REJECTED' },
      ...(exceptPostId ? { id: { not: exceptPostId } } : {}),
      recommendation: { path: ['likedMalId'], equals: likedMalId },
    },
    select: { recommendation: true },
  });
  const picks = new Set<number>();
  for (const post of posts) {
    const pickMalId = (post.recommendation as { pickMalId?: unknown } | null)?.pickMalId;
    if (typeof pickMalId === 'number') picks.add(pickMalId);
  }
  return picks;
}

/** Loads both anime from MyAnimeList, writes the poster fields and renders the poster. */
export class RecommendationService {
  constructor(
    private readonly deps: {
      db: PrismaClient;
      lookup: AnimeLookup;
      posts: RecommendationRenderPort;
      log: Logger;
      now?: () => Date;
    },
  ) {}

  /**
   * Also used for "Refresh anime data": titles edited by hand and the summary are kept, the caption is
   * rebuilt from fresh scores. A pick chosen by "pick for me" is remembered after the first build.
   */
  async build(postId: string): Promise<void> {
    const { db, lookup, posts, log } = this.deps;
    const post = await db.post.findUniqueOrThrow({ where: { id: postId } });
    if (post.template !== 'RECOMMENDATION') {
      throw new Error(`Post ${postId} is not a recommendation post`);
    }
    const previous = recommendationSchema.parse(post.recommendation);

    await db.post.update({ where: { id: postId }, data: { status: 'GENERATING', error: null } });
    try {
      // Requests run one after another: the Jikan client throttles per call, not across parallel ones.
      const recs = await lookup.recommendations(previous.likedMalId);
      const likedDetails = await lookup.anime(previous.likedMalId);
      if (!likedDetails) {
        throw new AppError(`MyAnimeList has no anime with id ${previous.likedMalId}.`);
      }

      const entry =
        previous.pickMalId === null
          ? choosePick(
              recs,
              await postedPicks(db, previous.likedMalId, postId),
              likedDetails.titleEnglish ?? likedDetails.title,
            )
          : recs.find((rec) => rec.malId === previous.pickMalId);
      const pickMalId = previous.pickMalId ?? entry!.malId;
      const pickDetails = await lookup.anime(pickMalId);
      if (!pickDetails) throw new AppError(`MyAnimeList has no anime with id ${pickMalId}.`);
      if (!pickDetails.coverUrl) {
        throw new AppError(`${pickDetails.title} has no cover art on MyAnimeList.`);
      }

      const liked = toAnimeCard(likedDetails);
      const pick = toAnimeCard(pickDetails);
      // Titles edited by hand win over a fresh lookup.
      if (previous.liked?.malId === liked.malId) liked.displayTitle = previous.liked.displayTitle;
      if (previous.pick?.malId === pick.malId) pick.displayTitle = previous.pick.displayTitle;

      const now = (this.deps.now ?? (() => new Date()))();
      const recommendation: Recommendation = {
        likedMalId: previous.likedMalId,
        pickMalId,
        liked,
        pick,
        votes: entry?.votes ?? previous.votes,
        recUrl: entry?.recUrl ?? previous.recUrl,
        summary: previous.summary,
        fetchedAt: now.toISOString(),
      };
      const copy = buildRecommendationCopy(recommendation);

      // Keep a hero image the user picked; follow the pick's cover otherwise.
      const keepHero = !!post.imageUrl && post.imageUrl !== previous.pick?.coverUrl;

      await db.post.update({
        where: { id: postId },
        data: {
          recommendation: recommendation as unknown as object,
          tag: post.headline ? post.tag : copy.tag,
          headline: post.headline ?? copy.headline,
          highlight: post.headline ? post.highlight : copy.highlight,
          caption: copy.caption,
          hashtags: post.hashtags.length > 0 ? post.hashtags : copy.hashtags,
          imageUrl: keepHero ? post.imageUrl : pick.coverUrl,
          imageWidth: keepHero ? post.imageWidth : null,
          imageHeight: keepHero ? post.imageHeight : null,
        },
      });
      await posts.render(postId);
    } catch (error) {
      log.error({ postId, err: error }, 'recommendation build failed');
      await db.post.update({
        where: { id: postId },
        data: { status: 'FAILED', error: errorMessage(error).slice(0, 1000) },
      });
      throw error; // the queue retries transient source failures
    }
  }
}

/**
 * Stores the summary Claude Code wrote and rebuilds the caption around it. The poster itself does not
 * show the summary, so nothing is re-rendered. Refused once the caption is approved or published.
 */
export async function setRecommendationSummary(
  db: PrismaClient,
  postId: string,
  summary: string,
): Promise<string> {
  const post = await db.post.findUniqueOrThrow({ where: { id: postId } });
  if (post.template !== 'RECOMMENDATION') {
    throw new AppError(`Post ${postId} is not a recommendation post.`);
  }
  if (!['GENERATING', 'READY', 'FAILED'].includes(post.status)) {
    throw new AppError(`Post ${postId} is ${post.status}; its caption can no longer change.`);
  }
  const rec = recommendationSchema.parse(post.recommendation);
  if (!rec.liked || !rec.pick) {
    throw new AppError('The poster has not been built yet; wait until it is READY.');
  }
  // Same safety net as everything scraped from MAL: a WIN1252 dev database rejects "☆" or Japanese text.
  const clean = toDbSafeText(summary).trim();
  const problems = validateSummary(clean);
  if (problems.length > 0) throw new AppError(problems.join(' '));

  const next: Recommendation = { ...rec, summary: clean };
  const { caption } = buildRecommendationCopy(next);
  await db.post.update({
    where: { id: postId },
    data: { recommendation: next as unknown as object, caption },
  });
  return caption;
}
