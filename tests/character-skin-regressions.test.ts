/**
 * Character skinning regressions.
 *
 * Regression for the invisible-player bug: cloning a skinned GLTF scene with a plain
 * .clone(true) SHARES the original skeleton, so the cloned SkinnedMesh reads bone matrices
 * from the original (orphaned) bones while the AnimationMixer animates the cloned bones.
 * The skin then renders with garbage transforms and the player/monster bodies were INVISIBLE
 * in the browser. The fix uses three's SkeletonUtils.clone and is verified here by actually
 * evaluating the skin equation (bindMatrix/boneMatrices) on the real GLB files.
 */
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { readFileSync } from 'fs';

// --- Browser globals + texture-loader stubs so GLTFLoader.parse runs in node -------------
(globalThis as Record<string, unknown>).self = globalThis;
if (typeof (globalThis as Record<string, unknown>).createImageBitmap !== 'function') {
  (globalThis as Record<string, unknown>).createImageBitmap = async (blob: unknown) => blob;
}
if (typeof (globalThis as Record<string, unknown>).document === 'undefined') {
  (globalThis as Record<string, unknown>).document = {
    createElementNS: () => ({ getContext: () => null }),
    createElement: () => ({ getContext: () => null }),
  };
}
(THREE.ImageBitmapLoader as unknown as { prototype: { load: unknown } }).prototype.load = function (url: string, onLoad?: (t: THREE.Texture) => void) {
  const t = new THREE.Texture();
  t.name = url;
  onLoad?.(t);
  return t;
} as never;
(THREE.TextureLoader as unknown as { prototype: { load: unknown } }).prototype.load = function (url: string, onLoad?: (t: THREE.Texture) => void) {
  const t = new THREE.Texture();
  t.name = url;
  onLoad?.(t);
  return t;
} as never;

import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { createPlayerCharacter } from '../src/engine/playerController';
import { createSharedUniforms } from '../src/engine/shaders';
import type { AnimatedGLTF, LoadedAssets } from '../src/engine/assetLoader';
import type { SharedShaderUniforms } from '../src/engine/shaders';
import { buildMonsterVisualRig, type MonsterAssetLibrary } from '../src/combat/monsterVisuals';
import { MONSTER_FAMILIES } from '../src/rpg/monsterCatalog';

function parseGLB(path: string): Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] } | null> {
  return new Promise((resolve) => {
    const buf = readFileSync(path);
    const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    const loader = new GLTFLoader();
    loader.parse(ab as ArrayBuffer, '', (gltf) => resolve({ scene: gltf.scene as THREE.Group, animations: gltf.animations ?? [] }), () => resolve(null));
  });
}

/** Evaluates the skin equation on every vertex of every SkinnedMesh, mirroring three's skinning_vertex. */
function evaluateSkinnedBounds(root: THREE.Object3D): { box: THREE.Box3; verts: number; garbage: boolean } {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3();
  let verts = 0;
  let garbage = false;
  root.traverse((o) => {
    const sm = o as THREE.SkinnedMesh;
    if (!sm.isSkinnedMesh || !sm.geometry.attributes.position) return;
    const pos = sm.geometry.attributes.position;
    const skinIndex = sm.geometry.attributes.skinIndex;
    const skinWeight = sm.geometry.attributes.skinWeight;
    // NOTE: three's SkinnedMesh.updateMatrixWorld (AttachedBindMode, the default) already
    // sets bindMatrixInverse = matrixWorld^-1 on every frame - do NOT overwrite it here.
    // The shader pipeline is: world = matrixWorld * bindMatrixInverse * sum(boneMat * bindMatrix * v).
    const v = new THREE.Vector3();
    const skinVertex = new THREE.Vector4();
    const acc = new THREE.Vector4();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos as THREE.BufferAttribute, i);
      skinVertex.copy(v as unknown as THREE.Vector4).applyMatrix4(sm.bindMatrix);
      acc.set(0, 0, 0, 0);
      for (let b = 0; b < 4; b++) {
        const idx = skinIndex.getComponent(i, b);
        const w = skinWeight.getComponent(i, b);
        if (w <= 0) continue;
        const bone = sm.skeleton.bones[idx];
        const inv = sm.skeleton.boneInverses[idx];
        if (!bone || !inv) { garbage = true; continue; }
        const boneMat = new THREE.Matrix4().multiplyMatrices(bone.matrixWorld, inv);
        const transformed = skinVertex.clone().applyMatrix4(boneMat);
        acc.addScaledVector(transformed, w);
      }
      const out = new THREE.Vector3(acc.x, acc.y, acc.z).applyMatrix4(sm.bindMatrixInverse).applyMatrix4(sm.matrixWorld);
      if (!Number.isFinite(out.x) || !Number.isFinite(out.y) || !Number.isFinite(out.z)) garbage = true;
      box.expandByPoint(out);
      verts++;
    }
  });
  return { box, verts, garbage };
}

describe('Character skinning regressions (real GLB skin evaluation)', () => {
  it('renders the on-foot player body at the right place with properly rebound skeleton', async () => {
    const pack = await parseGLB('public/assets/characters/samurai_fighter.glb');
    expect(pack, 'samurai_fighter.glb must parse').toBeTruthy();
    if (!pack) return;

    const shared = createSharedUniforms() as unknown as SharedShaderUniforms;
    const assets = { characters: { samuraiFighter: pack as unknown as AnimatedGLTF } } as unknown as LoadedAssets;
    const pc = createPlayerCharacter(shared, assets);
    expect(pc.usingAnimatedGLB).toBe(true);

    // Skeleton bones must belong to the CLONED hierarchy (not the orphaned original)
    let skinnedFound = 0;
    pc.group.traverse((o) => {
      const sm = o as THREE.SkinnedMesh;
      if (!sm.isSkinnedMesh) return;
      skinnedFound++;
      for (const b of sm.skeleton.bones) {
        expect(pc.group.getObjectById(b.id), 'skeleton bone must live inside the player clone').toBeTruthy();
      }
    });
    expect(skinnedFound).toBeGreaterThan(0);

    // Simulate 2s of animated on-foot stance, then evaluate the actual skin transforms
    pc.setVisible(true);
    for (let f = 0; f < 120; f++) pc.stepAnimation(1 / 60, false);
    const { box, verts, garbage } = evaluateSkinnedBounds(pc.group);
    expect(verts).toBeGreaterThan(500);
    expect(garbage).toBe(false);
    const size = new THREE.Vector3();
    box.getSize(size);
    const center = new THREE.Vector3();
    box.getCenter(center);
    // Body must be a plausible humanoid standing on the character origin
    expect(size.y).toBeGreaterThan(0.9);
    expect(size.y).toBeLessThan(2.6);
    expect(Number.isFinite(size.x) && Number.isFinite(size.z)).toBe(true);
    expect(Math.abs(center.x - pc.group.position.x)).toBeLessThan(2.5);
    expect(Math.abs(center.z - pc.group.position.z)).toBeLessThan(2.5);
    expect(box.min.y).toBeGreaterThan(pc.group.position.y - 1.2);
    expect(box.max.y).toBeLessThan(pc.group.position.y + 3.2);
    pc.dispose?.();
  });

  it('renders RPG monster rigs with properly rebound skeletons', async () => {
    // neon_wraith uses the SKINNED samurai GLB through normalizeGroupToHeight (the clone path)
    const samurai = await parseGLB('public/assets/characters/samurai_fighter.glb');
    expect(samurai, 'samurai_fighter.glb must parse').toBeTruthy();
    if (!samurai) return;

    const assets: MonsterAssetLibrary = {
      guardianKnight: null,
      phantomSpirit: null,
      automatonSparring: null,
      automatonSentinel: null,
      samuraiFighter: samurai.scene,
      tacticalFighter: null,
    };
    const rig = buildMonsterVisualRig(MONSTER_FAMILIES.neon_wraith, assets, false);
    let skinnedFound = 0;
    rig.root.traverse((o) => {
      const sm = o as THREE.SkinnedMesh;
      if (!sm.isSkinnedMesh) return;
      skinnedFound++;
      for (const b of sm.skeleton.bones) {
        expect(rig.root.getObjectById(b.id), 'monster skeleton bone must live inside the rig clone').toBeTruthy();
      }
    });
    expect(skinnedFound).toBeGreaterThan(0);
    const { verts, garbage } = evaluateSkinnedBounds(rig.root);
    expect(verts).toBeGreaterThan(300);
    expect(garbage).toBe(false);
    rig.dispose();
  });

  it('keeps a visible procedural fallback rig when GLBs are unavailable', () => {
    const shared = createSharedUniforms() as unknown as SharedShaderUniforms;
    const pc = createPlayerCharacter(shared, undefined);
    expect(pc.usingAnimatedGLB).toBe(false);
    let meshes = 0;
    pc.group.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes++; });
    expect(meshes).toBeGreaterThan(10);
    pc.dispose?.();
  });
});
