'use client';

import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { fitInto } from './fit';
import { segmentHeadline } from './headline';
import { DEFAULT_FOCUS, computeImageBox } from './image-layout';
import { Masthead } from './Masthead';
import { dateLabelSize } from './curated-list-layout';
import { animeMetaLine, estimateTitleSize, formatScore } from './recommendation-layout';
import {
  CURATED_LIST,
  POSTER,
  type CuratedListCoverProps,
  type CuratedListPageProps,
  type CuratedListPosterItem,
} from './tokens';

const { colors: C } = POSTER;
const CL = CURATED_LIST;
/** Art at least this wide stays sharp behind the poster; smaller art (MAL covers) is blurred instead. */
const SHARP_WIDTH = 1000;
const ROW_WIDTH = POSTER.width - CL.padding * 2;
const TITLE_WIDTH =
  ROW_WIDTH - CL.row.numberWidth - CL.row.scorePanelWidth - CL.row.scoreInset - CL.row.textGap * 2;

const ellipsis: CSSProperties = {
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

const root: CSSProperties = {
  position: 'relative',
  width: POSTER.width,
  height: POSTER.height,
  overflow: 'hidden',
  background: CL.background,
  color: C.text,
  fontFamily: POSTER.headline.fontFamily,
};

/** Runs `apply` now and again whenever web fonts finish loading; `onReady` fires once fonts are in. */
function useFontFit(apply: () => void, onReady: () => void, deps: unknown[]) {
  useLayoutEffect(() => {
    apply();
    const fonts = document.fonts;
    if (fonts) {
      void fonts.ready.then(() => {
        apply();
        onReady();
      });
    } else {
      onReady();
    }
    fonts?.addEventListener('loadingdone', apply);
    return () => fonts?.removeEventListener('loadingdone', apply);
  }, deps);
}

/** The same art on every image of the set, so the pages read as one carousel. */
function Backdrop({
  heroImageUrl,
  heroImageSize,
  focus,
  gradient,
  alwaysSharp = false,
}: {
  heroImageUrl: string | null;
  heroImageSize?: { width: number; height: number } | null;
  focus?: { x: number; y: number; zoom: number } | null;
  gradient: string;
  /** Show small art unblurred (upscaled) instead of blurring it. */
  alwaysSharp?: boolean;
}) {
  const sharp = !!heroImageSize && (alwaysSharp || heroImageSize.width >= SHARP_WIDTH);
  return (
    <div style={{ position: 'absolute', inset: 0, overflow: 'hidden' }}>
      {heroImageUrl ? (
        <img
          src={heroImageUrl}
          alt=""
          referrerPolicy="no-referrer"
          style={
            alwaysSharp && !heroImageSize
              ? // Size not measured yet (the dashboard preview): plain cover-fit, still unblurred.
                {
                  position: 'absolute',
                  inset: 0,
                  width: '100%',
                  height: '100%',
                  maxWidth: 'none',
                  objectFit: 'cover',
                  objectPosition: 'center 25%',
                }
              : sharp
                ? {
                    position: 'absolute',
                    maxWidth: 'none',
                    ...computeImageBox(
                      heroImageSize!,
                      { width: POSTER.width, height: POSTER.height },
                      focus ?? DEFAULT_FOCUS,
                    ),
                  }
                : {
                    position: 'absolute',
                    inset: -80,
                    width: 'calc(100% + 160px)',
                    height: 'calc(100% + 160px)',
                    maxWidth: 'none',
                    objectFit: 'cover',
                    filter: 'blur(44px) brightness(0.72) saturate(1.5)',
                  }
          }
        />
      ) : null}
      <div style={{ position: 'absolute', inset: 0, background: gradient }} />
    </div>
  );
}

/**
 * First image of a list post: the list title over the hero art, over a random preview image from the
 * list and a "swipe" hint. Same contract as <Poster/>: render at natural size for PNG export, scale in previews.
 */
export function CuratedListCover({
  heroImageUrl,
  heroImageSize,
  focus,
  tag,
  headline,
  highlight,
  total,
  brandName,
  brandHandle,
}: CuratedListCoverProps) {
  const headlineRef = useRef<HTMLHeadingElement>(null);
  const [size, setSize] = useState<number>(CL.headline.minSize + 20);
  // False until the measured fit has run, so a screenshot never captures unfitted text.
  const [ready, setReady] = useState(false);

  useFontFit(
    () => {
      if (headlineRef.current) setSize(fitInto(headlineRef.current, CL.headline));
    },
    () => setReady(true),
    [headline, highlight],
  );

  return (
    <div style={root} data-poster-ready={ready ? 'true' : 'false'}>
      <Backdrop
        heroImageUrl={heroImageUrl}
        heroImageSize={heroImageSize}
        focus={focus}
        alwaysSharp
        gradient="linear-gradient(to bottom, rgba(7,9,15,0.5) 0%, rgba(7,9,15,0.1) 30%, rgba(7,9,15,0.62) 62%, rgba(7,9,15,0.94) 100%)"
      />
      <Masthead brandName={brandName} brandHandle={brandHandle} padding={CL.padding + 8} />

      {/* Fan on top (takes the spare height, centred in it), headline block under it. */}
      <div
        style={{
          position: 'absolute',
          left: CL.padding + 8,
          right: CL.padding + 8,
          top: CL.cover.top,
          bottom: CL.cover.bottom,
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {/* Spare height above the headline: the background art shows through. */}
        <div style={{ flex: 1, minHeight: 0 }} />

        <div style={{ flexShrink: 0 }}>
          <span
            style={{
              display: 'inline-block',
              background: C.pillBg,
              padding: '4px 18px',
              fontSize: 28,
              fontWeight: 700,
              letterSpacing: 1,
              textTransform: 'uppercase',
            }}
          >
            {tag}
          </span>
          <h1
            ref={headlineRef}
            style={{
              margin: '14px 0 0',
              fontSize: size,
              lineHeight: CL.headline.lineHeight,
              fontWeight: 800,
              textTransform: 'uppercase',
              textWrap: 'balance',
              textShadow: '0 4px 24px rgba(0,0,0,0.55)',
            }}
          >
            {segmentHeadline(headline, highlight).map((s, i) => (
              <span key={i} style={s.highlighted ? { color: C.highlight } : undefined}>
                {s.text}
              </span>
            ))}
          </h1>
        </div>
      </div>

      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 48,
          textAlign: 'center',
          fontSize: 30,
          fontWeight: 700,
          letterSpacing: 3,
          color: C.muted,
        }}
      >
        {total} {total === 1 ? 'TITLE' : 'TITLES'} · SWIPE FOR THE LIST →
      </div>
    </div>
  );
}

/**
 * A list page: up to four anime as wide cards. Each card has the anime's AniList banner behind it (the
 * blurred cover when there is none), a number strip, the title, year · episodes, genres and a big MAL
 * score. Row height is fixed, so every page of the set lines up; a short last page ends with a follow card.
 */
export function CuratedListPage(props: CuratedListPageProps) {
  return props.layout === 'rows' ? <RowsPage {...props} /> : <FullPage {...props} />;
}

function RowsPage({
  heroImageUrl,
  heroImageSize,
  focus,
  tag,
  listTitle,
  items,
  firstNumber,
  total,
  position,
  pageCount,
  brandName,
  brandHandle,
}: CuratedListPageProps) {
  const headlineRef = useRef<HTMLHeadingElement>(null);
  const titleRefs = useRef<(HTMLDivElement | null)[]>([]);
  const [headlineSize, setHeadlineSize] = useState<number>(CL.header.headline.minSize + 8);
  const [sizes, setSizes] = useState(() =>
    items.map((item) => estimateTitleSize(item.displayTitle, { width: TITLE_WIDTH, ...CL.title })),
  );
  const [ready, setReady] = useState(false);

  useFontFit(
    () => {
      if (headlineRef.current) setHeadlineSize(fitInto(headlineRef.current, CL.header.headline));
      setSizes(
        items.map((_, index) => {
          const el = titleRefs.current[index];
          return el ? fitInto(el, CL.title) : CL.title.minSize;
        }),
      );
    },
    () => setReady(true),
    [listTitle, items.map((item) => item.displayTitle).join('|')],
  );

  const last = firstNumber + items.length - 1;
  // Space left under a short last page, for the follow card.
  const spare = (CL.rowsPerPage - items.length) * (CL.rows.height + CL.rows.gap);

  return (
    <div style={root} data-poster-ready={ready ? 'true' : 'false'}>
      <Backdrop
        heroImageUrl={heroImageUrl}
        heroImageSize={heroImageSize}
        focus={focus}
        gradient="linear-gradient(to bottom, rgba(7,9,15,0.82) 0%, rgba(7,9,15,0.84) 100%)"
      />
      <Masthead brandName={brandName} brandHandle={brandHandle} padding={CL.padding} />

      <div
        style={{
          position: 'absolute',
          left: CL.padding,
          right: CL.padding,
          top: CL.header.top,
          height: CL.header.height,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          textAlign: 'center',
          gap: 10,
        }}
      >
        <div style={{ fontSize: 24, fontWeight: 700, letterSpacing: 6, color: C.highlight }}>
          {tag.toUpperCase()}
        </div>
        <h1
          ref={headlineRef}
          style={{
            margin: 0,
            fontSize: headlineSize,
            lineHeight: CL.header.headline.lineHeight,
            fontWeight: 800,
            textTransform: 'uppercase',
            textWrap: 'balance',
            textShadow: '0 4px 24px rgba(0,0,0,0.55)',
          }}
        >
          {listTitle}
        </h1>
        <div style={{ fontSize: 22, fontWeight: 700, letterSpacing: 3, color: C.muted }}>
          {firstNumber === last ? firstNumber : `${firstNumber}–${last}`} OF {total}
        </div>
      </div>

      <div
        style={{
          position: 'absolute',
          left: CL.padding,
          right: CL.padding,
          top: CL.rows.top,
          display: 'flex',
          flexDirection: 'column',
          gap: CL.rows.gap,
        }}
      >
        {items.map((item, index) => (
          <Row
            key={index}
            item={item}
            number={firstNumber + index}
            fontSize={sizes[index] ?? CL.title.minSize}
            titleRef={(el) => {
              titleRefs.current[index] = el;
            }}
          />
        ))}
        {items.length < CL.rowsPerPage && spare >= CL.rows.height ? (
          <FollowCard
            height={Math.min(spare - CL.rows.gap, CL.followMaxHeight)}
            brandHandle={brandHandle}
          />
        ) : null}
      </div>

      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: CL.footer.bottom,
          textAlign: 'center',
          fontSize: CL.footer.fontSize,
          fontWeight: 600,
          letterSpacing: 1.5,
          color: C.muted,
        }}
      >
        {brandHandle} · {position}/{pageCount}
      </div>
    </div>
  );
}

const FULL = {
  title: { minSize: 56, maxSize: 96, maxLines: 3, lineHeight: 1.04 },
} as const;

/**
 * One anime fills the whole page: its art covers the full 1080x1350 with the list title and number up top
 * and the title, year · episodes, genres and MAL score over a dark fade at the bottom.
 */
function FullPage({
  items,
  firstNumber,
  total,
  position,
  pageCount,
  brandName,
  brandHandle,
}: CuratedListPageProps) {
  const item = items[0];
  const titleRef = useRef<HTMLDivElement>(null);
  const [titleSize, setTitleSize] = useState<number>(FULL.title.minSize + 10);
  const [ready, setReady] = useState(false);

  useFontFit(
    () => {
      if (titleRef.current) setTitleSize(fitInto(titleRef.current, FULL.title));
    },
    () => setReady(true),
    [item?.displayTitle],
  );
  if (!item) return null;

  const genres = (item.genres ?? []).slice(0, 3);
  const meta = animeMetaLine({ ...item, type: null });
  const art = item.artUrl ?? item.coverUrl ?? item.bannerUrl ?? null;

  return (
    <div style={root} data-poster-ready={ready ? 'true' : 'false'}>
      {art ? (
        <img
          src={art}
          alt=""
          referrerPolicy="no-referrer"
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            maxWidth: 'none',
            objectFit: 'cover',
            objectPosition: 'center 25%',
          }}
        />
      ) : null}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          background:
            'linear-gradient(to bottom, rgba(7,9,15,0.8) 0%, rgba(7,9,15,0.15) 22%, rgba(7,9,15,0) 42%, rgba(7,9,15,0.78) 68%, rgba(7,9,15,0.96) 100%)',
        }}
      />
      {/* Brand name runs up the left edge, from the top-left corner, instead of a header bar. */}
      <div
        style={{
          position: 'absolute',
          left: 22,
          top: 28,
          writingMode: 'vertical-rl',
          transform: 'rotate(180deg)',
          fontSize: 28,
          fontWeight: 700,
          letterSpacing: 6,
          textTransform: 'uppercase',
          color: 'rgba(255,255,255,0.85)',
          textShadow: '0 2px 10px rgba(0,0,0,0.8)',
        }}
      >
        {brandName}
      </div>

      <div
        style={{
          position: 'absolute',
          left: CL.padding,
          right: CL.padding,
          bottom: 80,
          display: 'flex',
          alignItems: 'flex-end',
          gap: 32,
        }}
      >
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div
            style={{
              alignSelf: 'flex-start',
              background: C.highlight,
              color: CL.background,
              padding: '6px 22px',
              fontSize: 44,
              fontWeight: 800,
              lineHeight: 1,
            }}
          >
            {String(firstNumber).padStart(2, '0')} / {total}
          </div>
          <div
            ref={titleRef}
            style={{
              fontSize: titleSize,
              lineHeight: FULL.title.lineHeight,
              fontWeight: 800,
              textShadow: '0 4px 20px rgba(0,0,0,0.8)',
            }}
          >
            {(() => {
              // "Character - Anime": the character name (before the first " - ") is highlighted blue.
              const at = item.displayTitle.indexOf(' - ');
              if (at < 1) return item.displayTitle;
              return (
                <>
                  <span style={{ color: C.highlight }}>{item.displayTitle.slice(0, at)}</span>
                  {item.displayTitle.slice(at)}
                </>
              );
            })()}
          </div>
          {meta ? (
            <div
              style={{
                fontSize: 34,
                fontWeight: 700,
                letterSpacing: 0.5,
                textShadow: '0 2px 12px rgba(0,0,0,0.8)',
              }}
            >
              {meta}
            </div>
          ) : null}
          {genres.length > 0 ? (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
              {genres.map((genre) => (
                <span
                  key={genre}
                  style={{
                    background: 'rgba(255,255,255,0.22)',
                    padding: '4px 16px',
                    fontSize: 24,
                    fontWeight: 700,
                    letterSpacing: 0.5,
                    textTransform: 'uppercase',
                  }}
                >
                  {genre}
                </span>
              ))}
            </div>
          ) : null}
        </div>

        <div
          style={{
            flexShrink: 0,
            width: 230,
            boxSizing: 'border-box',
            padding: '16px 0 14px',
            textAlign: 'center',
            background: 'rgba(7,9,15,0.62)',
            border: '1px solid rgba(255,255,255,0.22)',
            borderRadius: 16,
          }}
        >
          {typeof item.dateLabel === 'string' ? (
            <div style={{ fontSize: 56, fontWeight: 800, lineHeight: 1 }}>{item.dateLabel}</div>
          ) : (
            <>
              <div style={{ fontSize: 76, fontWeight: 800, lineHeight: 1, whiteSpace: 'nowrap' }}>
                <span style={{ color: C.highlight, fontSize: 44, marginRight: 8 }}>★</span>
                {formatScore(item.score)}
              </div>
              <div
                style={{
                  marginTop: 6,
                  fontSize: 20,
                  fontWeight: 700,
                  letterSpacing: 3,
                  color: C.muted,
                }}
              >
                MAL SCORE
              </div>
            </>
          )}
        </div>
      </div>

      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: CL.footer.bottom,
          textAlign: 'center',
          fontSize: CL.footer.fontSize,
          fontWeight: 600,
          letterSpacing: 1.5,
          color: C.muted,
        }}
      >
        {brandHandle} · {position}/{pageCount}
      </div>
    </div>
  );
}

function Row({
  item,
  number,
  fontSize,
  titleRef,
}: {
  item: CuratedListPosterItem;
  number: number;
  fontSize: number;
  titleRef: (el: HTMLDivElement | null) => void;
}) {
  const R = CL.row;
  const genres = (item.genres ?? []).slice(0, 3);
  // Year and episodes only: the media type ("TV") is left off list pages.
  const meta = animeMetaLine({ ...item, type: null });
  return (
    <div
      style={{
        position: 'relative',
        height: CL.rows.height,
        boxSizing: 'border-box',
        borderRadius: R.radius,
        overflow: 'hidden',
        background: '#10131c',
        border: '1px solid rgba(255,255,255,0.2)',
        boxShadow: '0 10px 30px rgba(0,0,0,0.45)',
      }}
    >
      {/* Art: the wide banner, or the portrait cover blurred and darkened when AniList has none. */}
      {item.bannerUrl ? (
        <img
          src={item.bannerUrl}
          alt=""
          referrerPolicy="no-referrer"
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            objectPosition: 'center 30%',
          }}
        />
      ) : item.coverUrl ? (
        // No banner: the portrait cover, crisp, on the right half of the card (a full-width blur of a small
        // cover looks muddy next to banner cards). The fade below hides its left edge behind the text.
        <img
          src={item.coverUrl}
          alt=""
          referrerPolicy="no-referrer"
          style={{
            position: 'absolute',
            right: 0,
            top: 0,
            bottom: 0,
            width: '58%',
            objectFit: 'cover',
            objectPosition: 'center 20%',
            filter: 'brightness(0.9) saturate(1.1)',
            // Fade the left edge into the card instead of cutting it off.
            WebkitMaskImage: 'linear-gradient(90deg, transparent 0%, #000 38%)',
            maskImage: 'linear-gradient(90deg, transparent 0%, #000 38%)',
          }}
        />
      ) : null}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          background:
            'linear-gradient(90deg, rgba(7,9,15,0.94) 0%, rgba(7,9,15,0.8) 38%, rgba(7,9,15,0.2) 72%, rgba(7,9,15,0.4) 100%)',
        }}
      />

      <div
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          bottom: 0,
          width: R.numberWidth,
          background: C.highlight,
          color: CL.background,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: 46,
          fontWeight: 800,
          lineHeight: 1,
        }}
      >
        {String(number).padStart(2, '0')}
      </div>

      <div
        style={{
          position: 'absolute',
          left: R.numberWidth + R.textGap,
          right: R.scorePanelWidth + R.scoreInset + R.textGap,
          top: 0,
          bottom: 0,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          gap: 8,
        }}
      >
        <div
          ref={titleRef}
          style={{
            fontSize,
            lineHeight: CL.title.lineHeight,
            fontWeight: 800,
            textShadow: '0 3px 14px rgba(0,0,0,0.7)',
          }}
        >
          {item.displayTitle}
        </div>
        {meta ? (
          <div
            style={{
              fontSize: 26,
              fontWeight: 700,
              letterSpacing: 0.5,
              textShadow: '0 2px 10px rgba(0,0,0,0.7)',
            }}
          >
            {meta}
          </div>
        ) : null}
        {genres.length > 0 ? (
          <div style={{ display: 'flex', gap: 8, height: 32, overflow: 'hidden' }}>
            {genres.map((genre) => (
              <span
                key={genre}
                style={{
                  ...ellipsis,
                  flexShrink: 0,
                  background: 'rgba(255,255,255,0.22)',
                  padding: '2px 12px',
                  fontSize: 20,
                  fontWeight: 700,
                  letterSpacing: 0.5,
                  textTransform: 'uppercase',
                }}
              >
                {genre}
              </span>
            ))}
          </div>
        ) : null}
      </div>

      <div
        style={{
          position: 'absolute',
          right: R.scoreInset,
          top: '50%',
          transform: 'translateY(-50%)',
          width: R.scorePanelWidth,
          boxSizing: 'border-box',
          padding: '12px 0 10px',
          textAlign: 'center',
          background: 'rgba(7,9,15,0.62)',
          border: '1px solid rgba(255,255,255,0.22)',
          borderRadius: 14,
        }}
      >
        {typeof item.dateLabel === 'string' ? (
          // An upcoming-season card: the premiere date takes the score's place.
          <>
            <div
              style={{
                fontSize: dateLabelSize(item.dateLabel),
                fontWeight: 800,
                lineHeight: 1,
                whiteSpace: 'nowrap',
              }}
            >
              {item.dateLabel}
            </div>
            {item.dateSub ? (
              <div
                style={{
                  marginTop: 8,
                  fontSize: 18,
                  fontWeight: 700,
                  letterSpacing: 2,
                  color: C.muted,
                  textTransform: 'uppercase',
                  whiteSpace: 'nowrap',
                }}
              >
                {item.dateSub}
              </div>
            ) : null}
          </>
        ) : (
          <>
            <div style={{ fontSize: 66, fontWeight: 800, lineHeight: 1, whiteSpace: 'nowrap' }}>
              <span style={{ color: C.highlight, fontSize: 38, marginRight: 8 }}>★</span>
              {formatScore(item.score)}
            </div>
            <div
              style={{
                marginTop: 6,
                fontSize: 18,
                fontWeight: 700,
                letterSpacing: 2,
                color: C.muted,
              }}
            >
              MAL SCORE
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** Fills the empty space under a short last page. */
function FollowCard({ height, brandHandle }: { height: number; brandHandle: string }) {
  return (
    <div
      style={{
        height,
        boxSizing: 'border-box',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 10,
        border: '2px dashed rgba(255,255,255,0.35)',
        borderRadius: 12,
        textAlign: 'center',
      }}
    >
      <div style={{ fontSize: 28, fontWeight: 700, letterSpacing: 3, color: C.muted }}>
        WANT MORE LISTS LIKE THIS?
      </div>
      <div style={{ fontSize: 60, fontWeight: 800, color: C.highlight }}>FOLLOW {brandHandle}</div>
    </div>
  );
}
