'use client';

import { useEffect, useState } from 'react';

/** Shows an instant in the viewer's own time zone; the server render shows UTC so hydration matches. */
export function LocalTime({ iso }: { iso: string }) {
  const [text, setText] = useState(() => `${iso.slice(0, 16).replace('T', ' ')} UTC`);
  useEffect(() => {
    setText(
      new Date(iso).toLocaleString(undefined, {
        dateStyle: 'medium',
        timeStyle: 'short',
      }),
    );
  }, [iso]);
  return <time dateTime={iso}>{text}</time>;
}
