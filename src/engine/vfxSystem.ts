import * as THREE from 'three';

/**
 * Pooled Particle & Skid-Mark VFX System.
 * Inspired by Effekseer (MIT License) particle pooling & emitter concepts,
 * implemented natively in Three.js for zero extra WASM overhead and 60 FPS performance.
 *
 * Includes:
 * - Instanced drift / burnout tire smoke
 * - Persistent fading asphalt tire skid marks
 * - Wet-weather water spray behind tires
 * - Collision metal/concrete sparks
 * - Exhaust backfire / nitro burst sparks
 */

interface Particle {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  maxAge: number;
  sizeStart: number;
  sizeEnd: number;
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

function createSoftSmokeTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
  grad.addColorStop(0, 'rgba(255,255,255,0.85)');
  grad.addColorStop(0.5, 'rgba(235,240,248,0.4)');
  grad.addColorStop(1, 'rgba(220,228,238,0)');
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
  ctx.fillStyle = 'rgba(18, 18, 22, 0.0)';
  ctx.fillRect(0, 0, 64, 32);
  // Subtle rubber tread streaks
  ctx.fillStyle = 'rgba(18, 18, 22, 0.72)';
  ctx.fillRect(4, 2, 16, 28);
  ctx.fillRect(24, 2, 16, 28);
  ctx.fillRect(44, 2, 16, 28);
  const t = new THREE.CanvasTexture(c);
  return t;
}

export function createVFXSystem(scene: THREE.Scene): VFXSystem {
  let qualityScale = 1.0;

  // --- 1. Pooled Smoke / Spray / Sparks via Points (single draw call each!) ---
  const SMOKE_MAX = 180;
  const smokePool: Particle[] = Array.from({ length: SMOKE_MAX }, () => ({
    active: false,
    pos: new THREE.Vector3(),
    vel: new THREE.Vector3(),
    age: 0,
    maxAge: 1,
    sizeStart: 0.5,
    sizeEnd: 2.0,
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
    size: 2.4,
    vertexColors: true,
    transparent: true,
    opacity: 0.5,
    depthWrite: false,
    sizeAttenuation: true,
  });
  const smokePoints = new THREE.Points(smokeGeo, smokeMat);
  smokePoints.frustumCulled = false;
  scene.add(smokePoints);

  // --- 2. Sparks / Backfire (Additive single draw call) ---
  const SPARK_MAX = 96;
  const sparkPool: Particle[] = Array.from({ length: SPARK_MAX }, () => ({
    active: false,
    pos: new THREE.Vector3(),
    vel: new THREE.Vector3(),
    age: 0,
    maxAge: 0.4,
    sizeStart: 0.25,
    sizeEnd: 0.05,
    gravity: 15,
    color: new THREE.Color(0xffb74d),
  }));
  let sparkCursor = 0;

  const sparkPositions = new Float32Array(SPARK_MAX * 3);
  const sparkColors = new Float32Array(SPARK_MAX * 3);
  const sparkGeo = new THREE.BufferGeometry();
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPositions, 3));
  sparkGeo.setAttribute('color', new THREE.BufferAttribute(sparkColors, 3));
  const sparkMat = new THREE.PointsMaterial({
    size: 0.45,
    vertexColors: true,
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    sizeAttenuation: true,
  });
  const sparkPoints = new THREE.Points(sparkGeo, sparkMat);
  sparkPoints.frustumCulled = false;
  scene.add(sparkPoints);

  // --- 3. Persistent Tire Skid Marks (InstancedMesh ring buffer, single draw call!) ---
  const SKID_MAX = 280;
  const skidGeo = new THREE.PlaneGeometry(1, 1);
  skidGeo.rotateX(-Math.PI / 2);
  const skidTex = createSkidTexture();
  const skidMat = new THREE.MeshBasicMaterial({
    map: skidTex,
    color: 0x0b0b0e,
    transparent: true,
    opacity: 0.62,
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
  const lastSkidPos: THREE.Vector3[] = [];
  void lastSkidPos;

  // Hide inactive points far below world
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
        p.vel.multiplyScalar(Math.max(0, 1 - dt * 1.4));
        p.pos.addScaledVector(p.vel, dt);
        const fade = 1 - p.age / p.maxAge;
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
      p.pos.x += (Math.random() - 0.5) * 0.3;
      p.pos.z += (Math.random() - 0.5) * 0.3;
      p.vel.set(
        carVel.x * 0.1 + (Math.random() - 0.5) * 1.6,
        1.1 + Math.random() * 1.4,
        carVel.z * 0.1 + (Math.random() - 0.5) * 1.6
      );
      p.gravity = -0.8;
      const shade = 0.82 + Math.random() * 0.16;
      p.color.setRGB(shade * intensity, shade * intensity, (shade + 0.02) * intensity);
    },

    emitWaterSpray(pos: THREE.Vector3, carVel: THREE.Vector3, wetness: number) {
      if (wetness < 0.25 || Math.random() > qualityScale * wetness) return;
      const p = smokePool[smokeCursor++ % SMOKE_MAX];
      p.active = true;
      p.age = 0;
      p.maxAge = 0.35 + Math.random() * 0.2;
      p.pos.copy(pos);
      p.vel.set(
        carVel.x * 0.18 + (Math.random() - 0.5) * 2.2,
        1.5 + Math.random() * 1.8,
        carVel.z * 0.18 + (Math.random() - 0.5) * 2.2
      );
      p.gravity = 4.5;
      p.color.setRGB(0.75, 0.86, 0.96);
    },

    emitSparks(pos: THREE.Vector3, normalDir?: THREE.Vector3, count = 12) {
      const n = Math.max(3, Math.round(count * qualityScale));
      for (let i = 0; i < n; i++) {
        const p = sparkPool[sparkCursor++ % SPARK_MAX];
        p.active = true;
        p.age = 0;
        p.maxAge = 0.22 + Math.random() * 0.28;
        p.pos.copy(pos);
        const nx = normalDir ? normalDir.x : 0;
        const ny = normalDir ? Math.max(0.3, normalDir.y) : 0.7;
        const nz = normalDir ? normalDir.z : 0;
        p.vel.set(
          nx * 4 + (Math.random() - 0.5) * 9,
          ny * 4 + Math.random() * 6,
          nz * 4 + (Math.random() - 0.5) * 9
        );
        p.gravity = 16;
        p.color.setRGB(1.0, 0.65 + Math.random() * 0.3, 0.2);
      }
    },

    emitBackfire(pos: THREE.Vector3, backDir: THREE.Vector3) {
      for (let i = 0; i < 6; i++) {
        const p = sparkPool[sparkCursor++ % SPARK_MAX];
        p.active = true;
        p.age = 0;
        p.maxAge = 0.1 + Math.random() * 0.08;
        p.pos.copy(pos);
        p.vel.set(
          backDir.x * (5 + Math.random() * 5) + (Math.random() - 0.5) * 1.4,
          0.4 + Math.random() * 0.8,
          backDir.z * (5 + Math.random() * 5) + (Math.random() - 0.5) * 1.4
        );
        p.gravity = 2.0;
        p.color.setRGB(1.0, 0.55 + Math.random() * 0.35, 0.15);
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
      skidGeo.dispose();
      skidMat.dispose();
      skidTex.dispose();
      scene.remove(smokePoints, sparkPoints, skidMesh);
    },
  };
}
