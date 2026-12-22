import type { Map as MLMap } from 'maplibre-gl';
import type { LngLat } from './geo';

/** Imperative access to the single map instance for panels outside the map component. */
export const mapApi = {
  map: null as MLMap | null,
  fitPoints(points: LngLat[], opts: { padding?: number; maxZoom?: number } = {}) {
    if (!this.map || !points.length) return;
    let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
    for (const [x, y] of points) { w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y); }
    this.map.fitBounds([[w, s], [e, n]], { padding: opts.padding ?? 90, maxZoom: opts.maxZoom ?? 16, duration: 900, pitch: this.map.getPitch(), bearing: this.map.getBearing() });
  },
  flyTo(center: LngLat, zoom?: number) {
    this.map?.flyTo({ center, zoom: zoom ?? Math.max(this.map.getZoom(), 14), duration: 1100 });
  },
};
