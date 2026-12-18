import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { notFound } from 'next/navigation';
import {
  AnniversaryPoster,
  CuratedListCover,
  CuratedListPage,
  Poster,
  RankingPoster,
  RecommendationPoster,
  type CuratedListPosterItem,
} from '@otakuplay/poster-ui';
import { parseAnniversary } from '@otakuplay/core/anniversaries';
import {
  LIST_PAGE_SIZE,
  UPCOMING_PAGE_SIZE,
  listPageCount,
  pageItems,
  parseCuratedList,
} from '@otakuplay/core/curated-lists';
import { assertPublicUrl, fetchImage, readImageSize, toDataUrl } from '@otakuplay/core/images';
import { parseRanking } from '@otakuplay/core/rankings';
import { parseRecommendation } from '@otakuplay/core/recommendations';
import { verifyRenderToken } from '@otakuplay/core/render';
import { listItemOf, parseUpcoming } from '@otakuplay/core/upcoming';
import { getSettings } from '@otakuplay/core/settings';
import { rankingPosterExtras } from '@/lib/ranking-poster';
import { db, env } from '@/lib/services';

export const dynamic = 'force-dynamic';

/** Hand-picked high-res art kept on disk (`storage://art/<file>`), for stills with no public URL. */
const LOCAL_ART = 'storage://art/';

async function inlineLocalArt(url: string) {
  const name = url.slice(LOCAL_ART.length);
  if (!/^[\w.-]+\.(png|jpe?g|webp)$/i.test(name)) return null;
  const data = await readFile(join(env().STORAGE_DIR, 'art', name));
  const type = /\.png$/i.test(name) ? 'image/png' : /\.webp$/i.test(name) ? 'image/webp' : 'image/jpeg';
  return { dataUrl: toDataUrl({ data, contentType: type }), ...readImageSize(data) };
}

/** Inlines an image as a data URL so the screenshot never depends on a remote host. Null when it cannot be fetched. */
async function inlineImage(url: string | null) {
  if (!url) return null;
  try {
    if (url.startsWith(LOCAL_ART)) return await inlineLocalArt(url);
    await assertPublicUrl(url);
    const image = await fetchImage(url);
    return { dataUrl: toDataUrl(image), width: image.width, height: image.height };
  } catch {
    return null;
  }
}

/** Internal page screenshotted by the worker. Protected by an HMAC token, not the admin login. */
export default async function RenderPage({
  params,
  searchParams,
}: {
  params: Promise<{ postId: string }>;
  searchParams: Promise<{ token?: string; page?: string }>;
}) {
  const { postId } = await params;
  const { token, page } = await searchParams;
  if (!token || !verifyRenderToken(postId, token, env().RENDER_SECRET)) notFound();

  const post = await db().post.findUnique({ where: { id: postId } });
  if (!post?.imageUrl || !post.headline) notFound();
  const brand = await getSettings(db());

  // Lists and upcoming-season sets are the same multi-image layout: a cover, then one full page per anime (upcoming: pages of four cards).
  // An upcoming card shows the premiere date where a list card shows the MAL score.
  if (post.template === 'CURATED_LIST' || post.template === 'UPCOMING') {
    const listItems: CuratedListPosterItem[] =
      post.template === 'UPCOMING'
        ? (() => {
            const upcoming = parseUpcoming(post.upcoming);
            return upcoming.items.map((item) => listItemOf(item, upcoming.year));
          })()
        : parseCuratedList(post.curatedList).items;
    if (listItems.length === 0) notFound();
    // Image 0 is the cover; image N shows the anime from (N-1)*LIST_PAGE_SIZE on.
    const pageIndex = Number(page ?? 0);
    const pageSize = post.template === 'UPCOMING' ? UPCOMING_PAGE_SIZE : LIST_PAGE_SIZE;
    const pageCount = listPageCount(listItems.length, pageSize);
    if (!Number.isInteger(pageIndex) || pageIndex < 0 || pageIndex >= pageCount) notFound();

    const shown =
      pageIndex === 0
        ? []
        : pageItems(listItems, pageIndex, pageSize);
    // The cover shows only covers; list pages also need each card's banner.
    const [hero, covers, banners, arts] = await Promise.all([
      inlineImage(post.imageUrl),
      Promise.all(shown.map((item) => inlineImage(item.coverUrl))),
      Promise.all(
        shown.map((item) => (pageIndex === 0 ? null : inlineImage(item.bannerUrl ?? null))),
      ),
      Promise.all(
        shown.map((item) => (pageIndex === 0 ? null : inlineImage(item.artUrl ?? null))),
      ),
    ]);
    const art = {
      heroImageUrl: hero?.dataUrl ?? null,
      heroImageSize: hero ? { width: hero.width, height: hero.height } : null,
      focus: { x: post.focusX, y: post.focusY, zoom: post.zoom },
      brandName: brand.brandName,
      brandHandle: brand.brandHandle,
    };

    return (
      <div style={{ width: 1080, height: 1350, margin: 0 }}>
        <style>{'html,body{margin:0;padding:0;background:#000}'}</style>
        {pageIndex === 0 ? (
          <CuratedListCover
            {...art}
            tag={post.tag}
            headline={post.headline}
            highlight={post.highlight}
            total={listItems.length}
          />
        ) : (
          <CuratedListPage
            {...art}
            tag={post.tag}
            listTitle={post.headline}
            items={shown.map((item, index) => ({
              ...item,
              coverUrl: covers[index]?.dataUrl ?? null,
              bannerUrl: banners[index]?.dataUrl ?? null,
              artUrl: arts[index]?.dataUrl ?? null,
            }))}
            firstNumber={(pageIndex - 1) * pageSize + 1}
            layout={post.template === 'UPCOMING' ? 'rows' : 'full'}
            total={listItems.length}
            position={pageIndex + 1}
            pageCount={pageCount}
          />
        )}
      </div>
    );
  }

  if (post.template === 'RANKING') {
    const ranking = parseRanking(post.ranking);
    if (ranking.items.length === 0) notFound();

    // Fetch the hero art and every cover in parallel; a cover that fails shows a placeholder, not an error.
    const [hero, covers] = await Promise.all([
      inlineImage(post.imageUrl),
      Promise.all(ranking.items.map((item) => inlineImage(item.coverUrl))),
    ]);
    const extras = rankingPosterExtras(ranking, new Date());

    return (
      <div style={{ width: 1080, height: 1350, margin: 0 }}>
        <style>{'html,body{margin:0;padding:0;background:#000}'}</style>
        <RankingPoster
          heroImageUrl={hero?.dataUrl ?? null}
          heroImageSize={hero ? { width: hero.width, height: hero.height } : null}
          focus={{ x: post.focusX, y: post.focusY, zoom: post.zoom }}
          tag={post.tag}
          headline={post.headline}
          highlight={post.highlight}
          items={ranking.items.map((item, index) => ({
            ...item,
            ...extras.itemExtras(item),
            coverUrl: covers[index]?.dataUrl ?? null,
          }))}
          sourceNote={extras.sourceNote}
          footerNote={extras.footerNote}
          championBadge={extras.championBadge}
          brandName={brand.brandName}
          brandHandle={brand.brandHandle}
        />
      </div>
    );
  }

  if (post.template === 'ANNIVERSARY') {
    const { anime, premiered, forDate } = parseAnniversary(post.anniversary);
    if (!anime || !premiered) notFound();

    const [hero, cover] = await Promise.all([
      inlineImage(post.imageUrl),
      inlineImage(anime.coverUrl),
    ]);

    return (
      <div style={{ width: 1080, height: 1350, margin: 0 }}>
        <style>{'html,body{margin:0;padding:0;background:#000}'}</style>
        <AnniversaryPoster
          heroImageUrl={hero?.dataUrl ?? null}
          heroImageSize={hero ? { width: hero.width, height: hero.height } : null}
          focus={{ x: post.focusX, y: post.focusY, zoom: post.zoom }}
          tag={post.tag}
          headline={post.headline}
          highlight={post.highlight}
          anime={{ ...anime, coverUrl: cover?.dataUrl ?? null }}
          premiered={premiered}
          forDate={forDate}
          brandName={brand.brandName}
          brandHandle={brand.brandHandle}
        />
      </div>
    );
  }

  if (post.template === 'RECOMMENDATION') {
    const { liked, pick } = parseRecommendation(post.recommendation);
    if (!liked || !pick) notFound();

    const [hero, likedCover, pickCover] = await Promise.all([
      inlineImage(post.imageUrl),
      inlineImage(liked.coverUrl),
      inlineImage(pick.coverUrl),
    ]);

    return (
      <div style={{ width: 1080, height: 1350, margin: 0 }}>
        <style>{'html,body{margin:0;padding:0;background:#000}'}</style>
        <RecommendationPoster
          heroImageUrl={hero?.dataUrl ?? null}
          heroImageSize={hero ? { width: hero.width, height: hero.height } : null}
          focus={{ x: post.focusX, y: post.focusY, zoom: post.zoom }}
          tag={post.tag}
          headline={post.headline}
          highlight={post.highlight}
          liked={{ ...liked, coverUrl: likedCover?.dataUrl ?? null }}
          pick={{ ...pick, coverUrl: pickCover?.dataUrl ?? null }}
          brandName={brand.brandName}
          brandHandle={brand.brandHandle}
        />
      </div>
    );
  }

  // Inline the image so the screenshot never depends on a remote host being reachable or hotlink-friendly.
  await assertPublicUrl(post.imageUrl);
  const image = await fetchImage(post.imageUrl);
  const imageUrl = toDataUrl(image);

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
