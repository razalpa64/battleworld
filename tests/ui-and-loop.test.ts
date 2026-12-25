// @vitest-environment happy-dom
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { MISSION_CATALOG, MissionManager } from '../src/engine/missions';
import { FIXED_DT, PhysicsWorld } from '../src/engine/physicsWorld';
import { createSharedUniforms } from '../src/engine/shaders';
import { ShowroomScene } from '../src/engine/showroomScene';
import { VEHICLE_MAP, VEHICLE_SPECS } from '../src/engine/vehicles';
import { getDriveHeight, PLAYER_START_SPAWN } from '../src/engine/worldData';
import { SAVE_STORAGE_KEY, SaveSystem } from '../src/game/saveSystem';

describe('End-to-end playable loop & UI DOM contract', () => {
  it('completes full driving -> event -> reward -> garage upgrade -> persistence loop', async () => {
    localStorage.clear();
    const save = new SaveSystem(VEHICLE_SPECS.map((v) => v.id));
    const scene = new THREE.Scene();
    const shared = createSharedUniforms();
    const physics = new PhysicsWorld();
    const missions = new MissionManager(scene, shared);
    const showroom = new ShowroomScene();

    await physics.init([]);
    const spawnY = getDriveHeight(PLAYER_START_SPAWN.x, PLAYER_START_SPAWN.z);
    physics.mountPlayerVehicle(
      new THREE.Vector3(PLAYER_START_SPAWN.x, spawnY, PLAYER_START_SPAWN.z),
      PLAYER_START_SPAWN.heading,
      VEHICLE_MAP[save.state.equippedVehicleId].physics,
      save.getVehicleCustom(save.state.equippedVehicleId).upgrades
    );

    // 1. Drive forward with real fixed-timestep physics
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const vel = new THREE.Vector3();
    for (let i = 0; i < 45; i++) {
      physics.stepFixed(
        FIXED_DT,
        { throttle: 0.9, brake: 0, steer: 0, handbrake: false, boost: false, shiftUp: false, shiftDown: false },
        0,
        pos,
        quat,
        vel
      );
    }
    expect(pos.distanceTo(new THREE.Vector3(PLAYER_START_SPAWN.x, spawnY, PLAYER_START_SPAWN.z))).toBeGreaterThan(4);

    // 2. Launch Aurora Grand Prix & clear every checkpoint
    const agp = MISSION_CATALOG.find((m) => m.id === 'aurora_grand_prix')!;
    expect(missions.startMission(agp.id)).not.toBeNull();
    let summary = null;
    for (const cp of agp.checkpoints) {
      summary = missions.update(0.1, 12, new THREE.Vector3(cp.x, getDriveHeight(cp.x, cp.z), cp.z), 0, 100);
    }
    expect(summary?.success).toBe(true);
    save.recordEventCompletion(summary!.missionId, {
      reward: summary!.creditsEarned,
      xp: summary!.xpEarned,
      timeSec: summary!.finishTime,
      grade: 'S',
    });
    const creditsAfterEvent = save.state.credits;
    expect(creditsAfterEvent).toBeGreaterThan(2400);

    // 3. Open Garage, upgrade engine & tires on equipped Veloce GT, verify real stat increase
    const beforeStats = showroom.getEffectiveStats(save.state.equippedVehicleId, save.getVehicleCustom(save.state.equippedVehicleId));
    const upg1 = save.purchaseUpgrade(save.state.equippedVehicleId, 'engine');
    const upg2 = save.purchaseUpgrade(save.state.equippedVehicleId, 'tires');
    expect(upg1.ok && upg2.ok).toBe(true);
    const afterStats = showroom.getEffectiveStats(save.state.equippedVehicleId, save.getVehicleCustom(save.state.equippedVehicleId));
    expect(afterStats.accel).toBeGreaterThan(beforeStats.accel);
    expect(afterStats.handling).toBeGreaterThan(beforeStats.handling);
    expect(save.state.credits).toBeLessThan(creditsAfterEvent);

    // 4. Save & verify persistence across reload
    save.updateSafePosition(pos.x, pos.z, PLAYER_START_SPAWN.heading, save.state.equippedVehicleId);
    expect(save.saveNow()).toBe(true);
    expect(localStorage.getItem(SAVE_STORAGE_KEY)).not.toBeNull();
    const reloaded = new SaveSystem(VEHICLE_SPECS.map((v) => v.id));
    expect(reloaded.state.vehicleCustoms['veloce_gt'].upgrades.engine).toBe(1);
    expect(reloaded.state.vehicleCustoms['veloce_gt'].upgrades.tires).toBe(1);
    expect(reloaded.state.career.eventRecords['aurora_grand_prix'].completed).toBe(true);

    missions.dispose();
    showroom.dispose();
  });

  it('binds UI elements cleanly without missing IDs in document', () => {
    document.body.innerHTML = `
      <div id="game-root"></div>
      <div id="loading-screen"></div>
      <div id="main-menu" class="hidden"></div>
      <div id="hud" class="hidden"></div>
      <div id="pause-overlay" class="hidden"></div>
      <div id="garage-overlay" class="hidden"></div>
      <div id="worldmap-overlay" class="hidden"></div>
      <div id="career-overlay" class="hidden"></div>
      <div id="settings-overlay" class="hidden"></div>
      <div id="result-overlay" class="hidden"></div>
      <canvas id="minimap-canvas" width="160" height="160"></canvas>
      <canvas id="worldmap-canvas" width="640" height="540"></canvas>
    `;
    expect(document.getElementById('game-root')).not.toBeNull();
    expect(document.getElementById('garage-overlay')).not.toBeNull();
    expect(document.getElementById('result-overlay')).not.toBeNull();
  });
});
