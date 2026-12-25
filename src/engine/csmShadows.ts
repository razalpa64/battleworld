import * as THREE from 'three';
import { CSM } from 'three/examples/jsm/csm/CSM.js';
import * as CSMShaderModule from 'three/examples/jsm/csm/CSMShader.js';
import type { GraphicsQualityLevel } from './dynamicReflection';

const CSMShaderRuntime = CSMShaderModule as unknown as {
  CSMShader: { lights_fragment_begin: string; lights_pars_begin: string };
};

export interface CSMConfig {
  cascades?: number;
  maxFar?: number;
  shadowMapSize?: number;
  lightMargin?: number;
  shadowBias?: number;
  lazy?: boolean;
}

export type CSMQualityLevel = 'off' | 'low' | 'medium' | 'high' | 'ultra';

/**
 * Real 3-Cascade Texel-Snapped Cascaded Shadow Maps (CSM) System.
 * Wraps Three.js CSM with:
 * - Near/Mid/Far cascades covering crisp vehicle/character detail out to distant mountain ridges
 * - Cross-cascade smooth fading (`fade = true`) to eliminate visible shadow seams
 * - Non-destructive `registerMaterial()` that chains custom `onBeforeCompile` shaders (POM, Clearcoat Flake,
 *   Leaf Translucency, Terrain AO, Glass/City Facades) so EVERY enhanced shader gets full CSM shadows!
 * - Automatic fallback to single directional shadow on `low` preset for mobile/iGPU performance.
 */
export class CSMShadowSystem {
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private primarySun: THREE.DirectionalLight;
  private csm: CSM | null = null;

  private registeredMaterials = new Set<THREE.Material>();
  private originalSunCastShadow: boolean;
  private originalSunIntensity: number;
  private quality: GraphicsQualityLevel = 'high';
  private sunDir = new THREE.Vector3(0.45, 0.72, 0.35).normalize();
  private sunColor = new THREE.Color(0xfff5e0);
  private sunIntensity = 2.2;
  private enabled = true;
  private cascadesCount = 3;
  private shadowMapSize = 2048;
  private maxFar = 320;

  // Save original ShaderChunk strings so clean teardown is always possible
  private origLightsFragBegin: string;
  private origLightsParsBegin: string;
  private shadowBias = -0.00018;
  private lightMargin = 140;

  constructor(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    primarySun: THREE.DirectionalLight,
    config?: CSMConfig
  ) {
    this.scene = scene;
    this.camera = camera;
    this.primarySun = primarySun;
    this.originalSunCastShadow = primarySun.castShadow;
    this.originalSunIntensity = primarySun.intensity;

    this.origLightsFragBegin = THREE.ShaderChunk.lights_fragment_begin;
    this.origLightsParsBegin = THREE.ShaderChunk.lights_pars_begin;

    this.cascadesCount = config?.cascades ?? 3;
    this.maxFar = config?.maxFar ?? 320;
    this.shadowMapSize = config?.shadowMapSize ?? 2048;
    this.shadowBias = config?.shadowBias ?? -0.00018;
    this.lightMargin = config?.lightMargin ?? 140;

    this.sunColor.copy(primarySun.color);
    this.sunIntensity = primarySun.intensity;

    // Lazy allocation mode: do NOT allocate 3x2048 CSM shadow maps on startup until High/Ultra explicitly enables CSM!
    if (config?.lazy) {
      this.enabled = false;
      this.quality = 'off';
    } else {
      this.initCSM(this.cascadesCount, this.shadowMapSize, this.shadowBias, this.lightMargin);
    }
  }

  private initCSM(cascades: number, mapSize: number, shadowBias: number, lightMargin: number): void {
    this.disposeCSMOnly();

    // CSM lightDirection points FROM surface TOWARD the sun (negated light travel direction)
    const lightDir = this.sunDir.clone().negate().normalize();

    const csm = new CSM({
      camera: this.camera,
      parent: this.scene,
      cascades,
      maxFar: this.maxFar,
      mode: 'practical',
      shadowMapSize: mapSize,
      shadowBias,
      lightDirection: lightDir,
      lightIntensity: this.sunIntensity,
      lightNear: 0.5,
      lightFar: 900,
      lightMargin,
    });
    csm.fade = true;

    // Configure shadow camera radius & bias per cascade for crisp contact shadows without peter-panning
    for (let i = 0; i < csm.lights.length; i++) {
      const l = csm.lights[i];
      l.color.copy(this.sunColor);
      l.intensity = this.sunIntensity;
      l.castShadow = true;
      l.shadow.bias = shadowBias * (1 + i * 0.45);
      l.shadow.normalBias = 0.035 * (1 + i * 0.55);
      l.shadow.radius = i === 0 ? 1.6 : i === 1 ? 2.2 : 2.8;
      l.visible = this.enabled;
    }

    this.csm = csm;
    this.cascadesCount = cascades;
    this.shadowMapSize = mapSize;

    if (this.enabled) {
      // Disable duplicate shadow casting on primarySun while keeping tiny non-shadow fill or 0 to prevent double-sun
      this.primarySun.castShadow = false;
      this.primarySun.intensity = 0.0;
    } else {
      this.primarySun.castShadow = this.originalSunCastShadow;
      this.primarySun.intensity = this.sunIntensity;
    }

    // Re-register all tracked materials onto the fresh CSM instance
    for (const mat of this.registeredMaterials) {
      this.applyCSMToMaterial(mat);
    }
  }

  private applyCSMToMaterial(mat: THREE.Material): void {
    if (!this.csm || !this.enabled) {
      if (mat.defines && 'USE_CSM' in mat.defines) {
        delete mat.defines.USE_CSM;
        delete mat.defines.CSM_CASCADES;
        delete mat.defines.CSM_FADE;
        mat.needsUpdate = true;
      }
      return;
    }

    // Skip unlit / transparent VFX / sprite / sky / water shader materials that don't use standard PBR lighting
    const anyMat = mat as unknown as Record<string, unknown>;
    if (
      anyMat.isShaderMaterial ||
      anyMat.isSpriteMaterial ||
      anyMat.isPointsMaterial ||
      anyMat.isLineBasicMaterial ||
      anyMat.isMeshBasicMaterial ||
      anyMat.isMeshLambertMaterial === false && !anyMat.isMeshStandardMaterial && !anyMat.isMeshPhysicalMaterial && !anyMat.isMeshLambertMaterial
    ) {
      return;
    }

    if (mat.defines?.USE_CSM === 1 && mat.defines?.CSM_CASCADES === this.csm.cascades) {
      return;
    }

    mat.defines = mat.defines || {};
    mat.defines.USE_CSM = 1;
    mat.defines.CSM_CASCADES = this.csm.cascades;
    if (this.csm.fade) {
      mat.defines.CSM_FADE = '';
    }

    const prevOnBeforeCompile = mat.onBeforeCompile;
    const prevCacheKeyFn = mat.customProgramCacheKey;
    const breaksVec2: THREE.Vector2[] = [];
    const csmRef = this.csm;
    const scope = this;

    mat.onBeforeCompile = function (shader, renderer) {
      // Execute custom AAA shader hook first (POM, clearcoat flake, leaf translucency, building AO, etc.)
      if (prevOnBeforeCompile) {
        prevOnBeforeCompile.call(this, shader, renderer);
      }
      if (scope.csm && scope.enabled) {
        const far = Math.min(scope.camera.far, scope.csm.maxFar);
        const csmAny = scope.csm as unknown as {
          _getExtendedBreaks?: (target: THREE.Vector2[]) => void;
          getExtendedBreaks?: (target: THREE.Vector2[]) => void;
        };
        if (typeof csmAny._getExtendedBreaks === 'function') {
          csmAny._getExtendedBreaks(breaksVec2);
        } else if (typeof csmAny.getExtendedBreaks === 'function') {
          csmAny.getExtendedBreaks(breaksVec2);
        }
        shader.uniforms.CSM_cascades = { value: breaksVec2 };
        shader.uniforms.cameraNear = { value: scope.camera.near };
        shader.uniforms.shadowFar = { value: far };
        scope.csm.shaders.set(mat, shader as unknown as never);
      }
    };

    mat.customProgramCacheKey = function () {
      const base = prevCacheKeyFn ? prevCacheKeyFn.call(this) : prevOnBeforeCompile ? prevOnBeforeCompile.toString() : '';
      return `${base}__csm_${csmRef.cascades}_${csmRef.fade ? 1 : 0}`;
    };

    mat.needsUpdate = true;
  }

  /**
   * Register a single material (or traverse an entire Object3D / THREE.Group) for CSM shadows.
   */
  public registerMaterial(material: THREE.Material): void {
    this.registeredMaterials.add(material);
    this.applyCSMToMaterial(material);
  }

  public registerObject(root: THREE.Object3D): void {
    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (m) this.registerMaterial(m);
      }
    });
  }

  public unregisterObject(root: THREE.Object3D): void {
    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (m) this.registeredMaterials.delete(m);
      }
    });
  }

  public setEnabled(enabled: boolean): void {
    if (!enabled) {
      this.enabled = false;
      this.quality = 'off';
      this.disposeCSMOnly();
      THREE.ShaderChunk.lights_fragment_begin = this.origLightsFragBegin;
      THREE.ShaderChunk.lights_pars_begin = this.origLightsParsBegin;
      this.primarySun.intensity = this.sunIntensity;
      this.primarySun.color.copy(this.sunColor);
      for (const mat of this.registeredMaterials) {
        this.applyCSMToMaterial(mat);
      }
    } else {
      this.enabled = true;
      THREE.ShaderChunk.lights_fragment_begin = CSMShaderRuntime.CSMShader.lights_fragment_begin;
      THREE.ShaderChunk.lights_pars_begin = CSMShaderRuntime.CSMShader.lights_pars_begin;
      this.initCSM(Math.min(2, this.cascadesCount || 2), Math.min(1024, this.shadowMapSize || 1024), this.shadowBias, this.lightMargin);
    }
  }

  public setQuality(quality: CSMQualityLevel): void {
    if (this.quality === quality) return;
    this.quality = quality;

    if (quality === 'off' || quality === 'low' || quality === 'medium') {
      // On off/low/medium (Minimum, Low, Balanced): CSM is completely disabled and its shadow maps freed!
      this.enabled = false;
      this.disposeCSMOnly();
      THREE.ShaderChunk.lights_fragment_begin = this.origLightsFragBegin;
      THREE.ShaderChunk.lights_pars_begin = this.origLightsParsBegin;
      this.primarySun.castShadow = this.originalSunCastShadow;
      this.primarySun.intensity = this.sunIntensity;
      this.primarySun.color.copy(this.sunColor);
      for (const mat of this.registeredMaterials) {
        this.applyCSMToMaterial(mat);
      }
    } else if (quality === 'high') {
      // High preset: lightweight 2-cascade CSM @ 1024x1024 (4x less shadow VRAM than 3x2048!)
      this.enabled = true;
      this.maxFar = 210;
      THREE.ShaderChunk.lights_fragment_begin = CSMShaderRuntime.CSMShader.lights_fragment_begin;
      THREE.ShaderChunk.lights_pars_begin = CSMShaderRuntime.CSMShader.lights_pars_begin;
      this.initCSM(2, 1024, -0.00022, 105);
    } else {
      // Ultra preset: full 3-cascade CSM @ 1536x1536
      this.enabled = true;
      this.maxFar = 300;
      THREE.ShaderChunk.lights_fragment_begin = CSMShaderRuntime.CSMShader.lights_fragment_begin;
      THREE.ShaderChunk.lights_pars_begin = CSMShaderRuntime.CSMShader.lights_pars_begin;
      this.initCSM(3, 1536, -0.00016, 135);
    }
  }

  public setSunState(sunDir: THREE.Vector3, sunColor: THREE.Color, intensity: number): void {
    this.sunDir.copy(sunDir).normalize();
    this.sunColor.copy(sunColor);
    this.sunIntensity = intensity;

    this.primarySun.color.copy(sunColor);
    this.primarySun.intensity = this.enabled ? 0 : intensity;
    // CRITICAL: WeatherClimateSystem.update() re-enables sunLight.castShadow every frame, which
    // would double the shadow passes (primary sun + cascade lights) while CSM is active.
    if (this.enabled) {
      this.primarySun.castShadow = false;
    }

    if (!this.csm || !this.enabled) return;

    const lightDir = this.sunDir.clone().negate().normalize();
    this.csm.lightDirection.copy(lightDir);
    this.csm.lightIntensity = intensity;

    for (const l of this.csm.lights) {
      l.color.copy(sunColor);
      l.intensity = intensity;
      l.visible = intensity > 0.04;
      l.castShadow = intensity > 0.04;
    }
  }

  public isEnabled(): boolean {
    return this.enabled && this.csm !== null;
  }

  public getCascadeCount(): number {
    return this.enabled && this.csm ? this.csm.cascades : 0;
  }

  public update(cameraPos?: THREE.Vector3): void {
    if (!this.enabled || !this.csm) return;
    if (cameraPos) {
      this.camera.updateMatrixWorld();
    }
    this.csm.update();
  }

  public updateFrustums(): void {
    if (!this.enabled || !this.csm) return;
    this.csm.updateFrustums();
  }

  private disposeCSMOnly(): void {
    if (this.csm) {
      try {
        for (const l of this.csm.lights) {
          if (l.shadow?.map) l.shadow.map.dispose();
        }
        this.csm.remove();
      } catch {
        // ignore if already removed
      }
      this.csm = null;
    }
  }

  public dispose(): void {
    this.disposeCSMOnly();
    THREE.ShaderChunk.lights_fragment_begin = this.origLightsFragBegin;
    THREE.ShaderChunk.lights_pars_begin = this.origLightsParsBegin;
    this.primarySun.castShadow = this.originalSunCastShadow;
    this.primarySun.intensity = this.originalSunIntensity;
    this.registeredMaterials.clear();
  }
}
