import * as THREE from 'three';
import { fastFbm2D, ridgedFbm2D, warpedFbm2D } from './fastNoise';

// Massive 3600m x 3600m (12.96 km²) open-world continent — 6.6x the original map area!
export const WORLD_SIZE = 3600;
export const WORLD_HALF = WORLD_SIZE / 2;
export const WATER_LEVEL = 0.0;

export type RegionId =
  | 'downtown'
  | 'coast'
  | 'harbor'
  | 'alpine'
  | 'canyon'
  | 'sakura'
  | 'redwood'
  | 'riviera';

export interface RoadNode {
  id: string;
  x: number;
  z: number;
  y?: number;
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

/**
 * Interconnected 6-Region Open-World Road Graph:
 * - Downtown Financial Core (4x4 boulevard grid, LA / Midtown inspired)
 * - Grand Ring Expressway (high-speed perimeter loop for 320+ km/h runs)
 * - Pacific Coast Beach & Pier (Santa Monica / Miami inspired + Twin Arch Bridges)
 * - Harbor Port & Industrial Docks (Long Beach container port)
 * - Alpine Mountain Switchbacks (Stelvio / Mt. Chiliad inspired climbing to 62m!)
 * - Red Rock Desert Canyon (Route 66 / Monument Valley straightaways & mesas)
 * - Sakura Heritage Valley (Kyoto rolling hills, Pagoda & Torii avenue)
 */
export const ROAD_NODES: Record<string, RoadNode> = {
  // === Downtown 4x4 Grid (y = 3.0m clean elevated plateau above sea level) ===
  d00: { id: 'd00', x: -180, z: -180, y: 3.0 },
  d10: { id: 'd10', x: -60, z: -180, y: 3.0 },
  d20: { id: 'd20', x: 60, z: -180, y: 3.0 },
  d30: { id: 'd30', x: 180, z: -180, y: 3.0 },

  d01: { id: 'd01', x: -180, z: -60, y: 3.0 },
  d11: { id: 'd11', x: -60, z: -60, y: 3.0 },
  d21: { id: 'd21', x: 60, z: -60, y: 3.0 },
  d31: { id: 'd31', x: 180, z: -60, y: 3.0 },

  d02: { id: 'd02', x: -180, z: 60, y: 3.0 },
  d12: { id: 'd12', x: -60, z: 60, y: 3.0 },
  d22: { id: 'd22', x: 60, z: 60, y: 3.0 },
  d32: { id: 'd32', x: 180, z: 60, y: 3.0 },

  d03: { id: 'd03', x: -180, z: 180, y: 3.0 },
  d13: { id: 'd13', x: -60, z: 180, y: 3.0 },
  d23: { id: 'd23', x: 60, z: 180, y: 3.0 },
  d33: { id: 'd33', x: 180, z: 180, y: 3.0 },

  // === East: Harbor Port & Pacific Coast Lagoon Bridges ===
  h1: { id: 'h1', x: 380, z: -180, y: 3.4 },
  h2: { id: 'h2', x: 620, z: -180, y: 12.5 }, // High suspension/arch bridge crest over lagoon
  h3: { id: 'h3', x: 860, z: -110, y: 3.2 },  // Coastal Island North
  h4: { id: 'h4', x: 960, z: 140, y: 3.0 },   // Santa Monica Style Pier Head
  h5: { id: 'h5', x: 800, z: 420, y: 3.2 },   // South Beach Causeway East
  h6: { id: 'h6', x: 540, z: 420, y: 10.5 },  // South Lagoon Bridge crest
  h7: { id: 'h7', x: 340, z: 180, y: 3.2 },   // Harbor Container Docks
  h8: { id: 'h8', x: 340, z: -60, y: 3.2 },   // Harbor North Entry
  h9: { id: 'h9', x: 840, z: -480, y: 4.5 },  // North Coastal Cliff Highway
  h10: { id: 'h10', x: 560, z: -680, y: 7.5 }, // Bayfront Overlook

  // === North-West: Alpine Mountain Pass & Summit Observatory ===
  a1: { id: 'a1', x: -380, z: -220, y: 7.5 },
  a2: { id: 'a2', x: -640, z: -320, y: 16.0 },
  a3: { id: 'a3', x: -880, z: -520, y: 28.0 },
  a4: { id: 'a4', x: -720, z: -840, y: 42.0 },
  a5: { id: 'a5', x: -420, z: -920, y: 58.0 }, // Alpine Summit Observatory Plateau!
  a6: { id: 'a6', x: -120, z: -820, y: 34.0 },
  a7: { id: 'a7', x: 160, z: -760, y: 14.0 },
  a8: { id: 'a8', x: -180, z: -460, y: 10.5 },

  // === South-West: Red Rock Desert Canyon (High-Speed Straightaways!) ===
  c1: { id: 'c1', x: -420, z: -40, y: 5.5 },
  c2: { id: 'c2', x: -760, z: -20, y: 8.5 },
  c3: { id: 'c3', x: -960, z: 220, y: 10.0 },
  c4: { id: 'c4', x: -940, z: 580, y: 9.0 },  // Red Rock Desert Speed Strip West
  c5: { id: 'c5', x: -620, z: 760, y: 7.5 },  // Desert Mesa Arch
  c6: { id: 'c6', x: -420, z: 420, y: 6.0 },  // Canyon Junction

  // === South / South-East: Sakura Heritage Festival Valley ===
  s1: { id: 's1', x: -180, z: 420, y: 4.5 },
  s2: { id: 's2', x: -240, z: 780, y: 7.8 },
  s3: { id: 's3', x: -40, z: 860, y: 9.2 },   // Sakura Pagoda Sanctuary
  s4: { id: 's4', x: 260, z: 820, y: 7.0 },
  s5: { id: 's5', x: 520, z: 680, y: 4.8 },
  s6: { id: 's6', x: 180, z: 420, y: 4.0 },

  // === Far North: Redwood Rainforest Sanctuary (dense towering pines!) ===
  r1: { id: 'r1', x: 380, z: -1020, y: 12.0 },
  r2: { id: 'r2', x: -80, z: -1280, y: 22.0 },
  r3: { id: 'r3', x: -580, z: -1260, y: 34.0 },
  r4: { id: 'r4', x: 760, z: -980, y: 8.5 },

  // === Far South-West: Riviera Cliffside Hairpins ===
  v1: { id: 'v1', x: -1260, z: 420, y: 14.0 },
  v2: { id: 'v2', x: -1240, z: 920, y: 16.5 },
  v3: { id: 'v3', x: -780, z: 1180, y: 11.5 },
  v4: { id: 'v4', x: -260, z: 1180, y: 8.0 },
};

export const ROAD_SEGMENTS: RoadSegment[] = [
  // Downtown Grid horizontal
  { a: 'd00', b: 'd10', width: 16 },
  { a: 'd10', b: 'd20', width: 16 },
  { a: 'd20', b: 'd30', width: 16 },
  { a: 'd01', b: 'd11', width: 16 },
  { a: 'd11', b: 'd21', width: 16 },
  { a: 'd21', b: 'd31', width: 16 },
  { a: 'd02', b: 'd12', width: 16 },
  { a: 'd12', b: 'd22', width: 16 },
  { a: 'd22', b: 'd32', width: 16 },
  { a: 'd03', b: 'd13', width: 16 },
  { a: 'd13', b: 'd23', width: 16 },
  { a: 'd23', b: 'd33', width: 16 },

  // Downtown Grid vertical
  { a: 'd00', b: 'd01', width: 16 },
  { a: 'd01', b: 'd02', width: 16 },
  { a: 'd02', b: 'd03', width: 16 },
  { a: 'd10', b: 'd11', width: 16 },
  { a: 'd11', b: 'd12', width: 16 },
  { a: 'd12', b: 'd13', width: 16 },
  { a: 'd20', b: 'd21', width: 16 },
  { a: 'd21', b: 'd22', width: 16 },
  { a: 'd22', b: 'd23', width: 16 },
  { a: 'd30', b: 'd31', width: 16 },
  { a: 'd31', b: 'd32', width: 16 },
  { a: 'd32', b: 'd33', width: 16 },

  // Harbor & Pacific Coast Loop + Twin Arch Bridges
  { a: 'd30', b: 'h1', width: 18, isHighway: true },
  { a: 'h1', b: 'h2', width: 18, isBridge: true, isHighway: true },
  { a: 'h2', b: 'h3', width: 18, isBridge: true, isHighway: true },
  { a: 'h3', b: 'h4', width: 18, isHighway: true },
  { a: 'h4', b: 'h5', width: 18, isHighway: true },
  { a: 'h5', b: 'h6', width: 18, isBridge: true, isHighway: true },
  { a: 'h6', b: 'h7', width: 18, isBridge: true, isHighway: true },
  { a: 'd33', b: 'h7', width: 16, isHighway: true },
  { a: 'd31', b: 'h8', width: 16 },
  { a: 'h8', b: 'h1', width: 16 },
  { a: 'h8', b: 'h7', width: 16 },
  { a: 'h3', b: 'h9', width: 18, isHighway: true },
  { a: 'h9', b: 'h10', width: 18, isHighway: true },
  { a: 'h10', b: 'a7', width: 18, isHighway: true },

  // Alpine Mountain Pass & Summit Observatory
  { a: 'd00', b: 'a1', width: 16, isHighway: true },
  { a: 'a1', b: 'a2', width: 16, isHighway: true },
  { a: 'a2', b: 'a3', width: 16, isHighway: true },
  { a: 'a3', b: 'a4', width: 16, isHighway: true },
  { a: 'a4', b: 'a5', width: 16, isHighway: true },
  { a: 'a5', b: 'a6', width: 16, isHighway: true },
  { a: 'a6', b: 'a7', width: 16, isHighway: true },
  { a: 'a7', b: 'd20', width: 16, isHighway: true },
  { a: 'd00', b: 'a8', width: 15 },
  { a: 'a8', b: 'a6', width: 15 },
  { a: 'a8', b: 'a2', width: 15 },

  // Red Rock Desert Canyon & High-Speed Straightaways
  { a: 'd01', b: 'c1', width: 16, isHighway: true },
  { a: 'c1', b: 'c2', width: 18, isHighway: true },
  { a: 'c2', b: 'c3', width: 18, isHighway: true },
  { a: 'c3', b: 'c4', width: 18, isHighway: true },
  { a: 'c4', b: 'c5', width: 18, isHighway: true },
  { a: 'c5', b: 'c6', width: 16, isHighway: true },
  { a: 'c6', b: 'c1', width: 16, isHighway: true },
  { a: 'c6', b: 'd03', width: 16 },
  { a: 'c6', b: 's1', width: 16 },
  { a: 'c2', b: 'a2', width: 16, isHighway: true },

  // Sakura Heritage Festival Valley
  { a: 'd03', b: 's1', width: 16 },
  { a: 'd33', b: 's6', width: 16 },
  { a: 's1', b: 's6', width: 16 },
  { a: 's1', b: 's2', width: 16, isHighway: true },
  { a: 's2', b: 's3', width: 18 },
  { a: 's3', b: 's4', width: 18 },
  { a: 's4', b: 's5', width: 18, isHighway: true },
  { a: 's5', b: 'h5', width: 18, isHighway: true },
  { a: 's5', b: 's6', width: 16 },
  { a: 'c5', b: 's2', width: 18, isHighway: true },

  // Redwood Rainforest Sanctuary Highway Loop
  { a: 'h10', b: 'r1', width: 18, isHighway: true },
  { a: 'r1', b: 'r2', width: 18, isHighway: true },
  { a: 'r2', b: 'r3', width: 16, isHighway: true },
  { a: 'r3', b: 'a5', width: 16, isHighway: true },
  { a: 'r1', b: 'r4', width: 16, isHighway: true },
  { a: 'r4', b: 'h9', width: 16, isHighway: true },

  // Riviera Cliffside Hairpins
  { a: 'c3', b: 'v1', width: 16, isHighway: true },
  { a: 'v1', b: 'v2', width: 16, isHighway: true },
  { a: 'v2', b: 'v3', width: 16, isHighway: true },
  { a: 'v3', b: 'v4', width: 16, isHighway: true },
  { a: 'v4', b: 's2', width: 16, isHighway: true },
  { a: 'v3', b: 'c5', width: 16 },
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
  { id: 'gas-downtown', name: 'Apex Shell Downtown', x: -120, z: 225, y: 3.0, rotY: 0, type: 'gas' },
  { id: 'gas-harbor', name: 'Port Bayfront Fuel', x: 340, z: 60, y: 3.2, rotY: Math.PI / 2, type: 'gas' },
  { id: 'gas-canyon', name: 'Route 66 Outpost Fuel', x: -720, z: 20, y: 8.2, rotY: 0.25, type: 'gas' },
  { id: 'gas-alpine', name: 'Summit Base Service', x: -340, z: -260, y: 8.2, rotY: 0.4, type: 'gas' },
  { id: 'gas-sakura', name: 'Sakura Valley Pit Stop', x: 240, z: 775, y: 6.8, rotY: 0, type: 'gas' },
  { id: 'dealership-1', name: 'Horizon Prestige Motors', x: 118, z: 225, y: 3.0, rotY: 0, type: 'dealership' },
  { id: 'parking-plaza', name: 'Metro Central Parking', x: -235, z: 0, y: 3.0, rotY: Math.PI / 2, type: 'parking' },
  { id: 'parking-pier', name: 'Pacific Pier Marina Lot', x: 910, z: 140, y: 3.0, rotY: Math.PI / 2, type: 'parking' },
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
    name: 'Downtown Financial Plaza',
    region: 'downtown',
    x: 0,
    z: 0,
    color: '#38bdf8',
    desc: 'Skyscraper core, central fountain & boulevard grid',
  },
  {
    id: 'pacific-pier',
    name: 'Pacific Coast Pier & Beach',
    region: 'coast',
    x: 960,
    z: 140,
    color: '#2dd4bf',
    desc: 'Ocean boardwalk, sandy beaches, lighthouse & yachts',
  },
  {
    id: 'north-bridge',
    name: 'Golden Lagoon Arch Bridge',
    region: 'coast',
    x: 620,
    z: -180,
    color: '#0ea5e9',
    desc: 'High-arch expressway spanning the turquoise lagoon',
  },
  {
    id: 'harbor-docks',
    name: 'Long Beach Container Port',
    region: 'harbor',
    x: 340,
    z: -60,
    color: '#fbbf24',
    desc: 'Industrial shipping yards, warehouses & logistics loop',
  },
  {
    id: 'alpine-summit',
    name: 'Alpine Summit Observatory',
    region: 'alpine',
    x: -420,
    z: -920,
    color: '#a78bfa',
    desc: '58m snow-lined mountain peak & panoramic switchbacks',
  },
  {
    id: 'canyon-arch',
    name: 'Red Rock Desert Canyon',
    region: 'canyon',
    x: -620,
    z: 760,
    color: '#f97316',
    desc: 'Terracotta mesas & 320 km/h desert expressway straight',
  },
  {
    id: 'cliff-overlook',
    name: 'Bayfront Cliff Highway',
    region: 'coast',
    x: 840,
    z: -480,
    color: '#22d3ee',
    desc: 'Sweeping oceanfront cliffside coastal highway',
  },
  {
    id: 'sakura-shrine',
    name: 'Sakura Heritage Sanctuary',
    region: 'sakura',
    x: -40,
    z: 860,
    color: '#f472b6',
    desc: '4-tier crimson pagoda, Torii gates & lantern promenade',
  },
  {
    id: 'redwood-forest',
    name: 'Redwood Rainforest Loop',
    region: 'redwood',
    x: -80,
    z: -1280,
    color: '#22c55e',
    desc: 'Dense evergreen pine sanctuary & sweeping woodland curves',
  },
  {
    id: 'riviera-cliffs',
    name: 'Riviera Cliffside Hairpins',
    region: 'riviera',
    x: -1240,
    z: 920,
    color: '#f59e0b',
    desc: 'High-speed panoramic outer ridge above the canyon floor',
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
  if (z < -950 && x < 850) return 'redwood';
  if (x < -980 && z > 200) return 'riviera';
  if (z > 1020 && x < -100) return 'riviera';
  if (x > 460) return 'coast';
  if (x > 240 && z > -260 && z < 260) return 'harbor';
  if (z < -260 && x < 240) return 'alpine';
  if (x < -280 && z >= -260 && z < 700) return 'canyon';
  if (z >= 260) return 'sakura';
  return 'downtown';
}

export function getRegionDisplayName(r: RegionId): string {
  switch (r) {
    case 'downtown':
      return 'Downtown Metro Core';
    case 'coast':
      return 'Pacific Coast & Lagoon';
    case 'harbor':
      return 'Long Beach Harbor Port';
    case 'alpine':
      return 'Alpine Summit Peaks';
    case 'canyon':
      return 'Red Rock Desert Canyon';
    case 'sakura':
      return 'Sakura Heritage Valley';
    case 'redwood':
      return 'Redwood Rainforest';
    case 'riviera':
      return 'Riviera Cliffside';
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
 * Multi-biome real-world-inspired terrain elevation across 2800m x 2800m:
 * - Flat elevated urban plateau for Downtown
 * - Deep ocean bay & lagoon channel on the East under the Twin Arch Bridges
 * - Dramatic 135m Alpine snow-capped range in the Northwest
 * - Sculpted Red Rock desert mesas in the Southwest
 * - Soft rolling jade hills in the South Sakura Valley
 * - Natural surrounding mountain/ocean horizon framing
 */
function getNaturalTerrainHeight(x: number, z: number): number {
  // 1. Flat urban plateau center (Downtown + Harbor apron)
  const cityMaskX = Math.max(0, 1 - Math.max(0, Math.abs(x) - 215) / 150);
  const cityMaskZ = Math.max(0, 1 - Math.max(0, Math.abs(z) - 215) / 150);
  const cityMask = cityMaskX * cityMaskZ;

  // 2. Pacific Ocean & Coral Lagoon Channel (starts smoothly EAST of Harbor Port so h1/h7/h8 sit on solid mainland!)
  const coastT = Math.max(0, Math.min(1, (x - 450) / 240));
  const lagoonChannel =
    Math.exp(-Math.pow((x - 640) / 175, 2)) *
    Math.exp(-Math.pow((z - 100) / 560, 2));
  // Barrier coastal island around x = 880..1080
  const islandMask =
    Math.exp(-Math.pow((x - 950) / 195, 2)) *
    Math.exp(-Math.pow((z - 100) / 500, 2));
  const oceanDrop =
    coastT * (fastFbm2D(x * 0.0022, z * 0.0022, 3, 99) * 4.5 - 5.6) -
    lagoonChannel * 10.5 +
    islandMask * 7.6;

  // 3. Dramatic Northwest Alpine Range (peaks rising to 110–135m!)
  const alpineWeight =
    Math.max(0, Math.min(1, (-x - 160) / 420)) *
    Math.max(0, Math.min(1, (-z - 140) / 440));
  const alpineRidge = ridgedFbm2D(x * 0.0017, z * 0.0017, 4, 404);
  const alpineSecondary = ridgedFbm2D(x * 0.0038 + 4.1, z * 0.0038 - 2.3, 3, 811);
  const mountain = alpineWeight * (24 + alpineRidge * 82 + alpineSecondary * 28);

  // North ridge extension for continuous mountain skyline behind Downtown
  const northSkyline =
    Math.max(0, Math.min(1, (-z - 620) / 460)) *
    Math.max(0, 1 - Math.max(0, x - 360) / 420) *
    (12 + ridgedFbm2D(x * 0.002, z * 0.002, 3, 509) * 62);

  // 4. Southwest Red Rock Desert Mesas (terraced flat-topped sandstone buttes)
  const canyonWeight =
    Math.max(0, Math.min(1, (-x - 320) / 360)) *
    Math.max(0, Math.min(1, (z + 160) / 360)) *
    Math.max(0, 1 - Math.max(0, z - 840) / 320);
  const rawMesa = fastFbm2D(x * 0.0024, z * 0.0024, 3, 612);
  // Step noise for authentic desert mesa plateaus!
  const terracedMesa = Math.floor(rawMesa * 4) / 4 + Math.pow((rawMesa * 4) % 1, 2.2) / 4;
  const canyon = canyonWeight * (4.5 + terracedMesa * 34);

  // 5. Rolling Sakura Heritage Valley Hills (South)
  const sakuraWeight =
    Math.max(0, Math.min(1, (z - 280) / 380)) *
    (1 - coastT * 0.82) *
    (1 - canyonWeight * 0.65);
  const sakuraHills =
    sakuraWeight * (3.5 + warpedFbm2D(x * 0.0028, z * 0.0028, 3, 707, 0.5) * 18);

  // 6. World edge rim mountains (west/north/south) keeping ocean open on the east
  const westRim = Math.max(0, (-x - 1120) / 280) * 68;
  const northRim = Math.max(0, (-z - 1120) / 280) * 62;
  const southRim = Math.max(0, (z - 1120) / 280) * 44;

  const base = 3.0 + oceanDrop + mountain + northSkyline + canyon + sakuraHills + westRim + northRim + southRim;
  return base * (1 - cityMask) + 3.0 * cityMask;
}

export interface RoadQueryResult {
  onRoad: boolean;
  onBridge: boolean;
  roadY: number;
  blend: number;
  distToRoad: number;
}

export function queryRoadAt(x: number, z: number): RoadQueryResult {
  let bestDistSq = Infinity;
  let bestY = 3.0;
  let bestWidth = 16;
  let bestBridge = false;

  for (let i = 0; i < ROAD_SEGMENTS.length; i++) {
    const seg = ROAD_SEGMENTS[i];
    const a = ROAD_NODES[seg.a];
    const b = ROAD_NODES[seg.b];
    const minX = Math.min(a.x, b.x) - 48;
    const maxX = Math.max(a.x, b.x) + 48;
    const minZ = Math.min(a.z, b.z) - 48;
    const maxZ = Math.max(a.z, b.z) + 48;
    if (x < minX || x > maxX || z < minZ || z > maxZ) continue;

    const { t, distSq } = closestPointOnSegment2D(x, z, a.x, a.z, b.x, b.z);
    if (distSq < bestDistSq) {
      bestDistSq = distSq;
      const ya = a.y ?? 3.0;
      const yb = b.y ?? 3.0;
      const smoothT = t * t * (3 - 2 * t);
      bestY = ya + (yb - ya) * smoothT;
      bestWidth = seg.width;
      bestBridge = Boolean(seg.isBridge);
    }
  }

  const dist = Math.sqrt(bestDistSq);
  const halfW = bestWidth * 0.5;
  const shoulder = halfW + 18.0;
  const blend = dist <= halfW + 1.0 ? 1.0 : dist >= shoulder ? 0.0 : 1.0 - (dist - (halfW + 1.0)) / (shoulder - (halfW + 1.0));
  const smoothBlend = blend * blend * (3 - 2 * blend);

  return {
    onRoad: dist <= halfW + 1.0,
    onBridge: bestBridge && dist <= halfW + 2.2,
    roadY: bestY,
    blend: smoothBlend,
    distToRoad: dist,
  };
}

export function getTerrainHeight(x: number, z: number): number {
  const nat = getNaturalTerrainHeight(x, z);
  const rq = queryRoadAt(x, z);
  // Keep full lagoon channel cleanly submerged strictly EAST of Harbor mainland (x > 495)!
  if (rq.onBridge || (x > 495 && x < 790 && z > -240 && z < 480)) {
    return Math.min(nat, -4.5);
  }
  const blended = nat * (1 - rq.blend) + rq.roadY * rq.blend;
  // Slightly recess terrain directly under road ribbons so coarse 20m grid NEVER pokes up & buries asphalt!
  return rq.onRoad ? blended - 0.14 : blended;
}

export function getDriveHeight(x: number, z: number): number {
  const rq = queryRoadAt(x, z);
  if (rq.onBridge) {
    return rq.roadY;
  }
  return getTerrainHeight(x, z);
}

export function getTerrainNormal(x: number, z: number, out = new THREE.Vector3()): THREE.Vector3 {
  const e = 1.5;
  const hL = getDriveHeight(x - e, z);
  const hR = getDriveHeight(x + e, z);
  const hD = getDriveHeight(x, z - e);
  const hU = getDriveHeight(x, z + e);
  return out.set(hL - hR, 2 * e, hD - hU).normalize();
}
