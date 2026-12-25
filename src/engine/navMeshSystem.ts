import { WORLD_HALF } from './worldData';

export interface NavRectObstacle {
  x: number;
  z: number;
  halfW: number;
  halfD: number;
}

export interface NavPoint {
  x: number;
  z: number;
}

/**
 * Recast-Inspired Spatial Navigation Grid & Obstacle-Avoiding A* Pathfinder.
 * Builds a lightweight walkability grid from Solara Bay's world bounds, roads,
 * plazas, forest trails, and building colliders so NPCs, pedestrians, and monsters
 * navigate around architecture cleanly with zero WASM overhead or main-thread stutters.
 */
export class NavMeshGridSystem {
  private readonly minCoord = -WORLD_HALF + 28;
  private readonly maxCoord = WORLD_HALF - 28;
  private readonly cellSize = 12;
  private readonly cols: number;
  private readonly rows: number;
  private walkable: Uint8Array;
  private obstacles: NavRectObstacle[] = [];

  constructor(obstacles: NavRectObstacle[] = []) {
    this.cols = Math.floor((this.maxCoord - this.minCoord) / this.cellSize) + 1;
    this.rows = Math.floor((this.maxCoord - this.minCoord) / this.cellSize) + 1;
    this.walkable = new Uint8Array(this.cols * this.rows);
    this.rebuild(obstacles);
  }

  public rebuild(obstacles: NavRectObstacle[]): void {
    this.obstacles = obstacles;
    this.walkable.fill(1);
    const pad = 1.6;
    for (let iz = 0; iz < this.rows; iz++) {
      const wz = this.minCoord + iz * this.cellSize;
      for (let ix = 0; ix < this.cols; ix++) {
        const wx = this.minCoord + ix * this.cellSize;
        // Keep ocean waters (x > 345) unwalkable except harbor pier strip
        if (wx > 345 && !(wz > 200 && wz < 248)) {
          this.walkable[iz * this.cols + ix] = 0;
          continue;
        }
        for (let i = 0; i < obstacles.length; i++) {
          const o = obstacles[i];
          if (Math.abs(wx - o.x) < o.halfW + pad && Math.abs(wz - o.z) < o.halfD + pad) {
            this.walkable[iz * this.cols + ix] = 0;
            break;
          }
        }
      }
    }
  }

  public isWalkableWorld(x: number, z: number, clearance = 0.8): boolean {
    if (x < -WORLD_HALF + 20 || x > WORLD_HALF - 20 || z < -WORLD_HALF + 20 || z > WORLD_HALF - 20) {
      return false;
    }
    if (x > 346 && !(z > 198 && z < 250)) return false;
    for (let i = 0; i < this.obstacles.length; i++) {
      const o = this.obstacles[i];
      if (Math.abs(x - o.x) < o.halfW + clearance && Math.abs(z - o.z) < o.halfD + clearance) {
        return false;
      }
    }
    return true;
  }

  /**
   * Resolves sliding push-out against building colliders for grounded NPCs/monsters.
   */
  public resolveWalkCollision(pos: { x: number; z: number }, radius = 0.65): void {
    for (let i = 0; i < this.obstacles.length; i++) {
      const o = this.obstacles[i];
      const dx = pos.x - o.x;
      const dz = pos.z - o.z;
      const px = o.halfW + radius - Math.abs(dx);
      const pz = o.halfD + radius - Math.abs(dz);
      if (px > 0 && pz > 0) {
        if (px < pz) {
          pos.x += dx >= 0 ? px : -px;
        } else {
          pos.z += dz >= 0 ? pz : -pz;
        }
      }
    }
  }

  /**
   * Finds a smooth, obstacle-avoiding path between two world positions using A* on the NavGrid.
   */
  public findPath(start: NavPoint, goal: NavPoint, maxNodes = 260): NavPoint[] {
    const sx = this.worldToCol(start.x);
    const sz = this.worldToRow(start.z);
    const gx = this.worldToCol(goal.x);
    const gz = this.worldToRow(goal.z);

    if (sx === gx && sz === gz) return [{ x: goal.x, z: goal.z }];

    const startIdx = sz * this.cols + sx;
    const goalIdx = this.nearestWalkable(gx, gz);
    if (goalIdx < 0 || !this.walkable[startIdx]) {
      return [{ x: goal.x, z: goal.z }];
    }

    const total = this.cols * this.rows;
    const gScore = new Float32Array(total);
    gScore.fill(1e9);
    const fScore = new Float32Array(total);
    fScore.fill(1e9);
    const cameFrom = new Int32Array(total);
    cameFrom.fill(-1);
    const closed = new Uint8Array(total);

    const goalX = goalIdx % this.cols;
    const goalZ = Math.floor(goalIdx / this.cols);

    gScore[startIdx] = 0;
    fScore[startIdx] = Math.hypot(goalX - sx, goalZ - sz);

    const open: number[] = [startIdx];
    let expanded = 0;

    while (open.length > 0 && expanded < maxNodes) {
      let bestPos = 0;
      let bestVal = fScore[open[0]];
      for (let i = 1; i < open.length; i++) {
        if (fScore[open[i]] < bestVal) {
          bestVal = fScore[open[i]];
          bestPos = i;
        }
      }
      const current = open[bestPos];
      open[bestPos] = open[open.length - 1];
      open.pop();

      if (current === goalIdx) {
        return this.reconstructPath(cameFrom, current, start, goal);
      }
      closed[current] = 1;
      expanded++;

      const cx = current % this.cols;
      const cz = Math.floor(current / this.cols);
      const dirs = [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
        [1, 1],
        [-1, 1],
        [1, -1],
        [-1, -1],
      ];
      for (let d = 0; d < dirs.length; d++) {
        const nx = cx + dirs[d][0];
        const nz = cz + dirs[d][1];
        if (nx < 0 || nx >= this.cols || nz < 0 || nz >= this.rows) continue;
        const nIdx = nz * this.cols + nx;
        if (!this.walkable[nIdx] || closed[nIdx]) continue;
        const stepCost = d >= 4 ? 1.414 : 1.0;
        const tentativeG = gScore[current] + stepCost;
        if (tentativeG < gScore[nIdx]) {
          cameFrom[nIdx] = current;
          gScore[nIdx] = tentativeG;
          fScore[nIdx] = tentativeG + Math.hypot(goalX - nx, goalZ - nz);
          if (!open.includes(nIdx)) open.push(nIdx);
        }
      }
    }

    // Fallback straight goal if unreachable within local budget
    return [{ x: goal.x, z: goal.z }];
  }

  public findNearestWalkable(x: number, z: number, maxRadius = 36): NavPoint {
    const cx = this.worldToCol(x);
    const cz = this.worldToRow(z);
    const idx = this.nearestWalkable(cx, cz, Math.ceil(maxRadius / this.cellSize));
    if (idx < 0) return { x, z };
    return this.cellToWorld(idx % this.cols, Math.floor(idx / this.cols));
  }

  private nearestWalkable(col: number, row: number, maxRings = 6): number {
    const c = Math.max(0, Math.min(this.cols - 1, col));
    const r = Math.max(0, Math.min(this.rows - 1, row));
    if (this.walkable[r * this.cols + c]) return r * this.cols + c;
    for (let rad = 1; rad <= maxRings; rad++) {
      for (let dz = -rad; dz <= rad; dz++) {
        for (let dx = -rad; dx <= rad; dx++) {
          if (Math.abs(dx) !== rad && Math.abs(dz) !== rad) continue;
          const nx = c + dx;
          const nz = r + dz;
          if (nx >= 0 && nx < this.cols && nz >= 0 && nz < this.rows) {
            const idx = nz * this.cols + nx;
            if (this.walkable[idx]) return idx;
          }
        }
      }
    }
    return -1;
  }

  private reconstructPath(cameFrom: Int32Array, current: number, start: NavPoint, goal: NavPoint): NavPoint[] {
    const raw: NavPoint[] = [];
    let cur = current;
    while (cur !== -1 && raw.length < 64) {
      raw.push(this.cellToWorld(cur % this.cols, Math.floor(cur / this.cols)));
      cur = cameFrom[cur];
    }
    raw.reverse();
    if (this.isWalkableWorld(goal.x, goal.z)) raw.push({ x: goal.x, z: goal.z });
    // Smooth path by skipping collinear intermediate waypoints
    const smoothed: NavPoint[] = [];
    let anchor = start;
    let i = 0;
    while (i < raw.length) {
      let furthest = i;
      for (let j = Math.min(raw.length - 1, i + 3); j > i; j--) {
        if (this.hasLineOfSight(anchor, raw[j])) {
          furthest = j;
          break;
        }
      }
      smoothed.push(raw[furthest]);
      anchor = raw[furthest];
      i = furthest + 1;
    }
    return smoothed.length > 0 ? smoothed : [{ x: goal.x, z: goal.z }];
  }

  private hasLineOfSight(a: NavPoint, b: NavPoint): boolean {
    const dist = Math.hypot(b.x - a.x, b.z - a.z);
    const steps = Math.max(2, Math.ceil(dist / 3.0));
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      if (!this.isWalkableWorld(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t, 0.9)) return false;
    }
    return true;
  }

  private worldToCol(x: number): number {
    return Math.max(0, Math.min(this.cols - 1, Math.round((x - this.minCoord) / this.cellSize)));
  }

  private worldToRow(z: number): number {
    return Math.max(0, Math.min(this.rows - 1, Math.round((z - this.minCoord) / this.cellSize)));
  }

  private cellToWorld(col: number, row: number): NavPoint {
    return {
      x: this.minCoord + col * this.cellSize,
      z: this.minCoord + row * this.cellSize,
    };
  }
}
