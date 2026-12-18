import { AppError } from '../config/errors';
import { memeSchema, sceneMemeSchema, type Meme } from './schema';

export const MEME_TAG = 'MEME';
export const MEME_HASHTAGS = ['#anime', '#animememes', '#otakuplay'];
export const MAX_MEME_LINE_LENGTH = 200;

/** The caption is just the hook: OtakuPlay's own line when Claude Code wrote one, the Reddit title otherwise. */
export function buildMemeCaption(meme: Meme): string {
  return (meme.line ?? meme.title).trim();
}

/** Problems with a hook line; empty when it can be used. */
export function validateMemeLine(line: string): string[] {
  const text = line.trim();
  const problems: string[] = [];
  if (text.length === 0) problems.push('The line is empty.');
  if (text.length > MAX_MEME_LINE_LENGTH) {
    problems.push(`The line is ${text.length} characters; the limit is ${MAX_MEME_LINE_LENGTH}.`);
  }
  if (/\n/.test(text)) problems.push('The line must be a single line.');
  if (/#\w+/.test(text)) problems.push('The line must not contain hashtags.');
  if (/https?:\/\/|www\./i.test(text)) problems.push('The line must not contain links.');
  return problems;
}

/** "r/Animemes · u/author" (Reddit repost) or "Scene · <anime>" (scene collage), for lists and headings. */
export function memeLabel(json: unknown): string | null {
  const scene = sceneMemeSchema.safeParse(json);
  if (scene.success) return `Scene · ${scene.data.animeTitle}`;
  const parsed = memeSchema.safeParse(json);
  return parsed.success ? `r/${parsed.data.subreddit} · u/${parsed.data.author}` : null;
}

export function assertMeme(json: unknown): Meme {
  const parsed = memeSchema.safeParse(json);
  if (!parsed.success) throw new AppError('This post has no meme data.');
  return parsed.data;
}
