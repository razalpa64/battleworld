import * as THREE from 'three';

export interface StreamableChunk {
  key: string;
  cx: number;
  cz: number;
  centerX: number;
  centerZ: number;
  radius: number;
  group: THREE.Object3D;
  /** True if currently mounted/active inside view distance */
  active: boolean;
  /** True if currently visible in frustum + distance */
  visible: boolean;
  /** True if queued for deferred activation (bounded per-frame budget) */
  pendingActivate: boolean;
  /** Priority score (lower = closer/more urgent) */
  priority: number;
}

export interface StreamingStats {
  totalChunks: number;
  loadedChunks: number;
  visibleChunks: number;
  pendingChunks: number;
  viewDistance: number;
}

export interface WorldStreamerOptions {
  cellSize: number;
  viewDistance: number;
  unloadHysteresis: number;
  preloadLeadSec: number;
  maxActivationsPerTick: number;
}

/**
 * Spatial chunk streamer for Solara Bay.
 * Separates visual streaming (distance + frustum + movement-direction preloading + unload hysteresis +
 * bounded per-frame activation budget) from reliable static collision/NavMesh data so driving and
 * combat collision NEVER break when distant visual chunks sleep.
 */
export class WorldChunkStreamer {
  private readonly cellSize: number;
  private chunks = new Map<string, StreamableChunk>();
  private frustum = new THREE.Frustum();
  private projScreenMatrix = new THREE.Matrix4();
  private sphere = new THREE.Sphere();

  private viewDistance: number;
  private unloadHysteresis: number;
  private preloadLeadSec: number;
  private maxActivationsPerTick: number;

  private lastPlayerX = Number.NaN;
  private lastPlayerZ = Number.NaN;
  private lastHeading = Number.NaN;

  constructor(opts?: Partial<WorldStreamerOptions>) {
    this.cellSize = opts?.cellSize ?? 160;
    this.viewDistance = opts?.viewDistance ?? 380;
    this.unloadHysteresis = opts?.unloadHysteresis ?? 50;
    this.preloadLeadSec = opts?.preloadLeadSec ?? 1.6;
    this.maxActivationsPerTick = opts?.maxActivationsPerTick ?? 3;
  }

  public getCellSize(): number {
    return this.cellSize;
  }

  public getChunkKey(x: number, z: number): { key: string; cx: number; cz: number } {
    const cx = Math.floor(x / this.cellSize);
    const cz = Math.floor(z / this.cellSize);
    return { key: `${cx},${cz}`, cx, cz };
  }

  public registerObject(obj: THREE.Object3D, worldX: number, worldZ: number, radius = 95): StreamableChunk {
    const { key, cx, cz } = this.getChunkKey(worldX, worldZ);
    let chunk = this.chunks.get(key);
    if (!chunk) {
      const centerX = (cx + 0.5) * this.cellSize;
      const centerZ = (cz + 0.5) * this.cellSize;
      const holder = new THREE.Group();
      holder.name = `WorldChunk_${cx}_${cz}`;
      holder.userData.chunkKey = key;
      holder.userData.isStreamableChunk = true;
      chunk = {
        key,
        cx,
        cz,
        centerX,
        centerZ,
        radius: this.cellSize * 0.72,
        group: holder,
        active: true,
        visible: true,
        pendingActivate: false,
        priority: 0,
      };
      this.chunks.set(key, chunk);
    }
    chunk.radius = Math.max(chunk.radius, radius);
    chunk.group.add(obj);
    return chunk;
  }

  public getOrCreateChunk(cx: number, cz: number): StreamableChunk {
    const key = `${cx},${cz}`;
    let chunk = this.chunks.get(key);
    if (!chunk) {
      const holder = new THREE.Group();
      holder.name = `WorldChunk_${cx}_${cz}`;
      holder.userData.chunkKey = key;
      holder.userData.isStreamableChunk = true;
      chunk = {
        key,
        cx,
        cz,
        centerX: (cx + 0.5) * this.cellSize,
        centerZ: (cz + 0.5) * this.cellSize,
        radius: this.cellSize * 0.72,
        group: holder,
        active: true,
        visible: true,
        pendingActivate: false,
        priority: 0,
      };
      this.chunks.set(key, chunk);
    }
    return chunk;
  }

  public getChunks(): IterableIterator<StreamableChunk> {
    return this.chunks.values();
  }

  public setViewDistance(dist: number): void {
    this.viewDistance = Math.max(160, Math.min(750, dist));
  }

  public setMaxActivationsPerTick(n: number): void {
    this.maxActivationsPerTick = Math.max(1, Math.min(12, Math.floor(n)));
  }

  public getViewDistance(): number {
    return this.viewDistance;
  }

  /**
   * Updates chunk visibility with:
   * - movement-direction preloading
   * - load/unload hysteresis (enterDist vs exitDist)
   * - camera frustum culling for visual draw visibility
   * - bounded per-frame activation budget to prevent hitches
   */
  public update(
    camera: THREE.Camera | null,
    playerPos: THREE.Vector3,
    moveDirX: number,
    moveDirZ: number,
    viewDistanceScale = 1.0,
    immediate = false
  ): StreamingStats {
    const effectiveDist = Math.max(160, this.viewDistance * Math.max(0.5, Math.min(1.5, viewDistanceScale)));
    const enterDistSq = (effectiveDist + this.unloadHysteresis) * (effectiveDist + this.unloadHysteresis);
    const exitDistSq = (effectiveDist + this.unloadHysteresis * 2.1) * (effectiveDist + this.unloadHysteresis * 2.1);
    const visDistSq = (effectiveDist + 35) * (effectiveDist + 35);

    // Preload lookahead point ahead of player movement direction
    const leadDist = this.preloadLeadSec * Math.min(45, Math.hypot(moveDirX, moveDirZ));
    const invSpeed = leadDist > 0.1 ? 1 / Math.hypot(moveDirX, moveDirZ) : 0;
    const aheadX = playerPos.x + (leadDist > 0.1 ? moveDirX * invSpeed * leadDist : 0);
    const aheadZ = playerPos.z + (leadDist > 0.1 ? moveDirZ * invSpeed * leadDist : 0);
    const preloadRadiusSq = (effectiveDist * 0.78) * (effectiveDist * 0.78);

    let hasFrustum = false;
    if (camera) {
      camera.updateMatrixWorld();
      this.projScreenMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      this.frustum.setFromProjectionMatrix(this.projScreenMatrix);
      hasFrustum = true;
    }

    const toActivate: StreamableChunk[] = [];
    let loadedChunks = 0;
    let visibleChunks = 0;
    let pendingChunks = 0;

    for (const chunk of this.chunks.values()) {
      const dx = chunk.centerX - playerPos.x;
      const dz = chunk.centerZ - playerPos.z;
      const distSq = dx * dx + dz * dz;

      // Movement-direction preloading check
      const adx = chunk.centerX - aheadX;
      const adz = chunk.centerZ - aheadZ;
      const inPreloadCone = leadDist > 1 && adx * adx + adz * adz <= preloadRadiusSq;

      // Hysteresis: stay loaded up to exitDist, enter at enterDist or preload cone
      const shouldBeActive = chunk.active
        ? distSq <= exitDistSq || inPreloadCone
        : distSq <= enterDistSq || inPreloadCone;

      if (shouldBeActive) {
        if (!chunk.active) {
          chunk.priority = distSq - (inPreloadCone ? 12000 : 0);
          if (immediate) {
            chunk.active = true;
            chunk.pendingActivate = false;
          } else {
            chunk.pendingActivate = true;
            toActivate.push(chunk);
          }
        } else {
          chunk.pendingActivate = false;
        }
      } else {
        chunk.active = false;
        chunk.visible = false;
        chunk.pendingActivate = false;
        chunk.group.visible = false;
      }
    }

    // Bounded per-frame activation budget (closest & direction-ahead first)
    if (toActivate.length > 0) {
      toActivate.sort((a, b) => a.priority - b.priority);
      const budget = immediate ? toActivate.length : this.maxActivationsPerTick;
      for (let i = 0; i < toActivate.length; i++) {
        const c = toActivate[i];
        if (i < budget) {
          c.active = true;
          c.pendingActivate = false;
        }
      }
    }

    // Frustum + distance visibility for active chunks
    for (const chunk of this.chunks.values()) {
      if (chunk.pendingActivate) {
        pendingChunks++;
      }
      if (!chunk.active) continue;
      loadedChunks++;

      const dx = chunk.centerX - playerPos.x;
      const dz = chunk.centerZ - playerPos.z;
      const inDist = dx * dx + dz * dz <= visDistSq;
      let inFrustum = true;
      if (inDist && hasFrustum && camera) {
        this.sphere.center.set(chunk.centerX, 0, chunk.centerZ);
        this.sphere.radius = chunk.radius + 35;
        inFrustum = this.frustum.intersectsSphere(this.sphere);
      }

      chunk.visible = inDist && inFrustum;
      chunk.group.visible = chunk.visible;
      if (chunk.visible) visibleChunks++;
    }

    this.lastPlayerX = playerPos.x;
    this.lastPlayerZ = playerPos.z;

    return {
      totalChunks: this.chunks.size,
      loadedChunks,
      visibleChunks,
      pendingChunks,
      viewDistance: effectiveDist,
    };
  }

  public getStats(): StreamingStats {
    let loadedChunks = 0;
    let visibleChunks = 0;
    let pendingChunks = 0;
    for (const c of this.chunks.values()) {
      if (c.pendingActivate) pendingChunks++;
      if (c.active) loadedChunks++;
      if (c.visible) visibleChunks++;
    }
    return {
      totalChunks: this.chunks.size,
      loadedChunks,
      visibleChunks,
      pendingChunks,
      viewDistance: this.viewDistance,
    };
  }

  public dispose(): void {
    this.chunks.clear();
  }
}
