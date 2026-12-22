import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { TrainFront, FileText, AlertTriangle, CheckCircle2, XCircle } from 'lucide-react';
import { useStore } from '../store';
import { useTrainResults } from '../lib/hooks';
import { tMsg } from '../i18n/format';
import { fmtDist, fmtDuration, fmtNum, fmtPct } from '../lib/geo';
import { stopName, trainReportHTML } from '../lib/report';
import { download, safeName } from '../lib/io';
import { mapApi } from '../lib/mapApi';
import { vehicleText, type TrainAnalysis } from '../lib/roadtrain';
import type { Lang } from '../i18n';
import { Section, Row, Btn } from './ui';
import ReportLangPicker from './ReportLangPicker';

const ICON = { ok: CheckCircle2, conditional: AlertTriangle, unsuitable: XCircle } as const;
const COLOR = { ok: 'var(--good)', conditional: 'var(--warn)', unsuitable: 'var(--bad)' } as const;

export function issueText(x: TrainAnalysis['issues'][number], t: TFunction, nameOf: (id: string) => string) {
  if (x.kind === 'grade') return t('train.feas.issue.grade', { v: `${fmtNum(x.value, 1)} %`, lim: `${fmtNum(x.limit, 1)} %` });
  if (x.kind === 'radius') return t('train.feas.issue.radius', { v: `${fmtNum(x.value, 1)} m`, lim: `${fmtNum(x.limit, 1)} m` });
  if (x.kind === 'hairpin') return t('train.feas.issue.hairpin', { v: `${fmtNum(x.value)}°` });
  if (x.kind === 'width') return t('train.feas.issue.width', { v: `${fmtNum(x.value, 1)} m`, lim: `${fmtNum(x.limit, 1)} m` });
  return t('train.feas.issue.offRoute', { name: nameOf(x.stopId ?? ''), v: `${fmtNum(x.value)} m` });
}

/** Road-train feasibility of the active route, shown when that route is linked to a phase. */
export default function TrainFeasibility() {
  const { t, i18n } = useTranslation();
  const activeId = useStore((s) => s.activeId);
  const phases = useStore((s) => s.train.phases);
  const ts = useStore((s) => s.train.settings);
  const set = useStore((s) => s.set);
  const notify = useStore((s) => s.notify);
  const results = useTrainResults();
  const [lang, setLang] = useState<Lang>(i18n.language as Lang);
  const phase = phases.find((p) => p.routeId && p.routeId === activeId);
  if (!phase) return null;
  const r = results.get(phase.id)!;
  if (!r.ta || !r.a || !r.route) return null;
  const ta = r.ta, veh = r.vehicle;
  const Icon = ICON[ta.verdict];
  const nameOf = (id: string) => { const s = r.stops.find((x) => x.id === id); return s ? stopName(s, i18n.language) : id; };
  const focus = (d0: number, d1: number) => {
    const span = Math.max(30, d1 - d0);
    set({ highlight: { d0: d0 - 15, d1: d0 + span + 15 }, hoverD: d0 });
    mapApi.fitPoints(r.a!.samples.filter((s) => s.d >= d0 - 60 && s.d <= d0 + span + 60).map((s) => [s.lng, s.lat]), { padding: 160, maxZoom: 17.5 });
  };
  return (
    <Section title={t('train.feas.title')} icon={<TrainFront size={13} />}>
      <div className="text-[11px] text-[var(--muted)]">{t('train.feas.phaseOf', { phase: t(`train.phaseShort.${phase.id}`), vehicle: vehicleText(veh, t, 'name') })}</div>
      <div className="mt-1.5 flex gap-2 rounded-md border p-2.5" style={{ borderColor: COLOR[ta.verdict], background: `color-mix(in srgb, ${COLOR[ta.verdict]} 10%, transparent)` }} data-verdict={ta.verdict}>
        <Icon size={16} style={{ color: COLOR[ta.verdict] }} className="mt-0.5 shrink-0" />
        <div>
          <div className="text-[13px] font-semibold" style={{ color: COLOR[ta.verdict] }}>{t(`train.feas.verdict.${ta.verdict}`)}</div>
          <ul className="mt-1 list-disc pl-4 text-[10.5px] leading-relaxed text-[var(--muted)]">{ta.reasons.map((x, i) => <li key={i}>{tMsg(x)}</li>)}</ul>
        </div>
      </div>
      <div className="mt-2">
        <Row k={t('train.feas.oneWay')} v={fmtDist(ta.oneWay)} />
        <Row k={t('train.feas.roundTrip')} v={`${fmtDist(ta.roundTrip)} · ${t(ta.isLoop ? 'train.feas.loop' : 'train.feas.outBack')}`} />
        <Row k={t('train.feas.maxGrade')} v={<span style={{ color: Math.max(ta.maxUp, -ta.maxDown) > veh.maxGradePct ? 'var(--bad)' : undefined }}>{fmtPct(ta.maxUp)} / {fmtPct(ta.maxDown)} · {fmtNum(veh.maxGradePct, 1)} %</span>} />
        <Row k={t('train.feas.minRadius')} v={<span style={{ color: ta.minRadius.r < veh.minTurnRadiusM ? 'var(--bad)' : undefined }}>{isFinite(ta.minRadius.r) ? `${fmtNum(ta.minRadius.r, 1)} m` : '∞'} · {fmtNum(veh.minTurnRadiusM, 1)} m</span>} />
        <Row k={t('train.feas.swept')} v={isFinite(ta.sweptWidthAtMin) ? `${fmtNum(ta.sweptWidthAtMin, 1)} m` : '—'} />
        <Row k={t('train.feas.roadWidth')} v={phase.roadWidthM != null ? `${fmtNum(phase.roadWidthM, 1)} m${phase.roadWidthVerified ? ' ✓' : ''}` : t('train.unknown')} />
        <div className="my-1.5 h-px bg-[var(--border)]" />
        <Row k={t('train.feas.runTime')} v={fmtDuration(ta.runTimeS / 3600)} />
        <Row k={t('train.feas.roundTime')} v={fmtDuration(ta.roundTripS / 3600)} />
        <Row k={t('train.feas.cycle')} v={fmtDuration(ta.cycleS / 3600)} />
        <Row k={t('train.feas.headway')} v={`${fmtNum(ta.headwayMin)} min`} />
        <Row k={t('train.feas.departures')} v={fmtNum(ta.departuresPerDay)} />
        <Row k={t('train.feas.seatsHour')} v={fmtNum(ta.seatsPerHour)} />
        <Row k={t('train.feas.paxDay')} v={fmtNum(ta.paxPerDay)} />
        <Row k={t('train.feas.energy')} v={`${fmtNum(ta.energyPerRound, 1)} ${ta.energyUnit}`} />
      </div>
      {ta.legs.length > 0 && (<>
        <div className="mt-2.5 text-[11px] text-[var(--muted)]">{t('train.feas.legs')}</div>
        <table className="num mt-1 w-full text-[11px]">
          <tbody>
            {ta.legs.map((l) => (
              <tr key={l.fromId + l.toId} className="border-t border-[var(--border)]">
                <td className="max-w-[120px] truncate py-1 pr-1" title={`${nameOf(l.fromId)} → ${nameOf(l.toId)}`}>{nameOf(l.fromId)} → {nameOf(l.toId)}</td>
                <td className="py-1 text-right text-[var(--muted)]">{fmtDist(l.dist)}</td>
                <td className="py-1 pl-2 text-right">{fmtDuration(l.timeS / 3600)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </>)}
      <div className="mt-2.5 text-[11px] text-[var(--muted)]">{t('train.feas.issues')}</div>
      {!ta.issues.length && <p className="mt-1 text-[11px] text-[var(--faint)]">{t('train.feas.noIssues')}</p>}
      <div className="mt-1 flex max-h-48 flex-col gap-1 overflow-y-auto">
        {ta.issues.map((x, i) => (
          <button key={i} onClick={() => focus(x.d0, x.d1)} className="flex items-center gap-2 rounded-md border border-[var(--border)] bg-[var(--panel-2)] px-2 py-1 text-left text-[11px] hover:border-[var(--border-strong)]" data-issue={x.kind}>
            <span className="num w-[70px] shrink-0 text-[var(--muted)]">{fmtDist(x.d0)}</span>
            <span className={x.kind === 'hairpin' || x.kind === 'offRoute' ? 'text-[var(--warn)]' : 'text-[var(--bad)]'}>{issueText(x, t, nameOf)}</span>
          </button>
        ))}
      </div>
      <div className="mt-2 flex items-center gap-1.5">
        <Btn size="sm" className="flex-1" onClick={() => {
          download(`${safeName(r.route!.name)}_feasibility_${lang}.html`, trainReportHTML(phase, r.route!, r.a!, ta, r.stops, veh, ts, lang), 'text/html;charset=utf-8');
          notify(t('notify.reportReady', { lang: t(`lang.${lang}`) }));
        }}><FileText size={12} /> {t('train.feas.report')}</Btn>
        <ReportLangPicker value={lang} onChange={setLang} />
      </div>
    </Section>
  );
}
