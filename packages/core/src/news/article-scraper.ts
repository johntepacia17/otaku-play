import * as cheerio from 'cheerio';
import { ScrapeError } from '../config/errors';
import { collapseWhitespace, toDbSafeText } from './html';
import { USER_AGENT } from './rss-client';
import type { ArticleDetails, RelatedEntry } from './types';

const MAL_ID_URL = /myanimelist\.net\/(anime|manga)\/(\d+)/;

function encodeUrl(href: string): string {
  try {
    return new URL(href).toString();
  } catch {
    return toDbSafeText(href);
  }
}

export function parseArticle(html: string): ArticleDetails {
  const $ = cheerio.load(html);
  const content = $('.news-container .content').first();
  if (content.length === 0) {
    throw new ScrapeError('Article body (.news-container .content) not found');
  }

  const imageUrls = content
    .find('img')
    .map((_, el) => $(el).attr('src'))
    .get()
    .filter((src): src is string => !!src && src.startsWith('http'));

  content.find('script, style, img').remove();
  content.find('br').replaceWith('\n');
  const bodyText = toDbSafeText(
    content.text().split('\n').map(collapseWhitespace).filter(Boolean).join('\n'),
  );

  const related: RelatedEntry[] = [];
  $('.news-related-database a').each((_, el) => {
    const href = $(el).attr('href') ?? '';
    const match = MAL_ID_URL.exec(href);
    if (!match) return;
    related.push({
      type: match[1] as 'anime' | 'manga',
      malId: Number(match[2]),
      title: toDbSafeText(collapseWhitespace($(el).text())),
      // MAL slugs can contain symbols like "☆"; percent-encode them so the link stays valid and storable.
      url: encodeUrl(href),
    });
  });

  return {
    bodyText,
    imageUrls,
    ogImage: $('meta[property="og:image"]').attr('content') ?? null,
    related,
  };
}

export class ArticleScraper {
  private lastRequestAt = 0;

  constructor(
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly minIntervalMs = 2000,
  ) {}

  async scrape(url: string): Promise<ArticleDetails> {
    await this.throttle();
    const res = await this.fetchImpl(url, {
      headers: { 'User-Agent': USER_AGENT },
      redirect: 'follow',
    });
    if (!res.ok) throw new ScrapeError(`Article ${url} responded ${res.status}`);
    return parseArticle(await res.text());
  }

  private async throttle(): Promise<void> {
    const wait = this.lastRequestAt + this.minIntervalMs - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    this.lastRequestAt = Date.now();
  }
}
