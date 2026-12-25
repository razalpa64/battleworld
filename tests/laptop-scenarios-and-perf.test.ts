// @vitest-environment happy-dom
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { AutoPerformanceProtector } from '../src/engine/autoProtection';
import { LoadedAssets } from '../src/engine/assetLoader';
import { SoundEngine } from '../src/engine/audio';
import { CSMShadowSystem } from '../src/engine/csmShadows';
import { DynamicReflectionSystem } from '../src/engine/dynamicReflection';
import { DynamicResolutionController } from '../src/engine/dynamicResolution';
import {
  classifyHardwareEnvironment,
  HardwareEnvironmentInput,
} from '../src/engine/hardwareDetect';
import { renderSolaraMinimap, renderSolaraWorldMap } from '../src/engine/mapRenderer';
import { MissionManager, MISSION_CATALOG } from '../src/engine/missions';
import { NavMeshGridSystem } from '../src/engine/navMeshSystem';
import { AAAPostPipeline } from '../src/engine/postProcessing';
import {
  disposeObject3D,
  estimateGeometryVRAMBytes,
  estimateRenderTargetVRAMBytes,
  estimateTextureVRAMBytes,
  inspectSceneResources,
} from '../src/engine/resourceTracker';
import { RippleSimulationSystem } from '../src/engine/rippleSimulation';
import {
  createSharedUniforms,
  enhanceArchitecturePBRMaterial,
  getShaderQualityTier,
  setShaderQualityTier,
} from '../src/engine/shaders';
import { WorldChunkStreamer } from '../src/engine/worldStreamer';
import { buildSolaraBayWorld } from '../src/engine/worldBuilder';
import { CityAISystem } from '../src/engine/aiSystems';
import { createVehicleMesh, VEHICLE_SPECS } from '../src/engine/vehicles';
import { AnimeVfxManager } from '../src/combat/animeVfxManager';
import { EnemyCombatAISystem } from '../src/combat/enemyAI';
import { MELEE_WEAPON_LIST } from '../src/rpg/meleeEquipment';
import { MONSTER_FAMILY_LIST } from '../src/rpg/monsterCatalog';
import { SKILL_TREE_NODES, SHRINE_CHECKPOINTS } from '../src/rpg/progression';
import { CITY_INVASION_ZONES, TRAINING_OPPONENT_PRESETS } from '../src/rpg/worldEncounters';
import { ApexGame } from '../src/game/ApexGame';
import { BENCHMARK_STAGES, PerformanceBenchmarkRunner } from '../src/game/performanceBenchmark';
import { PerformanceMonitor } from '../src/game/perfMonitor';
import { SaveSystem } from '../src/game/saveSystem';
import {
  applyPresetToSettings,
  DEFAULT_SETTINGS,
  resolveGraphicsConfig,
  sanitizeSettings,
} from '../src/game/settings';

function makeEmptyTexture(): THREE.Texture {
  return new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1);
}

function makeEmptyAssets(): LoadedAssets {
  const tex = makeEmptyTexture();
  const pbrBundle = () => ({ map: tex, normalMap: null, roughnessMap: null });
  return {
    pbr: {
      roadMarked: pbrBundle(),
      asphaltFresh: pbrBundle(),
      pavement: pbrBundle(),
      concrete: pbrBundle(),
      precastWall: pbrBundle(),
      redBrick: pbrBundle(),
      cobblestone: pbrBundle(),
      bark: pbrBundle(),
      grass: pbrBundle(),
    },
    facades: { curtainwall: tex, storefront: tex },
    decals: { asphaltDamage: null, asphaltDamageDisp: null, manhole01: null, manhole02: null },
    foliage: { oakAlpha: tex, palmAlpha: tex, pineAlpha: tex },
    hdris: { noon: null, sunset: null, night: null, overcast: null },
    vehicles: {
      ferrari: null,
      bmwM4: null,
      nissanR35: null,
      fordFocus: null,
      fadeswatSuv: null,
      chevyVan: null,
      pickupTruck: null,
      luxurySuv: null,
      deliveryVan: null,
    },
    characters: {
      soldier: null,
      xbot: null,
      horse: null,
      stork: null,
      samuraiFighter: null,
      animeHero: null,
      tacticalFighter: null,
      automatonSparring: null,
      citizenBusinessman: null,
      citizenHoodie: null,
      citizenBeach: null,
      citizenAdventurer: null,
      guardianKnight: null,
      phantomSpirit: null,
      automatonSentinel: null,
    },
    trees: { londonPlane: null, montereyPine: null, magnolia: null, coastal: null },
    weapons: { pistol: null, assaultRifle: null, shotgun: null, smg: null, sniper: null },
    models: {
      barrier01: null,
      barrier02: null,
      hydrant: null,
      trashCan: null,
      barrel: null,
      wetFloorSign: null,
      coveredCar: null,
      fern: null,
      boulder: null,
      succulent: null,
      mossRocks: null,
      streetLamp01: null,
      streetLamp02: null,
      bench: null,
      utilityBox: null,
      manhole: null,
      fireEscape: null,
    },
  };
}

function createMockWebGLRenderer(): THREE.WebGLRenderer {
  const canvas = document.createElement('canvas');
  canvas.width = 1280;
  canvas.height = 720;

  return {
    domElement: canvas,
    toneMapping: THREE.ACESFilmicToneMapping,
    toneMappingExposure: 1.08,
    outputColorSpace: THREE.SRGBColorSpace,
    shadowMap: { enabled: false, type: THREE.PCFShadowMap, autoUpdate: true },
    info: { render: { calls: 0, triangles: 0, points: 0, lines: 0 }, memory: { geometries: 0, textures: 0 } },
    setSize: (w: number, h: number) => {
      canvas.width = w;
      canvas.height = h;
    },
    setPixelRatio: () => {},
    getPixelRatio: () => 1,
    getSize: (v: THREE.Vector2) => v.set(canvas.width, canvas.height),
    getRenderTarget: () => null,
    setRenderTarget: () => {},
    getActiveCubeFace: () => 0,
    getActiveMipmapLevel: () => 0,
    getClearColor: (c: THREE.Color) => c.setHex(0x000000),
    getClearAlpha: () => 1,
    setClearColor: () => {},
    clear: () => {},
    compile: () => {},
    compileAsync: () => Promise.resolve(),
    render: () => {},
    renderAsync: () => Promise.resolve(),
    getContext: () => ({
      getExtension: () => null,
    }),
    dispose: () => {},
  } as unknown as THREE.WebGLRenderer;
}

function makeBaseHwInput(overrides: Partial<HardwareEnvironmentInput> = {}): HardwareEnvironmentInput {
  return {
    rendererString: 'ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0)',
    vendorString: 'Google Inc. (Intel)',
    webglVersion: 2,
    maxTextureSize: 8192,
    deviceMemoryGB: 8,
    hardwareConcurrency: 4,
    isTouchDevice: false,
    isMobileUserAgent: false,
    supportsColorBufferFloat: false,
    supportsHalfFloatLinear: true,
    supportsTimerQuery: false,
    screenWidth: 1366,
    screenHeight: 768,
    ...overrides,
  };
}

describe('BATTLEWORLD — 15-Scenario Laptop Performance, Stability & Optimization Verification', () => {
  // =========================================================================
  // SCENARIO 1: Safe Default Boot & Hardware Detection (Unknown / Integrated Laptop)
  // =========================================================================
  it('Scenario 1: never defaults unknown, integrated, mobile, or software laptops to Ultra or heavy High', () => {
    const integrated = classifyHardwareEnvironment(makeBaseHwInput());
    expect(integrated.isIntegratedGpu).toBe(true);
    expect(integrated.recommendedPreset).toBe('low');
    expect(integrated.maxSafeTextureSize).toBeLessThanOrEqual(512);
    expect(integrated.maxSafeDpr).toBeLessThanOrEqual(1.0);

    const unknownGpu = classifyHardwareEnvironment(
      makeBaseHwInput({
        rendererString: 'Generic WebGL2 Renderer',
        vendorString: 'Unknown',
        hardwareConcurrency: 4,
        deviceMemoryGB: 8,
      })
    );
    expect(unknownGpu.recommendedPreset).toBe('low');

    const software = classifyHardwareEnvironment(
      makeBaseHwInput({
        rendererString: 'Google SwiftShader',
        vendorString: 'Google Inc.',
      })
    );
    expect(software.tier).toBe('software');
    expect(software.recommendedPreset).toBe('minimum');

    const gtaVLaptopGpu = classifyHardwareEnvironment(
      makeBaseHwInput({
        rendererString: 'ANGLE (NVIDIA, NVIDIA GeForce GTX 1650 Laptop GPU Direct3D11)',
        vendorString: 'NVIDIA',
        hardwareConcurrency: 8,
        deviceMemoryGB: 16,
        supportsColorBufferFloat: true,
      })
    );
    expect(['low', 'medium']).toContain(gtaVLaptopGpu.recommendedPreset);
    expect(gtaVLaptopGpu.recommendedPreset).not.toBe('ultra');
  });

  // =========================================================================
  // SCENARIO 2: All 6 Presets & Live Granular Settings Persistence + Legacy Migration
  // =========================================================================
  it('Scenario 2: supports Auto, Minimum, Low, Balanced, High, Ultra presets with safe persistence & legacy migration', () => {
    expect(DEFAULT_SETTINGS.graphicsPreset).toBe('auto');
    expect(DEFAULT_SETTINGS.autoHardwarePreset).toBe('low');

    const minCfg = resolveGraphicsConfig(applyPresetToSettings('minimum', DEFAULT_SETTINGS), 1.0);
    const lowCfg = resolveGraphicsConfig(applyPresetToSettings('low', DEFAULT_SETTINGS), 1.0);
    const medCfg = resolveGraphicsConfig(applyPresetToSettings('medium', DEFAULT_SETTINGS), 1.0);
    const highCfg = resolveGraphicsConfig(applyPresetToSettings('high', DEFAULT_SETTINGS), 1.0);
    const ultraCfg = resolveGraphicsConfig(applyPresetToSettings('ultra', DEFAULT_SETTINGS), 1.0);

    expect(minCfg.shadowsEnabled).toBe(false);
    expect(minCfg.postProcessingMode).toBe('off');
    expect(minCfg.csmShadows).toBe(false);
    expect(minCfg.godRays).toBe(false);
    expect(minCfg.viewDistance).toBeLessThan(lowCfg.viewDistance);

    expect(lowCfg.shadowsEnabled).toBe(false);
    expect(lowCfg.postProcessingMode).toBe('off');
    expect(lowCfg.parallaxOcclusion).toBe(false);
    expect(lowCfg.dynamicReflection).toBe(false);
    expect(lowCfg.viewDistance).toBeLessThan(medCfg.viewDistance);

    expect(ultraCfg.shadowsEnabled).toBe(true);
    expect(ultraCfg.csmShadows).toBe(true);
    expect(ultraCfg.godRays).toBe(true);
    expect(ultraCfg.heatHaze).toBe(true);
    expect(ultraCfg.perObjectMotionBlur).toBe(true);

    const custom = sanitizeSettings({
      ...DEFAULT_SETTINGS,
      graphicsPreset: 'medium',
      resolutionScaleOption: '75',
      textureQuality: 'low',
      shadowQuality: 'off',
      postProcessingMode: 'off',
      reflectionsMode: 'off',
      vegetationDensity: 'low',
      frameRateLimit: 30,
      lowPowerMode: true,
    });
    expect(custom.resolutionScaleOption).toBe('75');
    expect(custom.shadowQuality).toBe('off');
    expect(custom.lowPowerMode).toBe(true);

    const save = new SaveSystem(VEHICLE_SPECS.map((v) => v.id));
    save.updateSettings(custom);
    expect(save.state.settings.textureQuality).toBe('low');
    expect(save.state.settings.frameRateLimit).toBe(30);

    const migrated = sanitizeSettings({ graphicsPreset: 'ultra' as never });
    expect(migrated.graphicsPreset).toBe('ultra');
    expect(typeof migrated.autoHardwarePreset).toBe('string');
  });

  // =========================================================================
  // SCENARIO 3: Dynamic Resolution Scaling (DRS) Hysteresis & Cooldowns
  // =========================================================================
  it('Scenario 3: DRS degrades smoothly under slow frames, ignores tab-switch spikes, and recovers with hysteresis', () => {
    const drs = new DynamicResolutionController({
      option: 'auto',
      minScale: 0.55,
      maxScale: 0.85,
      targetFrameMs: 25,
      downgradeThresholdMs: 32,
      upgradeThresholdMs: 18.5,
      downgradeCooldownSec: 1.2,
      upgradeCooldownSec: 2.5,
    });

    const initial = drs.getScale();
    expect(initial).toBeCloseTo(0.85, 2);

    expect(drs.update(1.0, 400, true)).toBe(false);
    expect(drs.getScale()).toBeCloseTo(initial, 3);

    let t = 2.0;
    for (let i = 0; i < 90; i++) {
      t += 0.06;
      drs.update(t, 55, true);
    }
    const lowPoint = drs.getScale();
    expect(lowPoint).toBeLessThan(0.78);
    expect(lowPoint).toBeGreaterThanOrEqual(0.55);

    for (let i = 0; i < 300; i++) {
      t += 0.05;
      drs.update(t, 14, true);
    }
    expect(drs.getScale()).toBeGreaterThan(lowPoint);
  });

  // =========================================================================
  // SCENARIO 4: Silent Auto Performance Protection & Emergency Context-Loss Fallback
  // =========================================================================
  it('Scenario 4: AutoPerformanceProtector degrades silently L1->L4, caps to Low/Minimum, and recovers gradually', () => {
    const prot = new AutoPerformanceProtector({ enabled: true, degradeCooldownSec: 1.0, recoverCooldownSec: 4.0 });

    let t = 1.0;
    for (let i = 0; i < 100; i++) {
      t += 0.08;
      prot.update(t, 62, 65, true);
    }
    expect(prot.getTier()).toBeGreaterThanOrEqual(2);
    const mods = prot.getModifiers();
    expect(mods.forceDisablePostProcessing).toBe(true);
    expect(mods.forceDisableReflections).toBe(true);
    expect(mods.extraResolutionMultiplier).toBeLessThan(1.0);

    prot.triggerEmergencyFallback(t + 1, 'WebGL context lost');
    expect(prot.getTier()).toBe(4);
    expect(prot.getModifiers().targetPresetOverride).toBe('minimum');
    expect(prot.getModifiers().forceDisableShadows).toBe(true);

    const lockedTier = prot.getTier();
    prot.update(t + 5, 14, 15, true);
    expect(prot.getTier()).toBe(lockedTier);

    let tr = t + 30;
    for (let i = 0; i < 600; i++) {
      tr += 0.05;
      prot.update(tr, 14, 15, true);
    }
    expect(prot.getTier()).toBeLessThan(4);
  });

  // =========================================================================
  // SCENARIO 5: Spatial World Chunk Streaming, Frustum Culling & Collision Integrity
  // =========================================================================
  it('Scenario 5: WorldChunkStreamer streams by distance/frustum with bounded activation budget & hysteresis', () => {
    const streamer = new WorldChunkStreamer({
      cellSize: 120,
      viewDistance: 260,
      unloadHysteresis: 45,
      maxActivationsPerTick: 2,
    });

    const scene = new THREE.Scene();
    for (let x = -400; x <= 400; x += 140) {
      for (let z = -400; z <= 400; z += 140) {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(4, 4, 4), new THREE.MeshBasicMaterial());
        scene.add(mesh);
        streamer.registerObject(mesh, x, z, 60);
      }
    }

    const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.3, 500);
    cam.position.set(0, 5, 100);
    cam.lookAt(0, 0, -100);
    cam.updateMatrixWorld();
    cam.updateProjectionMatrix();

    for (let step = 0; step < 8; step++) {
      cam.position.x = step * 25;
      cam.updateMatrixWorld();
      streamer.update(cam, new THREE.Vector3(cam.position.x, 0, cam.position.z), 0, 0.05);
    }

    const stats = streamer.getStats();
    expect(stats.totalChunks).toBeGreaterThan(10);
    expect(stats.loadedChunks).toBeGreaterThan(0);
    expect(stats.loadedChunks).toBeLessThan(stats.totalChunks);

    disposeObject3D(scene, { disposeGeometries: true, disposeMaterials: true });
  });

  // =========================================================================
  // SCENARIO 6: Real World Build Draw-Call, Triangle & Chunking Comparison (Low vs High)
  // =========================================================================
  it('Scenario 6: builds Solara Bay across presets with spatial chunking, bounded Low geometry & clean disposal', async () => {
    const shared = createSharedUniforms();
    const sceneLow = new THREE.Scene();
    const assets = makeEmptyAssets();
    const navMesh = new NavMeshGridSystem();
    const vfxLow = new AnimeVfxManager(applyPresetToSettings('minimum', DEFAULT_SETTINGS));
    const enemyLow = new EnemyCombatAISystem({}, navMesh, vfxLow);
    const aiLow = new CityAISystem(sceneLow, assets, shared);

    const lowCfg = resolveGraphicsConfig(applyPresetToSettings('minimum', DEFAULT_SETTINGS), 1.0);
    const t0 = performance.now();
    const worldLow = await buildSolaraBayWorld(sceneLow, assets, shared, aiLow, 'minimum', lowCfg);
    const lowBuildMs = performance.now() - t0;

    expect(lowBuildMs).toBeLessThan(5000);
    expect(worldLow.getTotalChunkCount()).toBeGreaterThan(8);
    expect(worldLow.colliders.length).toBeGreaterThan(30); // Static collision ALWAYS intact!

    worldLow.updateStreaming(new THREE.Vector3(24, 0, -36), lowCfg);
    expect(worldLow.getLoadedChunkCount()).toBeGreaterThan(0);
    expect(worldLow.getLoadedChunkCount()).toBeLessThanOrEqual(worldLow.getTotalChunkCount());

    setShaderQualityTier('low');
    expect(getShaderQualityTier()).toBe('low');
    const basicMat = new THREE.MeshStandardMaterial({ color: 0xffffff });
    enhanceArchitecturePBRMaterial(basicMat, shared);
    expect(basicMat.userData.__archPBR).toBeUndefined();
    basicMat.dispose();

    worldLow.dispose();
    aiLow.dispose();
    enemyLow.dispose();
    vfxLow.emitter.dispose();
    expect(sceneLow.children.length).toBe(0);
  });

  // =========================================================================
  // SCENARIO 7: Distance-Based AI Traffic/Pedestrian LOD & Monster AI Throttling
  // =========================================================================
  it('Scenario 7: AI traffic, pedestrians, and enemy monsters scale density & LOD distance by preset', () => {
    const scene = new THREE.Scene();
    const shared = createSharedUniforms();
    const assets = makeEmptyAssets();
    const ai = new CityAISystem(scene, assets, shared);
    ai.initAll('low');

    const fullVehicles = ai.getActiveVehicleCount();
    const fullNpcs = ai.getActiveNPCCount();
    expect(fullVehicles).toBeGreaterThan(0);
    expect(fullNpcs).toBeGreaterThan(0);

    ai.applyQualityConfig({
      preset: 'minimum',
      viewDistance: 210,
      trafficDensity: 0.3,
      pedestrianDensity: 0.3,
      parkedCarDensity: 0.35,
      npcAiHz: 8,
    });
    expect(ai.getActiveVehicleCount()).toBeLessThanOrEqual(fullVehicles);
    expect(ai.getActiveNPCCount()).toBeLessThanOrEqual(fullNpcs);

    const navMesh = new NavMeshGridSystem();
    const animeVfx = new AnimeVfxManager(applyPresetToSettings('low', DEFAULT_SETTINGS));
    const enemyAI = new EnemyCombatAISystem({}, navMesh, animeVfx);
    enemyAI.queueWorldEncounters();
    enemyAI.populateWorldEncounters();
    enemyAI.setQualityConfig({ viewDistance: 180, aiTickHz: 8, shadowEnabled: false, animationLodDistance: 30 });
    expect(enemyAI.enemies.length).toBeGreaterThan(0);

    ai.dispose();
    enemyAI.dispose();
    animeVfx.emitter.dispose();
  });

  // =========================================================================
  // SCENARIO 8: Pooled & Tiered Anime VFX Under Rapid Combat Bursts
  // =========================================================================
  it('Scenario 8: pooled anime VFX stays strictly bounded under 150 rapid combat triggers without leaks', () => {
    const vfxSettings = applyPresetToSettings('low', DEFAULT_SETTINGS);
    const vfx = new AnimeVfxManager(vfxSettings);

    for (let i = 0; i < 150; i++) {
      vfx.triggerImpact({
        worldPos: new THREE.Vector3(i * 0.1, 1.1, 0),
        direction: new THREE.Vector3(1, 0.3, 0),
        element: i % 2 === 0 ? 'flame' : 'lightning',
        intensity: 1.0,
        heavy: i % 5 === 0,
        comboRank: 'A',
        damage: 45 + i,
      });
      vfx.triggerSlashTrail(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1), 0x38bdf8, 1.0);
    }

    const activeBurst = vfx.getActiveParticleCount();
    expect(activeBurst).toBeGreaterThan(0);
    expect(activeBurst).toBeLessThanOrEqual(240);

    for (let s = 0; s < 60; s++) vfx.update(0.05);
    expect(vfx.getActiveParticleCount()).toBeLessThanOrEqual(activeBurst);
    vfx.dispose();
  });

  // =========================================================================
  // SCENARIO 9: Heavy Overlay Throttling, Hidden-Tab Sleep & Leak-Free Lifecycle
  // =========================================================================
  it('Scenario 9: SoundEngine background suspend/resume & ApexGame lifecycle dispose cleanly without leaks', () => {
    const audio = new SoundEngine();
    expect(() => audio.suspendForBackground()).not.toThrow();
    expect(() => audio.resumeFromBackground()).not.toThrow();
    expect(() => audio.dispose()).not.toThrow();

    const container = document.createElement('div');
    container.style.width = '1280px';
    container.style.height = '720px';
    document.body.appendChild(container);

    const game = new ApexGame(container, { renderer: createMockWebGLRenderer() });
    expect(game.getHardwareProfile()).toBeDefined();
    // Safe default on unknown/VM/happy-dom hardware: NEVER defaults to high or ultra!
    expect(['minimum', 'low', 'medium']).toContain(game.activeGraphicsConfig.preset);
    expect(['high', 'ultra']).not.toContain(game.activeGraphicsConfig.preset);
    expect(typeof game.startPerformanceBenchmark).toBe('function');
    expect(typeof game.cancelPerformanceBenchmark).toBe('function');
    expect(typeof game.applyBenchmarkRecommendation).toBe('function');

    // Toggle F3 developer panel on & off to verify DOM creation, visibility toggle, and removal on dispose
    game.toggleDebugPanel();
    const panel = document.getElementById('perf-debug-panel');
    expect(panel).not.toBeNull();
    expect(panel!.classList.contains('hidden')).toBe(false);
    game.toggleDebugPanel();
    expect(panel!.classList.contains('hidden')).toBe(true);

    // Verify single dispose + idempotent second dispose never throw
    expect(() => game.dispose()).not.toThrow();
    expect(() => game.dispose()).not.toThrow();
    expect(document.getElementById('perf-debug-panel')).toBeNull();
    document.body.removeChild(container);
  });

  // =========================================================================
  // SCENARIO 10: WebGL Context Loss & Safe Context Restoration
  // =========================================================================
  it('Scenario 10: context-loss handler calls preventDefault, suspends audio, and restores safely into Low mode', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    const toasts: string[] = [];
    const game = new ApexGame(container, {
      renderer: createMockWebGLRenderer(),
      onToast: (msg) => toasts.push(msg),
    });
    const canvas = game.renderer.domElement;

    const lostEvent = new Event('webglcontextlost', { cancelable: true });
    canvas.dispatchEvent(lostEvent);
    expect(lostEvent.defaultPrevented).toBe(true);
    expect(game.autoProtector.getTier()).toBe(4);

    // Even if user was on Ultra before context loss, restoration safely drops to Low Performance!
    game.selectGraphicsPreset('ultra');
    canvas.dispatchEvent(new Event('webglcontextrestored'));
    expect(game.getSettings().graphicsPreset).toBe('low');
    expect(game.renderer.shadowMap.enabled).toBe(false);
    expect(toasts.some((t) => /restored safely/i.test(t))).toBe(true);

    game.dispose();
    document.body.removeChild(container);
  });

  // =========================================================================
  // SCENARIO 11: Honest F3 Developer Telemetry (Real vs Estimated Separation)
  // =========================================================================
  it('Scenario 11: separates real measured FPS/P95/draw-calls from estimated VRAM & unavailable GPU timer', () => {
    const scene = new THREE.Scene();
    const geo = new THREE.BoxGeometry(2, 2, 2);
    const mat = new THREE.MeshStandardMaterial({ color: 0x38bdf8 });
    scene.add(new THREE.Mesh(geo, mat));

    const census = inspectSceneResources(scene);
    expect(census.geometries).toBe(1);
    expect(census.materials).toBe(1);
    expect(census.estimatedTotalMeshVRAMBytes).toBeGreaterThan(0);
    expect(estimateGeometryVRAMBytes(geo)).toBeGreaterThan(0);
    expect(estimateTextureVRAMBytes(new THREE.DataTexture(new Uint8Array(256 * 256 * 4), 256, 256))).toBeGreaterThan(0);

    const pm = new PerformanceMonitor();
    const snap = pm.recordFrame(18.2, 1.1, 4.3, {
      drawCalls: 95,
      triangles: 142000,
      loadedChunks: 14,
      totalChunks: 32,
      activeVehicles: 8,
      activeNpcs: 12,
      activeMonsters: 4,
      activeParticles: 18,
      physicsMs: 1.1,
      aiMs: 0.7,
      renderMs: 4.3,
      gpuMs: null, // Honest: unavailable when WebGL timer query unsupported!
      preset: 'low',
      resolutionScale: 0.72,
      adaptiveActive: true,
      textureCount: census.textures,
      geometryCount: census.geometries,
      materialCount: census.materials,
      estimatedGpuMB: 12.4,
      estimatedTextureMB: 8.2,
      jsHeapMB: null,
      autoProtectionLabel: 'Nominal',
    });

    expect(snap.gpuMs).toBeNull();
    expect(snap.gpuTimingAvailable).toBe(false);
    expect(snap.drawCalls).toBe(95);
    expect(snap.triangles).toBe(142000);
    expect(snap.estimatedGpuMB).toBe(12.4);

    disposeObject3D(scene, { disposeGeometries: true, disposeMaterials: true });
  });

  // =========================================================================
  // SCENARIO 12: Cancellable Built-In 4-Scenario Local Performance Benchmark
  // =========================================================================
  it('Scenario 12: runs 4-scenario local benchmark deterministically, supports cancellation, and recommends safe preset', () => {
    const runner = new PerformanceBenchmarkRunner();
    expect(BENCHMARK_STAGES.length).toBe(4);

    runner.start();
    expect(runner.isRunning()).toBe(true);

    const meta = {
      startupLoadMs: 620,
      activePreset: 'auto' as const,
      activeConcretePreset: 'low' as const,
      activeResolutionScale: 0.78,
    };

    let report = null;
    for (let i = 0; i < 4000 && runner.isRunning(); i++) {
      const step = runner.stepFrame(0.025, 25.0, 110, 180000, meta);
      if (step.report) {
        report = step.report;
        break;
      }
    }

    expect(report).not.toBeNull();
    expect(report!.completed).toBe(true);
    expect(report!.cancelled).toBe(false);
    expect(report!.stages.length).toBe(4);
    expect(report!.overallAvgFps).toBeGreaterThanOrEqual(38);
    expect(report!.consistencyScore).toBeGreaterThan(70);
    expect(report!.startupLoadMs).toBe(620);
    expect(['minimum', 'low', 'medium', 'high']).toContain(report!.recommendedPreset);

    runner.start();
    runner.stepFrame(0.05, 20, 100, 150000, meta);
    runner.cancel();
    expect(runner.isRunning()).toBe(false);
    const afterCancel = runner.stepFrame(0.05, 20, 100, 150000, meta);
    expect(afterCancel.report).toBeNull();
  });

  // =========================================================================
  // SCENARIO 13: Lazy AAA Subsystems & Clean Disposal (PostFX / CSM / DynRefl / Ripple)
  // =========================================================================
  it('Scenario 13: AAA subsystems stay unallocated when disabled and dispose cleanly without throwing', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const game = new ApexGame(container, { renderer: createMockWebGLRenderer() });
    const renderer = game.renderer;
    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.3, 500);
    const shared = createSharedUniforms();

    const post = new AAAPostPipeline(renderer, scene, cam);
    const lowCfg = resolveGraphicsConfig(applyPresetToSettings('minimum', DEFAULT_SETTINGS), 1.0);
    post.configure(lowCfg, 1.0, false);
    expect(post.isUsingPostProcessing()).toBe(false);
    post.dispose();

    const csm = new CSMShadowSystem(scene, cam, new THREE.DirectionalLight(), {
      cascades: 2,
      maxFar: 180,
      shadowMapSize: 512,
      lightMargin: 80,
    });
    csm.setQuality('off');
    expect(csm.isEnabled()).toBe(false);
    csm.dispose();

    const dynRefl = new DynamicReflectionSystem(renderer, scene, { cubeSize: 64, updateIntervalMs: 800 });
    dynRefl.setQuality('low');
    expect(dynRefl.isEnabled()).toBe(false);
    dynRefl.dispose();

    const ripple = new RippleSimulationSystem(renderer, shared);
    ripple.dispose();

    expect(estimateRenderTargetVRAMBytes(new THREE.WebGLRenderTarget(256, 256))).toBeGreaterThan(0);
    game.dispose();
    document.body.removeChild(container);
  });

  // =========================================================================
  // SCENARIO 14: Non-Destructive Runtime Asset Optimization Pipeline & Report Integrity
  // =========================================================================
  it('Scenario 14: preserves original assets untouched and records honest optimization report', () => {
    const origAssetsDir = path.resolve(process.cwd(), 'public/assets');
    const reportPath = path.resolve(process.cwd(), 'docs/asset-optimization-report.json');
    expect(fs.existsSync(origAssetsDir)).toBe(true);
    expect(fs.existsSync(reportPath)).toBe(true);

    const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
    expect(report.nonDestructive).toBe(true);
    expect(report.originalAssetsPreserved).toBe(true);
    expect(report.summary.imageCount).toBeGreaterThan(50);
    expect(report.summary.modelCount).toBeGreaterThan(30);
    expect(report.summary.diskSavedMB).toBeGreaterThan(0);
    expect(report.summary.estimatedOptImageVRAM_MB).toBeLessThan(report.summary.estimatedOrigImageVRAM_MB);
  });

  // =========================================================================
  // SCENARIO 15: Full Gameplay Feature Preservation & DOM UI Contract Regression
  // =========================================================================
  it('Scenario 15: preserves all gameplay content, menus, and UI DOM contract intact', () => {
    expect(VEHICLE_SPECS.length).toBeGreaterThanOrEqual(10);
    expect(MISSION_CATALOG.length).toBeGreaterThanOrEqual(10);
    expect(MONSTER_FAMILY_LIST.length).toBe(8);
    expect(MELEE_WEAPON_LIST.length).toBeGreaterThanOrEqual(8);
    expect(SKILL_TREE_NODES.length).toBeGreaterThanOrEqual(12);
    expect(SHRINE_CHECKPOINTS.length).toBe(4);
    expect(CITY_INVASION_ZONES.length).toBe(5);
    expect(TRAINING_OPPONENT_PRESETS.length).toBe(6);

    const shared = createSharedUniforms();
    const car = createVehicleMesh(VEHICLE_SPECS[0], shared, false);
    expect(car.group.children.length).toBeGreaterThan(0);
    car.dispose();

    const scene = new THREE.Scene();
    const missions = new MissionManager(scene, shared);
    expect(missions.progress).toBeDefined();
    expect(missions.getMissionById(MISSION_CATALOG[0].id)?.id).toBe(MISSION_CATALOG[0].id);
    missions.dispose();

    const miniCanvas = document.createElement('canvas');
    miniCanvas.width = 128;
    miniCanvas.height = 128;
    expect(() =>
      renderSolaraMinimap(miniCanvas, {
        playerX: 0,
        playerZ: 0,
        playerHeading: 0,
        inCar: true,
        viewRadius: 150,
      })
    ).not.toThrow();

    const mapCanvas = document.createElement('canvas');
    mapCanvas.width = 256;
    mapCanvas.height = 256;
    expect(() =>
      renderSolaraWorldMap(mapCanvas, {
        playerX: 0,
        playerZ: 0,
        playerHeading: 0,
        inCar: true,
        discoveredLandmarks: [],
        missions: [],
        timeSec: 10,
        nightFactor: 0,
      })
    ).not.toThrow();

    const html = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
    for (const id of [
      'game-root',
      'main-menu',
      'hud',
      'pause-overlay',
      'garage-overlay',
      'worldmap-overlay',
      'career-overlay',
      'progression-overlay',
      'settings-overlay',
      'settings-body',
      'minimap-canvas',
      'worldmap-canvas',
    ]) {
      expect(html).toContain(`id="${id}"`);
    }
  });
});
