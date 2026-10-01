import { PgBossQueue, startBoss, type JobQueue } from '@otakuplay/core/queue';
import { env } from './services';

const globalForQueue = globalThis as unknown as { jobQueue?: Promise<JobQueue> };

/** Producer-only queue connection shared across requests (and dev hot reloads). */
export function getQueue(): Promise<JobQueue> {
  globalForQueue.jobQueue ??= startBoss(env().DATABASE_URL, { worker: false }).then(
    (boss) => new PgBossQueue(boss),
  );
  return globalForQueue.jobQueue;
}
