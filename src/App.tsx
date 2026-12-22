import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SlidersHorizontal, Info, X, TrainFront } from 'lucide-react';
import MapView from './components/MapView';
import LeftSidebar from './components/LeftSidebar';
import RightSidebar from './components/RightSidebar';
import BottomPanel from './components/BottomPanel';
import { MapToolbar, AnimationBar, Toast } from './components/Overlays';
import { useStore } from './store';
import { loadDem } from './lib/dem';
import i18n from './i18n';

export default function App() {
  const set = useStore((s) => s.set);
  const { t } = useTranslation();
  /** which side panel is open as a drawer on small screens */
  const [drawer, setDrawer] = useState<'left' | 'right' | null>(null);

  useEffect(() => {
    loadDem()
      .then((dem) => set({ dem, demError: null }))
      .catch((e) => { const msg = i18n.t('app.demFailed', { msg: e.message }); set({ demError: msg }); useStore.getState().notify(msg, 'error'); });
  }, [set]);

  // keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable) return;
      const st = useStore.getState();
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) st.redo(); else st.undo(); return; }
      if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); st.redo(); return; }
      if (mod || st.anim.active) { if (e.key === ' ' && st.anim.active) { e.preventDefault(); st.setAnim({ playing: !st.anim.playing }); } return; }
      if ((e.key === 'Delete' || e.key === 'Backspace') && st.selectedVertex != null) {
        const i = st.selectedVertex; st.editPoints((q) => q.filter((_, k) => k !== i)); st.set({ selectedVertex: null });
      } else if (e.key === 'Escape') { st.set({ mode: 'select', selectedVertex: null, highlight: null }); st.setTrain({ placingStopId: null }); }
      else if (e.key === 'd') st.set({ mode: 'draw' });
      else if (e.key === 'v') st.set({ mode: 'select' });
      else if (e.key === 'i') st.set({ mode: 'inspect' });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="flex h-full w-full overflow-hidden">
      <div className={`app-side app-left ${drawer === 'left' ? 'open' : ''}`}><LeftSidebar /></div>
      <main className="relative flex min-w-0 flex-1 flex-col">
        <div className="relative min-h-0 flex-1">
          <MapView />
          <MapToolbar />
          <AnimationBar />
          <Toast />
        </div>
        <BottomPanel />
      </main>
      <div className={`app-side app-right ${drawer === 'right' ? 'open' : ''}`}><RightSidebar /></div>
      {drawer && <button className="app-close" onClick={() => setDrawer(null)} aria-label={t('common.close')}><X size={20} /></button>}
      <a href="./routemap.html" className="app-routes"><TrainFront size={18} /> {t('mobile.trainRoutes')}</a>
      <nav className="app-tabs">
        <button onClick={() => setDrawer(drawer === 'left' ? null : 'left')} aria-expanded={drawer === 'left'}><SlidersHorizontal size={16} /> {t('mobile.tools')}</button>
        <button onClick={() => setDrawer(drawer === 'right' ? null : 'right')} aria-expanded={drawer === 'right'}><Info size={16} /> {t('mobile.analysis')}</button>
      </nav>
    </div>
  );
}
