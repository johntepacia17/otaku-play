export interface ImageFocus {
  /** Point of interest as a fraction of the image (0-1). */
  x: number;
  y: number;
  /** 1 = fill the poster (cover); higher values crop in further. */
  zoom: number;
}

export interface ImageBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

export const DEFAULT_FOCUS: ImageFocus = { x: 0.5, y: 0.5, zoom: 1 };

/** Where the focus point should land on the poster (fractions): centred, in the upper half. */
const TARGET = { x: 0.5, y: 0.36 };

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Replaces missing / non-finite values (e.g. a stale DB row) with a fallback instead of producing NaN. */
const finite = (value: number | undefined, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;

/**
 * Sizes and positions the image inside a canvas so that `focus` lands near the upper-centre of the
 * poster, never leaving empty edges. With the default focus this equals `object-fit: cover`, centred.
 */
export function computeImageBox(
  image: { width: number; height: number },
  canvas: { width: number; height: number },
  focus: ImageFocus = DEFAULT_FOCUS,
): ImageBox {
  const fx = clamp(finite(focus.x, 0.5), 0, 1);
  const fy = clamp(finite(focus.y, 0.5), 0, 1);
  const zoom = clamp(finite(focus.zoom, 1), 1, 3);

  const cover = Math.max(canvas.width / image.width, canvas.height / image.height);
  const scale = cover * zoom;
  const width = image.width * scale;
  const height = image.height * scale;

  const isDefault = fx === 0.5 && fy === 0.5;
  const targetX = isDefault ? 0.5 : TARGET.x;
  const targetY = isDefault ? 0.5 : TARGET.y;

  const left = clamp(canvas.width * targetX - fx * width, canvas.width - width, 0);
  const top = clamp(canvas.height * targetY - fy * height, canvas.height - height, 0);
  return { left, top, width, height };
}
