import Anthropic from '@anthropic-ai/sdk';
import { PosterAgent } from '@otakuplay/core/agent';
import { getEnv, createLogger, type Env } from '@otakuplay/core/config';
import { AnniversaryService } from '@otakuplay/core/anniversaries';
import { CuratedListService } from '@otakuplay/core/curated-lists';
import { AniListClient, JikanClient } from '@otakuplay/core/images';
import { ArticleScraper, NewsService, RssClient } from '@otakuplay/core/news';
import { PostService } from '@otakuplay/core/posts';
import { RankingService, createRelationSource, createSeasonSource } from '@otakuplay/core/rankings';
import { UpcomingService } from '@otakuplay/core/upcoming';
import { RecommendationService, createAnimeLookup } from '@otakuplay/core/recommendations';
import { FacebookClient } from '@otakuplay/core/publish';
import { PosterRenderer } from '@otakuplay/core/render';
import { LocalDiskStorage } from '@otakuplay/core/storage';
import { createPrismaClient } from '@otakuplay/db';

/** Composition root: builds every service once with its dependencies. */
export function buildContainer(env: Env = getEnv()) {
  const log = createLogger('worker');
  const db = createPrismaClient(env.DATABASE_URL);

  const news = new NewsService(db, new RssClient(), new ArticleScraper(), log);
  const renderer = new PosterRenderer({
    appUrl: env.APP_URL,
    secret: env.RENDER_SECRET,
    // Local dev renders with the installed Chrome; containers use Playwright's bundled Chromium.
    channel: env.NODE_ENV === 'production' ? undefined : 'chrome',
  });
  // Without an API key the app still ingests and renders; posters come from Claude Code (/make-poster).
  const agent = env.ANTHROPIC_API_KEY
    ? new PosterAgent({
        client: new Anthropic({ apiKey: env.ANTHROPIC_API_KEY }),
        model: env.ANTHROPIC_MODEL,
        anilist: new AniListClient(),
        jikan: new JikanClient(),
        log,
      })
    : undefined;
  const facebook = new FacebookClient({
    pageId: env.FB_PAGE_ID,
    accessToken: env.FB_PAGE_ACCESS_TOKEN,
    graphVersion: env.FB_GRAPH_VERSION,
    dryRun: env.FB_DRY_RUN,
  });
  const posts = new PostService({
    db,
    news,
    agent,
    renderer,
    storage: new LocalDiskStorage(env.STORAGE_DIR),
    facebook,
    log,
  });

  const rankings = new RankingService({
    db,
    source: createSeasonSource({ malClientId: env.MAL_CLIENT_ID || undefined, log }),
    relations: createRelationSource({ malClientId: env.MAL_CLIENT_ID || undefined, log }),
    posts,
    log,
  });

  const upcoming = new UpcomingService({
    db,
    source: createSeasonSource({ malClientId: env.MAL_CLIENT_ID || undefined, log }),
    art: new AniListClient(),
    posts,
    log,
  });

  const recommendations = new RecommendationService({
    db,
    lookup: createAnimeLookup({ malClientId: env.MAL_CLIENT_ID || undefined, log }),
    posts,
    log,
  });

  const anniversaries = new AnniversaryService({
    db,
    lookup: createAnimeLookup({ malClientId: env.MAL_CLIENT_ID || undefined, log }),
    art: new AniListClient(),
    posts,
    log,
  });

  const jikan = new JikanClient();
  const curatedLists = new CuratedListService({
    db,
    pictures: (malId) => jikan.pictures(malId),
    lookup: createAnimeLookup({ malClientId: env.MAL_CLIENT_ID || undefined, log }),
    art: new AniListClient(),
    posts,
    log,
  });

  return {
    env,
    log,
    db,
    news,
    posts,
    rankings,
    upcoming,
    recommendations,
    anniversaries,
    curatedLists,
    renderer,
  };
}

export type Container = ReturnType<typeof buildContainer>;
