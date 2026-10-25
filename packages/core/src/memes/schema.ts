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
