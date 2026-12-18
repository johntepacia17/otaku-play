import { parseAnniversary } from '@otakuplay/core/anniversaries';
import { parseCuratedList } from '@otakuplay/core/curated-lists';
import { memeLabel, memeSchema, parseSceneMeme } from '@otakuplay/core/memes';
import { parseRanking, seasonLabel } from '@otakuplay/core/rankings';
import { rankingPosterExtras } from '@/lib/ranking-poster';
import { parseRecommendation, type AnimeCard } from '@otakuplay/core/recommendations';
import { isDeletable } from '@otakuplay/core/posts';
import { getSettings } from '@otakuplay/core/settings';
import { listItemOf, parseUpcoming } from '@otakuplay/core/upcoming';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { AutoRefresh } from '@/components/AutoRefresh';
import { DeletePostButton } from '@/components/DeletePostButtons';
import { Nav } from '@/components/Nav';
import { PostEditor } from '@/components/PostEditor';
import { StatusBadge } from '@/components/StatusBadge';
import { getCanva } from '@/lib/canva';
import { db } from '@/lib/services';

export const dynamic = 'force-dynamic';

/** Only what the poster shows; MAL's synopsis stays on the server. */
const posterAnime = (card: AnimeCard) => ({
  displayTitle: card.displayTitle,
  title: card.title,
  year: card.year,
  type: card.type,
  episodes: card.episodes,
  score: card.score,
  coverUrl: card.coverUrl,
  genres: card.genres,
});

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
  const ranking = post.template === 'RANKING' ? parseRanking(post.ranking) : null;
  const rankingExtras = ranking ? rankingPosterExtras(ranking, post.updatedAt) : null;
  const recommendation =
    post.template === 'RECOMMENDATION' ? parseRecommendation(post.recommendation) : null;
  // Poster inputs only exist once the build job has loaded both anime.
  const recommended =
    recommendation?.liked && recommendation.pick
      ? { ...recommendation, liked: recommendation.liked, pick: recommendation.pick }
      : null;
  const anniversary = post.template === 'ANNIVERSARY' ? parseAnniversary(post.anniversary) : null;
  // Poster inputs only exist once the build job has loaded the anime.
  const anniversaryReady =
    anniversary?.anime && anniversary.premiered
      ? { ...anniversary, anime: anniversary.anime, premiered: anniversary.premiered }
      : null;
  const curated = post.template === 'CURATED_LIST' ? parseCuratedList(post.curatedList) : null;
  const upcoming = post.template === 'UPCOMING' ? parseUpcoming(post.upcoming) : null;
  const meme = post.template === 'MEME' ? memeSchema.safeParse(post.meme) : null;
  const scene = post.template === 'MEME' ? parseSceneMeme(post.meme) : null;
  const heading = meme?.success
    ? { href: meme.data.permalink, label: `Meme · ${memeLabel(meme.data)}` }
    : scene
      ? {
          href: scene.malId
            ? `https://myanimelist.net/anime/${scene.malId}`
            : `https://myanimelist.net/anime.php?q=${encodeURIComponent(scene.animeTitle)}`,
          label: `Scene meme · ${scene.animeTitle}`,
        }
      : post.newsItem
        ? { href: post.newsItem.link, label: post.newsItem.title }
        : ranking
          ? {
              href: `https://myanimelist.net/anime/season/${ranking.year}/${ranking.season}`,
              label:
                ranking.kind === 'weekly'
                  ? `Weekly ranking · Week ${ranking.week ?? 1} · ${seasonLabel(ranking)}${ranking.excludeSequels ? ' · No sequels' : ''}`
                  : `Season ranking · ${seasonLabel(ranking)}`,
            }
          : upcoming
            ? {
                href: `https://myanimelist.net/anime/season/${upcoming.year}/${upcoming.season}`,
                label: `Upcoming season · ${seasonLabel(upcoming)}`,
              }
            : recommended
              ? {
                  href: recommended.recUrl ?? recommended.pick.url,
                  label: `Recommendation · ${recommended.liked.displayTitle} → ${recommended.pick.displayTitle}`,
                }
              : anniversaryReady
                ? {
                    href: anniversaryReady.anime.url,
                    label: `On this day · ${anniversaryReady.anime.displayTitle} (${anniversaryReady.premiered.slice(0, 4)})`,
                  }
                : curated && post.headline
                  ? {
                      href: null,
                      label: `List · ${post.headline} (${curated.malIds.length} titles)`,
                    }
                  : null;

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
          {heading && !heading.href ? <span className="font-medium">{heading.label}</span> : null}
          {heading?.href ? (
            <a
              href={heading.href}
              target="_blank"
              rel="noreferrer"
              className="font-medium hover:underline"
            >
              {heading.label}
            </a>
          ) : null}
          {isDeletable(post.status) ? (
            <div className="ml-auto">
              <DeletePostButton postId={post.id} published={post.status === 'PUBLISHED'} />
            </div>
          ) : null}
        </div>
        {post.error ? (
          <p className="mb-4 rounded border border-red-900 bg-red-950 p-3 text-sm text-red-200">
            {post.error}
          </p>
        ) : null}
        {anniversaryReady && !anniversaryReady.summary ? (
          <p className="mb-4 rounded border border-amber-900 bg-amber-950 p-3 text-sm text-amber-200">
            Blurb pending. The caption has the facts only until Claude Code writes the blurb: run{' '}
            <code>/make-poster auto</code>, or{' '}
            <code>npx tsx --env-file=.env scripts/anniversary.ts pending</code>.
          </p>
        ) : null}
        {curated && curated.items.length > 0 && !curated.intro ? (
          <p className="mb-4 rounded border border-amber-900 bg-amber-950 p-3 text-sm text-amber-200">
            Intro pending. The caption is the numbered list only until Claude Code writes the intro:
            run <code>/make-poster auto</code>, or{' '}
            <code>npx tsx --env-file=.env scripts/curated-list.ts pending</code>.
          </p>
        ) : null}
        {recommended && !recommended.summary ? (
          <p className="mb-4 rounded border border-amber-900 bg-amber-950 p-3 text-sm text-amber-200">
            Synopsis pending. The caption has the facts only until Claude Code writes the summary:
            run <code>/make-poster auto</code>, or{' '}
            <code>npx tsx --env-file=.env scripts/recommend.ts pending</code>.
          </p>
        ) : null}

        <PostEditor
          key={post.updatedAt.getTime()}
          postId={post.id}
          template={post.template}
          ranking={
            ranking
              ? {
                  sourceNote: rankingExtras!.sourceNote,
                  footerNote: rankingExtras!.footerNote,
                  championBadge: rankingExtras!.championBadge,
                  items: ranking.items.map((item) => ({
                    ...rankingExtras!.itemExtras(item),
                    malId: item.malId,
                    rank: item.rank,
                    title: item.title,
                    displayTitle: item.displayTitle,
                    score: item.score,
                    coverUrl: item.coverUrl,
                    type: item.type,
                    studio: item.studio,
                  })),
                }
              : null
          }
          upcoming={
            upcoming && upcoming.items.length > 0
              ? {
                  items: upcoming.items.map((item) => ({
                    malId: item.malId,
                    ...listItemOf(item, upcoming.year),
                  })),
                }
              : null
          }
          recommendation={
            recommended
              ? {
                  liked: posterAnime(recommended.liked),
                  pick: posterAnime(recommended.pick),
                }
              : null
          }
          curatedList={
            curated && curated.items.length > 0
              ? {
                  items: curated.items.map((item) => ({
                    malId: item.malId,
                    ...posterAnime(item),
                    bannerUrl: item.bannerUrl ?? null,
                    artUrl: item.artUrl ?? null,
                  })),
                }
              : null
          }
          posterPages={post.posterPages}
          anniversary={
            anniversaryReady
              ? {
                  anime: {
                    displayTitle: anniversaryReady.anime.displayTitle,
                    title: anniversaryReady.anime.title,
                    type: anniversaryReady.anime.type,
                    episodes: anniversaryReady.anime.episodes,
                    studio: anniversaryReady.anime.studio,
                    coverUrl: anniversaryReady.anime.coverUrl,
                  },
                  premiered: anniversaryReady.premiered,
                  forDate: anniversaryReady.forDate,
                }
              : null
          }
          status={post.status}
          hasPoster={!!post.posterPath}
          posterVersion={post.updatedAt.getTime()}
          fbPostId={post.fbPostId}
          scheduledFor={post.scheduledFor?.toISOString() ?? null}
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
            titles: Object.fromEntries(
              [
                ...(ranking?.items ?? []),
                ...(curated?.items ?? []),
                ...(upcoming?.items ?? []),
              ].map((item) => [String(item.malId), item.displayTitle]),
            ),
            likedTitle: recommended?.liked.displayTitle ?? '',
            pickTitle: recommended?.pick.displayTitle ?? '',
            animeTitle: anniversaryReady?.anime.displayTitle ?? '',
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
