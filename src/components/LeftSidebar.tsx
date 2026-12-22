import { useRef, useState } from 'react';
import {
  Layers, Route as RouteIcon, PenLine, Mountain, FolderOpen, Eye, EyeOff, Copy, Trash2, Plus, Upload, Download, MousePointer2,
  Crosshair, Undo2, Redo2, ArrowLeftRight, Eraser, Spline, Locate, Save, FileDown, FileUp, Database, ScanSearch, Triangle, FileText,
} from 'lucide-react';
import { simplify } from '@turf/turf';
import { useShallow } from 'zustand/react/shallow';
import { useTranslation } from 'react-i18next';
import { useStore, activeRoute } from '../store';
import { BASEMAPS, LUSTICA_HIGHPOINT, LUSTICA_VIEW, SLOPE_CLASSES, pctToDeg, DEM_URL, type BasemapId } from '../config';
import { Section, Toggle, Seg, Slider, Btn, IconBtn, Row, Empty } from './ui';
import LanguageSwitcher from './LanguageSwitcher';
import RoadTrainPanel from './RoadTrainPanel';
import ReportLangPicker from './ReportLangPicker';
import { useAllAnalyses } from '../lib/hooks';
import { fmtDist, pathLength, fmtM, fmtNum, type LngLat } from '../lib/geo';
import { dateTime } from '../i18n/format';
import { importFile, download, toGPX, toKML, toGeoJSON, safeName } from '../lib/io';
import { areaReportHTML } from '../lib/report';
import { mapApi } from '../lib/mapApi';
import type { Lang } from '../i18n';

export function SlopeLegend() {
  const { t } = useTranslation();
  return (
    <div className="mt-2 grid grid-cols-1 gap-[3px]">
      {SLOPE_CLASSES.map((c, i) => {
        const lo = i === 0 ? 0 : SLOPE_CLASSES[i - 1].max;
        return (
          <div key={c.id} className="flex items-center gap-2 text-[11px]">
            <span className="h-2.5 w-5 rounded-sm" style={{ background: c.color }} />
            <span className="w-[86px] text-[var(--text)]">{t(`slopeClass.${c.id}`)}</span>
            <span className="num text-[var(--muted)]">{isFinite(c.max) ? `${lo}–${c.max} %` : `> ${lo} %`}</span>
            <span className="num ml-auto text-[var(--faint)]">{isFinite(c.max) ? `${pctToDeg(lo).toFixed(0)}–${pctToDeg(c.max).toFixed(0)}°` : `> ${pctToDeg(lo).toFixed(0)}°`}</span>
          </div>
        );
      })}
    </div>
  );
}

type ViewStats = NonNullable<ReturnType<NonNullable<ReturnType<typeof useStore.getState>['dem']>['windowStats']>>;

export default function LeftSidebar() {
  const { t, i18n } = useTranslation();
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const s = useStore(useShallow((st) => { const { anim, hoverD, animCam, highlight, inspection, toast, ...rest } = st; return rest; }));
  const { layers, setLayers, routes, activeId, mode, workspace } = s;
  const route = activeRoute(s);
  const analyses = useAllAnalyses();
  const fileRef = useRef<HTMLInputElement>(null);
  const projRef = useRef<HTMLInputElement>(null);
  const [projName, setProjName] = useState('');
  const [view, setView] = useState<{ stats: ViewStats; bounds: [number, number, number, number] } | null>(null);
  const [reportLang, setReportLang] = useState<Lang>(i18n.language as Lang);
  const elev = (lng: number, lat: number) => s.dem?.elevation(lng, lat) ?? null;

  const onImport = async (files: FileList | null) => {
    if (!files) return;
    for (const f of Array.from(files)) {
      try {
        const rs = await importFile(f);
        if (!rs.length) { s.notify(t('notify.noGeometry', { file: f.name }), 'error'); continue; }
        useStore.getState().addRoutes(rs);
        const big = rs.filter((r) => r.points.length > 400).length;
        s.notify(t('notify.imported', { count: rs.length, file: f.name }) + (big ? t('notify.importBig', { count: big }) : ''));
        mapApi.fitPoints(rs.flatMap((r) => r.points));
      } catch (e) { s.notify(t('notify.importFailed', { msg: (e as Error).message }), 'error'); }
    }
    if (fileRef.current) fileRef.current.value = '';
  };

  const exportAll = (fmt: 'gpx' | 'kml' | 'geojson') => {
    const rs = routes.filter((r) => r.points.length >= 2);
    if (!rs.length) return s.notify(t('notify.noRoutesExport'), 'error');
    if (fmt === 'gpx') download('lustica_routes.gpx', toGPX(rs, elev), 'application/gpx+xml');
    if (fmt === 'kml') download('lustica_routes.kml', toKML(rs, elev), 'application/vnd.google-earth.kml+xml');
    if (fmt === 'geojson') download('lustica_routes.geojson', toGeoJSON(rs, elev, analyses), 'application/geo+json');
  };

  const doSimplify = () => {
    if (!route || route.points.length < 3) return;
    const n0 = route.points.length;
    const f = simplify({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: route.points } }, { tolerance: 0.00005, highQuality: true });
    const pts = (f.geometry as GeoJSON.LineString).coordinates.map((c) => [c[0], c[1]] as LngLat);
    s.editPoints(() => pts);
    s.notify(t('notify.simplified', { from: n0, to: pts.length }));
  };

  const analyzeView = () => {
    const m = mapApi.map; if (!m || !s.dem) return;
    const b = m.getBounds();
    const bounds: [number, number, number, number] = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];
    const res = s.dem.windowStats(...bounds);
    if (!res) { s.notify(t('notify.viewNoOverlap'), 'error'); setView(null); return; }
    setView({ stats: res, bounds });
  };

  const exportAreaReport = () => {
    if (!view) return;
    download(`lustica_terrain_${reportLang}.html`, areaReportHTML(view.stats, view.bounds, reportLang), 'text/html;charset=utf-8');
    s.notify(t('notify.reportReady', { lang: t(`lang.${reportLang}`) }));
  };

  const exportProject = () => {
    const name = projName.trim() || 'lustica_project';
    download(`${safeName(name)}.lustica.json`, JSON.stringify({ app: 'lustica-terrain-gis', version: 1, name, savedAt: new Date().toISOString(), routes, layers, settings: s.settings }, null, 2), 'application/json');
  };
  const importProject = async (files: FileList | null) => {
    const f = files?.[0]; if (!f) return;
    try {
      const j = JSON.parse(await f.text());
      if (!Array.isArray(j.routes)) throw new Error(t('notify.notProject'));
      s.loadProject({ id: 'file', name: j.name ?? f.name, savedAt: Date.now(), routes: j.routes, layers: j.layers, settings: j.settings });
    } catch (e) { s.notify(t('notify.projectOpenFailed', { msg: (e as Error).message }), 'error'); }
    if (projRef.current) projRef.current.value = '';
  };

  const v = view?.stats;
  const layersSec = (
    <Section title={t('layers.title')} icon={<Layers size={13} />}>
          <div className="mb-2 grid grid-cols-2 gap-1.5">
            {(Object.keys(BASEMAPS) as BasemapId[]).map((b) => (
              <button key={b} onClick={() => setLayers({ basemap: b })}
                className={`h-8 rounded-md border px-1 text-[11.5px] font-medium transition-colors ${layers.basemap === b ? 'border-[var(--accent)] bg-[var(--accent-2)]/15 text-[var(--text)]' : 'border-[var(--border)] bg-[var(--panel-2)] text-[var(--muted)] hover:text-[var(--text)]'}`}>
                {t(`layers.basemap.${b}`)}
              </button>
            ))}
          </div>
          {layers.basemap === 'terrain' && <p className="mb-1 text-[11px] text-[var(--faint)]">{t('layers.terrainNote')}</p>}
          <div className="mb-1 mt-2"><Seg value={layers.is3d ? '3d' : '2d'} onChange={(val) => setLayers({ is3d: val === '3d' })} options={[{ value: '2d', label: t('layers.map2d') }, { value: '3d', label: t('layers.terrain3d') }]} /></div>
          {layers.is3d && <Slider label={t('layers.exaggeration')} value={layers.exaggeration} min={1} max={3} step={0.1} onChange={(x) => setLayers({ exaggeration: x })} format={(x) => `${fmtNum(x, 1)}×`} />}
          <Toggle label={t('layers.hillshade')} checked={layers.hillshade} onChange={(x) => setLayers({ hillshade: x })} />
          <Toggle label={t('layers.contours')} checked={layers.contours} onChange={(x) => setLayers({ contours: x })} hint={t('layers.contoursHint')} />
          <Toggle label={t('layers.labels')} checked={layers.labels} onChange={(x) => setLayers({ labels: x })} />
          <Toggle label={t('layers.buildings')} checked={layers.buildings} onChange={(x) => setLayers({ buildings: x })} hint={t('layers.buildingsHint')} />
          <Toggle label={t('layers.coverage')} checked={layers.coverage} onChange={(x) => setLayers({ coverage: x })} />
          <Toggle label={t('layers.slope')} checked={layers.slope} onChange={(x) => setLayers({ slope: x })} hint={t('layers.slopeHint')} />
          {layers.slope && (<>
            <Slider label={t('layers.opacity')} value={layers.slopeOpacity} min={0.1} max={1} step={0.05} onChange={(x) => setLayers({ slopeOpacity: x })} format={(x) => `${Math.round(x * 100)} %`} />
            <SlopeLegend />
          </>)}
        </Section>
  );
  const drawSec = (
    <Section title={t('draw.title')} icon={<PenLine size={13} />}>
          <Seg value={mode} onChange={(m) => s.set({ mode: m })} options={[
            { value: 'select', label: <><MousePointer2 size={12} /> {t('draw.select')}</>, title: t('draw.selectTitle') },
            { value: 'draw', label: <><PenLine size={12} /> {t('draw.draw')}</>, title: t('draw.drawTitle') },
            { value: 'inspect', label: <><Crosshair size={12} /> {t('draw.inspect')}</>, title: t('draw.inspectTitle') },
          ]} />
          <div className="mt-2 flex flex-wrap gap-1">
            <IconBtn title={t('draw.undo')} onClick={s.undo} disabled={!s.past.length}><Undo2 size={15} /></IconBtn>
            <IconBtn title={t('draw.redo')} onClick={s.redo} disabled={!s.future.length}><Redo2 size={15} /></IconBtn>
            <IconBtn title={t('draw.deletePoint')} disabled={s.selectedVertex == null || !route} onClick={() => { const i = s.selectedVertex!; s.editPoints((q) => q.filter((_, k) => k !== i)); s.set({ selectedVertex: null }); }}><Trash2 size={15} /></IconBtn>
            <IconBtn title={t('draw.reverse')} disabled={!route || route.points.length < 2} onClick={() => s.editPoints((q) => [...q].reverse())}><ArrowLeftRight size={15} /></IconBtn>
            <IconBtn title={t('draw.simplify')} disabled={!route || route.points.length < 3} onClick={doSimplify}><Spline size={15} /></IconBtn>
            <IconBtn title={t('draw.clear')} disabled={!route || !route.points.length} onClick={() => s.editPoints(() => [])}><Eraser size={15} /></IconBtn>
            <IconBtn title={t('draw.zoom')} disabled={!route || !route.points.length} onClick={() => route && mapApi.fitPoints(route.points)}><Locate size={15} /></IconBtn>
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-[var(--faint)]">
            {mode === 'draw' ? t('draw.helpDraw') : mode === 'inspect' ? t('draw.helpInspect') : t('draw.helpSelect')}
          </p>
          {route && route.points.length > 400 && <p className="mt-1 text-[11px] text-[var(--warn)]">{t('draw.tooMany', { count: route.points.length })}</p>}
        </Section>
  );
  const routesSec = (
    <Section title={t('routes.title', { n: routes.length })} icon={<RouteIcon size={13} />}
          right={<button title={t('routes.new')} aria-label={t('routes.new')} onClick={() => { s.newRoute(); s.set({ mode: 'draw' }); }} className="grid h-6 w-6 place-items-center rounded text-[var(--muted)] hover:bg-[var(--panel-3)] hover:text-[var(--text)]"><Plus size={14} /></button>}>
          {!routes.length && <Empty>{t('routes.empty')}</Empty>}
          <div className="flex flex-col gap-1">
            {routes.map((r) => {
              const a = analyses.get(r.id);
              const active = r.id === activeId;
              return (
                <div key={r.id} onClick={() => s.set({ activeId: r.id, selectedVertex: null, highlight: null })}
                  className={`group flex cursor-pointer items-center gap-2 rounded-md border px-2 py-1.5 ${active ? 'border-[var(--accent)]/60 bg-[var(--accent-2)]/10' : 'border-transparent hover:bg-[var(--panel-2)]'}`}>
                  <input type="checkbox" title={t('routes.includeCompare')} aria-label={t('routes.includeCompare')} checked={s.compareIds.includes(r.id)} onClick={(e) => e.stopPropagation()}
                    onChange={(e) => s.set({ compareIds: e.target.checked ? [...s.compareIds, r.id] : s.compareIds.filter((x) => x !== r.id) })} className="h-3 w-3 accent-[var(--accent)]" />
                  <span className="h-3 w-1.5 shrink-0 rounded-full" style={{ background: r.color }} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[12.5px] font-medium">{r.name}</div>
                    <div className="num truncate text-[10.5px] text-[var(--muted)]">
                      {r.points.length < 2 ? t('routes.points', { count: r.points.length }) : `${fmtDist(pathLength(r.points))}${a ? ` · ↑${fmtNum(a.gain)} m · ↓${fmtNum(a.loss)} m` : ''}`}
                    </div>
                  </div>
                  <div className="flex opacity-60 group-hover:opacity-100">
                    <IconBtn className="!h-6 !w-6" title={r.visible ? t('routes.hide') : t('routes.show')} onClick={(e) => { e.stopPropagation(); s.updateMeta(r.id, { visible: !r.visible }); }}>{r.visible ? <Eye size={13} /> : <EyeOff size={13} />}</IconBtn>
                    <IconBtn className="!h-6 !w-6" title={t('routes.duplicate')} onClick={(e) => { e.stopPropagation(); s.duplicateRoute(r.id); }}><Copy size={13} /></IconBtn>
                    <IconBtn className="!h-6 !w-6 hover:!text-[var(--bad)]" title={t('routes.delete')} onClick={(e) => { e.stopPropagation(); if (confirm(t('routes.confirmDelete', { name: r.name }))) s.deleteRoute(r.id); }}><Trash2 size={13} /></IconBtn>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="mt-2 grid grid-cols-2 gap-1.5">
            <Btn onClick={() => { s.newRoute(); s.set({ mode: 'draw' }); }}><Plus size={13} /> {t('routes.new')}</Btn>
            <Btn onClick={() => fileRef.current?.click()}><Upload size={13} /> {t('routes.import')}</Btn>
          </div>
          <input ref={fileRef} type="file" multiple accept=".gpx,.kml,.geojson,.json" className="hidden" onChange={(e) => onImport(e.target.files)} />
          {routes.length > 0 && (
            <div className="mt-2 flex flex-wrap items-center gap-1 text-[11px] text-[var(--muted)]">
              <Download size={12} /> {t('routes.exportAll')}
              <Btn size="sm" variant="ghost" onClick={() => exportAll('gpx')}>GPX</Btn>
              <Btn size="sm" variant="ghost" onClick={() => exportAll('kml')}>KML</Btn>
              <Btn size="sm" variant="ghost" onClick={() => exportAll('geojson')}>GeoJSON</Btn>
            </div>
          )}
          {routes.length > 1 && <p className="mt-1 text-[10.5px] text-[var(--faint)]">{t('routes.compareHint')}</p>}
        </Section>
  );
  const terrainSec = (
    <Section title={t('terrain.title')} icon={<Mountain size={13} />}>
          <div className="grid grid-cols-2 gap-1.5">
            <Btn onClick={() => mapApi.map?.flyTo({ center: LUSTICA_VIEW.center, zoom: LUSTICA_VIEW.zoom, pitch: layers.is3d ? 50 : 0, bearing: 0, duration: 1200 })}><Locate size={13} /> {t('terrain.peninsula')}</Btn>
            <Btn title={t('terrain.highPointTitle')} onClick={() => { mapApi.flyTo(LUSTICA_HIGHPOINT.lngLat, 15); const d = s.dem; const p = LUSTICA_HIGHPOINT.lngLat; if (d) s.set({ inspection: { lngLat: p, elevation: d.elevation(p[0], p[1]), slopePct: d.slopeAt(p[0], p[1]), aspect: d.aspectAt(p[0], p[1]) } }); }}><Mountain size={13} /> {t('terrain.highPoint')}</Btn>
          </div>
          <Btn className="mt-1.5 w-full" onClick={analyzeView} disabled={!s.dem}><ScanSearch size={13} /> {t('terrain.analyseView')}</Btn>
          {v && view && (
            <div className="mt-2 rounded-md border border-[var(--border)] bg-[var(--panel-2)] p-2.5" data-testid="view-stats">
              <Row k={t('terrain.areaAnalysed')} v={`${fmtNum((v.cells * v.cellAreaM2) / 1e6, 2)} km²`} />
              <Row k={t('terrain.landCells')} v={`${fmtNum(v.landCells)} / ${fmtNum(v.cells)}`} />
              <Row k={t('terrain.highest')} v={<button className="hover:text-[var(--accent)]" onClick={() => mapApi.flyTo(v.maxAt, 15)}>{fmtM(v.maxE, 1)} ↗</button>} />
              <Row k={t('terrain.lowest')} v={fmtM(v.minE, 1)} />
              <Row k={t('terrain.meanElevation')} v={fmtM(v.meanE, 1)} />
              <Row k={t('terrain.meanSlope')} v={`${fmtNum(v.meanSlope, 1)} % (${fmtNum(pctToDeg(v.meanSlope), 1)}°)`} />
              <Row k={t('terrain.maxSlope')} v={`${fmtNum(v.maxSlope)} % (${fmtNum(pctToDeg(v.maxSlope))}°)`} />
              <div className="mt-2 flex h-2.5 overflow-hidden rounded-sm">
                {v.hist.map((n, i) => <div key={i} title={`${t(`slopeClass.${SLOPE_CLASSES[i].id}`)}: ${fmtNum((n / Math.max(1, v.landCells)) * 100, 1)} %`} style={{ width: `${(n / Math.max(1, v.landCells)) * 100}%`, background: SLOPE_CLASSES[i].color }} />)}
              </div>
              <div className="mt-1 text-[10.5px] text-[var(--faint)]">{t('terrain.histCaption')}</div>
              <div className="mt-2 flex items-center gap-1.5">
                <Btn size="sm" className="flex-1" onClick={exportAreaReport}><FileText size={12} /> {t('terrain.exportSummary')}</Btn>
                <ReportLangPicker value={reportLang} onChange={setReportLang} />
              </div>
            </div>
          )}
          <div className="mt-3 text-[11px] font-medium text-[var(--muted)]">{t('terrain.params')}</div>
          <Slider label={t('terrain.gradientWindow')} value={s.settings.gradientWindow} min={20} max={200} step={10} onChange={(x) => s.setSettings({ gradientWindow: x })} format={(x) => `${x} m`} />
          <Slider label={t('terrain.ascentThreshold')} value={s.settings.ascentThreshold} min={0} max={10} step={0.5} onChange={(x) => s.setSettings({ ascentThreshold: x })} format={(x) => (x ? `${fmtNum(x, x % 1 ? 1 : 0)} m` : t('terrain.off'))} />
          <div className="mt-1.5 text-[11px] text-[var(--muted)]">{t('terrain.coloring')}</div>
          <div className="mt-1"><Seg size="sm" value={layers.routeColoring} onChange={(x) => setLayers({ routeColoring: x })} options={[{ value: 'gradient', label: t('terrain.byGradient') }, { value: 'solid', label: t('terrain.solid') }]} /></div>
        </Section>
  );
  const datasetSec = (
    <Section title={t('dataset.title')} icon={<Database size={13} />} defaultOpen={false}>
          {s.dem ? (<>
            <Row k={t('dataset.source')} v="Copernicus GLO-30" />
            <Row k={t('dataset.modelType')} v={t('dataset.dsm')} title={t('dataset.dsmLong')} />
            <Row k={t('dataset.resolution')} v={t('dataset.resolutionValue')} />
            <Row k={t('dataset.datum')} v="EGM2008" />
            <Row k={t('dataset.grid')} v={`${s.dem.w} × ${s.dem.h}`} />
            <Row k={t('dataset.extent')} v={`${fmtNum(s.dem.west, 2)}–${fmtNum(s.dem.meta.east, 2)}° ${t('dir.E')}`} />
            <Row k="" v={`${fmtNum(s.dem.meta.south, 2)}–${fmtNum(s.dem.north, 2)}° ${t('dir.N')}`} />
            <Row k={t('dataset.range')} v={`${fmtNum(s.dem.meta.min)} – ${fmtNum(s.dem.meta.max)} m`} />
            <a href={DEM_URL} download="lustica_copernicus_glo30.tif" className="mt-2 flex h-8 items-center justify-center gap-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--panel-3)] text-xs font-medium hover:bg-[#222c3b]"><FileDown size={13} /> {t('dataset.download')}</a>
            <p className="mt-2 text-[10.5px] leading-relaxed text-[var(--faint)]">{t('dataset.note')}</p>
          </>) : <p className="text-[11px] text-[var(--muted)]">{s.demError ?? t('dataset.loading')}</p>}
        </Section>
  );
  const projectsSec = (
    <Section title={t('projects.title')} icon={<FolderOpen size={13} />}>
          <div className="flex gap-1.5">
            <input value={projName} onChange={(e) => setProjName(e.target.value)} placeholder={t('projects.namePlaceholder')} aria-label={t('projects.namePlaceholder')}
              className="h-8 min-w-0 flex-1 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2 text-xs outline-none focus:border-[var(--accent)]" />
            <Btn onClick={() => { s.saveProject(projName.trim() || t('projects.defaultName', { date: dateTime(Date.now()) })); }} title={t('projects.saveTitle')}><Save size={13} /> {t('common.save')}</Btn>
          </div>
          <div className="mt-2 flex flex-col gap-1">
            {s.projects.map((p) => (
              <div key={p.id} className="group flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-[var(--panel-2)]">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[12px]">{p.name}</div>
                  <div className="text-[10.5px] text-[var(--faint)]">{t('projects.routesCount', { count: p.routes.length })} · {dateTime(p.savedAt)}</div>
                </div>
                <Btn size="sm" variant="ghost" onClick={() => { s.loadProject(p); setProjName(p.name); }}>{t('common.open')}</Btn>
                <IconBtn className="!h-6 !w-6 opacity-50 group-hover:opacity-100 hover:!text-[var(--bad)]" title={t('projects.deleteTitle')} onClick={() => confirm(t('projects.confirmDelete', { name: p.name })) && s.deleteProject(p.id)}><Trash2 size={12} /></IconBtn>
              </div>
            ))}
            {!s.projects.length && <p className="text-[11px] text-[var(--faint)]">{t('projects.none')}</p>}
          </div>
          <div className="mt-2 grid grid-cols-2 gap-1.5">
            <Btn size="sm" onClick={exportProject}><FileDown size={12} /> {t('projects.exportFile')}</Btn>
            <Btn size="sm" onClick={() => projRef.current?.click()}><FileUp size={12} /> {t('projects.openFile')}</Btn>
          </div>
          <input ref={projRef} type="file" accept=".json" className="hidden" onChange={(e) => importProject(e.target.files)} />
        </Section>
  );
  return (
    <aside className="flex h-full w-[304px] shrink-0 flex-col border-r border-[var(--border)] bg-[var(--panel)]">
      <div className="border-b border-[var(--border)] px-3.5 py-3">
        <div className="flex items-center gap-2.5">
          <div className="grid h-8 w-8 place-items-center rounded-lg bg-[var(--accent-2)]/20 text-[var(--accent)]"><Triangle size={16} fill="currentColor" /></div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-[13.5px] font-semibold tracking-tight">{t('app.title')}</div>
            <div className="truncate text-[10.5px] text-[var(--muted)]">{t('app.subtitle')}</div>
          </div>
          <span title={s.demError ?? (s.dem ? t('app.demLoaded') : t('app.demLoading'))} data-dem={s.dem ? 'ok' : s.demError ? 'error' : 'loading'}
            className={`h-2 w-2 shrink-0 rounded-full ${s.dem ? 'bg-[var(--good)]' : s.demError ? 'bg-[var(--bad)]' : 'animate-pulse bg-[var(--warn)]'}`} />
        </div>
        <div className="mt-2.5 flex items-center justify-between gap-2">
          <div className="w-[170px]"><Seg size="sm" value={workspace} onChange={(w) => s.set({ workspace: w })} options={[{ value: 'terrain', label: t('workspace.terrain') }, { value: 'train', label: t('workspace.train') }]} /></div>
          <LanguageSwitcher />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto">
        {workspace === 'train'
          ? <>{<RoadTrainPanel />}{drawSec}{routesSec}{layersSec}{projectsSec}</>
          : <>{layersSec}{drawSec}{routesSec}{terrainSec}{datasetSec}{projectsSec}</>}
      </div>
    </aside>
  );
}
