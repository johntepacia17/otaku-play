'use server';

import { QUEUES } from '@otakuplay/core/queue';
import { approvePost, rejectPost, updatePostFields } from '@otakuplay/core/posts';
import { saveSettings } from '@otakuplay/core/settings';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { endSession, requireAdmin, startSession, verifyCredentials } from '@/lib/auth';
import { getQueue } from '@/lib/queue';
import { getCanva } from '@/lib/canva';
import { db } from '@/lib/services';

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
  const post = await db().post.update({
    where: { id: postId },
    data: { status: 'GENERATING', error: null },
  });
  await (await getQueue()).enqueue(QUEUES.generate, { newsItemId: post.newsItemId });
  revalidatePath(`/posts/${postId}`);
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
  };
}

export async function savePostAction(form: FormData) {
  await requireAdmin();
  const postId = text(form, 'postId');
  await updatePostFields(db(), postId, readEdits(form));
  await (await getQueue()).enqueue(QUEUES.render, { postId });
  revalidatePath(`/posts/${postId}`);
}

/** Saves any pending edits, waits for no re-render (the poster on screen is what gets posted), then queues publishing. */
export async function approveAndPublishAction(form: FormData) {
  await requireAdmin();
  const postId = text(form, 'postId');
  await approvePost(db(), postId);
  await (await getQueue()).enqueue(QUEUES.publish, { postId });
  revalidatePath(`/posts/${postId}`);
  redirect(`/posts/${postId}`);
}

export async function rejectPostAction(form: FormData) {
  await requireAdmin();
  await rejectPost(db(), text(form, 'postId'));
  redirect('/posts');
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
