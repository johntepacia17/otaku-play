/**
 * Stores a Canva design link on a post so the dashboard shows it.
 *
 *   npx tsx --env-file=.env scripts/set-canva-url.ts <postId> <canva-design-url>
 */
import { getPrisma } from '@otakuplay/db';

const [postId, canvaUrl] = process.argv.slice(2);
if (!postId || !canvaUrl) {
  console.error('Usage: set-canva-url.ts <postId> <canva-design-url>');
  process.exit(1);
}
if (!/^https:\/\/(www\.)?canva\.com\//.test(canvaUrl)) {
  console.error('That does not look like a canva.com link.');
  process.exit(1);
}

const db = getPrisma();
await db.post.update({ where: { id: postId }, data: { canvaDesignUrl: canvaUrl } });
console.log(`post ${postId} -> ${canvaUrl}`);
await db.$disconnect();
