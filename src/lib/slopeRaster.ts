// Renders the DEM's Horn slope grid into a classified RGBA image, resampled row-by-row into
// Web-Mercator space so it registers exactly with the map (no lat/lon-vs-Mercator drift).
import type { Dem } from './dem';
import { SLOPE_CLASSES } from '../config';

const mercY = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
const invMercY = (y: number) => (Math.atan(Math.sinh(y)) * 180) / Math.PI;

let cached: { dem: Dem; url: string; coords: [[number, number], [number, number], [number, number], [number, number]] } | null = null;

export function slopeImage(dem: Dem) {
  if (cached && cached.dem === dem) return cached;
  const W = dem.w, H = dem.h;
  // image edges = outer cell edges
  const west = dem.west - dem.res / 2, east = dem.meta.east + dem.res / 2;
  const north = dem.north + dem.res / 2, south = dem.meta.south - dem.res / 2;
  const yN = mercY(north), yS = mercY(south);
  const outH = Math.round(H * 1.02);
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = outH;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(W, outH);
  const rgb = SLOPE_CLASSES.map((c) => [parseInt(c.color.slice(1, 3), 16), parseInt(c.color.slice(3, 5), 16), parseInt(c.color.slice(5, 7), 16)]);
  const bounds = SLOPE_CLASSES.map((c) => c.max);
  for (let oy = 0; oy < outH; oy++) {
    const lat = invMercY(yN + ((oy + 0.5) / outH) * (yS - yN));
    const r = Math.min(H - 1, Math.max(0, Math.round((dem.north - lat) / dem.res)));
    for (let x = 0; x < W; x++) {
      const k = r * W + x, o = (oy * W + x) * 4;
      if (dem.data[k] <= 0.5) { img.data[o + 3] = 0; continue; } // sea surface
      const s = dem.slopePct[k];
      let ci = 0; while (ci < bounds.length - 1 && s >= bounds[ci]) ci++;
      img.data[o] = rgb[ci][0]; img.data[o + 1] = rgb[ci][1]; img.data[o + 2] = rgb[ci][2]; img.data[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  cached = { dem, url: canvas.toDataURL('image/png'), coords: [[west, north], [east, north], [east, south], [west, south]] };
  return cached;
}
