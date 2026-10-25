'use client';

import { useMemo, useState } from 'react';
import { createUpcomingAction } from '@/app/actions';

export interface UpcomingRow {
  malId: number;
  displayTitle: string;
  title: string;
  coverUrl: string | null;
  type: string;
  /** "Jan 8 (Fri)", "January" or "TBA". */
  premiere: string;
  /** Sorts exact dates first, then month-only, then undated. */
  dateKey: string;
  /** "Fridays 23:00 JST", when MAL lists a slot. */
  broadcast: string | null;
  episodes: number | null;
  studio: string | null;
  members: number;
  url: string;
}

/** Must match MIN_UPCOMING_ITEMS / MAX_UPCOMING_ITEMS in core. */
const MIN_PICKS = 3;
const MAX_PICKS = 20;
/** How many are ticked to start with: the ten most anticipated. */
const DEFAULT_PICKS = 10;

/**
 * The upcoming season as a table (most anticipated first, or by premiere date) with a tick per anime.
 * The ticked ones become the poster set (a cover plus a page of four per image); ten are ticked to start with.
 */
export function UpcomingPicker({
  year,
  season,
  rows,
}: {
  year: number;
  season: string;
  rows: UpcomingRow[];
}) {
  const [picked, setPicked] = useState<Set<number>>(
    () => new Set(rows.slice(0, DEFAULT_PICKS).map((row) => row.malId)),
  );
  const [order, setOrder] = useState<'members' | 'date'>('members');

  const shown = useMemo(
    () =>
      order === 'members'
        ? rows
        : [...rows].sort((a, b) => a.dateKey.localeCompare(b.dateKey) || b.members - a.members),
    [rows, order],
  );

  const toggle = (malId: number) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(malId)) next.delete(malId);
      else if (next.size < MAX_PICKS) next.add(malId);
      return next;
    });

  const valid = picked.size >= MIN_PICKS && picked.size <= MAX_PICKS;

  return (
    <form action={createUpcomingAction} className="space-y-3">
      <input type="hidden" name="year" value={year} />
      <input type="hidden" name="season" value={season} />
      {[...picked].map((malId) => (
        <input key={malId} type="hidden" name="malId" value={malId} />
      ))}

      <div className="flex flex-wrap items-center gap-4 text-sm">
        <span className="text-zinc-400">{rows.length} anime</span>
        <label className="flex items-center gap-1.5">
          <input type="radio" checked={order === 'members'} onChange={() => setOrder('members')} />
          Most anticipated
        </label>
        <label className="flex items-center gap-1.5">
          <input type="radio" checked={order === 'date'} onChange={() => setOrder('date')} />
          Premiere date
        </label>
        <span className={valid ? 'text-zinc-300' : 'text-amber-300'}>
          {picked.size} of {MIN_PICKS}–{MAX_PICKS} picked for the poster
        </span>
        <button className="btn-primary ml-auto" disabled={!valid}>
          Create poster from picked
        </button>
      </div>

      <div className="max-h-[70vh] overflow-auto rounded-lg border border-[var(--border)]">
        <table className="w-full text-left text-sm">
          <thead className="sticky top-0 bg-[var(--panel)] text-xs uppercase tracking-wide text-zinc-400">
            <tr>
              <th className="p-2 pl-3">Poster</th>
              <th className="p-2" />
              <th className="p-2">Title</th>
              <th className="p-2">Premieres</th>
              <th className="p-2">Broadcast (JST)</th>
              <th className="p-2">Type</th>
              <th className="p-2">Studio</th>
              <th className="p-2 pr-3 text-right">Members</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((row) => {
              const isPicked = picked.has(row.malId);
              return (
                <tr
                  key={row.malId}
                  className={`border-t border-[var(--border)] ${isPicked ? 'bg-sky-950/30' : ''}`}
                >
                  <td className="p-2 pl-3">
                    <input
                      type="checkbox"
                      checked={isPicked}
                      disabled={!isPicked && picked.size >= MAX_PICKS}
                      onChange={() => toggle(row.malId)}
                      aria-label={`Include ${row.displayTitle}`}
                    />
                  </td>
                  <td className="p-2">
                    {row.coverUrl ? (
                      <img
                        src={row.coverUrl}
                        alt=""
                        referrerPolicy="no-referrer"
                        className="h-14 w-10 rounded object-cover"
                      />
                    ) : (
                      <div className="h-14 w-10 rounded bg-zinc-800" />
                    )}
                  </td>
                  <td className="p-2">
                    <a
                      href={row.url}
                      target="_blank"
                      rel="noreferrer"
                      className="font-medium hover:underline"
                    >
                      {row.displayTitle}
                    </a>
                    {row.title !== row.displayTitle ? (
                      <div className="text-xs text-zinc-400">{row.title}</div>
                    ) : null}
                  </td>
                  <td
                    className={`whitespace-nowrap p-2 ${row.premiere === 'TBA' ? 'text-zinc-500' : ''}`}
                  >
                    {row.premiere}
                  </td>
                  <td className="whitespace-nowrap p-2 text-zinc-300">{row.broadcast ?? '—'}</td>
                  <td className="whitespace-nowrap p-2 text-zinc-300">
                    {row.type}
                    {row.episodes ? ` · ${row.episodes} eps` : ''}
                  </td>
                  <td className="p-2 text-zinc-300">{row.studio ?? '—'}</td>
                  <td className="p-2 pr-3 text-right tabular-nums text-zinc-300">
                    {row.members.toLocaleString('en-US')}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </form>
  );
}
