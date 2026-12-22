import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MapPin, ShieldCheck, Shield, Trash2, Plus, Locate, Spline, Bus, Settings2, TrainFront, ExternalLink, Info } from 'lucide-react';
import { useStore } from '../store';
import { useTrainResults } from '../lib/hooks';
import { PHASES, vehicleText, type PhaseId, type StopKind, type StopCategory, type TrainStop, type Vehicle } from '../lib/roadtrain';
import { stopName } from '../lib/report';
import { fmtNum } from '../lib/geo';
import { mapApi } from '../lib/mapApi';
import { Section, Btn, IconBtn, Toggle, Slider } from './ui';

const KINDS: StopKind[] = ['station', 'candidate', 'attraction'];
const CATS: StopCategory[] = ['beach', 'marina', 'restaurant', 'golf', 'viewpoint', 'village', 'parking', 'other'];
const VERDICT_COLOR = { ok: 'var(--good)', conditional: 'var(--warn)', unsuitable: 'var(--bad)' } as const;
const STATUS_COLOR = { unplaced: 'var(--faint)', preliminary: 'var(--warn)', verified: 'var(--good)' } as const;

const input = 'h-7 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-2 text-[11.5px] outline-none focus:border-[var(--accent)]';

function NumField({ label, value, onChange, step = 1, assumed }: { label: string; value: number | null; onChange: (v: number | null) => void; step?: number; assumed?: boolean }) {
  const { t } = useTranslation();
  return (
    <label className="block">
      <span className="mb-0.5 block truncate text-[10.5px] text-[var(--muted)]" title={label}>{label}{assumed && <span className="ml-1 text-[var(--warn)]" title={t('train.vehicle.assumed')}>*</span>}</span>
      <input type="number" step={step} className={`num ${input}`} value={value ?? ''} onChange={(e) => onChange(e.target.value === '' ? null : +e.target.value)} />
    </label>
  );
}

function PhaseCard({ id }: { id: PhaseId }) {
  const { t, i18n } = useTranslation();
  const train = useStore((s) => s.train);
  const routes = useStore((s) => s.routes);
  const st = useStore.getState;
  const results = useTrainResults();
  const res = results.get(id)!;
  const phase = train.phases.find((p) => p.id === id)!;
  const color = PHASES.find((p) => p.id === id)!.color;
  const stops = train.stops.filter((s) => s.phase === id);
  const stations = stops.filter((s) => s.kind === 'station');
  const placed = stations.filter((s) => s.lngLat).length;
  const [open, setOpen] = useState(id === 'p1');
  const [newKind, setNewKind] = useState<StopKind>('candidate');
  const [newCat, setNewCat] = useState<StopCategory>('viewpoint');

  const setVisible = (v: boolean) => {
    st().updatePhase(id, { visible: v });
    if (phase.routeId) st().updateMeta(phase.routeId, { visible: v });
  };
  const draft = () => {
    const pts = stations.filter((s) => s.lngLat).map((s) => s.lngLat!);
    if (pts.length < 2) return st().notify(t('train.needTwo'), 'error');
    const rid = st().newRoute({ name: t(`train.phaseShort.${id}`), points: pts, color });
    st().updatePhase(id, { routeId: rid });
    st().set({ mode: 'select' });
    st().notify(t('train.draftDone'));
    mapApi.fitPoints(pts);
  };
  const place = (s: TrainStop) => { st().setTrain({ placingStopId: s.id, selectedStopId: s.id }); st().set({ mode: 'placeStop' }); st().notify(t('train.placing', { name: stopName(s, i18n.language) })); };
  const addPoint = () => {
    const sNew: TrainStop = { id: `${id}-u${Date.now().toString(36)}`, phase: id, name: t('train.newPoint'), kind: newKind, category: newCat, lngLat: null, status: 'unplaced', dwellMin: newKind === 'station' ? 2 : 0, notes: '' };
    st().setTrain({ stops: [...train.stops, sNew] });
  };

  return (
    <div className="rounded-md border border-[var(--border)] bg-[var(--panel-2)]" data-phase={id}>
      <div className="flex items-center gap-2 px-2 py-2">
        <input type="checkbox" checked={phase.visible} onChange={(e) => setVisible(e.target.checked)} title={t('train.showPhase')} aria-label={t('train.showPhase')} className="h-3 w-3 accent-[var(--accent)]" />
        <span className="h-3 w-1.5 shrink-0 rounded-full" style={{ background: color }} />
        <button className="min-w-0 flex-1 text-left" onClick={() => { setOpen(!open); if (phase.routeId) st().set({ activeId: phase.routeId }); }}>
          <div className="truncate text-[12px] font-medium" title={t(`train.phase.${id}`)}>{t(`train.phase.${id}`)}</div>
          <div className="num text-[10.5px] text-[var(--muted)]">{t('train.placedCount', { placed, total: stations.length })}{res.ta ? ` · ${fmtNum(res.ta.oneWay / 1000, 2)} km` : ''}</div>
        </button>
        {res.ta && <span className="h-2.5 w-2.5 shrink-0 rounded-full" title={t(`train.feas.verdict.${res.ta.verdict}`)} style={{ background: VERDICT_COLOR[res.ta.verdict] }} />}
      </div>
      {open && (
        <div className="border-t border-[var(--border)] px-2 pb-2 pt-1.5">
          <div className="flex flex-col gap-1">
            {stops.map((s) => (
              <div key={s.id} className={`rounded px-1 py-1 ${train.selectedStopId === s.id ? 'bg-[var(--accent-2)]/15' : ''}`}>
                <div className="flex items-center gap-1.5">
                  <span className="num grid h-4 w-4 shrink-0 place-items-center rounded-full text-[9px] font-bold text-white" style={{ background: s.kind === 'station' ? color : '#5b6778' }}>{s.kind === 'station' ? stations.indexOf(s) + 1 : '•'}</span>
                  {s.nameKey ? <span className="min-w-0 flex-1 truncate text-[11.5px]" title={stopName(s, i18n.language)}>{stopName(s, i18n.language)}</span>
                    : <input value={s.name ?? ''} aria-label={t('train.name')} onChange={(e) => st().updateStop(s.id, { name: e.target.value })} className="h-6 min-w-0 flex-1 rounded border border-transparent bg-transparent px-1 text-[11.5px] outline-none hover:border-[var(--border)] focus:border-[var(--accent)]" />}
                  <span className="shrink-0 text-[9.5px] font-medium uppercase tracking-wide" style={{ color: STATUS_COLOR[s.status] }}>{t(`train.status.${s.status}`)}</span>
                </div>
                <div className="mt-0.5 flex items-center gap-0.5 pl-5">
                  <IconBtn className="!h-6 !w-6" title={s.lngLat ? t('train.replace') : t('train.place')} active={train.placingStopId === s.id} onClick={() => place(s)}><MapPin size={12} /></IconBtn>
                  <IconBtn className="!h-6 !w-6" disabled={!s.lngLat} title={s.status === 'verified' ? t('train.unverify') : t('train.verify')} onClick={() => st().updateStop(s.id, { status: s.status === 'verified' ? 'preliminary' : 'verified' })}>{s.status === 'verified' ? <ShieldCheck size={12} /> : <Shield size={12} />}</IconBtn>
                  <IconBtn className="!h-6 !w-6" disabled={!s.lngLat} title={t('train.zoomTo')} onClick={() => { st().setTrain({ selectedStopId: s.id }); if (s.lngLat) mapApi.flyTo(s.lngLat, 16.5); }}><Locate size={12} /></IconBtn>
                  {s.kind === 'station' && (
                    <label className="ml-1 flex items-center gap-1 text-[10px] text-[var(--muted)]" title={t('train.dwell')}>
                      <span className="hidden xl:inline">{t('train.dwell')}</span>
                      <input type="number" min={0} step={0.5} value={s.dwellMin} onChange={(e) => st().updateStop(s.id, { dwellMin: Math.max(0, +e.target.value) })} aria-label={t('train.dwell')} className="num h-6 w-11 rounded border border-[var(--border)] bg-[var(--bg)] px-1 text-[11px]" />
                    </label>
                  )}
                  {!s.nameKey && <span className="ml-auto truncate text-[10px] text-[var(--faint)]">{t(`train.kind.${s.kind}`)} · {t(`train.category.${s.category}`)}</span>}
                  {!s.nameKey && <IconBtn className="!h-6 !w-6 hover:!text-[var(--bad)]" title={t('train.remove')} onClick={() => st().setTrain({ stops: train.stops.filter((x) => x.id !== s.id) })}><Trash2 size={12} /></IconBtn>}
                </div>
              </div>
            ))}
          </div>
          <div className="mt-1.5 grid grid-cols-[1fr_1fr_auto] gap-1">
            <select value={newKind} onChange={(e) => setNewKind(e.target.value as StopKind)} aria-label={t('train.kindLabel')} className={input}>{KINDS.map((k) => <option key={k} value={k}>{t(`train.kind.${k}`)}</option>)}</select>
            <select value={newCat} onChange={(e) => setNewCat(e.target.value as StopCategory)} aria-label={t('train.categoryLabel')} className={input}>{CATS.map((c) => <option key={c} value={c}>{t(`train.category.${c}`)}</option>)}</select>
            <Btn size="sm" onClick={addPoint} title={t('train.addPoint')}><Plus size={12} /></Btn>
          </div>
          <div className="mt-2.5 text-[10.5px] text-[var(--muted)]">{t('train.routeGeometry')}</div>
          <div className="mt-0.5 flex gap-1">
            <select value={phase.routeId ?? ''} aria-label={t('train.routeGeometry')} onChange={(e) => { const v = e.target.value || null; st().updatePhase(id, { routeId: v }); if (v) st().set({ activeId: v }); }} className={input}>
              <option value="">{t('train.notLinked')}</option>
              {routes.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
            <Btn size="sm" onClick={draft} title={t('train.draft')} disabled={placed < 2}><Spline size={12} /></Btn>
          </div>
          {!phase.routeId && <p className="mt-1 text-[10.5px] text-[var(--faint)]">{t('train.linkHint')}</p>}
          <div className="mt-2 grid grid-cols-[1fr_auto] items-end gap-2">
            <NumField label={t('train.roadWidth')} value={phase.roadWidthM} step={0.1} onChange={(v) => st().updatePhase(id, { roadWidthM: v })} />
            <label className="flex h-7 items-center gap-1 text-[10.5px] text-[var(--muted)]"><input type="checkbox" checked={phase.roadWidthVerified} onChange={(e) => st().updatePhase(id, { roadWidthVerified: e.target.checked })} className="h-3 w-3 accent-[var(--accent)]" />{t('train.widthMeasured')}</label>
          </div>
        </div>
      )}
    </div>
  );
}

function VehicleEditor() {
  const { t } = useTranslation();
  const train = useStore((s) => s.train);
  const st = useStore.getState;
  const v = train.vehicles.find((x) => x.id === train.settings.vehicleId) ?? train.vehicles[0];
  const up = (p: Partial<Vehicle>) => st().updateVehicle(v.id, p);
  const a = (k: keyof Vehicle) => v.assumed.includes(k);
  return (
    <>
      <select value={v.id} aria-label={t('train.vehicle.select')} onChange={(e) => st().setTrainSettings({ vehicleId: e.target.value })} className={input}>
        {train.vehicles.map((x) => <option key={x.id} value={x.id}>{vehicleText(x, t, 'name')}</option>)}
      </select>
      <div className="mt-2 grid grid-cols-2 gap-x-2 gap-y-1.5">
        <NumField label={t('train.vehicle.seats')} value={v.seats} onChange={(x) => up({ seats: x ?? 0 })} assumed={a('seats')} />
        <NumField label={t('train.vehicle.maxGrade')} value={v.maxGradePct} step={0.5} onChange={(x) => up({ maxGradePct: x ?? 0 })} assumed={a('maxGradePct')} />
        <NumField label={t('train.vehicle.minRadius')} value={v.minTurnRadiusM} step={0.5} onChange={(x) => up({ minTurnRadiusM: x ?? 0 })} assumed={a('minTurnRadiusM')} />
        <NumField label={t('train.vehicle.width')} value={v.widthM} step={0.05} onChange={(x) => up({ widthM: x ?? 0 })} assumed={a('widthM')} />
        <NumField label={t('train.vehicle.totalLength')} value={v.totalLengthM} step={0.1} onChange={(x) => up({ totalLengthM: x ?? 0 })} assumed={a('totalLengthM')} />
        <NumField label={t('train.vehicle.units')} value={v.units} onChange={(x) => up({ units: Math.max(1, x ?? 1) })} assumed={a('units')} />
        <NumField label={t('train.vehicle.unitLength')} value={v.unitLengthM} step={0.1} onChange={(x) => up({ unitLengthM: x ?? 0 })} assumed={a('unitLengthM')} />
        <NumField label={t('train.vehicle.maxSpeed')} value={v.maxSpeedKmh} onChange={(x) => up({ maxSpeedKmh: x ?? 0 })} assumed={a('maxSpeedKmh')} />
        <NumField label={t('train.vehicle.mass')} value={v.massEmptyKg} step={100} onChange={(x) => up({ massEmptyKg: x ?? 0 })} assumed={a('massEmptyKg')} />
        <NumField label={t('train.vehicle.power')} value={v.powerKw} onChange={(x) => up({ powerKw: x ?? 0 })} assumed={a('powerKw')} />
        <label className="col-span-2 block">
          <span className="mb-0.5 block text-[10.5px] text-[var(--muted)]">{t('train.vehicle.powertrain')}</span>
          <select value={v.powertrain} onChange={(e) => up({ powertrain: e.target.value as Vehicle['powertrain'] })} className={input}>
            <option value="electric">{t('train.vehicle.electric')}</option><option value="diesel">{t('train.vehicle.diesel')}</option>
          </select>
        </label>
      </div>
      <p className="mt-2 text-[10.5px] leading-relaxed text-[var(--faint)]"><b className="text-[var(--muted)]">{t('train.vehicle.source')}:</b> {vehicleText(v, t, 'source')}{v.sourceUrl && <> <a href={v.sourceUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-[var(--accent)]">{t('train.vehicle.openSource')}<ExternalLink size={10} /></a></>}</p>
      {!v.verified && <p className="mt-1 text-[10.5px] text-[var(--warn)]">{t('train.vehicle.unverified')} <span className="text-[var(--faint)]">(* {t('train.vehicle.assumed')})</span></p>}
      <Toggle label={t('train.vehicle.verifiedOk')} checked={v.verified} onChange={(x) => up({ verified: x })} />
    </>
  );
}

function OpsEditor() {
  const { t } = useTranslation();
  const s = useStore((st) => st.train.settings);
  const set = useStore((st) => st.setTrainSettings);
  return (
    <>
      <Slider label={t('train.ops.trains')} value={s.trains} min={1} max={6} step={1} onChange={(v) => set({ trains: v })} />
      <Slider label={t('train.ops.hours')} value={s.hoursPerDay} min={4} max={16} step={0.5} onChange={(v) => set({ hoursPerDay: v })} format={(v) => `${fmtNum(v, v % 1 ? 1 : 0)} h`} />
      <Slider label={t('train.ops.layover')} value={s.layoverMin} min={0} max={30} step={1} onChange={(v) => set({ layoverMin: v })} format={(v) => `${v} min`} />
      <Slider label={t('train.ops.loadFactor')} value={s.loadFactor} min={0.1} max={1} step={0.05} onChange={(v) => set({ loadFactor: v })} format={(v) => `${fmtNum(v * 100)} %`} />
      <Slider label={t('train.ops.opSpeed')} value={s.opSpeedKmh} min={5} max={30} step={1} onChange={(v) => set({ opSpeedKmh: v })} format={(v) => `${v} km/h`} />
      <Slider label={t('train.ops.legalMax')} value={s.legalMaxKmh} min={10} max={40} step={1} onChange={(v) => set({ legalMaxKmh: v })} format={(v) => `${v} km/h`} />
      <p className="flex gap-1 text-[10.5px] leading-relaxed text-[var(--faint)]"><Info size={11} className="mt-0.5 shrink-0" />{t('train.ops.legalNote')}</p>
      <Slider label={t('train.ops.steepSpeed', { g: s.steepGradePct })} value={s.steepSpeedKmh} min={3} max={20} step={1} onChange={(v) => set({ steepSpeedKmh: v })} format={(v) => `${v} km/h`} />
      <Slider label={t('train.ops.latAccel')} value={s.latAccel} min={0.3} max={2} step={0.1} onChange={(v) => set({ latAccel: v })} format={(v) => fmtNum(v, 1)} />
      <Slider label={t('train.ops.stopPenalty')} value={s.stopPenaltyS} min={0} max={120} step={5} onChange={(v) => set({ stopPenaltyS: v })} format={(v) => `${v} s`} />
    </>
  );
}

export default function RoadTrainPanel() {
  const { t } = useTranslation();
  return (
    <>
      <Section title={t('train.title')} icon={<TrainFront size={13} />}>
        <a href="./routemap.html" className="mb-2 flex h-8 items-center justify-center gap-1.5 rounded-md border border-[var(--accent)] bg-[var(--accent-2)]/15 text-xs font-medium hover:bg-[var(--accent-2)]/30"><TrainFront size={13} /> {t('train.openRouteMap')}</a>
        <p className="mb-2 text-[11px] leading-relaxed text-[var(--muted)]">{t('train.intro')}</p>
        <div className="flex flex-col gap-1.5">{PHASES.map((p) => <PhaseCard key={p.id} id={p.id} />)}</div>
        <p className="mt-2 flex gap-1 text-[10.5px] leading-relaxed text-[var(--faint)]"><Info size={11} className="mt-0.5 shrink-0" />{t('train.dataNote')}</p>
      </Section>
      <Section title={t('train.vehicle.title')} icon={<Bus size={13} />}><VehicleEditor /></Section>
      <Section title={t('train.ops.title')} icon={<Settings2 size={13} />} defaultOpen={false}><OpsEditor /></Section>
    </>
  );
}
