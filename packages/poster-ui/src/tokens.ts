import type { ImageFocus } from './image-layout';
/** Poster canvas and design tokens, matched to the reference style (4:5 portrait, Facebook feed). */
export const POSTER = {
  width: 1080,
  height: 1350,
  padding: 72,
  headline: {
    minSize: 64,
    maxSize: 132,
    maxLines: 4,
    lineHeight: 1.04,
    fontFamily: "var(--font-poster), 'Barlow Semi Condensed', 'Arial Narrow', sans-serif",
    weight: 800,
  },
  colors: {
    text: '#ffffff',
    highlight: '#ffd166',
    muted: 'rgba(255,255,255,0.82)',
    pillBg: 'rgba(255,255,255,0.28)',
    divider: 'rgba(255,255,255,0.7)',
  },
  /** Fraction of the poster height covered by the bottom gradient. */
  gradientCoverage: 0.62,
} as const;

export interface PosterProps {
  imageUrl: string;
  /** Natural pixel size of the image; enables focus/zoom cropping. Falls back to centred cover. */
  imageSize?: { width: number; height: number } | null;
  focus?: ImageFocus | null;
  tag: string;
  headline: string;
  highlight?: string | null;
  subtitle?: string | null;
  brandName: string;
  brandHandle: string;
}
