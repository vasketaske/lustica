// Central configuration: data sources, map defaults, classification schemes.

export const DEM_URL = `${import.meta.env.BASE_URL}data/lustica_cop30.tif`;
export const DEM_META_URL = `${import.meta.env.BASE_URL}data/lustica_cop30.json`;
export const TERRAIN_TILES = `terrain/{z}/{x}/{y}.png`; // resolved against location at runtime
export const TERRAIN_MAXZOOM = 12;
export const TERRAIN_BOUNDS: [number, number, number, number] = [18.0, 42.0, 19.0, 43.0];

export const COPERNICUS_ATTRIBUTION =
  '<a href="https://spacedata.copernicus.eu/collections/copernicus-digital-elevation-model" target="_blank">Copernicus DEM GLO-30</a> © DLR e.V. 2010-2014 & © Airbus DS GmbH 2014-2018, provided under COPERNICUS by the EU and ESA';

/** Luštica peninsula overview (camera). */
export const LUSTICA_VIEW = { center: [18.625, 42.405] as [number, number], zoom: 12.1, pitch: 0, bearing: 0 };
/** Highest DEM cell on the peninsula (Obosnik), derived from the DEM by scripts/build_dem.py check. */
export const LUSTICA_HIGHPOINT = { lngLat: [18.61056, 42.40944] as [number, number], elevation: 584.2 };

export type BasemapId = 'satellite' | 'streets' | 'topo' | 'terrain';

/** Display names come from the locale files: t(`layers.basemap.${id}`). */
export const BASEMAPS: Record<BasemapId, { tiles: string[]; maxzoom: number; attribution: string }> = {
  satellite: {
    tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
    maxzoom: 19,
    attribution: 'Imagery © Esri, Maxar, Earthstar Geographics, GIS User Community',
  },
  streets: {
    tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
    maxzoom: 19,
    attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a> contributors',
  },
  topo: {
    tiles: ['https://a.tile.opentopomap.org/{z}/{x}/{y}.png', 'https://b.tile.opentopomap.org/{z}/{x}/{y}.png', 'https://c.tile.opentopomap.org/{z}/{x}/{y}.png'],
    maxzoom: 17,
    attribution: 'Map © <a href="https://opentopomap.org" target="_blank">OpenTopoMap</a> (CC-BY-SA), © OpenStreetMap contributors',
  },
  terrain: {
    tiles: [],
    maxzoom: 0,
    attribution: '',
  },
};

export const LABELS_TILES = ['https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}'];
export const LABELS_ATTRIBUTION = 'Labels © Esri';
export const BUILDINGS_TILEJSON = 'https://tiles.openfreemap.org/planet';
export const BUILDINGS_ATTRIBUTION = '<a href="https://openfreemap.org" target="_blank">OpenFreeMap</a> © <a href="https://www.openmaptiles.org/" target="_blank">OpenMapTiles</a> © OpenStreetMap contributors';
export const GLYPHS = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf';

/**
 * One slope classification shared by the terrain heatmap and route gradients.
 * Names come from the locale files: t(`slopeClass.${id}`).
 * Bounds are in percent grade (rise/run × 100); degree equivalents = atan(pct/100).
 */
export const SLOPE_CLASSES = [
  { id: 'flat', max: 5, color: '#1f7a5a' },
  { id: 'gentle', max: 10, color: '#5fae4c' },
  { id: 'moderate', max: 15, color: '#c8c43a' },
  { id: 'steep', max: 25, color: '#e8962e' },
  { id: 'verySteep', max: 40, color: '#e0522f' },
  { id: 'severe', max: 70, color: '#b3203d' },
  { id: 'extreme', max: Infinity, color: '#6b1a6e' },
] as const;

export function slopeClassIndex(pct: number): number {
  const a = Math.abs(pct);
  for (let i = 0; i < SLOPE_CLASSES.length; i++) if (a < SLOPE_CLASSES[i].max) return i;
  return SLOPE_CLASSES.length - 1;
}

export const pctToDeg = (pct: number) => (Math.atan(pct / 100) * 180) / Math.PI;

export const ROUTE_COLORS = ['#2f9fe8', '#f2703c', '#a77ff0', '#22b884', '#c08f12', '#ec4f7e', '#2aa7bf', '#76a82a']; // validated: dark-mode L band, CVD ΔE ≥ 7.7
