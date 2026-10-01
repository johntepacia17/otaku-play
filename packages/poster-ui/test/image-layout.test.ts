import { describe, expect, it } from 'vitest';
import { computeImageBox } from '../src/image-layout';

const canvas = { width: 1080, height: 1350 };

describe('computeImageBox', () => {
  it('matches object-fit: cover, centred, with the default focus', () => {
    const box = computeImageBox({ width: 1448, height: 2048 }, canvas);
    expect(box.width).toBeCloseTo(1080);
    expect(box.height).toBeCloseTo(1527.6, 0);
    expect(box.left).toBeCloseTo(0);
    expect(box.top).toBeCloseTo(-88.8, 0);
  });

  it('crops in on a low subject so it lands in the upper half', () => {
    const image = { width: 2004, height: 2835 };
    const focus = { x: 0.74, y: 0.57, zoom: 1.4 };
    const box = computeImageBox(image, canvas, focus);
    const faceY = box.top + focus.y * box.height;
    expect(faceY).toBeGreaterThan(300);
    expect(faceY).toBeLessThan(560);
  });

  it('never leaves empty space at the edges', () => {
    for (const focus of [
      { x: 0, y: 0, zoom: 1 },
      { x: 1, y: 1, zoom: 2 },
      { x: 0.9, y: 0.95, zoom: 1.6 },
    ]) {
      const box = computeImageBox({ width: 1000, height: 1400 }, canvas, focus);
      expect(box.left).toBeLessThanOrEqual(0);
      expect(box.top).toBeLessThanOrEqual(0);
      expect(box.left + box.width).toBeGreaterThanOrEqual(canvas.width - 0.001);
      expect(box.top + box.height).toBeGreaterThanOrEqual(canvas.height - 0.001);
    }
  });

  it('falls back to centred cover for missing or NaN focus values', () => {
    const bad = { x: undefined, y: Number.NaN, zoom: undefined } as unknown as {
      x: number;
      y: number;
      zoom: number;
    };
    const box = computeImageBox({ width: 1448, height: 2048 }, canvas, bad);
    expect(Object.values(box).every(Number.isFinite)).toBe(true);
    expect(box.width).toBeCloseTo(1080);
  });

  it('clamps absurd zoom values', () => {
    const box = computeImageBox({ width: 1000, height: 1000 }, canvas, {
      x: 0.5,
      y: 0.5,
      zoom: 50,
    });
    expect(box.width).toBeLessThanOrEqual(1350 * 3 + 1);
  });
});
