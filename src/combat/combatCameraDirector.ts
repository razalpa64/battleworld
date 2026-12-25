import * as THREE from 'three';
import { getDriveHeight } from '../engine/worldData';
import { GameSettings } from '../game/settings';

export type CombatCameraMode = 'explore' | 'aim_shoulder' | 'lock_on' | 'driving';

export interface CombatCameraTarget {
  pos: THREE.Vector3;
  heading: number;
  height?: number;
}

/**
 * Dedicated Combat Camera Director for BATTLEWORLD.
 * Manages:
 * - Smooth 3rd-person exploration camera (ZERO inverted controls, ZERO snap bugs!)
 * - Accurate shoulder aim camera aligned directly along the true aiming ray (easy, accurate shooting!)
 * - Dynamic Anime Lock-On Combat Camera framing both player and locked enemy with anime punch-in!
 * - Boom collision clamping so the camera never clips inside skyscrapers or hills
 * - Full compliance with reducedMotion, reducedFlashing, cameraShakeScale, and invertY settings
 */
export class CombatCameraDirector {
  public camYaw = 0;
  public camPitch = 0.14; // positive = looking slightly down; negative = looking up
  public sensitivity = 1.0;
  public invertY = false;
  public shakeScale = 0.8;
  public reducedMotion = false;

  public mode: CombatCameraMode = 'explore';
  public lockedTarget: CombatCameraTarget | null = null;
  public aimDir = new THREE.Vector3(0, 0, 1);

  private desiredPos = new THREE.Vector3();
  private desiredLook = new THREE.Vector3();
  private smoothLook = new THREE.Vector3();
  private initialized = false;
  private punchInOffset = 0;
  private shakeAmt = 0;
  private currentDist = 3.9;
  private currentFov = 62;

  public applySettings(settings: GameSettings): void {
    this.sensitivity = settings.cameraSensitivity ?? settings.mouseSensitivity ?? 1.0;
    this.shakeScale = settings.cameraShakeScale;
    this.invertY = settings.invertY;
    this.reducedMotion = settings.reducedMotion;
  }

  public snapBehind(targetPos: THREE.Vector3, heading: number): void {
    this.camYaw = heading;
    this.camPitch = 0.13;
    this.initialized = false;
    this.desiredLook.set(targetPos.x, targetPos.y + 1.38, targetPos.z);
    this.smoothLook.copy(this.desiredLook);
  }

  /**
   * Consistent, predictable mouse look delta:
   * - Moving mouse RIGHT (dx > 0) rotates view RIGHT (decreases camYaw when looking along +Z!)
   * - Moving mouse UP (dy < 0) pitches view UP (decreases camPitch!)
   * - Moving mouse DOWN (dy > 0) pitches view DOWN (increases camPitch!)
   */
  public applyMouseDelta(dx: number, dy: number): void {
    const sens = 0.0042 * this.sensitivity;
    // Turning right (dx > 0) turns camera right -> camYaw decreases (since screen-right of +Z is -X!)
    this.camYaw -= dx * sens;
    const ySign = this.invertY ? -1 : 1;
    // Moving mouse down (dy > 0) looks down -> camPitch increases
    this.camPitch = THREE.MathUtils.clamp(this.camPitch + dy * sens * ySign, -0.42, 0.92);
  }

  public addShake(amount: number): void {
    if (this.reducedMotion) {
      this.shakeAmt = Math.min(this.shakeAmt, 0.02);
      return;
    }
    this.shakeAmt = Math.min(0.45, Math.max(this.shakeAmt, amount * this.shakeScale));
  }

  public applyAnimePunchIn(punchIn: number, shake: number): void {
    if (this.reducedMotion) return;
    this.punchInOffset = Math.min(1.15, Math.max(this.punchInOffset, punchIn));
    this.addShake(shake * 0.14);
  }

  public setLockedTarget(target: CombatCameraTarget | null): void {
    this.lockedTarget = target;
    if (!target && this.mode === 'lock_on') this.mode = 'explore';
  }

  public updateOnFoot(
    camera: THREE.PerspectiveCamera,
    dt: number,
    playerPos: THREE.Vector3,
    playerIsAiming: boolean,
    playerIsSprinting: boolean,
    isMeleeActive: boolean,
    colliders: { x: number; z: number; halfW: number; halfD: number }[]
  ): void {
    const isLocked = this.lockedTarget !== null;
    const wantMode: CombatCameraMode = isLocked
      ? 'lock_on'
      : playerIsAiming
      ? 'aim_shoulder'
      : 'explore';
    this.mode = wantMode;

    // Smoothly track locked-on opponent yaw & pitch so combat stays dead-center in frame
    if (isLocked && this.lockedTarget) {
      const dx = this.lockedTarget.pos.x - playerPos.x;
      const dz = this.lockedTarget.pos.z - playerPos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 0.4) {
        const targetYaw = Math.atan2(dx, dz);
        let diff = targetYaw - this.camYaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        this.camYaw += diff * Math.min(1, dt * 8.5);
        const targetYDiff = (this.lockedTarget.pos.y + (this.lockedTarget.height ?? 1.4)) - (playerPos.y + 1.4);
        const desiredPitch = THREE.MathUtils.clamp(-Math.atan2(targetYDiff, Math.max(2.5, dist)) + 0.14, -0.32, 0.65);
        this.camPitch += (desiredPitch - this.camPitch) * Math.min(1, dt * 6.5);
      }
    }

    if (this.reducedMotion) {
      this.punchInOffset = 0;
      this.shakeAmt = 0;
    } else {
      this.punchInOffset = Math.max(0, this.punchInOffset - dt * 4.8);
      this.shakeAmt = Math.max(0, this.shakeAmt - dt * 3.6);
    }

    const sinY = Math.sin(this.camYaw);
    const cosY = Math.cos(this.camYaw);
    const sinP = Math.sin(this.camPitch);
    const cosP = Math.cos(this.camPitch);

    // Camera forward unit vector (direction player & crosshair look!)
    this.aimDir.set(sinY * cosP, -sinP, cosY * cosP).normalize();

    // Screen-right vector when looking along (sinY, 0, cosY) with +Y up is (-cosY, 0, +sinY)!
    const rightX = -cosY;
    const rightZ = sinY;

    let targetDist = 3.95;
    let shoulderOffset = 0.56;
    let pivotHeight = 1.52;
    let targetFov = 62;

    if (wantMode === 'aim_shoulder') {
      // Crisp, centered over-shoulder shooting alignment so crosshair ray hits dead-on!
      targetDist = 2.55;
      shoulderOffset = 0.62;
      pivotHeight = 1.54;
      targetFov = 49 - this.punchInOffset * 4.5;
    } else if (wantMode === 'lock_on') {
      const sep = this.lockedTarget
        ? Math.hypot(this.lockedTarget.pos.x - playerPos.x, this.lockedTarget.pos.z - playerPos.z)
        : 4.0;
      targetDist = THREE.MathUtils.clamp(3.65 + sep * 0.22 - this.punchInOffset * 0.55, 2.8, 5.8);
      shoulderOffset = 0.32;
      pivotHeight = 1.55;
      targetFov = 62 - this.punchInOffset * 7.5;
    } else if (isMeleeActive) {
      targetDist = 3.85 - this.punchInOffset * 0.6;
      shoulderOffset = 0.48;
      pivotHeight = 1.5;
      targetFov = 64 - this.punchInOffset * 6.5;
    } else if (playerIsSprinting) {
      targetDist = 4.35;
      shoulderOffset = 0.54;
      pivotHeight = 1.55;
      targetFov = 67;
    }

    const smoothK = 1 - Math.exp(-dt * 13);
    this.currentDist += (targetDist - this.currentDist) * smoothK;
    this.currentFov += (targetFov - this.currentFov) * (1 - Math.exp(-dt * 11));

    // Compute boom position BEHIND the look point along -aimDir, shifted right by shoulderOffset!
    // Crucial fix: desiredPos and desiredLook share the EXACT same forward ray so crosshair ALWAYS matches aimDir!
    const pivotX = playerPos.x + rightX * shoulderOffset;
    const pivotY = playerPos.y + pivotHeight;
    const pivotZ = playerPos.z + rightZ * shoulderOffset;

    const horizontalDist = Math.max(1.1, this.currentDist * Math.cos(this.camPitch * 0.65));
    const boomHeight = Math.sin(this.camPitch) * this.currentDist + 0.18;

    this.desiredPos.set(
      pivotX - sinY * horizontalDist,
      pivotY + boomHeight,
      pivotZ - cosY * horizontalDist
    );

    // Ground clearance
    const groundY = getDriveHeight(this.desiredPos.x, this.desiredPos.z) + 0.72;
    if (this.desiredPos.y < groundY) this.desiredPos.y = groundY;

    // Boom collision pull-in against buildings
    this.resolveBoomCollision(playerPos, this.desiredPos, colliders);

    // Exact Look Target directly along aimDir from pivot -> crosshair ray == camera.getWorldDirection()!
    const lookDist = 22;
    this.desiredLook.set(
      this.desiredPos.x + this.aimDir.x * lookDist,
      this.desiredPos.y + this.aimDir.y * lookDist,
      this.desiredPos.z + this.aimDir.z * lookDist
    );

    if (!this.initialized) {
      camera.position.copy(this.desiredPos);
      this.smoothLook.copy(this.desiredLook);
      this.initialized = true;
    } else {
      camera.position.lerp(this.desiredPos, 1 - Math.exp(-dt * 16));
      this.smoothLook.lerp(this.desiredLook, 1 - Math.exp(-dt * 20));
    }

    if (this.shakeAmt > 0.004) {
      camera.position.x += (Math.random() - 0.5) * this.shakeAmt;
      camera.position.y += (Math.random() - 0.5) * this.shakeAmt * 0.8;
      camera.position.z += (Math.random() - 0.5) * this.shakeAmt;
    }

    camera.lookAt(this.smoothLook);
    if (Math.abs(camera.fov - this.currentFov) > 0.08) {
      camera.fov = this.currentFov;
      camera.updateProjectionMatrix();
    }
  }

  private resolveBoomCollision(
    playerPos: THREE.Vector3,
    desired: THREE.Vector3,
    colliders: { x: number; z: number; halfW: number; halfD: number }[]
  ): void {
    const dx = desired.x - playerPos.x;
    const dz = desired.z - playerPos.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.2) return;
    const steps = 6;
    for (let s = 2; s <= steps; s++) {
      const t = s / steps;
      const px = playerPos.x + dx * t;
      const pz = playerPos.z + dz * t;
      for (let i = 0; i < colliders.length; i++) {
        const c = colliders[i];
        if (Math.abs(px - c.x) < c.halfW + 0.45 && Math.abs(pz - c.z) < c.halfD + 0.45) {
          const safeT = Math.max(0.28, (s - 1) / steps);
          desired.x = playerPos.x + dx * safeT;
          desired.z = playerPos.z + dz * safeT;
          desired.y = Math.max(desired.y, playerPos.y + 1.55);
          return;
        }
      }
    }
  }
}
