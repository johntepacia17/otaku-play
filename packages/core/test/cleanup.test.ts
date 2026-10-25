import type { PrismaClient } from '@otakuplay/db';
import { describe, expect, it, vi } from 'vitest';
import { clearPublishedPosts, deletePost, isDeletable } from '../src/posts/cleanup';

function fakeDb(posts: { id: string; posterPages: number }[]) {
  const ops: string[] = [];
  const db = {
    post: {
      findMany: vi.fn(async () => posts),
      update: vi.fn(({ where }: { where: { id: string } }) => `update:${where.id}`),
    },
    agentRun: {
      deleteMany: vi.fn(({ where }: { where: { postId: string } }) => `runs:${where.postId}`),
    },
    imageCandidate: {
      deleteMany: vi.fn(({ where }: { where: { postId: string } }) => `images:${where.postId}`),
    },
    $transaction: vi.fn(async (batch: string[]) => {
      ops.push(...batch);
    }),
  };
  return { db: db as unknown as PrismaClient, raw: db, ops };
}

describe('clearPublishedPosts', () => {
  it('deletes every page file and clears the working data, keeping the post row', async () => {
    const { db, raw, ops } = fakeDb([
      { id: 'a', posterPages: 1 },
      { id: 'b', posterPages: 3 },
    ]);
    const deleted: string[] = [];
    const result = await clearPublishedPosts(db, { delete: async (key) => void deleted.push(key) });

    expect(result).toEqual({ posts: 2, files: 4 });
    expect(deleted).toEqual([
      'posters/a.png',
      'posters/b.png',
      'posters/b-p1.png',
      'posters/b-p2.png',
    ]);
    expect(ops).toEqual(['runs:a', 'images:a', 'update:a', 'runs:b', 'images:b', 'update:b']);
    expect(raw.post.update).toHaveBeenCalledWith({
      where: { id: 'a' },
      data: { posterPath: null },
    });
  });

  it('only looks at published posts that still have a poster', async () => {
    const { db, raw } = fakeDb([]);
    await clearPublishedPosts(db, { delete: async () => {} });
    expect(raw.post.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { status: 'PUBLISHED', posterPath: { not: null } } }),
    );
  });

  it('leaves the row untouched when a file cannot be deleted', async () => {
    const { db, raw } = fakeDb([{ id: 'a', posterPages: 1 }]);
    await expect(
      clearPublishedPosts(db, {
        delete: async () => {
          throw new Error('EBUSY');
        },
      }),
    ).rejects.toThrow('EBUSY');
    expect(raw.$transaction).not.toHaveBeenCalled();
  });
});

describe('deletePost', () => {
  function postDb(post: object | null, remaining = 0) {
    return {
      post: {
        findUnique: vi.fn(async () => post),
        delete: vi.fn(async () => ({})),
        count: vi.fn(async () => remaining),
      },
      newsItem: { updateMany: vi.fn(async () => ({})) },
    };
  }
  const asDb = (db: object) => db as unknown as PrismaClient;

  it('removes the files and the row, and frees the news story', async () => {
    const db = postDb({ id: 'a', status: 'PUBLISHED', posterPages: 2, newsItemId: 'n1' });
    const deleted: string[] = [];
    await deletePost(asDb(db), { delete: async (key) => void deleted.push(key) }, 'a');

    expect(deleted).toEqual(['posters/a.png', 'posters/a-p1.png']);
    expect(db.post.delete).toHaveBeenCalledWith({ where: { id: 'a' } });
    expect(db.newsItem.updateMany).toHaveBeenCalledWith({
      where: { id: 'n1', status: { in: ['QUEUED', 'DRAFTED'] } },
      data: { status: 'SKIPPED' },
    });
  });

  it('keeps the news story status when another post still uses it', async () => {
    const db = postDb({ id: 'a', status: 'REJECTED', posterPages: 1, newsItemId: 'n1' }, 1);
    await deletePost(asDb(db), { delete: async () => {} }, 'a');
    expect(db.newsItem.updateMany).not.toHaveBeenCalled();
  });

  it.each(['APPROVED', 'PUBLISHING', 'SCHEDULED'])('refuses a %s post', async (status) => {
    const db = postDb({ id: 'a', status, posterPages: 1, newsItemId: null });
    await expect(deletePost(asDb(db), { delete: async () => {} }, 'a')).rejects.toThrow(status);
    expect(db.post.delete).not.toHaveBeenCalled();
  });

  it('ignores a post that is already gone', async () => {
    const db = postDb(null);
    await deletePost(asDb(db), { delete: async () => {} }, 'missing');
    expect(db.post.delete).not.toHaveBeenCalled();
  });
});

describe('isDeletable', () => {
  it('allows stuck and finished posts but not ones being published', () => {
    for (const status of ['GENERATING', 'READY', 'FAILED', 'REJECTED', 'PUBLISHED'] as const) {
      expect(isDeletable(status)).toBe(true);
    }
    for (const status of ['APPROVED', 'PUBLISHING', 'SCHEDULED'] as const) {
      expect(isDeletable(status)).toBe(false);
    }
  });
});
