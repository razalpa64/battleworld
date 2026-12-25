import { describe, expect, it } from 'vitest';
import { MISSION_CATALOG } from '../src/engine/missions';
import {
  findRoadRoute,
  getDriveHeight,
  getRegionAt,
  getRoadSegmentLength,
  LANDMARKS,
  PLAYER_START_SPAWN,
  queryRoadAt,
  ROAD_NODES,
  ROAD_SEGMENTS,
  ROAD_SURFACE_LIFT,
  SERVICE_STATIONS,
  WATER_LEVEL,
} from '../src/engine/worldData';

describe('Solara Bay world graph & driveable surfaces', () => {
  it('spawns the player cleanly on a driveable downtown road above water', () => {
    const rq = queryRoadAt(PLAYER_START_SPAWN.x, PLAYER_START_SPAWN.z);
    const y = getDriveHeight(PLAYER_START_SPAWN.x, PLAYER_START_SPAWN.z);
    expect(rq.onRoad).toBe(true);
    expect(y).toBeGreaterThan(WATER_LEVEL + 1.5);
    expect(getRegionAt(PLAYER_START_SPAWN.x, PLAYER_START_SPAWN.z)).toBe('downtown');
  });

  it('connects all 5 Solara Bay districts with valid non-zero road segments', () => {
    const regions = new Set(ROAD_SEGMENTS.map((s) => getRegionAt(ROAD_NODES[s.a].x, ROAD_NODES[s.a].z)));
    expect(regions.has('downtown')).toBe(true);
    expect(regions.has('coast')).toBe(true);
    expect(regions.has('suburbs')).toBe(true);
    expect(regions.has('harbor')).toBe(true);
    expect(regions.has('mountain')).toBe(true);

    for (const seg of ROAD_SEGMENTS) {
      expect(ROAD_NODES[seg.a]).toBeDefined();
      expect(ROAD_NODES[seg.b]).toBeDefined();
      expect(getRoadSegmentLength(seg)).toBeGreaterThan(10);
    }
  });

  it('ensures Bayview Arch Bridge stays elevated strictly above ocean water level', () => {
    const bridgePt = ROAD_NODES.br_mid;
    const rq = queryRoadAt(bridgePt.x, bridgePt.z);
    const driveY = getDriveHeight(bridgePt.x, bridgePt.z);
    expect(rq.onBridge).toBe(true);
    expect(driveY).toBeGreaterThan(WATER_LEVEL + 6.0);
  });

  it('places every service station, landmark, and event checkpoint at valid finite heights above water', () => {
    for (const st of SERVICE_STATIONS) {
      const y = getDriveHeight(st.x, st.z);
      const rq = queryRoadAt(st.x, st.z);
      expect(Number.isFinite(y)).toBe(true);
      expect(y).toBeGreaterThan(WATER_LEVEL);
      expect(rq.distToRoad, `station ${st.id} dist=${rq.distToRoad.toFixed(1)}`).toBeLessThan(10);
      expect(st.radius ?? 12).toBeGreaterThan(4);
    }

    for (const lm of LANDMARKS) {
      const y = getDriveHeight(lm.x, lm.z);
      expect(Number.isFinite(y)).toBe(true);
      expect(y).toBeGreaterThan(WATER_LEVEL);
    }

    for (const m of MISSION_CATALOG) {
      const sy = getDriveHeight(m.startX, m.startZ);
      const srq = queryRoadAt(m.startX, m.startZ);
      expect(Number.isFinite(sy)).toBe(true);
      expect(sy).toBeGreaterThan(WATER_LEVEL);
      expect(srq.onRoad, `${m.id} start (${m.startX}, ${m.startZ}) dist=${srq.distToRoad.toFixed(1)}`).toBe(true);
      expect(m.checkpoints.length).toBeGreaterThanOrEqual(4);
      for (const cp of m.checkpoints) {
        const cy = getDriveHeight(cp.x, cp.z);
        const crq = queryRoadAt(cp.x, cp.z);
        expect(Number.isFinite(cy)).toBe(true);
        expect(cy).toBeGreaterThan(WATER_LEVEL);
        expect(crq.distToRoad, `${m.id} cp (${cp.label}) (${cp.x}, ${cp.z}) dist=${crq.distToRoad.toFixed(1)}`).toBeLessThan(10);
        expect(cp.radius).toBeGreaterThanOrEqual(12);
      }
    }
  });

  it('computes valid connected Dijkstra GPS routes across all 4 major districts', () => {
    const destinations = [
      { name: 'Marina Coast', x: 520, z: 20 },
      { name: 'Sierra Mountain', x: -190, z: -480 },
      { name: 'Palm Heights Suburbs', x: -330, z: 190 },
      { name: 'Ironworks Docks', x: 340, z: 240 },
    ];
    for (const dest of destinations) {
      const route = findRoadRoute(PLAYER_START_SPAWN.x, PLAYER_START_SPAWN.z, dest.x, dest.z);
      expect(route.length).toBeGreaterThanOrEqual(3);
      const last = route[route.length - 1];
      expect(Math.hypot(last.x - dest.x, last.z - dest.z)).toBeLessThan(1);
    }
    expect(ROAD_SURFACE_LIFT).toBeGreaterThan(0);
  });
});
