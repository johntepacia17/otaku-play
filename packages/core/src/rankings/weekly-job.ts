import type { PrismaClient } from '@otakuplay/db';
import type { Logger } from '../config/logger';
import { createWeeklyRankingDraft } from './service';
import { currentSeason, findWeeklyDraft, seasonWeek } from './weekly';

/**
 * The scheduled weekly job: makes this week's ranking draft (and the no-sequels variant when asked) and
 * builds it, leaving it READY for review. It never approves or publishes. A week that already has a draft
 * of a variant is skipped, except a draft that failed, which is rebuilt (this is what a job retry does).
 * Every variant is attempted even when an earlier one fails; the first error is rethrown at the end.
 */
export async function runWeeklyRankings(
  deps: { db: PrismaClient; rankings: { build(postId: string): Promise<void> }; log: Logger },
  opts: { withoutSequels: boolean; now?: Date },
): Promise<string[]> {
  const now = opts.now ?? new Date();
  const season = currentSeason(now);
  const week = seasonWeek(now);
  const variants = opts.withoutSequels ? [false, true] : [false];
  const built: string[] = [];
  let failure: unknown;

  for (const excludeSequels of variants) {
    try {
      const existing = await findWeeklyDraft(deps.db, { ...season, week, excludeSequels });
      if (existing && existing.status !== 'FAILED') {
        deps.log.info(
          { postId: existing.id, week, excludeSequels },
          'weekly ranking exists; skipping',
        );
        continue;
      }
      const postId =
        existing?.id ??
        (await createWeeklyRankingDraft(
          deps.db,
          { ...season, size: 10, types: ['tv'], excludeSequels },
          now,
        ));
      await deps.rankings.build(postId);
      built.push(postId);
    } catch (error) {
      deps.log.error({ err: error, week, excludeSequels }, 'weekly ranking failed');
      failure ??= error;
    }
  }
  if (failure) throw failure;
  return built;
}
