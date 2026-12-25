import * as THREE from 'three';
import { clone as cloneSkinnedHierarchy } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { MonsterFamilyDef, MonsterFamilyId } from '../rpg/monsterCatalog';

export interface MonsterVisualRig {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  auraRing: THREE.Mesh;
  telegraphRing: THREE.Mesh;
  bossCrown: THREE.Group;
  hitFlashMeshes: THREE.Mesh[];
  baseEmissive: Map<THREE.MeshStandardMaterial, THREE.Color>;
  baseEmissiveIntensity: Map<THREE.MeshStandardMaterial, number>;
  dispose: () => void;
}

export interface MonsterAssetLibrary {
  guardianKnight: THREE.Group | null;
  phantomSpirit: THREE.Group | null;
  automatonSparring: THREE.Group | null;
  automatonSentinel: THREE.Group | null;
  samuraiFighter: THREE.Group | null;
  tacticalFighter: THREE.Group | null;
}

function normalizeGroupToHeight(raw: THREE.Group | null, targetH: number): THREE.Group | null {
  if (!raw) return null;
  // MUST use SkeletonUtils.clone for skinned GLBs: a plain .clone(true) SHARES the original
  // skeleton, so the cloned SkinnedMesh reads bone matrices from the original orphaned bones
  // -> monsters rendered with garbage skin transforms (invisible in the browser)!
  const clone = cloneSkinnedHierarchy(raw);
  clone.position.set(0, 0, 0);
  clone.rotation.set(0, 0, 0);
  clone.scale.set(1, 1, 1);
  const box = new THREE.Box3().setFromObject(clone);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);
  const h = Math.max(0.001, size.y);
  const s = targetH / h;
  clone.scale.setScalar(s);
  clone.position.set(-center.x * s, -box.min.y * s, -center.z * s);
  const wrap = new THREE.Group();
  wrap.add(clone);
  wrap.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      const m = o as THREE.Mesh;
      m.castShadow = false;
      m.receiveShadow = false;
      if (m.geometry) m.geometry.userData = { ...(m.geometry.userData || {}), sharedAsset: true };
    }
  });
  return wrap;
}

function tintMeshes(
  root: THREE.Object3D,
  tintHex: number,
  emissiveHex: number,
  emissiveIntensity: number,
  ownedMats: THREE.Material[]
): THREE.Mesh[] {
  const hitMeshes: THREE.Mesh[] = [];
  const visited = new Set<THREE.Material>();
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      const m = o as THREE.Mesh;
      hitMeshes.push(m);
      if (m.geometry) m.geometry.userData = { ...(m.geometry.userData || {}), sharedAsset: true };
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      const cloned = mats.map((mat) => {
        if (!mat) return mat;
        if (visited.has(mat)) return mat;
        const c = (mat as THREE.MeshStandardMaterial).clone();
        visited.add(c);
        ownedMats.push(c);
        if (c.color) c.color.lerp(new THREE.Color(tintHex), 0.45);
        if (c.emissive) {
          c.emissive = new THREE.Color(emissiveHex);
          c.emissiveIntensity = emissiveIntensity;
        }
        c.needsUpdate = true;
        return c;
      });
      m.material = Array.isArray(m.material) ? cloned : cloned[0];
    }
  });
  return hitMeshes;
}

/**
 * Builds a distinct, stylized, low-draw-call 3D visual rig for each of the
 * 8 original BATTLEWORLD monster families + Training Dummies.
 */
export function buildMonsterVisualRig(
  family: MonsterFamilyDef,
  assets: MonsterAssetLibrary,
  isBoss = false,
  isTrainingDummy = false
): MonsterVisualRig {
  const root = new THREE.Group();
  root.name = `Monster_${family.id}`;
  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  const ownedGeos: THREE.BufferGeometry[] = [];
  const ownedMats: THREE.Material[] = [];
  const hitFlashMeshes: THREE.Mesh[] = [];

  const bodyMat = new THREE.MeshStandardMaterial({
    color: family.primaryColor,
    roughness: 0.42,
    metalness: family.elementalTheme === 'alloy' ? 0.78 : family.elementalTheme === 'storm' ? 0.68 : 0.25,
    emissive: new THREE.Color(family.accentColor),
    emissiveIntensity: 0.18,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: family.accentColor,
    roughness: 0.25,
    metalness: 0.5,
    emissive: new THREE.Color(family.auraColor),
    emissiveIntensity: 1.35,
  });
  ownedMats.push(bodyMat, accentMat);

  const targetH = isTrainingDummy ? 1.85 : family.height * (isBoss ? 1.18 : 1.0);

  const addGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    ownedGeos.push(g);
    return g;
  };

  switch (family.id) {
    case 'mossback_stalker': {
      // Hunched verdant beast with glowing mossy dorsal crystals & horned crest
      const torso = new THREE.Mesh(addGeo(new THREE.DodecahedronGeometry(0.58, 1)), bodyMat);
      torso.scale.set(1.15, 0.95, 1.38);
      torso.position.set(0, 1.02, 0.12);
      const head = new THREE.Mesh(addGeo(new THREE.ConeGeometry(0.34, 0.85, 6)), bodyMat);
      head.rotation.x = Math.PI * 0.45;
      head.position.set(0, 1.18, 0.96);
      const snoutGlow = new THREE.Mesh(addGeo(new THREE.OctahedronGeometry(0.18, 0)), accentMat);
      snoutGlow.position.set(0, 1.24, 1.24);
      bodyPivot.add(torso, head, snoutGlow);
      // Four sculpted limbs + glowing dorsal moss spines
      const legGeo = addGeo(new THREE.CylinderGeometry(0.14, 0.18, 0.88, 7));
      for (const [lx, lz] of [[-0.42, 0.45], [0.42, 0.45], [-0.42, -0.45], [0.42, -0.45]]) {
        const leg = new THREE.Mesh(legGeo, bodyMat);
        leg.position.set(lx, 0.44, lz);
        bodyPivot.add(leg);
      }
      const spineGeo = addGeo(new THREE.OctahedronGeometry(0.22, 0));
      for (let i = 0; i < 4; i++) {
        const sp = new THREE.Mesh(spineGeo, accentMat);
        sp.position.set(0, 1.56 - i * 0.06, 0.42 - i * 0.32);
        sp.scale.set(0.75, 1.45, 0.75);
        bodyPivot.add(sp);
      }
      hitFlashMeshes.push(torso, head, snoutGlow);
      break;
    }

    case 'lumen_wisp': {
      // Floating crystalline lantern orb with orbiting astral rune rings
      const core = new THREE.Mesh(addGeo(new THREE.OctahedronGeometry(0.55, 1)), accentMat);
      core.position.y = 1.38;
      core.scale.set(0.9, 1.25, 0.9);
      const halo1 = new THREE.Mesh(addGeo(new THREE.TorusGeometry(0.85, 0.07, 8, 22)), bodyMat);
      halo1.position.y = 1.38;
      halo1.rotation.x = Math.PI * 0.35;
      const halo2 = new THREE.Mesh(addGeo(new THREE.TorusGeometry(0.72, 0.05, 8, 20)), accentMat);
      halo2.position.y = 1.38;
      halo2.rotation.y = Math.PI * 0.35;
      const baseShard = new THREE.Mesh(addGeo(new THREE.TetrahedronGeometry(0.32, 0)), bodyMat);
      baseShard.position.y = 0.55;
      baseShard.rotation.x = Math.PI;
      bodyPivot.add(core, halo1, halo2, baseShard);
      hitFlashMeshes.push(core, halo1, halo2, baseShard);
      break;
    }

    case 'thornbound_guardian': {
      // Real CC0 Guardian Knight GLB + armored amber bark pauldrons & glowing core
      const knight = normalizeGroupToHeight(assets.guardianKnight, targetH);
      if (knight) {
        hitFlashMeshes.push(...tintMeshes(knight, family.primaryColor, family.auraColor, 0.25, ownedMats));
        bodyPivot.add(knight);
      } else {
        const hull = new THREE.Mesh(addGeo(new THREE.BoxGeometry(1.1, 1.9, 0.72)), bodyMat);
        hull.position.y = 0.95;
        bodyPivot.add(hull);
        hitFlashMeshes.push(hull);
      }
      const chestCore = new THREE.Mesh(addGeo(new THREE.OctahedronGeometry(0.36, 1)), accentMat);
      chestCore.position.set(0, targetH * 0.66, 0.48);
      const hornGeo = addGeo(new THREE.ConeGeometry(0.22, 0.78, 6));
      for (const sx of [-0.75, 0.75]) {
        const pauldron = new THREE.Mesh(addGeo(new THREE.DodecahedronGeometry(0.46, 0)), bodyMat);
        pauldron.position.set(sx, targetH * 0.78, 0);
        const spike = new THREE.Mesh(hornGeo, accentMat);
        spike.position.set(sx * 1.12, targetH * 0.96, 0);
        spike.rotation.z = -sx * 0.45;
        bodyPivot.add(pauldron, spike);
        hitFlashMeshes.push(pauldron, spike);
      }
      bodyPivot.add(chestCore);
      hitFlashMeshes.push(chestCore);
      break;
    }

    case 'moonveil_phantom': {
      // Real CC0 Phantom Spirit GLB + floating crescent shroud rings
      const spirit = normalizeGroupToHeight(assets.phantomSpirit, targetH);
      if (spirit) {
        hitFlashMeshes.push(...tintMeshes(spirit, family.primaryColor, family.auraColor, 0.42, ownedMats));
        bodyPivot.add(spirit);
      } else {
        const cloak = new THREE.Mesh(addGeo(new THREE.ConeGeometry(0.62, 1.85, 8)), bodyMat);
        cloak.position.y = 0.95;
        bodyPivot.add(cloak);
        hitFlashMeshes.push(cloak);
      }
      const veilRing = new THREE.Mesh(addGeo(new THREE.TorusGeometry(0.82, 0.06, 8, 22)), accentMat);
      veilRing.position.y = targetH * 0.65;
      veilRing.rotation.x = Math.PI * 0.42;
      bodyPivot.add(veilRing);
      hitFlashMeshes.push(veilRing);
      break;
    }

    case 'rift_hound': {
      // Sleek predatory obsidian rift hound with glowing crimson dorsal fissures
      const torso = new THREE.Mesh(addGeo(new THREE.OctahedronGeometry(0.52, 1)), bodyMat);
      torso.scale.set(0.92, 0.85, 1.65);
      torso.position.set(0, 0.98, 0.05);
      const jaw = new THREE.Mesh(addGeo(new THREE.ConeGeometry(0.28, 0.85, 6)), bodyMat);
      jaw.rotation.x = Math.PI * 0.48;
      jaw.position.set(0, 1.1, 1.15);
      const visor = new THREE.Mesh(addGeo(new THREE.BoxGeometry(0.45, 0.14, 0.28)), accentMat);
      visor.position.set(0, 1.24, 1.18);
      const legGeo = addGeo(new THREE.CylinderGeometry(0.11, 0.16, 0.92, 7));
      for (const [lx, lz] of [[-0.34, 0.56], [0.34, 0.56], [-0.34, -0.54], [0.34, -0.54]]) {
        const leg = new THREE.Mesh(legGeo, bodyMat);
        leg.position.set(lx, 0.46, lz);
        bodyPivot.add(leg);
      }
      const finGeo = addGeo(new THREE.ConeGeometry(0.16, 0.62, 5));
      for (let i = 0; i < 3; i++) {
        const fin = new THREE.Mesh(finGeo, accentMat);
        fin.position.set(0, 1.52, 0.45 - i * 0.46);
        fin.rotation.x = -0.3;
        bodyPivot.add(fin);
      }
      bodyPivot.add(torso, jaw, visor);
      hitFlashMeshes.push(torso, jaw, visor);
      break;
    }

    case 'alloy_colossus': {
      // Real CC0 Automaton Sparring Android GLB + heavy glowing alloy core plates!
      const botSrc = isTrainingDummy ? assets.automatonSentinel : assets.automatonSparring;
      const bot = normalizeGroupToHeight(botSrc, targetH);
      if (bot) {
        hitFlashMeshes.push(...tintMeshes(bot, family.primaryColor, family.auraColor, isTrainingDummy ? 0.55 : 0.35, ownedMats));
        bodyPivot.add(bot);
      } else {
        const torso = new THREE.Mesh(addGeo(new THREE.BoxGeometry(1.35, 2.35, 0.85)), bodyMat);
        torso.position.y = 1.2;
        bodyPivot.add(torso);
        hitFlashMeshes.push(torso);
      }
      const reactor = new THREE.Mesh(addGeo(new THREE.CylinderGeometry(0.34, 0.34, 0.24, 12)), accentMat);
      reactor.rotation.x = Math.PI / 2;
      reactor.position.set(0, targetH * 0.68, 0.54);
      const shoulderGeo = addGeo(new THREE.BoxGeometry(0.55, 0.55, 0.65));
      for (const sx of [-0.95, 0.95]) {
        const sh = new THREE.Mesh(shoulderGeo, bodyMat);
        sh.position.set(sx, targetH * 0.82, 0);
        const glowStrip = new THREE.Mesh(addGeo(new THREE.BoxGeometry(0.22, 0.12, 0.68)), accentMat);
        glowStrip.position.set(sx, targetH * 0.94, 0);
        bodyPivot.add(sh, glowStrip);
        hitFlashMeshes.push(sh, glowStrip);
      }
      bodyPivot.add(reactor);
      hitFlashMeshes.push(reactor);
      break;
    }

    case 'neon_wraith': {
      // Sleek Cyber-Shinobi using real Samurai/Tactical rig + glowing magenta/cyan neon blade ribbons!
      const baseRig =
        normalizeGroupToHeight(assets.samuraiFighter, targetH) ??
        normalizeGroupToHeight(assets.tacticalFighter, targetH);
      if (baseRig) {
        hitFlashMeshes.push(...tintMeshes(baseRig, family.primaryColor, family.auraColor, 0.48, ownedMats));
        bodyPivot.add(baseRig);
      } else {
        const suit = new THREE.Mesh(addGeo(new THREE.CapsuleGeometry(0.36, 1.1, 4, 8)), bodyMat);
        suit.position.y = 1.05;
        bodyPivot.add(suit);
        hitFlashMeshes.push(suit);
      }
      const visorBar = new THREE.Mesh(addGeo(new THREE.BoxGeometry(0.42, 0.12, 0.25)), accentMat);
      visorBar.position.set(0, targetH * 0.9, 0.22);
      const neonBlade = new THREE.Mesh(addGeo(new THREE.BoxGeometry(0.08, 1.35, 0.18)), accentMat);
      neonBlade.position.set(0.68, targetH * 0.65, 0.35);
      neonBlade.rotation.x = Math.PI * 0.35;
      neonBlade.rotation.z = -0.25;
      bodyPivot.add(visorBar, neonBlade);
      hitFlashMeshes.push(visorBar, neonBlade);
      break;
    }

    case 'skybreaker_titan': {
      // Towering Storm Sovereign Titan (real Automaton/Knight hybrid + floating storm monoliths & crown halo!)
      const titanBase =
        normalizeGroupToHeight(assets.automatonSparring, targetH) ??
        normalizeGroupToHeight(assets.guardianKnight, targetH);
      if (titanBase) {
        hitFlashMeshes.push(...tintMeshes(titanBase, family.primaryColor, family.auraColor, 0.45, ownedMats));
        bodyPivot.add(titanBase);
      } else {
        const colossus = new THREE.Mesh(addGeo(new THREE.BoxGeometry(1.6, 2.9, 1.0)), bodyMat);
        colossus.position.y = 1.5;
        bodyPivot.add(colossus);
        hitFlashMeshes.push(colossus);
      }
      const stormCore = new THREE.Mesh(addGeo(new THREE.OctahedronGeometry(0.52, 1)), accentMat);
      stormCore.position.set(0, targetH * 0.68, 0.62);
      const hornGeo = addGeo(new THREE.ConeGeometry(0.24, 1.15, 6));
      for (const sx of [-1, 1]) {
        const horn = new THREE.Mesh(hornGeo, accentMat);
        horn.position.set(sx * 0.62, targetH * 0.96, 0.15);
        horn.rotation.z = -sx * 0.52;
        bodyPivot.add(horn);
        hitFlashMeshes.push(horn);
      }
      bodyPivot.add(stormCore);
      hitFlashMeshes.push(stormCore);
      break;
    }
  }

  // Ground Elemental Aura Ring
  const auraRingMat = new THREE.MeshBasicMaterial({
    color: family.auraColor,
    transparent: true,
    opacity: isBoss ? 0.65 : 0.38,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  ownedMats.push(auraRingMat);
  const auraRing = new THREE.Mesh(addGeo(new THREE.RingGeometry(0.65, 0.95, 24)), auraRingMat);
  auraRing.rotation.x = -Math.PI / 2;
  auraRing.position.y = 0.08;
  const baseRingScale = (isBoss ? 2.2 : 1.35) * family.scale;
  auraRing.scale.setScalar(baseRingScale);
  root.add(auraRing);

  // Telegraphed Supernatural AoE Warning Ring (hidden until enemy winds up an ability!)
  const teleMat = new THREE.MeshBasicMaterial({
    color: 0xf43f5e,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  ownedMats.push(teleMat);
  const telegraphRing = new THREE.Mesh(addGeo(new THREE.RingGeometry(0.75, 1.0, 32)), teleMat);
  telegraphRing.rotation.x = -Math.PI / 2;
  telegraphRing.position.y = 0.11;
  telegraphRing.visible = false;
  root.add(telegraphRing);

  // Boss Crown / Floating Runic Monoliths (visible on Bosses!)
  const bossCrown = new THREE.Group();
  bossCrown.visible = isBoss;
  if (isBoss) {
    const crownMat = new THREE.MeshStandardMaterial({
      color: 0xfbbf24,
      emissive: new THREE.Color(family.auraColor),
      emissiveIntensity: 1.5,
      roughness: 0.2,
      metalness: 0.8,
    });
    ownedMats.push(crownMat);
    const shardGeo = addGeo(new THREE.OctahedronGeometry(0.24, 0));
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const sh = new THREE.Mesh(shardGeo, crownMat);
      sh.position.set(Math.cos(a) * 1.15, targetH + 0.45, Math.sin(a) * 1.15);
      bossCrown.add(sh);
    }
    bodyPivot.add(bossCrown);
  }

  // Capture original emissive properties for crisp non-graphic hit flash
  const baseEmissive = new Map<THREE.MeshStandardMaterial, THREE.Color>();
  const baseEmissiveIntensity = new Map<THREE.MeshStandardMaterial, number>();
  for (const m of hitFlashMeshes) {
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    for (const mat of mats) {
      const sm = mat as THREE.MeshStandardMaterial;
      if (sm && sm.isMeshStandardMaterial && !baseEmissive.has(sm)) {
        baseEmissive.set(sm, sm.emissive.clone());
        baseEmissiveIntensity.set(sm, sm.emissiveIntensity);
      }
    }
  }

  const dispose = () => {
    for (const g of ownedGeos) g.dispose();
    for (const m of ownedMats) m.dispose();
  };

  return {
    root,
    bodyPivot,
    auraRing,
    telegraphRing,
    bossCrown,
    hitFlashMeshes,
    baseEmissive,
    baseEmissiveIntensity,
    dispose,
  };
}
