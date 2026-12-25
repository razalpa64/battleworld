import { ConcreteGraphicsPreset } from '../game/settings';

export type ProtectionTier = 0 | 1 | 2 | 3 | 4;

export interface AutoProtectionModifiers {
  tier: ProtectionTier;
  extraResolutionMultiplier: number;
  forceDisablePostProcessing: boolean;
  forceDisableReflections: boolean;
  forceDisableShadows: boolean;
  forceLowEffects: boolean;
  viewDistanceMultiplier: number;
  npcDensityMultiplier: number;
  targetPresetOverride: ConcreteGraphicsPreset | null;
  statusLabel: string;
}

export interface AutoProtectionOptions {
  enabled: boolean;
  degradeCooldownSec: number;
  recoverCooldownSec: number;
}

const TIER_MODIFIERS: Record<ProtectionTier, AutoProtectionModifiers> = {
  0: {
    tier: 0,
    extraResolutionMultiplier: 1.0,
    forceDisablePostProcessing: false,
    forceDisableReflections: false,
    forceDisableShadows: false,
    forceLowEffects: false,
    viewDistanceMultiplier: 1.0,
    npcDensityMultiplier: 1.0,
    targetPresetOverride: null,
    statusLabel: 'Nominal',
  },
  1: {
    tier: 1,
    extraResolutionMultiplier: 0.85,
    forceDisablePostProcessing: false,
    forceDisableReflections: true,
    forceDisableShadows: false,
    forceLowEffects: false,
    viewDistanceMultiplier: 0.9,
    npcDensityMultiplier: 0.85,
    targetPresetOverride: null,
    statusLabel: 'Guard L1 (Reflections trimmed)',
  },
  2: {
    tier: 2,
    extraResolutionMultiplier: 0.78,
    forceDisablePostProcessing: true,
    forceDisableReflections: true,
    forceDisableShadows: false,
    forceLowEffects: true,
    viewDistanceMultiplier: 0.82,
    npcDensityMultiplier: 0.7,
    targetPresetOverride: null,
    statusLabel: 'Guard L2 (Post & VFX reduced)',
  },
  3: {
    tier: 3,
    extraResolutionMultiplier: 0.7,
    forceDisablePostProcessing: true,
    forceDisableReflections: true,
    forceDisableShadows: true,
    forceLowEffects: true,
    viewDistanceMultiplier: 0.72,
    npcDensityMultiplier: 0.55,
    targetPresetOverride: 'low',
    statusLabel: 'Guard L3 (Low Performance fallback)',
  },
  4: {
    tier: 4,
    extraResolutionMultiplier: 0.58,
    forceDisablePostProcessing: true,
    forceDisableReflections: true,
    forceDisableShadows: true,
    forceLowEffects: true,
    viewDistanceMultiplier: 0.62,
    npcDensityMultiplier: 0.4,
    targetPresetOverride: 'minimum',
    statusLabel: 'Guard L4 (Minimum Stability mode)',
  },
};

/**
 * Automatic Performance Protection.
 * Silently prevents browser freezes and GPU OOM crashes on overloaded laptops by stepping down
 * expensive passes with hysteresis — zero annoying popups, full automatic gradual recovery.
 */
export class AutoPerformanceProtector {
  private opts: AutoProtectionOptions;
  private tier: ProtectionTier = 0;
  private lastChangeSec = -10;
  private badStreakSec = 0;
  private goodStreakSec = 0;
  private emergencyLockedUntilSec = 0;
  private reason = 'Nominal';

  constructor(opts?: Partial<AutoProtectionOptions>) {
    this.opts = {
      enabled: true,
      degradeCooldownSec: 4.5,
      recoverCooldownSec: 14.0,
      ...opts,
    };
  }

  public configure(patch: Partial<AutoProtectionOptions>): void {
    this.opts = { ...this.opts, ...patch };
    if (!this.opts.enabled) {
      this.tier = 0;
      this.badStreakSec = 0;
      this.goodStreakSec = 0;
      this.reason = 'Disabled by user';
    }
  }

  public getTier(): ProtectionTier {
    return this.tier;
  }

  public getReason(): string {
    return this.reason;
  }

  public getModifiers(): AutoProtectionModifiers {
    if (!this.opts.enabled) return TIER_MODIFIERS[0];
    return TIER_MODIFIERS[this.tier];
  }

  /**
   * Triggers immediate safe fallback (e.g. after WebGL context loss or severe freeze).
   */
  public triggerEmergencyFallback(nowSec: number, reason: string): boolean {
    const prev = this.tier;
    this.tier = 4;
    this.lastChangeSec = nowSec;
    this.emergencyLockedUntilSec = nowSec + 25;
    this.badStreakSec = 0;
    this.goodStreakSec = 0;
    this.reason = reason;
    return prev !== this.tier;
  }

  public update(nowSec: number, frameMs: number, p95FrameMs: number, isPlaying: boolean): boolean {
    if (!this.opts.enabled || !isPlaying) return false;
    if (!Number.isFinite(frameMs) || frameMs <= 0) return false;
    // Freeze frames (>250ms, e.g. main-thread stalls / "page isn't responding") are the MOST
    // severe case and previously returned early here — the protector never escalated from them!
    frameMs = Math.min(frameMs, 500);

    const prev = this.tier;
    const dtSec = Math.min(0.1, frameMs / 1000);

    const severeSpike = frameMs > 65 || p95FrameMs > 58;
    const sustainedSlow = frameMs > 38 && p95FrameMs > 40;
    // "Stable" must be judged against the game's 30fps TARGET, not a 60fps bar: the old
    // fixed 18.5ms criterion meant a 30fps-class laptop could escalate tiers but could
    // NEVER recover one (goodStreakSec never accumulated) — protections became permanent.
    const comfortablyFast = frameMs < 34 && p95FrameMs < 36.5;

    if (severeSpike || sustainedSlow) {
      this.badStreakSec += dtSec * (severeSpike ? 2.2 : 1.0);
      this.goodStreakSec = 0;
    } else if (comfortablyFast) {
      this.goodStreakSec += dtSec;
      this.badStreakSec = Math.max(0, this.badStreakSec - dtSec * 1.5);
    } else {
      this.badStreakSec = Math.max(0, this.badStreakSec - dtSec * 0.5);
      this.goodStreakSec = Math.max(0, this.goodStreakSec - dtSec * 0.25);
    }

    const sinceChange = nowSec - this.lastChangeSec;

    // Escalate protection silently when sustained slow/stuttering
    if (this.badStreakSec >= 2.2 && sinceChange >= this.opts.degradeCooldownSec && this.tier < 4) {
      const jump = severeSpike && frameMs > 85 && this.tier < 3 ? 2 : 1;
      this.tier = Math.min(4, this.tier + jump) as ProtectionTier;
      this.lastChangeSec = nowSec;
      this.badStreakSec = 0;
      this.reason = `Frame-time pressure (${frameMs.toFixed(1)}ms, p95 ${p95FrameMs.toFixed(1)}ms)`;
      return prev !== this.tier;
    }

    // Gradually recover one guard level after long stable fast run (with emergency lock respected)
    if (
      nowSec >= this.emergencyLockedUntilSec &&
      this.goodStreakSec >= this.opts.recoverCooldownSec &&
      sinceChange >= this.opts.recoverCooldownSec &&
      this.tier > 0
    ) {
      this.tier = Math.max(0, this.tier - 1) as ProtectionTier;
      this.lastChangeSec = nowSec;
      this.goodStreakSec = 0;
      this.reason = 'Performance recovered';
      return prev !== this.tier;
    }

    return false;
  }

  public reset(): void {
    this.tier = 0;
    this.lastChangeSec = -10;
    this.badStreakSec = 0;
    this.goodStreakSec = 0;
    this.emergencyLockedUntilSec = 0;
    this.reason = 'Nominal';
  }
}
