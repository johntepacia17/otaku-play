import { PgBoss } from 'pg-boss';

export const QUEUES = {
  ingest: 'news-ingest',
  generate: 'post-generate',
  render: 'post-render',
  publish: 'post-publish',
} as const;

export type QueueName = (typeof QUEUES)[keyof typeof QUEUES];

export interface JobPayloads {
  [QUEUES.ingest]: Record<string, never>;
  [QUEUES.generate]: { newsItemId: string };
  [QUEUES.render]: { postId: string };
  [QUEUES.publish]: { postId: string };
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
