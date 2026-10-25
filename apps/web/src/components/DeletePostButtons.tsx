'use client';

import type { ReactNode } from 'react';
import { deleteFinishedPostsAction, deletePostAction } from '@/app/actions';

const confirmFirst = (message: string) => (event: { preventDefault: () => void }) => {
  if (!window.confirm(message)) event.preventDefault();
};

const LIVE_NOTE = 'Published posts stay live on Facebook; only the copy here is removed.';

/** Deletes one post for good. Pass `className` to position it (the grid puts it over the card). */
export function DeletePostButton({
  postId,
  published,
  className = 'btn',
  children = 'Delete',
}: {
  postId: string;
  published: boolean;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <form
      action={deletePostAction}
      onSubmit={confirmFirst(
        `Delete this post and its poster images? This cannot be undone.${published ? ` ${LIVE_NOTE}` : ''}`,
      )}
    >
      <input type="hidden" name="postId" value={postId} />
      <button className={className} title="Delete post">
        {children}
      </button>
    </form>
  );
}

/** Deletes every rejected, published and generating post. */
export function DeleteFinishedButton({ count }: { count: number }) {
  return (
    <form
      action={deleteFinishedPostsAction}
      onSubmit={confirmFirst(
        `Delete all ${count} rejected, published and generating post${count === 1 ? '' : 's'}, with their poster images? This cannot be undone. ${LIVE_NOTE} Generating posts are cancelled (a running job for one simply fails). Drafts under review are kept.`,
      )}
    >
      <button className="btn" disabled={count === 0}>
        Delete all{count > 0 ? ` (${count})` : ''}
      </button>
    </form>
  );
}
