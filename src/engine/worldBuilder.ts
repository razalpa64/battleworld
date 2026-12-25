import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { detectSwiftShader, LoadedAssets } from './assetLoader';
import { PhysicsWorld } from './physicsWorld';
import {
  BuildingTextures,
  createAsphaltPBR,
  createSkyscraperFacade,
  createWaterNormalTexture,
  fbm2D,
} from './proceduralTextures';
import {
  createAnalyticWaterMaterial,
  enhanceRoadMaterial,
  enhanceSSSFresnelMaterial,
  enhanceTerrainMaterial,
  SharedShaderUniforms,
} from './shaders';
import {
  BuildingCollider,
  getDriveHeight,
  getRegionAt,
  getTerrainHeight,
  queryRoadAt,
  ROAD_NODES,
  ROAD_SEGMENTS,
  SERVICE_STATIONS,
  TRAFFIC_SIGNAL_NODES,
  WATER_LEVEL,
  WORLD_SIZE,
} from './worldData';

export type SignalColor = 'green' | 'yellow' | 'red';

export interface TrafficSignalRig {
  nodeId: string;
  nsGreenMat: THREE.MeshStandardMaterial;
  nsYellowMat: THREE.MeshStandardMaterial;
  nsRedMat: THREE.MeshStandardMaterial;
  ewGreenMat: THREE.MeshStandardMaterial;
  ewYellowMat: THREE.MeshStandardMaterial;
  ewRedMat: THREE.MeshStandardMaterial;
}

export interface WorldObjects {
  terrainMesh: THREE.Mesh;
  terrainGeo: THREE.BufferGeometry;
  waterMesh: THREE.Mesh;
  colliders: BuildingCollider[];
  foliageMat: THREE.MeshStandardMaterial;
  sakuraMat: THREE.MeshStandardMaterial;
  pineMat: THREE.MeshStandardMaterial;
  palmMat: THREE.MeshStandardMaterial;
  streetLightMats: THREE.MeshStandardMaterial[];
  lanternMats: THREE.MeshStandardMaterial[];
  buildingMats: THREE.MeshStandardMaterial[];
  neonSignMats: THREE.MeshStandardMaterial[];
  lighthousePivot: THREE.Group;
  pierWheelPivot: THREE.Group;
  windmillRotors: THREE.Group[];
  fountainJets: THREE.Mesh[];
  boats: { mesh: THREE.Group; basePos: THREE.Vector3; phase: number }[];
  getSignalState: (nodeId: string, axis: 'ns' | 'ew', time: number) => SignalColor;
  updateTrafficSignals: (time: number) => void;
  updateSeasonColors: (season: 'spring' | 'summer' | 'autumn' | 'winter', nightFactor: number) => void;
}

function makeRoadSignTexture(text: string, bg: string, fg: string, border: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = border;
  ctx.lineWidth = 10;
  ctx.strokeRect(8, 8, 112, 112);
  ctx.fillStyle = fg;
  ctx.font = 'bold 42px Inter, Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 64, 66);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function buildWorld(
  scene: THREE.Scene,
  shared: SharedShaderUniforms,
  assets: LoadedAssets,
  physics?: PhysicsWorld
): WorldObjects {
  const colliders: BuildingCollider[] = [];
  const dummy = new THREE.Object3D();

  const waterNormal = createWaterNormalTexture(256);

  // 1. Huge 2800m x 2800m Terrain Mesh (180x180 grid, 130x130 on software renderer) with 6-Biome Color Splatting + Poly Haven Grass PBR
  const segs = detectSwiftShader() ? 130 : 180;
  const terrainGeo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, segs, segs);
  terrainGeo.rotateX(-Math.PI / 2);

  const posAttr = terrainGeo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(posAttr.count * 3);

  const cGrass = new THREE.Color(0x4d7a3c);
  const cLush = new THREE.Color(0x3f6e34);
  const cSand = new THREE.Color(0xd9c292);
  const cDesert = new THREE.Color(0xb8653e);
  const cMesaBand = new THREE.Color(0x8e4228);
  const cRock = new THREE.Color(0x5c6066);
  const cSnow = new THREE.Color(0xf1f5fb);
  const cSakuraGround = new THREE.Color(0x568248);
  const cCityConcrete = new THREE.Color(0x474d56);
  const cSeabed = new THREE.Color(0x1f5f70);
  const tmpCol = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const y = getTerrainHeight(x, z);
    posAttr.setY(i, y);

    const region = getRegionAt(x, z);
    const n = fbm2D(x * 0.008, z * 0.008, 3, 55);

    if (y < WATER_LEVEL - 0.8) {
      tmpCol.copy(cSeabed).lerp(cSand, Math.max(0, 1 + (y + 0.8) * 0.18));
    } else if (y < WATER_LEVEL + 2.6 && (region === 'coast' || region === 'harbor')) {
      tmpCol.copy(cSand).offsetHSL(0, 0, (n - 0.5) * 0.04);
    } else if (region === 'downtown' && Math.abs(x) < 235 && Math.abs(z) < 235) {
      tmpCol.copy(cCityConcrete).offsetHSL(0, 0, (n - 0.5) * 0.05);
    } else if (region === 'canyon') {
      // Stratified desert mesa bands
      const strata = Math.sin(y * 0.55 + n * 2.0) * 0.5 + 0.5;
      tmpCol.copy(cDesert).lerp(cMesaBand, strata * 0.72).lerp(cSand, Math.max(0, 1 - y / 10) * 0.4);
    } else if (region === 'alpine') {
      if (y > 56) tmpCol.copy(cSnow);
      else if (y > 32) tmpCol.copy(cRock).lerp(cSnow, Math.max(0, (y - 46) / 14) * 0.75);
      else if (y > 16) tmpCol.copy(cLush).lerp(cRock, Math.min(1, (y - 14) / 22));
      else tmpCol.copy(cGrass).lerp(cLush, n);
    } else if (region === 'sakura') {
      tmpCol.copy(cSakuraGround).offsetHSL(0.02, 0.04, (n - 0.5) * 0.08);
    } else if (region === 'coast') {
      tmpCol.copy(cGrass).lerp(cSand, Math.max(0, 1 - (y - 2.0) / 4.5) * 0.45);
    } else {
      tmpCol.copy(cGrass).offsetHSL(0, 0, (n - 0.5) * 0.1);
    }

    colors[i * 3] = tmpCol.r;
    colors[i * 3 + 1] = tmpCol.g;
    colors[i * 3 + 2] = tmpCol.b;
  }

  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();

  const terrainMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: assets.pbr.grass.map,
    normalMap: assets.pbr.grass.normalMap,
    normalScale: new THREE.Vector2(1.25, 1.25),
    roughnessMap: assets.pbr.grass.roughnessMap,
    roughness: 0.88,
    metalness: 0.04,
  });
  enhanceTerrainMaterial(terrainMat, shared);

  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  scene.add(terrainMesh);

  // 2. Single-Pass Analytic Fresnel Ocean Water (zero double-scene render pass = ~2x coastal FPS!)
  const waterGeo = new THREE.PlaneGeometry(1850, 3600);
  const waterMat = createAnalyticWaterMaterial(waterNormal, shared);
  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.rotation.x = -Math.PI / 2;
  waterMesh.position.set(1060, WATER_LEVEL, 0);
  scene.add(waterMesh);

  // 3. Crisp Multi-Lane Asphalt Road Network (double-yellow center, dashed lanes, wear tracks, normal/rough/AO PBR!)
  const crispRoadPBR = createAsphaltPBR(512);
  const roadMat = new THREE.MeshStandardMaterial({
    map: crispRoadPBR.map,
    normalMap: crispRoadPBR.normalMap,
    normalScale: new THREE.Vector2(1.1, 1.1),
    roughnessMap: crispRoadPBR.roughnessMap,
    roughness: 0.78,
    metalness: 0.1,
    aoMap: crispRoadPBR.aoMap,
    aoMapIntensity: 0.75,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  enhanceRoadMaterial(roadMat, shared);

  const junctionMat = new THREE.MeshStandardMaterial({
    map: assets.pbr.asphaltFresh.map,
    normalMap: assets.pbr.asphaltFresh.normalMap,
    normalScale: new THREE.Vector2(1.0, 1.0),
    roughnessMap: assets.pbr.asphaltFresh.roughnessMap,
    color: 0xa6aec0,
    roughness: 0.84,
    metalness: 0.06,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  enhanceRoadMaterial(junctionMat, shared);

  const bridgeDeckMat = new THREE.MeshStandardMaterial({
    map: assets.pbr.concrete.map,
    normalMap: assets.pbr.concrete.normalMap,
    roughnessMap: assets.pbr.concrete.roughnessMap,
    roughness: 0.78,
    metalness: 0.1,
    side: THREE.DoubleSide,
  });

  const roadGroup = new THREE.Group();
  for (const seg of ROAD_SEGMENTS) {
    const a = ROAD_NODES[seg.a];
    const b = ROAD_NODES[seg.b];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    const steps = Math.max(4, Math.ceil(len / 12));

    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    const perpX = (-dz / len) * (seg.width * 0.5);
    const perpZ = (dx / len) * (seg.width * 0.5);

    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const smoothT = t * t * (3 - 2 * t);
      const cx = a.x + dx * t;
      const cz = a.z + dz * t;
      // +0.22m clearance guarantees coarse terrain triangles NEVER bury roads or bridges!
      const cy = ((a.y ?? 3.0) + ((b.y ?? 3.0) - (a.y ?? 3.0)) * smoothT) + 0.22;

      positions.push(cx - perpX, cy, cz - perpZ);
      positions.push(cx + perpX, cy, cz + perpZ);
      normals.push(0, 1, 0, 0, 1, 0);
      const vCoord = (t * len) / 14;
      uvs.push(0, vCoord, 1, vCoord);

      if (s < steps) {
        const i0 = s * 2;
        // Correct upward (+Y) CCW winding order so road ribbons are NEVER back-face culled!
        indices.push(i0, i0 + 1, i0 + 2, i0 + 1, i0 + 3, i0 + 2);
      }
    }

    const rGeo = new THREE.BufferGeometry();
    rGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    rGeo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    rGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    rGeo.setIndex(indices);
    rGeo.computeVertexNormals();

    const rMesh = new THREE.Mesh(rGeo, roadMat);
    rMesh.receiveShadow = true;
    roadGroup.add(rMesh);

    // Curved Seamless Concrete Bridge Deck, Guardrails & Support Piers built from exact smoothT curve!
    if (seg.isBridge) {
      const deckPos: number[] = [];
      const deckUvs: number[] = [];
      const deckIdx: number[] = [];
      const wallPos: number[] = [];
      const wallUvs: number[] = [];
      const wallIdx: number[] = [];
      const halfDeck = seg.width * 0.5 + 0.9;
      const pNx = -dz / len;
      const pNz = dx / len;
      const deckThick = 1.25;
      const railH = 1.05;
      const dy = (b.y ?? 3.0) - (a.y ?? 3.0);
      const angle = Math.atan2(dx, dz);

      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const st = t * t * (3 - 2 * t);
        const cx = a.x + dx * t;
        const cz = a.z + dz * t;
        // Keep bridge under-deck strictly -0.14m below asphalt (0.36m clearance = ZERO bleed-through!)
        const roadTopY = (a.y ?? 3.0) + dy * st + 0.22;
        const cy = roadTopY - 0.14;
        const lx = cx - pNx * halfDeck;
        const lz = cz - pNz * halfDeck;
        const rx = cx + pNx * halfDeck;
        const rz = cz + pNz * halfDeck;
        const uV = (t * len) / 10;

        // Under-deck box cross-section: 0=LT, 1=RT, 2=LB, 3=RB
        deckPos.push(
          lx, cy, lz,
          rx, cy, rz,
          lx, cy - deckThick, lz,
          rx, cy - deckThick, rz
        );
        deckUvs.push(0, uV, 1, uV, 0, uV, 1, uV);
        if (s < steps) {
          const i0 = s * 4;
          const i1 = i0 + 4;
          // Left side face, Right side face, Bottom face (NO top face fighting road!)
          deckIdx.push(i0, i0 + 2, i1, i1, i0 + 2, i1 + 2);
          deckIdx.push(i0 + 1, i1 + 1, i0 + 3, i0 + 3, i1 + 1, i1 + 3);
          deckIdx.push(i0 + 2, i0 + 3, i1 + 2, i1 + 2, i0 + 3, i1 + 3);
        }

        // Raised concrete side guardrails with clean non-stretched UVs!
        for (const side of [-1, 1]) {
          const gx = cx + pNx * (halfDeck - 0.25) * side;
          const gz = cz + pNz * (halfDeck - 0.25) * side;
          const base = wallPos.length / 3;
          wallPos.push(
            gx - pNx * 0.22, cy, gz - pNz * 0.22,
            gx + pNx * 0.22, cy, gz + pNz * 0.22,
            gx - pNx * 0.22, roadTopY + railH, gz - pNz * 0.22,
            gx + pNx * 0.22, roadTopY + railH, gz + pNz * 0.22
          );
          // Map V vertically (0 bottom -> 0.5 top) so concrete NEVER stretches into vertical barcodes!
          wallUvs.push(uV * 0.5, 0, uV * 0.5, 0, uV * 0.5, 0.5, uV * 0.5, 0.5);
          if (s < steps) {
            const p0 = base - 8;
            wallIdx.push(p0, base, p0 + 2, p0 + 2, base, base + 2);
            wallIdx.push(p0 + 1, p0 + 3, base + 1, base + 1, p0 + 3, base + 3);
            wallIdx.push(p0 + 2, base + 2, p0 + 3, p0 + 3, base + 2, base + 3);
          }
        }
      }

      const dGeo = new THREE.BufferGeometry();
      dGeo.setAttribute('position', new THREE.Float32BufferAttribute(deckPos, 3));
      dGeo.setAttribute('uv', new THREE.Float32BufferAttribute(deckUvs, 2));
      dGeo.setIndex(deckIdx);
      dGeo.computeVertexNormals();
      const dMesh = new THREE.Mesh(dGeo, bridgeDeckMat);
      dMesh.receiveShadow = true;
      roadGroup.add(dMesh);

      const wGeo = new THREE.BufferGeometry();
      wGeo.setAttribute('position', new THREE.Float32BufferAttribute(wallPos, 3));
      wGeo.setAttribute('uv', new THREE.Float32BufferAttribute(wallUvs, 2));
      wGeo.setIndex(wallIdx);
      wGeo.computeVertexNormals();
      const wMesh = new THREE.Mesh(wGeo, bridgeDeckMat);
      wMesh.receiveShadow = true;
      roadGroup.add(wMesh);

      // Physics guardrails aligned seamlessly along bridge ends
      for (const side of [-1, 1]) {
        const mx = (a.x + b.x) * 0.5 + pNx * (halfDeck - 0.1) * side;
        const mz = (a.z + b.z) * 0.5 + pNz * (halfDeck - 0.1) * side;
        physics?.addStaticBox(mx, 0, mz, 0.35, 1.0, len * 0.5, angle);
      }

      // Solid concrete piers capped strictly UNDER the bridge deck (-1.2m below road surface!)
      // Guarantees ZERO cylinders can EVER poke up through the asphalt road!
      for (const p of [0.0, 0.25, 0.5, 0.75, 1.0]) {
        const st = p * p * (3 - 2 * p);
        const px = a.x + dx * p;
        const pz = a.z + dz * p;
        const deckBottomY = (a.y ?? 3.0) + dy * st - deckThick + 0.12;
        const pierH = Math.max(4, deckBottomY + 12);
        const pier = new THREE.Mesh(
          new THREE.CylinderGeometry(p === 0 || p === 1 ? 2.6 : 1.5, p === 0 || p === 1 ? 3.2 : 1.9, pierH, 10),
          bridgeDeckMat
        );
        pier.position.set(px, deckBottomY - pierH * 0.5, pz);
        pier.receiveShadow = true;
        roadGroup.add(pier);
      }
    }
  }

  // Flush Properly-UV-Tiled Asphalt Intersection Squares matched to incident road width
  const nodePadGeo = new THREE.PlaneGeometry(1, 1);
  nodePadGeo.rotateX(-Math.PI / 2);
  const stripeMat = new THREE.MeshStandardMaterial({
    color: 0xe8ecf2,
    roughness: 0.7,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const stripeGeo = new THREE.PlaneGeometry(0.55, 2.5);
  stripeGeo.rotateX(-Math.PI / 2);

  const nodeMaxWidth = new Map<string, number>();
  for (const seg of ROAD_SEGMENTS) {
    nodeMaxWidth.set(seg.a, Math.max(nodeMaxWidth.get(seg.a) ?? 16, seg.width));
    nodeMaxWidth.set(seg.b, Math.max(nodeMaxWidth.get(seg.b) ?? 16, seg.width));
  }

  const stopBarGeo = new THREE.PlaneGeometry(6.8, 0.45);
  stopBarGeo.rotateX(-Math.PI / 2);

  for (const node of Object.values(ROAD_NODES)) {
    const baseY = node.y ?? 3.0;
    const padSize = (nodeMaxWidth.get(node.id) ?? 16) + 0.3;
    const pad = new THREE.Mesh(nodePadGeo, junctionMat);
    pad.position.set(node.x, baseY + 0.232, node.z);
    pad.scale.set(padSize, 1, padSize);
    pad.receiveShadow = true;
    roadGroup.add(pad);

    if (TRAFFIC_SIGNAL_NODES.includes(node.id)) {
      const y = baseY + 0.245;
      const offset = padSize * 0.5 + 0.45;
      const barOff = offset + 1.85;
      for (let k = -2; k <= 2; k++) {
        const sN = new THREE.Mesh(stripeGeo, stripeMat);
        sN.position.set(node.x + k * 1.45, y, node.z + offset);
        const sS = new THREE.Mesh(stripeGeo, stripeMat);
        sS.position.set(node.x + k * 1.45, y, node.z - offset);
        const sE = new THREE.Mesh(stripeGeo, stripeMat);
        sE.rotation.y = Math.PI / 2;
        sE.position.set(node.x + offset, y, node.z + k * 1.45);
        const sW = new THREE.Mesh(stripeGeo, stripeMat);
        sW.rotation.y = Math.PI / 2;
        sW.position.set(node.x - offset, y, node.z + k * 1.45);
        roadGroup.add(sN, sS, sE, sW);
      }
      // Crisp right-lane stop bars for each approach
      const bN = new THREE.Mesh(stopBarGeo, stripeMat);
      bN.position.set(node.x + 3.6, y, node.z + barOff);
      const bS = new THREE.Mesh(stopBarGeo, stripeMat);
      bS.position.set(node.x - 3.6, y, node.z - barOff);
      const bE = new THREE.Mesh(stopBarGeo, stripeMat);
      bE.rotation.y = Math.PI / 2;
      bE.position.set(node.x + barOff, y, node.z - 3.6);
      const bW = new THREE.Mesh(stopBarGeo, stripeMat);
      bW.rotation.y = Math.PI / 2;
      bW.position.set(node.x - barOff, y, node.z + 3.6);
      roadGroup.add(bN, bS, bE, bW);
    }
  }
  // Merge static roadGroup meshes by material to cut ~180 draw calls down to ~6!
  roadGroup.updateMatrixWorld(true);
  const roadBuckets = new Map<THREE.Material, THREE.BufferGeometry[]>();
  for (const ch of [...roadGroup.children]) {
    const m = ch as THREE.Mesh;
    if (!m.isMesh || Array.isArray(m.material)) continue;
    const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    g.applyMatrix4(m.matrixWorld);
    if (!g.getAttribute('uv')) {
      const cnt = g.getAttribute('position').count;
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(cnt * 2), 2));
    }
    const list = roadBuckets.get(m.material) ?? [];
    list.push(g);
    roadBuckets.set(m.material, list);
  }
  const mergedRoadGroup = new THREE.Group();
  for (const [mat, geos] of roadBuckets.entries()) {
    if (geos.length === 0) continue;
    const merged = mergeGeometries(geos, false);
    if (merged) {
      const mesh = new THREE.Mesh(merged, mat);
      mesh.receiveShadow = true;
      mergedRoadGroup.add(mesh);
    }
  }
  scene.add(mergedRoadGroup);

  // 4. Architectural District Materials (Real Curtainwall, Storefronts, Red Brick & Concrete)
  const buildingMats: THREE.MeshStandardMaterial[] = [];

  const curtainMat = new THREE.MeshStandardMaterial({
    map: assets.facades.curtainwall,
    color: 0xdbeafe, // cool sapphire glass
    roughness: 0.2,
    metalness: 0.68,
    emissive: new THREE.Color(0xffe7b8),
    emissiveMap: assets.facades.curtainwall,
    emissiveIntensity: 0.28,
  });
  const curtainBronzeMat = curtainMat.clone();
  curtainBronzeMat.color.setHex(0xe8d5c0); // warm architectural bronze glass
  const curtainEmeraldMat = curtainMat.clone();
  curtainEmeraldMat.color.setHex(0xc6e8de); // modern teal-emerald glass
  const curtainCharcoalMat = curtainMat.clone();
  curtainCharcoalMat.color.setHex(0x8899aa); // sleek dark graphite glass
  buildingMats.push(curtainMat, curtainBronzeMat, curtainEmeraldMat, curtainCharcoalMat);

  const facadeSz = detectSwiftShader() ? 256 : 512;
  const facades: BuildingTextures[] = [
    createSkyscraperFacade(facadeSz, 11),
    createSkyscraperFacade(facadeSz, 73),
  ];
  for (const f of facades) {
    f.aoMap.channel = 0;
    const mat = new THREE.MeshStandardMaterial({
      map: f.map,
      normalMap: f.normalMap,
      roughnessMap: f.roughnessMap,
      aoMap: f.aoMap,
      aoMapIntensity: 0.75,
      emissive: new THREE.Color(0xffffff),
      emissiveMap: f.emissiveMap,
      emissiveIntensity: 0.45,
      metalness: 0.42,
      roughness: 0.42,
    });
    buildingMats.push(mat);
  }

  const storefrontMat = new THREE.MeshStandardMaterial({
    map: assets.facades.storefront,
    roughness: 0.45,
    metalness: 0.15,
    emissive: new THREE.Color(0xfff0d6),
    emissiveMap: assets.facades.storefront,
    emissiveIntensity: 0.3,
  });
  buildingMats.push(storefrontMat);

  const brickMat = new THREE.MeshStandardMaterial({
    map: assets.pbr.redBrick.map,
    normalMap: assets.pbr.redBrick.normalMap,
    roughnessMap: assets.pbr.redBrick.roughnessMap,
    roughness: 0.85,
    metalness: 0.04,
  });

  const precastMat = new THREE.MeshStandardMaterial({
    map: assets.pbr.precastWall.map,
    normalMap: assets.pbr.precastWall.normalMap,
    roughnessMap: assets.pbr.precastWall.roughnessMap,
    roughness: 0.8,
    metalness: 0.1,
  });

  const sidewalkMat = new THREE.MeshStandardMaterial({
    map: assets.pbr.pavement.map,
    normalMap: assets.pbr.pavement.normalMap,
    roughnessMap: assets.pbr.pavement.roughnessMap,
    roughness: 0.85,
    metalness: 0.05,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  const cobbleMat = new THREE.MeshStandardMaterial({
    map: assets.pbr.cobblestone.map,
    normalMap: assets.pbr.cobblestone.normalMap,
    roughnessMap: assets.pbr.cobblestone.roughnessMap,
    aoMap: assets.pbr.cobblestone.aoMap,
    roughness: 0.84,
    metalness: 0.06,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  const neonColors = [0x0ea5e9, 0x38bdf8, 0xf59e0b, 0x10b981];
  const neonSignMats = neonColors.map(
    (c) =>
      new THREE.MeshStandardMaterial({
        color: c,
        emissive: new THREE.Color(c),
        emissiveIntensity: 1.4,
        roughness: 0.3,
      })
  );

  const makeScaledTowerGeo = (w: number, h: number, d: number, tileW = 18, tileH = 30) => {
    const geo = new THREE.BoxGeometry(w, h, d);
    const uv = geo.attributes.uv as THREE.BufferAttribute;
    const norm = geo.attributes.normal as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) {
      const nx = Math.abs(norm.getX(i));
      const ny = Math.abs(norm.getY(i));
      if (ny > 0.5) {
        uv.setXY(i, uv.getX(i) * (w / 24), uv.getY(i) * (d / 24));
      } else if (nx > 0.5) {
        uv.setXY(i, uv.getX(i) * (d / tileW), uv.getY(i) * (h / tileH));
      } else {
        uv.setXY(i, uv.getX(i) * (w / tileW), uv.getY(i) * (h / tileH));
      }
    }
    return geo;
  };

  // Downtown Financial & Commercial Blocks (y = 3.0 plateau, merged by material for crisp FPS)
  const blockCentersX = [-120, 0, 120];
  const blockCentersZ = [-120, 0, 120];
  let bIdx = 0;
  const fountainJets: THREE.Mesh[] = [];
  const windmillRotors: THREE.Group[] = [];
  const awningDarkMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.55 });
  const awningRedMat = new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.55 });
  const mergedBuckets = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const pushToBucket = (mat: THREE.Material, geo: THREE.BufferGeometry, x: number, y: number, z: number) => {
    geo.translate(x, y, z);
    let arr = mergedBuckets.get(mat);
    if (!arr) {
      arr = [];
      mergedBuckets.set(mat, arr);
    }
    arr.push(geo);
  };

  for (const bx of blockCentersX) {
    for (const bz of blockCentersZ) {
      // Flush low-profile curb (top at y = 3.09m, matching the 3.08m road so cars NEVER sink inside sidewalks!)
      const curb = new THREE.Mesh(new THREE.BoxGeometry(96, 0.08, 96), sidewalkMat);
      curb.position.set(bx, 3.05, bz);
      curb.receiveShadow = true;
      scene.add(curb);

      if (bx === 0 && bz === 0) {
        const cobblePlaza = new THREE.Mesh(
          new THREE.PlaneGeometry(78, 78, 24, 24),
          cobbleMat
        );
        cobblePlaza.rotation.x = -Math.PI / 2;
        cobblePlaza.position.set(0, 3.095, 0);
        cobblePlaza.receiveShadow = true;
        scene.add(cobblePlaza);

        const plaza = new THREE.Mesh(
          new THREE.CylinderGeometry(28, 30, 0.08, 36),
          bridgeDeckMat
        );
        plaza.position.set(0, 3.06, 0);
        plaza.receiveShadow = true;
        scene.add(plaza);

        const pool = new THREE.Mesh(
          new THREE.CylinderGeometry(15, 15, 0.12, 32),
          new THREE.MeshPhysicalMaterial({
            color: 0x0369a1,
            roughness: 0.08,
            metalness: 0.1,
            clearcoat: 1.0,
          })
        );
        pool.position.set(0, 3.11, 0);
        scene.add(pool);

        const spire = new THREE.Mesh(
          new THREE.CylinderGeometry(0.4, 3.2, 26, 6),
          new THREE.MeshPhysicalMaterial({
            color: 0x1e293b,
            metalness: 0.85,
            roughness: 0.16,
            emissive: new THREE.Color(0x0ea5e9),
            emissiveIntensity: 0.45,
          })
        );
        spire.position.set(0, 16, 0);
        spire.castShadow = true;
        scene.add(spire);
        colliders.push({ x: 0, z: 0, halfW: 3.8, halfD: 3.8, height: 26 });

        // Animated Plaza Fountain Water Jets (8 arcing plumes!)
        const jetMat = new THREE.MeshBasicMaterial({
          color: 0xe0f2fe,
          transparent: true,
          opacity: 0.62,
          depthWrite: false,
        });
        const jetGeo = new THREE.CylinderGeometry(0.14, 0.38, 6.2, 6);
        for (let j = 0; j < 8; j++) {
          const ang = (j / 8) * Math.PI * 2;
          const jet = new THREE.Mesh(jetGeo, jetMat);
          jet.position.set(Math.cos(ang) * 9.5, 5.2, Math.sin(ang) * 9.5);
          jet.rotation.z = -Math.cos(ang) * 0.46;
          jet.rotation.x = Math.sin(ang) * 0.46;
          scene.add(jet);
          fountainJets.push(jet);
        }

        // Plaza Park Benches (12 ringing the promenade) + Corner Planters + Perimeter Bollards
        const benchWoodMat = new THREE.MeshStandardMaterial({ color: 0x7c5333, roughness: 0.82 });
        const planterMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.85 });
        const shrubMat = new THREE.MeshStandardMaterial({ color: 0x2f7d32, roughness: 0.88 });
        const benchInst = new THREE.InstancedMesh(new THREE.BoxGeometry(2.6, 0.55, 0.72), benchWoodMat, 12);
        for (let k = 0; k < 12; k++) {
          const a = (k / 12) * Math.PI * 2 + 0.13;
          dummy.position.set(Math.cos(a) * 22.5, 3.36, Math.sin(a) * 22.5);
          dummy.rotation.set(0, -a + Math.PI / 2, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          benchInst.setMatrixAt(k, dummy.matrix);
        }
        benchInst.receiveShadow = true;
        scene.add(benchInst);

        const bollardInst = new THREE.InstancedMesh(
          new THREE.CylinderGeometry(0.18, 0.22, 1.05, 8),
          planterMat,
          16
        );
        for (let k = 0; k < 16; k++) {
          const a = (k / 16) * Math.PI * 2;
          dummy.position.set(Math.cos(a) * 40.5, 3.6, Math.sin(a) * 40.5);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          bollardInst.setMatrixAt(k, dummy.matrix);
        }
        scene.add(bollardInst);

        const planterGeo = new THREE.BoxGeometry(5.5, 0.9, 5.5);
        const shrubGeo = new THREE.SphereGeometry(2.2, 8, 7);
        for (const px of [-31, 31]) {
          for (const pz of [-31, 31]) {
            const box = new THREE.Mesh(planterGeo, planterMat);
            box.position.set(px, 3.55, pz);
            box.receiveShadow = true;
            const shrub = new THREE.Mesh(shrubGeo, shrubMat);
            shrub.position.set(px, 5.0, pz);
            shrub.scale.set(1.0, 0.72, 1.0);
            shrub.castShadow = true;
            scene.add(box, shrub);
          }
        }
        continue;
      }

      const subOffsets = [
        [-22, -22],
        [22, -22],
        [-22, 22],
        [22, 22],
      ];
      for (const [ox, oz] of subOffsets) {
        bIdx++;
        const px = bx + ox;
        const pz = bz + oz;
        const w = 22 + (bIdx % 3) * 4;
        const d = 22 + ((bIdx + 1) % 3) * 4;
        const h = 28 + ((bIdx * 17) % 66);

        // Ground-floor retail storefront podium
        const podiumH = 6.5;
        pushToBucket(
          storefrontMat,
          makeScaledTowerGeo(w + 1.2, podiumH, d + 1.2, 22, 7),
          px,
          3.2 + podiumH * 0.5,
          pz
        );

        // Upper skyscraper tower — 6 DISTINCT ARCHITECTURAL ARCHETYPES (zero repetitive boxes!)
        const glassPalette = [curtainMat, curtainBronzeMat, curtainEmeraldMat, curtainCharcoalMat, buildingMats[4], buildingMats[5]];
        const towerMat = glassPalette[bIdx % glassPalette.length];
        const archType = bIdx % 6;

        if (archType === 0) {
          // 1. Tapered Supertall Glass Spire (3-tier setback + spire mast)
          const t1H = (h - podiumH) * 0.55;
          const t2H = (h - podiumH) * 0.3;
          const t3H = (h - podiumH) * 0.15;
          pushToBucket(towerMat, makeScaledTowerGeo(w, t1H, d, 20, 28), px, 3.2 + podiumH + t1H * 0.5, pz);
          pushToBucket(towerMat, makeScaledTowerGeo(w * 0.78, t2H, d * 0.78, 18, 24), px, 3.2 + podiumH + t1H + t2H * 0.5, pz);
          pushToBucket(precastMat, makeScaledTowerGeo(w * 0.52, t3H, d * 0.52, 16, 16), px, 3.2 + podiumH + t1H + t2H + t3H * 0.5, pz);
          pushToBucket(precastMat, new THREE.CylinderGeometry(0.18, 0.45, 16, 6), px, 3.2 + h + 8, pz);
        } else if (archType === 1) {
          // 2. Twin Skybridge High-Rise Towers
          const tw = w * 0.42;
          const th = h - podiumH + 14;
          pushToBucket(towerMat, makeScaledTowerGeo(tw, th, d * 0.86, 16, 26), px - w * 0.28, 3.2 + podiumH + th * 0.5, pz);
          pushToBucket(towerMat, makeScaledTowerGeo(tw, th * 0.88, d * 0.86, 16, 26), px + w * 0.28, 3.2 + podiumH + th * 0.44, pz);
          // Elevated glass skybridge connecting both towers!
          pushToBucket(neonSignMats[0], new THREE.BoxGeometry(w * 0.6, 3.2, 5.2), px, 3.2 + podiumH + th * 0.62, pz);
        } else if (archType === 2) {
          // 3. Art Deco Masonry / Red Brick Ziggurat Tower
          const mh = h - podiumH;
          pushToBucket(brickMat, makeScaledTowerGeo(w, mh * 0.7, d, 12, 14), px, 3.2 + podiumH + mh * 0.35, pz);
          pushToBucket(brickMat, makeScaledTowerGeo(w * 0.72, mh * 0.22, d * 0.72, 10, 12), px, 3.2 + podiumH + mh * 0.81, pz);
          pushToBucket(precastMat, makeScaledTowerGeo(w * 0.46, mh * 0.14, d * 0.46, 8, 8), px, 3.2 + podiumH + mh * 0.99, pz);
        } else if (archType === 3) {
          // 4. Sleek Cylindrical Glass Corporate Tower
          const ch = h - podiumH + 8;
          const cylGeo = new THREE.CylinderGeometry(w * 0.44, w * 0.47, ch, 20);
          pushToBucket(towerMat, cylGeo, px, 3.2 + podiumH + ch * 0.5, pz);
          pushToBucket(precastMat, new THREE.CylinderGeometry(w * 0.36, w * 0.36, 3.0, 20), px, 3.2 + podiumH + ch + 1.5, pz);
        } else if (archType === 4) {
          // 5. Modern Cantilevered Brutalist Concrete + Glass Office
          const mh = h - podiumH;
          pushToBucket(precastMat, makeScaledTowerGeo(w * 0.72, mh * 0.55, d * 0.78, 18, 22), px - w * 0.08, 3.2 + podiumH + mh * 0.275, pz);
          pushToBucket(towerMat, makeScaledTowerGeo(w * 1.06, mh * 0.48, d * 0.96, 20, 22), px + w * 0.08, 3.2 + podiumH + mh * 0.79, pz);
        } else {
          // 6. Boutique Retail Mid-Rise with Sloped Mechanical Penthouse
          const mh = Math.min(34, h - podiumH);
          pushToBucket(towerMat, makeScaledTowerGeo(w, mh, d, 18, 20), px, 3.2 + podiumH + mh * 0.5, pz);
          pushToBucket(precastMat, makeScaledTowerGeo(w * 0.62, 4.2, d * 0.62), px, 3.2 + podiumH + mh + 2.1, pz);
        }

        // Storefront canopy awning + rooftop crown parapet, HVAC penthouse & aviation beacon
        pushToBucket(
          bIdx % 2 === 0 ? awningDarkMat : awningRedMat,
          new THREE.BoxGeometry(w + 2.6, 0.28, 2.6),
          px,
          3.2 + 4.4,
          pz + d * 0.5 + 1.1
        );
        // Architectural roof parapet trim band + mechanical HVAC housing
        pushToBucket(
          precastMat,
          new THREE.BoxGeometry(w * 0.34, 2.2, d * 0.28),
          px + w * 0.14,
          3.2 + h + 1.1,
          pz - d * 0.12
        );
        if (archType === 0 || archType === 1 || archType === 3) {
          pushToBucket(
            precastMat,
            new THREE.BoxGeometry(w * 0.16, 1.4, d * 0.16),
            px - w * 0.22,
            3.2 + h + 0.7,
            pz + d * 0.14
          );
        }
        if (bIdx % 3 === 0) {
          const signMat = neonSignMats[bIdx % neonSignMats.length];
          pushToBucket(
            signMat,
            new THREE.BoxGeometry(w * 0.52, 1.35, 0.35),
            px,
            3.2 + h + 2.2,
            pz + d * 0.38
          );
        }

        // Fire escape detail on select mid-height brick/commercial blocks
        if (assets.models.fireEscape && h < 50 && bIdx % 5 === 1) {
          const fe = assets.models.fireEscape.clone(true);
          fe.position.set(px + w * 0.5 + 0.15, 3.0, pz);
          fe.rotation.y = Math.PI / 2;
          fe.scale.setScalar(1.35);
          scene.add(fe);
        }

        colliders.push({ x: px, z: pz, halfW: w * 0.5 + 0.6, halfD: d * 0.5 + 0.6, height: h });
      }
    }
  }
  for (const [mat, geos] of mergedBuckets) {
    if (geos.length === 0) continue;
    const merged = mergeGeometries(geos, false);
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = !neonSignMats.includes(mat as THREE.MeshStandardMaterial);
    mesh.receiveShadow = true;
    scene.add(mesh);
  }

  // Residential Red-Brick Townhouse District (cleanly clear of gas-downtown @ -120, 225!)
  const roofSlateMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.78 });
  const warmWinMat = new THREE.MeshStandardMaterial({
    color: 0xffe4b5,
    emissive: new THREE.Color(0xffb74d),
    emissiveIntensity: 0.72,
  });
  const residentialSpots: [number, number, number][] = [
    [-225, 225, 0],
    [-255, 225, 0],
    [-225, 265, Math.PI],
    [-255, 265, Math.PI],
    [-172, 255, Math.PI / 2],
    [-172, 288, Math.PI / 2],
    [15, 255, -Math.PI / 2],
    [15, 288, -Math.PI / 2],
  ];
  for (const [rx, rz, rot] of residentialSpots) {
    if (queryRoadAt(rx, rz).distToRoad < 15.0) continue;
    const ry = getDriveHeight(rx, rz);
    const house = new THREE.Group();
    house.position.set(rx, ry, rz);
    house.rotation.y = rot;
    const hBody = new THREE.Mesh(makeScaledTowerGeo(16, 8.5, 13, 8, 8), brickMat);
    hBody.position.y = 4.25;
    hBody.castShadow = true;
    hBody.receiveShadow = true;
    const hRoof = new THREE.Mesh(new THREE.ConeGeometry(12.4, 4.8, 4), roofSlateMat);
    hRoof.position.y = 10.9;
    hRoof.rotation.y = Math.PI / 4;
    hRoof.castShadow = true;
    const porch = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.5, 3.2), bridgeDeckMat);
    porch.position.set(0, 0.25, 7.6);
    for (const wx of [-4.2, 4.2]) {
      const win = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.2, 0.2), warmWinMat);
      win.position.set(wx, 5.2, 6.55);
      house.add(win);
    }
    house.add(hBody, hRoof, porch);
    scene.add(house);
    colliders.push({ x: rx, z: rz, halfW: 8.5, halfD: 7.5, height: 12 });
  }

  // Industrial Warehouses & Organized Multi-Row Stacked Shipping Container Port (1 draw call!)
  const containerPalette = [0x991b1b, 0x1e40af, 0x065f46, 0xb45309, 0x334155, 0x0f766e];
  const industrialSpots: [number, number][] = [
    [245, -120],
    [245, -60],
    [245, 20],
    [245, 100],
  ];
  industrialSpots.forEach(([ix, iz]) => {
    const iy = getDriveHeight(ix, iz);
    const wh = new THREE.Mesh(makeScaledTowerGeo(26, 11, 20, 14, 10), precastMat);
    wh.position.set(ix, iy + 5.5, iz);
    wh.castShadow = true;
    wh.receiveShadow = true;
    const door = new THREE.Mesh(new THREE.BoxGeometry(0.4, 5.8, 6.5), awningDarkMat);
    door.position.set(ix + 13.0, iy + 2.9, iz);
    const trim = new THREE.Mesh(new THREE.BoxGeometry(26.6, 0.7, 20.6), awningDarkMat);
    trim.position.set(ix, iy + 11.2, iz);
    scene.add(wh, door, trim);
    colliders.push({ x: ix, z: iz, halfW: 13.5, halfD: 10.5, height: 11 });
  });

  // 48 stacked shipping containers in organized rows (single InstancedMesh draw call!)
  const contSpots: { x: number; y: number; z: number; col: number }[] = [];
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 6; col++) {
      const cx = 278 + row * 7.2;
      const cz = -125 + col * 14.5 + (col >= 3 ? 65 : 0);
      if (queryRoadAt(cx, cz).distToRoad < 12.5) continue;
      const baseH = getDriveHeight(cx, cz);
      const stacks = (row + col) % 2 === 0 ? 2 : 1;
      for (let st = 0; st < stacks; st++) {
        contSpots.push({
          x: cx,
          y: baseH + 1.5 + st * 3.05,
          z: cz,
          col: containerPalette[(row * 5 + col * 3 + st) % containerPalette.length],
        });
      }
    }
  }
  if (contSpots.length > 0) {
    const contMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.62, metalness: 0.35 });
    const contInst = new THREE.InstancedMesh(new THREE.BoxGeometry(3.2, 3.0, 9.6), contMat, contSpots.length);
    const cTmp = new THREE.Color();
    contSpots.forEach((cs, idx) => {
      dummy.position.set(cs.x, cs.y, cs.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      contInst.setMatrixAt(idx, dummy.matrix);
      contInst.setColorAt(idx, cTmp.setHex(cs.col));
    });
    if (contInst.instanceColor) contInst.instanceColor.needsUpdate = true;
    contInst.receiveShadow = true;
    scene.add(contInst);
  }

  // 5. Functional Service Stations: 3 Gas Stations, Dealership Showroom & 2 Parking Lots
  const canopyMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.35, metalness: 0.6 });
  const pumpMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.4 });
  const padMat = new THREE.MeshStandardMaterial({
    color: 0x10b981,
    emissive: new THREE.Color(0x059669),
    emissiveIntensity: 0.85,
    transparent: true,
    opacity: 0.72,
  });

  for (const st of SERVICE_STATIONS) {
    const g = new THREE.Group();
    g.position.set(st.x, st.y, st.z);
    g.rotation.y = st.rotY;

    if (st.type === 'gas') {
      const slab = new THREE.Mesh(new THREE.BoxGeometry(22, 0.25, 16), bridgeDeckMat);
      slab.position.y = 0.12;
      slab.receiveShadow = true;
      const roof = new THREE.Mesh(new THREE.BoxGeometry(18, 0.9, 10), canopyMat);
      roof.position.y = 5.4;
      roof.castShadow = true;
      const trim = new THREE.Mesh(
        new THREE.BoxGeometry(18.2, 0.35, 10.2),
        new THREE.MeshStandardMaterial({
          color: 0x10b981,
          emissive: new THREE.Color(0x10b981),
          emissiveIntensity: 1.4,
        })
      );
      trim.position.y = 5.0;
      g.add(slab, roof, trim);

      for (const px of [-5, 5]) {
        const col = new THREE.Mesh(new THREE.BoxGeometry(0.65, 5.2, 0.65), canopyMat);
        col.position.set(px, 2.6, 0);
        const pump = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.8, 0.75), pumpMat);
        pump.position.set(px, 1.0, 2.2);
        g.add(col, pump);
        colliders.push({ x: st.x + px * Math.cos(st.rotY), z: st.z - px * Math.sin(st.rotY), halfW: 0.9, halfD: 0.9, height: 5 });
      }
      const servicePad = new THREE.Mesh(new THREE.PlaneGeometry(8, 5), padMat);
      servicePad.rotation.x = -Math.PI / 2;
      servicePad.position.set(0, 0.28, 5.2);
      g.add(servicePad);

      if (assets.models.wetFloorSign) {
        const sign = assets.models.wetFloorSign.clone(true);
        sign.scale.setScalar(1.3);
        sign.position.set(2.2, 0.25, 1.2);
        g.add(sign);
      }
    } else if (st.type === 'dealership') {
      const floor = new THREE.Mesh(new THREE.BoxGeometry(30, 0.3, 22), bridgeDeckMat);
      floor.position.y = 0.15;
      floor.receiveShadow = true;
      const showroomGlass = new THREE.Mesh(
        new THREE.BoxGeometry(22, 7.5, 14),
        new THREE.MeshPhysicalMaterial({
          color: 0xbae6fd,
          roughness: 0.06,
          metalness: 0.1,
          transparent: true,
          opacity: 0.38,
        })
      );
      showroomGlass.position.set(0, 3.9, -2);
      const roof = new THREE.Mesh(new THREE.BoxGeometry(24, 0.8, 16), canopyMat);
      roof.position.set(0, 7.9, -2);
      roof.castShadow = true;
      g.add(floor, showroomGlass, roof);
      colliders.push({ x: st.x, z: st.z - 2, halfW: 11.5, halfD: 7.5, height: 8 });

      if (assets.models.coveredCar) {
        for (const cx of [-8, 8]) {
          const cc = assets.models.coveredCar.clone(true);
          cc.position.set(cx, 0.3, 7.5);
          cc.rotation.y = 0.35;
          g.add(cc);
        }
      }
    } else if (st.type === 'parking') {
      const lot = new THREE.Mesh(new THREE.BoxGeometry(28, 0.22, 36), junctionMat);
      lot.position.y = 0.11;
      lot.receiveShadow = true;
      g.add(lot);
      for (let z = -12; z <= 12; z += 6) {
        const line = new THREE.Mesh(new THREE.PlaneGeometry(8, 0.22), stripeMat);
        line.rotation.x = -Math.PI / 2;
        line.position.set(-7, 0.24, z);
        const lineR = line.clone();
        lineR.position.x = 7;
        g.add(line, lineR);
      }
      if (assets.models.coveredCar) {
        const cc = assets.models.coveredCar.clone(true);
        cc.position.set(-7, 0.22, -3);
        cc.rotation.y = Math.PI / 2;
        g.add(cc);
      }
    }
    scene.add(g);
  }

  // 6. Real CC0 Poly Haven Street Props (`concrete_road_barrier`, `fire_hydrant`, `metal_trash_can`, `barrel_01`) + Road Signs
  const placePropClone = (
    proto: THREE.Group | null,
    x: number,
    y: number,
    z: number,
    rotY = 0,
    scale = 1,
    dynamicBox?: [number, number, number]
  ) => {
    if (!proto) return;
    const obj = proto.clone(true);
    obj.position.set(x, y, z);
    obj.rotation.y = rotY;
    obj.scale.setScalar(scale);
    scene.add(obj);
    if (dynamicBox) {
      physics?.addDynamicProp(obj, x, y + dynamicBox[1], z, dynamicBox[0], dynamicBox[1], dynamicBox[2], 32);
    }
  };

  // Real Poly Haven Street Props instanced across the city & highways
  const spawnInstancedProp = (proto: THREE.Group | null, spots: { x: number; y: number; z: number; rot?: number; scale?: number }[]) => {
    if (!proto || spots.length === 0) return;
    proto.updateMatrixWorld(true);
    const matBuckets = new Map<THREE.Material, THREE.BufferGeometry[]>();
    proto.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        const m = o as THREE.Mesh;
        const mat = Array.isArray(m.material) ? m.material[0] : m.material;
        const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
        g.applyMatrix4(m.matrixWorld);
        if (!g.getAttribute('uv')) {
          const cnt = g.getAttribute('position').count;
          g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(cnt * 2), 2));
        }
        const arr = matBuckets.get(mat) ?? [];
        arr.push(g);
        matBuckets.set(mat, arr);
      }
    });
    for (const [mat, geos] of matBuckets.entries()) {
      const merged = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
      if (!merged) continue;
      const inst = new THREE.InstancedMesh(merged, mat, spots.length);
      spots.forEach((s, idx) => {
        dummy.position.set(s.x, s.y, s.z);
        dummy.rotation.set(0, s.rot ?? 0, 0);
        dummy.scale.setScalar(s.scale ?? 1);
        dummy.updateMatrix();
        inst.setMatrixAt(idx, dummy.matrix);
      });
      scene.add(inst);
    }
  };

  // Highway shoulder concrete barriers — STRICTLY outside asphalt road lanes!
  const barrierSpots: [number, number, number][] = [
    [295, -162, 0],
    [325, -162, 0],
    [295, -198, 0],
    [-290, -164, 0.35],
    [-325, -196, 0.35],
    [-465, -242, 0.85],
    [-495, -280, 0.85],
  ];
  const barrierInstSpots: { x: number; y: number; z: number; rot: number; scale: number }[] = [];
  barrierSpots.forEach(([bx, bz, brot]) => {
    if (queryRoadAt(bx, bz).distToRoad < 12.2) return; // safety guard: NEVER block road lanes!
    const by = getDriveHeight(bx, bz);
    barrierInstSpots.push({ x: bx, y: by, z: bz, rot: brot, scale: 1.15 });
    physics?.addStaticBox(bx, by + 0.55, bz, 1.35, 0.55, 0.45, brot);
  });
  spawnInstancedProp(assets.models.barrier01, barrierInstSpots);

  // Sidewalk Hydrants & Trash Cans + Road Signs (STOP / 60) — strictly on sidewalks, clear of asphalt!
  const stopTex = makeRoadSignTexture('STOP', '#b91c1c', '#ffffff', '#ffffff');
  const speedTex = makeRoadSignTexture('60', '#f8fafc', '#0f172a', '#dc2626');
  const signPostMat = new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.7, roughness: 0.35 });
  const stopSignMat = new THREE.MeshStandardMaterial({ map: stopTex, roughness: 0.4 });
  const speedSignMat = new THREE.MeshStandardMaterial({ map: speedTex, roughness: 0.4 });

  const hydrantSpots: { x: number; y: number; z: number; rot: number; scale: number }[] = [];
  const trashSpots: { x: number; y: number; z: number; rot: number; scale: number }[] = [];
  const signPostGeo = new THREE.CylinderGeometry(0.06, 0.06, 3.2, 6);
  const signPlateGeo = new THREE.BoxGeometry(0.85, 0.85, 0.06);
  const signPostCoords: [number, number, number][] = [];
  const stopSignCoords: [number, number, number][] = [];
  const speedSignCoords: [number, number, number][] = [];

  // Logical 4-Corner Municipal Sidewalk Furniture Layout (ZERO corner collisions!)
  // NW = Traffic Signal, NE = Ornate Streetlamp (+ offset trash can), SE = Boulevard Lamp (+ offset hydrant), SW = Road Sign
  for (let gx = -180; gx <= 180; gx += 120) {
    for (let gz = -180; gz <= 180; gz += 120) {
      const tx = gx + 16.0;
      const tz = gz - 12.2;
      if (queryRoadAt(tx, tz).distToRoad >= 11.2) {
        trashSpots.push({ x: tx, y: getDriveHeight(tx, tz), z: tz, rot: 0.4, scale: 1.1 });
      }
      const hx = gx + 12.0;
      const hz = gz + 16.0;
      if (queryRoadAt(hx, hz).distToRoad >= 11.2) {
        hydrantSpots.push({ x: hx, y: getDriveHeight(hx, hz), z: hz, rot: 0, scale: 1.25 });
      }
      const sx = gx - 12.2;
      const sz = gz + 12.2;
      if (queryRoadAt(sx, sz).distToRoad >= 10.6) {
        const y = getDriveHeight(sx, sz);
        signPostCoords.push([sx, y + 1.6, sz]);
        if ((gx + gz) % 240 === 0) stopSignCoords.push([sx, y + 3.0, sz]);
        else speedSignCoords.push([sx, y + 3.0, sz]);
      }
    }
  }
  spawnInstancedProp(assets.models.hydrant, hydrantSpots);
  spawnInstancedProp(assets.models.trashCan, trashSpots);

  if (signPostCoords.length > 0) {
    const spInst = new THREE.InstancedMesh(signPostGeo, signPostMat, signPostCoords.length);
    signPostCoords.forEach(([sx, sy, sz], idx) => {
      dummy.position.set(sx, sy, sz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      spInst.setMatrixAt(idx, dummy.matrix);
    });
    scene.add(spInst);
  }
  if (stopSignCoords.length > 0) {
    const stInst = new THREE.InstancedMesh(signPlateGeo, stopSignMat, stopSignCoords.length);
    stopSignCoords.forEach(([sx, sy, sz], idx) => {
      dummy.position.set(sx, sy, sz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      stInst.setMatrixAt(idx, dummy.matrix);
    });
    scene.add(stInst);
  }
  if (speedSignCoords.length > 0) {
    const sdInst = new THREE.InstancedMesh(signPlateGeo, speedSignMat, speedSignCoords.length);
    speedSignCoords.forEach(([sx, sy, sz], idx) => {
      dummy.position.set(sx, sy, sz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      sdInst.setMatrixAt(idx, dummy.matrix);
    });
    scene.add(sdInst);
  }

  const lampSpots1: { x: number; y: number; z: number; scale: number }[] = [];
  const lampSpots2: { x: number; y: number; z: number; scale: number }[] = [];
  for (let gx = -180; gx <= 180; gx += 120) {
    for (let gz = -180; gz <= 180; gz += 120) {
      const lx = gx + 12.2;
      const lz = gz - 12.2;
      if (queryRoadAt(lx, lz).distToRoad < 11.2) continue;
      const y = getDriveHeight(lx, lz) + 0.12;
      if ((gx + gz) % 240 === 0) lampSpots1.push({ x: lx, y, z: lz, scale: 1.25 });
      else lampSpots2.push({ x: lx, y, z: lz, scale: 1.25 });
    }
  }
  spawnInstancedProp(assets.models.streetLamp01, lampSpots1);
  spawnInstancedProp(assets.models.streetLamp02, lampSpots2);

  // Industrial Barrels
  for (let i = 0; i < 6; i++) {
    const bx = 262 + (i % 2) * 3;
    const bz = -110 + i * 32;
    const by = getTerrainHeight(bx, bz);
    placePropClone(assets.models.barrel, bx, by, bz, i * 0.5, 1.15, [0.38, 0.55, 0.38]);
  }

  // 7. Synchronized 4-Way Traffic Signal Rigs + Streetlights
  const streetLightMats: THREE.MeshStandardMaterial[] = [];
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x262c36, metalness: 0.8, roughness: 0.35 });
  const bulbMat = new THREE.MeshStandardMaterial({
    color: 0xfff3d6,
    emissive: new THREE.Color(0xffcf70),
    emissiveIntensity: 1.4,
  });
  streetLightMats.push(bulbMat);

  const poleGeo = new THREE.CylinderGeometry(0.14, 0.2, 7.5, 6);
  const bulbGeo = new THREE.BoxGeometry(1.1, 0.28, 0.55);
  const lampPositions: [number, number][] = [];
  for (let gx = -180; gx <= 180; gx += 60) {
    for (let gz = -180; gz <= 180; gz += 60) {
      const lx = gx + 11.8;
      const lz = gz + 11.8;
      if (queryRoadAt(lx, lz).distToRoad >= 10.6) lampPositions.push([lx, lz]);
    }
  }
  const poleInst = new THREE.InstancedMesh(poleGeo, poleMat, lampPositions.length);
  const bulbInst = new THREE.InstancedMesh(bulbGeo, bulbMat, lampPositions.length);
  lampPositions.forEach(([lx, lz], i) => {
    const ly = getDriveHeight(lx, lz);
    dummy.position.set(lx, ly + 3.75, lz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    poleInst.setMatrixAt(i, dummy.matrix);
    dummy.position.set(lx - 0.6, ly + 7.5, lz);
    dummy.updateMatrix();
    bulbInst.setMatrixAt(i, dummy.matrix);
  });
  scene.add(poleInst, bulbInst);

  // Build Traffic Signal Heads on key Downtown intersections (2 shared phase material sets instead of 54 separate shaders!)
  const signalRigs: TrafficSignalRig[] = [];
  const sigBoxMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.5 });
  const makeLens = (col: number) =>
    new THREE.MeshStandardMaterial({
      color: col,
      emissive: new THREE.Color(col),
      emissiveIntensity: 0.1,
    });
  const phaseRigs: Record<number, TrafficSignalRig> = {};
  const lensGeo = new THREE.SphereGeometry(0.11, 8, 8);
  const mastGeo = new THREE.CylinderGeometry(0.11, 0.14, 5.8, 6);
  const armNSGeo = new THREE.BoxGeometry(0.14, 0.14, 7.6);
  const housingNSGeo = new THREE.BoxGeometry(0.38, 1.05, 0.35);
  const armEWGeo = new THREE.BoxGeometry(7.6, 0.14, 0.14);
  const housingEWGeo = new THREE.BoxGeometry(0.35, 1.05, 0.38);

  for (const nid of TRAFFIC_SIGNAL_NODES) {
    const node = ROAD_NODES[nid];
    const y = node.y ?? 3.0;
    const hash = (nid.charCodeAt(1) + nid.charCodeAt(2)) % 2;
    if (!phaseRigs[hash]) {
      phaseRigs[hash] = {
        nodeId: nid,
        nsGreenMat: makeLens(0x22c55e),
        nsYellowMat: makeLens(0xf59e0b),
        nsRedMat: makeLens(0xef4444),
        ewGreenMat: makeLens(0x22c55e),
        ewYellowMat: makeLens(0xf59e0b),
        ewRedMat: makeLens(0xef4444),
      };
      signalRigs.push(phaseRigs[hash]);
    }
    const rig = phaseRigs[hash];

    // Pole stands safely on the sidewalk (-11.6m clear of asphalt!) while long arms hang lights over the lanes!
    const sg = new THREE.Group();
    sg.position.set(node.x - 11.6, y, node.z - 11.6);
    const mast = new THREE.Mesh(mastGeo, poleMat);
    mast.position.y = 2.9;
    const armNS = new THREE.Mesh(armNSGeo, poleMat);
    armNS.position.set(0, 5.7, 3.8);
    const housingNS = new THREE.Mesh(housingNSGeo, sigBoxMat);
    housingNS.position.set(0, 5.3, 6.8);
    sg.add(mast, armNS, housingNS);

    const lR1 = new THREE.Mesh(lensGeo, rig.nsRedMat);
    lR1.position.set(0, 5.6, 6.98);
    const lY1 = new THREE.Mesh(lensGeo, rig.nsYellowMat);
    lY1.position.set(0, 5.3, 6.98);
    const lG1 = new THREE.Mesh(lensGeo, rig.nsGreenMat);
    lG1.position.set(0, 5.0, 6.98);
    sg.add(lR1, lY1, lG1);

    const armEW = new THREE.Mesh(armEWGeo, poleMat);
    armEW.position.set(3.8, 5.7, 0);
    const housingEW = new THREE.Mesh(housingEWGeo, sigBoxMat);
    housingEW.position.set(6.8, 5.3, 0);
    const lR2 = new THREE.Mesh(lensGeo, rig.ewRedMat);
    lR2.position.set(6.98, 5.6, 0);
    const lY2 = new THREE.Mesh(lensGeo, rig.ewYellowMat);
    lY2.position.set(6.98, 5.3, 0);
    const lG2 = new THREE.Mesh(lensGeo, rig.ewGreenMat);
    lG2.position.set(6.98, 5.0, 0);
    sg.add(armEW, housingEW, lR2, lY2, lG2);

    scene.add(sg);
  }

  const getSignalState = (nodeId: string, axis: 'ns' | 'ew', time: number): SignalColor => {
    const hash = (nodeId.charCodeAt(1) + nodeId.charCodeAt(2)) % 2;
    const cycle = (time + hash * 8) % 16; // 16-second 4-way cycle
    if (axis === 'ns') {
      if (cycle < 6.0) return 'green';
      if (cycle < 7.8) return 'yellow';
      return 'red';
    } else {
      if (cycle >= 8.0 && cycle < 14.0) return 'green';
      if (cycle >= 14.0 && cycle < 15.8) return 'yellow';
      return 'red';
    }
  };

  const updateTrafficSignals = (time: number) => {
    for (const rig of signalRigs) {
      const ns = getSignalState(rig.nodeId, 'ns', time);
      const ew = getSignalState(rig.nodeId, 'ew', time);
      rig.nsGreenMat.emissiveIntensity = ns === 'green' ? 3.5 : 0.08;
      rig.nsYellowMat.emissiveIntensity = ns === 'yellow' ? 3.5 : 0.08;
      rig.nsRedMat.emissiveIntensity = ns === 'red' ? 3.5 : 0.08;
      rig.ewGreenMat.emissiveIntensity = ew === 'green' ? 3.5 : 0.08;
      rig.ewYellowMat.emissiveIntensity = ew === 'yellow' ? 3.5 : 0.08;
      rig.ewRedMat.emissiveIntensity = ew === 'red' ? 3.5 : 0.08;
    }
  };

  // Glowing Cat's-Eye Road Reflectors along Downtown avenues & Lagoon Arch Bridges (1 draw call!)
  const studMat = new THREE.MeshStandardMaterial({
    color: 0xfef08a,
    emissive: new THREE.Color(0xfbbf24),
    emissiveIntensity: 1.25,
    roughness: 0.3,
  });
  streetLightMats.push(studMat);
  const studPositions: [number, number, number][] = [];
  for (const seg of ROAD_SEGMENTS) {
    if (!seg.isBridge && !seg.a.startsWith('d') && !seg.b.startsWith('d')) continue;
    const a = ROAD_NODES[seg.a];
    const b = ROAD_NODES[seg.b];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    const steps = Math.floor(len / 18);
    for (let s = 1; s < steps; s++) {
      const t = s / steps;
      const st = t * t * (3 - 2 * t);
      const sx = a.x + dx * t;
      const sz = a.z + dz * t;
      const sy = (a.y ?? 3.0) + ((b.y ?? 3.0) - (a.y ?? 3.0)) * st + 0.245;
      studPositions.push([sx, sy, sz]);
    }
  }
  if (studPositions.length > 0) {
    const studInst = new THREE.InstancedMesh(new THREE.BoxGeometry(0.18, 0.05, 0.34), studMat, studPositions.length);
    studPositions.forEach(([sx, sy, sz], i) => {
      dummy.position.set(sx, sy, sz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      studInst.setMatrixAt(i, dummy.matrix);
    });
    scene.add(studInst);
  }

  // 8. Sculpted Vaulted Alpine Tunnel Arch, Curved Red Rock Canyon Arch, Animated Pier & Ferris Wheel, Observatory!
  const stoneMat = new THREE.MeshStandardMaterial({
    map: assets.pbr.precastWall.map,
    normalMap: assets.pbr.precastWall.normalMap,
    color: 0x737982,
    roughness: 0.9,
  });
  const archGroup = new THREE.Group();
  const aNode = ROAD_NODES.a2;
  const archY = aNode.y ?? 16.0;
  archGroup.position.set(aNode.x, archY, aNode.z);
  archGroup.rotation.y = 0.95;
  // Curved vaulted stone tunnel portal (replaces blocky 3-box gate!)
  const tunnelArch = new THREE.Mesh(new THREE.TorusGeometry(13.5, 3.8, 8, 20, Math.PI), stoneMat);
  tunnelArch.position.y = 3.2;
  tunnelArch.scale.set(1, 0.92, 2.4);
  const wingL = new THREE.Mesh(new THREE.CylinderGeometry(3.5, 4.6, 12, 8), stoneMat);
  wingL.position.set(-14.5, 5.5, 0);
  const wingR = wingL.clone();
  wingR.position.x = 14.5;
  const portalLampMat = new THREE.MeshStandardMaterial({
    color: 0xfff3d6,
    emissive: new THREE.Color(0xffb74d),
    emissiveIntensity: 2.2,
  });
  const pLampL = new THREE.Mesh(new THREE.SphereGeometry(0.45, 8, 8), portalLampMat);
  pLampL.position.set(-10.5, 9.5, 8.6);
  const pLampR = pLampL.clone();
  pLampR.position.x = 10.5;
  archGroup.add(tunnelArch, wingL, wingR, pLampL, pLampR);
  scene.add(archGroup);

  // Sculpted Curved Red Rock Sandstone Natural Arch over Desert Expressway (c5)
  const desertArchMat = new THREE.MeshStandardMaterial({ color: 0xa65232, roughness: 0.95 });
  const cNode = ROAD_NODES.c5;
  const cArch = new THREE.Group();
  cArch.position.set(cNode.x, cNode.y ?? 7.5, cNode.z);
  cArch.rotation.y = -0.5;
  const rockArch = new THREE.Mesh(new THREE.TorusGeometry(17.5, 4.6, 8, 22, Math.PI), desertArchMat);
  rockArch.position.y = 6.0;
  rockArch.scale.set(1.05, 0.96, 1.45);
  const rockFootL = new THREE.Mesh(new THREE.ConeGeometry(8.2, 20, 7), desertArchMat);
  rockFootL.position.set(-18.5, 8.0, 0);
  const rockFootR = rockFootL.clone();
  rockFootR.position.x = 18.5;
  cArch.add(rockArch, rockFootL, rockFootR);
  scene.add(cArch);

  // 6 Rotating Desert Wind Turbines along the Red Rock Canyon ridge
  const turbMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.35, metalness: 0.25 });
  const turbMastGeo = new THREE.CylinderGeometry(0.55, 1.15, 34, 8);
  const bladeGeo = new THREE.BoxGeometry(0.55, 12.5, 0.18);
  bladeGeo.translate(0, 6.2, 0);
  const turbineCoords: [number, number][] = [
    [-860, 120],
    [-920, 320],
    [-880, 500],
    [-1080, 260],
    [-1120, 480],
    [-1040, 680],
  ];
  for (const [tx, tz] of turbineCoords) {
    if (queryRoadAt(tx, tz).distToRoad < 18) continue;
    const ty = getTerrainHeight(tx, tz);
    const mast = new THREE.Mesh(turbMastGeo, turbMat);
    mast.position.set(tx, ty + 16.5, tz);
    const rotor = new THREE.Group();
    rotor.position.set(tx, ty + 33.5, tz + 1.2);
    for (let b = 0; b < 3; b++) {
      const blade = new THREE.Mesh(bladeGeo, turbMat);
      blade.rotation.z = (b / 3) * Math.PI * 2;
      rotor.add(blade);
    }
    scene.add(mast, rotor);
    windmillRotors.push(rotor);
  }

  // 90 Instanced Saguaro Cacti across the Desert Canyon (1 draw call!)
  const makeCactusGeo = () => {
    const parts: THREE.BufferGeometry[] = [];
    const trunk = new THREE.CylinderGeometry(0.32, 0.38, 4.6, 7);
    trunk.translate(0, 2.3, 0);
    const armL = new THREE.CylinderGeometry(0.22, 0.24, 1.8, 6);
    armL.translate(-0.7, 2.8, 0);
    armL.rotateZ(0.45);
    const armR = new THREE.CylinderGeometry(0.22, 0.24, 1.5, 6);
    armR.translate(0.65, 2.2, 0);
    armR.rotateZ(-0.45);
    parts.push(trunk, armL, armR);
    return mergeGeometries(parts, false)!;
  };
  const cactusMat = new THREE.MeshStandardMaterial({ color: 0x3f6e37, roughness: 0.85 });
  const cactusSpots: { x: number; y: number; z: number; s: number; r: number }[] = [];
  for (let i = 0; i < 160 && cactusSpots.length < 90; i++) {
    const cx = -340 - (((Math.sin(i * 19.7) * 43758.5) % 1 + 1) % 1) * 760;
    const cz = -120 + (((Math.sin(i * 37.3) * 29431.2) % 1 + 1) % 1) * 900;
    if (queryRoadAt(cx, cz).distToRoad < 15) continue;
    const cy = getTerrainHeight(cx, cz);
    if (cy < WATER_LEVEL + 1.5) continue;
    cactusSpots.push({ x: cx, y: cy - 0.1, z: cz, s: 0.8 + (i % 5) * 0.22, r: i * 1.3 });
  }
  if (cactusSpots.length > 0) {
    const cInst = new THREE.InstancedMesh(makeCactusGeo(), cactusMat, cactusSpots.length);
    cactusSpots.forEach((cs, idx) => {
      dummy.position.set(cs.x, cs.y, cs.z);
      dummy.rotation.set(0, cs.r, 0);
      dummy.scale.setScalar(cs.s);
      dummy.updateMatrix();
      cInst.setMatrixAt(idx, dummy.matrix);
    });
    scene.add(cInst);
  }

  // Pacific Coast Wooden Boardwalk Pier + Illuminated Rotating Santa Monica Ferris Wheel!
  const pierMat = new THREE.MeshStandardMaterial({
    map: assets.pbr.bark.map,
    color: 0xa17c56,
    roughness: 0.88,
  });
  const pierGroup = new THREE.Group();
  const pierX = 1040;
  const pierZ = 140;
  pierGroup.position.set(pierX, 3.0, pierZ);
  const pierDeck = new THREE.Mesh(new THREE.BoxGeometry(155, 0.9, 22), pierMat);
  pierDeck.position.set(77, -0.45, 0);
  pierDeck.receiveShadow = true;
  pierGroup.add(pierDeck);
  for (const rz of [-10.6, 10.6]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(155, 1.1, 0.4), pierMat);
    rail.position.set(77, 0.55, rz);
    pierGroup.add(rail);
  }
  for (let px = 15; px <= 145; px += 26) {
    for (const pz of [-9.5, 9.5]) {
      const piling = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.8, 12, 8), pierMat);
      piling.position.set(px, -6.2, pz);
      pierGroup.add(piling);
      const pLamp = new THREE.Mesh(new THREE.SphereGeometry(0.45, 8, 8), bulbMat);
      pLamp.position.set(px, 3.6, pz);
      const pPost = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 3.5, 6), poleMat);
      pPost.position.set(px, 1.75, pz);
      pierGroup.add(pPost, pLamp);
    }
  }
  // End-of-pier Pavilion Kiosk
  const pavBody = new THREE.Mesh(new THREE.BoxGeometry(18, 6.2, 14), precastMat);
  pavBody.position.set(134, 3.1, 0);
  const pavRoof = new THREE.Mesh(new THREE.ConeGeometry(13.5, 5.5, 4), new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.5 }));
  pavRoof.position.set(134, 8.8, 0);
  pavRoof.rotation.y = Math.PI / 4;
  pierGroup.add(pavBody, pavRoof);

  // Iconic Rotating Illuminated Ferris Wheel!
  const wheelStandMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.7, roughness: 0.3 });
  for (const wz of [-4.2, 4.2]) {
    const legA = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.55, 22, 6), wheelStandMat);
    legA.position.set(86, 10.5, wz);
    legA.rotation.z = 0.25;
    const legB = legA.clone();
    legB.rotation.z = -0.25;
    pierGroup.add(legA, legB);
  }
  const pierWheelPivot = new THREE.Group();
  pierWheelPivot.position.set(86, 20.5, 0);
  const wheelRimMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: new THREE.Color(0x0ea5e9),
    emissiveIntensity: 1.5,
  });
  const rim1 = new THREE.Mesh(new THREE.TorusGeometry(15.5, 0.45, 8, 28), wheelRimMat);
  rim1.position.z = -2.2;
  const rim2 = rim1.clone();
  rim2.position.z = 2.2;
  pierWheelPivot.add(rim1, rim2);
  const gondolaPalette = [0xef4444, 0xfacc15, 0x22c55e, 0xf472b6, 0x38bdf8];
  for (let g = 0; g < 12; g++) {
    const a = (g / 12) * Math.PI * 2;
    const pod = new THREE.Mesh(
      new THREE.BoxGeometry(2.2, 2.0, 2.6),
      new THREE.MeshStandardMaterial({ color: gondolaPalette[g % gondolaPalette.length], roughness: 0.4 })
    );
    pod.position.set(Math.cos(a) * 15.5, Math.sin(a) * 15.5, 0);
    const spoke = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 31, 5), wheelStandMat);
    spoke.rotation.z = a;
    pierWheelPivot.add(pod, spoke);
  }
  pierGroup.add(pierWheelPivot);
  scene.add(pierGroup);

  // Colorful Beach Umbrellas along the barrier island shore (1 draw call!)
  const umbPalette = [0xef4444, 0x0ea5e9, 0xfacc15, 0x10b981, 0xf97316];
  const umbGeo = new THREE.ConeGeometry(2.2, 1.1, 8);
  const umbSpots: { x: number; y: number; z: number; col: number }[] = [];
  for (let u = 0; u < 18; u++) {
    const ux = 985 + (u % 3) * 14;
    const uz = -20 + u * 22;
    if (queryRoadAt(ux, uz).distToRoad < 14) continue;
    const uy = getTerrainHeight(ux, uz);
    if (uy < WATER_LEVEL + 0.6) continue;
    umbSpots.push({ x: ux, y: uy + 2.2, z: uz, col: umbPalette[u % umbPalette.length] });
  }
  if (umbSpots.length > 0) {
    const umbInst = new THREE.InstancedMesh(umbGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7 }), umbSpots.length);
    const uPoleInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.08, 0.08, 2.3, 6), pierMat, umbSpots.length);
    const uCol = new THREE.Color();
    umbSpots.forEach((us, idx) => {
      dummy.position.set(us.x, us.y, us.z);
      dummy.rotation.set(0.08, idx * 0.8, 0.08);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      umbInst.setMatrixAt(idx, dummy.matrix);
      umbInst.setColorAt(idx, uCol.setHex(us.col));
      dummy.position.set(us.x, us.y - 1.1, us.z);
      dummy.updateMatrix();
      uPoleInst.setMatrixAt(idx, dummy.matrix);
    });
    if (umbInst.instanceColor) umbInst.instanceColor.needsUpdate = true;
    scene.add(umbInst, uPoleInst);
  }

  // Rebuilt Realistic Harbor Gantry Cranes (concrete footings, steel trusses, hoist cables — ZERO floating boxes!)
  const craneMat = new THREE.MeshStandardMaterial({ color: 0xea580c, metalness: 0.55, roughness: 0.42 });
  const cableMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.8, roughness: 0.35 });
  const hazardYellowMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.45 });
  const beaconRedMat = new THREE.MeshStandardMaterial({ color: 0xff2222, emissive: new THREE.Color(0xff0000), emissiveIntensity: 3.0 });
  for (const cz of [-100, 20, 120]) {
    const cg = new THREE.Group();
    const baseY = getDriveHeight(395, cz);
    cg.position.set(395, baseY, cz);
    // Grounded concrete rail footings
    for (const fx of [-6, 6]) {
      const foot = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.4, 11.2), precastMat);
      foot.position.set(fx, 0.7, 0);
      cg.add(foot);
      for (const fz of [-4, 4]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(1.3, 26, 1.3), craneMat);
        leg.position.set(fx, 13.5, fz);
        cg.add(leg);
      }
    }
    const crossMid = new THREE.Mesh(new THREE.BoxGeometry(13.2, 1.0, 9.2), craneMat);
    crossMid.position.set(0, 13.5, 0);
    const crossTop = new THREE.Mesh(new THREE.BoxGeometry(13.2, 1.4, 9.2), craneMat);
    crossTop.position.set(0, 25.8, 0);
    // Long cantilevered steel boom overhanging the dock & lagoon
    const boom = new THREE.Mesh(new THREE.BoxGeometry(48, 2.2, 4.0), craneMat);
    boom.position.set(14, 26.8, 0);
    const apex = new THREE.Mesh(new THREE.BoxGeometry(1.2, 8.5, 1.2), craneMat);
    apex.position.set(0, 31.2, 0);
    // Forestay & backstay diagonal cables holding the boom
    const stayF = new THREE.Mesh(new THREE.BoxGeometry(28, 0.25, 0.25), cableMat);
    stayF.position.set(13, 31.0, 0);
    stayF.rotation.z = -0.32;
    const stayB = new THREE.Mesh(new THREE.BoxGeometry(14, 0.25, 0.25), cableMat);
    stayB.position.set(-6, 31.2, 0);
    stayB.rotation.z = 0.52;
    // Trolley cab mounted directly beneath boom + steel hoist cables down to yellow spreader!
    const cab = new THREE.Mesh(new THREE.BoxGeometry(3.6, 2.4, 3.0), awningDarkMat);
    cab.position.set(19, 24.5, 0);
    for (const czOff of [-2.4, 2.4]) {
      const hoist = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 10.2, 5), cableMat);
      hoist.position.set(19, 18.8, czOff);
      cg.add(hoist);
    }
    const spreader = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.95, 6.8), hazardYellowMat);
    spreader.position.set(19, 13.8, 0);
    const warn = new THREE.Mesh(new THREE.SphereGeometry(0.45, 8, 8), beaconRedMat);
    warn.position.set(38, 28.4, 0);
    cg.add(crossMid, crossTop, boom, apex, stayF, stayB, cab, spreader, warn);
    scene.add(cg);
  }

  // Alpine Summit Observatory Dome + Radio Mast + Warm Timber Lodge
  const lodgePos = ROAD_NODES.a5;
  const lodgeY = lodgePos.y ?? 58;
  const lodgeGroup = new THREE.Group();
  lodgeGroup.position.set(lodgePos.x + 28, lodgeY, lodgePos.z - 26);
  const cabinBody = new THREE.Mesh(new THREE.BoxGeometry(26, 10, 18), brickMat);
  cabinBody.position.y = 5.0;
  cabinBody.castShadow = true;
  const cabinRoof = new THREE.Mesh(new THREE.ConeGeometry(18, 8, 4), roofSlateMat);
  cabinRoof.position.y = 14.0;
  cabinRoof.rotation.y = Math.PI / 4;
  cabinRoof.castShadow = true;
  const lodgeGlow = new THREE.Mesh(
    new THREE.BoxGeometry(16, 3.5, 18.2),
    new THREE.MeshStandardMaterial({
      color: 0xffd27d,
      emissive: new THREE.Color(0xffaa33),
      emissiveIntensity: 1.1,
    })
  );
  lodgeGlow.position.y = 4.6;
  // White Astronomical Observatory Dome
  const obsBase = new THREE.Mesh(new THREE.CylinderGeometry(8.5, 9.2, 9.5, 18), precastMat);
  obsBase.position.set(-28, 4.75, -18);
  const obsDome = new THREE.Mesh(
    new THREE.SphereGeometry(8.4, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.55),
    new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.25, metalness: 0.35 })
  );
  obsDome.position.set(-28, 9.2, -18);
  // Radio transmission mast + aviation light
  const mastPole = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.9, 32, 6), wheelStandMat);
  mastPole.position.set(22, 16, -12);
  const mastTip = new THREE.Mesh(new THREE.SphereGeometry(0.55, 8, 8), beaconRedMat);
  mastTip.position.set(22, 32.2, -12);
  lodgeGroup.add(cabinBody, cabinRoof, lodgeGlow, obsBase, obsDome, mastPole, mastTip);
  scene.add(lodgeGroup);
  colliders.push({ x: lodgePos.x + 28, z: lodgePos.z - 26, halfW: 13.5, halfD: 9.5, height: 18 });

  // 9. Harbor Lighthouse & Moored Yachts (Coastal Island Headland)
  const lighthousePivot = new THREE.Group();
  const lhX = 1020;
  const lhZ = -90;
  const lhY = Math.max(0.5, getTerrainHeight(lhX, lhZ));
  const lhBase = new THREE.Mesh(
    new THREE.CylinderGeometry(3.2, 4.8, 28, 16),
    new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.65 })
  );
  lhBase.position.set(lhX, lhY + 14, lhZ);
  lhBase.castShadow = true;
  scene.add(lhBase);
  const lhStripe = new THREE.Mesh(
    new THREE.CylinderGeometry(3.75, 4.15, 7, 16),
    new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.6 })
  );
  lhStripe.position.set(lhX, lhY + 15, lhZ);
  scene.add(lhStripe);
  const lhBeacon = new THREE.Mesh(
    new THREE.SphereGeometry(2.2, 12, 12),
    new THREE.MeshStandardMaterial({
      color: 0xfff8d6,
      emissive: new THREE.Color(0xffe17d),
      emissiveIntensity: 2.5,
    })
  );
  lhBeacon.position.set(lhX, lhY + 29, lhZ);
  scene.add(lhBeacon);
  lighthousePivot.position.set(lhX, lhY + 29, lhZ);
  const beamGeo = new THREE.ConeGeometry(16, 120, 16, 1, true);
  beamGeo.translate(0, -60, 0);
  beamGeo.rotateX(Math.PI / 2);
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xfff0b3,
    transparent: true,
    opacity: 0.12,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  lighthousePivot.add(new THREE.Mesh(beamGeo, beamMat));
  scene.add(lighthousePivot);
  colliders.push({ x: lhX, z: lhZ, halfW: 5, halfD: 5, height: 30 });

  const boats: { mesh: THREE.Group; basePos: THREE.Vector3; phase: number }[] = [];
  const boatCoords: [number, number, number][] = [
    [610, -40, 0.5],
    [660, 180, -0.8],
    [1120, -180, 1.2],
    [1160, 260, 0.1],
    [590, 290, -0.4],
  ];
  for (let i = 0; i < boatCoords.length; i++) {
    const [bx, bz, rot] = boatCoords[i];
    const bGroup = new THREE.Group();
    const hullMat = new THREE.MeshStandardMaterial({ color: i % 2 === 0 ? 0xf8fafc : 0x0ea5e9, roughness: 0.35, metalness: 0.15 });
    const hull = new THREE.Mesh(new THREE.BoxGeometry(4.2, 1.5, 9.2), hullMat);
    hull.castShadow = true;
    const bow = new THREE.Mesh(new THREE.ConeGeometry(2.96, 4.4, 4), hullMat);
    bow.rotation.x = Math.PI / 2;
    bow.rotation.z = Math.PI / 4;
    bow.scale.set(1.0, 1.0, 0.38);
    bow.position.set(0, 0.02, 6.75);
    const cabin = new THREE.Mesh(
      new THREE.BoxGeometry(2.9, 1.9, 4.4),
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.35 })
    );
    cabin.position.set(0, 1.55, -0.8);
    const glass = new THREE.Mesh(
      new THREE.BoxGeometry(2.98, 0.8, 2.2),
      new THREE.MeshPhysicalMaterial({ color: 0x0f172a, roughness: 0.08, metalness: 0.65 })
    );
    glass.position.set(0, 1.8, 0.1);
    const mastLamp = new THREE.Mesh(
      new THREE.SphereGeometry(0.32, 8, 8),
      new THREE.MeshStandardMaterial({ emissive: 0xffd166, emissiveIntensity: 2.2 })
    );
    mastLamp.position.set(0, 3.2, -1.2);
    bGroup.add(hull, bow, cabin, glass, mastLamp);
    bGroup.position.set(bx, WATER_LEVEL + 0.35, bz);
    bGroup.rotation.y = rot;
    scene.add(bGroup);
    boats.push({ mesh: bGroup, basePos: bGroup.position.clone(), phase: i * 1.7 });
  }

  // 10. Sakura Heritage Valley: Torii Gates, Pagoda & Glowing Paper Lanterns
  const lanternMats: THREE.MeshStandardMaterial[] = [];
  const toriiRedMat = new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.55 });
  const lanternMat = new THREE.MeshStandardMaterial({
    color: 0xffb347,
    emissive: new THREE.Color(0xff7b29),
    emissiveIntensity: 1.4,
    roughness: 0.65,
  });
  enhanceSSSFresnelMaterial(lanternMat, shared, {
    sssColor: new THREE.Color(0xffae42),
    sssStrength: 0.75,
    rimStrength: 0.35,
  });
  lanternMats.push(lanternMat);

  const toriiSpots: [number, number, number][] = [
    [-40, 815, 0],
    [-40, 885, 0],
    [-40, 922, 0],
  ];
  for (const [tx, tz, trot] of toriiSpots) {
    const ty = getDriveHeight(tx, tz);
    const tg = new THREE.Group();
    tg.position.set(tx, ty, tz);
    tg.rotation.y = trot;
    const p1 = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.85, 13, 10), toriiRedMat);
    p1.position.set(-10.2, 6.5, 0);
    p1.castShadow = true;
    const p2 = p1.clone();
    p2.position.x = 10.2;
    const top1 = new THREE.Mesh(new THREE.BoxGeometry(25.5, 1.35, 1.9), toriiRedMat);
    top1.position.set(0, 12.6, 0);
    const top2 = new THREE.Mesh(new THREE.BoxGeometry(21.2, 0.9, 1.25), toriiRedMat);
    top2.position.set(0, 10.4, 0);
    tg.add(p1, p2, top1, top2);
    scene.add(tg);
  }

  const pagX = -40;
  const pagZ = 960;
  const pagY = getTerrainHeight(pagX, pagZ);
  const pagoda = new THREE.Group();
  pagoda.position.set(pagX, pagY, pagZ);
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(19, 2.2, 19), stoneMat);
  plinth.position.y = 1.1;
  pagoda.add(plinth);
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, metalness: 0.85, roughness: 0.25 });
  const shojiMat = new THREE.MeshStandardMaterial({
    color: 0xffe4b5,
    emissive: new THREE.Color(0xff9e44),
    emissiveIntensity: 0.85,
  });
  for (let tier = 0; tier < 4; tier++) {
    const size = 14.5 - tier * 2.3;
    const baseY = 2.2 + tier * 5.8;
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(size * 0.68, 4.6, size * 0.68),
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.65 })
    );
    body.position.y = baseY + 2.3;
    body.castShadow = true;
    const winBand = new THREE.Mesh(new THREE.BoxGeometry(size * 0.7, 1.6, size * 0.7), shojiMat);
    winBand.position.y = baseY + 2.4;
    const roof = new THREE.Mesh(
      new THREE.ConeGeometry(size * 0.92, 2.9, 4),
      new THREE.MeshStandardMaterial({ color: 0x881337, roughness: 0.5 })
    );
    roof.position.y = baseY + 5.3;
    roof.rotation.y = Math.PI / 4;
    roof.castShadow = true;
    pagoda.add(body, winBand, roof);
  }
  const finial = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.36, 7.5, 8), goldMat);
  finial.position.y = 2.2 + 4 * 5.8 + 3.8;
  pagoda.add(finial);
  scene.add(pagoda);
  colliders.push({ x: pagX, z: pagZ, halfW: 9.5, halfD: 9.5, height: 30 });

  const lanternGeo = new THREE.SphereGeometry(0.85, 10, 10);
  const lPostGeo = new THREE.CylinderGeometry(0.12, 0.14, 4.2, 6);
  const lanternCoords: [number, number][] = [];
  for (let lx = -220; lx <= 240; lx += 38) {
    if (queryRoadAt(lx, 832).distToRoad >= 13.0) lanternCoords.push([lx, 832]);
    if (queryRoadAt(lx, 888).distToRoad >= 13.0) lanternCoords.push([lx, 888]);
  }
  const lInst = new THREE.InstancedMesh(lanternGeo, lanternMat, lanternCoords.length);
  const lpInst = new THREE.InstancedMesh(lPostGeo, poleMat, lanternCoords.length);
  lanternCoords.forEach(([lx, lz], i) => {
    const ly = getDriveHeight(lx, lz);
    dummy.position.set(lx, ly + 2.1, lz);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    lpInst.setMatrixAt(i, dummy.matrix);
    dummy.position.set(lx, ly + 4.6, lz);
    dummy.scale.set(1, 1.35, 1);
    dummy.updateMatrix();
    lInst.setMatrixAt(i, dummy.matrix);
  });
  scene.add(lpInst, lInst);

  // 11. REALISTIC BLENDER BOTANICAL TREES + RECURSIVE 3D FRACTAL TREES (Alpha-Masking + Bark Displacement + SSS)
  const foliageMat = new THREE.MeshStandardMaterial({
    map: assets.foliage.oakAlpha,
    alphaTest: 0.16,
    side: THREE.DoubleSide,
    color: 0xffffff,
    roughness: 0.76,
    metalness: 0.02,
  });
  enhanceSSSFresnelMaterial(foliageMat, shared, {
    sssColor: new THREE.Color(0x65a30d),
    sssStrength: 0.55,
    rimStrength: 0.22,
  });

  const sakuraMat = new THREE.MeshStandardMaterial({
    map: assets.foliage.oakAlpha,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    color: 0xf9a8d4,
    roughness: 0.68,
    metalness: 0.02,
  });
  enhanceSSSFresnelMaterial(sakuraMat, shared, {
    sssColor: new THREE.Color(0xf472b6),
    sssStrength: 0.65,
    rimStrength: 0.25,
  });

  const pineMat = new THREE.MeshStandardMaterial({
    map: assets.foliage.pineAlpha,
    alphaTest: 0.4,
    side: THREE.DoubleSide,
    color: 0xffffff,
    roughness: 0.82,
    metalness: 0.02,
  });

  const palmMat = new THREE.MeshStandardMaterial({
    map: assets.foliage.palmAlpha,
    alphaTest: 0.4,
    side: THREE.DoubleSide,
    color: 0xffffff,
    roughness: 0.65,
    metalness: 0.04,
  });

  const barkMat = new THREE.MeshStandardMaterial({
    map: assets.pbr.bark.map,
    normalMap: assets.pbr.bark.normalMap,
    roughnessMap: assets.pbr.bark.roughnessMap,
    aoMap: assets.pbr.bark.aoMap,
    roughness: 0.92,
  });

  // Recursive 3D Fractal Tree Geometry Generator (Trunk -> Primary Limbs -> Secondary Twigs + Leaf Clusters)
  const buildFractalTreeGeometries = () => {
    const branchGeos: THREE.BufferGeometry[] = [];
    const leafGeos: THREE.BufferGeometry[] = [];
    const up = new THREE.Vector3(0, 1, 0);

    const growBranch = (
      start: THREE.Vector3,
      dir: THREE.Vector3,
      len: number,
      rad: number,
      depth: number,
      seed: number
    ) => {
      const seg = new THREE.CylinderGeometry(rad * 0.62, rad, len, depth === 0 ? 7 : 5);
      seg.translate(0, len * 0.5, 0);
      const q = new THREE.Quaternion().setFromUnitVectors(up, dir.clone().normalize());
      const m = new THREE.Matrix4().compose(start, q, new THREE.Vector3(1, 1, 1));
      seg.applyMatrix4(m);
      branchGeos.push(seg);

      const end = start.clone().addScaledVector(dir, len);
      if (depth >= 2) {
        for (let k = 0; k < 2; k++) {
          const card = new THREE.PlaneGeometry(2.35, 2.35);
          const rot = new THREE.Euler(0.45 + k * 0.5, seed * 1.7 + k * 1.4, 0.2);
          const lm = new THREE.Matrix4().compose(
            end.clone().add(new THREE.Vector3((k - 0.5) * 0.45, 0.25, 0)),
            new THREE.Quaternion().setFromEuler(rot),
            new THREE.Vector3(1, 1, 1)
          );
          card.applyMatrix4(lm);
          leafGeos.push(card);
        }
        return;
      }

      const childCount = depth === 0 ? 4 : 3;
      for (let c = 0; c < childCount; c++) {
        const ang = (c / childCount) * Math.PI * 2 + seed * 1.37;
        const spread = depth === 0 ? 0.58 : 0.68;
        const childDir = new THREE.Vector3(
          dir.x + Math.cos(ang) * spread,
          Math.max(0.35, dir.y * 0.85),
          dir.z + Math.sin(ang) * spread
        ).normalize();
        growBranch(end, childDir, len * 0.68, rad * 0.62, depth + 1, seed + c * 2.1);
      }
    };

    growBranch(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 1, 0), 3.1, 0.36, 0, 1.0);
    return {
      barkGeo: mergeGeometries(branchGeos, false),
      canopyGeo: mergeGeometries(leafGeos, false),
    };
  };

  const fractalTree = buildFractalTreeGeometries();

  const blenderTreeMaterials: THREE.MeshStandardMaterial[] = [];
  const spawnInstancedBlenderTrees = (
    proto: THREE.Group | null,
    spots: { x: number; y: number; z: number; scale: number }[],
    tintHex?: number
  ) => {
    if (!proto || spots.length === 0) return false;
    proto.updateMatrixWorld(true);
    const meshes: { geo: THREE.BufferGeometry; mat: THREE.MeshStandardMaterial; localMatrix: THREE.Matrix4 }[] = [];
    proto.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        const m = o as THREE.Mesh;
        const orig = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.MeshStandardMaterial;
        const mat = orig.clone();
        const isLeaf = /foliage|leaf|leaves/i.test(m.name + ' ' + (mat.name || ''));
        if (isLeaf) {
          // Balanced alphaTest + proper mipmaps stop distant shimmering noise & speed up GPU texture cache!
          mat.alphaTest = 0.22;
          mat.transparent = false;
          mat.depthWrite = true;
          mat.side = THREE.DoubleSide;
          if (mat.map) {
            mat.map.generateMipmaps = true;
            mat.map.minFilter = THREE.LinearMipmapLinearFilter;
          }
          if (tintHex) mat.color.setHex(tintHex);
          else mat.color.multiplyScalar(0.92); // natural deep forest greens!
          blenderTreeMaterials.push(mat);
        }
        meshes.push({ geo: m.geometry, mat, localMatrix: m.matrixWorld.clone() });
      }
    });
    if (meshes.length === 0) return false;

    const instMatrix = new THREE.Matrix4();
    for (const part of meshes) {
      const inst = new THREE.InstancedMesh(part.geo, part.mat, spots.length);
      // Bulk 1,230-tree forest skips dynamic shadow map pass for huge FPS gain across laptops!
      inst.castShadow = false;
      inst.receiveShadow = true;
      spots.forEach((t, idx) => {
        dummy.position.set(t.x, t.y - 0.12, t.z);
        dummy.rotation.set(0, (idx * 2.39996) % (Math.PI * 2), 0);
        dummy.scale.setScalar(t.scale);
        dummy.updateMatrix();
        instMatrix.multiplyMatrices(dummy.matrix, part.localMatrix);
        inst.setMatrixAt(idx, instMatrix);
      });
      scene.add(inst);
    }
    return true;
  };

  // MASSIVE LUSH GREENERY SCATTER (~1,550 instanced trees across all 8 biomes — only 5 draw calls!)
  const treeSpots: { x: number; y: number; z: number; scale: number; kind: 'london' | 'pine' | 'magnolia' | 'coastal' | 'fractal' }[] = [];
  for (let i = 0; i < 4200; i++) {
    const rx = (((Math.sin(i * 12.9898) * 43758.5453) % 1) + 1) % 1;
    const rz = (((Math.sin(i * 78.233 + 1.5) * 29431.123) % 1) + 1) % 1;
    const x = (rx - 0.5) * 3350;
    const z = (rz - 0.5) * 3350;

    const rq = queryRoadAt(x, z);
    if (rq.distToRoad < 16.0) continue; // strict road clearance — zero trees on asphalt!
    if (Math.abs(x) < 224 && Math.abs(z) < 224) continue;

    const y = getTerrainHeight(x, z);
    if (y < WATER_LEVEL + 1.2 || y > 72) continue;

    const reg = getRegionAt(x, z);
    // Keep Red Rock Desert mostly arid with sparse canyon shrubs/trees
    if (reg === 'canyon' && i % 6 !== 0) continue;
    const kind =
      reg === 'coast' && y < 14
        ? 'coastal'
        : reg === 'redwood'
        ? i % 4 === 0
          ? 'fractal'
          : 'pine'
        : reg === 'alpine'
        ? 'pine'
        : reg === 'sakura'
        ? i % 3 === 0
          ? 'london'
          : 'magnolia'
        : reg === 'riviera'
        ? i % 2 === 0
          ? 'coastal'
          : 'london'
        : i % 3 === 0
        ? 'fractal'
        : i % 2 === 0
        ? 'pine'
        : 'london';
    const scaleBoost =
      kind === 'pine'
        ? reg === 'redwood'
          ? 3.1
          : 2.35
        : kind === 'magnolia'
        ? 2.5
        : kind === 'coastal'
        ? 2.15
        : kind === 'london'
        ? 2.05
        : 1.85;
    treeSpots.push({ x, y, z, scale: (0.85 + ((i * 19) % 10) * 0.065) * scaleBoost, kind });
  }

  // Downtown Boulevard London Plane & Magnolia Park Avenues flanking central blocks
  const boulevardSpots: { x: number; y: number; z: number; scale: number }[] = [];
  for (let gx = -180; gx <= 180; gx += 45) {
    for (const gz of [-204, 204]) {
      if (queryRoadAt(gx, gz).distToRoad >= 12.5) {
        boulevardSpots.push({ x: gx, y: getDriveHeight(gx, gz), z: gz, scale: 1.55 });
      }
    }
  }
  for (const gx of [-204, 204]) {
    for (let gz = -150; gz <= 150; gz += 50) {
      if (queryRoadAt(gx, gz).distToRoad >= 12.5) {
        boulevardSpots.push({ x: gx, y: getDriveHeight(gx, gz), z: gz, scale: 1.5 });
      }
    }
  }

  const londonSpots = [...boulevardSpots, ...treeSpots.filter((t) => t.kind === 'london')].slice(0, 320);
  const pineSpots = treeSpots.filter((t) => t.kind === 'pine').slice(0, 450);
  const magnoliaSpots = treeSpots.filter((t) => t.kind === 'magnolia').slice(0, 260);
  const coastalSpots = treeSpots.filter((t) => t.kind === 'coastal').slice(0, 200);
  const fractalSpots = treeSpots.filter((t) => t.kind === 'fractal').slice(0, 320);

  const okLondon = spawnInstancedBlenderTrees(assets.trees.londonPlane, londonSpots);
  const okPine = spawnInstancedBlenderTrees(assets.trees.montereyPine, pineSpots);
  const okMag = spawnInstancedBlenderTrees(assets.trees.magnolia, magnoliaSpots, 0xf9a8d4);
  const okCoast = spawnInstancedBlenderTrees(assets.trees.coastal, coastalSpots);

  // Render Recursive 3D Fractal Trees (castShadow off on distant bulk forest for smooth FPS!)
  if (fractalSpots.length > 0 && fractalTree.barkGeo && fractalTree.canopyGeo) {
    const fBarkInst = new THREE.InstancedMesh(fractalTree.barkGeo, barkMat, fractalSpots.length);
    const fLeafInst = new THREE.InstancedMesh(fractalTree.canopyGeo, foliageMat, fractalSpots.length);
    fBarkInst.castShadow = false;
    fLeafInst.castShadow = false;
    fBarkInst.receiveShadow = true;
    fLeafInst.receiveShadow = true;
    fractalSpots.forEach((t, idx) => {
      dummy.position.set(t.x, t.y - 0.1, t.z);
      dummy.rotation.set(0, idx * 1.4, 0);
      dummy.scale.setScalar(t.scale * 1.15);
      dummy.updateMatrix();
      fBarkInst.setMatrixAt(idx, dummy.matrix);
      fLeafInst.setMatrixAt(idx, dummy.matrix);
    });
    scene.add(fBarkInst, fLeafInst);
  }

  // Fallback crossed botanical cards only if a GLB tree failed to load
  if (!okLondon || !okPine || !okMag || !okCoast) {
    const fallbackPalms = !okCoast ? coastalSpots : [];
    const palmTrunkGeo = new THREE.CylinderGeometry(0.2, 0.36, 7.6, 7);
    if (fallbackPalms.length > 0) {
      const palmTrunks = new THREE.InstancedMesh(palmTrunkGeo, barkMat, fallbackPalms.length);
      const frondGeo = new THREE.PlaneGeometry(4.4, 4.4);
      frondGeo.translate(2.0, 0, 0);
      const palmFronds = new THREE.InstancedMesh(frondGeo, palmMat, fallbackPalms.length * 7);
      let pti = 0;
      let pfi = 0;
      for (const t of fallbackPalms) {
        dummy.position.set(t.x, t.y + 3.6 * t.scale, t.z);
        dummy.rotation.set(0, t.z % 6, 0);
        dummy.scale.setScalar(t.scale);
        dummy.updateMatrix();
        palmTrunks.setMatrixAt(pti++, dummy.matrix);
        for (let f = 0; f < 7; f++) {
          dummy.position.set(t.x, t.y + 7.2 * t.scale, t.z);
          dummy.rotation.set(0.55, (f / 7) * Math.PI * 2, -0.45);
          dummy.updateMatrix();
          palmFronds.setMatrixAt(pfi++, dummy.matrix);
        }
      }
      scene.add(palmTrunks, palmFronds);
    }
  }

  // Poly Haven CC0 GLTF Mossy Rock Sets & Ferns instanced densely across Rainforest, Canyon & Alpine slopes!
  if (assets.models.mossRocks) {
    const rockSpots: { x: number; y: number; z: number; rot: number; scale: number }[] = [];
    for (let i = 0; i < 120; i++) {
      const rx = (((Math.sin(i * 41.2) * 19381.4) % 1) + 1) % 1;
      const rz = (((Math.sin(i * 93.7) * 24119.8) % 1) + 1) % 1;
      const x = (rx - 0.5) * 3200;
      const z = (rz - 0.5) * 3200;
      if (Math.abs(x) < 250 && Math.abs(z) < 250) continue;
      if (queryRoadAt(x, z).distToRoad < 15) continue;
      const y = getTerrainHeight(x, z);
      if (y < WATER_LEVEL + 0.5) continue;
      rockSpots.push({ x, y: y - 0.2, z, rot: i * 1.1, scale: 1.5 + (i % 4) * 0.6 });
    }
    spawnInstancedProp(assets.models.mossRocks, rockSpots);
  }

  if (assets.models.fern) {
    const fernSpots: { x: number; y: number; z: number; rot: number; scale: number }[] = [];
    for (let i = 0; i < 240; i++) {
      const rx = (((Math.sin(i * 23.4) * 31415.9) % 1) + 1) % 1;
      const rz = (((Math.sin(i * 61.8) * 17320.5) % 1) + 1) % 1;
      const x = (rx - 0.5) * 3100;
      const z = (rz - 0.5) * 3100;
      if (Math.abs(x) < 230 && Math.abs(z) < 230) continue;
      if (queryRoadAt(x, z).distToRoad < 12.5) continue;
      const fy = getTerrainHeight(x, z);
      if (fy < WATER_LEVEL + 1.0 || fy > 56) continue;
      fernSpots.push({ x, y: fy, z, rot: i * 1.1, scale: 1.9 + (i % 3) * 0.45 });
    }
    spawnInstancedProp(assets.models.fern, fernSpots);
  }

  // 4,000 GPU-Instanced 3D Grass Blade Tufts (single draw call! Lush green meadows, parks & roadsides!)
  const makeGrassTuftGeo = () => {
    const blades: THREE.BufferGeometry[] = [];
    for (let b = 0; b < 3; b++) {
      const bg = new THREE.ConeGeometry(0.18, 0.95, 3, 1);
      bg.translate(0, 0.45, 0);
      bg.rotateY((b / 3) * Math.PI);
      bg.rotateZ((b - 1) * 0.22);
      blades.push(bg);
    }
    const merged = mergeGeometries(blades, false)!;
    const pos = merged.getAttribute('position') as THREE.BufferAttribute;
    const cols = new Float32Array(pos.count * 3);
    const cRoot = new THREE.Color(0x2d5424);
    const cTip = new THREE.Color(0x7ca644);
    const tc = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const hT = Math.max(0, Math.min(1, pos.getY(i) / 0.95));
      tc.copy(cRoot).lerp(cTip, hT);
      cols[i * 3] = tc.r;
      cols[i * 3 + 1] = tc.g;
      cols[i * 3 + 2] = tc.b;
    }
    merged.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    return merged;
  };

  const grassTuftGeo = makeGrassTuftGeo();
  const grassTuftMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.85,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  // Gentle living vertex wind-sway across all 4,000 instanced 3D grass tufts (zero CPU cost!)
  grassTuftMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = shared.uTime;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uTime;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float swayH = clamp(position.y, 0.0, 1.0);
        #ifdef USE_INSTANCING
          vec2 gWp = instanceMatrix[3].xz;
        #else
          vec2 gWp = vec2(0.0);
        #endif
        float gust = sin(uTime * 1.8 + gWp.x * 0.08 + gWp.y * 0.06) * 0.14
                   + sin(uTime * 3.1 + gWp.x * 0.21) * 0.05;
        transformed.x += gust * swayH * swayH;`
      );
  };
  grassTuftMat.customProgramCacheKey = () => 'grass-wind-sway-v1';
  const grassCoords: { x: number; y: number; z: number; s: number; r: number }[] = [];
  for (let i = 0; i < 6500 && grassCoords.length < 4000; i++) {
    const rx = (((Math.sin(i * 91.37 + 0.3) * 43758.5453) % 1) + 1) % 1;
    const rz = (((Math.sin(i * 47.19 + 2.1) * 29431.123) % 1) + 1) % 1;
    const x = (rx - 0.5) * 3200;
    const z = (rz - 0.5) * 3200;
    if (Math.abs(x) < 224 && Math.abs(z) < 224) continue;
    const rq = queryRoadAt(x, z);
    if (rq.distToRoad < 10.5) continue;
    const y = getTerrainHeight(x, z);
    if (y < WATER_LEVEL + 1.1 || y > 62) continue;
    const reg = getRegionAt(x, z);
    if (reg === 'canyon' && i % 5 !== 0) continue; // sparse desert grass
    grassCoords.push({ x, y: y - 0.06, z, s: 0.85 + ((i * 13) % 10) * 0.14, r: i * 1.9 });
  }
  if (grassCoords.length > 0) {
    const grassInst = new THREE.InstancedMesh(grassTuftGeo, grassTuftMat, grassCoords.length);
    grassInst.receiveShadow = true;
    grassCoords.forEach((g, idx) => {
      dummy.position.set(g.x, g.y, g.z);
      dummy.rotation.set(0, g.r, 0);
      dummy.scale.set(g.s * 1.15, g.s, g.s * 1.15);
      dummy.updateMatrix();
      grassInst.setMatrixAt(idx, dummy.matrix);
    });
    scene.add(grassInst);
  }

  const updateSeasonColors = (
    season: 'spring' | 'summer' | 'autumn' | 'winter',
    nightFactor: number
  ) => {
    if (season === 'spring') {
      foliageMat.color.setHex(0xffffff);
      sakuraMat.color.setHex(0xf9a8d4);
      pineMat.color.setHex(0xffffff);
      palmMat.color.setHex(0xffffff);
    } else if (season === 'summer') {
      foliageMat.color.setHex(0xdcfce7);
      sakuraMat.color.setHex(0x86efac);
      pineMat.color.setHex(0xecfdf5);
      palmMat.color.setHex(0xffffff);
    } else if (season === 'autumn') {
      foliageMat.color.setHex(0xf59e0b);
      sakuraMat.color.setHex(0xfb7185);
      pineMat.color.setHex(0xd9f99d);
      palmMat.color.setHex(0xfde68a);
    } else {
      foliageMat.color.setHex(0xcbd5e1);
      sakuraMat.color.setHex(0xe2e8f0);
      pineMat.color.setHex(0xdbeafe);
      palmMat.color.setHex(0xcbd5e1);
    }

    const lampGlow = 0.2 + nightFactor * 2.1;
    bulbMat.emissiveIntensity = lampGlow;
    studMat.emissiveIntensity = 0.08 + nightFactor * 1.85;
    lanternMat.emissiveIntensity = 0.55 + nightFactor * 2.0;
    for (const bm of buildingMats) {
      bm.emissiveIntensity = 0.14 + nightFactor * 0.95;
    }
  };

  // Freeze world matrices for all static environment objects (WebGL2 optimization: skips redundant CPU traversal!)
  const dynamicRoots = new Set<THREE.Object3D>([
    lighthousePivot,
    pierWheelPivot,
    ...windmillRotors,
    ...fountainJets,
    ...boats.map((b) => b.mesh),
  ]);
  for (const child of scene.children) {
    if (child instanceof THREE.Light || child instanceof THREE.Camera) continue;
    if (dynamicRoots.has(child)) continue;
    child.traverse((o) => {
      if (dynamicRoots.has(o)) return;
      o.updateMatrix();
      o.matrixAutoUpdate = false;
    });
  }
  // Ensure animated sub-children inside pierGroup stay dynamic
  pierGroup.matrixAutoUpdate = true;
  pierWheelPivot.matrixAutoUpdate = true;
  lighthousePivot.matrixAutoUpdate = true;

  return {
    terrainMesh,
    terrainGeo,
    waterMesh,
    colliders,
    foliageMat,
    sakuraMat,
    pineMat,
    palmMat,
    streetLightMats,
    lanternMats,
    buildingMats,
    neonSignMats,
    lighthousePivot,
    pierWheelPivot,
    windmillRotors,
    fountainJets,
    boats,
    getSignalState,
    updateTrafficSignals,
    updateSeasonColors,
  };
}
