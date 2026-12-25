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
  displacementMap?: THREE.Texture;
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
  };
  characters: {
    soldier: AnimatedGLTF | null;
    xbot: AnimatedGLTF | null;
    horse: AnimatedGLTF | null;
    stork: AnimatedGLTF | null;
  };
  trees: {
    londonPlane: THREE.Group | null;
    montereyPine: THREE.Group | null;
    magnolia: THREE.Group | null;
    coastal: THREE.Group | null;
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
function downscaleTexIfSwiftShader(tex: THREE.Texture | null | undefined, maxDim = 256): void {
  if (!tex || !detectSwiftShader() || downscaledTexSet.has(tex)) return;
  downscaledTexSet.add(tex);
  const img = tex.image as { width?: number; height?: number } | undefined;
  const w = img?.width ?? 0;
  const h = img?.height ?? 0;
  if (w > maxDim || h > maxDim) {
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
  tex.anisotropy = 1;
}

function downscaleSceneTextures(root: THREE.Object3D, maxDim = 256): void {
  if (!detectSwiftShader()) return;
  const keys = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'alphaMap'] as const;
  root.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (!m.isMesh || !m.material) return;
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    for (const mat of mats) {
      const rec = mat as unknown as Record<string, THREE.Texture | undefined>;
      for (const k of keys) {
        if (rec[k]) downscaleTexIfSwiftShader(rec[k], maxDim);
      }
    }
  });
}

function loadTex(url: string, isColor: boolean, repeatX = 1, repeatY = 1): Promise<THREE.Texture> {
  return new Promise((resolve) => {
    texLoader.load(
      url,
      (tex) => {
        const lowMem = detectSwiftShader();
        if (lowMem) downscaleTexIfSwiftShader(tex, 256);
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(repeatX, repeatY);
        tex.anisotropy = lowMem ? 1 : 4;
        if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
        tex.needsUpdate = true;
        resolve(tex);
      },
      undefined,
      () => {
        const canvas = document.createElement('canvas');
        canvas.width = 4;
        canvas.height = 4;
        const ctx = canvas.getContext('2d')!;
        ctx.fillStyle = isColor ? '#64748b' : '#8080ff';
        ctx.fillRect(0, 0, 4, 4);
        const fallback = new THREE.CanvasTexture(canvas);
        fallback.wrapS = THREE.RepeatWrapping;
        fallback.wrapT = THREE.RepeatWrapping;
        if (isColor) fallback.colorSpace = THREE.SRGBColorSpace;
        resolve(fallback);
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
    const timer = setTimeout(() => {
      console.warn('[AssetLoader] Timeout GLTF:', url);
      resolve(null);
    }, 30000);
    gltfLoader.load(
      url,
      (gltf) => {
        clearTimeout(timer);
        sanitizeGLTFMaterials(gltf.scene);
        downscaleSceneTextures(gltf.scene, 256);
        resolve(gltf.scene);
      },
      undefined,
      (err) => {
        clearTimeout(timer);
        console.warn('[AssetLoader] Failed GLTF:', url, err);
        resolve(null);
      }
    );
  });
}

function loadAnimatedGLTF(url: string): Promise<AnimatedGLTF | null> {
  return new Promise((resolve) => {
    gltfLoader.load(
      url,
      (gltf) => {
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
    hdrLoader.load(
      url,
      (hdr) => {
        hdr.mapping = THREE.EquirectangularReflectionMapping;
        resolve(hdr);
      },
      undefined,
      () => resolve(null)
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
  const totalSteps = 26;
  const step = (label: string) => {
    done++;
    onProgress?.(Math.min(100, Math.round((done / totalSteps) * 100)), label);
  };

  onProgress?.(3, 'Loading PBR & Displacement Textures...');

  const [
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
    oakAlpha,
    palmAlpha,
    pineAlpha,
  ] = await Promise.all([
    loadPBR(
      '/assets/textures/Road012A/Road012A_1K-JPG_Color.jpg',
      '/assets/textures/Road012A/Road012A_1K-JPG_NormalGL.jpg',
      '/assets/textures/Road012A/Road012A_1K-JPG_Roughness.jpg',
      '/assets/textures/Road012A/Road012A_1K-JPG_AmbientOcclusion.jpg',
      undefined,
      1,
      1
    ).then((r) => {
      step('Road PBR ready');
      return r;
    }),
    loadPBR(
      '/assets/textures/Asphalt033/Asphalt033_1K-JPG_Color.jpg',
      '/assets/textures/Asphalt033/Asphalt033_1K-JPG_NormalGL.jpg',
      '/assets/textures/Asphalt033/Asphalt033_1K-JPG_Roughness.jpg',
      undefined,
      undefined,
      4,
      4
    ).then((r) => {
      step('Highway asphalt PBR ready');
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
    ),
    loadPBR(
      '/assets/textures/Concrete049/Concrete049_1K-JPG_Color.jpg',
      '/assets/textures/Concrete049/Concrete049_1K-JPG_NormalGL.jpg',
      '/assets/textures/Concrete049/Concrete049_1K-JPG_Roughness.jpg',
      undefined,
      undefined,
      4,
      4
    ).then((r) => {
      step('Concrete PBR ready');
      return r;
    }),
    loadPBR(
      '/assets/textures/precast_concrete_wall/precast_concrete_wall_diff_1k.jpg',
      '/assets/textures/precast_concrete_wall/precast_concrete_wall_nor_gl_1k.jpg',
      '/assets/textures/precast_concrete_wall/precast_concrete_wall_rough_1k.jpg',
      undefined,
      undefined,
      3,
      3
    ),
    loadPBR(
      '/assets/textures/red_brick/red_brick_diff_1k.jpg',
      '/assets/textures/red_brick/red_brick_nor_gl_1k.jpg',
      '/assets/textures/red_brick/red_brick_rough_1k.jpg',
      undefined,
      undefined,
      4,
      3
    ).then((r) => {
      step('Masonry brick PBR ready');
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
      step('Cobblestone displacement PBR ready');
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
    ),
    loadPBR(
      '/assets/textures/sparse_grass/sparse_grass_diff_1k.jpg',
      '/assets/textures/sparse_grass/sparse_grass_nor_gl_1k.jpg',
      '/assets/textures/sparse_grass/sparse_grass_rough_1k.jpg',
      undefined,
      '/assets/textures/sparse_grass/sparse_grass_disp_1k.jpg',
      160,
      160
    ),
    loadTex('/assets/textures/modern_curtainwall_facade.jpg', true, 1, 1).then((r) => {
      step('Architectural facades ready');
      return r;
    }),
    loadTex('/assets/textures/commercial_storefront_facade.jpg', true, 1, 1),
    loadTex('/assets/vegetation/oak_foliage_cluster_alpha.png', true, 1, 1).then((t) => {
      t.wrapS = THREE.ClampToEdgeWrapping;
      t.wrapT = THREE.ClampToEdgeWrapping;
      step('Alpha-masked foliage textures ready');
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

  onProgress?.(35, 'Loading Poly Haven Sky HDRI...');
  const noon = detectSwiftShader()
    ? (step('Noon HDRI ready on demand'), null)
    : await loadHDRI(HDRI_URLS.noon).then((h) => {
        step('Noon HDRI ready');
        return h;
      });
  const sunset: THREE.DataTexture | null = null;
  const night: THREE.DataTexture | null = null;
  const overcast: THREE.DataTexture | null = null;

  onProgress?.(55, 'Decoding Realistic Blender Vehicle GLBs...');
  const [ferrari, bmwM4, fordFocus, fadeswatSuv] = await runPool(
    [
      () =>
        loadGLTF(VEHICLE_URLS.ferrari).then((m) => {
          step('Ferrari 458 GLB decoded');
          return m;
        }),
      () =>
        loadGLTF(VEHICLE_URLS.bmwM4).then((m) => {
          step('BMW M4 GLB decoded');
          return m;
        }),
      () =>
        loadGLTF(VEHICLE_URLS.fordFocus).then((m) => {
          step('Ford Focus Sedan GLB decoded');
          return m;
        }),
      () =>
        loadGLTF(VEHICLE_URLS.fadeswatSuv).then((m) => {
          step('Tactical SUV GLB decoded');
          step('Pickup & Garage GLBs ready on demand');
          return m;
        }),
    ],
    2
  );
  const nissanR35: THREE.Group | null = null;
  const chevyVan: THREE.Group | null = null;
  const pickupTruck: THREE.Group | null = null;

  onProgress?.(78, 'Loading Rigged Walking NPCs & Wildlife...');
  const [soldier, xbot, horse, stork] = await Promise.all([
    loadAnimatedGLTF('/assets/characters/Soldier.glb').then((m) => {
      step('Rigged Soldier NPC ready');
      return m;
    }),
    loadAnimatedGLTF('/assets/characters/Xbot.glb').then((m) => {
      step('Rigged Xbot NPC ready');
      return m;
    }),
    loadAnimatedGLTF('/assets/characters/Horse.glb'),
    loadAnimatedGLTF('/assets/characters/Stork.glb'),
  ]);

  onProgress?.(88, 'Loading Botanical Blender Trees & City Props...');
  const [
    londonPlane,
    montereyPine,
    magnolia,
    coastal,
    barrier01,
    barrier02,
    hydrant,
    trashCan,
    barrel,
    wetFloorSign,
    coveredCar,
    fern,
    boulder,
    mossRocks,
    streetLamp01,
    streetLamp02,
    bench,
    utilityBox,
    manhole,
    fireEscape,
  ] = await runPool(
    [
      () =>
        loadGLTF('/assets/vegetation/tree_london_plane.glb').then((m) => {
          step('London Plane tree GLB ready');
          return m;
        }),
      () => loadGLTF('/assets/vegetation/tree_monterey_pine.glb'),
      () =>
        loadGLTF('/assets/vegetation/tree_magnolia.glb').then((m) => {
          step('Magnolia tree GLB ready');
          return m;
        }),
      () => loadGLTF('/assets/vegetation/tree_coastal.glb'),
      () => loadGLTF('/assets/props/concrete_road_barrier/concrete_road_barrier_1k.gltf'),
      () => Promise.resolve(null),
      () => loadGLTF('/assets/props/fire_hydrant/fire_hydrant_1k.gltf'),
      () => loadGLTF('/assets/props/metal_trash_can/metal_trash_can_1k.gltf'),
      () => Promise.resolve(null),
      () => Promise.resolve(null),
      () => Promise.resolve(null),
      () => loadGLTF('/assets/vegetation/fern_02/fern_02_1k.gltf'),
      () => Promise.resolve(null),
      () => loadGLTF('/assets/vegetation/rock_moss_set_01/rock_moss_set_01_1k.gltf'),
      () =>
        loadGLTF('/assets/props/street_lamp_01/street_lamp_01_1k.gltf').then((m) => {
          step('Street lamps ready');
          return m;
        }),
      () => Promise.resolve(null),
      () => Promise.resolve(null),
      () => Promise.resolve(null),
      () => Promise.resolve(null),
      () => Promise.resolve(null),
    ],
    2
  );

  onProgress?.(100, 'Initializing Rapier 3D Physics & Post-Processing...');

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
    },
    characters: {
      soldier,
      xbot,
      horse,
      stork,
    },
    trees: {
      londonPlane,
      montereyPine,
      magnolia,
      coastal,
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
