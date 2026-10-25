import {
  anniversaryLabel,
  parseIsoDate,
  postedAnniversaries,
  rankCandidates,
  todayIso,
  type RankedPremiere,
} from '@otakuplay/core/anniversaries';
import { AniListClient } from '@otakuplay/core/images';
import Form from 'next/form';
import Link from 'next/link';
import { createAnniversaryAction, pickAnniversaryAction } from '@/app/actions';
import { Nav } from '@/components/Nav';
import { StatusBadge } from '@/components/StatusBadge';
import { db } from '@/lib/services';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'On This Day · OtakuPlay Studio' };

interface Lookup {
  candidates: RankedPremiere[];
  posted: Set<number>;
  error: string | null;
}

/** Everything the page needs from AniList; an outage becomes a message instead of a crashed page. */
async function lookUp(forDate: string): Promise<Lookup> {
  const date = parseIsoDate(forDate)!;
  try {
    const found = await new AniListClient().premieredOn(date.month, date.day);
    return {
      candidates: rankCandidates(found, forDate),
      posted: await postedAnniversaries(db(), date.year),
      error: null,
    };
  } catch (error) {
    return {
      candidates: [],
      posted: new Set(),
      error: `The anime database is not answering right now (${error instanceof Error ? error.message : 'unknown error'}). Try again in a minute.`,
    };
  }
}

export default async function AnniversariesPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string }>;
}) {
  const { date } = await searchParams;
  const forDate = date && parseIsoDate(date) ? date : todayIso();
  const { candidates, posted, error } = await lookUp(forDate);
  const recent = await db().post.findMany({
    where: { template: 'ANNIVERSARY' },
    orderBy: { createdAt: 'desc' },
    take: 12,
  });

  return (
    <>
      <Nav />
      <main className="mx-auto max-w-6xl space-y-8 p-4">
        <section>
          <h1 className="mb-1 text-lg font-semibold">On this day</h1>
          <p className="mb-4 text-sm text-zinc-400">
            Anime that premiered on this day in an earlier year, for a “20 years ago today” memory
            poster. Milestones (1 year, then every 5) come first. The premiere date is checked
            against the anime database when the poster is built. You review it before anything is
            posted.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <Form action="/anniversaries" className="flex gap-3">
              <input type="date" name="date" defaultValue={forDate} className="input" required />
              <button className="btn shrink-0">Show</button>
            </Form>
            {candidates.length > 0 ? (
              <form action={pickAnniversaryAction}>
                <input type="hidden" name="date" value={forDate} />
                <button
                  className="btn-primary"
                  title="The most popular milestone without a poster this year"
                >
                  Pick for me
                </button>
              </form>
            ) : null}
          </div>
        </section>

        {error ? (
          <p className="rounded border border-red-900 bg-red-950 p-3 text-sm text-red-200">
            {error}
          </p>
        ) : null}

        <section>
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            {candidates.map((c) => (
              <div
                key={c.malId}
                className="overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--panel)]"
              >
                <div className="aspect-[2/3] bg-zinc-900">
                  {c.coverUrl ? (
                    <img
                      src={c.coverUrl}
                      alt=""
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  ) : null}
                </div>
                <div className="space-y-2 p-3">
                  <p className="line-clamp-2 text-sm">{c.titleEnglish ?? c.title}</p>
                  <p className="text-xs text-zinc-400">
                    {c.years} {c.years === 1 ? 'year' : 'years'} ago · {c.startDate.year}
                    {c.format ? ` · ${c.format.replace('_', ' ')}` : ''}
                  </p>
                  <p className="flex flex-wrap gap-2 text-xs">
                    {c.milestone ? (
                      <span className="rounded bg-[var(--accent)] px-1.5 py-0.5 font-medium text-black">
                        Milestone
                      </span>
                    ) : null}
                    {posted.has(c.malId) ? (
                      <span className="text-zinc-400">Posted this year</span>
                    ) : null}
                  </p>
                  <form action={createAnniversaryAction}>
                    <input type="hidden" name="malId" value={c.malId} />
                    <input type="hidden" name="date" value={forDate} />
                    <button className="btn w-full">Make poster</button>
                  </form>
                </div>
              </div>
            ))}
            {!error && candidates.length === 0 ? (
              <p className="col-span-full text-sm text-zinc-400">
                No popular anime premiered on this day in an earlier year. Try another date.
              </p>
            ) : null}
          </div>
        </section>

        <section>
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-zinc-400">
            Recent anniversary posters
          </h2>
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            {recent.map((post) => (
              <Link
                key={post.id}
                href={`/posts/${post.id}`}
                className="overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--panel)] hover:border-zinc-500"
              >
                <div className="aspect-[4/5] bg-zinc-900">
                  {post.posterPath ? (
                    <img
                      src={`/api/posters/${post.id}?v=${post.updatedAt.getTime()}`}
                      alt=""
                      className="h-full w-full object-cover"
                    />
                  ) : null}
                </div>
                <div className="space-y-1 p-3">
                  <StatusBadge status={post.status} />
                  <p className="line-clamp-2 text-sm">
                    {anniversaryLabel(post.anniversary) ?? 'Anime anniversary'}
                  </p>
                </div>
              </Link>
            ))}
            {recent.length === 0 ? (
              <p className="col-span-full text-sm text-zinc-400">No anniversary posters yet.</p>
            ) : null}
          </div>
        </section>
      </main>
    </>
  );
}
