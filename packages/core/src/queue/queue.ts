import { PgBoss } from 'pg-boss';

export const QUEUES = {
  ingest: 'news-ingest',
  generate: 'post-generate',
  render: 'post-render',
  publish: 'post-publish',
  postsSettle: 'posts-settle',
  rankingBuild: 'ranking-build',
  recommendationBuild: 'recommendation-build',
  anniversaryBuild: 'anniversary-build',
  curatedListBuild: 'curated-list-build',
  upcomingBuild: 'upcoming-build',
  weeklyRankings: 'weekly-rankings',
} as const;

export type QueueName = (typeof QUEUES)[keyof typeof QUEUES];

export interface JobPayloads {
  [QUEUES.ingest]: Record<string, never>;
  [QUEUES.generate]: { newsItemId: string };
  [QUEUES.render]: { postId: string };
  [QUEUES.publish]: { postId: string };
  [QUEUES.postsSettle]: Record<string, never>;
  [QUEUES.rankingBuild]: { postId: string };
  [QUEUES.recommendationBuild]: { postId: string };
  [QUEUES.anniversaryBuild]: { postId: string };
  [QUEUES.curatedListBuild]: { postId: string };
  [QUEUES.upcomingBuild]: { postId: string };
  [QUEUES.weeklyRankings]: Record<string, never>;
}

/** What producers (the web app) need; keeps them independent of pg-boss. */
export interface JobQueue {
  enqueue<Q extends QueueName>(name: Q, payload: JobPayloads[Q]): Promise<void>;
}

/** Retry policy per queue. Publishing is never retried automatically to avoid duplicate posts. */
const QUEUE_OPTIONS = {
  [QUEUES.ingest]: { retryLimit: 2, retryDelay: 30, retryBackoff: true },
  [QUEUES.generate]: { retryLimit: 1, retryDelay: 20, retryBackoff: true, expireInSeconds: 900 },
  [QUEUES.render]: { retryLimit: 2, retryDelay: 10, retryBackoff: true, expireInSeconds: 180 },
  [QUEUES.publish]: { retryLimit: 0, expireInSeconds: 180 },
  // Marks scheduled posts as published once their time has passed; cheap and safe to repeat.
  [QUEUES.postsSettle]: { retryLimit: 1, retryDelay: 30, expireInSeconds: 120 },
  // Loads a whole season from Jikan/MAL (several paged requests) and renders; Jikan 5xx are common.
  [QUEUES.rankingBuild]: {
    retryLimit: 2,
    retryDelay: 30,
    retryBackoff: true,
    expireInSeconds: 600,
  },
  // Makes this week's ranking drafts (with and without sequels) and builds them; the no-sequels variant
  // looks up each candidate's relations one by one. Rebuilds a draft that failed, skips finished ones.
  [QUEUES.weeklyRankings]: { retryLimit: 1, retryDelay: 300, expireInSeconds: 1800 },
  // Same season load as a ranking, then a render.
  [QUEUES.upcomingBuild]: {
    retryLimit: 2,
    retryDelay: 30,
    retryBackoff: true,
    expireInSeconds: 600,
  },
  // A handful of Jikan requests (recommendations + both anime) and a render; Jikan 5xx are common.
  [QUEUES.recommendationBuild]: {
    retryLimit: 2,
    retryDelay: 30,
    retryBackoff: true,
    expireInSeconds: 300,
  },
  // One MyAnimeList lookup, one AniList lookup and a render; Jikan 5xx are common.
  [QUEUES.anniversaryBuild]: {
    retryLimit: 2,
    retryDelay: 30,
    retryBackoff: true,
    expireInSeconds: 300,
  },
  // Up to 20 MyAnimeList lookups one after another, then a render of the cover and every list page.
  [QUEUES.curatedListBuild]: {
    retryLimit: 2,
    retryDelay: 30,
    retryBackoff: true,
    expireInSeconds: 900,
  },
} as const;

export async function startBoss(
  connectionString: string,
  opts: { worker: boolean },
): Promise<PgBoss> {
  const boss = new PgBoss({
    connectionString,
    // Producers only need to insert jobs; the worker also runs maintenance and cron scheduling.
    supervise: opts.worker,
    schedule: opts.worker,
  });
  boss.on('error', (error) => console.error('[pg-boss]', error));
  await boss.start();
  for (const [name, options] of Object.entries(QUEUE_OPTIONS)) {
    await boss.createQueue(name, options);
  }
  return boss;
}

export class PgBossQueue implements JobQueue {
  constructor(private readonly boss: PgBoss) {}

  async enqueue<Q extends QueueName>(name: Q, payload: JobPayloads[Q]): Promise<void> {
    await this.boss.send(name, payload);
  }
}
