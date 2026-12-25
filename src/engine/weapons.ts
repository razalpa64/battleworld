import * as THREE from 'three';
import { LoadedAssets } from './assetLoader';

export type WeaponId = 'fists' | 'pistol' | 'smg' | 'rifle' | 'shotgun' | 'sniper' | 'rpg';

export interface WeaponSpec {
  id: WeaponId;
  slot: number;
  name: string;
  fireRate: number; // shots per second
  damage: number;
  range: number;
  pellets: number;
  spread: number;
  recoil: number;
  isExplosive?: boolean;
  soundKind: 'punch' | 'pistol' | 'smg' | 'rifle' | 'shotgun' | 'sniper' | 'rpg';
  targetLen: number;
  tracerColor: number;
}

export const WEAPON_SPECS: WeaponSpec[] = [
  { id: 'fists',   slot: 1, name: 'Fists / Martial Arts', fireRate: 2.8, damage: 28,  range: 2.9,  pellets: 1, spread: 0.0,   recoil: 0.04, soundKind: 'punch',   targetLen: 0,    tracerColor: 0xffffff },
  { id: 'pistol',  slot: 2, name: '9mm Tactical Pistol',  fireRate: 4.5, damage: 32,  range: 85,   pellets: 1, spread: 0.018, recoil: 0.14, soundKind: 'pistol',  targetLen: 0.42, tracerColor: 0xffe08a },
  { id: 'smg',     slot: 3, name: 'Compact SMG',          fireRate: 11,  damage: 20,  range: 70,   pellets: 1, spread: 0.045, recoil: 0.08, soundKind: 'smg',     targetLen: 0.66, tracerColor: 0xffd166 },
  { id: 'rifle',   slot: 4, name: 'Assault Rifle',        fireRate: 8.2, damage: 34,  range: 120,  pellets: 1, spread: 0.022, recoil: 0.12, soundKind: 'rifle',   targetLen: 0.96, tracerColor: 0xffcb6b },
  { id: 'shotgun', slot: 5, name: 'Pump Shotgun',         fireRate: 1.4, damage: 18,  range: 42,   pellets: 6, spread: 0.085, recoil: 0.28, soundKind: 'shotgun', targetLen: 1.05, tracerColor: 0xffb347 },
  { id: 'sniper',  slot: 6, name: 'Sniper Rifle',         fireRate: 0.9, damage: 120, range: 220,  pellets: 1, spread: 0.002, recoil: 0.32, soundKind: 'sniper',  targetLen: 1.24, tracerColor: 0xe0f2fe },
  { id: 'rpg',     slot: 7, name: 'RPG-7 Launcher',       fireRate: 0.6, damage: 220, range: 160,  pellets: 1, spread: 0.006, recoil: 0.36, isExplosive: true, soundKind: 'rpg', targetLen: 1.15, tracerColor: 0xff7b29 },
];

export function getWeaponSpec(id: WeaponId): WeaponSpec {
  return WEAPON_SPECS.find((w) => w.id === id) ?? WEAPON_SPECS[0];
}

function buildSculptedRPG(): THREE.Group {
  const g = new THREE.Group();
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.72, roughness: 0.32 });
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x7c4a2d, roughness: 0.78 });
  const warheadMat = new THREE.MeshStandardMaterial({ color: 0x3f6212, roughness: 0.45, metalness: 0.35 });

  const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.92, 10), steelMat);
  tube.rotation.x = Math.PI / 2;
  const wrap = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.056, 0.38, 10), woodMat);
  wrap.rotation.x = Math.PI / 2;
  wrap.position.z = -0.04;
  const flare = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.048, 0.16, 10), steelMat);
  flare.rotation.x = Math.PI / 2;
  flare.position.z = -0.52;
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.14, 0.06), woodMat);
  grip.position.set(0, -0.1, 0.14);
  grip.rotation.x = 0.25;
  const warhead = new THREE.Mesh(new THREE.ConeGeometry(0.088, 0.3, 10), warheadMat);
  warhead.rotation.x = Math.PI / 2;
  warhead.position.z = 0.6;
  const warTail = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.088, 0.12, 10), warheadMat);
  warTail.rotation.x = Math.PI / 2;
  warTail.position.z = 0.42;
  g.add(tube, wrap, flare, grip, warhead, warTail);
  return g;
}

/**
 * Builds a normalized real CC0 Blender GLB firearm (from Quaternius Ultimate Guns Pack,
 * stored in public/assets/weapons/) pointing cleanly down +Z!
 */
export function buildWeaponMesh(id: WeaponId, assets?: LoadedAssets): THREE.Group | null {
  if (id === 'fists') return null;
  if (id === 'rpg') return buildSculptedRPG();

  const spec = getWeaponSpec(id);
  const src =
    id === 'pistol'
      ? assets?.weapons?.pistol
      : id === 'smg'
      ? assets?.weapons?.smg
      : id === 'rifle'
      ? assets?.weapons?.assaultRifle
      : id === 'shotgun'
      ? assets?.weapons?.shotgun
      : assets?.weapons?.sniper;

  const wrapper = new THREE.Group();
  if (!src) {
    // Sleek procedural fallback only if GLB unavailable
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(0.06, 0.11, spec.targetLen),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.72, roughness: 0.32 })
    );
    const grip = new THREE.Mesh(
      new THREE.BoxGeometry(0.05, 0.14, 0.07),
      new THREE.MeshStandardMaterial({ color: 0x3b2c20, roughness: 0.8 })
    );
    grip.position.set(0, -0.1, -spec.targetLen * 0.25);
    wrapper.add(body, grip);
    return wrapper;
  }

  const clone = src.clone(true);
  clone.updateMatrixWorld(true);
  const rawBox = new THREE.Box3().setFromObject(clone);
  const rawSize = rawBox.getSize(new THREE.Vector3());
  // Quaternius weapon GLBs point along +X; rotate -PI/2 around Y maps +X -> +Z (barrel pointing FORWARD!)
  if (rawSize.x > rawSize.z) clone.rotation.y = -Math.PI / 2;
  clone.updateMatrixWorld(true);
  const normBox = new THREE.Box3().setFromObject(clone);
  const normSize = normBox.getSize(new THREE.Vector3());
  const normCenter = normBox.getCenter(new THREE.Vector3());
  const maxLen = Math.max(0.0001, normSize.z, normSize.x);
  const s = spec.targetLen / maxLen;
  clone.scale.setScalar(s);
  // Shift grip slightly toward origin so hand grasps pistol grip cleanly and barrel extends forward along +Z
  const gripShiftZ = spec.targetLen * 0.22;
  clone.position.set(-normCenter.x * s, -normCenter.y * s + 0.03, -normCenter.z * s + gripShiftZ);
  clone.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      const m = o as THREE.Mesh;
      m.castShadow = false;
      m.receiveShadow = true;
    }
  });
  wrapper.add(clone);
  return wrapper;
}
