import { ConcreteGraphicsPreset, GraphicsPreset, PRESET_LABELS } from './settings';

export type BenchmarkStageId = 'city_roam' | 'dense_traffic' | 'forest_stream' | 'anime_combat';

export interface BenchmarkStageDef {
  id: BenchmarkStageId;
  label: string;
  title: string;
  durationSec: number;
  description: string;
}

export const BENCHMARK_STAGES: BenchmarkStageDef[] = [
  {
    id: 'city_roam',
    label: 'City Free Roam',
    title: 'City Free Roam',
    durationSec: 3.0,
    description: 'Downtown Solara Avenue, skyline draw calls & reflections',
  },
  {
    id: 'dense_traffic',
    label: 'High-Speed Traffic',
    title: 'High-Speed Traffic',
    durationSec: 3.0,
    description: 'Coastal Boulevard traffic stream & fixed-step physics',
  },
  {
    id: 'forest_stream',
    label: 'Forest & Chunk Streaming',
    title: 'Forest & Chunk Streaming',
    durationSec: 3.0,
    description: 'Whispering Wilds trees, terrain elevation & LOD transitions',
  },
  {
    id: 'anime_combat',
    label: 'Anime VFX & Monsters',
    title: 'Anime VFX & Monsters',
    durationSec: 3.0,
    description: 'Pooled anime sparks, impact rings, trails & combat AI tiers',
  },
];

export interface BenchmarkStageResult {
  id: BenchmarkStageId;
  label: string;
  title: string;
  sampleCount: number;
  avgFps: number;
  avgFrameMs: number;
  p95FrameMs: number;
  slowFramesOver33Ms: number;
  slowFramesOver50Ms: number;
  minDrawCalls: number;
  maxDrawCalls: number;
  maxTriangles: number;
}

export interface BenchmarkReport {
  completed: boolean;
  cancelled: boolean;
  totalDurationSec: number;
  startupLoadMs: number;
  overallAvgFps: number;
  overallP95FrameMs: number;
  consistencyScore: number; // 0..100 (higher = steadier frame times)
  slowFramePct: number;
  stages: BenchmarkStageResult[];
  activePreset: GraphicsPreset;
  activeConcretePreset: ConcreteGraphicsPreset;
  activeResolutionScale: number;
  recommendedPreset: ConcreteGraphicsPreset;
  recommendedPresetLabel: string;
  summary: string;
  measuredInBrowser: boolean;
  generatedAtIso: string;
}

export interface BenchmarkTickContext {
  stageId: BenchmarkStageId;
  stageIndex: number;
  stageElapsedSec: number;
  progress01: number;
}

/**
 * Repeatable, 100% local, cancellable Performance Benchmark runner.
 * Measures real frame pacing across 4 deterministic gameplay scenarios without sending any external telemetry.
 */
export class PerformanceBenchmarkRunner {
  private running = false;
  private cancelled = false;
  private stageIndex = 0;
  private stageElapsed = 0;
  private totalElapsed = 0;
  private stageFrameTimes: number[] = [];
  private stageDrawCalls: number[] = [];
  private stageTriangles: number[] = [];
  private completedStages: BenchmarkStageResult[] = [];
  private startedAtMs = 0;

  public start(): void {
    this.running = true;
    this.cancelled = false;
    this.stageIndex = 0;
    this.stageElapsed = 0;
    this.totalElapsed = 0;
    this.stageFrameTimes = [];
    this.stageDrawCalls = [];
    this.stageTriangles = [];
    this.completedStages = [];
    this.startedAtMs = typeof performance !== 'undefined' ? performance.now() : 0;
  }

  public cancel(): void {
    if (!this.running) return;
    this.running = false;
    this.cancelled = true;
  }

  public isRunning(): boolean {
    return this.running;
  }

  public getProgress(): { stage: BenchmarkStageDef; stageIndex: number; progress01: number; totalStages: number } {
    const stage = BENCHMARK_STAGES[Math.min(this.stageIndex, BENCHMARK_STAGES.length - 1)];
    const totalDur = BENCHMARK_STAGES.reduce((s, st) => s + st.durationSec, 0);
    const stageProg = Math.min(1, this.stageElapsed / Math.max(0.1, stage.durationSec));
    const doneDur = BENCHMARK_STAGES.slice(0, this.stageIndex).reduce((s, st) => s + st.durationSec, 0);
    return {
      stage,
      stageIndex: this.stageIndex,
      progress01: Math.min(1, (doneDur + stageProg * stage.durationSec) / Math.max(0.1, totalDur)),
      totalStages: BENCHMARK_STAGES.length,
    };
  }

  /**
   * Feeds one frame into the benchmark. Returns current stage instruction while running,
   * or a completed BenchmarkReport when finished (or null if cancelled).
   */
  public stepFrame(
    dtSec: number,
    frameMs: number,
    drawCalls: number,
    triangles: number,
    meta: {
      startupLoadMs: number;
      activePreset: GraphicsPreset;
      activeConcretePreset: ConcreteGraphicsPreset;
      activeResolutionScale: number;
    }
  ): { context: BenchmarkTickContext | null; report: BenchmarkReport | null } {
    if (!this.running) {
      return { context: null, report: null };
    }

    const clampedDt = Math.max(0.001, Math.min(0.1, dtSec));
    const clampedFt = Math.max(1, Math.min(250, frameMs));

    this.totalElapsed += clampedDt;
    this.stageElapsed += clampedDt;
    this.stageFrameTimes.push(clampedFt);
    this.stageDrawCalls.push(Math.max(0, drawCalls));
    this.stageTriangles.push(Math.max(0, triangles));

    const currentDef = BENCHMARK_STAGES[this.stageIndex];
    if (this.stageElapsed >= currentDef.durationSec) {
      this.completedStages.push(this.summarizeStage(currentDef));
      this.stageIndex++;
      this.stageElapsed = 0;
      this.stageFrameTimes = [];
      this.stageDrawCalls = [];
      this.stageTriangles = [];

      if (this.stageIndex >= BENCHMARK_STAGES.length) {
        this.running = false;
        return { context: null, report: this.buildReport(meta, true) };
      }
    }

    const nextDef = BENCHMARK_STAGES[this.stageIndex];
    return {
      context: {
        stageId: nextDef.id,
        stageIndex: this.stageIndex,
        stageElapsedSec: this.stageElapsed,
        progress01: Math.min(1, this.stageElapsed / Math.max(0.1, nextDef.durationSec)),
      },
      report: null,
    };
  }

  private summarizeStage(def: BenchmarkStageDef): BenchmarkStageResult {
    const n = Math.max(1, this.stageFrameTimes.length);
    let sumFt = 0;
    let slow33 = 0;
    let slow50 = 0;
    let minDc = Number.POSITIVE_INFINITY;
    let maxDc = 0;
    let maxTri = 0;
    const sorted = [...this.stageFrameTimes].sort((a, b) => a - b);
    for (let i = 0; i < this.stageFrameTimes.length; i++) {
      const ft = this.stageFrameTimes[i];
      sumFt += ft;
      if (ft > 33.4) slow33++;
      if (ft > 50) slow50++;
      const dc = this.stageDrawCalls[i] ?? 0;
      if (dc < minDc) minDc = dc;
      if (dc > maxDc) maxDc = dc;
      const tri = this.stageTriangles[i] ?? 0;
      if (tri > maxTri) maxTri = tri;
    }
    const avgFrameMs = sumFt / n;
    const p95FrameMs = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] ?? avgFrameMs;
    return {
      id: def.id,
      label: def.label,
      title: def.title,
      sampleCount: this.stageFrameTimes.length,
      avgFps: Math.round((1000 / Math.max(1, avgFrameMs)) * 10) / 10,
      avgFrameMs: Math.round(avgFrameMs * 100) / 100,
      p95FrameMs: Math.round(p95FrameMs * 100) / 100,
      slowFramesOver33Ms: slow33,
      slowFramesOver50Ms: slow50,
      minDrawCalls: Number.isFinite(minDc) ? minDc : 0,
      maxDrawCalls: maxDc,
      maxTriangles: maxTri,
    };
  }

  public buildReport(
    meta: {
      startupLoadMs: number;
      activePreset: GraphicsPreset;
      activeConcretePreset: ConcreteGraphicsPreset;
      activeResolutionScale: number;
    },
    completed: boolean
  ): BenchmarkReport {
    const stages = this.completedStages;
    let totalSamples = 0;
    let weightedFtSum = 0;
    let worstP95 = 0;
    let slow33Total = 0;

    for (const st of stages) {
      totalSamples += st.sampleCount;
      weightedFtSum += st.avgFrameMs * st.sampleCount;
      slow33Total += st.slowFramesOver33Ms;
      if (st.p95FrameMs > worstP95) worstP95 = st.p95FrameMs;
    }

    const avgFrameMs = totalSamples > 0 ? weightedFtSum / totalSamples : 16.6;
    const overallAvgFps = Math.round((1000 / Math.max(1, avgFrameMs)) * 10) / 10;
    const slowFramePct = totalSamples > 0 ? Math.round((slow33Total / totalSamples) * 1000) / 10 : 0;

    // Consistency score (0..100): penalizes high P95 spread & slow frames heavily (consistent 30 FPS beats stuttery 60 FPS!)
    const spreadRatio = worstP95 / Math.max(1, avgFrameMs);
    const consistencyScore = Math.max(
      0,
      Math.min(100, Math.round(100 - Math.max(0, (spreadRatio - 1.25) * 32) - slowFramePct * 1.4))
    );

    const recommendedPreset = recommendPresetFromBenchmark(overallAvgFps, worstP95, slowFramePct);
    const recLabel = PRESET_LABELS[recommendedPreset];

    let summary = '';
    if (!completed) {
      summary = 'Benchmark cancelled before completion.';
    } else if (recommendedPreset === 'ultra') {
      summary = `Smooth high-end performance (${overallAvgFps} avg FPS, ${worstP95}ms P95). Ultra preset is safe.`;
    } else if (recommendedPreset === 'high') {
      summary = `Strong laptop performance (${overallAvgFps} avg FPS, ${worstP95}ms P95). High preset recommended.`;
    } else if (recommendedPreset === 'medium') {
      summary = `Stable 60 FPS potential (${overallAvgFps} avg FPS, ${worstP95}ms P95). Balanced preset recommended for consistent frame pacing.`;
    } else if (recommendedPreset === 'low') {
      summary = `Moderate GPU headroom (${overallAvgFps} avg FPS, ${worstP95}ms P95). Low (Performance) preset recommended for smooth, stutter-free gameplay.`;
    } else {
      summary = `Limited GPU headroom (${overallAvgFps} avg FPS, ${worstP95}ms P95). Minimum preset recommended to prevent freezes and browser crashes.`;
    }

    return {
      completed,
      cancelled: !completed,
      totalDurationSec: Math.round(this.totalElapsed * 100) / 100,
      startupLoadMs: Math.round(meta.startupLoadMs),
      overallAvgFps,
      overallP95FrameMs: Math.round(worstP95 * 100) / 100,
      consistencyScore,
      slowFramePct,
      stages,
      activePreset: meta.activePreset,
      activeConcretePreset: meta.activeConcretePreset,
      activeResolutionScale: Math.round(meta.activeResolutionScale * 100),
      recommendedPreset,
      recommendedPresetLabel: recLabel,
      summary,
      measuredInBrowser: true,
      generatedAtIso: new Date().toISOString(),
    };
  }
}

export function recommendPresetFromBenchmark(
  avgFps: number,
  p95FrameMs: number,
  slowFramePct: number
): ConcreteGraphicsPreset {
  if (avgFps >= 58 && p95FrameMs <= 20.5 && slowFramePct <= 3) return 'ultra';
  if (avgFps >= 54 && p95FrameMs <= 24.0 && slowFramePct <= 5) return 'high';
  if (avgFps >= 46 && p95FrameMs <= 33.4 && slowFramePct <= 10) return 'medium';
  if (avgFps >= 29 && p95FrameMs <= 44.0 && slowFramePct <= 18) return 'low';
  return 'minimum';
}
