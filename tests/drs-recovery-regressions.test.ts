/**
 * Dynamic resolution & auto-protection recovery regressions.
 *
 * Reproduces and guards against the "resolution dropping suddenly" bug: freeze frames
 * (>250ms hitches) used to be clamped and fed straight into DRS's rolling average, which
 * shoved it over the downgrade threshold for ~30 frames per freeze — so a 30fps-class
 * laptop with periodic streaming hitches ratcheted the render scale from 100% to the 50%
 * floor within minutes. Recovery was also impossible: upgrades required <19.5ms (51+ fps)
 * and the protector's tiers required <18.5ms (54+ fps) — both unreachable at the game's
 * own 30fps target — so every downgrade was permanent.
 */
import { describe, it, expect } from 'vitest';
import { DynamicResolutionController } from '../src/engine/dynamicResolution';
import { AutoPerformanceProtector } from '../src/engine/autoProtection';

/** Runs a synthetic frame-time session. `frameAt(t)` returns the raw frame ms at time t (sec). */
function runSession(
  durationSec: number,
  frameAt: (t: number) => number,
  controller: DynamicResolutionController | AutoPerformanceProtector
): void {
  let t = 0;
  while (t < durationSec) {
    const frameMs = frameAt(t);
    if (controller instanceof DynamicResolutionController) {
      controller.update(t, frameMs, true);
    } else {
      const p95 = frameAt(Math.max(0, t - 0.2));
      (controller as AutoPerformanceProtector).update(t, frameMs, Math.min(frameMs, p95 * 1.1), true);
    }
    t += Math.max(0.004, frameMs / 1000);
  }
}

describe('DRS & auto-protection recovery regressions', () => {
  it('does NOT ratchet down from isolated periodic freezes during a long 30fps session', () => {
    const drs = new DynamicResolutionController();
    // A 300ms streaming freeze every 8 seconds (walking into new districts), otherwise steady 30fps
    runSession(240, (t) => (t % 8 < 0.05 ? 300 : 33), drs);
    expect(drs.getScale()).toBeGreaterThanOrEqual(0.95);
  });

  it('holds maximum scale during a steady 30fps session with no freezes', () => {
    const drs = new DynamicResolutionController();
    runSession(120, () => 33, drs);
    expect(drs.getScale()).toBeGreaterThanOrEqual(0.98);
    expect(drs.getState().lastDirection === 'hold' || drs.getState().lastDirection === 'up').toBe(true);
  });

  it('downgrades during a sustained freeze storm, then RECOVERS at the 30fps target', () => {
    const drs = new DynamicResolutionController();
    // Freeze storm: 12 seconds of repeated 300ms stalls (page-isn't-responding overload)
    runSession(12, () => 300, drs);
    expect(drs.getScale()).toBeLessThan(0.9);
    // Load clears: steady 30fps. Resolution must climb back toward maximum.
    runSession(150, () => 33, drs);
    expect(drs.getScale()).toBeGreaterThanOrEqual(0.98);
  });

  it('downgrades under sustained real overload (45ms frames) and recovers when load eases', () => {
    const drs = new DynamicResolutionController();
    runSession(60, () => 45, drs);
    expect(drs.getScale()).toBeLessThan(0.9);
    runSession(150, () => 32.5, drs);
    expect(drs.getScale()).toBeGreaterThanOrEqual(0.95);
  });

  it('auto-protection tiers recover after sustained stable 30fps gameplay', () => {
    const p = new AutoPerformanceProtector();
    // Freeze storm escalates tiers (page-freeze protection — must keep working)
    let t = 0;
    while (t < 12) { p.update(t, 400, 400, true); t += 0.4; }
    expect(p.getTier()).toBeGreaterThan(0);
    // Then 150s of perfectly steady 30fps must walk the tiers back down
    runSession(150, () => 33, p);
    expect(p.getTier()).toBe(0);
  });

  it('keeps escalating protection during sustained freezes (no regression of the freeze-blindness fix)', () => {
    const p = new AutoPerformanceProtector();
    let t = 0;
    while (t < 15) { p.update(t, 400, 400, true); t += 0.5; }
    expect(p.getTier()).toBeGreaterThan(0);
  });
});
