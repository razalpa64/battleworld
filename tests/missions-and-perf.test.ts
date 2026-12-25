import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { MISSION_CATALOG, MissionManager } from '../src/engine/missions';
import { createSharedUniforms } from '../src/engine/shaders';
import { createVehicleMesh, VEHICLE_MAP } from '../src/engine/vehicles';
import { getDriveHeight } from '../src/engine/worldData';
import { PerformanceMonitor } from '../src/game/perfMonitor';

describe('MissionManager events & checkpoints', () => {
  it('launches every mission in catalog, triggers checkpoint progression, and aborts cleanly', () => {
    const scene = new THREE.Scene();
    const mm = new MissionManager(scene, createSharedUniforms());

    for (const def of MISSION_CATALOG) {
      const started = mm.startMission(def.id);
      expect(started?.id).toBe(def.id);
      expect(mm.progress.activeMission?.id).toBe(def.id);
      expect(mm.progress.totalCheckpoints).toBe(def.checkpoints.length);

      // Drive player sequentially through every checkpoint center at true road/bridge elevation
      let finished = null;
      for (const cp of def.checkpoints) {
        const pos = new THREE.Vector3(cp.x, getDriveHeight(cp.x, cp.z), cp.z);
        finished = mm.update(0.05, 10, pos, 900, 100);
      }
      expect(finished, def.id).not.toBeNull();
      expect(finished!.missionId).toBe(def.id);
      expect(finished!.success).toBe(true);
      expect(finished!.creditsEarned).toBeGreaterThan(0);
      expect(finished!.xpEarned).toBeGreaterThan(0);
    }

    // Start a race then abort and verify zero leaked rival meshes
    mm.startMission('aurora_grand_prix');
    expect(mm.getActiveRivalCount()).toBeGreaterThan(0);
    mm.abortMission();
    expect(mm.progress.activeMission).toBeNull();
    expect(mm.getActiveRivalCount()).toBe(0);
    mm.dispose();
  });

  it('fails a time trial when timer runs out', () => {
    const scene = new THREE.Scene();
    const mm = new MissionManager(scene, createSharedUniforms());
    mm.startMission('coastal_bridge_sprint');
    const farPos = new THREE.Vector3(-400, 4, 300);
    const res = mm.update(120, 200, farPos, 0, 100);
    expect(res).not.toBeNull();
    expect(res!.success).toBe(false);
    expect(res!.creditsEarned).toBeGreaterThanOrEqual(0);
    mm.dispose();
  });
});

describe('Vehicle graceful procedural fallback without loaded GLBs', () => {
  it('creates a driveable 3D vehicle even when all GLB assets fail to load', () => {
    const shared = createSharedUniforms();
    const veh = createVehicleMesh(VEHICLE_MAP.veloce_gt, shared, true);
    expect(veh.group).toBeDefined();
    expect(veh.bodyGroup.children.length).toBeGreaterThan(2);
    expect(veh.wheels.length).toBe(4);
    expect(veh.measuredH).toBeGreaterThan(0.6);
    veh.dispose();
  });
});

describe('PerformanceMonitor honest telemetry & hysteresis', () => {
  it('tracks real FPS, frame ms, P95, stats, and quality adjustment cooldown', () => {
    const pm = new PerformanceMonitor();
    const stats = {
      drawCalls: 140,
      triangles: 185000,
      loadedChunks: 18,
      totalChunks: 32,
      activeVehicles: 12,
      activeNpcs: 14,
      physicsMs: 0.85,
      renderMs: 6.4,
      preset: 'high' as const,
      resolutionScale: 1.0,
      adaptiveActive: true,
    };

    let snap = pm.recordFrame(16.6, 0.8, 6.2, stats);
    for (let i = 0; i < 40; i++) {
      snap = pm.recordFrame(16.6, 0.9, 6.4, stats);
    }
    expect(snap.fps).toBeGreaterThanOrEqual(55);
    expect(snap.avgFps).toBeGreaterThanOrEqual(55);
    expect(snap.frameTimeMs).toBeGreaterThan(15);
    expect(snap.p95FrameTimeMs).toBeGreaterThan(15);
    expect(snap.drawCalls).toBe(140);
    expect(snap.triangles).toBe(185000);
    expect(snap.loadedChunks).toBe(18);
    expect(snap.samples.length).toBeGreaterThan(10);

    expect(pm.canAdjustQuality(1.0, 4.0)).toBe(true);
    expect(pm.canAdjustQuality(2.5, 4.0)).toBe(false);
    expect(pm.canAdjustQuality(6.0, 4.0)).toBe(true);
  });
});
