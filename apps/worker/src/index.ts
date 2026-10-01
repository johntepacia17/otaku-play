import { QUEUES, startBoss, type JobPayloads, type QueueName } from '@otakuplay/core/queue';
import { buildContainer } from './container';

const c = buildContainer();
const boss = await startBoss(c.env.DATABASE_URL, { worker: true });

/** Registers a handler that processes jobs one at a time and logs failures with the job id. */
async function register<Q extends QueueName>(
  name: Q,
  handle: (payload: JobPayloads[Q]) => Promise<void>,
  options: { localConcurrency?: number } = {},
) {
  await boss.work<JobPayloads[Q]>(name, options, async (jobs) => {
    for (const job of jobs) {
      const log = c.log.child({ queue: name, jobId: job.id });
      try {
        log.info({ payload: job.data as object }, 'job started');
        await handle(job.data);
        log.info('job finished');
      } catch (err) {
        log.error({ err }, 'job failed');
        throw err; // pg-boss applies the queue's retry policy
      }
    }
  });
}

await register(QUEUES.ingest, async () => {
  await c.news.ingest();
});
await register(QUEUES.generate, ({ newsItemId }) => generateFor(newsItemId), {
  localConcurrency: 1,
});
await register(QUEUES.render, ({ postId }) => c.posts.render(postId), { localConcurrency: 1 });
await register(QUEUES.publish, ({ postId }) => c.posts.publish(postId), { localConcurrency: 1 });

/** Generate jobs carry the news item id; the draft Post row is created here if the web app has not. */
async function generateFor(newsItemId: string) {
  const existing = await c.db.post.findFirst({
    where: { newsItemId, status: 'GENERATING' },
    orderBy: { createdAt: 'desc' },
  });
  const postId = existing?.id ?? (await c.posts.createDraft(newsItemId));
  await c.posts.generate(postId);
}

await boss.schedule(QUEUES.ingest, c.env.INGEST_CRON, {});
await boss.send(QUEUES.ingest, {}); // fetch once on startup
c.log.info({ cron: c.env.INGEST_CRON, dryRun: c.env.FB_DRY_RUN }, 'worker ready');

async function shutdown(signal: string) {
  c.log.info({ signal }, 'shutting down');
  await boss.stop({ graceful: true, timeout: 30_000 });
  await c.renderer.close();
  await c.db.$disconnect();
  process.exit(0);
}
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
