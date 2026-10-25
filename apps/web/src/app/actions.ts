'use server';

import {
  choosePremiere,
  createAnniversaryDraft,
  parseIsoDate,
  postedAnniversaries,
  rankCandidates,
} from '@otakuplay/core/anniversaries';
import {
  CURATED_LIST_TAG,
  assertListSize,
  createCuratedListDraft,
  isRestrictedRating,
  parseMalIdList,
} from '@otakuplay/core/curated-lists';
import { AniListClient } from '@otakuplay/core/images';
import { QUEUES } from '@otakuplay/core/queue';
import {
  approvePost,
  cancelSchedule,
  clearPublishedPosts,
  deleteFinishedPosts,
  deletePost,
  parseScheduleTime,
  rejectPost,
  updatePostFields,
} from '@otakuplay/core/posts';
import {
  SEASONS,
  createRankingDraft,
  createWeeklyRankingDraft,
  currentSeason,
  rankingSchema,
} from '@otakuplay/core/rankings';
import {
  MAX_UPCOMING_ITEMS,
  MIN_UPCOMING_ITEMS,
  createUpcomingDraft,
  upcomingSchema,
} from '@otakuplay/core/upcoming';
import {
  createAnimeLookup,
  createRecommendationDraft,
  parseMalAnimeId,
} from '@otakuplay/core/recommendations';
import { saveSettings } from '@otakuplay/core/settings';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { endSession, requireAdmin, startSession, verifyCredentials } from '@/lib/auth';
import { getQueue } from '@/lib/queue';
import { getCanva } from '@/lib/canva';
import { db, env, facebook, storage } from '@/lib/services';

const text = (form: FormData, key: string) => String(form.get(key) ?? '').trim();
/** Reads a numeric form field, clamped; empty or invalid input yields the fallback (not 0). */
const numberField = (form: FormData, key: string, min: number, max: number, fallback: number) => {
  const raw = text(form, key);
  const value = raw === '' ? Number.NaN : Number(raw);
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
};

export async function loginAction(_prev: { error?: string } | undefined, form: FormData) {
  const ok = await verifyCredentials(text(form, 'email'), String(form.get('password') ?? ''));
  if (!ok) return { error: 'Invalid email or password.' };
  await startSession(text(form, 'email'));
  redirect('/news');
}

export async function logoutAction() {
  await endSession();
  redirect('/login');
}

export async function fetchNewsAction() {
  await requireAdmin();
  await (await getQueue()).enqueue(QUEUES.ingest, {});
  revalidatePath('/news');
}

export async function skipNewsAction(form: FormData) {
  await requireAdmin();
  await db().newsItem.update({
    where: { id: text(form, 'newsItemId') },
    data: { status: 'SKIPPED' },
  });
  revalidatePath('/news');
}

/** Creates the draft row right away so the dashboard shows progress, then queues the agent run. */
export async function generatePostAction(form: FormData) {
  await requireAdmin();
  const newsItemId = text(form, 'newsItemId');
  const post = await db().post.create({ data: { newsItemId, status: 'GENERATING' } });
  await db().newsItem.update({ where: { id: newsItemId }, data: { status: 'QUEUED' } });
  await (await getQueue()).enqueue(QUEUES.generate, { newsItemId });
  redirect(`/posts/${post.id}`);
}

/** Re-runs the agent from scratch on an existing draft's news item. */
export async function regeneratePostAction(form: FormData) {
  await requireAdmin();
  const postId = text(form, 'postId');
  const current = await db().post.findUniqueOrThrow({
    where: { id: postId },
    select: { template: true },
  });
  if (current.template === 'MEME') {
    throw new Error('A reposted meme cannot be regenerated. Edit its caption, or reject it.');
  }
  const post = await db().post.update({
    where: { id: postId },
    data: { status: 'GENERATING', error: null },
  });
  const queue = await getQueue();
  if (post.template === 'RANKING') {
    await queue.enqueue(QUEUES.rankingBuild, { postId });
  } else if (post.template === 'UPCOMING') {
    await queue.enqueue(QUEUES.upcomingBuild, { postId });
  } else if (post.template === 'ANNIVERSARY') {
    await queue.enqueue(QUEUES.anniversaryBuild, { postId });
  } else if (post.template === 'CURATED_LIST') {
    await queue.enqueue(QUEUES.curatedListBuild, { postId });
  } else if (post.template === 'RECOMMENDATION') {
    await queue.enqueue(QUEUES.recommendationBuild, { postId });
  } else if (post.newsItemId) {
    await queue.enqueue(QUEUES.generate, { newsItemId: post.newsItemId });
  } else {
    throw new Error('This post has no news story to generate from.');
  }
  revalidatePath(`/posts/${postId}`);
}

/** Creates an upcoming-season draft for the ticked anime, then queues the job that loads their dates. */
export async function createUpcomingAction(form: FormData) {
  await requireAdmin();
  const year = upcomingSchema.shape.year.safeParse(Number(text(form, 'year')));
  if (!year.success) throw new Error('Enter a valid year.');
  const malIds = [...new Set(form.getAll('malId').map((id) => Number(id)))].filter(
    (id) => Number.isInteger(id) && id > 0,
  );
  if (malIds.length < MIN_UPCOMING_ITEMS || malIds.length > MAX_UPCOMING_ITEMS) {
    throw new Error(`Pick ${MIN_UPCOMING_ITEMS} to ${MAX_UPCOMING_ITEMS} anime for the poster.`);
  }

  const postId = await createUpcomingDraft(db(), {
    year: year.data,
    season: SEASONS.find((s) => s === text(form, 'season')) ?? 'winter',
    malIds,
  });
  await (await getQueue()).enqueue(QUEUES.upcomingBuild, { postId });
  redirect(`/posts/${postId}`);
}

/** Creates a season ranking draft right away, then queues the job that loads and ranks the season. */
export async function createRankingAction(form: FormData) {
  await requireAdmin();
  const year = rankingSchema.shape.year.safeParse(Number(text(form, 'year')));
  if (!year.success) throw new Error('Enter a valid year.');

  const postId = await createRankingDraft(db(), {
    year: year.data,
    season: SEASONS.find((s) => s === text(form, 'season')) ?? 'summer',
    size: text(form, 'size') === '5' ? 5 : 10,
    types: form.get('includeOna') ? ['tv', 'ona'] : ['tv'],
  });
  await (await getQueue()).enqueue(QUEUES.rankingBuild, { postId });
  redirect(`/posts/${postId}`);
}

/** Creates a weekly ranking draft for the season that is airing now, then queues the job that builds it. */
export async function createWeeklyRankingAction(form: FormData) {
  await requireAdmin();
  const postId = await createWeeklyRankingDraft(db(), {
    ...currentSeason(new Date()),
    size: text(form, 'size') === '5' ? 5 : 10,
    types: form.get('includeOna') ? ['tv', 'ona'] : ['tv'],
    excludeSequels: !!form.get('excludeSequels'),
  });
  await (await getQueue()).enqueue(QUEUES.rankingBuild, { postId });
  redirect(`/posts/${postId}`);
}

/**
 * Creates an anime recommendation draft ("If you liked X…") right away, then queues the job that loads both
 * anime from MyAnimeList. Without a `pick` the job chooses the most-recommended anime not posted yet.
 */
export async function createRecommendationAction(form: FormData) {
  await requireAdmin();
  const malId = (key: string) => {
    const raw = text(form, key);
    const value = raw === '' ? null : Number(raw);
    return value !== null && Number.isSafeInteger(value) && value > 0 ? value : null;
  };
  const likedMalId = malId('liked');
  if (!likedMalId) throw new Error('Choose the anime the viewer already likes.');

  const postId = await createRecommendationDraft(db(), { likedMalId, pickMalId: malId('pick') });
  await (await getQueue()).enqueue(QUEUES.recommendationBuild, { postId });
  redirect(`/posts/${postId}`);
}

/** One search result in the list builder. */
export interface ListSearchHit {
  malId: number;
  title: string;
  year: number | null;
  type: string | null;
  score: number | null;
  coverUrl: string | null;
}

const toListHit = (anime: {
  malId: number;
  titleEnglish: string | null;
  title: string;
  year: number | null;
  type: string | null;
  score: number | null;
  coverUrl: string | null;
}): ListSearchHit => ({
  malId: anime.malId,
  title: anime.titleEnglish ?? anime.title,
  year: anime.year,
  type: anime.type,
  score: anime.score,
  coverUrl: anime.coverUrl,
});

/**
 * Search box of the list builder: a title (Jikan hides adult titles with sfw=true), or a pasted MyAnimeList
 * link or id, which is looked up directly and refused when it is rated Rx. A MyAnimeList outage becomes
 * a message instead of a crash.
 */
export async function searchListAnimeAction(
  query: string,
): Promise<{ hits: ListSearchHit[]; error?: string }> {
  await requireAdmin();
  const q = query.trim();
  if (!q) return { hits: [] };
  const lookup = createAnimeLookup({ malClientId: env().MAL_CLIENT_ID || undefined });
  try {
    const malId = parseMalAnimeId(q);
    if (malId) {
      const anime = await lookup.anime(malId);
      if (!anime) return { hits: [], error: `No anime found with id ${malId}.` };
      if (isRestrictedRating(anime.rating)) {
        return { hits: [], error: `${anime.title} is rated Rx (adult) and cannot go in a list.` };
      }
      return { hits: [toListHit(anime)] };
    }
    return { hits: (await lookup.searchAnime(q, 10)).map(toListHit) };
  } catch (error) {
    return {
      hits: [],
      error: `The anime database is not answering right now (${error instanceof Error ? error.message : 'unknown error'}). Try again in a minute.`,
    };
  }
}

/**
 * Creates a curated list draft right away, then queues the job that loads every anime from MyAnimeList and
 * renders the cover plus the list pages. `malIds` is the picked order, comma separated.
 */
export async function createCuratedListAction(form: FormData) {
  await requireAdmin();
  const malIds = parseMalIdList(text(form, 'malIds'));
  assertListSize(malIds);

  const postId = await createCuratedListDraft(db(), {
    headline: text(form, 'headline'),
    highlight: text(form, 'highlight') || null,
    tag: text(form, 'tag') || CURATED_LIST_TAG,
    malIds,
  });
  await (await getQueue()).enqueue(QUEUES.curatedListBuild, { postId });
  redirect(`/posts/${postId}`);
}

/** Reads and checks the "YYYY-MM-DD" date field; a real calendar day, not necessarily today. */
function dateField(form: FormData, key: string): string {
  const value = text(form, key);
  if (!parseIsoDate(value)) throw new Error('Enter a valid date.');
  return value;
}

/**
 * Creates an "On this day" draft right away, then queues the job that loads the anime from MyAnimeList and
 * checks that it really premiered on that day.
 */
export async function createAnniversaryAction(form: FormData) {
  await requireAdmin();
  const malId = Number(text(form, 'malId'));
  if (!Number.isSafeInteger(malId) || malId <= 0) throw new Error('Choose an anime.');

  const postId = await createAnniversaryDraft(db(), { malId, forDate: dateField(form, 'date') });
  await (await getQueue()).enqueue(QUEUES.anniversaryBuild, { postId });
  redirect(`/posts/${postId}`);
}

/** "Pick for me": the most popular milestone premiere of the day that has no poster this year. */
export async function pickAnniversaryAction(form: FormData) {
  await requireAdmin();
  const forDate = dateField(form, 'date');
  const date = parseIsoDate(forDate)!;
  const candidates = await new AniListClient().premieredOn(date.month, date.day);
  const pick = choosePremiere(
    rankCandidates(candidates, forDate),
    await postedAnniversaries(db(), date.year),
    forDate,
  );

  const postId = await createAnniversaryDraft(db(), { malId: pick.malId, forDate });
  await (await getQueue()).enqueue(QUEUES.anniversaryBuild, { postId });
  redirect(`/posts/${postId}`);
}

function readEdits(form: FormData) {
  return {
    tag: text(form, 'tag'),
    headline: text(form, 'headline'),
    highlight: text(form, 'highlight'),
    subtitle: text(form, 'subtitle'),
    caption: text(form, 'caption'),
    hashtags: text(form, 'hashtags').split(/\s+/).filter(Boolean),
    imageUrl: text(form, 'imageUrl'),
    imageCredit: text(form, 'imageCredit'),
    focusX: numberField(form, 'focusX', 0, 1, 0.5),
    focusY: numberField(form, 'focusY', 0, 1, 0.5),
    zoom: numberField(form, 'zoom', 1, 2.5, 1),
    rankingTitles: readRankingTitles(form),
    recommendationTitles: readRecommendationTitles(form),
    anniversaryTitle: form.has('anime-title') ? text(form, 'anime-title') : undefined,
    listTitles: readListTitles(form),
    upcomingTitles: readUpcomingTitles(form),
  };
}

/** Upcoming-season posters post one text input per anime named `upcoming-title-<malId>`; others have none. */
function readUpcomingTitles(form: FormData): Record<number, string> | undefined {
  const titles: Record<number, string> = {};
  form.forEach((value, key) => {
    const match = /^upcoming-title-(d+)$/.exec(key);
    if (match) titles[Number(match[1])] = String(value).trim();
  });
  return Object.keys(titles).length > 0 ? titles : undefined;
}

/** Curated lists post one text input per anime named `list-title-<malId>`; other posts have none. */
function readListTitles(form: FormData): Record<number, string> | undefined {
  const titles: Record<number, string> = {};
  form.forEach((value, key) => {
    const match = /^list-title-(\d+)$/.exec(key);
    if (match) titles[Number(match[1])] = String(value).trim();
  });
  return Object.keys(titles).length > 0 ? titles : undefined;
}

/** Recommendation posters post two title inputs, `liked-title` and `pick-title`; other templates have none. */
function readRecommendationTitles(form: FormData): { liked?: string; pick?: string } | undefined {
  if (!form.has('liked-title') && !form.has('pick-title')) return undefined;
  return { liked: text(form, 'liked-title'), pick: text(form, 'pick-title') };
}

/** Season rankings post one text input per anime named `title-<malId>`; news posts have none. */
function readRankingTitles(form: FormData): Record<number, string> | undefined {
  const titles: Record<number, string> = {};
  form.forEach((value, key) => {
    const match = /^title-(\d+)$/.exec(key);
    if (match) titles[Number(match[1])] = String(value).trim();
  });
  return Object.keys(titles).length > 0 ? titles : undefined;
}

export async function savePostAction(form: FormData) {
  await requireAdmin();
  const postId = text(form, 'postId');
  await updatePostFields(db(), postId, readEdits(form));
  await (await getQueue()).enqueue(QUEUES.render, { postId });
  revalidatePath(`/posts/${postId}`);
}

/**
 * Approves the poster on screen (no re-render: it is what gets posted), then queues publishing. With a
 * `scheduledAt` instant Facebook holds the post and publishes it at that time.
 */
export async function approveAndPublishAction(form: FormData) {
  await requireAdmin();
  const postId = text(form, 'postId');
  const scheduledFor = parseScheduleTime(text(form, 'scheduledAt'));
  await approvePost(db(), postId, { scheduledFor });
  await (await getQueue()).enqueue(QUEUES.publish, { postId });
  revalidatePath(`/posts/${postId}`);
  redirect(`/posts/${postId}`);
}

/** Pulls a scheduled post back from Facebook and returns it to review. */
export async function cancelScheduleAction(form: FormData) {
  await requireAdmin();
  const postId = text(form, 'postId');
  await cancelSchedule(db(), facebook(), postId);
  revalidatePath(`/posts/${postId}`);
  redirect(`/posts/${postId}`);
}

export async function rejectPostAction(form: FormData) {
  await requireAdmin();
  await rejectPost(db(), text(form, 'postId'));
  redirect('/posts');
}

/** Deletes the poster files and working data of posts already live on Facebook; see clearPublishedPosts. */
export async function clearPublishedPostsAction() {
  await requireAdmin();
  await clearPublishedPosts(db(), storage());
  revalidatePath('/posts');
}

/** Deletes one post (rejected, published, ready or failed) with its poster files; see deletePost. */
export async function deletePostAction(form: FormData) {
  await requireAdmin();
  await deletePost(db(), storage(), text(form, 'postId'));
  revalidatePath('/posts');
  revalidatePath('/news');
  redirect('/posts');
}

/** Deletes every rejected, published and generating post; see deleteFinishedPosts. */
export async function deleteFinishedPostsAction() {
  await requireAdmin();
  await deleteFinishedPosts(db(), storage());
  revalidatePath('/posts');
  revalidatePath('/news');
}

export async function saveSettingsAction(form: FormData) {
  await requireAdmin();
  await saveSettings(db(), {
    brandName: text(form, 'brandName'),
    brandHandle: text(form, 'brandHandle'),
    dailyPostCap: Math.max(1, Math.min(50, Number(text(form, 'dailyPostCap')) || 5)),
  });
  revalidatePath('/settings');
}

/** Uploads the rendered poster to Canva and stores the edit link on the post. */
export async function exportToCanvaAction(form: FormData) {
  await requireAdmin();
  const postId = text(form, 'postId');
  const canva = getCanva();
  if (!canva) throw new Error('Canva is not configured.');
  await canva.service.exportPost(postId);
  revalidatePath(`/posts/${postId}`);
}

export async function disconnectCanvaAction() {
  await requireAdmin();
  await getCanva()?.service.disconnect();
  revalidatePath('/settings');
}
