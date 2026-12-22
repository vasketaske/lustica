import { describe, expect, test } from 'vitest';
import { curvatureProfile, offTracking } from '../roadtrain';
import { metersPerDegLat, metersPerDegLon, type LngLat } from '../geo';

const circle = (R: number, deg = 180): LngLat[] => {
  const lat0 = 42.4, lon0 = 18.6, kx = metersPerDegLon(lat0), ky = metersPerDegLat(lat0);
  return Array.from({ length: 181 }, (_, i) => { const a = ((i / 180) * deg * Math.PI) / 180; return [lon0 + (R * Math.cos(a)) / kx, lat0 + (R * Math.sin(a)) / ky] as LngLat; });
};

describe('road-train geometry', () => {
  test('curvature of a 50 m radius arc is ≈50 m', () => {
    const c = curvatureProfile(circle(50)).filter((x) => isFinite(x.r));
    const mid = c.slice(10, -10).map((x) => x.r);
    expect(Math.min(...mid)).toBeGreaterThan(48);
    expect(Math.max(...mid)).toBeLessThan(52);
  });
  test('straight road has no finite radius', () => {
    const c = curvatureProfile([[18.6, 42.4], [18.61, 42.4]]);
    expect(c.every((x) => x.r > 1e5)).toBe(true);
  });
  test('off-tracking grows on tight bends and fails below the geometric limit', () => {
    expect(offTracking(100, 4, 6)).toBeCloseTo(100 - Math.sqrt(100 ** 2 - 4 * 36), 6);
    expect(offTracking(20, 4, 6)).toBeGreaterThan(offTracking(40, 4, 6));
    expect(offTracking(10, 4, 6)).toBe(Infinity);
  });
});
