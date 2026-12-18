/**
 * Scene memes for Claude Code's /make-poster skill ("scene" mode): 3-6 subtitled screenshots of an airing
 * anime, saved by the user into storage/scenes/inbox/<folder>/, stacked into one collage with thin blue
 * borders on a background colour taken from the stills. The caption is "<hook>\nSource: <anime title>".
 *
 *   npx tsx --env-file=.env scripts/scene-meme.ts airing [N]                  # shows airing now (not memed lately first)
 *   npx tsx --env-file=.env scripts/scene-meme.ts fetch <folder> <url>...      # download screenshots found on the web
 *   npx tsx --env-file=.env scripts/scene-meme.ts pending                      # inbox folders and their screenshots
 *   npx tsx --env-file=.env scripts/scene-meme.ts search <title>               # MAL id, and whether it airs now
 *   npx tsx --env-file=.env scripts/scene-meme.ts preview <folder> <spec.json> # collage only, no post
 *   npx tsx --env-file=.env scripts/scene-meme.ts create <folder> <spec.json>  # READY draft; folder moves to used/
 *   npx tsx --env-file=.env scripts/scene-meme.ts line <postId> <line.txt>     # change the hook line
 *   npx tsx --env-file=.env scripts/scene-meme.ts list                         # recent scene memes
 *
 * spec.json: { "animeTitle": "...", "malId": 12345, "line": "Yes ma'am",
 *              "files": ["01.png", "02.png", "03.png", "04.png"], "layout": [[0], [1], [2, 3]] }
 * `layout` lists rows top to bottom, 1 or 2 screenshots each, as indexes into `files`.
 * Screenshots are cropped to fill their tile, never edited to hide a watermark. Never approves or publishes.
 */
import { mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { getEnv } from '@otakuplay/core/config';
import { JikanClient, fetchImage } from '@otakuplay/core/images';
import {
  MAX_MEME_LINE_LENGTH,
  MIN_SCENE_WIDTH,
  buildSceneCaption,
  buildSceneCollage,
  checkSceneMemeInput,
  createSceneMemePost,
  parseSceneMeme,
  setMemeLine,
  type SceneMemeInput,
} from '@otakuplay/core/memes';
import { currentSeason } from '@otakuplay/core/rankings';
import { LocalDiskStorage } from '@otakuplay/core/storage';
import { getPrisma } from '@otakuplay/db';
import sharp from 'sharp';

const [command, first, second] = process.argv.slice(2);
const env = getEnv();
const sceneDir = join(env.STORAGE_DIR, 'scenes');
const inboxDir = join(sceneDir, 'inbox');
const IMAGE_FILE = /\.(png|jpe?g|webp)$/i;

function usage(text: string): never {
  console.error(`Usage: ${text}`);
  process.exit(1);
}

interface Spec {
  animeTitle: string;
  malId?: number | null;
  line: string;
  files: string[];
  layout: number[][];
  background?: string;
}

async function loadInput(folder: string, specFile: string): Promise<SceneMemeInput> {
  const spec = JSON.parse(await readFile(specFile, 'utf8')) as Spec;
  if (!Array.isArray(spec.files) || !Array.isArray(spec.layout)) {
    throw new Error('spec.json needs "files" and "layout".');
  }
  const images = await Promise.all(spec.files.map((f) => readFile(join(inboxDir, folder, f))));
  return { ...spec, images };
}

const SEASONS = ['winter', 'spring', 'summer', 'fall'] as const;

try {
  if (command === 'airing') {
    const count = Math.max(1, Math.min(Number(first ?? 25) || 25, 80));
    const now = currentSeason(new Date());
    const idx = SEASONS.indexOf(now.season);
    const prev =
      idx === 0
        ? { year: now.year - 1, season: 'fall' as const }
        : { year: now.year, season: SEASONS[idx - 1]! };
    const jikan = new JikanClient();
    const db = getPrisma();
    try {
      const recent = await db.post.findMany({
        where: { template: 'MEME' },
        orderBy: { createdAt: 'desc' },
        take: 60,
      });
      const lately = new Set(
        recent.flatMap((p) => parseSceneMeme(p.meme)?.animeTitle.toLowerCase() ?? []),
      );
      const entries = [];
      for (const s of [now, prev]) {
        try {
          entries.push(...(await jikan.season(s.year, s.season, ['tv'])));
        } catch (error) {
          console.error(`warning: could not load ${s.season} ${s.year}: ${String(error)}`);
        }
      }
      const seen = new Set<number>();
      const ranked = entries
        .filter((e) => (seen.has(e.malId) ? false : (seen.add(e.malId), true)))
        .filter((e) => (e.scoredBy ?? 0) >= 1000 || (e.score ?? 0) >= 7)
        .map((e) => ({
          e,
          used:
            lately.has(e.title.toLowerCase()) || lately.has((e.titleEnglish ?? '').toLowerCase()),
        }))
        .sort(
          (a, b) => Number(a.used) - Number(b.used) || (b.e.scoredBy ?? 0) - (a.e.scoredBy ?? 0),
        )
        .slice(0, count);
      for (const { e, used } of ranked) {
        console.log(
          `${e.malId}  ${e.title}${e.titleEnglish ? ` / ${e.titleEnglish}` : ''}  score ${e.score ?? '?'}${used ? '  (memed lately)' : ''}`,
        );
      }
      console.log(
        '\nThis season plus last season (long runners). Skip anything that has already finished airing.',
      );
    } finally {
      await db.$disconnect();
    }
  } else if (command === 'fetch') {
    const folder = first ?? usage('scene-meme.ts fetch <folder> <imageUrl>...');
    const urls = process.argv.slice(4);
    if (urls.length === 0) usage('scene-meme.ts fetch <folder> <imageUrl>...');
    const dir = join(inboxDir, folder);
    await mkdir(dir, { recursive: true });
    const existing = (await readdir(dir)).filter((f) => IMAGE_FILE.test(f)).length;
    let saved = 0;
    for (const url of urls) {
      try {
        const image = await fetchImage(url);
        if (image.width < MIN_SCENE_WIDTH) {
          console.error(`skipped ${url}: only ${image.width}px wide (need ${MIN_SCENE_WIDTH})`);
          continue;
        }
        const ext = image.contentType.includes('png')
          ? 'png'
          : image.contentType.includes('webp')
            ? 'webp'
            : 'jpg';
        const name = `${String(existing + saved + 1).padStart(2, '0')}.${ext}`;
        await writeFile(join(dir, name), image.data);
        saved++;
        console.log(`${name}  ${image.width}x${image.height}  ${join(dir, name)}`);
      } catch (error) {
        console.error(`skipped ${url}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    console.log(`${saved} saved to ${dir}. Read every file and check it before using it.`);
  } else if (command === 'pending') {
    await mkdir(inboxDir, { recursive: true });
    const folders = (await readdir(inboxDir, { withFileTypes: true })).filter((d) =>
      d.isDirectory(),
    );
    if (folders.length === 0)
      console.log(`No scenes waiting. Drop screenshots into ${inboxDir}\\<folder>\\`);
    for (const folder of folders) {
      const files = (await readdir(join(inboxDir, folder.name)))
        .filter((f) => IMAGE_FILE.test(f))
        .sort();
      console.log(`${folder.name}  (${files.length} screenshots)`);
      for (const file of files) {
        const path = join(inboxDir, folder.name, file);
        const meta = await sharp(path).metadata();
        console.log(`  ${file}  ${meta.width}x${meta.height}  ${path}`);
      }
    }
  } else if (command === 'search') {
    const query = process.argv.slice(3).join(' ') || usage('scene-meme.ts search <title>');
    const jikan = new JikanClient();
    const hits = await jikan.searchAnime(query, 8);
    const now = currentSeason(new Date());
    const index = SEASONS.indexOf(now.season);
    const previous =
      index === 0
        ? { year: now.year - 1, season: 'fall' as const }
        : { year: now.year, season: SEASONS[index - 1]! };
    const airing = new Map<number, string>();
    for (const [label, s] of [
      ['started last season', previous],
      ['airing this season', now],
    ] as const) {
      try {
        for (const entry of await jikan.season(s.year, s.season, ['tv', 'ona']))
          airing.set(entry.malId, label);
      } catch (error) {
        console.error(`warning: could not load ${s.season} ${s.year}: ${String(error)}`);
      }
    }
    for (const hit of hits) {
      console.log(
        `${hit.malId}  ${hit.title}${hit.titleEnglish ? ` / ${hit.titleEnglish}` : ''}  ${hit.type ?? '?'} ${hit.year ?? '?'}  ${airing.get(hit.malId) ?? 'not in the current or last season'}`,
      );
    }
    if (hits.length === 0) console.log('No MAL matches.');
  } else if (command === 'preview') {
    const folder = first ?? usage('scene-meme.ts preview <folder> <spec.json>');
    const input = await loadInput(
      folder,
      second ?? usage('scene-meme.ts preview <folder> <spec.json>'),
    );
    for (const problem of await checkSceneMemeInput(input)) console.error(`problem: ${problem}`);
    const { png, background } = await buildSceneCollage(
      input.images,
      input.layout,
      input.background,
    );
    await mkdir(join(sceneDir, 'preview'), { recursive: true });
    const out = join(sceneDir, 'preview', `${folder}.png`);
    await writeFile(out, png);
    console.log(`preview: ${out}  (background ${background})`);
    console.log(`\n${buildSceneCaption(input.line, input.animeTitle)}`);
  } else if (command === 'create') {
    const folder = first ?? usage('scene-meme.ts create <folder> <spec.json>');
    const input = await loadInput(
      folder,
      second ?? usage('scene-meme.ts create <folder> <spec.json>'),
    );
    const db = getPrisma();
    try {
      const postId = await createSceneMemePost(
        { db, storage: new LocalDiskStorage(env.STORAGE_DIR) },
        input,
      );
      await mkdir(join(sceneDir, 'used'), { recursive: true });
      await rename(join(inboxDir, folder), join(sceneDir, 'used', postId));
      console.log(
        `scene meme draft ${postId} is READY (screenshots moved to scenes/used/${postId})`,
      );
      console.log(`review at http://localhost:3000/posts/${postId}`);
    } catch (error) {
      console.error(`create failed: ${error instanceof Error ? error.message : String(error)}`);
      process.exitCode = 1;
    } finally {
      await db.$disconnect();
    }
  } else if (command === 'line') {
    const postId = first ?? usage('scene-meme.ts line <postId> <line.txt>');
    const file = second ?? usage('scene-meme.ts line <postId> <line.txt>');
    const db = getPrisma();
    try {
      const caption = await setMemeLine(db, postId, await readFile(file, 'utf8'));
      console.log(`line saved for ${postId}\n\n${caption}`);
      console.log(`Limit: one line, ${MAX_MEME_LINE_LENGTH} characters, no hashtags or links.`);
    } catch (error) {
      console.error(`line rejected: ${error instanceof Error ? error.message : String(error)}`);
      process.exitCode = 1;
    } finally {
      await db.$disconnect();
    }
  } else if (command === 'list') {
    const db = getPrisma();
    const posts = await db.post.findMany({
      where: { template: 'MEME' },
      orderBy: { createdAt: 'desc' },
      take: 40,
    });
    const scenes = posts.flatMap((post) => {
      const scene = parseSceneMeme(post.meme);
      return scene ? [{ post, scene }] : [];
    });
    for (const { post, scene } of scenes.slice(0, 15)) {
      console.log(`${post.id}  [${post.status}]  ${scene.animeTitle}  "${scene.line}"`);
    }
    if (scenes.length === 0) console.log('No scene memes yet.');
    await db.$disconnect();
  } else {
    usage('scene-meme.ts <airing|fetch|pending|search|preview|create|line|list> ...');
  }
} catch (error) {
  console.error(`scene-meme failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
