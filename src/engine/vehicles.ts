import * as THREE from 'three';
import { LoadedAssets } from './assetLoader';
import { VehiclePhysicsConfig, VehicleTelemetry } from './physicsWorld';
import { enhanceVehicleFresnelMaterial, SharedShaderUniforms } from './shaders';
import { BuildingCollider, getDriveHeight, getTerrainHeight, getTerrainNormal, queryRoadAt } from './worldData';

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
  vehicleClass: VehicleClass;
  category: string;
  color: number;
  accentColor: number;
  maxSpeed: number;
  accel: number;
  handling: number;
  driftFactor: number;
  heightOffset: number;
  isPolice?: boolean;
  isTaxi?: boolean;
  isLifted?: boolean;
  glbKey: GLBModelKey;
  physics: VehiclePhysicsConfig;
}

export const VEHICLE_SPECS: VehicleSpec[] = [
  {
    id: 'ferrari_458',
    name: 'Ferrari 458 Italia',
    vehicleClass: 'Sports',
    category: 'Hypercar',
    color: 0xdc2626,
    accentColor: 0x111827,
    maxSpeed: 88,
    accel: 38,
    handling: 3.1,
    driftFactor: 0.94,
    heightOffset: 0,
    glbKey: 'ferrari',
    physics: {
      massKg: 1420,
      maxSpeedKmh: 320,
      enginePowerN: 16200,
      wheelBaseHalf: 1.38,
      trackHalf: 0.88,
      wheelRadius: 0.37,
      suspensionRest: 0.35,
      suspensionStiffness: 46,
      suspensionDamping: 5.0,
      maxTravel: 0.21,
      baseGrip: 2.85,
      driftGrip: 1.18,
      isAWD: false,
      redlineRpm: 8800,
    },
  },
  {
    id: 'nissan_r35',
    name: 'Nissan GT-R R35 Nismo',
    vehicleClass: 'Sports',
    category: 'JDM Track',
    color: 0xf8fafc,
    accentColor: 0xdc2626,
    maxSpeed: 84,
    accel: 37,
    handling: 3.05,
    driftFactor: 0.96,
    heightOffset: 0,
    glbKey: 'nissanR35',
    physics: {
      massKg: 1580,
      maxSpeedKmh: 310,
      enginePowerN: 16800,
      wheelBaseHalf: 1.42,
      trackHalf: 0.9,
      wheelRadius: 0.38,
      suspensionRest: 0.36,
      suspensionStiffness: 45,
      suspensionDamping: 4.9,
      maxTravel: 0.22,
      baseGrip: 2.9,
      driftGrip: 1.12,
      isAWD: true,
      redlineRpm: 7600,
    },
  },
  {
    id: 'bmw_m4',
    name: 'BMW M4 Competition',
    vehicleClass: 'Sports',
    category: 'Coupe',
    color: 0x0ea5e9,
    accentColor: 0x111827,
    maxSpeed: 80,
    accel: 34,
    handling: 3.0,
    driftFactor: 0.96,
    heightOffset: 0,
    glbKey: 'bmwM4',
    physics: {
      massKg: 1540,
      maxSpeedKmh: 292,
      enginePowerN: 15400,
      wheelBaseHalf: 1.44,
      trackHalf: 0.9,
      wheelRadius: 0.38,
      suspensionRest: 0.36,
      suspensionStiffness: 42,
      suspensionDamping: 4.6,
      maxTravel: 0.22,
      baseGrip: 2.65,
      driftGrip: 1.0,
      isAWD: false,
      redlineRpm: 7500,
    },
  },
  {
    id: 'ferrari_corsa_blue',
    name: 'Ferrari 458 Corsa Azzurro',
    vehicleClass: 'Sports',
    category: 'Track',
    color: 0x0284c7,
    accentColor: 0xf8fafc,
    maxSpeed: 89,
    accel: 39,
    handling: 3.15,
    driftFactor: 0.94,
    heightOffset: 0,
    glbKey: 'ferrari',
    physics: {
      massKg: 1380,
      maxSpeedKmh: 325,
      enginePowerN: 16800,
      wheelBaseHalf: 1.38,
      trackHalf: 0.88,
      wheelRadius: 0.37,
      suspensionRest: 0.35,
      suspensionStiffness: 48,
      suspensionDamping: 5.2,
      maxTravel: 0.2,
      baseGrip: 2.95,
      driftGrip: 1.2,
      isAWD: true,
      redlineRpm: 9000,
    },
  },
  {
    id: 'ford_focus_rs',
    name: 'Ford Focus Sedan',
    vehicleClass: 'Sedan',
    category: 'Sedan',
    color: 0x334155,
    accentColor: 0x0f172a,
    maxSpeed: 68,
    accel: 28,
    handling: 2.8,
    driftFactor: 0.92,
    heightOffset: 0,
    glbKey: 'fordFocus',
    physics: {
      massKg: 1460,
      maxSpeedKmh: 235,
      enginePowerN: 12400,
      wheelBaseHalf: 1.4,
      trackHalf: 0.88,
      wheelRadius: 0.37,
      suspensionRest: 0.38,
      suspensionStiffness: 36,
      suspensionDamping: 4.3,
      maxTravel: 0.24,
      baseGrip: 2.55,
      driftGrip: 1.15,
      isAWD: true,
      redlineRpm: 6800,
    },
  },
  {
    id: 'city_cab',
    name: 'Horizon Yellow Cab',
    vehicleClass: 'Sedan',
    category: 'Cab',
    color: 0xeab308,
    accentColor: 0x111827,
    maxSpeed: 64,
    accel: 26,
    handling: 2.75,
    driftFactor: 0.91,
    heightOffset: 0,
    isTaxi: true,
    glbKey: 'fordFocus',
    physics: {
      massKg: 1520,
      maxSpeedKmh: 225,
      enginePowerN: 11800,
      wheelBaseHalf: 1.4,
      trackHalf: 0.88,
      wheelRadius: 0.37,
      suspensionRest: 0.38,
      suspensionStiffness: 35,
      suspensionDamping: 4.2,
      maxTravel: 0.25,
      baseGrip: 2.5,
      driftGrip: 1.15,
      isAWD: false,
      redlineRpm: 6600,
    },
  },
  {
    id: 'bmw_executive',
    name: 'Bavaria Touring M-Sport',
    vehicleClass: 'Sedan',
    category: 'Executive',
    color: 0x1e293b,
    accentColor: 0x94a3b8,
    maxSpeed: 76,
    accel: 32,
    handling: 2.9,
    driftFactor: 0.93,
    heightOffset: 0,
    glbKey: 'bmwM4',
    physics: {
      massKg: 1600,
      maxSpeedKmh: 270,
      enginePowerN: 14200,
      wheelBaseHalf: 1.44,
      trackHalf: 0.9,
      wheelRadius: 0.38,
      suspensionRest: 0.37,
      suspensionStiffness: 40,
      suspensionDamping: 4.5,
      maxTravel: 0.23,
      baseGrip: 2.65,
      driftGrip: 1.1,
      isAWD: true,
      redlineRpm: 7400,
    },
  },
  {
    id: 'police_interceptor',
    name: 'Metro Police Interceptor',
    vehicleClass: 'Sedan',
    category: 'Police',
    color: 0x0f172a,
    accentColor: 0xf8fafc,
    maxSpeed: 80,
    accel: 35,
    handling: 2.95,
    driftFactor: 0.94,
    heightOffset: 0,
    isPolice: true,
    glbKey: 'fordFocus',
    physics: {
      massKg: 1680,
      maxSpeedKmh: 280,
      enginePowerN: 16800,
      wheelBaseHalf: 1.4,
      trackHalf: 0.88,
      wheelRadius: 0.37,
      suspensionRest: 0.37,
      suspensionStiffness: 40,
      suspensionDamping: 5.8,
      maxTravel: 0.22,
      baseGrip: 2.75,
      driftGrip: 1.15,
      isAWD: true,
      redlineRpm: 7200,
    },
  },
  {
    id: 'american_pickup',
    name: 'Apex Raptor 4x4 Pickup',
    vehicleClass: 'SUV',
    category: 'Off-Road',
    color: 0xb91c1c,
    accentColor: 0x1e293b,
    maxSpeed: 68,
    accel: 29,
    handling: 2.55,
    driftFactor: 0.9,
    heightOffset: 0,
    isLifted: true,
    glbKey: 'pickupTruck',
    physics: {
      massKg: 2350,
      maxSpeedKmh: 228,
      enginePowerN: 19600,
      wheelBaseHalf: 1.58,
      trackHalf: 0.98,
      wheelRadius: 0.46,
      suspensionRest: 0.46,
      suspensionStiffness: 44,
      suspensionDamping: 5.0,
      maxTravel: 0.3,
      baseGrip: 2.5,
      driftGrip: 1.18,
      isAWD: true,
      redlineRpm: 6200,
    },
  },
  {
    id: 'chevy_express',
    name: 'Express Utility Van',
    vehicleClass: 'SUV',
    category: 'Utility',
    color: 0xf1f5f9,
    accentColor: 0x334155,
    maxSpeed: 58,
    accel: 22,
    handling: 2.35,
    driftFactor: 0.88,
    heightOffset: 0,
    isLifted: true,
    glbKey: 'chevyVan',
    physics: {
      massKg: 2450,
      maxSpeedKmh: 192,
      enginePowerN: 16800,
      wheelBaseHalf: 1.56,
      trackHalf: 0.95,
      wheelRadius: 0.42,
      suspensionRest: 0.44,
      suspensionStiffness: 42,
      suspensionDamping: 4.9,
      maxTravel: 0.28,
      baseGrip: 2.35,
      driftGrip: 1.15,
      isAWD: false,
      redlineRpm: 5800,
    },
  },
  {
    id: 'swat_overland',
    name: 'Monarch Tactical 4x4',
    vehicleClass: 'SUV',
    category: 'SUV',
    color: 0x166534,
    accentColor: 0x111827,
    maxSpeed: 66,
    accel: 27,
    handling: 2.6,
    driftFactor: 0.91,
    heightOffset: 0,
    isLifted: true,
    glbKey: 'fadeswatSuv',
    physics: {
      massKg: 2200,
      maxSpeedKmh: 220,
      enginePowerN: 17800,
      wheelBaseHalf: 1.52,
      trackHalf: 0.96,
      wheelRadius: 0.44,
      suspensionRest: 0.44,
      suspensionStiffness: 42,
      suspensionDamping: 4.9,
      maxTravel: 0.28,
      baseGrip: 2.5,
      driftGrip: 1.16,
      isAWD: true,
      redlineRpm: 6200,
    },
  },
];

export interface WheelRig {
  steerPivot: THREE.Object3D;
  spinPivot: THREE.Object3D;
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
  steeringWheelMesh?: THREE.Object3D;
  steeringWheelRestZ?: number;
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
  nitroFlames: THREE.Mesh[];
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  heading: number;
  speed: number;
  steerAngle: number;
  wheelSpin: number;
  pitchTilt: number;
  rollTilt: number;
  smoothSusp: number;
  isDrifting: boolean;
  isBoosting: boolean;
  braking: boolean;
  reversing: boolean;
  highBeam: boolean;
  indicatorState: -1 | 0 | 1;
  occupiedByPlayer: boolean;
  driverType: 'player' | 'traffic' | 'police' | 'racer' | 'none';
  sirenActive: boolean;
  isCustomGLB?: boolean;
  damageLevel?: number;
  baseOuterScale?: THREE.Vector3;
}

let sharedAssetsRef: LoadedAssets | null = null;
export function setVehicleAssetsRef(assets: LoadedAssets): void {
  sharedAssetsRef = assets;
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

/**
 * Exact real-world bounding box measurement across EVERY vertex (handles quantized meshopt,
 * rotated Blender/Sketchfab sub-nodes, and nested dummy hierarchies accurately!).
 */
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
    // Sample vertices densely enough for exact bounds without stalling init
    const step = pos.count > 4000 ? Math.max(1, Math.floor(pos.count / 2000)) : 1;
    for (let i = 0; i < pos.count; i += step) {
      v.fromBufferAttribute(pos, i).applyMatrix4(mw);
      if (Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z)) {
        box.expandByPoint(v);
      }
    }
  });
  if (box.isEmpty()) {
    box.setFromObject(root);
  }
  return box;
}

interface GLBMountResult {
  root: THREE.Group;
  paintMats: THREE.MeshStandardMaterial[];
  wheelRigs: WheelRig[];
  glbSteeringWheel?: THREE.Object3D;
  measuredH: number;
  measuredW: number;
  measuredL: number;
}

/**
 * Wraps an existing GLB wheel node into nested steerPivot (Y-axis) -> spinPivot (axle)
 * while preserving its exact world/parent transform so wheels rotate cleanly around their
 * true Blender axle center with zero wobble!
 */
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

/**
 * Groups multiple sibling wheel sub-meshes (e.g. tire + rim + brake disc in Chevrolet Express Van)
 * around their shared bounding-box center so they steer and spin as one rigid wheel assembly.
 */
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

  for (const n of nodes) {
    spinPivot.attach(n);
  }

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

function buildNormalizedGLB(spec: VehicleSpec, shared: SharedShaderUniforms, isHero = true): GLBMountResult | null {
  if (!sharedAssetsRef) return null;
  const raw = sharedAssetsRef.vehicles[spec.glbKey];
  if (!raw) return null;

  const clone = raw.clone(true);
  const paintMats: THREE.MeshStandardMaterial[] = [];

  // Model-specific pre-orientation & cleanup
  let rotY = 0;
  let targetLen = 4.65;
  let targetW = 1.96;
  let targetH = 1.32;

  if (spec.glbKey === 'ferrari') {
    rotY = Math.PI; // -Z forward -> +Z
    targetLen = 4.55;
    targetW = 1.98;
    targetH = 1.24;
  } else if (spec.glbKey === 'bmwM4') {
    rotY = 0;
    targetLen = 4.72;
    targetW = 1.94;
    targetH = 1.36;
  } else if (spec.glbKey === 'nissanR35') {
    rotY = Math.PI / 2; // raw X-axis (5.57) is longest -> rotate to +Z
    targetLen = 4.68;
    targetW = 1.96;
    targetH = 1.35;
  } else if (spec.glbKey === 'fordFocus') {
    rotY = Math.PI;
    targetLen = 4.6;
    targetW = 1.92;
    targetH = 1.48; // real Ford Focus sedan height next to 1.78m human!
    clone.traverse((o) => {
      if (/door_l|door_r/i.test(o.name)) {
        o.rotation.set(0, 0, 0);
      }
    });
  } else if (spec.glbKey === 'fadeswatSuv') {
    rotY = -Math.PI / 2; // X-axis longest -> +Z
    targetLen = 5.05;
    targetW = 2.06;
    targetH = 1.82;
  } else if (spec.glbKey === 'chevyVan') {
    rotY = 0;
    targetLen = 5.15;
    targetW = 2.04;
    targetH = 2.06;
  } else if (spec.glbKey === 'pickupTruck') {
    rotY = 0;
    targetLen = 5.35;
    targetW = 2.12;
    targetH = 1.95;
  }

  // Clone materials on paintable parts so repainting one vehicle never repaints all others
  clone.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const m = obj as THREE.Mesh;
      // Only hero/player vehicles cast dynamic shadows (traffic uses soft contact ovals = huge FPS boost!)
      const isTinyPart = /interior|seat|dash|dial|mirror|trim|caliper|badge|logo|emblem|screw|handle|grille|speaker/i.test(obj.name || '');
      m.castShadow = isHero && !isTinyPart;
      m.receiveShadow = isHero;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      const newMats = mats.map((mat) => {
        if (!mat) return mat;
        const mName = (mat.name || '').toLowerCase();
        const oName = (obj.name || '').toLowerCase();
        const isPaint =
          mName === 'body_color' ||
          mName === 'primary' ||
          mName === 'carpaint_body_mat' ||
          mName.includes('body151') ||
          mName.includes('carpaint') ||
          mName === 'cgphong5sg1' ||
          (spec.glbKey === 'nissanR35' && mName === 'palettematerial001') ||
          (spec.glbKey === 'fadeswatSuv' && mName === 'material_0_16') ||
          oName === 'body';

        if (isPaint) {
          const cloned = (mat as THREE.MeshStandardMaterial).clone();
          if (cloned.color) cloned.color.setHex(spec.color);
          if ('metalness' in cloned) cloned.metalness = Math.max(isHero ? 0.55 : 0.45, cloned.metalness ?? 0.65);
          if ('roughness' in cloned) cloned.roughness = Math.min(isHero ? 0.22 : 0.28, cloned.roughness ?? 0.16);
          if (isHero) {
            if ((cloned as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial) {
              const phys = cloned as THREE.MeshPhysicalMaterial;
              phys.clearcoat = 1.0;
              phys.clearcoatRoughness = 0.06;
              enhanceVehicleFresnelMaterial(phys, shared, 0.58);
            } else {
              enhanceVehicleFresnelMaterial(cloned as unknown as THREE.MeshPhysicalMaterial, shared, 0.52);
            }
          } else if ((cloned as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial) {
            (cloned as THREE.MeshPhysicalMaterial).clearcoat = 0.0;
          }
          paintMats.push(cloned);
          return cloned;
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
    // Auto-safety: if a Blender GLB still has width > length, rotate 90° so it faces +Z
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
    // Smart uniform real-world scale: scale by the dominant dimension matching REAL height/length
    // so EVERY car looks properly sized next to a 1.78m human & 16m-wide city roads!
    const scaleByH = useSz.y > 0.001 ? targetH / useSz.y : 1;
    const scaleByL = useSz.z > 0.001 ? targetLen / useSz.z : 1;
    // Choose scale so height never shrinks below 90% of real-world car height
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

  // Extract & wire up real Blender GLB wheel pivots + interior steering wheel
  const wheelRigs: WheelRig[] = [];
  let glbSteeringWheel: THREE.Object3D | undefined;

  if (spec.glbKey === 'ferrari') {
    // ferrari.glb is rotated PI around Y so local -Z -> world +Z, so spinSign = -1 keeps rolling forward!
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
    ];
    for (const [nm, isF] of map) {
      const n = clone.getObjectByName(nm);
      if (n) {
        const rig = wrapWheelPivot(n, isF, 'x', 1, 1);
        if (rig) wheelRigs.push(rig);
      }
    }
  } else if (spec.glbKey === 'fordFocus') {
    // ford_focus_sedan.glb wheel dummy contains wheel (FR), wheel.001 (RR), wheel.002 (RL), wheel.003 (FL)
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
  }

  return {
    root: pivot,
    paintMats,
    wheelRigs,
    glbSteeringWheel,
    measuredH: xf.measuredH,
    measuredW: xf.measuredW,
    measuredL: xf.measuredL,
  };
}

function createProceduralFallbackBody(
  spec: VehicleSpec,
  paintMat: THREE.MeshPhysicalMaterial,
  carbonMat: THREE.Material
): THREE.Group {
  const g = new THREE.Group();
  const base = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.52, 4.4), paintMat);
  base.position.y = 0.52;
  base.castShadow = true;
  g.add(base);
  const cab = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.5, 2.2), carbonMat);
  cab.position.set(0, 1.0, -0.15);
  cab.castShadow = true;
  g.add(cab);
  return g;
}

function buildCockpitInterior(
  spec: VehicleSpec,
  carbonMat: THREE.Material,
  paintMat: THREE.Material
): THREE.Group {
  const dashGroup = new THREE.Group();
  dashGroup.name = 'cockpitRig';
  const dashY = spec.isLifted ? 1.24 : 0.96;

  const dash = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.18, 0.42), carbonMat);
  dash.position.set(0, dashY, 0.72);
  dashGroup.add(dash);

  const hood = new THREE.Mesh(new THREE.BoxGeometry(1.64, 0.08, 1.45), paintMat);
  hood.position.set(0, dashY - 0.06, 1.56);
  hood.rotation.x = 0.05;
  hood.name = 'cockpitHood';
  hood.visible = false;
  dashGroup.add(hood);

  const binnacle = new THREE.Mesh(
    new THREE.BoxGeometry(0.38, 0.12, 0.08),
    new THREE.MeshStandardMaterial({
      color: 0x0b1220,
      emissive: new THREE.Color(0x0284c7),
      emissiveIntensity: 0.75,
    })
  );
  binnacle.position.set(0.36, dashY + 0.08, 0.54);
  dashGroup.add(binnacle);

  for (const sx of [-0.74, 0.74]) {
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.55, 0.06), carbonMat);
    pillar.position.set(sx, dashY + 0.3, 0.56);
    pillar.rotation.x = -0.68;
    dashGroup.add(pillar);
  }
  return dashGroup;
}

function createSteeringWheelMesh(carbonMat: THREE.Material, rimMat: THREE.Material): THREE.Group {
  const sw = new THREE.Group();
  sw.name = 'cockpitSteeringWheel';
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.02, 8, 22), carbonMat);
  sw.add(ring);
  const spokeH = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.03, 0.022), rimMat);
  sw.add(spokeH);
  const spokeV = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.16, 0.022), rimMat);
  spokeV.position.y = -0.07;
  sw.add(spokeV);
  const topMark = new THREE.Mesh(
    new THREE.BoxGeometry(0.026, 0.036, 0.045),
    new THREE.MeshBasicMaterial({ color: 0xef4444 })
  );
  topMark.position.y = 0.16;
  sw.add(topMark);
  return sw;
}

export function createVehicleMesh(
  spec: VehicleSpec,
  shared: SharedShaderUniforms,
  isPlayerOrHero = false
): VehicleInstance {
  const group = new THREE.Group();
  const bodyGroup = new THREE.Group();
  group.add(bodyGroup);

  const paintMat = new THREE.MeshPhysicalMaterial({
    color: spec.color,
    metalness: 0.68,
    roughness: 0.16,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
  });
  enhanceVehicleFresnelMaterial(paintMat, shared, 0.58);

  const carbonMat = new THREE.MeshStandardMaterial({
    color: 0x151821,
    roughness: 0.38,
    metalness: 0.5,
  });

  const rimMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    metalness: 0.9,
    roughness: 0.16,
  });

  const headLightsMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: new THREE.Color(0xe0f2fe),
    emissiveIntensity: 3.2,
  });
  const brakeLightsMat = new THREE.MeshStandardMaterial({
    color: 0x991b1b,
    emissive: new THREE.Color(0xff1428),
    emissiveIntensity: 1.1,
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

  const glbMounted = buildNormalizedGLB(spec, shared, isPlayerOrHero);
  const paintMaterials: THREE.MeshStandardMaterial[] = [paintMat];
  let wheelRigs: WheelRig[] = [];
  let glbSteeringWheel: THREE.Object3D | undefined;
  const roofY = glbMounted ? glbMounted.measuredH : spec.isLifted ? 1.75 : 1.38;

  if (glbMounted) {
    glbMounted.root.name = 'outerBody';
    bodyGroup.add(glbMounted.root);
    paintMaterials.push(...glbMounted.paintMats);
    wheelRigs = glbMounted.wheelRigs;
    glbSteeringWheel = glbMounted.glbSteeringWheel;
  } else {
    const fb = createProceduralFallbackBody(spec, paintMat, carbonMat);
    fb.name = 'outerBody';
    bodyGroup.add(fb);
  }

  const lift = spec.isLifted ? 0.25 : 0;

  // Optical light blocks ONLY on procedural fallback cars — real Blender GLBs already have sculpted lights!
  // (Previously caused floating red/white/yellow boxes sticking out in midair behind/in front of Ferrari!)
  if (!glbMounted) {
    const fZ = 2.24;
    const rZ = -2.24;
    for (const s of [-1, 1]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.06, 0.06), headLightsMat);
      hl.position.set(s * 0.66, 0.58 + lift, fZ);
      bodyGroup.add(hl);

      const indMat = s > 0 ? turnLeftMat : turnRightMat;
      const indF = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.05, 0.06), indMat);
      indF.position.set(s * 0.84, 0.55 + lift, fZ - 0.03);
      const indR = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.05, 0.06), indMat);
      indR.position.set(s * 0.8, 0.68 + lift, rZ + 0.02);
      bodyGroup.add(indF, indR);

      const rev = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.05, 0.06), reverseLightsMat);
      rev.position.set(s * 0.44, 0.66 + lift, rZ + 0.01);
      bodyGroup.add(rev);
    }

    const tailBar = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.07, 0.08), brakeLightsMat);
    tailBar.position.set(0, 0.72 + lift, -2.24);
    bodyGroup.add(tailBar);
  }

  // Cockpit interior + steering wheel for Cockpit Camera mode
  const steeringWheelMesh = createSteeringWheelMesh(carbonMat, rimMat);
  steeringWheelMesh.position.set(0.36, spec.isLifted ? 1.32 : 1.04, 0.44);
  steeringWheelMesh.rotation.x = -0.35;
  steeringWheelMesh.visible = false;
  if (isPlayerOrHero) {
    const rig = buildCockpitInterior(spec, carbonMat, paintMat);
    rig.visible = false;
    bodyGroup.add(rig);
    bodyGroup.add(steeringWheelMesh);
  }

  // Realistic Multi-Layer Additive Plasma Nitro Exhaust Jets (soft radial gradient — NO blocky cones!)
  const nitroFlames: THREE.Mesh[] = [];
  const makeFlameTex = (inner: string, outer: string) => {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(32, 24, 2, 32, 46, 56);
    g.addColorStop(0, inner);
    g.addColorStop(0.28, outer);
    g.addColorStop(0.75, 'rgba(0,140,255,0.18)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 128);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const flameTexOuter = makeFlameTex('rgba(255,255,255,0.95)', 'rgba(0,200,255,0.85)');
  const flameMat = new THREE.MeshBasicMaterial({
    map: flameTexOuter,
    transparent: true,
    opacity: 0.92,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  // Align precisely to each vehicle's real Blender exhaust pipes!
  const exhaustXs = spec.glbKey === 'ferrari' ? [-0.09, 0, 0.09] : [-0.46, 0.46];
  const exhaustY = spec.glbKey === 'ferrari' ? 0.34 : 0.3 + lift;
  const exhaustZ = spec.glbKey === 'ferrari' ? -2.42 : -2.55;
  const flameGeo = new THREE.PlaneGeometry(spec.glbKey === 'ferrari' ? 0.16 : 0.28, 1.1);
  flameGeo.translate(0, -0.5, 0);
  flameGeo.rotateX(Math.PI / 2);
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

  // Police Lightbar — fitted cleanly onto actual GLB roof height using Ford Focus interceptor sedan
  // (ford_focus_sedan.glb has proper 4-wheel rigs & clean proportions unlike broken fadeswat_suv mesh!)
  let sirenRedMat: THREE.MeshStandardMaterial | undefined;
  let sirenBlueMat: THREE.MeshStandardMaterial | undefined;
  if (spec.isPolice) {
    sirenRedMat = new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: new THREE.Color(0xff0022),
      emissiveIntensity: 3.6,
    });
    sirenBlueMat = new THREE.MeshStandardMaterial({
      color: 0x3b82f6,
      emissive: new THREE.Color(0x0088ff),
      emissiveIntensity: 3.6,
    });
    const baseMount = new THREE.Mesh(
      new THREE.BoxGeometry(1.16, 0.08, 0.34),
      new THREE.MeshStandardMaterial({ color: 0x111827, metalness: 0.6, roughness: 0.35 })
    );
    // Seated flush directly on the ACTUAL measured GLB roof!
    const barY = roofY + 0.02;
    baseMount.position.set(0, barY, -0.08);
    const barL = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.11, 0.26), sirenRedMat);
    barL.position.set(-0.28, barY + 0.07, -0.08);
    const barR = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.11, 0.26), sirenBlueMat);
    barR.position.set(0.28, barY + 0.07, -0.08);
    bodyGroup.add(baseMount, barL, barR);
  }

  // Taxi Roof Sign — seated flush directly on the ACTUAL measured GLB roof!
  let taxiSignMat: THREE.MeshStandardMaterial | undefined;
  if (spec.isTaxi) {
    taxiSignMat = new THREE.MeshStandardMaterial({
      color: 0xfef08a,
      emissive: new THREE.Color(0xfacc15),
      emissiveIntensity: 2.4,
    });
    const sign = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.16, 0.24), taxiSignMat);
    sign.position.set(0, roofY + 0.07, -0.06);
    bodyGroup.add(sign);
  }

  let headlightSpot: THREE.SpotLight | undefined;
  if (isPlayerOrHero) {
    headlightSpot = new THREE.SpotLight(0xeef6ff, 0, 95, Math.PI / 4.8, 0.45, 1.2);
    headlightSpot.position.set(0, 0.72 + lift, 2.3);
    const targetObj = new THREE.Object3D();
    targetObj.position.set(0, 0.1, 28);
    bodyGroup.add(headlightSpot, targetObj);
    headlightSpot.target = targetObj;
  }

  // Soft grounded contact-shadow oval under the car (eliminates "floating" feel on all surfaces!)
  const csCanvas = document.createElement('canvas');
  csCanvas.width = 64;
  csCanvas.height = 128;
  const csCtx = csCanvas.getContext('2d')!;
  const csGrad = csCtx.createRadialGradient(32, 64, 8, 32, 64, 52);
  csGrad.addColorStop(0, 'rgba(0,0,0,0.68)');
  csGrad.addColorStop(0.65, 'rgba(0,0,0,0.32)');
  csGrad.addColorStop(1, 'rgba(0,0,0,0)');
  csCtx.fillStyle = csGrad;
  csCtx.fillRect(0, 0, 64, 128);
  const csTex = new THREE.CanvasTexture(csCanvas);
  const contactShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(2.55, 5.4),
    new THREE.MeshBasicMaterial({
      map: csTex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -5,
      polygonOffsetUnits: -5,
    })
  );
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.set(0, 0.03, 0);
  bodyGroup.add(contactShadow);

  return {
    spec,
    group,
    bodyGroup,
    wheels: wheelRigs.map((r) => r.steerPivot),
    wheelRigs,
    steeringWheelMesh: glbSteeringWheel ?? steeringWheelMesh,
    steeringWheelRestZ: glbSteeringWheel ? glbSteeringWheel.rotation.z : 0,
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
    isDrifting: false,
    isBoosting: false,
    braking: false,
    reversing: false,
    highBeam: false,
    indicatorState: 0,
    occupiedByPlayer: false,
    driverType: 'none',
    sirenActive: Boolean(spec.isPolice),
  };
}

export function applyVehicleDamage(v: VehicleInstance, damagePct: number): void {
  const d = THREE.MathUtils.clamp(damagePct, 0, 100);
  v.damageLevel = d;
  const outer = v.bodyGroup.getObjectByName('outerBody');
  if (!outer) return;
  if (!v.baseOuterScale) v.baseOuterScale = outer.scale.clone();

  // Visible front-end crumple/compression + subtle asymmetric chassis twist as damage rises
  const frac = d / 100;
  outer.scale.set(
    v.baseOuterScale.x * (1 + frac * 0.045),
    v.baseOuterScale.y * (1 - frac * 0.03),
    v.baseOuterScale.z * (1 - frac * 0.085)
  );
  outer.rotation.z = frac * 0.035;
  outer.rotation.x = frac * 0.025;
}

export function setVehiclePaintColor(v: VehicleInstance, hex: number): void {
  for (const mat of v.paintMaterials) {
    if (mat && mat.color) mat.color.setHex(hex);
  }
}

export function normalizeAndApplyCustomGLB(v: VehicleInstance, rawModel: THREE.Group): void {
  const outer = v.bodyGroup.getObjectByName('outerBody');
  if (outer) v.bodyGroup.remove(outer);

  const wrapper = new THREE.Group();
  wrapper.name = 'outerBody';

  const box = new THREE.Box3().setFromObject(rawModel);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  if (size.x > size.z) rawModel.rotation.y = Math.PI / 2;

  const normBox = new THREE.Box3().setFromObject(rawModel);
  const normSize = normBox.getSize(new THREE.Vector3());
  const normCenter = normBox.getCenter(new THREE.Vector3());
  rawModel.position.sub(new THREE.Vector3(normCenter.x, normBox.min.y, normCenter.z));

  const targetLen = 4.6;
  const maxDim = Math.max(0.01, normSize.z);
  const scale = targetLen / maxDim;
  wrapper.scale.setScalar(scale);
  wrapper.add(rawModel);
  v.bodyGroup.add(wrapper);
  v.isCustomGLB = true;

  v.paintMaterials = [];
  wrapper.traverse((c) => {
    if ((c as THREE.Mesh).isMesh) {
      const m = c as THREE.Mesh;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      for (const mat of mats) {
        if (mat && /paint|body|car/i.test(mat.name)) {
          v.paintMaterials.push(mat as THREE.MeshStandardMaterial);
        }
      }
    }
  });
  void center;
}

const _tmpFwd = new THREE.Vector3();
const _tmpSurfNorm = new THREE.Vector3();
const _tmpUp = new THREE.Vector3(0, 1, 0);
const _tmpSlopeQuat = new THREE.Quaternion();
const _tmpYawQuat = new THREE.Quaternion();
const _tmpTargetQuat = new THREE.Quaternion();

export function syncVehicleToRapier(
  v: VehicleInstance,
  chassisPos: THREE.Vector3,
  chassisQuat: THREE.Quaternion,
  chassisVel: THREE.Vector3,
  tel: VehicleTelemetry,
  time: number
): void {
  v.vel.copy(chassisVel);

  _tmpFwd.set(0, 0, 1).applyQuaternion(chassisQuat);
  v.heading = Math.atan2(_tmpFwd.x, _tmpFwd.z);
  v.speed = tel.forwardSpeedMps;
  v.steerAngle = tel.wheelSteer[0];
  v.isDrifting = tel.isDrifting;
  v.isBoosting = tel.isBoosting;
  v.braking = tel.brakingLights;
  v.reversing = tel.reverseLights;

  // Ground-locked visual Y (prevents ANY sinking into roads, curbs, plazas, OR sloped grass
  // AND eliminates Rapier per-frame heightfield jitter / "shaking"!)
  const rq = queryRoadAt(chassisPos.x, chassisPos.z);
  const surfY = rq.onBridge
    ? rq.roadY + 0.09
    : Math.max(getDriveHeight(chassisPos.x, chassisPos.z), getTerrainHeight(chassisPos.x, chassisPos.z)) +
      (rq.onRoad ? 0.09 : 0.04);

  const rawAvgSusp =
    (tel.wheelSuspensionLen[0] +
      tel.wheelSuspensionLen[1] +
      tel.wheelSuspensionLen[2] +
      tel.wheelSuspensionLen[3]) *
    0.25;
  v.smoothSusp = THREE.MathUtils.lerp(v.smoothSusp, rawAvgSusp, 0.16);

  // Subtle air time only if genuinely launched high off a ramp/bridge
  const airDelta = Math.max(0, chassisPos.y - (surfY + 0.65));
  const targetY = surfY + airDelta;
  if (Math.abs(v.pos.y - targetY) > 2.5) v.pos.y = targetY;
  else v.pos.y = THREE.MathUtils.lerp(v.pos.y, targetY, 0.55);

  v.pos.x = chassisPos.x;
  v.pos.z = chassisPos.z;
  v.group.position.set(v.pos.x, v.pos.y, v.pos.z);
  // local y = 0 IS the bottom of every normalized Blender GLB tire -> ALWAYS 100% flush!
  v.bodyGroup.position.y = Math.max(-0.02, (v.smoothSusp - v.spec.physics.suspensionRest) * 0.18);

  // Align chassis smoothly to terrain slope normal + heading (silky smooth, zero shaking!)
  getTerrainNormal(v.pos.x, v.pos.z, _tmpSurfNorm);
  _tmpSlopeQuat.setFromUnitVectors(_tmpUp, _tmpSurfNorm);
  _tmpYawQuat.setFromAxisAngle(_tmpUp, v.heading);
  _tmpTargetQuat.multiplyQuaternions(_tmpSlopeQuat, _tmpYawQuat);
  v.group.quaternion.slerp(_tmpTargetQuat, 0.25);

  // Subtle, weighty driving pitch (squat/dive), corner roll & tactile off-road/high-speed micro-rumble
  const rumble = (tel.surfaceRumble ?? 0) * Math.min(1, Math.abs(tel.forwardSpeedMps) / 14);
  const microBump =
    Math.sin(time * 29 + v.pos.x * 0.4) * 0.008 * rumble +
    Math.sin(time * 17 + v.pos.z * 0.3) * 0.0022 * Math.min(1, Math.abs(tel.speedKmh) / 180);
  const targetPitch = THREE.MathUtils.clamp(-tel.longitudinalG * 0.028 + microBump, -0.052, 0.052);
  const targetRoll = THREE.MathUtils.clamp(tel.lateralG * 0.036 + microBump * 0.65, -0.058, 0.058);
  v.pitchTilt = THREE.MathUtils.lerp(v.pitchTilt, targetPitch, 0.16);
  v.rollTilt = THREE.MathUtils.lerp(v.rollTilt, targetRoll, 0.16);
  v.bodyGroup.rotation.x = v.pitchTilt;
  v.bodyGroup.rotation.z = v.rollTilt;

  // Animate real Blender GLB wheels: Ackermann steering, forward/reverse spin & subtle bounce
  for (let i = 0; i < v.wheelRigs.length; i++) {
    const rig = v.wheelRigs[i];
    const susp = tel.wheelSuspensionLen[i] ?? v.spec.physics.suspensionRest;
    const suspOffset = THREE.MathUtils.clamp((v.spec.physics.suspensionRest - susp) * 0.18, -0.05, 0.05);
    rig.steerPivot.position.y = rig.baseY + suspOffset;

    if (rig.isFront) {
      const steer = tel.wheelSteer[i] ?? tel.wheelSteer[0];
      rig.steerPivot.rotation.y = steer * rig.steerSign;
    }

    const spin = (tel.wheelRotation[i] ?? tel.wheelRotation[0]) * rig.spinSign;
    if (rig.spinAxis === 'x') rig.spinPivot.rotation.x = spin;
    else if (rig.spinAxis === 'y') rig.spinPivot.rotation.y = spin;
    else rig.spinPivot.rotation.z = spin;
  }

  if (v.steeringWheelMesh) {
    v.steeringWheelMesh.rotation.z = (v.steeringWheelRestZ ?? 0) - tel.wheelSteer[0] * 2.2;
  }

  for (const f of v.nitroFlames) {
    f.visible = tel.isBoosting;
    if (tel.isBoosting) {
      f.scale.set(0.85 + Math.random() * 0.25, 0.85 + Math.random() * 0.25, 0.85 + Math.sin(time * 55) * 0.32);
    }
  }
}

export function stepVehiclePhysics(
  v: VehicleInstance,
  throttle: number,
  steerInput: number,
  handbrake: boolean,
  boost: boolean,
  dt: number,
  colliders: BuildingCollider[]
): void {
  const sp = v.spec;
  v.isBoosting = boost && throttle > 0.1;
  const maxSpd = sp.maxSpeed * (v.isBoosting ? 1.25 : 1);
  const acc = sp.accel * (v.isBoosting ? 1.45 : 1);

  if (throttle > 0.05) {
    v.speed += throttle * acc * dt;
    v.braking = false;
  } else if (throttle < -0.05) {
    if (v.speed > 2) {
      v.speed += throttle * acc * 1.8 * dt;
      v.braking = true;
    } else {
      v.speed += throttle * acc * 0.65 * dt;
      v.braking = false;
    }
  } else {
    v.speed *= Math.pow(0.4, dt);
    v.braking = false;
  }

  v.reversing = v.speed < -0.5;
  if (handbrake) {
    v.speed *= Math.pow(0.18, dt);
    v.braking = true;
  }
  v.speed = THREE.MathUtils.clamp(v.speed, -maxSpd * 0.35, maxSpd);

  const speedFactor = THREE.MathUtils.clamp(Math.abs(v.speed) / 14, 0, 1);
  const turnSign = v.speed >= -0.2 ? 1 : -1;
  const targetSteer = steerInput * 0.56;
  v.steerAngle += (targetSteer - v.steerAngle) * Math.min(1, dt * 10);

  const turnRate = v.steerAngle * sp.handling * speedFactor * turnSign * (handbrake ? 1.4 : 1.0);
  v.heading += turnRate * dt;

  const fwdX = Math.sin(v.heading);
  const fwdZ = Math.cos(v.heading);

  v.vel.x = fwdX * v.speed;
  v.vel.z = fwdZ * v.speed;
  v.pos.x += v.vel.x * dt;
  v.pos.z += v.vel.z * dt;

  v.pos.x = THREE.MathUtils.clamp(v.pos.x, -1740, 1740);
  v.pos.z = THREE.MathUtils.clamp(v.pos.z, -1740, 1740);

  for (const c of colliders) {
    const dx = v.pos.x - c.x;
    const dz = v.pos.z - c.z;
    const padX = c.halfW + 1.15;
    const padZ = c.halfD + 1.15;
    if (Math.abs(dx) < padX && Math.abs(dz) < padZ) {
      const ox = padX - Math.abs(dx);
      const oz = padZ - Math.abs(dz);
      if (ox < oz) v.pos.x += Math.sign(dx || 1) * ox;
      else v.pos.z += Math.sign(dz || 1) * oz;
      v.speed *= -0.2;
    }
  }

  const groundY = getDriveHeight(v.pos.x, v.pos.z);
  v.pos.y += (groundY - v.pos.y) * Math.min(1, dt * 16);
  v.group.position.copy(v.pos);
  v.group.rotation.set(0, v.heading, 0);
  v.bodyGroup.position.y = 0;

  // Spin & steer AI traffic wheels cleanly too!
  const wheelR = Math.max(0.28, v.spec.physics.wheelRadius);
  v.wheelSpin += (v.speed / wheelR) * dt;
  for (let i = 0; i < v.wheelRigs.length; i++) {
    const rig = v.wheelRigs[i];
    if (rig.isFront) {
      rig.steerPivot.rotation.y = v.steerAngle * rig.steerSign;
    }
    const spin = v.wheelSpin * rig.spinSign;
    if (rig.spinAxis === 'x') rig.spinPivot.rotation.x = spin;
    else if (rig.spinAxis === 'y') rig.spinPivot.rotation.y = spin;
    else rig.spinPivot.rotation.z = spin;
  }
}

export function updateVehicleVisualLights(
  v: VehicleInstance,
  time: number,
  nightFactor: number
): void {
  const dmg = v.damageLevel ?? 0;
  // Broken headlights flicker above 45% damage and die above 78% damage
  let hlDamageMult = 1.0;
  if (dmg > 78) hlDamageMult = 0.08;
  else if (dmg > 45) hlDamageMult = Math.sin(time * 28) > -0.25 ? 0.55 : 0.08;

  const beamIntensity = (v.highBeam ? 6.2 : nightFactor > 0.25 ? 3.5 : 1.2) * hlDamageMult;
  v.headLightsMat.emissiveIntensity = beamIntensity;
  if (v.headlightSpot) {
    v.headlightSpot.intensity =
      (v.highBeam ? 90 : nightFactor > 0.2 ? 45 * nightFactor : 0) * hlDamageMult;
  }
  v.brakeLightsMat.emissiveIntensity = v.braking ? 4.8 : nightFactor > 0.2 ? 1.8 : 0.7;
  v.reverseLightsMat.emissiveIntensity = v.reversing ? 4.2 : 0.1;

  const blink = Math.sin(time * 12) > 0;
  v.turnLeftMat.emissiveIntensity = v.indicatorState === -1 && blink ? 4.8 : 0.1;
  v.turnRightMat.emissiveIntensity = v.indicatorState === 1 && blink ? 4.8 : 0.1;

  if (v.sirenRedMat && v.sirenBlueMat) {
    if (v.sirenActive) {
      const flash = Math.sin(time * 16) > 0;
      v.sirenRedMat.emissiveIntensity = flash ? 6.0 : 0.25;
      v.sirenBlueMat.emissiveIntensity = flash ? 0.25 : 6.0;
    } else {
      v.sirenRedMat.emissiveIntensity = 0.2;
      v.sirenBlueMat.emissiveIntensity = 0.2;
    }
  }

  if (v.taxiSignMat) {
    v.taxiSignMat.emissiveIntensity = 1.4 + nightFactor * 2.2;
  }
}
