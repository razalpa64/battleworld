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
  recoilKick: number;
  attackTimer: number;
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

  const animSrc = assets?.characters.soldier ?? assets?.characters.xbot;

  if (animSrc) {
    const model = SkeletonUtils.clone(animSrc.scene);
    model.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        const m = o as THREE.Mesh;
        m.castShadow = true;
        m.receiveShadow = true;
      }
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
  weaponMount.position.set(0.32, 1.18, 0.36);
  group.add(weaponMount);

  const playerObj: PlayerCharacter = {
    group,
    mixer,
    idleAction,
    walkAction,
    runAction,
    activeAnim: 'idle',
    weaponId: 'fists',
    weaponMount,
    recoilKick: 0,
    attackTimer: 0,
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
  return playerObj;
}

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

  // Smooth weapon recoil kick & melee attack forward lunge recovery
  if (p.recoilKick > 0.001) {
    p.recoilKick = Math.max(0, p.recoilKick - dt * 4.2);
  }
  if (p.attackTimer > 0) {
    p.attackTimer = Math.max(0, p.attackTimer - dt);
  }
  p.weaponMount.position.set(
    0.32,
    p.weaponId === 'rpg' ? 1.48 : 1.18,
    0.36 - p.recoilKick * 0.24
  );
  p.weaponMount.rotation.x = -p.recoilKick * 0.45;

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

  // Gravity & jump / water wading
  const groundY = Math.max(WATER_LEVEL - 0.65, getDriveHeight(p.pos.x, p.pos.z));
  if (jump && p.onGround) {
    p.velY = 8.0;
    p.onGround = false;
  }
  p.velY -= 22 * dt;
  p.pos.y += p.velY * dt;
  if (p.pos.y <= groundY) {
    p.pos.y = groundY;
    p.velY = 0;
    p.onGround = true;
  }

  p.group.position.copy(p.pos);
  p.group.rotation.y = p.heading;
}
