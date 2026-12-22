import { useEffect, useState } from 'react';
import { MousePointer2, PenLine, Crosshair, Undo2, Redo2, Box, Map as MapIcon, Locate, Play, Pause, RotateCcw, X, Clapperboard, Video, Camera, Plane, Hand, Flame } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useStore } from '../store';
import { useActiveAnalysis } from '../lib/hooks';
import { sampleAt } from '../lib/analysis';
import { fmtDist, fmtPct, fmtM, fmtNum } from '../lib/geo';
import { pctToDeg } from '../config';
import { mapApi } from '../lib/mapApi';
import { IconBtn, Seg, Slider } from './ui';

export function MapToolbar() {
  const { t } = useTranslation();
  const mode = useStore((s) => s.mode);
  const set = useStore((s) => s.set);
  const undo = useStore((s) => s.undo), redo = useStore((s) => s.redo);
  const canUndo = useStore((s) => s.past.length > 0), canRedo = useStore((s) => s.future.length > 0);
  const is3d = useStore((s) => s.layers.is3d);
  const slope = useStore((s) => s.layers.slope);
  const setLayers = useStore((s) => s.setLayers);
  const { route } = useActiveAnalysis();
  const animActive = useStore((s) => s.anim.active);
  return (
    <div className="glass absolute left-3 top-3 z-10 flex items-center gap-0.5 rounded-lg p-1">
      <IconBtn title={t('draw.selectTitle')} active={mode === 'select'} onClick={() => set({ mode: 'select' })} disabled={animActive}><MousePointer2 size={16} /></IconBtn>
      <IconBtn title={t('draw.drawTitle')} active={mode === 'draw'} onClick={() => set({ mode: 'draw' })} disabled={animActive}><PenLine size={16} /></IconBtn>
      <IconBtn title={t('draw.inspectTitle')} active={mode === 'inspect'} onClick={() => set({ mode: 'inspect' })} disabled={animActive}><Crosshair size={16} /></IconBtn>
      <div className="mx-1 h-5 w-px bg-[var(--border-strong)]" />
      <IconBtn title={t('draw.undo')} onClick={undo} disabled={!canUndo || animActive}><Undo2 size={16} /></IconBtn>
      <IconBtn title={t('draw.redo')} onClick={redo} disabled={!canRedo || animActive}><Redo2 size={16} /></IconBtn>
      <div className="mx-1 h-5 w-px bg-[var(--border-strong)]" />
      <IconBtn title={is3d ? t('toolbar.to2d') : t('toolbar.to3d')} onClick={() => setLayers({ is3d: !is3d })} className="!w-auto px-2 text-[11px] font-semibold">
        {is3d ? <><Box size={15} /><span className="ml-1">3D</span></> : <><MapIcon size={15} /><span className="ml-1">2D</span></>}
      </IconBtn>
      <IconBtn title={t('toolbar.slope')} active={slope} onClick={() => setLayers({ slope: !slope })}><Flame size={16} /></IconBtn>
      <IconBtn title={t('toolbar.zoom')} disabled={!route || route.points.length < 1} onClick={() => route && mapApi.fitPoints(route.points)}><Locate size={16} /></IconBtn>
    </div>
  );
}

export function AnimationBar() {
  const { t } = useTranslation();
  const { a } = useActiveAnalysis();
  const anim = useStore((s) => s.anim);
  const cam = useStore((s) => s.animCam);
  const setAnim = useStore((s) => s.setAnim), setAnimCam = useStore((s) => s.setAnimCam);
  const setLayers = useStore((s) => s.setLayers);
  const set = useStore((s) => s.set);
  const [showCam, setShowCam] = useState(false);

  // stop the animation if the route analysis disappears
  useEffect(() => { if (!a && anim.active) setAnim({ active: false, playing: false }); }, [a, anim.active, setAnim]);
  if (!a) return null;

  if (!anim.active) {
    return (
      <button onClick={() => { setLayers({ is3d: true }); set({ mode: 'select', hoverD: null }); setAnim({ active: true, playing: true, d: 0 }); }}
        className="glass absolute bottom-9 left-1/2 z-10 flex -translate-x-1/2 items-center gap-2 rounded-full px-4 py-2 text-[12.5px] font-semibold hover:border-[var(--accent)]">
        <Clapperboard size={16} className="text-[var(--accent)]" /> {t('anim.start')}
      </button>
    );
  }
  const s = sampleAt(a.samples, anim.d);
  const pct = (anim.d / a.distance) * 100;
  return (
    <div className="glass absolute bottom-9 left-1/2 z-10 w-[min(760px,calc(100%-32px))] -translate-x-1/2 rounded-xl p-3">
      <div className="num mb-2 grid grid-cols-4 gap-2 text-center">
        <div><div className="text-[10px] uppercase tracking-wider text-[var(--muted)]">{t('anim.distance')}</div><div className="text-[15px] font-semibold">{fmtDist(anim.d)} <span className="text-[11px] font-normal text-[var(--faint)]">/ {fmtDist(a.distance)}</span></div></div>
        <div><div className="text-[10px] uppercase tracking-wider text-[var(--muted)]">{t('anim.elevation')}</div><div className="text-[15px] font-semibold">{fmtM(s.e, 1)}</div></div>
        <div><div className="text-[10px] uppercase tracking-wider text-[var(--muted)]">{t('anim.gradient')}</div><div className="text-[15px] font-semibold" style={{ color: s.g >= 1 ? 'var(--up)' : s.g <= -1 ? 'var(--down)' : undefined }}>{fmtPct(s.g)} <span className="text-[11px] font-normal text-[var(--faint)]">{fmtNum(pctToDeg(s.g), 1)}°</span></div></div>
        <div><div className="text-[10px] uppercase tracking-wider text-[var(--muted)]">{t('anim.progress')}</div><div className="text-[15px] font-semibold">{fmtNum(pct)} %</div></div>
      </div>
      <div className="flex items-center gap-2">
        <IconBtn title={anim.playing ? t('anim.pause') : t('anim.play')} onClick={() => setAnim(anim.d >= a.distance ? { d: 0, playing: true } : { playing: !anim.playing })} className="!bg-[var(--accent-2)] !text-white">{anim.playing ? <Pause size={16} /> : <Play size={16} />}</IconBtn>
        <IconBtn title={t('anim.restart')} onClick={() => setAnim({ d: 0, playing: true })}><RotateCcw size={15} /></IconBtn>
        <input type="range" aria-label={t('anim.scrub')} className="flex-1" min={0} max={a.distance} step={Math.max(1, a.distance / 2000)} value={anim.d} onChange={(e) => setAnim({ d: +e.target.value })} />
        <div className="w-[170px]"><Seg size="sm" value={String(anim.speed)} onChange={(v) => setAnim({ speed: +v })} options={['0.5', '1', '2', '4', '8'].map((v) => ({ value: v, label: `${fmtNum(+v, v.includes('.') ? 1 : 0)}×` }))} /></div>
        <IconBtn title={t('anim.close')} onClick={() => setAnim({ active: false, playing: false })}><X size={16} /></IconBtn>
      </div>
      <div className="mt-2 flex items-center gap-2">
        <div className="flex-1"><Seg size="sm" value={anim.camera} onChange={(v) => setAnim({ camera: v })} options={[
          { value: 'follow', label: <><Video size={12} /> {t('anim.follow')}</>, title: t('anim.followTitle') },
          { value: 'cinematic', label: <><Plane size={12} /> {t('anim.cinematic')}</>, title: t('anim.cinematicTitle') },
          { value: 'top', label: <><Camera size={12} /> {t('anim.top')}</>, title: t('anim.topTitle') },
          { value: 'free', label: <><Hand size={12} /> {t('anim.free')}</>, title: t('anim.freeTitle') },
        ]} /></div>
        <button onClick={() => setShowCam(!showCam)} className={`h-7 rounded-md border px-2 text-[11px] ${showCam ? 'border-[var(--accent)] text-[var(--text)]' : 'border-[var(--border)] text-[var(--muted)] hover:text-[var(--text)]'}`}>{t('anim.camera')}</button>
      </div>
      {showCam && (
        <div className="mt-2 grid grid-cols-3 gap-3 border-t border-[var(--border)] pt-2">
          <Slider label={t('anim.tilt')} value={cam.pitch} min={20} max={80} step={1} onChange={(v) => setAnimCam({ pitch: v })} format={(v) => `${v}°`} />
          <Slider label={t('anim.camDistance')} value={cam.distance} min={150} max={3000} step={50} onChange={(v) => setAnimCam({ distance: v })} format={(v) => `${fmtNum(v)} m`} />
          <Slider label={t('anim.rotate')} value={cam.rotate} min={-180} max={180} step={5} onChange={(v) => setAnimCam({ rotate: v })} format={(v) => `${v}°`} />
        </div>
      )}
    </div>
  );
}

export function Toast() {
  const toast = useStore((s) => s.toast);
  const set = useStore((s) => s.set);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => set({ toast: null }), toast.kind === 'error' ? 6000 : 3500);
    return () => clearTimeout(t);
  }, [toast, set]);
  if (!toast) return null;
  return (
    <div role="status" className={`glass absolute left-1/2 top-3 z-20 max-w-[560px] -translate-x-1/2 rounded-lg px-3.5 py-2 text-[12.5px] ${toast.kind === 'error' ? 'border-[var(--bad)]/60 text-[#ffc2c8]' : ''}`}>
      {toast.msg}
    </div>
  );
}
