'use client';

import { Poster } from '@otakuplay/poster-ui';
import { useState } from 'react';
import {
  approveAndPublishAction,
  exportToCanvaAction,
  regeneratePostAction,
  rejectPostAction,
  savePostAction,
} from '@/app/actions';

export interface PostEditorProps {
  postId: string;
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
  canva: { enabled: boolean; connected: boolean; designUrl: string | null };
}

const SCALE = 0.4;

export function PostEditor(props: PostEditorProps) {
  const [f, setF] = useState(props.initial);
  const set =
    (key: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setF((prev) => ({ ...prev, [key]: e.target.value }));

  const candidate = props.candidates.find((c) => c.url === f.imageUrl);
  const imageSize =
    candidate?.width && candidate.height
      ? { width: candidate.width, height: candidate.height }
      : f.imageUrl === props.initial.imageUrl
        ? props.imageSize
        : null;

  const busy = ['GENERATING', 'PUBLISHING', 'APPROVED'].includes(props.status);
  const dirty = JSON.stringify(f) !== JSON.stringify(props.initial);
  const canApprove = props.status === 'READY' && props.hasPoster && !dirty;

  return (
    <form className="grid gap-6 lg:grid-cols-[432px_1fr]">
      <input type="hidden" name="postId" value={props.postId} />

      <section className="space-y-3">
        <p className="text-xs uppercase tracking-wide text-zinc-400">
          Live preview (what you edit)
        </p>
        {f.imageUrl && f.headline ? (
          <div style={{ width: 1080 * SCALE, height: 1350 * SCALE, overflow: 'hidden' }}>
            <div style={{ transform: `scale(${SCALE})`, transformOrigin: 'top left' }}>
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
            </div>
          </div>
        ) : (
          <div className="flex aspect-[4/5] items-center justify-center rounded border border-dashed border-zinc-700 text-sm text-zinc-500">
            {busy ? 'The agent is working…' : 'No draft yet'}
          </div>
        )}
        {props.hasPoster ? (
          <details className="text-sm text-zinc-400">
            <summary className="cursor-pointer">Rendered PNG (what gets posted)</summary>
            <img
              src={`/api/posters/${props.postId}?v=${props.posterVersion}`}
              alt="Rendered poster"
              className="mt-2 w-full rounded"
            />
          </details>
        ) : null}
      </section>

      <section className="space-y-4">
        <div className="grid grid-cols-4 gap-3">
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
        <Field label="Gold highlight (must appear in the headline)">
          <input
            name="highlight"
            value={f.highlight}
            onChange={set('highlight')}
            className="input"
          />
        </Field>
        <Field label="Subtitle">
          <input name="subtitle" value={f.subtitle} onChange={set('subtitle')} className="input" />
        </Field>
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
          <Field label="Image credit">
            <input
              name="imageCredit"
              value={f.imageCredit}
              onChange={set('imageCredit')}
              className="input"
            />
          </Field>
        </div>

        <Field label="Background image URL">
          <input name="imageUrl" value={f.imageUrl} onChange={set('imageUrl')} className="input" />
        </Field>
        <fieldset className="space-y-2 rounded border border-[var(--border)] p-3">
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
        {props.candidates.length > 0 ? (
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
                <img src={c.url} alt="" className="h-24 w-20 object-cover" />
                <span className="block bg-zinc-900 px-1 text-[10px] text-zinc-400">
                  {c.width}×{c.height} · {c.source}
                </span>
              </button>
            ))}
          </div>
        ) : null}

        <div className="flex flex-wrap items-center gap-3 border-t border-[var(--border)] pt-4">
          <button formAction={savePostAction} disabled={busy || !dirty} className="btn">
            Save &amp; re-render
          </button>
          <button
            formAction={approveAndPublishAction}
            disabled={!canApprove}
            className="btn-primary"
            title={dirty ? 'Save and re-render your edits first' : undefined}
          >
            Approve &amp; publish to Facebook
          </button>
          <button formAction={regeneratePostAction} disabled={busy} className="btn">
            Regenerate with AI
          </button>
          <button
            formAction={rejectPostAction}
            disabled={props.status === 'PUBLISHED'}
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
