import * as THREE from 'three';
import { LoadedAssets } from './assetLoader';
import { GraphicsPreset } from '../game/settings';
import { SharedShaderUniforms } from './shaders';
import {
  createLowDetailVehicleProxy,
  createVehicleMesh,
  VEHICLE_MAP,
  VehicleInstance,
} from './vehicles';
import {
  getDriveHeight,
  getRegionAt,
  getRegionDisplayName,
  getTerrainHeight,
  PLAYER_START_SPAWN,
  RoadPolyline,
  ROAD_POLYLINES,
  RoadQueryResult,
  queryRoadAt,
} from './worldData';

export interface PedestrianNPC {
  group: THREE.Group;
  leftLeg: THREE.Mesh;
  rightLeg: THREE.Mesh;
  leftArm: THREE.Mesh;
  rightArm: THREE.Mesh;
  pos: THREE.Vector3;
  dir: number;
  speed: number;
  walkPhase: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  sidewalkY: number;
  district: string;
  shirtColor: number;
}

export interface SailboatAmbient {
  group: THREE.Group;
  baseX: number;
  baseZ: number;
  phase: number;
  speed: number;
}

export interface TrafficAgent {
  vehicle: VehicleInstance;
  segment: RoadPolyline['seg'];
  polyline: RoadPolyline;
  t: number;
  dir: 1 | -1;
  laneOffset: number;
  targetSpeed: number;
  currentSpeed: number;
  stuckTimer: number;
  honkCooldown: number;
  lightWaitTimer: number;
  active: boolean;
}

export interface EnterableParkedCar {
  vehicle: VehicleInstance;
  anchorPos: THREE.Vector3;
  anchorHeading: number;
  specId: string;
  isTaxi: boolean;
}

export interface BatchSignalEntry {
  x: number;
  z: number;
  hasRed: boolean;
  hasGreen: boolean;
}

const TRAFFIC_COLORS = [
  0x3b82f6, 0x94a3b8, 0x1e293b, 0xe2e8f0, 0x0284c7, 0x15803d, 0xb91c1c, 0xd97706, 0x475569, 0x6366f1,
];

const TRAFFIC_SPEC_IDS = [
  'metro_sedan',
  'solara_exec',
  'city_cab',
  'bavaria_m4',
  'summit_4x4',
  'harbor_van',
];

const PED_SHIRT_COLORS = [
  0x2563eb, 0xdc2626, 0xf8fafc, 0x0f172a, 0x059669, 0xd97706, 0x7c3aed, 0x0891b2, 0xdb2777, 0x475569,
];
const PED_PANTS_COLORS = [0x1e293b, 0x334155, 0x1d4ed8, 0x44403c, 0x0f172a];

export const DISTRICT_LABELS: Record<string, string> = {
  downtown: 'AURORA BAY DOWNTOWN',
  coast: 'PACIFIC WATERFRONT & MARINA',
  suburbs: 'PALM HEIGHTS SUBURBS',
  harbor: 'IRONWORKS DOCKS',
  mountain: 'SIERRA CREST PASS',
};

export function getDistrictLabel(x: number, z: number): string {
  const reg = getRegionAt(x, z);
  return (DISTRICT_LABELS[reg] ?? getRegionDisplayName(reg)).toUpperCase();
}

export function getTrafficSignalPhase(t: number, offset = 0): 'red' | 'amber' | 'green' {
  const cycle = ((t + offset) % 22 + 22) % 22;
  if (cycle < 9.5) return 'green';
  if (cycle < 11.2) return 'amber';
  return 'red';
}

export function samplePolyline(
  poly: RoadPolyline,
  t: number,
  dir: 1 | -1,
  laneOffset: number,
  outPos: THREE.Vector3,
  outFwd: THREE.Vector3
): number {
  const pts = poly.points;
  const n = pts.length;
  if (n < 2) {
    outPos.set(0, 3, 0);
    outFwd.set(0, 0, 1);
    return 0;
  }
  const clampedT = Math.max(0.02, Math.min(0.98, dir === 1 ? t : 1 - t));
  const scaled = clampedT * (n - 1);
  const idx = Math.min(n - 2, Math.floor(scaled));
  const frac = scaled - idx;

  const p0 = pts[idx];
  const p1 = pts[idx + 1];
  const cx = p0.x + (p1.x - p0.x) * frac;
  const cy = p0.y + (p1.y - p0.y) * frac;
  const cz = p0.z + (p1.z - p0.z) * frac;

  let dx = (p1.x - p0.x) * dir;
  let dz = (p1.z - p0.z) * dir;
  const len = Math.hypot(dx, dz) || 1;
  dx /= len;
  dz /= len;

  const rx = -dz;
  const rz = dx;
  outPos.set(cx + rx * laneOffset, cy, cz + rz * laneOffset);
  outFwd.set(dx, 0, dz);
  return Math.atan2(dx, dz);
}

export class CityAISystem {
  public traffic: TrafficAgent[] = [];
  public parkedHeroCars: EnterableParkedCar[] = [];
  public parkedProxyGroup = new THREE.Group();
  public pedestrians: PedestrianNPC[] = [];
  public ambientCoastalProps: SailboatAmbient[] = [];

  private scene: THREE.Scene;
  private assets: LoadedAssets;
  private sharedUniforms: SharedShaderUniforms;
  private trafficGroup = new THREE.Group();
  private pedGroup = new THREE.Group();
  private boatGroup = new THREE.Group();
  private roadPolysById: Map<string, RoadPolyline> = new Map();
  private signalOffsets: Map<string, number> = new Map();

  private sharedBoxGeo = new THREE.BoxGeometry(1, 1, 1);
  private sharedHeadGeo = new THREE.BoxGeometry(0.24, 0.27, 0.24);
  private pedShirtMats = PED_SHIRT_COLORS.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.85 }));
  private pedPantsMats = PED_PANTS_COLORS.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.9 }));
  private pedSkinMat = new THREE.MeshStandardMaterial({ color: 0xf1c27d, roughness: 0.8 });

  private signalRedMesh: THREE.InstancedMesh | null = null;
  private signalGreenMesh: THREE.InstancedMesh | null = null;
  private signalEntries: BatchSignalEntry[] = [];
  private dummyObj = new THREE.Object3D();
  private tmpPos = new THREE.Vector3();
  private tmpFwd = new THREE.Vector3();
  private tmpRoadQ: RoadQueryResult = {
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

  private maxActiveTraffic = 14;
  private maxActivePeds = 18;
  private targetTrafficCount = 10;
  private targetPedCount = 12;

  constructor(scene: THREE.Scene, assets: LoadedAssets, sharedUniforms: SharedShaderUniforms) {
    this.scene = scene;
    this.assets = assets;
    this.sharedUniforms = sharedUniforms;
    this.trafficGroup.name = 'CityTrafficGroup';
    this.parkedProxyGroup.name = 'ParkedProxyGroup';
    this.pedGroup.name = 'PedestrianGroup';
    this.boatGroup.name = 'CoastalAmbientGroup';
    scene.add(this.trafficGroup, this.parkedProxyGroup, this.pedGroup, this.boatGroup);

    for (const p of ROAD_POLYLINES) {
      this.roadPolysById.set(p.seg.id, p);
    }
    for (let i = 0; i < ROAD_POLYLINES.length; i++) {
      this.signalOffsets.set(ROAD_POLYLINES[i].seg.id, (i * 3.7) % 22);
    }
  }

  public initAll(preset: GraphicsPreset): void {
    this.applyQualityPreset(preset);
    this.buildTrafficAgents(this.maxActiveTraffic);
    this.buildParkedCarsAndPlaza();
    this.buildPedestrians(this.maxActivePeds);
    this.buildAmbientMarinaBoats();
  }

  public applyQualityPreset(preset: GraphicsPreset): void {
    if (preset === 'low') {
      this.targetTrafficCount = 6;
      this.targetPedCount = 6;
    } else if (preset === 'medium') {
      this.targetTrafficCount = 10;
      this.targetPedCount = 12;
    } else if (preset === 'high') {
      this.targetTrafficCount = 14;
      this.targetPedCount = 18;
    } else {
      this.targetTrafficCount = 18;
      this.targetPedCount = 24;
    }
  }

  public registerTrafficSignalLens(x: number, z: number, hasRed: boolean, hasGreen: boolean): void {
    this.signalEntries.push({ x, z, hasRed, hasGreen });
  }

  public finalizeTrafficSignalBatch(): void {
    if (this.signalEntries.length === 0) return;
    const lensGeo = new THREE.BoxGeometry(0.24, 0.24, 0.24);
    const redMat = new THREE.MeshBasicMaterial({ color: 0xff2233 });
    const greenMat = new THREE.MeshBasicMaterial({ color: 0x22ff66 });

    this.signalRedMesh = new THREE.InstancedMesh(lensGeo, redMat, Math.max(1, this.signalEntries.length));
    this.signalGreenMesh = new THREE.InstancedMesh(lensGeo, greenMat, Math.max(1, this.signalEntries.length));
    this.signalRedMesh.frustumCulled = false;
    this.signalGreenMesh.frustumCulled = false;
    this.scene.add(this.signalRedMesh, this.signalGreenMesh);

    this.updateBatchedTrafficSignals(0);
  }

  private updateBatchedTrafficSignals(t: number): void {
    if (!this.signalRedMesh || !this.signalGreenMesh) return;
    for (let i = 0; i < this.signalEntries.length; i++) {
      const e = this.signalEntries[i];
      const phase = getTrafficSignalPhase(t, (i * 2.3) % 11);
      this.dummyObj.position.set(e.x, 6.22, e.z);
      this.dummyObj.rotation.set(0, 0, 0);
      this.dummyObj.scale.setScalar(phase === 'red' ? 1.15 : 0.01);
      this.dummyObj.updateMatrix();
      this.signalRedMesh.setMatrixAt(i, this.dummyObj.matrix);

      this.dummyObj.position.set(e.x, 5.42, e.z);
      this.dummyObj.scale.setScalar(phase === 'green' ? 1.15 : 0.01);
      this.dummyObj.updateMatrix();
      this.signalGreenMesh.setMatrixAt(i, this.dummyObj.matrix);
    }
    this.signalRedMesh.instanceMatrix.needsUpdate = true;
    this.signalGreenMesh.instanceMatrix.needsUpdate = true;
  }

  private getCandidateTrafficPolylines(): RoadPolyline[] {
    return ROAD_POLYLINES.filter(
      (p) =>
        p.seg.kind === 'boulevard' ||
        p.seg.kind === 'street' ||
        p.seg.kind === 'highway' ||
        p.seg.kind === 'bridge'
    );
  }

  private spawnAgentOffCamera(
    agent: TrafficAgent,
    playerPos: THREE.Vector3,
    playerHeading: number,
    avoidVisibleCone: boolean
  ): void {
    const candidates = this.getCandidateTrafficPolylines();
    const minDistSq = 82 * 82;
    const fx = Math.sin(playerHeading);
    const fz = Math.cos(playerHeading);

    let bestPoly = agent.polyline;
    let bestT = Math.random() * 0.8 + 0.1;
    let bestDir: 1 | -1 = Math.random() > 0.5 ? 1 : -1;
    let found = false;

    for (let attempt = 0; attempt < 18; attempt++) {
      const poly = candidates[Math.floor(Math.random() * candidates.length)];
      const t = 0.12 + Math.random() * 0.76;
      const dir: 1 | -1 = Math.random() > 0.5 ? 1 : -1;
      const lane = poly.seg.width > 16 ? 3.2 : 2.6;
      samplePolyline(poly, t, dir, lane, this.tmpPos, this.tmpFwd);
      const dx = this.tmpPos.x - playerPos.x;
      const dz = this.tmpPos.z - playerPos.z;
      const distSq = dx * dx + dz * dz;
      if (distSq < minDistSq || distSq > 340 * 340) continue;
      if (avoidVisibleCone) {
        const dist = Math.sqrt(distSq) || 1;
        const dot = (dx / dist) * fx + (dz / dist) * fz;
        if (dot > 0.35 && dist < 145) continue;
      }
      bestPoly = poly;
      bestT = t;
      bestDir = dir;
      found = true;
      break;
    }

    if (!found) {
      bestPoly = candidates[Math.floor(Math.random() * candidates.length)];
      bestT = 0.2 + Math.random() * 0.6;
      bestDir = Math.random() > 0.5 ? 1 : -1;
      const mid = bestPoly.points[Math.floor(bestPoly.points.length / 2)];
      if (Math.hypot(mid.x - playerPos.x, mid.z - playerPos.z) < 70) {
        agent.vehicle.group.visible = false;
        return;
      }
    }

    agent.polyline = bestPoly;
    agent.segment = bestPoly.seg;
    agent.t = bestT;
    agent.dir = bestDir;
    agent.laneOffset = bestPoly.seg.width > 16 ? 3.2 : 2.6;
    agent.targetSpeed = 9.5 + Math.random() * 5.2;
    agent.currentSpeed = agent.targetSpeed * 0.7;
    agent.stuckTimer = 0;
    agent.lightWaitTimer = 0;

    const hdg = samplePolyline(bestPoly, bestT, bestDir, agent.laneOffset, agent.vehicle.pos, this.tmpFwd);
    agent.vehicle.heading = hdg;
    agent.vehicle.speed = agent.currentSpeed;
    agent.vehicle.group.position.copy(agent.vehicle.pos);
    agent.vehicle.group.rotation.y = hdg;
    agent.active = true;
    agent.vehicle.group.visible = true;
  }

  private buildTrafficAgents(count: number): void {
    const candidates = this.getCandidateTrafficPolylines();
    const startVec = new THREE.Vector3(PLAYER_START_SPAWN.x, 3, PLAYER_START_SPAWN.z);
    for (let i = 0; i < count; i++) {
      const specId = TRAFFIC_SPEC_IDS[i % TRAFFIC_SPEC_IDS.length];
      const baseSpec = VEHICLE_MAP[specId] ?? VEHICLE_MAP.metro_sedan;
      const spec = {
        ...baseSpec,
        id: `traffic_${i}_${specId}`,
        color: TRAFFIC_COLORS[i % TRAFFIC_COLORS.length],
      };
      const vehicle = createVehicleMesh(spec, this.sharedUniforms, false);
      vehicle.driverType = 'traffic';
      vehicle.sirenActive = false;

      const lodProxy = createLowDetailVehicleProxy(spec.color, spec.vehicleClass === 'SUV');
      lodProxy.visible = false;
      vehicle.group.add(lodProxy);
      (vehicle as unknown as { lodProxy: THREE.Group }).lodProxy = lodProxy;

      this.trafficGroup.add(vehicle.group);

      const poly = candidates[i % candidates.length];
      const agent: TrafficAgent = {
        vehicle,
        segment: poly.seg,
        polyline: poly,
        t: 0.1 + ((i * 0.19) % 0.8),
        dir: i % 2 === 0 ? 1 : -1,
        laneOffset: poly.seg.width > 16 ? 3.2 : 2.6,
        targetSpeed: 9.5 + (i % 5) * 1.15,
        currentSpeed: 9.0,
        stuckTimer: 0,
        honkCooldown: 0,
        lightWaitTimer: 0,
        active: true,
      };
      this.spawnAgentOffCamera(agent, startVec, PLAYER_START_SPAWN.heading, true);
      this.traffic.push(agent);
    }
  }

  private buildParkedCarsAndPlaza(): void {
    const heroParkSpots: { specId: string; x: number; z: number; hdg: number; isTaxi?: boolean }[] = [
      { specId: 'veloce_gt', x: 20, z: -67.2, hdg: Math.PI / 2 },
      { specId: 'city_cab', x: -30, z: -67.2, hdg: -Math.PI / 2, isTaxi: true },
      { specId: 'summit_4x4', x: 128, z: 108.5, hdg: Math.PI },
      { specId: 'bavaria_m4', x: 290, z: -12, hdg: 0 },
      { specId: 'titan_raptor', x: -250, z: 182, hdg: Math.PI / 2 },
      { specId: 'harbor_van', x: 315, z: 305, hdg: 0 },
    ];

    for (const spot of heroParkSpots) {
      const baseSpec = VEHICLE_MAP[spot.specId] ?? VEHICLE_MAP.metro_sedan;
      const v = createVehicleMesh(baseSpec, this.sharedUniforms, true);
      const y = getDriveHeight(spot.x, spot.z);
      v.pos.set(spot.x, y, spot.z);
      v.heading = spot.hdg;
      v.group.position.copy(v.pos);
      v.group.rotation.y = spot.hdg;
      v.driverType = 'parked';
      v.sirenActive = false;
      this.scene.add(v.group);
      this.parkedHeroCars.push({
        vehicle: v,
        anchorPos: v.pos.clone(),
        anchorHeading: spot.hdg,
        specId: spot.specId,
        isTaxi: Boolean(spot.isTaxi),
      });
    }

    const curbSpots: { x: number; z: number; hdg: number; color: number; suv?: boolean }[] = [
      { x: -90, z: -68.2, hdg: -Math.PI / 2, color: 0x475569 },
      { x: 98, z: -68.2, hdg: Math.PI / 2, color: 0xe2e8f0 },
      { x: 80, z: -10, hdg: 0, color: 0x1e293b },
      { x: 80, z: 26, hdg: Math.PI, color: 0x0284c7 },
      { x: -48, z: 22, hdg: 0, color: 0xb91c1c },
      { x: -148, z: 96, hdg: Math.PI, color: 0x64748b },
      { x: 34, z: 68.2, hdg: Math.PI / 2, color: 0x0f766e },
      { x: -108, z: 68.2, hdg: -Math.PI / 2, color: 0xf59e0b },
      { x: 152, z: 52, hdg: Math.PI, color: 0x334155 },
      { x: 192, z: 112, hdg: 0, color: 0xe2e8f0, suv: true },
      { x: 282, z: -110, hdg: 0, color: 0x0284c7 },
      { x: 282, z: 66, hdg: Math.PI, color: 0xf8fafc },
      { x: -265, z: 72, hdg: 0, color: 0x15803d, suv: true },
      { x: -315, z: 72, hdg: Math.PI, color: 0x94a3b8 },
      { x: -252, z: 192, hdg: Math.PI / 2, color: 0xb45309, suv: true },
      { x: 305, z: 165, hdg: 0, color: 0xd97706, suv: true },
      { x: 432, z: 285, hdg: Math.PI / 2, color: 0x475569, suv: true },
      { x: 128, z: 132, hdg: Math.PI / 2, color: 0xdc2626 },
      { x: 154, z: 132, hdg: -Math.PI / 2, color: 0x0284c7 },
      { x: 10, z: 134, hdg: 0, color: 0x64748b },
    ];

    for (const s of curbSpots) {
      const proxy = createLowDetailVehicleProxy(s.color, Boolean(s.suv));
      const y = getDriveHeight(s.x, s.z);
      proxy.position.set(s.x, y, s.z);
      proxy.rotation.y = s.hdg;
      this.parkedProxyGroup.add(proxy);
    }
  }

  private createLightweightPedestrian(idx: number): PedestrianNPC {
    const g = new THREE.Group();
    const shirtColor = PED_SHIRT_COLORS[idx % PED_SHIRT_COLORS.length];
    const shirtMat = this.pedShirtMats[idx % this.pedShirtMats.length];
    const pantsMat = this.pedPantsMats[idx % this.pedPantsMats.length];

    const torso = new THREE.Mesh(this.sharedBoxGeo, shirtMat);
    torso.scale.set(0.44, 0.58, 0.24);
    torso.position.y = 1.16;
    g.add(torso);

    const head = new THREE.Mesh(this.sharedHeadGeo, this.pedSkinMat);
    head.position.y = 1.62;
    g.add(head);

    const leftLeg = new THREE.Mesh(this.sharedBoxGeo, pantsMat);
    leftLeg.scale.set(0.16, 0.74, 0.18);
    leftLeg.position.set(-0.12, 0.4, 0);
    g.add(leftLeg);

    const rightLeg = new THREE.Mesh(this.sharedBoxGeo, pantsMat);
    rightLeg.scale.set(0.16, 0.74, 0.18);
    rightLeg.position.set(0.12, 0.4, 0);
    g.add(rightLeg);

    const leftArm = new THREE.Mesh(this.sharedBoxGeo, shirtMat);
    leftArm.scale.set(0.13, 0.52, 0.15);
    leftArm.position.set(-0.31, 1.12, 0);
    g.add(leftArm);

    const rightArm = new THREE.Mesh(this.sharedBoxGeo, shirtMat);
    rightArm.scale.set(0.13, 0.52, 0.15);
    rightArm.position.set(0.31, 1.12, 0);
    g.add(rightArm);

    return {
      group: g,
      leftLeg,
      rightLeg,
      leftArm,
      rightArm,
      pos: new THREE.Vector3(),
      dir: 0,
      speed: 1.25 + (idx % 5) * 0.14,
      walkPhase: idx * 1.1,
      minX: 0,
      maxX: 0,
      minZ: 0,
      maxZ: 0,
      sidewalkY: 3.18,
      district: 'downtown',
      shirtColor,
    };
  }

  private assignPedWalkZone(ped: PedestrianNPC, idx: number): void {
    const zones: {
      district: string;
      minX: number;
      maxX: number;
      minZ: number;
      maxZ: number;
      y: number;
    }[] = [
      { district: 'downtown', minX: 4, maxX: 28, minZ: -6, maxZ: 12, y: 3.22 },
      { district: 'downtown', minX: -142, maxX: 182, minZ: -75, maxZ: -73.5, y: 3.18 },
      { district: 'downtown', minX: -142, maxX: 182, minZ: 73.5, maxZ: 75, y: 3.18 },
      { district: 'downtown', minX: 68, maxX: 69.8, minZ: -162, maxZ: 162, y: 3.18 },
      { district: 'downtown', minX: 90.8, maxX: 92.6, minZ: -162, maxZ: 162, y: 3.18 },
      { district: 'coast', minX: 302, maxX: 308, minZ: -142, maxZ: 108, y: 3.3 },
      { district: 'coast', minX: 345, maxX: 508, minZ: 12, maxZ: 28, y: 3.42 },
      { district: 'suburbs', minX: -400, maxX: -220, minZ: 82, maxZ: 84.5, y: 3.95 },
      { district: 'harbor', minX: 288, maxX: 440, minZ: 232, maxZ: 234.5, y: 2.35 },
    ];

    const z = zones[idx % zones.length];
    ped.district = z.district;
    ped.minX = z.minX;
    ped.maxX = z.maxX;
    ped.minZ = z.minZ;
    ped.maxZ = z.maxZ;
    ped.sidewalkY = z.y;
    ped.pos.set(
      z.minX + Math.random() * (z.maxX - z.minX),
      z.y,
      z.minZ + Math.random() * (z.maxZ - z.minZ)
    );
    ped.dir = Math.random() > 0.5 ? 0 : Math.PI;
    ped.group.position.copy(ped.pos);
  }

  private buildPedestrians(count: number): void {
    for (let i = 0; i < count; i++) {
      const ped = this.createLightweightPedestrian(i);
      this.assignPedWalkZone(ped, i);
      this.pedGroup.add(ped.group);
      this.pedestrians.push(ped);
    }
  }

  private buildAmbientMarinaBoats(): void {
    const boatSpecs = [
      { x: 415, z: -110, rot: 0.4 },
      { x: 510, z: -45, rot: -0.5 },
      { x: 455, z: 95, rot: 1.1 },
      { x: 560, z: 45, rot: 2.2 },
    ];
    const hullMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35 });
    const mastMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.6 });
    const sailMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, side: THREE.DoubleSide });
    const hullGeo = new THREE.BoxGeometry(3.2, 1.1, 8.6);
    const mastGeo = new THREE.CylinderGeometry(0.14, 0.18, 11.5, 6);
    const sailGeo = new THREE.BufferGeometry();
    sailGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array([0, 0, 0, 0, 10.2, 0, 0, 0.6, 4.4]), 3)
    );
    sailGeo.computeVertexNormals();

    for (let i = 0; i < boatSpecs.length; i++) {
      const b = boatSpecs[i];
      const bg = new THREE.Group();
      const hull = new THREE.Mesh(hullGeo, hullMat);
      hull.position.y = 0.55;
      const mast = new THREE.Mesh(mastGeo, mastMat);
      mast.position.y = 6.2;
      const sail = new THREE.Mesh(sailGeo, sailMat);
      sail.position.y = 1.6;
      bg.add(hull, mast, sail);
      bg.position.set(b.x, 0.15, b.z);
      bg.rotation.y = b.rot;
      this.boatGroup.add(bg);
      this.ambientCoastalProps.push({
        group: bg,
        baseX: b.x,
        baseZ: b.z,
        phase: i * 1.6,
        speed: 0.25 + (i % 3) * 0.12,
      });
    }
  }

  public update(
    dt: number,
    elapsed: number,
    playerPos: THREE.Vector3,
    playerHeading: number,
    isPlayerInCar: boolean,
    nightFactor: number,
    onPlayerHonkNear?: () => void
  ): void {
    this.updateBatchedTrafficSignals(elapsed);

    // 1. Lane-Following Traffic
    for (let i = 0; i < this.traffic.length; i++) {
      const agent = this.traffic[i];
      const distToPlayer = Math.hypot(agent.vehicle.pos.x - playerPos.x, agent.vehicle.pos.z - playerPos.z);
      const shouldBeVisible = i < this.targetTrafficCount && distToPlayer < 230;
      agent.vehicle.group.visible = shouldBeVisible;
      if (!shouldBeVisible) {
        if (distToPlayer > 245 && i < this.targetTrafficCount) {
          this.spawnAgentOffCamera(agent, playerPos, playerHeading, true);
        }
        continue;
      }

      const lodProxy = (agent.vehicle as unknown as { lodProxy?: THREE.Group }).lodProxy;
      if (lodProxy) {
        const useProxy = distToPlayer > 105;
        lodProxy.visible = useProxy;
        const outer = agent.vehicle.bodyGroup.getObjectByName('outerBody');
        if (outer) outer.visible = !useProxy;
      }

      let desiredSpeed = agent.targetSpeed;
      const vx = Math.sin(agent.vehicle.heading);
      const vz = Math.cos(agent.vehicle.heading);

      const toPx = playerPos.x - agent.vehicle.pos.x;
      const toPz = playerPos.z - agent.vehicle.pos.z;
      const projP = toPx * vx + toPz * vz;
      const latP = Math.abs(toPx * -vz + toPz * vx);
      if (projP > 0 && projP < 11.5 && latP < 2.6) {
        desiredSpeed = 0;
        agent.stuckTimer += dt;
        if (isPlayerInCar && agent.honkCooldown <= 0 && projP < 6.5 && latP < 2.2) {
          agent.honkCooldown = 3.2;
          onPlayerHonkNear?.();
        }
      } else {
        agent.stuckTimer = Math.max(0, agent.stuckTimer - dt * 0.5);
      }
      agent.honkCooldown = Math.max(0, agent.honkCooldown - dt);

      for (let j = 0; j < this.traffic.length; j++) {
        if (i === j) continue;
        const other = this.traffic[j];
        if (!other.active || !other.vehicle.group.visible) continue;
        const ox = other.vehicle.pos.x - agent.vehicle.pos.x;
        const oz = other.vehicle.pos.z - agent.vehicle.pos.z;
        const dSq = ox * ox + oz * oz;
        if (dSq < 110) {
          const projO = ox * vx + oz * vz;
          const latO = Math.abs(ox * -vz + oz * vx);
          if (projO > 0.5 && projO < 9.2 && latO < 2.2) {
            desiredSpeed = Math.min(desiredSpeed, Math.max(0, other.currentSpeed - 1.5));
          }
        }
      }

      const seg = agent.segment;
      if (seg.kind === 'boulevard') {
        const atStopLine = agent.dir === 1 ? agent.t > 0.78 && agent.t < 0.94 : agent.t > 0.06 && agent.t < 0.22;
        if (atStopLine) {
          const phase = getTrafficSignalPhase(elapsed, this.signalOffsets.get(seg.id) ?? 0);
          if (phase === 'red') {
            desiredSpeed = 0;
            agent.lightWaitTimer += dt;
          }
        }
      }

      if (agent.stuckTimer > 4.5 || agent.lightWaitTimer > 16) {
        this.spawnAgentOffCamera(agent, playerPos, playerHeading, true);
        continue;
      }

      if (agent.currentSpeed < desiredSpeed) {
        agent.currentSpeed = Math.min(desiredSpeed, agent.currentSpeed + 6.2 * dt);
      } else {
        agent.currentSpeed = Math.max(desiredSpeed, agent.currentSpeed - 12.5 * dt);
      }

      const polyLen = Math.max(10, agent.polyline.length);
      agent.t += ((agent.currentSpeed * dt) / polyLen) * agent.dir;

      if (agent.t >= 0.99 || agent.t <= 0.01) {
        this.spawnAgentOffCamera(agent, playerPos, playerHeading, true);
        continue;
      }

      const hdg = samplePolyline(agent.polyline, agent.t, agent.dir, agent.laneOffset, this.tmpPos, this.tmpFwd);
      const turnRate = Math.abs(hdg - agent.vehicle.heading);
      agent.vehicle.heading = hdg;
      agent.vehicle.speed = agent.currentSpeed;
      agent.vehicle.braking = desiredSpeed < agent.currentSpeed - 1.2;
      agent.vehicle.steerAngle = THREE.MathUtils.clamp(turnRate, -0.4, 0.4);
      agent.vehicle.pos.copy(this.tmpPos);
      agent.vehicle.vel.set(vx * agent.currentSpeed, 0, vz * agent.currentSpeed);
      agent.vehicle.group.position.copy(this.tmpPos);
      agent.vehicle.group.rotation.y = hdg;
    }

    // 2. Parked Hero Cars
    for (let i = 0; i < this.parkedHeroCars.length; i++) {
      const pc = this.parkedHeroCars[i];
      if (!pc.vehicle.occupiedByPlayer) {
        pc.vehicle.group.visible = true;
        pc.vehicle.headLightsMat.emissiveIntensity = nightFactor > 0.4 ? 1.2 : 0.2;
      } else {
        pc.vehicle.group.visible = false;
      }
    }

    // 3. Lightweight Pedestrians
    for (let i = 0; i < this.pedestrians.length; i++) {
      const ped = this.pedestrians[i];
      const distToPlayer = Math.hypot(ped.pos.x - playerPos.x, ped.pos.z - playerPos.z);
      const visible = i < this.targetPedCount && distToPlayer < 145;
      ped.group.visible = visible;
      if (!visible) continue;

      const alongX = ped.maxX - ped.minX >= ped.maxZ - ped.minZ;
      if (alongX) {
        ped.pos.x += Math.cos(ped.dir) * ped.speed * dt;
        ped.pos.z += ((ped.minZ + ped.maxZ) * 0.5 - ped.pos.z) * Math.min(1, dt * 3);
        if (ped.pos.x >= ped.maxX) ped.dir = Math.PI;
        if (ped.pos.x <= ped.minX) ped.dir = 0;
      } else {
        ped.pos.z += Math.sin(ped.dir) * ped.speed * dt;
        ped.pos.x += ((ped.minX + ped.maxX) * 0.5 - ped.pos.x) * Math.min(1, dt * 3);
        if (ped.pos.z >= ped.maxZ) ped.dir = -Math.PI / 2;
        if (ped.pos.z <= ped.minZ) ped.dir = Math.PI / 2;
      }

      if (distToPlayer < 4.5) {
        const awayX = ped.pos.x - playerPos.x;
        const awayZ = ped.pos.z - playerPos.z;
        const al = Math.hypot(awayX, awayZ) || 1;
        ped.pos.x = THREE.MathUtils.clamp(ped.pos.x + (awayX / al) * 2.8 * dt, ped.minX, ped.maxX);
        ped.pos.z = THREE.MathUtils.clamp(ped.pos.z + (awayZ / al) * 2.8 * dt, ped.minZ, ped.maxZ);
      }

      ped.walkPhase += dt * (ped.speed * 4.4);
      const swing = Math.sin(ped.walkPhase) * 0.45;
      ped.leftLeg.rotation.x = swing;
      ped.rightLeg.rotation.x = -swing;
      ped.leftArm.rotation.x = -swing * 0.75;
      ped.rightArm.rotation.x = swing * 0.75;

      const groundY = Math.max(ped.sidewalkY, getTerrainHeight(ped.pos.x, ped.pos.z) + 0.12);
      ped.pos.y = groundY;
      ped.group.position.copy(ped.pos);
      ped.group.rotation.y = alongX
        ? Math.cos(ped.dir) >= 0
          ? Math.PI / 2
          : -Math.PI / 2
        : Math.sin(ped.dir) >= 0
          ? 0
          : Math.PI;
    }

    // 4. Sailboats
    for (let i = 0; i < this.ambientCoastalProps.length; i++) {
      const b = this.ambientCoastalProps[i];
      b.group.position.y = 0.12 + Math.sin(elapsed * 1.8 + b.phase) * 0.22;
      b.group.rotation.z = Math.sin(elapsed * 1.3 + b.phase) * 0.05;
      b.group.position.x = b.baseX + Math.sin(elapsed * 0.08 * b.speed + b.phase) * 8;
    }

    void queryRoadAt(playerPos.x, playerPos.z, this.tmpRoadQ);
    void getDriveHeight;
  }

  public getActiveVehicleCount(): number {
    let count = 0;
    for (let i = 0; i < this.traffic.length; i++) {
      if (this.traffic[i].vehicle.group.visible) count++;
    }
    for (let i = 0; i < this.parkedHeroCars.length; i++) {
      if (this.parkedHeroCars[i].vehicle.group.visible) count++;
    }
    return count;
  }

  public getActiveNPCCount(): number {
    let count = 0;
    for (let i = 0; i < this.pedestrians.length; i++) {
      if (this.pedestrians[i].group.visible) count++;
    }
    return count;
  }

  public findNearestEnterableCar(pos: THREE.Vector3, maxDist: number): EnterableParkedCar | null {
    let best: EnterableParkedCar | null = null;
    let bestSq = maxDist * maxDist;
    for (let i = 0; i < this.parkedHeroCars.length; i++) {
      const pc = this.parkedHeroCars[i];
      if (pc.vehicle.occupiedByPlayer) continue;
      const dSq = pc.vehicle.pos.distanceToSquared(pos);
      if (dSq < bestSq) {
        bestSq = dSq;
        best = pc;
      }
    }
    return best;
  }

  public dispose(): void {
    for (const a of this.traffic) a.vehicle.dispose();
    for (const pc of this.parkedHeroCars) pc.vehicle.dispose();
    for (const p of this.pedestrians) this.scene.remove(p.group);
    this.scene.remove(this.trafficGroup, this.parkedProxyGroup, this.pedGroup, this.boatGroup);
    if (this.signalRedMesh) {
      this.scene.remove(this.signalRedMesh);
      this.signalRedMesh.dispose();
    }
    if (this.signalGreenMesh) {
      this.scene.remove(this.signalGreenMesh);
      this.signalGreenMesh.dispose();
    }
  }
}
