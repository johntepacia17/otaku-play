import { notFound } from 'next/navigation';
import { Poster } from '@otakuplay/poster-ui';
import { assertPublicUrl, fetchImage, toDataUrl } from '@otakuplay/core/images';
import { verifyRenderToken } from '@otakuplay/core/render';
import { getSettings } from '@otakuplay/core/settings';
import { db, env } from '@/lib/services';

export const dynamic = 'force-dynamic';

/** Internal page screenshotted by the worker. Protected by an HMAC token, not the admin login. */
export default async function RenderPage({
  params,
  searchParams,
}: {
  params: Promise<{ postId: string }>;
  searchParams: Promise<{ token?: string }>;
}) {
  const { postId } = await params;
  const { token } = await searchParams;
  if (!token || !verifyRenderToken(postId, token, env().RENDER_SECRET)) notFound();

  const post = await db().post.findUnique({ where: { id: postId } });
  if (!post?.imageUrl || !post.headline) notFound();

  // Inline the image so the screenshot never depends on a remote host being reachable or hotlink-friendly.
  await assertPublicUrl(post.imageUrl);
  const image = await fetchImage(post.imageUrl);
  const imageUrl = toDataUrl(image);
  const brand = await getSettings(db());

  return (
    <div style={{ width: 1080, height: 1350, margin: 0 }}>
      <style>{'html,body{margin:0;padding:0;background:#000}'}</style>
      <Poster
        imageUrl={imageUrl}
        imageSize={{ width: image.width, height: image.height }}
        focus={{ x: post.focusX, y: post.focusY, zoom: post.zoom }}
        tag={post.tag}
        headline={post.headline}
        highlight={post.highlight}
        subtitle={post.subtitle}
        brandName={brand.brandName}
        brandHandle={brand.brandHandle}
      />
    </div>
  );
}
