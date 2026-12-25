import * as THREE from 'three';

export type AnimeVfxQualityTier = 'low' | 'medium' | 'high';
const _UP_DIR = new THREE.Vector3(0, 1, 0);

export type AnimeParticlePreset =
  | 'spark_burst'
  | 'heavy_impact'
  | 'parry_clash'
  | 'slash_crescent'
  | 'shockwave_ring'
  | 'dodge_afterimage'
  | 'spirit_nova'
  | 'rift_swirl'
  | 'muzzle_star'
  | 'level_pillar';

interface ActiveSpark {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  size: number;
  color: THREE.Color;
  gravity: number;
  drag: number;
}

interface ActiveRing {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  active: boolean;
  life: number;
  maxLife: number;
  startScale: number;
  endScale: number;
  vertical: boolean;
  spin: number;
}

interface ActiveCrescent {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  active: boolean;
  life: number;
  maxLife: number;
  startRot: number;
  arcAngle: number;
}

interface ActiveGhost {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  active: boolean;
  life: number;
  maxLife: number;
}

/**
 * Effekseer-Inspired Reusable Anime Particle & Geometry Emitter Engine.
 * Uses fixed-size Object3D pools (zero per-frame allocations) for ultra-smooth 60 FPS
 * bursts, expanding anime shockwave rings, luminous slash crescents, dodge afterimages,
 * rift portal swirls, and directional impact sparks.
 */
export class EffekseerAnimeEmitter {
  public readonly root = new THREE.Group();
  private readonly maxSparks = 140;
  private qualityTier: AnimeVfxQualityTier = 'high';
  private sparkLimit = 140;
  private ringLimit = 10;
  private crescentLimit = 8;
  private ghostLimit = 6;
  private burstDensityScale = 1.0;
  private sparks: ActiveSpark[] = [];
  private sparkMesh: THREE.InstancedMesh;
  private rings: ActiveRing[] = [];
  private crescents: ActiveCrescent[] = [];
  private ghosts: ActiveGhost[] = [];

  private tmpDummy = new THREE.Object3D();
  private tmpColor = new THREE.Color();

  constructor() {
    this.root.name = 'EffekseerAnimeEmitterRoot';

    // 1. Instanced Glowing Sparks (1 draw call for all active sparks!)
    const sparkGeo = new THREE.OctahedronGeometry(0.11, 0);
    const sparkMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.sparkMesh = new THREE.InstancedMesh(sparkGeo, sparkMat, this.maxSparks);
    this.sparkMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.sparkMesh.frustumCulled = false;
    this.root.add(this.sparkMesh);

    for (let i = 0; i < this.maxSparks; i++) {
      this.sparks.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        life: 0,
        maxLife: 0.3,
        size: 1,
        color: new THREE.Color(0x38bdf8),
        gravity: 0,
        drag: 2,
      });
      this.tmpDummy.scale.set(0, 0, 0);
      this.tmpDummy.updateMatrix();
      this.sparkMesh.setMatrixAt(i, this.tmpDummy.matrix);
      this.sparkMesh.setColorAt(i, new THREE.Color(0x000000));
    }
    this.sparkMesh.instanceMatrix.needsUpdate = true;
    if (this.sparkMesh.instanceColor) this.sparkMesh.instanceColor.needsUpdate = true;

    // 2. Pooled Expanding Shockwave Rings (10 slots)
    const ringGeo = new THREE.RingGeometry(0.68, 1.0, 28);
    for (let i = 0; i < 10; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(ringGeo, mat);
      mesh.visible = false;
      this.root.add(mesh);
      this.rings.push({
        mesh,
        mat,
        active: false,
        life: 0,
        maxLife: 0.35,
        startScale: 0.4,
        endScale: 3.5,
        vertical: false,
        spin: 0,
      });
    }

    // 3. Pooled Luminous Anime Slash Crescents (8 slots)
    const crescentGeo = new THREE.RingGeometry(0.65, 1.08, 24, 1, -Math.PI * 0.42, Math.PI * 0.84);
    for (let i = 0; i < 8; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xf43f5e,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(crescentGeo, mat);
      mesh.visible = false;
      this.root.add(mesh);
      this.crescents.push({
        mesh,
        mat,
        active: false,
        life: 0,
        maxLife: 0.22,
        startRot: 0,
        arcAngle: 1.4,
      });
    }

    // 4. Pooled Dodge Afterimage Ghosts (6 slots)
    const ghostGeo = new THREE.CapsuleGeometry(0.34, 1.05, 4, 10);
    for (let i = 0; i < 6; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0,
        wireframe: false,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(ghostGeo, mat);
      mesh.visible = false;
      this.root.add(mesh);
      this.ghosts.push({
        mesh,
        mat,
        active: false,
        life: 0,
        maxLife: 0.24,
      });
    }
  }

  public setQualityTier(tier: AnimeVfxQualityTier): void {
    this.qualityTier = tier;
    if (tier === 'low') {
      this.sparkLimit = 48;
      this.ringLimit = 4;
      this.crescentLimit = 3;
      this.ghostLimit = 2;
      this.burstDensityScale = 0.45;
    } else if (tier === 'medium') {
      this.sparkLimit = 90;
      this.ringLimit = 7;
      this.crescentLimit = 5;
      this.ghostLimit = 4;
      this.burstDensityScale = 0.72;
    } else {
      this.sparkLimit = this.maxSparks;
      this.ringLimit = 10;
      this.crescentLimit = 8;
      this.ghostLimit = 6;
      this.burstDensityScale = 1.0;
    }
  }

  public getQualityTier(): AnimeVfxQualityTier {
    return this.qualityTier;
  }

  public getActiveCount(): number {
    let count = 0;
    for (let i = 0; i < this.sparks.length; i++) if (this.sparks[i].active) count++;
    for (let i = 0; i < this.rings.length; i++) if (this.rings[i].active) count++;
    for (let i = 0; i < this.crescents.length; i++) if (this.crescents[i].active) count++;
    for (let i = 0; i < this.ghosts.length; i++) if (this.ghosts[i].active) count++;
    return count;
  }

  public getPoolCapacity(): number {
    return this.sparks.length + this.rings.length + this.crescents.length + this.ghosts.length;
  }

  public emitBurst(
    preset: AnimeParticlePreset,
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    colorHex: number,
    scale = 1.0,
    intensityMult = 1.0
  ): void {
    const countScale = Math.max(0.25, Math.min(1.5, intensityMult)) * this.burstDensityScale;
    switch (preset) {
      case 'spark_burst':
        this.spawnSparks(origin, dir, colorHex, Math.max(3, Math.round(10 * countScale)), 8.5 * scale, 0.24, 0.85);
        this.spawnRing(origin, colorHex, 0.35 * scale, 1.65 * scale, true, 0.22);
        break;
      case 'heavy_impact':
        this.spawnSparks(origin, dir, colorHex, Math.max(5, Math.round(20 * countScale)), 12.5 * scale, 0.36, 1.25);
        this.spawnRing(origin, colorHex, 0.55 * scale, 3.2 * scale, true, 0.32);
        this.spawnGroundShock(origin, colorHex, 0.5 * scale, 4.4 * scale, 0.42);
        break;
      case 'parry_clash':
        this.spawnSparks(origin, dir, 0xffffff, Math.max(6, Math.round(22 * countScale)), 15.0 * scale, 0.32, 1.35);
        this.spawnSparks(origin, dir, colorHex, Math.max(3, Math.round(12 * countScale)), 10.0 * scale, 0.38, 1.1);
        this.spawnRing(origin, 0xfef08a, 0.4 * scale, 3.6 * scale, true, 0.28);
        this.spawnRing(origin, colorHex, 0.6 * scale, 4.5 * scale, false, 0.34);
        break;
      case 'slash_crescent':
        this.spawnSparks(origin, dir, colorHex, Math.max(3, Math.round(9 * countScale)), 9.0 * scale, 0.22, 0.9);
        this.spawnCrescent(origin, dir, colorHex, 1.65 * scale, 0.22, 1.5);
        break;
      case 'shockwave_ring':
        this.spawnGroundShock(origin, colorHex, 0.5 * scale, 5.4 * scale, 0.45);
        this.spawnSparks(origin, _UP_DIR, colorHex, Math.max(5, Math.round(18 * countScale)), 11.0 * scale, 0.4, 1.15);
        break;
      case 'dodge_afterimage':
        this.spawnAfterimage(origin, colorHex, scale);
        break;
      case 'spirit_nova':
        this.spawnSparks(origin, _UP_DIR, colorHex, Math.max(6, Math.round(26 * countScale)), 13.5 * scale, 0.48, 1.3);
        this.spawnRing(origin, colorHex, 0.5 * scale, 5.2 * scale, false, 0.42);
        this.spawnGroundShock(origin, 0xffffff, 0.4 * scale, 6.2 * scale, 0.5);
        break;
      case 'rift_swirl':
        this.spawnSparks(origin, _UP_DIR, colorHex, Math.max(4, Math.round(14 * countScale)), 5.5 * scale, 0.65, 1.1);
        this.spawnGroundShock(origin, colorHex, 1.2 * scale, 3.6 * scale, 0.62);
        break;
      case 'muzzle_star':
        this.spawnSparks(origin, dir, 0xfef08a, Math.max(2, Math.round(6 * countScale)), 10.5 * scale, 0.13, 0.72);
        this.spawnRing(origin, 0xfb923c, 0.15 * scale, 0.78 * scale, true, 0.12);
        break;
      case 'level_pillar':
        this.spawnSparks(origin, _UP_DIR, 0xfbbf24, Math.max(6, Math.round(26 * countScale)), 7.5 * scale, 0.72, 1.2, -4.0);
        this.spawnGroundShock(origin, 0x38bdf8, 0.8 * scale, 4.8 * scale, 0.65);
        break;
    }
  }

  private spawnSparks(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    colorHex: number,
    count: number,
    speed: number,
    maxLife: number,
    size: number,
    gravity = 9.5
  ): void {
    let spawned = 0;
    const color = this.tmpColor.setHex(colorHex);
    const limit = Math.min(this.sparks.length, this.sparkLimit);
    for (let i = 0; i < limit && spawned < count; i++) {
      const s = this.sparks[i];
      if (s.active) continue;
      s.active = true;
      s.pos.copy(origin);
      s.vel.set(
        dir.x * 0.65 + (Math.random() - 0.5) * 1.4,
        dir.y * 0.45 + Math.random() * 0.85,
        dir.z * 0.65 + (Math.random() - 0.5) * 1.4
      );
      if (s.vel.lengthSq() < 0.01) s.vel.set(0, 1, 0);
      s.vel.normalize().multiplyScalar(speed * (0.45 + Math.random() * 0.85));
      s.life = maxLife * (0.75 + Math.random() * 0.4);
      s.maxLife = s.life;
      s.size = size * (0.65 + Math.random() * 0.75);
      s.color.copy(color);
      s.gravity = gravity;
      s.drag = 3.4;
      spawned++;
    }
  }

  private spawnRing(
    origin: THREE.Vector3,
    colorHex: number,
    startScale: number,
    endScale: number,
    vertical: boolean,
    maxLife: number
  ): void {
    const limit = Math.min(this.rings.length, this.ringLimit);
    for (let i = 0; i < limit; i++) {
      const r = this.rings[i];
      if (r.active) continue;
      r.active = true;
      r.life = maxLife;
      r.maxLife = maxLife;
      r.startScale = startScale;
      r.endScale = endScale;
      r.vertical = vertical;
      r.spin = (Math.random() - 0.5) * 4;
      r.mesh.position.copy(origin);
      r.mesh.rotation.set(vertical ? (Math.random() - 0.5) * 0.4 : 0, Math.random() * Math.PI * 2, vertical ? Math.random() * Math.PI : 0);
      r.mat.color.setHex(colorHex);
      r.mat.opacity = 0.95;
      r.mesh.scale.setScalar(startScale);
      r.mesh.visible = true;
      return;
    }
  }

  private spawnGroundShock(
    origin: THREE.Vector3,
    colorHex: number,
    startScale: number,
    endScale: number,
    maxLife: number
  ): void {
    const limit = Math.min(this.rings.length, this.ringLimit);
    for (let i = 0; i < limit; i++) {
      const r = this.rings[i];
      if (r.active) continue;
      r.active = true;
      r.life = maxLife;
      r.maxLife = maxLife;
      r.startScale = startScale;
      r.endScale = endScale;
      r.vertical = false;
      r.spin = 2.5;
      r.mesh.position.set(origin.x, origin.y + 0.14, origin.z);
      r.mesh.rotation.set(-Math.PI / 2, 0, 0);
      r.mat.color.setHex(colorHex);
      r.mat.opacity = 0.92;
      r.mesh.scale.setScalar(startScale);
      r.mesh.visible = true;
      return;
    }
  }

  private spawnCrescent(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    colorHex: number,
    radius: number,
    maxLife: number,
    arcAngle: number
  ): void {
    const limit = Math.min(this.crescents.length, this.crescentLimit);
    for (let i = 0; i < limit; i++) {
      const c = this.crescents[i];
      if (c.active) continue;
      c.active = true;
      c.life = maxLife;
      c.maxLife = maxLife;
      c.arcAngle = arcAngle;
      const yaw = Math.atan2(dir.x, dir.z);
      c.startRot = yaw;
      c.mesh.position.set(origin.x + dir.x * 0.95, origin.y + 0.1, origin.z + dir.z * 0.95);
      c.mesh.rotation.set(0.18, yaw, Math.PI * 0.18);
      c.mesh.scale.setScalar(radius);
      c.mat.color.setHex(colorHex);
      c.mat.opacity = 0.96;
      c.mesh.visible = true;
      return;
    }
  }

  private spawnAfterimage(origin: THREE.Vector3, colorHex: number, scale: number): void {
    const limit = Math.min(this.ghosts.length, this.ghostLimit);
    for (let i = 0; i < limit; i++) {
      const g = this.ghosts[i];
      if (g.active) continue;
      g.active = true;
      g.life = 0.25;
      g.maxLife = 0.25;
      g.mesh.position.set(origin.x, origin.y + 0.88 * scale, origin.z);
      g.mesh.scale.set(scale * 0.9, scale, scale * 0.9);
      g.mat.color.setHex(colorHex);
      g.mat.opacity = 0.55;
      g.mesh.visible = true;
      return;
    }
  }

  public update(dt: number): void {
    let dirtySparks = false;
    for (let i = 0; i < this.sparks.length; i++) {
      const s = this.sparks[i];
      if (!s.active) continue;
      dirtySparks = true;
      s.life -= dt;
      if (s.life <= 0) {
        s.active = false;
        this.tmpDummy.scale.set(0, 0, 0);
        this.tmpDummy.updateMatrix();
        this.sparkMesh.setMatrixAt(i, this.tmpDummy.matrix);
        continue;
      }
      s.vel.y -= s.gravity * dt;
      const dragF = Math.max(0, 1 - s.drag * dt);
      s.vel.multiplyScalar(dragF);
      s.pos.addScaledVector(s.vel, dt);
      const t = Math.max(0, s.life / s.maxLife);
      const sc = s.size * (0.35 + 0.85 * t);
      this.tmpDummy.position.copy(s.pos);
      this.tmpDummy.rotation.set(s.life * 14, s.life * 9, 0);
      this.tmpDummy.scale.set(sc, sc * (1.2 + s.vel.length() * 0.12), sc);
      this.tmpDummy.updateMatrix();
      this.sparkMesh.setMatrixAt(i, this.tmpDummy.matrix);
      this.tmpColor.copy(s.color).multiplyScalar(t);
      this.sparkMesh.setColorAt(i, this.tmpColor);
    }
    if (dirtySparks) {
      this.sparkMesh.instanceMatrix.needsUpdate = true;
      if (this.sparkMesh.instanceColor) this.sparkMesh.instanceColor.needsUpdate = true;
    }

    for (let i = 0; i < this.rings.length; i++) {
      const r = this.rings[i];
      if (!r.active) continue;
      r.life -= dt;
      if (r.life <= 0) {
        r.active = false;
        r.mesh.visible = false;
        continue;
      }
      const p = 1 - r.life / r.maxLife;
      const ease = 1 - Math.pow(1 - p, 3);
      const sc = r.startScale + (r.endScale - r.startScale) * ease;
      r.mesh.scale.setScalar(sc);
      r.mat.opacity = (1 - p) * 0.92;
      if (!r.vertical) r.mesh.rotation.z += r.spin * dt;
    }

    for (let i = 0; i < this.crescents.length; i++) {
      const c = this.crescents[i];
      if (!c.active) continue;
      c.life -= dt;
      if (c.life <= 0) {
        c.active = false;
        c.mesh.visible = false;
        continue;
      }
      const p = 1 - c.life / c.maxLife;
      c.mesh.rotation.y = c.startRot + p * c.arcAngle * 0.45;
      c.mesh.scale.multiplyScalar(1 + dt * 1.6);
      c.mat.opacity = (1 - p) * 0.95;
    }

    for (let i = 0; i < this.ghosts.length; i++) {
      const g = this.ghosts[i];
      if (!g.active) continue;
      g.life -= dt;
      if (g.life <= 0) {
        g.active = false;
        g.mesh.visible = false;
        continue;
      }
      const p = 1 - g.life / g.maxLife;
      g.mat.opacity = (1 - p) * 0.5;
      g.mesh.position.y += dt * 0.4;
    }
  }

  public clear(): void {
    this.tmpDummy.scale.set(0, 0, 0);
    this.tmpDummy.updateMatrix();
    for (let i = 0; i < this.sparks.length; i++) {
      this.sparks[i].active = false;
      this.sparkMesh.setMatrixAt(i, this.tmpDummy.matrix);
    }
    this.sparkMesh.instanceMatrix.needsUpdate = true;
    for (const r of this.rings) { r.active = false; r.mesh.visible = false; }
    for (const c of this.crescents) { c.active = false; c.mesh.visible = false; }
    for (const g of this.ghosts) { g.active = false; g.mesh.visible = false; }
  }

  public dispose(): void {
    this.sparkMesh.geometry.dispose();
    (this.sparkMesh.material as THREE.Material).dispose();
    for (const r of this.rings) r.mat.dispose();
    for (const c of this.crescents) c.mat.dispose();
    for (const g of this.ghosts) g.mat.dispose();
    if (this.rings[0]) this.rings[0].mesh.geometry.dispose();
    if (this.crescents[0]) this.crescents[0].mesh.geometry.dispose();
    if (this.ghosts[0]) this.ghosts[0].mesh.geometry.dispose();
  }
}
