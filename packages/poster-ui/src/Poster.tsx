'use client';

import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { fitFontSize, segmentHeadline } from './headline';
import { DEFAULT_FOCUS, computeImageBox } from './image-layout';
import { POSTER, type PosterProps } from './tokens';

const { headline: H, colors: C } = POSTER;

/**
 * Fixed-size (1080x1350) poster. Render at natural size for PNG export;
 * scale with a CSS transform in the dashboard preview.
 */
export function Poster({
  imageUrl,
  imageSize,
  focus,
  tag,
  headline,
  highlight,
  subtitle,
  brandName,
  brandHandle,
}: PosterProps) {
  const headlineRef = useRef<HTMLHeadingElement>(null);
  const [fontSize, setFontSize] = useState<number>(H.maxSize);

  // Shrink the headline until it fits in maxLines.
  useLayoutEffect(() => {
    const el = headlineRef.current;
    if (!el) return;
    const fits = (size: number) => {
      el.style.fontSize = `${size}px`;
      return el.scrollHeight <= Math.ceil(size * H.lineHeight * H.maxLines) + 1;
    };
    const apply = () => setFontSize(fitFontSize(fits, H.minSize, H.maxSize));
    apply();
    void document.fonts?.ready.then(apply);
  }, [headline, highlight]);

  const segments = segmentHeadline(headline, highlight);

  const root: CSSProperties = {
    position: 'relative',
    width: POSTER.width,
    height: POSTER.height,
    overflow: 'hidden',
    background: '#000',
    color: C.text,
    fontFamily: H.fontFamily,
  };

  return (
    <div style={root} data-poster-ready="true">
      <img
        src={imageUrl}
        alt=""
        style={
          imageSize
            ? {
                position: 'absolute',
                maxWidth: 'none',
                ...computeImageBox(imageSize, POSTER, focus ?? DEFAULT_FOCUS),
              }
            : { position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }
        }
      />
      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          height: `${POSTER.gradientCoverage * 100}%`,
          background:
            'linear-gradient(to bottom, rgba(0,0,0,0) 0%, rgba(0,0,0,0.72) 38%, #000 66%)',
        }}
      />
      <div
        style={{
          position: 'absolute',
          left: POSTER.padding,
          right: POSTER.padding,
          bottom: 56,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          textAlign: 'center',
        }}
      >
        <span
          style={{
            background: C.pillBg,
            padding: '8px 44px',
            fontSize: 30,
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
            margin: '28px 0 0',
            width: '100%',
            fontSize,
            lineHeight: H.lineHeight,
            fontWeight: H.weight,
            textTransform: 'uppercase',
            textWrap: 'balance',
          }}
        >
          {segments.map((s, i) => (
            <span key={i} style={s.highlighted ? { color: C.highlight } : undefined}>
              {s.text}
            </span>
          ))}
        </h1>

        {subtitle ? (
          <p
            style={{
              margin: '28px 0 0',
              fontSize: 32,
              fontWeight: 600,
              color: C.muted,
              textWrap: 'balance',
            }}
          >
            {subtitle}
          </p>
        ) : null}

        <div style={{ width: '100%', height: 2, background: C.divider, margin: '44px 0 28px' }} />
        <div style={{ fontSize: 30, fontWeight: 700, letterSpacing: 0.5 }}>
          {brandName} <span style={{ opacity: 0.7 }}>•</span> {brandHandle}
        </div>
      </div>
    </div>
  );
}
