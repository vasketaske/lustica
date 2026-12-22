// Digital Elevation Model access: loads the Copernicus GLO-30 clip (GeoTIFF) and provides
// bilinear elevation sampling, Horn slope/aspect grids and window statistics.
import { fromArrayBuffer } from 'geotiff';
import { metersPerDegLat, metersPerDegLon, type LngLat } from './geo';
import { DEM_URL, DEM_META_URL } from '../config';

export interface DemMeta {
  name: string; type: string; resolution_arcsec: number; vertical_datum: string; units: string;
  width: number; height: number; west: number; north: number; east: number; south: number;
  min: number; max: number; attribution: string; source_url: string;
}

export class Dem {
  readonly data: Float32Array;
  readonly w: number;
  readonly h: number;
  /** centre of first column / first row */
  readonly west: number;
  readonly north: number;
  readonly res: number;
  readonly meta: DemMeta;
  slopePct: Float32Array;   // percent grade, Horn (1981)
  aspect: Float32Array;     // compass degrees of downslope direction, -1 for flat

  constructor(data: Float32Array, meta: DemMeta) {
    this.data = data; this.meta = meta; this.w = meta.width; this.h = meta.height;
    this.west = meta.west; this.north = meta.north;
    this.res = (meta.east - meta.west) / (meta.width - 1);
    this.slopePct = new Float32Array(this.w * this.h);
    this.aspect = new Float32Array(this.w * this.h);
    this.computeSlope();
  }

  get bounds(): [number, number, number, number] {
    return [this.west, this.meta.south, this.meta.east, this.north];
  }

  contains(p: LngLat): boolean {
    return p[0] >= this.west && p[0] <= this.meta.east && p[1] >= this.meta.south && p[1] <= this.north;
  }

  /** Bilinear interpolated elevation (m, EGM2008) or null when outside the DEM. */
  elevation(lng: number, lat: number): number | null {
    return this.interp(this.data, lng, lat);
  }

  slopeAt(lng: number, lat: number): number | null {
    return this.interp(this.slopePct, lng, lat);
  }

  aspectAt(lng: number, lat: number): number | null {
    const c = Math.round((lng - this.west) / this.res), r = Math.round((this.north - lat) / this.res);
    if (c < 0 || r < 0 || c >= this.w || r >= this.h) return null;
    return this.aspect[r * this.w + c];
  }

  private interp(arr: Float32Array, lng: number, lat: number): number | null {
    const x = (lng - this.west) / this.res, y = (this.north - lat) / this.res;
    if (!(x >= 0 && y >= 0 && x <= this.w - 1 && y <= this.h - 1)) return null;
    const x0 = Math.min(Math.floor(x), this.w - 2), y0 = Math.min(Math.floor(y), this.h - 2);
    const fx = x - x0, fy = y - y0, i = y0 * this.w + x0;
    return arr[i] * (1 - fx) * (1 - fy) + arr[i + 1] * fx * (1 - fy) + arr[i + this.w] * (1 - fx) * fy + arr[i + this.w + 1] * fx * fy;
  }

  /** Horn's 3×3 finite-difference slope & aspect with latitude-dependent cell size. */
  private computeSlope() {
    const { w, h, data: z } = this;
    for (let r = 0; r < h; r++) {
      const lat = this.north - r * this.res;
      const dx = this.res * metersPerDegLon(lat), dy = this.res * metersPerDegLat(lat);
      const ru = Math.max(r - 1, 0), rd = Math.min(r + 1, h - 1);
      for (let c = 0; c < w; c++) {
        const cl = Math.max(c - 1, 0), cr = Math.min(c + 1, w - 1);
        const a = z[ru * w + cl], b = z[ru * w + c], cc = z[ru * w + cr];
        const d = z[r * w + cl], f = z[r * w + cr];
        const g = z[rd * w + cl], hh = z[rd * w + c], i = z[rd * w + cr];
        // edge cells use a one-sided neighbourhood; scale spacing accordingly
        const sx = (cr - cl) / 2, sy = (rd - ru) / 2;
        const gE = ((cc + 2 * f + i) - (a + 2 * d + g)) / (8 * dx * sx);
        const gN = ((a + 2 * b + cc) - (g + 2 * hh + i)) / (8 * dy * sy);
        const k = r * w + c;
        const s = Math.hypot(gE, gN);
        this.slopePct[k] = s * 100;
        this.aspect[k] = s < 1e-4 ? -1 : ((Math.atan2(-gE, -gN) * 180) / Math.PI + 360) % 360;
      }
    }
  }

  /** Statistics for all DEM cells inside a lon/lat box. */
  windowStats(west: number, south: number, east: number, north: number) {
    const c0 = Math.max(0, Math.ceil((west - this.west) / this.res)), c1 = Math.min(this.w - 1, Math.floor((east - this.west) / this.res));
    const r0 = Math.max(0, Math.ceil((this.north - north) / this.res)), r1 = Math.min(this.h - 1, Math.floor((this.north - south) / this.res));
    if (c1 < c0 || r1 < r0) return null;
    let n = 0, land = 0, sumE = 0, sumS = 0, minE = Infinity, maxE = -Infinity, maxS = 0;
    let minAt: LngLat = [0, 0], maxAt: LngLat = [0, 0];
    const hist = new Array(7).fill(0);
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
      const k = r * this.w + c, e = this.data[k];
      n++;
      if (e < minE) { minE = e; minAt = [this.west + c * this.res, this.north - r * this.res]; }
      if (e > maxE) { maxE = e; maxAt = [this.west + c * this.res, this.north - r * this.res]; }
      if (e <= 0.5) continue; // Copernicus sea surface is flattened to ~0 m; exclude from land stats
      land++; sumE += e; const s = this.slopePct[k]; sumS += s; if (s > maxS) maxS = s;
      hist[classOf(s)]++;
    }
    return { cells: n, landCells: land, minE, maxE, minAt, maxAt, meanE: land ? sumE / land : NaN, meanSlope: land ? sumS / land : NaN, maxSlope: maxS, hist,
      cellAreaM2: (this.res * metersPerDegLon((north + south) / 2)) * (this.res * metersPerDegLat((north + south) / 2)) };
  }
}

function classOf(pct: number) {
  const b = [5, 10, 15, 25, 40, 70];
  for (let i = 0; i < b.length; i++) if (pct < b[i]) return i;
  return 6;
}

let demPromise: Promise<Dem> | null = null;
export function loadDem(): Promise<Dem> {
  if (!demPromise) {
    demPromise = (async () => {
      const [metaRes, tifRes] = await Promise.all([fetch(DEM_META_URL), fetch(DEM_URL)]);
      if (!metaRes.ok || !tifRes.ok) throw new Error(`DEM download failed (${metaRes.status}/${tifRes.status})`);
      const meta = (await metaRes.json()) as DemMeta;
      const tiff = await fromArrayBuffer(await tifRes.arrayBuffer());
      const img = await tiff.getImage();
      if (img.getWidth() !== meta.width || img.getHeight() !== meta.height) throw new Error('DEM metadata mismatch');
      const rasters = await img.readRasters({ interleave: true });
      return new Dem(new Float32Array(rasters as unknown as ArrayLike<number>), meta);
    })();
    demPromise.catch(() => { demPromise = null; });
  }
  return demPromise;
}
