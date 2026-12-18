'use client';

import {
  AnniversaryPoster,
  CuratedListCover,
  CuratedListPage,
  Poster,
  RankingPoster,
  RecommendationPoster,
  type AnniversaryPosterAnime,
  type CuratedListPosterItem,
  type RecommendationPosterAnime,
} from '@otakuplay/poster-ui';
import { useEffect, useState } from 'react';
import {
  approveAndPublishAction,
  cancelScheduleAction,
  exportToCanvaAction,
  regeneratePostAction,
  rejectPostAction,
  savePostAction,
} from '@/app/actions';
import { LocalTime } from './LocalTime';

export interface RankingEditorItem {
  malId: number;
  rank: number;
  title: string;
  displayTitle: string;
  score: number;
  coverUrl: string | null;
  type: string;
  studio: string | null;
  /** Weekly charts: places moved since last week (null = none yet); undefined on season rankings. */
  rankChange?: number | null;
  badge?: string | null;
}

/** Hand-picked art is stored as `storage://art/<file>`; the browser gets it through /api/art. */
const viewableArt = (url: string | null | undefined) =>
  url?.startsWith('storage://art/') ? `/api/art/${url.slice('storage://art/'.length)}` : (url ?? null);

export interface ListEditorItem extends CuratedListPosterItem {
  malId: number;
}

export interface PostEditorProps {
  postId: string;
  template:
    'NEWS' | 'RANKING' | 'RECOMMENDATION' | 'ANNIVERSARY' | 'CURATED_LIST' | 'UPCOMING' | 'MEME';
  /** Season ranking data; null for other posters. */
  ranking: {
    items: RankingEditorItem[];
    sourceNote: string;
    footerNote?: string;
    championBadge?: string;
  } | null;
  /** Upcoming-season data; null for other posters and while the build job has not loaded the season. */
  upcoming: { items: ListEditorItem[] } | null;
  /** Recommendation data; null for other posters and while the build job has not loaded the anime. */
  recommendation: {
    liked: RecommendationPosterAnime;
    pick: RecommendationPosterAnime;
  } | null;
  /** Anniversary data; null for other posters and while the build job has not loaded the anime. */
  anniversary: {
    anime: AnniversaryPosterAnime;
    premiered: string;
    forDate: string;
  } | null;
  /** Curated list data; null for other posters and while the build job has not loaded the anime. */
  curatedList: { items: ListEditorItem[] } | null;
  /** Number of rendered images (cover + list pages); 1 for every other template. */
  posterPages: number;
  status: string;
  initial: {
    tag: string;
    headline: string;
    highlight: string;
    subtitle: string;
    caption: string;
    hashtags: string;
    imageUrl: string;
    imageCredit: string;
    /** Focus/zoom are kept as strings because they come from range inputs. */
    focusX: string;
    focusY: string;
    zoom: string;
    /** Season rankings: display title per MAL id (editable). Empty for news posters. */
    titles: Record<string, string>;
    /** Recommendation posters: editable display titles of the liked and the recommended anime. */
    likedTitle: string;
    pickTitle: string;
    /** Anniversary posters: editable display title of the anime. */
    animeTitle: string;
  };
  /** Pixel size of the saved image, when known. */
  imageSize: { width: number; height: number } | null;
  candidates: {
    id: string;
    url: string;
    width: number | null;
    height: number | null;
    source: string;
  }[];
  brand: { brandName: string; brandHandle: string };
  posterVersion: number;
  hasPoster: boolean;
  fbPostId: string | null;
  /** ISO instant Facebook will publish at; set while the post is SCHEDULED. */
  scheduledFor: string | null;
  canva: { enabled: boolean; connected: boolean; designUrl: string | null };
}

const SCALE = 0.4;
/** Facebook takes a scheduled time 10 min to 30 days ahead; must match core's SCHEDULE_MIN_MS / MAX_MS. */
const SCHEDULE_MIN_MS = 15 * 60 * 1000;
const SCHEDULE_MAX_MS = 30 * 24 * 60 * 60 * 1000 - 60 * 60 * 1000;

/** A Date as the "YYYY-MM-DDTHH:mm" string a datetime-local input uses, in the viewer's time zone. */
const toLocalInput = (date: Date) =>
  new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
/** Must match LIST_PAGE_SIZE / UPCOMING_PAGE_SIZE in core. */
const LIST_PAGE_SIZE = 1;
const UPCOMING_PAGE_SIZE = 4;

export function PostEditor(props: PostEditorProps) {
  const [f, setF] = useState(props.initial);
  const isRanking = props.template === 'RANKING' && !!props.ranking;
  const isUpcoming = props.template === 'UPCOMING' && !!props.upcoming;
  const isRecommendation = props.template === 'RECOMMENDATION';
  const recommendation = isRecommendation ? props.recommendation : null;
  const isAnniversary = props.template === 'ANNIVERSARY';
  const anniversary = isAnniversary ? props.anniversary : null;
  const isList = props.template === 'CURATED_LIST';
  // A reposted meme is shown and posted as downloaded: only its caption and hashtags are editable.
  const isMeme = props.template === 'MEME';
  // An upcoming-season set is previewed and edited like a list; its cards show dates instead of scores.
  const list = isList ? props.curatedList : isUpcoming ? props.upcoming : null;
  // Which image of a list set the live preview shows (0 is the cover).
  const [page, setPage] = useState(0);
  const listPageCount = list ? 1 + Math.ceil(list.items.length / (isUpcoming ? UPCOMING_PAGE_SIZE : LIST_PAGE_SIZE)) : 1;
  const set =
    (key: Exclude<keyof typeof f, 'titles'>) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setF((prev) => ({ ...prev, [key]: e.target.value }));

  const candidate = props.candidates.find((c) => c.url === f.imageUrl);
  const imageSize =
    candidate?.width && candidate.height
      ? { width: candidate.width, height: candidate.height }
      : f.imageUrl === props.initial.imageUrl
        ? props.imageSize
        : null;

  const setTitle = (malId: number) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setF((prev) => ({ ...prev, titles: { ...prev.titles, [String(malId)]: e.target.value } }));

  // Optional: a local date/time. Kept out of `f` so picking one never counts as an unsaved edit.
  const [scheduleLocal, setScheduleLocal] = useState('');
  const [scheduleBounds, setScheduleBounds] = useState<{ min: string; max: string } | null>(null);
  useEffect(() => {
    const now = Date.now();
    setScheduleBounds({
      min: toLocalInput(new Date(now + SCHEDULE_MIN_MS)),
      max: toLocalInput(new Date(now + SCHEDULE_MAX_MS)),
    });
  }, []);
  const scheduledAt = scheduleLocal ? new Date(scheduleLocal) : null;
  const scheduleIso =
    scheduledAt && !Number.isNaN(scheduledAt.getTime()) ? scheduledAt.toISOString() : '';
  const scheduled = props.status === 'SCHEDULED';

  const busy = ['GENERATING', 'PUBLISHING', 'APPROVED'].includes(props.status);
  const dirty = JSON.stringify(f) !== JSON.stringify(props.initial);
  // FAILED posts can be retried (approvePost accepts both); publish() refuses anything already on Facebook.
  const canApprove = ['READY', 'FAILED'].includes(props.status) && props.hasPoster && !dirty;
  const approveLabel = scheduleIso ? 'Schedule on Facebook' : 'Approve & publish to Facebook';

  return (
    <form className="grid gap-6 lg:grid-cols-[432px_1fr]">
      <input type="hidden" name="postId" value={props.postId} />

      <section className="space-y-3">
        <p className="text-xs uppercase tracking-wide text-zinc-400">
          Live preview (what you edit)
        </p>
        {list && listPageCount > 1 ? (
          <div className="flex flex-wrap gap-2">
            {Array.from({ length: listPageCount }, (_, index) => (
              <button
                key={index}
                type="button"
                onClick={() => setPage(index)}
                className={`rounded border px-3 py-1 text-sm ${
                  Math.min(page, listPageCount - 1) === index
                    ? 'border-[var(--accent)] text-white'
                    : 'border-zinc-700 text-zinc-400'
                }`}
              >
                {index === 0 ? 'Cover' : `Page ${index}`}
              </button>
            ))}
          </div>
        ) : null}
        {isMeme ? (
          props.hasPoster ? (
            <img
              src={`/api/posters/${props.postId}?v=${props.posterVersion}`}
              alt="The meme that gets posted"
              className="w-full rounded"
            />
          ) : (
            <div className="flex aspect-[4/5] items-center justify-center rounded border border-dashed border-zinc-700 text-sm text-zinc-500">
              No image
            </div>
          )
        ) : f.imageUrl &&
          f.headline &&
          (!isRanking || props.ranking!.items.length > 0) &&
          (!isUpcoming || props.upcoming!.items.length > 0) &&
          (!isRecommendation || recommendation) &&
          (!isAnniversary || anniversary) &&
          (!isList || list) ? (
          <div style={{ width: 1080 * SCALE, height: 1350 * SCALE, overflow: 'hidden' }}>
            <div style={{ transform: `scale(${SCALE})`, transformOrigin: 'top left' }}>
              {list ? (
                <ListPreview
                  items={list.items.map((item) => ({
                    ...item,
                    artUrl: viewableArt(item.artUrl),
                    displayTitle: f.titles[String(item.malId)]?.trim() || item.displayTitle,
                  }))}
                  page={Math.min(page, listPageCount - 1)}
                  pageCount={listPageCount}
                  layout={isUpcoming ? 'rows' : 'full'}
                  tag={f.tag || (isUpcoming ? 'UPCOMING SEASON' : 'RECOMMENDATIONS')}
                  headline={f.headline.toUpperCase()}
                  highlight={f.highlight.toUpperCase()}
                  heroImageUrl={viewableArt(f.imageUrl) ?? f.imageUrl}
                  heroImageSize={imageSize}
                  focus={{ x: Number(f.focusX), y: Number(f.focusY), zoom: Number(f.zoom) }}
                  brandName={props.brand.brandName}
                  brandHandle={props.brand.brandHandle}
                />
              ) : anniversary ? (
                <AnniversaryPoster
                  heroImageUrl={f.imageUrl}
                  heroImageSize={imageSize}
                  focus={{ x: Number(f.focusX), y: Number(f.focusY), zoom: Number(f.zoom) }}
                  tag={f.tag || 'ON THIS DAY'}
                  headline={f.headline.toUpperCase()}
                  highlight={f.highlight.toUpperCase()}
                  anime={{
                    ...anniversary.anime,
                    displayTitle: f.animeTitle.trim() || anniversary.anime.displayTitle,
                  }}
                  premiered={anniversary.premiered}
                  forDate={anniversary.forDate}
                  brandName={props.brand.brandName}
                  brandHandle={props.brand.brandHandle}
                />
              ) : recommendation ? (
                <RecommendationPoster
                  heroImageUrl={f.imageUrl}
                  heroImageSize={imageSize}
                  focus={{ x: Number(f.focusX), y: Number(f.focusY), zoom: Number(f.zoom) }}
                  tag={f.tag || 'WATCH NEXT'}
                  headline={f.headline.toUpperCase()}
                  highlight={f.highlight.toUpperCase()}
                  liked={{
                    ...recommendation.liked,
                    displayTitle: f.likedTitle.trim() || recommendation.liked.displayTitle,
                  }}
                  pick={{
                    ...recommendation.pick,
                    displayTitle: f.pickTitle.trim() || recommendation.pick.displayTitle,
                  }}
                  brandName={props.brand.brandName}
                  brandHandle={props.brand.brandHandle}
                />
              ) : isRanking ? (
                <RankingPoster
                  heroImageUrl={f.imageUrl}
                  heroImageSize={imageSize}
                  focus={{ x: Number(f.focusX), y: Number(f.focusY), zoom: Number(f.zoom) }}
                  tag={f.tag || 'SEASON RANKING'}
                  headline={f.headline.toUpperCase()}
                  highlight={f.highlight.toUpperCase()}
                  items={props.ranking!.items.map((item) => ({
                    ...item,
                    displayTitle: f.titles[String(item.malId)]?.trim() || item.displayTitle,
                  }))}
                  sourceNote={props.ranking!.sourceNote}
                  footerNote={props.ranking!.footerNote}
                  championBadge={props.ranking!.championBadge}
                  brandName={props.brand.brandName}
                  brandHandle={props.brand.brandHandle}
                />
              ) : (
                <Poster
                  imageUrl={f.imageUrl}
                  imageSize={imageSize}
                  focus={{ x: Number(f.focusX), y: Number(f.focusY), zoom: Number(f.zoom) }}
                  tag={f.tag || 'NEWS'}
                  headline={f.headline.toUpperCase()}
                  highlight={f.highlight.toUpperCase()}
                  subtitle={f.subtitle}
                  brandName={props.brand.brandName}
                  brandHandle={props.brand.brandHandle}
                />
              )}
            </div>
          </div>
        ) : (
          <div className="flex aspect-[4/5] items-center justify-center rounded border border-dashed border-zinc-700 text-sm text-zinc-500">
            {busy
              ? isRanking || isUpcoming
                ? 'Loading the season…'
                : isAnniversary || isList
                  ? 'Loading the anime…'
                  : isRecommendation
                    ? 'Loading the anime…'
                    : 'The agent is working…'
              : 'No draft yet'}
          </div>
        )}
        {props.hasPoster && !isMeme ? (
          <details className="text-sm text-zinc-400">
            <summary className="cursor-pointer">
              {props.posterPages > 1
                ? `Rendered PNGs (${props.posterPages} images, posted together)`
                : 'Rendered PNG (what gets posted)'}
            </summary>
            {Array.from({ length: props.posterPages }, (_, index) => (
              <img
                key={index}
                src={`/api/posters/${props.postId}?v=${props.posterVersion}&page=${index}`}
                alt={index === 0 ? 'Rendered poster' : `Rendered page ${index}`}
                className="mt-2 w-full rounded"
              />
            ))}
          </details>
        ) : null}
      </section>

      <section className="space-y-4">
        <div className={isMeme ? 'hidden' : 'grid grid-cols-4 gap-3'}>
          <Field label="Tag" className="col-span-1">
            <input
              name="tag"
              value={f.tag}
              onChange={set('tag')}
              className="input"
              maxLength={20}
            />
          </Field>
          <Field label="Headline" className="col-span-3">
            <input
              name="headline"
              value={f.headline}
              onChange={set('headline')}
              className="input"
            />
          </Field>
        </div>
        <Field
          label="Blue highlight (must appear in the headline)"
          className={isMeme ? 'hidden' : undefined}
        >
          <input
            name="highlight"
            value={f.highlight}
            onChange={set('highlight')}
            className="input"
          />
        </Field>
        {isRanking || isUpcoming || isRecommendation || isAnniversary || isList || isMeme ? null : (
          <Field label="Subtitle">
            <input
              name="subtitle"
              value={f.subtitle}
              onChange={set('subtitle')}
              className="input"
            />
          </Field>
        )}
        <Field label="Facebook caption">
          <textarea
            name="caption"
            value={f.caption}
            onChange={set('caption')}
            rows={4}
            className="input"
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Hashtags (space separated)">
            <input
              name="hashtags"
              value={f.hashtags}
              onChange={set('hashtags')}
              className="input"
            />
          </Field>
          <Field label="Image credit" className={isMeme ? 'hidden' : undefined}>
            <input
              name="imageCredit"
              value={f.imageCredit}
              onChange={set('imageCredit')}
              className="input"
            />
          </Field>
        </div>

        {isRanking ? (
          <fieldset className="space-y-2 rounded border border-[var(--border)] p-3">
            <legend className="px-1 text-sm text-zinc-400">
              Titles on the poster (English first, romaji shown underneath)
            </legend>
            {props.ranking!.items.map((item) => (
              <label key={item.malId} className="flex items-center gap-3 text-sm">
                <span className="w-8 shrink-0 text-right tabular-nums text-zinc-400">
                  {item.rank}
                </span>
                <input
                  name={`title-${item.malId}`}
                  value={f.titles[String(item.malId)] ?? item.displayTitle}
                  onChange={setTitle(item.malId)}
                  className="input"
                />
                <span className="w-14 shrink-0 text-right tabular-nums text-zinc-400">
                  {item.score.toFixed(2)}
                </span>
              </label>
            ))}
          </fieldset>
        ) : null}

        {recommendation ? (
          <fieldset className="space-y-2 rounded border border-[var(--border)] p-3">
            <legend className="px-1 text-sm text-zinc-400">
              Titles on the poster (English first, romaji shown underneath)
            </legend>
            <label className="flex items-center gap-3 text-sm">
              <span className="w-24 shrink-0 text-right text-zinc-400">If you liked</span>
              <input
                name="liked-title"
                value={f.likedTitle}
                onChange={set('likedTitle')}
                className="input"
              />
            </label>
            <label className="flex items-center gap-3 text-sm">
              <span className="w-24 shrink-0 text-right text-zinc-400">You might like</span>
              <input
                name="pick-title"
                value={f.pickTitle}
                onChange={set('pickTitle')}
                className="input"
              />
            </label>
          </fieldset>
        ) : null}

        {list ? (
          <fieldset className="space-y-2 rounded border border-[var(--border)] p-3">
            <legend className="px-1 text-sm text-zinc-400">
              {isUpcoming
                ? 'Titles on the posters (in premiere order; dates come from MyAnimeList)'
                : 'Titles on the posters (English first, romaji shown underneath)'}
            </legend>
            {list.items.map((item, index) => (
              <label key={item.malId} className="flex items-center gap-3 text-sm">
                <span className="w-8 shrink-0 text-right tabular-nums text-zinc-400">
                  {index + 1}
                </span>
                <input
                  name={`${isUpcoming ? 'upcoming-title' : 'list-title'}-${item.malId}`}
                  value={f.titles[String(item.malId)] ?? item.displayTitle}
                  onChange={setTitle(item.malId)}
                  className="input"
                />
                <span className="w-20 shrink-0 text-right tabular-nums text-zinc-400">
                  {typeof item.dateLabel === 'string'
                    ? item.dateLabel
                    : item.score === null
                      ? 'N/A'
                      : item.score.toFixed(2)}
                </span>
              </label>
            ))}
          </fieldset>
        ) : null}

        {anniversary ? (
          <fieldset className="space-y-2 rounded border border-[var(--border)] p-3">
            <legend className="px-1 text-sm text-zinc-400">
              Title on the poster (English first, romaji shown underneath)
            </legend>
            <label className="flex items-center gap-3 text-sm">
              <span className="w-24 shrink-0 text-right text-zinc-400">Anime</span>
              <input
                name="anime-title"
                value={f.animeTitle}
                onChange={set('animeTitle')}
                className="input"
              />
            </label>
          </fieldset>
        ) : null}

        <Field
          className={isMeme ? 'hidden' : undefined}
          label={
            isUpcoming
              ? 'Background image URL (defaults to the first anime’s cover; used on every image)'
              : isRanking
                ? 'Hero background image URL (defaults to the #1 cover)'
                : isList
                  ? 'Background image URL (defaults to the first anime’s cover; used on every image)'
                  : isRecommendation
                    ? 'Background image URL (defaults to the recommended anime’s cover)'
                    : isAnniversary
                      ? 'Background image URL (defaults to the anime’s cover)'
                      : 'Background image URL'
          }
        >
          <input name="imageUrl" value={f.imageUrl} onChange={set('imageUrl')} className="input" />
        </Field>
        <fieldset
          className={`space-y-2 rounded border border-[var(--border)] p-3 ${isMeme ? 'hidden' : ''}`}
        >
          <legend className="px-1 text-sm text-zinc-400">
            Image framing (keep faces above the headline)
          </legend>
          {!imageSize ? (
            <p className="text-xs text-amber-300">
              Framing needs a known image size; this image will be centred.
            </p>
          ) : null}
          <Slider
            label="Subject left ↔ right"
            name="focusX"
            value={f.focusX}
            min={0}
            max={1}
            step={0.01}
            onChange={set('focusX')}
          />
          <Slider
            label="Subject top ↔ bottom"
            name="focusY"
            value={f.focusY}
            min={0}
            max={1}
            step={0.01}
            onChange={set('focusY')}
          />
          <Slider
            label="Zoom"
            name="zoom"
            value={f.zoom}
            min={1}
            max={2.5}
            step={0.05}
            onChange={set('zoom')}
          />
        </fieldset>
        {props.candidates.length > 0 && !isMeme ? (
          <div className="flex flex-wrap gap-2">
            {props.candidates.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() =>
                  setF((prev) => ({ ...prev, imageUrl: c.url, imageCredit: prev.imageCredit }))
                }
                className={`overflow-hidden rounded border text-left ${
                  f.imageUrl === c.url ? 'border-[var(--accent)]' : 'border-zinc-700'
                }`}
                title={c.url}
              >
                <img
                  src={c.url}
                  alt=""
                  referrerPolicy="no-referrer"
                  className="h-24 w-20 object-cover"
                />
                <span className="block bg-zinc-900 px-1 text-[10px] text-zinc-400">
                  {c.width}×{c.height} · {c.source}
                </span>
              </button>
            ))}
          </div>
        ) : null}

        {scheduled && props.scheduledFor ? (
          <p className="rounded border border-violet-900 bg-violet-950 p-3 text-sm text-violet-200">
            Scheduled on Facebook for <LocalTime iso={props.scheduledFor} />. Facebook publishes it
            by itself. Cancel the schedule to edit it or pick another time.
          </p>
        ) : (
          <>
            <Field label="Schedule post (optional, your local time; leave empty to publish now)">
              <input
                type="datetime-local"
                value={scheduleLocal}
                onChange={(e) => setScheduleLocal(e.target.value)}
                min={scheduleBounds?.min}
                max={scheduleBounds?.max}
                className="input"
              />
            </Field>
            <input type="hidden" name="scheduledAt" value={scheduleIso} />
            <p className="-mt-2 text-xs text-zinc-500">
              Facebook accepts a time from 15 minutes to 30 days ahead and publishes it even when
              this app is off.
            </p>
          </>
        )}

        <div className="flex flex-wrap items-center gap-3 border-t border-[var(--border)] pt-4">
          <button
            formAction={savePostAction}
            disabled={busy || scheduled || !dirty}
            className="btn"
          >
            Save &amp; re-render
          </button>
          <button
            formAction={approveAndPublishAction}
            disabled={!canApprove}
            className="btn-primary"
            title={dirty ? 'Save and re-render your edits first' : undefined}
          >
            {approveLabel}
          </button>
          {scheduled ? (
            <button formAction={cancelScheduleAction} className="btn">
              Cancel schedule
            </button>
          ) : null}
          {isMeme ? null : (
            <button formAction={regeneratePostAction} disabled={busy || scheduled} className="btn">
              {isUpcoming
                ? 'Refresh dates'
                : isRanking
                  ? 'Refresh scores'
                  : isRecommendation || isAnniversary || isList
                    ? 'Refresh anime data'
                    : 'Regenerate with AI'}
            </button>
          )}
          <button
            formAction={rejectPostAction}
            disabled={props.status === 'PUBLISHED' || scheduled}
            className="btn-danger"
          >
            Reject
          </button>
          {props.canva.enabled && props.canva.connected && props.hasPoster ? (
            <button formAction={exportToCanvaAction} disabled={busy || dirty} className="btn">
              Send to Canva
            </button>
          ) : null}
          {props.canva.designUrl ? (
            <a href={props.canva.designUrl} target="_blank" rel="noreferrer" className="btn">
              Open in Canva
            </a>
          ) : null}
          {props.fbPostId ? (
            <span className="text-xs text-zinc-400">Facebook id: {props.fbPostId}</span>
          ) : null}
        </div>
      </section>
    </form>
  );
}

/** One image of a list set: the cover (page 0) or a page of up to four anime. */
function ListPreview({
  items,
  page,
  pageCount,
  layout,
  tag,
  headline,
  highlight,
  heroImageUrl,
  heroImageSize,
  focus,
  brandName,
  brandHandle,
}: {
  items: ListEditorItem[];
  page: number;
  pageCount: number;
  layout: 'rows' | 'full';
  tag: string;
  headline: string;
  highlight: string;
  heroImageUrl: string;
  heroImageSize: { width: number; height: number } | null;
  focus: { x: number; y: number; zoom: number };
  brandName: string;
  brandHandle: string;
}) {
  const art = { heroImageUrl, heroImageSize, focus, brandName, brandHandle };
  if (page === 0) {
    return (
      <CuratedListCover
        {...art}
        tag={tag}
        headline={headline}
        highlight={highlight}
        total={items.length}
      />
    );
  }
  const pageSize = layout === 'rows' ? UPCOMING_PAGE_SIZE : LIST_PAGE_SIZE;
  const first = (page - 1) * pageSize;
  return (
    <CuratedListPage
      // A new page has other rows, so remount to refit the titles.
      key={page}
      {...art}
      tag={tag}
      listTitle={headline}
      items={items.slice(first, first + pageSize)}
      layout={layout}
      firstNumber={first + 1}
      total={items.length}
      position={page + 1}
      pageCount={pageCount}
    />
  );
}

function Field({
  label,
  className = '',
  children,
}: {
  label: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <label className={`block text-sm ${className}`}>
      <span className="mb-1 block text-zinc-400">{label}</span>
      {children}
    </label>
  );
}

function Slider({
  label,
  name,
  value,
  min,
  max,
  step,
  onChange,
}: {
  label: string;
  name: string;
  value: string;
  min: number;
  max: number;
  step: number;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
}) {
  return (
    <label className="flex items-center gap-3 text-sm">
      <span className="w-44 shrink-0 text-zinc-400">{label}</span>
      <input
        type="range"
        name={name}
        value={value}
        min={min}
        max={max}
        step={step}
        onChange={onChange}
        className="flex-1 accent-[var(--accent)]"
      />
      <span className="w-10 text-right tabular-nums text-zinc-300">{Number(value).toFixed(2)}</span>
    </label>
  );
}
