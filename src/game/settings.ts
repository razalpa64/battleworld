export type GraphicsPreset = 'low' | 'medium' | 'high' | 'ultra';
export type SpeedUnit = 'kmh' | 'mph';
export type TransmissionMode = 'automatic' | 'manual';
export type FrameRateLimit = 0 | 30 | 60 | 120;
export type TouchControlsMode = 'auto' | 'on' | 'off';
export type TouchSteeringMode = 'wheel' | 'buttons';
export type TouchLayoutMode = 'standard' | 'lefty';
export type TouchButtonScale = 'compact' | 'standard' | 'large';
export type TouchOpacity = 'subtle' | 'standard' | 'solid';

export interface PresetValues {
  resolutionScale: number;
  maxDpr: number;
  shadowsEnabled: boolean;
  shadowMapSize: number;
  shadowDistance: number;
  textureQuality: 'low' | 'medium' | 'high';
  viewDistance: number;
  trafficDensity: number; // 0..1 multiplier
  pedestrianDensity: number;
  vegetationDensity: number;
  effectsQuality: number; // 0..1
  antialiasing: boolean;
  bloomEnabled: boolean;
  reflectionQuality: 'off' | 'low' | 'high';
  particleScale: number;
  terrainDetail: 'low' | 'medium' | 'high';
  csmShadows: boolean;
  parallaxOcclusion: boolean;
  dynamicReflection: boolean;
  leafTranslucency: boolean;
  rippleSimulation: boolean;
  volumetricSmoke: boolean;
  heatHaze: boolean;
  godRays: boolean;
  perObjectMotionBlur: boolean;
  targetFps: number;
}

export const GRAPHICS_PRESETS: Record<GraphicsPreset, PresetValues> = {
  low: {
    resolutionScale: 0.68,
    maxDpr: 1.0,
    shadowsEnabled: false,
    shadowMapSize: 512,
    shadowDistance: 45,
    textureQuality: 'low',
    viewDistance: 340,
    trafficDensity: 0.42,
    pedestrianDensity: 0.35,
    vegetationDensity: 0.45,
    effectsQuality: 0.35,
    antialiasing: false,
    bloomEnabled: false,
    reflectionQuality: 'low',
    particleScale: 0.45,
    terrainDetail: 'low',
    csmShadows: false,
    parallaxOcclusion: false,
    dynamicReflection: false,
    leafTranslucency: true,
    rippleSimulation: false,
    volumetricSmoke: false,
    heatHaze: false,
    godRays: false,
    perObjectMotionBlur: false,
    targetFps: 30,
  },
  medium: {
    resolutionScale: 0.88,
    maxDpr: 1.25,
    shadowsEnabled: true,
    shadowMapSize: 1024,
    shadowDistance: 75,
    textureQuality: 'medium',
    viewDistance: 480,
    trafficDensity: 0.72,
    pedestrianDensity: 0.65,
    vegetationDensity: 0.75,
    effectsQuality: 0.7,
    antialiasing: true,
    bloomEnabled: false,
    reflectionQuality: 'low',
    particleScale: 0.75,
    terrainDetail: 'medium',
    csmShadows: true,
    parallaxOcclusion: true,
    dynamicReflection: true,
    leafTranslucency: true,
    rippleSimulation: true,
    volumetricSmoke: true,
    heatHaze: true,
    godRays: true,
    perObjectMotionBlur: true,
    targetFps: 60,
  },
  high: {
    resolutionScale: 1.0,
    maxDpr: 1.5,
    shadowsEnabled: true,
    shadowMapSize: 2048,
    shadowDistance: 105,
    textureQuality: 'high',
    viewDistance: 620,
    trafficDensity: 1.0,
    pedestrianDensity: 1.0,
    vegetationDensity: 1.0,
    effectsQuality: 0.9,
    antialiasing: true,
    bloomEnabled: true,
    reflectionQuality: 'high',
    particleScale: 1.0,
    terrainDetail: 'high',
    csmShadows: true,
    parallaxOcclusion: true,
    dynamicReflection: true,
    leafTranslucency: true,
    rippleSimulation: true,
    volumetricSmoke: true,
    heatHaze: true,
    godRays: true,
    perObjectMotionBlur: true,
    targetFps: 60,
  },
  ultra: {
    resolutionScale: 1.0,
    maxDpr: 2.0,
    shadowsEnabled: true,
    shadowMapSize: 2048,
    shadowDistance: 135,
    textureQuality: 'high',
    viewDistance: 760,
    trafficDensity: 1.15,
    pedestrianDensity: 1.15,
    vegetationDensity: 1.15,
    effectsQuality: 1.0,
    antialiasing: true,
    bloomEnabled: true,
    reflectionQuality: 'high',
    particleScale: 1.2,
    terrainDetail: 'high',
    csmShadows: true,
    parallaxOcclusion: true,
    dynamicReflection: true,
    leafTranslucency: true,
    rippleSimulation: true,
    volumetricSmoke: true,
    heatHaze: true,
    godRays: true,
    perObjectMotionBlur: true,
    targetFps: 60,
  },
};

export interface GameSettings {
  graphicsPreset: GraphicsPreset;
  adaptiveQuality: boolean;
  resolutionScale: number; // 0.55..1.25 user override
  shadowQuality: 'off' | 'low' | 'medium' | 'high';
  textureQuality: 'low' | 'medium' | 'high';
  viewDistanceScale: number; // 0.6..1.25
  trafficDensityScale: number; // 0.3..1.25
  effectsQuality: number; // 0.2..1.0
  antialiasing: boolean;
  motionBlur: boolean;
  perObjectMotionBlurEnabled: boolean;
  perObjectMotionBlurStrength: number; // 0.4..1.6
  csmShadowsEnabled: boolean;
  parallaxOcclusionEnabled: boolean;
  dynamicReflectionEnabled: boolean;
  leafTranslucencyEnabled: boolean;
  rippleSimulationEnabled: boolean;
  volumetricSmokeEnabled: boolean;
  heatHazeEnabled: boolean;
  godRaysEnabled: boolean;
  frameRateLimit: FrameRateLimit;
  showDebugOverlay: boolean;
  simplifiedHud: boolean;
  speedUnit: SpeedUnit;
  transmission: TransmissionMode;
  steeringSensitivity: number; // 0.5..1.6
  cameraSensitivity: number; // 0.4..2.0
  cameraShakeScale: number; // 0..1.2
  weatherMode: 'auto' | 'clear' | 'cloudy' | 'rain' | 'fog' | 'sunset';
  timeMode: 'cycle' | 'morning' | 'noon' | 'sunset' | 'night';
  masterVolume: number; // 0..1
  musicVolume: number; // 0..1
  effectsVolume: number; // 0..1
  ambienceVolume: number; // 0..1
  muted: boolean;
  touchControlsMode: TouchControlsMode;
  touchSteeringMode: TouchSteeringMode;
  touchAutoThrottle: boolean;
  touchLayout: TouchLayoutMode;
  touchButtonScale: TouchButtonScale;
  touchOpacity: TouchOpacity;
  hapticFeedback: boolean;
  // Controls & Aiming Overhaul
  invertY: boolean;
  pointerLockAim: boolean;
  combatAimAssist: boolean;
  // 12 Persistent Anime VFX & Accessibility Settings
  animeVfxEnabled: boolean;
  freezeFramesEnabled: boolean;
  silhouetteFlashEnabled: boolean;
  colorInvertFlashEnabled: boolean;
  mangaSpeedLinesEnabled: boolean;
  impactSparksEnabled: boolean;
  weaponTrailsEnabled: boolean;
  impactRingsEnabled: boolean;
  cameraPunchInEnabled: boolean;
  mangaImpactTextEnabled: boolean;
  reducedMotion: boolean;
  reducedFlashing: boolean;
}

export const DEFAULT_SETTINGS: GameSettings = {
  graphicsPreset: 'high',
  adaptiveQuality: true,
  resolutionScale: 1.0,
  shadowQuality: 'high',
  textureQuality: 'high',
  viewDistanceScale: 1.0,
  trafficDensityScale: 1.0,
  effectsQuality: 0.9,
  antialiasing: true,
  motionBlur: false,
  perObjectMotionBlurEnabled: true,
  perObjectMotionBlurStrength: 1.0,
  csmShadowsEnabled: true,
  parallaxOcclusionEnabled: true,
  dynamicReflectionEnabled: true,
  leafTranslucencyEnabled: true,
  rippleSimulationEnabled: true,
  volumetricSmokeEnabled: true,
  heatHazeEnabled: true,
  godRaysEnabled: true,
  frameRateLimit: 0,
  showDebugOverlay: false,
  simplifiedHud: false,
  speedUnit: 'kmh',
  transmission: 'automatic',
  steeringSensitivity: 1.0,
  cameraSensitivity: 1.0,
  cameraShakeScale: 0.85,
  weatherMode: 'clear',
  timeMode: 'cycle',
  masterVolume: 0.72,
  musicVolume: 0.42,
  effectsVolume: 0.78,
  ambienceVolume: 0.62,
  muted: false,
  touchControlsMode: 'auto',
  touchSteeringMode: 'wheel',
  touchAutoThrottle: false,
  touchLayout: 'standard',
  touchButtonScale: 'standard',
  touchOpacity: 'standard',
  hapticFeedback: true,
  invertY: false,
  pointerLockAim: false,
  combatAimAssist: true,
  animeVfxEnabled: true,
  freezeFramesEnabled: true,
  silhouetteFlashEnabled: true,
  colorInvertFlashEnabled: true,
  mangaSpeedLinesEnabled: true,
  impactSparksEnabled: true,
  weaponTrailsEnabled: true,
  impactRingsEnabled: true,
  cameraPunchInEnabled: true,
  mangaImpactTextEnabled: true,
  reducedMotion: false,
  reducedFlashing: false,
};

export interface MobileLayoutInfo {
  hasTouchHardware: boolean;
  isCoarsePointer: boolean;
  isMobileViewport: boolean;
  isPortrait: boolean;
  isLandscapeMobile: boolean;
}

export function detectMobileLayoutInfo(): MobileLayoutInfo {
  if (typeof window === 'undefined') {
    return {
      hasTouchHardware: false,
      isCoarsePointer: false,
      isMobileViewport: false,
      isPortrait: false,
      isLandscapeMobile: false,
    };
  }
  const w = window.innerWidth || 1280;
  const h = window.innerHeight || 720;
  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  const hasTouchHardware = Boolean(
    (nav && typeof nav.maxTouchPoints === 'number' && nav.maxTouchPoints > 0) ||
      'ontouchstart' in window ||
      (typeof window.matchMedia === 'function' && window.matchMedia('(any-pointer: coarse)').matches)
  );
  const isCoarsePointer =
    typeof window.matchMedia === 'function' ? window.matchMedia('(pointer: coarse)').matches : hasTouchHardware;
  const isPortrait = h > w;
  const shortSide = Math.min(w, h);
  const longSide = Math.max(w, h);
  const isLandscapeMobile = w > h && h <= 540 && (hasTouchHardware || isCoarsePointer);
  const isMobileViewport =
    isLandscapeMobile ||
    (hasTouchHardware && (w <= 1180 || longSide <= 1366)) ||
    (shortSide <= 600 && (hasTouchHardware || isCoarsePointer));

  return {
    hasTouchHardware,
    isCoarsePointer,
    isMobileViewport,
    isPortrait,
    isLandscapeMobile,
  };
}

export function detectTouchDevice(): boolean {
  const info = detectMobileLayoutInfo();
  return info.hasTouchHardware || info.isCoarsePointer;
}

export function shouldEnableTouchControls(
  mode: TouchControlsMode,
  layout: MobileLayoutInfo = detectMobileLayoutInfo(),
  touchSeenThisSession = false
): boolean {
  if (mode === 'on') return true;
  if (mode === 'off') return false;
  return layout.isMobileViewport || layout.isCoarsePointer || touchSeenThisSession;
}

export function detectRecommendedPreset(): GraphicsPreset {
  if (typeof window === 'undefined') return 'high';
  const info = detectMobileLayoutInfo();
  const nav = navigator as Navigator & { deviceMemory?: number };
  const cores = navigator.hardwareConcurrency ?? 4;
  const mem = nav.deviceMemory ?? 8;
  if (info.isLandscapeMobile) {
    return cores >= 6 && mem >= 4 ? 'medium' : 'low';
  }
  if (info.hasTouchHardware && info.isMobileViewport) {
    if (cores >= 8 && mem >= 6 && Math.min(window.innerWidth, window.innerHeight) >= 700) return 'medium';
    return 'low';
  }
  if (cores <= 4 || mem <= 4) return 'medium';
  return 'high';
}

export function applyPresetToSettings(preset: GraphicsPreset, current: GameSettings): GameSettings {
  const p = GRAPHICS_PRESETS[preset];
  const shadowQuality: GameSettings['shadowQuality'] =
    !p.shadowsEnabled
      ? 'off'
      : p.shadowMapSize >= 2048 && preset === 'ultra'
      ? 'high'
      : p.shadowMapSize >= 2048
      ? 'medium'
      : 'low';
  return {
    ...current,
    graphicsPreset: preset,
    resolutionScale: p.resolutionScale,
    shadowQuality: preset === 'ultra' ? 'high' : shadowQuality,
    textureQuality: p.textureQuality,
    viewDistanceScale: 1.0,
    trafficDensityScale: 1.0,
    effectsQuality: p.effectsQuality,
    antialiasing: p.antialiasing,
    motionBlur: preset === 'ultra' ? current.motionBlur : false,
    perObjectMotionBlurEnabled: p.perObjectMotionBlur,
    csmShadowsEnabled: p.csmShadows,
    parallaxOcclusionEnabled: p.parallaxOcclusion,
    dynamicReflectionEnabled: p.dynamicReflection,
    leafTranslucencyEnabled: p.leafTranslucency,
    rippleSimulationEnabled: p.rippleSimulation,
    volumetricSmokeEnabled: p.volumetricSmoke,
    heatHazeEnabled: p.heatHaze,
    godRaysEnabled: p.godRays,
  };
}

export interface ResolvedGraphicsConfig {
  preset: GraphicsPreset;
  effectiveResolutionScale: number;
  maxDpr: number;
  shadowsEnabled: boolean;
  shadowMapSize: number;
  shadowDistance: number;
  viewDistance: number;
  trafficMultiplier: number;
  pedestrianMultiplier: number;
  vegetationMultiplier: number;
  effectsQuality: number;
  bloomEnabled: boolean;
  reflectionQuality: 'off' | 'low' | 'high';
  particleScale: number;
  antialiasing: boolean;
  terrainDetail: 'low' | 'medium' | 'high';
  csmShadowsEnabled: boolean;
  parallaxOcclusionEnabled: boolean;
  dynamicReflectionEnabled: boolean;
  leafTranslucencyEnabled: boolean;
  rippleSimulationEnabled: boolean;
  volumetricSmokeEnabled: boolean;
  heatHazeEnabled: boolean;
  godRaysEnabled: boolean;
  perObjectMotionBlurEnabled: boolean;
  perObjectMotionBlurStrength: number;
}

export function resolveGraphicsConfig(
  settings: GameSettings,
  adaptiveScaleFactor = 1.0
): ResolvedGraphicsConfig {
  const p = GRAPHICS_PRESETS[settings.graphicsPreset];
  const shadowSizeMap: Record<GameSettings['shadowQuality'], number> = {
    off: 0,
    low: 512,
    medium: 1024,
    high: 2048,
  };
  const shadowsEnabled = settings.shadowQuality !== 'off' && p.shadowsEnabled || (settings.shadowQuality !== 'off' && settings.graphicsPreset !== 'low');
  const shadowMapSize = shadowsEnabled ? shadowSizeMap[settings.shadowQuality] : 0;
  const effectiveResolutionScale = Math.max(
    0.5,
    Math.min(1.3, settings.resolutionScale * (settings.adaptiveQuality ? adaptiveScaleFactor : 1.0))
  );
  const viewDistance = Math.max(
    260,
    Math.min(820, p.viewDistance * settings.viewDistanceScale * (settings.graphicsPreset === 'low' ? 0.85 : 1.0))
  );
  const trafficMultiplier = Math.max(
    0.25,
    Math.min(1.35, p.trafficDensity * settings.trafficDensityScale)
  );

  const mobileInfo = detectMobileLayoutInfo();
  const mobileDprCap = mobileInfo.isMobileViewport && (mobileInfo.hasTouchHardware || mobileInfo.isCoarsePointer) ? 1.35 : p.maxDpr;

  return {
    preset: settings.graphicsPreset,
    effectiveResolutionScale,
    maxDpr: Math.min(p.maxDpr, mobileDprCap),
    shadowsEnabled,
    shadowMapSize,
    shadowDistance: Math.max(40, p.shadowDistance * (settings.shadowQuality === 'high' ? 1.25 : settings.shadowQuality === 'low' ? 0.72 : 1.0)),
    viewDistance,
    trafficMultiplier,
    pedestrianMultiplier: p.pedestrianDensity,
    vegetationMultiplier: p.vegetationDensity,
    effectsQuality: Math.max(0.2, Math.min(1.0, settings.effectsQuality)),
    bloomEnabled: p.bloomEnabled && settings.effectsQuality >= 0.65,
    reflectionQuality: p.reflectionQuality,
    particleScale: p.particleScale * settings.effectsQuality,
    antialiasing: settings.antialiasing && p.antialiasing,
    terrainDetail: p.terrainDetail,
    csmShadowsEnabled: shadowsEnabled && p.csmShadows && settings.csmShadowsEnabled,
    parallaxOcclusionEnabled: p.parallaxOcclusion && settings.parallaxOcclusionEnabled,
    dynamicReflectionEnabled: p.dynamicReflection && settings.dynamicReflectionEnabled,
    leafTranslucencyEnabled: p.leafTranslucency && settings.leafTranslucencyEnabled,
    rippleSimulationEnabled: p.rippleSimulation && settings.rippleSimulationEnabled,
    volumetricSmokeEnabled: p.volumetricSmoke && settings.volumetricSmokeEnabled,
    heatHazeEnabled: p.heatHaze && settings.heatHazeEnabled,
    godRaysEnabled: p.godRays && settings.godRaysEnabled,
    perObjectMotionBlurEnabled: p.perObjectMotionBlur && settings.perObjectMotionBlurEnabled,
    perObjectMotionBlurStrength: Math.max(0.3, Math.min(1.6, settings.perObjectMotionBlurStrength)),
  };
}

export function sanitizeSettings(raw: unknown): GameSettings {
  const base: GameSettings = {
    ...DEFAULT_SETTINGS,
    graphicsPreset: detectRecommendedPreset(),
  };
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as Partial<GameSettings>;
  const clamp = (v: unknown, lo: number, hi: number, fallback: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : fallback;
  const oneOf = <T extends string>(v: unknown, list: readonly T[], fallback: T): T =>
    typeof v === 'string' && (list as readonly string[]).includes(v) ? (v as T) : fallback;

  return {
    graphicsPreset: oneOf(r.graphicsPreset, ['low', 'medium', 'high', 'ultra'] as const, base.graphicsPreset),
    adaptiveQuality: typeof r.adaptiveQuality === 'boolean' ? r.adaptiveQuality : base.adaptiveQuality,
    resolutionScale: clamp(r.resolutionScale, 0.55, 1.25, base.resolutionScale),
    shadowQuality: oneOf(r.shadowQuality, ['off', 'low', 'medium', 'high'] as const, base.shadowQuality),
    textureQuality: oneOf(r.textureQuality, ['low', 'medium', 'high'] as const, base.textureQuality),
    viewDistanceScale: clamp(r.viewDistanceScale, 0.6, 1.25, base.viewDistanceScale),
    trafficDensityScale: clamp(r.trafficDensityScale, 0.3, 1.25, base.trafficDensityScale),
    effectsQuality: clamp(r.effectsQuality, 0.2, 1.0, base.effectsQuality),
    antialiasing: typeof r.antialiasing === 'boolean' ? r.antialiasing : base.antialiasing,
    motionBlur: typeof r.motionBlur === 'boolean' ? r.motionBlur : base.motionBlur,
    perObjectMotionBlurEnabled: typeof r.perObjectMotionBlurEnabled === 'boolean' ? r.perObjectMotionBlurEnabled : base.perObjectMotionBlurEnabled,
    perObjectMotionBlurStrength: clamp(r.perObjectMotionBlurStrength, 0.3, 1.6, base.perObjectMotionBlurStrength),
    csmShadowsEnabled: typeof r.csmShadowsEnabled === 'boolean' ? r.csmShadowsEnabled : base.csmShadowsEnabled,
    parallaxOcclusionEnabled: typeof r.parallaxOcclusionEnabled === 'boolean' ? r.parallaxOcclusionEnabled : base.parallaxOcclusionEnabled,
    dynamicReflectionEnabled: typeof r.dynamicReflectionEnabled === 'boolean' ? r.dynamicReflectionEnabled : base.dynamicReflectionEnabled,
    leafTranslucencyEnabled: typeof r.leafTranslucencyEnabled === 'boolean' ? r.leafTranslucencyEnabled : base.leafTranslucencyEnabled,
    rippleSimulationEnabled: typeof r.rippleSimulationEnabled === 'boolean' ? r.rippleSimulationEnabled : base.rippleSimulationEnabled,
    volumetricSmokeEnabled: typeof r.volumetricSmokeEnabled === 'boolean' ? r.volumetricSmokeEnabled : base.volumetricSmokeEnabled,
    heatHazeEnabled: typeof r.heatHazeEnabled === 'boolean' ? r.heatHazeEnabled : base.heatHazeEnabled,
    godRaysEnabled: typeof r.godRaysEnabled === 'boolean' ? r.godRaysEnabled : base.godRaysEnabled,
    frameRateLimit:
      r.frameRateLimit === 30 || r.frameRateLimit === 60 || r.frameRateLimit === 120 ? r.frameRateLimit : 0,
    showDebugOverlay: typeof r.showDebugOverlay === 'boolean' ? r.showDebugOverlay : base.showDebugOverlay,
    simplifiedHud: typeof r.simplifiedHud === 'boolean' ? r.simplifiedHud : base.simplifiedHud,
    speedUnit: oneOf(r.speedUnit, ['kmh', 'mph'] as const, base.speedUnit),
    transmission: oneOf(r.transmission, ['automatic', 'manual'] as const, base.transmission),
    steeringSensitivity: clamp(r.steeringSensitivity, 0.5, 1.6, base.steeringSensitivity),
    cameraSensitivity: clamp(r.cameraSensitivity, 0.4, 2.0, base.cameraSensitivity),
    cameraShakeScale: clamp(r.cameraShakeScale, 0.0, 1.2, base.cameraShakeScale),
    weatherMode: oneOf(r.weatherMode, ['auto', 'clear', 'cloudy', 'rain', 'fog', 'sunset'] as const, base.weatherMode),
    timeMode: oneOf(r.timeMode, ['cycle', 'morning', 'noon', 'sunset', 'night'] as const, base.timeMode),
    masterVolume: clamp(r.masterVolume, 0, 1, base.masterVolume),
    musicVolume: clamp(r.musicVolume, 0, 1, base.musicVolume),
    effectsVolume: clamp(r.effectsVolume, 0, 1, base.effectsVolume),
    ambienceVolume: clamp(r.ambienceVolume, 0, 1, base.ambienceVolume),
    muted: typeof r.muted === 'boolean' ? r.muted : base.muted,
    touchControlsMode: oneOf(r.touchControlsMode, ['auto', 'on', 'off'] as const, base.touchControlsMode),
    touchSteeringMode: oneOf(r.touchSteeringMode, ['wheel', 'buttons'] as const, base.touchSteeringMode),
    touchAutoThrottle: typeof r.touchAutoThrottle === 'boolean' ? r.touchAutoThrottle : base.touchAutoThrottle,
    touchLayout: oneOf(r.touchLayout, ['standard', 'lefty'] as const, base.touchLayout),
    touchButtonScale: oneOf(r.touchButtonScale, ['compact', 'standard', 'large'] as const, base.touchButtonScale),
    touchOpacity: oneOf(r.touchOpacity, ['subtle', 'standard', 'solid'] as const, base.touchOpacity),
    hapticFeedback: typeof r.hapticFeedback === 'boolean' ? r.hapticFeedback : base.hapticFeedback,
    invertY: typeof r.invertY === 'boolean' ? r.invertY : base.invertY,
    pointerLockAim: typeof r.pointerLockAim === 'boolean' ? r.pointerLockAim : base.pointerLockAim,
    combatAimAssist: typeof r.combatAimAssist === 'boolean' ? r.combatAimAssist : base.combatAimAssist,
    animeVfxEnabled: typeof r.animeVfxEnabled === 'boolean' ? r.animeVfxEnabled : base.animeVfxEnabled,
    freezeFramesEnabled: typeof r.freezeFramesEnabled === 'boolean' ? r.freezeFramesEnabled : base.freezeFramesEnabled,
    silhouetteFlashEnabled: typeof r.silhouetteFlashEnabled === 'boolean' ? r.silhouetteFlashEnabled : base.silhouetteFlashEnabled,
    colorInvertFlashEnabled: typeof r.colorInvertFlashEnabled === 'boolean' ? r.colorInvertFlashEnabled : base.colorInvertFlashEnabled,
    mangaSpeedLinesEnabled: typeof r.mangaSpeedLinesEnabled === 'boolean' ? r.mangaSpeedLinesEnabled : base.mangaSpeedLinesEnabled,
    impactSparksEnabled: typeof r.impactSparksEnabled === 'boolean' ? r.impactSparksEnabled : base.impactSparksEnabled,
    weaponTrailsEnabled: typeof r.weaponTrailsEnabled === 'boolean' ? r.weaponTrailsEnabled : base.weaponTrailsEnabled,
    impactRingsEnabled: typeof r.impactRingsEnabled === 'boolean' ? r.impactRingsEnabled : base.impactRingsEnabled,
    cameraPunchInEnabled: typeof r.cameraPunchInEnabled === 'boolean' ? r.cameraPunchInEnabled : base.cameraPunchInEnabled,
    mangaImpactTextEnabled: typeof r.mangaImpactTextEnabled === 'boolean' ? r.mangaImpactTextEnabled : base.mangaImpactTextEnabled,
    reducedMotion: typeof r.reducedMotion === 'boolean' ? r.reducedMotion : base.reducedMotion,
    reducedFlashing: typeof r.reducedFlashing === 'boolean' ? r.reducedFlashing : base.reducedFlashing,
  };
}
