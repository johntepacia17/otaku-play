/**
 * Builds a season ranking poster ("Top 10 anime of Summer 2026") without the dashboard or the worker:
 * loads the season's scores, ranks them, renders the poster and leaves a READY draft for review.
 *
 *   npx tsx --env-file=.env scripts/create-ranking.ts <year> <winter|spring|summer|fall> [5|10] [--ona]
 *   npx tsx --env-file=.env scripts/create-ranking.ts --weekly [5|10] [--no-sequels] [--ona]
 *
 * --weekly ranks the season that is airing now (this week's chart, with changes since last week);
 * --no-sequels leaves out sequels and spin-offs (it looks up each candidate's relations, so it is slower).
 *
 * Requires `npm run db:dev` and `npm run dev:web` to be running. Never approves or publishes.
 */
import { getEnv, createLogger } from '@otakuplay/core/config';
import { posterKey } from '@otakuplay/core/posts';
import {
  RankingService,
  SEASONS,
  createRankingDraft,
  createRelationSource,
  createSeasonSource,
  createWeeklyRankingDraft,
  currentSeason,
  rankingSchema,
} from '@otakuplay/core/rankings';
import { PosterRenderer } from '@otakuplay/core/render';
import { LocalDiskStorage } from '@otakuplay/core/storage';
import { getPrisma } from '@otakuplay/db';

const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const weekly = process.argv.includes('--weekly');
// A weekly chart is always about the season airing now; a season ranking takes the season as arguments.
const target = weekly ? currentSeason(new Date()) : undefined;
const year = rankingSchema.shape.year.safeParse(target?.year ?? Number(args[0]));
const season = target?.season ?? SEASONS.find((s) => s === args[1]);
if (!year.success || !season) {
  console.error(
    'Usage: create-ranking.ts <year> <winter|spring|summer|fall> [5|10] [--ona]\n' +
      '       create-ranking.ts --weekly [5|10] [--no-sequels] [--ona]',
  );
  process.exit(1);
}
const sizeArg = weekly ? args[0] : args[2];

const env = getEnv();
const log = createLogger('create-ranking');
const db = getPrisma();
const storage = new LocalDiskStorage(env.STORAGE_DIR);
const renderer = new PosterRenderer({
  appUrl: env.APP_URL,
  secret: env.RENDER_SECRET,
  channel: 'chrome',
});

const draft = {
  year: year.data,
  season,
  size: sizeArg === '5' ? (5 as const) : (10 as const),
  types: process.argv.includes('--ona') ? (['tv', 'ona'] as ('tv' | 'ona')[]) : ['tv' as const],
};
const postId = weekly
  ? await createWeeklyRankingDraft(db, {
      ...draft,
      excludeSequels: process.argv.includes('--no-sequels'),
    })
  : await createRankingDraft(db, draft);

try {
  await new RankingService({
    db,
    source: createSeasonSource({ malClientId: env.MAL_CLIENT_ID || undefined, log }),
    relations: createRelationSource({ malClientId: env.MAL_CLIENT_ID || undefined, log }),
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
  console.log(`post ${postId} READY -> storage/${posterKey(postId)}`);
  console.log(`review at http://localhost:3000/posts/${postId}`);
} catch (error) {
  console.error(`ranking failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  await renderer.close();
  await db.$disconnect();
}
