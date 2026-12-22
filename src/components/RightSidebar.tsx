import { useState } from 'react';
import { AlertTriangle, Info, Download, MapPin, Clock, Gauge, TrendingUp, Mountain, Crosshair, FileText } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useStore } from '../store';
import { useActiveAnalysis, useAllAnalyses } from '../lib/hooks';
import { DIFFICULTY_COLORS } from '../lib/analysis';
import { fmtDist, fmtDuration, fmtM, fmtPct, fmtCoord, fmtNum, compass } from '../lib/geo';
import { tMsg } from '../i18n/format';
import { ROUTE_COLORS, SLOPE_CLASSES, pctToDeg } from '../config';
import { Section, Stat, Row, Empty, Btn } from './ui';
import ReportLangPicker from './ReportLangPicker';
import TrainFeasibility from './TrainFeasibility';
import { download, toGPX, toKML, toGeoJSON, toCSV, safeName } from '../lib/io';
import { routeReportHTML } from '../lib/report';
import { mapApi } from '../lib/mapApi';
import type { Lang } from '../i18n';

export default function RightSidebar() {
  const { t, i18n } = useTranslation();
  const { route, result, a } = useActiveAnalysis();
  const dem = useStore((s) => s.dem);
  const settings = useStore((s) => s.settings);
  const updateMeta = useStore((s) => s.updateMeta);
  const set = useStore((s) => s.set);
  const notify = useStore((s) => s.notify);
  const highlight = useStore((s) => s.highlight);
  const inspection = useStore((s) => s.inspection);
  const analyses = useAllAnalyses();
  const [reportLang, setReportLang] = useState<Lang>(i18n.language as Lang);
  const elev = (lng: number, lat: number) => dem?.elevation(lng, lat) ?? null;

  const focus = (d0: number, d1: number) => {
    if (!a) return;
    set({ highlight: { d0, d1 } });
    mapApi.fitPoints(a.samples.filter((s) => s.d >= d0 && s.d <= d1).map((s) => [s.lng, s.lat]), { padding: 160, maxZoom: 16.5 });
  };
  const degStr = (pct: number, d = 1) => `${fmtNum(pctToDeg(pct), d)}°`;

  return (
    <aside className="flex h-full w-[324px] shrink-0 flex-col border-l border-[var(--border)] bg-[var(--panel)]">
      <div className="border-b border-[var(--border)] px-3.5 py-3">
        <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--muted)]">{t('route.selected')}</div>
      </div>
      <div className="flex-1 overflow-y-auto">
        {!route ? (
          <div className="p-3.5"><Empty>{t('route.empty')}</Empty></div>
        ) : (<>
          <div className="border-b border-[var(--border)] p-3.5">
            <input value={route.name} aria-label={t('report.route')} onChange={(e) => updateMeta(route.id, { name: e.target.value })}
              className="w-full rounded-md border border-transparent bg-transparent px-1 py-0.5 text-[15px] font-semibold outline-none hover:border-[var(--border)] focus:border-[var(--accent)]" />
            <textarea value={route.description} aria-label={t('report.description')} onChange={(e) => updateMeta(route.id, { description: e.target.value })} placeholder={t('route.descPlaceholder')} rows={2}
              className="mt-1 w-full resize-none rounded-md border border-[var(--border)] bg-[var(--bg)] px-2 py-1.5 text-[12px] text-[var(--text)] outline-none placeholder:text-[var(--faint)] focus:border-[var(--accent)]" />
            <div className="mt-2 flex items-center gap-1.5">
              {ROUTE_COLORS.map((c) => (
                <button key={c} title={c} aria-label={c} onClick={() => updateMeta(route.id, { color: c })} className={`h-4 w-4 rounded-full ${route.color === c ? 'ring-2 ring-white ring-offset-2 ring-offset-[var(--panel)]' : ''}`} style={{ background: c }} />
              ))}
              <span className="ml-auto text-[11px] text-[var(--faint)]">{t('routes.points', { count: route.points.length })}</span>
            </div>
          </div>

          {result && !result.ok && (
            <div className="m-3.5 flex gap-2 rounded-md border border-[var(--warn)]/40 bg-[var(--warn)]/10 p-2.5 text-[12px] leading-relaxed text-[#ffd59a]">
              <AlertTriangle size={15} className="mt-0.5 shrink-0" /> <span>{tMsg(result.reason)}</span>
            </div>
          )}
          {!dem && <div className="m-3.5 text-[12px] text-[var(--muted)]">{t('route.loadingDem')}</div>}

          {a && (<>
            <TrainFeasibility />
            <Section title={t('elev.title')} icon={<Mountain size={13} />}>
              <div className="grid grid-cols-2 gap-1.5">
                <Stat label={t('elev.gain')} value={`↑ ${fmtM(a.gain)}`} tone="up" sub={a.gainRaw !== a.gain ? t('elev.raw', { v: fmtM(a.gainRaw) }) : t('elev.cumulative')} title={t('elev.gainTitle')} />
                <Stat label={t('elev.loss')} value={`↓ ${fmtM(a.loss)}`} tone="down" sub={a.lossRaw !== a.loss ? t('elev.raw', { v: fmtM(a.lossRaw) }) : t('elev.cumulative')} />
                <Stat label={t('elev.start')} value={fmtM(a.startE, 1)} />
                <Stat label={t('elev.finish')} value={fmtM(a.endE, 1)} />
                <Stat label={t('elev.lowest')} value={fmtM(a.minE, 1)} sub={t('elev.at', { d: fmtDist(a.minD) })} />
                <Stat label={t('elev.highest')} value={fmtM(a.maxE, 1)} sub={t('elev.at', { d: fmtDist(a.maxD) })} />
              </div>
              <div className="mt-2 rounded-md border border-[var(--border)] bg-[var(--panel-2)] p-2.5">
                <Row k={t('elev.net')} v={<span className={a.netDiff >= 0 ? 'text-[var(--up)]' : 'text-[var(--down)]'}>{a.netDiff >= 0 ? '+' : ''}{fmtM(a.netDiff, 1)}</span>} />
                <Row k={t('elev.range')} v={fmtM(a.range, 1)} />
                <Row k={t('elev.climbing')} v={fmtM(a.gain + a.loss)} />
                <p className="mt-1.5 flex gap-1.5 text-[10.5px] leading-relaxed text-[var(--faint)]"><Info size={12} className="mt-0.5 shrink-0" />{t('elev.explain')}</p>
              </div>
            </Section>

            <Section title={t('grad.title')} icon={<TrendingUp size={13} />}>
              <Row k={t('grad.distance')} v={fmtDist(a.distance)} />
              <Row k={t('grad.distance3d')} v={fmtDist(a.distance3d)} title={t('grad.distance3dTitle')} />
              <Row k={t('grad.beeline')} v={fmtDist(a.beeline)} />
              <div className="my-1.5 h-px bg-[var(--border)]" />
              <Row k={t('grad.avgNet')} v={fmtPct(a.avgNetGradient)} title={t('grad.avgNetTitle')} />
              <Row k={t('grad.avgAbs')} v={`${fmtNum(a.avgAbsGradient, 1)} %`} title={t('grad.avgAbsTitle')} />
              <Row k={t('grad.avgUp')} v={fmtPct(a.avgUphill)} title={t('grad.avgUpTitle')} />
              <Row k={t('grad.avgDown')} v={fmtPct(a.avgDownhill)} />
              <Row k={<button className="text-left hover:text-[var(--accent)]" onClick={() => set({ hoverD: a.maxUp.d })}>{t('grad.maxUp', { w: a.window })} ↗</button>}
                v={<span className="text-[var(--up)]">{fmtPct(a.maxUp.pct)} · {degStr(a.maxUp.pct)}</span>} />
              <Row k={<button className="text-left hover:text-[var(--accent)]" onClick={() => set({ hoverD: a.maxDown.d })}>{t('grad.maxDown', { w: a.window })} ↗</button>}
                v={<span className="text-[var(--down)]">{fmtPct(a.maxDown.pct)} · {degStr(a.maxDown.pct)}</span>} />
              <div className="my-1.5 h-px bg-[var(--border)]" />
              <div className="flex h-2 overflow-hidden rounded-sm">
                <div style={{ width: `${(a.uphillDist / a.distance) * 100}%` }} className="bg-[var(--up)]" />
                <div style={{ width: `${(a.levelDist / a.distance) * 100}%` }} className="bg-[#c9cdd3]" />
                <div style={{ width: `${(a.downhillDist / a.distance) * 100}%` }} className="bg-[var(--down)]" />
              </div>
              <div className="num mt-1 flex justify-between text-[10.5px] text-[var(--muted)]">
                <span>↑ {fmtDist(a.uphillDist)}</span><span>{t('grad.level')} {fmtDist(a.levelDist)}</span><span>↓ {fmtDist(a.downhillDist)}</span>
              </div>
            </Section>

            <Section title={t('slope.title')} icon={<Gauge size={13} />}>
              <div className="text-[11px] text-[var(--muted)]">{t('slope.byClass')}</div>
              <div className="mt-1.5 flex h-2.5 overflow-hidden rounded-sm">
                {a.classDist.map((d, i) => <div key={i} style={{ width: `${(d / a.distance) * 100}%`, background: SLOPE_CLASSES[i].color }} />)}
              </div>
              <div className="mt-2 flex flex-col gap-[3px]">
                {a.classDist.map((d, i) => d > 0 && (
                  <div key={i} className="flex items-center gap-2 text-[11.5px]">
                    <span className="h-2.5 w-2.5 rounded-sm" style={{ background: SLOPE_CLASSES[i].color }} />
                    <span className="flex-1">{t(`slopeClass.${SLOPE_CLASSES[i].id}`)} <span className="text-[var(--faint)]">{i === 0 ? '< 5' : isFinite(SLOPE_CLASSES[i].max) ? `${SLOPE_CLASSES[i - 1].max}–${SLOPE_CLASSES[i].max}` : `> ${SLOPE_CLASSES[i - 1].max}`} %</span></span>
                    <span className="num text-[var(--muted)]">{fmtDist(d)}</span>
                    <span className="num w-10 text-right">{fmtNum((d / a.distance) * 100)} %</span>
                  </div>
                ))}
              </div>
              <div className="mt-3 text-[11px] text-[var(--muted)]">{t('slope.steepest')}</div>
              {!a.steepSections.length && <p className="mt-1 text-[11.5px] text-[var(--faint)]">{t('slope.noSteep')}</p>}
              <div className="mt-1 flex flex-col gap-1">
                {a.steepSections.map((sec, i) => {
                  const on = highlight && highlight.d0 === sec.d0 && highlight.d1 === sec.d1;
                  return (
                    <button key={i} onClick={() => (on ? set({ highlight: null }) : focus(sec.d0, sec.d1))}
                      className={`flex items-center gap-2 rounded-md border px-2 py-1.5 text-left text-[11.5px] ${on ? 'border-[var(--accent)] bg-[var(--accent-2)]/10' : 'border-[var(--border)] bg-[var(--panel-2)] hover:border-[var(--border-strong)]'}`}>
                      <span className={`num w-14 font-semibold ${sec.avgPct > 0 ? 'text-[var(--up)]' : 'text-[var(--down)]'}`}>{fmtPct(sec.avgPct, 0)}</span>
                      <span className="num flex-1 text-[var(--muted)]">{fmtDist(sec.d0)} – {fmtDist(sec.d1)}</span>
                      <span className="num text-[var(--faint)]">{sec.dh > 0 ? '+' : ''}{fmtM(sec.dh)}</span>
                    </button>
                  );
                })}
              </div>
            </Section>

            <Section title={t('time.title')} icon={<Clock size={13} />}>
              <div className="flex items-center gap-2 rounded-md border border-[var(--border)] bg-[var(--panel-2)] p-2.5">
                <div className="flex gap-[3px]">{[0, 1, 2, 3, 4].map((i) => <span key={i} className="h-5 w-1.5 rounded-sm" style={{ background: i <= a.difficulty.level ? DIFFICULTY_COLORS[a.difficulty.level] : '#2a3444' }} />)}</div>
                <div className="flex-1">
                  <div className="text-[14px] font-semibold" style={{ color: DIFFICULTY_COLORS[a.difficulty.level] }}>{t(`difficulty.${a.difficulty.level}`)}</div>
                  <div className="text-[10.5px] text-[var(--muted)]">{a.difficulty.reasons.map((r) => tMsg(r)).join(' · ')}</div>
                </div>
              </div>
              <div className="mt-2">
                <Row k={t('time.tobler')} v={fmtDuration(a.time.tobler)} title={t('time.toblerTitle')} />
                <Row k={t('time.toblerOff')} v={fmtDuration(a.time.toblerOffPath)} />
                <Row k={t('time.naismith')} v={fmtDuration(a.time.naismith)} title={t('time.naismithTitle')} />
              </div>
              <p className="mt-1 text-[10.5px] leading-relaxed text-[var(--faint)]">{t('time.note')}</p>
            </Section>

            <Section title={t('terrainInfo.title')} icon={<MapPin size={13} />}>
              <Row k={t('terrainInfo.meanSlope')} v={`${fmtNum(a.terrainSlopeMean, 1)} % (${degStr(a.terrainSlopeMean)})`} title={t('terrainInfo.meanSlopeTitle')} />
              <Row k={t('terrainInfo.maxSlope')} v={`${fmtNum(a.terrainSlopeMax)} % (${degStr(a.terrainSlopeMax, 0)})`} />
              <Row k={t('elev.start')} v={<span className="text-[11px]">{fmtCoord(route.points[0])}</span>} />
              <Row k={t('elev.finish')} v={<span className="text-[11px]">{fmtCoord(route.points[route.points.length - 1])}</span>} />
              <Row k={t('terrainInfo.samples')} v={t('terrainInfo.samplesValue', { n: a.samples.length, step: fmtNum(a.step, 1) })} />
              <p className="mt-1 text-[10.5px] leading-relaxed text-[var(--faint)]">{t('terrainInfo.note')}</p>
            </Section>

            <Section title={t('export.title')} icon={<Download size={13} />}>
              <div className="grid grid-cols-4 gap-1">
                <Btn size="sm" onClick={() => download(`${safeName(route.name)}.gpx`, toGPX([route], elev), 'application/gpx+xml')}>GPX</Btn>
                <Btn size="sm" onClick={() => download(`${safeName(route.name)}.kml`, toKML([route], elev), 'application/vnd.google-earth.kml+xml')}>KML</Btn>
                <Btn size="sm" onClick={() => download(`${safeName(route.name)}.geojson`, toGeoJSON([route], elev, analyses), 'application/geo+json')}>GeoJSON</Btn>
                <Btn size="sm" onClick={() => download(`${safeName(route.name)}_profile.csv`, toCSV(a), 'text/csv')}>CSV</Btn>
              </div>
              <div className="mt-1.5 flex items-center gap-1.5">
                <Btn size="sm" className="flex-1" title={t('export.reportTitle')} onClick={() => {
                  download(`${safeName(route.name)}_report_${reportLang}.html`, routeReportHTML(route, a, settings, reportLang), 'text/html;charset=utf-8');
                  notify(t('notify.reportReady', { lang: t(`lang.${reportLang}`) }));
                }}><FileText size={12} /> {t('export.report')}</Btn>
                <ReportLangPicker value={reportLang} onChange={setReportLang} />
              </div>
            </Section>
          </>)}
        </>)}

        {inspection && (
          <Section title={t('inspect.title')} icon={<Crosshair size={13} />}>
            <Row k={t('inspect.location')} v={<span className="text-[11px]">{fmtCoord(inspection.lngLat)}</span>} />
            {inspection.elevation == null ? <p className="text-[11.5px] text-[var(--warn)]">{t('inspect.outside')}</p> : (<>
              <Row k={t('inspect.elevation')} v={fmtM(inspection.elevation, 1)} />
              <Row k={t('inspect.slope')} v={`${fmtNum(inspection.slopePct!, 1)} % · ${degStr(inspection.slopePct!)}`} />
              <Row k={t('inspect.slopeClass')} v={t(`slopeClass.${(SLOPE_CLASSES.find((c) => inspection.slopePct! < c.max) ?? SLOPE_CLASSES[6]).id}`)} />
              <Row k={t('inspect.aspect')} v={inspection.aspect != null && inspection.aspect >= 0 ? `${fmtNum(inspection.aspect)}° ${compass(inspection.aspect)}` : t('common.flat')} />
            </>)}
            <Btn size="sm" variant="ghost" className="mt-1" onClick={() => set({ inspection: null })}>{t('common.clear')}</Btn>
          </Section>
        )}
      </div>
    </aside>
  );
}
