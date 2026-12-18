import type { PrismaClient } from '@otakuplay/db';
import { AppError } from '../config/errors';
import type { Logger } from '../config/logger';
import { toDbSafeText } from '../news/html';
import { validateSummary } from '../recommendations/copy';
import { toAnimeCard } from '../recommendations/select';
import type { ArtLookup } from '../anniversaries/service';
import type { AnimeLookup } from '../recommendations/types';
import { buildCuratedListCopy } from './copy';
import { curatedListSchema, type CuratedList, type CuratedListParams } from './schema';
import { assertListSize, isRestrictedRating } from './select';

export interface CuratedListRenderPort {
  render(postId: string): Promise<void>;
}

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Creates the empty draft right away so the dashboard can show progress while the build job runs. */
export async function createCuratedListDraft(
  db: PrismaClient,
  params: CuratedListParams,
): Promise<string> {
  assertListSize(params.malIds);
  const headline = toDbSafeText(params.headline).trim();
  if (!headline) throw new AppError('Give the list a headline.');
  const highlight = params.highlight ? toDbSafeText(params.highlight).trim() : '';
  if (highlight && !headline.toLowerCase().includes(highlight.toLowerCase())) {
    throw new AppError('The highlighted words must be part of the headline.');
  }
  const curatedList: CuratedList = { malIds: params.malIds, items: [], intro: null };
  const post = await db.post.create({
    data: {
      template: 'CURATED_LIST',
      status: 'GENERATING',
      tag: toDbSafeText(params.tag).trim() || 'RECOMMENDATIONS',
      headline: headline.toUpperCase(),
      highlight: highlight ? highlight.toUpperCase() : null,
      imageCredit: 'Cover art: MyAnimeList',
      curatedList: curatedList as unknown as object,
    },
  });
  return post.id;
}

/** Loads every anime in order from MyAnimeList, writes the poster fields and renders the poster set. */
export class CuratedListService {
  constructor(
    private readonly deps: {
      db: PrismaClient;
      lookup: AnimeLookup;
      /** AniList, for the wide banner behind each card; without it (or without a banner) the cover is used. */
      art?: ArtLookup;
      /** Extra MyAnimeList pictures of an anime (JikanClient.pictures), used to avoid repeating art across lists. */
      pictures?: (malId: number) => Promise<string[]>;
      posts: CuratedListRenderPort;
      log: Logger;
      now?: () => Date;
      /** Random source for picking art; injectable for tests. */
      random?: () => number;
      /** Gap between AniList requests; AniList rate-limits bursts. Injectable for tests. */
      artDelayMs?: number;
    },
  ) {}

  /** Every full-page art URL used by the other list posts. */
  private async usedArt(postId: string): Promise<Set<string>> {
    const others = await this.deps.db.post.findMany({
      where: { template: 'CURATED_LIST', id: { not: postId } },
      select: { curatedList: true },
    });
    const used = new Set<string>();
    for (const other of others) {
      const parsed = curatedListSchema.safeParse(other.curatedList);
      if (!parsed.success) continue;
      for (const item of parsed.data.items) {
        if (item.artUrl) used.add(item.artUrl);
        else if (item.coverUrl) used.add(item.coverUrl);
      }
    }
    return used;
  }

  /**
   * Also used for "Refresh anime data": titles edited by hand and the intro are kept, the caption is
   * rebuilt from fresh scores.
   */
  async build(postId: string): Promise<void> {
    const { db, lookup, art, posts, log } = this.deps;
    const artDelayMs = this.deps.artDelayMs ?? 700;
    const random = this.deps.random ?? Math.random;
    const post = await db.post.findUniqueOrThrow({ where: { id: postId } });
    if (post.template !== 'CURATED_LIST') throw new Error(`Post ${postId} is not a list post`);
    if (!post.headline) throw new AppError('This list has no headline.');
    const previous = curatedListSchema.parse(post.curatedList);

    await db.post.update({ where: { id: postId }, data: { status: 'GENERATING', error: null } });
    try {
      const edited = new Map(previous.items.map((item) => [item.malId, item.displayTitle]));
      const keptArt = new Map(previous.items.map((item) => [item.malId, item.artUrl ?? null]));
      // Art already used by other lists, so the same anime in a new list gets a different picture.
      const usedArt = await this.usedArt(postId);
      const items: CuratedList['items'] = [];
      // Requests run one after another: the Jikan client throttles per call, not across parallel ones.
      for (const malId of previous.malIds) {
        const details = await lookup.anime(malId);
        if (!details) throw new AppError(`MyAnimeList has no anime with id ${malId}.`);
        if (isRestrictedRating(details.rating)) {
          throw new AppError(
            `${details.title} (${malId}) is rated Rx (adult). Facebook removes posts like that, so it cannot go in a list. Remove it and try again.`,
          );
        }
        if (!details.coverUrl) {
          throw new AppError(`${details.title} (${malId}) has no cover art on MyAnimeList.`);
        }
        const card = {
          ...toAnimeCard(details),
          bannerUrl: null as string | null,
          artUrl: null as string | null,
        };
        const candidates: string[] = [];
        card.displayTitle = edited.get(malId) ?? card.displayTitle;
        // A banner is nice to have: a failed or empty AniList lookup only costs the banner.
        if (art) {
          if (artDelayMs > 0) await new Promise((resolve) => setTimeout(resolve, artDelayMs));
          const artwork = await art.lookup({ malId }).catch((err: unknown) => {
            log.warn({ err, malId }, 'list banner lookup failed; using the cover');
            return null;
          });
          card.bannerUrl = artwork?.bannerUrl ?? null;
          if (artwork?.coverUrl) candidates.push(artwork.coverUrl);
        }
        const kept = keptArt.get(malId);
        if (kept) candidates.unshift(kept);
        if (this.deps.pictures && !(kept && !usedArt.has(kept))) {
          const extra = await this.deps.pictures(malId).catch((err: unknown) => {
            log.warn({ err, malId }, 'list picture lookup failed; using the cover');
            return [] as string[];
          });
          candidates.push(...extra);
        }
        candidates.push(details.coverUrl);
        // First picture no earlier list used; if every one was used, the best one is repeated.
        const fresh = [...new Set(candidates)].filter((url) => !usedArt.has(url));
        const pool = fresh.length > 0 ? fresh : candidates.slice(0, 1);
        card.artUrl = pool[Math.floor(random() * pool.length)] ?? null;
        if (card.artUrl) usedArt.add(card.artUrl);
        items.push(card);
      }

      const now = (this.deps.now ?? (() => new Date()))();
      const curatedList: CuratedList = {
        ...previous,
        items,
        fetchedAt: now.toISOString(),
      };
      const copy = buildCuratedListCopy(curatedList, post.headline);

      // Keep a hero image the user picked; otherwise the cover's background is a random preview image
      // from one of the list's anime (the previous automatic pick counts as not picked by the user).
      const autoArt = new Set(previous.items.flatMap((item) => [item.coverUrl, item.artUrl]));
      const keepHero = !!post.imageUrl && !autoArt.has(post.imageUrl);
      const heroPick = items[Math.floor(random() * items.length)]!;
      const heroUrl = heroPick.artUrl ?? heroPick.coverUrl;

      await db.post.update({
        where: { id: postId },
        data: {
          curatedList: curatedList as unknown as object,
          caption: copy.caption,
          hashtags: post.hashtags.length > 0 ? post.hashtags : copy.hashtags,
          imageUrl: keepHero ? post.imageUrl : heroUrl,
          imageWidth: keepHero ? post.imageWidth : null,
          imageHeight: keepHero ? post.imageHeight : null,
        },
      });
      await posts.render(postId);
    } catch (error) {
      log.error({ postId, err: error }, 'curated list build failed');
      await db.post.update({
        where: { id: postId },
        // Error text can quote MyAnimeList titles or database messages with characters a WIN1252 dev database rejects.
        data: { status: 'FAILED', error: toDbSafeText(errorMessage(error)).slice(0, 1000) },
      });
      // A missing anime or an Rx title will not fix itself on retry; only source failures should.
      if (!(error instanceof AppError)) throw error;
    }
  }
}

/**
 * Stores the intro Claude Code wrote and rebuilds the caption around it. The posters do not show the
 * intro, so nothing is re-rendered. Refused once the caption is approved or published.
 */
export async function setCuratedListIntro(
  db: PrismaClient,
  postId: string,
  intro: string,
): Promise<string> {
  const post = await db.post.findUniqueOrThrow({ where: { id: postId } });
  if (post.template !== 'CURATED_LIST') throw new AppError(`Post ${postId} is not a list post.`);
  if (!['GENERATING', 'READY', 'FAILED'].includes(post.status)) {
    throw new AppError(`Post ${postId} is ${post.status}; its caption can no longer change.`);
  }
  const list = curatedListSchema.parse(post.curatedList);
  if (list.items.length === 0 || !post.headline) {
    throw new AppError('The list has not been built yet; wait until it is READY.');
  }
  const clean = toDbSafeText(intro).trim();
  const problems = validateSummary(clean);
  if (problems.length > 0) throw new AppError(problems.join(' '));

  const next: CuratedList = { ...list, intro: clean };
  const { caption } = buildCuratedListCopy(next, post.headline);
  await db.post.update({
    where: { id: postId },
    data: { curatedList: next as unknown as object, caption },
  });
  return caption;
}
