import type { PrismaClient } from '@otakuplay/db';
import sharp, { type OverlayOptions } from 'sharp';
import { AppError } from '../config/errors';
import { toDbSafeText } from '../news/html';
import { posterKey } from '../posts/post.service';
import type { Storage } from '../storage/storage';
import { MEME_HASHTAGS, MEME_TAG, validateMemeLine } from './copy';
import { sceneMemeSchema, type SceneMeme } from './schema';

export const MIN_SCENE_IMAGES = 3;
export const MAX_SCENE_IMAGES = 6;
export const MIN_SCENE_ROWS = 2;
export const MAX_SCENE_ROWS = 4;
/** Narrower screenshots look blurry once stretched to a full row. */
export const MIN_SCENE_WIDTH = 640;
export const SCENE_SIZE = { width: 1080, height: 1350 } as const;
export const SCENE_BORDER_COLOR = '#3b5cc4';
const BORDER = 4;
const MARGIN = 40;

export function parseSceneMeme(json: unknown): SceneMeme | null {
  const parsed = sceneMemeSchema.safeParse(json);
  return parsed.success ? parsed.data : null;
}

/** Problems with a layout for `imageCount` screenshots; empty when it can be used. */
export function validateSceneLayout(layout: number[][], imageCount: number): string[] {
  const problems: string[] = [];
  if (imageCount < MIN_SCENE_IMAGES || imageCount > MAX_SCENE_IMAGES) {
    problems.push(`Use ${MIN_SCENE_IMAGES}-${MAX_SCENE_IMAGES} screenshots (got ${imageCount}).`);
  }
  if (layout.length < MIN_SCENE_ROWS || layout.length > MAX_SCENE_ROWS) {
    problems.push(
      `The layout needs ${MIN_SCENE_ROWS}-${MAX_SCENE_ROWS} rows (got ${layout.length}).`,
    );
  }
  if (layout.some((row) => row.length < 1 || row.length > 2)) {
    problems.push('Each row holds 1 or 2 screenshots.');
  }
  const used = layout.flat();
  if (used.some((i) => !Number.isInteger(i) || i < 0 || i >= imageCount)) {
    problems.push(`Layout indexes must be 0-${imageCount - 1}.`);
  }
  if (new Set(used).size !== used.length) problems.push('A screenshot is used twice.');
  if (used.length !== imageCount) {
    problems.push(`The layout uses ${used.length} screenshots but ${imageCount} were given.`);
  }
  return problems;
}

/** "<hook>\nSource: <anime title>", the format of the page's scene memes. */
export function buildSceneCaption(line: string, animeTitle: string): string {
  return `${line.trim()}\nSource: ${animeTitle.trim()}`;
}

const hex = (n: number) =>
  Math.max(0, Math.min(255, Math.round(n)))
    .toString(16)
    .padStart(2, '0');

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const [rn, gn, bn] = [r / 255, g / 255, b / 255];
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h =
    max === rn
      ? (gn - bn) / d + (gn < bn ? 6 : 0)
      : max === gn
        ? (bn - rn) / d + 2
        : (rn - gn) / d + 4;
  return [h / 6, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) return [l * 255, l * 255, l * 255];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const channel = (t: number) => {
    const u = t < 0 ? t + 1 : t > 1 ? t - 1 : t;
    if (u < 1 / 6) return p + (q - p) * 6 * u;
    if (u < 1 / 2) return q;
    if (u < 2 / 3) return p + (q - p) * (2 / 3 - u) * 6;
    return p;
  };
  return [channel(h + 1 / 3) * 255, channel(h) * 255, channel(h - 1 / 3) * 255];
}

/**
 * The scene's colour: the average of each screenshot's dominant colour, kept out of pure black and pure
 * white and not oversaturated, so a blue night scene gives a blue frame and a sunset an orange one.
 */
export async function pickBackground(images: Buffer[]): Promise<string> {
  if (images.length === 0) throw new AppError('No screenshots to take a colour from.');
  let r = 0;
  let g = 0;
  let b = 0;
  for (const image of images) {
    const { dominant } = await sharp(image).stats();
    r += dominant.r;
    g += dominant.g;
    b += dominant.b;
  }
  const [h, s, l] = rgbToHsl(r / images.length, g / images.length, b / images.length);
  const [cr, cg, cb] = hslToRgb(h, Math.min(s, 0.8), Math.max(0.16, Math.min(l, 0.9)));
  return `#${hex(cr)}${hex(cg)}${hex(cb)}`;
}

/** Tile geometry: every row has the same height; the column is centred on the canvas. */
export function sceneGeometry(rows: number) {
  const { width: W, height: H } = SCENE_SIZE;
  const maxTileW = W - 2 * MARGIN - 2 * BORDER;
  const fitH = Math.floor((H - 2 * MARGIN - (rows + 1) * BORDER) / rows);
  const tileW = Math.min(maxTileW, Math.floor((fitH * 16) / 9));
  const tileH = Math.round((tileW * 9) / 16);
  const colW = tileW + 2 * BORDER;
  const colH = rows * tileH + (rows + 1) * BORDER;
  return {
    tileW,
    tileH,
    halfW: Math.floor((tileW - BORDER) / 2),
    left: Math.round((W - colW) / 2),
    top: Math.round((H - colH) / 2),
    colW,
    colH,
  };
}

/** The collage PNG (1080x1350) and the background colour it used. */
export async function buildSceneCollage(
  images: Buffer[],
  layout: number[][],
  background?: string,
): Promise<{ png: Buffer; background: string }> {
  const problems = validateSceneLayout(layout, images.length);
  if (problems.length > 0) throw new AppError(problems.join(' '));
  const bg = background ?? (await pickBackground(images));
  const geo = sceneGeometry(layout.length);

  const frame = await sharp({
    create: { width: geo.colW, height: geo.colH, channels: 3, background: SCENE_BORDER_COLOR },
  })
    .png()
    .toBuffer();
  const layers: OverlayOptions[] = [{ input: frame, left: geo.left, top: geo.top }];

  for (const [r, row] of layout.entries()) {
    const top = geo.top + BORDER + r * (geo.tileH + BORDER);
    const widths = row.length === 1 ? [geo.tileW] : [geo.halfW, geo.tileW - BORDER - geo.halfW];
    let left = geo.left + BORDER;
    for (const [c, index] of row.entries()) {
      const w = widths[c]!;
      const tile = await sharp(images[index]!)
        .rotate()
        .resize(w, geo.tileH, { fit: 'cover', position: 'centre' })
        .png()
        .toBuffer();
      layers.push({ input: tile, left, top });
      left += w + BORDER;
    }
  }

  const png = await sharp({
    create: { ...SCENE_SIZE, channels: 3, background: bg },
  })
    .composite(layers)
    .png()
    .toBuffer();
  return { png, background: bg };
}

export interface SceneMemeInput {
  animeTitle: string;
  malId?: number | null;
  line: string;
  /** Screenshot names, in the order the layout refers to them. */
  files: string[];
  images: Buffer[];
  layout: number[][];
  background?: string;
}

/** Problems with the input; empty when a post can be made from it. */
export async function checkSceneMemeInput(input: SceneMemeInput): Promise<string[]> {
  const problems = [...validateMemeLine(toDbSafeText(input.line))];
  if (!toDbSafeText(input.animeTitle).trim()) problems.push('The anime title is empty.');
  if (input.files.length !== input.images.length) {
    problems.push('Give one file name per screenshot.');
  }
  problems.push(...validateSceneLayout(input.layout, input.images.length));
  for (const [i, image] of input.images.entries()) {
    const meta = await sharp(image).metadata();
    if ((meta.width ?? 0) < MIN_SCENE_WIDTH) {
      problems.push(
        `${input.files[i] ?? `Screenshot ${i}`} is only ${meta.width ?? 0}px wide; at least ${MIN_SCENE_WIDTH}px.`,
      );
    }
  }
  return problems;
}

/** Builds the collage and makes a READY meme post of it. Never approves or publishes. */
export async function createSceneMemePost(
  deps: { db: PrismaClient; storage: Storage },
  input: SceneMemeInput,
): Promise<string> {
  const { db, storage } = deps;
  const problems = await checkSceneMemeInput(input);
  if (problems.length > 0) throw new AppError(problems.join(' '));

  const line = toDbSafeText(input.line).trim();
  const animeTitle = toDbSafeText(input.animeTitle).trim();
  const { png, background } = await buildSceneCollage(input.images, input.layout, input.background);
  const scene: SceneMeme = {
    kind: 'scene',
    animeTitle,
    malId: input.malId ?? null,
    line,
    layout: input.layout,
    background,
    files: input.files,
    width: SCENE_SIZE.width,
    height: SCENE_SIZE.height,
  };

  const post = await db.post.create({
    data: {
      template: 'MEME',
      status: 'GENERATING',
      tag: MEME_TAG,
      headline: animeTitle.slice(0, 120).toUpperCase(),
      caption: buildSceneCaption(line, animeTitle),
      hashtags: MEME_HASHTAGS,
      imageWidth: SCENE_SIZE.width,
      imageHeight: SCENE_SIZE.height,
      imageCredit: animeTitle,
      meme: scene as unknown as object,
    },
  });
  await storage.put(posterKey(post.id), png);
  await db.post.update({
    where: { id: post.id },
    data: { posterPath: posterKey(post.id), status: 'READY' },
  });
  return post.id;
}
