import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { VolumetricFogGodRaysShader } from './shaders';
import { ResolvedGraphicsConfig } from '../game/settings';

/**
 * AAA Adaptive Post-Processing Pipeline for BATTLEWORLD.
 * - ACES Filmic Tone Mapping (always active on WebGLRenderer)
 * - Half-resolution Emissive Bloom (headlights, brake lights, skyscrapers, neon, muzzle flash, explosions)
 * - Lightweight Volumetric Fog & Sun God Rays pass
 * - Smart adaptive bypass: automatically switches to single-pass direct renderer.render() on Low preset
 *   or when adaptive resolution drops under heavy load, guaranteeing silky smooth FPS without lag!
 */
export class AAAPostPipeline {
  private renderer: THREE.WebGLRenderer;
  private camera: THREE.PerspectiveCamera;
  private composer: EffectComposer | null = null;
  private renderPass: RenderPass | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private godRaysPass: ShaderPass | null = null;
  private enabled = false;
  private useGodRays = false;
  private width = 1280;
  private height = 720;
  private tmpSunPos = new THREE.Vector3();

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    this.renderer = renderer;
    this.camera = camera;

    // Configure ACES Filmic Tone Mapping + Soft PCF Directional Shadows globally
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    try {
      const size = renderer.getSize(new THREE.Vector2());
      this.width = Math.max(64, size.x || 1280);
      this.height = Math.max(64, size.y || 720);
      const pr = renderer.getPixelRatio();

      this.composer = new EffectComposer(renderer);
      this.composer.setPixelRatio(Math.min(pr, 1.35));
      this.composer.setSize(this.width, this.height);

      this.renderPass = new RenderPass(scene, this.camera);
      this.composer.addPass(this.renderPass);

      // Emissive Bloom pass (subtle, high-threshold so daytime sky never washes out while lights glow richly)
      this.bloomPass = new UnrealBloomPass(
        new THREE.Vector2(Math.max(64, Math.floor(this.width * 0.5)), Math.max(64, Math.floor(this.height * 0.5))),
        0.28, // strength
        0.48, // radius
        0.92  // threshold: only genuine emissive lights, sun glints, neon, headlights, muzzle flashes bloom!
      );
      this.composer.addPass(this.bloomPass);

      // Volumetric Fog & Sun God Rays pass
      this.godRaysPass = new ShaderPass(VolumetricFogGodRaysShader);
      this.composer.addPass(this.godRaysPass);

      // Filmic output transform (applies ACES Filmic Tone Mapping + sRGB conversion)
      const outputPass = new OutputPass();
      this.composer.addPass(outputPass);
    } catch {
      // Graceful fallback to direct rendering if render targets are unavailable (e.g. headless context)
      this.composer = null;
    }
  }

  public configure(cfg: ResolvedGraphicsConfig, adaptiveFactor: number, isMobile: boolean): void {
    const canUseComposer =
      Boolean(this.composer && this.bloomPass && this.renderPass) &&
      cfg.preset !== 'low' &&
      cfg.effectsQuality >= 0.45 &&
      adaptiveFactor >= 0.72 &&
      !isMobile;

    this.enabled = canUseComposer && (cfg.bloomEnabled || cfg.preset === 'high' || cfg.preset === 'ultra');
    this.useGodRays = this.enabled && (cfg.preset === 'ultra' || (cfg.preset === 'high' && cfg.effectsQuality >= 0.8));

    if (this.bloomPass) {
      const targetStrength =
        cfg.preset === 'ultra' ? 0.36 : cfg.preset === 'high' ? 0.26 : 0.18;
      this.bloomPass.strength = targetStrength * Math.max(0.5, cfg.effectsQuality);
      this.bloomPass.enabled = this.enabled;
    }
    if (this.godRaysPass) {
      this.godRaysPass.enabled = this.useGodRays;
    }
    if (this.renderPass) {
      this.renderPass.enabled = this.enabled;
    }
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
  }

  public render(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    sunDir: THREE.Vector3,
    sunColor: THREE.Color,
    fogColor: THREE.Color,
    nightFactor: number,
    fogDensity: number,
    time: number
  ): void {
    // Subtle dynamic tone-mapping exposure for day vs night clarity
    const targetExposure = 1.04 + nightFactor * 0.14;
    if (Math.abs(this.renderer.toneMappingExposure - targetExposure) > 0.005) {
      this.renderer.toneMappingExposure += (targetExposure - this.renderer.toneMappingExposure) * 0.05;
    }

    if (this.enabled && this.composer) {
      if (this.godRaysPass && this.useGodRays) {
        this.tmpSunPos.copy(sunDir).multiplyScalar(500).add(camera.position);
        this.tmpSunPos.project(camera);
        const inFront = sunDir.dot(camera.getWorldDirection(new THREE.Vector3())) > 0.08;
        const sx = this.tmpSunPos.x * 0.5 + 0.5;
        const sy = this.tmpSunPos.y * 0.5 + 0.5;
        const onScreen = inFront && sx > -0.25 && sx < 1.25 && sy > -0.25 && sy < 1.25;

        const u = this.godRaysPass.uniforms;
        u.uSunScreenPos.value.set(sx, sy);
        u.uSunScreenVis.value = onScreen ? Math.max(0, 1 - nightFactor * 0.85) : 0;
        u.uRayStrength.value = nightFactor > 0.5 ? 0.04 : 0.22;
        u.uRayColor.value.copy(sunColor);
        u.uFogTint.value.copy(fogColor);
        u.uFogAmount.value = Math.min(0.32, Math.max(0.06, fogDensity * 32));
        u.uTime.value = time;
      }
      this.composer.render();
    } else {
      this.renderer.render(scene, camera);
    }
  }

  public isUsingPostProcessing(): boolean {
    return this.enabled;
  }

  public dispose(): void {
    this.bloomPass?.dispose();
    this.godRaysPass?.dispose();
    this.composer?.dispose();
    this.composer = null;
  }
}
