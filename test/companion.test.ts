import { describe, expect, it } from 'vitest';
import { layoutCompass } from '../src/ui/Companion';

describe('companion compass layout', () => {
  const W = 390, H = 844;
  const check = (o: { x: number; y: number }, n: number) => {
    const { centers } = layoutCompass(o, n, W, H);
    for (const c of centers) {
      expect(c.x).toBeGreaterThanOrEqual(36);
      expect(c.x).toBeLessThanOrEqual(W - 36);
      expect(c.y).toBeGreaterThanOrEqual(44);
      expect(c.y).toBeLessThanOrEqual(H - 44);
    }
    for (let i = 1; i < centers.length; i++) {
      const d = Math.hypot(centers[i].x - centers[i - 1].x, centers[i].y - centers[i - 1].y);
      expect(d).toBeGreaterThanOrEqual(54); // nodes never overlap
    }
  };
  it('fans 6 nodes from the top-right corner without overlap', () => check({ x: 346, y: 36 }, 6));
  it('fans from the left edge and the middle', () => {
    check({ x: 44, y: 400 }, 6);
    check({ x: 346, y: 700 }, 5);
    check({ x: 195, y: 422 }, 3);
  });
  it('points toward the screen centre', () => {
    const { centers } = layoutCompass({ x: 346, y: 36 }, 1, W, H);
    expect(centers[0].x).toBeLessThan(346);
    expect(centers[0].y).toBeGreaterThan(36);
  });
});
