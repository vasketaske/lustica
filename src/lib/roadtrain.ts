// Tourist road-train feasibility engine.
// Inputs: a route traced along the road centreline, its DEM profile, the stations and a vehicle profile.
// Everything is computed from that geometry and the Copernicus DEM; vehicle figures are user-editable
// presets taken from vendor listings and are NOT verified (see VEHICLE_PRESETS).
import { dist, metersPerDegLat, metersPerDegLon, type LngLat } from './geo';
import { sampleAt, nearestSample, type RouteAnalysis, type Msg } from './analysis';

export type PhaseId = 'p1' | 'p2' | 'p3a' | 'p3b';
export const PHASES: { id: PhaseId; color: string }[] = [
  { id: 'p1', color: '#2f9fe8' },
  { id: 'p2', color: '#f2703c' },
  { id: 'p3a', color: '#a77ff0' },
  { id: 'p3b', color: '#22b884' },
];

export type StopKind = 'station' | 'candidate' | 'attraction';
export type StopCategory = 'beach' | 'marina' | 'restaurant' | 'golf' | 'viewpoint' | 'village' | 'parking' | 'other';
export type StopStatus = 'unplaced' | 'preliminary' | 'verified';

export interface TrainStop {
  id: string;
  phase: PhaseId;
  /** seeded stops carry a translation key; user-created ones a free name */
  nameKey?: string;
  name?: string;
  kind: StopKind;
  category: StopCategory;
  lngLat: LngLat | null;
  status: StopStatus;
  dwellMin: number;
  notes: string;
}

export interface TrainPhase {
  id: PhaseId;
  visible: boolean;
  routeId: string | null;
  /** minimum road width along the route in metres, if surveyed; null = unknown */
  roadWidthM: number | null;
  roadWidthVerified: boolean;
}

export interface Vehicle {
  id: string;
  name: string;
  /** presets are translated through train.vehicles.<id>.name / .source */
  preset?: boolean;
  /** where the figures come from; all presets are unverified vendor listings */
  source: string;
  sourceUrl?: string;
  verified: boolean;
  powertrain: 'electric' | 'diesel';
  units: number;            // tractor + carriages
  unitLengthM: number;      // effective hitch-to-axle length per unit (off-tracking)
  totalLengthM: number;
  widthM: number;
  seats: number;
  maxGradePct: number;      // sustained climbing ability at full load
  minTurnRadiusM: number;   // outer turning radius
  maxSpeedKmh: number;
  massEmptyKg: number;
  powerKw: number;
  batteryKwh: number | null;
  /** fields that are planning assumptions, not stated by the source */
  assumed: (keyof Vehicle)[];
}

/**
 * Presets from vendor listings found online (Dec 2026). NOT verified: dimensions, gradeability and
 * turning radius differ between listings and must be confirmed in writing by the manufacturer.
 * Mass and battery capacity were not stated in the listings and are left as editable assumptions.
 */
export const VEHICLE_PRESETS: Vehicle[] = [
  {
    id: 'elec42', preset: true, name: 'Electric trackless train, loco + 2 carriages (42 seats)',
    source: 'DAMORIDES vendor listing: loco 4.0 × 1.7 m, carriage 4.2 × 1.7 m, 42 passengers, 15 kW, 3–10 km/h, slope ≤ 7°, turning radius 10 m',
    sourceUrl: 'https://damorides.com/trackless-train/electric-tourist-road-train.html', verified: false,
    powertrain: 'electric', units: 3, unitLengthM: 4.2, totalLengthM: 13.4, widthM: 1.7, seats: 42,
    maxGradePct: 12.3, minTurnRadiusM: 10, maxSpeedKmh: 10, massEmptyKg: 4500, powerKw: 15, batteryKwh: null,
    assumed: ['massEmptyKg', 'totalLengthM', 'unitLengthM'],
  },
  {
    id: 'dotto58', preset: true, name: 'Dotto-style road train, loco + 3 carriages (58 seats)',
    source: 'Made-in-China vendor listing (GLRL58): 25.37 × 1.93 × 2.76 m, 20–58 passengers, 20 km/h full load, turning radius 9.5 m, climbing 15 % full load, 96 kW diesel or LiFePO4',
    sourceUrl: 'https://tourist-train.en.made-in-china.com/product/VmKpUfkSVHYQ/China-Wholesale-Price-58-Passengers-Amusement-Park-Rides-Tourist-Dotto-Road-Trackless-Train-Modern-Train-for-Sale.html', verified: false,
    powertrain: 'diesel', units: 4, unitLengthM: 6.3, totalLengthM: 25.4, widthM: 1.93, seats: 58,
    maxGradePct: 15, minTurnRadiusM: 9.5, maxSpeedKmh: 20, massEmptyKg: 7000, powerKw: 96, batteryKwh: null,
    assumed: ['massEmptyKg', 'units', 'unitLengthM'],
  },
  {
    id: 'landtrain', preset: true, name: 'Land train (Severn-Lamb class), electric',
    source: 'Severn-Lamb product page: land train rated 15 % gradient, 12 m outer turning circle (read here as diameter, so radius 6 m: confirm), electric or diesel. Seats and dimensions not stated: placeholders',
    sourceUrl: 'https://www.severn-lamb.com/road-trains', verified: false,
    powertrain: 'electric', units: 4, unitLengthM: 5.5, totalLengthM: 22, widthM: 2.0, seats: 60,
    maxGradePct: 15, minTurnRadiusM: 6, maxSpeedKmh: 20, massEmptyKg: 8000, powerKw: 30, batteryKwh: null,
    assumed: ['units', 'unitLengthM', 'totalLengthM', 'widthM', 'seats', 'massEmptyKg', 'powerKw', 'maxSpeedKmh', 'minTurnRadiusM'],
  },
];

export interface TrainSettings {
  vehicleId: string;
  legalMaxKmh: number;      // reported Montenegrin limit for tourist trains: 20 km/h (to confirm)
  opSpeedKmh: number;
  latAccel: number;         // comfortable lateral acceleration in curves, m/s²
  steepGradePct: number;
  steepSpeedKmh: number;
  stopPenaltyS: number;     // braking + acceleration loss per stop
  layoverMin: number;
  trains: number;
  hoursPerDay: number;
  loadFactor: number;
  clearanceM: number;       // lateral clearance each side
  crr: number;              // rolling resistance coefficient
  driveEff: number;
  regenEff: number;
}

export const DEFAULT_TRAIN_SETTINGS: TrainSettings = {
  vehicleId: 'dotto58', legalMaxKmh: 20, opSpeedKmh: 15, latAccel: 0.8, steepGradePct: 8, steepSpeedKmh: 8,
  stopPenaltyS: 30, layoverMin: 10, trains: 1, hoursPerDay: 10, loadFactor: 0.6, clearanceM: 0.5, crr: 0.015, driveEff: 0.8, regenEff: 0.4,
};

export interface Issue { kind: 'grade' | 'radius' | 'hairpin' | 'width' | 'offRoute'; d0: number; d1: number; value: number; limit: number; stopId?: string }

export interface Leg { fromId: string; toId: string; dist: number; timeS: number; gain: number; loss: number; maxUp: number; maxDown: number }

export interface TrainAnalysis {
  oneWay: number;
  isLoop: boolean;
  roundTrip: number;
  stopChainage: { id: string; d: number; offset: number }[];
  legs: Leg[];
  minRadius: { r: number; d: number };
  sweptWidthAtMin: number;     // vehicle width + off-tracking at the tightest bend (+ clearance)
  maxUp: number; maxDown: number;
  issues: Issue[];
  runTimeS: number;            // one direction, moving + stop penalties
  roundTripS: number;          // both directions + dwell
  cycleS: number;              // + layover
  headwayMin: number;
  departuresPerDay: number;
  seatsPerHour: number;
  paxPerDay: number;
  energyPerRound: number;      // kWh (electric) or litres (diesel)
  energyUnit: 'kWh' | 'L';
  verdict: 'ok' | 'conditional' | 'unsuitable';
  reasons: Msg[];
  curvature: { d: number; r: number }[];
}

/** Off-tracking of an n-unit articulated vehicle on radius R (SAE-type approximation). */
export function offTracking(R: number, units: number, unitLength: number): number {
  if (!isFinite(R)) return 0;
  const s = units * unitLength * unitLength;
  return R * R > s ? R - Math.sqrt(R * R - s) : Infinity;
}

/** Radius of curvature along a polyline, from circumcircles over a fixed chord. */
export function curvatureProfile(points: LngLat[], step = 2, chord = 20): { d: number; r: number; p: LngLat }[] {
  if (points.length < 2) return [];
  const lat0 = points[0][1], kx = metersPerDegLon(lat0), ky = metersPerDegLat(lat0);
  const xy = points.map((p) => [p[0] * kx, p[1] * ky]);
  const dense: { x: number; y: number; d: number; p: LngLat }[] = [];
  let acc = 0;
  for (let i = 1; i < xy.length; i++) {
    const [ax, ay] = xy[i - 1], [bx, by] = xy[i];
    const len = Math.hypot(bx - ax, by - ay);
    if (len === 0) continue;
    const n = Math.max(1, Math.ceil(len / step));
    for (let k = i === 1 ? 0 : 1; k <= n; k++) {
      const t = k / n;
      dense.push({ x: ax + (bx - ax) * t, y: ay + (by - ay) * t, d: acc + len * t, p: [points[i - 1][0] + (points[i][0] - points[i - 1][0]) * t, points[i - 1][1] + (points[i][1] - points[i - 1][1]) * t] });
    }
    acc += len;
  }
  const h = Math.max(1, Math.round(chord / 2 / step));
  return dense.map((c, i) => {
    const a = dense[Math.max(0, i - h)], b = dense[Math.min(dense.length - 1, i + h)];
    if (a === c || b === c) return { d: c.d, r: Infinity, p: c.p };
    const ab = Math.hypot(b.x - a.x, b.y - a.y), ac = Math.hypot(c.x - a.x, c.y - a.y), bc = Math.hypot(b.x - c.x, b.y - c.y);
    const area2 = Math.abs((c.x - a.x) * (b.y - a.y) - (b.x - a.x) * (c.y - a.y));
    return { d: c.d, r: area2 < 1e-6 ? Infinity : (ab * ac * bc) / (2 * area2), p: c.p };
  });
}

function runs(flags: boolean[], ds: number[], values: number[], pick: 'max' | 'min') {
  const out: { d0: number; d1: number; value: number }[] = [];
  let st = -1, v = 0;
  for (let i = 0; i <= flags.length; i++) {
    if (i < flags.length && flags[i]) {
      if (st < 0) { st = i; v = values[i]; } else v = pick === 'max' ? Math.max(v, values[i]) : Math.min(v, values[i]);
    } else if (st >= 0) { out.push({ d0: ds[st], d1: ds[i - 1], value: v }); st = -1; }
  }
  return out;
}

export function analyzeTrain(route: LngLat[], a: RouteAnalysis, stops: TrainStop[], phase: TrainPhase, veh: Vehicle, s: TrainSettings): TrainAnalysis {
  const issues: Issue[] = [];
  const reasons: Msg[] = [];
  // --- stations: chainage along the route
  const placed = stops.filter((x) => x.kind === 'station' && x.lngLat);
  const stopChainage = placed.map((x) => { const n = nearestSample(a.samples, x.lngLat!); return { id: x.id, d: n.s.d, offset: n.dist }; });
  for (const sc of stopChainage) if (sc.offset > 40) issues.push({ kind: 'offRoute', d0: sc.d, d1: sc.d, value: sc.offset, limit: 40, stopId: sc.id });
  // --- gradients against vehicle limit (windowed DEM gradient)
  const g = a.samples.map((x) => x.g), ds = a.samples.map((x) => x.d);
  for (const r of runs(g.map((x) => x > veh.maxGradePct), ds, g, 'max')) issues.push({ kind: 'grade', ...r, limit: veh.maxGradePct });
  for (const r of runs(g.map((x) => -x > veh.maxGradePct), ds, g.map((x) => -x), 'max')) issues.push({ kind: 'grade', ...r, value: -r.value, limit: -veh.maxGradePct });
  // --- curvature
  const curv = curvatureProfile(route);
  const cr = curv.map((c) => c.r), cd = curv.map((c) => c.d);
  for (const r of runs(cr.map((x) => x < veh.minTurnRadiusM), cd, cr, 'min')) issues.push({ kind: 'radius', ...r, limit: veh.minTurnRadiusM });
  // hairpins: heading change ≥ 120° within 40 m
  for (let i = 0; i < curv.length; i++) {
    const j = curv.findIndex((c, k) => k > i && c.d - curv[i].d >= 40);
    if (j < 0) break;
    const h = (p: LngLat, q: LngLat) => Math.atan2((q[0] - p[0]) * metersPerDegLon(p[1]), (q[1] - p[1]) * metersPerDegLat(p[1]));
    const i2 = Math.min(i + 3, curv.length - 1), j2 = Math.max(j - 3, 0);
    const turn = Math.abs(((h(curv[i].p, curv[i2].p) - h(curv[j2].p, curv[j].p)) * 180) / Math.PI + 540) % 360 - 180;
    if (Math.abs(turn) >= 120 && !issues.some((x) => x.kind === 'hairpin' && x.d1 >= curv[i].d)) issues.push({ kind: 'hairpin', d0: curv[i].d, d1: curv[j].d, value: Math.abs(turn), limit: 120 });
  }
  let minR = { r: Infinity, d: 0 };
  for (const c of curv) if (c.r < minR.r) minR = { r: c.r, d: c.d };
  const ot = offTracking(Math.max(minR.r, 0.01), veh.units, veh.unitLengthM);
  const swept = veh.widthM + ot + 2 * s.clearanceM;
  if (phase.roadWidthM != null && swept > phase.roadWidthM) issues.push({ kind: 'width', d0: minR.d, d1: minR.d, value: swept, limit: phase.roadWidthM });

  // --- speed profile and running time (one direction)
  const vmax = Math.min(s.opSpeedKmh, s.legalMaxKmh, veh.maxSpeedKmh) / 3.6;
  const rAt = (d: number) => { let lo = 0, hi = curv.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (curv[m].d <= d) lo = m; else hi = m; } return curv.length ? curv[lo].r : Infinity; };
  const timeBetween = (d0: number, d1: number) => {
    let t = 0;
    const step = 5;
    for (let d = d0; d < d1; d += step) {
      const seg = Math.min(step, d1 - d), mid = d + seg / 2;
      const sm = sampleAt(a.samples, mid);
      let v = Math.min(vmax, Math.sqrt(s.latAccel * rAt(mid)));
      if (Math.abs(sm.g) >= s.steepGradePct) v = Math.min(v, s.steepSpeedKmh / 3.6);
      t += seg / Math.max(v, 0.5);
    }
    return t;
  };
  const order = [...stopChainage].sort((x, y) => x.d - y.d);
  const legs: Leg[] = [];
  for (let i = 1; i < order.length; i++) {
    const p = order[i - 1], q = order[i];
    const seg = a.samples.filter((x) => x.d >= p.d && x.d <= q.d);
    let gain = 0, loss = 0, mu = 0, md = 0;
    for (let k = 1; k < seg.length; k++) { const dh = seg[k].e - seg[k - 1].e; if (dh > 0) gain += dh; else loss -= dh; }
    for (const x of seg) { mu = Math.max(mu, x.g); md = Math.min(md, x.g); }
    legs.push({ fromId: p.id, toId: q.id, dist: q.d - p.d, timeS: timeBetween(p.d, q.d) + s.stopPenaltyS, gain, loss, maxUp: mu, maxDown: md });
  }
  const oneWay = a.distance;
  const isLoop = dist(route[0], route[route.length - 1]) < 100;
  const runTimeS = timeBetween(0, oneWay) + s.stopPenaltyS * Math.max(0, placed.length - 1);
  const dwellS = placed.reduce((sum, x) => sum + x.dwellMin * 60, 0);
  const roundTripS = isLoop ? runTimeS + dwellS : 2 * runTimeS + 2 * dwellS - (placed.length ? (placed[placed.length - 1].dwellMin * 60) : 0);
  const cycleS = roundTripS + s.layoverMin * 60;
  const headwayMin = cycleS / 60 / Math.max(1, s.trains);
  const departuresPerDay = Math.floor((s.hoursPerDay * 3600) / cycleS) * Math.max(1, s.trains);
  const seatsPerHour = veh.seats * (60 / headwayMin);
  const paxPerDay = departuresPerDay * veh.seats * s.loadFactor;

  // --- energy per round trip (physics; efficiencies are assumptions)
  const m = veh.massEmptyKg + veh.seats * s.loadFactor * 75, G = 9.81;
  const roll = s.crr * m * G * (isLoop ? oneWay : 2 * oneWay);
  const climb = m * G * (isLoop ? a.gainRaw : a.gainRaw + a.lossRaw);
  const descent = m * G * (isLoop ? a.lossRaw : a.gainRaw + a.lossRaw);
  const mechJ = roll + climb;
  let energy: number, unit: 'kWh' | 'L';
  if (veh.powertrain === 'electric') { energy = Math.max(0, mechJ / s.driveEff - descent * s.regenEff) / 3.6e6; unit = 'kWh'; }
  else { energy = mechJ / 0.3 / 3.6e6 / 9.9; unit = 'L'; } // ~30 % engine efficiency, ~9.9 kWh per litre of diesel

  // --- verdict
  const gradeIssues = issues.filter((x) => x.kind === 'grade');
  const radiusIssues = issues.filter((x) => x.kind === 'radius');
  let verdict: TrainAnalysis['verdict'] = 'ok';
  if (gradeIssues.length) { verdict = 'unsuitable'; reasons.push({ key: 'train.reason.grade', params: { n: gradeIssues.length, v: Math.max(...gradeIssues.map((x) => Math.abs(x.value))), lim: veh.maxGradePct } }); }
  if (radiusIssues.length) { verdict = 'unsuitable'; reasons.push({ key: 'train.reason.radius', params: { n: radiusIssues.length, r: minR.r, lim: veh.minTurnRadiusM } }); }
  if (issues.some((x) => x.kind === 'width')) { verdict = 'unsuitable'; reasons.push({ key: 'train.reason.width', params: { need: swept, have: phase.roadWidthM ?? 0 } }); }
  if (verdict !== 'unsuitable') {
    if (phase.roadWidthM == null || !phase.roadWidthVerified) { verdict = 'conditional'; reasons.push({ key: 'train.reason.widthUnknown', params: { need: swept } }); }
    if (!veh.verified) { verdict = 'conditional'; reasons.push({ key: 'train.reason.vehicleUnverified' }); }
    if (issues.some((x) => x.kind === 'hairpin')) { verdict = 'conditional'; reasons.push({ key: 'train.reason.hairpin', params: { n: issues.filter((x) => x.kind === 'hairpin').length } }); }
    if (placed.some((x) => x.status !== 'verified')) { verdict = 'conditional'; reasons.push({ key: 'train.reason.stationsPreliminary' }); }
  }
  reasons.push({ key: 'train.reason.geometry' });
  return {
    oneWay, isLoop, roundTrip: isLoop ? oneWay : 2 * oneWay, stopChainage, legs, minRadius: minR, sweptWidthAtMin: swept,
    maxUp: a.maxUp.pct, maxDown: a.maxDown.pct, issues, runTimeS, roundTripS, cycleS, headwayMin, departuresPerDay, seatsPerHour, paxPerDay,
    energyPerRound: energy, energyUnit: unit, verdict, reasons, curvature: curv.map((c) => ({ d: c.d, r: c.r })),
  };
}

/** Seeded network from the project brief. Coordinates are deliberately empty: each station must be placed and verified. */
export function seedStops(): TrainStop[] {
  const mk = (phase: PhaseId, keys: string[], cats: StopCategory[]): TrainStop[] =>
    keys.map((k, i) => ({ id: `${phase}-${i}`, phase, nameKey: `train.stop.${phase}.${k}`, kind: 'station', category: cats[i], lngLat: null, status: 'unplaced', dwellMin: i === 0 || i === keys.length - 1 ? 3 : 2, notes: '' }));
  return [
    ...mk('p1', ['golf', 'tennis', 'cedi', 'cave', 'marina', 'almara', 'pecka', 'azuro'], ['golf', 'other', 'beach', 'other', 'beach', 'restaurant', 'beach', 'beach']),
    ...mk('p2', ['centrale', 'miriste', 'zanjice', 'rose'], ['parking', 'beach', 'beach', 'village']),
    ...mk('p3a', ['krasici', 'bjelila', 'krtoli'], ['village', 'village', 'village']),
    ...mk('p3b', ['centrale', 'radovici', 'krtoli'], ['parking', 'village', 'village']),
  ];
}

export const defaultPhases = (): TrainPhase[] => PHASES.map((p) => ({ id: p.id, visible: true, routeId: null, roadWidthM: null, roadWidthVerified: false }));

/** Display name / source of a vehicle in the current (or given) language. */
export function vehicleText(v: Vehicle, t: (k: string) => string, field: 'name' | 'source'): string {
  return v.preset ? t(`train.vehicles.${v.id}.${field}`) : v[field];
}
