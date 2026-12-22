// Bilingual printable reports (standalone HTML; "Print → Save as PDF" in any browser).
// The report language is chosen independently of the interface language.
import i18n, { langInfo, type Lang } from '../i18n';
import { num, dateTime, tMsg } from '../i18n/format';
import { SLOPE_CLASSES, pctToDeg } from '../config';
import type { Route, RouteAnalysis, AnalysisSettings } from './analysis';
import { fmtDist, fmtDuration, fmtM, fmtPct, fmtCoord } from './geo';
import { vehicleText, type TrainAnalysis, type TrainStop, type Vehicle, type TrainSettings, type TrainPhase } from './roadtrain';

const esc = (s: string) => s.replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]!));

const CSS = `
*{box-sizing:border-box}body{font:13px/1.5 Inter,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#1b2430;margin:0;background:#fff}
main{max-width:820px;margin:0 auto;padding:36px 32px 48px}h1{font-size:22px;margin:0 0 2px}h2{font-size:15px;margin:28px 0 8px;padding-bottom:4px;border-bottom:1px solid #d9dee5}
.sub{color:#5b6778;font-size:12px}.grid{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-top:14px}.kpi{border:1px solid #d9dee5;border-radius:8px;padding:8px 10px}
.kpi b{display:block;font-size:16px}.kpi span{font-size:10.5px;text-transform:uppercase;letter-spacing:.06em;color:#5b6778}table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}
td,th{padding:5px 8px;border-bottom:1px solid #eceff3;text-align:left;vertical-align:top}th{font-weight:600;color:#5b6778;font-size:11.5px}td.r,th.r{text-align:right}
.sw{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:6px;vertical-align:-1px}.note{background:#f5f7fa;border:1px solid #e1e6ec;border-radius:8px;padding:10px 12px;color:#3a4555;font-size:12px}
.warn{background:#fff6e6;border-color:#f0d29a}footer{margin-top:28px;color:#7a8594;font-size:10.5px}button{font:inherit;padding:6px 12px;border-radius:6px;border:1px solid #c4ccd6;background:#fff;cursor:pointer}
@media print{button{display:none}main{padding:0}h2{break-after:avoid}table,svg{break-inside:avoid}}`;

function page(lang: Lang, title: string, body: string): string {
  const t = i18n.getFixedT(lang);
  return `<!doctype html><html lang="${langInfo(lang).htmlLang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>${CSS}</style></head>
<body><main><div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px"><div><h1>${esc(title)}</h1><div class="sub">${esc(t('report.generated', { date: dateTime(Date.now(), lang) }))}</div></div><button onclick="window.print()">${esc(t('report.print'))}</button></div>
${body}<footer>${esc(t('report.attribution'))}</footer></main></body></html>`;
}

function profileSvg(a: RouteAnalysis, lang: Lang): string {
  const t = i18n.getFixedT(lang);
  const W = 760, H = 230, L = 58, R = 14, T = 14, B = 34;
  const n = a.samples.length, step = Math.max(1, Math.ceil(n / 500));
  const pts = a.samples.filter((_, i) => i % step === 0 || i === n - 1);
  const lo = Math.floor((a.minE - 5) / 10) * 10, hi = Math.ceil((a.maxE + 5) / 10) * 10;
  const x = (d: number) => L + (d / a.distance) * (W - L - R);
  const y = (e: number) => T + (1 - (e - lo) / (hi - lo || 1)) * (H - T - B);
  const line = pts.map((p) => `${x(p.d).toFixed(1)},${y(p.e).toFixed(1)}`).join(' ');
  const area = `${x(0)},${y(lo)} ${line} ${x(a.distance)},${y(lo)}`;
  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => lo + f * (hi - lo));
  const xTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * a.distance);
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="${esc(t('report.profile'))}" style="font-size:10.5px;font-family:inherit">
${yTicks.map((v) => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="#eceff3"/><text x="${L - 6}" y="${y(v) + 3.5}" text-anchor="end" fill="#5b6778">${num(v, 0, lang)} m</text>`).join('')}
${xTicks.map((v) => `<text x="${x(v)}" y="${H - 14}" text-anchor="middle" fill="#5b6778">${fmtDist(v, lang)}</text>`).join('')}
<polygon points="${area}" fill="#2f9fe8" fill-opacity="0.18"/><polyline points="${line}" fill="none" stroke="#1f6fb2" stroke-width="1.6"/>
<circle cx="${x(a.maxD)}" cy="${y(a.maxE)}" r="3" fill="#1b2430"/><text x="${x(a.maxD)}" y="${y(a.maxE) - 6}" text-anchor="middle" fill="#1b2430">▲ ${num(a.maxE, 0, lang)} m</text></svg>`;
}

const kpi = (label: string, value: string) => `<div class="kpi"><span>${esc(label)}</span><b>${esc(value)}</b></div>`;
const rows = (pairs: [string, string][]) => `<table>${pairs.map(([k, v]) => `<tr><td>${esc(k)}</td><td class="r">${esc(v)}</td></tr>`).join('')}</table>`;
const pctDeg = (pct: number, lang: Lang, d = 1) => `${num(pct, d, lang)} % (${num(pctToDeg(pct), d, lang)}°)`;

export function routeReportHTML(route: Route, a: RouteAnalysis, settings: AnalysisSettings, lang: Lang): string {
  const t = i18n.getFixedT(lang);
  const steepLen = a.classDist.slice(3).reduce((s, d) => s + d, 0);
  const classRows = a.classDist.map((d, i) => {
    if (d <= 0) return '';
    const c = SLOPE_CLASSES[i], lo = i === 0 ? 0 : SLOPE_CLASSES[i - 1].max;
    return `<tr><td><span class="sw" style="background:${c.color}"></span>${esc(t(`slopeClass.${c.id}`))}</td><td>${isFinite(c.max) ? `${lo}–${c.max} %` : `&gt; ${lo} %`}</td><td class="r">${fmtDist(d, lang)}</td><td class="r">${num((d / a.distance) * 100, 0, lang)} %</td></tr>`;
  }).join('');
  const steepRows = a.steepSections.map((s) => `<tr><td>${fmtDist(s.d0, lang)} – ${fmtDist(s.d1, lang)}</td><td class="r">${fmtPct(s.avgPct, 0, lang)}</td><td class="r">${s.dh > 0 ? '+' : ''}${num(s.dh, 0, lang)} m</td></tr>`).join('');
  const body = `
<h2>${esc(t('report.summary'))}</h2>
<table><tr><td>${esc(t('report.route'))}</td><td><b>${esc(route.name)}</b></td></tr>${route.description ? `<tr><td>${esc(t('report.description'))}</td><td>${esc(route.description)}</td></tr>` : ''}
<tr><td>${esc(t('report.coordinates'))}</td><td>${esc(t('elev.start'))}: ${esc(fmtCoord(route.points[0], lang))}<br>${esc(t('elev.finish'))}: ${esc(fmtCoord(route.points[route.points.length - 1], lang))}</td></tr></table>
<div class="grid">${kpi(t('grad.distance'), fmtDist(a.distance, lang))}${kpi(t('elev.gain'), `↑ ${num(a.gain, 0, lang)} m`)}${kpi(t('elev.loss'), `↓ ${num(a.loss, 0, lang)} m`)}${kpi(t('compare.difficulty'), t(`difficulty.${a.difficulty.level}`))}</div>
<h2>${esc(t('report.profile'))}</h2>${profileSvg(a, lang)}
<h2>${esc(t('report.elevation'))}</h2>${rows([
    [t('elev.start'), fmtM(a.startE, 1, lang)], [t('elev.finish'), fmtM(a.endE, 1, lang)],
    [t('elev.lowest'), `${fmtM(a.minE, 1, lang)} (${t('elev.at', { d: fmtDist(a.minD, lang) })})`],
    [t('elev.highest'), `${fmtM(a.maxE, 1, lang)} (${t('elev.at', { d: fmtDist(a.maxD, lang) })})`],
    [t('elev.net'), `${a.netDiff >= 0 ? '+' : ''}${fmtM(a.netDiff, 1, lang)}`], [t('elev.range'), fmtM(a.range, 1, lang)],
    [t('elev.gain'), `${fmtM(a.gain, 0, lang)} (${t('elev.raw', { v: fmtM(a.gainRaw, 0, lang) })})`],
    [t('elev.loss'), `${fmtM(a.loss, 0, lang)} (${t('elev.raw', { v: fmtM(a.lossRaw, 0, lang) })})`],
  ])}<p class="note">${esc(t('elev.explain'))}</p>
<h2>${esc(t('report.gradient'))}</h2>${rows([
    [t('grad.distance'), fmtDist(a.distance, lang)], [t('grad.distance3d'), fmtDist(a.distance3d, lang)], [t('grad.beeline'), fmtDist(a.beeline, lang)],
    [t('grad.avgNet'), fmtPct(a.avgNetGradient, 1, lang)], [t('grad.avgAbs'), `${num(a.avgAbsGradient, 1, lang)} %`],
    [t('grad.avgUp'), fmtPct(a.avgUphill, 1, lang)], [t('grad.avgDown'), fmtPct(a.avgDownhill, 1, lang)],
    [t('grad.maxUp', { w: a.window }), `${fmtPct(a.maxUp.pct, 1, lang)} · ${num(pctToDeg(a.maxUp.pct), 1, lang)}°`],
    [t('grad.maxDown', { w: a.window }), `${fmtPct(a.maxDown.pct, 1, lang)} · ${num(pctToDeg(a.maxDown.pct), 1, lang)}°`],
  ])}
<h2>${esc(t('report.slopeDist'))}</h2><table><tr><th>${esc(t('report.class'))}</th><th>${esc(t('report.range'))}</th><th class="r">${esc(t('compare.distance'))}</th><th class="r">${esc(t('report.share'))}</th></tr>${classRows}</table>
<h2>${esc(t('report.steepest'))}</h2>${a.steepSections.length ? `<table><tr><th>${esc(t('report.section'))}</th><th class="r">${esc(t('report.avgGradient'))}</th><th class="r">${esc(t('report.dh'))}</th></tr>${steepRows}</table>` : `<p>${esc(t('slope.noSteep'))}</p>`}
<h2>${esc(t('report.timeDifficulty'))}</h2>${rows([
    [t('time.tobler'), fmtDuration(a.time.tobler)], [t('time.toblerOff'), fmtDuration(a.time.toblerOffPath)], [t('time.naismith'), fmtDuration(a.time.naismith)],
    [t('compare.difficulty'), `${t(`difficulty.${a.difficulty.level}`)} — ${a.difficulty.reasons.map((r) => tMsg(r, lang)).join('; ')}`],
  ])}
<h2>${esc(t('report.env'))}</h2><p>${esc(t('report.envText', { mean: pctDeg(a.terrainSlopeMean, lang), max: pctDeg(a.terrainSlopeMax, lang, 0), steepShare: `${num((steepLen / a.distance) * 100, 0, lang)} %` }))}${a.steepSections.length ? '' : ' ' + esc(t('report.envNoSteep'))}</p>
<p>${esc(t('terrainInfo.note'))}</p>
<h2>${esc(t('report.method'))}</h2><p>${esc(t('report.methodText', { step: num(a.step, 1, lang), w: a.window, t: num(settings.ascentThreshold, 1, lang) }))}</p>
<h2>${esc(t('report.disclaimerTitle'))}</h2><p class="note warn">${esc(t('report.disclaimer'))}</p>`;
  return page(lang, `${t('report.docTitle')}: ${route.name}`, body);
}

export interface AreaStats {
  cells: number; landCells: number; minE: number; maxE: number; meanE: number; meanSlope: number; maxSlope: number; hist: number[]; cellAreaM2: number;
}

export function areaReportHTML(s: AreaStats, bounds: [number, number, number, number], lang: Lang): string {
  const t = i18n.getFixedT(lang);
  const land = Math.max(1, s.landCells);
  const steepShare = s.hist.slice(4).reduce((a, b) => a + b, 0) / land;
  const histRows = s.hist.map((n, i) => {
    const c = SLOPE_CLASSES[i], lo = i === 0 ? 0 : SLOPE_CLASSES[i - 1].max;
    return `<tr><td><span class="sw" style="background:${c.color}"></span>${esc(t(`slopeClass.${c.id}`))}</td><td>${isFinite(c.max) ? `${lo}–${c.max} %` : `&gt; ${lo} %`}</td><td class="r">${num((n * s.cellAreaM2) / 1e6, 2, lang)} km²</td><td class="r">${num((n / land) * 100, 1, lang)} %</td></tr>`;
  }).join('');
  const [w, so, e, n] = bounds;
  const body = `
<h2>${esc(t('report.summary'))}</h2>${rows([
    [t('report.bounds'), `${num(so, 4, lang)}–${num(n, 4, lang)}° ${t('dir.N')}, ${num(w, 4, lang)}–${num(e, 4, lang)}° ${t('dir.E')}`],
    [t('terrain.areaAnalysed'), `${num((s.cells * s.cellAreaM2) / 1e6, 2, lang)} km²`],
    [t('terrain.landCells'), `${num(s.landCells, 0, lang)} / ${num(s.cells, 0, lang)}`],
    [t('terrain.highest'), fmtM(s.maxE, 1, lang)], [t('terrain.lowest'), fmtM(s.minE, 1, lang)],
    [t('terrain.meanElevation'), fmtM(s.meanE, 1, lang)], [t('terrain.meanSlope'), pctDeg(s.meanSlope, lang)], [t('terrain.maxSlope'), pctDeg(s.maxSlope, lang, 0)],
  ])}
<h2>${esc(t('report.slopeShare'))}</h2><table><tr><th>${esc(t('report.class'))}</th><th>${esc(t('report.range'))}</th><th class="r">${esc(t('report.area'))}</th><th class="r">${esc(t('report.share'))}</th></tr>${histRows}</table>
<h2>${esc(t('report.env'))}</h2><p>${esc(t('report.areaEnvText', { mean: pctDeg(s.meanSlope, lang), steepShare: `${num(steepShare * 100, 0, lang)} %` }))}</p>
<h2>${esc(t('report.disclaimerTitle'))}</h2><p class="note warn">${esc(t('report.disclaimer'))}</p>`;
  return page(lang, t('report.areaTitle'), body);
}

// ---------- road-train feasibility report ----------

export function stopName(s: TrainStop, lang: string): string {
  return s.name ?? i18n.getFixedT(lang)(s.nameKey ?? '');
}

export function trainReportHTML(phase: TrainPhase, _route: Route, a: RouteAnalysis, ta: TrainAnalysis, stops: TrainStop[], veh: Vehicle, ts: TrainSettings, lang: Lang): string {
  const t = i18n.getFixedT(lang);
  const nameOf = (id: string) => { const s = stops.find((x) => x.id === id); return s ? stopName(s, lang) : id; };
  const issueTxt = (x: TrainAnalysis['issues'][number]) => {
    if (x.kind === 'grade') return t('train.feas.issue.grade', { v: `${num(x.value, 1, lang)} %`, lim: `${num(x.limit, 1, lang)} %` });
    if (x.kind === 'radius') return t('train.feas.issue.radius', { v: `${num(x.value, 1, lang)} m`, lim: `${num(x.limit, 1, lang)} m` });
    if (x.kind === 'hairpin') return t('train.feas.issue.hairpin', { v: `${num(x.value, 0, lang)}°` });
    if (x.kind === 'width') return t('train.feas.issue.width', { v: `${num(x.value, 1, lang)} m`, lim: `${num(x.limit, 1, lang)} m` });
    return t('train.feas.issue.offRoute', { name: nameOf(x.stopId ?? ''), v: `${num(x.value, 0, lang)} m` });
  };
  const stationRows = stops.map((s, i) => `<tr><td>${i + 1}</td><td>${esc(stopName(s, lang))}</td><td>${esc(t(`train.kind.${s.kind}`))}</td><td>${s.lngLat ? esc(fmtCoord(s.lngLat, lang)) : '—'}</td><td>${esc(t(`train.status.${s.status}`))}</td></tr>`).join('');
  const legRows = ta.legs.map((l) => `<tr><td>${esc(nameOf(l.fromId))}</td><td>${esc(nameOf(l.toId))}</td><td class="r">${fmtDist(l.dist, lang)}</td><td class="r">${fmtDuration(l.timeS / 3600)}</td><td class="r">↑${num(l.gain, 0, lang)} / ↓${num(l.loss, 0, lang)} m</td><td class="r">${fmtPct(l.maxUp, 0, lang)} / ${fmtPct(l.maxDown, 0, lang)}</td></tr>`).join('');
  const issueRows = ta.issues.map((x) => `<tr><td>${fmtDist(x.d0, lang)}${x.d1 > x.d0 ? ` – ${fmtDist(x.d1, lang)}` : ''}</td><td>${esc(issueTxt(x))}</td></tr>`).join('');
  const body = `
<h2>${esc(t('report.summary'))}</h2>${rows([
    [t('train.network.phase'), t(`train.phase.${phase.id}`)],
    [t('trainReport.vehicle'), `${vehicleText(veh, t, 'name')}${veh.verified ? '' : ` — ${t('train.vehicle.unverified')}`}`],
    [t('train.feas.verdict.' + ta.verdict), ta.reasons.map((r) => tMsg(r, lang)).join(' · ')],
  ])}
<div class="grid">${kpi(t('train.feas.oneWay'), fmtDist(ta.oneWay, lang))}${kpi(t('train.feas.roundTime'), fmtDuration(ta.roundTripS / 3600))}${kpi(t('train.feas.maxGrade'), `${fmtPct(ta.maxUp, 1, lang)} / ${num(veh.maxGradePct, 1, lang)} %`)}${kpi(t('train.feas.minRadius'), `${isFinite(ta.minRadius.r) ? num(ta.minRadius.r, 1, lang) : '∞'} / ${num(veh.minTurnRadiusM, 1, lang)} m`)}</div>
<h2>${esc(t('report.profile'))}</h2>${profileSvg(a, lang)}
<h2>${esc(t('trainReport.stations'))}</h2><table><tr><th>#</th><th>${esc(t('train.name'))}</th><th>${esc(t('train.kindLabel'))}</th><th>${esc(t('report.coordinates'))}</th><th>${esc(t('trainReport.status'))}</th></tr>${stationRows}</table>
<h2>${esc(t('train.feas.legs'))}</h2>${ta.legs.length ? `<table><tr><th>${esc(t('train.feas.from'))}</th><th>${esc(t('train.feas.to'))}</th><th class="r">${esc(t('train.feas.dist'))}</th><th class="r">${esc(t('train.feas.time'))}</th><th class="r">${esc(t('elev.gain'))} / ${esc(t('elev.loss'))}</th><th class="r">${esc(t('compare.maxUp'))} / ${esc(t('compare.maxDown'))}</th></tr>${legRows}</table>` : `<p>${esc(t('train.needTwo'))}</p>`}
<h2>${esc(t('train.feas.issues'))}</h2>${ta.issues.length ? `<table>${issueRows}</table>` : `<p>${esc(t('train.feas.noIssues'))}</p>`}
<h2>${esc(t('trainReport.operations'))}</h2>${rows([
    [t('train.feas.roundTrip'), `${fmtDist(ta.roundTrip, lang)} (${t(ta.isLoop ? 'train.feas.loop' : 'train.feas.outBack')})`],
    [t('train.feas.runTime'), fmtDuration(ta.runTimeS / 3600)], [t('train.feas.roundTime'), fmtDuration(ta.roundTripS / 3600)], [t('train.feas.cycle'), fmtDuration(ta.cycleS / 3600)],
    [t('train.ops.trains'), String(ts.trains)], [t('train.feas.headway'), `${num(ta.headwayMin, 0, lang)} min`], [t('train.feas.departures'), num(ta.departuresPerDay, 0, lang)],
    [t('train.feas.seatsHour'), num(ta.seatsPerHour, 0, lang)], [t('train.feas.paxDay'), num(ta.paxPerDay, 0, lang)],
    [t('train.feas.energy'), `${num(ta.energyPerRound, 1, lang)} ${ta.energyUnit}`],
    [t('train.feas.swept'), `${num(ta.sweptWidthAtMin, 1, lang)} m`], [t('train.feas.roadWidth'), phase.roadWidthM != null ? `${num(phase.roadWidthM, 1, lang)} m` : t('train.unknown')],
  ])}
<h2>${esc(t('trainReport.assumptions'))}</h2><p>${esc(t('trainReport.assumptionsText', { a: num(ts.latAccel, 1, lang), steep: ts.steepSpeedKmh, g: ts.steepGradePct, stop: ts.stopPenaltyS, lf: `${num(ts.loadFactor * 100, 0, lang)} %`, crr: num(ts.crr, 3, lang), de: num(ts.driveEff, 2, lang), re: num(ts.regenEff, 2, lang) }))}</p>
<p class="note">${esc(t('train.vehicle.source'))}: ${esc(vehicleText(veh, t, 'source'))}</p>
<h2>${esc(t('trainReport.regulatory'))}</h2><p>${esc(t('trainReport.regText'))}</p>
<h2>${esc(t('report.disclaimerTitle'))}</h2><p class="note warn">${esc(t('trainReport.disclaimer'))} ${esc(t('report.disclaimer'))}</p>`;
  return page(lang, `${t('trainReport.title')}: ${t(`train.phase.${phase.id}`)}`, body);
}
