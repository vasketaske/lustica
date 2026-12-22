import { describe, expect, test } from 'vitest';
import { geoJSONToTile } from '@maplibre/geojson-vt';
import { fromGeojsonVt } from '@maplibre/vt-pbf';
import { decodeTile, RoadNetwork, tilesForBBox, type NetData } from '../roadnet';
import { matchStations } from '../plan';
import { dist, pathLength, type LngLat } from '../../lib/geo';

const Z = 14;
const line = (coords: LngLat[], props: Record<string, unknown>): GeoJSON.Feature => ({ type: 'Feature', properties: props, geometry: { type: 'LineString', coordinates: coords } });
const point = (c: LngLat, props: Record<string, unknown>): GeoJSON.Feature => ({ type: 'Feature', properties: props, geometry: { type: 'Point', coordinates: c } });

/** Encode features into real MVT tiles, decode them back with the production decoder. */
function roundTrip(layers: Record<string, GeoJSON.Feature[]>, bbox: [number, number, number, number]): NetData {
  const data: NetData = { roads: [], places: [], source: 'test', tiles: 0 };
  for (const [x, y] of tilesForBBox(bbox, Z)) {
    const tiles: Record<string, ReturnType<typeof geoJSONToTile>> = {};
    for (const [name, feats] of Object.entries(layers)) tiles[name] = geoJSONToTile({ type: 'FeatureCollection', features: feats }, Z, x, y, { extent: 4096, buffer: 64, maxZoom: Z } as never);
    decodeTile(fromGeojsonVt(tiles as never, { version: 2 }), x, y, Z, data);
    data.tiles++;
  }
  return data;
}

// A small synthetic network around a tile seam near Luštica (positions are test geometry only).
const A: LngLat = [18.600, 42.410], B: LngLat = [18.620, 42.410], C: LngLat = [18.640, 42.410], D: LngLat = [18.620, 42.420];
const transportation = [
  line([A, [18.61, 42.41], B], { class: 'tertiary', name: 'Main road' }),
  line([B, [18.63, 42.41], C], { class: 'tertiary', name: 'Main road' }),
  line([B, [18.62, 42.415], D], { class: 'minor' }),
  line([A, D], { class: 'path' }),                 // footpath shortcut: must never be used
  line([C, [18.65, 42.405]], { class: 'track', surface: 'unpaved' }),
];
const poi = [point(D, { name: 'Rose', class: 'village' }), point(C, { name: 'Žanjice', class: 'beach' }), point([18.70, 42.44], { name: 'Rose Bar', class: 'bar' })];

describe('road network from vector tiles', () => {
  const bbox: [number, number, number, number] = [18.595, 42.40, 18.66, 42.425];
  const data = roundTrip({ transportation, poi }, bbox);
  const net = new RoadNetwork(data);

  test('spans several tiles and stitches roads across seams', () => {
    expect(data.tiles).toBeGreaterThan(1);
    const r = net.route(A, C)!;
    expect(r).not.toBeNull();
    expect(Math.abs(r.length - dist(A, C))).toBeLessThan(10);
  });
  test('routes along roads, never over a footpath', () => {
    const r = net.route(A, D)!;
    expect(r.length).toBeGreaterThan(dist(A, B) + dist(B, D) - 15); // A→B→D, not the A–D path
    expect(r.segments.every((s) => s.props.class !== 'path')).toBe(true);
    expect(pathLength(r.coords)).toBeCloseTo(r.length, 0);
  });
  test('tracks are routable but keep their class for flagging', () => {
    const r = net.route(B, [18.65, 42.405])!;
    expect(r.segments.some((s) => s.props.class === 'track')).toBe(true);
  });
  test('station names are matched diacritics-insensitively with layer preference', () => {
    const m = matchStations(data, {}, {});
    expect(m.zanjice.status).toBe('approximate');
    expect(dist(m.zanjice.lngLat!, C)).toBeLessThan(5);
    expect(dist(m.rose.lngLat!, D)).toBeLessThan(5);
    expect(m.azuro.status).toBe('unlocated');
    expect(matchStations(data, { azuro: [18.6, 42.4] }, {}).azuro.status).toBe('manual');
  });
});
