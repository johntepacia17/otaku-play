export interface HeadlineSegment {
  text: string;
  highlighted: boolean;
}

/**
 * Splits a headline around its highlighted phrase (case-insensitive, first match).
 * Falls back to a single un-highlighted segment when the phrase is empty or absent.
 */
export function segmentHeadline(headline: string, highlight?: string | null): HeadlineSegment[] {
  const phrase = highlight?.trim();
  if (!phrase) return [{ text: headline, highlighted: false }];
  const start = headline.toLowerCase().indexOf(phrase.toLowerCase());
  if (start === -1) return [{ text: headline, highlighted: false }];

  const end = start + phrase.length;
  return [
    { text: headline.slice(0, start), highlighted: false },
    { text: headline.slice(start, end), highlighted: true },
    { text: headline.slice(end), highlighted: false },
  ].filter((segment) => segment.text.length > 0);
}

/**
 * Largest integer font size in [min, max] for which `fits(size)` is true.
 * `fits` must be monotonic (true for small sizes, false for large). Returns `min` if nothing fits.
 */
export function fitFontSize(fits: (size: number) => boolean, min: number, max: number): number {
  let low = min;
  let high = max;
  let best = min;
  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    if (fits(mid)) {
      best = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return best;
}
