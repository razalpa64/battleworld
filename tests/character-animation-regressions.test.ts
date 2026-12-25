/**
 * Character animation regressions (real samurai_fighter.glb).
 *
 * Covers four real bugs:
 * 1. One-shot clips never replayed: playClipCrossFade only nudged the timeScale when the
 *    requested clip was already current, so after the first punch/kick the action stayed
 *    clamped at its final frame and every later attack showed a frozen statue pose.
 * 2. Jumps played IDLE mid-air: the code requested a 'jump-2' clip this GLB does not ship
 *    (its 20 clips include backflip, punch-cross, kick-roundhouse but no jump). Now jumps
 *    use the backflip - the martial-arts jump.
 * 3. The weapon never followed the animated right-hand bone (fixed group-space offset left
 *    the gun floating in mid-air behind the character).
 * 4. The GLB mixer was advanced twice per frame (once in stepPlayerOnFoot, once in the game
 *    loop), so every animation ran at double speed - frantic walk, comically fast jumps.
 */
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';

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
  const t = new THREE.Texture(); t.name = url; onLoad?.(t); return t;
} as never;
(THREE.TextureLoader as unknown as { prototype: { load: unknown } }).prototype.load = function (url: string, onLoad?: (t: THREE.Texture) => void) {
  const t = new THREE.Texture(); t.name = url; onLoad?.(t); return t;
} as never;

import { readFileSync } from 'fs';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { createPlayerCharacter, stepPlayerOnFoot } from '../src/engine/playerController';
import { createSharedUniforms } from '../src/engine/shaders';
import type { AnimatedGLTF, LoadedAssets } from '../src/engine/assetLoader';
import type { SharedShaderUniforms } from '../src/engine/shaders';

function parseGLB(path: string): Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] } | null> {
  return new Promise((resolve) => {
    const buf = readFileSync(path);
    const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    new GLTFLoader().parse(ab as ArrayBuffer, '', (gltf) => resolve({ scene: gltf.scene as THREE.Group, animations: gltf.animations ?? [] }), () => resolve(null));
  });
}

describe('Character animation regressions (real GLB)', () => {
  it('advances the mixer exactly once per frame (not double speed)', async () => {
    const pack = await parseGLB('public/assets/characters/samurai_fighter.glb');
    expect(pack).toBeTruthy();
    if (!pack) return;
    const pc = createPlayerCharacter(createSharedUniforms() as unknown as SharedShaderUniforms, { characters: { samuraiFighter: pack as unknown as AnimatedGLTF } } as unknown as LoadedAssets);
    expect(pc.usingAnimatedGLB).toBe(true);
    pc.setVisible(true);
    // The game loop calls stepAnimation once per frame; stepPlayerOnFoot must NOT advance it again
    const dt = 1 / 60;
    for (let i = 0; i < 30; i++) {
      stepPlayerOnFoot(pc, 0.5, 0.5, 0, false, false, dt, []);
      pc.stepAnimation(dt, false);
    }
    expect(pc.debugActiveClip!()).toBe('jog');
    const t1 = pc.debugActiveClipTime!();
    stepPlayerOnFoot(pc, 0.5, 0.5, 0, false, false, dt, []);
    pc.stepAnimation(dt, false);
    const t2 = pc.debugActiveClipTime!();
    const advanced = t2 - t1;
    expect(advanced).toBeGreaterThan(dt * 0.5);
    expect(advanced).toBeLessThan(dt * 1.6); // would be ~2*dt with the double-advance bug
    pc.dispose?.();
  });

  it('REPLAYS one-shot attack clips on every combo hit (not frozen at the final frame)', async () => {
    const pack = await parseGLB('public/assets/characters/samurai_fighter.glb');
    expect(pack).toBeTruthy();
    if (!pack) return;
    const pc = createPlayerCharacter(createSharedUniforms() as unknown as SharedShaderUniforms, { characters: { samuraiFighter: pack as unknown as AnimatedGLTF } } as unknown as LoadedAssets);
    pc.setVisible(true);
    const dt = 1 / 60;
    // Simulate the melee state machine holding 'punch-cross' for a long combo session
    for (let i = 0; i < 120; i++) pc.stepAnimation(dt, false, 'punch-cross', 1.0);
    // With the replay fix the playhead cycles through repeated playthroughs (the clip is
    // ~1s, so by frame 120 a second run is underway and the playhead keeps moving every
    // frame). With the old bug the action stayed clamped at its final frame, so the
    // playhead read the SAME value on consecutive frames (paused, frozen statue).
    expect(pc.debugActiveClip!()).toBe('punch-cross');
    const t1 = pc.debugActiveClipTime!();
    pc.stepAnimation(dt, false, 'punch-cross', 1.0);
    const t2 = pc.debugActiveClipTime!();
    expect(t2).not.toBe(t1); // playhead still advancing - combo hits replay the attack
    pc.dispose?.();
  });

  it('uses the backflip for jumps (the GLB ships no jump clip; idle-fallback looked dainty)', async () => {
    const pack = await parseGLB('public/assets/characters/samurai_fighter.glb');
    expect(pack).toBeTruthy();
    if (!pack) return;
    const pc = createPlayerCharacter(createSharedUniforms() as unknown as SharedShaderUniforms, { characters: { samuraiFighter: pack as unknown as AnimatedGLTF } } as unknown as LoadedAssets);
    pc.setVisible(true);
    pc.stepAnimation(1 / 60, true);
    expect(pc.debugActiveClip!()).toBe('backflip');
    pc.dispose?.();
  });

  it('parks the weapon mount on the animated right-hand bone', async () => {
    const pack = await parseGLB('public/assets/characters/samurai_fighter.glb');
    expect(pack).toBeTruthy();
    if (!pack) return;
    const pc = createPlayerCharacter(createSharedUniforms() as unknown as SharedShaderUniforms, { characters: { samuraiFighter: pack as unknown as AnimatedGLTF } } as unknown as LoadedAssets);
    pc.setVisible(true);
    pc.setWeapon('pistol');
    const dt = 1 / 60;
    for (let i = 0; i < 20; i++) pc.stepAnimation(dt, false);
    let hand: THREE.Object3D | null = null;
    pc.group.traverse((o) => { if ((o as THREE.Bone).isBone && o.name === 'RightHand' && !hand) hand = o; });
    expect(hand).toBeTruthy();
    (hand as THREE.Object3D).updateWorldMatrix(true, false);
    const expected = new THREE.Vector3();
    (hand as THREE.Object3D).getWorldPosition(expected);
    pc.group.worldToLocal(expected);
    const dist = pc.weaponMount.position.distanceTo(expected);
    expect(dist).toBeLessThan(0.06); // gun sits IN the hand
    pc.dispose?.();
  });
});
