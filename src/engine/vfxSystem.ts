import * as THREE from 'three';

/**
 * Pooled Particle & Skid-Mark VFX System.
 * Inspired by Effekseer (MIT License) particle pooling & emitter concepts.
 * EVERY PointsMaterial uses a soft procedural radial alpha texture — ZERO blocky squares!
 */

interface Particle {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  maxAge: number;
  gravity: number;
  color: THREE.Color;
}

export interface VFXSystem {
  update: (dt: number) => void;
  emitTireSmoke: (pos: THREE.Vector3, carVel: THREE.Vector3, intensity?: number) => void;
  emitWaterSpray: (pos: THREE.Vector3, carVel: THREE.Vector3, wetness: number) => void;
  emitSparks: (pos: THREE.Vector3, normalDir?: THREE.Vector3, count?: number) => void;
  emitBackfire: (pos: THREE.Vector3, backDir: THREE.Vector3) => void;
  addSkidMark: (pos: THREE.Vector3, heading: number, width?: number, opacity?: number) => void;
  setQualityScale: (scale: number) => void;
  dispose: () => void;
}

function createSoftGlowTexture(inner = 'rgba(255,255,255,1)', mid = 'rgba(255,200,120,0.45)'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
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

function createSoftSmokeTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(245,248,252,0.55)');
  grad.addColorStop(0.45, 'rgba(220,228,238,0.28)');
  grad.addColorStop(0.8, 'rgba(200,210,225,0.08)');
  grad.addColorStop(1, 'rgba(200,210,225,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function createSkidTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 32;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 64, 32);
  ctx.fillStyle = 'rgba(14, 14, 18, 0.7)';
  ctx.fillRect(6, 2, 14, 28);
  ctx.fillRect(25, 2, 14, 28);
  ctx.fillRect(44, 2, 14, 28);
  return new THREE.CanvasTexture(c);
}

export function createVFXSystem(scene: THREE.Scene): VFXSystem {
  let qualityScale = 1.0;

  // --- 1. Soft Volumetric Drift Smoke & Water Spray ---
  const SMOKE_MAX = 160;
  const smokePool: Particle[] = Array.from({ length: SMOKE_MAX }, () => ({
    active: false,
    pos: new THREE.Vector3(),
    vel: new THREE.Vector3(),
    age: 0,
    maxAge: 1,
    gravity: -0.6,
    color: new THREE.Color(0xe2e8f0),
  }));
  let smokeCursor = 0;

  const smokePositions = new Float32Array(SMOKE_MAX * 3);
  const smokeColors = new Float32Array(SMOKE_MAX * 3);
  const smokeGeo = new THREE.BufferGeometry();
  smokeGeo.setAttribute('position', new THREE.BufferAttribute(smokePositions, 3));
  smokeGeo.setAttribute('color', new THREE.BufferAttribute(smokeColors, 3));
  const smokeTex = createSoftSmokeTexture();
  const smokeMat = new THREE.PointsMaterial({
    map: smokeTex,
    size: 2.6,
    vertexColors: true,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
    sizeAttenuation: true,
    alphaTest: 0.01,
  });
  const smokePoints = new THREE.Points(smokeGeo, smokeMat);
  smokePoints.frustumCulled = false;
  scene.add(smokePoints);

  // --- 2. Incandescent Soft-Glow Sparks & Exhaust Backfire (ZERO squares!) ---
  const SPARK_MAX = 96;
  const sparkPool: Particle[] = Array.from({ length: SPARK_MAX }, () => ({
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

  // --- 3. Persistent Tire Skid Marks (InstancedMesh ring buffer) ---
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

  for (let i = 0; i < SMOKE_MAX; i++) smokePositions[i * 3 + 1] = -9999;
  for (let i = 0; i < SPARK_MAX; i++) sparkPositions[i * 3 + 1] = -9999;

  return {
    update(dt: number) {
      let smokeDirty = false;
      for (let i = 0; i < SMOKE_MAX; i++) {
        const p = smokePool[i];
        if (!p.active) continue;
        p.age += dt;
        if (p.age >= p.maxAge) {
          p.active = false;
          smokePositions[i * 3 + 1] = -9999;
          smokeDirty = true;
          continue;
        }
        p.vel.y -= p.gravity * dt;
        p.vel.multiplyScalar(Math.max(0, 1 - dt * 1.6));
        p.pos.addScaledVector(p.vel, dt);
        const fade = Math.pow(1 - p.age / p.maxAge, 1.4);
        smokePositions[i * 3] = p.pos.x;
        smokePositions[i * 3 + 1] = p.pos.y;
        smokePositions[i * 3 + 2] = p.pos.z;
        smokeColors[i * 3] = p.color.r * fade;
        smokeColors[i * 3 + 1] = p.color.g * fade;
        smokeColors[i * 3 + 2] = p.color.b * fade;
        smokeDirty = true;
      }
      if (smokeDirty) {
        smokeGeo.attributes.position.needsUpdate = true;
        smokeGeo.attributes.color.needsUpdate = true;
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
    },

    emitTireSmoke(pos: THREE.Vector3, carVel: THREE.Vector3, intensity = 1.0) {
      if (Math.random() > qualityScale) return;
      const p = smokePool[smokeCursor++ % SMOKE_MAX];
      p.active = true;
      p.age = 0;
      p.maxAge = 0.65 + Math.random() * 0.45;
      p.pos.copy(pos);
      p.pos.x += (Math.random() - 0.5) * 0.28;
      p.pos.z += (Math.random() - 0.5) * 0.28;
      p.vel.set(
        carVel.x * 0.12 + (Math.random() - 0.5) * 1.4,
        0.9 + Math.random() * 1.1,
        carVel.z * 0.12 + (Math.random() - 0.5) * 1.4
      );
      p.gravity = -0.6;
      const shade = 0.85 + Math.random() * 0.12;
      p.color.setRGB(shade * intensity, shade * intensity, (shade + 0.02) * intensity);
    },

    emitWaterSpray(pos: THREE.Vector3, carVel: THREE.Vector3, wetness: number) {
      if (wetness < 0.25 || Math.random() > qualityScale * wetness) return;
      const p = smokePool[smokeCursor++ % SMOKE_MAX];
      p.active = true;
      p.age = 0;
      p.maxAge = 0.32 + Math.random() * 0.18;
      p.pos.copy(pos);
      p.vel.set(
        carVel.x * 0.18 + (Math.random() - 0.5) * 2.0,
        1.2 + Math.random() * 1.6,
        carVel.z * 0.18 + (Math.random() - 0.5) * 2.0
      );
      p.gravity = 4.2;
      p.color.setRGB(0.76, 0.88, 0.98);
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

    emitBackfire(pos: THREE.Vector3, backDir: THREE.Vector3) {
      // Crisp, tight incandescent exhaust pop strictly at the exhaust pipe tips
      for (let i = 0; i < 4; i++) {
        const p = sparkPool[sparkCursor++ % SPARK_MAX];
        p.active = true;
        p.age = 0;
        p.maxAge = 0.08 + Math.random() * 0.06;
        p.pos.copy(pos);
        p.vel.set(
          backDir.x * (3.5 + Math.random() * 3.5) + (Math.random() - 0.5) * 0.45,
          0.1 + Math.random() * 0.25,
          backDir.z * (3.5 + Math.random() * 3.5) + (Math.random() - 0.5) * 0.45
        );
        p.gravity = 1.0;
        p.color.setRGB(1.0, 0.58 + Math.random() * 0.3, 0.2);
      }
    },

    addSkidMark(pos: THREE.Vector3, heading: number, width = 0.32, _opacity = 0.6) {
      const idx = skidCursor++ % SKID_MAX;
      tmpDummy.position.set(pos.x, pos.y + 0.045, pos.z);
      tmpDummy.rotation.set(0, heading, 0);
      tmpDummy.scale.set(width, 1, 0.95);
      tmpDummy.updateMatrix();
      skidMesh.setMatrixAt(idx, tmpDummy.matrix);
      skidMesh.instanceMatrix.needsUpdate = true;
    },

    setQualityScale(scale: number) {
      qualityScale = Math.max(0.25, Math.min(1, scale));
    },

    dispose() {
      smokeGeo.dispose();
      smokeMat.dispose();
      smokeTex.dispose();
      sparkGeo.dispose();
      sparkMat.dispose();
      sparkTex.dispose();
      skidGeo.dispose();
      skidMat.dispose();
      skidTex.dispose();
      scene.remove(smokePoints, sparkPoints, skidMesh);
    },
  };
}
