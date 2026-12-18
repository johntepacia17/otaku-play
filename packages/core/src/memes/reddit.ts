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

/**
 * A post's link without the title slug. The slug can hold any script (a Chinese title gives a Chinese slug),
 * which a WIN1252 dev database cannot store; Reddit resolves the slugless form to the same post.
 */
export const redditPermalink = (subreddit: string, redditId: string): string =>
  `https://www.reddit.com/r/${encodeURIComponent(subreddit)}/comments/${encodeURIComponent(redditId)}/`;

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
    const hasLink = Boolean(first(entry.link)?.['@_href']);
    const subreddit = first(entry.category)?.['@_term'];
    const author = entry.author?.name?.replace(/^\/u\//, '');
    // The parser has already decoded one level of entities, so this is the entry's HTML.
    const html =
      typeof entry.content === 'string' ? entry.content : (entry.content?.['#text'] ?? '');
    // The "[link]" anchor points at what was submitted: the image itself for a plain image post.
    const link = /<a href="([^"]+)">\[link\]<\/a>/.exec(html)?.[1]?.replace(/&amp;/g, '&');
    const title = toDbSafeText(collapseWhitespace(decodeEntities(entry.title ?? '')));
    if (!id || !hasLink || !subreddit || !author || !link || !entry.published) return;
    if (!IMAGE_URL.test(link) || BLOCKED_TITLE.test(title)) return;
    candidates.push({
      redditId: id,
      subreddit,
      title,
      author,
      permalink: redditPermalink(subreddit, id),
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

interface RawListing {
  data?: {
    children?: {
      data?: {
        id?: string;
        title?: string;
        author?: string;
        subreddit?: string;
        url?: string;
        created_utc?: number;
        over_18?: boolean;
        stickied?: boolean;
        is_self?: boolean;
      };
    }[];
  };
}

/** Parses an oauth.reddit.com listing (top of day) into image candidates, in listing order. */
export function parseSubredditListing(json: unknown): MemeCandidate[] {
  const children = (json as RawListing)?.data?.children;
  if (!Array.isArray(children)) throw new ScrapeError('Reddit listing is malformed');
  const candidates: MemeCandidate[] = [];
  children.forEach((child, index) => {
    const d = child.data;
    if (!d?.id || !d.subreddit || !d.author || !d.url || !d.created_utc) return;
    if (d.over_18 || d.stickied || d.is_self) return;
    const title = toDbSafeText(collapseWhitespace(d.title ?? ''));
    if (!IMAGE_URL.test(d.url) || BLOCKED_TITLE.test(title)) return;
    candidates.push({
      redditId: d.id,
      subreddit: d.subreddit,
      title,
      author: d.author,
      permalink: redditPermalink(d.subreddit, d.id),
      imageUrl: d.url,
      postedAt: new Date(d.created_utc * 1000).toISOString(),
      rank: index + 1,
    });
  });
  return candidates;
}

export interface RedditCredentials {
  clientId: string;
  clientSecret: string;
}

/** Reads REDDIT_CLIENT_ID / REDDIT_CLIENT_SECRET (a Reddit "script" app); undefined when not set. */
export const redditCredentialsFromEnv = (
  env: Record<string, string | undefined> = process.env,
): RedditCredentials | undefined =>
  env.REDDIT_CLIENT_ID && env.REDDIT_CLIENT_SECRET
    ? { clientId: env.REDDIT_CLIENT_ID, clientSecret: env.REDDIT_CLIENT_SECRET }
    : undefined;

export class RedditMemeSource implements MemeSource {
  private lastRequest = 0;
  private token?: { value: string; expiresAt: number };

  constructor(
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly sleep: (ms: number) => Promise<void> = (ms) =>
      new Promise((r) => setTimeout(r, ms)),
    private readonly credentials: RedditCredentials | undefined = redditCredentialsFromEnv(),
  ) {}

  /** App-only OAuth token (client_credentials): public reads need no Reddit password. */
  private async accessToken(creds: RedditCredentials): Promise<string> {
    if (this.token && this.token.expiresAt > Date.now() + 60_000) return this.token.value;
    const res = await this.fetchImpl('https://www.reddit.com/api/v1/access_token', {
      method: 'POST',
      headers: {
        'User-Agent': USER_AGENT,
        'Content-Type': 'application/x-www-form-urlencoded',
        Authorization: `Basic ${Buffer.from(`${creds.clientId}:${creds.clientSecret}`).toString('base64')}`,
      },
      body: 'grant_type=client_credentials',
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) throw new ScrapeError(`Reddit token request responded ${res.status}`);
    const json = (await res.json()) as { access_token?: string; expires_in?: number };
    if (!json.access_token) throw new ScrapeError('Reddit token response had no access_token');
    this.token = {
      value: json.access_token,
      expiresAt: Date.now() + (json.expires_in ?? 3600) * 1000,
    };
    return this.token.value;
  }

  private async topOfDayOAuth(
    subreddit: string,
    creds: RedditCredentials,
  ): Promise<MemeCandidate[]> {
    const token = await this.accessToken(creds);
    const url = `https://oauth.reddit.com/r/${encodeURIComponent(subreddit)}/top?t=day&limit=50&raw_json=1`;
    for (let attempt = 1; ; attempt++) {
      const wait = this.lastRequest + 1000 - Date.now();
      if (wait > 0) await this.sleep(wait);
      this.lastRequest = Date.now();
      const res = await this.fetchImpl(url, {
        headers: { 'User-Agent': USER_AGENT, Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(20_000),
      });
      if (res.status === 429 && attempt < 3) {
        await this.sleep(attempt * 5000);
        continue;
      }
      if (!res.ok) throw new ScrapeError(`r/${subreddit} API responded ${res.status}`);
      return parseSubredditListing(await res.json());
    }
  }

  async topOfDay(subreddit: string): Promise<MemeCandidate[]> {
    if (this.credentials) return this.topOfDayOAuth(subreddit, this.credentials);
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
