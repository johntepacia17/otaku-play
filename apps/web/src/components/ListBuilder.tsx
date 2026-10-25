'use client';

import { useState, useTransition } from 'react';
import { createCuratedListAction, searchListAnimeAction, type ListSearchHit } from '@/app/actions';

/** Must match MIN_LIST_ITEMS / MAX_LIST_ITEMS in core. */
const MIN_ITEMS = 3;
const MAX_ITEMS = 20;
/** Must match LIST_PAGE_SIZE in core. */
const PAGE_SIZE = 4;

const meta = (anime: ListSearchHit) =>
  [anime.year, anime.type, anime.score ? `★ ${anime.score.toFixed(2)}` : null]
    .filter(Boolean)
    .join(' · ');

/**
 * Builds the list for a list poster: search anime (or paste MyAnimeList links), add them, put them in order,
 * then create the posters. The picked order is what the pages show.
 */
export function ListBuilder({ defaultTag }: { defaultTag: string }) {
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<ListSearchHit[]>([]);
  const [searched, setSearched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<ListSearchHit[]>([]);
  const [searching, startSearch] = useTransition();

  const runSearch = () => {
    if (!query.trim()) return;
    startSearch(async () => {
      const result = await searchListAnimeAction(query);
      setHits(result.hits);
      setError(result.error ?? null);
      setSearched(true);
    });
  };

  const add = (anime: ListSearchHit) =>
    setPicked((prev) =>
      prev.some((p) => p.malId === anime.malId) || prev.length >= MAX_ITEMS
        ? prev
        : [...prev, anime],
    );
  const remove = (malId: number) => setPicked((prev) => prev.filter((p) => p.malId !== malId));
  const move = (index: number, by: -1 | 1) =>
    setPicked((prev) => {
      const target = index + by;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      [next[index], next[target]] = [next[target]!, next[index]!];
      return next;
    });

  const ready = picked.length >= MIN_ITEMS;

  return (
    <div className="grid gap-8 lg:grid-cols-2">
      <section className="space-y-4">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-zinc-400">
          1. Find anime
        </h2>
        {/* Not a <form>: Enter runs the search without submitting the list. */}
        <div className="flex gap-3">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                runSearch();
              }
            }}
            placeholder="Title, MyAnimeList link or id"
            className="input"
          />
          <button
            type="button"
            onClick={runSearch}
            disabled={searching}
            className="btn-primary shrink-0"
          >
            {searching ? 'Searching…' : 'Search'}
          </button>
        </div>
        {error ? (
          <p className="rounded border border-red-900 bg-red-950 p-3 text-sm text-red-200">
            {error}
          </p>
        ) : null}
        <ul className="space-y-2">
          {hits.map((hit) => {
            const added = picked.some((p) => p.malId === hit.malId);
            return (
              <li
                key={hit.malId}
                className="flex items-center gap-3 rounded border border-[var(--border)] bg-[var(--panel)] p-2"
              >
                <Thumb url={hit.coverUrl} />
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-2 text-sm">{hit.title}</p>
                  <p className="text-xs text-zinc-400">{meta(hit)}</p>
                </div>
                <button
                  type="button"
                  onClick={() => add(hit)}
                  disabled={added || picked.length >= MAX_ITEMS}
                  className="btn shrink-0"
                >
                  {added ? 'Added' : 'Add'}
                </button>
              </li>
            );
          })}
          {searched && !searching && hits.length === 0 && !error ? (
            <li className="text-sm text-zinc-400">No anime found for “{query}”.</li>
          ) : null}
        </ul>
      </section>

      <form action={createCuratedListAction} className="space-y-4">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-zinc-400">
          2. Your list ({picked.length}/{MAX_ITEMS}, at least {MIN_ITEMS})
        </h2>
        <input type="hidden" name="malIds" value={picked.map((p) => p.malId).join(',')} />

        <ol className="space-y-2">
          {picked.map((anime, index) => (
            <li
              key={anime.malId}
              className="flex items-center gap-3 rounded border border-[var(--border)] bg-[var(--panel)] p-2"
            >
              <span className="w-6 shrink-0 text-right text-sm tabular-nums text-zinc-400">
                {index + 1}
              </span>
              <Thumb url={anime.coverUrl} />
              <div className="min-w-0 flex-1">
                <p className="line-clamp-2 text-sm">{anime.title}</p>
                <p className="text-xs text-zinc-400">{meta(anime)}</p>
              </div>
              <div className="flex shrink-0 gap-1">
                <button
                  type="button"
                  onClick={() => move(index, -1)}
                  disabled={index === 0}
                  className="btn"
                  aria-label={`Move ${anime.title} up`}
                >
                  ↑
                </button>
                <button
                  type="button"
                  onClick={() => move(index, 1)}
                  disabled={index === picked.length - 1}
                  className="btn"
                  aria-label={`Move ${anime.title} down`}
                >
                  ↓
                </button>
                <button
                  type="button"
                  onClick={() => remove(anime.malId)}
                  className="btn-danger"
                  aria-label={`Remove ${anime.title}`}
                >
                  ✕
                </button>
              </div>
            </li>
          ))}
          {picked.length === 0 ? (
            <li className="text-sm text-zinc-400">Search and add anime; they show up here.</li>
          ) : null}
        </ol>

        <div className="grid grid-cols-4 gap-3">
          <label className="col-span-1 block text-sm">
            <span className="mb-1 block text-zinc-400">Tag</span>
            <input name="tag" defaultValue={defaultTag} maxLength={20} className="input" />
          </label>
          <label className="col-span-3 block text-sm">
            <span className="mb-1 block text-zinc-400">Headline (the cover title)</span>
            <input
              name="headline"
              placeholder="Anime you should watch alone"
              className="input"
              required
            />
          </label>
          <label className="col-span-4 block text-sm">
            <span className="mb-1 block text-zinc-400">
              Blue highlight (optional, must appear in the headline)
            </span>
            <input name="highlight" placeholder="watch alone" className="input" />
          </label>
        </div>

        <button className="btn-primary" disabled={!ready}>
          Create poster set
        </button>
        {!ready ? (
          <p className="text-xs text-zinc-400">
            Add {MIN_ITEMS - picked.length} more anime to continue.
          </p>
        ) : (
          <p className="text-xs text-zinc-400">
            Makes a cover plus {Math.ceil(picked.length / PAGE_SIZE)}{' '}
            {Math.ceil(picked.length / PAGE_SIZE) === 1 ? 'page' : 'pages'} of up to four anime. You
            review it before anything is posted.
          </p>
        )}
      </form>
    </div>
  );
}

function Thumb({ url }: { url: string | null }) {
  return (
    <div className="h-16 w-11 shrink-0 overflow-hidden rounded bg-zinc-900">
      {url ? (
        <img src={url} alt="" referrerPolicy="no-referrer" className="h-full w-full object-cover" />
      ) : null}
    </div>
  );
}
