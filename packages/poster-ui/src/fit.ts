import { fitFontSize } from './headline';

export interface FitSpec {
  minSize: number;
  maxSize: number;
  maxLines: number;
  lineHeight: number;
}

/**
 * The element's own height in layout pixels. Not `getBoundingClientRect().height`: the dashboard previews a
 * poster scaled down with a CSS transform, and that call would report the scaled height, so text would look
 * like it fits at sizes far too big. Not `scrollHeight` either: glyph overflow inflates it past the line boxes.
 */
export function layoutHeight(el: HTMLElement): number {
  return el.offsetHeight;
}

/** Largest font size at which the element still fits `maxLines` lines; leaves the element at that size. */
export function fitInto(el: HTMLElement, spec: FitSpec): number {
  const fits = (size: number) => {
    el.style.fontSize = `${size}px`;
    return layoutHeight(el) <= size * spec.lineHeight * spec.maxLines + 1;
  };
  const best = fitFontSize(fits, spec.minSize, spec.maxSize);
  // The probes above wrote other sizes straight to the DOM, so set the winner again.
  el.style.fontSize = `${best}px`;
  return best;
}
