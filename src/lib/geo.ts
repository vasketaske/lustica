import i18n from '../i18n';
import { num } from '../i18n/format';

// Geodesy helpers. WGS84 ellipsoid metres-per-degree (series expansion), accurate to
// well under 0.01 % for the short segments used here.
export type LngLat = [number, number];

export function metersPerDegLat(latDeg: number): number {
  const p = (latDeg * Math.PI) / 180;
  return 111132.954 - 559.822 * Math.cos(2 * p) + 1.175 * Math.cos(4 * p);
}
export function metersPerDegLon(latDeg: number): number {
  const p = (latDeg * Math.PI) / 180;
  return 111412.84 * Math.cos(p) - 93.5 * Math.cos(3 * p) + 0.118 * Math.cos(5 * p);
}

/** Planimetric distance between two points in metres (local ellipsoidal approximation). */
export function dist(a: LngLat, b: LngLat): number {
  const lat = (a[1] + b[1]) / 2;
  const dx = (b[0] - a[0]) * metersPerDegLon(lat);
  const dy = (b[1] - a[1]) * metersPerDegLat(lat);
  return Math.hypot(dx, dy);
}

export function pathLength(pts: LngLat[]): number {
  let d = 0;
  for (let i = 1; i < pts.length; i++) d += dist(pts[i - 1], pts[i]);
  return d;
}

/** Compass bearing (deg, clockwise from north) from a to b. */
export function bearing(a: LngLat, b: LngLat): number {
  const lat = (a[1] + b[1]) / 2;
  const dx = (b[0] - a[0]) * metersPerDegLon(lat);
  const dy = (b[1] - a[1]) * metersPerDegLat(lat);
  return ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360;
}

/** Point offset from origin by distance (m) along a compass bearing. */
export function offset(p: LngLat, distM: number, bearingDeg: number): LngLat {
  const b = (bearingDeg * Math.PI) / 180;
  return [p[0] + (Math.sin(b) * distM) / metersPerDegLon(p[1]), p[1] + (Math.cos(b) * distM) / metersPerDegLat(p[1])];
}

/* ---- locale-aware formatters (optional `lang` lets reports use a language other than the UI) ---- */
export function fmtDist(m: number, lang?: string): string {
  if (!isFinite(m)) return '—';
  return m >= 1000 ? `${num(m / 1000, m >= 10000 ? 1 : 2, lang)} km` : `${num(m, 0, lang)} m`;
}
export function fmtDuration(h: number): string {
  if (!isFinite(h)) return '—';
  const tot = Math.round(h * 60);
  const hh = Math.floor(tot / 60), mm = tot % 60;
  return hh ? `${hh} h ${String(mm).padStart(2, '0')} min` : `${mm} min`;
}
export const fmtM = (v: number | null | undefined, d = 0, lang?: string) => (v == null || !isFinite(v) ? '—' : `${num(v, d, lang)} m`);
export const fmtPct = (v: number | null | undefined, d = 1, lang?: string) => (v == null || !isFinite(v) ? '—' : `${v > 0 ? '+' : ''}${num(v, d, lang)} %`);
export const fmtNum = (v: number, d = 0, lang?: string) => num(v, d, lang);
export const fmtDeg = (v: number, d = 1, lang?: string) => `${num(v, d, lang)}°`;
export const fmtCoord = (p: LngLat, lang?: string) => {
  const t = i18n.getFixedT(lang ?? i18n.language);
  return `${num(p[1], 5, lang)}° ${t('dir.N')}, ${num(p[0], 5, lang)}° ${t('dir.E')}`;
};
/** Compass point (N, NE, …) of an aspect in degrees, translated. */
export const compass = (deg: number, lang?: string) => {
  const t = i18n.getFixedT(lang ?? i18n.language);
  return t(`dir.${['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(deg / 45) % 8]}`);
};
