import { posterPageKey } from '@otakuplay/core/posts';
import { db, storage } from '@/lib/services';

export const dynamic = 'force-dynamic';

/**
 * Serves the rendered PNG; `?page=n` picks one image of a list post's set (0, the default, is the cover).
 * Access is limited to logged-in admins by the proxy.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const pageIndex = Number(new URL(req.url).searchParams.get('page') ?? 0);
  const post = await db().post.findUnique({
    where: { id },
    select: { posterPath: true, posterPages: true },
  });
  if (
    !post?.posterPath ||
    post.posterPath !== posterPageKey(id, 0) ||
    !Number.isInteger(pageIndex) ||
    pageIndex < 0 ||
    pageIndex >= post.posterPages
  )
    return new Response('Not found', { status: 404 });
  try {
    const png = await storage().get(posterPageKey(id, pageIndex));
    return new Response(new Uint8Array(png), {
      headers: {
        'Content-Type': png[0] === 0xff && png[1] === 0xd8 ? 'image/jpeg' : 'image/png',
        'Cache-Control': 'private, max-age=60',
      },
    });
  } catch {
    return new Response('Not found', { status: 404 });
  }
}
