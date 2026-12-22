import { useMemo, useRef, useState } from 'react';
import { Area, AreaChart, CartesianGrid, Line, LineChart, ReferenceArea, ReferenceDot, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ChevronDown, ChevronUp, FileImage, FileCode2, FileSpreadsheet, LineChart as LineIcon, Columns3, Network } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import i18n from '../i18n';
import { useStore } from '../store';
import { useActiveAnalysis, useAllAnalyses, gradColor } from '../lib/hooks';
import { DIFFICULTY_COLORS, sampleAt, type RouteAnalysis } from '../lib/analysis';
import { fmtDist, fmtDuration, fmtPct, fmtM, fmtNum } from '../lib/geo';
import { tMsg } from '../i18n/format';
import { pctToDeg as pctToDegSafe } from '../config';
import { download, safeName, svgToPng, toCSV } from '../lib/io';
import { Btn, Seg, Empty } from './ui';
import NetworkPanel from './NetworkPanel';

const AXIS = { stroke: '#3a4555', tick: { fill: '#8592a3', fontSize: 10.5 }, tickLine: false } as const;

function downsample(a: RouteAnalysis, max = 900) {
  const n = a.samples.length, step = Math.max(1, Math.ceil(n / max));
  const out = [];
  for (let i = 0; i < n; i += step) { const s = a.samples[i]; out.push({ km: s.d / 1000, e: s.e, g: s.g }); }
  const last = a.samples[n - 1];
  if (out[out.length - 1].km !== last.d / 1000) out.push({ km: last.d / 1000, e: last.e, g: last.g });
  return out;
}

function TipBox({ active, payload }: any) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return (
    <div className="num rounded-md border border-[var(--border-strong)] bg-[rgba(10,14,19,.95)] px-2.5 py-1.5 text-[11px] shadow-xl">
      <div className="font-semibold text-[var(--text)]">{fmtM(p.e, 1)}</div>
      <div className="text-[var(--muted)]">{i18n.t('panel.atDistance', { d: fmtDist(p.km * 1000) })}</div>
      <div style={{ color: p.g >= 1 ? 'var(--up)' : p.g <= -1 ? 'var(--down)' : 'var(--muted)' }}>{fmtPct(p.g)} · {fmtNum(pctToDegSafe(p.g), 1)}°</div>
    </div>
  );
}

function Profile({ a }: { a: RouteAnalysis }) {
  useTranslation(); // re-render on language change
  const set = useStore((s) => s.set);
  const hoverD = useStore((s) => s.hoverD);
  const highlight = useStore((s) => s.highlight);
  // throttled animation position (≈ 400 updates per route) to keep the chart cheap during playback
  const animTick = useStore((s) => (s.anim.active ? Math.round((s.anim.d / Math.max(1, a.distance)) * 400) : null));
  const animKm = animTick == null ? null : (animTick / 400) * a.distance / 1000;
  const data = useMemo(() => downsample(a), [a]);
  const stops = useMemo(() => data.filter((_, i) => i % Math.max(1, Math.floor(data.length / 160)) === 0).map((p) => ({ o: p.km / (a.distance / 1000), c: gradColor(p.g) })), [data, a]);
  const yMin = Math.floor((a.minE - Math.max(5, (a.maxE - a.minE) * 0.08)) / 10) * 10;
  const yMax = Math.ceil((a.maxE + Math.max(5, (a.maxE - a.minE) * 0.12)) / 10) * 10;
  const onMove = (st: any) => {
    const i = st?.activeTooltipIndex;
    if (i == null || i === '') return;
    const p = data[Number(i)]; if (p) set({ hoverD: p.km * 1000 });
  };
  const hoverKm = hoverD != null ? hoverD / 1000 : null;
  const hs = hoverD != null ? sampleAt(a.samples, hoverD) : null;
  const xDomain: [number, number] = [0, a.distance / 1000];
  const xTick = (v: number) => (a.distance < 2000 ? `${fmtNum(v * 1000)} m` : `${fmtNum(v, v < 10 ? 1 : 0)} km`);

  return (
    <div className="flex h-full min-w-0 flex-1 flex-col" id="profile-charts">
      <div className="relative min-h-0 flex-[3]">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 14, right: 18, left: 4, bottom: 0 }} onMouseMove={onMove} onMouseLeave={() => set({ hoverD: null })}>
            <defs>
              <linearGradient id="profileFill" x1="0" x2="1" y1="0" y2="0">
                {stops.map((s, i) => <stop key={i} offset={s.o} stopColor={s.c} />)}
              </linearGradient>
            </defs>
            <CartesianGrid stroke="#1f2833" vertical={false} />
            <XAxis dataKey="km" type="number" domain={xDomain} {...AXIS} tickFormatter={xTick} hide />
            <YAxis domain={[yMin, yMax]} {...AXIS} width={46} tickFormatter={(v) => `${fmtNum(v)} m`} allowDecimals={false} />
            <Tooltip content={<TipBox />} cursor={{ stroke: '#e4eaf1', strokeWidth: 1, strokeDasharray: '3 3' }} isAnimationActive={false} />
            {highlight && <ReferenceArea x1={highlight.d0 / 1000} x2={highlight.d1 / 1000} fill="#ffffff" fillOpacity={0.08} stroke="#ffffff" strokeOpacity={0.3} />}
            <Area type="linear" dataKey="e" stroke="#e8edf2" strokeWidth={2} fill="url(#profileFill)" fillOpacity={0.6} isAnimationActive={false} activeDot={{ r: 4, fill: '#fff', stroke: '#3fb6ff', strokeWidth: 2 }} />
            <ReferenceDot x={a.maxD / 1000} y={a.maxE} r={3.5} fill="#e4eaf1" stroke="#0a0e13" label={{ value: `▲ ${fmtM(a.maxE)}`, position: 'top', fill: '#e4eaf1', fontSize: 10.5 }} />
            {hoverKm != null && <ReferenceLine x={hoverKm} stroke="#3fb6ff" strokeWidth={1.5} />}
            {animKm != null && <ReferenceLine x={animKm} stroke="#ff8a3d" strokeWidth={2} />}
          </AreaChart>
        </ResponsiveContainer>
        {hs && (
          <div className="num pointer-events-none absolute left-14 top-1 rounded bg-[rgba(10,14,19,.8)] px-2 py-0.5 text-[11px] text-[var(--muted)]">
            <span className="text-[var(--text)]">{fmtDist(hs.d)}</span> · <span className="text-[var(--text)]">{fmtM(hs.e, 1)}</span> · <span style={{ color: hs.g >= 1 ? 'var(--up)' : hs.g <= -1 ? 'var(--down)' : undefined }}>{fmtPct(hs.g)}</span>
          </div>
        )}
      </div>
      <div className="min-h-0 flex-[1.35]">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 4, right: 18, left: 4, bottom: 0 }} onMouseMove={onMove} onMouseLeave={() => set({ hoverD: null })}>
            <defs>
              <linearGradient id="gradSplit" x1="0" x2="0" y1="0" y2="1">
                {(() => { const mx = Math.max(1, ...data.map((d) => d.g)), mn = Math.min(-1, ...data.map((d) => d.g)); const o = mx / (mx - mn); return [<stop key="a" offset={0} stopColor="#ff8a3d" />, <stop key="b" offset={o} stopColor="#ff8a3d" />, <stop key="c" offset={o} stopColor="#4aa8ff" />, <stop key="d" offset={1} stopColor="#4aa8ff" />]; })()}
              </linearGradient>
            </defs>
            <XAxis dataKey="km" type="number" domain={xDomain} {...AXIS} tickFormatter={xTick} height={20} />
            <YAxis {...AXIS} width={46} tickFormatter={(v) => `${fmtNum(v)} %`} allowDecimals={false} />
            <ReferenceLine y={0} stroke="#3a4555" />
            <Tooltip content={<TipBox />} cursor={{ stroke: '#e4eaf1', strokeWidth: 1, strokeDasharray: '3 3' }} isAnimationActive={false} />
            <Area type="linear" dataKey="g" stroke="url(#gradSplit)" strokeWidth={1.5} fill="url(#gradSplit)" fillOpacity={0.35} isAnimationActive={false} baseValue={0} activeDot={false} />
            {hoverKm != null && <ReferenceLine x={hoverKm} stroke="#3fb6ff" strokeWidth={1.5} />}
            {animKm != null && <ReferenceLine x={animKm} stroke="#ff8a3d" strokeWidth={2} />}
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

function Compare() {
  const { t } = useTranslation();
  const routes = useStore((s) => s.routes);
  const compareIds = useStore((s) => s.compareIds);
  const activeId = useStore((s) => s.activeId);
  const analyses = useAllAnalyses();
  const ids = compareIds.length ? compareIds : [];
  const list = routes.filter((r) => ids.includes(r.id)).map((r) => ({ r, a: analyses.get(r.id) ?? null }));
  if (list.length < 1) return <div className="flex flex-1 items-center justify-center p-4"><Empty>{t('panel.compareEmpty')}</Empty></div>;
  const ok = list.filter((x) => x.a) as { r: typeof list[0]['r']; a: RouteAnalysis }[];
  const rows: [string, (a: RouteAnalysis) => string, (a: RouteAnalysis) => number][] = [
    ['distance', (a) => fmtDist(a.distance), (a) => a.distance],
    ['ascent', (a) => fmtM(a.gain), (a) => a.gain],
    ['descent', (a) => fmtM(a.loss), (a) => a.loss],
    ['highest', (a) => fmtM(a.maxE), (a) => a.maxE],
    ['lowest', (a) => fmtM(a.minE), (a) => a.minE],
    ['avgAbs', (a) => `${fmtNum(a.avgAbsGradient, 1)} %`, (a) => a.avgAbsGradient],
    ['maxUp', (a) => fmtPct(a.maxUp.pct, 0), (a) => a.maxUp.pct],
    ['maxDown', (a) => fmtPct(a.maxDown.pct, 0), (a) => -a.maxDown.pct],
    ['time', (a) => fmtDuration(a.time.tobler), (a) => a.time.tobler],
    ['difficulty', (a) => t(`difficulty.${a.difficulty.level}`), (a) => a.difficulty.level],
  ];
  return (
    <div className="flex min-h-0 flex-1 gap-3">
      <div className="relative flex min-w-0 flex-1 flex-col">
        <div className="flex flex-wrap gap-x-3 gap-y-0.5 px-12 pt-0.5 text-[11px] text-[var(--text)]">
          {ok.map(({ r }) => <span key={r.id} className="flex items-center gap-1.5"><span className="h-0.5 w-3.5 rounded" style={{ background: r.color }} />{r.name}</span>)}
        </div>
        <div className="min-h-0 flex-1">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart margin={{ top: 12, right: 18, left: 4, bottom: 0 }}>
            <CartesianGrid stroke="#1f2833" vertical={false} />
            <XAxis dataKey="km" type="number" domain={[0, 'dataMax']} {...AXIS} tickFormatter={(v) => `${fmtNum(v, 1)} km`} allowDuplicatedCategory={false} height={20} />
            <YAxis {...AXIS} width={46} tickFormatter={(v) => `${v} m`} />
            <Tooltip isAnimationActive={false} contentStyle={{ background: 'rgba(10,14,19,.95)', border: '1px solid #2f3a4a', borderRadius: 6, fontSize: 11 }} labelFormatter={(v) => `${fmtNum(Number(v), 2)} km`} formatter={(v: any, n: any) => [fmtM(Number(v), 1), n]} />
            {ok.map(({ r, a }) => (
              <Line key={r.id} data={downsample(a, 500)} dataKey="e" name={r.name} stroke={r.color} strokeWidth={r.id === activeId ? 2.5 : 2} dot={false} isAnimationActive={false} />
            ))}
          </LineChart>
        </ResponsiveContainer>
        </div>
      </div>
      <div className="w-[min(52%,560px)] shrink-0 overflow-auto rounded-md border border-[var(--border)]">
        <table className="num w-full text-[11.5px]">
          <thead className="sticky top-0 bg-[var(--panel-2)]">
            <tr><th className="px-2 py-1.5 text-left font-medium text-[var(--muted)]">{t('panel.metric')}</th>
              {list.map(({ r }) => <th key={r.id} className="px-2 py-1.5 text-right font-medium"><span className="mr-1 inline-block h-2 w-2 rounded-full" style={{ background: r.color }} />{r.name}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map(([label, f, v]) => {
              const vals = ok.map((x) => v(x.a));
              const mx = Math.max(...vals), mn = Math.min(...vals);
              return (
                <tr key={label} className="border-t border-[var(--border)]">
                  <td className="px-2 py-1 text-[var(--muted)]">{t(`compare.${label}`)}</td>
                  {list.map(({ r, a }) => (
                    <td key={r.id} className="px-2 py-1 text-right" style={label === 'difficulty' && a ? { color: DIFFICULTY_COLORS[a.difficulty.level] } : undefined}>
                      {a ? <span className={ok.length > 1 && v(a) === mx && mx !== mn ? 'font-semibold' : ''}>{f(a)}</span> : <span className="text-[var(--faint)]">n/a</span>}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
        <div className="px-2 py-1 text-[10px] text-[var(--faint)]">{t('panel.boldNote')}</div>
      </div>
    </div>
  );
}

export default function BottomPanel() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(() => window.innerWidth > 900);
  const tab = useStore((s) => s.bottomTab);
  const set = useStore((s) => s.set);
  const notify = useStore((s) => s.notify);
  const { route, result, a } = useActiveAnalysis();
  const wrap = useRef<HTMLDivElement>(null);

  const exportImg = async (fmt: 'png' | 'svg') => {
    const svg = wrap.current?.querySelector('#profile-charts svg.recharts-surface') as SVGSVGElement | null;
    if (!svg || !route) return notify(t('notify.noProfile'), 'error');
    if (fmt === 'svg') {
      const c = svg.cloneNode(true) as SVGSVGElement; c.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      download(`${safeName(route.name)}_profile.svg`, new XMLSerializer().serializeToString(c), 'image/svg+xml');
    } else {
      try { download(`${safeName(route.name)}_profile.png`, await svgToPng(svg)); } catch (e) { notify(t('notify.pngFailed', { msg: (e as Error).message }), 'error'); }
    }
  };

  return (
    <div ref={wrap} className={`flex shrink-0 flex-col border-t border-[var(--border)] bg-[var(--panel)] transition-[height] duration-200 ${open ? 'h-[262px]' : 'h-[38px]'}`}>
      <div className="flex h-[38px] shrink-0 items-center gap-3 border-b border-[var(--border)] px-3">
        <div className="w-[330px] min-w-0 shrink-0 whitespace-nowrap max-[900px]:shrink">
          <Seg size="sm" value={tab} onChange={(v) => { set({ bottomTab: v }); setOpen(true); }} options={[
            { value: 'profile', label: <><LineIcon size={12} /> {t('panel.profile')}</> },
            { value: 'compare', label: <><Columns3 size={12} /> {t('panel.compare')}</> },
            { value: 'network', label: <><Network size={12} /> {t('train.network.title')}</> },
          ]} />
        </div>
        {tab === 'profile' && a && route && (
          <>
            <div className="num hidden min-w-0 flex-1 items-center gap-4 min-[901px]:flex overflow-hidden whitespace-nowrap text-[11.5px] text-[var(--muted)]">
              <span className="flex min-w-[60px] max-w-[180px] shrink items-center gap-1.5"><span className="h-2 w-2 shrink-0 rounded-full" style={{ background: route.color }} /><span className="truncate font-medium text-[var(--text)]">{route.name}</span></span>
              <span>{fmtDist(a.distance)}</span>
              <span className="text-[var(--up)]">↑ {fmtM(a.gain)}</span>
              <span className="text-[var(--down)]">↓ {fmtM(a.loss)}</span>
              <span className="hidden lg:inline">{fmtNum(a.minE)}–{fmtM(a.maxE)}</span>
              <span className="hidden xl:inline">{fmtPct(a.maxUp.pct, 0)} / {fmtPct(a.maxDown.pct, 0)}</span>
              <span className="hidden xl:inline">≈ {fmtDuration(a.time.tobler)}</span>
              <span className="hidden items-center gap-1.5 2xl:flex" title={t('panel.legendTitle')}>
                <span>−30 %</span>
                <span className="h-2 w-24 rounded-sm" style={{ background: `linear-gradient(90deg, ${[-30, -15, -5, 0, 5, 15, 30].map((g) => gradColor(g)).join(',')})` }} />
                <span>+30 %</span>
              </span>
            </div>
            <div className="flex shrink-0 gap-1">
              <Btn size="sm" variant="ghost" title={t('panel.exportPng')} onClick={() => exportImg('png')}><FileImage size={12} /> PNG</Btn>
              <Btn size="sm" variant="ghost" title={t('panel.exportSvg')} onClick={() => exportImg('svg')}><FileCode2 size={12} /> SVG</Btn>
              <Btn size="sm" variant="ghost" title={t('panel.exportCsv')} onClick={() => download(`${safeName(route.name)}_profile.csv`, toCSV(a), 'text/csv')}><FileSpreadsheet size={12} /> CSV</Btn>
            </div>
          </>
        )}
        {!(tab === 'profile' && a) && <div className="flex-1" />}
        <button onClick={() => setOpen(!open)} title={open ? t('panel.collapse') : t('panel.expand')} aria-label={open ? t('panel.collapse') : t('panel.expand')} className="grid h-6 w-6 place-items-center rounded text-[var(--muted)] hover:bg-[var(--panel-3)] hover:text-[var(--text)]">{open ? <ChevronDown size={15} /> : <ChevronUp size={15} />}</button>
      </div>
      {open && (
        <div className="flex min-h-0 flex-1 px-2 pb-2 pt-1">
          {tab === 'network' ? <NetworkPanel /> : tab === 'compare' ? <Compare /> : a ? <Profile a={a} /> : (
            <div className="flex flex-1 items-center justify-center">
              <Empty>{!route ? t('panel.emptyProfile') : result && !result.ok ? tMsg(result.reason) : t('route.loadingDem')}</Empty>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
