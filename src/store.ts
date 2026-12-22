import { create } from 'zustand';
import type { Route, AnalysisSettings } from './lib/analysis';
import type { LngLat } from './lib/geo';
import type { Dem } from './lib/dem';
import { ROUTE_COLORS, type BasemapId } from './config';
import i18n from './i18n';
import { seedStops, defaultPhases, VEHICLE_PRESETS, DEFAULT_TRAIN_SETTINGS, type TrainStop, type TrainPhase, type Vehicle, type TrainSettings, type PhaseId } from './lib/roadtrain';

export type Mode = 'select' | 'draw' | 'inspect' | 'placeStop';
export type CameraMode = 'follow' | 'cinematic' | 'top' | 'free';

export interface Layers {
  basemap: BasemapId;
  labels: boolean;
  hillshade: boolean;
  contours: boolean;
  buildings: boolean;
  slope: boolean;
  slopeOpacity: number;
  coverage: boolean;
  is3d: boolean;
  exaggeration: number;
  routeColoring: 'solid' | 'gradient';
}

export interface Inspection { lngLat: LngLat; elevation: number | null; slopePct: number | null; aspect: number | null }

export interface SavedProject { id: string; name: string; savedAt: number; routes: Route[]; layers?: Partial<Layers>; settings?: AnalysisSettings; train?: Partial<State['train']> }

interface Anim { active: boolean; playing: boolean; d: number; speed: number; camera: CameraMode }

interface State {
  dem: Dem | null; demError: string | null;
  routes: Route[]; activeId: string | null; compareIds: string[];
  past: Route[][]; future: Route[][];
  mode: Mode; selectedVertex: number | null;
  layers: Layers; settings: AnalysisSettings;
  hoverD: number | null; highlight: { d0: number; d1: number } | null;
  inspection: Inspection | null;
  anim: Anim;
  animCam: { pitch: number; distance: number; rotate: number };
  toast: { msg: string; kind: 'info' | 'error'; id: number } | null;
  projects: SavedProject[];
  bottomTab: 'profile' | 'compare' | 'network';
  workspace: 'terrain' | 'train';
  train: { stops: TrainStop[]; phases: TrainPhase[]; vehicles: Vehicle[]; settings: TrainSettings; placingStopId: string | null; selectedStopId: string | null };
  setTrain: (p: Partial<State['train']>) => void;
  updateStop: (id: string, p: Partial<TrainStop>) => void;
  updatePhase: (id: PhaseId, p: Partial<TrainPhase>) => void;
  updateVehicle: (id: string, p: Partial<Vehicle>) => void;
  setTrainSettings: (p: Partial<TrainSettings>) => void;
  // actions
  set: (p: Partial<State>) => void;
  setLayers: (p: Partial<Layers>) => void;
  setSettings: (p: Partial<AnalysisSettings>) => void;
  setAnim: (p: Partial<Anim>) => void;
  setAnimCam: (p: Partial<State['animCam']>) => void;
  notify: (msg: string, kind?: 'info' | 'error') => void;
  newRoute: (init?: Partial<Route>) => string;
  addRoutes: (rs: Partial<Route>[]) => void;
  deleteRoute: (id: string) => void;
  duplicateRoute: (id: string) => void;
  updateMeta: (id: string, p: Partial<Pick<Route, 'name' | 'description' | 'color' | 'visible'>>) => void;
  editPoints: (fn: (pts: LngLat[]) => LngLat[], id?: string) => void;
  beginLive: () => void; liveMove: (i: number, p: LngLat) => void; endLive: () => void;
  undo: () => void; redo: () => void;
  saveProject: (name: string) => void; loadProject: (p: SavedProject) => void; deleteProject: (id: string) => void;
}

const uid = () => Math.random().toString(36).slice(2, 10);
const LS_ROUTES = 'lustica.workspace.v1';
const LS_PROJECTS = 'lustica.projects.v1';

function readLS<T>(k: string, fallback: T): T {
  try { const v = localStorage.getItem(k); return v ? (JSON.parse(v) as T) : fallback; } catch { return fallback; }
}

const defaultLayers: Layers = {
  basemap: 'satellite', labels: false, hillshade: true, contours: false, buildings: false,
  slope: false, slopeOpacity: 0.65, coverage: true, is3d: true, exaggeration: 1.3, routeColoring: 'gradient',
};
const ws = readLS<{ routes?: Route[]; activeId?: string | null; layers?: Partial<Layers>; settings?: AnalysisSettings; train?: Partial<State['train']> }>(LS_ROUTES, {});

let liveSnapshot: Route[] | null = null;
let toastId = 0;

export const useStore = create<State>((set, get) => {
  const commit = (routes: Route[], extra: Partial<State> = {}) =>
    set((s) => ({ routes, past: [...s.past, s.routes].slice(-100), future: [], ...extra }));

  return {
    dem: null, demError: null,
    routes: ws.routes ?? [], activeId: ws.activeId ?? ws.routes?.[0]?.id ?? null, compareIds: [],
    past: [], future: [],
    mode: 'select', selectedVertex: null,
    layers: { ...defaultLayers, ...(ws.layers ?? {}) },
    settings: ws.settings ?? { gradientWindow: 50, ascentThreshold: 2 },
    hoverD: null, highlight: null, inspection: null,
    anim: { active: false, playing: false, d: 0, speed: 1, camera: 'follow' },
    animCam: { pitch: 62, distance: 650, rotate: 0 },
    toast: null,
    projects: readLS<SavedProject[]>(LS_PROJECTS, []),
    bottomTab: 'profile',
    workspace: 'terrain',
    train: {
      stops: ws.train?.stops ?? seedStops(),
      phases: ws.train?.phases ?? defaultPhases(),
      vehicles: ws.train?.vehicles ?? VEHICLE_PRESETS,
      settings: { ...DEFAULT_TRAIN_SETTINGS, ...(ws.train?.settings ?? {}) },
      placingStopId: null, selectedStopId: null,
    },
    setTrain: (p) => set((s) => ({ train: { ...s.train, ...p } })),
    updateStop: (id, p) => set((s) => ({ train: { ...s.train, stops: s.train.stops.map((x) => (x.id === id ? { ...x, ...p } : x)) } })),
    updatePhase: (id, p) => set((s) => ({ train: { ...s.train, phases: s.train.phases.map((x) => (x.id === id ? { ...x, ...p } : x)) } })),
    updateVehicle: (id, p) => set((s) => ({ train: { ...s.train, vehicles: s.train.vehicles.map((x) => (x.id === id ? { ...x, ...p } : x)) } })),
    setTrainSettings: (p) => set((s) => ({ train: { ...s.train, settings: { ...s.train.settings, ...p } } })),

    set: (p) => set(p),
    setLayers: (p) => set((s) => ({ layers: { ...s.layers, ...p } })),
    setSettings: (p) => set((s) => ({ settings: { ...s.settings, ...p } })),
    setAnim: (p) => set((s) => ({ anim: { ...s.anim, ...p } })),
    setAnimCam: (p) => set((s) => ({ animCam: { ...s.animCam, ...p } })),
    notify: (msg, kind = 'info') => set({ toast: { msg, kind, id: ++toastId } }),

    newRoute: (init) => {
      const s = get();
      const id = uid();
      const used = new Set(s.routes.map((r) => r.color));
      const color = ROUTE_COLORS.find((c) => !used.has(c)) ?? ROUTE_COLORS[s.routes.length % ROUTE_COLORS.length];
      const r: Route = { id, name: i18n.t('routes.defaultName', { n: s.routes.length + 1 }), description: '', color, points: [], visible: true, createdAt: Date.now(), ...init };
      commit([...s.routes, r], { activeId: id, selectedVertex: null });
      return id;
    },
    addRoutes: (rs) => {
      const s = get();
      const made: Route[] = rs.map((r, i) => ({
        id: uid(), name: r.name ?? i18n.t('routes.importedName', { n: i + 1 }), description: r.description ?? '', points: r.points ?? [], visible: true, createdAt: Date.now(),
        color: ROUTE_COLORS[(s.routes.length + i) % ROUTE_COLORS.length],
      }));
      commit([...s.routes, ...made], { activeId: made[0]?.id ?? s.activeId, selectedVertex: null });
    },
    deleteRoute: (id) => {
      const s = get();
      const routes = s.routes.filter((r) => r.id !== id);
      commit(routes, { activeId: s.activeId === id ? routes[0]?.id ?? null : s.activeId, compareIds: s.compareIds.filter((c) => c !== id), selectedVertex: null });
    },
    duplicateRoute: (id) => {
      const s = get(); const r = s.routes.find((x) => x.id === id); if (!r) return;
      const nid = uid();
      commit([...s.routes, { ...r, id: nid, name: `${r.name} ${i18n.t('routes.copySuffix')}`, points: [...r.points], createdAt: Date.now(), color: ROUTE_COLORS[s.routes.length % ROUTE_COLORS.length] }], { activeId: nid });
    },
    updateMeta: (id, p) => set((s) => ({ routes: s.routes.map((r) => (r.id === id ? { ...r, ...p } : r)) })),
    editPoints: (fn, id) => {
      const s = get(); const rid = id ?? s.activeId; if (!rid) return;
      commit(s.routes.map((r) => (r.id === rid ? { ...r, points: fn(r.points) } : r)));
    },
    beginLive: () => { liveSnapshot = get().routes; },
    liveMove: (i, p) => set((s) => ({ routes: s.routes.map((r) => (r.id === s.activeId ? { ...r, points: r.points.map((q, k) => (k === i ? p : q)) } : r)) })),
    endLive: () => {
      if (!liveSnapshot) return;
      const snap = liveSnapshot; liveSnapshot = null;
      set((s) => ({ past: [...s.past, snap].slice(-100), future: [] }));
    },
    undo: () => set((s) => {
      if (!s.past.length) return {};
      const prev = s.past[s.past.length - 1];
      return { routes: prev, past: s.past.slice(0, -1), future: [s.routes, ...s.future], selectedVertex: null,
        activeId: prev.some((r) => r.id === s.activeId) ? s.activeId : prev[0]?.id ?? null };
    }),
    redo: () => set((s) => {
      if (!s.future.length) return {};
      const next = s.future[0];
      return { routes: next, future: s.future.slice(1), past: [...s.past, s.routes], selectedVertex: null,
        activeId: next.some((r) => r.id === s.activeId) ? s.activeId : next[0]?.id ?? null };
    }),

    saveProject: (name) => {
      const s = get();
      const existing = s.projects.find((p) => p.name === name);
      const p: SavedProject = { id: existing?.id ?? uid(), name, savedAt: Date.now(), routes: s.routes, layers: s.layers, settings: s.settings, train: { stops: s.train.stops, phases: s.train.phases, vehicles: s.train.vehicles, settings: s.train.settings } };
      const projects = [p, ...s.projects.filter((x) => x.id !== p.id)];
      try { localStorage.setItem(LS_PROJECTS, JSON.stringify(projects)); set({ projects }); get().notify(i18n.t('notify.projectSaved', { name })); }
      catch { get().notify(i18n.t('notify.storageFull'), 'error'); }
    },
    loadProject: (p) => {
      commit(p.routes ?? [], { activeId: p.routes?.[0]?.id ?? null, compareIds: [], selectedVertex: null });
      if (p.layers) set((s) => ({ layers: { ...s.layers, ...p.layers } }));
      if (p.settings) set({ settings: p.settings });
      if (p.train) set((s) => ({ train: { ...s.train, ...p.train, placingStopId: null, selectedStopId: null } }));
      get().notify(i18n.t('notify.projectLoaded', { name: p.name, count: p.routes?.length ?? 0 }));
    },
    deleteProject: (id) => {
      const projects = get().projects.filter((p) => p.id !== id);
      try { localStorage.setItem(LS_PROJECTS, JSON.stringify(projects)); } catch { /* ignore */ }
      set({ projects });
    },
  };
});

// autosave workspace
let saveTimer: number | undefined;
useStore.subscribe((s, prev) => {
  if (s.routes === prev.routes && s.layers === prev.layers && s.settings === prev.settings && s.activeId === prev.activeId && s.train === prev.train) return;
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    try { localStorage.setItem(LS_ROUTES, JSON.stringify({ routes: s.routes, activeId: s.activeId, layers: s.layers, settings: s.settings, train: { stops: s.train.stops, phases: s.train.phases, vehicles: s.train.vehicles, settings: s.train.settings } })); } catch { /* storage unavailable */ }
  }, 400);
});

export const activeRoute = (s: { routes: Route[]; activeId: string | null }) => s.routes.find((r) => r.id === s.activeId) ?? null;
