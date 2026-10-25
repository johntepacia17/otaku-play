/**
 * Recommendation helper for Claude Code's /make-poster skill ("If you liked X… you might like Y").
 *
 *   npx tsx --env-file=.env scripts/recommend.ts search <title>              # find the anime to recommend from
 *   npx tsx --env-file=.env scripts/recommend.ts recs <malId|url>            # MAL users' recommendations for it
 *   npx tsx --env-file=.env scripts/recommend.ts create <malId|url> [pick]   # build + render a READY poster
 *   npx tsx --env-file=.env scripts/recommend.ts pending                     # posters still waiting for a summary
 *   npx tsx --env-file=.env scripts/recommend.ts show <postId>               # facts, MAL synopsis, current caption
 *   npx tsx --env-file=.env scripts/recommend.ts summary <postId> <file.txt> # store the summary, rebuild the caption
 *
 * `search` only needs network access; the rest need `npm run db:dev`, and `create` also `npm run dev:web`
 * (the poster is rendered by the dashboard's /render page). Never approves or publishes.
 */
import { readFile } from 'node:fs/promises';
import { getEnv, createLogger } from '@otakuplay/core/config';
import { posterKey } from '@otakuplay/core/posts';
import {
  MAX_SUMMARY_LENGTH,
  RecommendationService,
  createAnimeLookup,
  createRecommendationDraft,
  parseMalAnimeId,
  postedPicks,
  recommendationLabel,
  recommendationSchema,
  setRecommendationSummary,
} from '@otakuplay/core/recommendations';
import { PosterRenderer } from '@otakuplay/core/render';
import { LocalDiskStorage } from '@otakuplay/core/storage';
import { getPrisma } from '@otakuplay/db';

const [command, first, second] = process.argv.slice(2);
const jikan = createAnimeLookup({
  malClientId: process.env.MAL_CLIENT_ID || undefined,
  log: createLogger('recommend'),
});

const facts = (a: { year: number | null; type: string | null; score: number | null }) =>
  [a.year, a.type, a.score ? `★ ${a.score.toFixed(2)}` : null].filter(Boolean).join(' · ');

function requireMalId(input: string | undefined, usage: string): number {
  const malId = input ? parseMalAnimeId(input) : null;
  if (!malId) {
    console.error(`Usage: ${usage}`);
    process.exit(1);
  }
  return malId;
}

function requireArg(input: string | undefined, usage: string): string {
  if (!input) {
    console.error(`Usage: ${usage}`);
    process.exit(1);
  }
  return input;
}

try {
  if (command === 'search') {
    const query = requireArg(first, 'recommend.ts search <title>');
    const hits = await jikan.searchAnime(query);
    if (hits.length === 0) console.log(`No anime found for "${query}".`);
    for (const hit of hits) {
      console.log(`${hit.malId}  ${hit.titleEnglish ?? hit.title}  (${facts(hit)})`);
    }
  } else if (command === 'recs') {
    const malId = requireMalId(first, 'recommend.ts recs <malId|url>');
    const liked = await jikan.anime(malId);
    if (!liked) {
      console.error(`MyAnimeList has no anime with id ${malId}.`);
      process.exit(1);
    }
    const db = getPrisma();
    const posted = await postedPicks(db, malId);
    const recs = (await jikan.recommendations(malId)).slice(0, 12);
    console.log(`If you liked: ${liked.titleEnglish ?? liked.title}  (${facts(liked)})\n`);
    if (recs.length === 0) console.log('MyAnimeList has no recommendations for this anime yet.');
    for (const rec of recs) {
      const votes = `${rec.votes} ${rec.votes === 1 ? 'user' : 'users'}`;
      console.log(
        `${rec.malId}  ${rec.title}  [${votes}]${posted.has(rec.malId) ? '  (posted before)' : ''}`,
      );
    }
    await db.$disconnect();
  } else if (command === 'create') {
    const likedMalId = requireMalId(first, 'recommend.ts create <malId|url> [pickMalId|url]');
    const pickMalId = second
      ? requireMalId(second, 'recommend.ts create <malId|url> [pickMalId|url]')
      : null;

    const env = getEnv();
    const log = createLogger('recommend');
    const db = getPrisma();
    const storage = new LocalDiskStorage(env.STORAGE_DIR);
    const renderer = new PosterRenderer({
      appUrl: env.APP_URL,
      secret: env.RENDER_SECRET,
      channel: 'chrome',
    });

    const postId = await createRecommendationDraft(db, { likedMalId, pickMalId });
    try {
      await new RecommendationService({
        db,
        lookup: jikan,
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
      console.log(`${recommendationLabel(post.recommendation)}`);
      console.log(`review at http://localhost:3000/posts/${postId}`);
      console.log(
        `next: write the summary (see "show ${postId}"), then "summary ${postId} <file.txt>"`,
      );
    } catch (error) {
      console.error(
        `recommendation failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      process.exitCode = 1;
    } finally {
      await renderer.close();
      await db.$disconnect();
    }
  } else if (command === 'pending') {
    const db = getPrisma();
    const posts = await db.post.findMany({
      where: { template: 'RECOMMENDATION', status: { in: ['GENERATING', 'READY', 'FAILED'] } },
      orderBy: { createdAt: 'asc' },
    });
    let waiting = 0;
    for (const post of posts) {
      const parsed = recommendationSchema.safeParse(post.recommendation);
      // Drafts the build job has not finished have nothing to summarize yet.
      if (!parsed.success || !parsed.data.liked || !parsed.data.pick || parsed.data.summary)
        continue;
      waiting++;
      console.log(`${post.id}  ${recommendationLabel(post.recommendation)}  [${post.status}]`);
    }
    if (waiting === 0) console.log('No recommendation posters are waiting for a summary.');
    await db.$disconnect();
  } else if (command === 'show') {
    const postId = requireArg(first, 'recommend.ts show <postId>');
    const db = getPrisma();
    const post = await db.post.findUniqueOrThrow({ where: { id: postId } });
    const rec = recommendationSchema.parse(post.recommendation);
    if (post.template !== 'RECOMMENDATION' || !rec.liked || !rec.pick) {
      console.error('That post is not a built recommendation poster.');
      process.exit(1);
    }
    const { liked, pick } = rec;
    console.log(`If you liked: ${liked.displayTitle}  (${facts(liked)})`);
    console.log(`You might like: ${pick.displayTitle}  (${facts(pick)})`);
    console.log(`  romaji: ${pick.title}`);
    console.log(`  episodes: ${pick.episodes ?? 'unknown'}  studio: ${pick.studio ?? 'unknown'}`);
    console.log(`  genres: ${pick.genres.join(', ') || 'none listed'}`);
    console.log(`  recommended by ${rec.votes ?? 'an unknown number of'} MyAnimeList users`);
    console.log(
      `\nMAL synopsis of ${pick.displayTitle} (reference only; never copy its wording or order):\n`,
    );
    console.log(pick.synopsis ?? '(none on MyAnimeList)');
    console.log(`\nSummary so far: ${rec.summary ?? '(pending)'}`);
    console.log(
      `Limit: 2-4 sentences, ${MAX_SUMMARY_LENGTH} characters, no hashtags, links or "Source:" line.`,
    );
    console.log(`\nCurrent caption:\n\n${post.caption ?? '(none)'}`);
    await db.$disconnect();
  } else if (command === 'summary') {
    const postId = requireArg(first, 'recommend.ts summary <postId> <file.txt>');
    const file = requireArg(second, 'recommend.ts summary <postId> <file.txt>');
    const db = getPrisma();
    try {
      const caption = await setRecommendationSummary(db, postId, await readFile(file, 'utf8'));
      console.log(`summary saved for ${postId}\n\n${caption}`);
      console.log(`\nreview at http://localhost:3000/posts/${postId}`);
    } catch (error) {
      console.error(`summary rejected: ${error instanceof Error ? error.message : String(error)}`);
      process.exitCode = 1;
    } finally {
      await db.$disconnect();
    }
  } else {
    console.error('Usage: recommend.ts <search|recs|create|pending|show|summary> ...');
    process.exit(1);
  }
} catch (error) {
  // A MyAnimeList or database outage should read as a message, not a stack trace.
  console.error(`recommend failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
