// Station catalogue, OSM name matching and road-following route assembly for the
// tourist road-train proposal. Nothing here is invented: a station gets a position only from
// an OpenStreetMap name match (APPROXIMATE) or from the user (MANUAL); otherwise it stays unlocated.
import { RoadNetwork, norm, type NetData, type PlaceFeature } from './roadnet';
import { dist, pathLength, type LngLat } from '../lib/geo';
import { analyzeRoute } from '../lib/analysis';
import type { Dem } from '../lib/dem';

export type RouteId = 'p1' | 'p2' | 'p3a1' | 'p3a2' | 'p3b' | 'conn';
export type LayerId = 'p1' | 'p2' | 'p3a' | 'p3b' | 'conn';
export type StationStatus = 'approximate' | 'assumed' | 'manual' | 'unlocated';

export interface StationDef {
  id: string;
  /** search terms matched against normalised OSM names */
  terms: string[];
  prefer: PlaceFeature['layer'][];
  /** OSM class hints that raise a candidate (e.g. fire_station, beach, golf) */
  classHints?: string[];
}

export const STATIONS: StationDef[] = [
  { id: 'fire', terms: ['vatrogas', 'fire station'], prefer: ['poi'], classHints: ['fire_station'] },
  { id: 'golf', terms: ['golf'], prefer: ['poi'], classHints: ['golf'] },
  { id: 'tennis', terms: ['tenis', 'tennis'], prefer: ['poi'], classHints: ['pitch', 'sports_centre'] },
  { id: 'cedi', terms: ['cedi'], prefer: ['poi', 'water_name', 'place'] },
  { id: 'cave', terms: ['spilja', 'pecina'], prefer: ['poi', 'place', 'water_name'] },
  { id: 'marina', terms: ['marina beach', 'plaza marina', 'marina'], prefer: ['poi', 'water_name'], classHints: ['beach', 'swimming'] },
  { id: 'almara', terms: ['almara'], prefer: ['poi', 'place'] },
  { id: 'pecka', terms: ['pecka'], prefer: ['poi', 'place', 'water_name'] },
  { id: 'azuro', terms: ['azuro', 'azzurro', 'azur'], prefer: ['poi', 'water_name'] },
  { id: 'centrale', terms: ['centrale', 'centrala', 'central'], prefer: ['poi', 'place'] },
  { id: 'miriste', terms: ['miriste'], prefer: ['place', 'poi', 'water_name'] },
  { id: 'zanjice', terms: ['zanjic'], prefer: ['place', 'poi', 'water_name'] },
  { id: 'rose', terms: ['rose'], prefer: ['place', 'poi'] },
  { id: 'krasici', terms: ['krasic'], prefer: ['place', 'poi'] },
  { id: 'solila', terms: ['solila', 'tivatska solila'], prefer: ['poi', 'place', 'water_name'] },
  { id: 'bjelila', terms: ['bjelila'], prefer: ['place', 'poi'] },
  { id: 'krtoli', terms: ['krtoli', 'krtole'], prefer: ['place', 'poi'] },
  { id: 'radovici', terms: ['radovic'], prefer: ['place', 'poi'] },
];

/**
 * Positions read from OpenStreetMap features on 22 Dec 2026. None is verified on site.
 * `assumed` = the name does not exist in OpenStreetMap; the most likely place on the way was chosen.
 */
export const PRESETS: Record<string, { lngLat: LngLat; osm: string; assumed?: boolean }> = {
  fire: { lngLat: [18.6666, 42.3914], osm: 'amenity=fire_station' },
  golf: { lngLat: [18.6537, 42.3939], osm: 'Luštica Bay Golf Course' },
  tennis: { lngLat: [18.6625, 42.3876], osm: 'leisure=pitch, sport=tennis' },
  cedi: { lngLat: [18.6658, 42.386], osm: 'natural=beach (The Chedi Luštica Bay)' },
  cave: { lngLat: [18.6613, 42.3856], osm: 'Špilja (restaurant)' },
  marina: { lngLat: [18.6566, 42.3849], osm: 'natural=beach (Marina Beach Bar)' },
  almara: { lngLat: [18.6521, 42.3823], osm: 'Almara (restaurant)' },
  pecka: { lngLat: [18.6525, 42.3776], osm: 'natural=beach (Pura Vida)', assumed: true },
  azuro: { lngLat: [18.6567, 42.3737], osm: 'natural=beach (Signorina)', assumed: true },
  centrale: { lngLat: [18.6655, 42.3892], osm: 'amenity=parking, tourism=viewpoint' },
  miriste: { lngLat: [18.5824, 42.3937], osm: 'Mirište' },
  zanjice: { lngLat: [18.5795, 42.3977], osm: 'Žanjice (ferry_terminal)' },
  rose: { lngLat: [18.5568, 42.4283], osm: 'Rose' },
  krasici: { lngLat: [18.6417, 42.4118], osm: 'Krašići' },
  solila: { lngLat: [18.7117, 42.3908], osm: 'Tivatska solila' },
  bjelila: { lngLat: [18.6658, 42.4054], osm: 'Bjelila (bus_stop)' },
  krtoli: { lngLat: [18.6928, 42.4013], osm: 'Uvala Krtole / Market Slavica', assumed: true },
  radovici: { lngLat: [18.6716, 42.3963], osm: 'Radovići Centar (bus_stop)' },
};

export type Role = 'start' | 'stop' | 'final' | 'turnaround';
export interface RouteDef { id: RouteId; layer: LayerId; color: string; dashed?: boolean; stations: string[]; returnMode: 'outAndBack' | 'oneWay' | 'tbd'; turnaround?: string }

export const ROUTES: RouteDef[] = [
  { id: 'p1', layer: 'p1', color: '#2f80ed', stations: ['fire', 'tennis', 'cedi', 'cave', 'marina', 'almara', 'pecka', 'azuro'], returnMode: 'outAndBack', turnaround: 'azuro' },
  { id: 'p2', layer: 'p2', color: '#27ae60', stations: ['centrale', 'miriste', 'zanjice', 'rose'], returnMode: 'tbd' },
  { id: 'p3a1', layer: 'p3a', color: '#f2994a', stations: ['krasici', 'bjelila', 'krtoli'], returnMode: 'tbd' },
  { id: 'p3a2', layer: 'p3a', color: '#f2994a', dashed: false, stations: ['solila', 'bjelila', 'krtoli'], returnMode: 'tbd' },
  { id: 'p3b', layer: 'p3b', color: '#9b51e0', stations: ['centrale', 'radovici', 'krtoli'], returnMode: 'tbd' },
  { id: 'conn', layer: 'conn', color: '#f2c94c', dashed: true, stations: ['centrale', 'radovici', '@nearestA'], returnMode: 'tbd' },
];
export const LAYER_COLORS: Record<LayerId, string> = { p1: '#2f80ed', p2: '#27ae60', p3a: '#f2994a', p3b: '#9b51e0', conn: '#f2c94c' };

export interface StationPos { id: string; lngLat: LngLat | null; status: StationStatus; matchedName?: string; matchedLayer?: string; candidates: number }

const LUSTICA_CENTRE: LngLat = [18.62, 42.41];

/** Find each station in the OSM names. Ambiguous matches keep the candidate preferred by layer/class and nearest the peninsula. */
export function matchStations(data: NetData, manual: Record<string, LngLat>, presets: typeof PRESETS = PRESETS): Record<string, StationPos> {
  const out: Record<string, StationPos> = {};
  const places = data.places.map((p) => ({ ...p, n: norm(p.name) }));
  for (const s of STATIONS) {
    if (manual[s.id]) { out[s.id] = { id: s.id, lngLat: manual[s.id], status: 'manual', candidates: 0 }; continue; }
    const ps = presets[s.id];
    if (ps) { out[s.id] = { id: s.id, lngLat: ps.lngLat, status: ps.assumed ? 'assumed' : 'approximate', matchedName: ps.osm, matchedLayer: 'OpenStreetMap', candidates: 1 }; continue; }
    const cands = places.filter((p) => s.terms.some((t) => p.n === t || p.n.split(' ').some((w) => w.startsWith(t)) || (t.includes(' ') && p.n.includes(t))));
    // de-duplicate the same feature repeated in neighbouring tiles
    const uniq = cands.filter((c, i) => cands.findIndex((d) => d.n === c.n && dist(d.lngLat, c.lngLat) < 60) === i);
    if (!uniq.length) { out[s.id] = { id: s.id, lngLat: null, status: 'unlocated', candidates: 0 }; continue; }
    const score = (c: (typeof uniq)[number]) => {
      const li = s.prefer.indexOf(c.layer);
      const classBonus = s.classHints?.some((h) => c.cls === h || c.subclass === h) ? -2 : 0;
      return (li < 0 ? 5 : li) + classBonus + dist(c.lngLat, LUSTICA_CENTRE) / 20000;
    };
    uniq.sort((a, b) => score(a) - score(b));
    const best = uniq[0];
    out[s.id] = { id: s.id, lngLat: best.lngLat, status: 'approximate', matchedName: best.name, matchedLayer: `${best.layer}${best.cls ? ':' + best.cls : ''}`, candidates: uniq.length };
  }
  return out;
}

export type SegKind = 'road' | 'inspect' | 'gap';
export interface Seg { kind: SegKind; coords: LngLat[]; length: number; reason: string; roadClass?: string; roadName?: string }
export interface Leg { from: string; to: string; length: number; ok: boolean; snapFrom: number; snapTo: number }
export interface BuiltRoute {
  def: RouteDef;
  stationIds: string[];       // resolved (incl. @nearestA)
  coords: LngLat[];
  segs: Seg[];
  legs: Leg[];
  length: number;             // one way, along roads (gaps counted as straight distance and flagged)
  roadLength: number;         // length on OSM roads only
  missingStations: string[];
  complete: boolean;
  elev?: { gain: number; loss: number; maxUp: number; maxDown: number; minE: number; maxE: number };
  steep: { d0: number; d1: number; pct: number }[];
}

/** Build every route along the road graph. Unconnected legs become flagged straight gaps, never invented roads. */
export function buildRoutes(net: RoadNetwork, pos: Record<string, StationPos>, dem: Dem | null): BuiltRoute[] {
  const built: BuiltRoute[] = [];
  const results = new Map<RouteId, BuiltRoute>();
  for (const def of ROUTES) {
    let ids = def.stations;
    if (ids.includes('@nearestA')) {
      // connect Radovići to the nearest Option A station by road
      const from = pos.radovici?.lngLat;
      const optA = ['bjelila', 'krtoli', 'krasici', 'solila'].filter((k) => pos[k]?.lngLat);
      let best: string | null = null, bd = Infinity;
      if (from) for (const k of optA) { const r = net.route(from, pos[k].lngLat!); if (r && r.length < bd) { bd = r.length; best = k; } }
      ids = ids.map((x) => (x === '@nearestA' ? best ?? 'bjelila' : x));
    }
    const missing = ids.filter((k) => !pos[k]?.lngLat);
    const located = ids.filter((k) => pos[k]?.lngLat);
    const segs: Seg[] = [], legs: Leg[] = [], coords: LngLat[] = [];
    for (let i = 1; i < located.length; i++) {
      const a = pos[located[i - 1]].lngLat!, b = pos[located[i]].lngLat!;
      const r = net.route(a, b);
      if (!r) {
        const L = dist(a, b);
        const far = !net.nearestNode(a) || !net.nearestNode(b);
        segs.push({ kind: 'gap', coords: [a, b], length: L, reason: far ? 'stationFar' : 'noRoad' });
        legs.push({ from: located[i - 1], to: located[i], length: L, ok: false, snapFrom: 0, snapTo: 0 });
        coords.push(...(coords.length ? [b] : [a, b]));
        continue;
      }
      if (r.snapFrom > 30) segs.push({ kind: 'gap', coords: [a, r.coords[0]], length: r.snapFrom, reason: 'stationOffRoad' });
      for (const s of r.segments) {
        const cls = String(s.props.class);
        const unpaved = s.props.surface === 'unpaved';
        const kind: SegKind = cls === 'track' || cls === 'service' || unpaved ? 'inspect' : 'road';
        segs.push({ kind, coords: s.coords, length: s.length, reason: cls === 'track' ? 'track' : cls === 'service' ? 'service' : unpaved ? 'unpaved' : 'osmRoad', roadClass: cls, roadName: (s.props['name:latin'] || s.props.name) as string | undefined });
      }
      if (r.snapTo > 30) segs.push({ kind: 'gap', coords: [r.coords[r.coords.length - 1], b], length: r.snapTo, reason: 'stationOffRoad' });
      legs.push({ from: located[i - 1], to: located[i], length: r.length, ok: true, snapFrom: r.snapFrom, snapTo: r.snapTo });
      coords.push(...(coords.length ? r.coords.slice(1) : r.coords));
    }
    const length = segs.reduce((s, x) => s + x.length, 0);
    const roadLength = segs.filter((x) => x.kind !== 'gap').reduce((s, x) => s + x.length, 0);
    const br: BuiltRoute = { def, stationIds: ids, coords, segs, legs, length, roadLength, missingStations: missing, complete: !missing.length && legs.every((l) => l.ok), steep: [] };
    // terrain along the road geometry (Copernicus DEM)
    if (dem && coords.length >= 2 && pathLength(coords) > 1) {
      const a = analyzeRoute(coords, dem, { gradientWindow: 50, ascentThreshold: 2 });
      if (a.ok) {
        br.elev = { gain: a.gain, loss: a.loss, maxUp: a.maxUp.pct, maxDown: a.maxDown.pct, minE: a.minE, maxE: a.maxE };
        br.steep = a.steepSections.filter((s) => Math.abs(s.avgPct) >= 12).map((s) => ({ d0: s.d0, d1: s.d1, pct: s.avgPct }));
      }
    }
    built.push(br); results.set(def.id, br);
  }
  return built;
}

/** Indicative time at an assumed average speed plus dwell; returned only for complete routes. */
export function indicativeMinutes(r: BuiltRoute, speedKmh = 15, dwellMin = 2): number | null {
  if (!r.complete) return null;
  return (r.length / 1000 / speedKmh) * 60 + Math.max(0, r.stationIds.length - 2) * dwellMin;
}
