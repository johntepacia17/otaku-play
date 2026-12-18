/**
 * Revises the text of an existing news draft from a spec (same validation as create-post.ts) and
 * re-renders page 0 only. The image, focus and any preview pages (-pN) are kept.
 *
 *   npx tsx --env-file=.env scripts/revise-post.ts <postId> <spec.json>
 *
 * Requires `npm run db:dev` and `npm run dev:web` to be running. Never approves or publishes.
 */
import { readFileSync } from 'node:fs';
import { normalisePosterSpec, posterSpecSchema, validatePosterSpec } from '@otakuplay/core/agent';
import { getEnv } from '@otakuplay/core/config';
import { posterKey } from '@otakuplay/core/posts';
import { PosterRenderer } from '@otakuplay/core/render';
import { LocalDiskStorage } from '@otakuplay/core/storage';
import { getPrisma } from '@otakuplay/db';

const [postId, specPath] = process.argv.slice(2);
if (!postId || !specPath) {
  console.error('Usage: revise-post.ts <postId> <spec.json>');
  process.exit(1);
}

const env = getEnv();
const db = getPrisma();

const spec = normalisePosterSpec(
  posterSpecSchema.parse(JSON.parse(readFileSync(specPath, 'utf8'))),
);
const problems = validatePosterSpec(spec);
if (problems.length) throw new Error(`Spec rejected:\n- ${problems.join('\n- ')}`);

const post = await db.post.findUnique({ where: { id: postId } });
if (!post) throw new Error(`Post not found: ${postId}`);
if (post.status !== 'READY' && post.status !== 'FAILED') {
  throw new Error(`Post ${postId} is ${post.status}; only READY drafts can be revised.`);
}

await db.post.update({
  where: { id: postId },
  data: {
    tag: spec.tag,
    headline: spec.headline,
    highlight: spec.highlight,
    subtitle: spec.subtitle,
    caption: spec.caption,
    hashtags: spec.hashtags,
    focusX: spec.focus.x,
    focusY: spec.focus.y,
    zoom: spec.focus.zoom,
  },
});

const renderer = new PosterRenderer({
  appUrl: env.APP_URL,
  secret: env.RENDER_SECRET,
  channel: 'chrome',
});
const png = await renderer.render(postId);
await renderer.close();
await new LocalDiskStorage(env.STORAGE_DIR).put(posterKey(postId), png);
await db.post.update({ where: { id: postId }, data: { status: 'READY', posterPath: posterKey(postId) } });

console.log(`post ${postId} revised -> storage/${posterKey(postId)}`);
console.log(`review at http://localhost:3000/posts/${postId}`);
await db.$disconnect();
