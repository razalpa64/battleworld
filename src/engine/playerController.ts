import * as THREE from 'three';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { LoadedAssets } from './assetLoader';
import { enhanceSSSFresnelMaterial, SharedShaderUniforms } from './shaders';
import { buildWeaponMesh, WeaponId } from './weapons';
import { BuildingCollider, getDriveHeight, WATER_LEVEL, WORLD_HALF } from './worldData';

export interface PlayerCharacter {
  group: THREE.Group;
  mixer: THREE.AnimationMixer | null;
  idleAction: THREE.AnimationAction | null;
  walkAction: THREE.AnimationAction | null;
  runAction: THREE.AnimationAction | null;
  activeAnim: 'idle' | 'walk' | 'run';
  weaponId: WeaponId;
  weaponMount: THREE.Group;
  modelRoot: THREE.Object3D | null;
  rightHandBone: THREE.Object3D | null;
  rightArmBone: THREE.Object3D | null;
  leftArmBone: THREE.Object3D | null;
  rightLegBone: THREE.Object3D | null;
  leftLegBone: THREE.Object3D | null;
  spineBone: THREE.Object3D | null;
  recoilKick: number;
  attackTimer: number;
  attackKind: 'punch' | 'kick';
  isSwimming: boolean;
  swimPhase: number;
  setWeapon: (id: WeaponId) => void;
  // Optional fallback limbs if GLB is unavailable
  leftLeg?: THREE.Group;
  rightLeg?: THREE.Group;
  leftArm?: THREE.Group;
  rightArm?: THREE.Group;
  pos: THREE.Vector3;
  velY: number;
  heading: number;
  walkCycle: number;
  onGround: boolean;
  visible: boolean;
}

/**
 * Creates the playable on-foot character using the real rigged Blender Soldier.glb
 * (Idle / Walk / Run skeletal animations with smooth crossfading, ozz-animation style).
 * Falls back gracefully to an articulated character only if the GLB failed to load.
 */
export function createPlayerCharacter(
  shared: SharedShaderUniforms,
  assets?: LoadedAssets
): PlayerCharacter {
  const group = new THREE.Group();
  let mixer: THREE.AnimationMixer | null = null;
  let idleAction: THREE.AnimationAction | null = null;
  let walkAction: THREE.AnimationAction | null = null;
  let runAction: THREE.AnimationAction | null = null;
  let leftLeg: THREE.Group | undefined;
  let rightLeg: THREE.Group | undefined;
  let leftArm: THREE.Group | undefined;
  let rightArm: THREE.Group | undefined;
  let modelRoot: THREE.Object3D | null = null;
  let rightHandBone: THREE.Object3D | null = null;
  let rightArmBone: THREE.Object3D | null = null;
  let leftArmBone: THREE.Object3D | null = null;
  let rightLegBone: THREE.Object3D | null = null;
  let leftLegBone: THREE.Object3D | null = null;
  let spineBone: THREE.Object3D | null = null;

  const animSrc = assets?.characters.soldier ?? assets?.characters.xbot;

  if (animSrc) {
    const model = SkeletonUtils.clone(animSrc.scene);
    modelRoot = model;
    model.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        const m = o as THREE.Mesh;
        m.castShadow = true;
        m.receiveShadow = true;
      }
      const n = (o.name || '').toLowerCase();
      if (!rightHandBone && /righthand|hand_r|hand\.r/.test(n)) rightHandBone = o;
      if (!rightArmBone && /rightarm|upperarm_r|arm_r/.test(n) && !/fore/.test(n)) rightArmBone = o;
      if (!leftArmBone && /leftarm|upperarm_l|arm_l/.test(n) && !/fore/.test(n)) leftArmBone = o;
      if (!rightLegBone && /rightupleg|thigh_r/.test(n)) rightLegBone = o;
      if (!leftLegBone && /leftupleg|thigh_l/.test(n)) leftLegBone = o;
      if (!spineBone && /spine1|spine2|^spine$/.test(n)) spineBone = o;
    });
    // Soldier.glb faces -Z while Xbot.glb faces +Z; normalize to +Z forward
    if (assets?.characters.soldier) {
      model.rotation.y = Math.PI;
    }
    // Normalize exact real-world human height to 1.76m so cars & buildings have accurate scale!
    model.updateMatrixWorld(true);
    const charBox = new THREE.Box3().setFromObject(model);
    const charH = charBox.getSize(new THREE.Vector3()).y;
    if (charH > 0.1 && Number.isFinite(charH)) {
      model.scale.setScalar(1.76 / charH);
    } else {
      model.scale.setScalar(1.0);
    }
    group.add(model);

    if (animSrc.animations.length > 0) {
      mixer = new THREE.AnimationMixer(model);
      const idleClip = animSrc.animations.find((c) => /idle/i.test(c.name)) ?? animSrc.animations[0];
      const walkClip = animSrc.animations.find((c) => /walk/i.test(c.name)) ?? animSrc.animations[0];
      const runClip = animSrc.animations.find((c) => /run/i.test(c.name)) ?? walkClip;

      if (idleClip) {
        idleAction = mixer.clipAction(idleClip);
        idleAction.play();
      }
      if (walkClip && walkClip !== idleClip) {
        walkAction = mixer.clipAction(walkClip);
      }
      if (runClip && runClip !== walkClip && runClip !== idleClip) {
        runAction = mixer.clipAction(runClip);
      }
    }
  } else {
    // Graceful fallback only if GLB failed to load
    const jacketMat = new THREE.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.55, metalness: 0.1 });
    enhanceSSSFresnelMaterial(jacketMat, shared, {
      sssColor: new THREE.Color(0x38bdf8),
      sssStrength: 0.35,
      rimStrength: 0.65,
    });
    const pantsMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.78 });
    const skinMat = new THREE.MeshStandardMaterial({ color: 0xf1c29b, roughness: 0.6 });
    const hairMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.7 });

    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.7, 0.3), jacketMat);
    torso.position.y = 1.12;
    torso.castShadow = true;
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.38, 0.36), skinMat);
    head.position.y = 1.68;
    head.castShadow = true;
    const hair = new THREE.Mesh(new THREE.BoxGeometry(0.39, 0.16, 0.4), hairMat);
    hair.position.y = 1.84;
    group.add(torso, head, hair);

    const makeLimb = (w: number, h: number, d: number, mat: THREE.Material) => {
      const piv = new THREE.Group();
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      mesh.position.y = -h * 0.5;
      mesh.castShadow = true;
      piv.add(mesh);
      return piv;
    };

    leftArm = makeLimb(0.18, 0.62, 0.18, jacketMat);
    leftArm.position.set(-0.39, 1.44, 0);
    rightArm = makeLimb(0.18, 0.62, 0.18, jacketMat);
    rightArm.position.set(0.39, 1.44, 0);
    leftLeg = makeLimb(0.22, 0.76, 0.24, pantsMat);
    leftLeg.position.set(-0.15, 0.76, 0);
    rightLeg = makeLimb(0.22, 0.76, 0.24, pantsMat);
    rightLeg.position.set(0.15, 0.76, 0);
    group.add(leftArm, rightArm, leftLeg, rightLeg);
  }

  const startX = -18;
  const startZ = -48;
  const startY = getDriveHeight(startX, startZ);
  group.position.set(startX, startY, startZ);

  const weaponMount = new THREE.Group();
  // Always keep weaponMount directly under player group at exact 1:1 world meter scale
  // (avoids Mixamo 0.01 cm scale & -90° X bone distortion!) — synced to real RightHand bone every frame!
  group.add(weaponMount);
  weaponMount.position.set(0.32, 1.18, 0.36);

  const playerObj: PlayerCharacter = {
    group,
    mixer,
    idleAction,
    walkAction,
    runAction,
    activeAnim: 'idle',
    weaponId: 'pistol',
    weaponMount,
    modelRoot,
    rightHandBone,
    rightArmBone,
    leftArmBone,
    rightLegBone,
    leftLegBone,
    spineBone,
    recoilKick: 0,
    attackTimer: 0,
    attackKind: 'punch',
    isSwimming: false,
    swimPhase: 0,
    setWeapon(id: WeaponId) {
      playerObj.weaponId = id;
      while (weaponMount.children.length > 0) {
        weaponMount.remove(weaponMount.children[0]);
      }
      const mesh = buildWeaponMesh(id, assets);
      if (mesh) weaponMount.add(mesh);
      weaponMount.visible = id !== 'fists';
    },
    leftLeg,
    rightLeg,
    leftArm,
    rightArm,
    pos: new THREE.Vector3(startX, startY, startZ),
    velY: 0,
    heading: 0,
    walkCycle: 0,
    onGround: true,
    visible: true,
  };
  // Pre-equip 9mm Pistol so player immediately sees & holds a real 3D gun on foot!
  playerObj.setWeapon('pistol');
  return playerObj;
}

const _tmpHandWorld = new THREE.Vector3();

function transitionAnim(p: PlayerCharacter, next: 'idle' | 'walk' | 'run'): void {
  if (p.activeAnim === next || !p.mixer) return;
  const getAction = (k: 'idle' | 'walk' | 'run') =>
    k === 'idle' ? p.idleAction : k === 'walk' ? p.walkAction : p.runAction;

  const prevAct = getAction(p.activeAnim);
  const nextAct = getAction(next) ?? p.walkAction ?? p.idleAction;
  if (!nextAct) return;
  if (prevAct && prevAct !== nextAct) prevAct.fadeOut(0.18);
  nextAct.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).fadeIn(0.18).play();
  p.activeAnim = next;
}

export function stepPlayerOnFoot(
  p: PlayerCharacter,
  moveX: number,
  moveZ: number,
  camYaw: number,
  sprint: boolean,
  jump: boolean,
  dt: number,
  colliders: BuildingCollider[]
): void {
  const inputLen = Math.hypot(moveX, moveZ);
  const speed = sprint ? 10.5 : 4.8;

  if (inputLen > 0.05) {
    const nx = moveX / inputLen;
    const nz = moveZ / inputLen;
    const sinY = Math.sin(camYaw);
    const cosY = Math.cos(camYaw);
    const worldDx = nx * cosY + nz * sinY;
    const worldDz = -nx * sinY + nz * cosY;

    const targetHeading = Math.atan2(worldDx, worldDz);
    let diff = targetHeading - p.heading;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    p.heading += diff * Math.min(1, dt * 12);

    p.pos.x += worldDx * speed * dt;
    p.pos.z += worldDz * speed * dt;

    if (p.mixer) {
      transitionAnim(p, sprint ? 'run' : 'walk');
    } else if (p.leftLeg && p.rightLeg && p.leftArm && p.rightArm) {
      p.walkCycle += dt * (sprint ? 14 : 9);
      const swing = Math.sin(p.walkCycle) * (sprint ? 0.8 : 0.52);
      p.leftLeg.rotation.x = swing;
      p.rightLeg.rotation.x = -swing;
      p.leftArm.rotation.x = -swing * 0.8;
      p.rightArm.rotation.x = swing * 0.8;
    }
  } else {
    if (p.mixer) {
      transitionAnim(p, 'idle');
    } else if (p.leftLeg && p.rightLeg && p.leftArm && p.rightArm) {
      p.leftLeg.rotation.x *= Math.max(0, 1 - dt * 10);
      p.rightLeg.rotation.x *= Math.max(0, 1 - dt * 10);
      p.leftArm.rotation.x *= Math.max(0, 1 - dt * 10);
      p.rightArm.rotation.x *= Math.max(0, 1 - dt * 10);
    }
  }

  if (p.mixer) {
    p.mixer.update(dt);
  }

  // Smooth weapon recoil kick & melee attack recovery
  if (p.recoilKick > 0.001) {
    p.recoilKick = Math.max(0, p.recoilKick - dt * 4.5);
  }
  if (p.attackTimer > 0) {
    p.attackTimer = Math.max(0, p.attackTimer - dt);
  }

  // Check swimming in deep lagoon / ocean water
  const rawGround = getDriveHeight(p.pos.x, p.pos.z);
  p.isSwimming = rawGround < WATER_LEVEL - 0.38;

  // Procedural Skeletal Upper-Body / Limb Layering (Swimming, Aiming/Firing, Punching, Kicking!)
  if (p.isSwimming) {
    p.swimPhase += dt * (inputLen > 0.05 ? 6.2 : 2.6);
    if (p.modelRoot) {
      // Lean forward horizontally in freestyle swim posture
      p.modelRoot.rotation.x = THREE.MathUtils.lerp(p.modelRoot.rotation.x, -1.18, Math.min(1, dt * 7));
    }
    if (p.rightArmBone) p.rightArmBone.rotation.x = -Math.PI * 0.75 + Math.sin(p.swimPhase) * 1.15;
    if (p.leftArmBone) p.leftArmBone.rotation.x = -Math.PI * 0.75 - Math.sin(p.swimPhase) * 1.15;
    if (p.rightLegBone) p.rightLegBone.rotation.x = Math.sin(p.swimPhase * 2.0) * 0.45;
    if (p.leftLegBone) p.leftLegBone.rotation.x = -Math.sin(p.swimPhase * 2.0) * 0.45;
  } else {
    if (p.modelRoot && Math.abs(p.modelRoot.rotation.x) > 0.005) {
      p.modelRoot.rotation.x = THREE.MathUtils.lerp(p.modelRoot.rotation.x, 0, Math.min(1, dt * 10));
    }
    if (p.attackTimer > 0) {
      const atkPulse = Math.sin((p.attackTimer / 0.24) * Math.PI);
      if (p.attackKind === 'kick') {
        if (p.rightLegBone) p.rightLegBone.rotation.x -= atkPulse * 1.35;
        if (p.spineBone) p.spineBone.rotation.x += atkPulse * 0.25;
      } else {
        if (p.rightArmBone) p.rightArmBone.rotation.x -= atkPulse * 1.45;
        if (p.spineBone) p.spineBone.rotation.y += atkPulse * 0.48;
      }
    } else if (p.weaponId !== 'fists') {
      // Raise right arm into crisp aiming posture with firing recoil kick!
      if (p.rightArmBone) {
        p.rightArmBone.rotation.x -= 1.25 + p.recoilKick * 0.35;
      }
      if (p.spineBone) {
        p.spineBone.rotation.y += 0.14;
      }
    }
  }

  p.pos.x = Math.max(-WORLD_HALF + 20, Math.min(WORLD_HALF - 20, p.pos.x));
  p.pos.z = Math.max(-WORLD_HALF + 20, Math.min(WORLD_HALF - 20, p.pos.z));

  // Building push-out
  const r = 0.55;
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

  // Gravity & jump / water swimming buoyancy
  const groundY = p.isSwimming ? WATER_LEVEL - 0.55 + Math.sin(p.swimPhase) * 0.08 : getDriveHeight(p.pos.x, p.pos.z);
  if (jump && (p.onGround || p.isSwimming)) {
    p.velY = p.isSwimming ? 4.5 : 8.0;
    p.onGround = false;
  }
  p.velY -= 22 * dt;
  p.pos.y += p.velY * dt;
  if (p.pos.y <= groundY) {
    p.pos.y = groundY;
    p.velY = 0;
    p.onGround = true;
  }

  // Snap weaponMount cleanly onto real animated RightHand bone world position (1:1 world scale!)
  p.group.position.copy(p.pos);
  p.group.rotation.y = p.heading;
  if (p.weaponId !== 'fists' && !p.isSwimming) {
    p.weaponMount.visible = true;
    if (p.rightHandBone) {
      p.group.updateMatrixWorld(true);
      p.rightHandBone.getWorldPosition(_tmpHandWorld);
      p.group.worldToLocal(_tmpHandWorld);
      p.weaponMount.position.set(
        _tmpHandWorld.x,
        _tmpHandWorld.y + 0.03,
        _tmpHandWorld.z + (p.weaponId === 'rpg' ? 0.14 : 0.18) - p.recoilKick * 0.12
      );
    } else {
      p.weaponMount.position.set(
        0.3,
        p.weaponId === 'rpg' ? 1.44 : 1.16,
        0.38 - p.recoilKick * 0.14
      );
    }
    p.weaponMount.rotation.set(-p.recoilKick * 0.28, 0, 0);
  } else {
    p.weaponMount.visible = false;
  }
}
