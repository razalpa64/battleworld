import * as THREE from 'three';
import { SharedShaderUniforms } from './shaders';
import {
  createVehicleMesh,
  stepVehiclePhysics,
  updateVehicleVisualLights,
  VEHICLE_SPECS,
  VehicleInstance,
} from './vehicles';
import { BuildingCollider, getDriveHeight, LANDMARKS, ROAD_NODES } from './worldData';

export type MissionId = 'freeroam' | 'taxi' | 'race' | 'canyon_rush' | 'heist';

export interface MissionSnapshot {
  id: MissionId;
  title: string;
  objective: string;
  timer: number;
  progressText: string;
  rankText?: string;
  finished?: boolean;
  success?: boolean;
  rewardEarned?: number;
}

interface Waypoint {
  x: number;
  z: number;
  label: string;
}

const RACE_CHECKPOINTS: Waypoint[] = [
  { x: 60, z: -180, label: 'Bayfront North' },
  { x: 290, z: -180, label: 'Harbor Approach' },
  { x: 430, z: -150, label: 'Lagoon Bridge' },
  { x: 520, z: -20, label: 'Lighthouse Turn' },
  { x: 310, z: 170, label: 'South Pier' },
  { x: 60, z: 310, label: 'Sakura Gate' },
  { x: -60, z: 470, label: 'Festival Plaza' },
  { x: -340, z: 360, label: 'Valley Ridge' },
  { x: -380, z: -60, label: 'Canyon Climb' },
  { x: -180, z: -180, label: 'Finish Line' },
];

const CANYON_CHECKPOINTS: Waypoint[] = [
  { x: -180, z: -180, label: 'Canyon Gate' },
  { x: -300, z: -180, label: 'Redrock Curve' },
  { x: -450, z: -240, label: 'Tunnel Arch' },
  { x: -510, z: -390, label: 'Hairpin Apex' },
  { x: -380, z: -480, label: 'Summit Lodge Finish' },
];

export interface MissionController {
  activeMission: MissionId;
  snapshot: MissionSnapshot;
  beaconPos: THREE.Vector3 | null;
  rivals: VehicleInstance[];
  startMission: (
    id: MissionId,
    playerPos: THREE.Vector3,
    setWanted: (stars: number) => void,
    teleportPlayerCar?: (x: number, z: number, heading: number) => void
  ) => void;
  update: (
    dt: number,
    time: number,
    playerPos: THREE.Vector3,
    playerScore: number,
    colliders: BuildingCollider[],
    wetness: number,
    nightFactor: number,
    addCash: (amt: number) => void,
    setWanted: (stars: number) => void
  ) => void;
}

export function createMissionController(
  scene: THREE.Scene,
  shared: SharedShaderUniforms
): MissionController {
  // Glowing vertical beam + ring waypoint marker
  const markerGroup = new THREE.Group();
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.85,
  });
  const ringMesh = new THREE.Mesh(new THREE.RingGeometry(4.2, 5.6, 32), ringMat);
  ringMesh.rotation.x = -Math.PI / 2;
  ringMesh.position.y = 0.25;

  const beamMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const beamMesh = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 4.6, 65, 20, 1, true), beamMat);
  beamMesh.position.y = 32.5;
  markerGroup.add(ringMesh, beamMesh);
  markerGroup.visible = false;
  scene.add(markerGroup);

  // 3 AI Rival Racers (hidden unless in Race mode)
  const rivalSpecs = [VEHICLE_SPECS[1], VEHICLE_SPECS[2], VEHICLE_SPECS[7]];
  const rivals: VehicleInstance[] = rivalSpecs.map((sp) => {
    const v = createVehicleMesh(sp, shared, false);
    v.driverType = 'racer';
    v.group.visible = false;
    scene.add(v.group);
    return v;
  });
  const rivalProgress = [0, 0, 0];

  let activeMission: MissionId = 'freeroam';
  let timer = 0;
  let cpIndex = 0;
  let taxiStage: 'pickup' | 'dropoff' = 'pickup';
  let taxiPickup: Waypoint = { x: 60, z: 60, label: 'Bayfront Stand' };
  let taxiDropoff: Waypoint = { x: -60, z: 470, label: 'Sakura Plaza' };
  let finished = false;
  let success = false;
  let rewardEarned = 0;
  let finishBannerTimer = 0;

  const beaconPos = new THREE.Vector3();

  const controller: MissionController = {
    activeMission,
    snapshot: {
      id: 'freeroam',
      title: 'Free Roam Valley',
      objective: 'Explore 8 regions, hail traffic (G), or pick a mission!',
      timer: 0,
      progressText: 'Open World',
    },
    beaconPos: null,
    rivals,
    startMission(id, playerPos, setWanted, teleportPlayerCar) {
      activeMission = id;
      controller.activeMission = id;
      finished = false;
      success = false;
      rewardEarned = 0;
      finishBannerTimer = 0;
      cpIndex = 0;

      for (const r of rivals) r.group.visible = false;

      if (id === 'freeroam') {
        markerGroup.visible = false;
        controller.beaconPos = null;
        controller.snapshot = {
          id: 'freeroam',
          title: 'Free Roam Valley',
          objective: 'Drive any car (F), drift (Space), or trigger police heat!',
          timer: 0,
          progressText: 'Open World',
        };
      } else if (id === 'taxi') {
        taxiStage = 'pickup';
        const nodeKeys = Object.keys(ROAD_NODES);
        const pNode = ROAD_NODES[nodeKeys[Math.floor(Math.random() * 14)]];
        const dLm = LANDMARKS[1 + Math.floor(Math.random() * (LANDMARKS.length - 1))];
        taxiPickup = { x: pNode.x, z: pNode.z, label: 'VIP Passenger' };
        taxiDropoff = { x: dLm.x, z: dLm.z, label: dLm.name };
        timer = 95;
        ringMat.color.setHex(0xfacc15);
        beamMat.color.setHex(0xfacc15);
        beaconPos.set(taxiPickup.x, getDriveHeight(taxiPickup.x, taxiPickup.z), taxiPickup.z);
        markerGroup.position.copy(beaconPos);
        markerGroup.visible = true;
        controller.beaconPos = beaconPos;
      } else if (id === 'race') {
        timer = 0;
        ringMat.color.setHex(0x38bdf8);
        beamMat.color.setHex(0x38bdf8);
        if (teleportPlayerCar) {
          teleportPlayerCar(-60, -180, Math.PI / 2);
        }
        rivals.forEach((r, idx) => {
          r.group.visible = true;
          const sx = -68 - idx * 6;
          const sz = -180 + (idx % 2 === 0 ? -3.2 : 3.2);
          r.pos.set(sx, getDriveHeight(sx, sz), sz);
          r.heading = Math.PI / 2;
          r.speed = 0;
          r.vel.set(0, 0, 0);
          rivalProgress[idx] = 0;
        });
        const cp = RACE_CHECKPOINTS[0];
        beaconPos.set(cp.x, getDriveHeight(cp.x, cp.z), cp.z);
        markerGroup.position.copy(beaconPos);
        markerGroup.visible = true;
        controller.beaconPos = beaconPos;
      } else if (id === 'canyon_rush') {
        timer = 90;
        ringMat.color.setHex(0xa855f7);
        beamMat.color.setHex(0xa855f7);
        if (teleportPlayerCar) {
          teleportPlayerCar(-60, -180, -Math.PI / 2);
        }
        const cp = CANYON_CHECKPOINTS[0];
        beaconPos.set(cp.x, getDriveHeight(cp.x, cp.z), cp.z);
        markerGroup.position.copy(beaconPos);
        markerGroup.visible = true;
        controller.beaconPos = beaconPos;
      } else if (id === 'heist') {
        timer = 120;
        setWanted(4);
        ringMat.color.setHex(0xef4444);
        beamMat.color.setHex(0xef4444);
        const safeHouse = ROAD_NODES.h3; // Harbor Lighthouse Pier
        beaconPos.set(safeHouse.x, safeHouse.y ?? 2.4, safeHouse.z);
        markerGroup.position.copy(beaconPos);
        markerGroup.visible = true;
        controller.beaconPos = beaconPos;
      }
    },

    update(
      dt,
      time,
      playerPos,
      playerScore,
      colliders,
      wetness,
      nightFactor,
      addCash,
      setWanted
    ) {
      if (markerGroup.visible) {
        ringMesh.scale.setScalar(1 + Math.sin(time * 4.5) * 0.1);
      }

      if (finished) {
        finishBannerTimer += dt;
        if (finishBannerTimer > 5.0) {
          controller.startMission('freeroam', playerPos, setWanted);
        }
        return;
      }

      if (activeMission === 'taxi') {
        timer -= dt;
        const target = taxiStage === 'pickup' ? taxiPickup : taxiDropoff;
        beaconPos.set(target.x, getDriveHeight(target.x, target.z), target.z);
        markerGroup.position.copy(beaconPos);

        const dist = Math.hypot(playerPos.x - target.x, playerPos.z - target.z);
        if (dist < 10) {
          if (taxiStage === 'pickup') {
            taxiStage = 'dropoff';
            ringMat.color.setHex(0x22c55e);
            beamMat.color.setHex(0x22c55e);
            timer += 25;
          } else {
            finished = true;
            success = true;
            rewardEarned = Math.round(1200 + timer * 25);
            addCash(rewardEarned);
          }
        }
        if (timer <= 0 && !finished) {
          finished = true;
          success = false;
        }
        controller.snapshot = {
          id: 'taxi',
          title: 'VIP City Cab Fare',
          objective:
            taxiStage === 'pickup'
              ? `Pick up passenger at ${taxiPickup.label}`
              : `Deliver passenger to ${taxiDropoff.label}`,
          timer: Math.max(0, timer),
          progressText: taxiStage === 'pickup' ? 'Stage 1/2: Pickup' : 'Stage 2/2: Dropoff',
          finished,
          success,
          rewardEarned,
        };
      } else if (activeMission === 'race') {
        timer += dt;
        const cp = RACE_CHECKPOINTS[cpIndex];
        beaconPos.set(cp.x, getDriveHeight(cp.x, cp.z), cp.z);
        markerGroup.position.copy(beaconPos);

        // Update 3 AI Rival Supercars
        let playerRank = 1;
        const playerDistToCp = Math.hypot(playerPos.x - cp.x, playerPos.z - cp.z);
        rivals.forEach((r, idx) => {
          const rCpIdx = Math.min(RACE_CHECKPOINTS.length - 1, rivalProgress[idx]);
          const rCp = RACE_CHECKPOINTS[rCpIdx];
          const dx = rCp.x - r.pos.x;
          const dz = rCp.z - r.pos.z;
          const d = Math.hypot(dx, dz);
          if (d < 14 && rivalProgress[idx] < RACE_CHECKPOINTS.length) {
            rivalProgress[idx]++;
          }
          const desH = Math.atan2(dx, dz);
          let diff = desH - r.heading;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          stepVehiclePhysics(
            r,
            0.88 + idx * 0.04,
            Math.max(-1, Math.min(1, diff * 2.1)),
            Math.abs(diff) > 1.2 && r.speed > 36,
            d > 70 && idx === 2,
            dt,
            colliders
          );
          updateVehicleVisualLights(r, time, nightFactor);

          if (
            rivalProgress[idx] > cpIndex ||
            (rivalProgress[idx] === cpIndex && d < playerDistToCp)
          ) {
            playerRank++;
          }
        });

        if (playerDistToCp < 13) {
          cpIndex++;
          if (cpIndex >= RACE_CHECKPOINTS.length) {
            finished = true;
            success = true;
            rewardEarned = playerRank === 1 ? 5000 : playerRank === 2 ? 2800 : 1400;
            addCash(rewardEarned);
          }
        }
        controller.snapshot = {
          id: 'race',
          title: 'Grand Horizon GP',
          objective: `Next Gate: ${RACE_CHECKPOINTS[Math.min(cpIndex, RACE_CHECKPOINTS.length - 1)].label}`,
          timer,
          progressText: `Gate ${Math.min(cpIndex + 1, RACE_CHECKPOINTS.length)}/${RACE_CHECKPOINTS.length}`,
          rankText: `Pos ${playerRank}/4`,
          finished,
          success,
          rewardEarned,
        };
      } else if (activeMission === 'canyon_rush') {
        timer -= dt;
        const cp = CANYON_CHECKPOINTS[Math.min(cpIndex, CANYON_CHECKPOINTS.length - 1)];
        beaconPos.set(cp.x, getDriveHeight(cp.x, cp.z), cp.z);
        markerGroup.position.copy(beaconPos);

        let rankLabel = finished ? controller.snapshot.rankText : 'Speed + Drift';
        const dist = Math.hypot(playerPos.x - cp.x, playerPos.z - cp.z);
        if (dist < 13 && !finished) {
          cpIndex++;
          if (cpIndex >= CANYON_CHECKPOINTS.length) {
            finished = true;
            success = true;
            const totalPts = playerScore + Math.round(timer * 120);
            const grade = totalPts > 12000 ? 'S+' : totalPts > 8000 ? 'S' : totalPts > 4500 ? 'A' : 'B';
            rewardEarned = grade === 'S+' ? 4500 : grade === 'S' ? 3000 : 1800;
            addCash(rewardEarned);
            rankLabel = `Rank ${grade}`;
          }
        }
        if (timer <= 0 && !finished) {
          finished = true;
          success = false;
        }
        controller.snapshot = {
          id: 'canyon_rush',
          title: '90s Alpine Canyon Rush',
          objective: `Blast to ${CANYON_CHECKPOINTS[Math.min(cpIndex, CANYON_CHECKPOINTS.length - 1)].label}`,
          timer: Math.max(0, timer),
          progressText: `Gate ${Math.min(cpIndex + 1, CANYON_CHECKPOINTS.length)}/${CANYON_CHECKPOINTS.length}`,
          rankText: rankLabel,
          finished,
          success,
          rewardEarned,
        };
      } else if (activeMission === 'heist') {
        timer -= dt;
        const dist = Math.hypot(playerPos.x - beaconPos.x, playerPos.z - beaconPos.z);
        if (dist < 14) {
          finished = true;
          success = true;
          rewardEarned = 6500;
          addCash(rewardEarned);
          setWanted(0);
        }
        if (timer <= 0 && !finished) {
          finished = true;
          success = false;
          setWanted(0);
        }
        controller.snapshot = {
          id: 'heist',
          title: '4-Star Heist Escape',
          objective: 'Outrun Police & Chopper to Harbor Lighthouse Pier!',
          timer: Math.max(0, timer),
          progressText: `${Math.round(dist)}m to Safe House`,
          finished,
          success,
          rewardEarned,
        };
      }
    },
  };

  return controller;
}
