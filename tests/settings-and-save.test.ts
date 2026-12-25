// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import {
  applyPresetToSettings,
  DEFAULT_SETTINGS,
  GRAPHICS_PRESETS,
  resolveGraphicsConfig,
  sanitizeSettings,
} from '../src/game/settings';
import {
  createDefaultSaveData,
  computeCareerLevel,
  LEGACY_VEHICLE_ID_MAP,
  SAVE_STORAGE_KEY,
  SaveSystem,
  sanitizeSaveData,
  UPGRADE_DEFS,
} from '../src/game/saveSystem';
import { VEHICLE_SPECS, VEHICLE_MAP } from '../src/engine/vehicles';

const VALID_IDS = new Set(VEHICLE_SPECS.map((v) => v.id));

describe('Settings system', () => {
  it('provides complete distinct presets for low, medium, high, and ultra', () => {
    expect(GRAPHICS_PRESETS.low.shadowsEnabled).toBe(false);
    expect(GRAPHICS_PRESETS.high.shadowsEnabled).toBe(true);
    expect(GRAPHICS_PRESETS.ultra.viewDistance).toBeGreaterThan(GRAPHICS_PRESETS.high.viewDistance);
    expect(GRAPHICS_PRESETS.high.viewDistance).toBeGreaterThan(GRAPHICS_PRESETS.medium.viewDistance);
    expect(GRAPHICS_PRESETS.medium.viewDistance).toBeGreaterThan(GRAPHICS_PRESETS.low.viewDistance);
  });

  it('applies preset and resolves effective graphics config with adaptive scaling', () => {
    const low = applyPresetToSettings('low', DEFAULT_SETTINGS);
    expect(low.graphicsPreset).toBe('low');
    expect(low.shadowQuality).toBe('off');

    const resFull = resolveGraphicsConfig(DEFAULT_SETTINGS, 1.0);
    const resAdapted = resolveGraphicsConfig({ ...DEFAULT_SETTINGS, adaptiveQuality: true }, 0.75);
    expect(resAdapted.effectiveResolutionScale).toBeLessThan(resFull.effectiveResolutionScale);
  });

  it('sanitizes corrupted, out-of-range, or invalid settings safely', () => {
    const cleaned = sanitizeSettings({
      graphicsPreset: 'invalid' as unknown as 'low',
      resolutionScale: 99,
      masterVolume: -5,
      musicVolume: Number.NaN,
      speedUnit: 'knots' as unknown as 'kmh',
      transmission: 'automatic',
      steeringSensitivity: 2.5,
    });
    expect(['low', 'medium', 'high', 'ultra']).toContain(cleaned.graphicsPreset);
    expect(cleaned.resolutionScale).toBeLessThanOrEqual(1.25);
    expect(cleaned.masterVolume).toBe(0);
    expect(Number.isFinite(cleaned.musicVolume)).toBe(true);
    expect(cleaned.speedUnit).toBe('kmh');
    expect(cleaned.steeringSensitivity).toBeLessThanOrEqual(1.6);
  });
});

describe('SaveSystem v2, migration, corruption safety & gameplay loop', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('creates valid v2 default save data with starter vehicles and credits', () => {
    const save = createDefaultSaveData();
    expect(save.version).toBe(2);
    expect(save.credits).toBe(2400);
    expect(save.ownedVehicles).toContain('veloce_gt');
    expect(save.ownedVehicles).toContain('metro_sedan');
    expect(save.ownedVehicles).toContain('city_cab');
    expect(save.career.level).toBe(1);
  });

  it('migrates legacy v1 save data and maps legacy vehicle IDs', () => {
    localStorage.setItem(
      'battleworld_save',
      JSON.stringify({
        credits: 5500,
        ownedVehicles: ['ferrari_458', 'bmw_m4', 'nissan_r35'],
        equippedVehicleId: 'ferrari_corsa_blue',
      })
    );
    const sys = new SaveSystem(VEHICLE_SPECS.map((v) => v.id));
    expect(sys.state.credits).toBe(5500);
    expect(sys.isOwned('veloce_gt')).toBe(true);
    expect(sys.isOwned('bavaria_m4')).toBe(true);
    expect(sys.isOwned('kurogane_r35')).toBe(true);
    expect(sys.state.equippedVehicleId).toBe(LEGACY_VEHICLE_ID_MAP.ferrari_corsa_blue);
  });

  it('recovers cleanly from corrupted localStorage JSON and out-of-range fields', () => {
    localStorage.setItem(SAVE_STORAGE_KEY, '{corrupted json!!!');
    const sys = new SaveSystem(VEHICLE_SPECS.map((v) => v.id));
    expect(sys.lastLoadError).not.toBeNull();
    expect(sys.state.version).toBe(2);
    expect(sys.state.credits).toBe(2400);

    const sanitized = sanitizeSaveData(
      {
        credits: -9999,
        ownedVehicles: ['nonexistent_car', 123],
        equippedVehicleId: 'nonexistent_car',
        safePosition: { x: 999999, z: -999999, heading: Number.NaN, vehicleId: 'bad' },
      },
      VALID_IDS
    );
    expect(sanitized.credits).toBe(0);
    expect(sanitized.ownedVehicles).toContain('veloce_gt');
    expect(sanitized.equippedVehicleId).toBe('veloce_gt');
    expect(sanitized.safePosition?.x).toBe(650);
    expect(Number.isFinite(sanitized.safePosition?.heading)).toBe(true);
  });

  it('completes full playable loop: complete event -> earn CR/XP -> buy/upgrade car -> reload persists', () => {
    const sys = new SaveSystem(VEHICLE_SPECS.map((v) => v.id));
    const startCredits = sys.state.credits;

    // 1. Complete an event and earn reward
    sys.recordEventCompletion('aurora_grand_prix', {
      reward: 1400,
      xp: 350,
      timeSec: 58.4,
      grade: 'S',
    });
    expect(sys.state.credits).toBe(startCredits + 1400);
    expect(sys.state.career.eventRecords['aurora_grand_prix'].completed).toBe(true);
    expect(sys.state.career.eventRecords['aurora_grand_prix'].bestTimeSec).toBe(58.4);
    expect(sys.state.career.level).toBe(computeCareerLevel(350).level);

    // 2. Purchase dealership vehicle, equip, customize paint/wheels, and purchase upgrade
    const buyRes = sys.purchaseVehicle('bavaria_m4', VEHICLE_MAP.bavaria_m4.price);
    expect(buyRes.ok).toBe(true);
    expect(sys.isOwned('bavaria_m4')).toBe(true);
    expect(sys.equipVehicle('bavaria_m4')).toBe(true);
    expect(sys.setVehiclePaint('bavaria_m4', 0x00b4d8)).toBe(true);
    expect(sys.setVehicleWheels('bavaria_m4', 'gold')).toBe(true);

    const upgRes = sys.purchaseUpgrade('bavaria_m4', 'engine');
    expect(upgRes.ok).toBe(true);
    expect(upgRes.newLevel).toBe(1);

    // 3. Discover landmark & update safe position
    expect(sys.discoverLandmark('bayview-bridge', 250, 80)).toBe(true);
    expect(sys.discoverLandmark('bayview-bridge', 250, 80)).toBe(false); // idempotent
    sys.updateSafePosition(405, -155, 1.57, 'bavaria_m4');
    expect(sys.saveNow()).toBe(true);

    // 4. Fresh SaveSystem reloads everything from storage
    const reloaded = new SaveSystem(VEHICLE_SPECS.map((v) => v.id));
    expect(reloaded.state.equippedVehicleId).toBe('bavaria_m4');
    expect(reloaded.isOwned('bavaria_m4')).toBe(true);
    expect(reloaded.state.vehicleCustoms['bavaria_m4'].paintHex).toBe(0x00b4d8);
    expect(reloaded.state.vehicleCustoms['bavaria_m4'].wheelFinish).toBe('gold');
    expect(reloaded.state.vehicleCustoms['bavaria_m4'].upgrades.engine).toBe(1);
    expect(reloaded.state.career.discoveredLandmarks).toContain('bayview-bridge');
    expect(reloaded.state.safePosition?.x).toBe(405);

    // 5. Verify all upgrade definitions have 3 ascending positive costs
    for (const def of UPGRADE_DEFS) {
      expect(def.costs).toHaveLength(3);
      expect(def.costs[1]).toBeGreaterThan(def.costs[0]);
      expect(def.costs[2]).toBeGreaterThan(def.costs[1]);
    }

    // 6. Reset progress restores clean defaults
    reloaded.resetProgress();
    expect(reloaded.state.credits).toBe(2400);
    expect(reloaded.isOwned('bavaria_m4')).toBe(false);
  });
});
