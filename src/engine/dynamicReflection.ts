import * as THREE from 'three';

export type GraphicsQualityLevel = 'low' | 'medium' | 'high' | 'ultra';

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
  private cubeTarget: THREE.WebGLCubeRenderTarget;
  private cubeCamera: THREE.CubeCamera;
  private pmrem: THREE.PMREMGenerator;
  private currentEnvRT: THREE.WebGLRenderTarget | null = null;
  private fallbackEnv: THREE.Texture | null = null;

  private lastCaptureTime = -10000;
  private lastCapturePos = new THREE.Vector3(9999, 9999, 9999);
  private enabled = true;
  private cubeSize: number;
  private updateIntervalMs: number;
  private dynamicStrength = 0.72;
  private nightFactor = 0;
  private wetness = 0;
  private sunAngleBucket = -1;
  private captureCount = 0;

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

    this.cubeTarget = new THREE.WebGLCubeRenderTarget(this.cubeSize, {
      type: THREE.HalfFloatType,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
    });

    this.cubeCamera = new THREE.CubeCamera(0.6, 650, this.cubeTarget);
    this.cubeCamera.position.set(0, 6, 0);
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.pmrem.compileCubemapShader();
  }

  public setQuality(quality: GraphicsQualityLevel): void {
    if (quality === 'low') {
      this.enabled = false;
      this.dynamicStrength = 0.35;
      if (this.fallbackEnv && this.scene.environment !== this.fallbackEnv) {
        this.scene.environment = this.fallbackEnv;
      }
    } else if (quality === 'medium') {
      this.enabled = true;
      this.updateIntervalMs = 700;
      this.dynamicStrength = 0.65;
    } else if (quality === 'high') {
      this.enabled = true;
      this.updateIntervalMs = 420;
      this.dynamicStrength = 0.82;
    } else {
      this.enabled = true;
      this.updateIntervalMs = 240;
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
  public update(
    nowMs: number,
    focusPos: THREE.Vector3,
    hiddenExtra: THREE.Object3D[] = [],
    force = false
  ): boolean {
    if (!this.enabled) return false;

    const elapsed = nowMs - this.lastCaptureTime;
    const distSq = focusPos.distanceToSquared(this.lastCapturePos);
    const bucket = Math.round(this.nightFactor * 6);
    const lightChanged = bucket !== this.sunAngleBucket;

    const shouldCapture =
      force ||
      this.captureCount === 0 ||
      (elapsed >= this.updateIntervalMs && (distSq > 9.0 || lightChanged || elapsed >= 2400));

    if (!shouldCapture) return false;

    this.captureNow(nowMs, focusPos, hiddenExtra);
    return true;
  }

  private captureNow(
    nowMs: number,
    focusPos: THREE.Vector3,
    hiddenExtra: THREE.Object3D[]
  ): void {
    this.lastCaptureTime = nowMs;
    this.lastCapturePos.copy(focusPos);
    this.sunAngleBucket = Math.round(this.nightFactor * 6);
    this.captureCount++;

    // Position reflection probe slightly elevated at the active vehicle/camera focus
    this.cubeCamera.position.set(focusPos.x, Math.max(focusPos.y + 1.35, 4.5), focusPos.z);

    const hiddenAll: THREE.Object3D[] = [...this.hiddenDuringCapture, ...hiddenExtra];
    const prevVis: boolean[] = [];
    for (let i = 0; i < hiddenAll.length; i++) {
      const obj = hiddenAll[i];
      if (obj) {
        prevVis[i] = obj.visible;
        obj.visible = false;
      } else {
        prevVis[i] = false;
      }
    }

    const prevTarget = this.renderer.getRenderTarget();
    const prevToneMapping = this.renderer.toneMapping;
    const prevShadowAuto = this.renderer.shadowMap.autoUpdate;
    this.renderer.shadowMap.autoUpdate = false;

    try {
      this.cubeCamera.update(this.renderer, this.scene);
      const nextEnv = this.pmrem.fromCubemap(this.cubeTarget.texture);
      if (this.currentEnvRT) {
        this.currentEnvRT.dispose();
      }
      this.currentEnvRT = nextEnv;
      this.scene.environment = this.currentEnvRT.texture;
    } finally {
      this.renderer.shadowMap.autoUpdate = prevShadowAuto;
      this.renderer.toneMapping = prevToneMapping;
      this.renderer.setRenderTarget(prevTarget);
      for (let i = 0; i < hiddenAll.length; i++) {
        if (hiddenAll[i]) hiddenAll[i].visible = prevVis[i];
      }
    }
  }

  public dispose(): void {
    if (this.currentEnvRT) {
      this.currentEnvRT.dispose();
      this.currentEnvRT = null;
    }
    this.cubeTarget.dispose();
    this.pmrem.dispose();
  }
}
