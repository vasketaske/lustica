// Import / export: GPX, KML, GeoJSON, CSV, project files.
import { gpx as gpxToGeo, kml as kmlToGeo } from '@tmcw/togeojson';
import type { Route, RouteAnalysis } from './analysis';
import type { LngLat } from './geo';
import i18n from '../i18n';

export interface ImportedRoute { name: string; description: string; points: LngLat[] }

const esc = (s: string) => s.replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]!));

export function download(filename: string, content: string | Blob, mime = 'application/octet-stream') {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mime });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export const safeName = (s: string) => (s.trim() || 'route').replace(/[^\p{L}\p{N}_-]+/gu, '_').slice(0, 60);

function linesFromGeoJSON(gj: any): ImportedRoute[] {
  const out: ImportedRoute[] = [];
  const feats: any[] = gj.type === 'FeatureCollection' ? gj.features : gj.type === 'Feature' ? [gj] : [{ type: 'Feature', properties: {}, geometry: gj }];
  feats.forEach((f, idx) => {
    const g = f?.geometry; if (!g) return;
    const props = f.properties || {};
    const name = props.name || props.title || i18n.t('routes.importedName', { n: idx + 1 });
    const desc = props.description || props.desc || '';
    const push = (coords: number[][], suffix = '') => {
      const pts = coords.filter((c) => Array.isArray(c) && isFinite(c[0]) && isFinite(c[1])).map((c) => [c[0], c[1]] as LngLat);
      if (pts.length >= 2) out.push({ name: name + suffix, description: typeof desc === 'string' ? desc : '', points: pts });
    };
    if (g.type === 'LineString') push(g.coordinates);
    else if (g.type === 'MultiLineString') g.coordinates.forEach((c: number[][], i: number) => push(c, g.coordinates.length > 1 ? ` (${i + 1})` : ''));
    else if (g.type === 'GeometryCollection') g.geometries.forEach((gg: any) => out.push(...linesFromGeoJSON({ type: 'Feature', properties: props, geometry: gg })));
  });
  return out;
}

export async function importFile(file: File): Promise<ImportedRoute[]> {
  const text = await file.text();
  const ext = file.name.toLowerCase().split('.').pop();
  if (ext === 'gpx' || ext === 'kml') {
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    if (doc.querySelector('parsererror')) throw new Error(i18n.t('io.invalidXml', { file: file.name }));
    return linesFromGeoJSON(ext === 'gpx' ? gpxToGeo(doc) : kmlToGeo(doc));
  }
  if (ext === 'geojson' || ext === 'json') return linesFromGeoJSON(JSON.parse(text));
  throw new Error(i18n.t('io.unsupported', { ext }));
}

/** Coordinates with DEM elevation for each route vertex (null when outside DEM). */
type ElevFn = (lng: number, lat: number) => number | null;

export function toGPX(routes: Route[], elev: ElevFn, lang: string = i18n.language): string {
  const t = i18n.getFixedT(lang);
  const trks = routes.map((r) => `  <trk>\n    <name>${esc(r.name)}</name>\n    <desc>${esc(r.description)}</desc>\n    <trkseg>\n${r.points
    .map((p) => { const e = elev(p[0], p[1]); return `      <trkpt lat="${p[1].toFixed(7)}" lon="${p[0].toFixed(7)}">${e != null ? `<ele>${e.toFixed(1)}</ele>` : ''}</trkpt>`; })
    .join('\n')}\n    </trkseg>\n  </trk>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Lustica Terrain GIS" xmlns="http://www.topografix.com/GPX/1/1">\n  <metadata><desc>${esc(t('io.gpxDesc'))}</desc></metadata>\n${trks}\n</gpx>\n`;
}

export function toKML(routes: Route[], elev: ElevFn, lang: string = i18n.language): string {
  const t = i18n.getFixedT(lang);
  const pms = routes.map((r) => {
    const color = r.color.replace('#', '');
    const abgr = `ff${color.slice(4, 6)}${color.slice(2, 4)}${color.slice(0, 2)}`;
    const coords = r.points.map((p) => { const e = elev(p[0], p[1]); return `${p[0].toFixed(7)},${p[1].toFixed(7)},${(e ?? 0).toFixed(1)}`; }).join(' ');
    return `    <Placemark>\n      <name>${esc(r.name)}</name>\n      <description>${esc(r.description)}</description>\n      <Style><LineStyle><color>${abgr}</color><width>4</width></LineStyle></Style>\n      <LineString><tessellate>1</tessellate><altitudeMode>clampToGround</altitudeMode><coordinates>${coords}</coordinates></LineString>\n    </Placemark>`;
  }).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2">\n  <Document>\n    <name>${esc(t('io.kmlDoc'))}</name>\n${pms}\n  </Document>\n</kml>\n`;
}

export function toGeoJSON(routes: Route[], elev: ElevFn, analyses: Map<string, RouteAnalysis | null>, lang: string = i18n.language): string {
  const t = i18n.getFixedT(lang);
  return JSON.stringify({
    type: 'FeatureCollection',
    features: routes.map((r) => {
      const a = analyses.get(r.id);
      return {
        type: 'Feature',
        properties: {
          name: r.name, description: r.description, color: r.color,
          elevation_source: t('io.elevationSource'), language: lang,
          ...(a ? {
            distance_m: +a.distance.toFixed(1), ascent_m: +a.gain.toFixed(1), descent_m: +a.loss.toFixed(1),
            min_elevation_m: +a.minE.toFixed(1), max_elevation_m: +a.maxE.toFixed(1),
            max_uphill_pct: +a.maxUp.pct.toFixed(1), max_downhill_pct: +a.maxDown.pct.toFixed(1), difficulty: t(`difficulty.${a.difficulty.level}`), difficulty_level: a.difficulty.level,
          } : {}),
        },
        geometry: { type: 'LineString', coordinates: r.points.map((p) => { const e = elev(p[0], p[1]); return e != null ? [p[0], p[1], +e.toFixed(1)] : [p[0], p[1]]; }) },
      };
    }),
  }, null, 2);
}

/** CSV keeps '.' decimals and ',' separators in every language so spreadsheets and GIS tools parse it; headers are translated. */
export function toCSV(a: RouteAnalysis, lang: string = i18n.language): string {
  const t = i18n.getFixedT(lang);
  const head = ['distance', 'lon', 'lat', 'elevation', 'gradient', 'terrainSlope'].map((k) => t(`io.csv.${k}`)).join(',');
  return [head, ...a.samples.map((s) => `${s.d.toFixed(1)},${s.lng.toFixed(7)},${s.lat.toFixed(7)},${s.e.toFixed(2)},${s.g.toFixed(2)},${s.ts != null ? s.ts.toFixed(2) : ''}`)].join('\n');
}

/** Rasterise an <svg> element (e.g. the Recharts profile) to a PNG blob. */
export async function svgToPng(svg: SVGSVGElement, scale = 2, background = '#0d1117'): Promise<Blob> {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  const { width, height } = svg.getBoundingClientRect();
  clone.setAttribute('width', String(width)); clone.setAttribute('height', String(height));
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  // inline computed text colours so the exported image matches the screen
  clone.querySelectorAll('text').forEach((t) => { t.setAttribute('font-family', 'Inter, system-ui, sans-serif'); });
  const xml = new XMLSerializer().serializeToString(clone);
  const img = new Image();
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(xml);
  await img.decode();
  const c = document.createElement('canvas');
  c.width = width * scale; c.height = height * scale;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = background; ctx.fillRect(0, 0, c.width, c.height);
  ctx.scale(scale, scale); ctx.drawImage(img, 0, 0);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('PNG encode failed'))), 'image/png'));
}
