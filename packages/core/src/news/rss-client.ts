import { XMLParser } from 'fast-xml-parser';
import { ScrapeError } from '../config/errors';
import { collapseWhitespace, decodeEntities, toDbSafeText } from './html';
import type { FeedItem } from './types';

export const MAL_NEWS_FEED_URL = 'https://myanimelist.net/rss/news.xml';
export const USER_AGENT = 'OtakuPlayBot/0.1 (+https://www.facebook.com/otakuplay11)';

interface RawItem {
  guid?: string | { '#text'?: string };
  title?: string;
  link?: string;
  description?: string;
  pubDate?: string;
  'media:thumbnail'?: string | { '@_url'?: string };
}

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  parseTagValue: false,
});

/** Strips the `?_location=rss` tracking suffix so guids/links are stable. */
function cleanUrl(url: string): string {
  const u = new URL(url);
  u.searchParams.delete('_location');
  return u.toString();
}

export function parseFeed(xml: string): FeedItem[] {
  const doc = parser.parse(xml) as { rss?: { channel?: { item?: RawItem | RawItem[] } } };
  const raw = doc.rss?.channel?.item;
  if (!raw) throw new ScrapeError('Feed contained no <item> entries');
  const items = Array.isArray(raw) ? raw : [raw];

  return items.flatMap((item): FeedItem[] => {
    const link = item.link;
    const guidRaw = typeof item.guid === 'string' ? item.guid : item.guid?.['#text'];
    if (!link || !item.title || !item.pubDate) return [];
    const thumb = item['media:thumbnail'];
    const thumbnailUrl = typeof thumb === 'string' ? thumb : (thumb?.['@_url'] ?? null);
    return [
      {
        guid: cleanUrl(guidRaw ?? link),
        title: toDbSafeText(collapseWhitespace(decodeEntities(item.title))),
        link: cleanUrl(link),
        summary: toDbSafeText(collapseWhitespace(decodeEntities(item.description ?? ''))),
        thumbnailUrl,
        publishedAt: new Date(item.pubDate),
      },
    ];
  });
}

export class RssClient {
  constructor(
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly feedUrl = MAL_NEWS_FEED_URL,
  ) {}

  async fetchLatest(): Promise<FeedItem[]> {
    const res = await this.fetchImpl(this.feedUrl, { headers: { 'User-Agent': USER_AGENT } });
    if (!res.ok) throw new ScrapeError(`MAL feed responded ${res.status}`);
    return parseFeed(await res.text());
  }
}
