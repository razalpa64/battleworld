import * as THREE from 'three';
import { BuildingCollider, getDriveHeight, WORLD_HALF } from './worldData';

export type CameraMode = 'Chase' | 'Hood' | 'Cockpit' | 'Cinematic';
export const CAMERA_MODES: CameraMode[] = ['Chase', 'Hood', 'Cockpit', 'Cinematic'];

const CAM_COLLISION_CELL = 48;

function cellKey(cx: number, cz: number): number {
  return ((cx + 512) << 12) | (cz + 512);
}

/**
 * Polished Automotive Camera Rig with Building/Terrain Collision Sweep.
 * - Chase: Spring-damped follow, speed-sensitive FOV & pullback, ray-swept building avoidance
 * - Hood: Mounted flush on the real vehicle hood height (never clipping or floating above roof)
 * - Cockpit: Properly seated inside cabin with interior dashboard, A-pillars & animated steering wheel
 * - Cinematic: Smooth low-angle showcase orbit that reliably returns to driving camera
 */
export class CameraRig {
  public modeIndex = 0;
  public camYaw = 0;
  public camPitch = 0.16;
  public sensitivity = 1.0;
  public shakeScale = 0.85;
  private shakeAmount = 0;
  private manualOrbitTimer = 0;
  private camLookPos = new THREE.Vector3();
  private initialized = false;
  private justSnapped = false;
  private colliderGrid = new Map<number, BuildingCollider[]>();

  // Pre-allocated scratch vectors (zero per-frame allocations)
  private desiredPos = new THREE.Vector3();
  private desiredLook = new THREE.Vector3();
  private eyeLocal = new THREE.Vector3();
  private lookLocal = new THREE.Vector3();
  private probePos = new THREE.Vector3();
  private menuLook = new THREE.Vector3();

  get mode(): CameraMode {
    return CAMERA_MODES[this.modeIndex];
  }

  cycle(): CameraMode {
    this.modeIndex = (this.modeIndex + 1) % CAMERA_MODES.length;
    return this.mode;
  }

  setMode(mode: CameraMode): void {
    const idx = CAMERA_MODES.indexOf(mode);
    if (idx >= 0) this.modeIndex = idx;
  }

  addShake(amount: number): void {
    this.shakeAmount = Math.min(1.2, Math.max(this.shakeAmount, amount * this.shakeScale));
  }

  registerColliders(colliders: BuildingCollider[]): void {
    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i];
      const padX = c.halfW + 2;
      const padZ = c.halfD + 2;
      const cx0 = Math.floor((c.x - padX) / CAM_COLLISION_CELL);
      const cx1 = Math.floor((c.x + padX) / CAM_COLLISION_CELL);
      const cz0 = Math.floor((c.z - padZ) / CAM_COLLISION_CELL);
      const cz1 = Math.floor((c.z + padZ) / CAM_COLLISION_CELL);
      for (let cx = cx0; cx <= cx1; cx++) {
        for (let cz = cz0; cz <= cz1; cz++) {
          const k = cellKey(cx, cz);
          let list = this.colliderGrid.get(k);
          if (!list) {
            list = [];
            this.colliderGrid.set(k, list);
          }
          list.push(c);
        }
      }
    }
  }

  public invertY = false;

  rotateDelta(dx: number, dy: number): void {
    const sens = 0.0048 * this.sensitivity;
    this.camYaw -= dx * sens;
    const ySign = this.invertY ? -1 : 1;
    this.camPitch = THREE.MathUtils.clamp(this.camPitch + dy * sens * 0.75 * ySign, -0.32, 0.86);
    this.manualOrbitTimer = 2.4;
  }

  /** GTA-style third-person over-the-shoulder camera when exploring on foot or aiming weapons! */
  updateOnFoot(
    camera: THREE.PerspectiveCamera,
    dt: number,
    playerPos: THREE.Vector3,
    facingHeading: number,
    isAiming: boolean,
    isSprinting: boolean
  ): void {
    if (!this.initialized) {
      this.camYaw = facingHeading;
      this.camPitch = 0.18;
      this.initialized = true;
      this.justSnapped = true;
    }
    if (this.justSnapped) {
      this.justSnapped = false;
    }
    if (this.manualOrbitTimer > 0) {
      this.manualOrbitTimer = Math.max(0, this.manualOrbitTimer - dt);
    } else if (isSprinting || isAiming) {
      let diff = facingHeading - this.camYaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.camYaw += diff * Math.min(1, dt * (isAiming ? 10 : 4.5));
    }

    const yaw = this.camYaw;
    const pitch = this.camPitch;
    const dist = isAiming ? 2.35 : isSprinting ? 3.55 : 3.25;
    const shoulderRight = isAiming ? 0.68 : 0.52;
    const pivotY = playerPos.y + 1.56;
    const cosP = Math.cos(pitch * 0.75);
    const sinY = Math.sin(yaw);
    const cosY = Math.cos(yaw);

    // Over-the-right-shoulder offset
    const desiredX = playerPos.x - sinY * cosP * dist + cosY * shoulderRight;
    const desiredZ = playerPos.z - cosY * cosP * dist - sinY * shoulderRight;
    const desiredY = pivotY + Math.sin(pitch) * dist + 0.25;

    this.desiredPos.set(desiredX, desiredY, desiredZ);
    const minY = getDriveHeight(desiredX, desiredZ) + 0.72;
    if (this.desiredPos.y < minY) this.desiredPos.y = minY;

    this.probePos.set(playerPos.x, pivotY, playerPos.z);
    this.resolveBoomCollision(this.probePos, this.desiredPos);

    const posSmooth = 1 - Math.exp(-dt * 15);
    camera.position.lerp(this.desiredPos, posSmooth);

    if (this.shakeAmount > 0.005) {
      camera.position.x += (Math.random() - 0.5) * this.shakeAmount * 0.5;
      camera.position.y += (Math.random() - 0.5) * this.shakeAmount * 0.35;
      this.shakeAmount = Math.max(0, this.shakeAmount - dt * 4.2);
    }

    // Aim point projects directly through center crosshair
    const aimDist = 16;
    const aimY = pivotY - Math.sin(pitch * 0.72) * (isAiming ? 2.2 : 1.2) + 0.08;
    this.desiredLook.set(
      playerPos.x + sinY * aimDist + cosY * (shoulderRight * 0.65),
      aimY,
      playerPos.z + cosY * aimDist - sinY * (shoulderRight * 0.65)
    );
    this.camLookPos.lerp(this.desiredLook, 1 - Math.exp(-dt * 22));
    camera.lookAt(this.camLookPos);

    const targetFov = isAiming ? 48 : isSprinting ? 68 : 62;
    const nextFov = camera.fov + (targetFov - camera.fov) * Math.min(1, dt * 9);
    if (Math.abs(nextFov - camera.fov) > 0.05) {
      camera.fov = nextFov;
      camera.updateProjectionMatrix();
    }
  }

  isPointInsideBuilding(x: number, y: number, z: number): boolean {
    const cx = Math.floor(x / CAM_COLLISION_CELL);
    const cz = Math.floor(z / CAM_COLLISION_CELL);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const list = this.colliderGrid.get(cellKey(cx + dx, cz + dz));
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const b = list[i];
          if (y > b.height + 0.6) continue;
          if (Math.abs(x - b.x) < b.halfW + 0.55 && Math.abs(z - b.z) < b.halfD + 0.55) {
            return true;
          }
        }
      }
    }
    return false;
  }

  snapBehind(pos: THREE.Vector3, heading: number, measuredH = 1.4): void {
    this.camYaw = heading;
    this.camPitch = 0.16;
    const dist = 6.9;
    const height = 1.45 + measuredH * 0.45;
    this.desiredPos.set(
      pos.x - Math.sin(heading) * dist,
      pos.y + height + 0.55,
      pos.z - Math.cos(heading) * dist
    );
    this.desiredPos.y = Math.max(this.desiredPos.y, getDriveHeight(this.desiredPos.x, this.desiredPos.z) + 0.85);
    this.resolveBoomCollision(pos, this.desiredPos);
    this.camLookPos.set(pos.x, pos.y + Math.max(0.9, measuredH * 0.72), pos.z);
    this.initialized = true;
    this.justSnapped = true;
  }

  /** Sweeps along the camera boom to prevent clipping inside buildings or terrain */
  private resolveBoomCollision(targetPos: THREE.Vector3, desiredCam: THREE.Vector3): void {
    const steps = 7;
    let safeT = 1.0;
    for (let s = 2; s <= steps; s++) {
      const t = s / steps;
      this.probePos.lerpVectors(targetPos, desiredCam, t);
      const groundY = getDriveHeight(this.probePos.x, this.probePos.z) + 0.55;
      if (this.probePos.y < groundY) {
        safeT = Math.max(0.32, (s - 1) / steps);
        desiredCam.y = Math.max(desiredCam.y, groundY);
        break;
      }
      if (this.isPointInsideBuilding(this.probePos.x, this.probePos.y, this.probePos.z)) {
        safeT = Math.max(0.28, (s - 1) / steps);
        break;
      }
    }
    if (safeT < 1.0) {
      desiredCam.lerpVectors(targetPos, desiredCam, safeT);
      desiredCam.y = Math.max(desiredCam.y, targetPos.y + 0.75);
    }
  }

  /** Smooth cinematic city backdrop orbit for the premium main menu */
  updateMenuCinematic(camera: THREE.PerspectiveCamera, time: number): void {
    const angle = time * 0.11;
    const radius = 42 + Math.sin(time * 0.17) * 8;
    const cx = 20 + Math.cos(angle) * radius;
    const cz = -60 + Math.sin(angle) * radius;
    const cy = 12.5 + Math.sin(time * 0.23) * 2.6;
    camera.position.set(cx, cy, cz);
    this.menuLook.set(42, 5.2, -45);
    camera.lookAt(this.menuLook);
    if (Math.abs(camera.fov - 54) > 0.1) {
      camera.fov = 54;
      camera.updateProjectionMatrix();
    }
    this.initialized = false;
  }

  updateDriving(
    camera: THREE.PerspectiveCamera,
    dt: number,
    time: number,
    targetPos: THREE.Vector3,
    heading: number,
    inCar: boolean,
    measuredH: number,
    speedMps: number,
    longG: number,
    isBoosting: boolean,
    isParkedShowcase = false
  ): void {
    if (!this.initialized) {
      this.snapBehind(targetPos, heading, measuredH);
    }
    if (this.justSnapped) {
      camera.position.copy(this.desiredPos);
      camera.lookAt(this.camLookPos);
      this.justSnapped = false;
    }

    const mode = inCar ? this.mode : 'Chase';

    // Hood Camera — mounted cleanly atop the sculpted front bonnet with wide unobstructed road view
    if (mode === 'Hood' && inCar) {
      const hoodY = Math.max(0.88, measuredH * 0.84);
      const hoodZ = Math.min(1.65, measuredH * 0.85 + 0.45);
      this.eyeLocal.set(0, hoodY, hoodZ);
      this.lookLocal.set(0, hoodY - 0.08, 30);
      const sinH = Math.sin(heading);
      const cosH = Math.cos(heading);
      camera.position.set(
        targetPos.x + this.eyeLocal.x * cosH + this.eyeLocal.z * sinH,
        targetPos.y + this.eyeLocal.y,
        targetPos.z - this.eyeLocal.x * sinH + this.eyeLocal.z * cosH
      );
      this.desiredLook.set(
        targetPos.x + this.lookLocal.x * cosH + this.lookLocal.z * sinH,
        targetPos.y + this.lookLocal.y,
        targetPos.z - this.lookLocal.x * sinH + this.lookLocal.z * cosH
      );
      camera.lookAt(this.desiredLook);
      const targetFov = 72 + Math.min(14, Math.abs(speedMps) * 0.2) + (isBoosting ? 4.0 : 0);
      camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 8);
      camera.updateProjectionMatrix();
      return;
    }

    // Cockpit Camera — seated naturally behind the steering wheel with panoramic clear windshield view (NO black dash wall!)
    if (mode === 'Cockpit' && inCar) {
      const eyeY = Math.max(0.98, measuredH * 0.80);
      const sinH = Math.sin(heading);
      const cosH = Math.cos(heading);
      const localX = 0.28;
      const localZ = -0.22;
      camera.position.set(
        targetPos.x + localX * cosH + localZ * sinH,
        targetPos.y + eyeY,
        targetPos.z - localX * sinH + localZ * cosH
      );
      this.desiredLook.set(
        targetPos.x + 22 * sinH,
        targetPos.y + eyeY - 0.06,
        targetPos.z + 22 * cosH
      );
      camera.lookAt(this.desiredLook);
      const targetFov = 74 + Math.min(10, Math.abs(speedMps) * 0.14);
      camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 8);
      camera.updateProjectionMatrix();
      return;
    }

    const isPortraitAspect = camera.aspect < 0.85;
    if (this.manualOrbitTimer > 0) {
      this.manualOrbitTimer = Math.max(0, this.manualOrbitTimer - dt);
    }

    // Cinematic / Garage Showcase Orbit
    if ((mode === 'Cinematic' && inCar) || isParkedShowcase) {
      this.camYaw += dt * 0.36;
    } else if (inCar && this.manualOrbitTimer <= 0) {
      let diff = heading - this.camYaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      const followRate = 4.6 + Math.min(3.2, Math.abs(speedMps) * 0.06);
      this.camYaw += diff * Math.min(1, dt * followRate);
    }

    const isCine = mode === 'Cinematic' && inCar;
    const speedPull = inCar && !isCine ? Math.min(1.45, Math.abs(speedMps) * 0.024) + (isBoosting ? 0.7 : 0) : 0;
    const gOffset = inCar && !isCine ? THREE.MathUtils.clamp(longG * 0.42, -0.55, 0.9) : 0;
    const dist = !inCar ? 4.9 : isCine ? 7.8 : (isPortraitAspect ? 7.4 : 6.6) + speedPull + gOffset;
    const height = !inCar ? 2.15 : isCine ? 2.05 : (isPortraitAspect ? 1.95 : 1.65) + measuredH * 0.44 + Math.sin(this.camPitch) * 2.1;

    this.desiredPos.set(
      targetPos.x - Math.sin(this.camYaw) * Math.cos(this.camPitch * 0.45) * dist,
      targetPos.y + height,
      targetPos.z - Math.cos(this.camYaw) * Math.cos(this.camPitch * 0.45) * dist
    );
    const minY = getDriveHeight(this.desiredPos.x, this.desiredPos.z) + 0.9;
    if (this.desiredPos.y < minY) this.desiredPos.y = minY;
    this.resolveBoomCollision(targetPos, this.desiredPos);

    const posSmooth = 1 - Math.exp(-dt * (inCar ? 10.5 : 13.0));
    camera.position.lerp(this.desiredPos, posSmooth);

    // Restrained, optional impact shake
    if (this.shakeAmount > 0.005) {
      camera.position.x += (Math.random() - 0.5) * this.shakeAmount * 0.45;
      camera.position.y += (Math.random() - 0.5) * this.shakeAmount * 0.35;
      this.shakeAmount = Math.max(0, this.shakeAmount - dt * 3.4);
    }

    // Subtle speed look-ahead so road ahead stays super readable at high speed
    const lookAhead = inCar && !isCine ? Math.min(3.2, Math.abs(speedMps) * 0.045) : 0;
    this.desiredLook.set(
      targetPos.x + Math.sin(this.camYaw) * lookAhead,
      targetPos.y + (inCar ? Math.max(0.95, measuredH * 0.68) : 1.35),
      targetPos.z + Math.cos(this.camYaw) * lookAhead
    );
    this.camLookPos.lerp(this.desiredLook, 1 - Math.exp(-dt * 15));
    camera.lookAt(this.camLookPos);

    const baseFov = isCine ? (isPortraitAspect ? 62 : 52) : (isPortraitAspect ? 72 : 60) + Math.min(18, Math.abs(speedMps) * 0.22) + (isBoosting ? 5.5 : 0);
    const nextFov = camera.fov + (baseFov - camera.fov) * (1 - Math.exp(-dt * 6.5));
    if (Math.abs(nextFov - camera.fov) > 0.05) {
      camera.fov = nextFov;
      camera.updateProjectionMatrix();
    }
    void time;
    void WORLD_HALF;
  }
}
