import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { VehicleCustomState } from '../game/saveSystem';
import { LoadedAssets, ensureVehicleGLB } from './assetLoader';
import { VehiclePhysicsConfig, VehicleTelemetry } from './physicsWorld';
import { disposeObject3D } from './resourceTracker';
import { enhanceVehicleFresnelMaterial, SharedShaderUniforms } from './shaders';
import { getDriveHeight, getTerrainNormal, queryRoadAt, RoadQueryResult } from './worldData';

export type VehicleClass = 'Sports' | 'Sedan' | 'SUV';
export type GLBModelKey =
  | 'ferrari'
  | 'bmwM4'
  | 'nissanR35'
  | 'fordFocus'
  | 'fadeswatSuv'
  | 'chevyVan'
  | 'pickupTruck';

export interface VehicleSpec {
  id: string;
  name: string;
  brand: string;
  vehicleClass: VehicleClass;
  category: string;
  price: number;
  unlockLevel: number;
  color: number;
  accentColor: number;
  maxSpeed: number; // display 0..100
  accel: number; // display 0..100
  handling: number; // display 0..100
  braking: number; // display 0..100
  driftFactor: number; // 0..100
  heightOffset: number;
  isPolice?: boolean;
  isTaxi?: boolean;
  isLifted?: boolean;
  isDeliveryUtility?: boolean;
  glbKey: GLBModelKey;
  physics: VehiclePhysicsConfig;
}

export const VEHICLE_SPECS: VehicleSpec[] = [
  {
    id: 'veloce_gt',
    name: 'Veloce V8 Strada',
    brand: 'VELOCE',
    vehicleClass: 'Sports',
    category: 'Grand Touring',
    price: 0,
    unlockLevel: 1,
    color: 0xd92626,
    accentColor: 0x141820,
    maxSpeed: 94,
    accel: 93,
    handling: 91,
    braking: 90,
    driftFactor: 94,
    heightOffset: 0,
    glbKey: 'ferrari',
    physics: {
      massKg: 1420,
      maxSpeedKmh: 316,
      enginePowerN: 16800,
      brakePower: 23.5,
      wheelBaseHalf: 1.38,
      trackHalf: 0.88,
      wheelRadius: 0.35,
      suspensionRest: 0.34,
      suspensionStiffness: 46,
      suspensionDamping: 5.2,
      maxTravel: 0.21,
      baseGrip: 2.82,
      driftGrip: 1.18,
      steerResponse: 13.0,
      steerMaxLow: 0.58,
      steerMaxHigh: 0.21,
      isAWD: false,
      redlineRpm: 8800,
    },
  },
  {
    id: 'metro_sedan',
    name: 'Solara Metro LX',
    brand: 'SOLARA',
    vehicleClass: 'Sedan',
    category: 'Street Sedan',
    price: 0,
    unlockLevel: 1,
    color: 0x334155,
    accentColor: 0x0f172a,
    maxSpeed: 70,
    accel: 66,
    handling: 76,
    braking: 74,
    driftFactor: 70,
    heightOffset: 0,
    glbKey: 'fordFocus',
    physics: {
      massKg: 1440,
      maxSpeedKmh: 228,
      enginePowerN: 11800,
      brakePower: 19.5,
      wheelBaseHalf: 1.38,
      trackHalf: 0.86,
      wheelRadius: 0.35,
      suspensionRest: 0.37,
      suspensionStiffness: 36,
      suspensionDamping: 4.4,
      maxTravel: 0.23,
      baseGrip: 2.58,
      driftGrip: 1.14,
      steerResponse: 11.4,
      steerMaxLow: 0.56,
      steerMaxHigh: 0.23,
      isAWD: true,
      redlineRpm: 6800,
    },
  },
  {
    id: 'city_cab',
    name: 'Aurora City Cab',
    brand: 'METRO',
    vehicleClass: 'Sedan',
    category: 'Taxi',
    price: 0,
    unlockLevel: 1,
    color: 0xeab308,
    accentColor: 0x111827,
    maxSpeed: 68,
    accel: 64,
    handling: 78,
    braking: 76,
    driftFactor: 68,
    heightOffset: 0,
    isTaxi: true,
    glbKey: 'fordFocus',
    physics: {
      massKg: 1520,
      maxSpeedKmh: 224,
      enginePowerN: 11600,
      brakePower: 20.0,
      wheelBaseHalf: 1.4,
      trackHalf: 0.88,
      wheelRadius: 0.36,
      suspensionRest: 0.37,
      suspensionStiffness: 35,
      suspensionDamping: 4.3,
      maxTravel: 0.24,
      baseGrip: 2.54,
      driftGrip: 1.12,
      steerResponse: 11.6,
      steerMaxLow: 0.57,
      steerMaxHigh: 0.23,
      isAWD: false,
      redlineRpm: 6600,
    },
  },
  {
    id: 'bavaria_m4',
    name: 'Bavaria M4 Clubsport',
    brand: 'BAVARIA',
    vehicleClass: 'Sports',
    category: 'Drift Coupe',
    price: 1800,
    unlockLevel: 1,
    color: 0x0284c7,
    accentColor: 0x111827,
    maxSpeed: 86,
    accel: 84,
    handling: 88,
    braking: 85,
    driftFactor: 97,
    heightOffset: 0,
    glbKey: 'bmwM4',
    physics: {
      massKg: 1540,
      maxSpeedKmh: 288,
      enginePowerN: 15600,
      brakePower: 22.0,
      wheelBaseHalf: 1.43,
      trackHalf: 0.89,
      wheelRadius: 0.37,
      suspensionRest: 0.35,
      suspensionStiffness: 42,
      suspensionDamping: 4.8,
      maxTravel: 0.22,
      baseGrip: 2.68,
      driftGrip: 0.98,
      steerResponse: 13.2,
      steerMaxLow: 0.60,
      steerMaxHigh: 0.22,
      isAWD: false,
      redlineRpm: 7600,
    },
  },
  {
    id: 'solara_exec',
    name: 'Solara Executive S5',
    brand: 'SOLARA',
    vehicleClass: 'Sedan',
    category: 'Sport Luxury',
    price: 2100,
    unlockLevel: 1,
    color: 0x1e293b,
    accentColor: 0x94a3b8,
    maxSpeed: 82,
    accel: 78,
    handling: 84,
    braking: 82,
    driftFactor: 80,
    heightOffset: 0,
    glbKey: 'bmwM4',
    physics: {
      massKg: 1620,
      maxSpeedKmh: 268,
      enginePowerN: 14500,
      brakePower: 21.0,
      wheelBaseHalf: 1.44,
      trackHalf: 0.9,
      wheelRadius: 0.38,
      suspensionRest: 0.36,
      suspensionStiffness: 39,
      suspensionDamping: 4.6,
      maxTravel: 0.23,
      baseGrip: 2.72,
      driftGrip: 1.1,
      steerResponse: 12.2,
      steerMaxLow: 0.56,
      steerMaxHigh: 0.22,
      isAWD: true,
      redlineRpm: 7400,
    },
  },
  {
    id: 'harbor_van',
    name: 'Ironworks Express Van',
    brand: 'IRONWORKS',
    vehicleClass: 'SUV',
    category: 'Delivery Utility',
    price: 1600,
    unlockLevel: 1,
    color: 0xe2e8f0,
    accentColor: 0x334155,
    maxSpeed: 62,
    accel: 58,
    handling: 66,
    braking: 68,
    driftFactor: 56,
    heightOffset: 0,
    isLifted: true,
    isDeliveryUtility: true,
    glbKey: 'chevyVan',
    physics: {
      massKg: 2280,
      maxSpeedKmh: 192,
      enginePowerN: 16400,
      brakePower: 20.5,
      wheelBaseHalf: 1.54,
      trackHalf: 0.94,
      wheelRadius: 0.41,
      suspensionRest: 0.43,
      suspensionStiffness: 42,
      suspensionDamping: 4.9,
      maxTravel: 0.27,
      baseGrip: 2.42,
      driftGrip: 1.15,
      steerResponse: 10.2,
      steerMaxLow: 0.52,
      steerMaxHigh: 0.22,
      isAWD: false,
      redlineRpm: 5800,
    },
  },
  {
    id: 'summit_4x4',
    name: 'Summit Overland 4x4',
    brand: 'SUMMIT',
    vehicleClass: 'SUV',
    category: 'All-Terrain SUV',
    price: 2400,
    unlockLevel: 2,
    color: 0x15803d,
    accentColor: 0x111827,
    maxSpeed: 73,
    accel: 72,
    handling: 74,
    braking: 75,
    driftFactor: 74,
    heightOffset: 0,
    isLifted: true,
    isDeliveryUtility: true,
    glbKey: 'fadeswatSuv',
    physics: {
      massKg: 2140,
      maxSpeedKmh: 224,
      enginePowerN: 17800,
      brakePower: 21.8,
      wheelBaseHalf: 1.52,
      trackHalf: 0.95,
      wheelRadius: 0.43,
      suspensionRest: 0.44,
      suspensionStiffness: 43,
      suspensionDamping: 5.1,
      maxTravel: 0.29,
      baseGrip: 2.68,
      driftGrip: 1.18,
      steerResponse: 11.4,
      steerMaxLow: 0.55,
      steerMaxHigh: 0.23,
      isAWD: true,
      redlineRpm: 6500,
    },
  },
  {
    id: 'titan_raptor',
    name: 'Titan V8 Desert Runner',
    brand: 'TITAN',
    vehicleClass: 'SUV',
    category: 'Sport Off-Road',
    price: 3100,
    unlockLevel: 2,
    color: 0xb91c1c,
    accentColor: 0x1e293b,
    maxSpeed: 78,
    accel: 77,
    handling: 74,
    braking: 76,
    driftFactor: 82,
    heightOffset: 0,
    isLifted: true,
    isDeliveryUtility: true,
    glbKey: 'pickupTruck',
    physics: {
      massKg: 2280,
      maxSpeedKmh: 242,
      enginePowerN: 19600,
      brakePower: 22.5,
      wheelBaseHalf: 1.56,
      trackHalf: 0.97,
      wheelRadius: 0.45,
      suspensionRest: 0.45,
      suspensionStiffness: 44,
      suspensionDamping: 5.0,
      maxTravel: 0.3,
      baseGrip: 2.6,
      driftGrip: 1.14,
      steerResponse: 11.6,
      steerMaxLow: 0.56,
      steerMaxHigh: 0.23,
      isAWD: true,
      redlineRpm: 6400,
    },
  },
  {
    id: 'metro_patrol',
    name: 'Metro Pursuit Interceptor',
    brand: 'METRO PD',
    vehicleClass: 'Sedan',
    category: 'Interceptor',
    price: 2700,
    unlockLevel: 2,
    color: 0x0f172a,
    accentColor: 0xf8fafc,
    maxSpeed: 86,
    accel: 85,
    handling: 86,
    braking: 89,
    driftFactor: 80,
    heightOffset: 0,
    isPolice: true,
    glbKey: 'fordFocus',
    physics: {
      massKg: 1680,
      maxSpeedKmh: 278,
      enginePowerN: 17200,
      brakePower: 23.5,
      wheelBaseHalf: 1.4,
      trackHalf: 0.88,
      wheelRadius: 0.36,
      suspensionRest: 0.36,
      suspensionStiffness: 42,
      suspensionDamping: 5.4,
      maxTravel: 0.22,
      baseGrip: 2.82,
      driftGrip: 1.16,
      steerResponse: 12.6,
      steerMaxLow: 0.57,
      steerMaxHigh: 0.22,
      isAWD: true,
      redlineRpm: 7400,
    },
  },
  {
    id: 'kurogane_r35',
    name: 'Kurogane GT-R35 Nismo',
    brand: 'KUROGANE',
    vehicleClass: 'Sports',
    category: 'AWD Track',
    price: 3900,
    unlockLevel: 3,
    color: 0xe8edf3,
    accentColor: 0xdc2626,
    maxSpeed: 95,
    accel: 96,
    handling: 94,
    braking: 94,
    driftFactor: 88,
    heightOffset: 0,
    glbKey: 'nissanR35',
    physics: {
      massKg: 1580,
      maxSpeedKmh: 312,
      enginePowerN: 18200,
      brakePower: 24.5,
      wheelBaseHalf: 1.42,
      trackHalf: 0.9,
      wheelRadius: 0.37,
      suspensionRest: 0.35,
      suspensionStiffness: 46,
      suspensionDamping: 5.2,
      maxTravel: 0.22,
      baseGrip: 2.96,
      driftGrip: 1.14,
      steerResponse: 13.4,
      steerMaxLow: 0.57,
      steerMaxHigh: 0.21,
      isAWD: true,
      redlineRpm: 7800,
    },
  },
  {
    id: 'veloce_corsa',
    name: 'Veloce V8 Corsa Apex',
    brand: 'VELOCE',
    vehicleClass: 'Sports',
    category: 'Hyper Track',
    price: 5200,
    unlockLevel: 4,
    color: 0x0ea5e9,
    accentColor: 0xf8fafc,
    maxSpeed: 99,
    accel: 98,
    handling: 97,
    braking: 97,
    driftFactor: 95,
    heightOffset: 0,
    glbKey: 'ferrari',
    physics: {
      massKg: 1360,
      maxSpeedKmh: 332,
      enginePowerN: 19200,
      brakePower: 25.5,
      wheelBaseHalf: 1.38,
      trackHalf: 0.89,
      wheelRadius: 0.35,
      suspensionRest: 0.33,
      suspensionStiffness: 49,
      suspensionDamping: 5.4,
      maxTravel: 0.2,
      baseGrip: 3.04,
      driftGrip: 1.22,
      steerResponse: 13.8,
      steerMaxLow: 0.58,
      steerMaxHigh: 0.2,
      isAWD: true,
      redlineRpm: 9100,
    },
  },
];

export const VEHICLE_MAP: Record<string, VehicleSpec> = Object.fromEntries(
  VEHICLE_SPECS.map((v) => [v.id, v])
);

export interface WheelRig {
  steerPivot: THREE.Group;
  spinPivot: THREE.Group;
  baseY: number;
  spinAxis: 'x' | 'y' | 'z';
  spinSign: number;
  steerSign: number;
  isFront: boolean;
}

export interface VehicleInstance {
  spec: VehicleSpec;
  group: THREE.Group;
  bodyGroup: THREE.Group;
  wheels: THREE.Object3D[];
  wheelRigs: WheelRig[];
  steeringWheelMesh: THREE.Object3D | null;
  steeringWheelRestZ: number;
  wheelFinishMats: THREE.MeshStandardMaterial[];
  paintMaterials: THREE.MeshStandardMaterial[];
  headLightsMat: THREE.MeshStandardMaterial;
  brakeLightsMat: THREE.MeshStandardMaterial;
  reverseLightsMat: THREE.MeshStandardMaterial;
  turnLeftMat: THREE.MeshStandardMaterial;
  turnRightMat: THREE.MeshStandardMaterial;
  sirenRedMat?: THREE.MeshStandardMaterial;
  sirenBlueMat?: THREE.MeshStandardMaterial;
  taxiSignMat?: THREE.MeshStandardMaterial;
  headlightSpot?: THREE.SpotLight;
  cockpitGroup?: THREE.Group;
  nitroFlames: THREE.Mesh[];
  isLowDetailProxy?: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  heading: number;
  speed: number;
  steerAngle: number;
  wheelSpin: number;
  pitchTilt: number;
  rollTilt: number;
  smoothSusp: number;
  measuredH: number;
  measuredW: number;
  measuredL: number;
  isDrifting: boolean;
  isBoosting: boolean;
  braking: boolean;
  reversing: boolean;
  highBeam: boolean;
  indicatorState: -1 | 0 | 1;
  occupiedByPlayer: boolean;
  driverType: 'none' | 'player' | 'traffic' | 'police' | 'rival' | 'parked';
  sirenActive: boolean;
  damageLevel?: number;
  baseOuterScale?: THREE.Vector3;
  isCustomGLB?: boolean;
  contactShadow?: THREE.Mesh;
  dispose: () => void;
}

let sharedAssetsRef: LoadedAssets | null = null;
export function setVehicleAssetsRef(assets: LoadedAssets): void {
  sharedAssetsRef = assets;
}

// Shared contact shadow texture (created ONCE, never per-car!)
let sharedContactShadowTex: THREE.CanvasTexture | null = null;
function getContactShadowTex(): THREE.Texture {
  if (sharedContactShadowTex) return sharedContactShadowTex;
  if (typeof document === 'undefined') {
    const t = new THREE.DataTexture(new Uint8Array([0, 0, 0, 180]), 1, 1);
    t.needsUpdate = true;
    return t;
  }
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 128;
  const ctx = c.getContext('2d');
  if (!ctx) {
    const t = new THREE.DataTexture(new Uint8Array([0, 0, 0, 180]), 1, 1);
    t.needsUpdate = true;
    return t;
  }
  const g = ctx.createRadialGradient(32, 64, 8, 32, 64, 52);
  g.addColorStop(0, 'rgba(0,0,0,0.72)');
  g.addColorStop(0.65, 'rgba(0,0,0,0.34)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 128);
  sharedContactShadowTex = new THREE.CanvasTexture(c);
  return sharedContactShadowTex;
}

let sharedNitroFlameTex: THREE.CanvasTexture | null = null;
function getNitroFlameTex(): THREE.Texture {
  if (sharedNitroFlameTex) return sharedNitroFlameTex;
  if (typeof document === 'undefined') {
    const t = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    t.needsUpdate = true;
    return t;
  }
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 128;
  const ctx = c.getContext('2d');
  if (!ctx) {
    const t = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    t.needsUpdate = true;
    return t;
  }
  const g = ctx.createRadialGradient(32, 24, 2, 32, 46, 56);
  g.addColorStop(0, 'rgba(255,255,255,0.95)');
  g.addColorStop(0.28, 'rgba(0,200,255,0.85)');
  g.addColorStop(0.75, 'rgba(0,140,255,0.18)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 128);
  sharedNitroFlameTex = new THREE.CanvasTexture(c);
  sharedNitroFlameTex.colorSpace = THREE.SRGBColorSpace;
  return sharedNitroFlameTex;
}

interface CachedNormTransform {
  rotY: number;
  offsetX: number;
  offsetY: number;
  offsetZ: number;
  sx: number;
  sy: number;
  sz: number;
  measuredW: number;
  measuredH: number;
  measuredL: number;
}
const normTransformCache = new Map<string, CachedNormTransform>();

function measureTrueBounds(root: THREE.Object3D): THREE.Box3 {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3();
  const v = new THREE.Vector3();
  root.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (!m.isMesh || !m.geometry) return;
    const pos = m.geometry.getAttribute('position');
    if (!pos) return;
    const mw = m.matrixWorld;
    const step = pos.count > 4000 ? Math.max(1, Math.floor(pos.count / 2000)) : 1;
    for (let i = 0; i < pos.count; i += step) {
      v.fromBufferAttribute(pos, i).applyMatrix4(mw);
      if (Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z)) {
        box.expandByPoint(v);
      }
    }
  });
  if (box.isEmpty()) box.setFromObject(root);
  return box;
}

interface GLBMountResult {
  root: THREE.Group;
  paintMats: THREE.MeshStandardMaterial[];
  wheelFinishMats: THREE.MeshStandardMaterial[];
  wheelRigs: WheelRig[];
  glbSteeringWheel?: THREE.Object3D;
  measuredH: number;
  measuredW: number;
  measuredL: number;
  ownedGeos: THREE.BufferGeometry[];
  ownedMats: THREE.Material[];
}

function wrapWheelPivot(
  node: THREE.Object3D,
  isFront: boolean,
  spinAxis: 'x' | 'y' | 'z' = 'x',
  spinSign = 1,
  steerSign = 1
): WheelRig | null {
  const parent = node.parent;
  if (!parent) return null;
  const steerPivot = new THREE.Group();
  steerPivot.name = `steer_${node.name}`;
  steerPivot.position.copy(node.position);
  steerPivot.rotation.set(0, 0, 0);
  steerPivot.scale.set(1, 1, 1);

  const spinPivot = new THREE.Group();
  spinPivot.name = `spin_${node.name}`;
  spinPivot.rotation.set(0, 0, 0);

  parent.add(steerPivot);
  steerPivot.add(spinPivot);
  node.position.set(0, 0, 0);
  spinPivot.add(node);

  return {
    steerPivot,
    spinPivot,
    baseY: steerPivot.position.y,
    spinAxis,
    spinSign,
    steerSign,
    isFront,
  };
}

function groupAndWrapWheels(
  parent: THREE.Object3D,
  nodes: THREE.Object3D[],
  isFront: boolean,
  label: string
): WheelRig | null {
  if (nodes.length === 0) return null;
  parent.updateMatrixWorld(true);
  const box = new THREE.Box3();
  const tmp = new THREE.Box3();
  for (const n of nodes) {
    tmp.setFromObject(n);
    box.union(tmp);
  }
  const worldCenter = box.getCenter(new THREE.Vector3());
  const localCenter = parent.worldToLocal(worldCenter.clone());

  const steerPivot = new THREE.Group();
  steerPivot.name = `steer_${label}`;
  steerPivot.position.copy(localCenter);
  const spinPivot = new THREE.Group();
  spinPivot.name = `spin_${label}`;
  parent.add(steerPivot);
  steerPivot.add(spinPivot);
  for (const n of nodes) spinPivot.attach(n);

  return {
    steerPivot,
    spinPivot,
    baseY: steerPivot.position.y,
    spinAxis: 'x',
    spinSign: 1,
    steerSign: 1,
    isFront,
  };
}

/** Merges non-wheel static submeshes inside traffic/parked cars into at most 4 draw calls (paint, glass/trim, lights, wheels) */
function batchStaticNonWheelMeshes(
  root: THREE.Object3D,
  specColorHex: number,
  ownedGeos: THREE.BufferGeometry[],
  ownedMats: THREE.Material[]
): void {
  const paintGeos: THREE.BufferGeometry[] = [];
  const darkTrimGeos: THREE.BufferGeometry[] = [];
  const lightGeos: THREE.BufferGeometry[] = [];
  const wheelGeos: THREE.BufferGeometry[] = [];
  const toRemove: THREE.Mesh[] = [];

  root.updateMatrixWorld(true);
  const invRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();

  root.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (!m.isMesh || !m.visible) return;
    const oName = (m.name || '').toLowerCase();
    const pName = (m.parent?.name || '').toLowerCase();
    if (/steer|door|wheel_fl|wheel_fr|wheel_rl|wheel_rr|wheel\.00|wheel\.ft|wheel\.bk|cg:w/i.test(oName + ' ' + pName)) {
      return;
    }
    if (!m.geometry?.getAttribute('position')) return;

    const mat = Array.isArray(m.material) ? m.material[0] : m.material;
    const mName = (mat?.name || '').toLowerCase();

    let g = m.geometry.clone();
    if (g.index) {
      const ni = g.toNonIndexed();
      g.dispose();
      g = ni;
    }
    for (const attr of Object.keys(g.attributes)) {
      if (attr !== 'position' && attr !== 'normal' && attr !== 'uv') {
        g.deleteAttribute(attr);
      }
    }
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    if (!g.getAttribute('uv')) {
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count * 2), 2));
    }
    const relMat = new THREE.Matrix4().multiplyMatrices(invRoot, m.matrixWorld);
    g.applyMatrix4(relMat);

    const isWheel = /wheel|rim|tire|tyre/i.test(oName) || /wheel|tire/i.test(mName);
    const isLight = /light|lamp|led|tail|head|brake|signal/i.test(oName) || /light|lamp|led|emissive/i.test(mName);
    const isPaint = /body_color|primary|carpaint|body151|paint|bodywork|paint/i.test(mName) || oName === 'body';

    if (isWheel) {
      wheelGeos.push(g);
      toRemove.push(m);
    } else if (isLight) {
      lightGeos.push(g);
      toRemove.push(m);
    } else if (isPaint) {
      paintGeos.push(g);
      toRemove.push(m);
    } else {
      // Skip heavy interior/dash/dial clutter on distant traffic cars to save triangles & VRAM!
      if (/interior|seat|dash|dial|speaker|screw/i.test(oName) || /interior|seat/i.test(mName)) {
        g.dispose();
        toRemove.push(m);
        return;
      }
      darkTrimGeos.push(g);
      toRemove.push(m);
    }
  });

  for (const m of toRemove) m.parent?.remove(m);

  const addMerged = (geos: THREE.BufferGeometry[], mat: THREE.Material, name: string) => {
    if (geos.length === 0) return;
    const merged = mergeGeometries(geos, false);
    for (const g of geos) g.dispose();
    if (!merged) return;
    ownedGeos.push(merged);
    const mesh = new THREE.Mesh(merged, mat);
    mesh.name = name;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    root.add(mesh);
  };

  const paintMat = new THREE.MeshStandardMaterial({
    color: specColorHex,
    metalness: 0.52,
    roughness: 0.28,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x18202e,
    roughness: 0.45,
    metalness: 0.55,
  });
  const lightMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    emissive: new THREE.Color(0xff3344),
    emissiveIntensity: 0.75,
    roughness: 0.25,
  });
  const wheelMat = new THREE.MeshStandardMaterial({
    color: 0x151922,
    roughness: 0.78,
    metalness: 0.25,
  });
  ownedMats.push(paintMat, trimMat, lightMat, wheelMat);

  addMerged(paintGeos, paintMat, 'batched_paint');
  addMerged(darkTrimGeos, trimMat, 'batched_trim');
  addMerged(lightGeos, lightMat, 'batched_lights');
  addMerged(wheelGeos, wheelMat, 'batched_wheels');
}

function buildNormalizedGLB(
  spec: VehicleSpec,
  shared: SharedShaderUniforms,
  isHero = true,
  batchStatic = false
): GLBMountResult | null {
  if (!sharedAssetsRef) return null;
  const raw = sharedAssetsRef.vehicles[spec.glbKey];
  if (!raw) return null;

  const clone = raw.clone(true);
  const paintMats: THREE.MeshStandardMaterial[] = [];
  const wheelFinishMats: THREE.MeshStandardMaterial[] = [];
  const ownedGeos: THREE.BufferGeometry[] = [];
  const ownedMats: THREE.Material[] = [];

  let rotY = 0;
  let targetLen = 4.62;
  let targetW = 1.94;
  let targetH = 1.34;

  if (spec.glbKey === 'ferrari') {
    rotY = Math.PI;
    targetLen = 4.55;
    targetW = 1.98;
    targetH = 1.26;
  } else if (spec.glbKey === 'bmwM4') {
    rotY = 0;
    targetLen = 4.72;
    targetW = 1.94;
    targetH = 1.38;
  } else if (spec.glbKey === 'nissanR35') {
    rotY = Math.PI / 2;
    targetLen = 4.68;
    targetW = 1.96;
    targetH = 1.36;
  } else if (spec.glbKey === 'fordFocus') {
    rotY = Math.PI;
    targetLen = 4.6;
    targetW = 1.9;
    targetH = 1.46;
    clone.traverse((o) => {
      if (/door_l|door_r/i.test(o.name)) o.rotation.set(0, 0, 0);
    });
  } else if (spec.glbKey === 'fadeswatSuv') {
    rotY = -Math.PI / 2;
    targetLen = 5.02;
    targetW = 2.04;
    targetH = 1.82;
  } else if (spec.glbKey === 'chevyVan') {
    rotY = 0;
    targetLen = 5.12;
    targetW = 2.02;
    targetH = 2.04;
  } else if (spec.glbKey === 'pickupTruck') {
    rotY = 0;
    targetLen = 5.3;
    targetW = 2.1;
    targetH = 1.94;
  }

  clone.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const m = obj as THREE.Mesh;
      const oName = (obj.name || '').toLowerCase();
      const isTinyPart = /interior|seat|dash|dial|mirror|trim|caliper|badge|logo|emblem|screw|handle|grille|speaker/i.test(oName);
      m.castShadow = isHero && !isTinyPart;
      m.receiveShadow = isHero;

      const mats = Array.isArray(m.material) ? m.material : [m.material];
      const newMats = mats.map((mat) => {
        if (!mat) return mat;
        const mName = (mat.name || '').toLowerCase();
        const isBmwBodyPaint =
          spec.glbKey === 'bmwM4' &&
          (mName.includes('body151') || mName.includes('palettematerial001') || mName.includes('palettematerial002'));
        const isPaint =
          mName === 'body_color' ||
          mName === 'primary' ||
          mName === 'carpaint_body_mat' ||
          mName.includes('body151') ||
          mName.includes('carpaint') ||
          mName === 'cgphong5sg1' ||
          (spec.glbKey === 'nissanR35' && mName === 'palettematerial001') ||
          (spec.glbKey === 'fadeswatSuv' && mName === 'material_0_16') ||
          (oName === 'body' && spec.glbKey !== 'bmwM4');

        const isWheelRim = /rim|wheel_rim|alloy/i.test(mName) || /rim/i.test(oName);
        const isBmwLivery = spec.glbKey === 'bmwM4' && mName.includes('livery');
        const isBmwLed = spec.glbKey === 'bmwM4' && mName.includes('led111');

        if (isPaint || isBmwBodyPaint) {
          if (!isHero) {
            // Traffic / parked non-player vehicles: clean, fast MeshStandardMaterial (NO Clearcoat Metallic Flake GLSL bloat!)
            const fastPaint = new THREE.MeshStandardMaterial({
              color: spec.color,
              metalness: 0.5,
              roughness: 0.3,
              side: THREE.DoubleSide,
            });
            paintMats.push(fastPaint);
            ownedMats.push(fastPaint);
            return fastPaint;
          }
          const cloned = (mat as THREE.MeshStandardMaterial).clone();
          cloned.color?.setHex(spec.color);
          cloned.side = THREE.DoubleSide;
          if ('metalness' in cloned) cloned.metalness = Math.max(0.58, Math.min(0.78, cloned.metalness ?? 0.62));
          // CRITICAL FIX: NEVER allow roughness === 0 (causes pitch-black rear & specular singularities on BMW M4!)
          if ('roughness' in cloned) cloned.roughness = THREE.MathUtils.clamp(0.19, 0.14, 0.62);
          // Automotive Clearcoat Metallic Flake + Pearl Flip + Orange-Peel + Dynamic Reflection on hero player car!
          if ((cloned as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial) {
            const phys = cloned as THREE.MeshPhysicalMaterial;
            phys.clearcoat = 1.0;
            phys.clearcoatRoughness = 0.055;
            enhanceVehicleFresnelMaterial(phys, shared, 0.62, 1.15);
          } else {
            enhanceVehicleFresnelMaterial(cloned, shared, 0.58, 1.05);
          }
          paintMats.push(cloned);
          ownedMats.push(cloned);
          return cloned;
        }
        if (isBmwLivery) {
          // Replace harsh black zero-roughness BMW racing decal overlay with clean satin carbon accent
          const cloned = (mat as THREE.MeshStandardMaterial).clone();
          cloned.color?.setHex(spec.accentColor || 0x1e2633);
          cloned.roughness = 0.42;
          cloned.metalness = 0.28;
          cloned.side = THREE.DoubleSide;
          ownedMats.push(cloned);
          return cloned;
        }
        if (isBmwLed) {
          // Crisp illuminated LED tail/headlight clusters on BMW M4!
          const cloned = (mat as THREE.MeshStandardMaterial).clone();
          cloned.roughness = 0.18;
          cloned.metalness = 0.1;
          if ('emissive' in cloned) {
            cloned.emissive = new THREE.Color(0xff2238);
            cloned.emissiveIntensity = 1.6;
          }
          ownedMats.push(cloned);
          return cloned;
        }
        if (isWheelRim && isHero) {
          const cloned = (mat as THREE.MeshStandardMaterial).clone();
          cloned.roughness = Math.max(0.22, cloned.roughness ?? 0.25);
          cloned.metalness = Math.min(0.85, cloned.metalness ?? 0.78);
          wheelFinishMats.push(cloned);
          ownedMats.push(cloned);
          return cloned;
        }
        // Universal PBR safety sanitization for ALL remaining vehicle materials (eliminates zero-roughness pitch-black panels!)
        if ((mat as THREE.MeshStandardMaterial).isMeshStandardMaterial || (mat as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial) {
          const std = mat as THREE.MeshStandardMaterial;
          const needsFix =
            (std.roughness ?? 0.5) < 0.14 ||
            (std.roughness ?? 0.5) > 0.98 ||
            (std.color && std.color.r < 0.03 && std.color.g < 0.03 && std.color.b < 0.03);
          if (needsFix) {
            const cloned = std.clone();
            cloned.roughness = THREE.MathUtils.clamp(cloned.roughness ?? 0.45, 0.18, 0.92);
            cloned.metalness = THREE.MathUtils.clamp(cloned.metalness ?? 0.25, 0.04, 0.78);
            if (cloned.color && cloned.color.r < 0.04 && cloned.color.g < 0.04 && cloned.color.b < 0.04) {
              cloned.color.setHex(0x222833);
            }
            if (spec.glbKey === 'bmwM4') cloned.side = THREE.DoubleSide;
            ownedMats.push(cloned);
            return cloned;
          }
        }
        return mat;
      });
      m.material = Array.isArray(m.material) ? newMats : newMats[0];
    }
  });

  const pivot = new THREE.Group();
  const orientWrap = new THREE.Group();
  orientWrap.rotation.y = rotY;
  orientWrap.add(clone);

  let xf = normTransformCache.get(spec.glbKey);
  if (!xf) {
    const box = measureTrueBounds(orientWrap);
    const sz = box.getSize(new THREE.Vector3());
    let finalRotY = rotY;
    let useBox = box;
    let useSz = sz;
    if (sz.x > sz.z * 1.15) {
      finalRotY = rotY + Math.PI / 2;
      orientWrap.rotation.y = finalRotY;
      useBox = measureTrueBounds(orientWrap);
      useSz = useBox.getSize(new THREE.Vector3());
    }
    const center = useBox.getCenter(new THREE.Vector3());
    const scaleByH = useSz.y > 0.001 ? targetH / useSz.y : 1;
    const scaleByL = useSz.z > 0.001 ? targetLen / useSz.z : 1;
    const uniformScale = Math.max(scaleByL, scaleByH * 0.94);
    xf = {
      rotY: finalRotY,
      offsetX: -center.x,
      offsetY: -useBox.min.y,
      offsetZ: -center.z,
      sx: uniformScale,
      sy: uniformScale,
      sz: uniformScale,
      measuredW: useSz.x * uniformScale,
      measuredH: useSz.y * uniformScale,
      measuredL: useSz.z * uniformScale,
    };
    normTransformCache.set(spec.glbKey, xf);
  }
  orientWrap.rotation.y = xf.rotY;
  orientWrap.position.set(xf.offsetX, xf.offsetY, xf.offsetZ);
  pivot.scale.set(xf.sx, xf.sy, xf.sz);
  pivot.add(orientWrap);

  const wheelRigs: WheelRig[] = [];
  let glbSteeringWheel: THREE.Object3D | undefined;

  if (spec.glbKey === 'ferrari') {
    const map: [string, boolean][] = [
      ['wheel_fl', true],
      ['wheel_fr', true],
      ['wheel_rl', false],
      ['wheel_rr', false],
    ];
    for (const [nm, isF] of map) {
      const n = clone.getObjectByName(nm);
      if (n) {
        const rig = wrapWheelPivot(n, isF, 'x', -1, 1);
        if (rig) wheelRigs.push(rig);
      }
    }
    const sw = clone.getObjectByName('steering_wheel');
    if (sw) glbSteeringWheel = sw;
  } else if (spec.glbKey === 'pickupTruck') {
    const map: [string, boolean][] = [
      ['Wheel_Front_L_05', true],
      ['Wheel_Front_R_06', true],
      ['Wheel_Rear_L_08', false],
      ['Wheel_Rear_R_07', false],
      ['wheel-front-left', true],
      ['wheel-front-right', true],
      ['wheel-back-left', false],
      ['wheel-back-right', false],
    ];
    for (const [nm, isF] of map) {
      const n = clone.getObjectByName(nm);
      if (n) {
        const rig = wrapWheelPivot(n, isF, 'x', 1, 1);
        if (rig) wheelRigs.push(rig);
      }
    }
  } else if (spec.glbKey === 'fordFocus') {
    const wheelDummy = clone.getObjectByName('wheel_rf_dummy');
    if (wheelDummy) {
      const map: [string, boolean][] = [
        ['wheel.003', true],
        ['wheel', true],
        ['wheel.002', false],
        ['wheel.001', false],
      ];
      for (const [nm, isF] of map) {
        const n = wheelDummy.getObjectByName(nm);
        if (n) {
          const rig = wrapWheelPivot(n, isF, 'x', -1, 1);
          if (rig) wheelRigs.push(rig);
        }
      }
    }
  } else if (spec.glbKey === 'chevyVan') {
    const directMap: [string, boolean][] = [
      ['wheel-front-left', true],
      ['wheel-front-right', true],
      ['wheel-back-left', false],
      ['wheel-back-right', false],
    ];
    let boundDirect = 0;
    for (const [nm, isF] of directMap) {
      const n = clone.getObjectByName(nm);
      if (n) {
        const rig = wrapWheelPivot(n, isF, 'x', 1, 1);
        if (rig) {
          wheelRigs.push(rig);
          boundDirect++;
        }
      }
    }
    const groups: [string[], boolean, string][] = [
      [['CG:W1', 'CG:W1RIM_1', 'CG:W1polySurface20', 'CG:W1Disk_1'], true, 'FL'],
      [['CG:W2', 'CG:W2Rim_2', 'CG:W2polySurface21', 'CG:W2Disk_2'], true, 'FR'],
      [['CG:W3', 'CG:W3Rim_3', 'CG:W3polySurface18', 'CG:W3Disk_3'], false, 'RL'],
      [['CG:W4', 'CG:W4Rim_4', 'CG:W4polySurface19', 'CG:W4Disk_4'], false, 'RR'],
    ];
    for (const [names, isF, label] of groups) {
      const found: THREE.Object3D[] = [];
      for (const nm of names) {
        const n = clone.getObjectByName(nm);
        if (n) found.push(n);
      }
      if (found.length > 0 && found[0].parent) {
        const rig = groupAndWrapWheels(found[0].parent, found, isF, label);
        if (rig) wheelRigs.push(rig);
      }
    }
  } else if (spec.glbKey === 'nissanR35') {
    const map: [string, boolean][] = [
      ['Wheel.Ft.L', true],
      ['Wheel.Ft.R', true],
      ['Wheel.Bk.L', false],
      ['Wheel.Bk.R', false],
    ];
    for (const [nm, isF] of map) {
      const n = clone.getObjectByName(nm);
      if (n) {
        const rig = wrapWheelPivot(n, isF, 'x', 1, 1);
        if (rig) wheelRigs.push(rig);
      }
    }
  }

  if (batchStatic) {
    batchStaticNonWheelMeshes(pivot, spec.color, ownedGeos, ownedMats);
  }

  return {
    root: pivot,
    paintMats,
    wheelFinishMats,
    wheelRigs,
    glbSteeringWheel,
    measuredH: xf.measuredH,
    measuredW: xf.measuredW,
    measuredL: xf.measuredL,
    ownedGeos,
    ownedMats,
  };
}

function createProceduralFallbackBody(
  spec: VehicleSpec,
  paintMat: THREE.MeshStandardMaterial,
  carbonMat: THREE.Material
): THREE.Group {
  const g = new THREE.Group();
  const lift = spec.isLifted ? 0.26 : 0;
  const bodyH = spec.isLifted ? 0.72 : 0.54;
  const lower = new THREE.Mesh(_sculptedCarGeos.bodyGeo, paintMat);
  lower.scale.set(0.98, bodyH, 2.26);
  lower.position.y = 0.56 + lift * 0.5;
  lower.castShadow = true;
  g.add(lower);
  const hood = new THREE.Mesh(_sculptedCarGeos.bodyGeo, paintMat);
  hood.scale.set(0.92, 0.2, 0.94);
  hood.position.set(0, 0.78 + lift * 0.4, 1.28);
  hood.rotation.x = 0.12;
  g.add(hood);
  const cabin = new THREE.Mesh(_sculptedCarGeos.cabinGeo, carbonMat);
  cabin.scale.set(0.84, spec.isLifted ? 0.76 : 0.52, spec.isLifted ? 1.54 : 1.14);
  cabin.position.set(0, 1.06 + lift, -0.18);
  cabin.castShadow = true;
  g.add(cabin);
  const roof = new THREE.Mesh(_sculptedCarGeos.bodyGeo, paintMat);
  roof.scale.set(0.72, 0.1, spec.isLifted ? 1.18 : 0.86);
  roof.position.set(0, (spec.isLifted ? 1.44 : 1.32) + lift, -0.22);
  g.add(roof);
  for (const sx of [-0.62, 0.62]) {
    const hl = new THREE.Mesh(_sculptedCarGeos.ledGeo, _sharedHeadLedMat);
    hl.scale.set(0.44, 0.09, 0.08);
    hl.position.set(sx, 0.7 + lift * 0.3, 2.24);
    const tl = new THREE.Mesh(_sculptedCarGeos.ledGeo, _sharedTailLedMat);
    tl.scale.set(0.46, 0.09, 0.08);
    tl.position.set(sx, 0.78 + lift * 0.3, -2.24);
    g.add(hl, tl);
  }
  return g;
}

function createDigitalClusterTexture(): THREE.Texture {
  if (typeof document === 'undefined') {
    const t = new THREE.DataTexture(new Uint8Array([5, 18, 32, 255]), 1, 1);
    t.needsUpdate = true;
    return t;
  }
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 96;
  const ctx = c.getContext('2d');
  if (!ctx) {
    const t = new THREE.DataTexture(new Uint8Array([5, 18, 32, 255]), 1, 1);
    t.needsUpdate = true;
    return t;
  }
  ctx.fillStyle = '#040914';
  ctx.fillRect(0, 0, 256, 96);
  // Crisp dual circular sport gauges (Tach left, Speedo right)
  ctx.strokeStyle = '#00e5ff';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(64, 48, 32, Math.PI * 0.72, Math.PI * 2.28);
  ctx.stroke();
  ctx.strokeStyle = '#ff3b5c';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(64, 48, 32, -Math.PI * 0.15, Math.PI * 0.35);
  ctx.stroke();

  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(192, 48, 32, Math.PI * 0.72, Math.PI * 2.28);
  ctx.stroke();

  // Digital center gear + shift LEDs
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 34px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('1', 128, 60);
  for (let i = 0; i < 6; i++) {
    ctx.fillStyle = i < 3 ? '#22d3ee' : '#334155';
    ctx.fillRect(98 + i * 11, 14, 8, 6);
  }
  ctx.fillStyle = '#94a3b8';
  ctx.font = 'bold 11px sans-serif';
  ctx.fillText('SOLARA SPORT', 128, 82);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Sleek, low-profile AAA Sports Cockpit Interior.
 * Sits cleanly BELOW eye level so the road & panoramic windshield stay 100% clear (NO black box blocking view!).
 */
function buildCockpitInterior(
  spec: VehicleSpec,
  measuredH: number,
  carbonMat: THREE.Material,
  paintMat: THREE.Material
): THREE.Group {
  const dashGroup = new THREE.Group();
  dashGroup.name = 'cockpitRig';
  const roofH = measuredH || (spec.isLifted ? 1.85 : 1.36);
  // Keep dashboard sleek & low so Cockpit camera (at y = roofH * 0.78) sees a wide, clear, scenic view of Solara Bay!
  const dashY = roofH * 0.46;

  // Sculpted low-profile carbon dashboard cowl (slim & curved, never a giant wall!)
  const dash = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.13, 0.48), carbonMat);
  dash.position.set(0, dashY, 0.66);
  dash.rotation.x = -0.06;
  dashGroup.add(dash);

  // Sloped front hood visible subtly ahead of the windshield
  const hood = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.06, 1.42), paintMat);
  hood.position.set(0, dashY - 0.06, 1.54);
  hood.rotation.x = 0.04;
  hood.name = 'cockpitHood';
  hood.visible = false;
  dashGroup.add(hood);

  // Hood / Bonnet Camera real sculpted hood shroud
  const hoodCamShroud = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.08, 1.15), paintMat);
  hoodCamShroud.position.set(0, dashY + 0.04, 1.38);
  hoodCamShroud.rotation.x = 0.03;
  hoodCamShroud.name = 'hoodViewShroud';
  hoodCamShroud.visible = false;
  dashGroup.add(hoodCamShroud);

  // Real high-contrast digital gauge cluster embedded flush behind steering wheel
  const clusterMat = new THREE.MeshBasicMaterial({
    map: createDigitalClusterTexture(),
    toneMapped: false,
  });
  const clusterFrame = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.16, 0.06), carbonMat);
  clusterFrame.position.set(0.32, dashY + 0.09, 0.54);
  const clusterScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.145), clusterMat);
  clusterScreen.position.set(0.32, dashY + 0.095, 0.505);
  clusterScreen.rotation.y = Math.PI;
  dashGroup.add(clusterFrame, clusterScreen);

  // Slim carbon center console & glowing ambient trim strip
  const consoleBox = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.12, 0.68), carbonMat);
  consoleBox.position.set(0, dashY - 0.04, 0.22);
  dashGroup.add(consoleBox);

  const ambientStripMat = new THREE.MeshBasicMaterial({ color: 0x00d4ff });
  const ambientStrip = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.014, 0.02), ambientStripMat);
  ambientStrip.position.set(0, dashY + 0.02, 0.43);
  dashGroup.add(ambientStrip);

  // Sleek frameless rear-view mirror tucked neatly near top of windshield (never blocking road!)
  const mirrorFrame = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.075, 0.035), carbonMat);
  mirrorFrame.position.set(0, roofH * 0.96, 0.46);
  const mirrorGlass = new THREE.Mesh(
    new THREE.PlaneGeometry(0.25, 0.055),
    new THREE.MeshStandardMaterial({ color: 0x94b8d8, metalness: 0.92, roughness: 0.08 })
  );
  mirrorGlass.position.set(0, roofH * 0.96, 0.44);
  mirrorGlass.rotation.y = Math.PI;
  dashGroup.add(mirrorFrame, mirrorGlass);

  // Slim raked A-pillars framing the panoramic windshield cleanly
  for (const sx of [-0.71, 0.71]) {
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.62, 0.065), carbonMat);
    pillar.position.set(sx, dashY + 0.31, 0.56);
    pillar.rotation.x = -0.58;
    dashGroup.add(pillar);
  }
  return dashGroup;
}

function createSteeringWheelMesh(carbonMat: THREE.Material, rimMat: THREE.Material): THREE.Group {
  const sw = new THREE.Group();
  sw.name = 'cockpitSteeringWheel';
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.165, 0.021, 10, 28), carbonMat);
  sw.add(ring);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.06, 0.04, 14), carbonMat);
  hub.rotation.x = Math.PI / 2;
  sw.add(hub);
  const spokeH = new THREE.Mesh(new THREE.BoxGeometry(0.31, 0.028, 0.022), rimMat);
  sw.add(spokeH);
  const spokeV = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.15, 0.022), rimMat);
  spokeV.position.y = -0.075;
  sw.add(spokeV);
  const topMark = new THREE.Mesh(
    new THREE.BoxGeometry(0.026, 0.036, 0.042),
    new THREE.MeshBasicMaterial({ color: 0xff3b30 })
  );
  topMark.position.y = 0.165;
  sw.add(topMark);
  return sw;
}

/** Shared sculpted modern vehicle geometries for ultra-fast, realistic traffic & parked car rendering (ZERO Roblox boxes!) */
const _sculptedCarGeos = (() => {
  // Sculpted aerodynamic fastback/sedan lower hull with beveled nose & tapered rear deck
  const bodyGeo = new THREE.CylinderGeometry(1.0, 1.04, 1.0, 8, 1);
  bodyGeo.rotateY(Math.PI / 8);
  // Sculpted aerodynamic sloped cabin glass
  const cabinGeo = new THREE.CylinderGeometry(0.84, 1.06, 1.0, 8, 1);
  cabinGeo.rotateY(Math.PI / 8);
  // Roof crown cap
  const roofGeo = new THREE.BoxGeometry(1, 1, 1);
  // Wheel tire + alloy rim
  const tireGeo = new THREE.CylinderGeometry(0.35, 0.35, 0.26, 14);
  tireGeo.rotateZ(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(0.23, 0.23, 0.28, 10);
  rimGeo.rotateZ(Math.PI / 2);
  // Sleek recessed LED strip & bumper
  const ledGeo = new THREE.BoxGeometry(1, 1, 1);
  return { bodyGeo, cabinGeo, roofGeo, tireGeo, rimGeo, ledGeo };
})();

const _sharedGlassMat = new THREE.MeshStandardMaterial({
  color: 0x0d1522,
  roughness: 0.14,
  metalness: 0.82,
});
const _sharedTireMat = new THREE.MeshStandardMaterial({
  color: 0x11141c,
  roughness: 0.86,
  metalness: 0.12,
});
const _sharedRimMat = new THREE.MeshStandardMaterial({
  color: 0xdbe4ef,
  roughness: 0.22,
  metalness: 0.88,
});
const _sharedHeadLedMat = new THREE.MeshBasicMaterial({ color: 0xf0f9ff });
const _sharedTailLedMat = new THREE.MeshBasicMaterial({ color: 0xff2444 });

// Pre-merged shared proxy geometries (cached ONCE: 4 draw calls per proxy car instead of 18!)
const _mergedProxyGeoCache = new Map<string, { paint: THREE.BufferGeometry; trim: THREE.BufferGeometry; wheels: THREE.BufferGeometry; leds: THREE.BufferGeometry }>();

function getMergedCarProxyGeos(isVanOrSuv: boolean) {
  const key = isVanOrSuv ? 'suv' : 'sedan';
  const cached = _mergedProxyGeoCache.get(key);
  if (cached) return cached;

  const dummy = new THREE.Object3D();
  const prep = (base: THREE.BufferGeometry, px: number, py: number, pz: number, sx: number, sy: number, sz: number, rx = 0) => {
    const g = base.index ? base.toNonIndexed() : base.clone();
    for (const attr of Object.keys(g.attributes)) {
      if (attr !== 'position' && attr !== 'normal') g.deleteAttribute(attr);
    }
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    dummy.position.set(px, py, pz);
    dummy.rotation.set(rx, 0, 0);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    g.applyMatrix4(dummy.matrix);
    return g;
  };

  const bodyH = isVanOrSuv ? 0.68 : 0.48;
  const bodyY = 0.52 + bodyH * 0.32;
  const cabH = isVanOrSuv ? 0.74 : 0.5;
  const cabLen = isVanOrSuv ? 1.56 : 1.12;
  const cabY = bodyY + bodyH * 0.5 + cabH * 0.42;

  const paintParts = [
    prep(_sculptedCarGeos.bodyGeo, 0, bodyY, 0, 0.98, bodyH, 2.22),
    prep(_sculptedCarGeos.bodyGeo, 0, bodyY + bodyH * 0.42, 1.24, 0.92, 0.18, 0.92, 0.13),
    prep(_sculptedCarGeos.bodyGeo, 0, bodyY + bodyH * 0.44, -1.34, 0.94, 0.2, 0.82, -0.1),
    prep(_sculptedCarGeos.bodyGeo, 0, cabY + cabH * 0.48, -0.22, 0.72, 0.1, cabLen * 0.78),
  ];
  const paint = mergeGeometries(paintParts, false) ?? new THREE.BoxGeometry(1.9, 0.8, 4.4);
  paintParts.forEach((p) => p.dispose());

  const trimParts = [
    prep(_sculptedCarGeos.cabinGeo, 0, cabY, -0.18, 0.84, cabH, cabLen),
    prep(_sculptedCarGeos.ledGeo, 0, bodyY - 0.04, 2.16, 1.62, 0.22, 0.14),
    prep(_sculptedCarGeos.ledGeo, 0, bodyY - 0.1, -2.16, 1.68, 0.22, 0.16),
  ];
  const trim = mergeGeometries(trimParts, false) ?? new THREE.BoxGeometry(1.6, 0.5, 2.0);
  trimParts.forEach((p) => p.dispose());

  const wheelOffsets: [number, number, number][] = [
    [-0.92, 0.35, 1.32],
    [0.92, 0.35, 1.32],
    [-0.92, 0.35, -1.32],
    [0.92, 0.35, -1.32],
  ];
  const wheelParts: THREE.BufferGeometry[] = [];
  for (const [wx, wy, wz] of wheelOffsets) {
    wheelParts.push(prep(_sculptedCarGeos.tireGeo, wx, wy, wz, 1, 1, 1));
  }
  const wheels = mergeGeometries(wheelParts, false) ?? new THREE.BoxGeometry(1.8, 0.6, 2.6);
  wheelParts.forEach((p) => p.dispose());

  const ledParts: THREE.BufferGeometry[] = [];
  for (const sx of [-0.62, 0.62]) {
    ledParts.push(prep(_sculptedCarGeos.ledGeo, sx, bodyY + 0.12, 2.22, 0.42, 0.09, 0.08));
    ledParts.push(prep(_sculptedCarGeos.ledGeo, sx, bodyY + 0.18, -2.22, 0.46, 0.085, 0.08));
  }
  const leds = mergeGeometries(ledParts, false) ?? new THREE.BoxGeometry(1.6, 0.1, 4.4);
  ledParts.forEach((p) => p.dispose());

  paint.userData = { sharedAsset: true };
  trim.userData = { sharedAsset: true };
  wheels.userData = { sharedAsset: true };
  leds.userData = { sharedAsset: true };
  const entry = { paint, trim, wheels, leds };
  _mergedProxyGeoCache.set(key, entry);
  return entry;
}

/** Ultra-fast 4-draw-call sculpted modern vehicle proxy (shared merged geometries, lightweight paint, zero Clearcoat GLSL overhead!) */
export function createLowDetailVehicleProxy(
  colorHex: number,
  isVanOrSuv = false
): THREE.Group {
  const g = new THREE.Group();
  const geos = getMergedCarProxyGeos(isVanOrSuv);
  const paint = new THREE.MeshStandardMaterial({
    color: colorHex,
    metalness: 0.52,
    roughness: 0.28,
  });
  const bodyMesh = new THREE.Mesh(geos.paint, paint);
  bodyMesh.castShadow = false;
  const trimMesh = new THREE.Mesh(geos.trim, _sharedGlassMat);
  const wheelMesh = new THREE.Mesh(geos.wheels, _sharedTireMat);
  const ledMesh = new THREE.Mesh(geos.leds, _sharedHeadLedMat);
  g.add(bodyMesh, trimMesh, wheelMesh, ledMesh);
  return g;
}

export interface InstancedParkedCarSpec {
  x: number;
  y: number;
  z: number;
  hdg: number;
  colorHex: number;
  suv?: boolean;
}

/**
 * Renders ALL curb-parked cars in Solara Bay in ONLY 4 InstancedMesh draw calls total
 * (instead of 200+ draw calls!) with sculpted modern silhouettes & clearcoat colors.
 */
export function createInstancedParkedCarFleet(cars: InstancedParkedCarSpec[]): THREE.Group {
  const root = new THREE.Group();
  root.name = 'InstancedParkedCarFleet';
  const n = cars.length;
  if (n === 0) return root;

  const paintMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    metalness: 0.65,
    roughness: 0.22,
  });
  const bodyInst = new THREE.InstancedMesh(_sculptedCarGeos.bodyGeo, paintMat, n * 3);
  const cabinInst = new THREE.InstancedMesh(_sculptedCarGeos.cabinGeo, _sharedGlassMat, n);
  const wheelInst = new THREE.InstancedMesh(_sculptedCarGeos.tireGeo, _sharedTireMat, n * 4);
  const ledFrontInst = new THREE.InstancedMesh(_sculptedCarGeos.ledGeo, _sharedHeadLedMat, n * 2);
  const ledRearInst = new THREE.InstancedMesh(_sculptedCarGeos.ledGeo, _sharedTailLedMat, n * 2);

  const carDummy = new THREE.Object3D();
  const partDummy = new THREE.Object3D();
  const worldMat = new THREE.Matrix4();
  const color = new THREE.Color();

  let bIdx = 0;
  let wIdx = 0;
  let lfIdx = 0;
  let lrIdx = 0;

  for (let i = 0; i < n; i++) {
    const c = cars[i];
    const suv = Boolean(c.suv);
    carDummy.position.set(c.x, c.y, c.z);
    carDummy.rotation.set(0, c.hdg, 0);
    carDummy.scale.set(1, 1, 1);
    carDummy.updateMatrix();

    const bodyH = suv ? 0.68 : 0.48;
    const bodyY = 0.52 + bodyH * 0.32;
    color.setHex(c.colorHex);

    // Lower hull + sloped hood + rear deck
    partDummy.position.set(0, bodyY, 0);
    partDummy.rotation.set(0, 0, 0);
    partDummy.scale.set(0.98, bodyH, 2.22);
    partDummy.updateMatrix();
    worldMat.multiplyMatrices(carDummy.matrix, partDummy.matrix);
    bodyInst.setMatrixAt(bIdx, worldMat);
    bodyInst.setColorAt(bIdx, color);
    bIdx++;

    partDummy.position.set(0, bodyY + bodyH * 0.42, 1.22);
    partDummy.rotation.set(0.12, 0, 0);
    partDummy.scale.set(0.92, 0.18, 0.92);
    partDummy.updateMatrix();
    worldMat.multiplyMatrices(carDummy.matrix, partDummy.matrix);
    bodyInst.setMatrixAt(bIdx, worldMat);
    bodyInst.setColorAt(bIdx, color);
    bIdx++;

    partDummy.position.set(0, bodyY + bodyH * 0.44, -1.32);
    partDummy.rotation.set(-0.1, 0, 0);
    partDummy.scale.set(0.94, 0.2, 0.82);
    partDummy.updateMatrix();
    worldMat.multiplyMatrices(carDummy.matrix, partDummy.matrix);
    bodyInst.setMatrixAt(bIdx, worldMat);
    bodyInst.setColorAt(bIdx, color);
    bIdx++;

    // Raked cabin glass
    const cabH = suv ? 0.74 : 0.5;
    const cabLen = suv ? 1.56 : 1.12;
    partDummy.position.set(0, bodyY + bodyH * 0.5 + cabH * 0.42, -0.18);
    partDummy.rotation.set(0, 0, 0);
    partDummy.scale.set(0.84, cabH, cabLen);
    partDummy.updateMatrix();
    worldMat.multiplyMatrices(carDummy.matrix, partDummy.matrix);
    cabinInst.setMatrixAt(i, worldMat);

    // 4 wheels
    const wheelOffsets: [number, number, number][] = [
      [-0.92, 0.35, 1.32],
      [0.92, 0.35, 1.32],
      [-0.92, 0.35, -1.32],
      [0.92, 0.35, -1.32],
    ];
    for (const [wx, wy, wz] of wheelOffsets) {
      partDummy.position.set(wx, wy, wz);
      partDummy.rotation.set(0, 0, 0);
      partDummy.scale.set(1, 1, 1);
      partDummy.updateMatrix();
      worldMat.multiplyMatrices(carDummy.matrix, partDummy.matrix);
      wheelInst.setMatrixAt(wIdx++, worldMat);
    }

    // Dual sleek LED headlights & taillights
    for (const sx of [-0.62, 0.62]) {
      partDummy.position.set(sx, bodyY + 0.12, 2.2);
      partDummy.rotation.set(0, 0, 0);
      partDummy.scale.set(0.42, 0.09, 0.08);
      partDummy.updateMatrix();
      worldMat.multiplyMatrices(carDummy.matrix, partDummy.matrix);
      ledFrontInst.setMatrixAt(lfIdx++, worldMat);

      partDummy.position.set(sx, bodyY + 0.18, -2.2);
      partDummy.scale.set(0.46, 0.085, 0.08);
      partDummy.updateMatrix();
      worldMat.multiplyMatrices(carDummy.matrix, partDummy.matrix);
      ledRearInst.setMatrixAt(lrIdx++, worldMat);
    }
  }

  bodyInst.instanceMatrix.needsUpdate = true;
  if (bodyInst.instanceColor) bodyInst.instanceColor.needsUpdate = true;
  cabinInst.instanceMatrix.needsUpdate = true;
  wheelInst.instanceMatrix.needsUpdate = true;
  ledFrontInst.instanceMatrix.needsUpdate = true;
  ledRearInst.instanceMatrix.needsUpdate = true;

  bodyInst.castShadow = false;
  cabinInst.castShadow = false;
  root.add(bodyInst, cabinInst, wheelInst, ledFrontInst, ledRearInst);
  return root;
}

export function createVehicleMesh(
  spec: VehicleSpec,
  shared: SharedShaderUniforms,
  isPlayerOrHero = false,
  opts?: { simplifiedParked?: boolean }
): VehicleInstance {
  const group = new THREE.Group();
  const bodyGroup = new THREE.Group();
  group.add(bodyGroup);
  const ownedGeos: THREE.BufferGeometry[] = [];
  const ownedMats: THREE.Material[] = [];

  const fullHeroFeatures = isPlayerOrHero && !opts?.simplifiedParked;

  let paintMat: THREE.MeshStandardMaterial;
  if (fullHeroFeatures) {
    const physPaint = new THREE.MeshPhysicalMaterial({
      color: spec.color,
      metalness: 0.68,
      roughness: 0.18,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
    });
    enhanceVehicleFresnelMaterial(physPaint, shared, 0.62, 1.1);
    paintMat = physPaint;
  } else {
    paintMat = new THREE.MeshStandardMaterial({
      color: spec.color,
      metalness: 0.54,
      roughness: 0.28,
    });
  }
  ownedMats.push(paintMat);

  const carbonMat = new THREE.MeshStandardMaterial({
    color: 0x151821,
    roughness: 0.42,
    metalness: 0.45,
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: 0xd8dee9,
    metalness: 0.88,
    roughness: 0.18,
  });
  ownedMats.push(carbonMat, rimMat);

  const headLightsMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: new THREE.Color(0xe0f2fe),
    emissiveIntensity: 2.8,
  });
  const brakeLightsMat = new THREE.MeshStandardMaterial({
    color: 0x991b1b,
    emissive: new THREE.Color(0xff1428),
    emissiveIntensity: 0.9,
  });
  const reverseLightsMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    emissive: new THREE.Color(0xf8fafc),
    emissiveIntensity: 0.1,
  });
  const turnLeftMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: new THREE.Color(0xff9900),
    emissiveIntensity: 0.1,
  });
  const turnRightMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: new THREE.Color(0xff9900),
    emissiveIntensity: 0.1,
  });
  ownedMats.push(headLightsMat, brakeLightsMat, reverseLightsMat, turnLeftMat, turnRightMat);

  const glbMounted = buildNormalizedGLB(spec, shared, fullHeroFeatures, !fullHeroFeatures);
  const paintMaterials: THREE.MeshStandardMaterial[] = [paintMat];
  let wheelFinishMats: THREE.MeshStandardMaterial[] = [rimMat];
  let wheelRigs: WheelRig[] = [];
  let glbSteeringWheel: THREE.Object3D | undefined;
  const measuredH = glbMounted ? glbMounted.measuredH : spec.isLifted ? 1.84 : 1.4;
  const measuredW = glbMounted ? glbMounted.measuredW : 1.92;
  const measuredL = glbMounted ? glbMounted.measuredL : 4.58;
  const roofY = measuredH;
  const lift = spec.isLifted ? 0.24 : 0;

  if (glbMounted) {
    glbMounted.root.name = 'outerBody';
    bodyGroup.add(glbMounted.root);
    for (const pm of glbMounted.paintMats) {
      paintMaterials.push(pm);
    }
    if (glbMounted.wheelFinishMats.length > 0) wheelFinishMats = glbMounted.wheelFinishMats;
    wheelRigs = glbMounted.wheelRigs;
    glbSteeringWheel = glbMounted.glbSteeringWheel;
    ownedGeos.push(...glbMounted.ownedGeos);
    ownedMats.push(...glbMounted.ownedMats);
  } else {
    const fb = createProceduralFallbackBody(spec, paintMat, carbonMat);
    fb.name = 'outerBody';
    bodyGroup.add(fb);

    // Always provide 4 working steering & spinning wheels even in procedural fallback mode!
    const wbHalf = spec.physics.wheelBaseHalf;
    const trHalf = spec.physics.trackHalf;
    const wRad = spec.physics.wheelRadius;
    const restY = spec.physics.suspensionRest;
    const tireGeo = new THREE.CylinderGeometry(wRad, wRad, 0.28, 18);
    tireGeo.rotateZ(Math.PI / 2);
    const rimGeo = new THREE.CylinderGeometry(wRad * 0.64, wRad * 0.64, 0.30, 12);
    rimGeo.rotateZ(Math.PI / 2);
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x111318, roughness: 0.88 });
    ownedGeos.push(tireGeo, rimGeo);
    ownedMats.push(tireMat);
    for (let wi = 0; wi < 4; wi++) {
      const isFront = wi < 2;
      const sx = wi % 2 === 0 ? -1 : 1;
      const steerPivot = new THREE.Group();
      steerPivot.position.set(sx * trHalf, restY + lift, isFront ? wbHalf : -wbHalf);
      const spinPivot = new THREE.Group();
      spinPivot.add(new THREE.Mesh(tireGeo, tireMat), new THREE.Mesh(rimGeo, rimMat));
      steerPivot.add(spinPivot);
      bodyGroup.add(steerPivot);
      wheelRigs.push({
        steerPivot,
        spinPivot,
        baseY: restY + lift,
        spinAxis: 'x',
        spinSign: 1,
        steerSign: 1,
        isFront,
      });
    }
  }

  if (!glbMounted) {
    const fZ = 2.22;
    const rZ = -2.22;
    for (const s of [-1, 1]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.06, 0.06), headLightsMat);
      hl.position.set(s * 0.66, 0.58 + lift, fZ);
      bodyGroup.add(hl);
      const indMat = s > 0 ? turnLeftMat : turnRightMat;
      const indF = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.05, 0.06), indMat);
      indF.position.set(s * 0.82, 0.55 + lift, fZ - 0.02);
      const indR = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.05, 0.06), indMat);
      indR.position.set(s * 0.78, 0.66 + lift, rZ + 0.02);
      const rev = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.05, 0.06), reverseLightsMat);
      rev.position.set(s * 0.44, 0.66 + lift, rZ + 0.01);
      bodyGroup.add(indF, indR, rev);
    }
    const tailBar = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.07, 0.08), brakeLightsMat);
    tailBar.position.set(0, 0.72 + lift, -2.22);
    bodyGroup.add(tailBar);
  }

  let cockpitGroup: THREE.Group | undefined;
  let steeringWheelMesh: THREE.Object3D | null = null;
  if (fullHeroFeatures) {
    cockpitGroup = buildCockpitInterior(spec, measuredH, carbonMat, paintMat);
    cockpitGroup.visible = false;
    bodyGroup.add(cockpitGroup);

    steeringWheelMesh = createSteeringWheelMesh(carbonMat, rimMat);
    steeringWheelMesh.position.set(0.32, measuredH * 0.53, 0.32);
    steeringWheelMesh.rotation.x = -0.28;
    steeringWheelMesh.visible = false;
    bodyGroup.add(steeringWheelMesh);
  }

  // Nitro flame exhausts (player/hero only to save draw calls on traffic & parked fleet)
  const nitroFlames: THREE.Mesh[] = [];
  if (fullHeroFeatures) {
    const flameMat = new THREE.MeshBasicMaterial({
      map: getNitroFlameTex(),
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    ownedMats.push(flameMat);
    const exhaustXs = spec.glbKey === 'ferrari' ? [-0.1, 0, 0.1] : [-0.46, 0.46];
    const exhaustY = spec.glbKey === 'ferrari' ? 0.32 : 0.32 + lift;
    const exhaustZ = -(measuredL * 0.51);
    const flameGeo = new THREE.PlaneGeometry(spec.glbKey === 'ferrari' ? 0.16 : 0.26, 1.05);
    flameGeo.translate(0, -0.5, 0);
    flameGeo.rotateX(Math.PI / 2);
    ownedGeos.push(flameGeo);
    for (const ex of exhaustXs) {
      const fH = new THREE.Mesh(flameGeo, flameMat);
      fH.position.set(ex, exhaustY, exhaustZ);
      fH.visible = false;
      const fV = new THREE.Mesh(flameGeo, flameMat);
      fV.rotation.z = Math.PI / 2;
      fV.position.set(ex, exhaustY, exhaustZ);
      fV.visible = false;
      bodyGroup.add(fH, fV);
      nitroFlames.push(fH, fV);
    }
  }

  let sirenRedMat: THREE.MeshStandardMaterial | undefined;
  let sirenBlueMat: THREE.MeshStandardMaterial | undefined;
  if (spec.isPolice) {
    sirenRedMat = new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: new THREE.Color(0xff0022),
      emissiveIntensity: 3.2,
    });
    sirenBlueMat = new THREE.MeshStandardMaterial({
      color: 0x3b82f6,
      emissive: new THREE.Color(0x0088ff),
      emissiveIntensity: 3.2,
    });
    ownedMats.push(sirenRedMat, sirenBlueMat);
    const baseMount = new THREE.Mesh(new THREE.BoxGeometry(1.14, 0.08, 0.32), carbonMat);
    baseMount.position.set(0, roofY + 0.02, -0.08);
    const barL = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.1, 0.24), sirenRedMat);
    barL.position.set(-0.28, roofY + 0.08, -0.08);
    const barR = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.1, 0.24), sirenBlueMat);
    barR.position.set(0.28, roofY + 0.08, -0.08);
    bodyGroup.add(baseMount, barL, barR);
  }

  let taxiSignMat: THREE.MeshStandardMaterial | undefined;
  if (spec.isTaxi) {
    taxiSignMat = new THREE.MeshStandardMaterial({
      color: 0xfef08a,
      emissive: new THREE.Color(0xfacc15),
      emissiveIntensity: 2.2,
    });
    ownedMats.push(taxiSignMat);
    const sign = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.15, 0.24), taxiSignMat);
    sign.position.set(0, roofY + 0.07, -0.06);
    bodyGroup.add(sign);
  }

  let headlightSpot: THREE.SpotLight | undefined;
  if (fullHeroFeatures) {
    headlightSpot = new THREE.SpotLight(0xeef6ff, 0, 95, Math.PI / 4.6, 0.48, 1.3);
    headlightSpot.position.set(0, 0.72 + lift, measuredL * 0.49);
    const targetObj = new THREE.Object3D();
    targetObj.position.set(0, 0.1, 28);
    bodyGroup.add(headlightSpot, targetObj);
    headlightSpot.target = targetObj;
  }

  // Grounded contact shadow oval under the car (always lightweight, essential on Low/Minimum where shadows are off!)
  let contactShadow: THREE.Mesh | undefined;
  if (fullHeroFeatures || opts?.simplifiedParked) {
    const csMat = new THREE.MeshBasicMaterial({
      map: getContactShadowTex(),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -5,
      polygonOffsetUnits: -5,
    });
    const csGeo = new THREE.PlaneGeometry(2.5, 5.25);
    ownedMats.push(csMat);
    ownedGeos.push(csGeo);
    contactShadow = new THREE.Mesh(csGeo, csMat);
    contactShadow.rotation.x = -Math.PI / 2;
    contactShadow.position.set(0, 0.03, 0);
    bodyGroup.add(contactShadow);
  }

  const inst: VehicleInstance = {
    spec,
    group,
    bodyGroup,
    wheels: wheelRigs.map((r) => r.steerPivot),
    wheelRigs,
    steeringWheelMesh: glbSteeringWheel ?? steeringWheelMesh,
    steeringWheelRestZ: glbSteeringWheel ? glbSteeringWheel.rotation.z : 0,
    wheelFinishMats,
    paintMaterials,
    headLightsMat,
    brakeLightsMat,
    reverseLightsMat,
    turnLeftMat,
    turnRightMat,
    sirenRedMat,
    sirenBlueMat,
    taxiSignMat,
    headlightSpot,
    cockpitGroup,
    nitroFlames,
    pos: new THREE.Vector3(),
    vel: new THREE.Vector3(),
    heading: 0,
    speed: 0,
    steerAngle: 0,
    wheelSpin: 0,
    pitchTilt: 0,
    rollTilt: 0,
    smoothSusp: spec.physics.suspensionRest,
    measuredH,
    measuredW,
    measuredL,
    isDrifting: false,
    isBoosting: false,
    braking: false,
    reversing: false,
    highBeam: false,
    indicatorState: 0,
    occupiedByPlayer: false,
    driverType: 'none',
    sirenActive: Boolean(spec.isPolice),
    contactShadow,
    dispose: () => {
      for (const g of ownedGeos) g.dispose();
      for (const m of ownedMats) m.dispose();
    },
  };
  return inst;
}

/** Re-mounts a newly lazily loaded GLB onto an existing hero vehicle instance (disposes replaced materials!) */
export async function ensureAndApplyVehicleGLB(
  v: VehicleInstance,
  spec: VehicleSpec,
  shared: SharedShaderUniforms,
  assets: LoadedAssets
): Promise<void> {
  v.spec = spec;
  if (!assets.vehicles[spec.glbKey]) {
    await ensureVehicleGLB(assets, spec.glbKey);
  }
  const glbMounted = buildNormalizedGLB(spec, shared, true, false);
  if (!glbMounted) return;

  const oldOuter = v.bodyGroup.getObjectByName('outerBody');
  if (oldOuter) {
    v.bodyGroup.remove(oldOuter);
    disposeObject3D(oldOuter, { disposeGeometries: true, disposeMaterials: true });
  }

  glbMounted.root.name = 'outerBody';
  v.bodyGroup.add(glbMounted.root);
  v.paintMaterials = glbMounted.paintMats.length > 0 ? glbMounted.paintMats : v.paintMaterials;
  if (glbMounted.wheelFinishMats.length > 0) v.wheelFinishMats = glbMounted.wheelFinishMats;
  v.wheelRigs = glbMounted.wheelRigs;
  v.wheels = glbMounted.wheelRigs.map((r) => r.steerPivot);
  v.measuredH = glbMounted.measuredH;
  v.measuredW = glbMounted.measuredW;
  v.measuredL = glbMounted.measuredL;
}

export function applyVehicleDamage(v: VehicleInstance, damagePct: number): void {
  const d = THREE.MathUtils.clamp(damagePct, 0, 100);
  v.damageLevel = d;
  const outer = v.bodyGroup.getObjectByName('outerBody');
  if (!outer) return;
  if (!v.baseOuterScale) v.baseOuterScale = outer.scale.clone();
  const frac = d / 100;
  outer.scale.set(
    v.baseOuterScale.x * (1 + frac * 0.04),
    v.baseOuterScale.y * (1 - frac * 0.028),
    v.baseOuterScale.z * (1 - frac * 0.075)
  );
  outer.rotation.z = frac * 0.03;
  outer.rotation.x = frac * 0.022;
}

export function setVehiclePaintColor(v: VehicleInstance, hex: number): void {
  for (const mat of v.paintMaterials) {
    if (mat && mat.color) mat.color.setHex(hex);
  }
}

export function setVehicleWheelFinish(v: VehicleInstance, hex: number): void {
  for (const mat of v.wheelFinishMats) {
    if (mat && mat.color) mat.color.setHex(hex);
  }
}

export function normalizeAndApplyCustomGLB(v: VehicleInstance, rawModel: THREE.Group): void {
  const outer = v.bodyGroup.getObjectByName('outerBody');
  if (outer) v.bodyGroup.remove(outer);
  const wrapper = new THREE.Group();
  wrapper.name = 'outerBody';

  let box = new THREE.Box3().setFromObject(rawModel);
  let size = box.getSize(new THREE.Vector3());
  if (size.x > size.z) rawModel.rotation.y = Math.PI / 2;

  box = new THREE.Box3().setFromObject(rawModel);
  size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  rawModel.position.sub(new THREE.Vector3(center.x, box.min.y, center.z));

  const scale = 4.55 / Math.max(0.05, size.z);
  wrapper.scale.setScalar(scale);
  wrapper.add(rawModel);
  v.bodyGroup.add(wrapper);
  v.isCustomGLB = true;

  const newPaintMats: THREE.MeshStandardMaterial[] = [];
  wrapper.traverse((c) => {
    if ((c as THREE.Mesh).isMesh) {
      const m = c as THREE.Mesh;
      m.castShadow = true;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      for (const mat of mats) {
        if (mat && /paint|body|car/i.test(mat.name)) {
          newPaintMats.push(mat as THREE.MeshStandardMaterial);
        }
      }
    }
  });
  if (newPaintMats.length > 0) v.paintMaterials = newPaintMats;
}

const _tmpFwd = new THREE.Vector3();
const _tmpSurfNorm = new THREE.Vector3();
const _tmpUp = new THREE.Vector3(0, 1, 0);
const _tmpSlopeQuat = new THREE.Quaternion();
const _tmpYawQuat = new THREE.Quaternion();
const _tmpTargetQuat = new THREE.Quaternion();
const _syncRq: RoadQueryResult = {
  onRoad: false,
  onBridge: false,
  roadY: 3.0,
  roadCenterX: 0,
  roadCenterZ: 0,
  roadHeading: 0,
  roadWidth: 16,
  roadKind: null,
  blend: 0,
  distToRoad: 999,
};

export function syncVehicleVisual(
  v: VehicleInstance,
  visualPos: THREE.Vector3,
  visualQuat: THREE.Quaternion,
  chassisVel: THREE.Vector3,
  tel: VehicleTelemetry,
  interpWheelSpin: [number, number, number, number] | null,
  dt: number,
  time: number
): void {
  v.vel.copy(chassisVel);
  _tmpFwd.set(0, 0, 1).applyQuaternion(visualQuat);
  v.heading = Math.atan2(_tmpFwd.x, _tmpFwd.z);
  v.speed = tel.forwardSpeedMps;
  v.steerAngle = tel.wheelSteer[0];
  v.isDrifting = tel.isDrifting;
  v.isBoosting = tel.isBoosting;
  v.braking = tel.brakingLights;
  v.reversing = tel.reverseLights;

  v.pos.copy(visualPos);
  v.group.position.set(v.pos.x, v.pos.y, v.pos.z);
  // Keep tires 100% flush on the asphalt/ground (never floating above the road!)
  v.bodyGroup.position.y = THREE.MathUtils.clamp((v.smoothSusp - v.spec.physics.suspensionRest) * 0.12, -0.012, 0.032);

  // Align chassis cleanly to terrain slope + heading
  getTerrainNormal(v.pos.x, v.pos.z, _tmpSurfNorm);
  _tmpSlopeQuat.setFromUnitVectors(_tmpUp, _tmpSurfNorm);
  _tmpYawQuat.setFromAxisAngle(_tmpUp, v.heading);
  _tmpTargetQuat.multiplyQuaternions(_tmpSlopeQuat, _tmpYawQuat);
  v.group.quaternion.slerp(_tmpTargetQuat, Math.min(1, dt * 14));

  const rumble = tel.surfaceRumble * Math.min(1, Math.abs(tel.forwardSpeedMps) / 14);
  const microBump =
    Math.sin(time * 28 + v.pos.x * 0.4) * 0.008 * rumble +
    Math.sin(time * 16 + v.pos.z * 0.3) * 0.002 * Math.min(1, Math.abs(tel.speedKmh) / 180);
  const targetPitch = THREE.MathUtils.clamp(-tel.longitudinalG * 0.03 + microBump, -0.055, 0.055);
  const targetRoll = THREE.MathUtils.clamp(tel.lateralG * 0.038 + microBump * 0.6, -0.06, 0.06);
  const smoothA = Math.min(1, dt * 12);
  v.pitchTilt = THREE.MathUtils.lerp(v.pitchTilt, targetPitch, smoothA);
  v.rollTilt = THREE.MathUtils.lerp(v.rollTilt, targetRoll, smoothA);
  v.bodyGroup.rotation.x = v.pitchTilt;
  v.bodyGroup.rotation.z = v.rollTilt;

  // Animate wheels cleanly
  const spins = interpWheelSpin ?? tel.wheelRotation;
  for (let i = 0; i < v.wheelRigs.length; i++) {
    const rig = v.wheelRigs[i];
    const susp = tel.wheelSuspensionLen[i] ?? v.spec.physics.suspensionRest;
    const suspOffset = THREE.MathUtils.clamp((v.spec.physics.suspensionRest - susp) * 0.18, -0.05, 0.05);
    rig.steerPivot.position.y = rig.baseY + suspOffset;
    if (rig.isFront) {
      rig.steerPivot.rotation.y = (tel.wheelSteer[i] ?? tel.wheelSteer[0]) * rig.steerSign;
    }
    const spin = (spins[i] ?? 0) * rig.spinSign;
    if (rig.spinAxis === 'x') rig.spinPivot.rotation.x = spin;
    else if (rig.spinAxis === 'y') rig.spinPivot.rotation.y = spin;
    else rig.spinPivot.rotation.z = spin;
  }

  if (v.steeringWheelMesh) {
    v.steeringWheelMesh.rotation.z = (v.steeringWheelRestZ ?? 0) - tel.wheelSteer[0] * 2.3;
  }

  for (let i = 0; i < v.nitroFlames.length; i++) {
    const f = v.nitroFlames[i];
    f.visible = tel.isBoosting;
    if (tel.isBoosting) {
      f.scale.set(0.88 + Math.sin(time * 50 + i) * 0.12, 0.85 + Math.sin(time * 58 + i) * 0.24, 1.0);
    }
  }
  void queryRoadAt(v.pos.x, v.pos.z, _syncRq);
}

export function updateVehicleVisualLights(v: VehicleInstance, time: number, nightFactor: number): void {
  const dmg = v.damageLevel ?? 0;
  let hlDamageMult = 1.0;
  if (dmg > 78) hlDamageMult = 0.08;
  else if (dmg > 45) hlDamageMult = Math.sin(time * 26) > -0.25 ? 0.55 : 0.08;

  const beamIntensity = (v.highBeam ? 6.0 : nightFactor > 0.25 ? 3.2 : 1.0) * hlDamageMult;
  v.headLightsMat.emissiveIntensity = beamIntensity;
  if (v.headlightSpot) {
    v.headlightSpot.intensity =
      (v.highBeam ? 95 : nightFactor > 0.18 ? 55 * nightFactor : 0) * hlDamageMult;
  }
  v.brakeLightsMat.emissiveIntensity = v.braking ? 4.8 : nightFactor > 0.2 ? 1.7 : 0.65;
  v.reverseLightsMat.emissiveIntensity = v.reversing ? 4.2 : 0.1;

  const blink = Math.sin(time * 11) > 0;
  v.turnLeftMat.emissiveIntensity = v.indicatorState === -1 && blink ? 4.6 : 0.1;
  v.turnRightMat.emissiveIntensity = v.indicatorState === 1 && blink ? 4.6 : 0.1;

  if (v.sirenRedMat && v.sirenBlueMat) {
    if (v.sirenActive) {
      const flash = Math.sin(time * 15) > 0;
      v.sirenRedMat.emissiveIntensity = flash ? 5.8 : 0.25;
      v.sirenBlueMat.emissiveIntensity = flash ? 0.25 : 5.8;
    } else {
      v.sirenRedMat.emissiveIntensity = 0.2;
      v.sirenBlueMat.emissiveIntensity = 0.2;
    }
  }
  if (v.taxiSignMat) {
    v.taxiSignMat.emissiveIntensity = 1.3 + nightFactor * 2.2;
  }
}

/** Updates interior/hood visibility cleanly per camera mode (chase / hood / cockpit / cinematic) */
export function setVehicleViewModeVisuals(v: VehicleInstance, viewMode: string): void {
  const isCockpit = viewMode === 'cockpit';
  const isHood = viewMode === 'hood';
  if (v.cockpitGroup) {
    v.cockpitGroup.visible = isCockpit;
    const hoodMesh = v.cockpitGroup.getObjectByName('cockpitHood');
    if (hoodMesh) hoodMesh.visible = isCockpit || isHood;
    const shroud = v.cockpitGroup.getObjectByName('hoodViewShroud');
    if (shroud) shroud.visible = isHood;
  }
  if (v.steeringWheelMesh) {
    v.steeringWheelMesh.visible = isCockpit;
  }
}
