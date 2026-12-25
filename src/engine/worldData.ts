import * as THREE from 'three';
import { fastFbm2D, ridgedFbm2D, warpedFbm2D } from './fastNoise';

export const WORLD_SIZE = 1400;
export const WORLD_HALF = WORLD_SIZE / 2;
export const WATER_LEVEL = 0.0;

export type RegionId = 'downtown' | 'harbor' | 'alpine' | 'sakura';

export interface RoadNode {
  id: string;
  x: number;
  z: number;
  y?: number; // optional fixed elevation (e.g. bridge or mountain pass)
}

export interface RoadSegment {
  a: string;
  b: string;
  width: number;
  isBridge?: boolean;
  isHighway?: boolean;
}

export interface Landmark {
  id: string;
  name: string;
  region: RegionId;
  x: number;
  z: number;
  color: string;
  desc: string;
}

export interface BuildingCollider {
  x: number;
  z: number;
  halfW: number;
  halfD: number;
  height: number;
}

// Road Graph: Interconnected city grid + Alpine highway + Coastal bridge + Sakura Festival loop
export const ROAD_NODES: Record<string, RoadNode> = {
  // Downtown Grid (4x4 intersections)
  d00: { id: 'd00', x: -180, z: -180, y: 2.6 },
  d10: { id: 'd10', x: -60, z: -180, y: 2.6 },
  d20: { id: 'd20', x: 60, z: -180, y: 2.6 },
  d30: { id: 'd30', x: 170, z: -180, y: 2.6 },

  d01: { id: 'd01', x: -180, z: -60, y: 2.6 },
  d11: { id: 'd11', x: -60, z: -60, y: 2.6 },
  d21: { id: 'd21', x: 60, z: -60, y: 2.6 },
  d31: { id: 'd31', x: 170, z: -60, y: 2.6 },

  d02: { id: 'd02', x: -180, z: 60, y: 2.6 },
  d12: { id: 'd12', x: -60, z: 60, y: 2.6 },
  d22: { id: 'd22', x: 60, z: 60, y: 2.6 },
  d32: { id: 'd32', x: 170, z: 60, y: 2.6 },

  d03: { id: 'd03', x: -180, z: 170, y: 2.6 },
  d13: { id: 'd13', x: -60, z: 170, y: 2.6 },
  d23: { id: 'd23', x: 60, z: 170, y: 2.6 },
  d33: { id: 'd33', x: 170, z: 170, y: 2.6 },

  // Coastal Harbor & Lagoon Bridge
  h1: { id: 'h1', x: 290, z: -180, y: 2.8 },
  h2: { id: 'h2', x: 430, z: -150, y: 7.2 }, // Bridge crest over lagoon
  h3: { id: 'h3', x: 520, z: -20, y: 2.4 },
  h4: { id: 'h4', x: 470, z: 150, y: 2.4 },
  h5: { id: 'h5', x: 310, z: 170, y: 2.8 },
  h6: { id: 'h6', x: 310, z: -60, y: 2.8 },

  // Alpine Canyon & Summit Ridge Highway
  a1: { id: 'a1', x: -300, z: -180, y: 5.5 },
  a2: { id: 'a2', x: -450, z: -240, y: 11.5 },
  a3: { id: 'a3', x: -510, z: -390, y: 17.5 },
  a4: { id: 'a4', x: -380, z: -480, y: 22.0 }, // Summit Lodge plateau
  a5: { id: 'a5', x: -220, z: -420, y: 13.0 },
  a6: { id: 'a6', x: -180, z: -310, y: 6.8 },
  a7: { id: 'a7', x: -380, z: -60, y: 4.8 },
  a8: { id: 'a8', x: -480, z: 80, y: 7.0 },

  // Sakura Heritage Festival Valley Loop
  s1: { id: 's1', x: -180, z: 310, y: 3.8 },
  s2: { id: 's2', x: -340, z: 360, y: 6.2 },
  s3: { id: 's3', x: -250, z: 490, y: 7.5 },
  s4: { id: 's4', x: -60, z: 470, y: 5.0 }, // Festival Grand Plaza
  s5: { id: 's5', x: 140, z: 460, y: 4.2 },
  s6: { id: 's6', x: 260, z: 330, y: 3.2 },
  s7: { id: 's7', x: 60, z: 310, y: 3.4 },
};

export const ROAD_SEGMENTS: RoadSegment[] = [
  // Downtown horizontal
  { a: 'd00', b: 'd10', width: 15 },
  { a: 'd10', b: 'd20', width: 15 },
  { a: 'd20', b: 'd30', width: 15 },
  { a: 'd01', b: 'd11', width: 15 },
  { a: 'd11', b: 'd21', width: 15 },
  { a: 'd21', b: 'd31', width: 15 },
  { a: 'd02', b: 'd12', width: 15 },
  { a: 'd12', b: 'd22', width: 15 },
  { a: 'd22', b: 'd32', width: 15 },
  { a: 'd03', b: 'd13', width: 15 },
  { a: 'd13', b: 'd23', width: 15 },
  { a: 'd23', b: 'd33', width: 15 },

  // Downtown vertical
  { a: 'd00', b: 'd01', width: 15 },
  { a: 'd01', b: 'd02', width: 15 },
  { a: 'd02', b: 'd03', width: 15 },
  { a: 'd10', b: 'd11', width: 15 },
  { a: 'd11', b: 'd12', width: 15 },
  { a: 'd12', b: 'd13', width: 15 },
  { a: 'd20', b: 'd21', width: 15 },
  { a: 'd21', b: 'd22', width: 15 },
  { a: 'd22', b: 'd23', width: 15 },
  { a: 'd30', b: 'd31', width: 15 },
  { a: 'd31', b: 'd32', width: 15 },
  { a: 'd32', b: 'd33', width: 15 },

  // Harbor coastal loop & lagoon bridge
  { a: 'd30', b: 'h1', width: 14, isHighway: true },
  { a: 'h1', b: 'h2', width: 14, isBridge: true, isHighway: true },
  { a: 'h2', b: 'h3', width: 14, isBridge: true, isHighway: true },
  { a: 'h3', b: 'h4', width: 14, isHighway: true },
  { a: 'h4', b: 'h5', width: 14, isHighway: true },
  { a: 'h5', b: 'd33', width: 14, isHighway: true },
  { a: 'd31', b: 'h6', width: 13 },
  { a: 'h6', b: 'h1', width: 13 },
  { a: 'h6', b: 'h5', width: 13 },

  // Alpine Canyon highway
  { a: 'd00', b: 'a1', width: 14, isHighway: true },
  { a: 'a1', b: 'a2', width: 14, isHighway: true },
  { a: 'a2', b: 'a3', width: 14, isHighway: true },
  { a: 'a3', b: 'a4', width: 14, isHighway: true },
  { a: 'a4', b: 'a5', width: 14, isHighway: true },
  { a: 'a5', b: 'a6', width: 14, isHighway: true },
  { a: 'a6', b: 'd00', width: 14, isHighway: true },
  { a: 'd01', b: 'a7', width: 13 },
  { a: 'a7', b: 'a1', width: 13 },
  { a: 'a7', b: 'a8', width: 13 },
  { a: 'a8', b: 's2', width: 13, isHighway: true },

  // Sakura Festival Valley loop
  { a: 'd03', b: 's1', width: 14 },
  { a: 's1', b: 's2', width: 14 },
  { a: 's2', b: 's3', width: 14 },
  { a: 's3', b: 's4', width: 16 },
  { a: 's4', b: 's5', width: 16 },
  { a: 's5', b: 's6', width: 14 },
  { a: 's6', b: 'h5', width: 14, isHighway: true },
  { a: 's6', b: 'd33', width: 14 },
  { a: 'd23', b: 's7', width: 14 },
  { a: 's7', b: 's4', width: 14 },
  { a: 's7', b: 's1', width: 14 },
];

export interface ServiceStation {
  id: string;
  name: string;
  x: number;
  z: number;
  y: number;
  rotY: number;
  type: 'gas' | 'dealership' | 'parking';
}

export const SERVICE_STATIONS: ServiceStation[] = [
  { id: 'gas-downtown', name: 'Apex Shell Station', x: -120, z: 205, y: 2.6, rotY: 0, type: 'gas' },
  { id: 'gas-harbor', name: 'Bayfront Fuel & Service', x: 310, z: 120, y: 2.8, rotY: Math.PI / 2, type: 'gas' },
  { id: 'gas-alpine', name: 'Summit Pit Stop', x: -255, z: -155, y: 4.4, rotY: 0.4, type: 'gas' },
  { id: 'dealership-1', name: 'Horizon Prestige Motors', x: 115, z: 205, y: 2.6, rotY: 0, type: 'dealership' },
  { id: 'parking-plaza', name: 'Metro Central Parking', x: -215, z: 0, y: 2.6, rotY: Math.PI / 2, type: 'parking' },
  { id: 'parking-harbor', name: 'Boardwalk Marina Lot', x: 470, z: 105, y: 2.4, rotY: 0, type: 'parking' },
];

export const TRAFFIC_SIGNAL_NODES = [
  'd00', 'd10', 'd20', 'd30',
  'd01', 'd11', 'd21', 'd31',
  'd02', 'd12', 'd22', 'd32',
  'd03', 'd13', 'd23', 'd33',
];

export const LANDMARKS: Landmark[] = [
  {
    id: 'downtown-plaza',
    name: 'Neon Bayfront Plaza',
    region: 'downtown',
    x: 0,
    z: 0,
    color: '#38bdf8',
    desc: 'Skyscraper core, neon billboards & central taxi hub',
  },
  {
    id: 'summit-lodge',
    name: 'Alpine Summit Lodge',
    region: 'alpine',
    x: -380,
    z: -480,
    color: '#a78bfa',
    desc: 'High-altitude mountain pass & canyon drift apex',
  },
  {
    id: 'lagoon-bridge',
    name: 'Coral Lagoon Causeway',
    region: 'harbor',
    x: 430,
    z: -150,
    color: '#2dd4bf',
    desc: 'Planar-reflected ocean bay, caustic shallows & lighthouse',
  },
  {
    id: 'harbor-lighthouse',
    name: 'Harbor Lighthouse Pier',
    region: 'harbor',
    x: 520,
    z: -20,
    color: '#fbbf24',
    desc: 'Coastal boardwalk, fishing boats & safe house dock',
  },
  {
    id: 'sakura-shrine',
    name: 'Sakura Festival Plaza',
    region: 'sakura',
    x: -60,
    z: 470,
    color: '#f472b6',
    desc: 'Torii gates, glowing paper lanterns & fireworks valley',
  },
];

// Fast adjacency list for AI traffic & police pathfinding
export const ROAD_ADJACENCY: Record<string, string[]> = {};
for (const key of Object.keys(ROAD_NODES)) ROAD_ADJACENCY[key] = [];
for (const seg of ROAD_SEGMENTS) {
  ROAD_ADJACENCY[seg.a].push(seg.b);
  ROAD_ADJACENCY[seg.b].push(seg.a);
}

export function getRegionAt(x: number, z: number): RegionId {
  if (x > 215) return 'harbor';
  if (x < -215 || (x < -100 && z < -220)) return 'alpine';
  if (z > 215) return 'sakura';
  return 'downtown';
}

export function getRegionDisplayName(r: RegionId): string {
  switch (r) {
    case 'downtown':
      return 'Neon Bayfront Downtown';
    case 'harbor':
      return 'Coral Lagoon & Harbor';
    case 'alpine':
      return 'Alpine Canyon & Summit';
    case 'sakura':
      return 'Sakura Festival Valley';
  }
}

function closestPointOnSegment2D(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number
): { t: number; distSq: number } {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-5) {
    const ddx = px - ax;
    const ddz = pz - az;
    return { t: 0, distSq: ddx * ddx + ddz * ddz };
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / lenSq));
  const cx = ax + dx * t;
  const cz = az + dz * t;
  const ddx = px - cx;
  const ddz = pz - cz;
  return { t, distSq: ddx * ddx + ddz * ddz };
}

/**
 * Natural base terrain height before road flattening.
 */
function getNaturalTerrainHeight(x: number, z: number): number {
  // City plateau center
  const cityMaskX = Math.max(0, 1 - Math.max(0, Math.abs(x) - 185) / 110);
  const cityMaskZ = Math.max(0, 1 - Math.max(0, Math.abs(z) - 185) / 110);
  const cityMask = cityMaskX * cityMaskZ;

  // Coastal harbor & lagoon depression on the east (x > 240)
  const harborT = Math.max(0, Math.min(1, (x - 210) / 170));
  const lagoonChannel = Math.exp(-Math.pow((x - 410) / 115, 2)) * Math.exp(-Math.pow((z + 60) / 260, 2));
  const oceanDrop = harborT * (fastFbm2D(x * 0.004, z * 0.004, 3, 99) * 3.5 - 3.6) - lagoonChannel * 4.5;

  // Alpine mountains on northwest (x < -190, z < 100) using FastNoise ridged multifractal
  const alpineWeight =
    Math.max(0, Math.min(1, (-x - 170) / 260)) *
    Math.max(0, Math.min(1, (-z + 180) / 360));
  const ridge = ridgedFbm2D(x * 0.0028, z * 0.0028, 4, 404);
  const mountain = alpineWeight * (18 + ridge * 46);

  // Gentle rolling hills in Sakura Valley (z > 200) using domain-warped FBM
  const sakuraWeight = Math.max(0, Math.min(1, (z - 200) / 240)) * (1 - harborT * 0.8);
  const sakuraHills = sakuraWeight * (3.5 + warpedFbm2D(x * 0.0045, z * 0.0045, 3, 707, 0.45) * 12);

  // Edge world rim mountains so player stays naturally inside the valley
  const edgeDist = Math.max(Math.abs(x), Math.abs(z));
  const rim = Math.max(0, (edgeDist - 600) / 100) * 26;

  const base = 2.6 + oceanDrop + mountain + sakuraHills + rim;
  return base * (1 - cityMask) + 2.6 * cityMask;
}

export interface RoadQueryResult {
  onRoad: boolean;
  onBridge: boolean;
  roadY: number;
  blend: number; // 0 = off road, 1 = strictly on road surface
  distToRoad: number;
}

export function queryRoadAt(x: number, z: number): RoadQueryResult {
  let bestDistSq = Infinity;
  let bestY = 2.6;
  let bestWidth = 14;
  let bestBridge = false;

  for (let i = 0; i < ROAD_SEGMENTS.length; i++) {
    const seg = ROAD_SEGMENTS[i];
    const a = ROAD_NODES[seg.a];
    const b = ROAD_NODES[seg.b];
    // Quick AABB reject
    const minX = Math.min(a.x, b.x) - 32;
    const maxX = Math.max(a.x, b.x) + 32;
    const minZ = Math.min(a.z, b.z) - 32;
    const maxZ = Math.max(a.z, b.z) + 32;
    if (x < minX || x > maxX || z < minZ || z > maxZ) continue;

    const { t, distSq } = closestPointOnSegment2D(x, z, a.x, a.z, b.x, b.z);
    if (distSq < bestDistSq) {
      bestDistSq = distSq;
      const ya = a.y ?? 2.6;
      const yb = b.y ?? 2.6;
      // Smooth hermite interpolation along road slope
      const smoothT = t * t * (3 - 2 * t);
      bestY = ya + (yb - ya) * smoothT;
      bestWidth = seg.width;
      bestBridge = Boolean(seg.isBridge);
    }
  }

  const dist = Math.sqrt(bestDistSq);
  const halfW = bestWidth * 0.5;
  const shoulder = halfW + 10.0;
  const blend = dist <= halfW ? 1.0 : dist >= shoulder ? 0.0 : 1.0 - (dist - halfW) / (shoulder - halfW);
  const smoothBlend = blend * blend * (3 - 2 * blend);

  return {
    onRoad: dist <= halfW + 0.5,
    onBridge: bestBridge && dist <= halfW + 1.5,
    roadY: bestY,
    blend: smoothBlend,
    distToRoad: dist,
  };
}

/**
 * Exact height used for terrain mesh AND vehicle/pedestrian ground contact!
 * Note: For bridges, terrain underneath stays submerged in the lagoon while
 * getDriveHeight(x, z) returns the bridge deck elevation!
 */
export function getTerrainHeight(x: number, z: number): number {
  const nat = getNaturalTerrainHeight(x, z);
  const rq = queryRoadAt(x, z);
  if (rq.onBridge) {
    // Keep lagoon bed below water under the bridge
    return Math.min(nat, -2.5);
  }
  return nat * (1 - rq.blend) + rq.roadY * rq.blend;
}

/**
 * Driveable surface height (accounts for elevated bridge deck over water).
 */
export function getDriveHeight(x: number, z: number): number {
  const rq = queryRoadAt(x, z);
  if (rq.onBridge) {
    return rq.roadY;
  }
  return getTerrainHeight(x, z);
}

export function getTerrainNormal(x: number, z: number, out = new THREE.Vector3()): THREE.Vector3 {
  const e = 1.0;
  const hL = getDriveHeight(x - e, z);
  const hR = getDriveHeight(x + e, z);
  const hD = getDriveHeight(x, z - e);
  const hU = getDriveHeight(x, z + e);
  return out.set(hL - hR, 2 * e, hD - hU).normalize();
}
