import * as THREE from 'three';
import { samplePolyline } from './aiSystems';
import { SharedShaderUniforms } from './shaders';
import { createVehicleMesh, VEHICLE_MAP, VehicleInstance } from './vehicles';
import { getDriveHeight } from './worldData';

export type MissionType = 'street_race' | 'time_trial' | 'drift_challenge' | 'delivery' | 'landmark_tour';

export interface MissionCheckpoint {
  x: number;
  z: number;
  radius: number;
  label?: string;
}

export interface MissionDef {
  id: string;
  title: string;
  subtitle: string;
  type: MissionType;
  district: string;
  rewardCredits: number;
  rewardXp: number;
  unlockLevel: number;
  parTimeSec: number;
  maxTimeSec: number;
  targetDriftScore?: number;
  requiresUtilityVehicle?: boolean;
  hasRivals?: boolean;
  rivalCount?: number;
  startX: number;
  startZ: number;
  checkpoints: MissionCheckpoint[];
  blurb: string;
}

export interface MissionProgress {
  activeMission: MissionDef | null;
  completed: boolean;
  failed: boolean;
  finishTime: number;
  timeRemaining: number;
  elapsedTime: number;
  checkpointIndex: number;
  totalCheckpoints: number;
  distanceToNext: number;
  nextCheckpointPos: THREE.Vector3;
  playerRank: number;
  totalRacers: number;
  driftScore: number;
  driftTarget: number;
  deliveryConditionBonus: number;
  rivals: { name: string; pos: THREE.Vector3; finished: boolean; finishTime: number }[];
}

export interface MissionCompletionSummary {
  missionId: string;
  title: string;
  type: MissionType;
  success: boolean;
  creditsEarned: number;
  xpEarned: number;
  finishTime: number;
  rank: number;
  totalRacers: number;
  driftScore: number;
  conditionBonus: number;
  message: string;
}

/**
 * All checkpoints below lie squarely on SOLARA BAY's driveable road network!
 * Heights are always resolved dynamically via getDriveHeight(x, z) so checkpoints never sink or float.
 */
export const MISSION_CATALOG: MissionDef[] = [
  {
    id: 'aurora_grand_prix',
    title: 'Aurora Grand Prix',
    subtitle: 'Downtown Street Race',
    type: 'street_race',
    district: 'Aurora Bay Downtown',
    rewardCredits: 1400,
    rewardXp: 260,
    unlockLevel: 1,
    parTimeSec: 62,
    maxTimeSec: 115,
    hasRivals: true,
    rivalCount: 2,
    startX: -132,
    startZ: -60,
    blurb: 'High-speed boulevard circuit through downtown Solara Bay. Beat two rival street racers.',
    checkpoints: [
      { x: -40, z: -60, radius: 14, label: 'Aurora Avenue' },
      { x: 80, z: -60, radius: 14, label: 'Central Junction' },
      { x: 200, z: -60, radius: 14, label: 'Financial Mile' },
      { x: 200, z: 60, radius: 14, label: 'Horizon Blvd' },
      { x: 80, z: 60, radius: 14, label: 'Plaza South' },
      { x: -40, z: 60, radius: 14, label: 'West Quarter' },
      { x: -160, z: 60, radius: 14, label: 'Palm Corner' },
      { x: -160, z: -60, radius: 15, label: 'Finish Straight' },
    ],
  },
  {
    id: 'coastal_bridge_sprint',
    title: 'Bayview Bridge Sprint',
    subtitle: 'Waterfront Time Trial',
    type: 'time_trial',
    district: 'Pacific Waterfront',
    rewardCredits: 1200,
    rewardXp: 220,
    unlockLevel: 1,
    parTimeSec: 52,
    maxTimeSec: 105,
    startX: 200,
    startZ: -60,
    blurb: 'Blast down Waterfront Boulevard, soar across Bayview Arch Bridge to Solaris Pier, and loop back via Harbor Quay.',
    checkpoints: [
      { x: 290, z: -60, radius: 16, label: 'Coastal Gateway' },
      { x: 290, z: -180, radius: 16, label: 'North Marina Bend' },
      { x: 355, z: -166, radius: 18, label: 'Bridge Approach' },
      { x: 405, z: -155, radius: 18, label: 'Bayview Arch Summit' },
      { x: 505, z: -110, radius: 18, label: 'East Coast Road' },
      { x: 530, z: -45, radius: 18, label: 'Peninsula Drive' },
      { x: 520, z: 20, radius: 18, label: 'Solaris Pier Plaza' },
      { x: 505, z: 110, radius: 18, label: 'Marina South' },
      { x: 480, z: 180, radius: 18, label: 'East Quay' },
      { x: 385, z: 190, radius: 18, label: 'Waterfront Finish' },
    ],
  },
  {
    id: 'sierra_hillclimb',
    title: 'Sierra Crest Hillclimb',
    subtitle: 'Mountain Time Trial',
    type: 'time_trial',
    district: 'Sierra Crest Pass',
    rewardCredits: 1650,
    rewardXp: 310,
    unlockLevel: 1,
    parTimeSec: 74,
    maxTimeSec: 140,
    startX: -160,
    startZ: -180,
    blurb: 'Climb the sweeping western curves of Sierra Crest Pass through the Rock Tunnel to the 44.5m Summit Overlook.',
    checkpoints: [
      { x: -205, z: -180, radius: 18, label: 'Foothill Ascent' },
      { x: -250, z: -170, radius: 18, label: 'Sierra West Gate' },
      { x: -325, z: -210, radius: 18, label: 'Pine Forest Bend' },
      { x: -390, z: -220, radius: 18, label: 'Lower Ridge' },
      { x: -465, z: -265, radius: 18, label: 'Canyon Curve' },
      { x: -470, z: -340, radius: 18, label: 'Switchback Crest' },
      { x: -435, z: -415, radius: 18, label: 'Alpine Approach' },
      { x: -360, z: -440, radius: 18, label: 'Sierra Rock Tunnel' },
      { x: -275, z: -475, radius: 18, label: 'Skyline Ascent' },
      { x: -190, z: -480, radius: 20, label: 'Summit Overlook' },
    ],
  },
  {
    id: 'downtown_drift_run',
    title: 'Aurora Sideways Circuit',
    subtitle: 'Drift Challenge',
    type: 'drift_challenge',
    district: 'Aurora Bay Downtown',
    rewardCredits: 1350,
    rewardXp: 250,
    unlockLevel: 1,
    parTimeSec: 55,
    maxTimeSec: 85,
    targetDriftScore: 2600,
    startX: -110,
    startZ: -60,
    blurb: 'Link controlled powerslides and drifts through Aurora Downtown corners to hit the target score.',
    checkpoints: [
      { x: -40, z: -60, radius: 22, label: 'Drift Zone 1: West Bend' },
      { x: 80, z: -60, radius: 22, label: 'Drift Zone 2: Central Ave' },
      { x: 80, z: 60, radius: 22, label: 'Drift Zone 3: Plaza Sweep' },
      { x: -40, z: 60, radius: 22, label: 'Drift Zone 4: Finish Curve' },
    ],
  },
  {
    id: 'harbor_express_delivery',
    title: 'Ironworks Dock Express',
    subtitle: 'Priority Cargo Delivery',
    type: 'delivery',
    district: 'Ironworks Docks -> Downtown',
    rewardCredits: 1500,
    rewardXp: 270,
    unlockLevel: 1,
    parTimeSec: 58,
    maxTimeSec: 105,
    startX: 340,
    startZ: 240,
    blurb: 'Deliver urgent cargo from Ironworks Docks across Solara Bay to Horizon Prestige Motors. Higher vehicle condition earns bonus credits!',
    checkpoints: [
      { x: 270, z: 265, radius: 18, label: 'Dockyard Gate' },
      { x: 200, z: 290, radius: 18, label: 'Harbor West Gate' },
      { x: 200, z: 180, radius: 18, label: 'Solara South Blvd' },
      { x: 200, z: 120, radius: 18, label: 'Horizon Motors Drop-Off' },
    ],
  },
  {
    id: 'palm_heights_courier',
    title: 'Palm Heights Logistics',
    subtitle: 'Suburban & Waterfront Courier',
    type: 'delivery',
    district: 'Palm Heights -> Marina',
    rewardCredits: 1700,
    rewardXp: 300,
    unlockLevel: 2,
    parTimeSec: 78,
    maxTimeSec: 140,
    startX: -330,
    startZ: 190,
    blurb: 'Cross Solara Bay from Palm Heights Roundabout through Downtown and Marina Quay to Solaris Waterfront Pier.',
    checkpoints: [
      { x: -160, z: 180, radius: 18, label: 'Suburb Gateway' },
      { x: 80, z: 180, radius: 18, label: 'South Boulevard' },
      { x: 290, z: 180, radius: 18, label: 'Coastal South' },
      { x: 385, z: 190, radius: 18, label: 'Marina Quay' },
      { x: 480, z: 180, radius: 18, label: 'East Quay' },
      { x: 505, z: 110, radius: 18, label: 'Peninsula Highway' },
      { x: 520, z: 20, radius: 20, label: 'Solaris Pier Terminal' },
    ],
  },
  {
    id: 'solara_bay_tour',
    title: 'Solara Bay Explorer',
    subtitle: 'Landmark Discovery Run',
    type: 'landmark_tour',
    district: 'All Districts',
    rewardCredits: 1900,
    rewardXp: 350,
    unlockLevel: 1,
    parTimeSec: 130,
    maxTimeSec: 210,
    startX: 20,
    startZ: -60,
    blurb: 'Tour all four iconic districts of Solara Bay — Downtown, Pacific Marina & Bayview Bridge, Ironworks Docks, Palm Heights, and Sierra Crest.',
    checkpoints: [
      { x: 290, z: 0, radius: 20, label: 'Waterfront Boulevard' },
      { x: 405, z: -155, radius: 22, label: 'Bayview Arch Bridge' },
      { x: 480, z: 180, radius: 20, label: 'East Quay Junction' },
      { x: 340, z: 240, radius: 22, label: 'Ironworks Container Docks' },
      { x: 20, z: 180, radius: 20, label: 'Downtown Solara Blvd' },
      { x: -330, z: 190, radius: 22, label: 'Palm Heights Roundabout' },
      { x: -160, z: -60, radius: 18, label: 'Aurora Central' },
      { x: 120, z: -320, radius: 22, label: 'Sierra Crest Vista' },
    ],
  },
  {
    id: 'lighthouse_cliff_sprint',
    title: 'Headland Lighthouse Run',
    subtitle: 'Coastal Cliffs Street Race',
    type: 'street_race',
    district: 'North Headland & Marina',
    rewardCredits: 1750,
    rewardXp: 320,
    unlockLevel: 1,
    parTimeSec: 72,
    maxTimeSec: 130,
    hasRivals: true,
    rivalCount: 2,
    startX: 290,
    startZ: -180,
    blurb: 'Race along the newly opened North Headland Cliff Drive past Solara Lighthouse and descend via Sierra Foothills.',
    checkpoints: [
      { x: 352, z: -235, radius: 18, label: 'Coastal Cliff Rise' },
      { x: 392, z: -315, radius: 20, label: 'Solara Lighthouse Point' },
      { x: 345, z: -298, radius: 18, label: 'Headland Sweep' },
      { x: 290, z: -270, radius: 18, label: 'North Coastal Ridge' },
      { x: 210, z: -310, radius: 18, label: 'Foothill Descent' },
      { x: 120, z: -320, radius: 18, label: 'Canyon Foothill Sweep' },
      { x: 290, z: -180, radius: 20, label: 'Bayview Finish' },
    ],
  },
  {
    id: 'vineyard_falls_rally',
    title: 'Vineyard & Sierra Falls Rally',
    subtitle: 'Scenic Ridge Time Trial',
    type: 'time_trial',
    district: 'Vineyard Ridge -> Sierra Falls',
    rewardCredits: 1800,
    rewardXp: 330,
    unlockLevel: 1,
    parTimeSec: 78,
    maxTimeSec: 140,
    startX: -460,
    startZ: 120,
    blurb: 'Sweep past the rotating Mediterranean Windmill on Vineyard Ridge and climb straight up to Sierra Falls Cascade.',
    checkpoints: [
      { x: -495, z: 38, radius: 16, label: 'Vineyard South Curve' },
      { x: -475, z: -45, radius: 18, label: 'Windmill Ridge' },
      { x: -418, z: -72, radius: 16, label: 'Terrace Avenue' },
      { x: -355, z: -85, radius: 16, label: 'Vineyard East Gate' },
      { x: -305, z: -128, radius: 16, label: 'Pine Pass Approach' },
      { x: -250, z: -170, radius: 18, label: 'Sierra West Gate' },
      { x: -325, z: -210, radius: 18, label: 'Pine Forest Bend' },
      { x: -390, z: -220, radius: 18, label: 'Lower Switchback' },
      { x: -465, z: -265, radius: 18, label: 'Sierra Falls Overlook' },
      { x: -470, z: -340, radius: 20, label: 'Cascade Finish' },
    ],
  },
  {
    id: 'night_coastal_gp',
    title: 'Solara Bay Championship',
    subtitle: 'Pro Street Race',
    type: 'street_race',
    district: 'Downtown & Coast',
    rewardCredits: 2600,
    rewardXp: 460,
    unlockLevel: 2,
    parTimeSec: 78,
    maxTimeSec: 140,
    hasRivals: true,
    rivalCount: 3,
    startX: 80,
    startZ: -60,
    blurb: 'Premier Solara Bay championship circuit linking Downtown boulevards and the Pacific Waterfront.',
    checkpoints: [
      { x: 200, z: -60, radius: 15, label: 'East Ave' },
      { x: 290, z: -60, radius: 15, label: 'Coastal Blvd' },
      { x: 290, z: 60, radius: 15, label: 'Waterfront South' },
      { x: 200, z: 60, radius: 15, label: 'Horizon Corner' },
      { x: 200, z: 180, radius: 15, label: 'Solara East' },
      { x: 80, z: 180, radius: 15, label: 'Solara Central' },
      { x: -40, z: 180, radius: 15, label: 'Solara West' },
      { x: -40, z: 60, radius: 15, label: 'Plaza West' },
      { x: 80, z: 60, radius: 16, label: 'Grand Finish' },
    ],
  },
];

export class MissionManager {
  public progress: MissionProgress;
  public lastSummary: MissionCompletionSummary | null = null;
  public bestDriftScore = 0;

  private scene: THREE.Scene;
  private sharedUniforms: SharedShaderUniforms;
  private activeMissionDef: MissionDef | null = null;
  private beaconGroup = new THREE.Group();
  private ringMesh: THREE.Mesh;
  private pillarMesh: THREE.Mesh;
  private rivalVehicles: VehicleInstance[] = [];
  private rivalProgressT: number[] = [];
  private rivalSpeeds: number[] = [];
  private rivalNames = ['K. Moretti', 'S. Nakamura', 'R. Vance'];
  private markerArrow: THREE.Mesh;
  private pulseTime = 0;
  private ownedGeos: THREE.BufferGeometry[] = [];
  private ownedMats: THREE.Material[] = [];

  constructor(scene: THREE.Scene, sharedUniforms: SharedShaderUniforms) {
    this.scene = scene;
    this.sharedUniforms = sharedUniforms;

    const ringGeo = new THREE.TorusGeometry(5.6, 0.36, 10, 28);
    ringGeo.rotateX(Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x00e5ff,
      transparent: true,
      opacity: 0.92,
    });
    this.ownedGeos.push(ringGeo);
    this.ownedMats.push(ringMat);
    this.ringMesh = new THREE.Mesh(ringGeo, ringMat);

    const pillarGeo = new THREE.CylinderGeometry(4.9, 4.9, 16, 22, 1, true);
    const pillarMat = new THREE.MeshBasicMaterial({
      color: 0x00d4ff,
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.ownedGeos.push(pillarGeo);
    this.ownedMats.push(pillarMat);
    this.pillarMesh = new THREE.Mesh(pillarGeo, pillarMat);
    this.pillarMesh.position.y = 7.8;

    const arrowGeo = new THREE.ConeGeometry(1.35, 2.6, 4);
    arrowGeo.rotateX(Math.PI);
    const arrowMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });
    this.ownedGeos.push(arrowGeo);
    this.ownedMats.push(arrowMat);
    this.markerArrow = new THREE.Mesh(arrowGeo, arrowMat);
    this.markerArrow.position.y = 9.5;

    this.beaconGroup.add(this.ringMesh, this.pillarMesh, this.markerArrow);
    this.beaconGroup.visible = false;
    this.scene.add(this.beaconGroup);

    this.progress = this.createEmptyProgress();
  }

  private createEmptyProgress(): MissionProgress {
    return {
      activeMission: null,
      completed: false,
      failed: false,
      finishTime: 0,
      timeRemaining: 0,
      elapsedTime: 0,
      checkpointIndex: 0,
      totalCheckpoints: 0,
      distanceToNext: 0,
      nextCheckpointPos: new THREE.Vector3(),
      playerRank: 1,
      totalRacers: 1,
      driftScore: 0,
      driftTarget: 0,
      deliveryConditionBonus: 0,
      rivals: [],
    };
  }

  public getMissionById(id: string): MissionDef | null {
    return MISSION_CATALOG.find((m) => m.id === id) ?? null;
  }

  public startMission(missionId: string): MissionDef | null {
    const def = this.getMissionById(missionId);
    if (!def) return null;

    this.cleanupRivals();
    this.activeMissionDef = def;
    this.lastSummary = null;

    this.progress = {
      activeMission: def,
      completed: false,
      failed: false,
      finishTime: 0,
      timeRemaining: def.maxTimeSec,
      elapsedTime: 0,
      checkpointIndex: 0,
      totalCheckpoints: def.checkpoints.length,
      distanceToNext: 0,
      nextCheckpointPos: new THREE.Vector3(),
      playerRank: 1,
      totalRacers: def.hasRivals ? 1 + (def.rivalCount ?? 2) : 1,
      driftScore: 0,
      driftTarget: def.targetDriftScore ?? 0,
      deliveryConditionBonus: 0,
      rivals: [],
    };

    if (def.hasRivals) {
      const count = def.rivalCount ?? 2;
      const rivalSpecs = ['bavaria_m4', 'kurogane_r35', 'veloce_gt'];
      const rivalColors = [0xf97316, 0xa855f7, 0x10b981];
      const pts = this.buildRouteVectors(def);
      for (let i = 0; i < count; i++) {
        const baseSpec = VEHICLE_MAP[rivalSpecs[i % rivalSpecs.length]];
        const rSpec = { ...baseSpec, id: `rival_${i}`, color: rivalColors[i % rivalColors.length] };
        const rv = createVehicleMesh(rSpec, this.sharedUniforms, false);
        rv.driverType = 'rival';
        rv.sirenActive = false;
        const startPos = pts[0];
        const y = getDriveHeight(startPos.x, startPos.z);
        rv.pos.set(startPos.x - 4 + i * 2.2, y, startPos.z - 4.5 - i * 3.5);
        rv.group.position.copy(rv.pos);
        this.scene.add(rv.group);
        this.rivalVehicles.push(rv);
        this.rivalProgressT.push(0);
        this.rivalSpeeds.push(0);
        this.progress.rivals.push({
          name: this.rivalNames[i % this.rivalNames.length],
          pos: rv.pos.clone(),
          finished: false,
          finishTime: 0,
        });
      }
    }

    this.updateBeaconPosition();
    this.beaconGroup.visible = true;
    return def;
  }

  private buildRouteVectors(def: MissionDef): THREE.Vector3[] {
    const pts: THREE.Vector3[] = [new THREE.Vector3(def.startX, 0, def.startZ)];
    for (const cp of def.checkpoints) {
      pts.push(new THREE.Vector3(cp.x, 0, cp.z));
    }
    return pts;
  }

  private cleanupRivals(): void {
    for (const rv of this.rivalVehicles) {
      this.scene.remove(rv.group);
      rv.dispose();
    }
    this.rivalVehicles = [];
    this.rivalProgressT = [];
    this.rivalSpeeds = [];
  }

  public abortMission(): void {
    this.cleanupRivals();
    this.activeMissionDef = null;
    this.beaconGroup.visible = false;
    this.progress = this.createEmptyProgress();
  }

  private updateBeaconPosition(): void {
    const def = this.activeMissionDef;
    if (!def || this.progress.checkpointIndex >= def.checkpoints.length) {
      this.beaconGroup.visible = false;
      return;
    }
    const cp = def.checkpoints[this.progress.checkpointIndex];
    const roadY = getDriveHeight(cp.x, cp.z);
    this.beaconGroup.position.set(cp.x, roadY + 0.35, cp.z);
    this.progress.nextCheckpointPos.set(cp.x, roadY, cp.z);

    const isFinal = this.progress.checkpointIndex === def.checkpoints.length - 1;
    const color = def.type === 'delivery' ? 0x22c55e : def.type === 'drift_challenge' ? 0xf97316 : isFinal ? 0xfacc15 : 0x00e5ff;
    (this.ringMesh.material as THREE.MeshBasicMaterial).color.setHex(color);
    (this.pillarMesh.material as THREE.MeshBasicMaterial).color.setHex(color);
  }

  private updateRivals(dt: number, playerProgressFrac: number): void {
    const def = this.activeMissionDef;
    if (!def || this.rivalVehicles.length === 0) return;
    const routePts = this.buildRouteVectors(def);
    let totalLen = 0;
    const segLens: number[] = [];
    for (let i = 0; i < routePts.length - 1; i++) {
      const l = routePts[i].distanceTo(routePts[i + 1]);
      segLens.push(l);
      totalLen += l;
    }
    if (totalLen <= 1) return;

    for (let i = 0; i < this.rivalVehicles.length; i++) {
      const rv = this.rivalVehicles[i];
      const info = this.progress.rivals[i];
      const skillSpeed = 15.5 + i * 1.4 + (i === 0 ? 1.2 : 0);
      // Rubber-band subtly so races stay exciting without cheating blatantly
      const catchup = THREE.MathUtils.clamp((playerProgressFrac - this.rivalProgressT[i]) * 5.0, -1.5, 2.8);
      const targetSpd = skillSpeed + catchup;
      this.rivalSpeeds[i] = THREE.MathUtils.lerp(this.rivalSpeeds[i], targetSpd, Math.min(1, dt * 1.4));
      this.rivalProgressT[i] = Math.min(1, this.rivalProgressT[i] + (this.rivalSpeeds[i] * dt) / totalLen);

      const targetDist = this.rivalProgressT[i] * totalLen;
      let acc = 0;
      let sx = routePts[0].x;
      let sz = routePts[0].z;
      let dx = 0;
      let dz = 1;
      for (let s = 0; s < segLens.length; s++) {
        if (acc + segLens[s] >= targetDist || s === segLens.length - 1) {
          const frac = THREE.MathUtils.clamp((targetDist - acc) / Math.max(0.1, segLens[s]), 0, 1);
          sx = THREE.MathUtils.lerp(routePts[s].x, routePts[s + 1].x, frac);
          sz = THREE.MathUtils.lerp(routePts[s].z, routePts[s + 1].z, frac);
          dx = routePts[s + 1].x - routePts[s].x;
          dz = routePts[s + 1].z - routePts[s].z;
          break;
        }
        acc += segLens[s];
      }
      const len = Math.hypot(dx, dz) || 1;
      const rx = (-dz / len) * 2.4;
      const rz = (dx / len) * 2.4;
      const px = sx + rx;
      const pz = sz + rz;
      const py = getDriveHeight(px, pz);
      rv.pos.set(px, py, pz);
      rv.heading = Math.atan2(dx, dz);
      rv.speed = this.rivalSpeeds[i];
      rv.group.position.copy(rv.pos);
      rv.group.rotation.y = rv.heading;
      info.pos.copy(rv.pos);
      if (this.rivalProgressT[i] >= 0.995 && !info.finished) {
        info.finished = true;
        info.finishTime = this.progress.elapsedTime;
      }
    }
  }

  public update(
    dt: number,
    time: number,
    playerPos: THREE.Vector3,
    driftGainThisFrame: number,
    vehicleCondition: number, // 0..100
    onCheckpointSound: () => void = () => {}
  ): MissionCompletionSummary | null {
    const def = this.activeMissionDef;
    if (!def || this.progress.completed || this.progress.failed) return null;

    this.pulseTime = time;
    this.progress.elapsedTime += dt;
    this.progress.timeRemaining = Math.max(0, def.maxTimeSec - this.progress.elapsedTime);

    if (this.beaconGroup.visible) {
      this.ringMesh.rotation.y = time * 1.4;
      const s = 1 + Math.sin(time * 4.5) * 0.08;
      this.ringMesh.scale.set(s, 1, s);
      this.markerArrow.position.y = 9.2 + Math.sin(time * 3.8) * 0.7;
      this.markerArrow.rotation.y = time * 2.0;
    }

    const cp = def.checkpoints[this.progress.checkpointIndex];
    if (!cp) return null;
    const dist = Math.hypot(playerPos.x - cp.x, playerPos.z - cp.z);
    this.progress.distanceToNext = dist;

    if (def.type === 'drift_challenge' && driftGainThisFrame > 0) {
      this.progress.driftScore += driftGainThisFrame;
      if (this.progress.driftScore > this.bestDriftScore) {
        this.bestDriftScore = Math.round(this.progress.driftScore);
      }
    }

    // Update rivals & live ranking
    const playerFrac = (this.progress.checkpointIndex + Math.max(0, 1 - dist / 120)) / Math.max(1, def.checkpoints.length);
    if (def.hasRivals) {
      this.updateRivals(dt, playerFrac);
      let ahead = 0;
      for (let i = 0; i < this.rivalProgressT.length; i++) {
        if (this.rivalProgressT[i] > playerFrac + 0.02) ahead++;
      }
      this.progress.playerRank = 1 + ahead;
    }

    // Check checkpoint trigger (generous radius + vertical tolerance for bridges/hills!)
    const cpY = getDriveHeight(cp.x, cp.z);
    if (dist <= cp.radius && Math.abs(playerPos.y - cpY) < 7.5) {
      this.progress.checkpointIndex++;
      onCheckpointSound();

      // Small time bonus on time trials for clean driving
      if (def.type === 'time_trial' && this.progress.checkpointIndex < def.checkpoints.length) {
        this.progress.timeRemaining += 2.0;
      }

      if (this.progress.checkpointIndex >= def.checkpoints.length) {
        // Mission complete! Evaluate success criteria honestly
        let success = true;
        let conditionBonus = 0;
        let rank = this.progress.playerRank;

        if (def.type === 'street_race' && def.hasRivals) {
          // Count any rival who already finished ahead of us
          let finishedAhead = 0;
          for (const r of this.progress.rivals) {
            if (r.finished) finishedAhead++;
          }
          rank = 1 + finishedAhead;
          success = rank <= 2; // P1 or P2 wins full payout; P3 gets consolation!
        } else if (def.type === 'drift_challenge') {
          success = this.progress.driftScore >= (def.targetDriftScore ?? 2000);
        } else if (def.type === 'delivery') {
          conditionBonus = Math.round((def.rewardCredits * 0.35 * vehicleCondition) / 100);
          this.progress.deliveryConditionBonus = conditionBonus;
        }

        this.progress.completed = true;
        this.progress.finishTime = this.progress.elapsedTime;
        this.beaconGroup.visible = false;

        const timeBonus =
          def.type === 'time_trial' && this.progress.elapsedTime <= def.parTimeSec
            ? Math.round(def.rewardCredits * 0.25)
            : 0;
        const rankMult = def.type === 'street_race' ? (rank === 1 ? 1.0 : rank === 2 ? 0.75 : 0.45) : 1.0;
        const creditsEarned = success
          ? Math.round((def.rewardCredits + timeBonus + conditionBonus) * rankMult)
          : Math.round(def.rewardCredits * 0.2);
        const xpEarned = success ? def.rewardXp : Math.round(def.rewardXp * 0.25);

        let message = 'Event Completed!';
        if (def.type === 'street_race') message = rank === 1 ? '1st Place — Dominant Victory!' : rank === 2 ? '2nd Place — Podium Finish!' : '3rd Place — Completed Race';
        else if (def.type === 'drift_challenge') message = success ? `Drift Target Smashed! (${Math.round(this.progress.driftScore)} pts)` : `Drift Target Missed (${Math.round(this.progress.driftScore)} / ${def.targetDriftScore})`;
        else if (def.type === 'delivery') message = `Cargo Delivered! (+₵${conditionBonus} condition bonus)`;
        else if (def.type === 'time_trial') message = timeBonus > 0 ? `Gold Par Time! (${this.progress.elapsedTime.toFixed(1)}s)` : `Time Trial Finished (${this.progress.elapsedTime.toFixed(1)}s)`;
        else message = 'All Solara Bay Landmarks Visited!';

        const summary: MissionCompletionSummary = {
          missionId: def.id,
          title: def.title,
          type: def.type,
          success,
          creditsEarned,
          xpEarned,
          finishTime: this.progress.elapsedTime,
          rank,
          totalRacers: this.progress.totalRacers,
          driftScore: Math.round(this.progress.driftScore),
          conditionBonus,
          message,
        };
        this.lastSummary = summary;
        this.cleanupRivals();
        return summary;
      }

      this.updateBeaconPosition();
    }

    // Check timeout failure
    if (this.progress.timeRemaining <= 0) {
      this.progress.failed = true;
      this.beaconGroup.visible = false;
      this.cleanupRivals();
      const summary: MissionCompletionSummary = {
        missionId: def.id,
        title: def.title,
        type: def.type,
        success: false,
        creditsEarned: 0,
        xpEarned: 20,
        finishTime: def.maxTimeSec,
        rank: this.progress.playerRank,
        totalRacers: this.progress.totalRacers,
        driftScore: Math.round(this.progress.driftScore),
        conditionBonus: 0,
        message: 'Time Expired — Try Again!',
      };
      this.lastSummary = summary;
      return summary;
    }

    void samplePolyline;
    return null;
  }

  public getActiveRivalCount(): number {
    return this.rivalVehicles.length;
  }

  public getRivalInstances(): { vehicle: VehicleInstance; speed: number }[] {
    const out: { vehicle: VehicleInstance; speed: number }[] = [];
    for (let i = 0; i < this.rivalVehicles.length; i++) {
      const v = this.rivalVehicles[i];
      if (v && v.group.visible) {
        out.push({ vehicle: v, speed: this.rivalSpeeds[i] ?? 14 });
      }
    }
    return out;
  }

  public dispose(): void {
    this.abortMission();
    this.scene.remove(this.beaconGroup);
    for (const g of this.ownedGeos) g.dispose();
    for (const m of this.ownedMats) m.dispose();
  }
}
