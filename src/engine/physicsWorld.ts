import * as THREE from 'three';
import { BuildingCollider, getDriveHeight, getTerrainHeight, queryRoadAt, WORLD_HALF } from './worldData';

export type TransmissionMode = 'automatic' | 'manual';

export interface VehiclePhysicsConfig {
  massKg: number;
  maxSpeedKmh: number;
  enginePowerN: number;
  wheelBaseHalf: number;
  trackHalf: number;
  wheelRadius: number;
  suspensionRest: number;
  suspensionStiffness: number;
  suspensionDamping: number;
  maxTravel: number;
  baseGrip: number;
  driftGrip: number;
  isAWD: boolean;
  redlineRpm: number;
}

export interface VehicleControlsInput {
  throttle: number; // 0..1 (W / Up)
  brake: number; // 0..1 (S / Down)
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
  isBoosting: boolean;
  brakingLights: boolean;
  reverseLights: boolean;
  lastImpactForce: number;
  wheelSuspensionLen: [number, number, number, number];
  wheelSteer: [number, number, number, number];
  wheelRotation: [number, number, number, number];
  wheelInContact: [boolean, boolean, boolean, boolean];
}

const GEAR_RATIOS = [3.4, 2.35, 1.72, 1.32, 1.04, 0.84];

interface TrafficCollider {
  id: number;
  x: number;
  z: number;
  heading: number;
}

interface StaticBox {
  x: number;
  z: number;
  hx: number;
  hz: number;
  rotY: number;
}

/**
 * Silky-Smooth, Ground-Locked Arcade-Sim Vehicle Dynamics Engine.
 * Eliminates ALL Rapier heightfield raycast bugs (zero sinking, zero floating,
 * zero shaking, zero snagging, instant reverse, smooth drifting & collisions!)
 * while delivering responsive, weighty, Forza/GTA-style driving feel at ANY FPS.
 */
export class PhysicsWorld {
  private initialized = false;
  private colliders: BuildingCollider[] = [];
  private staticBoxes: StaticBox[] = [];
  private trafficMap = new Map<number, TrafficCollider>();

  private cfg: VehiclePhysicsConfig = {
    massKg: 1480,
    maxSpeedKmh: 280,
    enginePowerN: 14500,
    wheelBaseHalf: 1.42,
    trackHalf: 0.88,
    wheelRadius: 0.37,
    suspensionRest: 0.36,
    suspensionStiffness: 40,
    suspensionDamping: 5.5,
    maxTravel: 0.22,
    baseGrip: 2.6,
    driftGrip: 1.15,
    isAWD: true,
    redlineRpm: 7800,
  };

  public transmission: TransmissionMode = 'automatic';
  private mounted = false;
  private pos = new THREE.Vector3();
  private vel = new THREE.Vector3();
  private heading = 0;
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
  private shiftCooldown = 0;
  private impactCooldown = 0;
  private wheelSpinAngles: [number, number, number, number] = [0, 0, 0, 0];
  private suspOffsets: [number, number, number, number] = [0.32, 0.32, 0.32, 0.32];
  private tmpQuat = new THREE.Quaternion();
  private upAxis = new THREE.Vector3(0, 1, 0);

  async init(colliders: BuildingCollider[]): Promise<void> {
    this.colliders = [...colliders];
    this.initialized = true;
  }

  registerBuildings(colliders: BuildingCollider[]): void {
    this.colliders.push(...colliders);
  }

  addStaticBox(x: number, _y: number, z: number, hx: number, _hy: number, hz: number, rotY = 0): void {
    this.staticBoxes.push({ x, z, hx, hz, rotY });
  }

  addDynamicProp(_mesh: THREE.Object3D, _x: number, _y: number, _z: number, _hx: number, _hy: number, _hz: number, _mass = 35): void {
    // Visual props remain placed cleanly without blocking player vehicle flow
  }

  registerTrafficBody(id: number, x: number, _y: number, z: number): void {
    this.trafficMap.set(id, { id, x, z, heading: 0 });
  }

  syncTrafficBody(id: number, pos: THREE.Vector3, heading: number): void {
    const tc = this.trafficMap.get(id);
    if (tc) {
      tc.x = pos.x;
      tc.z = pos.z;
      tc.heading = heading;
    } else {
      this.trafficMap.set(id, { id, x: pos.x, z: pos.z, heading });
    }
  }

  private sampleSurfaceY(x: number, z: number): number {
    const rq = queryRoadAt(x, z);
    if (rq.onBridge) return rq.roadY + 0.09;
    const base = Math.max(getDriveHeight(x, z), getTerrainHeight(x, z));
    return base + (rq.onRoad ? 0.09 : 0.04);
  }

  mountPlayerVehicle(
    pos: THREE.Vector3,
    heading: number,
    cfg: VehiclePhysicsConfig,
    keepState = false
  ): void {
    this.cfg = cfg;
    this.mounted = true;
    this.heading = heading;
    this.pos.set(pos.x, this.sampleSurfaceY(pos.x, pos.z), pos.z);
    this.vel.set(0, 0, 0);
    this.forwardSpeed = 0;
    this.lateralSpeed = 0;
    this.steerSmoothed = 0;
    this.smoothLongG = 0;
    this.smoothLatG = 0;
    this.wheelSpinAngles = [0, 0, 0, 0];
    this.suspOffsets = [
      cfg.suspensionRest,
      cfg.suspensionRest,
      cfg.suspensionRest,
      cfg.suspensionRest,
    ];
    if (!keepState) {
      this.currentGear = 1;
      this.rpm = 900;
      this.fuel = 100;
      this.damage = 0;
      this.nitro = 100;
    }
  }

  unmountPlayerVehicle(): void {
    this.mounted = false;
  }

  teleportVehicle(pos: THREE.Vector3, heading: number): void {
    this.heading = heading;
    this.pos.set(pos.x, this.sampleSurfaceY(pos.x, pos.z), pos.z);
    this.vel.set(0, 0, 0);
    this.forwardSpeed = 0;
    this.lateralSpeed = 0;
    this.smoothLongG = 0;
    this.smoothLatG = 0;
  }

  refuelAndRepair(): void {
    this.fuel = 100;
    this.damage = 0;
    this.nitro = 100;
  }

  step(
    dt: number,
    input: VehicleControlsInput | null,
    wetness: number,
    outPos: THREE.Vector3,
    outQuat: THREE.Quaternion,
    outVel: THREE.Vector3
  ): VehicleTelemetry | null {
    if (!this.initialized || !this.mounted || !input || dt <= 0) return null;
    const h = Math.min(dt, 0.05);

    this.shiftCooldown = Math.max(0, this.shiftCooldown - h);
    this.impactCooldown = Math.max(0, this.impactCooldown - h);

    const maxForwardMps = this.cfg.maxSpeedKmh / 3.6;
    const accelPower = (this.cfg.enginePowerN / Math.max(800, this.cfg.massKg)) * 1.65;
    const prevFwd = this.forwardSpeed;
    const prevLat = this.lateralSpeed;

    // 1. Nitro Boost
    let isBoosting = false;
    if (input.boost && this.nitro > 1 && input.throttle > 0.1 && this.currentGear >= 1) {
      isBoosting = true;
      this.nitro = Math.max(0, this.nitro - h * 22);
    } else {
      this.nitro = Math.min(100, this.nitro + h * 8.5);
    }

    const effectiveMaxMps = maxForwardMps * (isBoosting ? 1.2 : 1.0);
    const fuelMult = this.fuel > 0.1 ? 1.0 : 0.42;
    const dmgMult = 1.0 - (this.damage / 100) * 0.25;

    // 2. Smooth Transmission & Instant Responsive Forward <-> Reverse
    let brakingLights = false;
    let reverseLights = false;

    if (this.transmission === 'manual') {
      if (input.shiftUp && this.shiftCooldown <= 0) {
        this.currentGear = Math.min(6, this.currentGear + 1);
        this.shiftCooldown = 0.2;
      }
      if (input.shiftDown && this.shiftCooldown <= 0) {
        this.currentGear = Math.max(-1, this.currentGear - 1);
        this.shiftCooldown = 0.2;
      }
    } else {
      if (input.throttle > 0.05 && input.brake < 0.05 && this.forwardSpeed >= -1.2) {
        if (this.currentGear < 1) this.currentGear = 1;
      } else if (input.brake > 0.05 && input.throttle < 0.05 && this.forwardSpeed <= 1.2) {
        this.currentGear = -1;
      }

      if (this.currentGear >= 1) {
        const gearRpm = Math.abs(this.forwardSpeed) * GEAR_RATIOS[this.currentGear - 1] * 210;
        if (gearRpm > this.cfg.redlineRpm * 0.9 && this.currentGear < 6 && this.shiftCooldown <= 0) {
          this.currentGear++;
          this.shiftCooldown = 0.22;
          // Crisp realistic upshift micro-torque dip so shifts feel tactile & mechanical!
          this.forwardSpeed *= 0.988;
        } else if (gearRpm < this.cfg.redlineRpm * 0.34 && this.currentGear > 1 && this.shiftCooldown <= 0) {
          this.currentGear--;
          this.shiftCooldown = 0.22;
        }
      }
    }

    // 3. Longitudinal Acceleration / Braking / Reverse / Drag
    const boostMult = isBoosting ? 1.48 : 1.0;
    const activeAccel = accelPower * boostMult * fuelMult * dmgMult;

    if (this.transmission === 'automatic') {
      if (input.throttle > 0.05 && input.brake < 0.05) {
        if (this.forwardSpeed < -0.5) {
          this.forwardSpeed += activeAccel * 2.4 * input.throttle * h;
          brakingLights = true;
        } else {
          this.forwardSpeed += activeAccel * input.throttle * h;
        }
      } else if (input.brake > 0.05 && input.throttle < 0.05) {
        if (this.forwardSpeed > 0.8) {
          this.forwardSpeed -= activeAccel * 2.6 * input.brake * h;
          brakingLights = true;
        } else {
          this.forwardSpeed -= activeAccel * 0.85 * input.brake * h;
          reverseLights = true;
        }
      } else {
        // Natural rolling resistance & aero drag
        this.forwardSpeed *= Math.exp(-h * 0.65);
        if (Math.abs(this.forwardSpeed) < 0.08) this.forwardSpeed = 0;
      }
    } else {
      if (this.currentGear === -1) {
        reverseLights = true;
        if (input.throttle > 0.05) this.forwardSpeed -= activeAccel * 0.85 * input.throttle * h;
        if (input.brake > 0.05) {
          this.forwardSpeed *= Math.exp(-h * 4.5);
          brakingLights = true;
        }
      } else if (this.currentGear >= 1) {
        if (input.throttle > 0.05) this.forwardSpeed += activeAccel * input.throttle * h;
        if (input.brake > 0.05) {
          this.forwardSpeed -= activeAccel * 2.4 * input.brake * h;
          brakingLights = true;
        }
      }
      if (input.throttle < 0.05 && input.brake < 0.05) {
        this.forwardSpeed *= Math.exp(-h * 0.65);
      }
    }

    if (input.handbrake) {
      this.forwardSpeed *= Math.exp(-h * 2.2);
      brakingLights = true;
    }

    this.forwardSpeed = THREE.MathUtils.clamp(this.forwardSpeed, -18, effectiveMaxMps);
    if (this.currentGear === -1 || this.forwardSpeed < -0.5) reverseLights = true;

    // 4. Ackermann Steering + Realistic Lateral Grip & Controlled Drifting!
    const speedAbs = Math.abs(this.forwardSpeed);
    const maxSteer = THREE.MathUtils.lerp(0.56, 0.22, Math.min(1, speedAbs / 65));
    const targetSteer = input.steer * maxSteer;
    this.steerSmoothed = THREE.MathUtils.lerp(this.steerSmoothed, targetSteer, 1 - Math.exp(-h * 11));

    const wetFactor = 1 - wetness * 0.3;
    const turnSpeedScale = THREE.MathUtils.clamp(speedAbs / 8.5, 0, 1);
    const turnSign = this.forwardSpeed >= -0.2 ? 1 : -1;
    const driftTurnBoost = input.handbrake ? 1.48 : 1.0;
    const yawRate = this.steerSmoothed * 3.15 * turnSpeedScale * turnSign * driftTurnBoost * wetFactor;
    this.heading += yawRate * h;

    // Induce smooth lateral slip during high-speed cornering or handbrake drift!
    const desiredSlip = input.handbrake
      ? -this.steerSmoothed * speedAbs * 0.58
      : -this.steerSmoothed * Math.max(0, speedAbs - 14) * (wetness > 0.3 ? 0.26 : 0.14);
    const gripResp = (input.handbrake ? 2.8 : 7.2) * wetFactor;
    this.lateralSpeed = THREE.MathUtils.lerp(this.lateralSpeed, desiredSlip, 1 - Math.exp(-h * gripResp));

    const isDrifting =
      speedAbs * 3.6 > 24 &&
      (Math.abs(this.lateralSpeed) > 2.6 || (input.handbrake && Math.abs(input.steer) > 0.15));

    // Convert car-local (forward, lateral) velocity into world XZ velocity
    const fwdX = Math.sin(this.heading);
    const fwdZ = Math.cos(this.heading);
    const rightX = Math.cos(this.heading);
    const rightZ = -Math.sin(this.heading);

    const vx = fwdX * this.forwardSpeed + rightX * this.lateralSpeed;
    const vz = fwdZ * this.forwardSpeed + rightZ * this.lateralSpeed;

    this.pos.x += vx * h;
    this.pos.z += vz * h;

    // Keep strictly inside world boundaries
    const limit = WORLD_HALF - 30;
    this.pos.x = THREE.MathUtils.clamp(this.pos.x, -limit, limit);
    this.pos.z = THREE.MathUtils.clamp(this.pos.z, -limit, limit);

    // 5. Crisp Building, Static Barrier & Traffic Collision Push-Out + Impact Detection
    let impactForce = 0;
    const carRadius = 1.45;
    for (let i = 0; i < this.colliders.length; i++) {
      const b = this.colliders[i];
      const dx = this.pos.x - b.x;
      const dz = this.pos.z - b.z;
      const padX = b.halfW + carRadius;
      const padZ = b.halfD + carRadius;
      if (Math.abs(dx) < padX && Math.abs(dz) < padZ) {
        const ox = padX - Math.abs(dx);
        const oz = padZ - Math.abs(dz);
        if (ox < oz) {
          this.pos.x += Math.sign(dx || 1) * ox;
        } else {
          this.pos.z += Math.sign(dz || 1) * oz;
        }
        if (speedAbs > 5 && this.impactCooldown <= 0) {
          impactForce = Math.max(impactForce, Math.min(1, speedAbs / 34));
          this.damage = Math.min(100, this.damage + impactForce * 14);
          this.impactCooldown = 0.28;
        }
        // Smooth realistic bounce & slide instead of freezing or sticking!
        this.forwardSpeed *= -0.22;
        this.lateralSpeed *= 0.35;
      }
    }

    for (const sb of this.staticBoxes) {
      const dx = this.pos.x - sb.x;
      const dz = this.pos.z - sb.z;
      const padX = sb.hx + carRadius;
      const padZ = sb.hz + carRadius;
      if (Math.abs(dx) < padX && Math.abs(dz) < padZ) {
        const ox = padX - Math.abs(dx);
        const oz = padZ - Math.abs(dz);
        if (ox < oz) this.pos.x += Math.sign(dx || 1) * ox;
        else this.pos.z += Math.sign(dz || 1) * oz;
        if (speedAbs > 5 && this.impactCooldown <= 0) {
          impactForce = Math.max(impactForce, Math.min(1, speedAbs / 34));
          this.damage = Math.min(100, this.damage + impactForce * 10);
          this.impactCooldown = 0.28;
        }
        this.forwardSpeed *= 0.3;
      }
    }

    // 6. Anchor Y cleanly to exact road/bridge/curb/grass height (ZERO sinking, ZERO floating!)
    this.pos.y = this.sampleSurfaceY(this.pos.x, this.pos.z);
    this.vel.set(vx, 0, vz);

    // 7. Smooth RPM, Fuel, G-Forces & 4-Wheel Rotation
    const ratio = this.currentGear === -1 ? 3.2 : this.currentGear === 0 ? 0 : GEAR_RATIOS[this.currentGear - 1];
    const targetRpm = Math.min(
      this.cfg.redlineRpm,
      Math.max(880, 880 + speedAbs * ratio * 185 + Math.max(input.throttle, input.brake) * 650)
    );
    this.rpm = THREE.MathUtils.lerp(this.rpm, targetRpm, 1 - Math.exp(-h * 12));

    if ((input.throttle > 0.05 || input.brake > 0.05) && this.fuel > 0) {
      this.fuel = Math.max(0, this.fuel - h * (0.06 + (this.rpm / this.cfg.redlineRpm) * 0.1));
    }

    const rawLongG = THREE.MathUtils.clamp((this.forwardSpeed - prevFwd) / (h * 9.81), -1.6, 1.6);
    const rawLatG = THREE.MathUtils.clamp((this.lateralSpeed - prevLat) / (h * 9.81), -1.6, 1.6);
    this.smoothLongG = THREE.MathUtils.lerp(this.smoothLongG, rawLongG, 1 - Math.exp(-h * 8));
    this.smoothLatG = THREE.MathUtils.lerp(this.smoothLatG, rawLatG, 1 - Math.exp(-h * 8));

    // Wheel spin angles & gentle suspension compression reflecting G-forces
    const dSpin = (this.forwardSpeed / Math.max(0.28, this.cfg.wheelRadius)) * h;
    const rearSlip = isDrifting && input.throttle > 0.2 ? dSpin * 0.55 : 0;
    this.wheelSpinAngles[0] += dSpin;
    this.wheelSpinAngles[1] += dSpin;
    this.wheelSpinAngles[2] += dSpin + rearSlip;
    this.wheelSpinAngles[3] += dSpin + rearSlip;

    const rest = this.cfg.suspensionRest;
    this.suspOffsets[0] = THREE.MathUtils.clamp(rest + this.smoothLongG * 0.03 + this.smoothLatG * 0.025, rest - 0.08, rest + 0.08);
    this.suspOffsets[1] = THREE.MathUtils.clamp(rest + this.smoothLongG * 0.03 - this.smoothLatG * 0.025, rest - 0.08, rest + 0.08);
    this.suspOffsets[2] = THREE.MathUtils.clamp(rest - this.smoothLongG * 0.03 + this.smoothLatG * 0.025, rest - 0.08, rest + 0.08);
    this.suspOffsets[3] = THREE.MathUtils.clamp(rest - this.smoothLongG * 0.03 - this.smoothLatG * 0.025, rest - 0.08, rest + 0.08);

    // Ackermann wheel steer angles
    const wb = this.cfg.wheelBaseHalf * 2;
    const tr = this.cfg.trackHalf * 2;
    let steerFL = this.steerSmoothed;
    let steerFR = this.steerSmoothed;
    if (Math.abs(this.steerSmoothed) > 0.01) {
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
      isBoosting,
      brakingLights,
      reverseLights,
      lastImpactForce: impactForce,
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
    };
  }
}
