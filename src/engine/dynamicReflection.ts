import * as THREE from 'three';

export type GraphicsQualityLevel = 'off' | 'low' | 'medium' | 'high' | 'ultra';

export interface DynamicReflectionConfig {
  cubeSize?: number;
  updateIntervalMs?: number;
  wetRoadReflectionBoost?: number;
}

/**
 * Real-Time Dynamic Reflection Probe (CubeCamera + PMREM).
 * Captures live surrounding city towers, sunset/night sky, palm trees, cliffs, and streetlights
 * around the active focus point (player car / player character / showroom car) and updates
 * scene.environment dynamically for physically based clearcoat flake vehicles, glass skyscrapers,
 * and wet asphalt Fresnel reflections.
 */
export class DynamicReflectionSystem {
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private cubeTarget: THREE.WebGLCubeRenderTarget | null = null;
  private cubeCamera: THREE.CubeCamera | null = null;
  private pmrem: THREE.PMREMGenerator | null = null;
  private currentEnvRT: THREE.WebGLRenderTarget | null = null;
  private fallbackEnv: THREE.Texture | null = null;

  private lastCaptureTime = -10000;
  private lastCapturePos = new THREE.Vector3(9999, 9999, 9999);
  private pendingCapturePos = new THREE.Vector3(0, 0, 0);
  private enabled = true;
  private cubeSize: number;
  private updateIntervalMs: number;
  private dynamicStrength = 0.72;
  private nightFactor = 0;
  private wetness = 0;
  private sunAngleBucket = -1;
  private captureCount = 0;
  private nextCubeFace = -1; // -1 = idle, 0..5 = staggered face-by-face capture (ZERO 6-face FPS spike!)
  private frameCounter = 0;
  private minFramesPerFace = 2;
  private lastCompletedCycleTime = -10000;

  // Objects temporarily hidden during self-reflection capture to prevent feedback loops
  private hiddenDuringCapture: THREE.Object3D[] = [];

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    config?: DynamicReflectionConfig
  ) {
    this.renderer = renderer;
    this.scene = scene;
    this.cubeSize = config?.cubeSize ?? 128;
    this.updateIntervalMs = config?.updateIntervalMs ?? 420;
    this.fallbackEnv = scene.environment;
  }

  private ensureResources(): boolean {
    if (this.cubeTarget && this.cubeCamera && this.pmrem) return true;
    try {
      this.cubeTarget = new THREE.WebGLCubeRenderTarget(this.cubeSize, {
        type: THREE.HalfFloatType,
        generateMipmaps: true,
        minFilter: THREE.LinearMipmapLinearFilter,
      });
      this.cubeCamera = new THREE.CubeCamera(0.6, 650, this.cubeTarget);
      this.cubeCamera.position.set(0, 6, 0);
      this.pmrem = new THREE.PMREMGenerator(this.renderer);
      this.pmrem.compileCubemapShader();
      return true;
    } catch {
      this.enabled = false;
      return false;
    }
  }

  private releaseGpuResources(): void {
    if (this.currentEnvRT) {
      this.currentEnvRT.dispose();
      this.currentEnvRT = null;
    }
    if (this.cubeTarget) {
      this.cubeTarget.dispose();
      this.cubeTarget = null;
    }
    if (this.pmrem) {
      this.pmrem.dispose();
      this.pmrem = null;
    }
    this.cubeCamera = null;
    this.nextCubeFace = -1;
    if (this.fallbackEnv && this.scene.environment !== this.fallbackEnv) {
      this.scene.environment = this.fallbackEnv;
    }
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.releaseGpuResources();
      this.dynamicStrength = 0.35;
    }
  }

  public setQuality(quality: GraphicsQualityLevel): void {
    if (quality === 'off' || quality === 'low') {
      this.enabled = false;
      this.releaseGpuResources();
      this.dynamicStrength = 0.35;
    } else if (quality === 'medium') {
      this.enabled = true;
      this.updateIntervalMs = 2800;
      this.minFramesPerFace = 6;
      this.dynamicStrength = 0.65;
    } else if (quality === 'high') {
      this.enabled = true;
      this.updateIntervalMs = 1800;
      this.minFramesPerFace = 4;
      this.dynamicStrength = 0.82;
    } else {
      this.enabled = true;
      this.updateIntervalMs = 1100;
      this.minFramesPerFace = 2;
      this.dynamicStrength = 0.95;
    }
  }

  public setHiddenDuringCapture(objects: THREE.Object3D[]): void {
    this.hiddenDuringCapture = objects;
  }

  public setLightingState(nightFactor: number, wetness: number): void {
    this.nightFactor = nightFactor;
    this.wetness = wetness;
    if (this.scene.environmentIntensity !== undefined) {
      const base = 0.85 + (1 - nightFactor * 0.55) * 0.35;
      const wetBoost = wetness * 0.25;
      this.scene.environmentIntensity = base + wetBoost;
    }
  }

  public getDynamicStrength(): number {
    return this.dynamicStrength + this.wetness * 0.18;
  }

  public getCaptureCount(): number {
    return this.captureCount;
  }

  public getEnvironmentTexture(): THREE.Texture | null {
    return this.currentEnvRT ? this.currentEnvRT.texture : this.scene.environment;
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  /**
   * Called every frame; captures a fresh dynamic cubemap + PMREM when moving significantly,
   * rotating, or when time-of-day / weather changed, throttled smoothly to preserve 60 FPS.
   */
  /**
   * DevOps 60 FPS Staggered Face-by-Face Dynamic Reflection Update:
   * Captures ONE cubemap face per scheduled frame (0..5 round-robin) instead of
   * a 6-face synchronous burst spike, then bakes PMREM once all 6 faces are ready.
   * Keeps crystal-clear real-time city & sky reflections with zero frame hitches!
   */
  public update(
    nowMs: number,
    focusPos: THREE.Vector3,
    hiddenExtra: THREE.Object3D[] = [],
    force = false
  ): boolean {
    if (!this.enabled) return false;
    this.frameCounter++;

    const elapsedSinceDone = nowMs - this.lastCompletedCycleTime;
    const distSq = focusPos.distanceToSquared(this.lastCapturePos);
    const bucket = Math.round(this.nightFactor * 6);
    const lightChanged = bucket !== this.sunAngleBucket;

    // Start a new staggered 6-face capture cycle when needed
    if (this.nextCubeFace < 0) {
      const shouldStart =
        force ||
        this.captureCount === 0 ||
        (elapsedSinceDone >= this.updateIntervalMs && (distSq > 12.25 || lightChanged || elapsedSinceDone >= 3200));
      if (!shouldStart) return false;
      this.nextCubeFace = 0;
      this.pendingCapturePos.set(focusPos.x, Math.max(focusPos.y + 1.45, 4.6), focusPos.z);
    }

    if (!force && this.captureCount > 0 && this.frameCounter % Math.max(1, this.minFramesPerFace) !== 0) {
      return false;
    }

    return this.captureSingleFaceStep(nowMs, hiddenExtra);
  }

  private captureSingleFaceStep(
    nowMs: number,
    hiddenExtra: THREE.Object3D[]
  ): boolean {
    if (!this.ensureResources() || !this.cubeCamera || !this.cubeTarget || !this.pmrem) return false;
    const faceIdx = this.nextCubeFace;
    if (faceIdx < 0 || faceIdx > 5) return false;

    this.cubeCamera.position.copy(this.pendingCapturePos);
    const prevVis: boolean[] = [];
    for (let i = 0; i < this.hiddenDuringCapture.length; i++) {
      const obj = this.hiddenDuringCapture[i];
      if (obj) {
        prevVis[i] = obj.visible;
        obj.visible = false;
      }
    }
    const extraVis: boolean[] = [];
    for (let i = 0; i < hiddenExtra.length; i++) {
      const obj = hiddenExtra[i];
      if (obj) {
        extraVis[i] = obj.visible;
        obj.visible = false;
      }
    }

    const prevTarget = this.renderer.getRenderTarget();
    const prevToneMapping = this.renderer.toneMapping;
    const prevShadowAuto = this.renderer.shadowMap.autoUpdate;
    this.renderer.shadowMap.autoUpdate = false;

    let completedFullCycle = false;
    try {
      this.cubeCamera.updateMatrixWorld(true);
      const faceCam = this.cubeCamera.children[faceIdx] as THREE.PerspectiveCamera | undefined;
      if (faceCam) {
        faceCam.updateMatrixWorld(true);
        this.renderer.setRenderTarget(this.cubeTarget, faceIdx);
        this.renderer.render(this.scene, faceCam);
        this.renderer.setRenderTarget(prevTarget);
      } else {
        this.cubeCamera.update(this.renderer, this.scene);
      }
      if (faceIdx === 5) {
        this.cubeTarget.texture.needsPMREMUpdate = true;
        const nextEnv = this.pmrem.fromCubemap(this.cubeTarget.texture);
        if (this.currentEnvRT) {
          this.currentEnvRT.dispose();
        }
        this.currentEnvRT = nextEnv;
        this.scene.environment = this.currentEnvRT.texture;
        this.lastCaptureTime = nowMs;
        this.lastCompletedCycleTime = nowMs;
        this.lastCapturePos.copy(this.pendingCapturePos);
        this.sunAngleBucket = Math.round(this.nightFactor * 6);
        this.captureCount++;
        this.nextCubeFace = -1;
        completedFullCycle = true;
      } else {
        this.nextCubeFace = faceIdx + 1;
      }
    } finally {
      this.renderer.shadowMap.autoUpdate = prevShadowAuto;
      this.renderer.toneMapping = prevToneMapping;
      this.renderer.setRenderTarget(prevTarget);
      for (let i = 0; i < this.hiddenDuringCapture.length; i++) {
        if (this.hiddenDuringCapture[i]) this.hiddenDuringCapture[i].visible = prevVis[i];
      }
      for (let i = 0; i < hiddenExtra.length; i++) {
        if (hiddenExtra[i]) hiddenExtra[i].visible = extraVis[i];
      }
    }
    return completedFullCycle;
  }

  public dispose(): void {
    this.releaseGpuResources();
  }
}
