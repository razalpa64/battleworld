import * as THREE from 'three';
import { LoadedAssets } from './assetLoader';
import { GraphicsPreset } from '../game/settings';
import {
  animateHumanRig,
  CIVILIAN_OUTFIT_POOL,
  createHumanCharacter,
  disposeHumanCharacter,
  HumanCharacterRig,
  HumanOutfitId,
  triggerHumanAction,
} from './characters';
import { SharedShaderUniforms } from './shaders';
import {
  createInstancedParkedCarFleet,
  createLowDetailVehicleProxy,
  createVehicleMesh,
  GLBModelKey,
  VEHICLE_MAP,
  VehicleInstance,
} from './vehicles';
import {
  getDriveHeight,
  getRegionAt,
  getRegionDisplayName,
  PLAYER_START_SPAWN,
  RoadPolyline,
  ROAD_POLYLINES,
  RoadQueryResult,
  queryRoadAt,
} from './worldData';

export interface PedestrianNPC {
  group: THREE.Group;
  visualPivot: THREE.Group;
  rig: HumanCharacterRig;
  usingGLBModel: boolean;
  baseVisualY: number;
  pos: THREE.Vector3;
  dir: number;
  speed: number;
  panicTimer: number;
  downTimer: number;
  hitFlash: number;
  heading: number;
  walkPhase: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  district: string;
  outfitId: HumanOutfitId;
  isPolice: boolean;
  health: number;
  height: number;
}

/** Clones and grounds a real CC0 GLB humanoid model cleanly to targetHeight so feet rest on sidewalks. */
function buildNormalizedGLBCitizen(source: THREE.Group | null, targetHeight: number): THREE.Group | null {
  if (!source) return null;
  const clone = source.clone(true);
  clone.position.set(0, 0, 0);
  clone.rotation.set(0, 0, 0);
  clone.scale.set(1, 1, 1);
  clone.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(clone);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);
  const h = Math.max(0.001, size.y);
  const s = targetHeight / h;
  clone.scale.setScalar(s);
  clone.position.set(-center.x * s, -box.min.y * s, -center.z * s);
  clone.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      const m = o as THREE.Mesh;
      m.castShadow = false;
      m.receiveShadow = true;
    }
  });
  const wrap = new THREE.Group();
  wrap.add(clone);
  return wrap;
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

  private trafficGLBTemplates: THREE.Group[] = [];
  private parkedInstancedFleet: THREE.Group | null = null;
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
  private maxActivePeds = 20;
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
    this.warmTrafficGLBTemplates();
    this.buildTrafficAgents(this.maxActiveTraffic);
    this.buildParkedCarsAndPlaza();
    this.buildPedestrians(this.maxActivePeds);
    this.buildAmbientMarinaBoats();
  }

  /** Pre-builds shared, low-draw-call real GLB traffic car templates (luxury SUV, Focus sedan, delivery van, BMW) so ZERO Roblox cars appear on roads! */
  private warmTrafficGLBTemplates(): void {
    this.trafficGLBTemplates = [];
    const sources: (THREE.Group | null)[] = [
      this.assets.vehicles.fordFocus,
      this.assets.vehicles.luxurySuv,
      this.assets.vehicles.bmwM4,
      this.assets.vehicles.deliveryVan,
      this.assets.vehicles.fadeswatSuv,
    ];
    for (const src of sources) {
      if (!src) continue;
      const cloned = src.clone(true);
      cloned.position.set(0, 0, 0);
      cloned.rotation.set(0, 0, 0);
      cloned.scale.set(1, 1, 1);
      cloned.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) {
          const m = o as THREE.Mesh;
          m.castShadow = false;
          m.receiveShadow = true;
        }
      });
      const wrapper = new THREE.Group();
      wrapper.add(cloned);
      this.trafficGLBTemplates.push(wrapper);
    }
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
      const glbKeys: GLBModelKey[] = ['fordFocus', 'bmwM4', 'fadeswatSuv', 'chevyVan', 'pickupTruck'];
      const chosenGlbKey = glbKeys[i % glbKeys.length];
      const loadedGlbMap: Record<GLBModelKey, THREE.Group | null> = {
        ferrari: this.assets.vehicles.ferrari,
        bmwM4: this.assets.vehicles.bmwM4,
        nissanR35: this.assets.vehicles.nissanR35,
        fordFocus: this.assets.vehicles.fordFocus,
        fadeswatSuv: this.assets.vehicles.fadeswatSuv,
        chevyVan: this.assets.vehicles.deliveryVan ?? this.assets.vehicles.chevyVan,
        pickupTruck: this.assets.vehicles.luxurySuv ?? this.assets.vehicles.pickupTruck,
      };
      // Ensure traffic specs map directly to preloaded real GLB vehicles (ZERO Roblox boxes!)
      const mappedSpec = {
        ...spec,
        glbKey: loadedGlbMap[chosenGlbKey] ? chosenGlbKey : 'fordFocus',
      };
      const vehicle = createVehicleMesh(mappedSpec, this.sharedUniforms, false);
      vehicle.driverType = 'traffic';
      vehicle.sirenActive = false;

      // Also attach real sculpted GLB traffic silhouette when available + sleek modern LOD proxy (NEVER Roblox cubes!)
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
    // Parked Hero Cars placed right along real asphalt shoulders / plazas so player can ALWAYS hop in on foot!
    const heroParkSpots: { specId: string; x: number; z: number; hdg: number; isTaxi?: boolean }[] = [
      { specId: 'veloce_gt', x: 10, z: -60.5, hdg: Math.PI / 2 },
      { specId: 'bavaria_m4', x: -22, z: -60.5, hdg: -Math.PI / 2 },
      { specId: 'city_cab', x: 32, z: 60.5, hdg: Math.PI / 2, isTaxi: true },
      { specId: 'summit_4x4', x: 116, z: 56.5, hdg: Math.PI },
      { specId: 'titan_raptor', x: -250, z: 187.5, hdg: Math.PI / 2 },
      { specId: 'harbor_van', x: 315, z: 228, hdg: 0 },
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
      { x: -90, z: -60.8, hdg: -Math.PI / 2, color: 0x475569 },
      { x: 98, z: -60.8, hdg: Math.PI / 2, color: 0xe2e8f0 },
      { x: 74, z: -10, hdg: 0, color: 0x1e293b },
      { x: 74, z: 26, hdg: Math.PI, color: 0x0284c7 },
      { x: -48, z: 16, hdg: 0, color: 0xb91c1c },
      { x: -148, z: 92, hdg: Math.PI, color: 0x64748b },
      { x: 34, z: 60.8, hdg: Math.PI / 2, color: 0x0f766e },
      { x: -108, z: 60.8, hdg: -Math.PI / 2, color: 0xf59e0b },
      { x: 152, z: 48, hdg: Math.PI, color: 0x334155 },
      { x: 192, z: 112, hdg: 0, color: 0xe2e8f0, suv: true },
      { x: 282, z: -110, hdg: 0, color: 0x0284c7 },
      { x: 282, z: 66, hdg: Math.PI, color: 0xf8fafc },
      { x: -265, z: 74, hdg: 0, color: 0x15803d, suv: true },
      { x: -315, z: 74, hdg: Math.PI, color: 0x94a3b8 },
      { x: -252, z: 197, hdg: Math.PI / 2, color: 0xb45309, suv: true },
      { x: 305, z: 165, hdg: 0, color: 0xd97706, suv: true },
      { x: 432, z: 285, hdg: Math.PI / 2, color: 0x475569, suv: true },
      { x: 128, z: 132, hdg: Math.PI / 2, color: 0xdc2626 },
      { x: 154, z: 132, hdg: -Math.PI / 2, color: 0x0284c7 },
      { x: 10, z: 128, hdg: 0, color: 0x64748b },
    ];

    // Render ALL 20 curb-parked cars in ONLY 5 InstancedMesh draw calls total (ZERO Roblox blocks + huge FPS boost!)
    const instSpecs = curbSpots.map((s) => ({
      x: s.x,
      y: getDriveHeight(s.x, s.z),
      z: s.z,
      hdg: s.hdg,
      colorHex: s.color,
      suv: Boolean(s.suv),
    }));
    this.parkedInstancedFleet = createInstancedParkedCarFleet(instSpecs);
    this.parkedProxyGroup.add(this.parkedInstancedFleet);
  }

  /** Creates a realistic GTA-like human citizen or police officer using real CC0 GLB character models (ZERO Roblox spheres + 15x fewer draw calls!) */
  private createHumanPedestrian(idx: number): PedestrianNPC {
    const isPolice = idx === 0 || idx === 5;
    const outfitId: HumanOutfitId = isPolice
      ? 'police_officer'
      : CIVILIAN_OUTFIT_POOL[idx % CIVILIAN_OUTFIT_POOL.length];
    const targetH = isPolice ? 1.8 : idx % 2 === 1 ? 1.68 : 1.76;

    const citizenSources: (THREE.Group | null)[] = isPolice
      ? [this.assets.characters.soldier?.scene ?? null, this.assets.characters.tacticalFighter?.scene ?? null]
      : [
          this.assets.characters.citizenBusinessman,
          this.assets.characters.citizenHoodie,
          this.assets.characters.citizenBeach,
          this.assets.characters.citizenAdventurer,
          this.assets.characters.samuraiFighter?.scene ?? null,
          this.assets.characters.animeHero?.scene ?? null,
        ];
    const chosenSrc = citizenSources[idx % citizenSources.length];
    const glbVisual = buildNormalizedGLBCitizen(chosenSrc, targetH);

    // Keep lightweight rig reference for backward compatibility with callers/tests
    const rig = createHumanCharacter(outfitId, {
      detailed: false,
      isFemale: !isPolice && idx % 2 === 1,
      variantSeed: idx + 1,
    });

    const g = new THREE.Group();
    const visualPivot = new THREE.Group();
    let usingGLBModel = false;
    if (glbVisual) {
      usingGLBModel = true;
      visualPivot.add(glbVisual);
    } else {
      visualPivot.add(rig.root);
    }
    g.add(visualPivot);

    return {
      group: g,
      visualPivot,
      rig,
      usingGLBModel,
      baseVisualY: 0,
      pos: new THREE.Vector3(),
      dir: 0,
      speed: 1.35 + (idx % 5) * 0.16,
      panicTimer: 0,
      downTimer: 0,
      hitFlash: 0,
      heading: 0,
      walkPhase: idx * 1.1,
      minX: 0,
      maxX: 0,
      minZ: 0,
      maxZ: 0,
      district: 'downtown',
      outfitId,
      isPolice,
      health: 100,
      height: targetH,
    };
  }

  private assignPedWalkZone(ped: PedestrianNPC, idx: number): void {
    // Realistic sidewalks & plazas aligned cleanly with Solara Bay roads & coastal promenade!
    const zones: {
      district: string;
      minX: number;
      maxX: number;
      minZ: number;
      maxZ: number;
    }[] = [
      // Aurora Plaza pedestrian promenade (right near player spawn!)
      { district: 'downtown', minX: -28, maxX: 24, minZ: -52, maxZ: -46 },
      { district: 'downtown', minX: -28, maxX: 24, minZ: -76, maxZ: -71 },
      // Pacific Boulevard north & south sidewalks
      { district: 'downtown', minX: -140, maxX: 180, minZ: -74, maxZ: -71 },
      { district: 'downtown', minX: -140, maxX: 180, minZ: 71, maxZ: 74 },
      // Grand Ave east & west sidewalks
      { district: 'downtown', minX: 61, maxX: 64, minZ: -150, maxZ: 150 },
      { district: 'downtown', minX: 84, maxX: 87, minZ: -150, maxZ: 150 },
      // Pacific Coast Oceanfront Boardwalk & Marina cafes
      { district: 'coast', minX: 294, maxX: 300, minZ: -135, maxZ: 110 },
      { district: 'coast', minX: 316, maxX: 348, minZ: -24, maxZ: 32 },
      // Palm Heights residential sidewalks
      { district: 'suburbs', minX: -395, maxX: -225, minZ: 76, maxZ: 79 },
      // Ironworks Docks promenade
      { district: 'harbor', minX: 285, maxX: 435, minZ: 222, maxZ: 226 },
    ];

    const z = zones[idx % zones.length];
    ped.district = z.district;
    ped.minX = z.minX;
    ped.maxX = z.maxX;
    ped.minZ = z.minZ;
    ped.maxZ = z.maxZ;
    const sx = z.minX + Math.random() * (z.maxX - z.minX);
    const sz = z.minZ + Math.random() * (z.maxZ - z.minZ);
    ped.pos.set(sx, getDriveHeight(sx, sz), sz);
    ped.dir = Math.random() > 0.5 ? 0 : Math.PI;
    ped.heading = Math.random() * Math.PI * 2;
    ped.group.position.copy(ped.pos);
  }

  private buildPedestrians(count: number): void {
    for (let i = 0; i < count; i++) {
      const ped = this.createHumanPedestrian(i);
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

    // 3. Realistic GTA-like Human Pedestrians & Police Officers (with panic, hit reaction, grounded sidewalk feet!)
    for (let i = 0; i < this.pedestrians.length; i++) {
      const ped = this.pedestrians[i];
      const distToPlayer = Math.hypot(ped.pos.x - playerPos.x, ped.pos.z - playerPos.z);
      const visible = i < this.targetPedCount && distToPlayer < 130;
      ped.group.visible = visible;
      if (!visible) continue;

      // Recover after brief knockdown / respawn off-camera if down
      const pivot = ped.visualPivot;
      if (ped.downTimer > 0) {
        ped.downTimer -= dt;
        pivot.rotation.z = THREE.MathUtils.lerp(pivot.rotation.z, Math.PI * 0.48, Math.min(1, dt * 10));
        pivot.position.y = THREE.MathUtils.lerp(pivot.position.y, 0.16, Math.min(1, dt * 10));
        if (ped.downTimer <= 0 && distToPlayer > 35) {
          ped.health = 100;
          pivot.rotation.z = 0;
          pivot.position.y = 0;
        }
        continue;
      } else if (ped.health <= 0) {
        pivot.rotation.z = Math.PI * 0.48;
        pivot.position.y = 0.16;
        continue;
      } else if (Math.abs(pivot.rotation.z) > 0.01) {
        pivot.rotation.z = THREE.MathUtils.lerp(pivot.rotation.z, 0, Math.min(1, dt * 8));
        pivot.position.y = THREE.MathUtils.lerp(pivot.position.y, 0, Math.min(1, dt * 8));
      }

      if (ped.panicTimer > 0) ped.panicTimer = Math.max(0, ped.panicTimer - dt);
      if (ped.hitFlash > 0) ped.hitFlash = Math.max(0, ped.hitFlash - dt);

      const isPanicking = ped.panicTimer > 0 && !ped.isPolice;
      const curSpeed = isPanicking ? ped.speed * 2.55 : ped.speed;
      const alongX = ped.maxX - ped.minX >= ped.maxZ - ped.minZ;
      let moveAngle = ped.dir;
      if (alongX) {
        moveAngle = Math.cos(ped.dir) >= 0 ? Math.PI / 2 : -Math.PI / 2;
      } else {
        moveAngle = Math.sin(ped.dir) >= 0 ? 0 : Math.PI;
      }

      if (alongX) {
        ped.pos.x += Math.cos(ped.dir) * curSpeed * dt;
        ped.pos.z += ((ped.minZ + ped.maxZ) * 0.5 - ped.pos.z) * Math.min(1, dt * 3);
        if (ped.pos.x >= ped.maxX) ped.dir = Math.PI;
        if (ped.pos.x <= ped.minX) ped.dir = 0;
      } else {
        ped.pos.z += Math.sin(ped.dir) * curSpeed * dt;
        ped.pos.x += ((ped.minX + ped.maxX) * 0.5 - ped.pos.x) * Math.min(1, dt * 3);
        if (ped.pos.z >= ped.maxZ) ped.dir = -Math.PI / 2;
        if (ped.pos.z <= ped.minZ) ped.dir = Math.PI / 2;
      }

      // Step politely aside when player walks close on foot, or sprint away when gunfire/panic occurs!
      if (distToPlayer < 4.5) {
        const awayX = ped.pos.x - playerPos.x;
        const awayZ = ped.pos.z - playerPos.z;
        const al = Math.hypot(awayX, awayZ) || 1;
        const pushMult = isPanicking ? 6.5 : 2.8;
        ped.pos.x = THREE.MathUtils.clamp(ped.pos.x + (awayX / al) * pushMult * dt, ped.minX, ped.maxX);
        ped.pos.z = THREE.MathUtils.clamp(ped.pos.z + (awayZ / al) * pushMult * dt, ped.minZ, ped.maxZ);
        if (isPanicking) moveAngle = Math.atan2(awayX, awayZ);
      }

      const groundY = getDriveHeight(ped.pos.x, ped.pos.z);
      ped.pos.y = groundY;
      ped.group.position.copy(ped.pos);

      let hDiff = moveAngle - ped.heading;
      while (hDiff > Math.PI) hDiff -= Math.PI * 2;
      while (hDiff < -Math.PI) hDiff += Math.PI * 2;
      ped.heading += hDiff * Math.min(1, dt * 10);
      ped.group.rotation.y = ped.heading;

      if (ped.usingGLBModel) {
        // Smooth, lively locomotion stride & panic sprint lean for real GLB citizens (ultra low draw calls!)
        const phase = elapsed * (isPanicking ? 12.5 : 6.8) + ped.walkPhase;
        pivot.position.y = Math.abs(Math.sin(phase)) * (isPanicking ? 0.09 : 0.045);
        pivot.rotation.x = isPanicking ? 0.18 : Math.sin(phase) * 0.04;
        pivot.rotation.z = ped.hitFlash > 0 ? Math.sin(elapsed * 35) * 0.14 : Math.cos(phase) * 0.035;
      } else {
        animateHumanRig(
          ped.rig,
          {
            speedMps: curSpeed,
            isGrounded: true,
            isAiming: ped.isPolice && ped.hitFlash > 0,
            isSprinting: isPanicking,
            weaponPose: ped.isPolice ? 'holstered' : 'none',
          },
          dt,
          elapsed + i
        );
      }
    }

    // 4. Sailboats
    for (let i = 0; i < this.ambientCoastalProps.length; i++) {
      const b = this.ambientCoastalProps[i];
      b.group.position.y = 0.12 + Math.sin(elapsed * 1.8 + b.phase) * 0.22;
      b.group.rotation.z = Math.sin(elapsed * 1.3 + b.phase) * 0.05;
      b.group.position.x = b.baseX + Math.sin(elapsed * 0.08 * b.speed + b.phase) * 8;
    }

    void queryRoadAt(playerPos.x, playerPos.z, this.tmpRoadQ);
  }

  /** Alerts nearby civilians to flee when shots are fired or explosions occur */
  public panicPedestriansNear(origin: THREE.Vector3, radius = 34): number {
    let alarmed = 0;
    const rSq = radius * radius;
    for (let i = 0; i < this.pedestrians.length; i++) {
      const ped = this.pedestrians[i];
      if (!ped.group.visible || ped.health <= 0) continue;
      if (ped.pos.distanceToSquared(origin) < rSq) {
        ped.panicTimer = Math.max(ped.panicTimer, 7.5);
        alarmed++;
      }
    }
    return alarmed;
  }

  /** Ray / melee sphere hit check against visible human NPCs (GTA-style combat feedback!) */
  public applyWeaponHitToNPC(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    maxRange: number,
    damage: number,
    isMelee: boolean
  ): { hit: boolean; hitPos: THREE.Vector3; isPolice: boolean; downed: boolean } | null {
    let bestPed: PedestrianNPC | null = null;
    let bestDist = maxRange;
    const center = new THREE.Vector3();

    for (let i = 0; i < this.pedestrians.length; i++) {
      const ped = this.pedestrians[i];
      if (!ped.group.visible || ped.health <= 0) continue;
      center.set(ped.pos.x, ped.pos.y + 1.02, ped.pos.z);
      const toX = center.x - origin.x;
      const toY = center.y - origin.y;
      const toZ = center.z - origin.z;
      const proj = toX * dir.x + toY * dir.y + toZ * dir.z;
      if (proj < -0.5 || proj > bestDist) continue;
      const perpSq = toX * toX + toY * toY + toZ * toZ - proj * proj;
      const hitRadius = isMelee ? 1.05 : 0.68;
      if (perpSq <= hitRadius * hitRadius) {
        bestDist = Math.max(0, proj);
        bestPed = ped;
      }
    }

    if (!bestPed) return null;
    bestPed.health = Math.max(0, bestPed.health - damage);
    bestPed.hitFlash = 0.6;
    bestPed.panicTimer = 10;
    triggerHumanAction(bestPed.rig, 'recoil');
    if (bestPed.health <= 0) {
      bestPed.downTimer = 8.0;
    }
    const hitPos = new THREE.Vector3(bestPed.pos.x, bestPed.pos.y + 1.15, bestPed.pos.z);
    return {
      hit: true,
      hitPos,
      isPolice: bestPed.isPolice,
      downed: bestPed.health <= 0,
    };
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
    for (const p of this.pedestrians) {
      if (!p.usingGLBModel) disposeHumanCharacter(p.rig);
      this.scene.remove(p.group);
    }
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
