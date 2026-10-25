'use client';

import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import {
  calendarParts,
  factsLine,
  premiereLine,
  timelineTicks,
  yearsBetween,
} from './anniversary-layout';
import { fitInto } from './fit';
import { segmentHeadline } from './headline';
import { DEFAULT_FOCUS, computeImageBox } from './image-layout';
import { Masthead } from './Masthead';
import { rankingSubTitle } from './ranking-layout';
import { estimateTitleSize } from './recommendation-layout';
import { ANNIVERSARY, POSTER, type AnniversaryPosterProps } from './tokens';

const { colors: C } = POSTER;
const AC = ANNIVERSARY;
/** Art at least this wide stays sharp behind the poster; smaller art (covers) is blurred instead. */
const SHARP_WIDTH = 1000;
const FLOW_WIDTH = POSTER.width - AC.padding * 2;
const PAPER = '#f6f1e7';
const INK = '#1b1f2a';

const calendarYear = (iso: string) => Number(iso.slice(0, 4));

/**
 * Fixed-size (1080x1350) "On this day" poster: the cover as a tilted polaroid beside a tear-off calendar
 * page with the premiere date, then how many years ago it was, the title and a timeline up to today.
 * Same contract as <Poster/>: render at natural size for PNG export, scale with a CSS transform in previews.
 */
export function AnniversaryPoster({
  heroImageUrl,
  heroImageSize,
  focus,
  tag,
  headline,
  highlight,
  anime,
  premiered,
  forDate,
  brandName,
  brandHandle,
}: AnniversaryPosterProps) {
  const headlineRef = useRef<HTMLHeadingElement>(null);
  const titleRef = useRef<HTMLDivElement>(null);
  const [sizes, setSizes] = useState(() => ({
    headline: AC.headline.minSize + 20,
    title: estimateTitleSize(anime.displayTitle, { width: FLOW_WIDTH, ...AC.title }),
  }));
  // False until the measured fit has run, so a screenshot never captures unfitted text.
  const [ready, setReady] = useState(false);

  // Shrink the headline and the title until they fit their line budgets.
  useLayoutEffect(() => {
    const apply = () => {
      const h = headlineRef.current;
      const t = titleRef.current;
      if (!h || !t) return;
      setSizes({ headline: fitInto(h, AC.headline), title: fitInto(t, AC.title) });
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
  }, [headline, highlight, anime.displayTitle]);

  const sharp = !!heroImageSize && heroImageSize.width >= SHARP_WIDTH;
  const subTitle = rankingSubTitle(anime.displayTitle, anime.title);
  const facts = factsLine(anime);

  const root: CSSProperties = {
    position: 'relative',
    width: POSTER.width,
    height: POSTER.height,
    overflow: 'hidden',
    background: AC.background,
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
                    filter: 'blur(44px) brightness(0.8) saturate(1.6)',
                  }
            }
          />
        ) : null}
        <div
          style={{
            position: 'absolute',
            inset: 0,
            background:
              'linear-gradient(to bottom, rgba(7,9,15,0.38) 0%, rgba(7,9,15,0.16) 34%, rgba(7,9,15,0.7) 62%, rgba(7,9,15,0.94) 100%)',
          }}
        />
      </div>

      <Masthead brandName={brandName} brandHandle={brandHandle} padding={AC.padding} />

      <Polaroid coverUrl={anime.coverUrl} year={calendarParts(premiered).year} />
      <CalendarPage premiered={premiered} />

      <div
        style={{
          position: 'absolute',
          left: AC.padding,
          right: AC.padding,
          top: AC.story.top,
          bottom: AC.story.bottom,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'flex-end',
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
              margin: '12px 0 0',
              fontSize: sizes.headline,
              lineHeight: AC.headline.lineHeight,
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

        <div style={{ marginTop: 22, borderLeft: `8px solid ${C.highlight}`, paddingLeft: 28 }}>
          <div
            ref={titleRef}
            style={{
              fontSize: sizes.title,
              lineHeight: AC.title.lineHeight,
              fontWeight: 800,
              textWrap: 'balance',
              textShadow: '0 3px 18px rgba(0,0,0,0.5)',
            }}
          >
            {anime.displayTitle}
          </div>
          {subTitle ? (
            <div style={{ marginTop: 4, fontSize: 24, fontWeight: 600, color: C.muted }}>
              {subTitle}
            </div>
          ) : null}
          <div style={{ marginTop: 14, fontSize: 30, fontWeight: 700, letterSpacing: 0.5 }}>
            {premiereLine(premiered, anime.type)}
          </div>
          {facts ? (
            <div style={{ marginTop: 4, fontSize: 26, fontWeight: 600, color: C.muted }}>
              {facts}
            </div>
          ) : null}
        </div>
      </div>

      <Timeline
        from={calendarYear(premiered)}
        to={calendarYear(forDate)}
        years={yearsBetween(premiered, forDate)}
      />
    </div>
  );
}

/** The cover in a white photo frame, taped on and tilted like a print pinned to a board. */
function Polaroid({ coverUrl, year }: { coverUrl: string | null; year: string }) {
  const P = AC.polaroid;
  return (
    <div
      style={{
        position: 'absolute',
        left: P.left,
        top: P.top,
        width: P.photoWidth + P.border * 2,
        height: P.photoHeight + P.border + P.bottomBorder,
        boxSizing: 'border-box',
        padding: `${P.border}px ${P.border}px 0`,
        background: PAPER,
        borderRadius: 4,
        transform: `rotate(${P.tilt}deg)`,
        boxShadow: '0 26px 60px rgba(0,0,0,0.6)',
      }}
    >
      <div
        style={{
          width: P.photoWidth,
          height: P.photoHeight,
          background: '#222',
          overflow: 'hidden',
        }}
      >
        {coverUrl ? (
          <img
            src={coverUrl}
            alt=""
            referrerPolicy="no-referrer"
            style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
          />
        ) : null}
      </div>
      <div
        style={{
          height: P.bottomBorder,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: INK,
          fontSize: 30,
          fontWeight: 800,
          letterSpacing: 4,
        }}
      >
        PREMIERE · {year}
      </div>
      <div
        style={{
          position: 'absolute',
          top: -18,
          left: '50%',
          width: 150,
          height: 38,
          marginLeft: -75,
          background: 'rgba(255,255,255,0.5)',
          transform: 'rotate(3deg)',
        }}
      />
    </div>
  );
}

/** A tear-off calendar sheet showing the premiere date: month band, huge day number, weekday and year. */
function CalendarPage({ premiered }: { premiered: string }) {
  const K = AC.calendar;
  const { month, day, weekday, year } = calendarParts(premiered);
  return (
    <div
      style={{
        position: 'absolute',
        left: K.left,
        top: K.top,
        width: K.width,
        height: K.height,
        boxSizing: 'border-box',
        background: PAPER,
        borderRadius: 14,
        overflow: 'hidden',
        transform: `rotate(${K.tilt}deg)`,
        boxShadow: '0 26px 60px rgba(0,0,0,0.6)',
        display: 'flex',
        flexDirection: 'column',
        color: INK,
      }}
    >
      <div
        style={{
          background: C.highlight,
          color: '#06121e',
          padding: '26px 0 14px',
          textAlign: 'center',
          fontSize: 52,
          fontWeight: 800,
          letterSpacing: 6,
          position: 'relative',
        }}
      >
        {month}
        <Ring left={96} />
        <Ring left={K.width - 96 - 26} />
      </div>
      <div
        style={{
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <div style={{ fontSize: 250, fontWeight: 800, lineHeight: 0.95 }}>{day}</div>
        <div style={{ fontSize: 42, fontWeight: 700, letterSpacing: 6, color: '#4a5163' }}>
          {weekday}
        </div>
      </div>
      <div
        style={{
          background: INK,
          color: PAPER,
          textAlign: 'center',
          padding: '8px 0',
          fontSize: 56,
          fontWeight: 800,
          letterSpacing: 6,
        }}
      >
        {year}
      </div>
    </div>
  );
}

/** A punched binder hole at the top of the calendar page. */
function Ring({ left }: { left: number }) {
  return (
    <span
      style={{
        position: 'absolute',
        top: 8,
        left,
        width: 26,
        height: 26,
        borderRadius: 13,
        background: 'rgba(7,9,15,0.8)',
      }}
    />
  );
}

/** premiere year, a line with a tick every few years, this year; the span in years sits on the line. */
function Timeline({ from, to, years }: { from: number; to: number; years: number }) {
  const T = AC.timeline;
  const ticks = timelineTicks(from, to);
  const label: CSSProperties = { fontSize: 34, fontWeight: 800, letterSpacing: 1 };
  return (
    <div
      style={{
        position: 'absolute',
        left: AC.padding,
        right: AC.padding,
        bottom: T.bottom,
        height: T.height,
        display: 'flex',
        alignItems: 'center',
        gap: 22,
      }}
    >
      <span style={label}>{from}</span>
      <div style={{ position: 'relative', flex: 1, height: T.height }}>
        <div
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: '50%',
            height: 4,
            marginTop: -2,
            background: 'rgba(255,255,255,0.55)',
          }}
        />
        {ticks.map((tick) => (
          <span
            key={tick.year}
            style={{
              position: 'absolute',
              left: `${tick.at * 100}%`,
              top: '50%',
              width: 4,
              height: 20,
              marginTop: -10,
              background: 'rgba(255,255,255,0.7)',
            }}
          />
        ))}
        <Dot at={0} />
        <Dot at={1} accent />
        {years > 0 ? (
          <span
            style={{
              position: 'absolute',
              left: '50%',
              top: '50%',
              transform: 'translate(-50%, -150%)',
              background: C.highlight,
              color: '#06121e',
              padding: '0 14px',
              fontSize: 22,
              fontWeight: 800,
              letterSpacing: 1,
              whiteSpace: 'nowrap',
            }}
          >
            {years} {years === 1 ? 'YEAR' : 'YEARS'}
          </span>
        ) : null}
      </div>
      <span style={{ ...label, color: C.highlight }}>{to}</span>
    </div>
  );
}

function Dot({ at, accent }: { at: 0 | 1; accent?: boolean }) {
  return (
    <span
      style={{
        position: 'absolute',
        left: at === 0 ? 0 : undefined,
        right: at === 1 ? 0 : undefined,
        top: '50%',
        width: 26,
        height: 26,
        marginTop: -13,
        borderRadius: 13,
        background: accent ? C.highlight : C.text,
        border: '4px solid #07090f',
        boxSizing: 'border-box',
      }}
    />
  );
}
