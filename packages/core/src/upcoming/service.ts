import type { PrismaClient } from '@otakuplay/db';
import { AppError } from '../config/errors';
import type { Logger } from '../config/logger';
import { seasonLabel } from '../rankings/select';
import type { ArtLookup } from '../anniversaries/service';
import type { SeasonSource } from '../rankings/types';
import { buildUpcomingCopy, UPCOMING_TAG } from './copy';
import {
  MIN_UPCOMING_ITEMS,
  upcomingSchema,
  type Upcoming,
  type UpcomingItem,
  type UpcomingParams,
} from './schema';
import { orderForPoster, selectUpcoming } from './select';

export interface UpcomingRenderPort {
  render(postId: string): Promise<void>;
}

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Creates the empty draft right away so the dashboard can show progress while the build job runs. */
export async function createUpcomingDraft(
  db: PrismaClient,
  params: UpcomingParams,
): Promise<string> {
  const upcoming: Upcoming = { ...params, items: [] };
  const post = await db.post.create({
    data: {
      template: 'UPCOMING',
      status: 'GENERATING',
      tag: UPCOMING_TAG,
      imageCredit: 'Cover art: MyAnimeList',
      upcoming: upcoming as unknown as object,
    },
  });
  return post.id;
}

/** Loads the season, picks the chosen anime in premiere order, writes the poster fields and renders it. */
export class UpcomingService {
  constructor(
    private readonly deps: {
      db: PrismaClient;
      source: SeasonSource;
      /** AniList, for the wide banner behind each card; without it (or without a banner) the cover is used. */
      art?: ArtLookup;
      posts: UpcomingRenderPort;
      log: Logger;
      now?: () => Date;
      /** Gap between AniList requests; AniList rate-limits bursts. Injectable for tests. */
      artDelayMs?: number;
    },
  ) {}

  /** Also used for "Refresh dates": titles edited by hand are kept, the caption is rebuilt from fresh dates. */
  async build(postId: string): Promise<void> {
    const { db, source, art, posts, log } = this.deps;
    const artDelayMs = this.deps.artDelayMs ?? 700;
    const post = await db.post.findUniqueOrThrow({ where: { id: postId } });
    if (post.template !== 'UPCOMING') throw new Error(`Post ${postId} is not an upcoming post`);
    const previous = upcomingSchema.parse(post.upcoming);

    await db.post.update({ where: { id: postId }, data: { status: 'GENERATING', error: null } });
    try {
      const { entries, source: sourceName } = await source.season({
        year: previous.year,
        season: previous.season,
        types: ['tv', 'ona'],
      });
      const byId = new Map(selectUpcoming(entries, previous).map((item) => [item.malId, item]));
      const edited = new Map(previous.items.map((item) => [item.malId, item.displayTitle]));
      const picked = previous.malIds
        .map((id) => byId.get(id))
        .filter((item): item is UpcomingItem => !!item)
        .map((item) => ({ ...item, displayTitle: edited.get(item.malId) ?? item.displayTitle }));

      if (picked.length < MIN_UPCOMING_ITEMS) {
        throw new AppError(
          `Only ${picked.length} of the picked anime are still listed for ${seasonLabel(previous)}. Pick again on the Rankings page.`,
        );
      }

      const items = orderForPoster(picked);
      // A banner is nice to have: a failed or empty AniList lookup only costs the banner. One already
      // found on an earlier build is reused, which keeps "Refresh dates" off AniList.
      const banners = new Map(previous.items.map((item) => [item.malId, item.bannerUrl]));
      for (const item of items) {
        item.bannerUrl = banners.get(item.malId) ?? null;
        if (item.bannerUrl || !art) continue;
        if (artDelayMs > 0) await new Promise((resolve) => setTimeout(resolve, artDelayMs));
        const artwork = await art.lookup({ malId: item.malId }).catch((err: unknown) => {
          log.warn({ err, malId: item.malId }, 'upcoming banner lookup failed; using the cover');
          return null;
        });
        item.bannerUrl = artwork?.bannerUrl ?? null;
      }
      const now = (this.deps.now ?? (() => new Date()))();
      const upcoming: Upcoming = {
        ...previous,
        items,
        source: sourceName,
        fetchedAt: now.toISOString(),
      };
      const copy = buildUpcomingCopy(upcoming, now);

      // The hero block and its art are the first anime to premiere; keep an image the user chose instead.
      const keepHero = !!post.imageUrl && post.imageUrl !== previous.items[0]?.coverUrl;

      await db.post.update({
        where: { id: postId },
        data: {
          upcoming: upcoming as unknown as object,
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
      log.error({ postId, err: error }, 'upcoming build failed');
      await db.post.update({
        where: { id: postId },
        data: { status: 'FAILED', error: errorMessage(error).slice(0, 1000) },
      });
      throw error; // the queue retries transient source failures
    }
  }
}
