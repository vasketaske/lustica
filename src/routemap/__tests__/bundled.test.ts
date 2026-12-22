import { expect, test } from 'vitest';
import { readFileSync } from 'fs';
import { RoadNetwork, unpackNet } from '../roadnet';
import { buildRoutes, matchStations } from '../plan';

test('every proposed route is connected along the bundled OpenStreetMap roads', () => {
  const data = unpackNet(JSON.parse(readFileSync('public/data/lustica_roads.json', 'utf8')));
  const routes = buildRoutes(new RoadNetwork(data), matchStations(data, {}), null);
  expect(routes).toHaveLength(6);
  for (const r of routes) {
    expect(r.legs.filter((l) => !l.ok), r.def.id).toEqual([]);
    expect(r.missingStations, r.def.id).toEqual([]);
  }
  const p1 = routes.find((r) => r.def.id === 'p1')!;
  expect(p1.length).toBeGreaterThan(5000);
  expect(p1.length).toBeLessThan(8000);
}, 30000);
