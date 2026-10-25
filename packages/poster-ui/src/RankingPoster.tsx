'use client';

import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { fitFontSize, segmentHeadline } from './headline';
import { DEFAULT_FOCUS, computeImageBox } from './image-layout';
import { layoutHeight } from './fit';
import { Masthead } from './Masthead';
import { estimateHeadlineSize, formatRankChange, rankingSubTitle, rowMetrics } from './ranking-layout';
import { POSTER, RANKING, type RankingPosterItem, type RankingPosterProps } from './tokens';

const { colors: C } = POSTER;
const R = RANKING;
/** Art at least this wide stays sharp behind the hero; smaller art (MAL covers) is blurred instead. */
const SHARP_WIDTH = 1000;
const HERO_CONTENT_HEIGHT = R.hero.contentBottom - R.hero.contentTop;

const ellipsis: CSSProperties = {
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

/**
 * Fixed-size (1080x1350) season ranking poster: #1 as a hero block, the rest as compact rows.
 * Same contract as <Poster/>: render at natural size for PNG export, scale with a CSS transform in previews.
 */
export function RankingPoster({
  heroImageUrl,
  heroImageSize,
  focus,
  tag,
  headline,
  highlight,
  items,
  sourceNote,
  footerNote,
  championBadge,
  brandName,
  brandHandle,
}: RankingPosterProps) {
  const headlineRef = useRef<HTMLHeadingElement>(null);
  const [fontSize, setFontSize] = useState<number>(() => estimateHeadlineSize(headline));
  // False until the measured fit has run, so a screenshot never captures the unfitted headline.
  const [ready, setReady] = useState(false);

  // Shrink the headline until it fits in two lines.
  useLayoutEffect(() => {
    const el = headlineRef.current;
    if (!el) return;
    const fits = (size: number) => {
      el.style.fontSize = `${size}px`;
      // Layout height (see layoutHeight): unaffected by the preview's scale transform and by glyph overflow.
      return layoutHeight(el) <= size * R.headline.lineHeight * R.headline.maxLines + 1;
    };
    const apply = () => {
      const best = fitFontSize(fits, R.headline.minSize, R.headline.maxSize);
      // Leave the element at the chosen size even when React's state already holds it, since the
      // probes above wrote other sizes straight to the DOM.
      el.style.fontSize = `${best}px`;
      setFontSize(best);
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
  }, [headline, highlight]);

  const [champion, ...rest] = items;
  const metrics = rowMetrics(rest.length);
  const sharp = !!heroImageSize && heroImageSize.width >= SHARP_WIDTH;

  const footerLeft = footerNote ?? 'Season premieres ranked by MAL score';

  const root: CSSProperties = {
    position: 'relative',
    width: POSTER.width,
    height: POSTER.height,
    overflow: 'hidden',
    background: R.background,
    color: C.text,
    fontFamily: POSTER.headline.fontFamily,
  };

  return (
    <div style={root} data-poster-ready={ready ? 'true' : 'false'}>
      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          top: 0,
          height: R.hero.height + 60,
          overflow: 'hidden',
        }}
      >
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
                      { width: POSTER.width, height: R.hero.height + 60 },
                      focus ?? DEFAULT_FOCUS,
                    ),
                  }
                : {
                    position: 'absolute',
                    inset: -60,
                    width: 'calc(100% + 120px)',
                    height: 'calc(100% + 120px)',
                    maxWidth: 'none',
                    objectFit: 'cover',
                    filter: 'blur(34px) brightness(0.68) saturate(1.4)',
                  }
            }
          />
        ) : null}
        <div
          style={{
            position: 'absolute',
            inset: 0,
            background: `linear-gradient(to bottom, rgba(7,9,15,0.62) 0%, rgba(7,9,15,0.28) 38%, rgba(7,9,15,0.78) 82%, ${R.background} 100%)`,
          }}
        />
      </div>

      <Masthead brandName={brandName} brandHandle={brandHandle} padding={R.padding} />

      {champion ? (
        <Champion
          item={champion}
          tag={tag}
          headline={headline}
          highlight={highlight}
          fontSize={fontSize}
          headlineRef={headlineRef}
          badge={championBadge}
        />
      ) : null}

      <div style={{ position: 'absolute', left: R.padding, right: R.padding, top: R.rows.top }}>
        {rest.map((item, index) => (
          <Row key={item.rank} item={item} metrics={metrics} first={index === 0} />
        ))}
      </div>

      {footerLeft || sourceNote ? (
        <div
          style={{
            position: 'absolute',
            left: R.padding,
            right: R.padding,
            bottom: R.footer.bottom,
            display: 'flex',
            justifyContent: 'space-between',
            fontSize: R.footer.fontSize,
            fontWeight: 600,
            color: 'rgba(255,255,255,0.55)',
            letterSpacing: 0.3,
          }}
        >
          <span>{footerLeft}</span>
          <span>{sourceNote}</span>
        </div>
      ) : null}
    </div>
  );
}

function Champion({
  item,
  tag,
  headline,
  highlight,
  fontSize,
  headlineRef,
  badge,
}: {
  badge?: string | null;
  item: RankingPosterItem;
  tag: string;
  headline: string;
  highlight?: string | null;
  fontSize: number;
  headlineRef: React.RefObject<HTMLHeadingElement | null>;
}) {
  const subTitle = rankingSubTitle(item.displayTitle, item.title);
  const meta = [item.type, item.studio].filter(Boolean).join(' · ');
  const coverLeft = POSTER.width - R.padding - R.hero.coverWidth;
  const columnWidth = coverLeft - R.hero.gap - R.padding;

  return (
    <>
      <div
        style={{
          position: 'absolute',
          left: R.padding,
          top: R.hero.contentTop,
          width: columnWidth,
          height: HERO_CONTENT_HEIGHT,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          borderLeft: `${POSTER.accentBar.width}px solid ${C.highlight}`,
          paddingLeft: 28,
          boxSizing: 'border-box',
        }}
      >
        <div>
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
              margin: '14px 0 0',
              fontSize,
              lineHeight: R.headline.lineHeight,
              fontWeight: 800,
              textTransform: 'uppercase',
              textWrap: 'balance',
            }}
          >
            {segmentHeadline(headline, highlight).map((s, i) => (
              <span key={i} style={s.highlighted ? { color: C.highlight } : undefined}>
                {s.text}
              </span>
            ))}
          </h1>
        </div>

        <div>
          <div style={{ fontSize: 22, fontWeight: 700, letterSpacing: 1, color: C.highlight }}>
            {badge ?? 'NO. 1'}
            {meta ? <span style={{ color: C.muted, fontWeight: 600 }}> · {meta}</span> : null}
            {item.badge ? <Pill label={item.badge} size={16} /> : null}
          </div>
          <div
            style={{
              marginTop: 6,
              fontSize: 40,
              lineHeight: 1.08,
              fontWeight: 800,
              display: '-webkit-box',
              WebkitLineClamp: 2,
              WebkitBoxOrient: 'vertical',
              overflow: 'hidden',
            }}
          >
            {item.displayTitle}
          </div>
          {subTitle ? (
            <div
              style={{ ...ellipsis, marginTop: 2, fontSize: 22, fontWeight: 600, color: C.muted }}
            >
              {subTitle}
            </div>
          ) : null}
          <div style={{ marginTop: 8, display: 'flex', alignItems: 'baseline', gap: 10 }}>
            <span style={{ fontSize: 56, fontWeight: 800, color: C.highlight, lineHeight: 1 }}>
              ★ {item.score.toFixed(2)}
            </span>
            <span style={{ fontSize: 20, fontWeight: 600, color: C.muted, letterSpacing: 1 }}>
              MAL SCORE
            </span>
          </div>
          {item.rankChange !== undefined ? (
            <div style={{ marginTop: 6, display: 'flex' }}>
              <Change rankChange={item.rankChange} size={28} />
            </div>
          ) : null}
        </div>
      </div>

      <div
        style={{
          position: 'absolute',
          left: coverLeft,
          top: R.hero.contentTop + (HERO_CONTENT_HEIGHT - R.hero.coverHeight) / 2,
          width: R.hero.coverWidth,
          height: R.hero.coverHeight,
          borderRadius: 8,
          overflow: 'hidden',
          border: `3px solid ${C.highlight}`,
          boxShadow: '0 18px 50px rgba(0,0,0,0.6)',
          background: 'rgba(255,255,255,0.08)',
          boxSizing: 'border-box',
        }}
      >
        {item.coverUrl ? (
          <img
            src={item.coverUrl}
            alt=""
            referrerPolicy="no-referrer"
            style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
          />
        ) : null}
        <span
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            width: 64,
            height: 64,
            background: C.highlight,
            color: '#04121f',
            fontSize: 46,
            fontWeight: 800,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          1
        </span>
      </div>
    </>
  );
}

function Row({
  item,
  metrics,
  first,
}: {
  item: RankingPosterItem;
  metrics: ReturnType<typeof rowMetrics>;
  first: boolean;
}) {
  const { rowHeight, scale, thumb } = metrics;
  const subTitle = rankingSubTitle(item.displayTitle, item.title);

  return (
    <div
      style={{
        height: rowHeight,
        boxSizing: 'border-box',
        display: 'flex',
        alignItems: 'center',
        gap: 16 * scale,
        borderTop: first ? 'none' : '1px solid rgba(255,255,255,0.09)',
      }}
    >
      <span
        style={{
          width: 62 * scale,
          flexShrink: 0,
          fontSize: 40 * scale,
          fontWeight: 800,
          color: C.highlight,
          fontVariantNumeric: 'tabular-nums',
        }}
      >
        {String(item.rank).padStart(2, '0')}
      </span>
      <div
        style={{
          width: thumb.width,
          height: thumb.height,
          flexShrink: 0,
          borderRadius: 4,
          overflow: 'hidden',
          background: 'rgba(255,255,255,0.08)',
        }}
      >
        {item.coverUrl ? (
          <img
            src={item.coverUrl}
            alt=""
            referrerPolicy="no-referrer"
            style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
          />
        ) : null}
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 * scale, minWidth: 0 }}>
          <div
            style={{
              ...ellipsis,
              minWidth: 0,
              fontSize: 30 * scale,
              lineHeight: 1.15,
              fontWeight: 700,
            }}
          >
            {item.displayTitle}
          </div>
          {item.badge ? <Pill label={item.badge} size={14 * scale} /> : null}
        </div>
        {subTitle ? (
          <div
            style={{
              ...ellipsis,
              fontSize: 19 * scale,
              lineHeight: 1.2,
              fontWeight: 600,
              color: 'rgba(255,255,255,0.58)',
            }}
          >
            {subTitle}
          </div>
        ) : null}
      </div>
      <div
        style={{
          flexShrink: 0,
          fontSize: 36 * scale,
          fontWeight: 800,
          fontVariantNumeric: 'tabular-nums',
          textAlign: 'right',
          lineHeight: 1.1,
        }}
      >
        <div>
          <span style={{ color: C.highlight, fontSize: 24 * scale }}>★ </span>
          {item.score.toFixed(2)}
        </div>
        {item.rankChange !== undefined ? (
          <Change rankChange={item.rankChange} size={21 * scale} />
        ) : null}
      </div>
    </div>
  );
}

const TONE_COLOR = { up: '#4ade80', down: '#f87171', flat: '#9ca3af' } as const;

/** Week-over-week move in the chart: green arrow and places gained, red arrow and places lost, grey minus for unchanged or new. */
function Change({ rankChange, size }: { rankChange: number | null; size: number }) {
  const { text, tone } = formatRankChange(rankChange);
  const color = TONE_COLOR[tone];
  const icon = size * 0.8;
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'flex-end',
        gap: size * 0.3,
        fontSize: size,
        fontWeight: 700,
        lineHeight: 1.15,
        color,
        fontVariantNumeric: 'tabular-nums',
      }}
    >
      <svg width={icon} height={icon} viewBox="0 0 20 20" style={{ flexShrink: 0 }}>
        {tone === 'up' ? (
          <path d="M10 2 L19 17 H1 Z" fill={color} />
        ) : tone === 'down' ? (
          <path d="M10 18 L19 3 H1 Z" fill={color} />
        ) : (
          <rect x="1" y="7" width="18" height="6" rx="3" fill={color} />
        )}
      </svg>
      {text ? <span>{text}</span> : null}
    </div>
  );
}

/** Small outlined label such as "FIRST EP". */
function Pill({ label, size }: { label: string; size: number }) {
  return (
    <span
      style={{
        display: 'inline-block',
        flexShrink: 0,
        marginLeft: 10,
        padding: `${size * 0.12}px ${size * 0.6}px`,
        border: `2px solid ${C.highlight}`,
        borderRadius: 4,
        color: C.highlight,
        fontSize: size,
        fontWeight: 800,
        letterSpacing: 1,
        lineHeight: 1.2,
        textTransform: 'uppercase',
        whiteSpace: 'nowrap',
      }}
    >
      {label}
    </span>
  );
}
