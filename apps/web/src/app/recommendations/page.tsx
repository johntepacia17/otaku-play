import {
  createAnimeLookup,
  parseMalAnimeId,
  postedPicks,
  recommendationLabel,
  type AnimeDetails,
  type AnimeSearchHit,
  type RecommendationEntry,
} from '@otakuplay/core/recommendations';
import Form from 'next/form';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createRecommendationAction } from '@/app/actions';
import { Nav } from '@/components/Nav';
import { StatusBadge } from '@/components/StatusBadge';
import { db, env } from '@/lib/services';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Recommendations · OtakuPlay Studio' };

const MAX_RECOMMENDATIONS = 12;

interface Lookup {
  search: AnimeSearchHit[] | null;
  liked: AnimeDetails | null;
  recs: RecommendationEntry[];
  posted: Set<number>;
  error: string | null;
}

/** Everything the page needs from MyAnimeList; a MyAnimeList outage becomes a message instead of a crashed page. */
async function lookUp(q: string, likedMalId: number | null): Promise<Lookup> {
  const result: Lookup = { search: null, liked: null, recs: [], posted: new Set(), error: null };
  const lookup = createAnimeLookup({ malClientId: env().MAL_CLIENT_ID || undefined });
  try {
    if (likedMalId) {
      // One request after another: the clients throttle per call, not across parallel ones.
      result.liked = await lookup.anime(likedMalId);
      if (!result.liked) {
        result.error = `No anime found with id ${likedMalId}.`;
        return result;
      }
      result.recs = (await lookup.recommendations(likedMalId)).slice(0, MAX_RECOMMENDATIONS);
      result.posted = await postedPicks(db(), likedMalId);
    } else if (q) {
      result.search = await lookup.searchAnime(q);
    }
  } catch (error) {
    result.error = `The anime database is not answering right now (${error instanceof Error ? error.message : 'unknown error'}). Try again in a minute.`;
  }
  return result;
}

export default async function RecommendationsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; liked?: string }>;
}) {
  const { q = '', liked } = await searchParams;
  const query = q.trim();

  // A pasted MyAnimeList link or id skips the search.
  const pastedId = query ? parseMalAnimeId(query) : null;
  if (pastedId) redirect(`/recommendations?liked=${pastedId}`);

  const likedMalId = liked ? parseMalAnimeId(liked) : null;
  const { search, liked: likedAnime, recs, posted, error } = await lookUp(query, likedMalId);
  const recent = await db().post.findMany({
    where: { template: 'RECOMMENDATION' },
    orderBy: { createdAt: 'desc' },
    take: 12,
  });

  return (
    <>
      <Nav />
      <main className="mx-auto max-w-6xl space-y-8 p-4">
        <section>
          <h1 className="mb-1 text-lg font-semibold">Anime recommendation poster</h1>
          <p className="mb-4 text-sm text-zinc-400">
            “If you liked… you might like…”. Search for the anime the viewer already likes, then
            choose one of the titles fans recommend for it. The poster shows both titles with their
            score and year; the caption gets a short synopsis. You review it before anything is
            posted.
          </p>
          <Form action="/recommendations" className="flex max-w-2xl gap-3">
            <input
              name="q"
              defaultValue={query}
              placeholder="Title, MyAnimeList link or id"
              className="input"
              required
            />
            <button className="btn-primary shrink-0">Search</button>
          </Form>
        </section>

        {error ? (
          <p className="rounded border border-red-900 bg-red-950 p-3 text-sm text-red-200">
            {error}
          </p>
        ) : null}

        {search ? (
          <section>
            <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-zinc-400">
              If you liked… (choose the anime)
            </h2>
            <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
              {search.map((hit) => (
                <Link
                  key={hit.malId}
                  href={`/recommendations?liked=${hit.malId}`}
                  className="overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--panel)] hover:border-zinc-500"
                >
                  <Cover url={hit.coverUrl} />
                  <div className="space-y-1 p-3">
                    <p className="line-clamp-2 text-sm">{hit.titleEnglish ?? hit.title}</p>
                    <p className="text-xs text-zinc-400">
                      {[hit.year, hit.type, hit.score ? `★ ${hit.score.toFixed(2)}` : null]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </div>
                </Link>
              ))}
              {search.length === 0 ? (
                <p className="col-span-full text-sm text-zinc-400">No anime found for “{query}”.</p>
              ) : null}
            </div>
          </section>
        ) : null}

        {likedAnime ? (
          <section>
            <div className="mb-4 flex items-center gap-4">
              <div className="w-16 shrink-0 overflow-hidden rounded">
                <Cover url={likedAnime.coverUrl} />
              </div>
              <div>
                <p className="text-xs uppercase tracking-wide text-zinc-400">If you liked</p>
                <a
                  href={likedAnime.url}
                  target="_blank"
                  rel="noreferrer"
                  className="font-medium hover:underline"
                >
                  {likedAnime.titleEnglish ?? likedAnime.title}
                </a>
                <p className="text-xs text-zinc-400">
                  {[
                    likedAnime.year,
                    likedAnime.type,
                    likedAnime.score ? `★ ${likedAnime.score.toFixed(2)}` : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
              {recs.length > 0 ? (
                <form action={createRecommendationAction} className="ml-auto">
                  <input type="hidden" name="liked" value={likedAnime.malId} />
                  <button
                    className="btn"
                    title="Uses the most-recommended anime without a poster yet"
                  >
                    Pick for me
                  </button>
                </form>
              ) : null}
            </div>

            <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-zinc-400">
              …then you might like (recommended by other fans)
            </h2>
            <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
              {recs.map((rec) => (
                <div
                  key={rec.malId}
                  className="overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--panel)]"
                >
                  <Cover url={rec.coverUrl} />
                  <div className="space-y-2 p-3">
                    <p className="line-clamp-2 text-sm">{rec.title}</p>
                    <p className="text-xs text-zinc-400">
                      {rec.votes.toLocaleString('en-US')} {rec.votes === 1 ? 'user' : 'users'}
                      {posted.has(rec.malId) ? ' · Posted before' : ''}
                    </p>
                    <form action={createRecommendationAction}>
                      <input type="hidden" name="liked" value={likedAnime.malId} />
                      <input type="hidden" name="pick" value={rec.malId} />
                      <button className="btn w-full">Make poster</button>
                    </form>
                  </div>
                </div>
              ))}
              {!error && recs.length === 0 ? (
                <p className="col-span-full text-sm text-zinc-400">
                  There are no recommendations for this anime yet. Try a more popular title.
                </p>
              ) : null}
            </div>
          </section>
        ) : null}

        <section>
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-zinc-400">
            Recent recommendations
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
                    {recommendationLabel(post.recommendation) ?? 'Anime recommendation'}
                  </p>
                </div>
              </Link>
            ))}
            {recent.length === 0 ? (
              <p className="col-span-full text-sm text-zinc-400">No recommendation posters yet.</p>
            ) : null}
          </div>
        </section>
      </main>
    </>
  );
}

function Cover({ url }: { url: string | null }) {
  return (
    <div className="aspect-[2/3] bg-zinc-900">
      {url ? (
        <img src={url} alt="" referrerPolicy="no-referrer" className="h-full w-full object-cover" />
      ) : null}
    </div>
  );
}
