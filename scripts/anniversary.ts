/**
 * "On this day" helper for Claude Code's /make-poster skill ("20 years ago today, X premiered").
 *
 *   npx tsx --env-file=.env scripts/anniversary.ts list [MM-DD|YYYY-MM-DD]          # anime that premiered that day
 *   npx tsx --env-file=.env scripts/anniversary.ts create <malId|url> [YYYY-MM-DD]  # build + render a READY poster
 *   npx tsx --env-file=.env scripts/anniversary.ts pending                          # posters still waiting for a blurb
 *   npx tsx --env-file=.env scripts/anniversary.ts show <postId>                    # facts, MAL synopsis, caption
 *   npx tsx --env-file=.env scripts/anniversary.ts summary <postId> <file.txt>      # store the blurb, rebuild the caption
 *
 * The date defaults to today. `list` needs network access (and the database for the "posted" flags); the
 * rest need `npm run db:dev`, and `create` also `npm run dev:web` (the poster is rendered by the dashboard's
 * /render page). Never approves or publishes.
 */
import { readFile } from 'node:fs/promises';
import {
  AnniversaryService,
  anniversaryLabel,
  anniversarySchema,
  createAnniversaryDraft,
  formatPremiere,
  parseIsoDate,
  postedAnniversaries,
  rankCandidates,
  setAnniversarySummary,
  todayIso,
  yearsSince,
} from '@otakuplay/core/anniversaries';
import { getEnv, createLogger } from '@otakuplay/core/config';
import { AniListClient } from '@otakuplay/core/images';
import { posterKey } from '@otakuplay/core/posts';
import {
  MAX_SUMMARY_LENGTH,
  createAnimeLookup,
  parseMalAnimeId,
} from '@otakuplay/core/recommendations';
import { PosterRenderer } from '@otakuplay/core/render';
import { LocalDiskStorage } from '@otakuplay/core/storage';
import { getPrisma } from '@otakuplay/db';

const [command, first, second] = process.argv.slice(2);
const log = createLogger('anniversary');
const lookup = createAnimeLookup({ malClientId: process.env.MAL_CLIENT_ID || undefined, log });
const anilist = new AniListClient();

function usage(text: string): never {
  console.error(`Usage: ${text}`);
  process.exit(1);
}

/** "10-03" means that day this year; "2026-10-03" is taken as written; nothing means today. */
function resolveDate(input: string | undefined): string {
  if (!input) return todayIso();
  const monthDay = /^(\d{2})-(\d{2})$/.exec(input);
  const iso = monthDay ? `${new Date().getFullYear()}-${input}` : input;
  if (!parseIsoDate(iso)) usage('a date as MM-DD or YYYY-MM-DD');
  return iso;
}

try {
  if (command === 'list') {
    const forDate = resolveDate(first);
    const date = parseIsoDate(forDate)!;
    const ranked = rankCandidates(await anilist.premieredOn(date.month, date.day), forDate);
    const db = getPrisma();
    const posted = await postedAnniversaries(db, date.year);
    console.log(
      `Anime that premiered on ${forDate.slice(5)} in an earlier year (most popular first):\n`,
    );
    if (ranked.length === 0) console.log('None found.');
    for (const c of ranked) {
      const flags = [
        c.milestone ? 'MILESTONE' : null,
        posted.has(c.malId) ? 'posted this year' : null,
      ];
      console.log(
        `${c.malId}  ${c.titleEnglish ?? c.title}  (${c.startDate.year}, ${c.years} years, ${c.format ?? '?'})  ${flags.filter(Boolean).join(', ')}`,
      );
    }
    console.log('\nAniList can be a day off; the build checks the date against MyAnimeList.');
    await db.$disconnect();
  } else if (command === 'create') {
    const malId = first ? parseMalAnimeId(first) : null;
    if (!malId) usage('anniversary.ts create <malId|url> [YYYY-MM-DD]');
    const forDate = resolveDate(second);

    const env = getEnv();
    const db = getPrisma();
    const storage = new LocalDiskStorage(env.STORAGE_DIR);
    const renderer = new PosterRenderer({
      appUrl: env.APP_URL,
      secret: env.RENDER_SECRET,
      channel: 'chrome',
    });

    const postId = await createAnniversaryDraft(db, { malId, forDate });
    try {
      await new AnniversaryService({
        db,
        lookup,
        art: anilist,
        posts: {
          async render(id) {
            await storage.put(posterKey(id), await renderer.render(id));
            await db.post.update({
              where: { id },
              data: { posterPath: posterKey(id), status: 'READY', error: null },
            });
          },
        },
        log,
      }).build(postId);
      const post = await db.post.findUniqueOrThrow({ where: { id: postId } });
      console.log(`post ${postId} READY -> storage/${posterKey(postId)}`);
      console.log(`${anniversaryLabel(post.anniversary)}`);
      console.log(`review at http://localhost:3000/posts/${postId}`);
      console.log(
        `next: write the blurb (see "show ${postId}"), then "summary ${postId} <file.txt>"`,
      );
    } catch (error) {
      console.error(
        `anniversary failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      process.exitCode = 1;
    } finally {
      await renderer.close();
      await db.$disconnect();
    }
  } else if (command === 'pending') {
    const db = getPrisma();
    const posts = await db.post.findMany({
      where: { template: 'ANNIVERSARY', status: { in: ['GENERATING', 'READY', 'FAILED'] } },
      orderBy: { createdAt: 'asc' },
    });
    let waiting = 0;
    for (const post of posts) {
      const parsed = anniversarySchema.safeParse(post.anniversary);
      // Drafts the build job has not finished have nothing to write about yet.
      if (!parsed.success || !parsed.data.anime || parsed.data.summary) continue;
      waiting++;
      console.log(`${post.id}  ${anniversaryLabel(post.anniversary)}  [${post.status}]`);
    }
    if (waiting === 0) console.log('No anniversary posters are waiting for a blurb.');
    await db.$disconnect();
  } else if (command === 'show') {
    const postId = first ?? usage('anniversary.ts show <postId>');
    const db = getPrisma();
    const post = await db.post.findUniqueOrThrow({ where: { id: postId } });
    const entry = anniversarySchema.parse(post.anniversary);
    if (post.template !== 'ANNIVERSARY' || !entry.anime || !entry.premiered) {
      console.error('That post is not a built anniversary poster.');
      process.exit(1);
    }
    const { anime } = entry;
    console.log(
      `${yearsSince(entry.premiered, entry.forDate)} years ago today: ${anime.displayTitle}`,
    );
    console.log(`  romaji: ${anime.title}`);
    console.log(
      `  premiered: ${formatPremiere(entry.premiered)}  type: ${anime.type ?? 'unknown'}`,
    );
    console.log(`  episodes: ${anime.episodes ?? 'unknown'}  studio: ${anime.studio ?? 'unknown'}`);
    console.log(`  genres: ${anime.genres.join(', ') || 'none listed'}`);
    console.log(`\nSynopsis (reference only; never copy its wording or order):\n`);
    console.log(anime.synopsis ?? '(none available)');
    console.log(`\nBlurb so far: ${entry.summary ?? '(pending)'}`);
    console.log(
      `Limit: 2-4 sentences, ${MAX_SUMMARY_LENGTH} characters, no hashtags, links or "Source:" line.`,
    );
    console.log(`\nCurrent caption:\n\n${post.caption ?? '(none)'}`);
    await db.$disconnect();
  } else if (command === 'summary') {
    const postId = first ?? usage('anniversary.ts summary <postId> <file.txt>');
    const file = second ?? usage('anniversary.ts summary <postId> <file.txt>');
    const db = getPrisma();
    try {
      const caption = await setAnniversarySummary(db, postId, await readFile(file, 'utf8'));
      console.log(`blurb saved for ${postId}\n\n${caption}`);
      console.log(`\nreview at http://localhost:3000/posts/${postId}`);
    } catch (error) {
      console.error(`blurb rejected: ${error instanceof Error ? error.message : String(error)}`);
      process.exitCode = 1;
    } finally {
      await db.$disconnect();
    }
  } else {
    usage('anniversary.ts <list|create|pending|show|summary> ...');
  }
} catch (error) {
  // A MyAnimeList, AniList or database outage should read as a message, not a stack trace.
  console.error(`anniversary failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
