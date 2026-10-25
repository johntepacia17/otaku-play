import type { PrismaClient } from '@otakuplay/db';
import type { Logger } from '../config/logger';
import { buildRankingCopy, buildWeeklyCopy, RANKING_TAG, WEEKLY_RANKING_TAG } from './copy';
import { rankingSchema, type Ranking, type RankingParams } from './schema';
import { selectTop } from './select';
import type { RelationSource, SeasonSource } from './types';
import { buildWeekly, findPreviousWeek, seasonWeek } from './weekly';

export interface RankingRenderPort {
  render(postId: string): Promise<void>;
}

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Creates the empty draft right away so the dashboard can show progress while the build job runs. */
export async function createRankingDraft(db: PrismaClient, params: RankingParams): Promise<string> {
  const ranking: Ranking = { ...params, kind: 'season', excludeSequels: false, items: [] };
  const post = await db.post.create({
    data: {
      template: 'RANKING',
      status: 'GENERATING',
      tag: RANKING_TAG,
      imageCredit: 'Cover art: MyAnimeList',
      ranking: ranking as unknown as object,
    },
  });
  return post.id;
}

/**
 * Creates the empty draft of a weekly chart. The week and date are pinned here, so building it later
 * (a retry, "Refresh scores") never moves the chart to another week.
 */
export async function createWeeklyRankingDraft(
  db: PrismaClient,
  params: Pick<RankingParams, 'year' | 'season' | 'types' | 'size'> & { excludeSequels?: boolean },
  now: Date = new Date(),
): Promise<string> {
  const ranking: Ranking = {
    ...params,
    kind: 'weekly',
    week: seasonWeek(now),
    asOf: now.toISOString(),
    excludeSequels: params.excludeSequels ?? false,
    items: [],
  };
  const post = await db.post.create({
    data: {
      template: 'RANKING',
      status: 'GENERATING',
      tag: WEEKLY_RANKING_TAG,
      imageCredit: 'Cover art: MyAnimeList',
      ranking: ranking as unknown as object,
    },
  });
  return post.id;
}

/** Loads a season's scores, ranks them, writes the poster fields and renders the poster. */
export class RankingService {
  constructor(
    private readonly deps: {
      db: PrismaClient;
      source: SeasonSource;
      posts: RankingRenderPort;
      /** Needed for weekly charts that exclude sequels. */
      relations?: RelationSource;
      log: Logger;
      /** Gap between relation lookups; Jikan rate-limits bursts. Injectable for tests. */
      lookupDelayMs?: number;
      now?: () => Date;
    },
  ) {}

  /** Also used for "Refresh scores": titles edited by hand are kept, the caption is rebuilt from fresh scores. */
  async build(postId: string): Promise<void> {
    const { db, source, posts, log } = this.deps;
    const post = await db.post.findUniqueOrThrow({ where: { id: postId } });
    if (post.template !== 'RANKING') throw new Error(`Post ${postId} is not a ranking post`);
    const previous = rankingSchema.parse(post.ranking);

    await db.post.update({ where: { id: postId }, data: { status: 'GENERATING', error: null } });
    try {
      const { entries, source: sourceName } = await source.season(previous);
      const edited = new Map(previous.items.map((item) => [item.malId, item.displayTitle]));
      const now = (this.deps.now ?? (() => new Date()))();
      let ranking: Ranking;
      if (previous.kind === 'weekly') {
        const asOf = new Date(previous.asOf ?? now.toISOString());
        const lastWeek = await findPreviousWeek(db, previous, asOf);
        const weekly = await buildWeekly({
          entries,
          params: previous,
          previous: lastWeek,
          asOf,
          isSequel: this.deps.relations ? (id) => this.deps.relations!.isSequel(id) : undefined,
          lookupDelayMs: this.deps.lookupDelayMs ?? 500,
        });
        ranking = {
          ...previous,
          items: weekly.items.map((item) => ({
            ...item,
            displayTitle: edited.get(item.malId) ?? item.displayTitle,
          })),
          pool: weekly.pool,
          originals: weekly.originals,
          weeksAtTop: weekly.weeksAtTop,
          source: sourceName,
          fetchedAt: now.toISOString(),
        };
      } else {
        ranking = {
          ...previous,
          items: selectTop(entries, previous).map((item) => ({
            ...item,
            displayTitle: edited.get(item.malId) ?? item.displayTitle,
          })),
          source: sourceName,
          fetchedAt: now.toISOString(),
        };
      }
      const items = ranking.items;
      const copy =
        ranking.kind === 'weekly' ? buildWeeklyCopy(ranking, now) : buildRankingCopy(ranking, now);

      // Keep a hero image the user picked; follow the #1 cover otherwise.
      const keepHero = !!post.imageUrl && post.imageUrl !== previous.items[0]?.coverUrl;

      await db.post.update({
        where: { id: postId },
        data: {
          ranking: ranking as unknown as object,
          tag: post.headline ? post.tag : copy.tag,
          headline: post.headline ?? copy.headline,
          highlight: post.headline ? post.highlight : copy.highlight,
          caption: copy.caption,
          hashtags: post.hashtags.length > 0 ? post.hashtags : copy.hashtags,
          imageUrl: keepHero ? post.imageUrl : items[0]!.coverUrl,
          imageWidth: keepHero ? post.imageWidth : null,
          imageHeight: keepHero ? post.imageHeight : null,
        },
      });
      await posts.render(postId);
    } catch (error) {
      log.error({ postId, err: error }, 'ranking build failed');
      await db.post.update({
        where: { id: postId },
        data: { status: 'FAILED', error: errorMessage(error).slice(0, 1000) },
      });
      throw error; // the queue retries transient source failures
    }
  }
}
