import { posterKey } from '@otakuplay/core/posts';
import { db, storage } from '@/lib/services';

export const dynamic = 'force-dynamic';

/** Serves the rendered PNG. Access is limited to logged-in admins by the proxy. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const post = await db().post.findUnique({ where: { id }, select: { posterPath: true } });
  if (!post?.posterPath || post.posterPath !== posterKey(id))
    return new Response('Not found', { status: 404 });
  try {
    const png = await storage().get(post.posterPath);
    return new Response(new Uint8Array(png), {
      headers: { 'Content-Type': 'image/png', 'Cache-Control': 'private, max-age=60' },
    });
  } catch {
    return new Response('Not found', { status: 404 });
  }
}
