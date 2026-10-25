import {
  SEASONS,
  currentOrLastSeason,
  currentSeason,
  parseRanking,
  seasonLabel,
  seasonWeek,
  type Season,
} from '@otakuplay/core/rankings';
import {
  formatBroadcast,
  formatPremiere,
  nextSeason,
  parseUpcoming,
  premiereSortKey,
} from '@otakuplay/core/upcoming';
import Link from 'next/link';
import { Suspense } from 'react';
import { createRankingAction, createWeeklyRankingAction } from '@/app/actions';
import { Nav } from '@/components/Nav';
import { LocalTime } from '@/components/LocalTime';
import { StatusBadge } from '@/components/StatusBadge';
import { UpcomingPicker } from '@/components/UpcomingPicker';
import { db, env } from '@/lib/services';
import { getUpcomingSeason } from '@/lib/upcoming';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Rankings · OtakuPlay Studio' };

const SEASON_OPTIONS = [
  { value: 'winter', label: 'Winter (Jan–Mar)' },
  { value: 'spring', label: 'Spring (Apr–Jun)' },
  { value: 'summer', label: 'Summer (Jul–Sep)' },
  { value: 'fall', label: 'Fall (Oct–Dec)' },
];

export default async function RankingsPage({
  searchParams,
}: {
  searchParams: Promise<{ uyear?: string; useason?: string; refresh?: string }>;
}) {
  const query = await searchParams;
  const defaults = currentOrLastSeason(new Date());
  const airing = currentSeason(new Date());
  const week = seasonWeek(new Date());
  const upcomingDefault = nextSeason(new Date());
  const upcomingYear = Number(query.uyear) || upcomingDefault.year;
  const upcomingSeason: Season =
    SEASONS.find((s) => s === query.useason) ?? (query.uyear ? 'winter' : upcomingDefault.season);
  const refresh = query.refresh === '1';
  const source = env().MAL_CLIENT_ID ? 'the official MyAnimeList API (Jikan as backup)' : 'Jikan';
  const recent = await db().post.findMany({
    where: { template: { in: ['RANKING', 'UPCOMING'] } },
    orderBy: { createdAt: 'desc' },
    take: 12,
  });

  return (
    <>
      <Nav />
      <main className="mx-auto max-w-6xl space-y-8 p-4">
        <section>
          <h1 className="mb-1 text-lg font-semibold">Weekly ranking poster</h1>
          <p className="mb-4 text-sm text-zinc-400">
            This week&apos;s top new anime of {seasonLabel(airing)} (week {week}) by MAL score, with
            each show&apos;s change since last week. Only anime that premiered this season are
            ranked. The worker also makes one every week on its own schedule; changes are measured
            against the previous weekly draft. You review it before anything is posted.
          </p>
          <form
            action={createWeeklyRankingAction}
            className="grid max-w-3xl gap-4 sm:grid-cols-[160px_1fr]"
          >
            <label className="block text-sm">
              <span className="mb-1 block text-zinc-400">List size</span>
              <select name="size" defaultValue="10" className="input">
                <option value="10">Top 10</option>
                <option value="5">Top 5</option>
              </select>
            </label>
            <div className="space-y-2 self-end text-sm text-zinc-300">
              <label className="flex items-center gap-2">
                <input type="checkbox" name="excludeSequels" />
                Exclude sequels and spin-offs (slower: checks each anime&apos;s relations)
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" name="includeOna" />
                Include ONA (web) anime as well as TV
              </label>
            </div>
            <div className="sm:col-span-2">
              <button className="btn-primary">Create weekly ranking</button>
            </div>
          </form>
        </section>

        <section>
          <h1 className="mb-1 text-lg font-semibold">Season ranking poster</h1>
          <p className="mb-4 text-sm text-zinc-400">
            Ranks the anime that premiered in a season by MyAnimeList score and makes a poster with
            #1 as the hero. Scores come from {source}. You review it before anything is posted.
          </p>
          <form
            action={createRankingAction}
            className="grid max-w-3xl gap-4 sm:grid-cols-[120px_1fr_120px]"
          >
            <label className="block text-sm">
              <span className="mb-1 block text-zinc-400">Year</span>
              <input
                name="year"
                type="number"
                min={1990}
                max={2100}
                defaultValue={defaults.year}
                className="input"
                required
              />
            </label>
            <label className="block text-sm">
              <span className="mb-1 block text-zinc-400">Season</span>
              <select name="season" defaultValue={defaults.season} className="input">
                {SEASON_OPTIONS.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-sm">
              <span className="mb-1 block text-zinc-400">List size</span>
              <select name="size" defaultValue="10" className="input">
                <option value="10">Top 10</option>
                <option value="5">Top 5</option>
              </select>
            </label>
            <label className="flex items-center gap-2 text-sm text-zinc-300 sm:col-span-3">
              <input type="checkbox" name="includeOna" />
              Include ONA (web) anime as well as TV
            </label>
            <div className="sm:col-span-3">
              <button className="btn-primary">Create ranking poster</button>
            </div>
          </form>
        </section>

        <section>
          <h2 className="mb-1 text-lg font-semibold">Upcoming season</h2>
          <p className="mb-4 text-sm text-zinc-400">
            New TV and ONA anime of a season with their Japan premiere dates, most anticipated first
            (by MyAnimeList members). Tick 3 to 20 and make a set of images (a cover plus four anime
            per image, ordered by premiere date) posted together. Dates are MyAnimeList&apos;s and
            can change.
          </p>
          <form action="/rankings" className="mb-4 flex flex-wrap items-end gap-3">
            <label className="block text-sm">
              <span className="mb-1 block text-zinc-400">Year</span>
              <input
                name="uyear"
                type="number"
                min={1990}
                max={2100}
                defaultValue={upcomingYear}
                className="input w-28"
                required
              />
            </label>
            <label className="block text-sm">
              <span className="mb-1 block text-zinc-400">Season</span>
              <select name="useason" defaultValue={upcomingSeason} className="input">
                {SEASON_OPTIONS.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
            <button className="btn">Show season</button>
            <Link
              href={`/rankings?uyear=${upcomingYear}&useason=${upcomingSeason}&refresh=1`}
              className="btn"
            >
              Reload from source
            </Link>
          </form>
          <Suspense
            key={`${upcomingYear}-${upcomingSeason}-${refresh}`}
            fallback={
              <p className="text-sm text-zinc-400">
                Loading {seasonLabel({ year: upcomingYear, season: upcomingSeason })}… (Jikan can
                take a minute; a MyAnimeList client id in .env makes this fast)
              </p>
            }
          >
            <UpcomingSection year={upcomingYear} season={upcomingSeason} refresh={refresh} />
          </Suspense>
        </section>

        <section>
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-zinc-400">
            Recent rankings and upcoming lists
          </h2>
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            {recent.map((post) => {
              const parsed = parseRankingOrNull(post.ranking);
              const upcoming = parseUpcomingOrNull(post.upcoming);
              return (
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
                    <p className="text-sm">
                      {upcoming
                        ? `Upcoming · ${seasonLabel(upcoming)}`
                        : parsed
                          ? parsed.kind === 'weekly'
                            ? `Week ${parsed.week ?? 1} · Top ${parsed.size} · ${seasonLabel(parsed)}${parsed.excludeSequels ? ' · No sequels' : ''}`
                            : `Top ${parsed.size} · ${seasonLabel(parsed)}`
                          : 'Season ranking'}
                    </p>
                  </div>
                </Link>
              );
            })}
            {recent.length === 0 ? (
              <p className="col-span-full text-sm text-zinc-400">No ranking posters yet.</p>
            ) : null}
          </div>
        </section>
      </main>
    </>
  );
}

function parseRankingOrNull(json: unknown) {
  try {
    return parseRanking(json);
  } catch {
    return null;
  }
}

function parseUpcomingOrNull(json: unknown) {
  if (!json) return null;
  try {
    return parseUpcoming(json);
  } catch {
    return null;
  }
}

/** The season's list and the picker; streamed so a slow source never holds up the rest of the page. */
async function UpcomingSection({
  year,
  season,
  refresh,
}: {
  year: number;
  season: Season;
  refresh: boolean;
}) {
  let data: Awaited<ReturnType<typeof getUpcomingSeason>>;
  try {
    data = await getUpcomingSeason(year, season, refresh);
  } catch (error) {
    return (
      <p className="rounded border border-red-900 bg-red-950 p-3 text-sm text-red-200">
        Could not load {seasonLabel({ year, season })}:{' '}
        {error instanceof Error ? error.message : String(error)}. Jikan is often down; try again
        later or set a MyAnimeList client id (MAL_CLIENT_ID) in .env.
      </p>
    );
  }
  if (data.items.length === 0) {
    return (
      <p className="text-sm text-zinc-400">
        MyAnimeList lists no new TV or ONA anime for {seasonLabel({ year, season })} yet.
      </p>
    );
  }

  return (
    <div className="space-y-2">
      <p className="text-xs text-zinc-500">
        Source: {data.source === 'mal' ? 'MyAnimeList API' : 'Jikan'} · loaded{' '}
        <LocalTime iso={data.fetchedAt} />
      </p>
      <UpcomingPicker
        key={`${year}-${season}-${data.fetchedAt}`}
        year={year}
        season={season}
        rows={data.items.map((item) => ({
          malId: item.malId,
          displayTitle: item.displayTitle,
          title: item.title,
          coverUrl: item.coverUrl,
          type: item.type,
          premiere: formatPremiere(item.startDate),
          dateKey: premiereSortKey(item.startDate),
          broadcast: formatBroadcast(item.broadcast),
          episodes: item.episodes,
          studio: item.studio,
          members: item.members,
          url: item.url,
        }))}
      />
    </div>
  );
}
