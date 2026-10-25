'use client';

import { clearPublishedPostsAction } from '@/app/actions';

export function ClearPublishedButton({ count }: { count: number }) {
  return (
    <form
      action={clearPublishedPostsAction}
      onSubmit={(event) => {
        const ok = window.confirm(
          `Delete the poster images and working data of ${count} published post${count === 1 ? '' : 's'}? ` +
            'They stay live on Facebook and keep their caption and history here, but their poster images cannot be shown again.',
        );
        if (!ok) event.preventDefault();
      }}
    >
      <button className="btn" disabled={count === 0}>
        Free up space{count > 0 ? ` (${count})` : ''}
      </button>
    </form>
  );
}
