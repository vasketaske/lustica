import { useMemo } from 'react';
import { useStore } from '../store';
import { analyzeRoute, type AnalysisResult, type Route, type RouteAnalysis, type AnalysisSettings } from './analysis';
import type { Dem } from './dem';
import type { LngLat } from './geo';
import { analyzeTrain, type PhaseId, type TrainAnalysis, type TrainStop, type Vehicle } from './roadtrain';


// Cache keyed on the (immutable) points array so unchanged routes are never re-analysed.
const cache = new WeakMap<LngLat[], { dem: Dem; s: AnalysisSettings; res: AnalysisResult }>();

export function analysisFor(route: Route, dem: Dem | null, s: AnalysisSettings): AnalysisResult | null {
  if (!dem) return null;
  const c = cache.get(route.points);
  if (c && c.dem === dem && c.s === s) return c.res;
  const res = analyzeRoute(route.points, dem, s);
  cache.set(route.points, { dem, s, res });
  return res;
}

export function useActiveAnalysis(): { route: Route | null; result: AnalysisResult | null; a: RouteAnalysis | null } {
  const route = useStore((s) => s.routes.find((r) => r.id === s.activeId) ?? null);
  const dem = useStore((s) => s.dem);
  const settings = useStore((s) => s.settings);
  const result = useMemo(() => (route ? analysisFor(route, dem, settings) : null), [route, dem, settings]);
  return { route, result, a: result && result.ok ? result : null };
}

export function useAllAnalyses(): Map<string, RouteAnalysis | null> {
  const routes = useStore((s) => s.routes);
  const dem = useStore((s) => s.dem);
  const settings = useStore((s) => s.settings);
  return useMemo(() => {
    const m = new Map<string, RouteAnalysis | null>();
    for (const r of routes) { const res = analysisFor(r, dem, settings); m.set(r.id, res && res.ok ? res : null); }
    return m;
  }, [routes, dem, settings]);
}

/** Diverging uphill/downhill colour ramp used on both the map and the profile chart. */
const GRAD_STOPS: [number, [number, number, number]][] = [
  [-30, [30, 91, 216]], [-15, [74, 168, 255]], [-5, [169, 220, 255]], [0, [242, 242, 234]],
  [5, [255, 208, 138]], [15, [255, 138, 61]], [30, [224, 48, 47]],
];
export function gradColor(g: number): string {
  const x = Math.max(-30, Math.min(30, g));
  for (let i = 1; i < GRAD_STOPS.length; i++) {
    const [g1, c1] = GRAD_STOPS[i];
    if (x <= g1) {
      const [g0, c0] = GRAD_STOPS[i - 1];
      const t = (x - g0) / (g1 - g0);
      const c = c0.map((v, k) => Math.round(v + (c1[k] - v) * t));
      return `rgb(${c[0]},${c[1]},${c[2]})`;
    }
  }
  return 'rgb(224,48,47)';
}
export const GRAD_LEGEND = GRAD_STOPS.map(([g]) => g);

// ---------- road-train ----------

export interface PhaseResult { phase: PhaseId; route: Route | null; a: RouteAnalysis | null; ta: TrainAnalysis | null; stops: TrainStop[]; vehicle: Vehicle }

export function useTrainResults(): Map<PhaseId, PhaseResult> {
  const routes = useStore((s) => s.routes);
  const dem = useStore((s) => s.dem);
  const settings = useStore((s) => s.settings);
  const train = useStore((s) => s.train);
  return useMemo(() => {
    const out = new Map<PhaseId, PhaseResult>();
    const vehicle = train.vehicles.find((v) => v.id === train.settings.vehicleId) ?? train.vehicles[0];
    for (const ph of train.phases) {
      const stops = train.stops.filter((s) => s.phase === ph.id);
      const route = routes.find((r) => r.id === ph.routeId) ?? null;
      const res = route ? analysisFor(route, dem, settings) : null;
      const a = res && res.ok ? res : null;
      const ta = route && a ? analyzeTrain(route.points, a, stops, ph, vehicle, train.settings) : null;
      out.set(ph.id, { phase: ph.id, route, a, ta, stops, vehicle });
    }
    return out;
  }, [routes, dem, settings, train]);
}
