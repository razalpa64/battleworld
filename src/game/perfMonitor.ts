export interface RenderSceneStats {
  drawCalls: number;
  triangles: number;
  loadedChunks: number;
  totalChunks: number;
  activeVehicles: number;
  activeNpcs: number;
  physicsMs: number;
  renderMs: number;
  preset: string;
  resolutionScale: number;
  adaptiveActive: boolean;
}

export interface PerfSnapshot {
  fps: number;
  avgFps: number;
  frameTimeMs: number;
  p95FrameTimeMs: number;
  stallCount: number; // frames > 50ms
  samples: number[];
  drawCalls: number;
  triangles: number;
  loadedChunks: number;
  totalChunks: number;
  activeVehicles: number;
  activeNpcs: number;
  physicsMs: number;
  renderMs: number;
  memoryUsedMb: number | null;
  memoryLimitMb: number | null;
  preset: string;
  resolutionScale: number;
  adaptiveActive: boolean;
}

export class PerformanceMonitor {
  private readonly historySize = 120;
  private frameTimes = new Float32Array(this.historySize);
  private historyCursor = 0;
  private historyFilled = 0;
  private sampleWindow: number[] = [];
  private fpsAccumMs = 0;
  private fpsFrames = 0;
  private currentFps = 60;
  private avgFpsSum = 0;
  private avgFpsCount = 0;
  private avgFps = 60;
  private p95Ms = 16.7;
  private stallCount = 0;
  private physicsMsSmoothed = 0;
  private renderMsSmoothed = 0;
  private rollingAvgFrameMs = 16.7;
  private lastQualityChangeSec = -Infinity;

  recordFrame(
    rawFrameMs: number,
    physicsMs: number,
    renderMs: number,
    sceneStats: RenderSceneStats
  ): PerfSnapshot {
    const clampedMs = Math.max(1, Math.min(250, rawFrameMs));
    this.frameTimes[this.historyCursor] = clampedMs;
    this.historyCursor = (this.historyCursor + 1) % this.historySize;
    if (this.historyFilled < this.historySize) this.historyFilled++;

    if (rawFrameMs > 50) {
      this.stallCount++;
    }

    this.physicsMsSmoothed = this.physicsMsSmoothed * 0.85 + physicsMs * 0.15;
    this.renderMsSmoothed = this.renderMsSmoothed * 0.85 + renderMs * 0.15;
    this.rollingAvgFrameMs = this.rollingAvgFrameMs * 0.92 + clampedMs * 0.08;

    this.sampleWindow.push(clampedMs);
    if (this.sampleWindow.length > 120) this.sampleWindow.shift();

    this.fpsAccumMs += rawFrameMs;
    this.fpsFrames++;
    if (this.fpsAccumMs >= 400) {
      this.currentFps = Math.max(1, Math.min(360, Math.round((this.fpsFrames * 1000) / this.fpsAccumMs)));
      this.avgFpsSum += this.currentFps;
      this.avgFpsCount++;
      this.avgFps = Math.round(this.avgFpsSum / this.avgFpsCount);
      this.fpsFrames = 0;
      this.fpsAccumMs = 0;

      if (this.sampleWindow.length >= 10) {
        const sorted = [...this.sampleWindow].sort((a, b) => a - b);
        const idx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95));
        this.p95Ms = sorted[idx];
      }
    }

    let memoryUsedMb: number | null = null;
    let memoryLimitMb: number | null = null;
    const perf = typeof performance !== 'undefined' ? (performance as Performance & { memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number } }) : undefined;
    if (perf?.memory && Number.isFinite(perf.memory.usedJSHeapSize)) {
      memoryUsedMb = Math.round((perf.memory.usedJSHeapSize / 1048576) * 10) / 10;
      memoryLimitMb = Math.round((perf.memory.jsHeapSizeLimit / 1048576) * 10) / 10;
    }

    const orderedSamples: number[] = [];
    for (let i = 0; i < this.historyFilled; i++) {
      const idx = (this.historyCursor - this.historyFilled + i + this.historySize) % this.historySize;
      orderedSamples.push(this.frameTimes[idx]);
    }

    return {
      fps: this.currentFps,
      avgFps: this.avgFps,
      frameTimeMs: Math.round(clampedMs * 10) / 10,
      p95FrameTimeMs: Math.round(this.p95Ms * 10) / 10,
      stallCount: this.stallCount,
      samples: orderedSamples,
      drawCalls: sceneStats.drawCalls,
      triangles: sceneStats.triangles,
      loadedChunks: sceneStats.loadedChunks,
      totalChunks: sceneStats.totalChunks,
      activeVehicles: sceneStats.activeVehicles,
      activeNpcs: sceneStats.activeNpcs,
      physicsMs: Math.round(this.physicsMsSmoothed * 100) / 100,
      renderMs: Math.round(this.renderMsSmoothed * 100) / 100,
      memoryUsedMb,
      memoryLimitMb,
      preset: sceneStats.preset,
      resolutionScale: Math.round(sceneStats.resolutionScale * 100) / 100,
      adaptiveActive: sceneStats.adaptiveActive,
    };
  }

  getRollingFrameMs(): number {
    return this.rollingAvgFrameMs;
  }

  getCurrentFps(): number {
    return this.currentFps;
  }

  canAdjustQuality(nowSec: number, cooldownSec = 4.0): boolean {
    if (nowSec - this.lastQualityChangeSec < cooldownSec) return false;
    this.lastQualityChangeSec = nowSec;
    return true;
  }

  resetStalls(): void {
    this.stallCount = 0;
    this.avgFpsSum = 0;
    this.avgFpsCount = 0;
  }
}
