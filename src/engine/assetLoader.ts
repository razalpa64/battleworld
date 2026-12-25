import * as THREE from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { MeshoptDecoder } from 'meshoptimizer';

export interface PBRTextureBundle {
  map: THREE.Texture;
  normalMap?: THREE.Texture;
  roughnessMap?: THREE.Texture;
  aoMap?: THREE.Texture;
  displacementMap?: THREE.Texture | null;
}

export interface AnimatedGLTF {
  scene: THREE.Group;
  animations: THREE.AnimationClip[];
}

export interface LoadedAssets {
  pbr: {
    roadMarked: PBRTextureBundle;
    asphaltFresh: PBRTextureBundle;
    pavement: PBRTextureBundle;
    concrete: PBRTextureBundle;
    precastWall: PBRTextureBundle;
    redBrick: PBRTextureBundle;
    cobblestone: PBRTextureBundle;
    bark: PBRTextureBundle;
    grass: PBRTextureBundle;
  };
  facades: {
    curtainwall: THREE.Texture;
    storefront: THREE.Texture;
  };
  decals: {
    asphaltDamage: THREE.Texture | null;
    asphaltDamageDisp: THREE.Texture | null;
    manhole01: THREE.Texture | null;
    manhole02: THREE.Texture | null;
  };
  foliage: {
    oakAlpha: THREE.Texture;
    palmAlpha: THREE.Texture;
    pineAlpha: THREE.Texture;
  };
  hdris: Record<'noon' | 'sunset' | 'night' | 'overcast', THREE.DataTexture | null>;
  vehicles: {
    ferrari: THREE.Group | null;
    bmwM4: THREE.Group | null;
    nissanR35: THREE.Group | null;
    fordFocus: THREE.Group | null;
    fadeswatSuv: THREE.Group | null;
    chevyVan: THREE.Group | null;
    pickupTruck: THREE.Group | null;
    luxurySuv: THREE.Group | null;
    deliveryVan: THREE.Group | null;
  };
  characters: {
    soldier: AnimatedGLTF | null;
    xbot: AnimatedGLTF | null;
    horse: AnimatedGLTF | null;
    stork: AnimatedGLTF | null;
    samuraiFighter: AnimatedGLTF | null;
    animeHero: AnimatedGLTF | null;
    tacticalFighter: AnimatedGLTF | null;
    automatonSparring: AnimatedGLTF | null;
    citizenBusinessman: THREE.Group | null;
    citizenHoodie: THREE.Group | null;
    citizenBeach: THREE.Group | null;
    citizenAdventurer: THREE.Group | null;
    guardianKnight: THREE.Group | null;
    phantomSpirit: THREE.Group | null;
    automatonSentinel: THREE.Group | null;
  };
  trees: {
    londonPlane: THREE.Group | null;
    montereyPine: THREE.Group | null;
    magnolia: THREE.Group | null;
    coastal: THREE.Group | null;
  };
  weapons: {
    pistol: THREE.Group | null;
    assaultRifle: THREE.Group | null;
    shotgun: THREE.Group | null;
    smg: THREE.Group | null;
    sniper: THREE.Group | null;
  };
  models: {
    barrier01: THREE.Group | null;
    barrier02: THREE.Group | null;
    hydrant: THREE.Group | null;
    trashCan: THREE.Group | null;
    barrel: THREE.Group | null;
    wetFloorSign: THREE.Group | null;
    coveredCar: THREE.Group | null;
    fern: THREE.Group | null;
    boulder: THREE.Group | null;
    succulent: THREE.Group | null;
    mossRocks: THREE.Group | null;
    streetLamp01: THREE.Group | null;
    streetLamp02: THREE.Group | null;
    bench: THREE.Group | null;
    utilityBox: THREE.Group | null;
    manhole: THREE.Group | null;
    fireEscape: THREE.Group | null;
  };
}

const texLoader = new THREE.TextureLoader();
const dracoLoader = new DRACOLoader();
dracoLoader.setDecoderPath('/draco/');
dracoLoader.setWorkerLimit(1);

const gltfLoader = new GLTFLoader();
gltfLoader.setDRACOLoader(dracoLoader);
gltfLoader.setMeshoptDecoder(MeshoptDecoder);

const hdrLoader = new HDRLoader();

let isSwiftShaderEnv: boolean | null = null;
let activeTextureMaxDim = 512;
let activeTextureAniso = 2;

/** Configures hardware-adaptive texture resolution cap & anisotropy BEFORE loading assets into GPU VRAM! */
export function setAssetTextureBudget(maxDim: number, aniso: number): void {
  activeTextureMaxDim = Math.max(128, Math.min(1024, Math.round(maxDim)));
  activeTextureAniso = Math.max(1, Math.min(8, Math.round(aniso)));
}

export function getAssetTextureBudget(): { maxDim: number; anisotropy: number } {
  const sw = detectSwiftShader();
  return {
    maxDim: sw ? Math.min(256, activeTextureMaxDim) : activeTextureMaxDim,
    anisotropy: sw ? 1 : activeTextureAniso,
  };
}

export function detectSwiftShader(): boolean {
  if (isSwiftShaderEnv !== null) return isSwiftShaderEnv;
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl');
    const dbg = gl?.getExtension('WEBGL_debug_renderer_info');
    const name = dbg && gl ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '') : '';
    isSwiftShaderEnv = /swiftshader/i.test(name);
  } catch {
    isSwiftShaderEnv = false;
  }
  return isSwiftShaderEnv;
}

const downscaledTexSet = new WeakSet<THREE.Texture>();
function capTextureResolution(tex: THREE.Texture | null | undefined, maxDim: number, aniso: number): void {
  if (!tex) return;
  const already = downscaledTexSet.has(tex);
  const img = tex.image as { width?: number; height?: number } | undefined;
  const w = img?.width ?? 0;
  const h = img?.height ?? 0;
  if (!already && (w > maxDim || h > maxDim) && typeof document !== 'undefined') {
    downscaledTexSet.add(tex);
    const scale = maxDim / Math.max(w, h);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(4, Math.round(w * scale));
    canvas.height = Math.max(4, Math.round(h * scale));
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.drawImage(img as CanvasImageSource, 0, 0, canvas.width, canvas.height);
      (tex as { image: unknown }).image = canvas;
      tex.needsUpdate = true;
    }
  }
  tex.anisotropy = aniso;
}

function downscaleSceneTextures(root: THREE.Object3D, maxDim?: number): void {
  const budget = getAssetTextureBudget();
  const lim = maxDim ? Math.min(maxDim, budget.maxDim) : budget.maxDim;
  const keys = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'alphaMap'] as const;
  root.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (!m.isMesh || !m.material) return;
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    for (const mat of mats) {
      const rec = mat as unknown as Record<string, THREE.Texture | undefined>;
      for (const k of keys) {
        if (rec[k]) capTextureResolution(rec[k], lim, budget.anisotropy);
      }
    }
  });
}

function loadTex(url: string, isColor: boolean, repeatX = 1, repeatY = 1): Promise<THREE.Texture> {
  return new Promise((resolve) => {
    let settled = false;
    const makeFallback = () => {
      const canvas = document.createElement('canvas');
      canvas.width = 4;
      canvas.height = 4;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        const dt = new THREE.DataTexture(new Uint8Array([100, 116, 139, 255]), 1, 1);
        dt.needsUpdate = true;
        if (isColor) dt.colorSpace = THREE.SRGBColorSpace;
        return dt;
      }
      ctx.fillStyle = isColor ? '#64748b' : '#8080ff';
      ctx.fillRect(0, 0, 4, 4);
      const fallback = new THREE.CanvasTexture(canvas);
      fallback.wrapS = THREE.RepeatWrapping;
      fallback.wrapT = THREE.RepeatWrapping;
      if (isColor) fallback.colorSpace = THREE.SRGBColorSpace;
      return fallback;
    };
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      console.warn('[AssetLoader] Timeout texture:', url);
      resolve(makeFallback());
    }, 12000);
    texLoader.load(
      url,
      (tex) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        const budget = getAssetTextureBudget();
        capTextureResolution(tex, budget.maxDim, budget.anisotropy);
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(repeatX, repeatY);
        if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
        tex.needsUpdate = true;
        resolve(tex);
      },
      undefined,
      () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(makeFallback());
      }
    );
  });
}

async function loadPBR(
  diffUrl: string,
  normUrl?: string,
  roughUrl?: string,
  aoUrl?: string,
  dispUrl?: string,
  rx = 1,
  ry = 1
): Promise<PBRTextureBundle> {
  const [map, normalMap, roughnessMap, aoMap, displacementMap] = await Promise.all([
    loadTex(diffUrl, true, rx, ry),
    normUrl ? loadTex(normUrl, false, rx, ry) : Promise.resolve(undefined),
    roughUrl ? loadTex(roughUrl, false, rx, ry) : Promise.resolve(undefined),
    aoUrl ? loadTex(aoUrl, false, rx, ry) : Promise.resolve(undefined),
    dispUrl ? loadTex(dispUrl, false, rx, ry) : Promise.resolve(undefined),
  ]);
  return { map, normalMap, roughnessMap, aoMap, displacementMap };
}

function sanitizeGLTFMaterials(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (!m.isMesh) return;
    m.castShadow = true;
    m.receiveShadow = true;
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    for (const mat of mats) {
      if (!mat) continue;
      const phys = mat as THREE.MeshPhysicalMaterial;
      if (typeof phys.transmission === 'number' && phys.transmission > 0) {
        phys.transmission = 0;
        phys.transparent = true;
        phys.opacity = Math.min(0.55, phys.opacity > 0 && phys.opacity < 1 ? phys.opacity : 0.45);
        phys.roughness = Math.min(0.12, phys.roughness ?? 0.08);
        phys.metalness = Math.max(0.12, phys.metalness ?? 0.12);
        phys.needsUpdate = true;
      }
    }
  });
}

function loadGLTF(url: string): Promise<THREE.Group | null> {
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      console.warn('[AssetLoader] Timeout GLTF:', url);
      resolve(null);
    }, 18000);
    gltfLoader.load(
      url,
      (gltf) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        sanitizeGLTFMaterials(gltf.scene);
        downscaleSceneTextures(gltf.scene, 256);
        resolve(gltf.scene);
      },
      undefined,
      (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        console.warn('[AssetLoader] Failed GLTF:', url, err);
        resolve(null);
      }
    );
  });
}

function loadAnimatedGLTF(url: string): Promise<AnimatedGLTF | null> {
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      console.warn('[AssetLoader] Timeout Animated GLTF:', url);
      resolve(null);
    }, 18000);
    gltfLoader.load(
      url,
      (gltf) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        gltf.scene.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) {
            const m = obj as THREE.Mesh;
            m.castShadow = true;
            m.receiveShadow = true;
          }
        });
        downscaleSceneTextures(gltf.scene, 256);
        resolve({ scene: gltf.scene, animations: gltf.animations ?? [] });
      },
      undefined,
      (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        console.warn('[AssetLoader] Failed Animated GLTF:', url, err);
        resolve(null);
      }
    );
  });
}

async function runPool<T>(tasks: (() => Promise<T>)[], concurrency = 3): Promise<T[]> {
  const results = new Array<T>(tasks.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(concurrency, tasks.length) }, async () => {
    while (next < tasks.length) {
      const idx = next++;
      results[idx] = await tasks[idx]();
    }
  });
  await Promise.all(workers);
  return results;
}

function loadHDRI(url: string): Promise<THREE.DataTexture | null> {
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve(null);
    }, 10000);
    hdrLoader.load(
      url,
      (hdr) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        hdr.mapping = THREE.EquirectangularReflectionMapping;
        resolve(hdr);
      },
      undefined,
      () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(null);
      }
    );
  });
}

const HDRI_URLS: Record<'noon' | 'sunset' | 'night' | 'overcast', string> = {
  noon: '/assets/hdris/derelict_highway_noon_1k.hdr',
  sunset: '/assets/hdris/highway_bridge_sunset_1k.hdr',
  night: '/assets/hdris/dikhololo_night_1k.hdr',
  overcast: '/assets/hdris/farmland_overcast_1k.hdr',
};

const VEHICLE_URLS: Record<keyof LoadedAssets['vehicles'], string> = {
  ferrari: '/assets/vehicles/ferrari.glb',
  bmwM4: '/assets/vehicles/bmw_m4.glb',
  nissanR35: '/assets/vehicles/nissan_r35.glb',
  fordFocus: '/assets/vehicles/ford_focus_sedan.glb',
  fadeswatSuv: '/assets/vehicles/fadeswat_suv.glb',
  chevyVan: '/assets/vehicles/chevrolet_express_van.glb',
  pickupTruck: '/assets/vehicles/american_pickup_truck.glb',
  luxurySuv: '/assets/vehicles/luxury_suv.glb',
  deliveryVan: '/assets/vehicles/delivery_van.glb',
};

export async function ensureHDRI(
  assets: LoadedAssets,
  key: 'noon' | 'sunset' | 'night' | 'overcast'
): Promise<THREE.DataTexture | null> {
  if (assets.hdris[key]) return assets.hdris[key];
  const tex = await loadHDRI(HDRI_URLS[key]);
  assets.hdris[key] = tex;
  return tex;
}

export async function ensureVehicleGLB(
  assets: LoadedAssets,
  key: keyof LoadedAssets['vehicles']
): Promise<THREE.Group | null> {
  if (assets.vehicles[key]) return assets.vehicles[key];
  const grp = await loadGLTF(VEHICLE_URLS[key]);
  assets.vehicles[key] = grp;
  return grp;
}

export async function preloadAllAssets(
  onProgress?: (pct: number, label: string) => void
): Promise<LoadedAssets> {
  let done = 0;
  const totalSteps = 44;
  const step = (label: string) => {
    done++;
    onProgress?.(Math.min(100, Math.round((done / totalSteps) * 100)), label);
  };

  onProgress?.(4, 'Streaming photoscanned PBR textures, vehicles, NPCs & world assets...');

  // Launch ALL critical assets simultaneously in parallel instead of 5 slow serial waterfalls!
  const texturesPromise = Promise.all([
    loadPBR(
      '/assets/textures/Road012A/Road012A_1K-JPG_Color.jpg',
      '/assets/textures/Road012A/Road012A_1K-JPG_NormalGL.jpg',
      '/assets/textures/Road012A/Road012A_1K-JPG_Roughness.jpg',
      '/assets/textures/Road012A/Road012A_1K-JPG_AmbientOcclusion.jpg',
      '/assets/textures/Road012A/Road012A_1K-JPG_Displacement.jpg',
      1,
      1
    ).then((r) => {
      step('Road PBR + POM displacement ready');
      return r;
    }),
    loadPBR(
      '/assets/textures/Asphalt033/Asphalt033_1K-JPG_Color.jpg',
      '/assets/textures/Asphalt033/Asphalt033_1K-JPG_NormalGL.jpg',
      '/assets/textures/Asphalt033/Asphalt033_1K-JPG_Roughness.jpg',
      '/assets/textures/Asphalt033/Asphalt033_1K-JPG_AmbientOcclusion.jpg',
      '/assets/textures/Asphalt033/Asphalt033_1K-JPG_Displacement.jpg',
      4,
      4
    ).then((r) => {
      step('Highway asphalt PBR + POM ready');
      return r;
    }),
    loadPBR(
      '/assets/textures/pavement_02/pavement_02_diff_1k.jpg',
      '/assets/textures/pavement_02/pavement_02_nor_gl_1k.jpg',
      '/assets/textures/pavement_02/pavement_02_rough_1k.jpg',
      undefined,
      '/assets/textures/pavement_02/pavement_02_disp_1k.jpg',
      12,
      12
    ).then((r) => {
      step('Sidewalk PBR + POM ready');
      return r;
    }),
    loadPBR(
      '/assets/textures/Concrete049/Concrete049_1K-JPG_Color.jpg',
      '/assets/textures/Concrete049/Concrete049_1K-JPG_NormalGL.jpg',
      '/assets/textures/Concrete049/Concrete049_1K-JPG_Roughness.jpg',
      '/assets/textures/Concrete049/Concrete049_1K-JPG_AmbientOcclusion.jpg',
      '/assets/textures/Concrete049/Concrete049_1K-JPG_Displacement.jpg',
      4,
      4
    ).then((r) => {
      step('Concrete PBR + POM ready');
      return r;
    }),
    loadPBR(
      '/assets/textures/precast_concrete_wall/precast_concrete_wall_diff_1k.jpg',
      '/assets/textures/precast_concrete_wall/precast_concrete_wall_nor_gl_1k.jpg',
      '/assets/textures/precast_concrete_wall/precast_concrete_wall_rough_1k.jpg',
      undefined,
      '/assets/textures/precast_concrete_wall/precast_concrete_wall_disp_1k.jpg',
      3,
      3
    ).then((r) => {
      step('Precast concrete + POM ready');
      return r;
    }),
    loadPBR(
      '/assets/textures/red_brick/red_brick_diff_1k.jpg',
      '/assets/textures/red_brick/red_brick_nor_gl_1k.jpg',
      '/assets/textures/red_brick/red_brick_rough_1k.jpg',
      undefined,
      '/assets/textures/red_brick/red_brick_disp_1k.jpg',
      4,
      3
    ).then((r) => {
      step('Masonry brick PBR + POM ready');
      return r;
    }),
    loadPBR(
      '/assets/textures/cobblestone_floor_02/cobblestone_floor_02_diff_1k.jpg',
      '/assets/textures/cobblestone_floor_02/cobblestone_floor_02_nor_gl_1k.jpg',
      '/assets/textures/cobblestone_floor_02/cobblestone_floor_02_rough_1k.jpg',
      '/assets/textures/cobblestone_floor_02/cobblestone_floor_02_ao_1k.jpg',
      '/assets/textures/cobblestone_floor_02/cobblestone_floor_02_disp_1k.jpg',
      14,
      14
    ).then((r) => {
      step('Cobblestone PBR + POM ready');
      return r;
    }),
    loadPBR(
      '/assets/textures/bark_brown_02/bark_brown_02_diff_1k.jpg',
      '/assets/textures/bark_brown_02/bark_brown_02_nor_gl_1k.jpg',
      '/assets/textures/bark_brown_02/bark_brown_02_rough_1k.jpg',
      '/assets/textures/bark_brown_02/bark_brown_02_ao_1k.jpg',
      '/assets/textures/bark_brown_02/bark_brown_02_disp_1k.jpg',
      2,
      4
    ).then((r) => {
      step('Bark PBR + POM ready');
      return r;
    }),
    loadPBR(
      '/assets/textures/sparse_grass/sparse_grass_diff_1k.jpg',
      '/assets/textures/sparse_grass/sparse_grass_nor_gl_1k.jpg',
      '/assets/textures/sparse_grass/sparse_grass_rough_1k.jpg',
      undefined,
      '/assets/textures/sparse_grass/sparse_grass_disp_1k.jpg',
      240,
      240
    ).then((r) => {
      step('Terrain grass PBR ready');
      return r;
    }),
    loadTex('/assets/textures/modern_curtainwall_facade.jpg', true, 1, 1).then((r) => {
      step('Skyscraper facade ready');
      return r;
    }),
    loadTex('/assets/textures/commercial_storefront_facade.jpg', true, 1, 1).then((r) => {
      step('Storefront facade ready');
      return r;
    }),
    loadTex('/assets/decals/asphalt_damage_01.png', true, 1, 1).then((r) => {
      step('Photoscanned asphalt decals ready');
      return r;
    }),
    loadTex('/assets/decals/asphalt_damage_01_disp.jpg', false, 1, 1),
    loadTex('/assets/decals/manhole_cover_01.png', true, 1, 1),
    loadTex('/assets/decals/manhole_cover_02.png', true, 1, 1),
    loadTex('/assets/vegetation/oak_foliage_cluster_alpha.png', true, 1, 1).then((t) => {
      t.wrapS = THREE.ClampToEdgeWrapping;
      t.wrapT = THREE.ClampToEdgeWrapping;
      step('Foliage cards ready');
      return t;
    }),
    loadTex('/assets/vegetation/palm_frond_sprite_alpha.png', true, 1, 1).then((t) => {
      t.wrapS = THREE.ClampToEdgeWrapping;
      t.wrapT = THREE.ClampToEdgeWrapping;
      return t;
    }),
    loadTex('/assets/vegetation/pine_bough_sprite_alpha.png', true, 1, 1).then((t) => {
      t.wrapS = THREE.ClampToEdgeWrapping;
      t.wrapT = THREE.ClampToEdgeWrapping;
      return t;
    }),
  ]);

  // Vehicles loaded in parallel (fadeswatSuv, nissanR35, chevyVan, pickupTruck load lazily on demand!)
  const vehiclesPromise = Promise.all([
    loadGLTF(VEHICLE_URLS.ferrari).then((m) => {
      step('Ferrari 458 ready');
      return m;
    }),
    loadGLTF(VEHICLE_URLS.bmwM4).then((m) => {
      step('BMW M4 ready');
      return m;
    }),
    loadGLTF(VEHICLE_URLS.fordFocus).then((m) => {
      step('Ford Focus & Police ready');
      return m;
    }),
  ]);

  // Characters & wildlife loaded in parallel (real CC0 animated character packs + modular citizens!)
  const charactersPromise = Promise.all([
    loadAnimatedGLTF('/assets/characters/samurai_fighter.glb').then((m) => {
      step('Samurai Fighter rig ready');
      return m;
    }),
    loadAnimatedGLTF('/assets/characters/anime_hero.glb').then((m) => {
      step('Anime Hero rig ready');
      return m;
    }),
    loadAnimatedGLTF('/assets/characters/tactical_fighter.glb').then((m) => {
      step('Tactical Fighter rig ready');
      return m;
    }),
    loadAnimatedGLTF('/assets/characters/automaton_sparring.glb').then((m) => {
      step('Sparring Automaton rig ready');
      return m;
    }),
    loadGLTF('/assets/characters/citizen_businessman.glb'),
    loadGLTF('/assets/characters/citizen_hoodie.glb'),
    loadGLTF('/assets/characters/citizen_beach.glb'),
    loadGLTF('/assets/characters/citizen_adventurer.glb'),
    loadGLTF('/assets/characters/guardian_knight.glb'),
    loadGLTF('/assets/characters/phantom_spirit.glb'),
    loadGLTF('/assets/characters/automaton_sentinel.glb'),
    loadAnimatedGLTF('/assets/characters/Soldier.glb'),
    loadAnimatedGLTF('/assets/characters/Xbot.glb'),
    loadAnimatedGLTF('/assets/characters/Horse.glb'),
    loadAnimatedGLTF('/assets/characters/Stork.glb'),
  ]);

  // Trees & city props loaded in parallel (higher concurrency = 6!)
  const propsPromise = runPool(
    [
      () =>
        loadGLTF('/assets/vegetation/tree_london_plane.glb').then((m) => {
          step('London Plane tree ready');
          return m;
        }),
      () =>
        loadGLTF('/assets/vegetation/tree_monterey_pine.glb').then((m) => {
          step('Pine tree ready');
          return m;
        }),
      () =>
        loadGLTF('/assets/vegetation/tree_magnolia.glb').then((m) => {
          step('Magnolia tree ready');
          return m;
        }),
      () =>
        loadGLTF('/assets/vegetation/tree_coastal.glb').then((m) => {
          step('Coastal tree ready');
          return m;
        }),
      () => loadGLTF('/assets/weapons/pistol.glb'),
      () => loadGLTF('/assets/weapons/assault_rifle.glb'),
      () => loadGLTF('/assets/weapons/shotgun.glb'),
      () => loadGLTF('/assets/weapons/smg.glb'),
      () => loadGLTF('/assets/weapons/sniper.glb'),
      () =>
        loadGLTF('/assets/props/concrete_road_barrier/concrete_road_barrier_1k.gltf').then((m) => {
          step('Barriers ready');
          return m;
        }),
      () => loadGLTF('/assets/props/fire_hydrant/fire_hydrant_1k.gltf'),
      () => loadGLTF('/assets/props/metal_trash_can/metal_trash_can_1k.gltf'),
      () => loadGLTF('/assets/vegetation/fern_02/fern_02_1k.gltf'),
      () => loadGLTF('/assets/vegetation/rock_moss_set_01/rock_moss_set_01_1k.gltf'),
      () =>
        loadGLTF('/assets/photoscanned/boulder_01/boulder_01_1k.gltf').then((m) => {
          step('Photoscanned Boulder ready');
          return m;
        }),
      () => loadGLTF('/assets/photoscanned/cheiridopsis_succulent/cheiridopsis_succulent_1k.gltf'),
      () =>
        loadGLTF('/assets/props/street_lamp_01/street_lamp_01_1k.gltf').then((m) => {
          step('Street lamps ready');
          return m;
        }),
    ],
    6
  );

  // Await ALL parallel streams together!
  const [
    [
      roadMarked,
      asphaltFresh,
      pavement,
      concrete,
      precastWall,
      redBrick,
      cobblestone,
      bark,
      grass,
      curtainwall,
      storefront,
      asphaltDamage,
      asphaltDamageDisp,
      manhole01,
      manhole02,
      oakAlpha,
      palmAlpha,
      pineAlpha,
    ],
    [ferrari, bmwM4, fordFocus],
    [
      samuraiFighter,
      animeHero,
      tacticalFighter,
      automatonSparring,
      citizenBusinessman,
      citizenHoodie,
      citizenBeach,
      citizenAdventurer,
      guardianKnight,
      phantomSpirit,
      automatonSentinel,
      soldier,
      xbot,
      horse,
      stork,
    ],
    [
      londonPlane,
      montereyPine,
      magnolia,
      coastal,
      wepPistol,
      wepRifle,
      wepShotgun,
      wepSmg,
      wepSniper,
      barrier01,
      hydrant,
      trashCan,
      fern,
      mossRocks,
      boulder,
      succulent,
      streetLamp01,
    ],
  ] = await Promise.all([texturesPromise, vehiclesPromise, charactersPromise, propsPromise]);

  // HDRIs load lazily in the background (procedural sky PMREM handles frame 1 instantly!)
  const noon: THREE.DataTexture | null = null;
  const sunset: THREE.DataTexture | null = null;
  const night: THREE.DataTexture | null = null;
  const overcast: THREE.DataTexture | null = null;
  const nissanR35: THREE.Group | null = null;
  const fadeswatSuv: THREE.Group | null = null;
  const chevyVan: THREE.Group | null = null;
  const pickupTruck: THREE.Group | null = null;
  const luxurySuv: THREE.Group | null = null;
  const deliveryVan: THREE.Group | null = null;
  const barrier02: THREE.Group | null = null;
  const barrel: THREE.Group | null = null;
  const wetFloorSign: THREE.Group | null = null;
  const coveredCar: THREE.Group | null = null;
  const streetLamp02: THREE.Group | null = null;
  const bench: THREE.Group | null = null;
  const utilityBox: THREE.Group | null = null;
  const manhole: THREE.Group | null = null;
  const fireEscape: THREE.Group | null = null;

  step('Building world & physics...');
  onProgress?.(100, 'Initializing BATTLEWORLD Physics & AAA Shaders...');

  return {
    pbr: {
      roadMarked,
      asphaltFresh,
      pavement,
      concrete,
      precastWall,
      redBrick,
      cobblestone,
      bark,
      grass,
    },
    facades: { curtainwall, storefront },
    decals: { asphaltDamage, asphaltDamageDisp, manhole01, manhole02 },
    foliage: { oakAlpha, palmAlpha, pineAlpha },
    hdris: { noon, sunset, night, overcast },
    vehicles: {
      ferrari,
      bmwM4,
      nissanR35,
      fordFocus,
      fadeswatSuv,
      chevyVan,
      pickupTruck,
      luxurySuv,
      deliveryVan,
    },
    characters: {
      soldier,
      xbot,
      horse,
      stork,
      samuraiFighter,
      animeHero,
      tacticalFighter,
      automatonSparring,
      citizenBusinessman,
      citizenHoodie,
      citizenBeach,
      citizenAdventurer,
      guardianKnight,
      phantomSpirit,
      automatonSentinel,
    },
    trees: {
      londonPlane,
      montereyPine,
      magnolia,
      coastal,
    },
    weapons: {
      pistol: wepPistol,
      assaultRifle: wepRifle,
      shotgun: wepShotgun,
      smg: wepSmg,
      sniper: wepSniper,
    },
    models: {
      barrier01,
      barrier02,
      hydrant,
      trashCan,
      barrel,
      wetFloorSign,
      coveredCar,
      fern,
      boulder,
      succulent,
      mossRocks,
      streetLamp01,
      streetLamp02,
      bench,
      utilityBox,
      manhole,
      fireEscape,
    },
  };
}

export async function loadCustomGLBFile(file: File): Promise<THREE.Group> {
  const url = URL.createObjectURL(file);
  try {
    const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => {
      gltfLoader.load(url, resolve, undefined, reject);
    });
    const root = gltf.scene;
    sanitizeGLTFMaterials(root);
    downscaleSceneTextures(root, 256);
    return root;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function loadCoreAssetsWithProgress(
  onStage?: (fraction: number, label: string) => void
): Promise<LoadedAssets> {
  return preloadAllAssets((pct, label) => {
    onStage?.(Math.max(0, Math.min(1, pct / 100)), label);
  });
}

/**
 * Stage-1 Essential Boot Loader:
 * Loads ONLY the core textures, starter vehicles, core citizen/hero rigs, core trees & starter props
 * needed to enter Solara Bay immediately with low memory & fast startup.
 * Stage-2 secondary rigs/props are hydrated in idle slices via hydrateSecondaryAssetsInIdle().
 */
export async function loadStagedCoreAssetsForBoot(
  onStage?: (fraction: number, label: string) => void
): Promise<LoadedAssets> {
  let done = 0;
  const totalSteps = 22;
  const step = (label: string) => {
    done++;
    onStage?.(Math.min(0.96, done / totalSteps), label);
  };

  onStage?.(0.06, 'Stage 1/2: Loading essential Solara Bay textures & starter rigs...');

  // Stage 1A: Essential PBR & facade textures (secondary decals/grass stream in background)
  const texturesPromise = Promise.all([
    loadPBR(
      '/assets/textures/Road012A/Road012A_1K-JPG_Color.jpg',
      '/assets/textures/Road012A/Road012A_1K-JPG_NormalGL.jpg',
      '/assets/textures/Road012A/Road012A_1K-JPG_Roughness.jpg',
      '/assets/textures/Road012A/Road012A_1K-JPG_AmbientOcclusion.jpg',
      '/assets/textures/Road012A/Road012A_1K-JPG_Displacement.jpg',
      1,
      1
    ).then((r) => { step('Road PBR ready'); return r; }),
    loadPBR(
      '/assets/textures/Asphalt033/Asphalt033_1K-JPG_Color.jpg',
      '/assets/textures/Asphalt033/Asphalt033_1K-JPG_NormalGL.jpg',
      '/assets/textures/Asphalt033/Asphalt033_1K-JPG_Roughness.jpg',
      '/assets/textures/Asphalt033/Asphalt033_1K-JPG_AmbientOcclusion.jpg',
      '/assets/textures/Asphalt033/Asphalt033_1K-JPG_Displacement.jpg',
      4,
      4
    ).then((r) => { step('Asphalt PBR ready'); return r; }),
    loadPBR(
      '/assets/textures/pavement_02/pavement_02_diff_1k.jpg',
      '/assets/textures/pavement_02/pavement_02_nor_gl_1k.jpg',
      '/assets/textures/pavement_02/pavement_02_rough_1k.jpg',
      undefined,
      undefined,
      12,
      12
    ).then((r) => { step('Pavement PBR ready'); return r; }),
    loadPBR(
      '/assets/textures/concrete_wall_008/concrete_wall_008_diff_1k.jpg',
      '/assets/textures/concrete_wall_008/concrete_wall_008_nor_gl_1k.jpg',
      '/assets/textures/concrete_wall_008/concrete_wall_008_rough_1k.jpg',
      undefined,
      undefined,
      4,
      4
    ),
    loadPBR(
      '/assets/textures/PrecastConcrete038/PrecastConcrete038_1K-JPG_Color.jpg',
      '/assets/textures/PrecastConcrete038/PrecastConcrete038_1K-JPG_NormalGL.jpg',
      '/assets/textures/PrecastConcrete038/PrecastConcrete038_1K-JPG_Roughness.jpg',
      undefined,
      undefined,
      2,
      2
    ),
    loadPBR(
      '/assets/textures/red_brick_03/red_brick_03_diff_1k.jpg',
      '/assets/textures/red_brick_03/red_brick_03_nor_gl_1k.jpg',
      '/assets/textures/red_brick_03/red_brick_03_rough_1k.jpg',
      undefined,
      undefined,
      3,
      3
    ),
    loadPBR(
      '/assets/textures/cobblestone_05/cobblestone_05_diff_1k.jpg',
      '/assets/textures/cobblestone_05/cobblestone_05_nor_gl_1k.jpg',
      '/assets/textures/cobblestone_05/cobblestone_05_rough_1k.jpg',
      undefined,
      undefined,
      4,
      4
    ),
    loadPBR(
      '/assets/textures/bark_brown_02/bark_brown_02_diff_1k.jpg',
      '/assets/textures/bark_brown_02/bark_brown_02_nor_gl_1k.jpg',
      '/assets/textures/bark_brown_02/bark_brown_02_rough_1k.jpg',
      undefined,
      undefined,
      2,
      4
    ),
    loadPBR(
      '/assets/textures/sparse_grass/sparse_grass_diff_1k.jpg',
      '/assets/textures/sparse_grass/sparse_grass_nor_gl_1k.jpg',
      '/assets/textures/sparse_grass/sparse_grass_rough_1k.jpg',
      undefined,
      undefined,
      240,
      240
    ),
    loadTex('/assets/textures/modern_curtainwall_facade.jpg', true, 1, 1).then((r) => { step('Facades ready'); return r; }),
    loadTex('/assets/textures/commercial_storefront_facade.jpg', true, 1, 1),
    loadTex('/assets/decals/asphalt_damage_01.png', true, 1, 1),
    loadTex('/assets/decals/asphalt_damage_01_disp.jpg', false, 1, 1),
    loadTex('/assets/decals/manhole_cover_01.png', true, 1, 1),
    loadTex('/assets/decals/manhole_cover_02.png', true, 1, 1),
    loadTex('/assets/vegetation/oak_foliage_cluster_alpha.png', true, 1, 1),
    loadTex('/assets/vegetation/palm_frond_sprite_alpha.png', true, 1, 1),
    loadTex('/assets/vegetation/pine_bough_sprite_alpha.png', true, 1, 1),
  ]);

  // Stage 1B: Starter vehicles + essential hero/citizen rigs + core street props
  const vehiclesPromise = Promise.all([
    loadGLTF(VEHICLE_URLS.ferrari).then((m) => { step('Starter sports car ready'); return m; }),
    loadGLTF(VEHICLE_URLS.bmwM4).then((m) => { step('Starter coupe ready'); return m; }),
    loadGLTF(VEHICLE_URLS.fordFocus).then((m) => { step('City traffic rig ready'); return m; }),
  ]);

  const charactersPromise = Promise.all([
    loadAnimatedGLTF('/assets/characters/Soldier.glb').then((m) => { step('Player rig ready'); return m; }),
    loadGLTF('/assets/characters/citizen_businessman.glb'),
    loadGLTF('/assets/characters/citizen_hoodie.glb'),
    loadGLTF('/assets/characters/guardian_knight.glb').then((m) => { step('Enemy guardian rig ready'); return m; }),
    loadGLTF('/assets/characters/citizen_beach.glb'),
  ]);

  const propsPromise = runPool(
    [
      () => loadGLTF('/assets/vegetation/tree_london_plane.glb').then((m) => { step('Urban trees ready'); return m; }),
      () => loadGLTF('/assets/vegetation/tree_monterey_pine.glb'),
      () => loadGLTF('/assets/vegetation/tree_magnolia.glb'),
      () => loadGLTF('/assets/vegetation/tree_coastal.glb'),
      () => loadGLTF('/assets/weapons/pistol.glb').then((m) => { step('Core weapon ready'); return m; }),
      () => loadGLTF('/assets/weapons/assault_rifle.glb'),
      () => loadGLTF('/assets/props/street_lamp_01/street_lamp_01_1k.gltf').then((m) => { step('Street props ready'); return m; }),
      () => loadGLTF('/assets/props/fire_hydrant/fire_hydrant_1k.gltf'),
      () => loadGLTF('/assets/props/metal_trash_can/metal_trash_can_1k.gltf'),
      () => loadGLTF('/assets/props/concrete_road_barrier/concrete_road_barrier_1k.gltf'),
    ],
    4
  );

  const [
    [
      roadMarked,
      asphaltFresh,
      pavement,
      concrete,
      precastWall,
      redBrick,
      cobblestone,
      bark,
      grass,
      curtainwall,
      storefront,
      asphaltDamage,
      asphaltDamageDisp,
      manhole01,
      manhole02,
      oakAlpha,
      palmAlpha,
      pineAlpha,
    ],
    [ferrari, bmwM4, fordFocus],
    [soldier, citizenBusinessman, citizenHoodie, guardianKnight, citizenBeach],
    [londonPlane, montereyPine, magnolia, coastal, wepPistol, wepRifle, streetLamp01, hydrant, trashCan, barrier01],
  ] = await Promise.all([texturesPromise, vehiclesPromise, charactersPromise, propsPromise]);

  onStage?.(1.0, 'Ready — remaining decorative assets streaming in background');

  return {
    pbr: {
      roadMarked,
      asphaltFresh,
      pavement,
      concrete,
      precastWall,
      redBrick,
      cobblestone,
      bark,
      grass,
    },
    facades: { curtainwall, storefront },
    decals: { asphaltDamage, asphaltDamageDisp, manhole01, manhole02 },
    foliage: { oakAlpha, palmAlpha, pineAlpha },
    hdris: { noon: null, sunset: null, night: null, overcast: null },
    vehicles: {
      ferrari,
      bmwM4,
      nissanR35: null,
      fordFocus,
      fadeswatSuv: null,
      chevyVan: null,
      pickupTruck: null,
      luxurySuv: null,
      deliveryVan: null,
    },
    characters: {
      soldier,
      xbot: null,
      horse: null,
      stork: null,
      samuraiFighter: null,
      animeHero: null,
      tacticalFighter: null,
      automatonSparring: null,
      citizenBusinessman,
      citizenHoodie,
      citizenBeach,
      citizenAdventurer: null,
      guardianKnight,
      phantomSpirit: null,
      automatonSentinel: null,
    },
    trees: { londonPlane, montereyPine, magnolia, coastal },
    weapons: {
      pistol: wepPistol,
      assaultRifle: wepRifle,
      shotgun: null,
      smg: null,
      sniper: null,
    },
    models: {
      barrier01,
      barrier02: null,
      hydrant,
      trashCan,
      barrel: null,
      wetFloorSign: null,
      coveredCar: null,
      fern: null,
      boulder: null,
      succulent: null,
      mossRocks: null,
      streetLamp01,
      streetLamp02: null,
      bench: null,
      utilityBox: null,
      manhole: null,
      fireEscape: null,
    },
  };
}

/**
 * Stage-2 Background Asset Hydration:
 * Streams optional secondary GLB characters, weapons & photoscanned props in small idle slices
 * AFTER the player is already interactive, eliminating monolithic startup stalls & RAM spikes!
 */
export async function hydrateSecondaryAssetsInIdle(
  assets: LoadedAssets,
  onItemHydrated?: (label: string) => void
): Promise<void> {
  const idleYield = () => new Promise<void>((r) => setTimeout(r, 28));
  const queue: Array<{ label: string; run: () => Promise<void> }> = [
    {
      label: 'Samurai Fighter rig',
      run: async () => {
        if (!assets.characters.samuraiFighter) {
          assets.characters.samuraiFighter = await loadAnimatedGLTF('/assets/characters/samurai_fighter.glb');
        }
      },
    },
    {
      label: 'Anime Hero rig',
      run: async () => {
        if (!assets.characters.animeHero) {
          assets.characters.animeHero = await loadAnimatedGLTF('/assets/characters/anime_hero.glb');
        }
      },
    },
    {
      label: 'Tactical Fighter rig',
      run: async () => {
        if (!assets.characters.tacticalFighter) {
          assets.characters.tacticalFighter = await loadAnimatedGLTF('/assets/characters/tactical_fighter.glb');
        }
      },
    },
    {
      label: 'Sparring Automaton rig',
      run: async () => {
        if (!assets.characters.automatonSparring) {
          assets.characters.automatonSparring = await loadAnimatedGLTF('/assets/characters/automaton_sparring.glb');
        }
      },
    },
    {
      label: 'Spirit Boss rig',
      run: async () => {
        if (!assets.characters.phantomSpirit) {
          assets.characters.phantomSpirit = await loadGLTF('/assets/characters/phantom_spirit.glb');
        }
      },
    },
    {
      label: 'Sentinel Automaton rig',
      run: async () => {
        if (!assets.characters.automatonSentinel) {
          assets.characters.automatonSentinel = await loadGLTF('/assets/characters/automaton_sentinel.glb');
        }
      },
    },
    {
      label: 'Photoscanned nature props',
      run: async () => {
        if (!assets.models.succulent) {
          assets.models.succulent = await loadGLTF('/assets/photoscanned/cheiridopsis_succulent/cheiridopsis_succulent_1k.gltf');
        }
        if (!assets.models.fern) {
          assets.models.fern = await loadGLTF('/assets/vegetation/fern_02/fern_02_1k.gltf');
        }
      },
    },
    {
      label: 'Heavy weapon pack',
      run: async () => {
        if (!assets.weapons.shotgun) assets.weapons.shotgun = await loadGLTF('/assets/weapons/shotgun.glb');
        if (!assets.weapons.smg) assets.weapons.smg = await loadGLTF('/assets/weapons/smg.glb');
        if (!assets.weapons.sniper) assets.weapons.sniper = await loadGLTF('/assets/weapons/sniper.glb');
      },
    },
  ];

  for (let i = 0; i < queue.length; i++) {
    await idleYield();
    try {
      await queue[i].run();
      onItemHydrated?.(queue[i].label);
    } catch {
      // Optional background asset failure is non-fatal
    }
  }
}
