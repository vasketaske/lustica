import { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import type { Map as MLMap, StyleSpecification, ExpressionSpecification } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import mlcontour from 'maplibre-contour';
import { useStore, activeRoute } from '../store';
import {
  BASEMAPS, BUILDINGS_ATTRIBUTION, BUILDINGS_TILEJSON, COPERNICUS_ATTRIBUTION, GLYPHS, LABELS_ATTRIBUTION, LABELS_TILES,
  LUSTICA_VIEW, TERRAIN_BOUNDS, TERRAIN_MAXZOOM, TERRAIN_TILES, type BasemapId,
} from '../config';
import { useActiveAnalysis, gradColor, useTrainResults } from '../lib/hooks';
import { PHASES } from '../lib/roadtrain';
import { stopName } from '../lib/report';
import { sampleAt, nearestSample, type RouteAnalysis } from '../lib/analysis';
import { bearing, dist, fmtDist, fmtNum, compass, offset, type LngLat } from '../lib/geo';
import { useTranslation } from 'react-i18next';
import i18n from '../i18n';
import { slopeImage } from '../lib/slopeRaster';
import { mapApi } from '../lib/mapApi';

const terrainUrl = () => new URL(TERRAIN_TILES, window.location.href.replace(/[^/]*$/, '')).href.replace(/%7B/g, '{').replace(/%7D/g, '}');
maplibregl.setWorkerUrl(maplibreWorkerUrl);

const BASE_SPEED = 60; // metres of route per second at 1× playback
const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };

function buildStyle(contourUrl: string): StyleSpecification {
  const bm = (id: Exclude<BasemapId, 'terrain'>) => ({ type: 'raster' as const, tiles: BASEMAPS[id].tiles, tileSize: 256, maxzoom: BASEMAPS[id].maxzoom, attribution: BASEMAPS[id].attribution });
  const dem = { type: 'raster-dem' as const, tiles: [terrainUrl()], tileSize: 256, encoding: 'terrarium' as const, minzoom: 8, maxzoom: TERRAIN_MAXZOOM, bounds: TERRAIN_BOUNDS, attribution: COPERNICUS_ATTRIBUTION };
  return {
    version: 8,
    glyphs: GLYPHS,
    sky: { 'sky-color': '#0d1a2b', 'horizon-color': '#3b5a7a', 'fog-color': '#1a2636', 'sky-horizon-blend': 0.6, 'horizon-fog-blend': 0.6, 'fog-ground-blend': 0.85, 'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 1, 12, 0.6, 16, 0.2] },
    sources: {
      'bm-satellite': bm('satellite'), 'bm-streets': bm('streets'), 'bm-topo': bm('topo'),
      labels: { type: 'raster', tiles: LABELS_TILES, tileSize: 256, maxzoom: 19, attribution: LABELS_ATTRIBUTION },
      'dem-terrain': dem, 'dem-hillshade': { ...dem },
      contours: { type: 'vector', tiles: [contourUrl], minzoom: 9, maxzoom: 15 },
      coverage: { type: 'geojson', data: EMPTY },
      routes: { type: 'geojson', data: EMPTY },
      'route-ends': { type: 'geojson', data: EMPTY },
      'route-active': { type: 'geojson', data: EMPTY, lineMetrics: true },
      'route-progress': { type: 'geojson', data: EMPTY },
      highlight: { type: 'geojson', data: EMPTY },
      rubber: { type: 'geojson', data: EMPTY },
      'train-issues': { type: 'geojson', data: EMPTY },
    },
    layers: [
      { id: 'bg', type: 'background', paint: { 'background-color': '#0b1016' } },
      { id: 'bm-satellite', type: 'raster', source: 'bm-satellite', layout: { visibility: 'none' } },
      { id: 'bm-streets', type: 'raster', source: 'bm-streets', layout: { visibility: 'none' }, paint: { 'raster-saturation': -0.15 } },
      { id: 'bm-topo', type: 'raster', source: 'bm-topo', layout: { visibility: 'none' } },
      { id: 'hillshade', type: 'hillshade', source: 'dem-hillshade', paint: { 'hillshade-exaggeration': 0.45, 'hillshade-shadow-color': '#000000', 'hillshade-highlight-color': '#ffffff', 'hillshade-accent-color': '#2b3644' } },
      { id: 'labels', type: 'raster', source: 'labels', layout: { visibility: 'none' } },
      { id: 'contour-lines', type: 'line', source: 'contours', 'source-layer': 'contours', layout: { visibility: 'none' },
        paint: { 'line-color': '#f2e8c9', 'line-opacity': ['match', ['get', 'level'], 1, 0.75, 0.35], 'line-width': ['match', ['get', 'level'], 1, 1.1, 0.5] } },
      { id: 'contour-labels', type: 'symbol', source: 'contours', 'source-layer': 'contours', filter: ['>', ['get', 'level'], 0],
        layout: { visibility: 'none', 'symbol-placement': 'line', 'text-size': 10, 'text-field': ['concat', ['number-format', ['get', 'ele'], {}], ' m'], 'text-font': ['Noto Sans Regular'] },
        paint: { 'text-color': '#f2e8c9', 'text-halo-color': '#0b1016', 'text-halo-width': 1.2 } },
      { id: 'coverage-line', type: 'line', source: 'coverage', paint: { 'line-color': '#7ee0ff', 'line-width': 1.2, 'line-dasharray': [3, 3], 'line-opacity': 0.7 } },
      { id: 'routes-casing', type: 'line', source: 'routes', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#05080c', 'line-width': 7, 'line-opacity': 0.55 } },
      { id: 'routes-line', type: 'line', source: 'routes', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': 3.5, 'line-opacity': 0.75 } },
      { id: 'route-active-casing', type: 'line', source: 'route-active', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#05080c', 'line-width': 9 } },
      { id: 'route-active', type: 'line', source: 'route-active', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-width': 5, 'line-gradient': ['interpolate', ['linear'], ['line-progress'], 0, '#3fb6ff', 1, '#3fb6ff'] } },
      { id: 'highlight', type: 'line', source: 'highlight', layout: { 'line-cap': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': 11, 'line-opacity': 0.45, 'line-blur': 2 } },
      { id: 'route-progress', type: 'line', source: 'route-progress', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': 3, 'line-opacity': 0.95 } },
      { id: 'train-issues', type: 'line', source: 'train-issues', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['match', ['get', 'kind'], 'hairpin', '#ffb547', 'offRoute', '#ffb547', '#ff3b4e'], 'line-width': 9, 'line-opacity': 0.75 } },
      { id: 'route-ends', type: 'circle', source: 'route-ends', paint: { 'circle-radius': 5, 'circle-color': ['get', 'color'], 'circle-stroke-color': '#05080c', 'circle-stroke-width': 2 } },
      { id: 'rubber', type: 'line', source: 'rubber', paint: { 'line-color': '#ffffff', 'line-width': 2, 'line-dasharray': [2, 2], 'line-opacity': 0.85 } },
    ],
  };
}

/** Registry of on-map markers so their terrain altitude can be refreshed when DEM tiles load. */
const liveMarkers = new Set<maplibregl.Marker>();
let draggingMarker: maplibregl.Marker | null = null;
function track(mk: maplibregl.Marker): maplibregl.Marker {
  liveMarkers.add(mk);
  const remove = mk.remove.bind(mk);
  const addTo = mk.addTo.bind(mk);
  mk.remove = () => { liveMarkers.delete(mk); return remove(); };
  // addTo() calls remove() internally, so register again afterwards
  mk.addTo = (m: MLMap) => { const r = addTo(m); liveMarkers.add(mk); return r; };
  return mk;
}

function el(cls: string, html = '') { const d = document.createElement('div'); d.className = cls; d.innerHTML = html; return d; }

export default function MapView() {
  const { t, i18n: i18nInst } = useTranslation();
  const container = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<MLMap | null>(null);
  const tip = useRef<HTMLDivElement>(null);
  const { route, a } = useActiveAnalysis();
  const aRef = useRef<RouteAnalysis | null>(null);
  useEffect(() => { aRef.current = a; }, [a]);
  const routes = useStore((s) => s.routes);
  const activeId = useStore((s) => s.activeId);
  const layers = useStore((s) => s.layers);
  const mode = useStore((s) => s.mode);
  const dem = useStore((s) => s.dem);
  const hoverD = useStore((s) => s.hoverD);
  const highlight = useStore((s) => s.highlight);
  const inspection = useStore((s) => s.inspection);
  const selectedVertex = useStore((s) => s.selectedVertex);
  const animActive = useStore((s) => s.anim.active);

  // ---------- init ----------
  useEffect(() => {
    const demSource = new mlcontour.DemSource({ url: terrainUrl(), encoding: 'terrarium', minzoom: 8, maxzoom: TERRAIN_MAXZOOM, worker: true });
    demSource.setupMaplibre(maplibregl as any);
    const contourUrl = demSource.contourProtocolUrl({
      thresholds: { 10: [100, 500], 11: [50, 250], 12: [20, 100], 13: [10, 50], 14: [10, 50], 15: [5, 25] },
      elevationKey: 'ele', levelKey: 'level', contourLayer: 'contours',
    });
    const m = new maplibregl.Map({
      container: container.current!, style: buildStyle(contourUrl), center: LUSTICA_VIEW.center, zoom: LUSTICA_VIEW.zoom,
      pitch: 55, bearing: -20, maxPitch: 85, attributionControl: { compact: true }, canvasContextAttributes: { preserveDrawingBuffer: true },
    } as any);
    m.addControl(new maplibregl.NavigationControl({ visualizePitch: true, showZoom: true }), 'top-right');
    m.addControl(new maplibregl.ScaleControl({ unit: 'metric', maxWidth: 140 }), 'bottom-right');
    m.on('load', () => { setMap(m); mapApi.map = m; (window as any).__lusticaMap = m; /* handle for automated browser tests */ });
    // MapLibre fixes a marker's altitude when it is positioned; refresh markers as finer terrain tiles arrive
    let lastDemData = 0, lastRefresh = 0;
    m.on('sourcedata', (e: any) => { if (e.sourceId === 'dem-terrain') lastDemData = performance.now(); });
    m.on('render', () => {
      const now = performance.now();
      if (!m.getTerrain() || now - lastDemData > 3000 || now - lastRefresh < 200) return;
      lastRefresh = now;
      liveMarkers.forEach((mk) => { if (mk !== draggingMarker) mk.setLngLat(mk.getLngLat()); });
    });
    m.on('error', (e: any) => { console.warn('[map]', (e as any)?.error?.message ?? e); });
    const ro = new ResizeObserver(() => m.resize());
    ro.observe(container.current!);
    return () => { ro.disconnect(); mapApi.map = null; m.remove(); };
  }, []);

  // ---------- layers ----------
  useEffect(() => {
    if (!map) return;
    (['satellite', 'streets', 'topo'] as const).forEach((b) => map.setLayoutProperty(`bm-${b}`, 'visibility', layers.basemap === b ? 'visible' : 'none'));
    map.setPaintProperty('hillshade', 'hillshade-exaggeration', layers.basemap === 'terrain' ? 0.75 : 0.45);
    map.setLayoutProperty('hillshade', 'visibility', layers.hillshade || layers.basemap === 'terrain' ? 'visible' : 'none');
    map.setLayoutProperty('labels', 'visibility', layers.labels ? 'visible' : 'none');
    map.setLayoutProperty('contour-lines', 'visibility', layers.contours ? 'visible' : 'none');
    map.setLayoutProperty('contour-labels', 'visibility', layers.contours ? 'visible' : 'none');
    map.setLayoutProperty('coverage-line', 'visibility', layers.coverage ? 'visible' : 'none');
    if (map.getLayer('slope')) {
      map.setLayoutProperty('slope', 'visibility', layers.slope ? 'visible' : 'none');
      map.setPaintProperty('slope', 'raster-opacity', layers.slopeOpacity);
    }
    // 3D buildings: added lazily so the external vector source is only contacted when requested
    if (layers.buildings && !map.getSource('buildings')) {
      map.addSource('buildings', { type: 'vector', url: BUILDINGS_TILEJSON, attribution: BUILDINGS_ATTRIBUTION });
      map.addLayer({
        id: 'buildings-3d', type: 'fill-extrusion', source: 'buildings', 'source-layer': 'building', minzoom: 13,
        paint: {
          'fill-extrusion-color': '#d9d4c7',
          'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 6],
          'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
          'fill-extrusion-opacity': 0.85,
        },
      }, 'routes-casing');
    }
    if (map.getLayer('buildings-3d')) map.setLayoutProperty('buildings-3d', 'visibility', layers.buildings ? 'visible' : 'none');
  }, [map, layers]);

  // 2D / 3D + exaggeration
  const was3d = useRef<boolean | null>(null);
  useEffect(() => {
    if (!map) return;
    if (layers.is3d) map.setTerrain({ source: 'dem-terrain', exaggeration: layers.exaggeration });
    else map.setTerrain(null);
    if (was3d.current !== null && was3d.current !== layers.is3d) {
      map.easeTo(layers.is3d ? { pitch: 60, duration: 900 } : { pitch: 0, bearing: 0, duration: 900 });
    }
    was3d.current = layers.is3d;
  }, [map, layers.is3d, layers.exaggeration]);

  // DEM-dependent layers: coverage outline + slope heatmap
  useEffect(() => {
    if (!map || !dem) return;
    const [w, s, e, n] = dem.bounds;
    (map.getSource('coverage') as maplibregl.GeoJSONSource).setData({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[w, s], [e, s], [e, n], [w, n], [w, s]] } });
    const img = slopeImage(dem);
    if (map.getLayer('slope')) map.removeLayer('slope');
    if (!map.getSource('slope-img')) map.addSource('slope-img', { type: 'image', url: img.url, coordinates: img.coords });
    map.addLayer({ id: 'slope', type: 'raster', source: 'slope-img', layout: { visibility: layers.slope ? 'visible' : 'none' }, paint: { 'raster-opacity': layers.slopeOpacity, 'raster-resampling': 'nearest' } }, 'labels');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, dem]);

  // ---------- routes ----------
  useEffect(() => {
    if (!map) return;
    const vis = routes.filter((r) => r.visible && r.points.length >= 2);
    (map.getSource('routes') as maplibregl.GeoJSONSource).setData({ type: 'FeatureCollection', features: vis.filter((r) => r.id !== activeId)
      .map((r) => ({ type: 'Feature', properties: { id: r.id, color: r.color }, geometry: { type: 'LineString', coordinates: r.points } })) });
    (map.getSource('route-ends') as maplibregl.GeoJSONSource).setData({ type: 'FeatureCollection', features: vis.filter((r) => r.id !== activeId)
      .flatMap((r) => [r.points[0], r.points[r.points.length - 1]].map((p) => ({ type: 'Feature' as const, properties: { color: r.color }, geometry: { type: 'Point' as const, coordinates: p } }))) });
    const act = route && route.visible && route.points.length >= 2 ? route : null;
    (map.getSource('route-active') as maplibregl.GeoJSONSource).setData(act ? { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: act.points } } : EMPTY);
    if (act) {
      let expr: ExpressionSpecification = ['interpolate', ['linear'], ['line-progress'], 0, act.color, 1, act.color];
      if (layers.routeColoring === 'gradient' && a && a.samples.length > 2) {
        const stops: (number | string)[] = [];
        const N = Math.min(300, a.samples.length);
        let lastP = -1;
        for (let k = 0; k < N; k++) {
          const s = a.samples[Math.round((k / (N - 1)) * (a.samples.length - 1))];
          const p = s.d / a.distance;
          if (p <= lastP) continue;
          stops.push(p, gradColor(s.g)); lastP = p;
        }
        if (stops.length >= 4) expr = ['interpolate', ['linear'], ['line-progress'], ...stops] as ExpressionSpecification;
      }
      map.setPaintProperty('route-active', 'line-gradient', expr);
    }
  }, [map, routes, activeId, route, a, layers.routeColoring]);

  // ---------- vertex / midpoint / start-finish markers for the active route ----------
  const vtx = useRef<maplibregl.Marker[]>([]);
  const mids = useRef<maplibregl.Marker[]>([]);
  const dragging = useRef<number | null>(null);
  useEffect(() => {
    if (!map) return;
    const pts = route && route.visible ? route.points : [];
    const editable = pts.length <= 400 && !animActive;
    const showVerts = editable ? pts : pts.length ? [pts[0], pts[pts.length - 1]] : [];
    const st = useStore.getState();
    // rebuild only when count / structure changes; otherwise reposition (keeps drags alive)
    if (vtx.current.length !== showVerts.length || (vtx.current as any)._rid !== route?.id || (vtx.current as any)._ed !== editable) {
      vtx.current.forEach((m) => m.remove());
      vtx.current = showVerts.map((p, k) => {
        const idx = editable ? k : k === 0 ? 0 : pts.length - 1;
        const e = el('vtx');
        e.addEventListener('click', (ev) => { ev.stopPropagation(); useStore.getState().set({ selectedVertex: idx }); });
        e.addEventListener('contextmenu', (ev) => {
          ev.preventDefault(); ev.stopPropagation();
          useStore.getState().editPoints((q) => q.filter((_, i) => i !== idx)); useStore.getState().set({ selectedVertex: null });
        });
        const mk = track(new maplibregl.Marker({ element: e, draggable: editable })).setLngLat(p).addTo(map);
        mk.on('dragstart', () => { dragging.current = idx; draggingMarker = mk; st.beginLive(); useStore.getState().set({ selectedVertex: idx }); });
        mk.on('drag', () => { const ll = mk.getLngLat(); useStore.getState().liveMove(idx, [ll.lng, ll.lat]); });
        mk.on('dragend', () => { dragging.current = null; draggingMarker = null; useStore.getState().endLive(); });
        return mk;
      });
      (vtx.current as any)._rid = route?.id; (vtx.current as any)._ed = editable;
    } else {
      vtx.current.forEach((mk, k) => { if (dragging.current !== k) mk.setLngLat(showVerts[k]); });
    }
    vtx.current.forEach((mk, k) => {
      const idx = editable ? k : k === 0 ? 0 : pts.length - 1;
      const elx = mk.getElement();
      const isStart = idx === 0, isEnd = idx === pts.length - 1 && pts.length > 1;
      elx.classList.toggle('start', isStart); elx.classList.toggle('end', !isStart && isEnd); elx.classList.toggle('sel', selectedVertex === idx);
      elx.title = isStart ? i18n.t('draw.vertexStart') : isEnd ? i18n.t('draw.vertexEnd') : i18n.t('draw.vertexMid', { n: idx + 1 });
      elx.textContent = isStart ? i18n.t('vertex.start') : isEnd ? i18n.t('vertex.end') : '';
    });
    // midpoints (click to insert a vertex)
    const midPts: LngLat[] = editable && (mode === 'draw' || mode === 'select') ? pts.slice(1).map((p, i) => [(p[0] + pts[i][0]) / 2, (p[1] + pts[i][1]) / 2]) : [];
    if (mids.current.length !== midPts.length) {
      mids.current.forEach((m) => m.remove());
      mids.current = midPts.map((p, i) => {
        const e = el('mid'); e.title = i18n.t('draw.midpoint');
        e.addEventListener('click', (ev) => {
          ev.stopPropagation();
          const r = activeRoute(useStore.getState()); if (!r) return;
          const a2 = r.points[i], b2 = r.points[i + 1];
          useStore.getState().editPoints((q) => [...q.slice(0, i + 1), [(a2[0] + b2[0]) / 2, (a2[1] + b2[1]) / 2], ...q.slice(i + 1)]);
          useStore.getState().set({ selectedVertex: i + 1 });
        });
        return track(new maplibregl.Marker({ element: e })).setLngLat(p).addTo(map);
      });
    } else mids.current.forEach((mk, k) => mk.setLngLat(midPts[k]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, route, mode, selectedVertex, animActive, i18nInst.language]);

  // ---------- hover marker (chart ⇄ map sync) ----------
  const hoverMk = useRef<maplibregl.Marker | null>(null);
  useEffect(() => {
    if (!map) return;
    if (hoverD == null || !a) { hoverMk.current?.remove(); hoverMk.current = null; return; }
    const s = sampleAt(a.samples, hoverD);
    if (!hoverMk.current) hoverMk.current = track(new maplibregl.Marker({ element: el('hover-dot') }));
    hoverMk.current.setLngLat([s.lng, s.lat]).addTo(map);
  }, [map, hoverD, a]);

  // highlighted section
  useEffect(() => {
    if (!map) return;
    const src = map.getSource('highlight') as maplibregl.GeoJSONSource;
    if (!highlight || !a) { src.setData(EMPTY); return; }
    const coords = a.samples.filter((s) => s.d >= highlight.d0 && s.d <= highlight.d1).map((s) => [s.lng, s.lat]);
    src.setData(coords.length > 1 ? { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coords } } : EMPTY);
  }, [map, highlight, a]);

  // inspection popup
  const popup = useRef<maplibregl.Popup | null>(null);
  useEffect(() => {
    if (!map) return;
    popup.current?.remove();
    if (!inspection) return;
    const { elevation, slopePct, aspect } = inspection;
    const deg = slopePct != null ? (Math.atan(slopePct / 100) * 180) / Math.PI : null;
    const t = i18n.t.bind(i18n);
    const html = elevation == null ? `<div class="ip"><b>${t('inspect.outsideTitle')}</b><span>${t('inspect.noData')}</span></div>`
      : `<div class="ip"><b>${fmtNum(elevation, 1)} m</b><span>${t('inspect.popupSlope', { pct: `${fmtNum(slopePct!, 1)} %`, deg: `${fmtNum(deg!, 1)}°` })}</span><span>${t('inspect.popupAspect', { v: aspect != null && aspect >= 0 ? `${fmtNum(aspect)}° ${compass(aspect)}` : t('common.flat') })}</span></div>`;
    popup.current = new maplibregl.Popup({ closeButton: true, className: 'inspect-popup', offset: 8 }).setLngLat(inspection.lngLat).setHTML(html).addTo(map);
    popup.current.on('close', () => { if (useStore.getState().inspection === inspection) useStore.getState().set({ inspection: null }); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, inspection, i18nInst.language]);

  // ---------- pointer interactions ----------
  useEffect(() => {
    if (!map) return;
    const canvas = map.getCanvasContainer();
    canvas.style.cursor = mode === 'draw' || mode === 'placeStop' ? 'crosshair' : mode === 'inspect' ? 'cell' : '';
    let hoverFromMap = false;

    const onClick = (e: maplibregl.MapMouseEvent) => {
      const st = useStore.getState();
      const p: LngLat = [e.lngLat.lng, e.lngLat.lat];
      if (st.anim.active) return;
      if (st.mode === 'placeStop' && st.train.placingStopId) {
        const sid = st.train.placingStopId, stop = st.train.stops.find((x) => x.id === sid);
        st.updateStop(sid, { lngLat: p, status: 'preliminary' });
        st.setTrain({ placingStopId: null, selectedStopId: sid });
        st.set({ mode: 'select' });
        if (stop) st.notify(i18n.t('train.placed', { name: stopName(stop, i18n.language) }));
        return;
      }
      if (st.mode === 'draw') {
        if (!activeRoute(st)) st.newRoute();
        useStore.getState().editPoints((q) => [...q, p]);
        useStore.getState().set({ selectedVertex: null });
      } else if (st.mode === 'inspect') {
        const d = st.dem;
        st.set({ inspection: { lngLat: p, elevation: d?.elevation(p[0], p[1]) ?? null, slopePct: d?.slopeAt(p[0], p[1]) ?? null, aspect: d?.aspectAt(p[0], p[1]) ?? null } });
      } else {
        const f = map.queryRenderedFeatures([[e.point.x - 6, e.point.y - 6], [e.point.x + 6, e.point.y + 6]], { layers: ['routes-line'] });
        if (f[0]?.properties?.id) st.set({ activeId: f[0].properties.id as string, selectedVertex: null, highlight: null });
        else st.set({ selectedVertex: null });
      }
    };
    const onMove = (e: maplibregl.MapMouseEvent) => {
      const st = useStore.getState();
      const t = tip.current!;
      if (st.mode === 'draw' && !st.anim.active) {
        const r = activeRoute(st);
        const last = r?.points[r.points.length - 1];
        const p: LngLat = [e.lngLat.lng, e.lngLat.lat];
        const total = r ? r.points.reduce((acc, q, i) => (i ? acc + dist(r.points[i - 1], q) : 0), 0) : 0;
        (map.getSource('rubber') as maplibregl.GeoJSONSource).setData(last ? { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [last, p] } } : EMPTY);
        const seg = last ? dist(last, p) : 0;
        const elev = st.dem?.elevation(p[0], p[1]);
        t.style.display = 'block'; t.style.transform = `translate(${e.point.x + 14}px, ${e.point.y + 14}px)`;
        const tr = i18n.t.bind(i18n);
        const elevHtml = elev != null ? `<span>${tr('draw.tipElevation', { e: fmtNum(elev) })}</span>` : `<span class="warn">${tr('draw.tipOutside')}</span>`;
        t.innerHTML = last ? `<b>${fmtDist(total + seg)}</b><span>${tr('draw.tipSegment', { d: fmtDist(seg) })}</span>${elevHtml}` : `<b>${tr('draw.tipStart')}</b>${elevHtml}`;
        return;
      }
      t.style.display = 'none';
      const an = aRef.current;
      if (!an || st.anim.active) return;
      const f = map.queryRenderedFeatures([[e.point.x - 7, e.point.y - 7], [e.point.x + 7, e.point.y + 7]], { layers: ['route-active'] });
      if (f.length) { hoverFromMap = true; st.set({ hoverD: nearestSample(an.samples, [e.lngLat.lng, e.lngLat.lat]).s.d }); canvas.style.cursor = 'pointer'; }
      else if (hoverFromMap) { hoverFromMap = false; st.set({ hoverD: null }); canvas.style.cursor = st.mode === 'inspect' ? 'cell' : ''; }
    };
    const onOut = () => { if (tip.current) tip.current.style.display = 'none'; (map.getSource('rubber') as maplibregl.GeoJSONSource)?.setData(EMPTY); };
    const onContext = (e: maplibregl.MapMouseEvent) => { if (useStore.getState().mode === 'draw') { e.preventDefault(); useStore.getState().set({ mode: 'select' }); } };
    map.on('click', onClick); map.on('mousemove', onMove); map.on('mouseout', onOut); map.on('contextmenu', onContext);
    if (mode !== 'draw') onOut();
    return () => { map.off('click', onClick); map.off('mousemove', onMove); map.off('mouseout', onOut); map.off('contextmenu', onContext); };
  }, [map, mode]);

  // ---------- road-train stations ----------
  const stops = useStore((s) => s.train.stops);
  const phases = useStore((s) => s.train.phases);
  const selectedStopId = useStore((s) => s.train.selectedStopId);
  const stopMarkers = useRef<maplibregl.Marker[]>([]);
  useEffect(() => {
    if (!map) return;
    stopMarkers.current.forEach((m) => m.remove());
    const visible = new Set(phases.filter((p) => p.visible).map((p) => p.id));
    stopMarkers.current = stops.filter((s) => s.lngLat && visible.has(s.phase)).map((s) => {
      const color = PHASES.find((p) => p.id === s.phase)!.color;
      const n = s.kind === 'station' ? stops.filter((x) => x.phase === s.phase && x.kind === 'station').indexOf(s) + 1 : 0;
      const e = el(`stop-pin${s.kind !== 'station' ? ' poi' : ''}${s.status === 'verified' ? ' verified' : ''}${selectedStopId === s.id ? ' sel' : ''}`, s.kind === 'station' ? String(n) : '');
      e.style.setProperty('--pin', s.kind === 'station' ? color : '#8592a3');
      e.title = `${stopName(s, i18nInst.language)} · ${i18n.t(`train.status.${s.status}`)}`;
      e.dataset.stop = s.id;
      e.addEventListener('click', (ev) => { ev.stopPropagation(); useStore.getState().setTrain({ selectedStopId: s.id }); });
      const mk = track(new maplibregl.Marker({ element: e, draggable: true })).setLngLat(s.lngLat!).addTo(map);
      mk.on('dragend', () => { const ll = mk.getLngLat(); useStore.getState().updateStop(s.id, { lngLat: [ll.lng, ll.lat], status: 'preliminary' }); });
      return mk;
    });
  }, [map, stops, phases, selectedStopId, i18nInst.language]);

  // critical sections of the active route when it is a road-train phase
  const trainResults = useTrainResults();
  useEffect(() => {
    if (!map) return;
    const src = map.getSource('train-issues') as maplibregl.GeoJSONSource;
    const ph = phases.find((p) => p.routeId && p.routeId === route?.id);
    const r = ph ? trainResults.get(ph.id) : undefined;
    if (!r?.ta || !r.a) { src.setData(EMPTY); return; }
    const feats = r.ta.issues.filter((x) => x.kind !== 'offRoute').map((x) => {
      const d0 = x.d1 - x.d0 < 20 ? x.d0 - 10 : x.d0, d1 = x.d1 - x.d0 < 20 ? x.d0 + 10 : x.d1;
      const coords = [sampleAt(r.a!.samples, d0), ...r.a!.samples.filter((p) => p.d > d0 && p.d < d1), sampleAt(r.a!.samples, d1)].map((p) => [p.lng, p.lat]);
      return { type: 'Feature' as const, properties: { kind: x.kind }, geometry: { type: 'LineString' as const, coordinates: coords } };
    });
    src.setData({ type: 'FeatureCollection', features: feats });
  }, [map, trainResults, phases, route]);

  // ---------- 3D animation ----------
  useEffect(() => {
    if (!map || !animActive || !a) return;
    const marker = track(new maplibregl.Marker({ element: el('anim-dot', '<i></i>') })).setLngLat([a.samples[0].lng, a.samples[0].lat]).addTo(map);
    const prog = map.getSource('route-progress') as maplibregl.GeoJSONSource;
    let raf = 0, last = performance.now(), heading: number | null = null, lastD = -1, lastCam = '', t0 = performance.now();
    const groundAt = (p: LngLat, fallback: number) => {
      const q = map.queryTerrainElevation(p);
      return q ?? fallback * (map.getTerrain()?.exaggeration ?? 0);
    };
    const loop = (now: number) => {
      const st = useStore.getState();
      const an = st.anim;
      const dt = Math.min(0.1, (now - last) / 1000); last = now;
      let d = an.d;
      if (an.playing) {
        d = Math.min(a.distance, d + dt * BASE_SPEED * an.speed);
        st.setAnim(d >= a.distance ? { d, playing: false } : { d });
      }
      const s = sampleAt(a.samples, d);
      marker.setLngLat([s.lng, s.lat]);
      if (d !== lastD) {
        const upto = a.samples.filter((x) => x.d <= d).map((x) => [x.lng, x.lat]);
        upto.push([s.lng, s.lat]);
        prog.setData(upto.length > 1 ? { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: upto } } : EMPTY);
      }
      const camKey = `${an.camera}|${st.animCam.pitch}|${st.animCam.distance}|${st.animCam.rotate}`;
      const needCam = an.camera !== 'free' && (d !== lastD || camKey !== lastCam || an.playing);
      if (needCam) {
        const look = an.camera === 'cinematic' ? 220 : 120;
        const ahead = sampleAt(a.samples, Math.min(a.distance, d + look));
        const behind = sampleAt(a.samples, Math.max(0, d - 20));
        const raw = ahead.d > s.d + 1 ? bearing([s.lng, s.lat], [ahead.lng, ahead.lat]) : bearing([behind.lng, behind.lat], [s.lng, s.lat]);
        if (heading == null || !an.playing) heading = raw;
        else { const diff = ((raw - heading + 540) % 360) - 180; heading = (heading + diff * (1 - Math.exp(-dt * (an.camera === 'cinematic' ? 0.9 : 2.2))) + 360) % 360; }
        const { pitch, distance, rotate } = st.animCam;
        if (an.camera === 'top') {
          map.jumpTo({ center: [s.lng, s.lat], bearing: rotate, pitch: 0, zoom: 16.2 - Math.log2(distance / 400) });
        } else {
          const orbit = an.camera === 'cinematic' ? 38 * Math.sin((now - t0) / 9000) : 0;
          const R = an.camera === 'cinematic' ? distance * 2.4 : distance;
          const p = an.camera === 'cinematic' ? Math.min(pitch, 66) : pitch;
          const camBearing = heading + rotate + orbit;
          const target: LngLat = an.camera === 'cinematic' ? [ (s.lng + ahead.lng) / 2, (s.lat + ahead.lat) / 2 ] : [s.lng, s.lat];
          const tAlt = groundAt(target, an.camera === 'cinematic' ? (s.e + ahead.e) / 2 : s.e);
          const horiz = R * Math.sin((p * Math.PI) / 180), vert = R * Math.cos((p * Math.PI) / 180);
          const camPos = offset(target, horiz, camBearing + 180);
          const camGround = groundAt(camPos, st.dem?.elevation(camPos[0], camPos[1]) ?? 0);
          const camAlt = Math.max(tAlt + vert, camGround + 40);
          const opts = map.calculateCameraOptionsFromTo(maplibregl.LngLat.convert(camPos), camAlt, maplibregl.LngLat.convert(target), tAlt);
          map.jumpTo(opts);
        }
      }
      lastD = d; lastCam = camKey;
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); marker.remove(); prog.setData(EMPTY); };
  }, [map, animActive, a]);

  return (
    <div className="absolute inset-0">
      <div ref={container} className="h-full w-full" />
      <div ref={tip} className="draw-tip" style={{ display: 'none' }} />
      {!map && <div className="absolute inset-0 grid place-items-center text-sm text-[var(--muted)]">{t('app.mapLoading')}</div>}
    </div>
  );
}
