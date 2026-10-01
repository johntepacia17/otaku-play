import { getSettings } from '@otakuplay/core/settings';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { AutoRefresh } from '@/components/AutoRefresh';
import { Nav } from '@/components/Nav';
import { PostEditor } from '@/components/PostEditor';
import { StatusBadge } from '@/components/StatusBadge';
import { getCanva } from '@/lib/canva';
import { db } from '@/lib/services';

export const dynamic = 'force-dynamic';

export default async function PostPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const post = await db().post.findUnique({
    where: { id },
    include: {
      newsItem: true,
      candidates: { orderBy: { width: 'desc' } },
      runs: { orderBy: { createdAt: 'desc' }, take: 1 },
    },
  });
  if (!post) notFound();

  const brand = await getSettings(db());
  const run = post.runs[0];
  const canva = getCanva();
  const canvaConnected = canva ? await canva.service.isConnected() : false;
  const busy = ['GENERATING', 'PUBLISHING', 'APPROVED'].includes(post.status);

  return (
    <>
      <Nav />
      <AutoRefresh active={busy} />
      <main className="mx-auto max-w-6xl p-4">
        <Link href="/posts" className="text-sm text-zinc-400 hover:text-white">
          ← All posts
        </Link>
        <div className="mb-4 mt-2 flex items-center gap-3">
          <StatusBadge status={post.status} />
          <a
            href={post.newsItem.link}
            target="_blank"
            rel="noreferrer"
            className="font-medium hover:underline"
          >
            {post.newsItem.title}
          </a>
        </div>
        {post.error ? (
          <p className="mb-4 rounded border border-red-900 bg-red-950 p-3 text-sm text-red-200">
            {post.error}
          </p>
        ) : null}

        <PostEditor
          key={post.updatedAt.getTime()}
          postId={post.id}
          status={post.status}
          hasPoster={!!post.posterPath}
          posterVersion={post.updatedAt.getTime()}
          fbPostId={post.fbPostId}
          canva={{ enabled: !!canva, connected: canvaConnected, designUrl: post.canvaDesignUrl }}
          brand={brand}
          candidates={post.candidates.map((c) => ({
            id: c.id,
            url: c.url,
            width: c.width,
            height: c.height,
            source: c.source,
          }))}
          initial={{
            tag: post.tag,
            headline: post.headline ?? '',
            highlight: post.highlight ?? '',
            subtitle: post.subtitle ?? '',
            caption: post.caption ?? '',
            hashtags: post.hashtags.join(' '),
            imageUrl: post.imageUrl ?? '',
            imageCredit: post.imageCredit ?? '',
            focusX: String(post.focusX),
            focusY: String(post.focusY),
            zoom: String(post.zoom),
          }}
          imageSize={
            post.imageWidth && post.imageHeight
              ? { width: post.imageWidth, height: post.imageHeight }
              : null
          }
        />

        {run ? (
          <p className="mt-6 text-xs text-zinc-500">
            Last agent run: {run.model} · {run.inputTokens.toLocaleString()} in /{' '}
            {run.outputTokens.toLocaleString()} out tokens · {(run.durationMs / 1000).toFixed(1)}s
          </p>
        ) : null}
      </main>
    </>
  );
}
