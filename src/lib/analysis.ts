// Route elevation & gradient analysis. Every value here is derived from DEM samples
// taken along the route geometry — nothing is estimated or hard-coded.
import type { Dem } from './dem';
import { dist, type LngLat } from './geo';
import { slopeClassIndex, SLOPE_CLASSES } from '../config';

export interface Route {
  id: string;
  name: string;
  description: string;
  color: string;
  points: LngLat[];
  visible: boolean;
  createdAt: number;
}

export interface Sample { d: number; lng: number; lat: number; e: number; g: number; ts: number | null }

export interface Section { d0: number; d1: number; length: number; avgPct: number; dh: number }

export interface AnalysisSettings {
  /** horizontal window (m) over which gradients are measured */
  gradientWindow: number;
  /** hysteresis threshold (m) applied to cumulative ascent/descent */
  ascentThreshold: number;
}

export interface RouteAnalysis {
  ok: true;
  samples: Sample[];
  step: number;
  distance: number; distance3d: number; beeline: number;
  startE: number; endE: number; minE: number; maxE: number; minD: number; maxD: number;
  netDiff: number; range: number;
  gain: number; loss: number; gainRaw: number; lossRaw: number;
  avgNetGradient: number; avgAbsGradient: number; avgUphill: number; avgDownhill: number;
  uphillDist: number; downhillDist: number; levelDist: number;
  maxUp: { pct: number; d: number }; maxDown: { pct: number; d: number };
  classDist: number[];
  steepSections: Section[];
  terrainSlopeMean: number; terrainSlopeMax: number;
  time: { tobler: number; toblerOffPath: number; naismith: number };
  effortKm: number;
  difficulty: { level: number; reasons: Msg[] };
  window: number;
}
/** A translatable message: an i18n key plus interpolation values (numbers stay raw so each language formats them). */
export interface Msg { key: string; params?: Record<string, number | string> }
export type AnalysisResult = RouteAnalysis | { ok: false; reason: Msg; outsideFraction?: number };

/** Difficulty level 0–4; names are translated via t(`difficulty.${level}`). */
export const DIFFICULTY_COLORS = ['#3fe0a0', '#c8c43a', '#e8962e', '#e0522f', '#b3203d'];

/** Densify the polyline at (approximately) `step` metres, keeping every vertex. */
function densify(points: LngLat[], step: number) {
  const out: { p: LngLat; d: number }[] = [{ p: points[0], d: 0 }];
  let d = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], len = dist(a, b);
    if (len === 0) continue;
    const n = Math.max(1, Math.ceil(len / step));
    for (let k = 1; k <= n; k++) {
      const t = k / n;
      out.push({ p: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], d: d + len * t });
    }
    d += len;
  }
  return out;
}

export function analyzeRoute(points: LngLat[], dem: Dem, s: AnalysisSettings): AnalysisResult {
  if (points.length < 2) return { ok: false, reason: { key: 'analysis.needTwo' } };
  const total = points.reduce((acc, p, i) => (i ? acc + dist(points[i - 1], p) : 0), 0);
  if (total < 1) return { ok: false, reason: { key: 'analysis.zeroLength' } };
  const step = Math.max(5, Math.min(10, total / 400), total / 4000);
  const dense = densify(points, step);

  const samples: Sample[] = [];
  let outside = 0;
  for (const { p, d } of dense) {
    const e = dem.elevation(p[0], p[1]);
    if (e == null) { outside++; continue; }
    samples.push({ d, lng: p[0], lat: p[1], e, g: 0, ts: dem.slopeAt(p[0], p[1]) });
  }
  if (outside > 0) {
    return { ok: false, outsideFraction: outside / dense.length, reason: { key: 'analysis.outside', params: { pct: Math.round((outside / dense.length) * 100) } } };
  }

  const n = samples.length;
  const W = Math.min(s.gradientWindow, total);
  // centred windowed gradient (two pointers)
  let j0 = 0, j1 = 0;
  const fullWindow: boolean[] = new Array(n);
  for (let i = 0; i < n; i++) {
    const di = samples[i].d;
    // bracket the window outward: j0 = last sample at/before di − W/2, j1 = first at/after di + W/2
    while (j0 + 1 <= i && samples[j0 + 1].d <= di - W / 2) j0++;
    if (j1 < i) j1 = i;
    while (j1 < n - 1 && samples[j1].d < di + W / 2) j1++;
    let a = j0, b = j1;
    // near the ends shift the window so it keeps its full length where possible
    if (samples[b].d - samples[a].d < W * 0.999) {
      if (a === 0) { while (b < n - 1 && samples[b].d - samples[a].d < W) b++; }
      else if (b === n - 1) { while (a > 0 && samples[b].d - samples[a].d < W) a--; }
    }
    const span = samples[b].d - samples[a].d;
    samples[i].g = span > 0 ? ((samples[b].e - samples[a].e) / span) * 100 : 0;
    fullWindow[i] = span >= W * 0.999;
  }

  let gainRaw = 0, lossRaw = 0, d3 = 0, minE = Infinity, maxE = -Infinity, minD = 0, maxD = 0;
  let up = 0, down = 0, level = 0, tob = 0, tsSum = 0, tsMax = 0;
  const classDist = new Array(SLOPE_CLASSES.length).fill(0);
  let maxUp = { pct: -Infinity, d: 0 }, maxDown = { pct: Infinity, d: 0 };
  for (let i = 0; i < n; i++) {
    const sm = samples[i];
    if (sm.e < minE) { minE = sm.e; minD = sm.d; }
    if (sm.e > maxE) { maxE = sm.e; maxD = sm.d; }
    if (fullWindow[i] || W >= total) {
      if (sm.g > maxUp.pct) maxUp = { pct: sm.g, d: sm.d };
      if (sm.g < maxDown.pct) maxDown = { pct: sm.g, d: sm.d };
    }
    tsSum += sm.ts ?? 0; tsMax = Math.max(tsMax, sm.ts ?? 0);
    if (i === 0) continue;
    const p = samples[i - 1], dd = sm.d - p.d, dh = sm.e - p.e;
    if (dh > 0) gainRaw += dh; else lossRaw -= dh;
    d3 += Math.hypot(dd, dh);
    const g = (p.g + sm.g) / 2;
    classDist[slopeClassIndex(g)] += dd;
    if (g >= 1) up += dd; else if (g <= -1) down += dd; else level += dd;
    // Tobler (1993) hiking function: km/h = 6·exp(−3.5·|S + 0.05|)
    const v = 6 * Math.exp(-3.5 * Math.abs(g / 100 + 0.05));
    tob += dd / 1000 / v;
  }
  // hysteresis-filtered ascent/descent (suppresses DEM noise below threshold)
  let gain = 0, loss = 0, ref = samples[0].e;
  const T = s.ascentThreshold;
  if (T <= 0) { gain = gainRaw; loss = lossRaw; }
  else {
    for (const sm of samples) {
      if (sm.e - ref >= T) { gain += sm.e - ref; ref = sm.e; }
      else if (ref - sm.e >= T) { loss += ref - sm.e; ref = sm.e; }
    }
    const last = samples[n - 1].e; // settle the residual so gain − loss = net difference
    if (last > ref) gain += last - ref; else loss += ref - last;
  }

  // steep sections: contiguous runs with |gradient| ≥ 15 % and the same sign, ≥ 50 m long
  const sections: Section[] = [];
  let st = -1;
  const flush = (end: number) => {
    if (st < 0) return;
    const a = samples[st], b = samples[end], len = b.d - a.d;
    if (len >= 50) sections.push({ d0: a.d, d1: b.d, length: len, dh: b.e - a.e, avgPct: ((b.e - a.e) / len) * 100 });
    st = -1;
  };
  for (let i = 0; i < n; i++) {
    const steep = Math.abs(samples[i].g) >= 15;
    if (steep && st >= 0 && Math.sign(samples[i].g) !== Math.sign(samples[st].g)) { flush(i - 1); }
    if (steep && st < 0) st = i;
    if (!steep && st >= 0) flush(i - 1);
  }
  flush(n - 1);
  sections.sort((a, b) => Math.abs(b.avgPct) - Math.abs(a.avgPct));

  const distance = samples[n - 1].d;
  const effortKm = distance / 1000 + gain / 100;
  const reasons: Msg[] = [];
  let level5 = effortKm <= 8 ? 0 : effortKm <= 15 ? 1 : effortKm <= 25 ? 2 : effortKm <= 40 ? 3 : 4;
  reasons.push({ key: 'difficulty.effort', params: { v: effortKm } });
  const steepest = Math.max(maxUp.pct, -maxDown.pct);
  if (steepest >= 70 && level5 < 3) { level5 = 3; reasons.push({ key: 'difficulty.gradReach', params: { p: steepest, w: W, t: 70 } }); }
  else if (steepest >= 40 && level5 < 2) { level5 = 2; reasons.push({ key: 'difficulty.gradReach', params: { p: steepest, w: W, t: 40 } }); }
  else if (steepest >= 25 && level5 < 1) { level5 = 1; reasons.push({ key: 'difficulty.gradReach', params: { p: steepest, w: W, t: 25 } }); }

  return {
    ok: true, samples, step, distance, distance3d: d3, beeline: dist(points[0], points[points.length - 1]),
    startE: samples[0].e, endE: samples[n - 1].e, minE, maxE, minD, maxD,
    netDiff: samples[n - 1].e - samples[0].e, range: maxE - minE,
    gain, loss, gainRaw, lossRaw,
    avgNetGradient: ((samples[n - 1].e - samples[0].e) / distance) * 100,
    avgAbsGradient: ((gainRaw + lossRaw) / distance) * 100,
    avgUphill: up > 0 ? (gain / up) * 100 : 0, avgDownhill: down > 0 ? (-loss / down) * 100 : 0,
    uphillDist: up, downhillDist: down, levelDist: level,
    maxUp: isFinite(maxUp.pct) ? maxUp : { pct: 0, d: 0 }, maxDown: isFinite(maxDown.pct) ? maxDown : { pct: 0, d: 0 },
    classDist, steepSections: sections.slice(0, 6),
    terrainSlopeMean: tsSum / n, terrainSlopeMax: tsMax,
    time: { tobler: tob, toblerOffPath: tob / 0.6, naismith: distance / 1000 / 5 + gain / 600 },
    effortKm, difficulty: { level: level5, reasons }, window: W,
  };
}

/** Interpolate the profile at distance d (m). */
export function sampleAt(samples: Sample[], d: number): Sample {
  if (d <= samples[0].d) return samples[0];
  const last = samples[samples.length - 1];
  if (d >= last.d) return last;
  let lo = 0, hi = samples.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (samples[m].d <= d) lo = m; else hi = m; }
  const a = samples[lo], b = samples[hi], t = (d - a.d) / (b.d - a.d || 1);
  return { d, lng: a.lng + (b.lng - a.lng) * t, lat: a.lat + (b.lat - a.lat) * t, e: a.e + (b.e - a.e) * t, g: a.g + (b.g - a.g) * t, ts: a.ts };
}

/** Nearest sample to a coordinate (planimetric). */
export function nearestSample(samples: Sample[], p: LngLat): { s: Sample; dist: number } {
  let best = samples[0], bd = Infinity;
  for (const s of samples) { const d = dist([s.lng, s.lat], p); if (d < bd) { bd = d; best = s; } }
  return { s: best, dist: bd };
}
