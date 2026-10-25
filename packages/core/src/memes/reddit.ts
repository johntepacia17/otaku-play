import { XMLParser } from 'fast-xml-parser';
import { ScrapeError } from '../config/errors';
import { collapseWhitespace, decodeEntities, toDbSafeText } from '../news/html';
import type { MemeCandidate } from './schema';

/** Anime meme subreddits, best first. Reddit's JSON API refuses anonymous clients; their RSS feeds don't. */
export const MEME_SUBREDDITS = ['Animemes', 'goodanimemes', 'anime_irl', 'AnimeFunny'] as const;

const USER_AGENT = 'OtakuPlayBot/0.1 (+https://www.facebook.com/otakuplay11)';
/** Reddit rate-limits anonymous feeds hard; one request every 4 s stays clear of it. */
const REQUEST_GAP_MS = 4000;

/** Image hosts that serve the original upload. Galleries, videos and GIFs are not single photos. */
const IMAGE_URL = /^https:\/\/(i\.redd\.it|i\.imgur\.com)\/[\w-]+\.(jpe?g|png)$/i;
/** Titles that mark posts we never repost. */
const BLOCKED_TITLE = /\b(nsfw|spoilers?|ifunny|9gag|repost|meta|mod post|announcement)\b/i;

interface RawEntry {
  id?: string;
  title?: string;
  author?: { name?: string };
  category?: { '@_term'?: string } | { '@_term'?: string }[];
  content?: string | { '#text'?: string };
  link?: { '@_href'?: string } | { '@_href'?: string }[];
  published?: string;
}

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  parseTagValue: false,
});

const first = <T>(value: T | T[] | undefined): T | undefined =>
  Array.isArray(value) ? value[0] : value;

/** Parses a subreddit's Atom feed into image candidates, in feed order (the feed's sort). */
export function parseSubredditFeed(xml: string): MemeCandidate[] {
  const doc = parser.parse(xml) as { feed?: { entry?: RawEntry | RawEntry[] } };
  if (!doc.feed) throw new ScrapeError('Reddit feed is not an Atom feed');
  const raw = doc.feed.entry;
  const entries = raw ? (Array.isArray(raw) ? raw : [raw]) : [];

  const candidates: MemeCandidate[] = [];
  entries.forEach((entry, index) => {
    const id = /^t3_([a-z0-9]+)$/.exec(entry.id ?? '')?.[1];
    const permalink = first(entry.link)?.['@_href'];
    const subreddit = first(entry.category)?.['@_term'];
    const author = entry.author?.name?.replace(/^\/u\//, '');
    // The parser has already decoded one level of entities, so this is the entry's HTML.
    const html =
      typeof entry.content === 'string' ? entry.content : (entry.content?.['#text'] ?? '');
    // The "[link]" anchor points at what was submitted: the image itself for a plain image post.
    const link = /<a href="([^"]+)">\[link\]<\/a>/.exec(html)?.[1]?.replace(/&amp;/g, '&');
    const title = toDbSafeText(collapseWhitespace(decodeEntities(entry.title ?? '')));
    if (!id || !permalink || !subreddit || !author || !link || !entry.published) return;
    if (!IMAGE_URL.test(link) || BLOCKED_TITLE.test(title)) return;
    candidates.push({
      redditId: id,
      subreddit,
      title,
      author,
      permalink,
      imageUrl: link,
      postedAt: new Date(entry.published).toISOString(),
      rank: index + 1,
    });
  });
  return candidates;
}

export interface MemeSource {
  /** Today's most upvoted image posts of a subreddit. */
  topOfDay(subreddit: string): Promise<MemeCandidate[]>;
}

export class RedditMemeSource implements MemeSource {
  private lastRequest = 0;

  constructor(
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly sleep: (ms: number) => Promise<void> = (ms) =>
      new Promise((r) => setTimeout(r, ms)),
  ) {}

  async topOfDay(subreddit: string): Promise<MemeCandidate[]> {
    const url = `https://www.reddit.com/r/${encodeURIComponent(subreddit)}/top/.rss?t=day&limit=50`;
    for (let attempt = 1; ; attempt++) {
      const wait = this.lastRequest + REQUEST_GAP_MS - Date.now();
      if (wait > 0) await this.sleep(wait);
      this.lastRequest = Date.now();
      const res = await this.fetchImpl(url, {
        headers: { 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(20_000),
      });
      const body = res.ok ? await res.text() : '';
      // A rate-limited request answers 429, or now and then 200 with an empty body.
      if ((res.status === 429 || (res.ok && !body.trim())) && attempt < 3) {
        await this.sleep(attempt * 5000);
        continue;
      }
      if (!res.ok) throw new ScrapeError(`r/${subreddit} feed responded ${res.status}`);
      if (!body.trim()) throw new ScrapeError(`r/${subreddit} feed came back empty`);
      return parseSubredditFeed(body);
    }
  }
}
