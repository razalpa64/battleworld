import * as THREE from 'three';

/**
 * Pooled Volumetric Smoke, Particle & Skid-Mark VFX System.
 * Upgraded with:
 * - Custom GLSL Volumetric Smoke Shader: multi-octave FBM curling billowing plumes with
 *   per-particle radius growth, swirl rotation, internal density self-shadowing, and sun-side
 *   forward scattering rim lighting (for tire drift clouds, burnout smoke, exhaust puffs, wet spray & explosions!)
 * - World-Space Heat Source Registry (`getHeatSources()`) feeding the Heat Haze Distortion Post-Processing Pass!
 * - Incandescent sparks, tracers, shockwaves, fireballs, scorch marks & persistent tire skid marks.
 */

interface SmokeParticle {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  maxAge: number;
  buoyancy: number; // positive rises, negative falls
  startSize: number;
  endSize: number;
  swirl: number;
  density: number;
  heatGlow: number; // glowing ember core for explosions / hot exhaust
  color: THREE.Color;
}

interface SparkParticle {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  maxAge: number;
  gravity: number;
  color: THREE.Color;
}

interface RegisteredHeatSource {
  worldPos: THREE.Vector3;
  radius: number;
  intensity: number;
  age: number;
  maxAge: number;
}

export interface VolumetricSmokeOptions {
  pos: THREE.Vector3;
  vel?: THREE.Vector3;
  size?: number;
  growth?: number;
  density?: number;
  buoyancy?: number;
  maxAge?: number;
  colorHex?: number;
  heatGlow?: number;
}

export interface VFXSystem {
  update: (dt: number, time?: number, sunDir?: THREE.Vector3, sunColor?: THREE.Color, windDir?: THREE.Vector2) => void;
  emitTireSmoke: (pos: THREE.Vector3, carVel: THREE.Vector3, intensity?: number) => void;
  emitVolumetricSmoke: (opts: VolumetricSmokeOptions) => void;
  emitExhaustSmoke: (pos: THREE.Vector3, backDir: THREE.Vector3, loadFactor?: number, isNitro?: boolean) => void;
  emitWaterSpray: (pos: THREE.Vector3, carVel: THREE.Vector3, wetness: number) => void;
  emitSparks: (pos: THREE.Vector3, normalDir?: THREE.Vector3, count?: number) => void;
  emitBackfire: (pos: THREE.Vector3, backDir: THREE.Vector3, registerHeat?: boolean) => void;
  emitMuzzleFlash: (pos: THREE.Vector3, dir: THREE.Vector3, scale?: number) => void;
  emitTracer: (from: THREE.Vector3, to: THREE.Vector3, colorHex?: number, duration?: number) => void;
  emitExplosion: (pos: THREE.Vector3, scale?: number) => void;
  addSkidMark: (pos: THREE.Vector3, heading: number, width?: number, opacity?: number) => void;
  addHeatSource: (pos: THREE.Vector3, radius: number, intensity: number, duration: number) => void;
  getHeatSources: () => Array<{ worldPos: THREE.Vector3; radius: number; intensity: number }>;
  setQualityScale: (scale: number) => void;
  getActiveVolumetricSmokeCount: () => number;
  dispose: () => void;
}

function makeFallbackDataTex(rgba: [number, number, number, number]): THREE.Texture {
  const t = new THREE.DataTexture(new Uint8Array(rgba), 1, 1);
  t.needsUpdate = true;
  return t;
}

function createSoftGlowTexture(inner = 'rgba(255,255,255,1)', mid = 'rgba(255,200,120,0.45)'): THREE.Texture {
  if (typeof document === 'undefined') return makeFallbackDataTex([255, 220, 150, 255]);
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  if (!ctx) return makeFallbackDataTex([255, 220, 150, 255]);
  const grad = ctx.createRadialGradient(32, 32, 1, 32, 32, 30);
  grad.addColorStop(0, inner);
  grad.addColorStop(0.32, mid);
  grad.addColorStop(0.7, 'rgba(255,140,40,0.12)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function createSkidTexture(): THREE.Texture {
  if (typeof document === 'undefined') return makeFallbackDataTex([16, 16, 20, 190]);
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 32;
  const ctx = c.getContext('2d');
  if (!ctx) return makeFallbackDataTex([16, 16, 20, 190]);
  ctx.clearRect(0, 0, 64, 32);
  ctx.fillStyle = 'rgba(14, 14, 18, 0.7)';
  ctx.fillRect(6, 2, 14, 28);
  ctx.fillRect(25, 2, 14, 28);
  ctx.fillRect(44, 2, 14, 28);
  return new THREE.CanvasTexture(c);
}

export const VolumetricSmokeShader = {
  uniforms: {
    uTime: { value: 0 },
    uPixelScale: { value: 540.0 },
    uSunDir: { value: new THREE.Vector3(0.45, 0.72, 0.35).normalize() },
    uSunColor: { value: new THREE.Color(0xfff3de) },
    uAmbientColor: { value: new THREE.Color(0x9ab6d4) },
  },
  vertexShader: /* glsl */ `
    attribute float aSize;
    attribute float aAlpha;
    attribute float aSeed;
    attribute float aAgeFrac;
    attribute float aHeatGlow;
    attribute vec3 aSmokeColor;

    uniform float uPixelScale;
    varying float vAlpha;
    varying float vSeed;
    varying float vAgeFrac;
    varying float vHeatGlow;
    varying vec3 vColor;
    varying vec3 vViewSunDir;

    uniform vec3 uSunDir;

    void main() {
      vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
      gl_Position = projectionMatrix * mvPos;
      float dist = max(0.8, -mvPos.z);
      gl_PointSize = clamp(aSize * (uPixelScale / dist), 2.0, 320.0);
      vAlpha = aAlpha;
      vSeed = aSeed;
      vAgeFrac = aAgeFrac;
      vHeatGlow = aHeatGlow;
      vColor = aSmokeColor;
      vViewSunDir = normalize((viewMatrix * vec4(uSunDir, 0.0)).xyz);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform float uTime;
    uniform vec3 uSunColor;
    uniform vec3 uAmbientColor;

    varying float vAlpha;
    varying float vSeed;
    varying float vAgeFrac;
    varying float vHeatGlow;
    varying vec3 vColor;
    varying vec3 vViewSunDir;

    float sHash(vec2 p) {
      p = fract(p * vec2(127.1, 311.7));
      p += dot(p, p + 19.19);
      return fract(p.x * p.y);
    }
    float sNoise(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(
        mix(sHash(i), sHash(i + vec2(1.0, 0.0)), u.x),
        mix(sHash(i + vec2(0.0, 1.0)), sHash(i + vec2(1.0, 1.0)), u.x),
        u.y
      );
    }
    float sFbm(vec2 p) {
      float v = 0.0;
      float a = 0.52;
      mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
      for (int i = 0; i < 4; i++) {
        v += a * sNoise(p);
        p = rot * p * 2.04 + vec2(1.7, 9.2);
        a *= 0.5;
      }
      return v;
    }

    void main() {
      vec2 uv = (gl_PointCoord - 0.5) * 2.0;
      float r2 = dot(uv, uv);
      if (r2 > 1.0 || vAlpha <= 0.004) discard;

      float angle = vSeed * 6.2831 + vAgeFrac * (vSeed - 0.5) * 1.8;
      float ca = cos(angle);
      float sa = sin(angle);
      vec2 ruv = mat2(ca, -sa, sa, ca) * uv;
      vec2 flow = ruv * 2.35 + vec2(vSeed * 17.3, -uTime * 0.45 + vAgeFrac * 1.4);

      float billow = sFbm(flow);
      float fine = sFbm(flow * 2.1 + vec2(4.2, -2.6));
      float radial = max(0.0, 1.0 - r2);
      float density = smoothstep(0.06, 0.82, radial * (0.48 + 0.92 * billow + 0.22 * fine));
      float erode = smoothstep(1.0, 0.25 + 0.35 * (1.0 - vAgeFrac), density);
      float alpha = density * erode * vAlpha;
      if (alpha < 0.006) discard;

      vec2 gradOffset = vec2(sFbm(flow + vec2(0.22, 0.0)) - billow, sFbm(flow + vec2(0.0, 0.22)) - billow);
      vec3 puffN = normalize(vec3(uv.x + gradOffset.x * 2.4, -(uv.y + gradOffset.y * 2.4), sqrt(max(0.05, 1.0 - r2 * 0.85))));
      vec3 sun2d = normalize(vec3(vViewSunDir.xy + vec2(0.001), 0.45));
      float sunScatter = clamp(dot(puffN, sun2d) * 0.5 + 0.5, 0.0, 1.0);
      float forwardSilver = pow(clamp(1.0 - radial * 0.65, 0.0, 1.0), 1.8) * (0.35 + 0.65 * sunScatter);

      vec3 shadedSmoke = vColor * mix(uAmbientColor * 0.52, uSunColor * 1.12, sunScatter * sunScatter);
      shadedSmoke += uSunColor * forwardSilver * 0.42;
      shadedSmoke = mix(shadedSmoke, vec3(1.5, 0.58, 0.12) * (0.6 + billow * 0.7), clamp(vHeatGlow * (1.0 - vAgeFrac * 1.3), 0.0, 1.0));

      gl_FragColor = vec4(shadedSmoke, clamp(alpha, 0.0, 0.92));
    }
  `,
};

export function createVFXSystem(scene: THREE.Scene): VFXSystem {
  let qualityScale = 1.0;
  let elapsedTime = 0;

  // --- 1. Volumetric FBM Curling Smoke System ---
  const SMOKE_MAX = 180;
  const smokePool: SmokeParticle[] = Array.from({ length: SMOKE_MAX }, () => ({
    active: false,
    pos: new THREE.Vector3(),
    vel: new THREE.Vector3(),
    age: 0,
    maxAge: 1.0,
    buoyancy: 0.8,
    startSize: 1.2,
    endSize: 4.2,
    swirl: Math.random(),
    density: 0.52,
    heatGlow: 0,
    color: new THREE.Color(0xe6ecf4),
  }));
  let smokeCursor = 0;

  const smokePositions = new Float32Array(SMOKE_MAX * 3);
  const smokeColors = new Float32Array(SMOKE_MAX * 3);
  const smokeSizes = new Float32Array(SMOKE_MAX);
  const smokeAlphas = new Float32Array(SMOKE_MAX);
  const smokeSeeds = new Float32Array(SMOKE_MAX);
  const smokeAgeFracs = new Float32Array(SMOKE_MAX);
  const smokeHeatGlows = new Float32Array(SMOKE_MAX);

  for (let i = 0; i < SMOKE_MAX; i++) {
    smokePositions[i * 3 + 1] = -9999;
    smokeSeeds[i] = Math.random();
  }

  const smokeGeo = new THREE.BufferGeometry();
  smokeGeo.setAttribute('position', new THREE.BufferAttribute(smokePositions, 3));
  smokeGeo.setAttribute('aSmokeColor', new THREE.BufferAttribute(smokeColors, 3));
  smokeGeo.setAttribute('aSize', new THREE.BufferAttribute(smokeSizes, 1));
  smokeGeo.setAttribute('aAlpha', new THREE.BufferAttribute(smokeAlphas, 1));
  smokeGeo.setAttribute('aSeed', new THREE.BufferAttribute(smokeSeeds, 1));
  smokeGeo.setAttribute('aAgeFrac', new THREE.BufferAttribute(smokeAgeFracs, 1));
  smokeGeo.setAttribute('aHeatGlow', new THREE.BufferAttribute(smokeHeatGlows, 1));

  const smokeMat = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.clone(VolumetricSmokeShader.uniforms),
    vertexShader: VolumetricSmokeShader.vertexShader,
    fragmentShader: VolumetricSmokeShader.fragmentShader,
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
  });
  const smokePoints = new THREE.Points(smokeGeo, smokeMat);
  smokePoints.frustumCulled = false;
  smokePoints.renderOrder = 6;
  scene.add(smokePoints);

  // --- 2. Incandescent Soft-Glow Sparks & Exhaust Backfire ---
  const SPARK_MAX = 96;
  const sparkPool: SparkParticle[] = Array.from({ length: SPARK_MAX }, () => ({
    active: false,
    pos: new THREE.Vector3(),
    vel: new THREE.Vector3(),
    age: 0,
    maxAge: 0.25,
    gravity: 14,
    color: new THREE.Color(0xffb74d),
  }));
  let sparkCursor = 0;

  const sparkPositions = new Float32Array(SPARK_MAX * 3);
  const sparkColors = new Float32Array(SPARK_MAX * 3);
  const sparkGeo = new THREE.BufferGeometry();
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPositions, 3));
  sparkGeo.setAttribute('color', new THREE.BufferAttribute(sparkColors, 3));
  const sparkTex = createSoftGlowTexture('rgba(255,255,245,1)', 'rgba(255,180,75,0.65)');
  const sparkMat = new THREE.PointsMaterial({
    map: sparkTex,
    size: 0.34,
    vertexColors: true,
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    sizeAttenuation: true,
    alphaTest: 0.01,
  });
  const sparkPoints = new THREE.Points(sparkGeo, sparkMat);
  sparkPoints.frustumCulled = false;
  scene.add(sparkPoints);

  // --- 2b. Dynamic Flash PointLight ---
  const flashLight = new THREE.PointLight(0xffa94d, 0, 48, 1.4);
  scene.add(flashLight);
  let flashTimer = 0;

  // --- 2c. Registered Heat Sources for Heat Haze Distortion ---
  const heatSources: RegisteredHeatSource[] = [];
  const readHeatOut: Array<{ worldPos: THREE.Vector3; radius: number; intensity: number }> = [];

  // --- 2d. Tracers, Shockwaves, Fireballs, Scorch Marks ---
  interface Tracer { line: THREE.Line; age: number; maxAge: number; }
  interface ShockRing { mesh: THREE.Mesh; age: number; maxAge: number; maxScale: number; }
  interface FireOrb { mesh: THREE.Mesh; age: number; maxAge: number; maxScale: number; }
  const tracers: Tracer[] = [];
  const rings: ShockRing[] = [];
  const orbs: FireOrb[] = [];
  const ringGeo = new THREE.RingGeometry(0.6, 1.0, 24);
  ringGeo.rotateX(-Math.PI / 2);
  const orbGeo = new THREE.SphereGeometry(1, 14, 12);
  const scorchGeo = new THREE.PlaneGeometry(6.5, 6.5);
  scorchGeo.rotateX(-Math.PI / 2);
  const scorchMat = new THREE.MeshBasicMaterial({
    map: makeFallbackDataTex([12, 12, 16, 195]),
    color: 0x09090b,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -5,
    polygonOffsetUnits: -5,
  });
  const scorchMeshes: THREE.Mesh[] = [];
  let maxSmokeCount = SMOKE_MAX;
  let maxSparkCount = SPARK_MAX;;

  // --- 3. Persistent Tire Skid Marks ---
  const SKID_MAX = 260;
  const skidGeo = new THREE.PlaneGeometry(1, 1);
  skidGeo.rotateX(-Math.PI / 2);
  const skidTex = createSkidTexture();
  const skidMat = new THREE.MeshBasicMaterial({
    map: skidTex,
    color: 0x0b0b0e,
    transparent: true,
    opacity: 0.58,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });
  const skidMesh = new THREE.InstancedMesh(skidGeo, skidMat, SKID_MAX);
  skidMesh.frustumCulled = false;
  skidMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
  for (let i = 0; i < SKID_MAX; i++) skidMesh.setMatrixAt(i, zeroMat);
  skidMesh.instanceMatrix.needsUpdate = true;
  scene.add(skidMesh);

  let skidCursor = 0;
  const tmpDummy = new THREE.Object3D();

  for (let i = 0; i < SPARK_MAX; i++) sparkPositions[i * 3 + 1] = -9999;

  function spawnSmoke(opts: VolumetricSmokeOptions): void {
    const p = smokePool[smokeCursor++ % SMOKE_MAX];
    p.active = true;
    p.age = 0;
    p.maxAge = opts.maxAge ?? (0.85 + Math.random() * 0.55);
    p.pos.copy(opts.pos);
    if (opts.vel) {
      p.vel.copy(opts.vel);
    } else {
      p.vel.set((Math.random() - 0.5) * 1.4, 0.9 + Math.random() * 1.0, (Math.random() - 0.5) * 1.4);
    }
    const baseSize = opts.size ?? 1.6;
    p.startSize = baseSize * (0.75 + Math.random() * 0.45);
    p.endSize = baseSize * (opts.growth ?? 2.8) * (0.85 + Math.random() * 0.35);
    p.buoyancy = opts.buoyancy ?? 0.95;
    p.density = opts.density ?? 0.55;
    p.heatGlow = opts.heatGlow ?? 0;
    p.swirl = Math.random();
    smokeSeeds[(smokeCursor - 1) % SMOKE_MAX] = Math.random();
    if (opts.colorHex !== undefined) {
      p.color.setHex(opts.colorHex);
    } else {
      const sh = 0.88 + Math.random() * 0.10;
      p.color.setRGB(sh, sh, sh + 0.02);
    }
  }

  return {
    update(dt: number, time?: number, sunDir?: THREE.Vector3, sunColor?: THREE.Color, windDir?: THREE.Vector2) {
      elapsedTime = time !== undefined ? time : elapsedTime + dt;
      smokeMat.uniforms.uTime.value = elapsedTime;
      if (sunDir) smokeMat.uniforms.uSunDir.value.copy(sunDir);
      if (sunColor) smokeMat.uniforms.uSunColor.value.copy(sunColor);

      const wx = windDir ? windDir.x * 1.4 : 0.35;
      const wz = windDir ? windDir.y * 1.4 : 0.12;

      let smokeDirty = false;
      for (let i = 0; i < SMOKE_MAX; i++) {
        const p = smokePool[i];
        if (!p.active) continue;
        p.age += dt;
        if (p.age >= p.maxAge) {
          p.active = false;
          smokePositions[i * 3 + 1] = -9999;
          smokeAlphas[i] = 0;
          smokeSizes[i] = 0;
          smokeDirty = true;
          continue;
        }
        const t = p.age / p.maxAge;
        const curlX = Math.sin(elapsedTime * 2.1 + p.swirl * 25.0) * 0.45;
        const curlZ = Math.cos(elapsedTime * 1.9 + p.swirl * 19.0) * 0.45;
        p.vel.y += p.buoyancy * dt;
        p.vel.x += (wx + curlX) * dt;
        p.vel.z += (wz + curlZ) * dt;
        p.vel.multiplyScalar(Math.max(0, 1 - dt * 1.15));
        p.pos.addScaledVector(p.vel, dt);

        const fadeIn = Math.min(1, t * 6.0);
        const fadeOut = Math.pow(1 - t, 1.55);
        const currentSize = p.startSize + (p.endSize - p.startSize) * Math.pow(t, 0.68);

        smokePositions[i * 3] = p.pos.x;
        smokePositions[i * 3 + 1] = p.pos.y;
        smokePositions[i * 3 + 2] = p.pos.z;
        smokeColors[i * 3] = p.color.r;
        smokeColors[i * 3 + 1] = p.color.g;
        smokeColors[i * 3 + 2] = p.color.b;
        smokeSizes[i] = currentSize;
        smokeAlphas[i] = p.density * fadeIn * fadeOut;
        smokeAgeFracs[i] = t;
        smokeHeatGlows[i] = p.heatGlow;
        smokeDirty = true;
      }
      if (smokeDirty) {
        smokeGeo.attributes.position.needsUpdate = true;
        smokeGeo.attributes.aSmokeColor.needsUpdate = true;
        smokeGeo.attributes.aSize.needsUpdate = true;
        smokeGeo.attributes.aAlpha.needsUpdate = true;
        smokeGeo.attributes.aSeed.needsUpdate = true;
        smokeGeo.attributes.aAgeFrac.needsUpdate = true;
        smokeGeo.attributes.aHeatGlow.needsUpdate = true;
      }

      let sparkDirty = false;
      for (let i = 0; i < SPARK_MAX; i++) {
        const p = sparkPool[i];
        if (!p.active) continue;
        p.age += dt;
        if (p.age >= p.maxAge) {
          p.active = false;
          sparkPositions[i * 3 + 1] = -9999;
          sparkDirty = true;
          continue;
        }
        p.vel.y -= p.gravity * dt;
        p.pos.addScaledVector(p.vel, dt);
        const fade = 1 - p.age / p.maxAge;
        sparkPositions[i * 3] = p.pos.x;
        sparkPositions[i * 3 + 1] = p.pos.y;
        sparkPositions[i * 3 + 2] = p.pos.z;
        sparkColors[i * 3] = p.color.r * fade;
        sparkColors[i * 3 + 1] = p.color.g * fade;
        sparkColors[i * 3 + 2] = p.color.b * fade;
        sparkDirty = true;
      }
      if (sparkDirty) {
        sparkGeo.attributes.position.needsUpdate = true;
        sparkGeo.attributes.color.needsUpdate = true;
      }

      for (let i = heatSources.length - 1; i >= 0; i--) {
        const h = heatSources[i];
        h.age += dt;
        if (h.age >= h.maxAge) {
          heatSources.splice(i, 1);
        }
      }

      if (flashTimer > 0) {
        flashTimer -= dt;
        flashLight.intensity = Math.max(0, flashTimer * 180);
      } else if (flashLight.intensity > 0) {
        flashLight.intensity = 0;
      }

      for (let i = tracers.length - 1; i >= 0; i--) {
        const tr = tracers[i];
        tr.age += dt;
        if (tr.age >= tr.maxAge) {
          scene.remove(tr.line);
          tr.line.geometry.dispose();
          (tr.line.material as THREE.Material).dispose();
          tracers.splice(i, 1);
        } else {
          (tr.line.material as THREE.LineBasicMaterial).opacity = 1 - tr.age / tr.maxAge;
        }
      }

      for (let i = rings.length - 1; i >= 0; i--) {
        const r = rings[i];
        r.age += dt;
        if (r.age >= r.maxAge) {
          scene.remove(r.mesh);
          (r.mesh.material as THREE.Material).dispose();
          rings.splice(i, 1);
        } else {
          const t = r.age / r.maxAge;
          r.mesh.scale.setScalar(0.8 + t * r.maxScale);
          (r.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.85;
        }
      }

      for (let i = orbs.length - 1; i >= 0; i--) {
        const o = orbs[i];
        o.age += dt;
        if (o.age >= o.maxAge) {
          scene.remove(o.mesh);
          (o.mesh.material as THREE.Material).dispose();
          orbs.splice(i, 1);
        } else {
          const t = o.age / o.maxAge;
          o.mesh.scale.setScalar(0.8 + Math.sin(t * Math.PI * 0.5) * o.maxScale);
          o.mesh.position.y += dt * 3.8;
          const m = o.mesh.material as THREE.MeshBasicMaterial;
          m.opacity = (1 - t) * 0.92;
          m.color.setRGB(1.0, Math.max(0.18, 0.88 - t * 0.72), Math.max(0.05, 0.45 - t * 0.45));
        }
      }
    },

    emitTireSmoke(pos: THREE.Vector3, carVel: THREE.Vector3, intensity = 1.0) {
      if (Math.random() > qualityScale) return;
      for (let k = 0; k < 2; k++) {
        const px = pos.x + (Math.random() - 0.5) * 0.42;
        const pz = pos.z + (Math.random() - 0.5) * 0.42;
        spawnSmoke({
          pos: new THREE.Vector3(px, pos.y + 0.15, pz),
          vel: new THREE.Vector3(
            carVel.x * 0.14 + (Math.random() - 0.5) * 2.2,
            0.9 + Math.random() * 1.4,
            carVel.z * 0.14 + (Math.random() - 0.5) * 2.2
          ),
          size: 1.45 + Math.random() * 0.75 * intensity,
          growth: 2.9,
          density: 0.48 * Math.min(1.2, intensity),
          buoyancy: 0.75,
          maxAge: 0.95 + Math.random() * 0.65,
          colorHex: 0xeef3fa,
        });
      }
    },

    emitVolumetricSmoke(opts: VolumetricSmokeOptions) {
      if (Math.random() > qualityScale) return;
      spawnSmoke(opts);
    },

    emitExhaustSmoke(pos: THREE.Vector3, backDir: THREE.Vector3, loadFactor = 0.5, isNitro = false) {
      if (Math.random() > qualityScale * (0.45 + loadFactor * 0.55)) return;
      spawnSmoke({
        pos: new THREE.Vector3(pos.x, pos.y + 0.05, pos.z),
        vel: new THREE.Vector3(
          backDir.x * (2.2 + loadFactor * 3.2) + (Math.random() - 0.5) * 0.45,
          0.65 + Math.random() * 0.55,
          backDir.z * (2.2 + loadFactor * 3.2) + (Math.random() - 0.5) * 0.45
        ),
        size: isNitro ? 0.95 : 0.72,
        growth: isNitro ? 3.2 : 2.4,
        density: isNitro ? 0.36 : 0.28 + loadFactor * 0.16,
        buoyancy: 1.25,
        maxAge: 0.55 + Math.random() * 0.35,
        colorHex: isNitro ? 0xb8d8ff : loadFactor > 0.75 ? 0x6f7782 : 0xcfd6df,
        heatGlow: isNitro ? 0.85 : loadFactor > 0.85 ? 0.25 : 0,
      });
    },

    emitWaterSpray(pos: THREE.Vector3, carVel: THREE.Vector3, wetness: number) {
      if (wetness < 0.25 || Math.random() > qualityScale * wetness) return;
      spawnSmoke({
        pos: new THREE.Vector3(pos.x, pos.y + 0.12, pos.z),
        vel: new THREE.Vector3(
          carVel.x * 0.2 + (Math.random() - 0.5) * 2.4,
          1.3 + Math.random() * 1.8,
          carVel.z * 0.2 + (Math.random() - 0.5) * 2.4
        ),
        size: 1.15,
        growth: 2.2,
        density: 0.36 * wetness,
        buoyancy: -2.4,
        maxAge: 0.4 + Math.random() * 0.22,
        colorHex: 0xcbe4ff,
      });
    },

    emitSparks(pos: THREE.Vector3, normalDir?: THREE.Vector3, count = 10) {
      const n = Math.max(3, Math.round(count * qualityScale));
      for (let i = 0; i < n; i++) {
        const p = sparkPool[sparkCursor++ % SPARK_MAX];
        p.active = true;
        p.age = 0;
        p.maxAge = 0.18 + Math.random() * 0.2;
        p.pos.copy(pos);
        const nx = normalDir ? normalDir.x : 0;
        const ny = normalDir ? Math.max(0.3, normalDir.y) : 0.65;
        const nz = normalDir ? normalDir.z : 0;
        p.vel.set(
          nx * 3.5 + (Math.random() - 0.5) * 7.5,
          ny * 3.5 + Math.random() * 4.5,
          nz * 3.5 + (Math.random() - 0.5) * 7.5
        );
        p.gravity = 15;
        p.color.setRGB(1.0, 0.68 + Math.random() * 0.26, 0.24);
      }
    },

    emitBackfire(pos: THREE.Vector3, backDir: THREE.Vector3, registerHeat = true) {
      for (let i = 0; i < 5; i++) {
        const p = sparkPool[sparkCursor++ % SPARK_MAX];
        p.active = true;
        p.age = 0;
        p.maxAge = 0.09 + Math.random() * 0.06;
        p.pos.copy(pos);
        p.vel.set(
          backDir.x * (3.8 + Math.random() * 4.0) + (Math.random() - 0.5) * 0.45,
          0.12 + Math.random() * 0.3,
          backDir.z * (3.8 + Math.random() * 4.0) + (Math.random() - 0.5) * 0.45
        );
        p.gravity = 1.0;
        p.color.setRGB(1.0, 0.6 + Math.random() * 0.3, 0.2);
      }
      if (registerHeat) {
        if (heatSources.length >= 8) heatSources.shift();
        heatSources.push({
          worldPos: pos.clone().add(new THREE.Vector3(backDir.x * 1.2, 0.45, backDir.z * 1.2)),
          radius: 2.6,
          intensity: 1.25,
          age: 0,
          maxAge: 0.55,
        });
      }
    },

    emitMuzzleFlash(pos: THREE.Vector3, dir: THREE.Vector3, scale = 1.0) {
      flashLight.position.copy(pos);
      flashLight.color.setHex(0xffcb6b);
      flashLight.distance = 22 * scale;
      flashTimer = 0.065;
      flashLight.intensity = 18 * scale;
      for (let i = 0; i < Math.round(5 * scale); i++) {
        const p = sparkPool[sparkCursor++ % SPARK_MAX];
        p.active = true;
        p.age = 0;
        p.maxAge = 0.09 + Math.random() * 0.06;
        p.pos.copy(pos);
        p.vel.set(
          dir.x * (6 + Math.random() * 8) + (Math.random() - 0.5) * 2.2,
          dir.y * (6 + Math.random() * 8) + (Math.random() - 0.5) * 2.2,
          dir.z * (6 + Math.random() * 8) + (Math.random() - 0.5) * 2.2
        );
        p.gravity = 2.0;
        p.color.setRGB(1.0, 0.82, 0.35);
      }
      if (scale >= 1.1) {
        if (heatSources.length >= 8) heatSources.shift();
        heatSources.push({
          worldPos: pos.clone().addScaledVector(dir, 0.8),
          radius: 2.2 * scale,
          intensity: 0.9,
          age: 0,
          maxAge: 0.32,
        });
      }
    },

    emitTracer(from: THREE.Vector3, to: THREE.Vector3, colorHex = 0xffe08a, duration = 0.075) {
      if (tracers.length >= 20) {
        const oldest = tracers.shift()!;
        scene.remove(oldest.line);
        oldest.line.geometry.dispose();
        (oldest.line.material as THREE.Material).dispose();
      }
      const geo = new THREE.BufferGeometry().setFromPoints([from.clone(), to.clone()]);
      const mat = new THREE.LineBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const line = new THREE.Line(geo, mat);
      line.frustumCulled = false;
      scene.add(line);
      tracers.push({ line, age: 0, maxAge: duration });
    },

    emitExplosion(pos: THREE.Vector3, scale = 1.0) {
      const allowDynamicLight = qualityScale > 0.35;
      flashLight.visible = allowDynamicLight;
      if (allowDynamicLight) {
        flashLight.position.set(pos.x, pos.y + 2.5, pos.z);
        flashLight.color.setHex(0xff8c2b);
        flashLight.distance = 62 * scale;
        flashTimer = 0.38;
        flashLight.intensity = 68 * scale;
      } else {
        flashTimer = 0;
        flashLight.intensity = 0;
      }

      if (heatSources.length >= 6) heatSources.shift();
      heatSources.push({
        worldPos: new THREE.Vector3(pos.x, pos.y + 1.8, pos.z),
        radius: 8.5 * scale,
        intensity: 2.4 * scale,
        age: 0,
        maxAge: 1.6,
      });

      const sc = new THREE.Mesh(scorchGeo, scorchMat);
      sc.position.set(pos.x, pos.y + 0.14, pos.z);
      sc.scale.setScalar(scale * (0.85 + Math.random() * 0.4));
      scene.add(sc);
      scorchMeshes.push(sc);
      const maxScorch = qualityScale <= 0.4 ? 4 : 10;
      if (scorchMeshes.length > maxScorch) {
        const old = scorchMeshes.shift()!;
        scene.remove(old);
      }

      if (rings.length >= 8) {
        const oldest = rings.shift()!;
        scene.remove(oldest.mesh);
        (oldest.mesh.material as THREE.Material).dispose();
      }
      const rm = new THREE.Mesh(
        ringGeo,
        new THREE.MeshBasicMaterial({
          color: 0xffd27d,
          transparent: true,
          opacity: 0.85,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      rm.position.set(pos.x, pos.y + 0.35, pos.z);
      scene.add(rm);
      rings.push({ mesh: rm, age: 0, maxAge: 0.55, maxScale: 16 * scale });

      const orbCount = qualityScale <= 0.4 ? 1 : 2;
      for (let k = 0; k < orbCount; k++) {
        if (orbs.length >= 10) {
          const oldest = orbs.shift()!;
          scene.remove(oldest.mesh);
          (oldest.mesh.material as THREE.Material).dispose();
        }
        const om = new THREE.Mesh(
          orbGeo,
          new THREE.MeshBasicMaterial({
            color: k === 0 ? 0xffffff : 0xff6b00,
            transparent: true,
            opacity: 0.92,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          })
        );
        om.position.set(pos.x + (k - 0.5) * 0.8, pos.y + 1.0 + k * 0.9, pos.z);
        scene.add(om);
        orbs.push({ mesh: om, age: 0, maxAge: 0.48 + k * 0.25, maxScale: (5.2 + k * 2.4) * scale });
      }

      const smokeBurst = Math.max(6, Math.round(26 * qualityScale));
      for (let i = 0; i < smokeBurst; i++) {
        const isDark = i % 3 !== 0;
        spawnSmoke({
          pos: new THREE.Vector3(
            pos.x + (Math.random() - 0.5) * 3.4 * scale,
            pos.y + 0.9 + Math.random() * 2.4 * scale,
            pos.z + (Math.random() - 0.5) * 3.4 * scale
          ),
          vel: new THREE.Vector3(
            (Math.random() - 0.5) * 6.8 * scale,
            4.4 + Math.random() * 7.8 * scale,
            (Math.random() - 0.5) * 6.8 * scale
          ),
          size: (3.2 + Math.random() * 2.4) * scale,
          growth: 2.6,
          density: 0.72,
          buoyancy: 1.45,
          maxAge: 1.6 + Math.random() * 1.2,
          colorHex: isDark ? 0x2b2e34 : 0x56514d,
          heatGlow: i < 8 ? 0.95 : 0.15,
        });
      }

      const sparkBurst = Math.max(8, Math.round(36 * qualityScale));
      for (let i = 0; i < sparkBurst; i++) {
        const p = sparkPool[sparkCursor++ % maxSparkCount];
        p.active = true;
        p.age = 0;
        p.maxAge = 0.45 + Math.random() * 0.55;
        p.pos.set(pos.x, pos.y + 1.0, pos.z);
        const a = Math.random() * Math.PI * 2;
        const spd = (8 + Math.random() * 16) * scale;
        p.vel.set(Math.cos(a) * spd, 6 + Math.random() * 14 * scale, Math.sin(a) * spd);
        p.gravity = 19;
        p.color.setRGB(1.0, 0.58 + Math.random() * 0.38, 0.14);
      }
    },

    addSkidMark(pos: THREE.Vector3, heading: number, width = 0.32) {
      const idx = skidCursor++ % SKID_MAX;
      tmpDummy.position.set(pos.x, pos.y + 0.045, pos.z);
      tmpDummy.rotation.set(0, heading, 0);
      tmpDummy.scale.set(width, 1, 0.95);
      tmpDummy.updateMatrix();
      skidMesh.setMatrixAt(idx, tmpDummy.matrix);
      skidMesh.instanceMatrix.needsUpdate = true;
    },

    addHeatSource(pos: THREE.Vector3, radius: number, intensity: number, duration: number) {
      if (heatSources.length >= 8) heatSources.shift();
      heatSources.push({
        worldPos: pos.clone(),
        radius,
        intensity,
        age: 0,
        maxAge: duration,
      });
    },

    getHeatSources() {
      readHeatOut.length = 0;
      for (let i = 0; i < heatSources.length; i++) {
        const h = heatSources[i];
        const fade = Math.pow(Math.max(0, 1 - h.age / h.maxAge), 0.7);
        if (fade <= 0.02) continue;
        readHeatOut.push({
          worldPos: h.worldPos,
          radius: h.radius * (1 + h.age * 0.35),
          intensity: h.intensity * fade,
        });
      }
      return readHeatOut;
    },

    setQualityScale(scale: number) {
      qualityScale = Math.max(0.2, Math.min(1, scale));
      maxSmokeCount = Math.max(36, Math.round(SMOKE_MAX * qualityScale));
      maxSparkCount = Math.max(28, Math.round(SPARK_MAX * qualityScale));
      smokeGeo.setDrawRange(0, maxSmokeCount);
      sparkGeo.setDrawRange(0, maxSparkCount);
      flashLight.visible = qualityScale > 0.35;
      if (!flashLight.visible) {
        flashTimer = 0;
        flashLight.intensity = 0;
      }
    },

    getActiveVolumetricSmokeCount() {
      let c = 0;
      for (let i = 0; i < SMOKE_MAX; i++) if (smokePool[i].active) c++;
      return c;
    },

    dispose() {
      smokeGeo.dispose();
      smokeMat.dispose();
      sparkGeo.dispose();
      sparkMat.dispose();
      sparkTex.dispose();
      skidGeo.dispose();
      skidMat.dispose();
      skidTex.dispose();
      ringGeo.dispose();
      orbGeo.dispose();
      scorchGeo.dispose();
      scorchMat.dispose();
      scorchMeshes.forEach((m) => scene.remove(m));
      tracers.forEach((t) => scene.remove(t.line));
      rings.forEach((r) => scene.remove(r.mesh));
      orbs.forEach((o) => scene.remove(o.mesh));
      scene.remove(smokePoints, sparkPoints, skidMesh, flashLight);
    },
  };
}
