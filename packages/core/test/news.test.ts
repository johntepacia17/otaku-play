import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseArticle } from '../src/news/article-scraper';
import { parseFeed } from '../src/news/rss-client';

const fixture = (name: string) =>
  readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');

describe('parseFeed', () => {
  const items = parseFeed(fixture('news.xml'));

  it('parses every item in the feed', () => {
    expect(items.length).toBeGreaterThanOrEqual(10);
  });

  it('decodes double-escaped HTML entities and collapses whitespace', () => {
    for (const item of items) {
      expect(item.title).not.toMatch(/&(amp|#039|rsquo);/);
      expect(item.summary).not.toMatch(/&(amp|#039|rsquo);/);
      expect(item.title).toBe(item.title.trim());
    }
  });

  it('strips the tracking query so guids are stable', () => {
    for (const item of items) {
      expect(item.guid).not.toContain('_location');
      expect(item.link).toMatch(/^https:\/\/myanimelist\.net\/news\/\d+$/);
    }
  });

  it('reads thumbnails and publish dates', () => {
    const first = items[0]!;
    expect(first.thumbnailUrl).toMatch(/^https:\/\/cdn\.myanimelist\.net\//);
    expect(Number.isNaN(first.publishedAt.getTime())).toBe(false);
  });

  it('throws on a feed without items', () => {
    expect(() => parseFeed('<rss><channel></channel></rss>')).toThrow(/no <item>/);
  });
});

describe('parseArticle', () => {
  const article = parseArticle(fixture('article.html'));

  it('extracts the article body as plain text', () => {
    expect(article.bodyText).toContain('second season is scheduled for 2027');
    expect(article.bodyText).not.toContain('<');
  });

  it('extracts related anime and manga database entries', () => {
    expect(article.related).toContainEqual(
      expect.objectContaining({ type: 'anime', malId: 63418, title: 'Thunder 3' }),
    );
    expect(article.related.some((r) => r.type === 'manga')).toBe(true);
  });

  it('captures the og:image and in-article images', () => {
    expect(article.ogImage).toMatch(/^https:\/\/cdn\.myanimelist\.net\//);
    expect(article.imageUrls.length).toBeGreaterThan(0);
  });

  it('rejects pages that are not articles', () => {
    expect(() => parseArticle('<html><body>nope</body></html>')).toThrow(/not found/);
  });
});
