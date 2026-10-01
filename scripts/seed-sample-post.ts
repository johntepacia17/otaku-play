/**
 * Dev helper: seeds a READY post (as if the agent had produced it) and renders its poster through the
 * real renderer + storage. Lets you try the review screen without an Anthropic key.
 * Requires `npm run db:dev` and `npm run dev:web`.
 */
import { getEnv } from '@otakuplay/core/config';
import { posterKey } from '@otakuplay/core/posts';
import { PosterRenderer } from '@otakuplay/core/render';
import { LocalDiskStorage } from '@otakuplay/core/storage';
import { getPrisma } from '@otakuplay/db';

const env = getEnv();
const db = getPrisma();

const news = await db.newsItem.findFirstOrThrow({ orderBy: { publishedAt: 'desc' } });
const imageUrl =
  process.argv[2] ??
  'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx154587-qQTzQnEJJ3oB.jpg';

const post = await db.post.create({
  data: {
    newsItemId: news.id,
    status: 'GENERATING',
    tag: 'NEWS',
    headline: 'FRIEREN SEASON 2 RELEASES NEW KEY VISUAL AND TRAILER',
    highlight: 'SEASON 2',
    subtitle: 'The journey continues with a new chapter this fall',
    caption:
      'Frieren: Beyond Journey’s End returns with a new key visual and trailer. Source: MyAnimeList',
    hashtags: ['#Frieren', '#anime', '#Season2'],
    imageUrl,
    imageCredit: 'AniList',
    candidates: {
      create: [{ url: imageUrl, source: 'ANILIST', width: 460, height: 649, selected: true }],
    },
  },
});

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
console.log(`seeded post ${post.id}: http://localhost:3000/posts/${post.id}`);
await db.$disconnect();
