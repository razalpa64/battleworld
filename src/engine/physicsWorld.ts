import * as THREE from 'three';
import { VehicleCustomState } from '../game/saveSystem';
import {
  BuildingCollider,
  getDriveHeight,
  getRegionAt,
  getTerrainHeight,
  queryRoadAt,
  RoadQueryResult,
  WATER_LEVEL,
  WORLD_HALF,
} from './worldData';

export type TransmissionMode = 'automatic' | 'manual';
export const FIXED_DT = 1 / 60;

export interface VehiclePhysicsConfig {
  massKg: number;
  maxSpeedKmh: number;
  enginePowerN: number;
  brakePower: number;
  wheelBaseHalf: number;
  trackHalf: number;
  wheelRadius: number;
  suspensionRest: number;
  suspensionStiffness: number;
  suspensionDamping: number;
  maxTravel: number;
  baseGrip: number;
  driftGrip: number;
  steerResponse: number;
  steerMaxLow: number;
  steerMaxHigh: number;
  isAWD: boolean;
  redlineRpm: number;
}

export interface VehicleControlsInput {
  throttle: number; // 0..1 (W / Up / RT)
  brake: number; // 0..1 (S / Down / LT)
  steer: number; // -1..1 (+1 = LEFT, -1 = RIGHT)
  handbrake: boolean;
  boost: boolean;
  shiftUp?: boolean;
  shiftDown?: boolean;
}

export interface VehicleTelemetry {
  speedMps: number;
  speedKmh: number;
  forwardSpeedMps: number;
  lateralSpeedMps: number;
  longitudinalG: number;
  lateralG: number;
  rpm: number;
  gear: number; // -1 = R, 0 = N, 1..6 = forward
  gearLabel: string;
  fuel: number; // 0..100
  damage: number; // 0..100 (0 = pristine, 100 = wrecked)
  nitro: number; // 0..100
  isDrifting: boolean;
  driftAngleDeg: number;
  isBoosting: boolean;
  brakingLights: boolean;
  reverseLights: boolean;
  lastImpactForce: number;
  impactSide: number;
  wheelSuspensionLen: [number, number, number, number];
  wheelSteer: [number, number, number, number];
  wheelRotation: [number, number, number, number];
  wheelInContact: [boolean, boolean, boolean, boolean];
  surfaceRumble: number;
  isOffRoad: boolean;
  slopePitch: number;
  slopeRoll: number;
}

const GEAR_RATIOS = [3.45, 2.32, 1.68, 1.29, 1.02, 0.82];
const COLLISION_CELL = 48;

interface TrafficCollider {
  id: number;
  x: number;
  z: number;
  heading: number;
  halfLen: number;
}

interface StaticBox {
  x: number;
  y: number;
  z: number;
  hx: number;
  hz: number;
  rotY: number;
}

function cellKey(cx: number, cz: number): number {
  return ((cx + 512) << 12) | (cz + 512);
}

/**
 * Fixed-Timestep Ground-Locked Arcade-Sim Vehicle Dynamics Engine with Spatial Hash Collision.
 * - O(1) spatial grid collision lookups for buildings, barriers, guardrails & parked cars
 * - Bounded fixed-timestep stepping + state interpolation for butter-smooth 30/60/120+ Hz driving
 * - Progressive braking without accidental reverse snap, predictable controllable drifting, and vehicle upgrades
 */
export class PhysicsWorld {
  private initialized = false;
  private buildingGrid = new Map<number, BuildingCollider[]>();
  private staticBoxGrid = new Map<number, StaticBox[]>();
  private trafficMap = new Map<number, TrafficCollider>();
  private nearbyTrafficIds: number[] = [];

  private baseCfg: VehiclePhysicsConfig = {
    massKg: 1420,
    maxSpeedKmh: 310,
    enginePowerN: 16500,
    brakePower: 22.0,
    wheelBaseHalf: 1.38,
    trackHalf: 0.88,
    wheelRadius: 0.36,
    suspensionRest: 0.34,
    suspensionStiffness: 44,
    suspensionDamping: 5.2,
    maxTravel: 0.22,
    baseGrip: 2.8,
    driftGrip: 1.15,
    steerResponse: 12.0,
    steerMaxLow: 0.58,
    steerMaxHigh: 0.21,
    isAWD: false,
    redlineRpm: 8600,
  };
  private cfg: VehiclePhysicsConfig = { ...this.baseCfg };
  private upgrades: VehicleCustomState['upgrades'] = { engine: 0, tires: 0, suspension: 0, nitro: 0 };

  public transmission: TransmissionMode = 'automatic';
  private mounted = false;
  private pos = new THREE.Vector3();
  private prevPos = new THREE.Vector3();
  private interpPos = new THREE.Vector3();
  private vel = new THREE.Vector3();
  private heading = 0;
  private prevHeading = 0;
  private interpHeading = 0;
  private forwardSpeed = 0;
  private lateralSpeed = 0;
  private currentGear = 1;
  private rpm = 900;
  private fuel = 100;
  private damage = 0;
  private nitro = 100;
  private steerSmoothed = 0;
  private smoothLongG = 0;
  private smoothLatG = 0;
  private longGVel = 0;
  private latGVel = 0;
  private revCutTimer = 0;
  private shiftCooldown = 0;
  private impactCooldown = 0;
  private reverseHoldTimer = 0;
  private wheelSpinAngles: [number, number, number, number] = [0, 0, 0, 0];
  private prevWheelSpin: [number, number, number, number] = [0, 0, 0, 0];
  private suspOffsets: [number, number, number, number] = [0.34, 0.34, 0.34, 0.34];
  private smoothSlopePitch = 0;
  private smoothSlopeRoll = 0;
  private tmpQuat = new THREE.Quaternion();
  private upAxis = new THREE.Vector3(0, 1, 0);
  private roadQueryScratch: RoadQueryResult = {
    onRoad: false,
    onBridge: false,
    roadY: 3.0,
    roadCenterX: 0,
    roadCenterZ: 0,
    roadHeading: 0,
    roadWidth: 16,
    roadKind: null,
    blend: 0,
    distToRoad: 999,
  };

  private nearbyBuildings: BuildingCollider[] = [];
  private nearbyBoxes: StaticBox[] = [];

  async init(colliders: BuildingCollider[]): Promise<void> {
    this.registerBuildings(colliders);
    this.initialized = true;
  }

  registerBuildings(colliders: BuildingCollider[]): void {
    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i];
      const padX = c.halfW + 4;
      const padZ = c.halfD + 4;
      const cx0 = Math.floor((c.x - padX) / COLLISION_CELL);
      const cx1 = Math.floor((c.x + padX) / COLLISION_CELL);
      const cz0 = Math.floor((c.z - padZ) / COLLISION_CELL);
      const cz1 = Math.floor((c.z + padZ) / COLLISION_CELL);
      for (let cx = cx0; cx <= cx1; cx++) {
        for (let cz = cz0; cz <= cz1; cz++) {
          const k = cellKey(cx, cz);
          let list = this.buildingGrid.get(k);
          if (!list) {
            list = [];
            this.buildingGrid.set(k, list);
          }
          list.push(c);
        }
      }
    }
  }

  addStaticBox(x: number, y: number, z: number, hx: number, _hy: number, hz: number, rotY = 0): void {
    const sb: StaticBox = { x, y, z, hx, hz, rotY };
    const r = Math.hypot(hx, hz) + 4;
    const cx0 = Math.floor((x - r) / COLLISION_CELL);
    const cx1 = Math.floor((x + r) / COLLISION_CELL);
    const cz0 = Math.floor((z - r) / COLLISION_CELL);
    const cz1 = Math.floor((z + r) / COLLISION_CELL);
    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cz = cz0; cz <= cz1; cz++) {
        const k = cellKey(cx, cz);
        let list = this.staticBoxGrid.get(k);
        if (!list) {
          list = [];
          this.staticBoxGrid.set(k, list);
        }
        list.push(sb);
      }
    }
  }

  registerTrafficBody(id: number, x: number, _y: number, z: number): void {
    this.trafficMap.set(id, { id, x, z, heading: 0, halfLen: 2.25 });
  }

  syncTrafficBody(id: number, pos: THREE.Vector3, heading: number): void {
    const tc = this.trafficMap.get(id);
    if (tc) {
      tc.x = pos.x;
      tc.z = pos.z;
      tc.heading = heading;
    } else {
      this.trafficMap.set(id, { id, x: pos.x, z: pos.z, heading, halfLen: 2.25 });
    }
  }

  removeTrafficBody(id: number): void {
    this.trafficMap.delete(id);
  }

  private applyUpgradesToConfig(): void {
    const u = this.upgrades;
    this.cfg = {
      ...this.baseCfg,
      maxSpeedKmh: this.baseCfg.maxSpeedKmh * (1 + u.engine * 0.065),
      enginePowerN: this.baseCfg.enginePowerN * (1 + u.engine * 0.09),
      brakePower: this.baseCfg.brakePower * (1 + u.tires * 0.11),
      baseGrip: this.baseCfg.baseGrip * (1 + u.tires * 0.085),
      driftGrip: this.baseCfg.driftGrip * (1 + u.nitro * 0.065 + u.tires * 0.03),
      suspensionStiffness: this.baseCfg.suspensionStiffness * (1 + u.suspension * 0.08),
      suspensionDamping: this.baseCfg.suspensionDamping * (1 + u.suspension * 0.09),
      steerResponse: this.baseCfg.steerResponse * (1 + u.suspension * 0.085),
    };
  }

  mountPlayerVehicle(
    pos: THREE.Vector3,
    heading: number,
    cfg: VehiclePhysicsConfig,
    upgrades?: VehicleCustomState['upgrades'],
    keepState = false
  ): void {
    this.baseCfg = { ...cfg };
    this.upgrades = upgrades ? { ...upgrades } : { engine: 0, tires: 0, suspension: 0, nitro: 0 };
    this.applyUpgradesToConfig();
    this.mounted = true;
    this.heading = heading;
    this.prevHeading = heading;
    this.interpHeading = heading;
    const sy = getDriveHeight(pos.x, pos.z);
    this.pos.set(pos.x, sy, pos.z);
    this.prevPos.copy(this.pos);
    this.interpPos.copy(this.pos);
    this.vel.set(0, 0, 0);
    this.forwardSpeed = 0;
    this.lateralSpeed = 0;
    this.steerSmoothed = 0;
    this.smoothLongG = 0;
    this.smoothLatG = 0;
    this.longGVel = 0;
    this.latGVel = 0;
    this.revCutTimer = 0;
    this.reverseHoldTimer = 0;
    this.wheelSpinAngles = [0, 0, 0, 0];
    this.prevWheelSpin = [0, 0, 0, 0];
    this.suspOffsets = [
      this.cfg.suspensionRest,
      this.cfg.suspensionRest,
      this.cfg.suspensionRest,
      this.cfg.suspensionRest,
    ];
    if (!keepState) {
      this.currentGear = 1;
      this.rpm = 900;
      this.fuel = 100;
      this.damage = 0;
      this.nitro = 100;
    }
  }

  updateUpgrades(upgrades: VehicleCustomState['upgrades']): void {
    this.upgrades = { ...upgrades };
    this.applyUpgradesToConfig();
  }

  unmountPlayerVehicle(): void {
    this.mounted = false;
  }

  teleportVehicle(pos: THREE.Vector3, heading: number): void {
    this.heading = heading;
    this.prevHeading = heading;
    this.interpHeading = heading;
    const sy = getDriveHeight(pos.x, pos.z);
    this.pos.set(pos.x, sy, pos.z);
    this.prevPos.copy(this.pos);
    this.interpPos.copy(this.pos);
    this.vel.set(0, 0, 0);
    this.forwardSpeed = 0;
    this.lateralSpeed = 0;
    this.smoothLongG = 0;
    this.smoothLatG = 0;
    this.longGVel = 0;
    this.latGVel = 0;
    this.revCutTimer = 0;
    this.reverseHoldTimer = 0;
  }

  refuelAndRepair(): void {
    this.fuel = 100;
    this.damage = 0;
    this.nitro = 100;
  }

  setNitroAvailable(available: boolean): void {
    if (!available && this.nitro > 0) {
      this.nitro = Math.min(this.nitro, 1.5);
    }
  }

  setDamage(dmg: number): void {
    this.damage = Math.max(0, Math.min(100, dmg));
  }

  setFuel(val: number): void {
    this.fuel = Math.max(0, Math.min(100, val));
  }

  getCurrentPos(out: THREE.Vector3): THREE.Vector3 {
    return out.copy(this.pos);
  }

  getCurrentHeading(): number {
    return this.heading;
  }

  getTelemetrySnapshot(): VehicleTelemetry | null {
    if (!this.mounted) return null;
    const rest = this.cfg.suspensionRest;
    const gearLabel =
      this.currentGear === -1 ? 'R' : this.currentGear === 0 ? 'N' : `${this.currentGear}`;
    return {
      speedMps: this.vel.length(),
      speedKmh: this.vel.length() * 3.6,
      forwardSpeedMps: this.forwardSpeed,
      lateralSpeedMps: this.lateralSpeed,
      longitudinalG: this.smoothLongG,
      lateralG: this.smoothLatG,
      rpm: this.rpm,
      gear: this.currentGear,
      gearLabel,
      fuel: this.fuel,
      damage: this.damage,
      nitro: this.nitro,
      isDrifting: false,
      driftAngleDeg: 0,
      isBoosting: false,
      brakingLights: false,
      reverseLights: false,
      lastImpactForce: 0,
      impactSide: 0,
      wheelSuspensionLen: [
        this.suspOffsets[0] ?? rest,
        this.suspOffsets[1] ?? rest,
        this.suspOffsets[2] ?? rest,
        this.suspOffsets[3] ?? rest,
      ],
      wheelSteer: [this.steerSmoothed, this.steerSmoothed, 0, 0],
      wheelRotation: [
        this.wheelSpinAngles[0],
        this.wheelSpinAngles[1],
        this.wheelSpinAngles[2],
        this.wheelSpinAngles[3],
      ],
      wheelInContact: [true, true, true, true],
      surfaceRumble: 0,
      isOffRoad: false,
      slopePitch: this.smoothSlopePitch,
      slopeRoll: this.smoothSlopeRoll,
    };
  }

  private gatherNearbyColliders(x: number, z: number): void {
    this.nearbyBuildings.length = 0;
    this.nearbyBoxes.length = 0;
    this.nearbyTrafficIds.length = 0;
    const cx = Math.floor(x / COLLISION_CELL);
    const cz = Math.floor(z / COLLISION_CELL);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const k = cellKey(cx + dx, cz + dz);
        const bl = this.buildingGrid.get(k);
        if (bl) {
          for (let i = 0; i < bl.length; i++) this.nearbyBuildings.push(bl[i]);
        }
        const sl = this.staticBoxGrid.get(k);
        if (sl) {
          for (let i = 0; i < sl.length; i++) this.nearbyBoxes.push(sl[i]);
        }
      }
    }
    const checkR2 = 16 * 16;
    for (const tc of this.trafficMap.values()) {
      const tdx = tc.x - x;
      const tdz = tc.z - z;
      if (tdx * tdx + tdz * tdz < checkR2) {
        this.nearbyTrafficIds.push(tc.id);
      }
    }
  }

  /** Executes exactly one fixed physics step (recommended FIXED_DT = 1/60s) */
  stepFixed(
    fixedDt: number,
    input: VehicleControlsInput | null,
    wetness: number,
    outPos: THREE.Vector3,
    outQuat: THREE.Quaternion,
    outVel: THREE.Vector3
  ): VehicleTelemetry | null {
    if (!this.initialized || !this.mounted || !input || fixedDt <= 0) return null;
    const h = Math.min(fixedDt, 0.033);

    this.prevPos.copy(this.pos);
    this.prevHeading = this.heading;
    for (let i = 0; i < 4; i++) this.prevWheelSpin[i] = this.wheelSpinAngles[i];

    this.shiftCooldown = Math.max(0, this.shiftCooldown - h);
    this.impactCooldown = Math.max(0, this.impactCooldown - h);
    this.revCutTimer = Math.max(0, this.revCutTimer - h);

    const maxForwardMps = this.cfg.maxSpeedKmh / 3.6;
    const accelPower = (this.cfg.enginePowerN / Math.max(800, this.cfg.massKg)) * 1.85;
    const prevFwd = this.forwardSpeed;
    const prevLat = this.lateralSpeed;

    // 1. Surface classification
    const rqNow = queryRoadAt(this.pos.x, this.pos.z, this.roadQueryScratch);
    const regionNow = getRegionAt(this.pos.x, this.pos.z);
    const groundAlt = getTerrainHeight(this.pos.x, this.pos.z);
    const isSand = !rqNow.onRoad && regionNow === 'coast' && groundAlt < WATER_LEVEL + 4.5;
    const isOffRoad = !rqNow.onRoad && !isSand;
    const surfaceGrip = rqNow.onRoad ? 1.0 - wetness * 0.26 : isSand ? 0.62 : 0.74;
    const surfaceDrag = rqNow.onRoad ? 0.54 : isSand ? 1.35 : 0.95;
    const surfaceRumble = rqNow.onRoad ? 0.0 : isSand ? 0.72 : 0.48;

    // 2. Nitro boost & recharge
    let isBoosting = false;
    const nitroDrain = Math.max(11, 22 - this.upgrades.nitro * 3.0);
    const nitroRecharge = 8.5 + this.upgrades.nitro * 2.4;
    if (input.boost && this.nitro > 1.5 && input.throttle > 0.1 && this.currentGear >= 1) {
      isBoosting = true;
      this.nitro = Math.max(0, this.nitro - h * nitroDrain);
    } else {
      this.nitro = Math.min(100, this.nitro + h * nitroRecharge);
    }

    const effectiveMaxMps =
      maxForwardMps *
      (isBoosting ? 1.18 + this.upgrades.nitro * 0.03 : 1.0) *
      (rqNow.onRoad ? 1.0 : isSand ? 0.76 : 0.86);
    const fuelMult = this.fuel > 0.1 ? 1.0 : 0.45;
    const dmgMult = 1.0 - (this.damage / 100) * 0.24;
    const revCutMult = this.revCutTimer > 0 ? 0.35 : 1.0;

    // 3. Smooth Transmission & Progressive Forward/Brake/Reverse
    let brakingLights = false;
    let reverseLights = false;
    const absFwd = Math.abs(this.forwardSpeed);

    if (this.transmission === 'manual') {
      if (input.shiftUp && this.shiftCooldown <= 0) {
        this.currentGear = Math.min(6, this.currentGear + 1);
        this.shiftCooldown = 0.18;
      }
      if (input.shiftDown && this.shiftCooldown <= 0) {
        this.currentGear = Math.max(-1, this.currentGear - 1);
        this.shiftCooldown = 0.18;
      }
      if (this.currentGear >= 1 && this.rpm >= this.cfg.redlineRpm * 0.985 && this.revCutTimer <= 0) {
        this.revCutTimer = 0.06;
      }
    } else {
      if (input.brake > 0.08 && input.throttle < 0.05) {
        if (this.forwardSpeed > 0.8) {
          this.reverseHoldTimer = 0;
          if (this.currentGear < 1) this.currentGear = 1;
        } else {
          this.reverseHoldTimer += h;
          if (this.reverseHoldTimer >= 0.14) this.currentGear = -1;
        }
      } else if (input.throttle > 0.08 && input.brake < 0.05) {
        this.reverseHoldTimer = 0;
        if (this.forwardSpeed >= -1.0) {
          if (this.currentGear < 1) this.currentGear = 1;
        }
      } else {
        this.reverseHoldTimer = 0;
      }

      if (this.currentGear >= 1) {
        const gearRpm = Math.abs(this.forwardSpeed) * GEAR_RATIOS[this.currentGear - 1] * 215;
        if (gearRpm > this.cfg.redlineRpm * 0.91 && this.currentGear < 6 && this.shiftCooldown <= 0) {
          this.currentGear++;
          this.shiftCooldown = 0.2;
        } else if (gearRpm < this.cfg.redlineRpm * 0.35 && this.currentGear > 1 && this.shiftCooldown <= 0) {
          this.currentGear--;
          this.shiftCooldown = 0.2;
        }
      }
    }

    // 4. Longitudinal Acceleration, Progressive Braking & Aero Drag
    const boostMult = isBoosting ? 1.48 + this.upgrades.nitro * 0.04 : 1.0;
    const speedRatio = Math.min(1, absFwd / Math.max(10, effectiveMaxMps));
    const torqueCurve = 1.0 - speedRatio * speedRatio * 0.72;
    const fwdAccel =
      input.throttle *
      accelPower *
      torqueCurve *
      boostMult *
      fuelMult *
      dmgMult *
      revCutMult *
      (rqNow.onRoad ? 1.0 : isSand ? 0.78 : 0.88);
    const gearForceMult =
      this.transmission === 'manual' && this.currentGear >= 1
        ? Math.max(0.25, 1.15 - (Math.abs(this.forwardSpeed) / Math.max(12, effectiveMaxMps)) * (this.currentGear / 6))
        : 1.0;

    if (input.throttle > 0.02) {
      if (this.forwardSpeed < -0.5) {
        this.forwardSpeed = Math.min(0, this.forwardSpeed + this.cfg.brakePower * input.throttle * h);
        brakingLights = true;
      } else if (this.currentGear >= 1) {
        this.forwardSpeed += fwdAccel * gearForceMult * h;
      }
    }

    if (input.brake > 0.02) {
      if (this.forwardSpeed > 0.35) {
        this.forwardSpeed = Math.max(0, this.forwardSpeed - this.cfg.brakePower * input.brake * surfaceGrip * h);
        brakingLights = true;
      } else if (this.currentGear === -1) {
        const maxRevMps = 11.8;
        const revAccel = accelPower * 0.62 * Math.max(0.15, 1 - Math.abs(this.forwardSpeed) / maxRevMps);
        this.forwardSpeed = Math.max(-maxRevMps, this.forwardSpeed - revAccel * input.brake * h);
      } else {
        brakingLights = true;
      }
    }

    const aeroDrag = 0.0022 * absFwd * absFwd * Math.sign(this.forwardSpeed);
    const rolling = this.forwardSpeed * surfaceDrag * 0.28;
    if (!isBoosting) {
      this.forwardSpeed -= (aeroDrag + rolling) * h;
    } else {
      this.forwardSpeed -= aeroDrag * 0.65 * h;
    }
    if (input.throttle < 0.02 && input.brake < 0.02) {
      this.forwardSpeed *= Math.max(0, 1 - h * 0.58);
      if (Math.abs(this.forwardSpeed) < 0.08) this.forwardSpeed = 0;
    }

    if (input.handbrake) {
      this.forwardSpeed *= Math.max(0, 1 - h * 1.15);
      brakingLights = true;
    }

    this.forwardSpeed = THREE.MathUtils.clamp(this.forwardSpeed, -12.0, effectiveMaxMps);
    if (this.currentGear === -1 || this.forwardSpeed < -0.45) reverseLights = true;

    // 5. Speed-Sensitive Steering + Weight Transfer + Predictable Drifting
    const speedAbs = Math.abs(this.forwardSpeed);
    const downforceBonus = 1.0 + Math.min(0.3, (speedAbs / 75) * 0.3);
    const maxSteer = THREE.MathUtils.lerp(
      this.cfg.steerMaxLow,
      this.cfg.steerMaxHigh,
      Math.min(1, speedAbs / 62)
    );
    const targetSteer = input.steer * maxSteer;
    this.steerSmoothed = THREE.MathUtils.lerp(
      this.steerSmoothed,
      targetSteer,
      1 - Math.exp(-h * this.cfg.steerResponse)
    );

    const brakingTurnBonus = brakingLights && !input.handbrake ? 1.18 : 1.0;
    const powerOversteer = !this.cfg.isAWD && input.throttle > 0.68 && speedAbs > 15 && !input.handbrake ? 1.18 : 1.0;
    const turnSpeedScale = THREE.MathUtils.clamp(speedAbs / 6.8, 0, 1);
    const turnSign = this.forwardSpeed >= -0.15 ? 1 : -1;
    const driftTurnBoost = input.handbrake ? 1.52 : 1.0;
    const highSpeedStability = 1.0 / (1.0 + Math.max(0, speedAbs - 38) * 0.012);
    const yawRate =
      this.steerSmoothed *
      3.35 *
      turnSpeedScale *
      turnSign *
      driftTurnBoost *
      brakingTurnBonus *
      powerOversteer *
      highSpeedStability *
      Math.max(0.68, surfaceGrip);
    this.heading += yawRate * h;

    // Centrifugal outward drift: turning LEFT (+steer) slides outward to RIGHT (+lateralSpeed along rightVec);
    // turning RIGHT (-steer) slides outward to LEFT (-lateralSpeed along rightVec).
    const slipTrigger = input.handbrake
      ? this.steerSmoothed * speedAbs * 0.68
      : this.steerSmoothed *
        Math.max(0, speedAbs - 11) *
        (1.0 / Math.max(0.55, surfaceGrip * downforceBonus)) *
        (this.cfg.isAWD ? 0.13 : 0.21) *
        (1.0 - this.upgrades.suspension * 0.05);
    const maxDriftSlip = 11.5 + this.upgrades.nitro * 1.8;
    const desiredSlip = Math.tanh(slipTrigger / 13.5) * maxDriftSlip;
    const gripResp =
      (input.handbrake ? 2.35 + this.upgrades.nitro * 0.32 : 7.2 + this.upgrades.suspension * 0.45) *
      surfaceGrip *
      downforceBonus;
    this.lateralSpeed = THREE.MathUtils.lerp(this.lateralSpeed, desiredSlip, 1 - Math.exp(-h * gripResp));

    const driftAngleDeg = Math.abs(Math.atan2(this.lateralSpeed, Math.max(1.5, Math.abs(this.forwardSpeed))) * (180 / Math.PI));
    const isDrifting =
      speedAbs * 3.6 > 22 &&
      (driftAngleDeg > 9.5 || (input.handbrake && Math.abs(input.steer) > 0.14));

    // 6. Substepped Movement + O(1) Spatial Collision Resolution
    // Right-handed Three.js (+Y up): facing (sin h, cos h), screen-RIGHT is (-cos h, +sin h)!
    const fwdX = Math.sin(this.heading);
    const fwdZ = Math.cos(this.heading);
    const rightX = -Math.cos(this.heading);
    const rightZ = Math.sin(this.heading);

    const vx = fwdX * this.forwardSpeed + rightX * this.lateralSpeed;
    const vz = fwdZ * this.forwardSpeed + rightZ * this.lateralSpeed;
    const stepDist = Math.hypot(vx, vz) * h;
    const subCount = Math.max(1, Math.min(4, Math.ceil(stepDist / 1.1)));
    const subH = h / subCount;
    const carRadius = 1.32;

    let impactForce = 0;
    let impactSide = 0;

    this.gatherNearbyColliders(this.pos.x, this.pos.z);

    for (let s = 0; s < subCount; s++) {
      this.pos.x += vx * subH;
      this.pos.z += vz * subH;

      const limit = WORLD_HALF - 45;
      this.pos.x = THREE.MathUtils.clamp(this.pos.x, -limit, limit);
      this.pos.z = THREE.MathUtils.clamp(this.pos.z, -limit, limit);

      if (this.pos.y < WATER_LEVEL - 1.1) {
        const rqW = queryRoadAt(this.pos.x, this.pos.z, this.roadQueryScratch);
        if (!rqW.onBridge) {
          const pushX = rqW.roadCenterX - this.pos.x;
          const pushZ = rqW.roadCenterZ - this.pos.z;
          const d = Math.hypot(pushX, pushZ);
          if (d > 0.1) {
            this.pos.x += (pushX / d) * Math.min(1.4, d);
            this.pos.z += (pushZ / d) * Math.min(1.4, d);
          }
          this.forwardSpeed *= 0.4;
        }
      }

      for (let i = 0; i < this.nearbyBuildings.length; i++) {
        const b = this.nearbyBuildings[i];
        const dx = this.pos.x - b.x;
        const dz = this.pos.z - b.z;
        const padX = b.halfW + carRadius;
        const padZ = b.halfD + carRadius;
        if (Math.abs(dx) < padX && Math.abs(dz) < padZ) {
          const ox = padX - Math.abs(dx);
          const oz = padZ - Math.abs(dz);
          let nx = 0;
          let nz = 0;
          if (ox < oz) {
            nx = Math.sign(dx || 1);
            this.pos.x += nx * ox;
          } else {
            nz = Math.sign(dz || 1);
            this.pos.z += nz * oz;
          }
          if (speedAbs > 4.5 && this.impactCooldown <= 0) {
            impactForce = Math.max(impactForce, Math.min(1, speedAbs / 32));
            impactSide = nx * rightX + nz * rightZ;
            this.damage = Math.min(100, this.damage + impactForce * 12);
            this.impactCooldown = 0.25;
          }
          const headOn = Math.abs(nx * fwdX + nz * fwdZ);
          this.forwardSpeed *= 1.0 - (0.25 + headOn * 0.72);
          this.lateralSpeed = this.lateralSpeed * 0.4 + (nx * rightX + nz * rightZ) * Math.min(4.5, speedAbs * 0.16);
        }
      }

      for (let i = 0; i < this.nearbyBoxes.length; i++) {
        const sb = this.nearbyBoxes[i];
        const dx = this.pos.x - sb.x;
        const dz = this.pos.z - sb.z;
        const padX = sb.hx + carRadius;
        const padZ = sb.hz + carRadius;
        if (Math.abs(dx) < padX && Math.abs(dz) < padZ) {
          const ox = padX - Math.abs(dx);
          const oz = padZ - Math.abs(dz);
          let nx = 0;
          let nz = 0;
          if (ox < oz) {
            nx = Math.sign(dx || 1);
            this.pos.x += nx * ox;
          } else {
            nz = Math.sign(dz || 1);
            this.pos.z += nz * oz;
          }
          if (speedAbs > 5 && this.impactCooldown <= 0) {
            impactForce = Math.max(impactForce, Math.min(1, speedAbs / 36));
            impactSide = nx * rightX + nz * rightZ;
            this.damage = Math.min(100, this.damage + impactForce * 7);
            this.impactCooldown = 0.22;
          }
          const headOn = Math.abs(nx * fwdX + nz * fwdZ);
          this.forwardSpeed *= 1.0 - (0.15 + headOn * 0.65);
          this.lateralSpeed *= 0.55;
        }
      }

      const minSep = 2.95;
      for (let i = 0; i < this.nearbyTrafficIds.length; i++) {
        const tc = this.trafficMap.get(this.nearbyTrafficIds[i]);
        if (!tc) continue;
        const dx = this.pos.x - tc.x;
        const dz = this.pos.z - tc.z;
        const dSq = dx * dx + dz * dz;
        if (dSq > 0.001 && dSq < minSep * minSep) {
          const dist = Math.sqrt(dSq);
          const nx = dx / dist;
          const nz = dz / dist;
          const overlap = minSep - dist;
          this.pos.x += nx * overlap * 0.65;
          this.pos.z += nz * overlap * 0.65;
          if (speedAbs > 4 && this.impactCooldown <= 0) {
            impactForce = Math.max(impactForce, Math.min(0.85, speedAbs / 35));
            impactSide = nx * rightX + nz * rightZ;
            this.damage = Math.min(100, this.damage + impactForce * 8);
            this.impactCooldown = 0.22;
          }
          const headOn = Math.abs(nx * fwdX + nz * fwdZ);
          this.forwardSpeed *= 1.0 - Math.min(0.45, headOn * 0.42);
          this.lateralSpeed += (nx * rightX + nz * rightZ) * Math.min(5.5, speedAbs * 0.2);
        }
      }
    }

    // 7. Ground locking & exact terrain slope pitch/roll
    const groundY = getDriveHeight(this.pos.x, this.pos.z);
    this.pos.y = groundY;
    this.vel.set(vx, 0, vz);

    const wbH = this.cfg.wheelBaseHalf;
    const trH = this.cfg.trackHalf;
    const yf = getDriveHeight(this.pos.x + fwdX * wbH, this.pos.z + fwdZ * wbH);
    const yr = getDriveHeight(this.pos.x - fwdX * wbH, this.pos.z - fwdZ * wbH);
    const yl = getDriveHeight(this.pos.x + rightX * trH, this.pos.z + rightZ * trH);
    const yrt = getDriveHeight(this.pos.x - rightX * trH, this.pos.z - rightZ * trH);
    const rawPitch = THREE.MathUtils.clamp((yr - yf) / (2 * wbH), -0.38, 0.38);
    const rawRoll = THREE.MathUtils.clamp((yl - yrt) / (2 * trH), -0.32, 0.32);
    this.smoothSlopePitch = THREE.MathUtils.lerp(this.smoothSlopePitch, rawPitch, 0.25);
    this.smoothSlopeRoll = THREE.MathUtils.lerp(this.smoothSlopeRoll, rawRoll, 0.25);

    // 8. RPM, Fuel, Weight Transfer G-Springs & 4-Wheel Suspension/Steer/Spin
    const ratio = this.currentGear === -1 ? 3.2 : this.currentGear === 0 ? 0 : GEAR_RATIOS[this.currentGear - 1];
    const targetRpm = Math.min(
      this.cfg.redlineRpm,
      Math.max(880, 880 + speedAbs * ratio * 188 + Math.max(input.throttle, input.brake) * 640)
    );
    this.rpm = THREE.MathUtils.lerp(this.rpm, targetRpm, 1 - Math.exp(-h * 13));

    if ((input.throttle > 0.04 || input.brake > 0.04) && this.fuel > 0) {
      this.fuel = Math.max(0, this.fuel - h * (0.045 + (this.rpm / this.cfg.redlineRpm) * 0.085));
    }

    const rawLongG = THREE.MathUtils.clamp((this.forwardSpeed - prevFwd) / (h * 9.81), -1.85, 1.85);
    const rawLatG = THREE.MathUtils.clamp((this.lateralSpeed - prevLat) / (h * 9.81), -1.85, 1.85);
    const omega = 10.5;
    const zeta = 0.76;
    this.longGVel += (omega * omega * (rawLongG - this.smoothLongG) - 2 * zeta * omega * this.longGVel) * h;
    this.latGVel += (omega * omega * (rawLatG - this.smoothLatG) - 2 * zeta * omega * this.latGVel) * h;
    this.smoothLongG = THREE.MathUtils.clamp(this.smoothLongG + this.longGVel * h, -1.85, 1.85);
    this.smoothLatG = THREE.MathUtils.clamp(this.smoothLatG + this.latGVel * h, -1.85, 1.85);

    const dSpin = (this.forwardSpeed / Math.max(0.26, this.cfg.wheelRadius)) * h;
    const rearSlip = isDrifting && input.throttle > 0.2 ? dSpin * 0.6 : 0;
    this.wheelSpinAngles[0] += dSpin;
    this.wheelSpinAngles[1] += dSpin;
    this.wheelSpinAngles[2] += dSpin + rearSlip;
    this.wheelSpinAngles[3] += dSpin + rearSlip;

    const rest = this.cfg.suspensionRest;
    const rollMult = Math.max(0.55, 1.0 - this.upgrades.suspension * 0.12);
    this.suspOffsets[0] = THREE.MathUtils.clamp(rest + this.smoothLongG * 0.028 + this.smoothLatG * 0.024 * rollMult, rest - 0.08, rest + 0.08);
    this.suspOffsets[1] = THREE.MathUtils.clamp(rest + this.smoothLongG * 0.028 - this.smoothLatG * 0.024 * rollMult, rest - 0.08, rest + 0.08);
    this.suspOffsets[2] = THREE.MathUtils.clamp(rest - this.smoothLongG * 0.028 + this.smoothLatG * 0.024 * rollMult, rest - 0.08, rest + 0.08);
    this.suspOffsets[3] = THREE.MathUtils.clamp(rest - this.smoothLongG * 0.028 - this.smoothLatG * 0.024 * rollMult, rest - 0.08, rest + 0.08);

    const wb = this.cfg.wheelBaseHalf * 2;
    const tr = this.cfg.trackHalf * 2;
    let steerFL = this.steerSmoothed;
    let steerFR = this.steerSmoothed;
    if (Math.abs(this.steerSmoothed) > 0.008) {
      const turnR = wb / Math.tan(Math.abs(this.steerSmoothed));
      const inner = Math.atan(wb / Math.max(0.6, turnR - tr * 0.5));
      const outer = Math.atan(wb / (turnR + tr * 0.5));
      if (this.steerSmoothed > 0) {
        steerFL = inner;
        steerFR = outer;
      } else {
        steerFL = -outer;
        steerFR = -inner;
      }
    }

    this.tmpQuat.setFromAxisAngle(this.upAxis, this.heading);
    outPos.copy(this.pos);
    outQuat.copy(this.tmpQuat);
    outVel.copy(this.vel);

    const gearLabel =
      this.currentGear === -1 ? 'R' : this.currentGear === 0 ? 'N' : `${this.currentGear}`;

    return {
      speedMps: this.vel.length(),
      speedKmh: this.vel.length() * 3.6,
      forwardSpeedMps: this.forwardSpeed,
      lateralSpeedMps: this.lateralSpeed,
      longitudinalG: this.smoothLongG,
      lateralG: this.smoothLatG,
      rpm: this.rpm,
      gear: this.currentGear,
      gearLabel,
      fuel: this.fuel,
      damage: this.damage,
      nitro: this.nitro,
      isDrifting,
      driftAngleDeg,
      isBoosting,
      brakingLights,
      reverseLights,
      lastImpactForce: impactForce,
      impactSide,
      wheelSuspensionLen: [
        this.suspOffsets[0],
        this.suspOffsets[1],
        this.suspOffsets[2],
        this.suspOffsets[3],
      ],
      wheelSteer: [steerFL, steerFR, 0, 0],
      wheelRotation: [
        this.wheelSpinAngles[0],
        this.wheelSpinAngles[1],
        this.wheelSpinAngles[2],
        this.wheelSpinAngles[3],
      ],
      wheelInContact: [true, true, true, true],
      surfaceRumble,
      isOffRoad,
      slopePitch: this.smoothSlopePitch,
      slopeRoll: this.smoothSlopeRoll,
    };
  }

  sampleInterpolated(
    alpha: number,
    outPos: THREE.Vector3,
    outQuat: THREE.Quaternion
  ): { wheelSpin: [number, number, number, number] } {
    const a = Math.max(0, Math.min(1, alpha));
    this.interpPos.lerpVectors(this.prevPos, this.pos, a);
    let dh = this.heading - this.prevHeading;
    while (dh > Math.PI) dh -= Math.PI * 2;
    while (dh < -Math.PI) dh += Math.PI * 2;
    this.interpHeading = this.prevHeading + dh * a;
    outPos.copy(this.interpPos);
    this.tmpQuat.setFromAxisAngle(this.upAxis, this.interpHeading);
    outQuat.copy(this.tmpQuat);
    const wheelSpin: [number, number, number, number] = [
      this.prevWheelSpin[0] + (this.wheelSpinAngles[0] - this.prevWheelSpin[0]) * a,
      this.prevWheelSpin[1] + (this.wheelSpinAngles[1] - this.prevWheelSpin[1]) * a,
      this.prevWheelSpin[2] + (this.wheelSpinAngles[2] - this.prevWheelSpin[2]) * a,
      this.prevWheelSpin[3] + (this.wheelSpinAngles[3] - this.prevWheelSpin[3]) * a,
    ];
    return { wheelSpin };
  }
}
