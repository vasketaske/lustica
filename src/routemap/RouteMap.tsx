import { useEffect, useMemo, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import type { Map as MLMap, StyleSpecification } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { useTranslation } from 'react-i18next';
import { Layers, MapPin, Download, FileText, Table2, ArrowLeft, Maximize2, AlertTriangle, Upload, RotateCcw } from 'lucide-react';
import { BASEMAPS, GLYPHS, BUILDINGS_ATTRIBUTION } from '../config';
import { loadDem, type Dem } from '../lib/dem';
import { fmtDist, fmtNum, fmtCoord, fmtPct, fmtDuration, type LngLat } from '../lib/geo';
import { dateTime } from '../i18n/format';
import { download } from '../lib/io';
import LanguageSwitcher from '../components/LanguageSwitcher';
import { loadBundled, loadNetwork, netFromGeoJSON, RoadNetwork, OFM_TILEJSON, NET_BBOX, type NetData } from './roadnet';
import { matchStations, buildRoutes, indicativeMinutes, ROUTES, LAYER_COLORS, STATIONS, type BuiltRoute, type LayerId, type StationPos, type RouteId } from './plan';

maplibregl.setWorkerUrl(maplibreWorkerUrl);

const LAYERS: LayerId[] = ['p1', 'p2', 'p3a', 'p3b', 'conn'];
const LS_MANUAL = 'lustica.routemap.manual.v1';
const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };
const readManual = (): Record<string, LngLat> => { try { return JSON.parse(localStorage.getItem(LS_MANUAL) || '{}'); } catch { return {}; } };

function style(): StyleSpecification {
  return {
    version: 8, glyphs: GLYPHS,
    sources: {
      sat: { type: 'raster', tiles: BASEMAPS.satellite.tiles, tileSize: 256, maxzoom: 19, attribution: BASEMAPS.satellite.attribution },
      osm: { type: 'raster', tiles: BASEMAPS.streets.tiles, tileSize: 256, maxzoom: 19, attribution: BASEMAPS.streets.attribution },
      ofm: { type: 'vector', url: OFM_TILEJSON, attribution: BUILDINGS_ATTRIBUTION },
      routes: { type: 'geojson', data: EMPTY },
    },
    layers: [
      { id: 'bg', type: 'background', paint: { 'background-color': '#0d1117' } },
      { id: 'sat', type: 'raster', source: 'sat' },
      { id: 'osm', type: 'raster', source: 'osm', layout: { visibility: 'none' } },
      { id: 'roads', type: 'line', source: 'ofm', 'source-layer': 'transportation', filter: ['!', ['in', ['get', 'class'], ['literal', ['path', 'ferry', 'rail', 'transit']]]],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': ['match', ['get', 'class'], ['primary', 'secondary', 'trunk'], '#ffd479', 'tertiary', '#fff2c4', ['track'], '#c9a46a', '#f5f5f5'], 'line-opacity': 0.75,
          'line-width': ['interpolate', ['linear'], ['zoom'], 11, ['match', ['get', 'class'], ['primary', 'secondary', 'trunk', 'tertiary'], 1.2, 0.5], 16, ['match', ['get', 'class'], ['primary', 'secondary', 'trunk', 'tertiary'], 4, ['track', 'service'], 1.5, 2.5]],
          'line-dasharray': ['match', ['get', 'class'], 'track', ['literal', [2, 1.5]], ['literal', [1, 0]]] } },
      { id: 'road-names', type: 'symbol', source: 'ofm', 'source-layer': 'transportation_name', minzoom: 14,
        layout: { 'symbol-placement': 'line', 'text-field': ['coalesce', ['get', 'name:latin'], ['get', 'name']], 'text-size': 11, 'text-font': ['Noto Sans Regular'] },
        paint: { 'text-color': '#ffffff', 'text-halo-color': '#000000', 'text-halo-width': 1.4 } },
      { id: 'poi-names', type: 'symbol', source: 'ofm', 'source-layer': 'poi', minzoom: 13,
        filter: ['in', ['get', 'class'], ['literal', ['beach', 'swimming', 'harbor', 'golf', 'attraction', 'viewpoint', 'restaurant', 'fire_station', 'lodging', 'bar', 'cafe', 'parking']]],
        layout: { 'text-field': ['coalesce', ['get', 'name:latin'], ['get', 'name']], 'text-size': 11, 'text-font': ['Noto Sans Regular'], 'text-offset': [0, 0.8], 'text-anchor': 'top', 'text-optional': true },
        paint: { 'text-color': '#bfe3ff', 'text-halo-color': '#000000', 'text-halo-width': 1.4 } },
      { id: 'water-names', type: 'symbol', source: 'ofm', 'source-layer': 'water_name',
        layout: { 'text-field': ['coalesce', ['get', 'name:latin'], ['get', 'name']], 'text-size': 12, 'text-font': ['Noto Sans Italic'] },
        paint: { 'text-color': '#9fd3ff', 'text-halo-color': '#00121f', 'text-halo-width': 1.2 } },
      { id: 'place-names', type: 'symbol', source: 'ofm', 'source-layer': 'place', filter: ['in', ['get', 'class'], ['literal', ['town', 'village', 'hamlet', 'suburb', 'neighbourhood', 'isolated_dwelling', 'locality']]],
        layout: { 'text-field': ['coalesce', ['get', 'name:latin'], ['get', 'name']], 'text-size': ['match', ['get', 'class'], ['town', 'village'], 14, 12], 'text-font': ['Noto Sans Bold'] },
        paint: { 'text-color': '#ffffff', 'text-halo-color': '#000000', 'text-halo-width': 1.6 } },
      { id: 'route-casing', type: 'line', source: 'routes', filter: ['!=', ['get', 'kind'], 'gap'], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#05080c', 'line-width': 9, 'line-opacity': 0.7 } },
      { id: 'route-line', type: 'line', source: 'routes', filter: ['all', ['!=', ['get', 'kind'], 'gap'], ['!', ['get', 'dashed']]], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': 5, 'line-offset': ['get', 'offset'] } },
      { id: 'route-dashed', type: 'line', source: 'routes', filter: ['all', ['!=', ['get', 'kind'], 'gap'], ['get', 'dashed']], layout: { 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': 5, 'line-dasharray': [2, 1.5], 'line-offset': ['get', 'offset'] } },
      { id: 'route-inspect', type: 'line', source: 'routes', filter: ['==', ['get', 'kind'], 'inspect'], layout: { 'line-cap': 'butt' }, paint: { 'line-color': '#ff9f1c', 'line-width': 13, 'line-opacity': 0.55, 'line-dasharray': [1, 1] } },
      { id: 'route-gap', type: 'line', source: 'routes', filter: ['==', ['get', 'kind'], 'gap'], paint: { 'line-color': '#ff3b4e', 'line-width': 3, 'line-dasharray': [0.6, 1.4] } },
      { id: 'route-arrows', type: 'symbol', source: 'routes', filter: ['!=', ['get', 'kind'], 'gap'],
        layout: { 'symbol-placement': 'line', 'symbol-spacing': 90, 'icon-image': 'arrow', 'icon-size': 0.55, 'icon-allow-overlap': true, 'icon-rotation-alignment': 'map' },
        paint: { 'icon-color': '#ffffff', 'icon-halo-color': ['get', 'color'], 'icon-halo-width': 2, 'icon-translate': [0, 0] } },
    ],
  };
}

/** SDF chevron used for direction arrows. */
function arrowImage() {
  const s = 32, c = document.createElement('canvas'); c.width = c.height = s;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff'; g.beginPath(); g.moveTo(6, 6); g.lineTo(26, 16); g.lineTo(6, 26); g.lineTo(11, 16); g.closePath(); g.fill();
  return g.getImageData(0, 0, s, s);
}

const escHtml = (s: string) => s.replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]!));

interface Occ { route: RouteId; layer: LayerId; num: number; role: 'start' | 'stop' | 'final' | 'turnaround' }

export default function RouteMap() {
  const { t, i18n } = useTranslation();
  const box = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<MLMap | null>(null);
  const [data, setData] = useState<NetData | null>(null);
  const [load, setLoad] = useState<{ state: 'loading' | 'ok' | 'error'; done: number; total: number; msg?: string }>({ state: 'loading', done: 0, total: 0 });
  const [dem, setDem] = useState<Dem | null>(null);
  const [manual, setManual] = useState<Record<string, LngLat>>(readManual);
  const [vis, setVis] = useState<Record<LayerId | 'stations' | 'roads' | 'flags', boolean>>({ p1: true, p2: true, p3a: true, p3b: true, conn: true, stations: true, roads: true, flags: true });
  const [base, setBase] = useState<'satellite' | 'standard'>('satellite');
  const [placing, setPlacing] = useState<string | null>(null);
  const [showCompare, setShowCompare] = useState(false);
  const [panel, setPanel] = useState(false); // phones: control sheet open
  const small = () => window.innerWidth <= 900;
  const fileRef = useRef<HTMLInputElement>(null);

  // ---------- data ----------
  const fetchNet = () => {
    setLoad({ state: 'loading', done: 0, total: 0 });
    loadBundled().catch(() => loadNetwork((done, total) => setLoad({ state: 'loading', done, total })))
      .then((d) => { if (!d.roads.length) throw new Error('0 roads'); setData(d); setLoad({ state: 'ok', done: d.tiles, total: d.tiles }); })
      .catch((e) => setLoad({ state: 'error', done: 0, total: 0, msg: (e as Error).message }));
  };
  useEffect(() => { fetchNet(); loadDem().then(setDem).catch(() => setDem(null)); }, []);
  useEffect(() => { try { localStorage.setItem(LS_MANUAL, JSON.stringify(manual)); } catch { /* ignore */ } }, [manual]);

  const graph = useMemo(() => (data ? new RoadNetwork(data) : null), [data]);
  const pos = useMemo<Record<string, StationPos>>(() => {
    if (data) return matchStations(data, manual);
    const out: Record<string, StationPos> = {};
    for (const s of STATIONS) out[s.id] = manual[s.id] ? { id: s.id, lngLat: manual[s.id], status: 'manual', candidates: 0 } : { id: s.id, lngLat: null, status: 'unlocated', candidates: 0 };
    return out;
  }, [data, manual]);
  const routes = useMemo<BuiltRoute[]>(() => (graph ? buildRoutes(graph, pos, dem) : []), [graph, pos, dem]);
  const byId = (id: RouteId) => routes.find((r) => r.def.id === id);

  // station occurrences in visible routes
  const occ = useMemo(() => {
    const m = new Map<string, Occ[]>();
    for (const def of ROUTES) {
      if (!vis[def.layer]) continue;
      const ids = byId(def.id)?.stationIds ?? def.stations.filter((x) => !x.startsWith('@'));
      ids.forEach((sid, i) => {
        const role: Occ['role'] = i === 0 ? 'start' : i === ids.length - 1 ? (def.turnaround === sid ? 'turnaround' : 'final') : 'stop';
        if (def.id === 'conn' && i === ids.length - 1) return; // connection ends on an existing Option A station
        (m.get(sid) ?? m.set(sid, []).get(sid)!).push({ route: def.id, layer: def.layer, num: i + 1, role });
      });
    }
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routes, vis]);

  // ---------- map ----------
  useEffect(() => {
    const m = new maplibregl.Map({ container: box.current!, style: style(), bounds: [[NET_BBOX[0], NET_BBOX[1]], [NET_BBOX[2], NET_BBOX[3]]], maxPitch: 75, attributionControl: { compact: true } } as never);
    m.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
    m.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-right');
    m.once('style.load', () => { m.addImage('arrow', arrowImage(), { sdf: true }); setMap(m); (window as never as { __routeMap: MLMap }).__routeMap = m; });
    m.on('error', (e) => console.warn('[routemap]', (e as unknown as { error?: { message?: string } }).error?.message));
    return () => m.remove();
  }, []);

  useEffect(() => {
    if (!map) return;
    map.setLayoutProperty('sat', 'visibility', base === 'satellite' ? 'visible' : 'none');
    map.setLayoutProperty('osm', 'visibility', base === 'standard' ? 'visible' : 'none');
    map.setLayoutProperty('roads', 'visibility', vis.roads ? 'visible' : 'none');
    map.setLayoutProperty('route-inspect', 'visibility', vis.flags ? 'visible' : 'none');
    map.setLayoutProperty('route-gap', 'visibility', vis.flags ? 'visible' : 'none');
  }, [map, base, vis]);

  // route geometry → map
  useEffect(() => {
    if (!map) return;
    const offsets: Record<string, number> = { p2: 0, p3b: 3, conn: -3, p3a1: 0, p3a2: 0, p1: 0 };
    const feats: GeoJSON.Feature[] = [];
    for (const r of routes) {
      if (!vis[r.def.layer]) continue;
      r.segs.forEach((s, i) => feats.push({ type: 'Feature', id: feats.length, properties: { route: r.def.id, layer: r.def.layer, kind: s.kind, reason: s.reason, color: r.def.color, dashed: !!r.def.dashed, offset: offsets[r.def.id] ?? 0, seg: i, cls: s.roadClass ?? '', road: s.roadName ?? '' }, geometry: { type: 'LineString', coordinates: s.coords } }));
    }
    (map.getSource('routes') as maplibregl.GeoJSONSource).setData({ type: 'FeatureCollection', features: feats });
  }, [map, routes, vis]);

  // station markers
  const markers = useRef<maplibregl.Marker[]>([]);
  useEffect(() => {
    if (!map) return;
    markers.current.forEach((m) => m.remove());
    markers.current = [];
    if (!vis.stations) return;
    const show = new Set<string>([...occ.keys(), ...(vis.p1 ? ['golf'] : [])]);
    for (const sid of show) {
      const p = pos[sid];
      if (!p?.lngLat) continue;
      const list = occ.get(sid) ?? [];
      const role = list.find((o) => o.role === 'turnaround')?.role ?? list.find((o) => o.role === 'start')?.role ?? list.find((o) => o.role === 'final')?.role ?? (list.length ? 'stop' : 'context');
      const primary = list[0];
      const el = document.createElement('div');
      el.className = `rm-st rm-${role}${p.status !== 'manual' ? ' rm-approx' : ''}`;
      el.style.setProperty('--c', primary ? LAYER_COLORS[primary.layer] : '#8592a3');
      el.innerHTML = role === 'turnaround' ? '<span>↶</span>' : role === 'context' ? '<span>⛳</span>' : `<span>${primary?.num ?? ''}</span>`;
      el.title = t(`rm.station.${sid}`);
      el.dataset.station = sid;
      el.addEventListener('click', (ev) => { ev.stopPropagation(); openStation(sid); });
      const mk = new maplibregl.Marker({ element: el, draggable: true }).setLngLat(p.lngLat).addTo(map);
      mk.on('dragend', () => { const ll = mk.getLngLat(); setManual((m) => ({ ...m, [sid]: [ll.lng, ll.lat] })); });
      markers.current.push(mk);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, pos, occ, vis.stations, vis.p1, i18n.language]);

  // popups and placing
  const popup = useRef<maplibregl.Popup | null>(null);
  const openStation = (sid: string) => {
    if (!map) return;
    const p = pos[sid], list = occ.get(sid) ?? [];
    const rows = [
      [t('rm.popup.number'), list.map((o) => `${t(`rm.routeShort.${o.route}`)} #${o.num}`).join(', ') || '—'],
      [t('rm.popup.phases'), list.map((o) => t(`rm.role.${o.role}`) + ' · ' + t(`rm.routeShort.${o.route}`)).join('<br>') || '—'],
      [t('rm.popup.coords'), p.lngLat ? fmtCoord(p.lngLat) : '—'],
      [t('rm.popup.status'), `<b class="rm-tag rm-tag-${p.status}">${t(`rm.status.${p.status}`)}</b><br><span class="rm-muted">${t(`rm.statusLong.${p.status}`)}</span>`],
      ...(p.matchedName ? [[t('rm.popup.osmMatch'), `${escHtml(p.matchedName)} <span class="rm-muted">(${p.matchedLayer}${p.candidates > 1 ? ` · ${t('rm.popup.candidates', { n: p.candidates })}` : ''})</span>`]] : []),
      [t('rm.popup.description'), t(`rm.desc.${sid}`)],
    ];
    popup.current?.remove();
    popup.current = new maplibregl.Popup({ maxWidth: '340px', className: 'rm-popup' }).setLngLat(p.lngLat!).setHTML(`<div class="rm-pop"><h4>${t(`rm.station.${sid}`)}</h4><table>${rows.map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join('')}</table><p class="rm-muted">${t('rm.popup.moveHint')}</p></div>`).addTo(map);
  };
  const routeHtml = (r: BuiltRoute) => {
    const insp = r.segs.filter((s) => s.kind === 'inspect').reduce((a, s) => a + s.length, 0);
    const gaps = r.segs.filter((s) => s.kind === 'gap');
    const mins = indicativeMinutes(r);
    const out = r.def.returnMode === 'outAndBack';
    const rows: [string, string][] = [
      [t('rm.rp.distance'), fmtDist(r.length)],
      [t('rm.rp.return'), out ? `${fmtDist(r.length)} · ${t('rm.rp.roundTrip')} ${fmtDist(2 * r.length)}` : t('rm.rp.returnTbd')],
      [t('rm.rp.stations'), String(r.stationIds.length)],
      [t('rm.rp.start'), t(`rm.station.${r.stationIds[0]}`)],
      [t('rm.rp.end'), t(`rm.station.${r.stationIds[r.stationIds.length - 1]}`)],
      [t('rm.rp.onRoads'), fmtDist(r.roadLength)],
      [t('rm.rp.inspect'), insp ? fmtDist(insp) : t('rm.rp.none')],
      [t('rm.rp.gaps'), gaps.length ? `${gaps.length} (${fmtDist(gaps.reduce((a, s) => a + s.length, 0))})` : t('rm.rp.none')],
      ...(r.elev ? [[t('rm.rp.elev'), `↑ ${fmtNum(r.elev.gain)} m / ↓ ${fmtNum(r.elev.loss)} m`], [t('rm.rp.maxGrade'), `${fmtPct(r.elev.maxUp, 0)} / ${fmtPct(r.elev.maxDown, 0)}`], [t('rm.rp.steep'), r.steep.length ? r.steep.map((s) => `${fmtDist(s.d0)}: ${fmtPct(s.pct, 0)}`).join(', ') : t('rm.rp.none')]] as [string, string][] : []),
      [t('rm.rp.time'), mins != null ? `${fmtDuration(mins / 60)} <span class="rm-muted">(${t('rm.rp.timeNote')})</span>` : t('rm.rp.timeNA')],
    ];
    const warn = r.missingStations.length ? `<p class="rm-warn">${t('rm.rp.incomplete', { n: r.missingStations.length })}: ${r.missingStations.map((s) => t(`rm.station.${s}`)).join(', ')}</p>` : '';
    return `<div class="rm-pop"><h4 style="color:${r.def.color}">${t(`rm.route.${r.def.id}`)}</h4>${warn}<table>${rows.map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join('')}</table></div>`;
  };
  useEffect(() => {
    if (!map) return;
    const onRoute = (e: maplibregl.MapLayerMouseEvent) => {
      if (placing) return;
      const f = e.features?.[0]; if (!f) return;
      const r = routes.find((x) => x.def.id === f.properties.route); if (!r) return;
      const seg = r.segs[Number(f.properties.seg)];
      const segLine = seg ? `<p class="rm-seg rm-seg-${seg.kind}">${t(`rm.seg.${seg.reason}`)}${seg.roadName ? ` · ${escHtml(seg.roadName)}` : ''}${seg.roadClass ? ` <span class="rm-muted">(${seg.roadClass})</span>` : ''}</p>` : '';
      popup.current?.remove();
      popup.current = new maplibregl.Popup({ maxWidth: '360px', className: 'rm-popup' }).setLngLat(e.lngLat).setHTML(routeHtml(r).replace('</h4>', `</h4>${segLine}`)).addTo(map);
    };
    const onClick = (e: maplibregl.MapMouseEvent) => {
      if (!placing) return;
      setManual((m) => ({ ...m, [placing]: [e.lngLat.lng, e.lngLat.lat] }));
      setPlacing(null);
    };
    const layers = ['route-line', 'route-dashed', 'route-gap', 'route-inspect'];
    layers.forEach((l) => { map.on('click', l, onRoute); map.on('mouseenter', l, () => { map.getCanvas().style.cursor = 'pointer'; }); map.on('mouseleave', l, () => { map.getCanvas().style.cursor = placing ? 'crosshair' : ''; }); });
    map.on('click', onClick);
    map.getCanvas().style.cursor = placing ? 'crosshair' : '';
    return () => { layers.forEach((l) => map.off('click', l, onRoute)); map.off('click', onClick); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, routes, placing, i18n.language]);

  const fit = (layer?: LayerId) => {
    if (!map) return;
    if (small()) setPanel(false);
    const pts: LngLat[] = [];
    for (const r of routes) if (!layer || r.def.layer === layer) { pts.push(...r.coords); r.stationIds.forEach((s) => pos[s]?.lngLat && pts.push(pos[s].lngLat!)); }
    if (!pts.length) { map.fitBounds([[NET_BBOX[0], NET_BBOX[1]], [NET_BBOX[2], NET_BBOX[3]]], { padding: 40, duration: 800 }); return; }
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    map.fitBounds([[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]], { padding: small() ? { top: 50, bottom: 80, left: 40, right: 50 } : { top: 60, bottom: 60, left: 400, right: 60 }, duration: 900, maxZoom: 16 });
  };

  const fitted = useRef(false);
  useEffect(() => { if (map && routes.length && !fitted.current) { fitted.current = true; fit(); } });

  // ---------- exports ----------
  const exportGeoJSON = () => {
    const feats: GeoJSON.Feature[] = [];
    for (const r of routes) {
      feats.push({ type: 'Feature', properties: { type: 'route', route_id: r.def.id, name: t(`rm.route.${r.def.id}`), color: r.def.color, length_m: Math.round(r.length), road_length_m: Math.round(r.roadLength), stations: r.stationIds.map((s) => t(`rm.station.${s}`)), complete: r.complete, return_mode: r.def.returnMode, road_source: 'OpenStreetMap (OpenFreeMap tiles)', ...(r.elev ? { ascent_m: Math.round(r.elev.gain), descent_m: Math.round(r.elev.loss), max_up_pct: +r.elev.maxUp.toFixed(1), max_down_pct: +r.elev.maxDown.toFixed(1) } : {}) }, geometry: { type: 'LineString', coordinates: r.coords } });
      r.segs.forEach((s) => feats.push({ type: 'Feature', properties: { type: 'segment', route_id: r.def.id, status: s.kind === 'road' ? 'existing_osm_road' : s.kind === 'inspect' ? 'requires_field_inspection' : 'unverified_connection', reason: t(`rm.seg.${s.reason}`), road_class: s.roadClass ?? null, road_name: s.roadName ?? null, length_m: Math.round(s.length) }, geometry: { type: 'LineString', coordinates: s.coords } }));
    }
    for (const s of STATIONS) {
      const p = pos[s.id]; if (!p.lngLat) continue;
      const list: Occ[] = [];
      for (const def of ROUTES) { const ids = byId(def.id)?.stationIds ?? []; const i = ids.indexOf(s.id); if (i >= 0) list.push({ route: def.id, layer: def.layer, num: i + 1, role: i === 0 ? 'start' : i === ids.length - 1 ? (def.turnaround === s.id ? 'turnaround' : 'final') : 'stop' }); }
      feats.push({ type: 'Feature', properties: { type: 'station', station_id: s.id, name: t(`rm.station.${s.id}`), location_status: p.status, osm_match: p.matchedName ?? null, routes: list.map((o) => ({ route: o.route, number: o.num, role: o.role })), description: t(`rm.desc.${s.id}`) }, geometry: { type: 'Point', coordinates: p.lngLat } });
    }
    download('lustica_road_train_routes.geojson', JSON.stringify({ type: 'FeatureCollection', features: feats }, null, 2), 'application/geo+json');
  };
  const exportGPX = () => {
    const esc = (s: string) => s.replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]!));
    const wpts = STATIONS.filter((s) => pos[s.id].lngLat).map((s) => { const p = pos[s.id]; return `  <wpt lat="${p.lngLat![1].toFixed(7)}" lon="${p.lngLat![0].toFixed(7)}"><name>${esc(t(`rm.station.${s.id}`))}</name><desc>${esc(`${t(`rm.status.${p.status}`)} · ${t(`rm.desc.${s.id}`)}`)}</desc></wpt>`; }).join('\n');
    const trks = routes.filter((r) => r.coords.length > 1).map((r) => `  <trk><name>${esc(t(`rm.route.${r.def.id}`))}</name><trkseg>\n${r.coords.map((c) => `    <trkpt lat="${c[1].toFixed(7)}" lon="${c[0].toFixed(7)}">${dem ? `<ele>${(dem.elevation(c[0], c[1]) ?? 0).toFixed(1)}</ele>` : ''}</trkpt>`).join('\n')}\n  </trkseg></trk>`).join('\n');
    download('lustica_road_train_routes.gpx', `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Lustica Terrain GIS" xmlns="http://www.topografix.com/GPX/1/1">\n${wpts}\n${trks}\n</gpx>\n`, 'application/gpx+xml');
  };
  const exportReport = () => {
    const rows = routes.map((r) => { const mins = indicativeMinutes(r); const insp = r.segs.filter((s) => s.kind === 'inspect').reduce((a, s) => a + s.length, 0); const gaps = r.segs.filter((s) => s.kind === 'gap').length;
      return `<tr><td><span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${r.def.color}"></span> ${t(`rm.route.${r.def.id}`)}</td><td>${r.stationIds.map((s) => t(`rm.station.${s}`)).join(' → ')}</td><td class="r">${fmtDist(r.length)}</td><td class="r">${r.def.returnMode === 'outAndBack' ? fmtDist(2 * r.length) : '—'}</td><td class="r">${r.elev ? `↑${fmtNum(r.elev.gain)} / ↓${fmtNum(r.elev.loss)} m` : '—'}</td><td class="r">${r.elev ? `${fmtPct(r.elev.maxUp, 0)} / ${fmtPct(r.elev.maxDown, 0)}` : '—'}</td><td class="r">${insp ? fmtDist(insp) : '—'}</td><td class="r">${gaps || '—'}</td><td class="r">${mins != null ? fmtDuration(mins / 60) : '—'}</td><td>${r.complete ? t('rm.compare.yes') : t('rm.compare.no')}</td></tr>`; }).join('');
    const st = STATIONS.map((s) => { const p = pos[s.id]; return `<tr><td>${t(`rm.station.${s.id}`)}</td><td>${p.lngLat ? fmtCoord(p.lngLat) : '—'}</td><td>${t(`rm.status.${p.status}`)}</td><td>${escHtml(p.matchedName ?? '—')}</td><td>${t(`rm.desc.${s.id}`)}</td></tr>`; }).join('');
    const head = `<tr><th>${t('rm.compare.route')}</th><th>${t('rm.rp.stations')}</th><th class="r">${t('rm.rp.distance')}</th><th class="r">${t('rm.rp.roundTrip')}</th><th class="r">${t('rm.rp.elev')}</th><th class="r">${t('rm.rp.maxGrade')}</th><th class="r">${t('rm.rp.inspect')}</th><th class="r">${t('rm.rp.gaps')}</th><th class="r">${t('rm.rp.time')}</th><th>${t('rm.compare.complete')}</th></tr>`;
    const html = `<!doctype html><html lang="${i18n.language === 'sr' ? 'sr-Latn' : 'en'}"><head><meta charset="utf-8"><title>${t('rm.report.title')}</title><style>body{font:13px/1.5 system-ui,sans-serif;color:#1b2430;max-width:1100px;margin:32px auto;padding:0 24px}table{width:100%;border-collapse:collapse;margin:12px 0 24px}td,th{border-bottom:1px solid #e3e7ec;padding:6px 8px;text-align:left;vertical-align:top}th{color:#5b6778;font-weight:600;font-size:12px}.r{text-align:right}.note{background:#fff6e6;border:1px solid #f0d29a;border-radius:8px;padding:10px 12px}</style></head><body><h1>${t('rm.report.title')}</h1><p>${t('rm.report.generated', { date: dateTime(Date.now()) })}</p><p class="note">${t('rm.report.intro')}</p><table>${head}${rows}</table><p>${t('rm.rp.time')}: ${t('rm.rp.timeNote')}.</p><h2>${t('rm.report.stationsTitle')}</h2><table><tr><th>${t('rm.stationsPanel')}</th><th>${t('rm.popup.coords')}</th><th>${t('rm.popup.status')}</th><th>${t('rm.popup.osmMatch')}</th><th>${t('rm.popup.description')}</th></tr>${st}</table><p>${t('rm.data.source')}. ${t('rm.disclaimer')}</p></body></html>`;
    download(`lustica_road_train_comparison_${i18n.language}.html`, html, 'text/html;charset=utf-8');
  };

  const loadFile = async (f?: File) => {
    if (!f) return;
    try { const gj = JSON.parse(await f.text()); setData(netFromGeoJSON(gj, f.name)); setLoad({ state: 'ok', done: 0, total: 0 }); }
    catch (e) { setLoad({ state: 'error', done: 0, total: 0, msg: (e as Error).message }); }
  };

  const toggle = (k: keyof typeof vis) => setVis((v) => ({ ...v, [k]: !v[k] }));
  const routeOfLayer = (l: LayerId) => routes.filter((r) => r.def.layer === l);

  return (
    <div className="relative h-full w-full">
      <div className="absolute inset-0"><div ref={box} className="h-full w-full" /></div>
      <button className="rm-open" onClick={() => setPanel(!panel)} aria-expanded={panel}>{panel ? t('mobile.showMap') : t('mobile.routes')}</button>
      <aside className={`rm-panel ${panel ? 'open' : ''}`}>
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <h1 className="text-[15px] font-semibold leading-tight">{t('rm.title')}</h1>
            <p className="text-[11px] text-[var(--muted)]">{t('rm.subtitle')}</p>
          </div>
          <LanguageSwitcher />
        </div>
        <a href="./index.html" className="mt-1 inline-flex items-center gap-1 text-[11px] text-[var(--accent)]"><ArrowLeft size={11} /> {t('rm.backToApp')}</a>

        <div className={`rm-status mt-2 ${load.state === 'error' ? 'rm-status-err' : ''}`} data-load={load.state}>
          {load.state === 'loading' && t('rm.data.loading', { done: load.done, total: load.total || '…' })}
          {load.state === 'ok' && data && (data.date ? t('rm.data.bundled', { roads: fmtNum(data.roads.length), date: new Intl.DateTimeFormat(i18n.language === 'sr' ? 'sr-Latn-RS' : 'en-GB').format(new Date(data.date)) }) : data.tiles ? t('rm.data.loaded', { roads: fmtNum(data.roads.length), places: fmtNum(data.places.length), tiles: data.tiles }) : t('rm.data.loadedFile', { roads: fmtNum(data.roads.length), places: fmtNum(data.places.length), file: data.source }))}
          {load.state === 'error' && (<><AlertTriangle size={12} className="mr-1 inline" />{t('rm.data.failed', { msg: load.msg })}
            <div className="mt-1.5 flex gap-1.5"><button className="rm-btn" onClick={fetchNet}><RotateCcw size={11} /> {t('rm.data.retry')}</button><button className="rm-btn" onClick={() => fileRef.current?.click()}><Upload size={11} /> {t('rm.data.loadFile')}</button></div></>)}
          <input ref={fileRef} type="file" accept=".geojson,.json" className="hidden" onChange={(e) => loadFile(e.target.files?.[0])} />
        </div>

        <h2 className="rm-h"><Layers size={12} /> {t('rm.layers')}</h2>
        {LAYERS.map((l) => (
          <label key={l} className="rm-row">
            <input type="checkbox" checked={vis[l]} onChange={() => toggle(l)} />
            <span className={`rm-swatch ${l === 'conn' ? 'rm-swatch-dash' : ''}`} style={{ ['--c' as string]: LAYER_COLORS[l] }} />
            <span className="flex-1">{t(`rm.route.${l}`)}</span>
            <span className="num text-[10.5px] text-[var(--muted)]">{routeOfLayer(l).map((r) => (r.coords.length > 1 ? fmtDist(r.length) : '—')).join(' / ')}</span>
          </label>
        ))}
        <label className="rm-row"><input type="checkbox" checked={vis.stations} onChange={() => toggle('stations')} /><MapPin size={12} /><span>{t('rm.stationsLayer')}</span></label>
        <label className="rm-row"><input type="checkbox" checked={vis.roads} onChange={() => toggle('roads')} /><span className="rm-swatch" style={{ ['--c' as string]: '#f5f5f5' }} /><span>{t('rm.roadsLayer')}</span></label>
        <label className="rm-row"><input type="checkbox" checked={vis.flags} onChange={() => toggle('flags')} /><span className="rm-swatch rm-swatch-dash" style={{ ['--c' as string]: '#ff9f1c' }} /><span>{t('rm.flagsLayer')}</span></label>
        <div className="mt-1.5 flex gap-1">
          {(['satellite', 'standard'] as const).map((b) => <button key={b} className={`rm-btn flex-1 ${base === b ? 'rm-btn-on' : ''}`} onClick={() => setBase(b)}>{t(`rm.${b}`)}</button>)}
        </div>

        <h2 className="rm-h"><Maximize2 size={12} /> {t('rm.view')}</h2>
        <div className="grid grid-cols-3 gap-1">
          <button className="rm-btn col-span-3" onClick={() => fit()}>{t('rm.overview')}</button>
          {LAYERS.map((l) => <button key={l} className="rm-btn" onClick={() => fit(l)} style={{ borderColor: LAYER_COLORS[l] }}>{t(`rm.routeShort.${l}`)}</button>)}
        </div>

        <h2 className="rm-h"><MapPin size={12} /> {t('rm.stationsPanel')}</h2>
        <div className="rm-stations">
          {STATIONS.map((s) => { const p = pos[s.id]; return (
            <div key={s.id} className="rm-strow" data-station-row={s.id}>
              <button className="min-w-0 flex-1 truncate text-left hover:text-[var(--accent)]" disabled={!p.lngLat} onClick={() => { if (p.lngLat) { if (small()) setPanel(false); map?.flyTo({ center: p.lngLat, zoom: 16 }); openStation(s.id); } }}>{t(`rm.station.${s.id}`)}</button>
              <span className={`rm-tag rm-tag-${p.status}`} title={t(`rm.statusLong.${p.status}`)}>{t(`rm.status.${p.status}`)}</span>
              <button className={`rm-mini ${placing === s.id ? 'rm-btn-on' : ''}`} title={t('rm.place.hint', { name: t(`rm.station.${s.id}`) })} onClick={() => { setPlacing(placing === s.id ? null : s.id); if (small()) setPanel(false); }}>{t('rm.place.button')}</button>
              {manual[s.id] && <button className="rm-mini" title={t('rm.place.reset')} onClick={() => setManual((m) => { const n = { ...m }; delete n[s.id]; return n; })}>↺</button>}
            </div>); })}
        </div>
        {placing && <p className="rm-hint">{t('rm.place.hint', { name: t(`rm.station.${placing}`) })}</p>}

        <h2 className="rm-h"><Download size={12} /> {t('rm.export.title')}</h2>
        <div className="grid grid-cols-1 gap-1">
          <button className="rm-btn" onClick={exportGeoJSON} disabled={!routes.length}>{t('rm.export.geojson')}</button>
          <button className="rm-btn" onClick={exportGPX} disabled={!routes.length}>{t('rm.export.gpx')}</button>
          <button className="rm-btn" onClick={exportReport} disabled={!routes.length}><FileText size={11} /> {t('rm.export.report')}</button>
          <button className={`rm-btn ${showCompare ? 'rm-btn-on' : ''}`} onClick={() => { setShowCompare(!showCompare); if (small()) setPanel(false); }}><Table2 size={11} /> {t('rm.compare.title')}</button>
        </div>

        <h2 className="rm-h">{t('rm.legend.title')}</h2>
        <div className="rm-legend">
          <div><span className="rm-lg-line" style={{ ['--c' as string]: '#2f80ed' }} />{t('rm.legend.proposed')}</div>
          <div><span className="rm-lg-line rm-lg-insp" />{t('rm.legend.inspect')}</div>
          <div><span className="rm-lg-line rm-lg-gap" />{t('rm.legend.gap')}</div>
          <div><span className="rm-st rm-start rm-lg-st"><span>1</span></span>{t('rm.legend.start')}</div>
          <div><span className="rm-st rm-stop rm-lg-st" style={{ ['--c' as string]: '#2f80ed' }}><span>3</span></span>{t('rm.legend.stop')}</div>
          <div><span className="rm-st rm-final rm-lg-st"><span>4</span></span>{t('rm.legend.final')}</div>
          <div><span className="rm-st rm-turnaround rm-lg-st"><span>↶</span></span>{t('rm.legend.turnaround')}</div>
          <div><span className="rm-lg-arrow">➤</span>{t('rm.legend.arrows')}</div>
        </div>
        <p className="mt-2 text-[10.5px] leading-relaxed text-[var(--faint)]">{t('rm.data.source')}. {t('rm.disclaimer')}</p>
      </aside>

      {placing && <div className="rm-toast">{t('rm.place.hint', { name: t(`rm.station.${placing}`) })}</div>}
      {showCompare && (
        <div className="rm-compare" data-testid="rm-compare">
          <table className="num">
            <thead><tr><th>{t('rm.compare.route')}</th><th>{t('rm.rp.stations')}</th><th>{t('rm.rp.distance')}</th><th>{t('rm.rp.roundTrip')}</th><th>{t('rm.rp.elev')}</th><th>{t('rm.rp.maxGrade')}</th><th>{t('rm.rp.inspect')}</th><th>{t('rm.rp.gaps')}</th><th>{t('rm.rp.time')}</th></tr></thead>
            <tbody>
              {routes.map((r) => { const insp = r.segs.filter((s) => s.kind === 'inspect').reduce((a, s) => a + s.length, 0); const mins = indicativeMinutes(r); return (
                <tr key={r.def.id} onClick={() => fit(r.def.layer)}>
                  <td><span className="rm-dot" style={{ background: r.def.color }} />{t(`rm.routeShort.${r.def.id}`)}</td>
                  <td>{r.stationIds.length}{r.missingStations.length ? ` (−${r.missingStations.length})` : ''}</td>
                  <td>{r.coords.length > 1 ? fmtDist(r.length) : '—'}</td>
                  <td>{r.def.returnMode === 'outAndBack' && r.coords.length > 1 ? fmtDist(2 * r.length) : '—'}</td>
                  <td>{r.elev ? `↑${fmtNum(r.elev.gain)} ↓${fmtNum(r.elev.loss)} m` : '—'}</td>
                  <td>{r.elev ? `${fmtPct(r.elev.maxUp, 0)} / ${fmtPct(r.elev.maxDown, 0)}` : '—'}</td>
                  <td>{insp ? fmtDist(insp) : '—'}</td>
                  <td>{r.segs.filter((s) => s.kind === 'gap').length || '—'}</td>
                  <td>{mins != null ? fmtDuration(mins / 60) : '—'}</td>
                </tr>); })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
