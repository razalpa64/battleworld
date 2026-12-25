import * as THREE from 'three';
import { LoadedAssets } from './assetLoader';
import { ResolvedGraphicsConfig } from '../game/settings';
import {
  createWetAsphaltMaterial,
  createWetSidewalkMaterial,
  enhanceBuildingPBR,
  SharedShaderUniforms,
} from './shaders';
import { CityAISystem } from './aiSystems';
import {
  BASE_Y,
  BuildingCollider,
  getDriveHeight,
  getRegionBaseY,
  getRoadSegmentLength,
  getRoadSegmentSamples,
  getTerrainHeight,
  HarborCraneAnchor,
  HarborContainerAnchor,
  LANDMARKS,
  ROAD_SEGMENTS,
  SERVICE_STATIONS,
  ServiceStationDef,
  WATER_LEVEL,
  WORLD_HALF,
} from './worldData';

export interface WorldChunk {
  cx: number;
  cz: number;
  key: string;
  group: THREE.Group;
  center: THREE.Vector3;
  radius: number;
  active: boolean;
}

export interface WorldBuildResult {
  colliders: BuildingCollider[];
  chunks: WorldChunk[];
  oceanMesh: THREE.Mesh;
  roadMaterials: THREE.MeshStandardMaterial[];
  stationBeacons: { station: ServiceStationDef; ring: THREE.Mesh; pillar: THREE.Mesh }[];
  harborCraneAnchors: HarborCraneAnchor[];
  harborContainerAnchors: HarborContainerAnchor[];
  getLoadedChunkCount: () => number;
  getTotalChunkCount: () => number;
  updateStreaming: (playerPos: THREE.Vector3, cfg: ResolvedGraphicsConfig) => void;
  updateSeasonColors: (season: 'spring' | 'summer' | 'autumn' | 'winter', nightFactor: number) => void;
  updateAmbience: (time: number) => void;
  setWetness: (wetness: number) => void;
  dispose: () => void;
}

const CHUNK_SIZE = 160;
const CHUNK_GRID_HALF = Math.floor(WORLD_HALF / CHUNK_SIZE);

export async function buildSolaraBayWorld(
  scene: THREE.Scene,
  assets: LoadedAssets,
  sharedUniforms: SharedShaderUniforms,
  cfg: ResolvedGraphicsConfig,
  aiSystem: CityAISystem,
  onStageProgress?: (fraction: number, label: string) => void
): Promise<WorldBuildResult> {
  const rootGroup = new THREE.Group();
  rootGroup.name = 'SolaraBayWorld';
  scene.add(rootGroup);

  const ownedGeos: THREE.BufferGeometry[] = [];
  const ownedMats: THREE.Material[] = [];
  const colliders: BuildingCollider[] = [];
  const roadMaterials: THREE.MeshStandardMaterial[] = [];
  const stationBeacons: { station: ServiceStationDef; ring: THREE.Mesh; pillar: THREE.Mesh }[] = [];
  const harborCraneAnchors: HarborCraneAnchor[] = [];
  const harborContainerAnchors: HarborContainerAnchor[] = [];

  const keepGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    ownedGeos.push(g);
    return g;
  };
  const keepMat = <T extends THREE.Material>(m: T): T => {
    ownedMats.push(m);
    return m;
  };

  let seed = 20261225;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const randRange = (a: number, b: number) => a + rand() * (b - a);
  const nextTick = () => new Promise<void>((r) => setTimeout(r, 0));

  // 1. TERRAIN MESH (1480m x 1480m heightfield matching getTerrainHeight EXACTLY)
  onStageProgress?.(0.12, 'Sculpting Solara Bay terrain & coastal bay...');
  await nextTick();

  const TERRAIN_SEG = cfg.terrainDetail === 'low' ? 76 : cfg.terrainDetail === 'medium' ? 96 : 112;
  const terrainGeo = keepGeo(new THREE.PlaneGeometry(WORLD_HALF * 2, WORLD_HALF * 2, TERRAIN_SEG, TERRAIN_SEG));
  terrainGeo.rotateX(-Math.PI / 2);
  const posAttr = terrainGeo.attributes.position as THREE.BufferAttribute;
  const colorsArr = new Float32Array(posAttr.count * 3);
  const col = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const y = getTerrainHeight(x, z);
    posAttr.setY(i, y);

    if (x > 265 && z < 130 && y < 2.6) col.setHex(0xd8c39e);
    else if (z > 125 && x > 260) col.setHex(0x5b626c);
    else if (z < -210) col.setHex(y > 26 ? 0x6b727d : 0x3f5e3e);
    else if (x < -180 && z > -165) col.setHex(0x4b7a46);
    else if (x >= -185 && x <= 260 && z >= -205 && z <= 220) col.setHex(0x3d444f);
    else col.setHex(0x487046);

    colorsArr[i * 3] = col.r;
    colorsArr[i * 3 + 1] = col.g;
    colorsArr[i * 3 + 2] = col.b;
  }
  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colorsArr, 3));
  terrainGeo.computeVertexNormals();

  const terrainMat = keepMat(
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.92,
      metalness: 0.04,
      map: assets.pbr.grass.map,
    })
  );
  terrainMat.map = assets.pbr.grass.map.clone();
  terrainMat.map.wrapS = terrainMat.map.wrapT = THREE.RepeatWrapping;
  terrainMat.map.repeat.set(64, 64);
  terrainMat.map.needsUpdate = true;

  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = cfg.shadowsEnabled;
  terrainMesh.name = 'SolaraTerrain';
  rootGroup.add(terrainMesh);

  // 2. ANIMATED SOLARA BAY OCEAN WATER
  onStageProgress?.(0.25, 'Building roads, bridges & Bayview Arch...');
  await nextTick();

  const oceanGeo = keepGeo(new THREE.PlaneGeometry(920, WORLD_HALF * 2.2, 36, 36));
  oceanGeo.rotateX(-Math.PI / 2);
  const oceanMat = keepMat(
    new THREE.MeshStandardMaterial({
      color: 0x0b4a6f,
      roughness: 0.14,
      metalness: 0.42,
      transparent: true,
      opacity: 0.92,
    })
  );
  const oceanMesh = new THREE.Mesh(oceanGeo, oceanMat);
  oceanMesh.position.set(340, WATER_LEVEL, 0);
  oceanMesh.receiveShadow = cfg.shadowsEnabled;
  oceanMesh.name = 'SolaraBayOcean';
  rootGroup.add(oceanMesh);

  // 3. CONNECTED ROAD NETWORK, SIDEWALKS, MARKINGS & BAYVIEW ARCH BRIDGE
  const roadMat = keepMat(createWetAsphaltMaterial(assets.pbr.asphaltFresh, sharedUniforms));
  const boulevardMat = keepMat(createWetAsphaltMaterial(assets.pbr.roadMarked, sharedUniforms));
  const sidewalkMat = keepMat(createWetSidewalkMaterial(assets.pbr.pavement, sharedUniforms));
  roadMaterials.push(roadMat, boulevardMat);

  const stripeYellowMat = keepMat(new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.55 }));
  const stripeWhiteMat = keepMat(new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.55 }));
  const concreteBridgeMat = keepMat(
    enhanceBuildingPBR(assets.pbr.concrete, { roughness: 0.72, metalness: 0.08, color: 0xcbd5e1 })
  );
  const steelMat = keepMat(new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.65, roughness: 0.38 }));
  const archAccentMat = keepMat(new THREE.MeshStandardMaterial({ color: 0x0284c7, metalness: 0.55, roughness: 0.32 }));

  const buildRoadRibbon = (
    pts: { x: number; y: number; z: number }[],
    width: number,
    yOffset: number,
    mat: THREE.Material,
    castShadow = false
  ) => {
    if (pts.length < 2) return;
    const count = pts.length;
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    let accumLen = 0;

    for (let i = 0; i < count; i++) {
      const p = pts[i];
      const prev = pts[Math.max(0, i - 1)];
      const next = pts[Math.min(count - 1, i + 1)];
      let dx = next.x - prev.x;
      let dz = next.z - prev.z;
      const l = Math.hypot(dx, dz) || 1;
      dx /= l;
      dz /= l;
      const rx = -dz * (width * 0.5);
      const rz = dx * (width * 0.5);

      if (i > 0) accumLen += Math.hypot(p.x - prev.x, p.z - prev.z);
      const vCoord = accumLen / 10;

      positions.push(p.x - rx, p.y + yOffset, p.z - rz);
      positions.push(p.x + rx, p.y + yOffset, p.z + rz);
      uvs.push(0, vCoord, width / 10, vCoord);

      if (i < count - 1) {
        const base = i * 2;
        indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    keepGeo(geo);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = cfg.shadowsEnabled;
    mesh.castShadow = castShadow && cfg.shadowsEnabled;
    rootGroup.add(mesh);
  };

  const buildCenterLineRibbon = (
    pts: { x: number; y: number; z: number }[],
    offsetRight: number,
    lineWidth: number,
    yOffset: number,
    mat: THREE.Material
  ) => {
    if (pts.length < 2) return;
    const positions: number[] = [];
    const indices: number[] = [];
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const prev = pts[Math.max(0, i - 1)];
      const next = pts[Math.min(pts.length - 1, i + 1)];
      let dx = next.x - prev.x;
      let dz = next.z - prev.z;
      const l = Math.hypot(dx, dz) || 1;
      dx /= l;
      dz /= l;
      const rx = -dz;
      const rz = dx;
      const cx = p.x + rx * offsetRight;
      const cz = p.z + rz * offsetRight;
      const hw = lineWidth * 0.5;
      positions.push(cx - rx * hw, p.y + yOffset, cz - rz * hw);
      positions.push(cx + rx * hw, p.y + yOffset, cz + rz * hw);
      if (i < pts.length - 1) {
        const b = i * 2;
        indices.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    keepGeo(geo);
    const m = new THREE.Mesh(geo, mat);
    m.receiveShadow = false;
    rootGroup.add(m);
  };

  for (const seg of ROAD_SEGMENTS) {
    const pts = getRoadSegmentSamples(seg);
    if (pts.length < 2) continue;
    const segLen = getRoadSegmentLength(seg);
    const isDowntownWide = seg.kind === 'boulevard';
    buildRoadRibbon(pts, seg.width, 0.02, isDowntownWide ? boulevardMat : roadMat, Boolean(seg.isBridge));

    if (!seg.isBridge && seg.kind !== 'mountain') {
      const swWidth = isDowntownWide ? 3.8 : 2.8;
      const buildSideStrip = (side: -1 | 1) => {
        const positions: number[] = [];
        const uvs: number[] = [];
        const indices: number[] = [];
        let accum = 0;
        const halfW = seg.width * 0.5;
        for (let i = 0; i < pts.length; i++) {
          const p = pts[i];
          const prev = pts[Math.max(0, i - 1)];
          const next = pts[Math.min(pts.length - 1, i + 1)];
          let dx = next.x - prev.x;
          let dz = next.z - prev.z;
          const l = Math.hypot(dx, dz) || 1;
          dx /= l;
          dz /= l;
          const rx = -dz * side;
          const rz = dx * side;
          if (i > 0) accum += Math.hypot(p.x - prev.x, p.z - prev.z);
          const v = accum / 8;
          const innerX = p.x + rx * halfW;
          const innerZ = p.z + rz * halfW;
          const outerX = p.x + rx * (halfW + swWidth);
          const outerZ = p.z + rz * (halfW + swWidth);
          const swY = p.y + 0.16;
          positions.push(innerX, swY, innerZ, outerX, swY, outerZ);
          uvs.push(0, v, 1, v);
          if (i < pts.length - 1) {
            const b = i * 2;
            if (side === 1) indices.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
            else indices.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
          }
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
        geo.setIndex(indices);
        geo.computeVertexNormals();
        keepGeo(geo);
        const m = new THREE.Mesh(geo, sidewalkMat);
        m.receiveShadow = cfg.shadowsEnabled;
        rootGroup.add(m);
      };
      buildSideStrip(-1);
      buildSideStrip(1);
    }

    const isYellow = seg.kind === 'boulevard' || seg.kind === 'highway' || seg.kind === 'bridge' || seg.kind === 'mountain';
    if (isYellow) {
      buildCenterLineRibbon(pts, -0.22, 0.16, 0.065, stripeYellowMat);
      buildCenterLineRibbon(pts, 0.22, 0.16, 0.065, stripeYellowMat);
    } else {
      buildCenterLineRibbon(pts, 0, 0.15, 0.065, stripeYellowMat);
    }
    buildCenterLineRibbon(pts, -(seg.width * 0.5 - 0.55), 0.14, 0.065, stripeWhiteMat);
    buildCenterLineRibbon(pts, seg.width * 0.5 - 0.55, 0.14, 0.065, stripeWhiteMat);

    if (seg.isBridge) {
      const bridgePts = pts;
      const deckLen = segLen;
      const midPt = bridgePts[Math.floor(bridgePts.length / 2)];
      const deckBox = keepGeo(new THREE.BoxGeometry(seg.width + 2.2, 1.35, deckLen + 4));
      const deckMesh = new THREE.Mesh(deckBox, concreteBridgeMat);
      deckMesh.position.set(midPt.x, midPt.y - 0.68, midPt.z);
      const firstP = bridgePts[0];
      const lastP = bridgePts[bridgePts.length - 1];
      deckMesh.rotation.y = Math.atan2(lastP.x - firstP.x, lastP.z - firstP.z);
      deckMesh.castShadow = cfg.shadowsEnabled;
      deckMesh.receiveShadow = cfg.shadowsEnabled;
      rootGroup.add(deckMesh);

      const pierCount = 6;
      const pierGeo = keepGeo(new THREE.BoxGeometry(seg.width * 0.85, 14, 3.2));
      const railingGeo = keepGeo(new THREE.BoxGeometry(0.45, 1.15, deckLen));
      for (let i = 0; i < pierCount; i++) {
        const t = 0.14 + (i / (pierCount - 1)) * 0.72;
        const idx = Math.min(bridgePts.length - 1, Math.floor(t * (bridgePts.length - 1)));
        const bp = bridgePts[idx];
        const pier = new THREE.Mesh(pierGeo, concreteBridgeMat);
        pier.position.set(bp.x, bp.y - 7.2, bp.z);
        pier.rotation.y = deckMesh.rotation.y;
        rootGroup.add(pier);
      }

      const archSegs = 14;
      const archGeo = keepGeo(new THREE.BoxGeometry(0.75, 0.95, 6.2));
      const pillarGeo = keepGeo(new THREE.BoxGeometry(0.32, 1.0, 0.32));
      for (const side of [-1, 1]) {
        const archBaseX = midPt.x + Math.cos(deckMesh.rotation.y) * (side * (seg.width * 0.5 + 0.7));
        const archBaseZ = midPt.z - Math.sin(deckMesh.rotation.y) * (side * (seg.width * 0.5 + 0.7));
        for (let a = 0; a < archSegs; a++) {
          const u = (a / (archSegs - 1)) * 2 - 1;
          const along = u * (deckLen * 0.42);
          const archY = midPt.y + 0.4 + Math.cos(u * Math.PI * 0.5) * 11.2;
          const px = archBaseX + Math.sin(deckMesh.rotation.y) * along;
          const pz = archBaseZ + Math.cos(deckMesh.rotation.y) * along;
          const rib = new THREE.Mesh(archGeo, archAccentMat);
          rib.position.set(px, archY, pz);
          rib.rotation.y = deckMesh.rotation.y;
          rootGroup.add(rib);

          if (a > 0 && a < archSegs - 1) {
            const rodH = Math.max(0.5, archY - midPt.y);
            const rod = new THREE.Mesh(pillarGeo, steelMat);
            rod.position.set(px, midPt.y + rodH * 0.5, pz);
            rod.scale.y = rodH;
            rootGroup.add(rod);
          }
        }
        const rail = new THREE.Mesh(railingGeo, steelMat);
        rail.position.set(archBaseX, midPt.y + 0.55, archBaseZ);
        rail.rotation.y = deckMesh.rotation.y;
        rootGroup.add(rail);
      }
    }

    if (seg.kind === 'mountain') {
      const railPostGeo = keepGeo(new THREE.BoxGeometry(0.35, 0.95, 3.8));
      for (let i = 2; i < pts.length - 2; i += 2) {
        const p = pts[i];
        const prev = pts[i - 1];
        const next = pts[i + 1];
        const angle = Math.atan2(next.x - prev.x, next.z - prev.z);
        const rx = -Math.cos(angle) * (seg.width * 0.5 + 0.35);
        const rz = Math.sin(angle) * (seg.width * 0.5 + 0.35);
        for (const s of [-1, 1]) {
          const g = new THREE.Mesh(railPostGeo, steelMat);
          g.position.set(p.x + rx * s, p.y + 0.45, p.z + rz * s);
          g.rotation.y = angle;
          rootGroup.add(g);
        }
      }
    }
  }

  // 4. STREET LAMPS, CROSSWALKS & BATCHED TRAFFIC SIGNALS (2 DRAW CALLS!)
  const lampPoleGeo = keepGeo(new THREE.CylinderGeometry(0.12, 0.16, 6.8, 6));
  const lampArmGeo = keepGeo(new THREE.BoxGeometry(1.6, 0.16, 0.16));
  const lampBulbGeo = keepGeo(new THREE.BoxGeometry(0.7, 0.18, 0.32));
  const lampPoleMat = keepMat(new THREE.MeshStandardMaterial({ color: 0x1f2937, metalness: 0.7, roughness: 0.35 }));
  const lampBulbMat = keepMat(
    new THREE.MeshStandardMaterial({ color: 0xfef3c7, emissive: 0xfde68a, emissiveIntensity: 0.7 })
  );

  const lampPositions: { x: number; y: number; z: number; rotY: number }[] = [];

  for (const seg of ROAD_SEGMENTS) {
    if (seg.kind === 'mountain') continue;
    const pts = getRoadSegmentSamples(seg);
    const spacing = seg.kind === 'boulevard' ? 22 : 30;
    const step = Math.max(1, Math.floor(spacing / 6));
    const halfW = seg.width * 0.5 + 1.4;

    for (let i = 1; i < pts.length - 1; i += step) {
      const p = pts[i];
      const prev = pts[i - 1];
      const next = pts[i + 1];
      const dx = next.x - prev.x;
      const dz = next.z - prev.z;
      const l = Math.hypot(dx, dz) || 1;
      const rx = (-dz / l) * halfW;
      const rz = (dx / l) * halfW;
      const rotY = Math.atan2(dx, dz);

      const nearIntersection =
        seg.kind === 'boulevard' &&
        [-180, -60, 60, 180].some((iz) => Math.abs(p.z - iz) < 14) &&
        [-160, -40, 80, 200].some((ix) => Math.abs(p.x - ix) < 14);
      if (nearIntersection) continue;

      for (const s of [-1, 1]) {
        const lx = p.x + rx * s;
        const lz = p.z + rz * s;
        const ly = getDriveHeight(lx, lz);
        lampPositions.push({ x: lx, y: ly, z: lz, rotY: rotY + (s === 1 ? -Math.PI / 2 : Math.PI / 2) });
      }
    }
  }

  const poleInst = new THREE.InstancedMesh(lampPoleGeo, lampPoleMat, Math.max(1, lampPositions.length));
  const armInst = new THREE.InstancedMesh(lampArmGeo, lampPoleMat, Math.max(1, lampPositions.length));
  const bulbInst = new THREE.InstancedMesh(lampBulbGeo, lampBulbMat, Math.max(1, lampPositions.length));
  const dummy = new THREE.Object3D();

  for (let i = 0; i < lampPositions.length; i++) {
    const lp = lampPositions[i];
    dummy.position.set(lp.x, lp.y + 3.4, lp.z);
    dummy.rotation.set(0, lp.rotY, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    poleInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(lp.x + Math.sin(lp.rotY) * 0.7, lp.y + 6.72, lp.z + Math.cos(lp.rotY) * 0.7);
    dummy.updateMatrix();
    armInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(lp.x + Math.sin(lp.rotY) * 1.35, lp.y + 6.62, lp.z + Math.cos(lp.rotY) * 1.35);
    dummy.updateMatrix();
    bulbInst.setMatrixAt(i, dummy.matrix);
  }
  poleInst.instanceMatrix.needsUpdate = true;
  armInst.instanceMatrix.needsUpdate = true;
  bulbInst.instanceMatrix.needsUpdate = true;
  rootGroup.add(poleInst, armInst, bulbInst);

  const dtXs = [-160, 80];
  const dtZs = [-180, -60, 60, 180];
  const crosswalkGeo = keepGeo(new THREE.PlaneGeometry(11, 2.2));
  crosswalkGeo.rotateX(-Math.PI / 2);
  const crosswalkMat = keepMat(new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.75 }));
  const signalPoleGeo = keepGeo(new THREE.CylinderGeometry(0.14, 0.18, 6.4, 6));
  const signalBoxGeo = keepGeo(new THREE.BoxGeometry(0.42, 1.45, 0.42));
  const signalBoxMat = keepMat(new THREE.MeshStandardMaterial({ color: 0x111827, metalness: 0.5, roughness: 0.4 }));

  for (const ix of dtXs) {
    for (const iz of dtZs) {
      for (const side of [-1, 1]) {
        const cw1 = new THREE.Mesh(crosswalkGeo, crosswalkMat);
        cw1.position.set(ix, BASE_Y + 0.075, iz + side * 10.5);
        rootGroup.add(cw1);

        const px = ix + side * 10.2;
        const pz = iz - side * 10.2;
        const pole = new THREE.Mesh(signalPoleGeo, lampPoleMat);
        pole.position.set(px, BASE_Y + 3.2, pz);
        const head = new THREE.Mesh(signalBoxGeo, signalBoxMat);
        head.position.set(px, BASE_Y + 5.82, pz);
        rootGroup.add(pole, head);
        aiSystem.registerTrafficSignalLens(px, pz, true, true);
      }
    }
  }

  // 5. DISTRICT ARCHITECTURE
  onStageProgress?.(0.46, 'Constructing Aurora Downtown, Marina, Suburbs, Docks & Sierra Crest...');
  await nextTick();

  const glassTowerMat = keepMat(
    enhanceBuildingPBR(assets.facades.curtainwall as unknown as LoadedAssets['pbr']['concrete'], {
      roughness: 0.26,
      metalness: 0.42,
      color: 0xdbeafe,
    })
  );
  const storefrontMat = keepMat(
    enhanceBuildingPBR(assets.facades.storefront as unknown as LoadedAssets['pbr']['concrete'], {
      roughness: 0.55,
      metalness: 0.12,
      color: 0xf8fafc,
    })
  );
  const brickMat = keepMat(
    enhanceBuildingPBR(assets.pbr.redBrick, { roughness: 0.82, metalness: 0.04, color: 0xd6c3b3 })
  );
  const concreteBldgMat = keepMat(
    enhanceBuildingPBR(assets.pbr.precastWall, { roughness: 0.72, metalness: 0.08, color: 0xe2e8f0 })
  );
  const stuccoWarmMat = keepMat(new THREE.MeshStandardMaterial({ color: 0xf3e7d3, roughness: 0.82 }));
  const roofTerracottaMat = keepMat(new THREE.MeshStandardMaterial({ color: 0xb45309, roughness: 0.78 }));
  const warehouseMetalMat = keepMat(new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.45, roughness: 0.55 }));

  const towerBoxes: { x: number; y: number; z: number; w: number; h: number; d: number; matType: number }[] = [];
  const downtownBlockCentersX = [-100, 20, 140];
  const downtownBlockCentersZ = [-120, 0, 120];

  for (let bx = 0; bx < downtownBlockCentersX.length; bx++) {
    for (let bz = 0; bz < downtownBlockCentersZ.length; bz++) {
      const cx = downtownBlockCentersX[bx];
      const cz = downtownBlockCentersZ[bz];
      if (bx === 1 && bz === 1) continue;

      if (bx === 1 && bz === 2) {
        towerBoxes.push({ x: 52, y: BASE_Y + 9, z: 120, w: 22, h: 18, d: 32, matType: 1 });
        colliders.push({ x: 52, z: 120, halfW: 11.5, halfD: 16.5, height: 18 });
        continue;
      }
      if (bx === 2 && bz === 2) {
        towerBoxes.push({ x: 174, y: BASE_Y + 14, z: 120, w: 22, h: 28, d: 36, matType: 0 });
        colliders.push({ x: 174, z: 120, halfW: 11.5, halfD: 18.5, height: 28 });
        continue;
      }

      const offsets: [number, number][] = [
        [-16, -15],
        [16, 15],
      ];
      for (let k = 0; k < offsets.length; k++) {
        const px = cx + offsets[k][0];
        const pz = cz + offsets[k][1];
        const isSkyline = bz === 0 || (bx === 0 && bz === 1);
        const h = isSkyline ? randRange(28, 64) : randRange(16, 34);
        const w = randRange(20, 26);
        const d = randRange(20, 26);
        const matType = isSkyline ? 0 : (bx + bz + k) % 2 === 0 ? 1 : 2;
        towerBoxes.push({ x: px, y: BASE_Y + h * 0.5, z: pz, w, h, d, matType });
        colliders.push({ x: px, z: pz, halfW: w * 0.5 + 0.4, halfD: d * 0.5 + 0.4, height: h });
      }
    }
  }

  const perimeterTowers: [number, number, number, number][] = [
    [-206, -125, 26, 42], [-206, -5, 26, 38], [-206, 115, 24, 30],
    [-100, -206, 28, 46], [20, -206, 26, 52], [145, -206, 26, 44],
    [242, -118, 22, 26], [242, 2, 22, 22],
  ];
  for (let i = 0; i < perimeterTowers.length; i++) {
    const [x, z, size, h] = perimeterTowers[i];
    towerBoxes.push({ x, y: BASE_Y + h * 0.5, z, w: size, h, d: size, matType: i % 3 });
    colliders.push({ x, z, halfW: size * 0.5 + 0.4, halfD: size * 0.5 + 0.4, height: h });
  }

  const unitBox = keepGeo(new THREE.BoxGeometry(1, 1, 1));
  const bldgMats = [glassTowerMat, storefrontMat, brickMat];
  for (let mt = 0; mt < 3; mt++) {
    const list = towerBoxes.filter((b) => b.matType === mt);
    const inst = new THREE.InstancedMesh(unitBox, bldgMats[mt], Math.max(1, list.length));
    inst.castShadow = cfg.shadowsEnabled;
    inst.receiveShadow = cfg.shadowsEnabled;
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      dummy.position.set(b.x, b.y, b.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(b.w, b.h, b.d);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    }
    inst.instanceMatrix.needsUpdate = true;
    rootGroup.add(inst);
  }

  const podiumInst = new THREE.InstancedMesh(unitBox, concreteBldgMat, Math.max(1, towerBoxes.length));
  const crownMat = keepMat(new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0ea5e9, emissiveIntensity: 1.1 }));
  const crownInst = new THREE.InstancedMesh(unitBox, crownMat, Math.max(1, towerBoxes.length));
  for (let i = 0; i < towerBoxes.length; i++) {
    const b = towerBoxes[i];
    dummy.position.set(b.x, BASE_Y + 2.4, b.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(b.w + 1.4, 4.8, b.d + 1.4);
    dummy.updateMatrix();
    podiumInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(b.x, BASE_Y + b.h + 0.4, b.z);
    dummy.scale.set(b.w * 0.72, 0.9, b.d * 0.72);
    dummy.updateMatrix();
    crownInst.setMatrixAt(i, dummy.matrix);
  }
  podiumInst.instanceMatrix.needsUpdate = true;
  crownInst.instanceMatrix.needsUpdate = true;
  rootGroup.add(podiumInst, crownInst);

  // 5B. AURORA PLAZA PARK
  const plazaGrassMat = keepMat(new THREE.MeshStandardMaterial({ color: 0x3f7a44, roughness: 0.9 }));
  const plazaGrass = new THREE.Mesh(keepGeo(new THREE.BoxGeometry(76, 0.24, 74)), plazaGrassMat);
  plazaGrass.position.set(20, BASE_Y + 0.1, 0);
  plazaGrass.receiveShadow = cfg.shadowsEnabled;
  rootGroup.add(plazaGrass);

  const pathNS = new THREE.Mesh(keepGeo(new THREE.BoxGeometry(8, 0.08, 74)), sidewalkMat);
  pathNS.position.set(20, BASE_Y + 0.25, 0);
  const pathEW = new THREE.Mesh(keepGeo(new THREE.BoxGeometry(76, 0.08, 8)), sidewalkMat);
  pathEW.position.set(20, BASE_Y + 0.25, 0);
  rootGroup.add(pathNS, pathEW);

  const basinMat = keepMat(new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.4 }));
  const waterJetMat = keepMat(
    new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0284c7, emissiveIntensity: 1.1, roughness: 0.15 })
  );
  const basin = new THREE.Mesh(keepGeo(new THREE.CylinderGeometry(6.4, 6.8, 0.95, 24)), basinMat);
  basin.position.set(20, BASE_Y + 0.55, 0);
  const fountainPool = new THREE.Mesh(keepGeo(new THREE.CylinderGeometry(5.8, 5.8, 0.25, 24)), waterJetMat);
  fountainPool.position.set(20, BASE_Y + 1.02, 0);
  const obelisk = new THREE.Mesh(keepGeo(new THREE.CylinderGeometry(0.65, 1.75, 9.2, 8)), archAccentMat);
  obelisk.position.set(20, BASE_Y + 5.4, 0);
  const orb = new THREE.Mesh(keepGeo(new THREE.OctahedronGeometry(1.45, 1)), crownMat);
  orb.position.set(20, BASE_Y + 11.4, 0);
  rootGroup.add(basin, fountainPool, obelisk, orb);
  colliders.push({ x: 20, z: 0, halfW: 6.6, halfD: 6.6, height: 10 });

  // 5C. PALM HEIGHTS SUBURBS
  const villaBoxes: { x: number; y: number; z: number; w: number; h: number; d: number; rotY: number }[] = [];
  const villaPositions: [number, number, number][] = [
    [-235, -110, 0], [-295, -105, 0], [-370, -105, 0.1], [-440, -55, 0],
    [-235, -25, 0], [-295, -20, 0], [-420, 15, 0.2], [-445, 95, 0],
    [-385, 115, 0], [-220, 115, 0], [-290, 255, 0], [-235, 245, 0.1],
    [-410, 255, 0], [-360, 295, 0], [-490, 150, 0.15], [-485, 255, 0],
    [-265, -80, 0], [-365, -25, 0.1], [-215, 22, 0],
  ];
  for (const [vx, vz, rot] of villaPositions) {
    const groundY = getTerrainHeight(vx, vz);
    const w = randRange(12, 17);
    const d = randRange(10, 14);
    const h = randRange(5.2, 8.2);
    villaBoxes.push({ x: vx, y: groundY + h * 0.5, z: vz, w, h, d, rotY: rot });
    colliders.push({ x: vx, z: vz, halfW: w * 0.5 + 0.4, halfD: d * 0.5 + 0.4, height: h + 3.5 });
  }
  const villaInst = new THREE.InstancedMesh(unitBox, stuccoWarmMat, Math.max(1, villaBoxes.length));
  const villaRoofGeo = keepGeo(new THREE.ConeGeometry(1, 1, 4));
  villaRoofGeo.rotateY(Math.PI / 4);
  const villaRoofInst = new THREE.InstancedMesh(villaRoofGeo, roofTerracottaMat, Math.max(1, villaBoxes.length));
  villaInst.castShadow = cfg.shadowsEnabled;
  villaInst.receiveShadow = cfg.shadowsEnabled;
  villaRoofInst.castShadow = cfg.shadowsEnabled;

  for (let i = 0; i < villaBoxes.length; i++) {
    const v = villaBoxes[i];
    dummy.position.set(v.x, v.y, v.z);
    dummy.rotation.set(0, v.rotY, 0);
    dummy.scale.set(v.w, v.h, v.d);
    dummy.updateMatrix();
    villaInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(v.x, v.y + v.h * 0.5 + 2.1, v.z);
    dummy.scale.set(v.w * 0.78, 3.8, v.d * 0.78);
    dummy.updateMatrix();
    villaRoofInst.setMatrixAt(i, dummy.matrix);
  }
  villaInst.instanceMatrix.needsUpdate = true;
  villaRoofInst.instanceMatrix.needsUpdate = true;
  rootGroup.add(villaInst, villaRoofInst);

  const rbY = getDriveHeight(-330, 190);
  const rbIsland = new THREE.Mesh(keepGeo(new THREE.CylinderGeometry(5.2, 5.6, 0.8, 20)), concreteBldgMat);
  rbIsland.position.set(-330, rbY + 0.3, 190);
  const rbGreen = new THREE.Mesh(keepGeo(new THREE.CylinderGeometry(4.5, 4.5, 0.3, 20)), plazaGrassMat);
  rbGreen.position.set(-330, rbY + 0.75, 190);
  const rbPalmTrunk = new THREE.Mesh(keepGeo(new THREE.CylinderGeometry(0.35, 0.55, 5.5, 7)), brickMat);
  rbPalmTrunk.position.set(-330, rbY + 3.6, 190);
  const rbCrown = new THREE.Mesh(keepGeo(new THREE.DodecahedronGeometry(2.6, 1)), plazaGrassMat);
  rbCrown.position.set(-330, rbY + 6.8, 190);
  rootGroup.add(rbIsland, rbGreen, rbPalmTrunk, rbCrown);
  colliders.push({ x: -330, z: 190, halfW: 5.4, halfD: 5.4, height: 7 });

  // 5D. IRONWORKS DOCKS
  const warehouseDefs: [number, number, number, number, number][] = [
    [355, 200, 42, 11, 22], [358, 275, 46, 12, 24], [485, 295, 42, 11, 26], [478, 215, 38, 10, 22],
  ];
  for (const [wx, wz, w, h, d] of warehouseDefs) {
    const gy = getTerrainHeight(wx, wz);
    const wh = new THREE.Mesh(unitBox, warehouseMetalMat);
    wh.position.set(wx, gy + h * 0.5, wz);
    wh.scale.set(w, h, d);
    wh.castShadow = cfg.shadowsEnabled;
    wh.receiveShadow = cfg.shadowsEnabled;
    rootGroup.add(wh);
    colliders.push({ x: wx, z: wz, halfW: w * 0.5 + 0.5, halfD: d * 0.5 + 0.5, height: h });
  }

  const craneYellowMat = keepMat(new THREE.MeshStandardMaterial({ color: 0xd97706, metalness: 0.5, roughness: 0.42 }));
  const craneLocs: [number, number, number][] = [
    [525, 255, 0], [528, 325, 0], [455, 360, Math.PI / 2],
  ];
  const legGeo = keepGeo(new THREE.BoxGeometry(1.2, 24, 1.2));
  const beamGeo = keepGeo(new THREE.BoxGeometry(26, 1.6, 2.2));
  for (let i = 0; i < craneLocs.length; i++) {
    const [cx, cz, rotY] = craneLocs[i];
    const gy = getTerrainHeight(cx, cz);
    const craneGroup = new THREE.Group();
    craneGroup.position.set(cx, gy, cz);
    craneGroup.rotation.y = rotY;

    for (const lx of [-6.5, 6.5]) {
      for (const lz of [-3.2, 3.2]) {
        const leg = new THREE.Mesh(legGeo, craneYellowMat);
        leg.position.set(lx, 12, lz);
        leg.castShadow = cfg.shadowsEnabled;
        craneGroup.add(leg);
      }
    }
    const topBeam = new THREE.Mesh(beamGeo, craneYellowMat);
    topBeam.position.set(-2, 24.2, 0);
    topBeam.castShadow = cfg.shadowsEnabled;
    craneGroup.add(topBeam);
    rootGroup.add(craneGroup);
    harborCraneAnchors.push({ x: cx, y: gy, z: cz, rotY });
  }

  const containerColors = [0x1d4ed8, 0xb91c1c, 0x0f766e];
  const containerGeo = keepGeo(new THREE.BoxGeometry(6.2, 2.65, 2.5));
  const containerBuckets: { x: number; y: number; z: number; rotY: number }[][] = [[], [], []];
  const containerCoords: [number, number, number][] = [
    [388, 318, 0], [388, 325, 0], [398, 318, 0], [398, 325, 0],
    [368, 342, Math.PI / 2], [375, 342, Math.PI / 2], [382, 342, Math.PI / 2],
    [438, 344, 0], [438, 351, 0], [448, 344, 0], [500, 165, 0], [500, 172, 0],
  ];
  for (let i = 0; i < containerCoords.length; i++) {
    const [x, z, rotY] = containerCoords[i];
    const gy = getTerrainHeight(x, z);
    const stackH = i % 3 === 0 ? 2 : 1;
    for (let s = 0; s < stackH; s++) {
      containerBuckets[(i + s) % 3].push({ x, y: gy + 1.35 + s * 2.7, z, rotY });
    }
    harborContainerAnchors.push({ x, y: gy, z, rotY });
    colliders.push({
      x,
      z,
      halfW: rotY === 0 ? 3.2 : 1.4,
      halfD: rotY === 0 ? 1.4 : 3.2,
      height: stackH * 2.7,
    });
  }
  for (let c = 0; c < 3; c++) {
    const list = containerBuckets[c];
    const mat = keepMat(new THREE.MeshStandardMaterial({ color: containerColors[c], roughness: 0.62, metalness: 0.35 }));
    const inst = new THREE.InstancedMesh(containerGeo, mat, Math.max(1, list.length));
    inst.castShadow = cfg.shadowsEnabled;
    inst.receiveShadow = cfg.shadowsEnabled;
    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      dummy.position.set(it.x, it.y, it.z);
      dummy.rotation.set(0, it.rotY, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    }
    inst.instanceMatrix.needsUpdate = true;
    rootGroup.add(inst);
  }

  // 5E. PACIFIC WATERFRONT PIERS & LIGHTHOUSE
  const timberMat = keepMat(new THREE.MeshStandardMaterial({ color: 0x8b6b4a, roughness: 0.85 }));
  const pierDeckGeo = keepGeo(new THREE.BoxGeometry(175, 0.75, 16));
  const solarisPier = new THREE.Mesh(pierDeckGeo, timberMat);
  solarisPier.position.set(432, 2.95, 20);
  solarisPier.receiveShadow = cfg.shadowsEnabled;
  rootGroup.add(solarisPier);

  const eastPier = new THREE.Mesh(keepGeo(new THREE.BoxGeometry(72, 0.75, 14)), timberMat);
  eastPier.position.set(514, 2.95, 180);
  eastPier.receiveShadow = cfg.shadowsEnabled;
  rootGroup.add(eastPier);

  const pilingGeo = keepGeo(new THREE.CylinderGeometry(0.45, 0.5, 7.5, 6));
  const pilingCoords: [number, number][] = [];
  for (let px = 355; px <= 512; px += 22) {
    pilingCoords.push([px, 13.5], [px, 26.5]);
  }
  for (let pz = 345; pz <= 395; pz += 20) {
    pilingCoords.push([pz, 174.5], [pz, 185.5]);
  }
  const pilingInst = new THREE.InstancedMesh(pilingGeo, timberMat, Math.max(1, pilingCoords.length));
  for (let i = 0; i < pilingCoords.length; i++) {
    const [px, pz] = pilingCoords[i];
    dummy.position.set(px, 0.0, pz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    pilingInst.setMatrixAt(i, dummy.matrix);
  }
  pilingInst.instanceMatrix.needsUpdate = true;
  rootGroup.add(pilingInst);

  const lighthouseGroup = new THREE.Group();
  lighthouseGroup.position.set(522, 3.32, 20);
  const lhBase = new THREE.Mesh(keepGeo(new THREE.CylinderGeometry(3.2, 3.8, 14, 12)), stuccoWarmMat);
  lhBase.position.y = 7;
  const lhBand = new THREE.Mesh(keepGeo(new THREE.CylinderGeometry(3.32, 3.45, 2.6, 12)), archAccentMat);
  lhBand.position.y = 9.5;
  const lhLamp = new THREE.Mesh(keepGeo(new THREE.CylinderGeometry(2.1, 2.1, 2.8, 10)), crownMat);
  lhLamp.position.y = 15.2;
  const lhCap = new THREE.Mesh(keepGeo(new THREE.ConeGeometry(2.6, 2.4, 10)), roofTerracottaMat);
  lhCap.position.y = 17.6;
  lighthouseGroup.add(lhBase, lhBand, lhLamp, lhCap);
  rootGroup.add(lighthouseGroup);
  colliders.push({ x: 522, z: 20, halfW: 3.8, halfD: 3.8, height: 18 });

  const summitY = getTerrainHeight(-190, -504);
  const pavBase = new THREE.Mesh(keepGeo(new THREE.BoxGeometry(18, 0.6, 12)), concreteBldgMat);
  pavBase.position.set(-190, summitY + 0.3, -504);
  const pavRoof = new THREE.Mesh(keepGeo(new THREE.BoxGeometry(19, 0.8, 13)), archAccentMat);
  pavRoof.position.set(-190, summitY + 5.2, -504);
  const pavPillarGeo = keepGeo(new THREE.CylinderGeometry(0.35, 0.35, 4.8, 8));
  for (const px of [-197.5, -182.5]) {
    for (const pz of [-508.5, -499.5]) {
      const pl = new THREE.Mesh(pavPillarGeo, concreteBldgMat);
      pl.position.set(px, summitY + 2.6, pz);
      rootGroup.add(pl);
    }
  }
  rootGroup.add(pavBase, pavRoof);

  // 6. FUNCTIONAL SERVICE STATIONS (3) & HORIZON PRESTIGE MOTORS DEALERSHIP
  onStageProgress?.(0.68, 'Building service stations, dealership & district foliage...');
  await nextTick();

  const serviceCyanMat = keepMat(
    new THREE.MeshStandardMaterial({ color: 0x06b6d4, emissive: 0x06b6d4, emissiveIntensity: 1.2, metalness: 0.3, roughness: 0.3 })
  );
  const dealerGoldMat = keepMat(
    new THREE.MeshStandardMaterial({ color: 0xf59e0b, emissive: 0xd97706, emissiveIntensity: 1.0, metalness: 0.5, roughness: 0.25 })
  );
  const padMat = keepMat(new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.55, metalness: 0.15 }));

  for (const st of SERVICE_STATIONS) {
    const sy = getDriveHeight(st.x, st.z);
    const stGroup = new THREE.Group();
    stGroup.position.set(st.x, sy, st.z);

    if (st.type === 'service') {
      const pad = new THREE.Mesh(keepGeo(new THREE.BoxGeometry(18, 0.14, 16)), padMat);
      pad.position.y = 0.02;
      const canopy = new THREE.Mesh(keepGeo(new THREE.BoxGeometry(15, 1.1, 10)), serviceCyanMat);
      canopy.position.y = 4.6;
      const backOffice = new THREE.Mesh(keepGeo(new THREE.BoxGeometry(14, 4.4, 4.2)), concreteBldgMat);
      backOffice.position.set(0, 2.2, -6.2);
      const colGeo = keepGeo(new THREE.BoxGeometry(0.65, 4.5, 0.65));
      for (const px of [-6.4, 6.4]) {
        for (const pz of [-3.8, 3.8]) {
          const colM = new THREE.Mesh(colGeo, steelMat);
          colM.position.set(px, 2.25, pz);
          stGroup.add(colM);
        }
      }
      stGroup.add(pad, canopy, backOffice);
      colliders.push({ x: st.x, z: st.z - 6.2, halfW: 7.2, halfD: 2.4, height: 4.8 });
    } else {
      const pad = new THREE.Mesh(keepGeo(new THREE.BoxGeometry(28, 0.14, 22)), padMat);
      pad.position.y = 0.02;
      const showroomBody = new THREE.Mesh(keepGeo(new THREE.BoxGeometry(22, 6.2, 10)), glassTowerMat);
      showroomBody.position.set(0, 3.1, -4.5);
      const roofTrim = new THREE.Mesh(keepGeo(new THREE.BoxGeometry(23, 0.9, 11)), dealerGoldMat);
      roofTrim.position.set(0, 6.5, -4.5);
      const signBoard = new THREE.Mesh(keepGeo(new THREE.BoxGeometry(10, 1.6, 0.6)), dealerGoldMat);
      signBoard.position.set(0, 5.2, 1.0);
      stGroup.add(pad, showroomBody, roofTrim, signBoard);
      colliders.push({ x: st.x, z: st.z - 4.5, halfW: 11.4, halfD: 5.2, height: 7.0 });
    }

    const ringGeo = keepGeo(new THREE.TorusGeometry((st.radius ?? 12) * 0.62, 0.18, 8, 24));
    ringGeo.rotateX(Math.PI / 2);
    const ringMat = keepMat(
      new THREE.MeshBasicMaterial({
        color: st.type === 'service' ? 0x22d3ee : 0xfbbf24,
        transparent: true,
        opacity: 0.82,
      })
    );
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.y = 0.16;
    stGroup.add(ring);

    const pillarGeo = keepGeo(new THREE.CylinderGeometry(0.28, 0.42, 5.2, 10));
    const pillarMat = keepMat(
      new THREE.MeshBasicMaterial({
        color: st.type === 'service' ? 0x06b6d4 : 0xf59e0b,
        transparent: true,
        opacity: 0.48,
      })
    );
    const pillar = new THREE.Mesh(pillarGeo, pillarMat);
    pillar.position.y = 2.6;
    stGroup.add(pillar);

    rootGroup.add(stGroup);
    stationBeacons.push({ station: st, ring, pillar });
  }

  // 7. SPATIAL CHUNKS (160m x 160m) WITH INSTANCED FOLIAGE & HYSTERESIS
  const chunkMap = new Map<string, WorldChunk>();
  for (let cx = -CHUNK_GRID_HALF; cx < CHUNK_GRID_HALF; cx++) {
    for (let cz = -CHUNK_GRID_HALF; cz < CHUNK_GRID_HALF; cz++) {
      const key = `${cx}_${cz}`;
      const group = new THREE.Group();
      group.name = `chunk_${key}`;
      const center = new THREE.Vector3((cx + 0.5) * CHUNK_SIZE, 4, (cz + 0.5) * CHUNK_SIZE);
      const chunk: WorldChunk = { cx, cz, key, group, center, radius: CHUNK_SIZE * 0.72, active: false };
      chunkMap.set(key, chunk);
      rootGroup.add(group);
    }
  }

  const getChunkForPos = (x: number, z: number): WorldChunk | null => {
    return chunkMap.get(`${Math.floor(x / CHUNK_SIZE)}_${Math.floor(z / CHUNK_SIZE)}`) ?? null;
  };

  const palmTrunkGeo = keepGeo(new THREE.CylinderGeometry(0.22, 0.38, 6.2, 6));
  const palmCrownGeo = keepGeo(new THREE.DodecahedronGeometry(2.4, 0));
  const pineTrunkGeo = keepGeo(new THREE.CylinderGeometry(0.24, 0.36, 2.4, 5));
  const pineConeGeo = keepGeo(new THREE.ConeGeometry(2.3, 7.8, 6));
  const parkTreeCrownGeo = keepGeo(new THREE.DodecahedronGeometry(2.5, 1));
  const trunkMat = keepMat(new THREE.MeshStandardMaterial({ color: 0x6b4f3a, roughness: 0.92 }));
  const palmLeafMat = keepMat(new THREE.MeshStandardMaterial({ color: 0x2f7d4a, roughness: 0.78 }));
  const pineLeafMat = keepMat(new THREE.MeshStandardMaterial({ color: 0x24543a, roughness: 0.88 }));
  const parkLeafMat = keepMat(new THREE.MeshStandardMaterial({ color: 0x3d8b4f, roughness: 0.82 }));

  const palmsByChunk = new Map<string, { x: number; y: number; z: number; s: number }[]>();
  const pinesByChunk = new Map<string, { x: number; y: number; z: number; s: number }[]>();
  const oaksByChunk = new Map<string, { x: number; y: number; z: number; s: number }[]>();

  const pushChunkItem = (
    map: Map<string, { x: number; y: number; z: number; s: number }[]>,
    x: number,
    y: number,
    z: number,
    s: number
  ) => {
    const ch = getChunkForPos(x, z);
    if (!ch) return;
    let arr = map.get(ch.key);
    if (!arr) {
      arr = [];
      map.set(ch.key, arr);
    }
    arr.push({ x, y, z, s });
  };

  const foliageMult = cfg.vegetationMultiplier;
  const palmCount = Math.max(8, Math.floor(54 * foliageMult));
  for (let i = 0; i < palmCount; i++) {
    if (i < palmCount * 0.55) {
      const px = i % 2 === 0 ? 303 : 278;
      const pz = -175 + (i / (palmCount * 0.55)) * 285 + randRange(-3, 3);
      if (Math.abs(pz - 20) < 14) continue;
      pushChunkItem(palmsByChunk, px, getTerrainHeight(px, pz), pz, randRange(0.85, 1.25));
    } else {
      const px = randRange(-480, -215);
      const pz = randRange(-135, 285);
      if (Math.hypot(px + 330, pz - 190) < 24) continue;
      pushChunkItem(palmsByChunk, px, getTerrainHeight(px, pz), pz, randRange(0.9, 1.35));
    }
  }

  const oakCount = Math.max(8, Math.floor(42 * foliageMult));
  const plazaCorners: [number, number][] = [
    [2, -26], [38, -26], [2, 26], [38, 26], [8, -16], [32, 16], [8, 16], [32, -16],
  ];
  for (const [ox, oz] of plazaCorners) {
    pushChunkItem(oaksByChunk, ox, BASE_Y + 0.2, oz, randRange(0.85, 1.1));
  }
  for (let i = 0; i < oakCount; i++) {
    const ox = randRange(-490, -210);
    const oz = randRange(-140, 290);
    if (Math.hypot(ox + 330, oz - 190) < 28) continue;
    pushChunkItem(oaksByChunk, ox, getTerrainHeight(ox, oz), oz, randRange(0.85, 1.3));
  }

  const pineCount = Math.max(24, Math.floor(130 * foliageMult));
  for (let i = 0; i < pineCount; i++) {
    const px = randRange(-560, 250);
    const pz = randRange(-590, -215);
    let nearRoad = false;
    for (let s = 0; s < ROAD_SEGMENTS.length && !nearRoad; s++) {
      const seg = ROAD_SEGMENTS[s];
      if (seg.kind !== 'mountain') continue;
      const pts = getRoadSegmentSamples(seg);
      for (let k = 0; k < pts.length; k += 2) {
        const rp = pts[k];
        if (Math.hypot(px - rp.x, pz - rp.z) < seg.width * 0.5 + 7.5) {
          nearRoad = true;
          break;
        }
      }
    }
    if (nearRoad) continue;
    const py = getTerrainHeight(px, pz);
    if (py < 3.2) continue;
    pushChunkItem(pinesByChunk, px, py, pz, randRange(0.85, 1.45));
  }

  for (const [key, chunk] of chunkMap.entries()) {
    const palms = palmsByChunk.get(key);
    if (palms && palms.length > 0) {
      const tInst = new THREE.InstancedMesh(palmTrunkGeo, trunkMat, palms.length);
      const cInst = new THREE.InstancedMesh(palmCrownGeo, palmLeafMat, palms.length);
      tInst.castShadow = cfg.shadowsEnabled;
      cInst.castShadow = cfg.shadowsEnabled;
      for (let i = 0; i < palms.length; i++) {
        const it = palms[i];
        dummy.position.set(it.x, it.y + 3.1 * it.s, it.z);
        dummy.rotation.set(0, it.x * 0.1, 0);
        dummy.scale.set(it.s, it.s, it.s);
        dummy.updateMatrix();
        tInst.setMatrixAt(i, dummy.matrix);

        dummy.position.set(it.x, it.y + 6.4 * it.s, it.z);
        dummy.scale.set(it.s * 1.15, it.s * 0.75, it.s * 1.15);
        dummy.updateMatrix();
        cInst.setMatrixAt(i, dummy.matrix);
      }
      tInst.instanceMatrix.needsUpdate = true;
      cInst.instanceMatrix.needsUpdate = true;
      chunk.group.add(tInst, cInst);
    }

    const pines = pinesByChunk.get(key);
    if (pines && pines.length > 0) {
      const tInst = new THREE.InstancedMesh(pineTrunkGeo, trunkMat, pines.length);
      const cInst = new THREE.InstancedMesh(pineConeGeo, pineLeafMat, pines.length);
      cInst.castShadow = cfg.shadowsEnabled;
      for (let i = 0; i < pines.length; i++) {
        const it = pines[i];
        dummy.position.set(it.x, it.y + 1.2 * it.s, it.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(it.s, it.s, it.s);
        dummy.updateMatrix();
        tInst.setMatrixAt(i, dummy.matrix);

        dummy.position.set(it.x, it.y + 5.2 * it.s, it.z);
        dummy.updateMatrix();
        cInst.setMatrixAt(i, dummy.matrix);
      }
      tInst.instanceMatrix.needsUpdate = true;
      cInst.instanceMatrix.needsUpdate = true;
      chunk.group.add(tInst, cInst);
    }

    const oaks = oaksByChunk.get(key);
    if (oaks && oaks.length > 0) {
      const tInst = new THREE.InstancedMesh(palmTrunkGeo, trunkMat, oaks.length);
      const cInst = new THREE.InstancedMesh(parkTreeCrownGeo, parkLeafMat, oaks.length);
      cInst.castShadow = cfg.shadowsEnabled;
      for (let i = 0; i < oaks.length; i++) {
        const it = oaks[i];
        dummy.position.set(it.x, it.y + 2.1 * it.s, it.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(it.s * 0.75, it.s * 0.72, it.s * 0.75);
        dummy.updateMatrix();
        tInst.setMatrixAt(i, dummy.matrix);

        dummy.position.set(it.x, it.y + 4.4 * it.s, it.z);
        dummy.scale.set(it.s * 1.1, it.s * 1.0, it.s * 1.1);
        dummy.updateMatrix();
        cInst.setMatrixAt(i, dummy.matrix);
      }
      tInst.instanceMatrix.needsUpdate = true;
      cInst.instanceMatrix.needsUpdate = true;
      chunk.group.add(tInst, cInst);
    }

    if (chunk.group.children.length === 0) {
      chunk.group.visible = false;
    }
  }

  const boulderGeo = keepGeo(new THREE.DodecahedronGeometry(1, 0));
  const boulderMat = keepMat(new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.94 }));
  const boulderCount = 24;
  const boulderInst = new THREE.InstancedMesh(boulderGeo, boulderMat, boulderCount);
  for (let i = 0; i < boulderCount; i++) {
    const bx = randRange(268, 282);
    const bz = randRange(-185, 110);
    if (Math.abs(bz - 20) < 14) continue;
    const by = getTerrainHeight(bx, bz);
    dummy.position.set(bx, by + 0.3, bz);
    dummy.rotation.set(rand() * 3, rand() * 3, 0);
    const sc = randRange(0.9, 2.2);
    dummy.scale.set(sc * 1.2, sc * 0.7, sc);
    dummy.updateMatrix();
    boulderInst.setMatrixAt(i, dummy.matrix);
  }
  boulderInst.instanceMatrix.needsUpdate = true;
  rootGroup.add(boulderInst);

  const landmarkGeo = keepGeo(new THREE.OctahedronGeometry(1.1, 0));
  const landmarkMat = keepMat(new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.78 }));
  for (const lm of LANDMARKS) {
    const ly = getDriveHeight(lm.x, lm.z);
    const marker = new THREE.Mesh(landmarkGeo, landmarkMat);
    marker.position.set(lm.x, ly + 3.2, lm.z);
    marker.scale.set(0.75, 1.2, 0.75);
    rootGroup.add(marker);
  }

  const chunks = Array.from(chunkMap.values());
  let loadedChunkCount = 0;

  const updateStreaming = (playerPos: THREE.Vector3, currentCfg: ResolvedGraphicsConfig) => {
    const enterDist = currentCfg.viewDistance * 0.9;
    const exitDist = enterDist + 42;
    let activeCount = 0;

    for (let i = 0; i < chunks.length; i++) {
      const ch = chunks[i];
      if (ch.group.children.length === 0) continue;
      const d = Math.hypot(playerPos.x - ch.center.x, playerPos.z - ch.center.z);
      const shouldBeActive = ch.active ? d <= exitDist : d <= enterDist;
      if (shouldBeActive !== ch.active) {
        ch.active = shouldBeActive;
        ch.group.visible = shouldBeActive;
      }
      if (ch.active) activeCount++;
    }
    loadedChunkCount = activeCount;
  };

  updateStreaming(new THREE.Vector3(20, BASE_Y, -60), cfg);
  aiSystem.finalizeTrafficSignalBatch();
  onStageProgress?.(0.96, 'Synchronizing city traffic, lighting & physics...');
  await nextTick();
  void getRegionBaseY;

  return {
    colliders,
    chunks,
    oceanMesh,
    roadMaterials,
    stationBeacons,
    harborCraneAnchors,
    harborContainerAnchors,
    getLoadedChunkCount: () => loadedChunkCount,
    getTotalChunkCount: () => chunks.filter((c) => c.group.children.length > 0).length,
    updateStreaming,
    updateSeasonColors: (season, nightFactor) => {
      if (season === 'autumn') {
        parkLeafMat.color.setHex(0xd97706);
        palmLeafMat.color.setHex(0x4d7c0f);
      } else if (season === 'winter') {
        parkLeafMat.color.setHex(0x94a3b8);
        palmLeafMat.color.setHex(0x3f6b5c);
      } else if (season === 'spring') {
        parkLeafMat.color.setHex(0x4ade80);
        palmLeafMat.color.setHex(0x34a853);
      } else {
        parkLeafMat.color.setHex(0x3d8b4f);
        palmLeafMat.color.setHex(0x2f7d4a);
      }
      lampBulbMat.emissiveIntensity = 0.45 + nightFactor * 2.8;
      crownMat.emissiveIntensity = 0.85 + nightFactor * 1.4;
      (oceanMesh.material as THREE.MeshStandardMaterial).color.setHex(
        nightFactor > 0.5 ? 0x061e33 : 0x0b4a6f
      );
    },
    updateAmbience: (time: number) => {
      for (let i = 0; i < stationBeacons.length; i++) {
        const b = stationBeacons[i];
        b.ring.rotation.y = time * 1.1;
        b.pillar.position.y = 2.6 + Math.sin(time * 2.4 + i) * 0.28;
      }
    },
    setWetness: (wetness: number) => {
      for (let i = 0; i < roadMaterials.length; i++) {
        roadMaterials[i].roughness = THREE.MathUtils.lerp(0.84, 0.16, wetness);
        roadMaterials[i].metalness = THREE.MathUtils.lerp(0.06, 0.36, wetness);
      }
    },
    dispose: () => {
      scene.remove(rootGroup);
      for (const b of stationBeacons) {
        b.ring.geometry.dispose();
        (b.ring.material as THREE.Material).dispose();
        b.pillar.geometry.dispose();
        (b.pillar.material as THREE.Material).dispose();
      }
      for (const g of ownedGeos) g.dispose();
      for (const m of ownedMats) m.dispose();
    },
  };
}
