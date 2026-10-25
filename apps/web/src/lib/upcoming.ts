import { createSeasonSource, type Season } from '@otakuplay/core/rankings';
import { selectUpcoming, type UpcomingItem } from '@otakuplay/core/upcoming';
import { env } from '@/lib/services';

/** A season's list barely changes within hours, and Jikan is slow and rate limited: reuse it for a while. */
const TTL_MS = 6 * 60 * 60 * 1000;

interface Cached {
  at: number;
  value: { items: UpcomingItem[]; source: 'jikan' | 'mal'; fetchedAt: string };
}

// On globalThis so dev hot reloads keep the cache.
const globalForUpcoming = globalThis as unknown as { upcomingCache?: Map<string, Cached> };
const cache = (globalForUpcoming.upcomingCache ??= new Map<string, Cached>());

/** Every new TV/ONA anime of a season with premiere dates, most anticipated first. Throws when no source answers. */
export async function getUpcomingSeason(year: number, season: Season, refresh = false) {
  const key = `${year}-${season}`;
  const hit = cache.get(key);
  if (hit && !refresh && Date.now() - hit.at < TTL_MS) return hit.value;

  const source = createSeasonSource({ malClientId: env().MAL_CLIENT_ID || undefined });
  const { entries, source: sourceName } = await source.season({
    year,
    season,
    types: ['tv', 'ona'],
  });
  const value = {
    items: selectUpcoming(entries, { year, season }),
    source: sourceName,
    fetchedAt: new Date().toISOString(),
  };
  cache.set(key, { at: Date.now(), value });
  return value;
}
