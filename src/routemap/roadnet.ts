// Real road network for Luštica, built in the browser from OpenStreetMap data served as
// OpenMapTiles-schema vector tiles by OpenFreeMap (no API key). Roads are stitched across
// tile borders into a routable graph; routing never uses footpaths, steps or cycleways.
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { dist, metersPerDegLat, metersPerDegLon, type LngLat } from '../lib/geo';

export const OFM_TILEJSON = 'https://tiles.openfreemap.org/planet';
/** Luštica peninsula with the Krtoli / Radovići / Kotor-bay side. */
export const NET_BBOX: [number, number, number, number] = [18.53, 42.355, 18.73, 42.475];
export const NET_ZOOM = 14;

export interface RoadFeature { coords: LngLat[]; props: Record<string, string | number | boolean | undefined> }
export interface PlaceFeature { name: string; layer: 'place' | 'poi' | 'water_name' | 'mountain_peak'; cls: string; subclass?: string; lngLat: LngLat }
export interface NetData { roads: RoadFeature[]; places: PlaceFeature[]; source: string; tiles: number; date?: string }

/** Road classes a road train may physically be routed on (OpenMapTiles `transportation.class`). */
export const DRIVABLE = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor', 'service', 'track', 'unclassified', 'residential', 'living_street', 'road']);
/** Classes that are drivable but need field inspection before a train may use them. */
export const INSPECT = new Set(['service', 'track']);

const lon2tile = (lon: number, z: number) => Math.floor(((lon + 180) / 360) * 2 ** z);
const lat2tile = (lat: number, z: number) => Math.floor(((1 - Math.log(Math.tan((lat * Math.PI) / 180) + 1 / Math.cos((lat * Math.PI) / 180)) / Math.PI) / 2) * 2 ** z);

export function tilesForBBox(b: [number, number, number, number], z: number): [number, number][] {
  const out: [number, number][] = [];
  for (let x = lon2tile(b[0], z); x <= lon2tile(b[2], z); x++) for (let y = lat2tile(b[3], z); y <= lat2tile(b[1], z); y++) out.push([x, y]);
  return out;
}

/** Decode one MVT tile into roads and named places (lon/lat). */
export function decodeTile(buf: ArrayBuffer | Uint8Array, x: number, y: number, z: number, into: NetData) {
  const tile = new VectorTile(new PbfReader(buf instanceof Uint8Array ? buf : new Uint8Array(buf)));
  const tr = tile.layers.transportation;
  if (tr) for (let i = 0; i < tr.length; i++) {
    const f = tr.feature(i);
    const gj = f.toGeoJSON(x, y, z);
    const g = gj.geometry;
    const lines = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];
    for (const l of lines) if (l.length >= 2) into.roads.push({ coords: l.map((c) => [c[0], c[1]] as LngLat), props: { ...(f.properties as Record<string, string | number | boolean>) } });
  }
  const names = tile.layers.transportation_name;
  if (names) for (let i = 0; i < names.length; i++) {
    const f = names.feature(i), p = f.properties as Record<string, string>;
    const g = f.toGeoJSON(x, y, z).geometry;
    const lines = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];
    for (const l of lines) if (l.length >= 2 && (p['name:latin'] || p.name)) into.roads.push({ coords: l.map((c) => [c[0], c[1]] as LngLat), props: { ...p, nameOnly: true } });
  }
  for (const layer of ['place', 'poi', 'water_name', 'mountain_peak'] as const) {
    const L = tile.layers[layer];
    if (!L) continue;
    for (let i = 0; i < L.length; i++) {
      const f = L.feature(i), p = f.properties as Record<string, string>;
      const name = (p['name:latin'] || p.name || p['name:en'] || '') as string;
      if (!name) continue;
      const g = f.toGeoJSON(x, y, z).geometry;
      let pt: number[] | null = null;
      if (g.type === 'Point') pt = g.coordinates; else if (g.type === 'MultiPoint') pt = g.coordinates[0];
      else if (g.type === 'LineString') pt = g.coordinates[Math.floor(g.coordinates.length / 2)];
      if (pt) into.places.push({ name, layer, cls: String(p.class ?? ''), subclass: p.subclass ? String(p.subclass) : undefined, lngLat: [pt[0], pt[1]] });
    }
  }
}

/** Download all z14 tiles over the network bbox. Runs in the user's browser. */
export async function loadNetwork(onProgress?: (done: number, total: number) => void): Promise<NetData> {
  const tj = await (await fetch(OFM_TILEJSON)).json();
  const tmpl: string = tj.tiles[0];
  const tiles = tilesForBBox(NET_BBOX, NET_ZOOM);
  const data: NetData = { roads: [], places: [], source: tmpl.replace(/\/\{z\}.*$/, ''), tiles: tiles.length };
  let done = 0;
  const queue = [...tiles];
  const worker = async () => {
    while (queue.length) {
      const [x, y] = queue.shift()!;
      const r = await fetch(tmpl.replace('{z}', String(NET_ZOOM)).replace('{x}', String(x)).replace('{y}', String(y)));
      if (r.ok) decodeTile(await r.arrayBuffer(), x, y, NET_ZOOM, data);
      onProgress?.(++done, tiles.length);
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  return data;
}

type PackedNet = { date: string; roads: [string, number, number, number[]][] };
/** Road network bundled with the app (same OpenStreetMap tiles, saved ahead) so routes appear at once. */
export function unpackNet(j: PackedNet): NetData {
  return { places: [], tiles: 0, source: 'bundled', date: j.date, roads: j.roads.map(([cls, unpaved, oneway, c]) => {
    const coords: LngLat[] = [];
    for (let i = 0; i < c.length; i += 2) coords.push([c[i] / 1e6, c[i + 1] / 1e6]);
    return { coords, props: { class: cls, ...(unpaved ? { surface: 'unpaved' } : {}), ...(oneway ? { oneway } : {}) } };
  }) };
}
export async function loadBundled(): Promise<NetData> {
  const r = await fetch(`${import.meta.env.BASE_URL}data/lustica_roads.json`);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return unpackNet(await r.json());
}

/** Road network supplied as GeoJSON (e.g. an Overpass export or a field survey). */
export function netFromGeoJSON(gj: GeoJSON.FeatureCollection, source: string): NetData {
  const data: NetData = { roads: [], places: [], source, tiles: 0 };
  for (const f of gj.features) {
    const g = f.geometry, p = (f.properties ?? {}) as Record<string, string>;
    if (!g) continue;
    if (g.type === 'LineString' || g.type === 'MultiLineString') {
      const cls = p.class ?? osmHighwayToClass(p.highway);
      if (!cls) continue;
      const lines = g.type === 'LineString' ? [g.coordinates] : g.coordinates;
      for (const l of lines) data.roads.push({ coords: l.map((c) => [c[0], c[1]] as LngLat), props: { ...p, class: cls } });
    } else if (g.type === 'Point' && (p.name || p['name:latin'])) {
      data.places.push({ name: p['name:latin'] || p.name, layer: p.place ? 'place' : 'poi', cls: p.place || p.amenity || p.leisure || p.natural || p.tourism || '', lngLat: [g.coordinates[0], g.coordinates[1]] });
    }
  }
  return data;
}
function osmHighwayToClass(h?: string): string | undefined {
  if (!h) return undefined;
  if (['footway', 'path', 'steps', 'pedestrian', 'cycleway', 'bridleway', 'corridor'].includes(h)) return 'path';
  if (['residential', 'unclassified', 'living_street', 'road'].includes(h)) return 'minor';
  return h.replace('_link', '');
}

// ---------------- graph ----------------
interface Edge { to: number; len: number; cost: number; road: number }
export interface RouteResult { coords: LngLat[]; length: number; segments: { coords: LngLat[]; props: RoadFeature['props']; length: number }[]; snapFrom: number; snapTo: number }

const SNAP = 1.5; // metres: vertices closer than this are the same node (tile seams, quantisation)

export class RoadNetwork {
  nodes: LngLat[] = [];
  adj: Edge[][] = [];
  roads: RoadFeature[];
  private grid = new Map<string, number[]>();
  private main: Uint8Array = new Uint8Array();
  private cell = 0.00005; // ≈ 4–5 m grid for node lookup

  constructor(data: NetData) {
    this.roads = data.roads.filter((r) => !r.props.nameOnly && DRIVABLE.has(String(r.props.class)));
    this.roads.forEach((r, ri) => {
      let prev = -1;
      // densify to a node every ≤ 20 m so stations snap to the nearest point on a road, not only to vertices
      const pts: LngLat[] = [];
      r.coords.forEach((c, k) => {
        if (k) { const a = r.coords[k - 1], L = dist(a, c), n = Math.floor(L / 20); for (let j = 1; j <= n; j++) { const t = j / (n + 1); pts.push([a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t]); } }
        pts.push(c);
      });
      for (const c of pts) {
        const n = this.node(c);
        if (prev >= 0 && prev !== n) this.link(prev, n, ri, r);
        prev = n;
      }
    });
    this.repairJunctions();
    this.findMain();
  }

  private key(c: LngLat) { return `${Math.floor(c[0] / this.cell)}|${Math.floor(c[1] / this.cell)}`; }
  private near(c: LngLat, radius: number): number[] {
    const cx = Math.floor(c[0] / this.cell), cy = Math.floor(c[1] / this.cell), k = Math.ceil(radius / 4) + 1, out: number[] = [];
    for (let dx = -k; dx <= k; dx++) for (let dy = -k; dy <= k; dy++) out.push(...(this.grid.get(`${cx + dx}|${cy + dy}`) ?? []));
    return out;
  }
  private node(c: LngLat): number {
    for (const i of this.near(c, SNAP)) if (dist(this.nodes[i], c) < SNAP) return i;
    const id = this.nodes.length;
    this.nodes.push(c); this.adj.push([]);
    const k = this.key(c);
    (this.grid.get(k) ?? this.grid.set(k, []).get(k)!).push(id);
    return id;
  }
  private link(a: number, b: number, ri: number, r: RoadFeature) {
    const len = dist(this.nodes[a], this.nodes[b]);
    const cls = String(r.props.class);
    let w = cls === 'track' ? 3 : cls === 'service' ? 1.8 : cls === 'minor' ? 1.1 : 1;
    if (r.props.surface === 'unpaved') w *= 1.5;
    const cost = len * w;
    const ow = Number(r.props.oneway ?? 0);
    if (ow !== -1) this.adj[a].push({ to: b, len, cost, road: ri });
    if (ow !== 1) this.adj[b].push({ to: a, len, cost, road: ri });
  }
  /**
   * Join road ends that touch another road. Simplified tiles may drop the shared vertex, so an end can lie
   * on the middle of a segment: join it only when it is within 3 m of that segment (or 6 m of a node).
   */
  private repairJunctions() {
    const ends = new Set<number>();
    for (const r of this.roads) for (const c of [r.coords[0], r.coords[r.coords.length - 1]]) ends.add(this.node(c));
    for (const i of ends) {
      const p = this.nodes[i], kx = metersPerDegLon(p[1]), ky = metersPerDegLat(p[1]);
      let best = -1, bd = Infinity;
      for (const j of this.near(p, 22)) {
        if (j === i || this.adj[i].some((e) => e.to === j)) continue;
        const d = dist(p, this.nodes[j]);
        let ok = d < 6;
        const jx = (this.nodes[j][0] - p[0]) * kx, jy = (this.nodes[j][1] - p[1]) * ky;
        if (!ok) for (const e of this.adj[j]) {
          if (e.to === i) continue;
          const vx = (this.nodes[e.to][0] - p[0]) * kx - jx, vy = (this.nodes[e.to][1] - p[1]) * ky - jy, L = vx * vx + vy * vy;
          const t = L ? -(jx * vx + jy * vy) / L : -1;
          if (t >= 0 && t <= 1 && Math.hypot(jx + t * vx, jy + t * vy) < 3) { ok = true; break; }
        }
        if (ok && d < bd) { bd = d; best = j; }
      }
      if (best < 0) continue;
      const road = (this.adj[i][0] ?? this.adj[best][0])?.road;
      if (road === undefined) continue;
      this.adj[i].push({ to: best, len: bd, cost: bd, road }); this.adj[best].push({ to: i, len: bd, cost: bd, road });
    }
  }

  /** Mark the largest set of nodes that can all reach each other, so stations never snap to a cut-off driveway. */
  private findMain() {
    const n = this.nodes.length, rev: number[][] = Array.from({ length: n }, () => []);
    this.adj.forEach((es, a) => es.forEach((e) => rev[e.to].push(a)));
    const fwd = (v: number) => this.adj[v].map((e) => e.to), bwd = (v: number) => rev[v];
    const reach = (seed: number, next: (v: number) => number[]) => { const seen = new Uint8Array(n); seen[seed] = 1; const st = [seed]; while (st.length) for (const w of next(st.pop()!)) if (!seen[w]) { seen[w] = 1; st.push(w); } return seen; };
    const tried = new Uint8Array(n);
    let size = 0;
    for (let v = 0; v < n && size < n / 2; v++) {
      if (tried[v]) continue;
      const f = reach(v, fwd), b = reach(v, bwd);
      let c = 0;
      const both = f.map((x, k) => { const y = x & b[k]; if (y) { tried[k] = 1; c++; } return y; });
      if (c > size) { size = c; this.main = both; }
    }
  }

  nearestNode(p: LngLat, maxDist = 400): { id: number; d: number } | null {
    let best = -1, bd = Infinity;
    for (let r = 20; r <= maxDist * 2 && best < 0; r *= 2) {
      for (const i of this.near(p, r)) { if (!this.main[i]) continue; const d = dist(p, this.nodes[i]); if (d < bd) { bd = d; best = i; } }
      if (best >= 0 && bd <= maxDist) break;
    }
    return best >= 0 && bd <= maxDist ? { id: best, d: bd } : null;
  }

  /** Dijkstra shortest (weighted) path between two coordinates; null if not connected. */
  route(from: LngLat, to: LngLat): RouteResult | null {
    const a = this.nearestNode(from), b = this.nearestNode(to);
    if (!a || !b) return null;
    const n = this.nodes.length, cost = new Float64Array(n).fill(Infinity), prev = new Int32Array(n).fill(-1), prevEdge: (Edge | null)[] = new Array(n).fill(null);
    const heap: [number, number][] = [];
    const push = (c: number, v: number) => { heap.push([c, v]); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
    const pop = () => { const top = heap[0], last = heap.pop()!; if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
    cost[a.id] = 0; push(0, a.id);
    while (heap.length) {
      const [c, v] = pop();
      if (v === b.id) break;
      if (c > cost[v]) continue;
      for (const e of this.adj[v]) { const nc = c + e.cost; if (nc < cost[e.to]) { cost[e.to] = nc; prev[e.to] = v; prevEdge[e.to] = e; push(nc, e.to); } }
    }
    if (!isFinite(cost[b.id])) return null;
    const ids: number[] = [], edges: Edge[] = [];
    for (let v = b.id; v !== -1; v = prev[v]) { ids.push(v); if (prevEdge[v]) edges.push(prevEdge[v]!); }
    ids.reverse(); edges.reverse();
    const coords = ids.map((i) => this.nodes[i]);
    // group consecutive edges by road attributes
    const segments: RouteResult['segments'] = [];
    edges.forEach((e, k) => {
      const props = this.roads[e.road].props;
      const last = segments[segments.length - 1];
      const same = last && last.props.class === props.class && last.props.surface === props.surface && last.props.name === props.name;
      if (same) { last.coords.push(coords[k + 1]); last.length += e.len; }
      else segments.push({ coords: [coords[k], coords[k + 1]], props, length: e.len });
    });
    return { coords, length: edges.reduce((s, e) => s + e.len, 0), segments, snapFrom: a.d, snapTo: b.d };
  }
}

/** Diacritics-insensitive name normalisation for matching station names. */
export const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'dj').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
