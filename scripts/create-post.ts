/**
 * Creates a draft post from a hand-written poster spec (no Anthropic API key needed) and renders it.
 * Uses the same validation as the AI agent's `submit_poster` tool.
 *
 *   npx tsx --env-file=.env scripts/create-post.ts <mal-news-url> <spec.json>
 *
 * Requires `npm run db:dev` and `npm run dev:web` to be running.
 */
import { readFileSync } from 'node:fs';
import { normalisePosterSpec, posterSpecSchema, validatePosterSpec } from '@otakuplay/core/agent';
import { getEnv } from '@otakuplay/core/config';
import { assertPosterQuality, fetchImage } from '@otakuplay/core/images';
import { ArticleScraper, RssClient } from '@otakuplay/core/news';
import { posterKey } from '@otakuplay/core/posts';
import { PosterRenderer } from '@otakuplay/core/render';
import { LocalDiskStorage } from '@otakuplay/core/storage';
import { getPrisma } from '@otakuplay/db';

const [newsUrl, specPath] = process.argv.slice(2);
if (!newsUrl || !specPath) {
  console.error('Usage: create-post.ts <mal-news-url> <spec.json>');
  process.exit(1);
}

const env = getEnv();
const db = getPrisma();

// Validate exactly like the agent does.
const spec = normalisePosterSpec(
  posterSpecSchema.parse(JSON.parse(readFileSync(specPath, 'utf8'))),
);
const problems = validatePosterSpec(spec);
if (problems.length) throw new Error(`Spec rejected:\n- ${problems.join('\n- ')}`);
const image = await fetchImage(spec.imageUrl);
assertPosterQuality(image);
console.log(`image ok: ${image.width}x${image.height}`);

// Find (or create) the news item for this URL.
const clean = newsUrl.replace(/\?.*$/, '');
let news = await db.newsItem.findFirst({ where: { link: clean } });
if (!news) {
  const feedItem = (await new RssClient().fetchLatest()).find((i) => i.link === clean);
  if (!feedItem) throw new Error(`News item not found in the MAL feed: ${clean}`);
  news = await db.newsItem.create({ data: feedItem });
}
if (!news.bodyText) {
  const article = await new ArticleScraper().scrape(news.link);
  news = await db.newsItem.update({
    where: { id: news.id },
    data: { bodyText: article.bodyText, relatedAnime: article.related as unknown as object },
  });
}

const fields = {
  status: 'GENERATING' as const,
  error: null,
  tag: spec.tag,
  headline: spec.headline,
  highlight: spec.highlight,
  subtitle: spec.subtitle,
  caption: spec.caption,
  hashtags: spec.hashtags,
  imageUrl: spec.imageUrl,
  imageCredit: spec.imageCredit,
  imageWidth: image.width,
  imageHeight: image.height,
  focusX: spec.focus.x,
  focusY: spec.focus.y,
  zoom: spec.focus.zoom,
};
const candidate = {
  url: spec.imageUrl,
  source: 'MAL_ARTICLE' as const,
  width: image.width,
  height: image.height,
  selected: true,
};

// A story already queued from the dashboard (or failed for lack of an API key) has an empty placeholder
// draft: fill that one in instead of leaving a second, duplicate draft behind.
const placeholder = await db.post.findFirst({
  where: { newsItemId: news.id, headline: null, status: { in: ['GENERATING', 'FAILED'] } },
  orderBy: { createdAt: 'desc' },
});
const post = placeholder
  ? await db.post.update({
      where: { id: placeholder.id },
      data: { ...fields, candidates: { deleteMany: {}, create: [candidate] } },
    })
  : await db.post.create({
      data: { newsItemId: news.id, ...fields, candidates: { create: [candidate] } },
    });
if (placeholder) console.log(`filled the queued draft ${post.id}`);

const renderer = new PosterRenderer({
  appUrl: env.APP_URL,
  secret: env.RENDER_SECRET,
  channel: 'chrome',
});
const png = await renderer.render(post.id);
await renderer.close();
await new LocalDiskStorage(env.STORAGE_DIR).put(posterKey(post.id), png);
await db.post.update({
  where: { id: post.id },
  data: { status: 'READY', posterPath: posterKey(post.id) },
});
await db.newsItem.update({ where: { id: news.id }, data: { status: 'DRAFTED' } });

console.log(`post ${post.id} READY -> storage/${posterKey(post.id)}`);
console.log(`review at http://localhost:3000/posts/${post.id}`);
await db.$disconnect();
