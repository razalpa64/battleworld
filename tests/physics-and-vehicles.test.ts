import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { FIXED_DT, PhysicsWorld, VehicleControlsInput } from '../src/engine/physicsWorld';
import { ShowroomScene } from '../src/engine/showroomScene';
import { VEHICLE_MAP, VEHICLE_SPECS } from '../src/engine/vehicles';
import { getDriveHeight, PLAYER_START_SPAWN, WATER_LEVEL } from '../src/engine/worldData';
import { createDefaultVehicleCustom } from '../src/game/saveSystem';

const idleInput = (): VehicleControlsInput => ({
  throttle: 0,
  brake: 0,
  steer: 0,
  handbrake: false,
  boost: false,
  shiftUp: false,
  shiftDown: false,
});

describe('Vehicle specs, upgrades & fixed-timestep physics', () => {
  it('defines 11 distinct vehicles with valid physics parameters', () => {
    expect(VEHICLE_SPECS.length).toBe(11);
    const maxSpeeds = new Set(VEHICLE_SPECS.map((v) => v.physics.maxSpeedKmh));
    expect(maxSpeeds.size).toBeGreaterThanOrEqual(8);
    for (const spec of VEHICLE_SPECS) {
      expect(spec.physics.massKg).toBeGreaterThan(800);
      expect(spec.physics.maxSpeedKmh).toBeGreaterThan(140);
      expect(spec.physics.baseGrip).toBeGreaterThan(1.5);
    }
  });

  it('applies performance upgrades cleanly to effective showroom stats', () => {
    const showroom = new ShowroomScene();
    const custom0 = createDefaultVehicleCustom('veloce_gt');
    const stock = showroom.getEffectiveStats('veloce_gt', custom0);
    const tunedCustom = {
      ...custom0,
      upgrades: { engine: 3, tires: 3, suspension: 3, nitro: 3 },
    };
    const tuned = showroom.getEffectiveStats('veloce_gt', tunedCustom);
    expect(tuned.maxSpeed).toBeGreaterThan(stock.maxSpeed);
    expect(tuned.accel).toBeGreaterThan(stock.accel);
    expect(tuned.handling).toBeGreaterThan(stock.handling);
    expect(tuned.braking).toBeGreaterThan(stock.braking);
    showroom.dispose();
  });

  it('runs deterministic fixed-timestep driving: accelerate, steer, drift, boost & brake', async () => {
    const pw = new PhysicsWorld();
    await pw.init([]);
    const spawnPos = new THREE.Vector3(
      PLAYER_START_SPAWN.x,
      getDriveHeight(PLAYER_START_SPAWN.x, PLAYER_START_SPAWN.z),
      PLAYER_START_SPAWN.z
    );
    pw.mountPlayerVehicle(spawnPos, PLAYER_START_SPAWN.heading, VEHICLE_MAP.veloce_gt.physics);

    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const vel = new THREE.Vector3();

    // 1. Accelerate forward for 90 fixed ticks (1.5s)
    const accelIn = { ...idleInput(), throttle: 1 };
    let lastTel = null;
    for (let i = 0; i < 90; i++) {
      lastTel = pw.stepFixed(FIXED_DT, accelIn, 0.0, pos, quat, vel);
    }
    expect(lastTel).not.toBeNull();
    expect(lastTel!.speedKmh).toBeGreaterThan(45);
    expect(pos.x).toBeGreaterThan(spawnPos.x + 8);
    expect(pos.y).toBeGreaterThan(WATER_LEVEL + 1.0);

    // Snapshot does not mutate physics state
    const snapBefore = pw.getTelemetrySnapshot()!;
    expect(snapBefore.speedKmh).toBeGreaterThan(45);

    // 2. Nitro boost increases speed & consumes nitro
    const boostIn = { ...idleInput(), throttle: 1, boost: true };
    const beforeNitro = lastTel!.nitro;
    for (let i = 0; i < 45; i++) {
      lastTel = pw.stepFixed(FIXED_DT, boostIn, 0.0, pos, quat, vel);
    }
    expect(lastTel!.isBoosting).toBe(true);
    expect(lastTel!.nitro).toBeLessThan(beforeNitro);

    // 3. Handbrake + steering initiates drift
    const driftIn = { ...idleInput(), throttle: 0.85, steer: 0.8, handbrake: true };
    let sawDrift = false;
    for (let i = 0; i < 30; i++) {
      lastTel = pw.stepFixed(FIXED_DT, driftIn, 0.0, pos, quat, vel);
      if (lastTel?.isDrifting) sawDrift = true;
    }
    expect(sawDrift).toBe(true);

    // 4. Hard braking brings car nearly to stop
    const brakeIn = { ...idleInput(), brake: 1 };
    for (let i = 0; i < 90; i++) {
      lastTel = pw.stepFixed(FIXED_DT, brakeIn, 0.0, pos, quat, vel);
    }
    expect(lastTel!.speedKmh).toBeLessThan(25);

    // 5. Refuel & repair restores condition, fuel & nitro to 100
    pw.setDamage(75);
    pw.setFuel(15);
    pw.refuelAndRepair();
    const repaired = pw.getTelemetrySnapshot()!;
    expect(repaired.damage).toBe(0);
    expect(repaired.fuel).toBe(100);
    expect(repaired.nitro).toBe(100);
  });

  it('blocks vehicles from driving through registered building colliders', async () => {
    const pw = new PhysicsWorld();
    const bx = 50;
    const bz = -60;
    await pw.init([{ x: bx, z: bz, halfW: 4, halfD: 6, height: 20 }]);
    const startPos = new THREE.Vector3(bx - 14, getDriveHeight(bx - 14, bz), bz);
    pw.mountPlayerVehicle(startPos, Math.PI / 2, VEHICLE_MAP.metro_sedan.physics);

    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const vel = new THREE.Vector3();
    const fullGas = { ...idleInput(), throttle: 1 };
    for (let i = 0; i < 140; i++) {
      pw.stepFixed(FIXED_DT, fullGas, 0.0, pos, quat, vel);
    }
    // Car must never tunnel inside building center (x >= bx - 4)
    expect(pos.x).toBeLessThan(bx - 3.2);
  });
});
