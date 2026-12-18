import { z } from 'zod';

/** One image post from a meme subreddit, as read from its RSS feed. */
export const memeCandidateSchema = z.object({
  /** Reddit's post id without the `t3_` prefix, e.g. "1xe7lcn". */
  redditId: z.string().regex(/^[a-z0-9]+$/),
  subreddit: z.string().min(1),
  title: z.string(),
  /** Reddit username of the original poster, without "u/". */
  author: z.string().min(1),
  permalink: z.string().url(),
  /** The full-size image (i.redd.it or i.imgur.com, JPEG or PNG). */
  imageUrl: z.string().url(),
  postedAt: z.string(),
  /** Position in its subreddit's "top of the day" feed, 1 = most upvoted. */
  rank: z.number().int().min(1),
});
export type MemeCandidate = z.infer<typeof memeCandidateSchema>;

/**
 * Stored in `Post.meme` for MEME posts: a meme reposted from Reddit as-is (no poster is rendered; the
 * downloaded image is what gets posted), with the original poster credited in the caption.
 */
export const memeSchema = memeCandidateSchema.extend({
  width: z.number().int().min(1),
  height: z.number().int().min(1),
  /** OtakuPlay's own one-liner above the credit, written by Claude Code; null uses the Reddit title. */
  line: z.string().nullable(),
});
export type Meme = z.infer<typeof memeSchema>;

export function parseMeme(json: unknown): Meme {
  return memeSchema.parse(json);
}

/**
 * A "scene meme": 3-6 subtitled screenshots of an airing anime (saved by the user into the scene inbox)
 * stacked into one collage with thin blue borders on a background colour taken from the stills. Stored in
 * `Post.meme` of a MEME post, told apart from Reddit reposts by `kind: 'scene'`.
 */
export const sceneMemeSchema = z.object({
  kind: z.literal('scene'),
  animeTitle: z.string().min(1),
  malId: z.number().int().positive().nullable(),
  /** OtakuPlay's own hook line, the first line of the caption. */
  line: z.string().min(1),
  /** Rows of image indexes (into `files`), 1 or 2 per row. */
  layout: z
    .array(z.array(z.number().int().min(0)).min(1).max(2))
    .min(2)
    .max(4),
  /** Background colour around the collage, "#rrggbb". */
  background: z.string().regex(/^#[0-9a-f]{6}$/i),
  /** The screenshot file names, in the order `layout` refers to them. */
  files: z.array(z.string().min(1)).min(3).max(6),
  width: z.number().int().min(1),
  height: z.number().int().min(1),
});
export type SceneMeme = z.infer<typeof sceneMemeSchema>;
