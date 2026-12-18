import type { PrismaClient } from '@otakuplay/db';
import type { PosterAgent } from '../agent/poster-agent';
import type { PosterSpec } from '../agent/schemas';
import { AgentError, PublishError } from '../config/errors';
import { UPCOMING_PAGE_SIZE, curatedListSchema, listPageCount } from '../curated-lists/schema';
import { upcomingSchema } from '../upcoming/schema';
import type { Logger } from '../config/logger';
import type { NewsService } from '../news/news.service';
import {
  buildFacebookMessage,
  type FacebookClient,
  type PublishedPhoto,
} from '../publish/facebook.client';
import type { Storage } from '../storage/storage';
import { getSettings } from '../settings';
import { FACEBOOK_MIN_LEAD_MS } from './schedule';

export interface PosterRenderPort {
  /** `pageIndex` 0 is the poster (or a list's cover); later pages exist only for CURATED_LIST posts. */
  render(postId: string, pageIndex?: number): Promise<Buffer>;
}

export const posterKey = (postId: string) => `posters/${postId}.png`;

/** Page 0 keeps the single-poster key, so thumbnails, Canva and older code keep working. */
export const posterPageKey = (postId: string, pageIndex: number) =>
  pageIndex === 0 ? posterKey(postId) : `posters/${postId}-p${pageIndex}.png`;

export const QUEUED_FOR_CLAUDE_CODE =
  'Queued: waiting for Claude Code. Run /make-poster auto to generate this poster.';
export const REGENERATE_NEEDS_API_KEY =
  'Regenerate with AI needs an ANTHROPIC_API_KEY. Edit this draft here, or ask Claude Code to remake it with /make-poster.';

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Orchestrates the post lifecycle: generate -> render -> review -> publish. */
export class PostService {
  constructor(
    private readonly deps: {
      db: PrismaClient;
      news: NewsService;
      /** Absent when no ANTHROPIC_API_KEY is configured; posters then come from `/make-poster`. */
      agent?: PosterAgent;
      renderer: PosterRenderPort;
      storage: Storage;
      facebook: FacebookClient;
      log: Logger;
    },
  ) {}

  /** Creates the Post row up front so the dashboard can show progress. */
  async createDraft(newsItemId: string): Promise<string> {
    const { db } = this.deps;
    const post = await db.post.create({ data: { newsItemId, status: 'GENERATING' } });
    await db.newsItem.update({ where: { id: newsItemId }, data: { status: 'QUEUED' } });
    return post.id;
  }

  /** Runs the agent for a draft, then renders the poster. Marks the post READY or FAILED. */
  async generate(postId: string): Promise<void> {
    const { db, news, agent, log } = this.deps;
    const post = await db.post.findUniqueOrThrow({ where: { id: postId } });
    // Rankings and recommendations have no news story to research; they are rebuilt by their own services.
    if (post.template === 'RANKING') {
      throw new AgentError('This post is a season ranking. Use "Refresh scores" instead.');
    }
    if (post.template === 'UPCOMING') {
      throw new AgentError('This post is an upcoming-season list. Use "Refresh dates" instead.');
    }
    if (post.template === 'ANNIVERSARY') {
      throw new AgentError('This post is an anime anniversary. Use "Refresh anime data" instead.');
    }
    if (post.template === 'MEME') {
      throw new AgentError('This post is a reposted meme. Edit its caption here, or reject it.');
    }
    if (post.template === 'CURATED_LIST') {
      throw new AgentError('This post is an anime list. Use "Refresh anime data" instead.');
    }
    if (post.template === 'RECOMMENDATION') {
      throw new AgentError(
        'This post is an anime recommendation. Use "Refresh anime data" instead.',
      );
    }
    if (!post.newsItemId) throw new AgentError('This post has no news story to generate from.');
    const { newsItemId } = post;

    if (!agent) {
      // No ANTHROPIC_API_KEY. A finished draft (e.g. "Regenerate with AI") goes back to review untouched;
      // an empty draft stays queued for Claude Code's `/make-poster auto` to fill in.
      const finished = !!post.posterPath && !!post.headline;
      await db.post.update({
        where: { id: postId },
        data: finished
          ? { status: 'READY', error: REGENERATE_NEEDS_API_KEY }
          : { status: 'GENERATING', error: QUEUED_FOR_CLAUDE_CODE },
      });
      log.info({ postId, finished }, 'no agent configured; leaving the draft for Claude Code');
      return;
    }
    await db.post.update({ where: { id: postId }, data: { status: 'GENERATING', error: null } });

    try {
      const item = await news.ensureArticle(newsItemId);
      const related = Array.isArray(item.relatedAnime)
        ? (item.relatedAnime as unknown as Parameters<PosterAgent['run']>[0]['related'])
        : [];

      const result = await agent.run({
        title: item.title,
        link: item.link,
        publishedAt: item.publishedAt,
        summary: item.summary,
        bodyText: item.bodyText,
        related,
      });

      await db.$transaction([
        db.post.update({
          where: { id: postId },
          data: postFieldsFromSpec(
            result.spec,
            result.candidates.find((c) => c.url === result.spec.imageUrl),
          ),
        }),
        db.imageCandidate.deleteMany({ where: { postId } }),
        db.imageCandidate.createMany({
          data: result.candidates.map((c) => ({
            postId,
            url: c.url,
            source: c.source,
            width: c.width,
            height: c.height,
            selected: c.url === result.spec.imageUrl,
          })),
        }),
        db.agentRun.create({
          data: {
            postId,
            model: result.model,
            inputTokens: result.inputTokens,
            outputTokens: result.outputTokens,
            durationMs: result.durationMs,
            transcript: result.transcript as unknown as object,
          },
        }),
        db.newsItem.update({ where: { id: item.id }, data: { status: 'DRAFTED' } }),
      ]);

      await this.render(postId);
    } catch (error) {
      log.error({ postId, err: error }, 'poster generation failed');
      await db.post.update({
        where: { id: postId },
        data: { status: 'FAILED', error: errorMessage(error).slice(0, 1000) },
      });
      await db.agentRun.create({
        data: { postId, model: 'n/a', error: errorMessage(error).slice(0, 1000) },
      });
      // Let the queue retry only agent/scrape problems, not validation of the result.
      if (!(error instanceof AgentError)) throw error;
    }
  }

  /** Renders the current post fields to PNG, stores it and marks the post READY. */
  async render(postId: string): Promise<void> {
    const { db, renderer, storage } = this.deps;
    const post = await db.post.findUniqueOrThrow({
      where: { id: postId },
      select: {
        template: true,
        curatedList: true,
        upcoming: true,
        posterPath: true,
        posterPages: true,
      },
    });
    if (post.template === 'MEME') {
      // A meme is posted as downloaded; there is nothing to screenshot, so an edit only needs to go back to review.
      if (!post.posterPath) {
        await db.post.update({
          where: { id: postId },
          data: { status: 'FAILED', error: 'The meme image is missing; reject this draft.' },
        });
        return;
      }
      await db.post.update({ where: { id: postId }, data: { status: 'READY', error: null } });
      return;
    }
    // A list is a set: the cover plus one full page per anime, and an upcoming-season post is laid out
    // the same way. Everything else is a single poster.
    const pages =
      post.template === 'CURATED_LIST'
        ? listPageCount(curatedListSchema.parse(post.curatedList).items.length)
        : post.template === 'UPCOMING'
          ? listPageCount(upcomingSchema.parse(post.upcoming).items.length, UPCOMING_PAGE_SIZE)
          : Math.max(1, post.posterPages);
    // A news poster may carry extra "preview" pages made by scripts/previews.ts (stored images, not
    // rendered from the web page): an edit only re-renders page 0 and keeps the previews.
    const renderCount = post.template === 'CURATED_LIST' || post.template === 'UPCOMING' ? pages : 1;
    try {
      for (let pageIndex = 0; pageIndex < renderCount; pageIndex++) {
        await storage.put(
          posterPageKey(postId, pageIndex),
          await renderer.render(postId, pageIndex),
        );
      }
    } catch (error) {
      // Show the reason instead of leaving the post on GENERATING. The old PNG no longer matches the
      // edits, so drop it: a post without a poster cannot be approved.
      await db.post.update({
        where: { id: postId },
        data: { status: 'FAILED', posterPath: null, error: errorMessage(error).slice(0, 1000) },
      });
      throw error;
    }
    await db.post.update({
      where: { id: postId },
      data: { posterPath: posterKey(postId), posterPages: pages, status: 'READY', error: null },
    });
  }

  /**
   * Marks scheduled posts whose time has come as PUBLISHED. Facebook publishes them by itself; this only
   * keeps the dashboard (status, daily cap) in step.
   */
  async settleScheduled(now: Date = new Date()): Promise<number> {
    const { db, log } = this.deps;
    const due = await db.post.findMany({
      where: { status: 'SCHEDULED', scheduledFor: { lte: now } },
      select: { id: true, scheduledFor: true },
    });
    for (const post of due) {
      await db.post.update({
        where: { id: post.id },
        data: { status: 'PUBLISHED', publishedAt: post.scheduledFor },
      });
    }
    if (due.length > 0) log.info({ count: due.length }, 'scheduled posts went live');
    return due.length;
  }

  /** Posts an APPROVED post to Facebook. Safe against double-posting via status and fbPostId checks. */
  async publish(postId: string): Promise<void> {
    const { db, storage, facebook, log } = this.deps;
    const post = await db.post.findUniqueOrThrow({ where: { id: postId } });

    if (post.fbPostId || post.status === 'PUBLISHED') {
      log.warn({ postId }, 'post already published; skipping');
      return;
    }
    if (post.status !== 'APPROVED') {
      throw new PublishError(`Post is ${post.status}; only APPROVED posts can be published`, true);
    }
    if (!post.posterPath || !post.caption)
      throw new PublishError('Post is missing its poster or caption', true);

    // A dry run uploads unpublished photos and never schedules, so the schedule only matters for real posts.
    const scheduledAt = post.scheduledFor ?? undefined;
    if (scheduledAt && scheduledAt.getTime() - Date.now() < FACEBOOK_MIN_LEAD_MS) {
      const message =
        'The scheduled time is too close or has passed. Pick a new time and approve again.';
      await db.post.update({
        where: { id: postId },
        data: { status: 'READY', scheduledFor: null, error: message },
      });
      throw new PublishError(message, true);
    }

    const { dailyPostCap } = await getSettings(db);
    // The cap counts the 24 hours up to the moment the post goes live: now, or the scheduled time.
    const goesLive = scheduledAt ?? new Date();
    const since = new Date(goesLive.getTime() - 24 * 60 * 60 * 1000);
    const inWindow = { gte: since, lte: goesLive };
    const livePosts = await db.post.count({
      where: {
        OR: [
          { status: 'PUBLISHED', publishedAt: inWindow },
          { status: 'SCHEDULED', scheduledFor: inWindow },
        ],
      },
    });
    if (livePosts >= dailyPostCap) {
      // Put the post back in review with a visible reason; otherwise it would sit APPROVED with its
      // buttons disabled and no explanation.
      const message = `Daily post cap reached (${dailyPostCap} posts in 24h). Raise it on the Settings page or try again later, then approve again.`;
      await db.post.update({
        where: { id: postId },
        data: { status: 'READY', scheduledFor: null, error: message },
      });
      throw new PublishError(message, true);
    }

    await db.post.update({ where: { id: postId }, data: { status: 'PUBLISHING', error: null } });
    try {
      const message = buildFacebookMessage({ caption: post.caption, hashtags: post.hashtags });
      const result =
        post.posterPages > 1
          ? await publishPageSet(
              { storage, facebook },
              post.id,
              post.posterPages,
              message,
              scheduledAt,
            )
          : await facebook.publishPhoto(await storage.get(post.posterPath), message, {
              scheduledAt,
            });
      await db.post.update({
        where: { id: postId },
        data: result.scheduled
          ? {
              // Facebook holds it and goes live at `scheduledFor`; settleScheduled() marks it PUBLISHED later.
              status: 'SCHEDULED',
              fbPostId: result.postId ?? result.photoId,
              publishedAt: null,
              error: null,
            }
          : {
              status: result.published ? 'PUBLISHED' : 'READY',
              fbPostId: result.postId ?? result.photoId,
              publishedAt: result.published ? new Date() : null,
              scheduledFor: null,
              error: result.published
                ? null
                : `Dry run: uploaded to Facebook as unpublished photos${
                    scheduledAt ? ` (not scheduled for ${scheduledAt.toISOString()})` : ''
                  }.`,
            },
      });
      log.info(
        {
          postId,
          photoId: result.photoId,
          published: result.published,
          scheduled: !!result.scheduled,
        },
        'facebook publish done',
      );
    } catch (error) {
      await db.post.update({
        where: { id: postId },
        data: { status: 'FAILED', error: errorMessage(error).slice(0, 1000) },
      });
      throw error;
    }
  }
}

/** Uploads every page of a poster set as one multi-photo post; shaped like a single-photo result. */
async function publishPageSet(
  deps: { storage: Storage; facebook: FacebookClient },
  postId: string,
  pages: number,
  message: string,
  scheduledAt?: Date,
): Promise<PublishedPhoto> {
  const images: Buffer[] = [];
  for (let pageIndex = 0; pageIndex < pages; pageIndex++) {
    images.push(await deps.storage.get(posterPageKey(postId, pageIndex)));
  }
  const result = await deps.facebook.publishPhotos(images, message, { scheduledAt });
  return {
    photoId: result.photoIds[0]!,
    postId: result.postId,
    published: result.published,
    scheduled: result.scheduled,
  };
}

function postFieldsFromSpec(spec: PosterSpec, image?: { width: number; height: number }) {
  return {
    tag: spec.tag,
    headline: spec.headline,
    highlight: spec.highlight,
    subtitle: spec.subtitle,
    caption: spec.caption,
    hashtags: spec.hashtags,
    imageUrl: spec.imageUrl,
    imageCredit: spec.imageCredit,
    imageWidth: image?.width ?? null,
    imageHeight: image?.height ?? null,
    focusX: spec.focus.x,
    focusY: spec.focus.y,
    zoom: spec.focus.zoom,
  };
}
