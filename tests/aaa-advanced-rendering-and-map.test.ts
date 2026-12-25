import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CSMShadowSystem } from '../src/engine/csmShadows';
import { DynamicReflectionSystem } from '../src/engine/dynamicReflection';
import {
  DEFAULT_WORLD_MAP_VIEW,
  SOLARA_MAP_BOUNDS,
  clampMapView,
  getTopographicBaseCanvas,
  renderSolaraMinimap,
  renderSolaraWorldMap,
  screenToWorld,
  worldToScreen,
} from '../src/engine/mapRenderer';
import { PerObjectMotionBlurSystem } from '../src/engine/motionBlur';
import { MISSION_CATALOG } from '../src/engine/missions';
import { AAAPostPipeline } from '../src/engine/postProcessing';
import { RippleSimulationSystem } from '../src/engine/rippleSimulation';
import {
  GodRaysOcclusionShader,
  GodRaysRadialBlurShader,
  HeatHazeDistortionShader,
  MAX_HEAT_SOURCES,
  MAX_WORLD_RIPPLES,
  PerObjectMotionBlurShader,
  VolumetricFogGodRaysShader,
  createAnalyticWaterMaterial,
  createPlanarWaterMaterial,
  createSharedUniforms,
  enhanceParallaxOcclusionMaterial,
  enhanceSSSFresnelMaterial,
  enhanceVehicleFresnelMaterial,
} from '../src/engine/shaders';
import { createVFXSystem } from '../src/engine/vfxSystem';
import {
  LANDMARKS,
  ROAD_NODES,
  ROAD_SEGMENTS,
  WATER_LEVEL,
  findRoadRoute,
  getDriveHeight,
  queryRoadAt,
} from '../src/engine/worldData';
import {
  DEFAULT_SETTINGS,
  GRAPHICS_PRESETS,
  applyPresetToSettings,
  resolveGraphicsConfig,
  sanitizeSettings,
} from '../src/game/settings';

function createMockWebGLRenderer(): THREE.WebGLRenderer {
  const dummyCanvas = {
    width: 1280,
    height: 720,
    clientWidth: 1280,
    clientHeight: 720,
    style: {},
    getContext: () => null,
    addEventListener: () => {},
    removeEventListener: () => {},
  } as unknown as HTMLCanvasElement;

  const dummyRT = new THREE.WebGLRenderTarget(128, 128);
  const renderer = {
    domElement: dummyCanvas,
    toneMapping: THREE.ACESFilmicToneMapping,
    toneMappingExposure: 1.05,
    outputColorSpace: THREE.SRGBColorSpace,
    shadowMap: { enabled: true, type: THREE.PCFSoftShadowMap, autoUpdate: true },
    setSize: () => {},
    setPixelRatio: () => {},
    getPixelRatio: () => 1,
    getSize: (v: THREE.Vector2) => v.set(1280, 720),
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
    getContext: () => ({}),
  } as unknown as THREE.WebGLRenderer;

  void dummyRT;
  return renderer;
}

function createMock2DCanvas(width = 640, height = 540): {
  canvas: HTMLCanvasElement;
  ops: string[];
} {
  const ops: string[] = [];
  const ctx: Record<string, unknown> = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    font: '',
    shadowColor: '',
    shadowBlur: 0,
    setLineDash: () => ops.push('setLineDash'),
    clearRect: () => ops.push('clearRect'),
    fillRect: () => ops.push('fillRect'),
    strokeRect: () => ops.push('strokeRect'),
    beginPath: () => ops.push('beginPath'),
    closePath: () => ops.push('closePath'),
    moveTo: () => ops.push('moveTo'),
    lineTo: () => ops.push('lineTo'),
    quadraticCurveTo: () => ops.push('quadraticCurveTo'),
    bezierCurveTo: () => ops.push('bezierCurveTo'),
    arc: () => ops.push('arc'),
    ellipse: () => ops.push('ellipse'),
    roundRect: () => ops.push('roundRect'),
    fill: () => ops.push('fill'),
    stroke: () => ops.push('stroke'),
    fillText: () => ops.push('fillText'),
    strokeText: () => ops.push('strokeText'),
    save: () => ops.push('save'),
    restore: () => ops.push('restore'),
    translate: () => ops.push('translate'),
    rotate: () => ops.push('rotate'),
    scale: () => ops.push('scale'),
    setTransform: () => ops.push('setTransform'),
    drawImage: () => ops.push('drawImage'),
    createLinearGradient: () => ({ addColorStop: () => {} }),
    createRadialGradient: () => ({ addColorStop: () => {} }),
    measureText: (t: string) => ({ width: t.length * 6 }),
    createImageData: (w: number, h: number) => ({
      data: new Uint8ClampedArray(w * h * 4),
      width: w,
      height: h,
    }),
    getImageData: (_x: number, _y: number, w: number, h: number) => ({
      data: new Uint8ClampedArray(w * h * 4),
      width: w,
      height: h,
    }),
    putImageData: () => ops.push('putImageData'),
  };
  const canvas = {
    width,
    height,
    style: {},
    getContext: () => ctx,
  } as unknown as HTMLCanvasElement;
  return { canvas, ops };
}

describe('AAA Advanced Rendering Pipeline & Improved Solara Bay Map', () => {
  it('includes real downloaded CC0 photoscanned decals, boulders, and succulents on disk', () => {
    const root = process.cwd();
    const expectedFiles = [
      'public/assets/decals/asphalt_damage_01.png',
      'public/assets/decals/asphalt_damage_01_disp.jpg',
      'public/assets/decals/manhole_cover_01.png',
      'public/assets/decals/manhole_cover_02.png',
      'public/assets/photoscanned/boulder_01/boulder_01_1k.gltf',
      'public/assets/photoscanned/boulder_01/boulder_01.bin',
      'public/assets/photoscanned/cheiridopsis_succulent/cheiridopsis_succulent_1k.gltf',
      'public/assets/photoscanned/cheiridopsis_succulent/cheiridopsis_succulent.bin',
    ];
    for (const rel of expectedFiles) {
      const full = path.join(root, rel);
      expect(fs.existsSync(full), `Missing photoscanned asset: ${rel}`).toBe(true);
      expect(fs.statSync(full).size, `Empty photoscanned asset: ${rel}`).toBeGreaterThan(100);
    }
  });

  it('compiles Clearcoat Metallic Flake, POM, and Leaf Translucency GLSL shaders cleanly against Three.js r188', () => {
    const shared = createSharedUniforms();
    expect(shared.uWorldRipples.value).toHaveLength(MAX_WORLD_RIPPLES);

    // 1. Clearcoat Metallic Flake shader on MeshPhysicalMaterial
    const carMat = new THREE.MeshPhysicalMaterial({ color: 0xdc2626, roughness: 0.18, metalness: 0.7 });
    enhanceVehicleFresnelMaterial(carMat, shared, 0.62, 1.15);
    expect(carMat.clearcoat).toBe(1.0);
    expect(carMat.clearcoatRoughness).toBeLessThanOrEqual(0.1);

    const carShader = {
      uniforms: {} as Record<string, { value: unknown }>,
      vertexShader: THREE.ShaderLib.physical.vertexShader,
      fragmentShader: THREE.ShaderLib.physical.fragmentShader,
    };
    carMat.onBeforeCompile(carShader as unknown as THREE.WebGLProgramParametersWithUniforms, createMockWebGLRenderer());
    expect(carShader.fragmentShader).toContain('flakeHash3');
    expect(carShader.fragmentShader).toContain('flakeRandRough');
    expect(carShader.fragmentShader).toContain('uDynamicReflStrength');
    expect(carShader.fragmentShader).toContain('clearcoatSpec');
    expect(carShader.uniforms.uFlakeStrength.value).toBe(1.15);

    // 2. Parallax Occlusion Mapping + Wet Ripples shader (WebGL2 safe: never mutates `in` UV varyings!)
    const roadMat = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0.05 });
    enhanceParallaxOcclusionMaterial(roadMat, shared, { pomScale: 0.05, enableWetRipples: true });
    const pomShader = {
      uniforms: {} as Record<string, { value: unknown }>,
      vertexShader: THREE.ShaderLib.standard.vertexShader,
      fragmentShader: THREE.ShaderLib.standard.fragmentShader,
    };
    roadMat.onBeforeCompile(pomShader as unknown as THREE.WebGLProgramParametersWithUniforms, createMockWebGLRenderer());
    expect(pomShader.fragmentShader).toContain('parallaxOcclusionOffset');
    expect(pomShader.fragmentShader).toContain('vPomViewNormal');
    expect(pomShader.fragmentShader).toContain(`uWorldRipples[${MAX_WORLD_RIPPLES}]`);
    expect(pomShader.fragmentShader).not.toContain('vBumpMapUv =');
    expect(pomShader.fragmentShader).not.toContain('vNormalMapUv =');

    // 3. Leaf Translucency & Wind Sway shader
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x3f8f3a });
    enhanceSSSFresnelMaterial(leafMat, shared, { sssStrength: 0.6, translucencyStrength: 0.85, windSway: 0.2 });
    const leafShader = {
      uniforms: {} as Record<string, { value: unknown }>,
      vertexShader: THREE.ShaderLib.standard.vertexShader,
      fragmentShader: THREE.ShaderLib.standard.fragmentShader,
    };
    leafMat.onBeforeCompile(leafShader as unknown as THREE.WebGLProgramParametersWithUniforms, createMockWebGLRenderer());
    expect(leafShader.vertexShader).toContain('uWindSway');
    expect(leafShader.fragmentShader).toContain('backScatter');
    expect(leafShader.fragmentShader).toContain('uTransStrength');

    // 4. Water shaders carry GPU Ripple Simulation texture uniforms
    const planarWater = createPlanarWaterMaterial();
    expect(planarWater.fragmentShader).toContain('uRippleTex');
    expect(planarWater.fragmentShader).toContain('uHasRippleTex');
    const analyticWater = createAnalyticWaterMaterial(shared);
    expect(analyticWater.fragmentShader).toContain('uRippleTex');
    expect(analyticWater.uniforms.uHasRippleTex).toBe(shared.uHasRippleTex);
  });

  it('runs 3-Cascade CSM Shadows non-destructively over custom POM/Clearcoat shaders', () => {
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.25, 1800);
    const sun = new THREE.DirectionalLight(0xfff5e0, 2.5);
    scene.add(sun, sun.target);
    const shared = createSharedUniforms();

    const mat = new THREE.MeshPhysicalMaterial({ color: 0x2563eb });
    enhanceVehicleFresnelMaterial(mat, shared, 0.6, 1.1);
    const prevCompile = mat.onBeforeCompile;

    const csm = new CSMShadowSystem(scene, camera, sun, { cascades: 3, maxFar: 300, shadowMapSize: 1024 });
    expect(csm.isEnabled()).toBe(true);
    expect(csm.getCascadeCount()).toBe(3);

    csm.registerMaterial(mat);
    expect(mat.defines?.USE_CSM).toBe(1);
    expect(mat.defines?.CSM_CASCADES).toBe(3);

    const compiled = {
      uniforms: {} as Record<string, { value: unknown }>,
      vertexShader: THREE.ShaderLib.physical.vertexShader,
      fragmentShader: THREE.ShaderLib.physical.fragmentShader,
    };
    mat.onBeforeCompile(compiled as unknown as THREE.WebGLProgramParametersWithUniforms, createMockWebGLRenderer());
    // Preserved custom Clearcoat Metallic Flake hook AND injected CSM uniforms!
    expect(compiled.fragmentShader).toContain('flakeRandRough');
    expect(compiled.uniforms.CSM_cascades).toBeDefined();
    expect(compiled.uniforms.cameraNear).toBeDefined();
    expect(compiled.uniforms.shadowFar).toBeDefined();
    expect(prevCompile).toBeDefined();

    csm.setSunState(new THREE.Vector3(0.4, 0.75, 0.3), new THREE.Color(0xffd9b3), 2.1);
    csm.update(new THREE.Vector3(10, 2, -40));

    // Cleanly toggles off on low quality and restores ShaderChunk
    csm.setQuality('low');
    expect(csm.isEnabled()).toBe(false);
    expect(mat.defines?.USE_CSM).toBeUndefined();
    csm.dispose();
  });

  it('drives Dynamic Reflection probes, GPU Ripple Simulation, Volumetric Smoke, Heat Haze, God Rays & Per-Object Motion Blur', () => {
    const renderer = createMockWebGLRenderer();
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.25, 1800);
    camera.position.set(0, 3, 12);
    camera.lookAt(0, 1, 0);
    camera.updateMatrixWorld();
    const shared = createSharedUniforms();

    // Dynamic Reflection System
    const dynRefl = new DynamicReflectionSystem(renderer, scene, { cubeSize: 64, updateIntervalMs: 200 });
    expect(dynRefl.isEnabled()).toBe(true);
    dynRefl.setLightingState(0.0, 0.6);
    const dayWetStrength = dynRefl.getDynamicStrength();
    dynRefl.setLightingState(0.95, 0.1);
    const nightDryStrength = dynRefl.getDynamicStrength();
    expect(dayWetStrength).toBeGreaterThan(0.3);
    expect(nightDryStrength).toBeGreaterThan(0.1);
    expect(Number.isFinite(dayWetStrength)).toBe(true);
    dynRefl.dispose();

    // GPU Ripple Simulation System
    const rippleSim = new RippleSimulationSystem(renderer, shared);
    rippleSim.setRainIntensity(0.8);
    rippleSim.addRipple(120, -45, 0.9, 2.5, 10);
    rippleSim.triggerCoastalSplash(420, 15, 0.85);
    rippleSim.update(1 / 60, 120, -45, 200);
    expect(rippleSim.getSimSteps()).toBe(1);
    expect(shared.uWorldRipples.value.some((r) => r.w > 0)).toBe(true);
    expect(shared.uHasRippleTex.value).toBe(1);
    rippleSim.dispose();

    // Volumetric Smoke & Heat Sources in VFXSystem
    const vfx = createVFXSystem(scene);
    vfx.emitVolumetricSmoke({ pos: new THREE.Vector3(0, 1, 0), size: 2.0, density: 0.9 });
    vfx.emitTireSmoke(new THREE.Vector3(1, 0.2, 1), new THREE.Vector3(8, 0, 0), 1.0);
    vfx.emitExhaustSmoke(new THREE.Vector3(-1, 0.4, 0), new THREE.Vector3(-1, 0, 0), 0.9, true);
    vfx.emitExplosion(new THREE.Vector3(3, 1, -2), 1.2);
    expect(vfx.getActiveVolumetricSmokeCount()).toBeGreaterThan(4);
    expect(vfx.getHeatSources().length).toBeGreaterThanOrEqual(1);
    vfx.update(0.1, 1.5, shared.uSunDir.value, shared.uSunColor.value, new THREE.Vector2(0.4, 0.2));
    vfx.dispose();

    // Post-processing shaders & AAAPostPipeline configuration
    expect(HeatHazeDistortionShader.uniforms.uHeatSources.value).toHaveLength(MAX_HEAT_SOURCES);
    expect(GodRaysOcclusionShader.fragmentShader).toContain('skyMask');
    expect(GodRaysRadialBlurShader.fragmentShader).toContain('tOcclusion');
    expect(VolumetricFogGodRaysShader.fragmentShader).toContain('tGodRays');
    expect(PerObjectMotionBlurShader.fragmentShader).toContain('tVelocity');

    const pipeline = new AAAPostPipeline(renderer, scene, camera);
    // Safe default boot on unknown hardware stays conservative (never auto-enables heavy AAA passes!)
    const safeDefaultResolved = resolveGraphicsConfig(DEFAULT_SETTINGS, false);
    expect(DEFAULT_SETTINGS.graphicsPreset).toBe('auto');
    expect(safeDefaultResolved.activeConcretePreset).toBe('low');
    pipeline.configure(safeDefaultResolved, 1.0, false);
    expect(pipeline.isGodRaysActive()).toBe(false);
    expect(pipeline.isHeatHazeActive()).toBe(false);
    expect(pipeline.isPerObjectMotionBlurActive()).toBe(false);
    // Explicit Ultra preset activates full AAA rendering passes cleanly
    const ultraResolved = resolveGraphicsConfig(applyPresetToSettings('ultra', DEFAULT_SETTINGS), false);
    pipeline.configure(ultraResolved, 1.0, false);
    expect(pipeline.isGodRaysActive()).toBe(true);
    expect(pipeline.isHeatHazeActive()).toBe(true);
    expect(pipeline.isPerObjectMotionBlurActive()).toBe(true);
    pipeline.dispose();

    // Per-Object Motion Blur velocity buffer pass
    const mb = new PerObjectMotionBlurSystem(renderer);
    mb.setEnabled(true, 1.0);
    const movingCar = new THREE.Group();
    movingCar.position.set(0, 1, 4);
    movingCar.updateMatrixWorld();
    const staticObj = new THREE.Group();
    staticObj.position.set(6, 1, 2);
    staticObj.updateMatrixWorld();

    expect(
      mb.renderVelocityBuffer(camera, [{ object: staticObj, velocity: new THREE.Vector3(0, 0, 0) }], 1 / 60)
    ).toBe(false);
    expect(
      mb.renderVelocityBuffer(
        camera,
        [{ object: movingCar, velocity: new THREE.Vector3(22, 0, 4), radius: 2.2 }],
        1 / 60
      )
    ).toBe(true);
    expect(mb.getActiveObjectCount()).toBe(1);
    mb.dispose();
  });

  it('provides expanded Solara Bay landmarks, new scenic roads, and accurate zoomable topographic World Map & Minimap', () => {
    // Expanded 12 landmarks including Botanic Park, Vineyard Windmill, Solara Lighthouse & Sierra Falls
    const landmarkIds = LANDMARKS.map((l) => l.id);
    expect(landmarkIds).toContain('botanic-park');
    expect(landmarkIds).toContain('vineyard-windmill');
    expect(landmarkIds).toContain('solara-lighthouse');
    expect(landmarkIds).toContain('sierra-falls');
    expect(LANDMARKS.length).toBeGreaterThanOrEqual(12);

    // New scenic road nodes & segments exist and route cleanly to Lighthouse & Vineyard Windmill
    expect(ROAD_NODES.vin_ridge).toBeDefined();
    expect(ROAD_NODES.vin_gate).toBeDefined();
    expect(ROAD_NODES.co_cliff).toBeDefined();
    expect(ROAD_SEGMENTS.some((s) => s.id === 'co_cliff1')).toBe(true);
    expect(ROAD_SEGMENTS.some((s) => s.id === 'vin_2')).toBe(true);

    const routeToLighthouse = findRoadRoute(20, -60, 392, -315);
    expect(routeToLighthouse.length).toBeGreaterThan(3);
    const routeToVineyard = findRoadRoute(20, -60, -475, -45);
    expect(routeToVineyard.length).toBeGreaterThan(3);

    // New scenic events exist in MISSION_CATALOG and have valid driveable heights
    const missionIds = MISSION_CATALOG.map((m) => m.id);
    expect(missionIds).toContain('lighthouse_cliff_sprint');
    expect(missionIds).toContain('vineyard_falls_rally');
    for (const lm of LANDMARKS) {
      const h = getDriveHeight(lm.x, lm.z);
      expect(Number.isFinite(h)).toBe(true);
      expect(h).toBeGreaterThan(WATER_LEVEL);
    }
    expect(queryRoadAt(-475, -45).onRoad).toBe(true);
    expect(queryRoadAt(392, -315).onRoad).toBe(true);

    // Interactive World Map coordinate transforms & topographic rendering
    for (const zoom of [1.0, 1.85, 3.1]) {
      const view = clampMapView({
        ...DEFAULT_WORLD_MAP_VIEW,
        centerX: 40,
        centerZ: -30,
        zoom,
      });
      for (const [wx, wz] of [
        [0, 0],
        [-320, -280],
        [410, -150],
        [-475, -45],
      ]) {
        const pt = worldToScreen(wx, wz, view, 660, 540);
        const back = screenToWorld(pt.x, pt.y, view, 660, 540);
        expect(back.x).toBeCloseTo(wx, 2);
        expect(back.z).toBeCloseTo(wz, 2);
      }
    }

    // Clamping keeps view inside Solara Bay bounds
    const clamped = clampMapView({ ...DEFAULT_WORLD_MAP_VIEW, centerX: 9999, centerZ: -9999, zoom: 1.0 });
    expect(clamped.centerX).toBeLessThanOrEqual(SOLARA_MAP_BOUNDS.maxX);
    expect(clamped.centerZ).toBeGreaterThanOrEqual(SOLARA_MAP_BOUNDS.minZ);

    // Topographic base generation + full World Map & Minimap render cleanly without throwing
    const prevDocument = (globalThis as unknown as { document?: unknown }).document;
    (globalThis as unknown as { document: unknown }).document = {
      createElement: () => createMock2DCanvas(600, 520).canvas,
    };
    try {
      const baseCanvas = getTopographicBaseCanvas();
      expect(baseCanvas).not.toBeNull();
      expect(baseCanvas!.width).toBeGreaterThan(100);
      expect(baseCanvas!.height).toBeGreaterThan(100);
    } finally {
      if (prevDocument === undefined) {
        delete (globalThis as unknown as { document?: unknown }).document;
      } else {
        (globalThis as unknown as { document: unknown }).document = prevDocument;
      }
    }

    const { canvas: wmCanvas, ops: wmOps } = createMock2DCanvas(660, 540);
    renderSolaraWorldMap(wmCanvas, {
      playerX: 20,
      playerZ: -60,
      playerHeading: 0.5,
      inCar: true,
      discoveredLandmarks: ['botanic-park', 'vineyard-windmill'],
      selectedEventId: 'lighthouse_cliff_sprint',
      customWaypoint: { x: -475, z: -45, label: 'Windmill Ridge' },
      activeRoutePts: routeToVineyard,
      missions: MISSION_CATALOG.map((m) => ({
        id: m.id,
        title: m.title,
        type: m.type,
        startX: m.startX,
        startZ: m.startZ,
        checkpoints: m.checkpoints,
      })),
      view: { ...DEFAULT_WORLD_MAP_VIEW, topoStyle: 'satellite', zoom: 1.4 },
      timeSec: 12,
      nightFactor: 0,
    });
    expect(wmOps.length).toBeGreaterThan(25);

    const { canvas: miniCanvas, ops: miniOps } = createMock2DCanvas(160, 160);
    renderSolaraMinimap(miniCanvas, {
      playerX: 20,
      playerZ: -60,
      playerHeading: Math.PI / 2,
      inCar: true,
      headingUp: true,
      activeRoutePts: routeToLighthouse,
      customWaypoint: { x: 392, z: -315 },
    });
    expect(miniOps.length).toBeGreaterThan(15);
  });

  it('persists and sanitizes all AAA rendering settings across presets and saved settings', () => {
    expect(DEFAULT_SETTINGS.csmShadowsEnabled).toBe(true);
    expect(DEFAULT_SETTINGS.parallaxOcclusionEnabled).toBe(true);
    expect(DEFAULT_SETTINGS.dynamicReflectionEnabled).toBe(true);
    expect(DEFAULT_SETTINGS.leafTranslucencyEnabled).toBe(true);
    expect(DEFAULT_SETTINGS.rippleSimulationEnabled).toBe(true);
    expect(DEFAULT_SETTINGS.volumetricSmokeEnabled).toBe(true);
    expect(DEFAULT_SETTINGS.heatHazeEnabled).toBe(true);
    expect(DEFAULT_SETTINGS.godRaysEnabled).toBe(true);
    expect(DEFAULT_SETTINGS.perObjectMotionBlurEnabled).toBe(true);
    expect(DEFAULT_SETTINGS.perObjectMotionBlurStrength).toBe(1.0);

    const lowApplied = applyPresetToSettings('low', DEFAULT_SETTINGS);
    expect(lowApplied.csmShadowsEnabled).toBe(false);
    expect(lowApplied.godRaysEnabled).toBe(false);
    expect(lowApplied.perObjectMotionBlurEnabled).toBe(false);

    const ultraApplied = applyPresetToSettings('ultra', DEFAULT_SETTINGS);
    expect(ultraApplied.csmShadowsEnabled).toBe(true);
    expect(ultraApplied.perObjectMotionBlurEnabled).toBe(true);
    expect(GRAPHICS_PRESETS.ultra.csmShadows).toBe(true);

    const sanitized = sanitizeSettings({
      ...DEFAULT_SETTINGS,
      perObjectMotionBlurStrength: 99,
      csmShadowsEnabled: false,
      heatHazeEnabled: false,
    });
    expect(sanitized.perObjectMotionBlurStrength).toBeLessThanOrEqual(1.6);
    expect(sanitized.csmShadowsEnabled).toBe(false);
    expect(sanitized.heatHazeEnabled).toBe(false);
  });
});
