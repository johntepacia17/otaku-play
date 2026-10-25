import { CURATED_LIST_TAG, curatedListLabel } from '@otakuplay/core/curated-lists';
import Link from 'next/link';
import { ListBuilder } from '@/components/ListBuilder';
import { Nav } from '@/components/Nav';
import { StatusBadge } from '@/components/StatusBadge';
import { db } from '@/lib/services';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Lists · OtakuPlay Studio' };

export default async function ListsPage() {
  const recent = await db().post.findMany({
    where: { template: 'CURATED_LIST' },
    orderBy: { createdAt: 'desc' },
    take: 12,
  });

  return (
    <>
      <Nav />
      <main className="mx-auto max-w-6xl space-y-8 p-4">
        <section>
          <h1 className="mb-1 text-lg font-semibold">Anime list poster</h1>
          <p className="mb-6 text-sm text-zinc-400">
            Pick your own anime and get a set of posters for one Facebook post: a cover with the
            list title, then pages of up to four anime showing the title, episodes, genres, year and
            MAL score. Adult-rated (Rx) titles are refused. You review it before anything is posted.
          </p>
          <ListBuilder defaultTag={CURATED_LIST_TAG} />
        </section>

        <section>
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-zinc-400">
            Recent lists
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
                    {curatedListLabel(post.headline, post.curatedList) ?? 'Anime list'}
                  </p>
                </div>
              </Link>
            ))}
            {recent.length === 0 ? (
              <p className="col-span-full text-sm text-zinc-400">No list posters yet.</p>
            ) : null}
          </div>
        </section>
      </main>
    </>
  );
}
