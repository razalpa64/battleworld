export interface FrameSample {
  frameTimeMs: number;
  simMs: number;
  renderMs: number;
}

export interface PerfStatsInput {
  drawCalls: number;
  triangles: number;
  loadedChunks: number;
  totalChunks: number;
  activeVehicles: number;
  activeNpcs: number;
  activeMonsters?: number;
  activeParticles?: number;
  physicsMs: number;
  aiMs?: number;
  renderMs: number;
  gpuMs?: number | null;
  preset: string;
  resolutionScale: number;
  adaptiveActive: boolean;
  textureCount?: number;
  geometryCount?: number;
  materialCount?: number;
  estimatedGpuMB?: number;
  estimatedTextureMB?: number;
  jsHeapMB?: number | null;
  autoProtectionLabel?: string;
}

export interface PerfSnapshot {
  fps: number;
  avgFps: number;
  minFps: number;
  frameTimeMs: number;
  avgFrameTimeMs: number;
  p95FrameTimeMs: number;
  drawCalls: number;
  triangles: number;
  loadedChunks: number;
  totalChunks: number;
  activeVehicles: number;
  activeNpcs: number;
  activeMonsters: number;
  activeParticles: number;
  physicsMs: number;
  aiMs: number;
  renderMs: number;
  gpuMs: number | null;
  gpuTimingAvailable: boolean;
  preset: string;
  resolutionScale: number;
  adaptiveActive: boolean;
  textureCount: number;
  geometryCount: number;
  materialCount: number;
  estimatedGpuMB: number;
  estimatedTextureMB: number;
  jsHeapMB: number | null;
  autoProtectionLabel: string;
  samples: FrameSample[];
}

/**
 * Honest real-time telemetry monitor.
 * Records actual measured frame timings, rolling average FPS, P95 frame time,
 * draw calls, triangles, active entities, CPU render submission time vs optional GPU timer query,
 * and clearly-labeled estimated GPU memory.
 */
export class PerformanceMonitor {
  private samples: FrameSample[] = [];
  private maxSamples = 90;
  private frameCount = 0;
  private elapsedSec = 0;
  private fps = 60;
  private avgFpsSum = 0;
  private avgFpsCount = 0;
  private minFps = 999;
  private lastQualityAdjustTime = -999;
  private lastSnapshot: PerfSnapshot = this.createInitialSnapshot();

  private createInitialSnapshot(): PerfSnapshot {
    return {
      fps: 60,
      avgFps: 60,
      minFps: 60,
      frameTimeMs: 16.6,
      avgFrameTimeMs: 16.6,
      p95FrameTimeMs: 16.6,
      drawCalls: 0,
      triangles: 0,
      loadedChunks: 0,
      totalChunks: 0,
      activeVehicles: 0,
      activeNpcs: 0,
      activeMonsters: 0,
      activeParticles: 0,
      physicsMs: 0,
      aiMs: 0,
      renderMs: 0,
      gpuMs: null,
      gpuTimingAvailable: false,
      preset: 'auto',
      resolutionScale: 1.0,
      adaptiveActive: true,
      textureCount: 0,
      geometryCount: 0,
      materialCount: 0,
      estimatedGpuMB: 0,
      estimatedTextureMB: 0,
      jsHeapMB: null,
      autoProtectionLabel: 'Nominal',
      samples: [],
    };
  }

  public markQualityAdjusted(nowSec: number): void {
    this.lastQualityAdjustTime = nowSec;
  }

  public canAdjustQuality(nowSec: number, cooldownSec = 4.0): boolean {
    if (nowSec - this.lastQualityAdjustTime >= cooldownSec) {
      this.lastQualityAdjustTime = nowSec;
      return true;
    }
    return false;
  }

  public recordFrame(
    frameTimeMs: number,
    simMs: number,
    renderMs: number,
    stats: PerfStatsInput
  ): PerfSnapshot {
    const clampedFt = Math.max(1, Math.min(250, frameTimeMs));
    this.samples.push({ frameTimeMs: clampedFt, simMs, renderMs });
    if (this.samples.length > this.maxSamples) {
      this.samples.shift();
    }

    this.frameCount++;
    this.elapsedSec += clampedFt / 1000;

    if (this.elapsedSec >= 0.25) {
      const currentFps = this.frameCount / this.elapsedSec;
      this.fps = this.fps * 0.55 + currentFps * 0.45;
      this.avgFpsSum += currentFps;
      this.avgFpsCount++;
      if (this.avgFpsCount > 12) {
        this.avgFpsSum = currentFps * 12;
        this.avgFpsCount = 12;
      }
      if (this.frameCount >= 3 && currentFps > 5 && currentFps < this.minFps) {
        this.minFps = currentFps;
      }
      this.frameCount = 0;
      this.elapsedSec = 0;
    }

    let sumFt = 0;
    let sumSim = 0;
    let sumRen = 0;
    const ftSorted: number[] = [];
    for (let i = 0; i < this.samples.length; i++) {
      const s = this.samples[i];
      sumFt += s.frameTimeMs;
      sumSim += s.simMs;
      sumRen += s.renderMs;
      ftSorted.push(s.frameTimeMs);
    }
    ftSorted.sort((a, b) => a - b);

    const n = Math.max(1, this.samples.length);
    const avgFrameTimeMs = sumFt / n;
    const avgSimMs = sumSim / n;
    const avgRenderMs = sumRen / n;
    const p95Idx = Math.min(ftSorted.length - 1, Math.floor(ftSorted.length * 0.95));
    const p95FrameTimeMs = ftSorted[p95Idx] ?? clampedFt;
    const avgFps = this.avgFpsCount > 0 ? this.avgFpsSum / this.avgFpsCount : this.fps;

    this.lastSnapshot = {
      fps: Math.round(this.fps * 10) / 10,
      avgFps: Math.round(avgFps * 10) / 10,
      minFps: this.minFps < 900 ? Math.round(this.minFps * 10) / 10 : Math.round(this.fps * 10) / 10,
      frameTimeMs: Math.round(clampedFt * 100) / 100,
      avgFrameTimeMs: Math.round(avgFrameTimeMs * 100) / 100,
      p95FrameTimeMs: Math.round(p95FrameTimeMs * 100) / 100,
      drawCalls: Math.round(stats.drawCalls),
      triangles: Math.round(stats.triangles),
      loadedChunks: Math.round(stats.loadedChunks),
      totalChunks: Math.round(stats.totalChunks),
      activeVehicles: Math.round(stats.activeVehicles),
      activeNpcs: Math.round(stats.activeNpcs),
      activeMonsters: Math.round(stats.activeMonsters ?? 0),
      activeParticles: Math.round(stats.activeParticles ?? 0),
      physicsMs: Math.round(stats.physicsMs * 100) / 100,
      aiMs: Math.round((stats.aiMs ?? avgSimMs) * 100) / 100,
      renderMs: Math.round((stats.renderMs || avgRenderMs) * 100) / 100,
      gpuMs: typeof stats.gpuMs === 'number' && Number.isFinite(stats.gpuMs) ? Math.round(stats.gpuMs * 100) / 100 : null,
      gpuTimingAvailable: typeof stats.gpuMs === 'number' && Number.isFinite(stats.gpuMs),
      preset: stats.preset,
      resolutionScale: Math.round(stats.resolutionScale * 100),
      adaptiveActive: stats.adaptiveActive,
      textureCount: Math.round(stats.textureCount ?? 0),
      geometryCount: Math.round(stats.geometryCount ?? 0),
      materialCount: Math.round(stats.materialCount ?? 0),
      estimatedGpuMB: Math.round((stats.estimatedGpuMB ?? 0) * 10) / 10,
      estimatedTextureMB: Math.round((stats.estimatedTextureMB ?? 0) * 10) / 10,
      jsHeapMB: typeof stats.jsHeapMB === 'number' && Number.isFinite(stats.jsHeapMB) ? Math.round(stats.jsHeapMB * 10) / 10 : null,
      autoProtectionLabel: stats.autoProtectionLabel ?? 'Nominal',
      samples: this.samples,
    };
    return this.lastSnapshot;
  }

  public getSnapshot(): PerfSnapshot {
    return this.lastSnapshot;
  }

  public getCurrentFps(): number {
    return Math.round(this.fps);
  }

  public resetMinFps(): void {
    this.minFps = 999;
  }
}
