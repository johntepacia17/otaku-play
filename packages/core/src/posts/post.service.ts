import type { PrismaClient } from '@otakuplay/db';
import type { PosterAgent } from '../agent/poster-agent';
import type { PosterSpec } from '../agent/schemas';
import { AgentError, PublishError } from '../config/errors';
import type { Logger } from '../config/logger';
import type { NewsService } from '../news/news.service';
import { buildFacebookMessage, type FacebookClient } from '../publish/facebook.client';
import type { Storage } from '../storage/storage';
import { getSettings } from '../settings';

export interface PosterRenderPort {
  render(postId: string): Promise<Buffer>;
}

export const posterKey = (postId: string) => `posters/${postId}.png`;

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Orchestrates the post lifecycle: generate -> render -> review -> publish. */
export class PostService {
  constructor(
    private readonly deps: {
      db: PrismaClient;
      news: NewsService;
      agent: PosterAgent;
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
    await db.post.update({ where: { id: postId }, data: { status: 'GENERATING', error: null } });

    try {
      const item = await news.ensureArticle(post.newsItemId);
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
    const png = await renderer.render(postId);
    const key = posterKey(postId);
    await storage.put(key, png);
    await db.post.update({
      where: { id: postId },
      data: { posterPath: key, status: 'READY', error: null },
    });
  }

  /** Posts an APPROVED post to Facebook. Safe against double-posting via status and fbPostId checks. */
  async publish(postId: string): Promise<void> {
    const { db, storage, facebook, log } = this.deps;
    const post = await db.post.findUniqueOrThrow({
      where: { id: postId },
      include: { newsItem: true },
    });

    if (post.fbPostId || post.status === 'PUBLISHED') {
      log.warn({ postId }, 'post already published; skipping');
      return;
    }
    if (post.status !== 'APPROVED') {
      throw new PublishError(`Post is ${post.status}; only APPROVED posts can be published`, true);
    }
    if (!post.posterPath || !post.caption)
      throw new PublishError('Post is missing its poster or caption', true);

    const { dailyPostCap } = await getSettings(db);
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const publishedToday = await db.post.count({
      where: { status: 'PUBLISHED', publishedAt: { gte: since } },
    });
    if (publishedToday >= dailyPostCap) {
      throw new PublishError(`Daily post cap reached (${dailyPostCap} posts in 24h)`, true);
    }

    await db.post.update({ where: { id: postId }, data: { status: 'PUBLISHING', error: null } });
    try {
      const image = await storage.get(post.posterPath);
      const message = buildFacebookMessage({
        caption: post.caption,
        hashtags: post.hashtags,
        sourceUrl: post.newsItem.link,
        imageCredit: post.imageCredit,
      });
      const result = await facebook.publishPhoto(image, message);
      await db.post.update({
        where: { id: postId },
        data: {
          status: result.published ? 'PUBLISHED' : 'READY',
          fbPostId: result.postId ?? result.photoId,
          publishedAt: result.published ? new Date() : null,
          error: result.published ? null : 'Dry run: uploaded to Facebook as an unpublished photo.',
        },
      });
      log.info(
        { postId, photoId: result.photoId, published: result.published },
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
