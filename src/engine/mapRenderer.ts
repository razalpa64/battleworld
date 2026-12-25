import {
  LANDMARKS,
  ROAD_SEGMENTS,
  SERVICE_STATIONS,
  getNaturalTerrainHeight,
  getRoadSegmentSamples,
} from './worldData';
import {
  CITY_INVASION_ZONES,
  FOREST_MONSTER_SPAWNS,
  SAFE_RESTING_POINTS,
  TRAINING_ARENA_CENTER,
} from '../rpg/worldEncounters';

export interface MapBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export const SOLARA_MAP_BOUNDS: MapBounds = {
  minX: -590,
  maxX: 610,
  minZ: -590,
  maxZ: 450,
};

export interface WorldMapViewState {
  centerX: number;
  centerZ: number;
  zoom: number; // 1.0 = full Solara Bay overview, up to 3.2x zoom
  topoStyle: 'satellite' | 'tactical';
  showLandmarks: boolean;
  showEvents: boolean;
  showStations: boolean;
  showContours: boolean;
}

export const DEFAULT_WORLD_MAP_VIEW: WorldMapViewState = {
  centerX: (SOLARA_MAP_BOUNDS.minX + SOLARA_MAP_BOUNDS.maxX) * 0.5,
  centerZ: (SOLARA_MAP_BOUNDS.minZ + SOLARA_MAP_BOUNDS.maxZ) * 0.5,
  zoom: 1.0,
  topoStyle: 'satellite',
  showLandmarks: true,
  showEvents: true,
  showStations: true,
  showContours: true,
};

export interface MapMissionPin {
  id: string;
  title: string;
  type: string;
  startX: number;
  startZ: number;
  checkpoints: { x: number; z: number }[];
}

export interface WorldMapRenderInput {
  playerX: number;
  playerZ: number;
  playerHeading: number;
  inCar: boolean;
  discoveredLandmarks: string[];
  selectedEventId?: string;
  selectedLandmarkId?: string;
  selectedStationId?: string;
  customWaypoint?: { x: number; z: number; label?: string } | null;
  activeRoutePts: { x: number; z: number }[];
  missions: MapMissionPin[];
  view: WorldMapViewState;
  timeSec?: number;
  nightFactor?: number;
  activeInvasionZoneIds?: string[];
  activeBossMarkers?: { x: number; z: number; name: string }[];
}

export interface MinimapRenderInput {
  playerX: number;
  playerZ: number;
  playerHeading: number;
  inCar: boolean;
  viewRadius?: number;
  headingUp?: boolean;
  activeRoutePts: { x: number; z: number }[];
  customWaypoint?: { x: number; z: number } | null;
  checkpoints?: { x: number; z: number }[];
  checkpointIndex?: number;
  rivals?: { x: number; z: number }[];
  trafficBlips?: { x: number; z: number; hostile?: boolean }[];
  enemyBlips?: { x: number; z: number; isBoss?: boolean }[];
  activeInvasionZoneIds?: string[];
}

const BASE_TOPO_RES = 512;
let cachedSatelliteCanvas: HTMLCanvasElement | null = null;
let cachedTacticalCanvas: HTMLCanvasElement | null = null;

/** Pure math helper: convert world (x, z) -> canvas pixel (px, py) for a given view */
export function worldToScreen(
  wx: number,
  wz: number,
  view: WorldMapViewState,
  canvasW: number,
  canvasH: number
): { x: number; y: number } {
  const spanX = (SOLARA_MAP_BOUNDS.maxX - SOLARA_MAP_BOUNDS.minX) / Math.max(0.5, view.zoom);
  const spanZ = (SOLARA_MAP_BOUNDS.maxZ - SOLARA_MAP_BOUNDS.minZ) / Math.max(0.5, view.zoom);
  const scale = Math.min(canvasW / spanX, canvasH / spanZ);
  return {
    x: canvasW * 0.5 + (wx - view.centerX) * scale,
    y: canvasH * 0.5 + (wz - view.centerZ) * scale,
  };
}

/** Pure math helper: convert canvas pixel (px, py) -> world (x, z) for exact click/pan/zoom */
export function screenToWorld(
  px: number,
  py: number,
  view: WorldMapViewState,
  canvasW: number,
  canvasH: number
): { x: number; z: number } {
  const spanX = (SOLARA_MAP_BOUNDS.maxX - SOLARA_MAP_BOUNDS.minX) / Math.max(0.5, view.zoom);
  const spanZ = (SOLARA_MAP_BOUNDS.maxZ - SOLARA_MAP_BOUNDS.minZ) / Math.max(0.5, view.zoom);
  const scale = Math.min(canvasW / spanX, canvasH / spanZ);
  return {
    x: view.centerX + (px - canvasW * 0.5) / scale,
    z: view.centerZ + (py - canvasH * 0.5) / scale,
  };
}

export function clampMapView(view: WorldMapViewState): WorldMapViewState {
  const cx = (SOLARA_MAP_BOUNDS.minX + SOLARA_MAP_BOUNDS.maxX) * 0.5;
  const cz = (SOLARA_MAP_BOUNDS.minZ + SOLARA_MAP_BOUNDS.maxZ) * 0.5;
  const halfX = (SOLARA_MAP_BOUNDS.maxX - SOLARA_MAP_BOUNDS.minX) * 0.42;
  const halfZ = (SOLARA_MAP_BOUNDS.maxZ - SOLARA_MAP_BOUNDS.minZ) * 0.42;
  return {
    ...view,
    zoom: Math.max(1.0, Math.min(3.4, view.zoom)),
    centerX: Math.max(cx - halfX, Math.min(cx + halfX, view.centerX)),
    centerZ: Math.max(cz - halfZ, Math.min(cz + halfZ, view.centerZ)),
  };
}

/**
 * Generates & caches a high-resolution hillshaded topographic base map of Solara Bay
 * from the exact live `getNaturalTerrainHeight(x, z)` function — 100% geographically faithful!
 */
export function getTopographicBaseCanvas(style: 'satellite' | 'tactical' = 'satellite'): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  if (style === 'satellite' && cachedSatelliteCanvas) return cachedSatelliteCanvas;
  if (style === 'tactical' && cachedTacticalCanvas) return cachedTacticalCanvas;

  const c = document.createElement('canvas');
  c.width = BASE_TOPO_RES;
  c.height = BASE_TOPO_RES;
  const ctx = c.getContext('2d');
  if (!ctx) return null;

  const img = ctx.createImageData(BASE_TOPO_RES, BASE_TOPO_RES);
  const data = img.data;
  const { minX, maxX, minZ, maxZ } = SOLARA_MAP_BOUNDS;
  const spanX = maxX - minX;
  const spanZ = maxZ - minZ;

  // Pre-sample height grid + finite-difference NW hillshade for crisp 3D terrain relief
  const heights = new Float32Array(BASE_TOPO_RES * BASE_TOPO_RES);
  for (let py = 0; py < BASE_TOPO_RES; py++) {
    const wz = minZ + (py / (BASE_TOPO_RES - 1)) * spanZ;
    for (let px = 0; px < BASE_TOPO_RES; px++) {
      const wx = minX + (px / (BASE_TOPO_RES - 1)) * spanX;
      heights[py * BASE_TOPO_RES + px] = getNaturalTerrainHeight(wx, wz);
    }
  }

  const isSat = style === 'satellite';
  // Light from Northwest (-1, -1) in screen space
  const Lx = -0.62;
  const Ly = -0.62;
  const Lz = 0.48;

  for (let py = 0; py < BASE_TOPO_RES; py++) {
    const wz = minZ + (py / (BASE_TOPO_RES - 1)) * spanZ;
    for (let px = 0; px < BASE_TOPO_RES; px++) {
      const wx = minX + (px / (BASE_TOPO_RES - 1)) * spanX;
      const idx = py * BASE_TOPO_RES + px;
      const h = heights[idx];

      const hL = heights[py * BASE_TOPO_RES + Math.max(0, px - 1)];
      const hR = heights[py * BASE_TOPO_RES + Math.min(BASE_TOPO_RES - 1, px + 1)];
      const hU = heights[Math.max(0, py - 1) * BASE_TOPO_RES + px];
      const hD = heights[Math.min(BASE_TOPO_RES - 1, py + 1) * BASE_TOPO_RES + px];

      const dx = (hR - hL) * 0.16;
      const dy = (hD - hU) * 0.16;
      const invLen = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const nx = -dx * invLen;
      const ny = -dy * invLen;
      const nz = invLen;
      const shade = Math.max(0.28, Math.min(1.32, nx * Lx + ny * Ly + nz * Lz));

      let r = 0;
      let g = 0;
      let b = 0;

      if (h <= 0.35) {
        // Depth-contoured Pacific Ocean & Marina Inlet bathymetry!
        const depth = Math.min(1, Math.max(0, -h / 12.0));
        const shelfBand = Math.sin(-h * 1.45) > 0.86 ? 1.08 : 1.0;
        if (isSat) {
          // Turquoise coastal shallows -> rich deep cobalt Pacific
          r = Math.round((14 + (1 - depth) * 26) * shelfBand);
          g = Math.round((52 + (1 - depth) * 78) * shelfBand);
          b = Math.round((96 + (1 - depth) * 72) * shelfBand);
        } else {
          r = Math.round((8 + (1 - depth) * 10) * shelfBand);
          g = Math.round((24 + (1 - depth) * 30) * shelfBand);
          b = Math.round((42 + (1 - depth) * 44) * shelfBand);
        }
        // Bright white-cyan shoreline surf foam contour right along the coast!
        if (h > -0.45) {
          const surf = Math.max(0, 1 - Math.abs(h - 0.0) / 0.55);
          r = Math.round(r + surf * (isSat ? 135 : 45));
          g = Math.round(g + surf * (isSat ? 150 : 100));
          b = Math.round(b + surf * (isSat ? 115 : 130));
        }
      } else {
        // Land: hypsometric biome coloring + NW hillshade + topographic elevation contour lines!
        const urbanCore =
          wx > -195 && wx < 262 && wz > -205 && wz < 220 && h < 4.2;
        const harborYard = wx > 200 && wx < 495 && wz > 180 && wz < 415 && h < 4.4;
        const sierraMtn = wz < -205 && h > 5.2;
        const palmSuburb = wx < -185 && wz > -155 && wz < 360;
        const vineyardZone = wx < -395 && wz > -115 && wz < 45;
        const botanicPark = Math.hypot(wx + 215, wz - 265) < 62;
        const coastalBeach = wx > 305 && h < 3.9;

        if (isSat) {
          if (coastalBeach) {
            // Warm golden Pacific beach sand
            r = 186; g = 166; b = 126;
          } else if (urbanCore) {
            // Warm coastal urban concrete & city blocks
            const gridBand = (Math.abs(((wx + 160) % 120 + 120) % 120) < 16 || Math.abs(((wz + 180) % 120 + 120) % 120) < 16);
            r = gridBand ? 104 : 66;
            g = gridBand ? 110 : 74;
            b = gridBand ? 118 : 86;
          } else if (harborYard) {
            // Industrial port concrete & steel docks
            r = 82; g = 74; b = 72;
          } else if (botanicPark) {
            // Lush emerald Solara Botanic Park
            r = 44; g = 108; b = 60;
          } else if (vineyardZone) {
            // Golden-green terraced Vineyard Ridge
            const stripe = Math.sin(wx * 0.35) > 0 ? 12 : -8;
            r = 84 + stripe; g = 116 + stripe; b = 64;
          } else if (sierraMtn) {
            // Sierra Crest pine forest -> high alpine rock -> pale granite summit crest
            const alt = Math.min(1, Math.max(0, (h - 6) / 52));
            if (alt < 0.45) {
              const t = alt / 0.45;
              r = 38 + t * 34;
              g = 74 + t * 32;
              b = 52 + t * 22;
            } else {
              const t = (alt - 0.45) / 0.55;
              r = 72 + t * 84;
              g = 96 + t * 72;
              b = 74 + t * 74;
            }
          } else if (palmSuburb) {
            // Sun-drenched Californian residential green hills
            const hillT = Math.min(1, Math.max(0, (h - 3.2) / 6.0));
            r = 62 + hillT * 28;
            g = 104 + hillT * 24;
            b = 68 + hillT * 14;
          } else {
            // Verdant foothills & coastal cliffs
            r = 56; g = 96; b = 66;
          }
        } else {
          // Sleek tactical night-ops dark blue-slate topographic cartography
          if (urbanCore) {
            r = 24; g = 34; b = 48;
          } else if (harborYard) {
            r = 32; g = 28; b = 30;
          } else if (botanicPark) {
            r = 18; g = 54; b = 42;
          } else if (sierraMtn) {
            const alt = Math.min(1, Math.max(0, (h - 5) / 55));
            r = Math.round(16 + alt * 36);
            g = Math.round(42 + alt * 34);
            b = Math.round(44 + alt * 48);
          } else {
            r = 18; g = 44; b = 46;
          }
        }

        // Apply NW directional hillshade
        r = Math.min(255, Math.round(r * shade));
        g = Math.min(255, Math.round(g * shade));
        b = Math.min(255, Math.round(b * shade));

        // Crisp topographic contour lines every 6m (index contours every 18m!)
        if (h > 3.4) {
          const contourSpacing = h > 12 ? 6.0 : 3.0;
          const frac = (h % contourSpacing) / contourSpacing;
          const isContour = frac < 0.075 || frac > 0.925;
          if (isContour) {
            const major = Math.abs(h % 18.0) < 1.1 || Math.abs((h % 18.0) - 18.0) < 1.1;
            const k = major ? (isSat ? 0.78 : 1.38) : (isSat ? 0.88 : 1.2);
            r = Math.max(0, Math.min(255, Math.round(r * k + (isSat ? 0 : major ? 16 : 8))));
            g = Math.max(0, Math.min(255, Math.round(g * k + (isSat ? 0 : major ? 22 : 10))));
            b = Math.max(0, Math.min(255, Math.round(b * k + (isSat ? 0 : major ? 28 : 12))));
          }
        }
      }

      const p = idx * 4;
      data[p] = Math.max(0, Math.min(255, r));
      data[p + 1] = Math.max(0, Math.min(255, g));
      data[p + 2] = Math.max(0, Math.min(255, b));
      data[p + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);

  // Draw crisp architectural footprint details directly onto the cached topographic base!
  const toPx = (wx: number) => ((wx - minX) / spanX) * BASE_TOPO_RES;
  const toPy = (wz: number) => ((wz - minZ) / spanZ) * BASE_TOPO_RES;
  const metersToPx = BASE_TOPO_RES / Math.max(spanX, spanZ);

  // 1. Downtown city block building footprints (except central Aurora Plaza block x:-40..80, z:-60..60)
  ctx.fillStyle = isSat ? 'rgba(15, 23, 36, 0.44)' : 'rgba(71, 85, 105, 0.28)';
  for (let gx = -160; gx < 200; gx += 120) {
    for (let gz = -180; gz < 180; gz += 120) {
      if (gx === -40 && gz === -60) continue; // Aurora Central Plaza
      const bx = toPx(gx + 16);
      const by = toPy(gz + 16);
      const bw = 88 * metersToPx;
      const bh = 88 * metersToPx;
      ctx.fillRect(bx, by, bw, bh);
    }
  }
  // Aurora Central Plaza square & fountain icon
  ctx.fillStyle = isSat ? 'rgba(56, 189, 248, 0.25)' : 'rgba(56, 189, 248, 0.22)';
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
  ctx.lineWidth = 1.2;
  ctx.fillRect(toPx(-22), toPy(-22), 84 * metersToPx, 84 * metersToPx);
  ctx.strokeRect(toPx(-22), toPy(-22), 84 * metersToPx, 84 * metersToPx);

  // 2. Solara Botanic Park & Lake Pond (-215, 265)
  const lakeX = toPx(-212);
  const lakeY = toPy(268);
  ctx.fillStyle = isSat ? '#1d6f8a' : '#164e63';
  ctx.strokeStyle = 'rgba(186, 230, 253, 0.55)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.ellipse(lakeX, lakeY, 26 * metersToPx, 18 * metersToPx, -0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // 3. Ironworks shipping container blocks
  const contColors = ['#b45309', '#1d4ed8', '#991b1b', '#0f766e', '#d97706'];
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 4; col++) {
      ctx.fillStyle = contColors[(row * 4 + col) % contColors.length];
      const cx = toPx(300 + col * 34);
      const cy = toPy(295 + row * 26);
      ctx.fillRect(cx, cy, 22 * metersToPx, 12 * metersToPx);
    }
  }

  // 4. Vineyard Ridge terraced rows (-465, -65)
  ctx.strokeStyle = isSat ? 'rgba(196, 181, 253, 0.25)' : 'rgba(52, 211, 153, 0.3)';
  ctx.lineWidth = 1.4;
  for (let i = -3; i <= 3; i++) {
    ctx.beginPath();
    ctx.moveTo(toPx(-505 + i * 14), toPy(-105));
    ctx.lineTo(toPx(-505 + i * 14), toPy(-25));
    ctx.stroke();
  }

  // 5. Subtle cartographic coordinate grid lines every 200m
  ctx.strokeStyle = isSat ? 'rgba(226, 232, 240, 0.06)' : 'rgba(56, 189, 248, 0.1)';
  ctx.lineWidth = 1;
  for (let gx = -400; gx <= 400; gx += 200) {
    ctx.beginPath();
    ctx.moveTo(toPx(gx), 0);
    ctx.lineTo(toPx(gx), BASE_TOPO_RES);
    ctx.stroke();
  }
  for (let gz = -400; gz <= 400; gz += 200) {
    ctx.beginPath();
    ctx.moveTo(0, toPy(gz));
    ctx.lineTo(BASE_TOPO_RES, toPy(gz));
    ctx.stroke();
  }

  if (style === 'satellite') cachedSatelliteCanvas = c;
  else cachedTacticalCanvas = c;
  return c;
}

/** Draw a distinct custom vector icon for each landmark / service / event pin */
function drawLandmarkIcon(ctx: CanvasRenderingContext2D, x: number, y: number, id: string, color: string, found: boolean): void {
  ctx.save();
  ctx.translate(x, y);
  const r = 7.5;

  ctx.fillStyle = found ? color : '#64748b';
  ctx.strokeStyle = found ? '#ffffff' : '#cbd5e1';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Distinct minimalist glyph inside pin
  ctx.strokeStyle = '#020617';
  ctx.fillStyle = '#020617';
  ctx.lineWidth = 1.4;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (id.includes('summit') || id.includes('overlook')) {
    // Mountain peak triangle
    ctx.beginPath();
    ctx.moveTo(-4, 3); ctx.lineTo(0, -4); ctx.lineTo(4, 3); ctx.closePath(); ctx.stroke();
  } else if (id.includes('tunnel')) {
    // Archway icon
    ctx.beginPath();
    ctx.arc(0, 1, 3.2, Math.PI, 0);
    ctx.lineTo(3.2, 3.5); ctx.moveTo(-3.2, 1); ctx.lineTo(-3.2, 3.5);
    ctx.stroke();
  } else if (id.includes('bridge')) {
    // Suspension bridge arc
    ctx.beginPath();
    ctx.moveTo(-4, 2); ctx.lineTo(4, 2);
    ctx.moveTo(-3, -3); ctx.lineTo(-3, 3);
    ctx.moveTo(3, -3); ctx.lineTo(3, 3);
    ctx.stroke();
  } else if (id.includes('marina') || id.includes('pier')) {
    // Ferris wheel / pier circle
    ctx.beginPath(); ctx.arc(0, -0.5, 3.4, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-2.2, 4.2); ctx.lineTo(0, -0.5); ctx.lineTo(2.2, 4.2); ctx.stroke();
  } else if (id.includes('lighthouse')) {
    // Lighthouse beam
    ctx.beginPath();
    ctx.moveTo(-2, 4); ctx.lineTo(-1.2, -2.5); ctx.lineTo(1.2, -2.5); ctx.lineTo(2, 4); ctx.closePath(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-4, -2.5); ctx.lineTo(-2, -2.5); ctx.moveTo(2, -2.5); ctx.lineTo(4, -2.5); ctx.stroke();
  } else if (id.includes('windmill') || id.includes('vineyard')) {
    // Windmill sails X
    ctx.beginPath();
    ctx.moveTo(-3.5, -3.5); ctx.lineTo(3.5, 3.5);
    ctx.moveTo(3.5, -3.5); ctx.lineTo(-3.5, 3.5);
    ctx.stroke();
  } else if (id.includes('falls') || id.includes('waterfall')) {
    // Cascade waves
    ctx.beginPath();
    ctx.moveTo(-3.5, -2); ctx.quadraticCurveTo(0, -4, 3.5, -2);
    ctx.moveTo(-3.5, 2); ctx.quadraticCurveTo(0, 0, 3.5, 2);
    ctx.stroke();
  } else if (id.includes('botanic') || id.includes('park')) {
    // Leaf icon
    ctx.beginPath();
    ctx.ellipse(0, 0, 2.2, 3.8, Math.PI / 4, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Diamond spire landmark
    ctx.beginPath();
    ctx.moveTo(0, -3.8); ctx.lineTo(3.6, 0); ctx.lineTo(0, 3.8); ctx.lineTo(-3.6, 0); ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Draws the improved full interactive Solara Bay World Map onto a canvas.
 */
export function renderSolaraWorldMap(canvas: HTMLCanvasElement, input: WorldMapRenderInput): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  const view = clampMapView(input.view);
  const timeSec = input.timeSec ?? 0;

  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = '#05101b';
  ctx.fillRect(0, 0, w, h);

  const { minX, maxX, minZ, maxZ } = SOLARA_MAP_BOUNDS;
  const topLeft = worldToScreen(minX, minZ, view, w, h);
  const botRight = worldToScreen(maxX, maxZ, view, w, h);

  // 1. Blit pre-rendered hillshaded topographic + bathymetric base map
  const topoBase = getTopographicBaseCanvas(view.topoStyle);
  if (topoBase) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(topoBase, topLeft.x, topLeft.y, botRight.x - topLeft.x, botRight.y - topLeft.y);
  }

  // Subtle vignette frame around map edges
  const vig = ctx.createRadialGradient(w * 0.5, h * 0.5, Math.min(w, h) * 0.35, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(2,8,18,0.42)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, w, h);

  // 2. Draw District Region Watermarks cleanly at world coordinates (no overlapping rectangles!)
  const districtLabels: { x: number; z: number; title: string; sub: string; color: string }[] = [
    { x: 410, z: -395, title: 'PACIFIC OCEAN', sub: 'SOLARA BAY COAST', color: '#67e8f9' },
    { x: -245, z: -530, title: 'SIERRA CREST', sub: 'MOUNTAIN PASS & SUMMIT', color: '#c4b5fd' },
    { x: -395, z: 175, title: 'PALM HEIGHTS', sub: 'VILLAS · PARK · VINEYARD', color: '#86efac' },
    { x: 360, z: 395, title: 'IRONWORKS DOCKS', sub: 'CARGO QUAY · CRANES', color: '#fbbf24' },
    { x: 15, z: -105, title: 'AURORA DOWNTOWN', sub: 'FINANCIAL DISTRICT', color: '#7dd3fc' },
  ];
  ctx.textAlign = 'center';
  for (const dl of districtLabels) {
    const p = worldToScreen(dl.x, dl.z, view, w, h);
    if (p.x < -60 || p.x > w + 60 || p.y < -30 || p.y > h + 30) continue;
    ctx.font = '800 11px "Inter", system-ui, sans-serif';
    ctx.fillStyle = 'rgba(2, 8, 20, 0.65)';
    ctx.fillText(dl.title, p.x + 1, p.y + 1);
    ctx.fillStyle = dl.color;
    ctx.fillText(dl.title, p.x, p.y);
    if (view.zoom >= 1.25) {
      ctx.font = '600 8.5px "Inter", system-ui, sans-serif';
      ctx.fillStyle = 'rgba(226, 232, 240, 0.72)';
      ctx.fillText(dl.sub, p.x, p.y + 12);
    }
  }
  ctx.textAlign = 'left';

  // 3. Draw Hierarchical Road Network (dark roadbed casing + luminous road core + bridge highlight)
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const pxPerMeter = (botRight.x - topLeft.x) / (maxX - minX);
  const zoomBoost = Math.max(1, Math.sqrt(view.zoom));

  for (const seg of ROAD_SEGMENTS) {
    const pts = getRoadSegmentSamples(seg);
    if (pts.length < 2) continue;
    const isMajor = seg.kind === 'boulevard' || seg.kind === 'highway';
    const isMountain = seg.kind === 'mountain';
    const isBridge = Boolean(seg.isBridge);

    // Outer roadbed casing
    ctx.beginPath();
    const p0 = worldToScreen(pts[0].x, pts[0].z, view, w, h);
    ctx.moveTo(p0.x, p0.y);
    for (let i = 1; i < pts.length; i++) {
      const pi = worldToScreen(pts[i].x, pts[i].z, view, w, h);
      ctx.lineTo(pi.x, pi.y);
    }
    ctx.strokeStyle = 'rgba(2, 6, 15, 0.82)';
    ctx.lineWidth = Math.max(3.5, seg.width * pxPerMeter * (isMajor ? 1.05 : 0.85)) * zoomBoost;
    ctx.stroke();

    // Inner road fill
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    for (let i = 1; i < pts.length; i++) {
      const pi = worldToScreen(pts[i].x, pts[i].z, view, w, h);
      ctx.lineTo(pi.x, pi.y);
    }
    if (isBridge) {
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = Math.max(2.6, seg.width * pxPerMeter * 0.62) * zoomBoost;
    } else if (seg.id.includes('cliff')) {
      ctx.strokeStyle = '#22d3ee';
      ctx.lineWidth = Math.max(2.2, seg.width * pxPerMeter * 0.55) * zoomBoost;
    } else if (isMountain) {
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = Math.max(1.8, seg.width * pxPerMeter * 0.52) * zoomBoost;
    } else if (isMajor) {
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = Math.max(2.2, seg.width * pxPerMeter * 0.58) * zoomBoost;
    } else {
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = Math.max(1.4, seg.width * pxPerMeter * 0.45) * zoomBoost;
    }
    ctx.stroke();
  }

  // 4. Selected Event Route Preview (glowing dashed amber race route)
  if (input.selectedEventId && input.view.showEvents) {
    const mDef = input.missions.find((m) => m.id === input.selectedEventId);
    if (mDef && mDef.checkpoints.length > 0) {
      ctx.save();
      ctx.beginPath();
      const sp = worldToScreen(mDef.startX, mDef.startZ, view, w, h);
      ctx.moveTo(sp.x, sp.y);
      for (const cp of mDef.checkpoints) {
        const pcp = worldToScreen(cp.x, cp.z, view, w, h);
        ctx.lineTo(pcp.x, pcp.y);
      }
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.32)';
      ctx.lineWidth = 7;
      ctx.stroke();
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 2.6;
      ctx.setLineDash([7, 4]);
      ctx.stroke();
      ctx.restore();
    }
  }

  // 5. Active GPS Route Line (from player along road network to destination/waypoint)
  if (input.activeRoutePts.length > 1) {
    ctx.save();
    ctx.beginPath();
    const startP = worldToScreen(input.playerX, input.playerZ, view, w, h);
    ctx.moveTo(startP.x, startP.y);
    for (const pt of input.activeRoutePts) {
      const pp = worldToScreen(pt.x, pt.z, view, w, h);
      ctx.lineTo(pp.x, pp.y);
    }
    ctx.strokeStyle = 'rgba(0, 229, 255, 0.25)';
    ctx.lineWidth = 8;
    ctx.stroke();
    ctx.strokeStyle = '#00e5ff';
    ctx.lineWidth = 3.2;
    ctx.stroke();
    ctx.restore();
  }

  // 6. Custom Click-to-Set GPS Waypoint Pin (pulsing radar ring!)
  if (input.customWaypoint) {
    const wp = worldToScreen(input.customWaypoint.x, input.customWaypoint.z, view, w, h);
    const pulse = 0.5 + 0.5 * Math.sin(timeSec * 5.0);
    ctx.save();
    ctx.strokeStyle = `rgba(0, 229, 255, ${0.75 - pulse * 0.45})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(wp.x, wp.y, 10 + pulse * 10, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#00e5ff';
    ctx.strokeStyle = '#020617';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(wp.x, wp.y, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    const distM = Math.round(Math.hypot(input.customWaypoint.x - input.playerX, input.customWaypoint.z - input.playerZ));
    ctx.font = '700 10px "Inter", system-ui, sans-serif';
    ctx.fillStyle = '#020617';
    ctx.fillRect(wp.x + 10, wp.y - 10, 88, 16);
    ctx.strokeStyle = 'rgba(0, 229, 255, 0.7)';
    ctx.lineWidth = 1;
    ctx.strokeRect(wp.x + 10, wp.y - 10, 88, 16);
    ctx.fillStyle = '#67e8f9';
    ctx.fillText(`Waypoint ${distM}m`, wp.x + 14, wp.y + 1.5);
    ctx.restore();
  }

  // 7. Landmark Pins with Distinct Vector Glyphs
  if (view.showLandmarks) {
    for (const lm of LANDMARKS) {
      const p = worldToScreen(lm.x, lm.z, view, w, h);
      if (p.x < -20 || p.x > w + 20 || p.y < -20 || p.y > h + 20) continue;
      const found = input.discoveredLandmarks.includes(lm.id);
      const selected = input.selectedLandmarkId === lm.id;
      if (selected) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 12, 0, Math.PI * 2);
        ctx.stroke();
      }
      drawLandmarkIcon(ctx, p.x, p.y, lm.id, lm.color, found);
      ctx.font = selected ? '800 11px "Inter", system-ui, sans-serif' : '600 9.5px "Inter", system-ui, sans-serif';
      const label = lm.name;
      const tw = ctx.measureText(label).width;
      ctx.fillStyle = 'rgba(2, 8, 20, 0.72)';
      ctx.fillRect(p.x + 10, p.y - 7, tw + 6, 14);
      ctx.fillStyle = found ? '#f8fafc' : '#cbd5e1';
      ctx.fillText(label, p.x + 13, p.y + 3.5);
    }
  }

  // 8. Service Stations & Dealership Pins
  if (view.showStations) {
    for (const st of SERVICE_STATIONS) {
      const p = worldToScreen(st.x, st.z, view, w, h);
      if (p.x < -20 || p.x > w + 20 || p.y < -20 || p.y > h + 20) continue;
      const isDealer = st.type === 'dealership';
      const selected = input.selectedStationId === st.id;
      ctx.fillStyle = isDealer ? '#f59e0b' : '#06b6d4';
      ctx.strokeStyle = selected ? '#ffffff' : '#020617';
      ctx.lineWidth = selected ? 2.4 : 1.6;
      ctx.beginPath();
      ctx.roundRect(p.x - 6.5, p.y - 6.5, 13, 13, 3);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#020617';
      ctx.font = '900 9px "Inter", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(isDealer ? 'D' : 'S', p.x, p.y + 3.2);
      ctx.textAlign = 'left';

      ctx.font = '700 9.5px "Inter", system-ui, sans-serif';
      ctx.fillStyle = 'rgba(2, 8, 20, 0.72)';
      const label = st.name;
      const tw = ctx.measureText(label).width;
      ctx.fillRect(p.x + 10, p.y - 7, tw + 6, 14);
      ctx.fillStyle = isDealer ? '#fde68a' : '#67e8f9';
      ctx.fillText(label, p.x + 13, p.y + 3.5);
    }
  }

  // 9A. Anime Action RPG World Layer: Forest Monster Region, City Invasion Zones, Combat Training Arena & 4 Resting Shrines
  {
    const pulse = 0.5 + 0.5 * Math.sin((timeSec ?? 0) * 3.8);
    const activeInvasions = new Set(input.activeInvasionZoneIds ?? []);

    // Forest Monster Region (Whispering Wilds)
    if (FOREST_MONSTER_SPAWNS.length > 0) {
      let fx = 0;
      let fz = 0;
      for (const sp of FOREST_MONSTER_SPAWNS) {
        fx += sp.x;
        fz += sp.z;
      }
      fx /= FOREST_MONSTER_SPAWNS.length;
      fz /= FOREST_MONSTER_SPAWNS.length;
      const fp = worldToScreen(fx, fz, view, w, h);
      if (fp.x > -80 && fp.x < w + 80 && fp.y > -80 && fp.y < h + 80) {
        const rPx = Math.max(22, 68 * (view.zoom || 1));
        ctx.save();
        ctx.fillStyle = 'rgba(168, 85, 247, 0.14)';
        ctx.strokeStyle = 'rgba(192, 132, 252, 0.72)';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.arc(fp.x, fp.y, rPx, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.font = '800 10px "Inter", system-ui, sans-serif';
        ctx.fillStyle = 'rgba(2, 8, 20, 0.78)';
        const lbl = '✦ Whispering Wilds (Monster Region)';
        const tw = ctx.measureText(lbl).width;
        ctx.fillRect(fp.x - tw * 0.5 - 4, fp.y - 8, tw + 8, 16);
        ctx.fillStyle = '#e9d5ff';
        ctx.textAlign = 'center';
        ctx.fillText(lbl, fp.x, fp.y + 3);
        ctx.textAlign = 'left';
        ctx.restore();
      }
    }

    // City Invasion Zones (5 zones — highlighted bright crimson/magenta when actively invaded!)
    for (const zone of CITY_INVASION_ZONES) {
      const zp = worldToScreen(zone.x, zone.z, view, w, h);
      if (zp.x < -60 || zp.x > w + 60 || zp.y < -60 || zp.y > h + 60) continue;
      const isInvaded = activeInvasions.has(zone.id);
      const rPx = Math.max(14, zone.radius * 0.16 * (view.zoom || 1));
      ctx.save();
      ctx.fillStyle = isInvaded ? `rgba(244, 63, 94, ${0.24 + pulse * 0.16})` : 'rgba(244, 63, 94, 0.08)';
      ctx.strokeStyle = isInvaded ? '#fb7185' : 'rgba(244, 63, 94, 0.45)';
      ctx.lineWidth = isInvaded ? 2.4 : 1.2;
      ctx.beginPath();
      ctx.arc(zp.x, zp.y, rPx, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      if (isInvaded) {
        ctx.font = '800 10px "Inter", system-ui, sans-serif';
        ctx.fillStyle = 'rgba(15, 4, 14, 0.85)';
        const lbl = `⚠ INVASION: ${zone.name}`;
        const tw = ctx.measureText(lbl).width;
        ctx.fillRect(zp.x - tw * 0.5 - 4, zp.y - 8, tw + 8, 16);
        ctx.fillStyle = '#fda4af';
        ctx.textAlign = 'center';
        ctx.fillText(lbl, zp.x, zp.y + 3);
        ctx.textAlign = 'left';
      }
      ctx.restore();
    }

    // Solara Combat Training Arena Pin
    const ap = worldToScreen(TRAINING_ARENA_CENTER.x, TRAINING_ARENA_CENTER.z, view, w, h);
    if (ap.x > -40 && ap.x < w + 40 && ap.y > -40 && ap.y < h + 40) {
      ctx.save();
      ctx.fillStyle = '#f59e0b';
      ctx.strokeStyle = '#020617';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(ap.x, ap.y, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#020617';
      ctx.font = '900 9px "Inter", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('⚔', ap.x, ap.y + 3);
      ctx.textAlign = 'left';
      ctx.font = '800 10px "Inter", system-ui, sans-serif';
      ctx.fillStyle = 'rgba(2, 8, 20, 0.82)';
      const lbl = 'Combat Arena [U]';
      const tw = ctx.measureText(lbl).width;
      ctx.fillRect(ap.x + 9, ap.y - 8, tw + 6, 15);
      ctx.fillStyle = '#fde68a';
      ctx.fillText(lbl, ap.x + 12, ap.y + 3);
      ctx.restore();
    }

    // 4 Safe Resting Shrines
    for (const shrine of SAFE_RESTING_POINTS) {
      const sp = worldToScreen(shrine.x, shrine.z, view, w, h);
      if (sp.x < -30 || sp.x > w + 30 || sp.y < -30 || sp.y > h + 30) continue;
      ctx.save();
      ctx.fillStyle = '#22d3ee';
      ctx.strokeStyle = '#020617';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(sp.x, sp.y - 6.5);
      ctx.lineTo(sp.x + 6, sp.y);
      ctx.lineTo(sp.x, sp.y + 6.5);
      ctx.lineTo(sp.x - 6, sp.y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.font = '700 9.5px "Inter", system-ui, sans-serif';
      ctx.fillStyle = 'rgba(2, 8, 20, 0.78)';
      const lbl = `✦ ${shrine.name}`;
      const tw = ctx.measureText(lbl).width;
      ctx.fillRect(sp.x + 9, sp.y - 7, tw + 6, 14);
      ctx.fillStyle = '#67e8f9';
      ctx.fillText(lbl, sp.x + 12, sp.y + 3.5);
      ctx.restore();
    }

    // Active Boss Markers
    if (input.activeBossMarkers) {
      for (const b of input.activeBossMarkers) {
        const bp = worldToScreen(b.x, b.z, view, w, h);
        if (bp.x < -30 || bp.x > w + 30 || bp.y < -30 || bp.y > h + 30) continue;
        ctx.save();
        ctx.fillStyle = '#f43f5e';
        ctx.strokeStyle = '#fef08a';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(bp.x, bp.y, 7 + pulse * 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.font = '800 10px "Inter", system-ui, sans-serif';
        ctx.fillStyle = 'rgba(20, 4, 12, 0.88)';
        const lbl = `☠ BOSS: ${b.name}`;
        const tw = ctx.measureText(lbl).width;
        ctx.fillRect(bp.x + 10, bp.y - 8, tw + 6, 16);
        ctx.fillStyle = '#fecdd3';
        ctx.fillText(lbl, bp.x + 13, bp.y + 3.5);
        ctx.restore();
      }
    }
  }

  // 9. Event / Mission Pins
  if (view.showEvents) {
    for (const m of input.missions) {
      const p = worldToScreen(m.startX, m.startZ, view, w, h);
      if (p.x < -20 || p.x > w + 20 || p.y < -20 || p.y > h + 20) continue;
      const selected = input.selectedEventId === m.id;
      const col =
        m.type === 'street_race'
          ? '#ef4444'
          : m.type === 'time_trial'
            ? '#38bdf8'
            : m.type === 'drift_challenge'
              ? '#f97316'
              : m.type === 'delivery'
                ? '#22c55e'
                : '#a855f7';

      if (selected) {
        const pulse = 0.5 + 0.5 * Math.sin(timeSec * 5.2);
        ctx.strokeStyle = col;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 9 + pulse * 5, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.fillStyle = col;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y - 6.5);
      ctx.lineTo(p.x + 6.5, p.y);
      ctx.lineTo(p.x, p.y + 6.5);
      ctx.lineTo(p.x - 6.5, p.y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      if (selected || view.zoom >= 1.45) {
        ctx.font = selected ? '800 10.5px "Inter", system-ui, sans-serif' : '600 9px "Inter", system-ui, sans-serif';
        const tw = ctx.measureText(m.title).width;
        ctx.fillStyle = 'rgba(2, 8, 20, 0.78)';
        ctx.fillRect(p.x + 9, p.y - 13, tw + 6, 13);
        ctx.fillStyle = '#ffffff';
        ctx.fillText(m.title, p.x + 12, p.y - 3);
      }
    }
  }

  // 10. Player Position, Pulse Ring & Heading Vision Cone
  const pp = worldToScreen(input.playerX, input.playerZ, view, w, h);
  const pulse = 0.5 + 0.5 * Math.sin(timeSec * 4.0);
  ctx.save();
  ctx.translate(pp.x, pp.y);

  // Vision cone pointing in world heading direction (+Z = down on map, +X = right on map)
  ctx.save();
  ctx.rotate(Math.PI - input.playerHeading);
  const coneGrad = ctx.createRadialGradient(0, 0, 2, 0, 0, 28);
  coneGrad.addColorStop(0, 'rgba(255, 59, 92, 0.45)');
  coneGrad.addColorStop(1, 'rgba(255, 59, 92, 0)');
  ctx.fillStyle = coneGrad;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.arc(0, 0, 28, -Math.PI * 0.72, -Math.PI * 0.28);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Soft pulse radar ring
  ctx.strokeStyle = `rgba(255, 59, 92, ${0.7 - pulse * 0.4})`;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.arc(0, 0, 11 + pulse * 5, 0, Math.PI * 2);
  ctx.stroke();

  // Crisp player chevron
  ctx.rotate(Math.PI - input.playerHeading);
  ctx.fillStyle = '#ff3b5c';
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(0, -8.5);
  ctx.lineTo(5.5, 6);
  ctx.lineTo(0, 3.2);
  ctx.lineTo(-5.5, 6);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // 11. Cartographic Compass Rose (Top-Right) & Dynamic Scale Bar (Bottom-Left)
  drawCompassAndScale(ctx, w, h, pxPerMeter / Math.max(0.5, view.zoom));
}

function drawCompassAndScale(ctx: CanvasRenderingContext2D, w: number, h: number, basePxPerMeter: number): void {
  // Compass Rose (Top-Right)
  const cx = w - 26;
  const cy = 26;
  ctx.save();
  ctx.fillStyle = 'rgba(2, 8, 20, 0.72)';
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(cx, cy, 16, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#f43f5e';
  ctx.beginPath();
  ctx.moveTo(cx, cy - 11);
  ctx.lineTo(cx + 4, cy + 2);
  ctx.lineTo(cx - 4, cy + 2);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#e2e8f0';
  ctx.beginPath();
  ctx.moveTo(cx, cy + 10);
  ctx.lineTo(cx + 3.5, cy + 1);
  ctx.lineTo(cx - 3.5, cy + 1);
  ctx.closePath();
  ctx.fill();

  ctx.font = '800 9px "Inter", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.fillText('N', cx, cy - 18);
  ctx.restore();

  // Scale Bar (Bottom-Left)
  const targetMeters = basePxPerMeter > 0.45 ? 100 : basePxPerMeter > 0.22 ? 200 : 300;
  const barPx = Math.round(targetMeters * basePxPerMeter);
  const bx = 14;
  const by = h - 16;
  ctx.save();
  ctx.fillStyle = 'rgba(2, 8, 20, 0.72)';
  ctx.fillRect(bx - 6, by - 15, barPx + 44, 21);
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(bx, by - 5);
  ctx.lineTo(bx, by);
  ctx.lineTo(bx + barPx, by);
  ctx.lineTo(bx + barPx, by - 5);
  ctx.stroke();
  ctx.font = '700 10px "Inter", system-ui, sans-serif';
  ctx.fillStyle = '#f8fafc';
  ctx.fillText(`${targetMeters}m`, bx + barPx + 6, by - 1);
  ctx.restore();
}

/**
 * Draws the upgraded hillshaded HUD Minimap around the player (North-Up or Heading-Up!).
 */
export function renderSolaraMinimap(canvas: HTMLCanvasElement, input: MinimapRenderInput): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  const viewRadius = input.viewRadius ?? 175;
  const headingUp = Boolean(input.headingUp);
  const angle = headingUp ? input.playerHeading - Math.PI : 0;

  const toMiniX = (wx: number) => w * 0.5 + ((wx - input.playerX) / viewRadius) * (w * 0.5);
  const toMiniY = (wz: number) => h * 0.5 + ((wz - input.playerZ) / viewRadius) * (h * 0.5);

  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = '#06111e';
  ctx.fillRect(0, 0, w, h);

  ctx.save();
  if (headingUp) {
    ctx.translate(w * 0.5, h * 0.5);
    ctx.rotate(angle);
    ctx.translate(-w * 0.5, -h * 0.5);
  }

  // 1. Blit the SAME high-res hillshaded topographic map cropped smoothly around the player!
  const topo = getTopographicBaseCanvas('satellite');
  if (topo) {
    const { minX, maxX, minZ, maxZ } = SOLARA_MAP_BOUNDS;
    const rx = toMiniX(minX);
    const ry = toMiniY(minZ);
    const rw = ((maxX - minX) / viewRadius) * (w * 0.5);
    const rh = ((maxZ - minZ) / viewRadius) * (h * 0.5);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(topo, rx, ry, rw, rh);
  }

  // 2. Crisp road lines on top of hillshaded topography
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const scaleM = (w * 0.5) / viewRadius;
  for (const seg of ROAD_SEGMENTS) {
    const pts = getRoadSegmentSamples(seg);
    if (pts.length < 2) continue;
    ctx.beginPath();
    ctx.moveTo(toMiniX(pts[0].x), toMiniY(pts[0].z));
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(toMiniX(pts[i].x), toMiniY(pts[i].z));
    }
    ctx.strokeStyle = seg.isBridge
      ? '#38bdf8'
      : seg.kind === 'boulevard' || seg.kind === 'highway'
        ? 'rgba(241, 245, 249, 0.88)'
        : 'rgba(203, 213, 225, 0.72)';
    ctx.lineWidth = Math.max(1.4, seg.width * scaleM * 0.42);
    ctx.stroke();
  }

  // 3. Active GPS route line
  if (input.activeRoutePts.length > 1) {
    ctx.beginPath();
    ctx.moveTo(w * 0.5, h * 0.5);
    for (const pt of input.activeRoutePts) {
      ctx.lineTo(toMiniX(pt.x), toMiniY(pt.z));
    }
    ctx.strokeStyle = '#00e5ff';
    ctx.lineWidth = 3;
    ctx.stroke();
  }

  // 4. Custom waypoint marker if set
  if (input.customWaypoint) {
    const wx = toMiniX(input.customWaypoint.x);
    const wy = toMiniY(input.customWaypoint.z);
    ctx.fillStyle = '#00e5ff';
    ctx.strokeStyle = '#020617';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(wx, wy, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // 5. Mission checkpoints & rivals
  if (input.checkpoints && input.checkpoints.length > 0) {
    const activeIdx = input.checkpointIndex ?? 0;
    for (let i = 0; i < input.checkpoints.length; i++) {
      const cx = toMiniX(input.checkpoints[i].x);
      const cy = toMiniY(input.checkpoints[i].z);
      ctx.fillStyle = i === activeIdx ? '#facc15' : i < activeIdx ? '#22c55e' : '#38bdf8';
      ctx.beginPath();
      ctx.arc(cx, cy, i === activeIdx ? 4.5 : 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  if (input.rivals) {
    ctx.fillStyle = '#f97316';
    for (const r of input.rivals) {
      ctx.beginPath();
      ctx.arc(toMiniX(r.x), toMiniY(r.z), 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 6. Nearby service stations, dealerships & landmarks
  for (const st of SERVICE_STATIONS) {
    const sx = toMiniX(st.x);
    const sy = toMiniY(st.z);
    ctx.fillStyle = st.type === 'service' ? '#22d3ee' : '#fbbf24';
    ctx.strokeStyle = '#020617';
    ctx.lineWidth = 1;
    ctx.fillRect(sx - 3.5, sy - 3.5, 7, 7);
    ctx.strokeRect(sx - 3.5, sy - 3.5, 7, 7);
  }
  for (const lm of LANDMARKS) {
    const lx = toMiniX(lm.x);
    const ly = toMiniY(lm.z);
    ctx.fillStyle = lm.color;
    ctx.beginPath();
    ctx.arc(lx, ly, 3.2, 0, Math.PI * 2);
    ctx.fill();
  }

  // 6B. Nearby Shrines & Combat Arena on Minimap
  for (const shrine of SAFE_RESTING_POINTS) {
    const sx = toMiniX(shrine.x);
    const sy = toMiniY(shrine.z);
    ctx.fillStyle = '#22d3ee';
    ctx.strokeStyle = '#020617';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(sx, sy - 4.5);
    ctx.lineTo(sx + 4, sy);
    ctx.lineTo(sx, sy + 4.5);
    ctx.lineTo(sx - 4, sy);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  {
    const ax = toMiniX(TRAINING_ARENA_CENTER.x);
    const ay = toMiniY(TRAINING_ARENA_CENTER.z);
    ctx.fillStyle = '#f59e0b';
    ctx.strokeStyle = '#020617';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(ax, ay, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // 7. Optional nearby traffic/hostile & monster/boss blips
  if (input.trafficBlips) {
    for (const b of input.trafficBlips) {
      ctx.fillStyle = b.hostile ? '#ef4444' : 'rgba(226, 232, 240, 0.65)';
      ctx.beginPath();
      ctx.arc(toMiniX(b.x), toMiniY(b.z), b.hostile ? 2.8 : 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  if (input.enemyBlips) {
    for (const e of input.enemyBlips) {
      const ex = toMiniX(e.x);
      const ey = toMiniY(e.z);
      ctx.fillStyle = e.isBoss ? '#fb7185' : '#c084fc';
      ctx.strokeStyle = '#020617';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      if (e.isBoss) {
        ctx.arc(ex, ey, 5.2, 0, Math.PI * 2);
      } else {
        ctx.moveTo(ex, ey - 3.8);
        ctx.lineTo(ex + 3.6, ey);
        ctx.lineTo(ex, ey + 3.8);
        ctx.lineTo(ex - 3.6, ey);
        ctx.closePath();
      }
      ctx.fill();
      ctx.stroke();
    }
  }
  ctx.restore();

  // 8. Player Arrow (centered, pointing up in heading-up mode or rotated in north-up mode)
  ctx.save();
  ctx.translate(w * 0.5, h * 0.5);
  if (!headingUp) {
    ctx.rotate(Math.PI - input.playerHeading);
  }
  // Subtle view cone
  ctx.fillStyle = 'rgba(255, 59, 92, 0.24)';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.arc(0, 0, 20, -Math.PI * 0.72, -Math.PI * 0.28);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#ff3b5c';
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(0, -8);
  ctx.lineTo(5.2, 6);
  ctx.lineTo(0, 3);
  ctx.lineTo(-5.2, 6);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // Subtle coastal-blue radar border
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, w - 2, h - 2);
}
