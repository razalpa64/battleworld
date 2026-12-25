import { ResolutionScaleOption } from '../game/settings';

export interface DynamicResolutionConfig {
  option: ResolutionScaleOption;
  minScale: number;
  maxScale: number;
  targetFrameMs: number;
  downgradeThresholdMs: number;
  upgradeThresholdMs: number;
  downgradeCooldownSec: number;
  upgradeCooldownSec: number;
  dprCap: number;
}

export interface DynamicResolutionState {
  currentScale: number;
  minScale: number;
  currentDpr: number;
  lastChangeTimeSec: number;
  lastDirection: 'down' | 'up' | 'hold';
  reason: string;
  consecutiveSlowFrames: number;
  consecutiveFastFrames: number;
}

export const RESOLUTION_SCALE_OPTIONS: { value: ResolutionScaleOption; label: string; scale: number | null }[] = [
  { value: 'auto', label: 'Automatic (DRS)', scale: null },
  { value: '50', label: '50%', scale: 0.5 },
  { value: '65', label: '65%', scale: 0.65 },
  { value: '75', label: '75%', scale: 0.75 },
  { value: '85', label: '85%', scale: 0.85 },
  { value: '100', label: '100%', scale: 1.0 },
];

export function parseResolutionScaleOption(opt: ResolutionScaleOption, fallbackAutoScale: number): number {
  switch (opt) {
    case '50':
      return 0.5;
    case '65':
      return 0.65;
    case '75':
      return 0.75;
    case '85':
      return 0.85;
    case '100':
      return 1.0;
    case 'auto':
    default:
      return fallbackAutoScale;
  }
}

/**
 * Dynamic Resolution Scaling (DRS) controller.
 * Keeps DOM UI and text crisp at native browser resolution while smoothly adjusting only
 * the WebGL canvas internal resolution scale with rolling frame-time monitoring, hysteresis, and cooldowns.
 */
export class DynamicResolutionController {
  private cfg: DynamicResolutionConfig;
  private state: DynamicResolutionState;
  private emaFrameMs = 16.6;

  constructor(initialCfg?: Partial<DynamicResolutionConfig>) {
    this.cfg = {
      option: 'auto',
      minScale: 0.5,
      maxScale: 1.0,
      targetFrameMs: 33.3,
      downgradeThresholdMs: 38.0,
      upgradeThresholdMs: 19.5,
      downgradeCooldownSec: 1.8,
      upgradeCooldownSec: 4.0,
      dprCap: 1.0,
      ...initialCfg,
    };
    // Recovery must be reachable at the game's TARGET frame rate, not only at 51+ fps:
    // the old fixed 19.5ms upgrade threshold meant a 30fps-class laptop could scale DOWN
    // but never back UP, so any downgrade became permanent. Anchor the upgrade threshold
    // just above the target unless a caller overrides it explicitly.
    if (initialCfg?.upgradeThresholdMs === undefined) {
      this.cfg.upgradeThresholdMs = this.cfg.targetFrameMs * 1.04;
    }
    const startScale = parseResolutionScaleOption(this.cfg.option, this.cfg.maxScale);
    this.state = {
      currentScale: this.clampScale(startScale),
      minScale: Math.max(0.4, this.cfg.minScale),
      currentDpr: 1.0,
      lastChangeTimeSec: -10,
      lastDirection: 'hold',
      reason: 'Initial resolution scale',
      consecutiveSlowFrames: 0,
      consecutiveFastFrames: 0,
    };
  }

  public configure(patch: Partial<DynamicResolutionConfig>, resetToBase = false): boolean {
    this.cfg = { ...this.cfg, ...patch };
    const prev = this.state.currentScale;
    if (this.cfg.option !== 'auto') {
      const fixed = this.clampScale(parseResolutionScaleOption(this.cfg.option, this.cfg.maxScale));
      this.state.currentScale = fixed;
      this.state.reason = `Fixed resolution ${this.cfg.option}%`;
      return Math.abs(prev - fixed) > 0.005;
    }
    this.state.minScale = Math.min(this.state.currentScale, Math.max(0.4, this.cfg.minScale));
    if (resetToBase) {
      this.state.currentScale = this.clampScale(Math.min(this.state.currentScale, this.cfg.maxScale));
      this.state.consecutiveSlowFrames = 0;
      this.state.consecutiveFastFrames = 0;
      return Math.abs(prev - this.state.currentScale) > 0.005;
    }
    this.state.currentScale = this.clampScale(this.state.currentScale);
    return Math.abs(prev - this.state.currentScale) > 0.005;
  }

  public setScaleImmediately(scale: number, reason: string): boolean {
    const prev = this.state.currentScale;
    this.state.currentScale = this.clampScale(scale);
    this.state.reason = reason;
    return Math.abs(prev - this.state.currentScale) > 0.005;
  }

  public getScale(): number {
    return this.state.currentScale;
  }

  public getDpr(physicalDeviceDpr: number): number {
    const capped = Math.max(0.5, Math.min(physicalDeviceDpr || 1, this.cfg.dprCap));
    return Number((capped).toFixed(2));
  }

  public getState(): Readonly<DynamicResolutionState> {
    return this.state;
  }

  public update(nowSec: number, rawFrameMs: number, isPlaying: boolean): boolean {
    if (!Number.isFinite(rawFrameMs) || rawFrameMs <= 0) {
      return false;
    }
    // Freeze frames (>250ms, e.g. main-thread stalls / chunk-streaming hitches) must count
    // as pressure — but they must NOT be fed into the rolling average: one clamped 500ms
    // spike used to shove the EMA over the downgrade threshold for ~30 frames, so a few
    // isolated hitches ratcheted the resolution down to the floor ("resolution dropping
    // suddenly"). Instead a freeze credits proportional slow-frame pressure directly and
    // leaves the EMA (which reflects real steady-state pacing) untouched.
    const isFreeze = rawFrameMs > 250;
    if (!isFreeze) {
      // Exponential moving average over ~28 frames
      const alpha = rawFrameMs > this.emaFrameMs ? 0.12 : 0.06;
      this.emaFrameMs = this.emaFrameMs + alpha * (rawFrameMs - this.emaFrameMs);
    }

    if (this.cfg.option !== 'auto' || !isPlaying) {
      return false;
    }

    const prev = this.state.currentScale;
    const overBudget =
      isFreeze ||
      this.emaFrameMs > this.cfg.downgradeThresholdMs ||
      rawFrameMs > this.cfg.downgradeThresholdMs * 1.85;

    if (overBudget) {
      // A freeze equals many dropped frames at once; credit it as ~5 slow frames so freeze
      // STORMS (the page-isn't-responding case) downgrade promptly while isolated hitches
      // decay away in the dead-band without ever stepping down.
      this.state.consecutiveSlowFrames += isFreeze ? 5 : 1;
      this.state.consecutiveFastFrames = 0;
    } else if (this.emaFrameMs < this.cfg.upgradeThresholdMs && rawFrameMs < this.cfg.upgradeThresholdMs * 1.15) {
      this.state.consecutiveFastFrames++;
      this.state.consecutiveSlowFrames = 0;
    } else {
      // Inside hysteresis dead-band — do nothing (prevents oscillation!)
      this.state.consecutiveSlowFrames = Math.max(0, this.state.consecutiveSlowFrames - 1);
      this.state.consecutiveFastFrames = Math.max(0, this.state.consecutiveFastFrames - 1);
    }

    const elapsed = nowSec - this.state.lastChangeTimeSec;

    // Gradual step DOWN when sustained over budget
    if (
      this.state.consecutiveSlowFrames >= 12 &&
      elapsed >= this.cfg.downgradeCooldownSec &&
      this.state.currentScale > this.cfg.minScale + 0.01
    ) {
      const step = this.emaFrameMs > this.cfg.downgradeThresholdMs * 1.5 ? 0.1 : 0.05;
      this.state.currentScale = this.clampScale(this.state.currentScale - step);
      this.state.lastChangeTimeSec = nowSec;
      this.state.lastDirection = 'down';
      this.state.reason = `DRS scaled down to ${Math.round(this.state.currentScale * 100)}% (${this.emaFrameMs.toFixed(1)}ms)`;
      this.state.consecutiveSlowFrames = 0;
      return Math.abs(prev - this.state.currentScale) > 0.005;
    }

    // Gradual step UP only when sustained comfortably under budget for a long cooldown
    // (90 frames = 3s at the 30fps target — reachable on the hardware DRS exists to help)
    if (
      this.state.consecutiveFastFrames >= 90 &&
      elapsed >= this.cfg.upgradeCooldownSec &&
      this.state.currentScale < this.cfg.maxScale - 0.01
    ) {
      this.state.currentScale = this.clampScale(this.state.currentScale + 0.05);
      this.state.lastChangeTimeSec = nowSec;
      this.state.lastDirection = 'up';
      this.state.reason = `DRS scaled up to ${Math.round(this.state.currentScale * 100)}% (${this.emaFrameMs.toFixed(1)}ms)`;
      this.state.consecutiveFastFrames = 0;
      return Math.abs(prev - this.state.currentScale) > 0.005;
    }

    return false;
  }

  public reset(): void {
    this.emaFrameMs = this.cfg.targetFrameMs;
    this.state.consecutiveSlowFrames = 0;
    this.state.consecutiveFastFrames = 0;
    this.state.lastDirection = 'hold';
  }

  private clampScale(v: number): number {
    return Math.max(this.cfg.minScale, Math.min(this.cfg.maxScale, Number(v.toFixed(2))));
  }
}
