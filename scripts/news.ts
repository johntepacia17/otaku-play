/**
 * News helper for Claude Code's /make-poster skill.
 *
 *   npx tsx --env-file=.env scripts/news.ts list          # ingest the MAL feed, print stories without a poster
 *   npx tsx --env-file=.env scripts/news.ts pending       # stories queued from the dashboard's Generate button
 *   npx tsx --env-file=.env scripts/news.ts worklist [N]  # ingest, then queued stories + newest N without a poster
 *   npx tsx --env-file=.env scripts/news.ts show <url>    # print the article text, related entries and images
 *   npx tsx --env-file=.env scripts/news.ts skip <url>    # mark a story as not worth a poster (leaves the queue)
 *
 * Everything except `show` needs `npm run db:dev`. `show` only needs network access.
 */
import { ArticleScraper, RssClient } from '@otakuplay/core/news';
import { getPrisma } from '@otakuplay/db';

const [command, url] = process.argv.slice(2);

if (command === 'list') {
  const db = getPrisma();
  const items = await new RssClient().fetchLatest();
  let created = 0;
  for (const item of items) {
    const exists = await db.newsItem.findUnique({
      where: { guid: item.guid },
      select: { id: true },
    });
    if (exists) continue;
    await db.newsItem.create({ data: item });
    created++;
  }
  console.log(`feed: ${items.length} stories, ${created} new\n`);

  const open = await db.newsItem.findMany({
    where: { status: 'NEW' },
    orderBy: { publishedAt: 'desc' },
    take: 20,
  });
  if (open.length === 0) console.log('No stories waiting for a poster.');
  open.forEach((n, i) => {
    console.log(`${i + 1}. ${n.title}`);
    console.log(`   ${n.publishedAt.toISOString().slice(0, 16)}  ${n.link}`);
  });
  await db.$disconnect();
} else if (command === 'pending' || command === 'worklist') {
  const db = getPrisma();
  if (command === 'worklist') {
    for (const item of await new RssClient().fetchLatest()) {
      const exists = await db.newsItem.findUnique({
        where: { guid: item.guid },
        select: { id: true },
      });
      if (!exists) await db.newsItem.create({ data: item });
    }
  }
  // Empty drafts: clicked "Generate" in the dashboard (queued) or failed for lack of an API key.
  const placeholders = await db.post.findMany({
    // Season ranking drafts are built by the worker, not by Claude Code; only news drafts have a story.
    where: { template: 'NEWS', headline: null, status: { in: ['GENERATING', 'FAILED'] } },
    include: { newsItem: true },
    orderBy: { createdAt: 'asc' },
  });
  // Ignore stories that already have a finished draft; their leftover empty drafts are just clutter.
  const finished = await db.post.findMany({
    where: { template: 'NEWS', headline: { not: null }, status: { not: 'REJECTED' } },
    select: { newsItemId: true },
  });
  const done = new Set(finished.map((p) => p.newsItemId));
  const seen = new Set<string>();
  const queued = placeholders.flatMap((p) => {
    const { newsItem } = p;
    if (!newsItem || done.has(newsItem.id) || seen.has(newsItem.id)) return [];
    seen.add(newsItem.id);
    return [newsItem];
  });
  console.log(`queued from the dashboard: ${queued.length}`);
  for (const item of queued) console.log(`- ${item.title}\n  ${item.link}`);

  if (command === 'worklist') {
    const limit = Number(url) || 3;
    const fresh = await db.newsItem.findMany({
      where: { status: 'NEW', id: { notIn: [...seen] } },
      orderBy: { publishedAt: 'desc' },
      take: limit,
    });
    console.log(`\nnewest stories without a poster (up to ${limit}):`);
    if (fresh.length === 0) console.log('none');
    for (const n of fresh) {
      console.log(`- ${n.title}\n  ${n.publishedAt.toISOString().slice(0, 16)}  ${n.link}`);
    }
  }
  await db.$disconnect();
} else if (command === 'skip' && url) {
  const db = getPrisma();
  const link = url.replace(/\?.*$/, '');
  const item = await db.newsItem.findFirst({ where: { link } });
  if (!item) throw new Error(`No stored story for ${link}`);
  await db.newsItem.update({ where: { id: item.id }, data: { status: 'SKIPPED' } });
  // Take any empty queued draft for this story out of the queue too.
  const { count } = await db.post.updateMany({
    where: { newsItemId: item.id, headline: null, status: { in: ['GENERATING', 'FAILED'] } },
    data: { status: 'REJECTED', error: 'Skipped: no suitable poster for this story.' },
  });
  console.log(`skipped: ${item.title} (${count} queued draft(s) removed)`);
  await db.$disconnect();
} else if (command === 'show' && url) {
  const article = await new ArticleScraper().scrape(url.replace(/\?.*$/, ''));
  console.log('--- BODY ---');
  console.log(article.bodyText);
  console.log('\n--- RELATED MAL ENTRIES ---');
  if (article.related.length === 0) console.log('none listed');
  for (const r of article.related) console.log(`${r.type} ${r.malId}  ${r.title}`);
  console.log('\n--- IMAGES IN ARTICLE ---');
  if (article.imageUrls.length === 0) console.log('none');
  for (const src of article.imageUrls) console.log(src);
  console.log(`\nog:image ${article.ogImage ?? 'none'}`);
} else {
  console.error(
    'Usage: news.ts list | pending | worklist [N] | show <mal-news-url> | skip <mal-news-url>',
  );
  process.exit(1);
}
