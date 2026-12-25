import * as THREE from 'three';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { SoundEngine } from './audio';
import { LoadedAssets } from './assetLoader';
import { PhysicsWorld } from './physicsWorld';
import { SharedShaderUniforms } from './shaders';
import { VFXSystem } from './vfxSystem';
import { buildWeaponMesh } from './weapons';
import {
  createVehicleMesh,
  stepVehiclePhysics,
  updateVehicleVisualLights,
  VEHICLE_SPECS,
  VehicleInstance,
} from './vehicles';
import { BuildingCollider, getDriveHeight, getTerrainHeight, ROAD_NODES, ROAD_SEGMENTS, WATER_LEVEL } from './worldData';
import { WorldObjects } from './worldBuilder';

export type NPCAttitude = 'civilian' | 'brawler' | 'gang';

export interface TrafficAgent {
  vehicle: VehicleInstance;
  fromNode: string;
  toNode: string;
  progress: number;
  laneOffset: number;
  targetSpeed: number;
  isPolice: boolean;
  colliderIndex: number;
}

export interface PedestrianAgent {
  group: THREE.Object3D;
  mixer: THREE.AnimationMixer | null;
  walkAction: THREE.AnimationAction | null;
  idleAction: THREE.AnimationAction | null;
  waypoints: THREE.Vector3[];
  wpIndex: number;
  speed: number;
  paused: boolean;
  phase: number;
  // Injured / knocked-down state & combat AI attitude!
  downTimer: number;
  knockVel: THREE.Vector3;
  knockRotVel: number;
  standPos: THREE.Vector3;
  attitude: NPCAttitude;
  hp: number;
  hostile: boolean;
  fleeTimer: number;
  combatCooldown: number;
}

export interface AnimalAgent {
  group: THREE.Object3D;
  mixer: THREE.AnimationMixer | null;
  kind: 'horse' | 'stork';
  center: THREE.Vector3;
  radius: number;
  angle: number;
  speed: number;
  altitude: number;
}

export interface SpatialAudioEmitter {
  x: number;
  y: number;
  z: number;
  kind: 'traffic' | 'siren' | 'pedestrian' | 'stork';
  speed?: number;
}

export interface AIUpdateEvents {
  playerHitPedestrian: boolean;
  playerHitTraffic: boolean;
  nearMissCount: number;
  nearestCopDist: number;
  playerTookDamage: number;
  enemyShotFired: boolean;
}

export interface CombatShotResult {
  hitPed: boolean;
  hitCar: boolean;
  hitWorld: boolean;
  exploded: boolean;
  hitPos: THREE.Vector3;
  killedPed: boolean;
}

export interface AISystem {
  traffic: TrafficAgent[];
  police: TrafficAgent[];
  allVehicles: VehicleInstance[];
  helicopter: THREE.Group;
  pedestrians: PedestrianAgent[];
  animals: AnimalAgent[];
  hailNearestTraffic: (pos: THREE.Vector3) => boolean;
  alertNearby: (pos: THREE.Vector3, radius: number, provokeHostiles?: boolean) => void;
  resolveMelee: (
    origin: THREE.Vector3,
    heading: number,
    damage: number,
    isHeavy: boolean,
    vfx: VFXSystem,
    audio: SoundEngine
  ) => { hits: number; kills: number };
  resolveShot: (
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    range: number,
    damage: number,
    isExplosive: boolean,
    vfx: VFXSystem,
    audio: SoundEngine
  ) => CombatShotResult;
  triggerExplosion: (
    pos: THREE.Vector3,
    radius: number,
    force: number,
    vfx: VFXSystem,
    audio: SoundEngine
  ) => { pedHits: number; carHits: number };
  update: (
    dt: number,
    time: number,
    playerPos: THREE.Vector3,
    playerVel: THREE.Vector3,
    playerVehicle: VehicleInstance | null,
    wantedLevel: number,
    nightFactor: number,
    world: WorldObjects,
    colliders: BuildingCollider[],
    vfx?: VFXSystem,
    audio?: SoundEngine
  ) => AIUpdateEvents;
  getAudioEmitters: () => SpatialAudioEmitter[];
}

export function createAISystem(
  scene: THREE.Scene,
  shared: SharedShaderUniforms,
  assets: LoadedAssets,
  physics?: PhysicsWorld
): AISystem {
  const traffic: TrafficAgent[] = [];
  const pedestrians: PedestrianAgent[] = [];
  const animals: AnimalAgent[] = [];

  // 1. Lively Realistic Blender/GLB Traffic & Police Fleet (18 cars, distance-culled for 60 FPS!)
  const trafficPool = [
    'bmw_m4',
    'ford_focus_rs',
    'city_cab',
    'bmw_executive',
    'ford_focus_rs',
    'bmw_m4',
    'city_cab',
    'ford_focus_rs',
  ];
  const nodeIds = Object.keys(ROAD_NODES);

  for (let i = 0; i < 18; i++) {
    const isPol = i >= 15; // 3 active Police Interceptors patrolling the city!
    const specId = isPol ? 'police_interceptor' : trafficPool[i % trafficPool.length];
    const spec = VEHICLE_SPECS.find((s) => s.id === specId) || VEHICLE_SPECS[4];
    const v = createVehicleMesh(spec, shared, false);
    v.driverType = isPol ? 'police' : 'traffic';
    v.sirenActive = false;

    const startSeg = ROAD_SEGMENTS[(i * 4) % ROAD_SEGMENTS.length];
    const fromNode = i % 2 === 0 ? startSeg.a : startSeg.b;
    const toNode = i % 2 === 0 ? startSeg.b : startSeg.a;
    const nA = ROAD_NODES[fromNode] || ROAD_NODES[nodeIds[0]];

    v.pos.set(nA.x, nA.y ?? 3.0, nA.z);
    v.group.position.copy(v.pos);
    scene.add(v.group);

    let colliderIndex = -1;
    if (physics) {
      physics.registerTrafficBody(i, v.pos.x, v.pos.y, v.pos.z);
      colliderIndex = i;
    }

    traffic.push({
      vehicle: v,
      fromNode,
      toNode,
      progress: (i % 5) * 0.16,
      laneOffset: 3.6,
      targetSpeed: isPol ? 22 : 13 + (i % 5) * 2.5,
      isPolice: isPol,
      colliderIndex,
    });
  }

  // 2. Skeletal Animated Pedestrians (Soldier & Xbot GLBs) Walking STRICTLY on Sidewalks & Plaza Loops
  // Downtown road centerlines are at [-180, -60, 60, 180] (road half-width = 7m).
  // Sidewalks sit inside each city block from +-9.2m to +-11.2m clear of asphalt!
  const blockRanges: [number, number, number, number][] = [
    [-168.5, -71.5, -168.5, -71.5],
    [-48.5, 48.5, -168.5, -71.5],
    [71.5, 168.5, -168.5, -71.5],
    [-168.5, -71.5, -48.5, 48.5],
    [71.5, 168.5, -48.5, 48.5],
    [-168.5, -71.5, 71.5, 168.5],
    [-48.5, 48.5, 71.5, 168.5],
    [71.5, 168.5, 71.5, 168.5],
    // Central Plaza inner pedestrian promenade around fountain
    [-33.0, 33.0, -33.0, 33.0],
  ];

  const CIVILIAN_PALETTES: [number, number, number][] = [
    // [primary/body color, accent/joint color, emissive hint]
    [0xc2410c, 0x1e293b, 0], // rust jacket + charcoal
    [0x1d4ed8, 0x0f172a, 0], // cobalt coat + dark denim
    [0x15803d, 0x1f2937, 0], // forest hoodie + slate
    [0xb91c1c, 0x111827, 0], // crimson streetwear + black
    [0x7c3aed, 0x1e1b4b, 0], // violet jacket + indigo
    [0x0e7490, 0x1e293b, 0], // teal windbreaker + dark
    [0xd97706, 0x292524, 0], // amber vest + espresso
    [0x334155, 0x0f172a, 0], // charcoal suit + black
    [0xbe185d, 0x1f2937, 0], // magenta top + graphite
    [0x4d7c0f, 0x1c1917, 0], // olive bomber + dark
    [0xe2e8f0, 0x334155, 0], // crisp white shirt + slate
    [0x9a3412, 0x1c1917, 0], // sienna coat + obsidian
  ];

  const spawnPedestrian = (
    waypoints: THREE.Vector3[],
    startIdx: number,
    useSoldier: boolean,
    idx: number
  ) => {
    const animSource = useSoldier ? assets.characters.soldier : assets.characters.xbot;
    const root = new THREE.Group();

    let mixer: THREE.AnimationMixer | null = null;
    let walkAction: THREE.AnimationAction | null = null;
    let idleAction: THREE.AnimationAction | null = null;
    const isJogger = idx % 5 === 2;
    const [primaryHex, accentHex] = CIVILIAN_PALETTES[idx % CIVILIAN_PALETTES.length];

    if (animSource) {
      const cloned = SkeletonUtils.clone(animSource.scene);
      let matCount = 0;
      cloned.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) {
          const m = o as THREE.Mesh;
          // Disable shadow-map skinning on bulk AI pedestrians (huge CPU/GPU win!)
          m.castShadow = false;
          m.receiveShadow = true;
          // Clone material so every NPC has a unique outfit color (zero clone-army look!)
          const applyTint = (mat: THREE.Material) => {
            const c = mat.clone() as THREE.MeshStandardMaterial;
            if (c.color) {
              if (!useSoldier) {
                // Xbot has body + joints meshes; tint both richly
                c.color.setHex(matCount % 2 === 0 ? primaryHex : accentHex);
                c.roughness = 0.58;
                c.metalness = 0.12;
              } else {
                // Soldier keeps realistic texture detail, subtly shifted per NPC
                const tint = new THREE.Color(primaryHex).lerp(new THREE.Color(0xffffff), 0.55);
                c.color.multiply(tint);
              }
            }
            matCount++;
            return c;
          };
          m.material = Array.isArray(m.material) ? m.material.map(applyTint) : applyTint(m.material);
        }
      });
      // Soldier.glb faces -Z while Xbot.glb faces +Z; normalize both to +Z forward!
      if (useSoldier) cloned.rotation.y = Math.PI;
      const heightScale = 0.9 + ((idx * 37) % 17) * 0.01;
      cloned.scale.setScalar(heightScale);
      root.add(cloned);

      if (animSource.animations.length > 0) {
        mixer = new THREE.AnimationMixer(cloned);
        const moveClip = isJogger
          ? animSource.animations.find((c) => /run/i.test(c.name)) ||
            animSource.animations.find((c) => /walk/i.test(c.name)) ||
            animSource.animations[0]
          : animSource.animations.find((c) => /walk/i.test(c.name)) ||
            animSource.animations.find((c) => /run/i.test(c.name)) ||
            animSource.animations[0];
        const idleClip = animSource.animations.find((c) => /idle/i.test(c.name));
        if (moveClip) {
          walkAction = mixer.clipAction(moveClip);
          walkAction.time = (idx * 0.43) % Math.max(0.5, moveClip.duration);
          walkAction.play();
        }
        if (idleClip) {
          idleAction = mixer.clipAction(idleClip);
        }
      }
    } else {
      const capsule = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.24, 1.1, 4, 8),
        new THREE.MeshStandardMaterial({ color: primaryHex, roughness: 0.7 })
      );
      capsule.position.y = 0.85;
      capsule.castShadow = true;
      root.add(capsule);
    }

    const startPos = waypoints[startIdx % waypoints.length];
    root.position.copy(startPos);
    const attitude: NPCAttitude = idx % 5 === 0 ? 'gang' : idx % 5 === 3 ? 'brawler' : 'civilian';
    if (attitude === 'gang') {
      const gun = buildWeaponMesh('pistol', assets);
      if (gun) {
        let handBone: THREE.Object3D | null = null;
        root.traverse((o) => {
          if (!handBone && /righthand|hand_r|hand\.r/i.test(o.name || '')) handBone = o;
        });
        if (handBone) {
          root.updateMatrixWorld(true);
          const ws = new THREE.Vector3();
          (handBone as THREE.Object3D).getWorldScale(ws);
          const inv = 1 / Math.max(0.0005, ws.x);
          gun.scale.setScalar(inv);
          gun.position.set(0, 0.05 * inv, 0.04 * inv);
          gun.rotation.set(Math.PI * 0.5, 0, Math.PI);
          (handBone as THREE.Object3D).add(gun);
        } else {
          gun.position.set(0.28, 1.12, 0.34);
          root.add(gun);
        }
      }
    }
    scene.add(root);

    pedestrians.push({
      group: root,
      mixer,
      walkAction,
      idleAction,
      waypoints,
      wpIndex: (startIdx + 1) % waypoints.length,
      speed: isJogger ? 3.8 + (idx % 3) * 0.3 : 1.45 + (idx % 5) * 0.16,
      paused: false,
      phase: idx * 0.7,
      downTimer: 0,
      knockVel: new THREE.Vector3(),
      knockRotVel: 0,
      standPos: startPos.clone(),
      attitude,
      hp: attitude === 'brawler' ? 120 : attitude === 'gang' ? 105 : 75,
      hostile: false,
      fleeTimer: 0,
      combatCooldown: 0.5 + (idx % 4) * 0.25,
    });
  };

  let pedIdx = 0;
  for (let b = 0; b < blockRanges.length; b++) {
    const [x0, x1, z0, z1] = blockRanges[b];
    const inset = (b % 2) * 1.4;
    const minX = x0 + inset;
    const maxX = x1 - inset;
    const minZ = z0 + inset;
    const maxZ = z1 - inset;
    const y = 3.26; // Curb sidewalk height matching Downtown y=3.0 plateau

    const ccwLoop = [
      new THREE.Vector3(minX, y, minZ),
      new THREE.Vector3(maxX, y, minZ),
      new THREE.Vector3(maxX, y, maxZ),
      new THREE.Vector3(minX, y, maxZ),
    ];
    const cwLoop = [...ccwLoop].reverse();

    // 3 varied pedestrians per city block along sidewalks (lively bustling city!)
    for (let k = 0; k < 3; k++) {
      const loop = (b + k) % 2 === 0 ? ccwLoop : cwLoop;
      spawnPedestrian(loop, k % loop.length, (pedIdx + k) % 2 === 0, pedIdx);
      pedIdx++;
    }
  }

  // Harbor Boardwalk pedestrians strictly on Long Beach pier boardwalk (x=320..350)
  const boardwalkLoop = [
    new THREE.Vector3(324, 3.2, -155),
    new THREE.Vector3(346, 3.2, -155),
    new THREE.Vector3(346, 3.2, -55),
    new THREE.Vector3(324, 3.2, -55),
  ];
  for (let k = 0; k < 2; k++) {
    spawnPedestrian(boardwalkLoop, k, true, pedIdx++);
  }

  // 3. Rich Animated Wildlife: 12 Grazing Horses + 24 Soaring Bird Flocks across ALL 8 Regions!
  if (assets.characters.horse) {
    const horseSpots: [number, number, number][] = [
      [-140, 740, 28],
      [40, 760, 32],
      [180, 790, 28],
      [-320, 620, 26],
      [-260, -520, 24],
      [-40, -1140, 34],
      [280, -960, 30],
      [-580, -1180, 28],
      [-920, 1060, 32],
      [340, 640, 26],
      [-80, 560, 22],
      [160, 580, 24],
    ];
    horseSpots.forEach(([hx, hz, rad], idx) => {
      const cloned = SkeletonUtils.clone(assets.characters.horse!.scene);
      cloned.scale.setScalar(0.014); // Three.js Horse.glb is in cm (~150 units -> ~2.1m)
      cloned.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) o.castShadow = true;
      });
      scene.add(cloned);
      const mixer = new THREE.AnimationMixer(cloned);
      const clip = assets.characters.horse!.animations[0];
      if (clip) {
        const act = mixer.clipAction(clip);
        act.timeScale = 0.85;
        act.time = idx * 0.4;
        act.play();
      }
      animals.push({
        group: cloned,
        mixer,
        kind: 'horse',
        center: new THREE.Vector3(hx, 0, hz),
        radius: rad,
        angle: idx * 1.5,
        speed: 0.24 + idx * 0.03,
        altitude: 0,
      });
    });
  }

  if (assets.characters.stork) {
    const storkSpots: [number, number, number, number][] = [
      // Pacific Coast Pier & Ocean Flock
      [880, 120, 90, 34], [910, 145, 78, 38], [860, 90, 105, 42],
      // Golden Lagoon Bridge Flock
      [620, -180, 95, 42], [650, -155, 82, 46], [590, -200, 110, 39],
      // Downtown Skyline Flock
      [0, 0, 75, 58], [30, -20, 88, 62], [-35, 35, 68, 52],
      // Sakura Heritage Valley Flock
      [-40, 860, 90, 34], [-10, 890, 76, 38], [-80, 830, 100, 42],
      // Red Rock Canyon Flock
      [-620, 760, 110, 48], [-580, 720, 96, 52], [-660, 790, 120, 44],
      // Alpine Summit Flock
      [-420, -920, 95, 78], [-390, -950, 82, 84], [-460, -880, 105, 72],
      // Redwood Rainforest Flock
      [-80, -1280, 115, 56], [-40, -1240, 98, 62], [380, -1020, 100, 44],
      // Riviera Cliffside Flock
      [-1240, 920, 110, 48], [-1180, 880, 95, 52], [-1260, 420, 105, 46],
    ];
    storkSpots.forEach(([sx, sz, rad, alt], idx) => {
      const cloned = SkeletonUtils.clone(assets.characters.stork!.scene);
      cloned.scale.setScalar(0.022);
      scene.add(cloned);
      const mixer = new THREE.AnimationMixer(cloned);
      const clip = assets.characters.stork!.animations[0];
      if (clip) {
        const act = mixer.clipAction(clip);
        act.time = idx * 0.35;
        act.play();
      }
      animals.push({
        group: cloned,
        mixer,
        kind: 'stork',
        center: new THREE.Vector3(sx, 0, sz),
        radius: rad,
        angle: idx * 1.1,
        speed: 0.36 + (idx % 3) * 0.07,
        altitude: alt,
      });
    });
  }

  // 4. Patrolling Metro Police Helicopter
  const helicopter = new THREE.Group();
  const heliBody = new THREE.Mesh(
    new THREE.BoxGeometry(2.4, 2.0, 6.2),
    new THREE.MeshPhysicalMaterial({ color: 0x0f172a, clearcoat: 0.9, metalness: 0.5, roughness: 0.2 })
  );
  const heliCab = new THREE.Mesh(
    new THREE.BoxGeometry(2.1, 1.4, 2.6),
    new THREE.MeshPhysicalMaterial({ color: 0x38bdf8, roughness: 0.08, metalness: 0.1 })
  );
  heliCab.position.set(0, 0.2, 2.2);
  const heliTail = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.65, 5.2), heliBody.material);
  heliTail.position.set(0, 0.4, -5.0);
  const mainRotor = new THREE.Mesh(
    new THREE.BoxGeometry(10.5, 0.08, 0.35),
    new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.7 })
  );
  mainRotor.position.set(0, 1.35, 0);
  const searchBeam = new THREE.Mesh(
    new THREE.ConeGeometry(8, 36, 14, 1, true),
    new THREE.MeshBasicMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0.08,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    })
  );
  searchBeam.position.set(0, -18, 2.5);
  helicopter.add(heliBody, heliCab, heliTail, mainRotor, searchBeam);
  helicopter.position.set(0, 48, 0);
  scene.add(helicopter);

  const pickNextNode = (current: string, previous: string): string => {
    const neighbors: string[] = [];
    for (const s of ROAD_SEGMENTS) {
      if (s.a === current && s.b !== previous) neighbors.push(s.b);
      else if (s.b === current && s.a !== previous) neighbors.push(s.a);
    }
    if (neighbors.length === 0) {
      for (const s of ROAD_SEGMENTS) {
        if (s.a === current) neighbors.push(s.b);
        else if (s.b === current) neighbors.push(s.a);
      }
    }
    return neighbors[Math.floor(Math.random() * neighbors.length)] || previous;
  };

  const tmpPos = new THREE.Vector3();
  const police = traffic.filter((t) => t.isPolice);
  const allVehicles = traffic.map((t) => t.vehicle);
  let nearMissCooldown = 0;

  return {
    traffic,
    police,
    allVehicles,
    helicopter,
    pedestrians,
    animals,
    hailNearestTraffic(pos: THREE.Vector3) {
      let best: TrafficAgent | null = null;
      let bestD = 24;
      for (const ag of traffic) {
        const d = ag.vehicle.pos.distanceTo(pos);
        if (d < bestD) {
          bestD = d;
          best = ag;
        }
      }
      if (!best) return false;
      best.targetSpeed = 0;
      best.vehicle.speed = 0;
      return true;
    },
    alertNearby(pos, radius, provokeHostiles = true) {
      for (const p of pedestrians) {
        const d = Math.hypot(p.group.position.x - pos.x, p.group.position.z - pos.z);
        if (d < radius && p.downTimer <= 0) {
          if (p.attitude === 'civilian') {
            p.fleeTimer = 8.0;
          } else if (provokeHostiles) {
            p.hostile = true;
          }
        }
      }
    },
    resolveMelee(origin, heading, damage, isHeavy, vfx, audio) {
      let hits = 0;
      let kills = 0;
      const fx = Math.sin(heading);
      const fz = Math.cos(heading);
      for (const p of pedestrians) {
        if (p.downTimer > 0) continue;
        const dx = p.group.position.x - origin.x;
        const dz = p.group.position.z - origin.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 3.1) continue;
        const dot = (dx * fx + dz * fz) / Math.max(0.01, dist);
        if (dot < 0.32) continue;

        hits++;
        p.hp -= damage;
        p.hostile = p.attitude !== 'civilian';
        if (p.attitude === 'civilian') p.fleeTimer = 9.0;
        const launch = isHeavy ? 8.5 : 4.2;
        p.knockVel.set((dx / Math.max(0.2, dist)) * launch, isHeavy ? 4.2 : 1.8, (dz / Math.max(0.2, dist)) * launch);
        p.knockRotVel = (Math.random() - 0.5) * 1.1;
        if (p.hp <= 0 || isHeavy) {
          p.downTimer = p.hp <= 0 ? 11.0 : 3.2;
          if (p.hp <= 0) {
            kills++;
            p.hp = p.attitude === 'brawler' ? 120 : 90;
          }
        }
        const hitPt = new THREE.Vector3(p.group.position.x, p.group.position.y + 1.25, p.group.position.z);
        vfx.emitSparks(hitPt, undefined, isHeavy ? 10 : 5);
        audio.playPunch(isHeavy);
      }
      return { hits, kills };
    },
    triggerExplosion(pos, radius, force, vfx, audio) {
      vfx.emitExplosion(pos, Math.max(0.85, radius / 12));
      audio.playExplosion(Math.min(1.25, radius / 11));
      let pedHits = 0;
      let carHits = 0;
      for (const p of pedestrians) {
        const dx = p.group.position.x - pos.x;
        const dz = p.group.position.z - pos.z;
        const dist = Math.hypot(dx, dz);
        if (dist < radius) {
          pedHits++;
          const falloff = 1 - dist / radius;
          const nx = dx / Math.max(0.1, dist);
          const nz = dz / Math.max(0.1, dist);
          p.downTimer = 10.0;
          p.hp -= 160 * falloff;
          p.knockVel.set(nx * force * falloff * 1.1, 6.5 + falloff * 11, nz * force * falloff * 1.1);
          p.knockRotVel = (Math.random() - 0.5) * 1.8;
          if (p.walkAction) p.walkAction.paused = true;
          if (p.idleAction) p.idleAction.paused = true;
        }
      }
      for (const ag of traffic) {
        const v = ag.vehicle;
        const dx = v.pos.x - pos.x;
        const dz = v.pos.z - pos.z;
        const dist = Math.hypot(dx, dz);
        if (dist < radius * 1.25) {
          carHits++;
          const falloff = 1 - dist / (radius * 1.25);
          const nx = dx / Math.max(0.1, dist);
          const nz = dz / Math.max(0.1, dist);
          v.pos.x += nx * (2.5 + falloff * 4.5);
          v.pos.z += nz * (2.5 + falloff * 4.5);
          v.heading += (Math.random() - 0.5) * 1.2 * falloff;
          v.speed *= 0.2;
          if (physics && ag.colliderIndex >= 0) {
            physics.syncTrafficBody(ag.colliderIndex, v.pos, v.heading);
          }
        }
      }
      return { pedHits, carHits };
    },
    resolveShot(origin, dir, range, damage, isExplosive, vfx, audio) {
      const endPt = origin.clone().addScaledVector(dir, range);
      let bestDist = range;
      let hitPedIdx = -1;
      let hitCarIdx = -1;
      let hitWorld = false;

      // Ground plane hit check
      if (dir.y < -0.02) {
        const approxGround = getDriveHeight(origin.x + dir.x * 25, origin.z + dir.z * 25) + 0.1;
        const tG = (approxGround - origin.y) / dir.y;
        if (tG > 0.5 && tG < bestDist) {
          bestDist = tG;
          hitWorld = true;
        }
      }

      // Check NPC pedestrians along ray
      for (let i = 0; i < pedestrians.length; i++) {
        const p = pedestrians[i];
        if (!p.group.visible || p.downTimer > 0) continue;
        const px = p.group.position.x - origin.x;
        const py = p.group.position.y + 1.05 - origin.y;
        const pz = p.group.position.z - origin.z;
        const proj = px * dir.x + py * dir.y + pz * dir.z;
        if (proj < 0.4 || proj > bestDist) continue;
        const perpSq = px * px + py * py + pz * pz - proj * proj;
        if (perpSq < 0.72) {
          bestDist = proj;
          hitPedIdx = i;
          hitCarIdx = -1;
          hitWorld = false;
        }
      }

      // Check AI traffic cars along ray
      for (let i = 0; i < traffic.length; i++) {
        const v = traffic[i].vehicle;
        if (!v.group.visible) continue;
        const cx = v.pos.x - origin.x;
        const cy = v.pos.y + 0.9 - origin.y;
        const cz = v.pos.z - origin.z;
        const proj = cx * dir.x + cy * dir.y + cz * dir.z;
        if (proj < 0.8 || proj > bestDist) continue;
        const perpSq = cx * cx + cy * cy + cz * cz - proj * proj;
        if (perpSq < 2.65) {
          bestDist = proj;
          hitCarIdx = i;
          hitPedIdx = -1;
          hitWorld = false;
        }
      }

      endPt.copy(origin).addScaledVector(dir, bestDist);
      vfx.emitTracer(origin, endPt, isExplosive ? 0xff7b29 : 0xffe08a, isExplosive ? 0.14 : 0.07);

      let hitPed = false;
      let hitCar = false;
      let exploded = false;
      let killedPed = false;

      if (isExplosive) {
        exploded = true;
        this.triggerExplosion(endPt, 13.5, 16, vfx, audio);
      } else if (hitPedIdx >= 0) {
        hitPed = true;
        const p = pedestrians[hitPedIdx];
        p.hp -= damage;
        p.hostile = p.attitude !== 'civilian';
        if (p.attitude === 'civilian') p.fleeTimer = 10.0;
        p.knockVel.set(dir.x * 6.5, 2.8, dir.z * 6.5);
        if (p.hp <= 0) {
          killedPed = true;
          p.downTimer = 11.0;
          p.hp = 90;
        }
        vfx.emitSparks(endPt, undefined, 7);
      } else if (hitCarIdx >= 0) {
        hitCar = true;
        const ag = traffic[hitCarIdx];
        ag.vehicle.damageLevel = (ag.vehicle.damageLevel ?? 0) + damage * 0.55;
        ag.vehicle.speed *= 0.88;
        vfx.emitSparks(endPt, undefined, 10);
        if (ag.vehicle.damageLevel >= 110) {
          exploded = true;
          ag.vehicle.damageLevel = 0;
          this.triggerExplosion(ag.vehicle.pos, 14, 18, vfx, audio);
        }
      } else if (hitWorld) {
        vfx.emitSparks(endPt, undefined, 6);
      }

      return { hitPed, hitCar, hitWorld, exploded, hitPos: endPt, killedPed };
    },
    update(dt, time, playerPos, playerVel, playerVehicle, wantedLevel, nightFactor, world, colliders, vfx, audio) {
      let playerHitPedestrian = false;
      let playerHitTraffic = false;
      let nearMissCount = 0;
      let nearestCopDist = 9999;
      let playerTookDamage = 0;
      let enemyShotFired = false;
      if (nearMissCooldown > 0) nearMissCooldown -= dt;
      const playerSpeed = playerVel.length();

      // A. Smart Traffic & Police Pursuit
      for (let i = 0; i < traffic.length; i++) {
        const ag = traffic[i];
        const v = ag.vehicle;
        if (v.occupiedByPlayer) continue;
        const pursuing = ag.isPolice && wantedLevel > 0;
        v.sirenActive = pursuing;

        const dPlayer = v.pos.distanceTo(playerPos);
        v.group.visible = dPlayer < 190;
        if (ag.isPolice && dPlayer < nearestCopDist) nearestCopDist = dPlayer;
        if (playerVehicle && dPlayer < 4.2 && playerSpeed > 3.5) {
          playerHitTraffic = true;
          // Clean deterministic velocity-aligned push-out so cars NEVER interpenetrate & "dance"!
          const pushX = v.pos.x - playerPos.x;
          const pushZ = v.pos.z - playerPos.z;
          const pushLen = Math.max(0.1, Math.hypot(pushX, pushZ));
          const sepDist = Math.max(4.5 - pushLen, Math.min(2.8, playerSpeed * 0.11));
          const nx = pushX / pushLen;
          const nz = pushZ / pushLen;
          v.pos.x += nx * sepDist;
          v.pos.z += nz * sepDist;
          const cross = nx * playerVel.z - nz * playerVel.x;
          v.heading += Math.sign(cross || 1) * Math.min(0.42, playerSpeed * 0.014);
          v.speed *= 0.25;
          if (physics && ag.colliderIndex >= 0) {
            physics.syncTrafficBody(ag.colliderIndex, v.pos, v.heading);
          }
        } else if (playerVehicle && dPlayer < 6.0 && playerSpeed > 26 && nearMissCooldown <= 0) {
          nearMissCount++;
          nearMissCooldown = 1.4;
        }

        const nFrom = ROAD_NODES[ag.fromNode];
        const nTo = ROAD_NODES[ag.toNode];
        if (!nFrom || !nTo) continue;

        const dx = nTo.x - nFrom.x;
        const dz = nTo.z - nFrom.z;
        const segLen = Math.max(1, Math.hypot(dx, dz));
        const dirX = dx / segLen;
        const dirZ = dz / segLen;
        const rightX = -dirZ;
        const rightZ = dirX;

        // Cheap cruise step for distant off-screen traffic (saves building/light/physics CPU!)
        if (!v.group.visible && !pursuing) {
          ag.progress += (ag.targetSpeed * 0.7 * dt) / segLen;
          if (ag.progress >= 0.92) {
            const next = pickNextNode(ag.toNode, ag.fromNode);
            ag.fromNode = ag.toNode;
            ag.toNode = next;
            ag.progress = 0.05;
          }
          const nf = ROAD_NODES[ag.fromNode];
          const nt = ROAD_NODES[ag.toNode];
          if (nf && nt) {
            v.pos.set(
              nf.x + (nt.x - nf.x) * ag.progress + rightX * ag.laneOffset,
              nf.y ?? 2.6,
              nf.z + (nt.z - nf.z) * ag.progress + rightZ * ag.laneOffset
            );
          }
          if (physics && ag.colliderIndex >= 0) {
            physics.syncTrafficBody(ag.colliderIndex, v.pos, v.heading);
          }
          continue;
        }

        const targetX = pursuing ? playerPos.x : nFrom.x + dx * Math.min(1, ag.progress + 0.18) + rightX * ag.laneOffset;
        const targetZ = pursuing ? playerPos.z : nFrom.z + dz * Math.min(1, ag.progress + 0.18) + rightZ * ag.laneOffset;

        const toTx = targetX - v.pos.x;
        const toTz = targetZ - v.pos.z;
        const desiredHeading = Math.atan2(toTx, toTz);
        let diff = desiredHeading - v.heading;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;

        const steerCmd = THREE.MathUtils.clamp(diff * 1.9, -1, 1);

        let mustStop = false;
        if (!pursuing) {
          const distToNode = Math.hypot(nTo.x - v.pos.x, nTo.z - v.pos.z);
          if (distToNode < 16 && distToNode > 7) {
            const axis: 'ns' | 'ew' = Math.abs(dz) >= Math.abs(dx) ? 'ns' : 'ew';
            const sig = world.getSignalState(ag.toNode, axis, time);
            if (sig === 'red' || sig === 'yellow') mustStop = true;
          }
          if (Math.hypot(playerPos.x - v.pos.x, playerPos.z - v.pos.z) < 11) {
            const dotFwd =
              (playerPos.x - v.pos.x) * Math.sin(v.heading) +
              (playerPos.z - v.pos.z) * Math.cos(v.heading);
            if (dotFwd > 0) mustStop = true;
          }
          // Smart inter-traffic forward collision avoidance
          for (let j = 0; j < traffic.length; j++) {
            if (i === j) continue;
            const other = traffic[j].vehicle;
            const ox = other.pos.x - v.pos.x;
            const oz = other.pos.z - v.pos.z;
            const dSq = ox * ox + oz * oz;
            if (dSq < 110) {
              const fwdDot = ox * Math.sin(v.heading) + oz * Math.cos(v.heading);
              const sideDot = Math.abs(ox * Math.cos(v.heading) - oz * Math.sin(v.heading));
              if (fwdDot > 0 && sideDot < 2.6) {
                mustStop = true;
                break;
              }
            }
          }
        }

        const desiredSpd = pursuing ? 30 + wantedLevel * 3.5 : mustStop ? 0 : ag.targetSpeed;
        const throttle = v.speed < desiredSpd - 1 ? 0.68 : v.speed > desiredSpd + 1.5 ? -0.75 : 0.1;

        stepVehiclePhysics(v, throttle, steerCmd, mustStop, false, dt, colliders);
        updateVehicleVisualLights(v, time, nightFactor);

        if (physics && ag.colliderIndex >= 0) {
          physics.syncTrafficBody(ag.colliderIndex, v.pos, v.heading);
        }

        if (!pursuing) {
          const along = ((v.pos.x - nFrom.x) * dirX + (v.pos.z - nFrom.z) * dirZ) / segLen;
          ag.progress = along;
          if (along >= 0.88) {
            const next = pickNextNode(ag.toNode, ag.fromNode);
            ag.fromNode = ag.toNode;
            ag.toNode = next;
            ag.progress = 0.05;
          }
        }
      }

      // B. Helicopter Patrol
      const hAng = time * 0.22;
      const hTargetX = wantedLevel > 0 ? playerPos.x + Math.cos(hAng * 2) * 35 : Math.cos(hAng) * 190;
      const hTargetZ = wantedLevel > 0 ? playerPos.z + Math.sin(hAng * 2) * 35 : Math.sin(hAng) * 190;
      helicopter.position.x += (hTargetX - helicopter.position.x) * dt * 1.4;
      helicopter.position.z += (hTargetZ - helicopter.position.z) * dt * 1.4;
      helicopter.position.y = 46 + Math.sin(time * 1.8) * 2.2;
      helicopter.lookAt(hTargetX, helicopter.position.y - 4, hTargetZ);
      mainRotor.rotation.y += dt * 36;
      searchBeam.visible = nightFactor > 0.2 || wantedLevel > 0;

      // C. Skeletal Sidewalk Pedestrians (Alert, Knockdown Physics & Recovery!)
      const pedTickFrame = Math.floor(time * 60);
      for (let pi = 0; pi < pedestrians.length; pi++) {
        const p = pedestrians[pi];
        const distToPlayer = Math.hypot(playerPos.x - p.group.position.x, playerPos.z - p.group.position.z);
        p.group.visible = distToPlayer < 80;

        // If currently injured / knocked down on the ground
        if (p.downTimer > 0) {
          p.downTimer -= dt;
          // Ballistic knockback & gravity slide
          p.group.position.x += p.knockVel.x * dt;
          p.group.position.z += p.knockVel.z * dt;
          p.group.position.y += p.knockVel.y * dt;
          p.knockVel.y -= 20 * dt;
          p.knockVel.x *= Math.max(0, 1 - dt * 3.8);
          p.knockVel.z *= Math.max(0, 1 - dt * 3.8);

          const groundY = getDriveHeight(p.group.position.x, p.group.position.z);
          if (p.group.position.y <= groundY + 0.18) {
            p.group.position.y = groundY + 0.18;
            p.knockVel.y = Math.max(0, -p.knockVel.y * 0.2);
          }
          // Fall flat onto back/side while knocked out
          p.group.rotation.x = THREE.MathUtils.lerp(p.group.rotation.x, -Math.PI / 2, Math.min(1, dt * 11));
          p.group.rotation.z = THREE.MathUtils.lerp(p.group.rotation.z, p.knockRotVel, Math.min(1, dt * 8));

          if (p.downTimer <= 0) {
            // Stand back up groggily and resume sidewalk walk
            p.group.rotation.x = 0;
            p.group.rotation.z = 0;
            p.group.position.y = getDriveHeight(p.group.position.x, p.group.position.z) + 0.14;
            if (p.walkAction) {
              p.walkAction.paused = false;
              p.walkAction.reset().fadeIn(0.25).play();
            }
            p.paused = false;
          }
          continue;
        }

        if (p.mixer && p.group.visible) {
          // Update bone matrices every frame close up, every 2nd frame past 35m
          if (distToPlayer < 35 || (pedTickFrame + pi) % 2 === 0) {
            p.mixer.update(distToPlayer < 35 ? dt : dt * 2);
          }
        }

        if (playerVehicle && distToPlayer < 2.55 && playerSpeed > 3.5) {
          playerHitPedestrian = true;
          // Launch pedestrian along car's velocity direction & knock flat!
          p.downTimer = 7.0;
          const dirX = playerSpeed > 0.5 ? playerVel.x / playerSpeed : Math.sin(playerVehicle.heading);
          const dirZ = playerSpeed > 0.5 ? playerVel.z / playerSpeed : Math.cos(playerVehicle.heading);
          const launch = Math.min(16, Math.max(4.5, playerSpeed * 0.65));
          p.knockVel.set(dirX * launch + (Math.random() - 0.5) * 2.2, 3.8 + Math.min(4.2, playerSpeed * 0.14), dirZ * launch + (Math.random() - 0.5) * 2.2);
          p.knockRotVel = (Math.random() - 0.5) * 0.9;
          if (p.walkAction) p.walkAction.paused = true;
          if (p.idleAction) p.idleAction.paused = true;
          continue;
        }
        const alarmed = distToPlayer < 7.5;

        if (p.fleeTimer > 0) {
          p.fleeTimer -= dt;
          const awayX = p.group.position.x - playerPos.x;
          const awayZ = p.group.position.z - playerPos.z;
          const awayLen = Math.max(0.2, Math.hypot(awayX, awayZ));
          p.group.position.x += (awayX / awayLen) * 5.6 * dt;
          p.group.position.z += (awayZ / awayLen) * 5.6 * dt;
          p.group.position.y = getDriveHeight(p.group.position.x, p.group.position.z) + 0.14;
          p.group.rotation.y = Math.atan2(awayX, awayZ);
          if (p.paused && p.walkAction) {
            p.walkAction.reset().fadeIn(0.15).play();
            p.paused = false;
          }
          continue;
        }

        if (p.hostile || (p.attitude === 'gang' && wantedLevel >= 2 && distToPlayer < 36)) {
          p.combatCooldown -= dt;
          const toPx = playerPos.x - p.group.position.x;
          const toPz = playerPos.z - p.group.position.z;
          const dP = Math.max(0.1, Math.hypot(toPx, toPz));
          p.group.rotation.y = Math.atan2(toPx, toPz);

          if (p.attitude === 'brawler') {
            if (dP > 2.0) {
              p.group.position.x += (toPx / dP) * 4.6 * dt;
              p.group.position.z += (toPz / dP) * 4.6 * dt;
              p.group.position.y = getDriveHeight(p.group.position.x, p.group.position.z) + 0.14;
            } else if (p.combatCooldown <= 0) {
              p.combatCooldown = 1.05;
              playerTookDamage += 6;
              audio?.playPunch(false);
            }
            continue;
          } else if (p.attitude === 'gang') {
            if (dP > 26) {
              p.group.position.x += (toPx / dP) * 3.6 * dt;
              p.group.position.z += (toPz / dP) * 3.6 * dt;
              p.group.position.y = getDriveHeight(p.group.position.x, p.group.position.z) + 0.14;
            } else if (p.combatCooldown <= 0 && dP < 42) {
              p.combatCooldown = 1.25 + Math.random() * 0.55;
              enemyShotFired = true;
              const muzzle = new THREE.Vector3(p.group.position.x, p.group.position.y + 1.25, p.group.position.z);
              const target = new THREE.Vector3(
                playerPos.x + (Math.random() - 0.5) * 1.4,
                playerPos.y + 1.15,
                playerPos.z + (Math.random() - 0.5) * 1.4
              );
              const shotDir = target.clone().sub(muzzle).normalize();
              vfx?.emitMuzzleFlash(muzzle, shotDir, 0.75);
              vfx?.emitTracer(muzzle, target, 0xff7b29, 0.08);
              audio?.playGunshot('pistol', Math.max(0.15, 1 - dP / 52));
              if (Math.random() < 0.45) playerTookDamage += 5;
            }
            continue;
          }
        }

        if (alarmed) {
          if (!p.paused && p.walkAction && p.idleAction) {
            p.walkAction.fadeOut(0.15);
            p.idleAction.reset().fadeIn(0.15).play();
            p.paused = true;
          }
          // Face away/toward car cautiously
          const awayAngle = Math.atan2(p.group.position.x - playerPos.x, p.group.position.z - playerPos.z);
          p.group.rotation.y = awayAngle;
        } else {
          if (p.paused && p.walkAction && p.idleAction) {
            p.idleAction.fadeOut(0.15);
            p.walkAction.reset().fadeIn(0.15).play();
            p.paused = false;
          }
          const target = p.waypoints[p.wpIndex];
          tmpPos.subVectors(target, p.group.position);
          tmpPos.y = 0;
          const dist = tmpPos.length();
          if (dist < 0.8) {
            p.wpIndex = (p.wpIndex + 1) % p.waypoints.length;
          } else {
            tmpPos.normalize();
            p.group.position.x += tmpPos.x * p.speed * dt;
            p.group.position.z += tmpPos.z * p.speed * dt;
            p.group.position.y = getDriveHeight(p.group.position.x, p.group.position.z) + 0.14;
            p.group.rotation.y = Math.atan2(tmpPos.x, tmpPos.z);
          }
        }
      }

      // D. Wildlife (Horses + Soaring Storks)
      for (const a of animals) {
        const dA = Math.hypot(playerPos.x - a.group.position.x, playerPos.z - a.group.position.z);
        a.group.visible = dA < 220;
        if (a.mixer && a.group.visible) a.mixer.update(dt);
        a.angle += a.speed * dt;
        const ax = a.center.x + Math.cos(a.angle) * a.radius;
        const az = a.center.z + Math.sin(a.angle) * a.radius;
        const nextAx = a.center.x + Math.cos(a.angle + 0.08) * a.radius;
        const nextAz = a.center.z + Math.sin(a.angle + 0.08) * a.radius;
        if (a.kind === 'horse') {
          const ay = Math.max(WATER_LEVEL + 0.5, getTerrainHeight(ax, az));
          a.group.position.set(ax, ay, az);
          a.group.rotation.y = Math.atan2(nextAx - ax, nextAz - az);
        } else {
          const sy = a.altitude + Math.sin(time * 1.4 + a.angle) * 2.5;
          a.group.position.set(ax, sy, az);
          a.group.rotation.y = Math.atan2(nextAx - ax, nextAz - az);
        }
      }

      return {
        playerHitPedestrian,
        playerHitTraffic,
        nearMissCount,
        nearestCopDist,
        playerTookDamage,
        enemyShotFired,
      };
    },
    getAudioEmitters() {
      const list: SpatialAudioEmitter[] = [];
      for (const ag of traffic) {
        list.push({
          x: ag.vehicle.pos.x,
          y: ag.vehicle.pos.y,
          z: ag.vehicle.pos.z,
          kind: ag.vehicle.sirenActive ? 'siren' : 'traffic',
          speed: Math.abs(ag.vehicle.speed),
        });
      }
      for (const p of pedestrians) {
        list.push({
          x: p.group.position.x,
          y: p.group.position.y,
          z: p.group.position.z,
          kind: 'pedestrian',
        });
      }
      for (const a of animals) {
        if (a.kind === 'stork') {
          list.push({
            x: a.group.position.x,
            y: a.group.position.y,
            z: a.group.position.z,
            kind: 'stork',
          });
        }
      }
      return list;
    },
  };
}
