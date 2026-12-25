import * as THREE from 'three';
import { clone as cloneSkinnedHierarchy } from 'three/examples/jsm/utils/SkeletonUtils.js';
import {
  animateHumanRig,
  createHumanCharacter,
  HUMAN_OUTFITS,
  HumanCharacterRig,
  HumanOutfitId,
  triggerHumanAction,
  WeaponHoldPose,
} from './characters';
import { AnimatedGLTF, LoadedAssets } from './assetLoader';
import { SharedShaderUniforms } from './shaders';
import { buildWeaponMesh, WeaponId } from './weapons';
import { BuildingCollider, getDriveHeight, WATER_LEVEL, WORLD_HALF } from './worldData';
import { MeleeWeaponId } from '../rpg/meleeEquipment';

export type ExtendedPlayerOutfitId = HumanOutfitId | 'anime_hero' | 'samurai_warrior';

export interface PlayerCharacter {
  group: THREE.Group;
  rig: HumanCharacterRig;
  weaponId: WeaponId;
  weaponMount: THREE.Group;
  meleeMount: THREE.Group;
  auraRing: THREE.Mesh;
  muzzlePoint: THREE.Object3D;
  currentOutfit: ExtendedPlayerOutfitId;
  usingAnimatedGLB: boolean;
  setWeapon: (id: WeaponId) => void;
  setOutfit: (id: ExtendedPlayerOutfitId) => void;
  setSkinAura: (tintHex: number, auraHex: number) => void;
  setMeleeVisual: (meleeWeapon: MeleeWeaponId, trailColorHex: number) => void;
  playAnimeClip: (clipHint: string, speedScale?: number) => void;
  stepAnimation: (dt: number, isAirborne: boolean, stateClipHint?: string, speedScale?: number) => void;
  triggerAttack: (kind: 'punch' | 'kick' | 'recoil') => void;
  triggerRecoil: () => void;
  setAiming: (aiming: boolean) => void;
  setVisible: (v: boolean) => void;
  refreshActiveOutfit?: () => void;
  dispose?: () => void;
  pos: THREE.Vector3;
  velY: number;
  heading: number;
  speedMps: number;
  isAiming: boolean;
  isSprinting: boolean;
  recoilKick: number;
  attackTimer: number;
  attackKind: 'punch' | 'kick';
  isSwimming: boolean;
  swimPhase: number;
  onGround: boolean;
  visible: boolean;
  outfitLabel: string;
  /** Test/diagnostic hooks: currently-playing clip name and its playhead time (seconds). */
  debugActiveClip?: () => string;
  debugActiveClipTime?: () => number;
}

function weaponHoldPoseFor(id: WeaponId): WeaponHoldPose {
  if (id === 'fists') return 'melee';
  if (id === 'pistol') return 'pistol';
  if (id === 'rpg') return 'rpg';
  return 'two_handed';
}

const EXTENDED_OUTFIT_LABELS: Record<ExtendedPlayerOutfitId, string> = {
  player_street: 'Solara Vanguard',
  player_tactical: 'Coastal Tactical',
  anime_hero: 'Solaris Anime Striker',
  samurai_warrior: 'Shadow Ronin',
  executive: 'Aurora Executive',
  coastal_hoodie: 'Harbor Hoodie',
  summer_linen: 'Palm Heights Resort',
  bomber_street: 'Downtown Street',
  athletic_jogger: 'Oceanfront Runner',
  police_officer: 'Solara PD Officer',
};

function pickAnimatedPackForOutfit(
  outfit: ExtendedPlayerOutfitId,
  assets?: LoadedAssets
): AnimatedGLTF | null {
  if (!assets) return null;
  if (outfit === 'samurai_warrior' && assets.characters.samuraiFighter) return assets.characters.samuraiFighter;
  if (outfit === 'anime_hero' && assets.characters.animeHero) return assets.characters.animeHero;
  if (outfit === 'player_street' && assets.characters.samuraiFighter) return assets.characters.samuraiFighter;
  if (outfit === 'player_tactical' && assets.characters.tacticalFighter) return assets.characters.tacticalFighter;
  if (outfit === 'coastal_hoodie' && assets.characters.animeHero) return assets.characters.animeHero;
  if (outfit === 'bomber_street' && assets.characters.tacticalFighter) return assets.characters.tacticalFighter;
  return assets.characters.samuraiFighter ?? assets.characters.tacticalFighter ?? assets.characters.animeHero ?? assets.characters.soldier;
}

function normalizeAnimatedRig(pack: AnimatedGLTF, targetHeight = 1.78): {
  wrapper: THREE.Group;
  mixer: THREE.AnimationMixer;
  actions: Map<string, THREE.AnimationAction>;
  currentClip: string;
} {
  // MUST use SkeletonUtils.clone: a plain .clone(true) SHARES the original skeleton with the
  // clone, so the cloned SkinnedMesh reads bone matrices from the original (orphaned) bones
  // while the mixer animates the cloned bones -> the player body rendered with garbage skin
  // transforms and was INVISIBLE on foot in the browser!
  const clonedScene = cloneSkinnedHierarchy(pack.scene);
  clonedScene.position.set(0, 0, 0);
  clonedScene.rotation.set(0, 0, 0);
  clonedScene.scale.set(1, 1, 1);
  clonedScene.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(clonedScene);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);
  const h = Math.max(0.001, size.y);
  const s = targetHeight / h;
  clonedScene.scale.setScalar(s);
  clonedScene.position.set(-center.x * s, -box.min.y * s, -center.z * s);

  clonedScene.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      const m = o as THREE.Mesh;
      m.castShadow = true;
      m.receiveShadow = true;
    }
  });

  const wrapper = new THREE.Group();
  wrapper.add(clonedScene);

  const mixer = new THREE.AnimationMixer(clonedScene);
  const actions = new Map<string, THREE.AnimationAction>();
  for (const clip of pack.animations) {
    const key = clip.name.toLowerCase();
    actions.set(key, mixer.clipAction(clip));
  }

  const playKey = actions.has('idle-a') ? 'idle-a' : actions.has('idle') ? 'idle' : (pack.animations[0]?.name.toLowerCase() ?? '');
  if (playKey && actions.has(playKey)) {
    actions.get(playKey)!.play();
  }
  return { wrapper, mixer, actions, currentClip: playKey };
}

/** Builds a sleek 3D melee weapon / gauntlet mesh for visible equipped hand-to-hand combat gear */
function buildMeleeWeaponVisual(weaponId: MeleeWeaponId, colorHex: number): THREE.Group {
  const g = new THREE.Group();
  const bladeMat = new THREE.MeshStandardMaterial({
    color: colorHex,
    emissive: new THREE.Color(colorHex),
    emissiveIntensity: 0.85,
    metalness: 0.72,
    roughness: 0.2,
  });
  const gripMat = new THREE.MeshStandardMaterial({ color: 0x151821, roughness: 0.55, metalness: 0.4 });
  const steelMat = new THREE.MeshStandardMaterial({ color: 0xdbeafe, roughness: 0.22, metalness: 0.88 });

  if (weaponId === 'neon_katana') {
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 0.32, 8), gripMat);
    handle.position.y = 0.16;
    const guard = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.03, 12), steelMat);
    guard.position.y = 0.34;
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.04, 1.05, 0.09), bladeMat);
    blade.position.set(0, 0.88, 0);
    g.add(handle, guard, blade);
  } else if (weaponId === 'twin_daggers') {
    for (const sx of [-0.26, 0.26]) {
      const dHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.22, 6), gripMat);
      dHandle.position.set(sx, 0.14, 0.1);
      const dBlade = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.58, 4), bladeMat);
      dBlade.position.set(sx, 0.5, 0.1);
      g.add(dHandle, dBlade);
    }
  } else if (weaponId === 'titanium_staff' || weaponId === 'spirit_glaive') {
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, weaponId === 'spirit_glaive' ? 2.05 : 1.85, 8), gripMat);
    shaft.position.y = 0.95;
    g.add(shaft);
    if (weaponId === 'spirit_glaive') {
      const crescent = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.05, 6, 14, Math.PI * 1.15), bladeMat);
      crescent.position.set(0, 1.88, 0);
      crescent.rotation.z = -Math.PI * 0.4;
      g.add(crescent);
    } else {
      for (const sy of [0.06, 1.84]) {
        const cap = new THREE.Mesh(new THREE.OctahedronGeometry(0.08, 0), bladeMat);
        cap.position.y = sy;
        g.add(cap);
      }
    }
  } else if (weaponId === 'gravity_hammer') {
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.35, 8), gripMat);
    shaft.position.y = 0.68;
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.34, 0.72), steelMat);
    head.position.y = 1.38;
    const core = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.2, 0.38), bladeMat);
    core.position.y = 1.38;
    g.add(shaft, head, core);
  } else if (weaponId === 'storm_gauntlets' || weaponId === 'spectral_claws') {
    // Luminous dual fist/claw energy bracers mounted beside hands
    for (const sx of [-0.28, 0.28]) {
      const bracer = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.14, 0.28), bladeMat);
      bracer.position.set(sx, 0.96, 0.34);
      g.add(bracer);
    }
  }
  return g;
}

/**
 * Creates the playable BATTLEWORLD protagonist on foot using REAL CC0 rigged animated
 * 3D character GLBs (Samurai / Tactical / Anime Hero with 20 skeletal animations each!)
 * plus dynamic melee equipment visuals & weapon mounting (ZERO Roblox sphere heads!).
 */
export function createPlayerCharacter(
  shared: SharedShaderUniforms,
  assets?: LoadedAssets
): PlayerCharacter {
  void shared;
  const group = new THREE.Group();
  let currentOutfit: ExtendedPlayerOutfitId = 'player_street';
  let skinTintHex = 0xffffff;
  let auraColorHex = 0x00e5ff;

  // Fallback procedural rig (used only if no GLB assets provided e.g. unit tests)
  let rig = createHumanCharacter('player_street', { detailed: true, isFemale: false });
  let animatedGLBGroup: THREE.Group | null = null;
  let animMixer: THREE.AnimationMixer | null = null;
  let animActions = new Map<string, THREE.AnimationAction>();
  let currentClipName = '';
  let forcedClipTimer = 0;
  let clipSpeedMult = 1.0;
  let appliedTintHex = -1;
  let ownedTintedMats: THREE.Material[] = [];
  let originalMeshMats = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
  let ownedWeaponGroup: THREE.Group | null = null;
  let ownedMeleeGroup: THREE.Group | null = null;
  let handBone: THREE.Object3D | null = null;
  const _handWorld = new THREE.Vector3();

  const disposeOwnedTintedMats = () => {
    for (const m of ownedTintedMats) {
      try {
        m.dispose();
      } catch {
        // ignore
      }
    }
    ownedTintedMats = [];
    appliedTintHex = -1;
  };

  const disposeGroupOwned = (g: THREE.Group | null) => {
    if (!g) return;
    g.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      if (m.geometry && !m.geometry.userData?.sharedAsset) m.geometry.dispose();
      const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
      for (const mat of mats) {
        if (mat && !mat.userData?.sharedAsset) mat.dispose();
      }
    });
  };

  const attachVisualForOutfit = (outfit: ExtendedPlayerOutfitId) => {
    disposeOwnedTintedMats();
    originalMeshMats.clear();
    if (animatedGLBGroup) {
      group.remove(animatedGLBGroup);
      animatedGLBGroup = null;
    } else if (rig?.root) {
      group.remove(rig.root);
      disposeGroupOwned(rig.root);
    }
    if (animMixer) {
      animMixer.stopAllAction();
      animMixer.uncacheRoot(animMixer.getRoot());
      animMixer = null;
    }
    animActions = new Map();

    const pack = pickAnimatedPackForOutfit(outfit, assets);
    if (pack && pack.animations.length > 0) {
      const built = normalizeAnimatedRig(pack, 1.78);
      animatedGLBGroup = built.wrapper;
      animMixer = built.mixer;
      animActions = built.actions;
      currentClipName = built.currentClip;
      applyTintToMeshes(animatedGLBGroup, skinTintHex);
      group.add(animatedGLBGroup);
      playerObj.usingAnimatedGLB = true;
      // Track the right-hand bone so held weapons can follow the animated hand!
      handBone = null;
      animatedGLBGroup.traverse((o) => {
        if ((o as THREE.Bone).isBone && o.name === 'RightHand' && !handBone) handBone = o;
      });
    } else {
      handBone = null;
      const baseId: HumanOutfitId =
        outfit === 'samurai_warrior' || outfit === 'anime_hero' ? 'player_tactical' : outfit;
      rig = createHumanCharacter(baseId, { detailed: true, isFemale: false });
      group.add(rig.root);
      playerObj.usingAnimatedGLB = false;
    }
  };

  // Subtle glowing combat aura ring beneath player feet
  const auraRingMat = new THREE.MeshBasicMaterial({
    color: auraColorHex,
    transparent: true,
    opacity: 0.42,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const auraRing = new THREE.Mesh(new THREE.RingGeometry(0.46, 0.64, 22), auraRingMat);
  auraRing.rotation.x = -Math.PI / 2;
  auraRing.position.y = 0.06;
  group.add(auraRing);

  // Independent 1:1 meter-scale ranged weapon mount
  const weaponMount = new THREE.Group();
  weaponMount.position.set(0.24, 1.32, 0.44);
  const muzzlePoint = new THREE.Object3D();
  muzzlePoint.name = 'playerMuzzlePoint';
  muzzlePoint.position.set(0, 0.02, 0.52);
  weaponMount.add(muzzlePoint);
  group.add(weaponMount);

  // Visible 3D Melee Weapon / Gauntlet Mount
  const meleeMount = new THREE.Group();
  meleeMount.name = 'playerMeleeMount';
  meleeMount.position.set(0.32, 0.95, 0.28);
  meleeMount.rotation.set(0.15, 0, -0.22);
  group.add(meleeMount);
  let currentMeleeWeapon: MeleeWeaponId = 'bare_fists';
  let currentMeleeColor = 0x38bdf8;

  const startX = -18;
  const startZ = -48;
  const startY = getDriveHeight(startX, startZ);
  group.position.set(startX, startY, startZ);

  const playClipCrossFade = (clipKey: string, fadeSec = 0.14, timeScale = 1.0, once = false) => {
    if (!animMixer) return;
    const normKey = clipKey.toLowerCase();
    // Missing clips fall back sensibly (e.g. any jump request -> the backflip this GLB ships with)
    const nextAction =
      animActions.get(normKey) ??
      (normKey.includes('jump') ? animActions.get('backflip') : undefined) ??
      animActions.get('idle-a') ??
      animActions.get('walk') ??
      (animActions.values().next().value as THREE.AnimationAction | undefined);
    if (!nextAction) return;
    if (nextAction !== animActions.get(currentClipName)) {
      const prev = animActions.get(currentClipName);
      if (prev) prev.fadeOut(fadeSec);
      nextAction.reset();
      nextAction.setEffectiveTimeScale(timeScale);
      nextAction.setEffectiveWeight(1.0);
      nextAction.clampWhenFinished = once;
      nextAction.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, once ? 1 : Infinity);
      nextAction.fadeIn(fadeSec);
      nextAction.play();
      currentClipName = normKey;
    } else {
      nextAction.setEffectiveTimeScale(timeScale);
      // One-shot clips must REPLAY when re-requested after finishing (punch/kick combos):
      // the old code only nudged the timeScale, so after the first attack the action stayed
      // clamped at its final frame and every later punch showed a frozen statue pose!
      if (once && !nextAction.isRunning()) {
        nextAction.reset();
        nextAction.setEffectiveTimeScale(timeScale);
        nextAction.setEffectiveWeight(1.0);
        nextAction.clampWhenFinished = true;
        nextAction.setLoop(THREE.LoopOnce, 1);
        nextAction.play();
      }
    }
  };

  const applyTintToMeshes = (root: THREE.Object3D, tintHex: number) => {
    if (appliedTintHex === tintHex && originalMeshMats.size > 0) return;
    disposeOwnedTintedMats();
    appliedTintHex = tintHex;
    const col = new THREE.Color(tintHex);
    root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        const m = o as THREE.Mesh;
        if (!originalMeshMats.has(m)) {
          originalMeshMats.set(m, m.material);
        }
        const orig = originalMeshMats.get(m)!;
        if (tintHex === 0xffffff) {
          m.material = orig;
          return;
        }
        const mats = Array.isArray(orig) ? orig : [orig];
        const next = mats.map((mat) => {
          if (!mat) return mat;
          const c = (mat as THREE.MeshStandardMaterial).clone();
          if (c.color) c.color.lerp(col, 0.28);
          c.needsUpdate = true;
          ownedTintedMats.push(c);
          return c;
        });
        m.material = Array.isArray(orig) ? next : next[0];
      }
    });
  };

  const playerObj: PlayerCharacter = {
    group,
    rig,
    weaponId: 'pistol',
    weaponMount,
    meleeMount,
    auraRing,
    muzzlePoint,
    currentOutfit,
    usingAnimatedGLB: false,
    setWeapon(id: WeaponId) {
      playerObj.weaponId = id;
      if (ownedWeaponGroup) {
        weaponMount.remove(ownedWeaponGroup);
        disposeGroupOwned(ownedWeaponGroup);
        ownedWeaponGroup = null;
      }
      for (let i = weaponMount.children.length - 1; i >= 0; i--) {
        if (weaponMount.children[i] !== muzzlePoint) {
          weaponMount.remove(weaponMount.children[i]);
        }
      }
      const mesh = buildWeaponMesh(id, assets);
      if (mesh) {
        if (id === 'fists') {
          weaponMount.visible = false;
          meleeMount.visible = playerObj.visible && currentMeleeWeapon !== 'bare_fists';
        } else {
          weaponMount.visible = playerObj.visible;
          meleeMount.visible = false;
          ownedWeaponGroup = mesh;
          weaponMount.add(mesh);
          const muzzleZ =
            id === 'pistol'
              ? 0.26
              : id === 'smg'
                ? 0.42
                : id === 'rifle'
                  ? 0.62
                  : id === 'shotgun'
                    ? 0.68
                    : id === 'sniper'
                      ? 0.84
                      : 0.72;
          muzzlePoint.position.set(0, 0.04, muzzleZ);
        }
      } else {
        weaponMount.visible = false;
        meleeMount.visible = playerObj.visible && currentMeleeWeapon !== 'bare_fists';
      }
    },
    setOutfit(id: ExtendedPlayerOutfitId) {
      currentOutfit = id;
      playerObj.currentOutfit = id;
      playerObj.outfitLabel = EXTENDED_OUTFIT_LABELS[id] ?? 'Solara Vanguard';
      attachVisualForOutfit(id);
    },
    refreshActiveOutfit() {
      attachVisualForOutfit(currentOutfit);
    },
    setSkinAura(tintHex: number, auraHex: number) {
      skinTintHex = tintHex;
      auraColorHex = auraHex;
      (auraRing.material as THREE.MeshBasicMaterial).color.setHex(auraHex);
      if (animatedGLBGroup && appliedTintHex !== tintHex) applyTintToMeshes(animatedGLBGroup, tintHex);
    },
    setMeleeVisual(meleeWeapon: MeleeWeaponId, trailColorHex: number) {
      currentMeleeWeapon = meleeWeapon;
      currentMeleeColor = trailColorHex;
      if (ownedMeleeGroup) {
        meleeMount.remove(ownedMeleeGroup);
        disposeGroupOwned(ownedMeleeGroup);
        ownedMeleeGroup = null;
      }
      while (meleeMount.children.length > 0) meleeMount.remove(meleeMount.children[0]);
      const v = buildMeleeWeaponVisual(meleeWeapon, trailColorHex);
      if (v.children.length > 0) {
        ownedMeleeGroup = v;
        meleeMount.add(v);
      }
      meleeMount.visible = playerObj.visible && playerObj.weaponId === 'fists' && meleeWeapon !== 'bare_fists';
    },
    playAnimeClip(clipHint: string, speedScale = 1.35) {
      clipSpeedMult = speedScale;
      forcedClipTimer = 0.36;
      playClipCrossFade(clipHint, 0.08, speedScale, true);
    },
    stepAnimation(dt: number, isAirborne: boolean, stateClipHint?: string, speedScale = 1.0) {
      if (!animMixer || !playerObj.visible) return;
      if (forcedClipTimer > 0) forcedClipTimer = Math.max(0, forcedClipTimer - dt);
      if (forcedClipTimer <= 0) {
        if (stateClipHint && stateClipHint !== 'idle-a') {
          playClipCrossFade(stateClipHint, 0.1, speedScale, true);
        } else if (isAirborne) {
          // This GLB ships no 'jump-2' clip - the request fell back to IDLE, so the
          // character jumped hanging in a dainty idle pose. The backflip IS the
          // martial-arts jump for the samurai rig!
          playClipCrossFade('backflip', 0.1, 1.25, true);
        } else if (p_isMovingFast(playerObj)) {
          playClipCrossFade('jog', 0.14, playerObj.isSprinting ? 1.42 : 1.08, false);
        } else if (playerObj.speedMps > 0.35) {
          playClipCrossFade('walk', 0.14, 1.08, false);
        } else {
          playClipCrossFade('idle-a', 0.16, 1.0, false);
        }
      }
      animMixer.update(dt);

      // Held weapons must FOLLOW the animated right-hand bone: the GLB clips swing the
      // arm around, so the old fixed group-space offset left the gun floating mid-air
      // behind the character instead of in his hand!
      if (handBone && playerObj.visible) {
        handBone.updateWorldMatrix(true, false);
        handBone.getWorldPosition(_handWorld);
        group.worldToLocal(_handWorld);
        weaponMount.position.copy(_handWorld);
        meleeMount.position.copy(_handWorld);
        // Keep a sensible hold orientation (barrel forward, slight low-ready tilt) and
        // let the muzzle climb a touch with recoil instead of playing a flailing clip.
        weaponMount.rotation.set(0.35 + playerObj.recoilKick * 0.3, 0, 0);
        meleeMount.rotation.set(0.15, 0, -0.22);
      }
    },
    triggerAttack(kind: 'punch' | 'kick' | 'recoil') {
      if (kind === 'recoil') {
        playerObj.recoilKick = Math.min(1.0, playerObj.recoilKick + 0.75);
        if (!playerObj.usingAnimatedGLB) triggerHumanAction(playerObj.rig, 'recoil');
      } else {
        playerObj.attackTimer = 0.30;
        playerObj.attackKind = kind;
        if (playerObj.usingAnimatedGLB) {
          forcedClipTimer = 0.28;
          playClipCrossFade(kind === 'kick' ? 'kick-roundhouse' : 'punch-cross', 0.06, 1.55, true);
        } else {
          triggerHumanAction(playerObj.rig, kind);
        }
      }
    },
    triggerRecoil() {
      playerObj.recoilKick = Math.min(1.0, playerObj.recoilKick + 0.85);
      if (!playerObj.usingAnimatedGLB) triggerHumanAction(playerObj.rig, 'recoil');
    },
    setAiming(aiming: boolean) {
      playerObj.isAiming = aiming;
    },
    setVisible(v: boolean) {
      playerObj.visible = v;
      playerObj.group.visible = v;
      playerObj.auraRing.visible = v;
      playerObj.weaponMount.visible = v && playerObj.weaponId !== 'fists';
      meleeMount.visible = v && playerObj.weaponId === 'fists' && currentMeleeWeapon !== 'bare_fists';
    },
    dispose() {
      disposeOwnedTintedMats();
      if (animMixer) {
        animMixer.stopAllAction();
        animMixer.uncacheRoot(animMixer.getRoot());
        animMixer = null;
      }
      if (!playerObj.usingAnimatedGLB && rig?.root) disposeGroupOwned(rig.root);
      disposeGroupOwned(auraRing as unknown as THREE.Group);
      disposeGroupOwned(ownedWeaponGroup);
      disposeGroupOwned(ownedMeleeGroup);
      ownedWeaponGroup = null;
      ownedMeleeGroup = null;
    },
    pos: new THREE.Vector3(startX, startY, startZ),
    velY: 0,
    heading: 0,
    speedMps: 0,
    isAiming: false,
    isSprinting: false,
    recoilKick: 0,
    attackTimer: 0,
    attackKind: 'punch',
    isSwimming: false,
    swimPhase: 0,
    onGround: true,
    visible: true,
    outfitLabel: EXTENDED_OUTFIT_LABELS[currentOutfit],
    debugActiveClip: () => currentClipName,
    debugActiveClipTime: () => animActions.get(currentClipName)?.time ?? -1,
  };

  attachVisualForOutfit(currentOutfit);
  playerObj.setWeapon('pistol');
  playerObj.setMeleeVisual('bare_fists', currentMeleeColor);
  return playerObj;
}

function p_isMovingFast(p: PlayerCharacter): boolean {
  return p.speedMps > 4.2;
}

const _tmpMount = new THREE.Vector3();

export function stepPlayerOnFoot(
  p: PlayerCharacter,
  moveX: number,
  moveZ: number,
  camYaw: number,
  sprint: boolean,
  jump: boolean,
  dt: number,
  colliders: BuildingCollider[],
  aimLocked = false,
  time = 0,
  impulseVel?: THREE.Vector3,
  facingOverrideYaw?: number | null
): void {
  const inputLen = Math.hypot(moveX, moveZ);
  const hasWeapon = p.weaponId !== 'fists';
  const isAiming = p.isAiming || (aimLocked && hasWeapon);
  const moveSpeed = p.isSwimming
    ? sprint
      ? 4.6
      : 2.8
    : isAiming
      ? sprint
        ? 4.4
        : 3.5
      : sprint
        ? 9.2
        : 5.4;
  p.isSprinting = sprint && inputLen > 0.1 && !isAiming;

  if (inputLen > 0.05) {
    const nx = moveX / inputLen;
    const nz = moveZ / inputLen;
    const sinY = Math.sin(camYaw);
    const cosY = Math.cos(camYaw);
    // FIXED INVERTED CONTROLS: In right-handed Three.js (+Y up), camera looking along (sinY, cosY)
    // has Screen-RIGHT = (-cosY, +sinY) and Screen-LEFT = (+cosY, -sinY)!
    const worldDx = -nx * cosY + nz * sinY;
    const worldDz = nx * sinY + nz * cosY;

    const targetHeading =
      facingOverrideYaw !== undefined && facingOverrideYaw !== null
        ? facingOverrideYaw
        : isAiming
          ? camYaw
          : Math.atan2(worldDx, worldDz);
    let diff = targetHeading - p.heading;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    p.heading += diff * Math.min(1, dt * 16);

    p.pos.x += worldDx * moveSpeed * dt;
    p.pos.z += worldDz * moveSpeed * dt;
    p.speedMps = THREE.MathUtils.lerp(p.speedMps, moveSpeed, Math.min(1, dt * 12));
  } else {
    const desiredFace =
      facingOverrideYaw !== undefined && facingOverrideYaw !== null
        ? facingOverrideYaw
        : isAiming
          ? camYaw
          : null;
    if (desiredFace !== null) {
      let diff = desiredFace - p.heading;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      p.heading += diff * Math.min(1, dt * 18);
    }
    p.speedMps = THREE.MathUtils.lerp(p.speedMps, 0, Math.min(1, dt * 12));
  }

  // Apply combat lunge / knockback / dodge dash impulse
  if (impulseVel && impulseVel.lengthSq() > 0.01) {
    p.pos.x += impulseVel.x * dt;
    p.pos.z += impulseVel.z * dt;
  }

  if (p.recoilKick > 0.001) p.recoilKick = Math.max(0, p.recoilKick - dt * 4.8);
  if (p.attackTimer > 0) p.attackTimer = Math.max(0, p.attackTimer - dt);

  const rawGround = getDriveHeight(p.pos.x, p.pos.z);
  p.isSwimming = rawGround < WATER_LEVEL - 0.45;

  if (p.isSwimming) {
    p.swimPhase += dt * (inputLen > 0.05 ? 6.0 : 2.4);
    const activeRoot = p.usingAnimatedGLB ? p.group : p.rig.root;
    activeRoot.rotation.x = THREE.MathUtils.lerp(activeRoot.rotation.x, -0.95, Math.min(1, dt * 6));
  } else if (!p.usingAnimatedGLB && Math.abs(p.rig.root.rotation.x) > 0.005) {
    p.rig.root.rotation.x = THREE.MathUtils.lerp(p.rig.root.rotation.x, 0, Math.min(1, dt * 10));
  }

  p.pos.x = Math.max(-WORLD_HALF + 20, Math.min(WORLD_HALF - 20, p.pos.x));
  p.pos.z = Math.max(-WORLD_HALF + 20, Math.min(WORLD_HALF - 20, p.pos.z));

  const r = 0.48;
  for (let i = 0; i < colliders.length; i++) {
    const b = colliders[i];
    const dx = p.pos.x - b.x;
    const dz = p.pos.z - b.z;
    if (Math.abs(dx) < b.halfW + r && Math.abs(dz) < b.halfD + r) {
      const px = b.halfW + r - Math.abs(dx);
      const pz = b.halfD + r - Math.abs(dz);
      if (px < pz) p.pos.x += dx >= 0 ? px : -px;
      else p.pos.z += dz >= 0 ? pz : -pz;
    }
  }

  const groundY = p.isSwimming
    ? WATER_LEVEL - 0.45 + Math.sin(p.swimPhase) * 0.08
    : getDriveHeight(p.pos.x, p.pos.z);
  if (jump && (p.onGround || p.isSwimming)) {
    p.velY = p.isSwimming ? 4.6 : 8.4;
    p.onGround = false;
  }
  p.velY -= 23.0 * dt;
  p.pos.y += p.velY * dt;
  if (p.pos.y <= groundY) {
    p.pos.y = groundY;
    p.velY = 0;
    p.onGround = true;
  }

  // Animate REAL skinned GLB character mixer if loaded, else procedural articulated rig
  // NOTE: the GLB mixer is advanced ONCE per frame by the game loop (ApexGame passes the
  // richer melee-state clip names). It used to ALSO be advanced here, so every GLB
  // animation ran at DOUBLE speed - frantic walk, comically fast jumps!
  if (!p.usingAnimatedGLB) {
    animateHumanRig(
      p.rig,
      {
        speedMps: p.speedMps,
        isGrounded: p.onGround || p.isSwimming,
        isAiming,
        isSprinting: p.isSprinting,
        weaponPose: hasWeapon ? weaponHoldPoseFor(p.weaponId) : 'melee',
      },
      dt,
      time
    );
  }

  p.group.position.copy(p.pos);
  p.group.rotation.y = p.heading;

  // Gentle pulse on anime aura ring
  const auraMat = p.auraRing.material as THREE.MeshBasicMaterial;
  auraMat.opacity = 0.32 + Math.sin(time * 4.2) * 0.1;
  p.auraRing.rotation.z = time * 0.9;

  if (hasWeapon && !p.isSwimming && p.visible) {
    p.weaponMount.visible = true;
    if (p.usingAnimatedGLB) {
      // Animated GLB path: the hand-follow in stepAnimation owns the mount transforms.
      return;
    }
    const isTwoHanded =
      p.weaponId === 'rifle' ||
      p.weaponId === 'shotgun' ||
      p.weaponId === 'smg' ||
      p.weaponId === 'sniper' ||
      p.weaponId === 'rpg';
    const aimY = isAiming ? (isTwoHanded ? 1.38 : 1.36) : isTwoHanded ? 1.18 : 1.02;
    const aimX = isAiming ? (isTwoHanded ? 0.16 : 0.22) : 0.28;
    const aimZ = isAiming ? 0.54 - p.recoilKick * 0.1 : isTwoHanded ? 0.4 - p.recoilKick * 0.08 : 0.32;
    p.weaponMount.position.lerp(_tmpMount.set(aimX, aimY, aimZ), Math.min(1, dt * 22));
    p.weaponMount.rotation.set(
      isAiming ? -p.recoilKick * 0.32 : 0.22 - p.recoilKick * 0.22,
      isAiming ? 0 : -0.18,
      0
    );
  } else {
    p.weaponMount.visible = false;
  }
}
