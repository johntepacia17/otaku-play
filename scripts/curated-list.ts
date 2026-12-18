/**
 * Curated list helper for Claude Code's /make-poster skill (a hand-picked anime list: a cover poster
 * plus pages of four anime, posted together as one multi-photo Facebook post).
 *
 *   npx tsx --env-file=.env scripts/curated-list.ts search <title>                       # find anime to add
 *   npx tsx --env-file=.env scripts/curated-list.ts create "<headline>" <malId|url>...   # build + render READY posters
 *   npx tsx --env-file=.env scripts/curated-list.ts pending                              # lists still waiting for an intro
 *   npx tsx --env-file=.env scripts/curated-list.ts show <postId>                        # list, MAL synopses, current caption
 *   npx tsx --env-file=.env scripts/curated-list.ts intro <postId> <file.txt>            # store the intro, rebuild the caption
 *
 * `search` only needs network access; the rest need `npm run db:dev`, and `create` also `npm run dev:web`
 * (the posters are rendered by the dashboard's /render page). Never approves or publishes.
 */
import { readFile } from 'node:fs/promises';
import { getEnv, createLogger } from '@otakuplay/core/config';
import { AniListClient, JikanClient } from '@otakuplay/core/images';
import {
  CuratedListService,
  MAX_LIST_ITEMS,
  MIN_LIST_ITEMS,
  assertListSize,
  createCuratedListDraft,
  curatedListLabel,
  curatedListSchema,
  listPageCount,
  parseMalIdList,
  setCuratedListIntro,
} from '@otakuplay/core/curated-lists';
import { posterKey, posterPageKey } from '@otakuplay/core/posts';
import { MAX_SUMMARY_LENGTH, createAnimeLookup } from '@otakuplay/core/recommendations';
import { PosterRenderer } from '@otakuplay/core/render';
import { LocalDiskStorage } from '@otakuplay/core/storage';
import { getPrisma } from '@otakuplay/db';

const [command, first, ...rest] = process.argv.slice(2);
const lookup = createAnimeLookup({
  malClientId: process.env.MAL_CLIENT_ID || undefined,
  log: createLogger('curated-list'),
});

const facts = (a: { year: number | null; type: string | null; score: number | null }) =>
  [a.year, a.type, a.score ? `★ ${a.score.toFixed(2)}` : null].filter(Boolean).join(' · ');

function requireArg(input: string | undefined, usage: string): string {
  if (!input) {
    console.error(`Usage: ${usage}`);
    process.exit(1);
  }
  return input;
}

try {
  if (command === 'search') {
    const query = requireArg(first, 'curated-list.ts search <title>');
    const hits = await lookup.searchAnime(query);
    if (hits.length === 0) console.log(`No anime found for "${query}".`);
    for (const hit of hits) {
      console.log(`${hit.malId}  ${hit.titleEnglish ?? hit.title}  (${facts(hit)})`);
    }
  } else if (command === 'create') {
    const usage = 'curated-list.ts create "<headline>" <malId|url>... (3-20 anime, in order)';
    const headline = requireArg(first, usage);
    const malIds = parseMalIdList(rest.join(' '));
    assertListSize(malIds);

    const env = getEnv();
    const log = createLogger('curated-list');
    const db = getPrisma();
    const storage = new LocalDiskStorage(env.STORAGE_DIR);
    const renderer = new PosterRenderer({
      appUrl: env.APP_URL,
      secret: env.RENDER_SECRET,
      channel: 'chrome',
    });

    const postId = await createCuratedListDraft(db, {
      headline,
      highlight: null,
      tag: 'RECOMMENDATIONS',
      malIds,
    });
    try {
      await new CuratedListService({
        db,
        lookup,
        art: new AniListClient(),
        pictures: (malId) => new JikanClient().pictures(malId),
        posts: {
          async render(id) {
            const { curatedList } = await db.post.findUniqueOrThrow({ where: { id } });
            const pages = listPageCount(curatedListSchema.parse(curatedList).items.length);
            for (let page = 0; page < pages; page++) {
              await storage.put(posterPageKey(id, page), await renderer.render(id, page));
            }
            await db.post.update({
              where: { id },
              data: { posterPath: posterKey(id), posterPages: pages, status: 'READY', error: null },
            });
          },
        },
        log,
      }).build(postId);
      const post = await db.post.findUniqueOrThrow({ where: { id: postId } });
      if (post.status !== 'READY') {
        // Domain problems (an Rx title, a missing anime) are reported on the post instead of thrown.
        console.error(`list failed: ${post.error ?? 'unknown error'}`);
        process.exitCode = 1;
      } else {
        console.log(`post ${postId} READY: ${post.posterPages} images`);
        for (let page = 0; page < post.posterPages; page++) {
          console.log(`  storage/${posterPageKey(postId, page)}`);
        }
        console.log(`${curatedListLabel(post.headline, post.curatedList)}`);
        console.log(`review at http://localhost:3000/posts/${postId}`);
        console.log(
          `next: write the intro (see "show ${postId}"), then "intro ${postId} <file.txt>"`,
        );
      }
    } catch (error) {
      console.error(`list failed: ${error instanceof Error ? error.message : String(error)}`);
      process.exitCode = 1;
    } finally {
      await renderer.close();
      await db.$disconnect();
    }
  } else if (command === 'pending') {
    const db = getPrisma();
    const posts = await db.post.findMany({
      where: { template: 'CURATED_LIST', status: { in: ['GENERATING', 'READY', 'FAILED'] } },
      orderBy: { createdAt: 'asc' },
    });
    let waiting = 0;
    for (const post of posts) {
      const parsed = curatedListSchema.safeParse(post.curatedList);
      // Drafts the build job has not finished have nothing to introduce yet.
      if (!parsed.success || parsed.data.items.length === 0 || parsed.data.intro) continue;
      waiting++;
      console.log(
        `${post.id}  ${curatedListLabel(post.headline, post.curatedList)}  [${post.status}]`,
      );
    }
    if (waiting === 0) console.log('No list posters are waiting for an intro.');
    await db.$disconnect();
  } else if (command === 'show') {
    const postId = requireArg(first, 'curated-list.ts show <postId>');
    const db = getPrisma();
    const post = await db.post.findUniqueOrThrow({ where: { id: postId } });
    const list = curatedListSchema.parse(post.curatedList);
    if (post.template !== 'CURATED_LIST' || list.items.length === 0) {
      console.error('That post is not a built list poster.');
      process.exit(1);
    }
    console.log(`List: ${post.headline}  (${list.items.length} anime)\n`);
    list.items.forEach((item, index) => {
      console.log(`${index + 1}. ${item.displayTitle}  (${facts(item)})`);
      console.log(`   genres: ${item.genres.join(', ') || 'none listed'}`);
      console.log(
        `   MAL synopsis (reference only; never copy its wording): ${(item.synopsis ?? '(none)').slice(0, 280).replace(/\s+/g, ' ')}`,
      );
    });
    console.log(`\nIntro so far: ${list.intro ?? '(pending)'}`);
    console.log(
      `Limit: 2-4 sentences, ${MAX_SUMMARY_LENGTH} characters, no hashtags, links or "Source:" line.`,
    );
    console.log(`\nCurrent caption:\n\n${post.caption ?? '(none)'}`);
    await db.$disconnect();
  } else if (command === 'intro') {
    const postId = requireArg(first, 'curated-list.ts intro <postId> <file.txt>');
    const file = requireArg(rest[0], 'curated-list.ts intro <postId> <file.txt>');
    const db = getPrisma();
    try {
      const caption = await setCuratedListIntro(db, postId, await readFile(file, 'utf8'));
      console.log(`intro saved for ${postId}\n\n${caption}`);
      console.log(`\nreview at http://localhost:3000/posts/${postId}`);
    } catch (error) {
      console.error(`intro rejected: ${error instanceof Error ? error.message : String(error)}`);
      process.exitCode = 1;
    } finally {
      await db.$disconnect();
    }
  } else {
    console.error(
      `Usage: curated-list.ts <search|create|pending|show|intro> ... (lists take ${MIN_LIST_ITEMS}-${MAX_LIST_ITEMS} anime)`,
    );
    process.exit(1);
  }
} catch (error) {
  // A MyAnimeList or database outage should read as a message, not a stack trace.
  console.error(`curated-list failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
