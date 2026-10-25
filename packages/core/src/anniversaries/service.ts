import type { PrismaClient } from '@otakuplay/db';
import { AppError } from '../config/errors';
import type { Logger } from '../config/logger';
import type { AnimeArtwork, AnimeLookupQuery } from '../images/sources/anilist';
import { toDbSafeText } from '../news/html';
import { validateSummary } from '../recommendations/copy';
import { toAnimeCard } from '../recommendations/select';
import type { AnimeLookup } from '../recommendations/types';
import { ANNIVERSARY_TAG, buildAnniversaryCopy } from './copy';
import { anniversarySchema, type Anniversary, type AnniversaryParams } from './schema';
import { formatMonthDay, formatPremiere, parseIsoDate } from './select';

export interface AnniversaryRenderPort {
  render(postId: string): Promise<void>;
}

/** What the build job needs from AniList: sharper art than MyAnimeList has. */
export interface ArtLookup {
  lookup(query: AnimeLookupQuery): Promise<AnimeArtwork | null>;
}

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Creates the empty draft right away so the dashboard can show progress while the build job runs. */
export async function createAnniversaryDraft(
  db: PrismaClient,
  params: AnniversaryParams,
): Promise<string> {
  if (!parseIsoDate(params.forDate)) throw new AppError(`Not a calendar date: ${params.forDate}`);
  const anniversary: Anniversary = { ...params, anime: null, premiered: null, summary: null };
  const post = await db.post.create({
    data: {
      template: 'ANNIVERSARY',
      status: 'GENERATING',
      tag: ANNIVERSARY_TAG,
      imageCredit: 'Cover art: AniList',
      anniversary: anniversary as unknown as object,
    },
  });
  return post.id;
}

/** MAL ids that already have an anniversary poster for a date in `year` (rejected ones don't count). */
export async function postedAnniversaries(
  db: PrismaClient,
  year: number,
  exceptPostId?: string,
): Promise<Set<number>> {
  const posts = await db.post.findMany({
    where: {
      template: 'ANNIVERSARY',
      status: { not: 'REJECTED' },
      ...(exceptPostId ? { id: { not: exceptPostId } } : {}),
    },
    select: { anniversary: true },
  });
  const posted = new Set<number>();
  for (const post of posts) {
    const parsed = anniversarySchema.safeParse(post.anniversary);
    if (parsed.success && parsed.data.forDate.startsWith(`${year}-`)) posted.add(parsed.data.malId);
  }
  return posted;
}

/** Loads the anime from MyAnimeList, checks its premiere date, writes the poster fields and renders. */
export class AnniversaryService {
  constructor(
    private readonly deps: {
      db: PrismaClient;
      lookup: AnimeLookup;
      art: ArtLookup;
      posts: AnniversaryRenderPort;
      log: Logger;
      now?: () => Date;
    },
  ) {}

  /**
   * Also used for "Refresh anime data": a title edited by hand and the blurb are kept, the caption is
   * rebuilt. MyAnimeList is the source of truth for the date: AniList can be a day off.
   */
  async build(postId: string): Promise<void> {
    const { db, lookup, art, posts, log } = this.deps;
    const post = await db.post.findUniqueOrThrow({ where: { id: postId } });
    if (post.template !== 'ANNIVERSARY') {
      throw new Error(`Post ${postId} is not an anniversary post`);
    }
    const previous = anniversarySchema.parse(post.anniversary);

    await db.post.update({ where: { id: postId }, data: { status: 'GENERATING', error: null } });
    try {
      const details = await lookup.anime(previous.malId);
      if (!details) throw new AppError(`MyAnimeList has no anime with id ${previous.malId}.`);
      const name = details.titleEnglish ?? details.title;

      const premiered = parseIsoDate(details.startDate ?? '');
      if (!premiered) throw new AppError(`MyAnimeList has no full premiere date for ${name}.`);
      const target = parseIsoDate(previous.forDate)!;
      if (premiered.month !== target.month || premiered.day !== target.day) {
        throw new AppError(
          `MyAnimeList dates the premiere of ${name} as ${formatPremiere(details.startDate!)}, not ${formatMonthDay(previous.forDate)}.`,
        );
      }
      if (premiered.year >= target.year) {
        throw new AppError(
          `${name} premiered in ${premiered.year}; it is not an anniversary in ${target.year}.`,
        );
      }

      // Sharper portrait art from AniList; a failure there only costs sharpness.
      const artwork = await art.lookup({ malId: previous.malId }).catch((err: unknown) => {
        log.warn({ err, postId }, 'anniversary art lookup failed; using the MyAnimeList cover');
        return null;
      });

      const anime = toAnimeCard(details);
      anime.coverUrl = artwork?.coverUrl ?? anime.coverUrl;
      if (!anime.coverUrl) throw new AppError(`${name} has no cover art.`);
      // A title edited by hand wins over a fresh lookup.
      if (previous.anime?.malId === anime.malId) anime.displayTitle = previous.anime.displayTitle;

      const now = (this.deps.now ?? (() => new Date()))();
      const anniversary: Anniversary = {
        malId: previous.malId,
        forDate: previous.forDate,
        anime,
        premiered: details.startDate!,
        summary: previous.summary,
        fetchedAt: now.toISOString(),
      };
      const copy = buildAnniversaryCopy(anniversary);

      // Keep a background the user picked; follow the cover otherwise.
      const oldDefault = await db.imageCandidate.findFirst({
        where: { postId, matchReason: 'default' },
      });
      const keepHero = !!post.imageUrl && post.imageUrl !== oldDefault?.url;
      const heroUrl = keepHero ? post.imageUrl! : anime.coverUrl;

      const candidates = [
        { url: anime.coverUrl, source: 'ANILIST' as const, reason: 'default' },
        ...(artwork?.bannerUrl
          ? [{ url: artwork.bannerUrl, source: 'ANILIST' as const, reason: 'banner' }]
          : []),
        ...(details.coverUrl && details.coverUrl !== anime.coverUrl
          ? [{ url: details.coverUrl, source: 'JIKAN' as const, reason: 'cover' }]
          : []),
      ];

      await db.$transaction([
        db.imageCandidate.deleteMany({ where: { postId } }),
        db.imageCandidate.createMany({
          data: candidates.map((c) => ({
            postId,
            url: c.url,
            source: c.source,
            matchReason: c.reason,
            selected: c.url === heroUrl,
          })),
        }),
        db.post.update({
          where: { id: postId },
          data: {
            anniversary: anniversary as unknown as object,
            tag: post.headline ? post.tag : copy.tag,
            // The headline carries the age ("20 YEARS AGO TODAY"), so it follows the date, not edits.
            headline: copy.headline,
            highlight: copy.highlight,
            caption: copy.caption,
            hashtags: post.hashtags.length > 0 ? post.hashtags : copy.hashtags,
            imageUrl: heroUrl,
            imageWidth: keepHero ? post.imageWidth : null,
            imageHeight: keepHero ? post.imageHeight : null,
          },
        }),
      ]);
      await posts.render(postId);
    } catch (error) {
      log.error({ postId, err: error }, 'anniversary build failed');
      await db.post.update({
        where: { id: postId },
        data: { status: 'FAILED', error: errorMessage(error).slice(0, 1000) },
      });
      throw error; // the queue retries transient source failures
    }
  }
}

/**
 * Stores the blurb Claude Code wrote and rebuilds the caption around it. The poster itself does not
 * show the blurb, so nothing is re-rendered. Refused once the caption is approved or published.
 */
export async function setAnniversarySummary(
  db: PrismaClient,
  postId: string,
  summary: string,
): Promise<string> {
  const post = await db.post.findUniqueOrThrow({ where: { id: postId } });
  if (post.template !== 'ANNIVERSARY') {
    throw new AppError(`Post ${postId} is not an anniversary post.`);
  }
  if (!['GENERATING', 'READY', 'FAILED'].includes(post.status)) {
    throw new AppError(`Post ${postId} is ${post.status}; its caption can no longer change.`);
  }
  const entry = anniversarySchema.parse(post.anniversary);
  if (!entry.anime || !entry.premiered) {
    throw new AppError('The poster has not been built yet; wait until it is READY.');
  }
  // Same safety net as everything scraped from MAL: a WIN1252 dev database rejects symbols and Japanese text.
  const clean = toDbSafeText(summary).trim();
  const problems = validateSummary(clean);
  if (problems.length > 0) throw new AppError(problems.join(' '));

  const next: Anniversary = { ...entry, summary: clean };
  const { caption } = buildAnniversaryCopy(next);
  await db.post.update({
    where: { id: postId },
    data: { anniversary: next as unknown as object, caption },
  });
  return caption;
}
