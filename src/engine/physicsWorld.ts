import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { BuildingCollider, getDriveHeight, WATER_LEVEL, WORLD_HALF, WORLD_SIZE } from './worldData';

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

export class PhysicsWorld {
  public world!: RAPIER.World;
  private initialized = false;
  private chassisBody: RAPIER.RigidBody | null = null;
  private chassisCollider: RAPIER.Collider | null = null;
  private controller: RAPIER.DynamicRayCastVehicleController | null = null;
  private trafficBodies = new Map<number, RAPIER.RigidBody>();
  private propBodies: { body: RAPIER.RigidBody; mesh: THREE.Object3D }[] = [];

  private cfg: VehiclePhysicsConfig = {
    massKg: 1480,
    maxSpeedKmh: 280,
    enginePowerN: 14500,
    wheelBaseHalf: 1.42,
    trackHalf: 0.88,
    wheelRadius: 0.37,
    suspensionRest: 0.36,
    suspensionStiffness: 42,
    suspensionDamping: 4.8,
    maxTravel: 0.24,
    baseGrip: 2.6,
    driftGrip: 1.15,
    isAWD: true,
    redlineRpm: 7800,
  };

  public transmission: TransmissionMode = 'automatic';
  private currentGear = 1;
  private rpm = 900;
  private fuel = 100;
  private damage = 0;
  private nitro = 100;
  private steerSmoothed = 0;
  private prevVel = new THREE.Vector3();
  private prevForwardSpeed = 0;
  private smoothLongG = 0;
  private smoothLatG = 0;
  private physicsAccum = 0;
  private shiftCooldown = 0;
  private impactCooldown = 0;

  // Accumulated wheel spin angles in radians for smooth visual rotation (even when Rapier resets)
  private wheelSpinAngles: [number, number, number, number] = [0, 0, 0, 0];

  async init(colliders: BuildingCollider[]): Promise<void> {
    if (this.initialized) return;
    await RAPIER.init();
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });

    // 1. Continuous 1400m x 1400m Terrain + Road + Bridge Heightfield (5m grid)
    const n = 280;
    const heights = new Float32Array((n + 1) * (n + 1));
    for (let c = 0; c <= n; c++) {
      const x = -WORLD_HALF + (c / n) * WORLD_SIZE;
      for (let r = 0; r <= n; r++) {
        const z = -WORLD_HALF + (r / n) * WORLD_SIZE;
        heights[c * (n + 1) + r] = Math.max(WATER_LEVEL - 1.5, getDriveHeight(x, z));
      }
    }
    this.world.createCollider(
      RAPIER.ColliderDesc.heightfield(n, n, heights, { x: WORLD_SIZE, y: 1, z: WORLD_SIZE })
        .setFriction(1.05)
        .setRestitution(0.02)
    );

    // World boundary walls
    const wallH = 25;
    const wallT = 4;
    const addBoundary = (x: number, z: number, hx: number, hz: number) => {
      const rb = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(x, wallH * 0.5, z));
      this.world.createCollider(RAPIER.ColliderDesc.cuboid(hx, wallH, hz), rb);
    };
    addBoundary(0, -WORLD_HALF + 8, WORLD_HALF, wallT);
    addBoundary(0, WORLD_HALF - 8, WORLD_HALF, wallT);
    addBoundary(-WORLD_HALF + 8, 0, wallT, WORLD_HALF);
    addBoundary(WORLD_HALF - 8, 0, wallT, WORLD_HALF);

    // 2. Building & Landmark Colliders
    this.registerBuildings(colliders);

    this.initialized = true;
  }

  registerBuildings(colliders: BuildingCollider[]): void {
    if (!this.world) return;
    for (const b of colliders) {
      const baseY = Math.max(0, getDriveHeight(b.x, b.z));
      const rb = this.world.createRigidBody(
        RAPIER.RigidBodyDesc.fixed().setTranslation(b.x, baseY + b.height * 0.5, b.z)
      );
      this.world.createCollider(
        RAPIER.ColliderDesc.cuboid(b.halfW, b.height * 0.5, b.halfD)
          .setFriction(0.35)
          .setRestitution(0.15),
        rb
      );
    }
  }

  addStaticBox(x: number, y: number, z: number, hx: number, hy: number, hz: number, rotY = 0): void {
    if (!this.initialized) return;
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotY);
    const rb = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed()
        .setTranslation(x, y, z)
        .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
    );
    this.world.createCollider(RAPIER.ColliderDesc.cuboid(hx, hy, hz).setFriction(0.4).setRestitution(0.2), rb);
  }

  addDynamicProp(mesh: THREE.Object3D, x: number, y: number, z: number, hx: number, hy: number, hz: number, mass = 35): void {
    if (!this.initialized) return;
    const rb = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(x, y, z)
        .setLinearDamping(0.8)
        .setAngularDamping(1.2)
    );
    this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(hx, hy, hz).setMass(mass).setFriction(0.6).setRestitution(0.25),
      rb
    );
    this.propBodies.push({ body: rb, mesh });
  }

  registerTrafficBody(id: number, x: number, y: number, z: number): void {
    if (!this.initialized || this.trafficBodies.has(id)) return;
    const rb = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(x, y + 0.72, z)
    );
    this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(0.95, 0.58, 2.15).setFriction(0.4).setRestitution(0.2),
      rb
    );
    this.trafficBodies.set(id, rb);
  }

  syncTrafficBody(id: number, pos: THREE.Vector3, heading: number): void {
    const rb = this.trafficBodies.get(id);
    if (!rb || !Number.isFinite(pos.x) || !Number.isFinite(pos.y) || !Number.isFinite(pos.z) || !Number.isFinite(heading)) {
      return;
    }
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), heading);
    rb.setNextKinematicTranslation({ x: pos.x, y: pos.y + 0.72, z: pos.z });
    rb.setNextKinematicRotation({ x: q.x, y: q.y, z: q.z, w: q.w });
  }

  mountPlayerVehicle(
    pos: THREE.Vector3,
    heading: number,
    cfg: VehiclePhysicsConfig,
    keepState = false
  ): void {
    if (!this.initialized) return;
    this.cfg = cfg;

    if (this.controller) {
      this.world.removeVehicleController(this.controller);
      this.controller = null;
    }
    if (this.chassisBody) {
      this.world.removeRigidBody(this.chassisBody);
      this.chassisBody = null;
      this.chassisCollider = null;
    }

    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), heading);
    this.chassisBody = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(pos.x, pos.y + 0.82, pos.z)
        .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
        .setLinearDamping(0.05)
        .setAngularDamping(1.25)
        .setCanSleep(false)
        .setCcdEnabled(true)
    );

    // Ultra-clean frictionless skidplate underbody (bottom at y = +0.32) so the chassis
    // NEVER snags on heightfield triangle seams, curbs, or slopes and stops dead!
    this.chassisCollider = this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(cfg.trackHalf + 0.02, 0.30, cfg.wheelBaseHalf + 0.58)
        .setTranslation(0, 0.62, 0)
        .setMass(cfg.massKg)
        .setFriction(0.02)
        .setRestitution(0.05),
      this.chassisBody
    );

    const vc = this.world.createVehicleController(this.chassisBody);
    vc.indexUpAxis = 1;
    vc.setIndexForwardAxis = 2;
    const dir = { x: 0, y: -1, z: 0 };
    const axle = { x: -1, y: 0, z: 0 };
    const connY = 0.44;

    // 0: FL (+X, +Z), 1: FR (-X, +Z), 2: RL (+X, -Z), 3: RR (-X, -Z)
    const wheelPts = [
      { x: cfg.trackHalf, y: connY, z: cfg.wheelBaseHalf },
      { x: -cfg.trackHalf, y: connY, z: cfg.wheelBaseHalf },
      { x: cfg.trackHalf, y: connY, z: -cfg.wheelBaseHalf },
      { x: -cfg.trackHalf, y: connY, z: -cfg.wheelBaseHalf },
    ];
    for (const p of wheelPts) {
      vc.addWheel(p, dir, axle, cfg.suspensionRest, cfg.wheelRadius);
    }

    for (let i = 0; i < 4; i++) {
      // Smooth, planted, non-bouncing suspension tuning (eliminates car "dancing"!)
      vc.setWheelSuspensionStiffness(i, Math.min(40, cfg.suspensionStiffness));
      vc.setWheelSuspensionCompression(i, Math.max(5.8, cfg.suspensionDamping * 1.2));
      vc.setWheelSuspensionRelaxation(i, Math.max(6.4, cfg.suspensionDamping * 1.32));
      vc.setWheelMaxSuspensionTravel(i, cfg.maxTravel);
      vc.setWheelMaxSuspensionForce(i, cfg.massKg * 19);
      vc.setWheelFrictionSlip(i, cfg.baseGrip);
      vc.setWheelSideFrictionStiffness(i, 1.45);
    }

    this.controller = vc;
    this.prevVel.set(0, 0, 0);
    this.prevForwardSpeed = 0;
    this.smoothLongG = 0;
    this.smoothLatG = 0;
    this.physicsAccum = 0;
    this.impactCooldown = 0;
    this.wheelSpinAngles = [0, 0, 0, 0];
    this.steerSmoothed = 0;
    if (!keepState) {
      this.currentGear = 1;
      this.rpm = 900;
      this.fuel = 100;
      this.damage = 0;
      this.nitro = 100;
    }
  }

  unmountPlayerVehicle(): void {
    if (this.controller) {
      this.world.removeVehicleController(this.controller);
      this.controller = null;
    }
    if (this.chassisBody) {
      this.world.removeRigidBody(this.chassisBody);
      this.chassisBody = null;
      this.chassisCollider = null;
    }
  }

  teleportVehicle(pos: THREE.Vector3, heading: number): void {
    if (!this.chassisBody) return;
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), heading);
    this.chassisBody.setTranslation({ x: pos.x, y: pos.y + 0.82, z: pos.z }, true);
    this.chassisBody.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }, true);
    this.chassisBody.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.chassisBody.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.prevVel.set(0, 0, 0);
    this.prevForwardSpeed = 0;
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
    if (!this.initialized || dt <= 0) return null;
    // Fixed 1/60s physics accumulator eliminates suspension spring jitter & shaking at ALL frame rates!
    const FIXED_DT = 1 / 60;
    this.physicsAccum = Math.min(this.physicsAccum + Math.min(dt, 0.05), FIXED_DT * 3);
    const subSteps = Math.floor(this.physicsAccum / FIXED_DT);
    if (subSteps <= 0) {
      // Return last clean chassis state between fixed steps
      if (!this.chassisBody || !this.controller) return null;
      const t = this.chassisBody.translation();
      const r = this.chassisBody.rotation();
      const lv = this.chassisBody.linvel();
      outPos.set(t.x, t.y, t.z);
      outQuat.set(r.x, r.y, r.z, r.w);
      outVel.set(lv.x, lv.y, lv.z);
      const fwdV = new THREE.Vector3(0, 0, 1).applyQuaternion(outQuat);
      const fwdSpd = outVel.dot(fwdV);
      const vc = this.controller;
      return {
        speedMps: outVel.length(),
        speedKmh: outVel.length() * 3.6,
        forwardSpeedMps: fwdSpd,
        lateralSpeedMps: 0,
        longitudinalG: this.smoothLongG,
        lateralG: this.smoothLatG,
        rpm: this.rpm,
        gear: this.currentGear,
        gearLabel: this.currentGear === -1 ? 'R' : this.currentGear === 0 ? 'N' : `${this.currentGear}`,
        fuel: this.fuel,
        damage: this.damage,
        nitro: this.nitro,
        isDrifting: false,
        isBoosting: false,
        brakingLights: Boolean(input && input.brake > 0.05 && fwdSpd > 1.0),
        reverseLights: this.currentGear === -1,
        lastImpactForce: 0,
        wheelSuspensionLen: [
          vc.wheelSuspensionLength(0) ?? this.cfg.suspensionRest,
          vc.wheelSuspensionLength(1) ?? this.cfg.suspensionRest,
          vc.wheelSuspensionLength(2) ?? this.cfg.suspensionRest,
          vc.wheelSuspensionLength(3) ?? this.cfg.suspensionRest,
        ],
        wheelSteer: [
          vc.wheelSteering(0) ?? 0,
          vc.wheelSteering(1) ?? 0,
          vc.wheelSteering(2) ?? 0,
          vc.wheelSteering(3) ?? 0,
        ],
        wheelRotation: [
          this.wheelSpinAngles[0],
          this.wheelSpinAngles[1],
          this.wheelSpinAngles[2],
          this.wheelSpinAngles[3],
        ],
        wheelInContact: [
          vc.wheelIsInContact(0),
          vc.wheelIsInContact(1),
          vc.wheelIsInContact(2),
          vc.wheelIsInContact(3),
        ],
      };
    }
    this.physicsAccum -= subSteps * FIXED_DT;
    const subDt = FIXED_DT;

    let impactForce = 0;
    let isDrifting = false;
    let isBoosting = false;
    let brakingLights = false;
    let reverseLights = false;
    let longitudinalG = 0;
    let lateralG = 0;
    let lateralSpeedOut = 0;

    for (let s = 0; s < subSteps; s++) {
      if (this.chassisBody && this.controller && input) {
        const vc = this.controller;
        const rb = this.chassisBody;
        rb.wakeUp();

        const t = rb.translation();
        const r = rb.rotation();
        const lv = rb.linvel();
        if (!Number.isFinite(t.x) || !Number.isFinite(t.y) || !Number.isFinite(t.z) || t.y < -25) {
          const safeY = getDriveHeight(0, -100) + 1.0;
          rb.setTranslation({ x: 0, y: safeY, z: -100 }, true);
          rb.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
          rb.setLinvel({ x: 0, y: 0, z: 0 }, true);
          rb.setAngvel({ x: 0, y: 0, z: 0 }, true);
          outPos.set(0, safeY, -100);
          outQuat.set(0, 0, 0, 1);
          outVel.set(0, 0, 0);
        } else {
          // Soft anti-sink guard: only intervene if truly below terrain surface (prevents vertical bounce/shake!)
          const minY = getDriveHeight(t.x, t.z) - 0.04;
          if (t.y < minY) {
            rb.setTranslation({ x: t.x, y: minY + 0.14, z: t.z }, true);
            rb.setLinvel({ x: lv.x, y: Math.max(0, lv.y), z: lv.z }, true);
            outPos.set(t.x, minY + 0.14, t.z);
          } else {
            outPos.set(t.x, t.y, t.z);
          }
          outQuat.set(r.x, r.y, r.z, r.w);
          outVel.set(lv.x, lv.y, lv.z);
          // Clamp velocity strictly to this vehicle's real top speed (+boost headroom)
          // so a Ford Focus Sedan can NEVER spike to 340 km/h in Gear 1!
          const hardCapMps = (this.cfg.maxSpeedKmh / 3.6) * 1.24;
          if (outVel.lengthSq() > hardCapMps * hardCapMps) {
            outVel.setLength(hardCapMps);
            rb.setLinvel({ x: outVel.x, y: outVel.y, z: outVel.z }, true);
          }
        }

        // Horizontal-only collision detection so bumps/ramps NEVER trigger false sparks or damage!
        this.impactCooldown = Math.max(0, this.impactCooldown - subDt);
        const dvXZ = Math.hypot(outVel.x - this.prevVel.x, outVel.z - this.prevVel.z);
        const prevSpeedXZ = Math.hypot(this.prevVel.x, this.prevVel.z);
        if (dvXZ > 7.5 && prevSpeedXZ > 7.0 && this.impactCooldown <= 0) {
          impactForce = Math.max(impactForce, Math.min(1, (dvXZ - 7.5) / 18));
          this.damage = Math.min(100, this.damage + impactForce * 16);
          this.impactCooldown = 0.24;
          // Apply subtle crash recoil & angular jolt for real physical impact feel!
          rb.applyTorqueImpulse({ x: 0, y: (Math.random() - 0.5) * impactForce * 900, z: 0 }, true);
        }
        this.prevVel.copy(outVel);

        const forwardVec = new THREE.Vector3(0, 0, 1).applyQuaternion(outQuat);
        const rightVec = new THREE.Vector3(1, 0, 0).applyQuaternion(outQuat);
        const forwardSpeed = outVel.dot(forwardVec);
        const lateralSpeed = outVel.dot(rightVec);
        lateralSpeedOut = lateralSpeed;
        const speedMps = outVel.length();
        const speedKmh = speedMps * 3.6;

        const rawLongG = THREE.MathUtils.clamp((forwardSpeed - this.prevForwardSpeed) / (subDt * 9.81), -1.8, 1.8);
        this.prevForwardSpeed = forwardSpeed;
        const rawLatG = THREE.MathUtils.clamp((lateralSpeed * Math.min(1, speedMps / 10)) / 9.81, -1.8, 1.8);
        // Low-pass filter G-forces so chassis pitch/roll is silky smooth (zero shaking!)
        this.smoothLongG = THREE.MathUtils.lerp(this.smoothLongG, rawLongG, 0.12);
        this.smoothLatG = THREE.MathUtils.lerp(this.smoothLatG, rawLatG, 0.12);
        longitudinalG = this.smoothLongG;
        lateralG = this.smoothLatG;

        // --- Jolt-inspired Ackermann Steering Geometry ---
        // +1 steer = LEFT (+X in +Z forward, +Y up coords)
        const maxSteerAngle = THREE.MathUtils.lerp(0.58, 0.18, Math.min(1, speedKmh / 230));
        const targetSteer = input.steer * maxSteerAngle;
        this.steerSmoothed = THREE.MathUtils.lerp(this.steerSmoothed, targetSteer, Math.min(1, subDt * 11.5));

        const wheelBase = this.cfg.wheelBaseHalf * 2;
        const track = this.cfg.trackHalf * 2;
        let steerFL = this.steerSmoothed;
        let steerFR = this.steerSmoothed;
        if (Math.abs(this.steerSmoothed) > 0.01) {
          const turnRadius = wheelBase / Math.tan(Math.abs(this.steerSmoothed));
          const innerAngle = Math.atan(wheelBase / Math.max(0.5, turnRadius - track * 0.5));
          const outerAngle = Math.atan(wheelBase / (turnRadius + track * 0.5));
          if (this.steerSmoothed > 0) {
            steerFL = innerAngle;
            steerFR = outerAngle;
          } else {
            steerFL = -outerAngle;
            steerFR = -innerAngle;
          }
        }
        vc.setWheelSteering(0, steerFL);
        vc.setWheelSteering(1, steerFR);

        // --- Transmission & Crisp Instant Reverse ---
        this.shiftCooldown = Math.max(0, this.shiftCooldown - subDt);
        if (this.transmission === 'manual') {
          if (input.shiftUp && this.shiftCooldown <= 0) {
            this.currentGear = Math.min(6, this.currentGear + 1);
            this.shiftCooldown = 0.22;
          }
          if (input.shiftDown && this.shiftCooldown <= 0) {
            this.currentGear = Math.max(-1, this.currentGear - 1);
            this.shiftCooldown = 0.22;
          }
        } else {
          // Automatic: seamless Forward <-> Reverse with ZERO stalling or dead zone!
          if (input.throttle > 0.05 && input.brake < 0.05) {
            if (forwardSpeed >= -1.8) {
              if (this.currentGear < 1) this.currentGear = 1;
            }
          } else if (input.brake > 0.05 && input.throttle < 0.05) {
            if (forwardSpeed <= 1.2) {
              this.currentGear = -1;
            }
          }

          if (this.currentGear >= 1) {
            const gearSpeed = Math.abs(forwardSpeed) * GEAR_RATIOS[this.currentGear - 1] * 210;
            if (gearSpeed > this.cfg.redlineRpm * 0.92 && this.currentGear < 6 && this.shiftCooldown <= 0) {
              this.currentGear++;
              this.shiftCooldown = 0.25;
            } else if (gearSpeed < this.cfg.redlineRpm * 0.34 && this.currentGear > 1 && this.shiftCooldown <= 0) {
              this.currentGear--;
              this.shiftCooldown = 0.25;
            }
          }
        }

        const ratio = this.currentGear === -1 ? 3.2 : this.currentGear === 0 ? 0 : GEAR_RATIOS[this.currentGear - 1];
        const wheelRpm = this.currentGear === 0 ? 850 : 880 + Math.abs(forwardSpeed) * ratio * 195;
        const throttleBlip = (input.throttle > 0.05 ? input.throttle : input.brake > 0.05 && this.currentGear === -1 ? input.brake : 0) * (this.currentGear === 0 ? 4500 : 950);
        this.rpm = THREE.MathUtils.lerp(
          this.rpm,
          Math.min(this.cfg.redlineRpm, Math.max(850, wheelRpm + throttleBlip)),
          Math.min(1, subDt * 12)
        );

        const rpmNorm = THREE.MathUtils.clamp((this.rpm - 850) / (this.cfg.redlineRpm - 850), 0, 1);
        const torqueCurve = 0.78 + 0.48 * Math.sin(rpmNorm * Math.PI * 0.85);
        const damageMultiplier = 1 - (this.damage / 100) * 0.28;
        const fuelMultiplier = this.fuel > 0.1 ? 1 : 0.4;

        if (input.boost && this.nitro > 1 && input.throttle > 0.1 && this.currentGear >= 1) {
          isBoosting = true;
          this.nitro = Math.max(0, this.nitro - subDt * 22);
        } else {
          this.nitro = Math.min(100, this.nitro + subDt * 8.0);
        }

        const maxMps = (this.cfg.maxSpeedKmh / 3.6) * (isBoosting ? 1.22 : 1.0);
        let engineForce = 0;
        let brakeForce = 0;

        if (this.transmission === 'automatic') {
          if (input.throttle > 0.05 && input.brake < 0.05) {
            if (forwardSpeed < -1.5) {
              // Braking out of reverse cleanly
              brakeForce = 160 * input.throttle;
              brakingLights = true;
            } else if (forwardSpeed < maxMps) {
              const boostMult = isBoosting ? 1.52 : 1.0;
              engineForce =
                this.cfg.enginePowerN *
                torqueCurve *
                (0.68 + ratio * 0.28) *
                input.throttle *
                boostMult *
                damageMultiplier *
                fuelMultiplier;
            }
          } else if (input.brake > 0.05 && input.throttle < 0.05) {
            if (forwardSpeed > 1.2) {
              // Smooth progressive braking while moving forward
              brakeForce = 175 * input.brake;
              brakingLights = true;
            } else {
              // Strong, responsive reverse!
              reverseLights = true;
              if (forwardSpeed > -18) {
                engineForce = -this.cfg.enginePowerN * 0.88 * input.brake;
              }
            }
          }
        } else {
          // Manual mode
          if (this.currentGear === -1) {
            reverseLights = true;
            if (input.throttle > 0.05 && forwardSpeed > -18) {
              engineForce = -this.cfg.enginePowerN * 0.88 * input.throttle;
            }
            if (input.brake > 0.05) {
              brakeForce = 175 * input.brake;
              brakingLights = true;
            }
          } else if (this.currentGear >= 1) {
            if (input.throttle > 0.05 && forwardSpeed < maxMps) {
              const boostMult = isBoosting ? 1.52 : 1.0;
              engineForce =
                this.cfg.enginePowerN *
                torqueCurve *
                (0.68 + ratio * 0.28) *
                input.throttle *
                boostMult *
                damageMultiplier *
                fuelMultiplier;
            }
            if (input.brake > 0.05) {
              brakeForce = 175 * input.brake;
              brakingLights = true;
            }
          } else {
            if (input.brake > 0.05) {
              brakeForce = 175 * input.brake;
              brakingLights = true;
            }
          }
        }

        if ((input.throttle > 0.05 || input.brake > 0.05) && this.fuel > 0) {
          this.fuel = Math.max(0, this.fuel - subDt * (0.08 + rpmNorm * 0.14));
        }

        // Progressive Pacejka-inspired lateral slip & wet road grip modulation
        const wetFactor = 1 - wetness * 0.3;
        const slipRatio = Math.min(1, Math.abs(lateralSpeed) / Math.max(4, speedMps));
        const frontGrip = this.cfg.baseGrip * wetFactor * (1 - slipRatio * 0.18);
        const rearGrip =
          (input.handbrake ? this.cfg.driftGrip : this.cfg.baseGrip) *
          wetFactor *
          (1 - slipRatio * (input.handbrake ? 0.35 : 0.22));
        vc.setWheelFrictionSlip(0, frontGrip);
        vc.setWheelFrictionSlip(1, frontGrip);
        vc.setWheelFrictionSlip(2, rearGrip);
        vc.setWheelFrictionSlip(3, rearGrip);

        if (input.handbrake) {
          brakeForce = Math.max(brakeForce, 140);
          brakingLights = true;
        }

        isDrifting =
          speedKmh > 22 &&
          (Math.abs(lateralSpeed) > 3.2 || (input.handbrake && Math.abs(input.steer) > 0.15));

        if (this.cfg.isAWD) {
          vc.setWheelEngineForce(0, engineForce * 0.22);
          vc.setWheelEngineForce(1, engineForce * 0.22);
          vc.setWheelEngineForce(2, engineForce * 0.28);
          vc.setWheelEngineForce(3, engineForce * 0.28);
        } else {
          vc.setWheelEngineForce(0, 0);
          vc.setWheelEngineForce(1, 0);
          vc.setWheelEngineForce(2, engineForce * 0.5);
          vc.setWheelEngineForce(3, engineForce * 0.5);
        }

        vc.setWheelBrake(0, input.handbrake ? brakeForce * 0.2 : brakeForce);
        vc.setWheelBrake(1, input.handbrake ? brakeForce * 0.2 : brakeForce);
        vc.setWheelBrake(2, brakeForce);
        vc.setWheelBrake(3, brakeForce);

        // --- Gentle Damped Anti-Roll Sway Bar (OFF when parked so car sits 100% motionless!) ---
        const sFL = vc.wheelSuspensionLength(0) ?? this.cfg.suspensionRest;
        const sFR = vc.wheelSuspensionLength(1) ?? this.cfg.suspensionRest;
        const sRL = vc.wheelSuspensionLength(2) ?? this.cfg.suspensionRest;
        const sRR = vc.wheelSuspensionLength(3) ?? this.cfg.suspensionRest;
        if (speedMps > 2.2) {
          const antiRollStiffness = this.cfg.massKg * 0.2;
          const frontRollDiff = THREE.MathUtils.clamp((sFL - sFR) * antiRollStiffness, -280, 280);
          const rearRollDiff = THREE.MathUtils.clamp((sRL - sRR) * antiRollStiffness, -280, 280);
          if (vc.wheelIsInContact(0) && vc.wheelIsInContact(1)) {
            rb.applyTorqueImpulse({ x: 0, y: 0, z: -frontRollDiff * subDt }, true);
          }
          if (vc.wheelIsInContact(2) && vc.wheelIsInContact(3)) {
            rb.applyTorqueImpulse({ x: 0, y: 0, z: -rearRollDiff * subDt }, true);
          }
        }

        // Damp unwanted pitch/roll oscillation when grounded (completely kills "car dancing"!)
        const av = rb.angvel();
        if (Math.abs(av.x) > 1.2 || Math.abs(av.z) > 1.2) {
          rb.setAngvel(
            {
              x: THREE.MathUtils.clamp(av.x, -1.2, 1.2) * 0.85,
              y: av.y,
              z: THREE.MathUtils.clamp(av.z, -1.2, 1.2) * 0.85,
            },
            true
          );
        } else if (speedMps < 0.8 && Math.abs(input.throttle) < 0.05 && Math.abs(input.brake) < 0.05) {
          rb.setAngvel({ x: av.x * 0.65, y: av.y * 0.65, z: av.z * 0.65 }, true);
        }

        // Low-speed anti-bog assist so the car always pulls away strongly on steep hills/bumps
        if (input.throttle > 0.1 && input.brake < 0.05 && this.currentGear >= 1 && forwardSpeed >= -0.5 && forwardSpeed < 2.5) {
          const assist = this.cfg.massKg * 5.2 * input.throttle * subDt;
          rb.applyImpulse({ x: forwardVec.x * assist, y: 0, z: forwardVec.z * assist }, true);
        }

        // Upright stabilizer so aggressive ramps/curbs never flip the player upside down
        const upVec = new THREE.Vector3(0, 1, 0).applyQuaternion(outQuat);
        if (upVec.y < 0.72) {
          const stabilize = new THREE.Vector3().crossVectors(upVec, new THREE.Vector3(0, 1, 0));
          rb.applyTorqueImpulse({ x: stabilize.x * 165, y: 0, z: stabilize.z * 165 }, true);
        }

        // Aerodynamic downforce for planted high-speed stability
        if (speedMps > 15) {
          rb.addForce({ x: 0, y: -speedMps * speedMps * 1.5, z: 0 }, true);
        }

        // Accumulate smooth wheel spin angles based on forward speed / wheel radius
        const dAngle = (forwardSpeed / Math.max(0.25, this.cfg.wheelRadius)) * subDt;
        const rearSlipSpin = isDrifting && input.throttle > 0.2 ? dAngle * 0.6 : 0;
        this.wheelSpinAngles[0] += dAngle;
        this.wheelSpinAngles[1] += dAngle;
        this.wheelSpinAngles[2] += dAngle + rearSlipSpin;
        this.wheelSpinAngles[3] += dAngle + rearSlipSpin;

        vc.updateVehicle(subDt);
      }

      this.world.timestep = subDt;
      this.world.step();
    }

    // Sync dynamic street props (cones, barrels, hydrants)
    for (const p of this.propBodies) {
      const t = p.body.translation();
      const r = p.body.rotation();
      p.mesh.position.set(t.x, t.y, t.z);
      p.mesh.quaternion.set(r.x, r.y, r.z, r.w);
    }

    if (!this.chassisBody || !this.controller) return null;

    const t = this.chassisBody.translation();
    const r = this.chassisBody.rotation();
    const lv = this.chassisBody.linvel();
    outPos.set(t.x, t.y, t.z);
    outQuat.set(r.x, r.y, r.z, r.w);
    outVel.set(lv.x, lv.y, lv.z);

    const forwardVec = new THREE.Vector3(0, 0, 1).applyQuaternion(outQuat);
    const forwardSpeedMps = outVel.dot(forwardVec);
    const speedMps = outVel.length();
    const vc = this.controller;

    const gearLabel =
      this.currentGear === -1 ? 'R' : this.currentGear === 0 ? 'N' : `${this.currentGear}`;

    return {
      speedMps,
      speedKmh: speedMps * 3.6,
      forwardSpeedMps,
      lateralSpeedMps: lateralSpeedOut,
      longitudinalG,
      lateralG,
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
        vc.wheelSuspensionLength(0) ?? this.cfg.suspensionRest,
        vc.wheelSuspensionLength(1) ?? this.cfg.suspensionRest,
        vc.wheelSuspensionLength(2) ?? this.cfg.suspensionRest,
        vc.wheelSuspensionLength(3) ?? this.cfg.suspensionRest,
      ],
      wheelSteer: [
        vc.wheelSteering(0) ?? 0,
        vc.wheelSteering(1) ?? 0,
        vc.wheelSteering(2) ?? 0,
        vc.wheelSteering(3) ?? 0,
      ],
      wheelRotation: [
        this.wheelSpinAngles[0],
        this.wheelSpinAngles[1],
        this.wheelSpinAngles[2],
        this.wheelSpinAngles[3],
      ],
      wheelInContact: [
        vc.wheelIsInContact(0),
        vc.wheelIsInContact(1),
        vc.wheelIsInContact(2),
        vc.wheelIsInContact(3),
      ],
    };
  }
}
