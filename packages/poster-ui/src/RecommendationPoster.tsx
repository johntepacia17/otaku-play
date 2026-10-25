'use client';

import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { fitInto } from './fit';
import { segmentHeadline } from './headline';
import { DEFAULT_FOCUS, computeImageBox } from './image-layout';
import { Masthead } from './Masthead';
import { rankingSubTitle } from './ranking-layout';
import { animeMetaLine, estimateTitleSize, formatScore } from './recommendation-layout';
import {
  POSTER,
  RECOMMENDATION,
  type RecommendationPosterAnime,
  type RecommendationPosterProps,
} from './tokens';

const { colors: C } = POSTER;
const RC = RECOMMENDATION;
/** Art at least this wide stays sharp behind the poster; smaller art (MAL covers) is blurred instead. */
const SHARP_WIDTH = 1000;
const FLOW_WIDTH = POSTER.width - RC.padding * 2;
const LIKED_TEXT_WIDTH = FLOW_WIDTH - RC.liked.padding * 2 - RC.liked.thumbWidth - 22;
const PICK_TEXT_WIDTH = FLOW_WIDTH - RC.pick.coverWidth - RC.pick.gap;

const ellipsis: CSSProperties = {
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

/**
 * Fixed-size (1080x1350) anime recommendation poster: "If you liked X" as a compact strip on top, the
 * recommended anime as a large cover with title, MAL score, year and genres below.
 * Same contract as <Poster/>: render at natural size for PNG export, scale with a CSS transform in previews.
 */
export function RecommendationPoster({
  heroImageUrl,
  heroImageSize,
  focus,
  tag,
  headline,
  highlight,
  liked,
  pick,
  brandName,
  brandHandle,
}: RecommendationPosterProps) {
  const headlineRef = useRef<HTMLHeadingElement>(null);
  const likedTitleRef = useRef<HTMLDivElement>(null);
  const pickTitleRef = useRef<HTMLDivElement>(null);
  const [sizes, setSizes] = useState(() => ({
    headline: RC.headline.minSize + 20,
    liked: estimateTitleSize(liked.displayTitle, { width: LIKED_TEXT_WIDTH, ...RC.likedTitle }),
    pick: estimateTitleSize(pick.displayTitle, { width: PICK_TEXT_WIDTH, ...RC.pickTitle }),
  }));
  // False until the measured fit has run, so a screenshot never captures unfitted text.
  const [ready, setReady] = useState(false);

  // Shrink the headline and both titles until they fit their line budgets.
  useLayoutEffect(() => {
    const apply = () => {
      const h = headlineRef.current;
      const l = likedTitleRef.current;
      const p = pickTitleRef.current;
      if (!h || !l || !p) return;
      setSizes({
        headline: fitInto(h, RC.headline),
        liked: fitInto(l, RC.likedTitle),
        pick: fitInto(p, RC.pickTitle),
      });
    };
    apply();
    // The first fit may run on the fallback font; fit again whenever web fonts finish loading.
    const fonts = document.fonts;
    if (fonts) {
      void fonts.ready.then(() => {
        apply();
        setReady(true);
      });
    } else {
      setReady(true);
    }
    fonts?.addEventListener('loadingdone', apply);
    return () => fonts?.removeEventListener('loadingdone', apply);
  }, [headline, highlight, liked.displayTitle, pick.displayTitle]);

  const sharp = !!heroImageSize && heroImageSize.width >= SHARP_WIDTH;
  const pickSubTitle = rankingSubTitle(pick.displayTitle, pick.title);
  const likedSubTitle = rankingSubTitle(liked.displayTitle, liked.title);

  const root: CSSProperties = {
    position: 'relative',
    width: POSTER.width,
    height: POSTER.height,
    overflow: 'hidden',
    background: RC.background,
    color: C.text,
    fontFamily: POSTER.headline.fontFamily,
  };

  return (
    <div style={root} data-poster-ready={ready ? 'true' : 'false'}>
      <div style={{ position: 'absolute', inset: 0, overflow: 'hidden' }}>
        {heroImageUrl ? (
          <img
            src={heroImageUrl}
            alt=""
            referrerPolicy="no-referrer"
            style={
              sharp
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
        <div
          style={{
            position: 'absolute',
            inset: 0,
            background: `linear-gradient(to bottom, rgba(7,9,15,0.55) 0%, rgba(7,9,15,0.38) 30%, rgba(7,9,15,0.62) 70%, rgba(7,9,15,0.9) 100%)`,
          }}
        />
      </div>

      <Masthead brandName={brandName} brandHandle={brandHandle} padding={RC.padding} />

      <LikedStrip
        anime={liked}
        subTitle={likedSubTitle}
        titleRef={likedTitleRef}
        fontSize={sizes.liked}
      />

      <div
        style={{
          position: 'absolute',
          left: RC.padding,
          right: RC.padding,
          top: RC.flow.top,
          bottom: RC.flow.bottom,
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        <Divider />

        {/* Spare height is split evenly above this block and above the pick; padding keeps a minimum gap. */}
        <div style={{ marginTop: 'auto', padding: '18px 0 28px' }}>
          <span
            style={{
              display: 'inline-block',
              background: C.pillBg,
              padding: '4px 18px',
              fontSize: 26,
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
              margin: '12px 0 0',
              fontSize: sizes.headline,
              lineHeight: RC.headline.lineHeight,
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

        <PickBlock
          anime={pick}
          subTitle={pickSubTitle}
          titleRef={pickTitleRef}
          fontSize={sizes.pick}
        />
      </div>
    </div>
  );
}

function LikedStrip({
  anime,
  subTitle,
  titleRef,
  fontSize,
}: {
  anime: RecommendationPosterAnime;
  subTitle: string | null;
  titleRef: React.RefObject<HTMLDivElement | null>;
  fontSize: number;
}) {
  const L = RC.liked;
  const meta = animeMetaLine(anime);
  return (
    <div
      style={{
        position: 'absolute',
        left: RC.padding,
        right: RC.padding,
        top: L.top,
        height: L.height,
        boxSizing: 'border-box',
        padding: L.padding,
        display: 'flex',
        alignItems: 'center',
        gap: 22,
        background: 'rgba(7,9,15,0.64)',
        border: '1px solid rgba(255,255,255,0.16)',
        borderRadius: 10,
      }}
    >
      <Cover
        url={anime.coverUrl}
        width={L.thumbWidth}
        height={L.thumbHeight}
        radius={6}
        border="2px solid rgba(255,255,255,0.4)"
      />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 20, fontWeight: 700, letterSpacing: 2.5, color: C.highlight }}>
          IF YOU LIKED
        </div>
        <div
          ref={titleRef}
          style={{ marginTop: 2, fontSize, lineHeight: RC.likedTitle.lineHeight, fontWeight: 800 }}
        >
          {anime.displayTitle}
        </div>
        {subTitle ? (
          <div style={{ ...ellipsis, fontSize: 20, fontWeight: 600, color: C.muted }}>
            {subTitle}
          </div>
        ) : null}
        <div style={{ marginTop: 6, fontSize: 24, fontWeight: 700 }}>
          <span style={{ color: C.highlight }}>★ {formatScore(anime.score)}</span>
          {meta ? <span style={{ color: C.muted, fontWeight: 600 }}> · {meta}</span> : null}
        </div>
      </div>
    </div>
  );
}

/** Dashed rule with an arrow pointing from the liked anime down to the recommendation. */
function Divider() {
  const line: CSSProperties = { flex: 1, borderTop: '2px dashed rgba(255,255,255,0.4)' };
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 16, height: 30 }}>
      <div style={line} />
      <svg width="30" height="30" viewBox="0 0 30 30" aria-hidden="true">
        <circle cx="15" cy="15" r="14" fill="none" stroke={C.highlight} strokeWidth="2" />
        <path d="M9 12.5 L15 19 L21 12.5 Z" fill={C.highlight} />
      </svg>
      <div style={line} />
    </div>
  );
}

function PickBlock({
  anime,
  subTitle,
  titleRef,
  fontSize,
}: {
  anime: RecommendationPosterAnime;
  subTitle: string | null;
  titleRef: React.RefObject<HTMLDivElement | null>;
  fontSize: number;
}) {
  const P = RC.pick;
  const genres = (anime.genres ?? []).slice(0, 3);
  return (
    // Full cover height by default; a two-line headline may shrink it a little (the art just crops more).
    <div
      style={{
        marginTop: 'auto',
        display: 'flex',
        gap: P.gap,
        height: P.coverHeight,
        minHeight: P.minCoverHeight,
        flexShrink: 1,
      }}
    >
      <Cover
        url={anime.coverUrl}
        width={P.coverWidth}
        radius={8}
        border={`3px solid ${C.highlight}`}
        shadow="0 18px 50px rgba(0,0,0,0.6)"
      />
      <div
        style={{
          flex: 1,
          minWidth: 0,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
        }}
      >
        <div>
          <div
            ref={titleRef}
            style={{
              fontSize,
              lineHeight: RC.pickTitle.lineHeight,
              fontWeight: 800,
              textWrap: 'balance',
              textShadow: '0 3px 18px rgba(0,0,0,0.5)',
            }}
          >
            {anime.displayTitle}
          </div>
          {subTitle ? (
            <div style={{ marginTop: 6, fontSize: 24, fontWeight: 600, color: C.muted }}>
              {subTitle}
            </div>
          ) : null}
        </div>

        <div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 12 }}>
            <span style={{ fontSize: 76, fontWeight: 800, color: C.highlight, lineHeight: 1 }}>
              ★ {formatScore(anime.score)}
            </span>
            <span style={{ fontSize: 22, fontWeight: 600, color: C.muted, letterSpacing: 1 }}>
              SCORE
            </span>
          </div>
          <div style={{ marginTop: 10, fontSize: 32, fontWeight: 700, letterSpacing: 0.5 }}>
            {animeMetaLine(anime)}
          </div>
          {genres.length > 0 ? (
            <div style={{ marginTop: 16, display: 'flex', flexWrap: 'wrap', gap: 10 }}>
              {genres.map((genre) => (
                <span
                  key={genre}
                  style={{
                    background: C.pillBg,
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
      </div>
    </div>
  );
}

export function Cover({
  url,
  width,
  height,
  radius,
  border,
  shadow,
}: {
  url: string | null;
  width: number;
  /** Omitted: stretches to the height of its flex row. */
  height?: number;
  radius: number;
  border: string;
  shadow?: string;
}) {
  return (
    <div
      style={{
        width,
        height,
        flexShrink: 0,
        borderRadius: radius,
        overflow: 'hidden',
        border,
        boxShadow: shadow,
        background: 'rgba(255,255,255,0.08)',
        boxSizing: 'border-box',
      }}
    >
      {url ? (
        <img
          src={url}
          alt=""
          referrerPolicy="no-referrer"
          style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
        />
      ) : null}
    </div>
  );
}
