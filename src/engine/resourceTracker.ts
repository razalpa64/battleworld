import * as THREE from 'three';

export interface SceneResourceCensus {
  geometries: number;
  materials: number;
  textures: number;
  instancedMeshes: number;
  skinnedMeshes: number;
  lights: number;
  objects: number;
  estimatedTextureVRAMBytes: number;
  estimatedGeometryVRAMBytes: number;
  estimatedTotalMeshVRAMBytes: number;
}

export interface MemoryEstimateSnapshot {
  textureCount: number;
  geometryCount: number;
  materialCount: number;
  renderTargetCount: number;
  estimatedTextureMB: number;
  estimatedGeometryMB: number;
  estimatedRenderTargetMB: number;
  estimatedTotalGpuMB: number;
  jsHeapMB: number | null;
  isEstimated: true;
}

const _disposedGeometries = new WeakSet<THREE.BufferGeometry>();
const _disposedMaterials = new WeakSet<THREE.Material>();
const _disposedTextures = new WeakSet<THREE.Texture>();
const _disposedRenderTargets = new WeakSet<THREE.RenderTarget>();

export function estimateTextureVRAMBytes(tex: THREE.Texture): number {
  const img = tex.image as { width?: number; height?: number; data?: { length?: number }; depth?: number } | null | undefined;
  const w = Math.max(1, img?.width || 256);
  const h = Math.max(1, img?.height || 256);
  const hasMips = tex.generateMipmaps !== false ? 1.3333 : 1.0;
  // Assume RGBA8 (4 bytes/px) unless Float/HalfFloat type is set
  let bpp = 4;
  if (tex.type === THREE.FloatType) bpp = 16;
  else if (tex.type === THREE.HalfFloatType) bpp = 8;
  else if (tex.type === THREE.UnsignedByteType && tex.format === THREE.RedFormat) bpp = 1;
  return Math.round(w * h * bpp * hasMips);
}

export function estimateRenderTargetVRAMBytes(rt: THREE.RenderTarget): number {
  const w = Math.max(1, rt.width);
  const h = Math.max(1, rt.height);
  const depth = Math.max(1, rt.depth || 1);
  let bpp = 4;
  const tex = (rt as THREE.WebGLRenderTarget).texture;
  if (tex) {
    if (tex.type === THREE.FloatType) bpp = 16;
    else if (tex.type === THREE.HalfFloatType) bpp = 8;
    else bpp = 4;
  }
  const samples = Math.max(1, (rt as THREE.WebGLRenderTarget).samples || 1);
  const hasDepth = (rt as THREE.WebGLRenderTarget).depthBuffer ? 4 : 0;
  const totalFaces = (rt as THREE.WebGLCubeRenderTarget).isWebGLCubeRenderTarget ? 6 : 1;
  return Math.round(w * h * depth * totalFaces * (bpp * samples + hasDepth));
}

export function estimateGeometryVRAMBytes(geo: THREE.BufferGeometry): number {
  let bytes = 0;
  for (const attr of Object.values(geo.attributes)) {
    const arr = (attr as THREE.BufferAttribute)?.array;
    if (arr && typeof arr.byteLength === 'number') {
      bytes += arr.byteLength;
    }
  }
  if (geo.index?.array && typeof geo.index.array.byteLength === 'number') {
    bytes += geo.index.array.byteLength;
  }
  return bytes;
}

export function disposeTextureSafe(tex: THREE.Texture | null | undefined, force = false): void {
  if (!tex) return;
  if (!force && tex.userData?.sharedAsset) return;
  if (_disposedTextures.has(tex)) return;
  _disposedTextures.add(tex);
  try {
    tex.dispose();
  } catch {
    // ignore
  }
}

export function disposeMaterialSafe(
  mat: THREE.Material | THREE.Material[] | null | undefined,
  disposeTextures = false
): void {
  if (!mat) return;
  if (Array.isArray(mat)) {
    for (const m of mat) disposeMaterialSafe(m, disposeTextures);
    return;
  }
  if (mat.userData?.sharedAsset && !disposeTextures) return;
  if (_disposedMaterials.has(mat)) return;
  _disposedMaterials.add(mat);

  if (disposeTextures) {
    const rec = mat as unknown as Record<string, unknown>;
    for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'alphaMap', 'aoMap', 'bumpMap', 'displacementMap', 'envMap']) {
      const t = rec[key];
      if (t && typeof (t as THREE.Texture).dispose === 'function') {
        disposeTextureSafe(t as THREE.Texture);
      }
    }
  }
  try {
    mat.dispose();
  } catch {
    // ignore
  }
}

export function disposeRenderTargetSafe(rt: THREE.RenderTarget | null | undefined): void {
  if (!rt) return;
  if (_disposedRenderTargets.has(rt)) return;
  _disposedRenderTargets.add(rt);
  try {
    rt.dispose();
  } catch {
    // ignore
  }
}

/**
 * Safely disposes geometries and materials under `root`, skipping any resource marked `userData.sharedAsset = true`.
 * Prevents double-disposal and eliminates GPU memory leaks across vehicle/character/monster/VFX swaps.
 */
export function disposeObject3D(
  root: THREE.Object3D | null | undefined,
  opts?: { disposeGeometries?: boolean; disposeMaterials?: boolean; disposeTextures?: boolean }
): void {
  if (!root) return;
  const disposeGeometries = opts?.disposeGeometries ?? true;
  const disposeMaterials = opts?.disposeMaterials ?? true;
  const disposeTextures = opts?.disposeTextures ?? false;

  const seenGeos = new Set<THREE.BufferGeometry>();
  const seenMats = new Set<THREE.Material>();
  const seenTexs = new Set<THREE.Texture>();

  root.traverse((obj) => {
    const anyObj = obj as THREE.Mesh & { isMesh?: boolean; isLight?: boolean };
    if (anyObj.isMesh) {
      const geo = anyObj.geometry as THREE.BufferGeometry | undefined;
      if (disposeGeometries && geo && !geo.userData?.sharedAsset && !seenGeos.has(geo)) {
        seenGeos.add(geo);
        if (!_disposedGeometries.has(geo)) {
          _disposedGeometries.add(geo);
          try {
            geo.dispose();
          } catch {
            // ignore
          }
        }
      }
      if (disposeMaterials && anyObj.material) {
        const mats = Array.isArray(anyObj.material) ? anyObj.material : [anyObj.material];
        for (const m of mats) {
          if (!m || m.userData?.sharedAsset || seenMats.has(m)) continue;
          seenMats.add(m);
          if (disposeTextures) {
            const rec = m as unknown as Record<string, unknown>;
            for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'alphaMap', 'aoMap', 'bumpMap']) {
              const t = rec[key] as THREE.Texture | undefined;
              if (t && !t.userData?.sharedAsset && !seenTexs.has(t)) {
                seenTexs.add(t);
                disposeTextureSafe(t);
              }
            }
          }
          disposeMaterialSafe(m, false);
        }
      }
    }
    if (anyObj.isLight) {
      const shadow = (obj as THREE.Light & { shadow?: { map?: THREE.RenderTarget | null } }).shadow;
      if (shadow?.map) {
        disposeRenderTargetSafe(shadow.map);
      }
    }
  });
}

/**
 * Traverses a live scene graph and measures exact unique geometries, materials, textures, lights,
 * and estimated GPU VRAM bytes. Used by the developer telemetry dashboard and regression tests.
 */
export function inspectSceneResources(scene: THREE.Object3D): SceneResourceCensus {
  const geos = new Set<THREE.BufferGeometry>();
  const mats = new Set<THREE.Material>();
  const texs = new Set<THREE.Texture>();
  let instancedMeshes = 0;
  let skinnedMeshes = 0;
  let lights = 0;
  let objects = 0;

  scene.traverse((obj) => {
    objects++;
    const anyObj = obj as THREE.Object3D & {
      isMesh?: boolean;
      isInstancedMesh?: boolean;
      isSkinnedMesh?: boolean;
      isLight?: boolean;
      geometry?: THREE.BufferGeometry;
      material?: THREE.Material | THREE.Material[];
    };
    if (anyObj.isLight) lights++;
    if (anyObj.isInstancedMesh) instancedMeshes++;
    if (anyObj.isSkinnedMesh) skinnedMeshes++;
    if (anyObj.isMesh) {
      if (anyObj.geometry) geos.add(anyObj.geometry);
      if (anyObj.material) {
        const list = Array.isArray(anyObj.material) ? anyObj.material : [anyObj.material];
        for (const m of list) {
          if (!m) continue;
          mats.add(m);
          const rec = m as unknown as Record<string, unknown>;
          for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'alphaMap', 'aoMap', 'bumpMap', 'envMap']) {
            const t = rec[key];
            if (t && (t as THREE.Texture).isTexture) texs.add(t as THREE.Texture);
          }
        }
      }
    }
  });

  let estimatedTextureVRAMBytes = 0;
  for (const t of texs) estimatedTextureVRAMBytes += estimateTextureVRAMBytes(t);

  let estimatedGeometryVRAMBytes = 0;
  for (const g of geos) estimatedGeometryVRAMBytes += estimateGeometryVRAMBytes(g);

  return {
    geometries: geos.size,
    materials: mats.size,
    textures: texs.size,
    instancedMeshes,
    skinnedMeshes,
    lights,
    objects,
    estimatedTextureVRAMBytes,
    estimatedGeometryVRAMBytes,
    estimatedTotalMeshVRAMBytes: estimatedTextureVRAMBytes + estimatedGeometryVRAMBytes,
  };
}

export function readJsHeapMB(): number | null {
  if (typeof performance === 'undefined') return null;
  const mem = (performance as unknown as { memory?: { usedJSHeapSize?: number } }).memory;
  if (!mem || typeof mem.usedJSHeapSize !== 'number') return null;
  return mem.usedJSHeapSize / (1024 * 1024);
}
