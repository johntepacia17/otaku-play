import { anniversaryLabel } from '@otakuplay/core/anniversaries';
import { curatedListLabel } from '@otakuplay/core/curated-lists';
import { memeLabel } from '@otakuplay/core/memes';
import { countFinishedPosts, countReclaimablePosts, isDeletable } from '@otakuplay/core/posts';
import { recommendationLabel } from '@otakuplay/core/recommendations';
import Link from 'next/link';
import { AutoRefresh } from '@/components/AutoRefresh';
import { ClearPublishedButton } from '@/components/ClearPublishedButton';
import { DeleteFinishedButton, DeletePostButton } from '@/components/DeletePostButtons';
import { LocalTime } from '@/components/LocalTime';
import { Nav } from '@/components/Nav';
import { StatusBadge } from '@/components/StatusBadge';
import { db } from '@/lib/services';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Posts · OtakuPlay Studio' };

const IN_PROGRESS = ['GENERATING', 'PUBLISHING', 'APPROVED'];

export default async function PostsPage() {
  const reclaimable = await countReclaimablePosts(db());
  const finished = await countFinishedPosts(db());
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
        <div className="mb-4 flex items-center justify-between">
          <h1 className="text-lg font-semibold">Posts</h1>
          <div className="flex gap-2">
            <ClearPublishedButton count={reclaimable} />
            <DeleteFinishedButton count={finished} />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          {posts.map((post) => (
            <div key={post.id} className="relative">
              <Link
                href={`/posts/${post.id}`}
                className="block overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--panel)] hover:border-zinc-500"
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
                  {post.status === 'SCHEDULED' && post.scheduledFor ? (
                    <p className="text-xs text-violet-300">
                      Goes live <LocalTime iso={post.scheduledFor.toISOString()} />
                    </p>
                  ) : null}
                  <p className="line-clamp-2 text-sm">
                    {post.template === 'CURATED_LIST'
                      ? (curatedListLabel(post.headline, post.curatedList) ?? 'Anime list')
                      : post.template === 'MEME'
                        ? `${post.headline ?? 'Anime meme'} · ${memeLabel(post.meme) ?? ''}`
                        : post.template === 'ANNIVERSARY'
                          ? (anniversaryLabel(post.anniversary) ?? 'Anime anniversary')
                          : post.template === 'RECOMMENDATION'
                            ? (recommendationLabel(post.recommendation) ?? 'Anime recommendation')
                            : (post.headline ??
                              post.newsItem?.title ??
                              (post.template === 'UPCOMING'
                                ? 'Upcoming season'
                                : 'Season ranking'))}
                  </p>
                </div>
              </Link>
              {isDeletable(post.status) ? (
                <DeletePostButton
                  postId={post.id}
                  published={post.status === 'PUBLISHED'}
                  className="absolute right-2 top-2 rounded bg-black/70 px-2 py-0.5 text-xs text-red-300 hover:bg-red-900 hover:text-white"
                />
              ) : null}
            </div>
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
