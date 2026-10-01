import type { PrismaClient } from '@otakuplay/db';
import type { Logger } from '../config/logger';
import type { ArticleScraper } from './article-scraper';
import type { RssClient } from './rss-client';

export class NewsService {
  constructor(
    private readonly db: PrismaClient,
    private readonly rss: RssClient,
    private readonly scraper: ArticleScraper,
    private readonly log: Logger,
  ) {}

  /** Upserts feed items by guid; returns how many were new. Article bodies are fetched lazily. */
  async ingest(): Promise<{ fetched: number; created: number }> {
    const items = await this.rss.fetchLatest();
    let created = 0;
    for (const item of items) {
      const existing = await this.db.newsItem.findUnique({
        where: { guid: item.guid },
        select: { id: true },
      });
      if (existing) continue;
      await this.db.newsItem.create({ data: item });
      created++;
    }
    this.log.info({ fetched: items.length, created }, 'news ingest complete');
    return { fetched: items.length, created };
  }

  /** Fetches article body + related anime for an item if not done yet. */
  async ensureArticle(newsItemId: string) {
    const item = await this.db.newsItem.findUniqueOrThrow({ where: { id: newsItemId } });
    if (item.bodyText) return item;
    const details = await this.scraper.scrape(item.link);
    return this.db.newsItem.update({
      where: { id: item.id },
      data: {
        bodyText: details.bodyText,
        relatedAnime: details.related as unknown as object,
        thumbnailUrl: details.ogImage ?? item.thumbnailUrl,
      },
    });
  }
}
