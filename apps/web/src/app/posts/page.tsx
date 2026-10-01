import Link from 'next/link';
import { AutoRefresh } from '@/components/AutoRefresh';
import { Nav } from '@/components/Nav';
import { StatusBadge } from '@/components/StatusBadge';
import { db } from '@/lib/services';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Posts · OtakuPlay Studio' };

const IN_PROGRESS = ['GENERATING', 'PUBLISHING', 'APPROVED'];

export default async function PostsPage() {
  const posts = await db().post.findMany({
    orderBy: { createdAt: 'desc' },
    take: 60,
    include: { newsItem: { select: { title: true } } },
  });

  return (
    <>
      <Nav />
      <AutoRefresh active={posts.some((p) => IN_PROGRESS.includes(p.status))} />
      <main className="mx-auto max-w-6xl p-4">
        <h1 className="mb-4 text-lg font-semibold">Posts</h1>
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          {posts.map((post) => (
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
                <p className="line-clamp-2 text-sm">{post.headline ?? post.newsItem.title}</p>
              </div>
            </Link>
          ))}
          {posts.length === 0 ? (
            <p className="col-span-full text-sm text-zinc-400">
              No posts yet. Generate one from the News page.
            </p>
          ) : null}
        </div>
      </main>
    </>
  );
}
