import { AutoRefresh } from '@/components/AutoRefresh';
import { Nav } from '@/components/Nav';
import { StatusBadge } from '@/components/StatusBadge';
import { db } from '@/lib/services';
import { fetchNewsAction, generatePostAction, skipNewsAction } from '../actions';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'News · OtakuPlay Studio' };

export default async function NewsPage() {
  const items = await db().newsItem.findMany({
    orderBy: { publishedAt: 'desc' },
    take: 60,
    include: { posts: { select: { id: true }, orderBy: { createdAt: 'desc' }, take: 1 } },
  });

  return (
    <>
      <Nav />
      <AutoRefresh active={items.some((i) => i.status === 'QUEUED')} />
      <main className="mx-auto max-w-6xl p-4">
        <div className="mb-4 flex items-center justify-between">
          <h1 className="text-lg font-semibold">Latest from MyAnimeList</h1>
          <form action={fetchNewsAction}>
            <button className="btn">Fetch now</button>
          </form>
        </div>

        <ul className="space-y-3">
          {items.map((item) => (
            <li
              key={item.id}
              className="flex gap-4 rounded-lg border border-[var(--border)] bg-[var(--panel)] p-3"
            >
              {item.thumbnailUrl ? (
                <img
                  src={item.thumbnailUrl}
                  alt=""
                  referrerPolicy="no-referrer"
                  className="h-24 w-24 shrink-0 rounded object-cover"
                />
              ) : (
                <div className="h-24 w-24 shrink-0 rounded bg-zinc-800" />
              )}
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <StatusBadge status={item.status} />
                  <time className="text-xs text-zinc-400">{item.publishedAt.toUTCString()}</time>
                </div>
                <a
                  href={item.link}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-1 block font-medium hover:underline"
                >
                  {item.title}
                </a>
                <p className="mt-1 line-clamp-2 text-sm text-zinc-400">{item.summary}</p>
              </div>
              <div className="flex shrink-0 flex-col gap-2">
                {item.status === 'NEW' || item.status === 'SKIPPED' ? (
                  <form action={generatePostAction}>
                    <input type="hidden" name="newsItemId" value={item.id} />
                    <button className="btn-primary w-full">Generate</button>
                  </form>
                ) : item.posts[0] ? (
                  <a href={`/posts/${item.posts[0].id}`} className="btn text-center">
                    Open post
                  </a>
                ) : null}
                {item.status === 'NEW' ? (
                  <form action={skipNewsAction}>
                    <input type="hidden" name="newsItemId" value={item.id} />
                    <button className="btn w-full">Skip</button>
                  </form>
                ) : null}
              </div>
            </li>
          ))}
          {items.length === 0 ? (
            <li className="text-sm text-zinc-400">
              No news yet. Click “Fetch now” (the worker must be running).
            </li>
          ) : null}
        </ul>
      </main>
    </>
  );
}
