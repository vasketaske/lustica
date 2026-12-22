import { describe, expect, test, beforeAll } from 'vitest';
import { readFileSync } from 'fs';
import { fromArrayBuffer } from 'geotiff';
import { Dem, type DemMeta } from '../dem';
import { analyzeRoute, type RouteAnalysis } from '../analysis';
import { metersPerDegLat, dist, type LngLat } from '../geo';

const S = { gradientWindow: 50, ascentThreshold: 0 };

/** Synthetic DEM: a plane rising northwards at `grade` (rise/run). */
function planeDem(grade: number): Dem {
  const w = 400, h = 400, res = 1 / 3600, west = 18.6, north = 42.45;
  const meta = { width: w, height: h, west, north, east: west + (w - 1) * res, south: north - (h - 1) * res, min: 0, max: 0 } as DemMeta;
  const data = new Float32Array(w * h);
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
    const lat = north - r * res;
    data[r * w + c] = grade * (lat - meta.south) * metersPerDegLat((lat + meta.south) / 2);
  }
  return new Dem(data, meta);
}

describe('synthetic plane (known answer)', () => {
  const dem = planeDem(0.1);
  test('Horn slope ≈ 10 % facing south', () => {
    expect(dem.slopeAt(18.63, 42.43)!).toBeCloseTo(10, 1);
    expect(dem.aspectAt(18.63, 42.43)!).toBeCloseTo(180, 0);
  });
  test('1 km due-north route climbs 100 m at 10 %', () => {
    const a = analyzeRoute([[18.63, 42.42], [18.63, 42.42 + 1000 / metersPerDegLat(42.425)]], dem, S) as RouteAnalysis;
    expect(a.ok).toBe(true);
    expect(a.distance).toBeCloseTo(1000, -1);
    expect(a.gain).toBeCloseTo(100, 0);
    expect(a.loss).toBeCloseTo(0, 3);
    expect(a.maxUp.pct).toBeCloseTo(10, 1);
    expect(a.avgNetGradient).toBeCloseTo(10, 1);
    expect(a.distance3d).toBeCloseTo(Math.hypot(1000, 100), -1);
  });
  test('east-west traverse is level although terrain slope is 10 %', () => {
    const a = analyzeRoute([[18.61, 42.43], [18.65, 42.43]], dem, S) as RouteAnalysis;
    expect(Math.abs(a.maxUp.pct)).toBeLessThan(0.05);
    expect(a.terrainSlopeMean).toBeCloseTo(10, 1);
  });
});

describe('Copernicus DEM — Luštica', () => {
  let dem: Dem;
  beforeAll(async () => {
    const meta = JSON.parse(readFileSync('public/data/lustica_cop30.json', 'utf8'));
    const buf = readFileSync('public/data/lustica_cop30.tif');
    const img = await (await fromArrayBuffer(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength))).getImage();
    dem = new Dem(new Float32Array((await img.readRasters({ interleave: true })) as unknown as ArrayLike<number>), meta);
  });

  test('peninsula high point (Obosnik) ≈ 584 m', () => {
    expect(dem.elevation(18.61056, 42.40944)!).toBeCloseTo(584, -1);
  });

  test('matches independent Python/rasterio computation', () => {
    const pts: LngLat[] = [[18.599941304602396, 42.41602969878048], [18.610538164325845, 42.40944130368308], [18.62496941408247, 42.400535576122394], [18.637936624008034, 42.39250389389477]];
    const a = analyzeRoute(pts, dem, S) as RouteAnalysis;
    expect(a.startE).toBeCloseTo(373.6, 1);
    expect(a.endE).toBeCloseTo(121.5, 1);
    expect(a.maxE).toBeCloseTo(584.0, 1);
    expect(a.gainRaw).toBeCloseTo(210.4, 0);
    expect(a.lossRaw).toBeCloseTo(462.6, 0);
  });

  test('consistency invariants on a long route', () => {
    const pts: LngLat[] = [[18.652, 42.4105], [18.64, 42.407], [18.626, 42.4115], [18.6106, 42.4094]];
    for (const T of [0, 2, 5]) {
      const a = analyzeRoute(pts, dem, { gradientWindow: 50, ascentThreshold: T }) as RouteAnalysis;
      expect(a.gain - a.loss).toBeCloseTo(a.netDiff, 6);
      expect(a.maxUp.pct).toBeGreaterThanOrEqual(a.avgUphill);
      expect(a.maxDown.pct).toBeLessThanOrEqual(0);
      expect(a.classDist.reduce((x, y) => x + y, 0)).toBeCloseTo(a.distance, 3);
      expect(a.uphillDist + a.downhillDist + a.levelDist).toBeCloseTo(a.distance, 3);
      expect(a.gain).toBeLessThanOrEqual(a.gainRaw + 1e-6);
    }
    const d = pts.slice(1).reduce((s, p, i) => s + dist(pts[i], p), 0);
    expect((analyzeRoute(pts, dem, S) as RouteAnalysis).distance).toBeCloseTo(d, 3);
  });

  test('routes leaving the DEM are refused, not guessed', () => {
    const r = analyzeRoute([[18.6, 42.4], [19.2, 42.4]], dem, S);
    expect(r.ok).toBe(false);
  });
});
