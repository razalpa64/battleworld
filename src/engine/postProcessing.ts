import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import {
  VolumetricFogGodRaysShader,
  GodRaysOcclusionShader,
  GodRaysRadialBlurShader,
  HeatHazeDistortionShader,
  MAX_HEAT_SOURCES,
} from './shaders';
import { PerObjectMotionBlurSystem, VelocityObjectEntry } from './motionBlur';
import { ResolvedGraphicsConfig } from '../game/settings';

export interface ScreenHeatSource {
  worldPos: THREE.Vector3;
  radius: number;
  intensity: number;
}

/**
 * AAA Adaptive Post-Processing Pipeline for BATTLEWORLD.
 * - ACES Filmic Tone Mapping (always active on WebGLRenderer)
 * - Half-resolution Emissive Bloom (headlights, brake lights, skyscrapers, neon, muzzle flash, explosions)
 * - Occlusion-Masked Volumetric God Rays (true crepuscular shafts streaming past buildings, bridges, trees & hills)
 * - Heat Haze Distortion Pass (thermal shimmer from exhausts, nitro, explosions + sunlit asphalt mirage)
 * - Per-Object Motion Blur (real velocity buffer driven directional blur for fast cars, drift & weapons)
 * - Smart adaptive bypass: gracefully steps down under heavy load or Low preset while preserving smooth FPS.
 */
export class AAAPostPipeline {
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private composer: EffectComposer | null = null;
  private renderPass: RenderPass | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private heatHazePass: ShaderPass | null = null;
  private godRaysPass: ShaderPass | null = null;
  private outputPass: OutputPass | null = null;

  // Occlusion-masked volumetric god rays offscreen half-res RTs (allocated lazily ONLY when High/Ultra enables GodRays!)
  private occlusionRT: THREE.WebGLRenderTarget | null = null;
  private raysRT: THREE.WebGLRenderTarget | null = null;
  private occlusionScene: THREE.Scene | null = null;
  private radialBlurScene: THREE.Scene | null = null;
  private orthoCam: THREE.OrthographicCamera | null = null;
  private occlusionMat: THREE.ShaderMaterial | null = null;
  private radialBlurMat: THREE.ShaderMaterial | null = null;
  private fsQuadGeo: THREE.PlaneGeometry | null = null;

  // Per-object velocity-buffer motion blur (lazy RT allocation inside PerObjectMotionBlurSystem)
  public readonly perObjectMotionBlur: PerObjectMotionBlurSystem;
  private useMotionBlur = false;

  private enabled = false;
  private useGodRays = false;
  private useHeatHaze = false;
  private lazyMode = false;
  private width = 1280;
  private height = 720;
  private tmpSunPos = new THREE.Vector3();
  private tmpHeatNdc = new THREE.Vector3();
  private tmpViewDir = new THREE.Vector3();
  private timeSec = 0;

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    opts?: { lazy?: boolean }
  ) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.lazyMode = opts?.lazy ?? true;

    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.perObjectMotionBlur = new PerObjectMotionBlurSystem(renderer);

    try {
      const size = renderer.getSize(new THREE.Vector2());
      this.width = Math.max(64, size.x || 1280);
      this.height = Math.max(64, size.y || 720);
    } catch {
      this.width = 1280;
      this.height = 720;
    }
  }

  private ensureComposerAllocated(): boolean {
    if (this.composer && this.renderPass && this.bloomPass && this.outputPass) return true;
    try {
      const pr = this.renderer.getPixelRatio();
      this.composer = new EffectComposer(this.renderer);
      this.composer.setPixelRatio(Math.min(pr, 1.25));
      this.composer.setSize(this.width, this.height);

      this.renderPass = new RenderPass(this.scene, this.camera);
      this.composer.addPass(this.renderPass);

      this.bloomPass = new UnrealBloomPass(
        new THREE.Vector2(Math.max(64, Math.floor(this.width * 0.45)), Math.max(64, Math.floor(this.height * 0.45))),
        0.24,
        0.44,
        0.92
      );
      this.composer.addPass(this.bloomPass);

      this.outputPass = new OutputPass();
      this.composer.addPass(this.outputPass);
      return true;
    } catch {
      this.disposeComposerResources();
      return false;
    }
  }

  private ensureGodRaysResources(): boolean {
    if (this.occlusionRT && this.raysRT && this.godRaysPass && this.occlusionMat && this.radialBlurMat) {
      return true;
    }
    if (!this.composer) return false;
    try {
      const occW = Math.max(96, Math.floor(this.width * 0.28));
      const occH = Math.max(54, Math.floor(this.height * 0.28));
      this.occlusionRT = new THREE.WebGLRenderTarget(occW, occH, {
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        depthBuffer: false,
        stencilBuffer: false,
      });
      this.raysRT = new THREE.WebGLRenderTarget(occW, occH, {
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        depthBuffer: false,
        stencilBuffer: false,
      });
      this.orthoCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
      this.occlusionScene = new THREE.Scene();
      this.radialBlurScene = new THREE.Scene();
      this.fsQuadGeo = new THREE.PlaneGeometry(2, 2);
      this.occlusionMat = new THREE.ShaderMaterial({
        uniforms: THREE.UniformsUtils.clone(GodRaysOcclusionShader.uniforms),
        vertexShader: GodRaysOcclusionShader.vertexShader,
        fragmentShader: GodRaysOcclusionShader.fragmentShader,
        depthTest: false,
        depthWrite: false,
      });
      this.radialBlurMat = new THREE.ShaderMaterial({
        uniforms: THREE.UniformsUtils.clone(GodRaysRadialBlurShader.uniforms),
        vertexShader: GodRaysRadialBlurShader.vertexShader,
        fragmentShader: GodRaysRadialBlurShader.fragmentShader,
        depthTest: false,
        depthWrite: false,
      });
      this.occlusionScene.add(new THREE.Mesh(this.fsQuadGeo, this.occlusionMat));
      this.radialBlurScene.add(new THREE.Mesh(this.fsQuadGeo, this.radialBlurMat));

      this.godRaysPass = new ShaderPass(VolumetricFogGodRaysShader);
      this.godRaysPass.uniforms.tGodRays.value = this.raysRT.texture;
      this.composer.insertPass(this.godRaysPass, Math.max(1, this.composer.passes.length - 1));
      return true;
    } catch {
      this.disposeGodRaysResources();
      return false;
    }
  }

  private ensureHeatHazePass(): boolean {
    if (this.heatHazePass) return true;
    if (!this.composer) return false;
    try {
      this.heatHazePass = new ShaderPass(HeatHazeDistortionShader);
      this.composer.insertPass(this.heatHazePass, Math.max(1, this.composer.passes.length - 1));
      return true;
    } catch {
      this.heatHazePass = null;
      return false;
    }
  }

  private disposeGodRaysResources(): void {
    this.occlusionRT?.dispose();
    this.occlusionRT = null;
    this.raysRT?.dispose();
    this.raysRT = null;
    if (this.godRaysPass) {
      this.composer?.removePass(this.godRaysPass);
      this.godRaysPass.dispose();
      this.godRaysPass = null;
    }
    this.occlusionMat?.dispose();
    this.occlusionMat = null;
    this.radialBlurMat?.dispose();
    this.radialBlurMat = null;
    this.fsQuadGeo?.dispose();
    this.fsQuadGeo = null;
    this.occlusionScene = null;
    this.radialBlurScene = null;
    this.orthoCam = null;
  }

  private disposeHeatHazeResources(): void {
    if (this.heatHazePass) {
      this.composer?.removePass(this.heatHazePass);
      this.heatHazePass.dispose();
      this.heatHazePass = null;
    }
  }

  private disposeComposerResources(): void {
    this.disposeGodRaysResources();
    this.disposeHeatHazeResources();
    this.bloomPass?.dispose();
    this.bloomPass = null;
    this.outputPass?.dispose();
    this.outputPass = null;
    this.renderPass = null;
    this.composer?.dispose();
    this.composer = null;
  }

  public configure(cfg: ResolvedGraphicsConfig, adaptiveFactor: number, isMobile: boolean): void {
    const postMode = cfg.postProcessingMode ?? (cfg.bloomEnabled ? 'high' : 'off');
    const wantsPost =
      postMode !== 'off' &&
      !isMobile &&
      cfg.activeConcretePreset !== 'minimum' &&
      cfg.activeConcretePreset !== 'low' &&
      adaptiveFactor >= 0.72;

    if (!wantsPost) {
      // Release ALL post-processing FBOs immediately on Minimum / Low / Balanced / Auto-Protection!
      this.enabled = false;
      this.useGodRays = false;
      this.useHeatHaze = false;
      this.useMotionBlur = false;
      this.perObjectMotionBlur.setEnabled(false, 0);
      this.disposeComposerResources();
      return;
    }

    const allocated = this.ensureComposerAllocated();
    if (!allocated) {
      this.enabled = false;
      this.useGodRays = false;
      this.useHeatHaze = false;
      this.useMotionBlur = false;
      this.perObjectMotionBlur.setEnabled(false, 0);
      return;
    }

    const isHighOrUltra = cfg.activeConcretePreset === 'high' || cfg.activeConcretePreset === 'ultra';
    this.enabled = allocated && (cfg.bloomEnabled || postMode === 'high' || postMode === 'low');

    const wantsGodRays = isHighOrUltra && Boolean(cfg.godRays);
    if (wantsGodRays && this.ensureGodRaysResources()) {
      this.useGodRays = true;
    } else {
      this.useGodRays = false;
      this.disposeGodRaysResources();
    }

    const wantsHeatHaze = cfg.activeConcretePreset === 'ultra' && Boolean(cfg.heatHaze);
    if (wantsHeatHaze && this.ensureHeatHazePass()) {
      this.useHeatHaze = true;
    } else {
      this.useHeatHaze = false;
      this.disposeHeatHazeResources();
    }

    this.useMotionBlur = isHighOrUltra && Boolean(cfg.perObjectMotionBlur);
    this.perObjectMotionBlur.setEnabled(this.useMotionBlur, cfg.perObjectMotionBlurStrength ?? 1.0);

    if (this.bloomPass) {
      const targetStrength =
        cfg.activeConcretePreset === 'ultra' ? 0.34 : cfg.activeConcretePreset === 'high' ? 0.25 : 0.16;
      this.bloomPass.strength = targetStrength;
      this.bloomPass.enabled = this.enabled;
    }
    if (this.heatHazePass) this.heatHazePass.enabled = this.useHeatHaze;
    if (this.godRaysPass) this.godRaysPass.enabled = this.useGodRays;
    if (this.renderPass) this.renderPass.enabled = this.enabled;
  }

  public setSize(width: number, height: number): void {
    const pr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 1.5) : 1;
    this.resize(width, height, pr);
  }

  public resize(width: number, height: number, pixelRatio: number): void {
    this.width = Math.max(64, width);
    this.height = Math.max(64, height);
    if (this.composer) {
      this.composer.setPixelRatio(Math.min(pixelRatio, 1.35));
      this.composer.setSize(this.width, this.height);
    }
    if (this.bloomPass) {
      this.bloomPass.resolution.set(
        Math.max(64, Math.floor(this.width * 0.5)),
        Math.max(64, Math.floor(this.height * 0.5))
      );
    }
    const occW = Math.max(96, Math.floor(this.width * 0.32));
    const occH = Math.max(54, Math.floor(this.height * 0.32));
    this.occlusionRT?.setSize(occW, occH);
    this.raysRT?.setSize(occW, occH);
    this.perObjectMotionBlur.resize(this.width, this.height);
  }

  /**
   * Renders full AAA pipeline:
   * 1. Per-object velocity buffer pass (if enabled)
   * 2. Scene + Bloom + Heat Haze + Occlusion God Rays
   * 3. Per-object directional motion blur composite (if enabled & moving objects visible)
   * 4. ACES Filmic Output Pass
   */
  public render(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    sunDir: THREE.Vector3,
    sunColor: THREE.Color,
    fogColor: THREE.Color,
    nightFactor: number,
    fogDensity: number,
    time: number,
    opts?: {
      dt?: number;
      heatIntensity?: number;
      heatSources?: ScreenHeatSource[];
      sunHeatFactor?: number;
      windDir?: THREE.Vector2;
      velocityEntries?: VelocityObjectEntry[];
      wetness?: number;
    }
  ): void {
    this.timeSec = time;
    const dt = opts?.dt ?? 1 / 60;
    const heatIntensity = opts?.heatIntensity ?? 0.0018;
    const sunHeatFactor = opts?.sunHeatFactor ?? 0.58;
    const windDir = opts?.windDir;

    // Subtle dynamic tone-mapping exposure for day vs night clarity
    const targetExposure = 1.04 + nightFactor * 0.14;
    if (Math.abs(this.renderer.toneMappingExposure - targetExposure) > 0.005) {
      this.renderer.toneMappingExposure += (targetExposure - this.renderer.toneMappingExposure) * 0.05;
    }

    // Step 1: Render Per-Object Velocity Buffer ONLY when actually speeding / moving fast (saves 1 full scene pass on foot!)
    let hasPerObjectBlur = false;
    if (this.useMotionBlur && opts?.velocityEntries && opts.velocityEntries.length > 0) {
      let hasFastMover = false;
      for (let i = 0; i < opts.velocityEntries.length; i++) {
        const e = opts.velocityEntries[i];
        if (e.velocity.lengthSq() > 100) {
          hasFastMover = true;
          break;
        }
      }
      if (hasFastMover) {
        hasPerObjectBlur = this.perObjectMotionBlur.renderVelocityBuffer(camera, opts.velocityEntries, dt);
      }
    }

    if (this.enabled && this.composer) {
      // Step 2: Prepare Heat Haze Distortion uniforms (project world heat sources to screen UV!)
      if (this.heatHazePass && this.useHeatHaze) {
        const hu = this.heatHazePass.uniforms;
        hu.uTime.value = time;
        hu.uHeatIntensity.value = heatIntensity;
        // Hot dry sunlit asphalt creates mirage; rain & night suppress road mirage while keeping exhaust/fire shimmer
        const drySunMirage = Math.max(0, sunHeatFactor * (1 - nightFactor * 0.88) * (1 - (opts?.wetness ?? 0) * 0.8));
        hu.uSunHeatFactor.value = drySunMirage;
        if (windDir) hu.uWindDir.value.copy(windDir);

        const sourcesU = hu.uHeatSources.value as THREE.Vector4[];
        for (let i = 0; i < MAX_HEAT_SOURCES; i++) {
          sourcesU[i].set(0.5, 0.5, 0.1, 0);
        }

        if (opts?.heatSources && opts.heatSources.length > 0) {
          camera.getWorldDirection(this.tmpViewDir);
          let slot = 0;
          for (let i = 0; i < opts.heatSources.length && slot < MAX_HEAT_SOURCES; i++) {
            const hs = opts.heatSources[i];
            this.tmpHeatNdc.copy(hs.worldPos).project(camera);
            if (this.tmpHeatNdc.z < -1 || this.tmpHeatNdc.z > 1) continue;
            const sx = this.tmpHeatNdc.x * 0.5 + 0.5;
            const sy = this.tmpHeatNdc.y * 0.5 + 0.5;
            if (sx < -0.25 || sx > 1.25 || sy < -0.25 || sy > 1.25) continue;

            const dist = Math.max(1.5, camera.position.distanceTo(hs.worldPos));
            const fovFactor = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
            const screenRadius = Math.min(0.42, Math.max(0.03, (hs.radius * 1.15) / (dist * fovFactor * 2.0)));
            const distFade = Math.max(0, 1.0 - dist / 68.0);
            sourcesU[slot++].set(sx, sy, screenRadius, hs.intensity * distFade);
          }
        }
      }

      // Step 3: Compute Zero-Lag Occlusion-Masked Volumetric God Rays into half-res RT if enabled
      let sunOnScreen = false;
      let sunSx = 0.5;
      let sunSy = 0.5;
      let preRenderedScene = false;
      if (this.godRaysPass && this.useGodRays) {
        this.tmpSunPos.copy(sunDir).multiplyScalar(500).add(camera.position);
        this.tmpSunPos.project(camera);
        camera.getWorldDirection(this.tmpViewDir);
        const inFront = sunDir.dot(this.tmpViewDir) > 0.05;
        sunSx = this.tmpSunPos.x * 0.5 + 0.5;
        sunSy = this.tmpSunPos.y * 0.5 + 0.5;
        sunOnScreen = inFront && sunSx > -0.3 && sunSx < 1.3 && sunSy > -0.3 && sunSy < 1.3;

        const sunVis = sunOnScreen ? Math.max(0, 1 - nightFactor * 0.86) : 0;
        const rayStrength = nightFactor > 0.55 ? 0.05 : 0.34;

        if (sunOnScreen && sunVis > 0.16 && this.occlusionRT && this.raysRT && this.renderPass) {
          // Render this exact frame's beauty pass into composer.readBuffer once so occlusion mask has ZERO lag!
          this.renderPass.renderToScreen = false;
          this.renderPass.render(this.renderer, this.composer.writeBuffer, this.composer.readBuffer, dt, false);
          preRenderedScene = true;
          this.renderOcclusionGodRays(sunSx, sunSy, sunVis, rayStrength, sunColor, time);
        }

        const gu = this.godRaysPass.uniforms;
        gu.uSunScreenPos.value.set(sunSx, sunSy);
        gu.uSunScreenVis.value = sunVis;
        gu.uRayStrength.value = rayStrength;
        gu.uRayColor.value.copy(sunColor);
        gu.uFogTint.value.copy(fogColor);
        gu.uFogAmount.value = Math.min(0.32, Math.max(0.06, fogDensity * 32));
        gu.uUseOcclusionRays.value = sunOnScreen ? 1.0 : 0.0;
        gu.uTime.value = time;
      }

      // Step 4: Render bloom + heat haze + occlusion god rays (+ per-object motion blur) through composer
      const prevRenderPassEnabled = this.renderPass?.enabled ?? false;
      if (preRenderedScene && this.renderPass) {
        this.renderPass.enabled = false;
      }

      if (hasPerObjectBlur && this.outputPass) {
        // Temporarily disable OutputPass so we can apply linear-space Per-Object Motion Blur BEFORE ACES Filmic output!
        const prevOutputEnabled = this.outputPass.enabled;
        this.outputPass.enabled = false;
        this.composer.render();

        // Apply Per-Object Velocity Motion Blur directly onto composer.readBuffer, then run OutputPass!
        this.perObjectMotionBlur.applyToRenderTarget(
          this.renderer,
          this.composer.readBuffer,
          this.composer.writeBuffer
        );
        this.outputPass.enabled = prevOutputEnabled;
        this.outputPass.renderToScreen = true;
        // NOTE: Pass.render(renderer, writeBuffer, readBuffer) samples the THIRD argument
        // (readBuffer). The blurred composite lives in composer.writeBuffer, so it must be
        // passed as the readBuffer argument — previously the un-blurred image was displayed
        // and the motion blur result was discarded!
        this.outputPass.render(this.renderer, this.composer.readBuffer, this.composer.writeBuffer, dt, false);
        this.outputPass.renderToScreen = false;
      } else {
        this.composer.render();
      }

      if (preRenderedScene && this.renderPass) {
        this.renderPass.enabled = prevRenderPassEnabled;
      }
    } else {
      this.renderer.render(scene, camera);
    }
  }

  private renderOcclusionGodRays(
    sunSx: number,
    sunSy: number,
    sunVis: number,
    rayStrength: number,
    sunColor: THREE.Color,
    time: number
  ): void {
    if (!this.occlusionRT || !this.raysRT || !this.composer || !this.occlusionMat || !this.radialBlurMat || !this.occlusionScene || !this.radialBlurScene || !this.orthoCam) return;

    const prevShadowAuto = this.renderer.shadowMap.autoUpdate;
    const prevTone = this.renderer.toneMapping;
    const prevRT = this.renderer.getRenderTarget();
    const prevAlpha = this.renderer.getClearAlpha();
    const prevClearColor = this.renderer.getClearColor(new THREE.Color());

    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.toneMapping = THREE.NoToneMapping;

    // 1. Extract bright sunlit sky & sun disc while occluding dark skyscrapers/trees/mountains -> occlusionRT
    this.occlusionMat.uniforms.tDiffuse.value = this.composer!.readBuffer.texture;
    this.occlusionMat.uniforms.uSunScreenPos.value.set(sunSx, sunSy);
    this.occlusionMat.uniforms.uThreshold.value = 0.78;

    this.renderer.setRenderTarget(this.occlusionRT);
    this.renderer.setClearColor(0x000000, 1);
    this.renderer.clear(true, false, false);
    this.renderer.render(this.occlusionScene, this.orthoCam);

    // 2. 16-tap radial crepuscular ray march from sun through occlusion mask -> raysRT
    const ru = this.radialBlurMat.uniforms;
    ru.tOcclusion.value = this.occlusionRT.texture;
    ru.tDiffuse.value = this.occlusionRT.texture;
    ru.uSunScreenPos.value.set(sunSx, sunSy);
    ru.uSunScreenVis.value = sunVis;
    ru.uRayStrength.value = rayStrength;
    ru.uRayColor.value.copy(sunColor);
    ru.uTime.value = time;

    this.renderer.setRenderTarget(this.raysRT);
    this.renderer.clear(true, false, false);
    this.renderer.render(this.radialBlurScene, this.orthoCam);

    // Restore renderer state cleanly
    this.renderer.shadowMap.autoUpdate = prevShadowAuto;
    this.renderer.toneMapping = prevTone;
    this.renderer.setClearColor(prevClearColor, prevAlpha);
    this.renderer.setRenderTarget(prevRT);
  }

  public isUsingPostProcessing(): boolean {
    return this.enabled;
  }

  public isGodRaysActive(): boolean {
    return this.useGodRays;
  }

  public isHeatHazeActive(): boolean {
    return this.useHeatHaze;
  }

  public isPerObjectMotionBlurActive(): boolean {
    return this.useMotionBlur;
  }

  public dispose(): void {
    this.disposeComposerResources();
    this.perObjectMotionBlur.dispose();
  }
}
