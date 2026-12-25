import * as THREE from 'three';
import {
  animateHumanRig,
  createHumanCharacter,
  HUMAN_OUTFITS,
  HumanCharacterRig,
  HumanOutfitId,
  triggerHumanAction,
  WeaponHoldPose,
} from './characters';
import { LoadedAssets } from './assetLoader';
import { SharedShaderUniforms } from './shaders';
import { buildWeaponMesh, WeaponId } from './weapons';
import { BuildingCollider, getDriveHeight, WATER_LEVEL, WORLD_HALF } from './worldData';

export interface PlayerCharacter {
  group: THREE.Group;
  rig: HumanCharacterRig;
  weaponId: WeaponId;
  weaponMount: THREE.Group;
  muzzlePoint: THREE.Object3D;
  currentOutfit: HumanOutfitId;
  setWeapon: (id: WeaponId) => void;
  setOutfit: (id: HumanOutfitId) => void;
  triggerAttack: (kind: 'punch' | 'kick' | 'recoil') => void;
  triggerRecoil: () => void;
  setAiming: (aiming: boolean) => void;
  setVisible: (v: boolean) => void;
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
}

function weaponHoldPoseFor(id: WeaponId): WeaponHoldPose {
  if (id === 'fists') return 'melee';
  if (id === 'pistol') return 'pistol';
  if (id === 'rpg') return 'rpg';
  return 'two_handed';
}

/**
 * Creates the playable GTA-like human protagonist on foot.
 * Anatomically proportioned, articulated, crisp streetwear silhouette, real Blender GLB weapon mounting,
 * full walk/sprint/jump/aim/shoot/punch/kick/swim animation.
 */
export function createPlayerCharacter(
  shared: SharedShaderUniforms,
  assets?: LoadedAssets
): PlayerCharacter {
  void shared;
  const group = new THREE.Group();
  let currentOutfit: HumanOutfitId = 'player_street';
  let rig = createHumanCharacter(currentOutfit, { detailed: true, isFemale: false });
  group.add(rig.root);

  const startX = -18;
  const startZ = -48;
  const startY = getDriveHeight(startX, startZ);
  group.position.set(startX, startY, startZ);

  // Independent 1:1 meter-scale weapon mount attached to character root & positioned directly in front of right hand!
  const weaponMount = new THREE.Group();
  weaponMount.position.set(0.24, 1.32, 0.44);
  const muzzlePoint = new THREE.Object3D();
  muzzlePoint.name = 'playerMuzzlePoint';
  muzzlePoint.position.set(0, 0.02, 0.52);
  weaponMount.add(muzzlePoint);
  group.add(weaponMount);

  const playerObj: PlayerCharacter = {
    group,
    rig,
    weaponId: 'pistol',
    weaponMount,
    muzzlePoint,
    currentOutfit,
    setWeapon(id: WeaponId) {
      playerObj.weaponId = id;
      for (let i = weaponMount.children.length - 1; i >= 0; i--) {
        if (weaponMount.children[i] !== muzzlePoint) {
          weaponMount.remove(weaponMount.children[i]);
        }
      }
      const mesh = buildWeaponMesh(id, assets);
      if (mesh) {
        if (id === 'fists') {
          weaponMount.visible = false;
        } else {
          weaponMount.visible = playerObj.visible;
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
                      : 0.72; // rpg
          muzzlePoint.position.set(0, 0.04, muzzleZ);
        }
      } else {
        weaponMount.visible = false;
      }
    },
    setOutfit(id: HumanOutfitId) {
      currentOutfit = id;
      playerObj.currentOutfit = id;
      playerObj.outfitLabel = HUMAN_OUTFITS[id]?.label ?? 'Solara Streetwear';
      group.remove(playerObj.rig.root);
      const nextRig = createHumanCharacter(id, { detailed: true, isFemale: false });
      playerObj.rig = nextRig;
      group.add(nextRig.root);
    },
    triggerAttack(kind: 'punch' | 'kick' | 'recoil') {
      if (kind === 'recoil') {
        playerObj.recoilKick = Math.min(1.0, playerObj.recoilKick + 0.75);
        triggerHumanAction(playerObj.rig, 'recoil');
      } else {
        playerObj.attackTimer = 0.30;
        playerObj.attackKind = kind;
        triggerHumanAction(playerObj.rig, kind);
      }
    },
    triggerRecoil() {
      playerObj.recoilKick = Math.min(1.0, playerObj.recoilKick + 0.85);
      triggerHumanAction(playerObj.rig, 'recoil');
    },
    setAiming(aiming: boolean) {
      playerObj.isAiming = aiming;
    },
    setVisible(v: boolean) {
      playerObj.visible = v;
      playerObj.group.visible = v;
      playerObj.weaponMount.visible = v && playerObj.weaponId !== 'fists';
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
    outfitLabel: HUMAN_OUTFITS[currentOutfit].label,
  };

  playerObj.setWeapon('pistol');
  return playerObj;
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
  time = 0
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
        ? 4.2
        : 3.2
      : sprint
        ? 9.2
        : 5.0;
  p.isSprinting = sprint && inputLen > 0.1 && !isAiming;

  if (inputLen > 0.05) {
    const nx = moveX / inputLen;
    const nz = moveZ / inputLen;
    const sinY = Math.sin(camYaw);
    const cosY = Math.cos(camYaw);
    const worldDx = nx * cosY + nz * sinY;
    const worldDz = -nx * sinY + nz * cosY;

    const targetHeading = isAiming ? camYaw : Math.atan2(worldDx, worldDz);
    let diff = targetHeading - p.heading;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    p.heading += diff * Math.min(1, dt * 14);

    p.pos.x += worldDx * moveSpeed * dt;
    p.pos.z += worldDz * moveSpeed * dt;
    p.speedMps = THREE.MathUtils.lerp(p.speedMps, moveSpeed, Math.min(1, dt * 12));
  } else {
    if (isAiming) {
      let diff = camYaw - p.heading;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      p.heading += diff * Math.min(1, dt * 16);
    }
    p.speedMps = THREE.MathUtils.lerp(p.speedMps, 0, Math.min(1, dt * 12));
  }

  if (p.recoilKick > 0.001) {
    p.recoilKick = Math.max(0, p.recoilKick - dt * 4.8);
  }
  if (p.attackTimer > 0) {
    p.attackTimer = Math.max(0, p.attackTimer - dt);
  }

  const rawGround = getDriveHeight(p.pos.x, p.pos.z);
  p.isSwimming = rawGround < WATER_LEVEL - 0.45;

  if (p.isSwimming) {
    p.swimPhase += dt * (inputLen > 0.05 ? 6.0 : 2.4);
    p.rig.root.rotation.x = THREE.MathUtils.lerp(p.rig.root.rotation.x, -0.95, Math.min(1, dt * 6));
  } else if (Math.abs(p.rig.root.rotation.x) > 0.005) {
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

  p.group.position.copy(p.pos);
  p.group.rotation.y = p.heading;

  if (hasWeapon && !p.isSwimming && p.visible) {
    p.weaponMount.visible = true;
    const isTwoHanded =
      p.weaponId === 'rifle' ||
      p.weaponId === 'shotgun' ||
      p.weaponId === 'smg' ||
      p.weaponId === 'sniper' ||
      p.weaponId === 'rpg';
    const aimY = isAiming ? (isTwoHanded ? 1.44 : 1.42) : isTwoHanded ? 1.24 : 1.06;
    const aimX = isAiming ? (isTwoHanded ? 0.16 : 0.22) : 0.25;
    const aimZ = isAiming ? 0.56 - p.recoilKick * 0.1 : isTwoHanded ? 0.42 - p.recoilKick * 0.08 : 0.30;
    p.weaponMount.position.lerp(_tmpMount.set(aimX, aimY, aimZ), Math.min(1, dt * 22));
    p.weaponMount.rotation.set(
      isAiming ? -p.recoilKick * 0.32 : 0.24 - p.recoilKick * 0.22,
      isAiming ? 0 : -0.18,
      0
    );
  } else {
    p.weaponMount.visible = false;
  }
}
