import * as THREE from 'three';
import { fastFbm2D, ridgedFbm2D } from './fastNoise';

/**
 * SOLARA BAY — Open-World Map Layout (1400m x 1400m Designed Coastal Valley)
 * Four distinct, seamlessly connected districts:
 *  1. Downtown (Aurora Bay)    — Coastal urban core, grid boulevards, plaza, skyline, dealership
 *  2. Coast   (Pacific Marina) — Oceanfront drive, beach, marina inlet, Bayview Arch Bridge, pier
 *  3. Suburbs (Palm Heights)   — Tree-lined residential streets, roundabout, parks, villas
 *  4. Harbor & Mountain (Ironworks Docks + Sierra Crest Pass)
 */
export const WORLD_SIZE = 1480;
export const WORLD_HALF = WORLD_SIZE / 2;
export const BASE_Y = 3.0;
export const WATER_LEVEL = 0.0;
export const ROAD_SURFACE_LIFT = 0.06;

export interface HarborCraneAnchor {
  x: number;
  y: number;
  z: number;
  rotY: number;
}

export interface HarborContainerAnchor {
  x: number;
  y: number;
  z: number;
  rotY: number;
}

export type RegionId = 'downtown' | 'coast' | 'suburbs' | 'harbor' | 'mountain';

export interface RoadNode {
  id: string;
  x: number;
  z: number;
  y: number;
  hasSignal?: boolean;
  isRoundabout?: boolean;
}

export interface RoadSegment {
  id: string;
  a: string;
  b: string;
  width: number;
  kind: 'boulevard' | 'street' | 'highway' | 'mountain' | 'bridge';
  isBridge?: boolean;
  /** Optional intermediate control points for smooth curved roads (mountain/suburbs/coast) */
  via?: { x: number; z: number; y: number }[];
}

export interface Landmark {
  id: string;
  name: string;
  region: RegionId;
  x: number;
  z: number;
  y: number;
  color: string;
  desc: string;
  heading?: number;
  radius?: number;
}

export interface ServiceStation {
  id: string;
  name: string;
  region: RegionId;
  x: number;
  z: number;
  y: number;
  rotY: number;
  roadNodeId: string;
  type: 'service' | 'dealership' | 'parking';
  radius?: number;
}
export type ServiceStationDef = ServiceStation;

export function getRegionBaseY(r: RegionId): number {
  switch (r) {
    case 'downtown':
      return 3.0;
    case 'coast':
      return 3.1;
    case 'suburbs':
      return 4.4;
    case 'harbor':
      return 3.0;
    case 'mountain':
      return 5.5;
  }
}

export interface BuildingCollider {
  x: number;
  z: number;
  halfW: number;
  halfD: number;
  height: number;
  tag?: string;
}

export interface RoadPointSample {
  x: number;
  y: number;
  z: number;
  width: number;
  isBridge: boolean;
  segId: string;
}

export interface RoadPolyline {
  seg: RoadSegment;
  points: { x: number; y: number; z: number }[];
  length: number;
}

// ============================================================================
// 1. DESIGNED CONNECTED ROAD GRAPH FOR SOLARA BAY
// ============================================================================
export const ROAD_NODES: Record<string, RoadNode> = {
  // --- DOWNTOWN (Aurora Bay) — Crisp 4x4 Coastal Urban Grid + Waterfront Drive (y = 3.0) ---
  dt00: { id: 'dt00', x: -160, z: -180, y: 3.0, hasSignal: true },
  dt10: { id: 'dt10', x: -40, z: -180, y: 3.0, hasSignal: true },
  dt20: { id: 'dt20', x: 80, z: -180, y: 3.0, hasSignal: true },
  dt30: { id: 'dt30', x: 200, z: -180, y: 3.0, hasSignal: true },

  dt01: { id: 'dt01', x: -160, z: -60, y: 3.0, hasSignal: true },
  dt11: { id: 'dt11', x: -40, z: -60, y: 3.0, hasSignal: true },
  dt21: { id: 'dt21', x: 80, z: -60, y: 3.0, hasSignal: true },
  dt31: { id: 'dt31', x: 200, z: -60, y: 3.0, hasSignal: true },

  dt02: { id: 'dt02', x: -160, z: 60, y: 3.0, hasSignal: true },
  dt12: { id: 'dt12', x: -40, z: 60, y: 3.0, hasSignal: true },
  dt22: { id: 'dt22', x: 80, z: 60, y: 3.0, hasSignal: true },
  dt32: { id: 'dt32', x: 200, z: 60, y: 3.0, hasSignal: true },

  dt03: { id: 'dt03', x: -160, z: 180, y: 3.0, hasSignal: true },
  dt13: { id: 'dt13', x: -40, z: 180, y: 3.0, hasSignal: true },
  dt23: { id: 'dt23', x: 80, z: 180, y: 3.0, hasSignal: true },
  dt33: { id: 'dt33', x: 200, z: 180, y: 3.0, hasSignal: true },

  // --- COASTAL BOULEVARD & MARINA (East, x = 280..510) ---
  co_n: { id: 'co_n', x: 290, z: -180, y: 3.1 }, // North Bayview Bridge West Landing
  co_c: { id: 'co_c', x: 290, z: -60, y: 3.0 }, // Ocean Blvd North Promenade
  co_m: { id: 'co_m', x: 290, z: 60, y: 3.0 }, // Marina Plaza / Pier Entrance
  co_s: { id: 'co_s', x: 290, z: 180, y: 3.0 }, // South Coast / Harbor Gate

  // Bayview Arch Bridge over Marina Inlet -> Peninsula Pier & Lighthouse
  br_mid: { id: 'br_mid', x: 405, z: -155, y: 11.5 }, // High-arch bridge crest
  co_e: { id: 'co_e', x: 505, z: -110, y: 3.2 }, // Peninsula North Landing
  co_pier: { id: 'co_pier', x: 520, z: 20, y: 3.1 }, // Solaris Pier & Overlook Turnaround
  co_se: { id: 'co_se', x: 480, z: 180, y: 3.1 }, // Harbor East Quay

  // --- PALM HEIGHTS SUBURBS (Southwest & West, x = -520..-160, z = -60..360) ---
  sub_w0: { id: 'sub_w0', x: -300, z: -60, y: 3.4 }, // North Suburb Gate
  sub_w1: { id: 'sub_w1', x: -320, z: 60, y: 4.0 }, // Palm Blvd West
  sub_rnd: { id: 'sub_rnd', x: -330, z: 190, y: 4.4, isRoundabout: true }, // Palm Heights Roundabout
  sub_sw: { id: 'sub_sw', x: -450, z: 260, y: 5.2 }, // Hillside Villas West
  sub_s: { id: 'sub_s', x: -300, z: 330, y: 4.6 }, // South Park Lane
  sub_se: { id: 'sub_se', x: -160, z: 310, y: 3.5 }, // Suburb South Exit -> Downtown/Harbor
  sub_lk: { id: 'sub_lk', x: -460, z: 120, y: 5.0 }, // Oakridge Park North
  sub_mid: { id: 'sub_mid', x: -280, z: 290, y: 4.4 }, // Garden Way

  // --- IRONWORKS DOCKS (Southeast Industrial Port, x = 200..500, z = 180..410) ---
  hb_w: { id: 'hb_w', x: 200, z: 290, y: 3.0 }, // Harbor West Entry
  hb_c: { id: 'hb_c', x: 340, z: 240, y: 2.9 }, // Container Yard Junction
  hb_e: { id: 'hb_e', x: 470, z: 240, y: 2.9 }, // Dockside Crane Quay
  hb_s: { id: 'hb_s', x: 450, z: 370, y: 3.0 }, // Cargo Pier South
  hb_sw: { id: 'hb_sw', x: 270, z: 380, y: 3.1 }, // Warehouse Row West
  hb_in: { id: 'hb_in', x: 60, z: 310, y: 3.2 }, // South Boulevard Connector

  // --- SIERRA CREST MOUNTAIN ROADS (North & Northwest, z = -180..-520) ---
  mt_gate: { id: 'mt_gate', x: -250, z: -170, y: 5.5 }, // Mountain Approach West Gate
  mt_t1: { id: 'mt_t1', x: -390, z: -220, y: 13.0 }, // Pine Forest Bend 1
  mt_t2: { id: 'mt_t2', x: -470, z: -340, y: 25.0 }, // Lower Switchback
  mt_tun: { id: 'mt_tun', x: -360, z: -440, y: 35.0 }, // Sierra Rock Tunnel Portal
  mt_top: { id: 'mt_top', x: -190, z: -480, y: 44.5 }, // Sierra Crest Summit Overlook!
  mt_e1: { id: 'mt_e1', x: -20, z: -420, y: 29.0 }, // East Ridge Descent
  mt_e2: { id: 'mt_e2', x: 120, z: -320, y: 13.0 }, // Canyon Foothill Sweep
  mt_co: { id: 'mt_co', x: 290, z: -270, y: 5.0 }, // North Coastal Ridge -> Bayview Bridge

  // --- EXPANDED SCENIC LANDMARK ROADS (Vineyard Ridge & North Coastal Lighthouse Cliffs) ---
  vin_ridge: { id: 'vin_ridge', x: -475, z: -45, y: 5.8 }, // Vineyard Windmill Ridge
  vin_gate: { id: 'vin_gate', x: -355, z: -85, y: 4.8 }, // Vineyard East Terrace Gate
  co_cliff: { id: 'co_cliff', x: 392, z: -315, y: 6.8 }, // Solara Lighthouse Clifftop Point
};

export const ROAD_SEGMENTS: RoadSegment[] = [
  // --- DOWNTOWN GRID (Wide, connected boulevards & avenues) ---
  { id: 'dt_h0', a: 'dt00', b: 'dt10', width: 16, kind: 'boulevard' },
  { id: 'dt_h1', a: 'dt10', b: 'dt20', width: 16, kind: 'boulevard' },
  { id: 'dt_h2', a: 'dt20', b: 'dt30', width: 16, kind: 'boulevard' },

  { id: 'dt_h3', a: 'dt01', b: 'dt11', width: 16, kind: 'boulevard' },
  { id: 'dt_h4', a: 'dt11', b: 'dt21', width: 16, kind: 'boulevard' },
  { id: 'dt_h5', a: 'dt21', b: 'dt31', width: 16, kind: 'boulevard' },

  { id: 'dt_h6', a: 'dt02', b: 'dt12', width: 16, kind: 'boulevard' },
  { id: 'dt_h7', a: 'dt12', b: 'dt22', width: 16, kind: 'boulevard' },
  { id: 'dt_h8', a: 'dt22', b: 'dt32', width: 16, kind: 'boulevard' },

  { id: 'dt_h9', a: 'dt03', b: 'dt13', width: 16, kind: 'boulevard' },
  { id: 'dt_h10', a: 'dt13', b: 'dt23', width: 16, kind: 'boulevard' },
  { id: 'dt_h11', a: 'dt23', b: 'dt33', width: 16, kind: 'boulevard' },

  { id: 'dt_v0', a: 'dt00', b: 'dt01', width: 16, kind: 'boulevard' },
  { id: 'dt_v1', a: 'dt01', b: 'dt02', width: 16, kind: 'boulevard' },
  { id: 'dt_v2', a: 'dt02', b: 'dt03', width: 16, kind: 'boulevard' },

  { id: 'dt_v3', a: 'dt10', b: 'dt11', width: 16, kind: 'boulevard' },
  { id: 'dt_v4', a: 'dt11', b: 'dt12', width: 16, kind: 'boulevard' },
  { id: 'dt_v5', a: 'dt12', b: 'dt13', width: 16, kind: 'boulevard' },

  { id: 'dt_v6', a: 'dt20', b: 'dt21', width: 16, kind: 'boulevard' },
  { id: 'dt_v7', a: 'dt21', b: 'dt22', width: 16, kind: 'boulevard' },
  { id: 'dt_v8', a: 'dt22', b: 'dt23', width: 16, kind: 'boulevard' },

  { id: 'dt_v9', a: 'dt30', b: 'dt31', width: 16, kind: 'boulevard' },
  { id: 'dt_v10', a: 'dt31', b: 'dt32', width: 16, kind: 'boulevard' },
  { id: 'dt_v11', a: 'dt32', b: 'dt33', width: 16, kind: 'boulevard' },

  // --- COASTAL BOULEVARD & BAYVIEW ARCH BRIDGE ---
  { id: 'co_1', a: 'dt30', b: 'co_n', width: 18, kind: 'highway' },
  { id: 'co_2', a: 'dt31', b: 'co_c', width: 18, kind: 'boulevard' },
  { id: 'co_3', a: 'dt32', b: 'co_m', width: 18, kind: 'boulevard' },
  { id: 'co_4', a: 'dt33', b: 'co_s', width: 18, kind: 'boulevard' },
  { id: 'co_5', a: 'co_n', b: 'co_c', width: 18, kind: 'boulevard' },
  { id: 'co_6', a: 'co_c', b: 'co_m', width: 18, kind: 'boulevard' },
  { id: 'co_7', a: 'co_m', b: 'co_s', width: 18, kind: 'boulevard' },
  { id: 'co_br1', a: 'co_n', b: 'br_mid', width: 16, kind: 'bridge', isBridge: true },
  { id: 'co_br2', a: 'br_mid', b: 'co_e', width: 16, kind: 'bridge', isBridge: true },
  {
    id: 'co_pen1',
    a: 'co_e',
    b: 'co_pier',
    width: 15,
    kind: 'highway',
    via: [{ x: 530, z: -45, y: 3.3 }],
  },
  {
    id: 'co_pen2',
    a: 'co_pier',
    b: 'co_se',
    width: 15,
    kind: 'highway',
    via: [{ x: 505, z: 110, y: 3.2 }],
  },
  {
    id: 'co_quay',
    a: 'co_se',
    b: 'co_s',
    width: 16,
    kind: 'street',
    via: [{ x: 385, z: 190, y: 3.05 }],
  },

  // --- PALM HEIGHTS SUBURBS (Curved tree-lined streets + Roundabout) ---
  { id: 'sub_a1', a: 'dt01', b: 'sub_w0', width: 15, kind: 'street' },
  { id: 'sub_a2', a: 'dt02', b: 'sub_w1', width: 15, kind: 'street' },
  { id: 'sub_a3', a: 'dt03', b: 'sub_rnd', width: 15, kind: 'street' },
  { id: 'sub_a4', a: 'sub_w0', b: 'sub_w1', width: 13, kind: 'street' },
  {
    id: 'sub_a5',
    a: 'sub_w1',
    b: 'sub_lk',
    width: 13,
    kind: 'street',
    via: [{ x: -405, z: 80, y: 4.6 }],
  },
  { id: 'sub_a6', a: 'sub_lk', b: 'sub_rnd', width: 13, kind: 'street' },
  {
    id: 'sub_a7',
    a: 'sub_w1',
    b: 'sub_rnd',
    width: 14,
    kind: 'street',
    via: [{ x: -326, z: 125, y: 4.2 }],
  },
  {
    id: 'sub_a8',
    a: 'sub_rnd',
    b: 'sub_sw',
    width: 13,
    kind: 'street',
    via: [{ x: -405, z: 235, y: 4.9 }],
  },
  {
    id: 'sub_a9',
    a: 'sub_sw',
    b: 'sub_s',
    width: 13,
    kind: 'street',
    via: [{ x: -380, z: 315, y: 4.9 }],
  },
  {
    id: 'sub_a10',
    a: 'sub_s',
    b: 'sub_rnd',
    width: 13,
    kind: 'street',
    via: [{ x: -318, z: 260, y: 4.5 }],
  },
  {
    id: 'sub_a11',
    a: 'sub_s',
    b: 'sub_se',
    width: 14,
    kind: 'street',
    via: [{ x: -235, z: 335, y: 4.0 }],
  },
  { id: 'sub_a12', a: 'sub_se', b: 'sub_rnd', width: 14, kind: 'street' },
  { id: 'sub_a13', a: 'sub_se', b: 'dt03', width: 15, kind: 'street' },
  { id: 'sub_a14', a: 'sub_se', b: 'hb_in', width: 16, kind: 'street' },

  // --- IRONWORKS DOCKS (Wide industrial roads & harbor loop) ---
  { id: 'hb_1', a: 'dt33', b: 'hb_c', width: 18, kind: 'highway' },
  { id: 'hb_2', a: 'co_s', b: 'hb_c', width: 17, kind: 'highway' },
  { id: 'hb_3', a: 'co_s', b: 'co_se', width: 16, kind: 'street' },
  { id: 'hb_4', a: 'hb_c', b: 'hb_e', width: 18, kind: 'highway' },
  { id: 'hb_5', a: 'hb_e', b: 'hb_s', width: 18, kind: 'highway' },
  { id: 'hb_6', a: 'hb_s', b: 'hb_sw', width: 17, kind: 'highway' },
  { id: 'hb_7', a: 'hb_sw', b: 'hb_w', width: 16, kind: 'street' },
  { id: 'hb_8', a: 'hb_w', b: 'hb_c', width: 17, kind: 'highway' },
  { id: 'hb_9', a: 'hb_w', b: 'dt33', width: 16, kind: 'street' },
  { id: 'hb_10', a: 'hb_in', b: 'hb_w', width: 16, kind: 'street' },
  { id: 'hb_11', a: 'dt23', b: 'hb_in', width: 15, kind: 'street' },

  // --- SIERRA CREST MOUNTAIN ROADS (Sweeping curved climbs, tunnel, panoramic loop!) ---
  { id: 'mt_1', a: 'dt00', b: 'mt_gate', width: 15, kind: 'mountain', via: [{ x: -205, z: -180, y: 4.0 }] },
  { id: 'mt_2', a: 'mt_gate', b: 'sub_w0', width: 14, kind: 'mountain' },
  {
    id: 'mt_3',
    a: 'mt_gate',
    b: 'mt_t1',
    width: 14,
    kind: 'mountain',
    via: [{ x: -325, z: -210, y: 8.8 }],
  },
  {
    id: 'mt_4',
    a: 'mt_t1',
    b: 'mt_t2',
    width: 13,
    kind: 'mountain',
    via: [{ x: -465, z: -265, y: 19.5 }],
  },
  {
    id: 'mt_5',
    a: 'mt_t2',
    b: 'mt_tun',
    width: 13,
    kind: 'mountain',
    via: [{ x: -435, z: -415, y: 31.0 }],
  },
  {
    id: 'mt_6',
    a: 'mt_tun',
    b: 'mt_top',
    width: 13,
    kind: 'mountain',
    via: [{ x: -275, z: -475, y: 41.5 }],
  },
  {
    id: 'mt_7',
    a: 'mt_top',
    b: 'mt_e1',
    width: 13,
    kind: 'mountain',
    via: [{ x: -95, z: -470, y: 37.5 }],
  },
  {
    id: 'mt_8',
    a: 'mt_e1',
    b: 'mt_e2',
    width: 14,
    kind: 'mountain',
    via: [{ x: 60, z: -395, y: 20.0 }],
  },
  {
    id: 'mt_9',
    a: 'mt_e2',
    b: 'mt_co',
    width: 15,
    kind: 'highway',
    via: [{ x: 210, z: -310, y: 7.8 }],
  },
  { id: 'mt_10', a: 'mt_co', b: 'co_n', width: 16, kind: 'highway' },
  { id: 'mt_11', a: 'mt_e2', b: 'dt20', width: 15, kind: 'mountain', via: [{ x: 105, z: -245, y: 7.4 }] },

  // --- NEW SCENIC ROADS: VINEYARD WINDMILL LOOP & LIGHTHOUSE COASTAL CLIFFS ---
  {
    id: 'vin_1',
    a: 'sub_lk',
    b: 'vin_ridge',
    width: 13,
    kind: 'street',
    via: [{ x: -495, z: 38, y: 5.4 }],
  },
  {
    id: 'vin_2',
    a: 'vin_ridge',
    b: 'vin_gate',
    width: 13,
    kind: 'street',
    via: [{ x: -418, z: -72, y: 5.3 }],
  },
  {
    id: 'vin_3',
    a: 'vin_gate',
    b: 'sub_w0',
    width: 13,
    kind: 'street',
    via: [{ x: -332, z: -74, y: 4.1 }],
  },
  {
    id: 'vin_4',
    a: 'vin_gate',
    b: 'mt_gate',
    width: 13,
    kind: 'mountain',
    via: [{ x: -305, z: -128, y: 5.0 }],
  },
  {
    id: 'co_cliff1',
    a: 'mt_co',
    b: 'co_cliff',
    width: 14,
    kind: 'highway',
    via: [{ x: 345, z: -298, y: 6.0 }],
  },
  {
    id: 'co_cliff2',
    a: 'co_cliff',
    b: 'co_n',
    width: 14,
    kind: 'highway',
    via: [{ x: 352, z: -235, y: 4.8 }],
  },
];

// Precompute adjacency list for traffic AI & route pathfinding
export const ROAD_ADJACENCY: Record<string, string[]> = {};
for (const id of Object.keys(ROAD_NODES)) ROAD_ADJACENCY[id] = [];
for (const seg of ROAD_SEGMENTS) {
  ROAD_ADJACENCY[seg.a].push(seg.b);
  ROAD_ADJACENCY[seg.b].push(seg.a);
}

export const TRAFFIC_SIGNAL_NODES = Object.values(ROAD_NODES)
  .filter((n) => n.hasSignal)
  .map((n) => n.id);

// ============================================================================
// 2. SERVICE STATIONS, DEALERSHIP & LANDMARKS (Verified clear of roads & connected via driveways!)
// ============================================================================
export const SERVICE_STATIONS: ServiceStation[] = [
  {
    id: 'service-downtown',
    name: 'Aurora Fuel & Service',
    region: 'downtown',
    x: 80,
    z: 120,
    y: 3.0,
    rotY: 0,
    roadNodeId: 'dt22',
    type: 'service',
    radius: 14,
  },
  {
    id: 'dealership-aurora',
    name: 'Horizon Prestige Motors',
    region: 'downtown',
    x: 200,
    z: 120,
    y: 3.0,
    rotY: 0,
    roadNodeId: 'dt32',
    type: 'dealership',
    radius: 16,
  },
  {
    id: 'service-suburbs',
    name: 'Palm Heights Auto Care',
    region: 'suburbs',
    x: -245,
    z: 184,
    y: 4.2,
    rotY: Math.PI / 2,
    roadNodeId: 'sub_rnd',
    type: 'service',
    radius: 14,
  },
  {
    id: 'service-harbor',
    name: 'Ironworks Dockside Repair',
    region: 'harbor',
    x: 270,
    z: 265,
    y: 3.0,
    rotY: Math.PI / 2,
    roadNodeId: 'hb_w',
    type: 'service',
    radius: 14,
  },
];

export const LANDMARKS: Landmark[] = [
  {
    id: 'aurora-plaza',
    name: 'Aurora Central Plaza',
    region: 'downtown',
    x: 20,
    z: 0,
    y: 3.0,
    color: '#38bdf8',
    desc: 'BATTLEWORLD downtown hub, sculpted fountain and landmark spire',
    heading: Math.PI / 2,
  },
  {
    id: 'marina-pier',
    name: 'Solaris Waterfront Pier',
    region: 'coast',
    x: 520,
    z: 20,
    y: 3.1,
    color: '#22d3ee',
    desc: 'Oceanfront boardwalk, marina yachts and coastal sunset wheel',
    heading: 0,
  },
  {
    id: 'bayview-bridge',
    name: 'Bayview Arch Bridge',
    region: 'coast',
    x: 405,
    z: -155,
    y: 11.5,
    color: '#0ea5e9',
    desc: 'Iconic coastal arch span connecting downtown to the peninsula',
    heading: Math.PI / 2,
  },
  {
    id: 'palm-roundabout',
    name: 'Palm Heights Circle',
    region: 'suburbs',
    x: -330,
    z: 190,
    y: 4.4,
    color: '#4ade80',
    desc: 'Landscaped suburban roundabout surrounded by villas and parks',
    heading: Math.PI,
  },
  {
    id: 'ironworks-yard',
    name: 'Ironworks Container Port',
    region: 'harbor',
    x: 340,
    z: 240,
    y: 2.9,
    color: '#f59e0b',
    desc: 'Working coastal shipping docks, gantry cranes and industrial loop',
    heading: Math.PI / 2,
  },
  {
    id: 'sierra-tunnel',
    name: 'Sierra Rock Tunnel',
    region: 'mountain',
    x: -360,
    z: -440,
    y: 35.0,
    color: '#a78bfa',
    desc: 'Vaulted mountain pass carved through granite ridges',
    heading: Math.PI / 2,
  },
  {
    id: 'summit-overlook',
    name: 'Sierra Crest Overlook',
    region: 'mountain',
    x: -190,
    z: -480,
    y: 44.5,
    color: '#fb923c',
    desc: 'Panoramic mountain peak overlooking all four Solara Bay districts',
    heading: Math.PI / 2,
  },
  {
    id: 'harbor-quay',
    name: 'East Quay Pierhead',
    region: 'harbor',
    x: 480,
    z: 180,
    y: 3.1,
    color: '#fbbf24',
    desc: 'Scenic seawall drive where harbor docks meet the Pacific marina',
    heading: Math.PI,
  },
  {
    id: 'botanic-park',
    name: 'Solara Botanic Park & Lake',
    region: 'suburbs',
    x: -215,
    z: 265,
    y: 4.1,
    color: '#34d399',
    desc: 'Lush parkland with reflective lake, leaf-translucent canopy and stone walkways',
    heading: Math.PI / 2,
  },
  {
    id: 'vineyard-windmill',
    name: 'Vineyard Windmill Ridge',
    region: 'suburbs',
    x: -475,
    z: -45,
    y: 5.8,
    color: '#eab308',
    desc: 'Terraced coastal vineyards crowned by a classic rotating Mediterranean windmill',
    heading: Math.PI,
  },
  {
    id: 'solara-lighthouse',
    name: 'Solara Headland Lighthouse',
    region: 'coast',
    x: 398,
    z: -322,
    y: 6.8,
    color: '#f43f5e',
    desc: 'Dramatic clifftop beacon overlooking the turquoise Pacific surf and Bayview Arch',
    heading: Math.PI,
  },
  {
    id: 'sierra-falls',
    name: 'Sierra Falls Cascade',
    region: 'mountain',
    x: -335,
    z: -355,
    y: 25.0,
    color: '#38bdf8',
    desc: 'Photoscanned boulder waterfall feeding an alpine pool along the Sierra Crest pass',
    heading: Math.PI / 2,
  },
];

// Recommended safe spawn point right on Downtown Grand Boulevard facing East toward the coast & skyline!
export const PLAYER_START_SPAWN = {
  x: 20,
  z: -60,
  heading: Math.PI / 2, // facing +X toward Ocean Blvd, Palm trees & Bayview Bridge!
};

// ============================================================================
// 3. PRECOMPUTED POLYLINES & O(1) SPATIAL HASH GRID FOR ROAD QUERIES
// ============================================================================
export const ROAD_POLYLINES: RoadPolyline[] = [];

function sampleSegmentPoints(seg: RoadSegment): { x: number; y: number; z: number }[] {
  const a = ROAD_NODES[seg.a];
  const b = ROAD_NODES[seg.b];
  const pts: { x: number; y: number; z: number }[] = [{ x: a.x, y: a.y, z: a.z }];
  if (seg.via && seg.via.length > 0) {
    const ctrl = [pts[0], ...seg.via, { x: b.x, y: b.y, z: b.z }];
    // Smooth Catmull-Rom-like quadratic subdivision through via points
    for (let i = 0; i < ctrl.length - 1; i++) {
      const p0 = ctrl[Math.max(0, i - 1)];
      const p1 = ctrl[i];
      const p2 = ctrl[i + 1];
      const p3 = ctrl[Math.min(ctrl.length - 1, i + 2)];
      const span = Math.hypot(p2.x - p1.x, p2.z - p1.z);
      const steps = Math.max(4, Math.ceil(span / 10));
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        const t2 = t * t;
        const t3 = t2 * t;
        const x =
          0.5 *
          (2 * p1.x + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3);
        const z =
          0.5 *
          (2 * p1.z + (-p0.z + p2.z) * t + (2 * p0.z - 5 * p1.z + 4 * p2.z - p3.z) * t2 + (-p0.z + 3 * p1.z - 3 * p2.z + p3.z) * t3);
        const y = p1.y + (p2.y - p1.y) * (t * t * (3 - 2 * t));
        pts.push({ x, y, z });
      }
    }
  } else {
    const span = Math.hypot(b.x - a.x, b.z - a.z);
    const steps = Math.max(2, Math.ceil(span / 12));
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const st = t * t * (3 - 2 * t);
      pts.push({
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * st,
        z: a.z + (b.z - a.z) * t,
      });
    }
  }
  return pts;
}

for (const seg of ROAD_SEGMENTS) {
  const points = sampleSegmentPoints(seg);
  let length = 0;
  for (let i = 1; i < points.length; i++) {
    length += Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z);
  }
  ROAD_POLYLINES.push({ seg, points, length });
}

// Spatial hash grid for O(1) road surface lookup (cell = 64m)
const ROAD_CELL_SIZE = 64;
const ROAD_CELL_GRID = new Map<number, number[]>(); // key -> list of polyline indices

function roadCellKey(cx: number, cz: number): number {
  return ((cx + 1024) << 12) | (cz + 1024);
}

for (let pi = 0; pi < ROAD_POLYLINES.length; pi++) {
  const poly = ROAD_POLYLINES[pi];
  const pad = poly.seg.width * 0.5 + 24;
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const pt of poly.points) {
    if (pt.x < minX) minX = pt.x;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.z < minZ) minZ = pt.z;
    if (pt.z > maxZ) maxZ = pt.z;
  }
  const cx0 = Math.floor((minX - pad) / ROAD_CELL_SIZE);
  const cx1 = Math.floor((maxX + pad) / ROAD_CELL_SIZE);
  const cz0 = Math.floor((minZ - pad) / ROAD_CELL_SIZE);
  const cz1 = Math.floor((maxZ + pad) / ROAD_CELL_SIZE);
  for (let cx = cx0; cx <= cx1; cx++) {
    for (let cz = cz0; cz <= cz1; cz++) {
      const k = roadCellKey(cx, cz);
      let list = ROAD_CELL_GRID.get(k);
      if (!list) {
        list = [];
        ROAD_CELL_GRID.set(k, list);
      }
      list.push(pi);
    }
  }
}

export function getRegionAt(x: number, z: number): RegionId {
  if (z < -205 && x < 315) return 'mountain';
  if (x > 255 && z > 125) return 'harbor';
  if (x > 235) return 'coast';
  if (x < -185 && z > -180) return 'suburbs';
  if (z > 230 && x > -140) return 'harbor';
  if (x < -140 && z > 200) return 'suburbs';
  return 'downtown';
}

export function getRegionDisplayName(r: RegionId): string {
  switch (r) {
    case 'downtown':
      return 'Aurora Bay Downtown';
    case 'coast':
      return 'Pacific Waterfront & Marina';
    case 'suburbs':
      return 'Palm Heights Suburbs';
    case 'harbor':
      return 'Ironworks Docks';
    case 'mountain':
      return 'Sierra Crest Pass';
  }
}

export function getRegionAccentColor(r: RegionId): string {
  switch (r) {
    case 'downtown':
      return '#38bdf8';
    case 'coast':
      return '#22d3ee';
    case 'suburbs':
      return '#4ade80';
    case 'harbor':
      return '#f59e0b';
    case 'mountain':
      return '#a78bfa';
  }
}

function closestPointOnSeg2D(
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

export interface RoadQueryResult {
  onRoad: boolean;
  onBridge: boolean;
  roadY: number;
  roadCenterX: number;
  roadCenterZ: number;
  roadHeading: number;
  roadWidth: number;
  roadKind: RoadSegment['kind'] | null;
  blend: number;
  distToRoad: number;
}

const _roadQueryOut: RoadQueryResult = {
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

/** O(1) Spatial-Grid Road Query — zero per-frame object allocations when using out parameter */
export function queryRoadAt(x: number, z: number, reuse?: RoadQueryResult): RoadQueryResult {
  const out = reuse ?? _roadQueryOut;
  const cx = Math.floor(x / ROAD_CELL_SIZE);
  const cz = Math.floor(z / ROAD_CELL_SIZE);
  const list = ROAD_CELL_GRID.get(roadCellKey(cx, cz));

  let bestDistSq = Infinity;
  let bestY = 3.0;
  let bestX = x;
  let bestZ = z;
  let bestHeading = 0;
  let bestWidth = 16;
  let bestBridge = false;
  let bestKind: RoadSegment['kind'] | null = null;

  if (list) {
    for (let li = 0; li < list.length; li++) {
      const poly = ROAD_POLYLINES[list[li]];
      const pts = poly.points;
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        const res = closestPointOnSeg2D(x, z, a.x, a.z, b.x, b.z);
        if (res.distSq < bestDistSq) {
          bestDistSq = res.distSq;
          bestX = a.x + (b.x - a.x) * res.t;
          bestZ = a.z + (b.z - a.z) * res.t;
          bestY = a.y + (b.y - a.y) * res.t;
          bestWidth = poly.seg.width;
          bestBridge = Boolean(poly.seg.isBridge);
          bestKind = poly.seg.kind;
          bestHeading = Math.atan2(b.x - a.x, b.z - a.z);
        }
      }
    }
  }

  const dist = Number.isFinite(bestDistSq) ? Math.sqrt(bestDistSq) : 999;
  const halfW = bestWidth * 0.5;
  const innerFlat = halfW + 4.2;
  const shoulder = halfW + 18.0;
  const blend =
    dist <= innerFlat
      ? 1.0
      : dist >= shoulder
      ? 0.0
      : 1.0 - (dist - innerFlat) / (shoulder - innerFlat);
  const smoothBlend = blend * blend * (3 - 2 * blend);

  out.onRoad = dist <= halfW + 1.5;
  out.onBridge = bestBridge && dist <= halfW + 1.6;
  out.roadY = bestY;
  out.roadCenterX = bestX;
  out.roadCenterZ = bestZ;
  out.roadHeading = bestHeading;
  out.roadWidth = bestWidth;
  out.roadKind = bestKind;
  out.blend = smoothBlend;
  out.distToRoad = dist;
  return out;
}

/** Designed natural terrain elevation across Solara Bay (1480m x 1480m) */
export function getNaturalTerrainHeight(x: number, z: number): number {
  // 1. Flat Urban Core (Downtown + South Harbor apron)
  const cityMaskX = Math.max(0, 1 - Math.max(0, Math.abs(x - 40) - 235) / 120);
  const cityMaskZ = Math.max(0, 1 - Math.max(0, Math.abs(z - 20) - 240) / 120);
  const cityMask = Math.min(1, cityMaskX * cityMaskZ);

  // 2. Palm Heights Suburbs gentle rolling Californian hills (West/Southwest, x < -180, z > -120)
  const suburbMask =
    Math.max(0, Math.min(1, (-x - 175) / 220)) *
    Math.max(0, Math.min(1, (z + 150) / 120)) *
    Math.max(0, 1 - Math.max(0, z - 360) / 180);
  const suburbHills = suburbMask * (1.0 + fastFbm2D(x * 0.005, z * 0.005, 3, 211) * 3.2);

  // 3. Sierra Crest Mountain Range (North & Northwest, z < -190, x < 290)
  const mtnWeight =
    Math.max(0, Math.min(1, (-z - 175) / 270)) *
    Math.max(0, Math.min(1, (320 - x) / 160));
  const mtnRidge = ridgedFbm2D(x * 0.0032, z * 0.0032, 4, 404);
  const mtnDetail = fastFbm2D(x * 0.008, z * 0.008, 3, 819);
  const summitPeak =
    Math.exp(-((x + 190) * (x + 190) + (z + 480) * (z + 480)) / (165 * 165)) * 27.0;
  const mountain = mtnWeight * (5.5 + mtnRidge * 44.0 + mtnDetail * 7.0) + summitPeak;

  // 4. Sculpted Curved Pacific Coastline, Sandy Cove Beach & Marina Inlet (East of x ~ 330)
  const coastCurveX =
    348 +
    Math.sin(z * 0.011) * 14 +
    Math.cos(z * 0.0065) * 10 -
    (z > 185 && z < 245 ? 18 : 0);

  const shoreT = Math.max(0, Math.min(1, (x - coastCurveX) / 115));
  const marinaChannel =
    Math.exp(-Math.pow((x - 415) / 82, 2)) *
    Math.exp(-Math.pow((z - 30) / 115, 2)) *
    (1 - Math.exp(-Math.pow((z - 185) / 24, 2)));

  const eastOcean = Math.max(0, Math.min(1, (x - 555) / 85));
  const oceanDrop = -shoreT * 7.2 - marinaChannel * 8.8 - eastOcean * 14.0;

  // 5. Elevated Coastal Peninsula around co_e / co_pier / co_se (x ~ 480..545, z ~ -140..210)
  const peninsulaIsland =
    Math.exp(-Math.pow((x - 516) / 58, 2)) *
    Math.exp(-Math.pow((z - 35) / 195, 2)) *
    6.2;

  // 5b. Solid Harbor Causeway connecting co_s (290,180) <-> co_se (480,180) & Ironworks Docks apron
  const harborCauseway =
    Math.exp(-Math.pow((z - 192) / 36, 2)) *
    Math.max(0, Math.min(1, (x - 285) / 25)) *
    Math.max(0, Math.min(1, (520 - x) / 25));

  // 5c. Solid North Headland Promontory supporting Solara Lighthouse (x: 330..445, z: -365..-215)
  const lighthouseHeadland =
    Math.exp(-Math.pow((x - 385) / 68, 2)) *
    Math.exp(-Math.pow((z + 305) / 92, 2));

  // 6. Southern Harbor Ocean, West Ridge & North Mountain Rim
  const harborSouthOcean = Math.max(0, Math.min(1, (z - 438) / 85)) * 11.0;
  const westRim = Math.max(0, (-x - 535) / 140) * 26.0;
  const northRim = Math.max(0, (-z - 565) / 130) * 30.0;

  const base =
    3.0 +
    suburbHills +
    mountain +
    oceanDrop +
    peninsulaIsland -
    harborSouthOcean +
    westRim +
    northRim;

  let h = base * (1 - cityMask) + 3.0 * cityMask;

  if (harborCauseway > 0.05) {
    h = Math.max(h, 2.85 * harborCauseway + h * (1 - harborCauseway));
  }
  if (lighthouseHeadland > 0.08 && z < -195) {
    h = Math.max(h, 5.6 * lighthouseHeadland + h * (1 - lighthouseHeadland * 0.65));
  }

  return h;
}

const _terrainRq: RoadQueryResult = {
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

export function getTerrainHeight(x: number, z: number): number {
  const nat = getNaturalTerrainHeight(x, z);
  const rq = queryRoadAt(x, z, _terrainRq);

  // Keep ocean & marina basin strictly submerged below Bayview Arch Bridge deck
  if (rq.onBridge) {
    return Math.min(nat, WATER_LEVEL - 2.8);
  }
  if (x > 362 && x < 470 && z > -112 && z < 152) {
    return Math.min(nat, WATER_LEVEL - 2.2);
  }
  if (x > 578 || z > 458) {
    return Math.min(nat, WATER_LEVEL - 3.0);
  }

  // CRITICAL AAA FIX: Solidly recess terrain beneath ALL non-bridge roads (0.42m below road surface!)
  // and hold a smooth flat roadbed apron extending halfW + 4.2m so terrain quads NEVER poke through roads
  // and roads NEVER float as thin ribbons in mid-air!
  const roadBedY = rq.roadY - 0.42;
  const blended = nat * (1 - rq.blend) + roadBedY * rq.blend;
  if (rq.distToRoad <= rq.roadWidth * 0.5 + 3.5) {
    return Math.min(blended, roadBedY);
  }
  return blended;
}

const _driveRq: RoadQueryResult = {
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

/** Single authoritative drive-surface height used by physics, visuals, props, traffic & camera */
export function getDriveHeight(x: number, z: number): number {
  const rq = queryRoadAt(x, z, _driveRq);
  if (rq.onBridge || rq.onRoad) {
    return rq.roadY + ROAD_SURFACE_LIFT;
  }
  return getTerrainHeight(x, z);
}

const _nTmp: RoadQueryResult = {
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

export function getTerrainNormal(x: number, z: number, out = new THREE.Vector3()): THREE.Vector3 {
  const e = 1.6;
  const rqCenter = queryRoadAt(x, z, _nTmp);
  if (rqCenter.onRoad && (rqCenter.roadKind === 'boulevard' || rqCenter.roadKind === 'street')) {
    return out.set(0, 1, 0);
  }
  const hL = getDriveHeight(x - e, z);
  const hR = getDriveHeight(x + e, z);
  const hD = getDriveHeight(x, z - e);
  const hU = getDriveHeight(x, z + e);
  out.set(hL - hR, 2 * e, hD - hU).normalize();
  if (out.y < 0.94) {
    out.y = 0.94;
    const hLen = Math.hypot(out.x, out.z);
    if (hLen > 0.001) {
      const scale = Math.sqrt(1 - 0.94 * 0.94) / hLen;
      out.x *= scale;
      out.z *= scale;
    }
  }
  return out;
}

/** Returns exact point along a road polyline by progress t in [0..1] */
export function getRoadSegmentPoint(
  segId: string,
  t: number,
  laneOffset = 0
): { x: number; y: number; z: number; heading: number } | null {
  const poly = ROAD_POLYLINES.find((p) => p.seg.id === segId);
  if (!poly) return null;
  const pts = poly.points;
  const f = Math.max(0, Math.min(1, t)) * (pts.length - 1);
  const i0 = Math.min(pts.length - 2, Math.floor(f));
  const frac = f - i0;
  const a = pts[i0];
  const b = pts[i0 + 1];
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len = Math.max(0.001, Math.hypot(dx, dz));
  const dirX = dx / len;
  const dirZ = dz / len;
  const rightX = -dirZ;
  const rightZ = dirX;
  return {
    x: a.x + dx * frac + rightX * laneOffset,
    y: a.y + (b.y - a.y) * frac + ROAD_SURFACE_LIFT,
    z: a.z + dz * frac + rightZ * laneOffset,
    heading: Math.atan2(dirX, dirZ),
  };
}

export function getNearestRoadNode(x: number, z: number): RoadNode {
  let best = Object.values(ROAD_NODES)[0];
  let bestD = Infinity;
  for (const n of Object.values(ROAD_NODES)) {
    const d = (n.x - x) * (n.x - x) + (n.z - z) * (n.z - z);
    if (d < bestD) {
      bestD = d;
      best = n;
    }
  }
  return best;
}

/** Dijkstra shortest road-network route for World Map GPS navigation! */
export function findRoadRoute(
  fromX: number,
  fromZ: number,
  toX: number,
  toZ: number
): { x: number; z: number }[] {
  const startNode = getNearestRoadNode(fromX, fromZ);
  const endNode = getNearestRoadNode(toX, toZ);
  const dist = new Map<string, number>();
  const prev = new Map<string, string | null>();
  const visited = new Set<string>();

  for (const id of Object.keys(ROAD_NODES)) dist.set(id, Infinity);
  dist.set(startNode.id, 0);

  while (true) {
    let u: string | null = null;
    let bestD = Infinity;
    for (const [id, d] of dist.entries()) {
      if (!visited.has(id) && d < bestD) {
        bestD = d;
        u = id;
      }
    }
    if (!u || u === endNode.id) break;
    visited.add(u);
    const nu = ROAD_NODES[u];
    for (const v of ROAD_ADJACENCY[u] ?? []) {
      if (visited.has(v)) continue;
      const nv = ROAD_NODES[v];
      const w = Math.hypot(nv.x - nu.x, nv.z - nu.z);
      const alt = bestD + w;
      if (alt < (dist.get(v) ?? Infinity)) {
        dist.set(v, alt);
        prev.set(v, u);
      }
    }
  }

  const nodeIds: string[] = [];
  let cur: string | null = endNode.id;
  while (cur) {
    nodeIds.push(cur);
    cur = prev.get(cur) ?? null;
  }
  nodeIds.reverse();

  const out: { x: number; z: number }[] = [{ x: fromX, z: fromZ }];
  for (const id of nodeIds) {
    const n = ROAD_NODES[id];
    if (n) out.push({ x: n.x, z: n.z });
  }
  out.push({ x: toX, z: toZ });
  return out;
}

export function getRoadSegmentSamples(seg: RoadSegment): { x: number; y: number; z: number }[] {
  const found = ROAD_POLYLINES.find((p) => p.seg.id === seg.id);
  return found ? found.points : [];
}

export function getRoadSegmentLength(seg: RoadSegment): number {
  const found = ROAD_POLYLINES.find((p) => p.seg.id === seg.id);
  return found ? found.length : 0;
}
