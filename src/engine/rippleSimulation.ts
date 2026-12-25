import * as THREE from 'three';
import { MAX_WORLD_RIPPLES, type SharedShaderUniforms } from './shaders';
import type { GraphicsQualityLevel } from './dynamicReflection';

export interface RippleImpulse {
  x: number;
  z: number;
  strength: number;
  radius: number;
}

/**
 * GPU 2D Wave-Equation Ripple Simulation (Ping-Pong FBO) + World-Space Wet-Road Ripple Manager.
 *
 * Simulates a real damped 2D wave-equation PDE (`h_next = 2*h - h_prev + c^2 * laplacian(h) - damping`)
 * across a scrolling window centered around the player / coastal waterline, writing:
 *   R = normalized wave height
 *   G = dH/dx slope
 *   B = dH/dz slope
 *   A = crest/splash foam intensity
 *
 * Simultaneously drives `shared.uWorldRipples[12]` so raindrops, speeding vehicle tire splashes,
 * footstep puddles, and ocean waves all exhibit live physically propagating concentric ripples!
 */
export type RippleQualityLevel = 'off' | 'low' | 'medium' | 'high' | 'ultra';

export class RippleSimulationSystem {
  private renderer: THREE.WebGLRenderer;
  private shared: SharedShaderUniforms;

  private simSize = 128;
  private simHalfSize = 95;
  private rtA: THREE.WebGLRenderTarget | null = null;
  private rtB: THREE.WebGLRenderTarget | null = null;
  private currentRead: THREE.WebGLRenderTarget | null = null;

  private simScene: THREE.Scene;
  private simCamera: THREE.OrthographicCamera;
  private simMaterial: THREE.ShaderMaterial;
  private simMesh: THREE.Mesh;
  private initialized = false;
  private gpuPdeEnabled = true;

  // World-space concentric ripple ring queue (used on wet roads + ocean fallback)
  private activeRipples: Array<{
    x: number;
    z: number;
    age: number;
    maxAge: number;
    speed: number;
    amplitude: number;
  }> = [];

  private pendingImpulses: RippleImpulse[] = [];
  private centerX = 420;
  private centerZ = 0;
  private rainTimer = 0;
  private rainIntensity = 0;
  private enabled = true;
  private simSteps = 0;
  private dummyTex: THREE.DataTexture;

  constructor(renderer: THREE.WebGLRenderer, shared: SharedShaderUniforms) {
    this.renderer = renderer;
    this.shared = shared;

    this.dummyTex = new THREE.DataTexture(new Uint8Array([0, 128, 128, 0]), 1, 1, THREE.RGBAFormat);
    this.dummyTex.needsUpdate = true;

    this.simScene = new THREE.Scene();
    this.simCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    this.simMaterial = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uPrevState: { value: this.dummyTex },
        uTexelSize: { value: 1 / this.simSize },
        uDamping: { value: 0.968 },
        uWaveSpeed: { value: 0.36 },
        uImpulse: { value: new THREE.Vector4(-10, -10, 0.04, 0) },
        uImpulse2: { value: new THREE.Vector4(-10, -10, 0.04, 0) },
        uImpulse3: { value: new THREE.Vector4(-10, -10, 0.04, 0) },
        uRainSeed: { value: 0 },
        uRainStrength: { value: 0 },
        uRainDrop: { value: new THREE.Vector4(-10, -10, 0.025, 0) },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uPrevState;
        uniform float uTexelSize;
        uniform float uDamping;
        uniform float uWaveSpeed;
        uniform vec4 uImpulse;
        uniform vec4 uImpulse2;
        uniform vec4 uImpulse3;
        uniform float uRainStrength;
        uniform vec4 uRainDrop;
        varying vec2 vUv;

        float addDrop(vec2 uv, vec4 imp) {
          if (imp.w <= 0.0001) return 0.0;
          vec2 d = uv - imp.xy;
          float r = max(imp.z, 0.004);
          float d2 = dot(d, d) / (r * r);
          if (d2 > 9.0) return 0.0;
          return exp(-d2 * 1.4) * imp.w;
        }

        void main() {
          float t = uTexelSize;
          // Height stored in R (centered at 0.5), velocity in G, foam in B
          vec4 c = texture2D(uPrevState, vUv);
          float hC = (c.r - 0.5) * 2.0;
          float vC = (c.g - 0.5) * 2.0;
          float foam = c.b * 0.94;

          float hL = (texture2D(uPrevState, vUv - vec2(t, 0.0)).r - 0.5) * 2.0;
          float hR = (texture2D(uPrevState, vUv + vec2(t, 0.0)).r - 0.5) * 2.0;
          float hD = (texture2D(uPrevState, vUv - vec2(0.0, t)).r - 0.5) * 2.0;
          float hU = (texture2D(uPrevState, vUv + vec2(0.0, t)).r - 0.5) * 2.0;

          float laplacian = (hL + hR + hD + hU) - 4.0 * hC;
          float vNext = (vC + laplacian * uWaveSpeed) * uDamping;
          float hNext = clamp((hC + vNext) * 0.996, -1.0, 1.0);

          // Inject interactive impulses (vehicle wakes, splashes, gunshots, raindrops)
          float drop =
            addDrop(vUv, uImpulse) +
            addDrop(vUv, uImpulse2) +
            addDrop(vUv, uImpulse3) +
            addDrop(vUv, uRainDrop) * uRainStrength;

          hNext = clamp(hNext + drop, -1.0, 1.0);
          vNext = clamp(vNext + drop * 0.45, -1.0, 1.0);
          foam = clamp(foam + abs(drop) * 1.1 + abs(vNext) * 0.12, 0.0, 1.0);

          // Soft absorbing boundary layer so waves never bounce off RT edges
          float edge = min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y));
          float absorb = smoothstep(0.0, 0.08, edge);
          hNext *= absorb;
          vNext *= absorb;

          // Compute central-difference surface normal slopes (dH/dx, dH/dz)
          float gx = clamp((hR - hL) * 2.2, -1.0, 1.0);
          float gz = clamp((hU - hD) * 2.2, -1.0, 1.0);

          gl_FragColor = vec4(hNext * 0.5 + 0.5, gx * 0.5 + 0.5, gz * 0.5 + 0.5, foam);
        }
      `,
    });

    this.simMesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.simMaterial);
    this.simScene.add(this.simMesh);

    this.ensureTargets(this.simSize);
    this.bindSharedUniforms();
  }

  private ensureTargets(size: number): void {
    if (this.rtA && this.rtB && this.simSize === size) return;
    if (this.rtA) this.rtA.dispose();
    if (this.rtB) this.rtB.dispose();

    this.simSize = size;
    this.rtA = new THREE.WebGLRenderTarget(size, size, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      stencilBuffer: false,
    });
    this.rtB = new THREE.WebGLRenderTarget(size, size, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      stencilBuffer: false,
    });
    this.simMaterial.uniforms.uTexelSize.value = 1 / size;
    this.initialized = false;
  }

  private bindSharedUniforms(): void {
    this.shared.uRippleTex.value = this.currentRead ? this.currentRead.texture : this.dummyTex;
    this.shared.uHasRippleTex.value = this.currentRead ? 1.0 : 0.0;
    this.shared.uRippleCenter.value.set(this.centerX, this.centerZ);
    this.shared.uRippleHalfSize.value = this.simHalfSize;
  }

  private releaseTargets(): void {
    if (this.rtA) {
      this.rtA.dispose();
      this.rtA = null;
    }
    if (this.rtB) {
      this.rtB.dispose();
      this.rtB = null;
    }
    this.currentRead = null;
    this.initialized = false;
    this.shared.uRippleTex.value = this.dummyTex;
    this.shared.uHasRippleTex.value = 0.0;
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.gpuPdeEnabled = false;
      this.releaseTargets();
      this.shared.uPomQuality.value = 0.0;
    }
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setQuality(quality: GraphicsQualityLevel | RippleQualityLevel): void {
    if (quality === 'off' || quality === 'low') {
      // Low / Minimum presets: NO GPU PDE FBOs, POM completely bypassed (0.0) for smooth laptop FPS
      this.enabled = false;
      this.gpuPdeEnabled = false;
      this.simHalfSize = 65;
      this.shared.uPomQuality.value = 0.0;
      this.releaseTargets();
    } else if (quality === 'medium') {
      // Balanced: lightweight CPU concentric ripples only when raining, zero GPU PDE FBO overhead
      this.enabled = true;
      this.gpuPdeEnabled = false;
      this.simHalfSize = 80;
      this.shared.uPomQuality.value = 0.0;
      this.releaseTargets();
    } else if (quality === 'high') {
      this.enabled = true;
      this.gpuPdeEnabled = true;
      this.simHalfSize = 105;
      this.shared.uPomQuality.value = 1.8;
      this.ensureTargets(128);
    } else {
      this.enabled = true;
      this.gpuPdeEnabled = true;
      this.simHalfSize = 125;
      this.shared.uPomQuality.value = 3.0;
      this.ensureTargets(192);
    }
    this.bindSharedUniforms();
  }

  public setRainIntensity(rainIntensity: number): void {
    this.rainIntensity = Math.max(0, Math.min(1, rainIntensity));
  }

  public getSimSteps(): number {
    return this.simSteps;
  }

  /**
   * Spawn a concentric ripple impulse at world `(x, z)`.
   * Works simultaneously on the GPU wave-equation heightfield AND on wet asphalt puddle shaders!
   */
  public addRipple(x: number, z: number, strength = 0.45, radius = 2.2, speed = 10.5): void {
    if (!this.enabled) return;

    this.pendingImpulses.push({ x, z, strength, radius });
    if (this.pendingImpulses.length > 12) {
      this.pendingImpulses.shift();
    }

    if (this.activeRipples.length >= MAX_WORLD_RIPPLES) {
      this.activeRipples.shift();
    }
    this.activeRipples.push({
      x,
      z,
      age: 0,
      maxAge: 1.65 + strength * 0.6,
      speed,
      amplitude: Math.min(1.2, strength),
    });
  }

  /**
   * Spawn a burst of ambient ocean shoreline ripples near the coastal bay (e.g. seagulls, surf, splashes).
   */
  public triggerCoastalSplash(x: number, z: number, strength = 0.75): void {
    this.addRipple(x, z, strength, 3.0, 12.0);
  }

  public update(dt: number, focusX: number, focusZ: number, coastX = 420): void {
    if (!this.enabled) return;

    const safeDt = Math.min(dt, 0.05);

    // Center the GPU ripple PDE window near the player when close to water, otherwise near the coastal bay edge
    const distToCoast = Math.hypot(focusX - coastX, focusZ);
    const targetX = distToCoast < 190 ? focusX : coastX + 15;
    const targetZ = distToCoast < 190 ? focusZ : Math.max(-240, Math.min(240, focusZ * 0.65));
    this.centerX += (targetX - this.centerX) * Math.min(1, safeDt * 2.2);
    this.centerZ += (targetZ - this.centerZ) * Math.min(1, safeDt * 2.2);

    // Automatic raindrop ripples on wet roads & coastal water when raining
    if (this.rainIntensity > 0.08) {
      this.rainTimer += safeDt;
      const interval = Math.max(0.06, 0.24 - this.rainIntensity * 0.16);
      if (this.rainTimer >= interval) {
        this.rainTimer = 0;
        const angle = Math.random() * Math.PI * 2;
        const rad = Math.random() * 26;
        const rx = focusX + Math.cos(angle) * rad;
        const rz = focusZ + Math.sin(angle) * rad;
        this.addRipple(rx, rz, 0.28 + this.rainIntensity * 0.35, 1.2, 7.5 + Math.random() * 3.5);
      }
    }

    // Step GPU 2D wave-equation PDE only when explicitly enabled on High/Ultra (or rain on medium-high)
    if (this.gpuPdeEnabled && this.rtA && this.rtB) {
      this.stepGPUWavePDE();
    }

    // Advance world-space ripple rings and upload into shared.uWorldRipples[12]
    const uniformArr = this.shared.uWorldRipples.value;
    let outIdx = 0;
    for (let i = this.activeRipples.length - 1; i >= 0; i--) {
      const r = this.activeRipples[i];
      r.age += safeDt;
      if (r.age >= r.maxAge) {
        this.activeRipples.splice(i, 1);
        continue;
      }
      if (outIdx < MAX_WORLD_RIPPLES) {
        const life = 1.0 - r.age / r.maxAge;
        const waveRadius = r.age * r.speed;
        const amp = r.amplitude * life * life;
        uniformArr[outIdx].set(r.x, r.z, waveRadius, amp);
        outIdx++;
      }
    }
    for (let i = outIdx; i < MAX_WORLD_RIPPLES; i++) {
      uniformArr[i].set(0, 0, 0, 0);
    }

    this.bindSharedUniforms();
  }

  private stepGPUWavePDE(): void {
    if (!this.rtA || !this.rtB) return;

    const half = this.simHalfSize;
    const cx = this.centerX;
    const cz = this.centerZ;

    const setImp = (u: THREE.IUniform<THREE.Vector4>, imp?: RippleImpulse) => {
      if (!imp) {
        u.value.set(-10, -10, 0.03, 0);
        return;
      }
      const uCoord = (imp.x - cx) / (half * 2) + 0.5;
      const vCoord = (imp.z - cz) / (half * 2) + 0.5;
      if (uCoord < 0.04 || uCoord > 0.96 || vCoord < 0.04 || vCoord > 0.96) {
        u.value.set(-10, -10, 0.03, 0);
        return;
      }
      u.value.set(uCoord, vCoord, Math.max(0.015, imp.radius / (half * 2)), imp.strength * 0.55);
    };

    const i0 = this.pendingImpulses.shift();
    const i1 = this.pendingImpulses.shift();
    const i2 = this.pendingImpulses.shift();
    setImp(this.simMaterial.uniforms.uImpulse, i0);
    setImp(this.simMaterial.uniforms.uImpulse2, i1);
    setImp(this.simMaterial.uniforms.uImpulse3, i2);

    const rainU = 0.15 + Math.random() * 0.7;
    const rainV = 0.15 + Math.random() * 0.7;
    this.simMaterial.uniforms.uRainDrop.value.set(rainU, rainV, 0.014, 0.35);
    this.simMaterial.uniforms.uRainStrength.value = this.rainIntensity;

    const prevTarget = this.renderer.getRenderTarget();
    const prevAutoClear = this.renderer.autoClear;

    if (!this.initialized) {
      // Save/restore the renderer's global clear state — previously the wave-field init leaked
      // a (0.5, 0.5, 0.0) clear color + alpha 0 into the main renderer permanently!
      const prevClearColor = this.renderer.getClearColor(new THREE.Color());
      const prevClearAlpha = this.renderer.getClearAlpha();
      this.renderer.setRenderTarget(this.rtA);
      this.renderer.setClearColor(new THREE.Color(0.5, 0.5, 0.0), 0.0);
      this.renderer.clear(true, false, false);
      this.renderer.setRenderTarget(this.rtB);
      this.renderer.clear(true, false, false);
      this.renderer.setClearColor(prevClearColor, prevClearAlpha);
      this.initialized = true;
    }

    const readRT = this.currentRead ?? this.rtA;
    const writeRT = readRT === this.rtA ? this.rtB : this.rtA;
    this.simMaterial.uniforms.uPrevState.value = readRT.texture;

    this.renderer.autoClear = false;
    this.renderer.setRenderTarget(writeRT);
    this.renderer.render(this.simScene, this.simCamera);
    this.renderer.autoClear = prevAutoClear;
    this.renderer.setRenderTarget(prevTarget);

    this.currentRead = writeRT;
    this.simSteps++;
  }

  public getRippleTexture(): THREE.Texture | null {
    return this.currentRead ? this.currentRead.texture : null;
  }

  public dispose(): void {
    this.releaseTargets();
    this.dummyTex.dispose();
    this.simMaterial.dispose();
    this.simMesh.geometry.dispose();
  }
}
