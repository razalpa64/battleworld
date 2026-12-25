import { AutoProtectionModifiers } from '../engine/autoProtection';

export type ConcreteGraphicsPreset = 'minimum' | 'low' | 'medium' | 'high' | 'ultra';
export type GraphicsPreset = 'auto' | ConcreteGraphicsPreset;
export type TextureQualityLevel = 'low' | 'medium' | 'high';
export type VegetationDensityLevel = 'off' | 'low' | 'medium' | 'high';
export type DetailQualityLevel = 'low' | 'medium' | 'high';
export type ReflectionsMode = 'off' | 'low' | 'high';
export type PostProcessingMode = 'off' | 'low' | 'high';
export type AntiAliasingMode = 'off' | 'fxaa' | 'msaa';
export type ResolutionScaleOption = 'auto' | '50' | '65' | '75' | '85' | '100';
export type FrameRateLimitOption = 0 | 30 | 60 | 120;
export type ShadowQuality = 'off' | 'low' | 'medium' | 'high' | 'ultra';
export type WeatherMode = 'auto' | 'clear' | 'cloudy' | 'fog' | 'golden' | 'sunset' | 'rain' | 'overcast' | 'cycle';
export type TimeOfDayMode = 'day' | 'morning' | 'noon' | 'golden' | 'sunset' | 'night' | 'cycle';
export type SpeedUnit = 'kmh' | 'mph';
export type TransmissionMode = 'automatic' | 'manual';
export type TouchSteeringMode = 'wheel' | 'buttons';
export type TouchControlsMode = 'auto' | 'on' | 'off';
export type TouchLayoutMode = 'standard' | 'lefty';
export type TouchButtonScale = 'compact' | 'standard' | 'large';
export type TouchOpacity = 'subtle' | 'standard' | 'solid';

export interface MobileLayoutInfo {
  isMobileViewport: boolean;
  isPortrait: boolean;
  isLandscapeMobile: boolean;
  isCoarsePointer: boolean;
  width: number;
  height: number;
}

export function detectMobileLayoutInfo(): MobileLayoutInfo {
  if (typeof window === 'undefined') {
    return { isMobileViewport: false, isPortrait: false, isLandscapeMobile: false, isCoarsePointer: false, width: 1280, height: 720 };
  }
  const w = window.innerWidth || 1280;
  const h = window.innerHeight || 720;
  const coarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  const mobileUA = typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
  const isMobileViewport = w <= 920 || coarse || mobileUA;
  const isPortrait = h > w;
  const isLandscapeMobile = isMobileViewport && w >= h;
  return { isMobileViewport, isPortrait, isLandscapeMobile, isCoarsePointer: coarse, width: w, height: h };
}

export function shouldEnableTouchControls(
  mode: TouchControlsMode,
  layout: MobileLayoutInfo,
  touchSeenThisSession: boolean
): boolean {
  if (mode === 'on') return true;
  if (mode === 'off') return false;
  return layout.isMobileViewport || layout.isCoarsePointer || touchSeenThisSession;
}

export interface PresetConfig {
  label: string;
  resolutionScale: number;
  maxPixelRatio: number;
  viewDistance: number;
  shadowsEnabled: boolean;
  shadowMapSize: number;
  shadowDistance: number;
  shadowQuality: ShadowQuality;
  csmShadows: boolean;
  csmCascades: number;
  bloomEnabled: boolean;
  bloomMipmapBlur: boolean;
  reflectionQuality: 'off' | 'low' | 'medium' | 'high' | 'ultra';
  planarReflections: boolean;
  dynamicReflection: boolean;
  rippleSimulation: boolean;
  parallaxOcclusion: boolean;
  leafTranslucency: boolean;
  volumetricSmoke: boolean;
  heatHaze: boolean;
  godRays: boolean;
  perObjectMotionBlur: boolean;
  postProcessingMode: PostProcessingMode;
  antiAliasingMode: AntiAliasingMode;
  textureQuality: TextureQualityLevel;
  maxTextureSize: number;
  anisotropy: number;
  vegetationDensity: VegetationDensityLevel;
  vegetationMultiplier: number;
  npcDetail: DetailQualityLevel;
  trafficMultiplier: number;
  pedestrianMultiplier: number;
  particleQuality: DetailQualityLevel;
  animeVfxQuality: DetailQualityLevel;
  maxActiveMonsters: number;
  maxActiveNpcs: number;
  maxActiveParticles: number;
  maxLoadedChunks: number;
  targetFps: number;
  maxPhysicsSubsteps: number;
  npcAiHz: number;
  enemyAiHz: number;
  minimapHz: number;
  hudHz: number;
}

export interface GameSettings {
  graphicsPreset: GraphicsPreset;
  manualPresetOverride: boolean;
  resolutionScale: number;
  resolutionScaleOption: ResolutionScaleOption;
  adaptiveQuality: boolean;
  autoPerformanceProtection: boolean;
  autoHardwarePreset: ConcreteGraphicsPreset;
  maxPixelRatio: number;
  viewDistanceScale: number;
  shadowQuality: ShadowQuality;
  shadowDistance: number;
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
  textureQuality: TextureQualityLevel;
  vegetationDensity: VegetationDensityLevel;
  npcDetail: DetailQualityLevel;
  particleQuality: DetailQualityLevel;
  animeVfxQuality: DetailQualityLevel;
  reflectionsMode: ReflectionsMode;
  postProcessingMode: PostProcessingMode;
  antiAliasingMode: AntiAliasingMode;
  antiAliasing: AntiAliasingMode;
  frameRateLimit: FrameRateLimitOption;
  bloomEnabled: boolean;
  weather: WeatherMode;
  timeOfDay: TimeOfDayMode;
  masterVolume: number;
  musicVolume: number;
  sfxVolume: number;
  engineVolume: number;
  reducedMotion: boolean;
  reducedFlashing: boolean;
  reducedFreezeFrames: boolean;
  cameraShakeScale: number;
  showDevDashboard: boolean;
  invertY: boolean;
  mouseSensitivity: number;
  touchControlsEnabled: boolean;
  touchSteeringMode: TouchSteeringMode;
  touchAutoThrottle: boolean;
  touchHapticFeedback: boolean;
  touchSteeringSensitivity: number;
  transmission: TransmissionMode;
  speedUnit: SpeedUnit;
  combatAimAssist: boolean;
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
  // Gameplay, UI, Audio & Mobile UX settings (persisted locally)
  cameraSensitivity: number;
  steeringSensitivity: number;
  effectsVolume: number;
  ambienceVolume: number;
  muted: boolean;
  showDebugOverlay: boolean;
  simplifiedHud: boolean;
  pointerLockAim: boolean;
  lowPowerMode: boolean;
  weatherMode: WeatherMode;
  timeMode: TimeOfDayMode;
  trafficDensityScale: number;
  effectsQuality: number;
  touchControlsMode: TouchControlsMode;
  touchLayout: TouchLayoutMode;
  touchButtonScale: TouchButtonScale;
  touchOpacity: TouchOpacity;
  hapticFeedback: boolean;
}

export interface ResolvedGraphicsConfig {
  activeConcretePreset: ConcreteGraphicsPreset;
  preset: ConcreteGraphicsPreset;
  shaderQuality: 'low' | 'medium' | 'high' | 'ultra';
  resolutionScale: number;
  effectiveResolutionScale: number;
  minResolutionScale: number;
  dprCap: number;
  maxDpr: number;
  maxPixelRatio: number;
  viewDistance: number;
  shadowsEnabled: boolean;
  shadowMapSize: number;
  shadowDistance: number;
  shadowQuality: ShadowQuality;
  csmShadows: boolean;
  csmShadowsEnabled: boolean;
  csmCascades: number;
  bloomEnabled: boolean;
  bloomMipmapBlur: boolean;
  reflectionQuality: 'off' | 'low' | 'medium' | 'high' | 'ultra';
  reflectionsMode: ReflectionsMode;
  planarReflections: boolean;
  planarWaterReflections: boolean;
  dynamicReflection: boolean;
  dynamicReflectionEnabled: boolean;
  rippleSimulation: boolean;
  rippleSimulationEnabled: boolean;
  parallaxOcclusion: boolean;
  parallaxOcclusionEnabled: boolean;
  leafTranslucency: boolean;
  leafTranslucencyEnabled: boolean;
  volumetricSmoke: boolean;
  volumetricSmokeEnabled: boolean;
  heatHaze: boolean;
  heatHazeEnabled: boolean;
  godRays: boolean;
  perObjectMotionBlur: boolean;
  perObjectMotionBlurEnabled: boolean;
  perObjectMotionBlurStrength: number;
  postProcessingMode: PostProcessingMode;
  antiAliasingMode: AntiAliasingMode;
  antialiasingMode: boolean;
  textureQuality: TextureQualityLevel;
  maxTextureSize: number;
  anisotropy: number;
  vegetationDensity: VegetationDensityLevel;
  vegetationMultiplier: number;
  npcDetail: DetailQualityLevel;
  npcDensity: number;
  trafficMultiplier: number;
  pedestrianMultiplier: number;
  particleQuality: DetailQualityLevel;
  particleScale: number;
  cloudQuality: 'off' | 'low' | 'medium' | 'high';
  animeVfxQuality: DetailQualityLevel;
  maxActiveMonsters: number;
  maxActiveNpcs: number;
  maxActiveParticles: number;
  maxLoadedChunks: number;
  targetFps: number;
  targetFrameMs: number;
  frameRateLimit: FrameRateLimitOption;
  maxPhysicsSubsteps: number;
  npcAiHz: number;
  enemyAiHz: number;
  minimapHz: number;
  hudHz: number;
}

export const GRAPHICS_PRESETS: Record<GraphicsPreset, PresetConfig> = {
  minimum: {
    label: 'Minimum',
    resolutionScale: 0.5,
    maxPixelRatio: 0.85,
    viewDistance: 210,
    shadowsEnabled: false,
    shadowMapSize: 256,
    shadowDistance: 0,
    shadowQuality: 'off',
    csmShadows: false,
    csmCascades: 1,
    bloomEnabled: false,
    bloomMipmapBlur: false,
    reflectionQuality: 'off',
    planarReflections: false,
    dynamicReflection: false,
    rippleSimulation: false,
    parallaxOcclusion: false,
    leafTranslucency: false,
    volumetricSmoke: false,
    heatHaze: false,
    godRays: false,
    perObjectMotionBlur: false,
    postProcessingMode: 'off',
    antiAliasingMode: 'off',
    textureQuality: 'low',
    maxTextureSize: 256,
    anisotropy: 1,
    vegetationDensity: 'off',
    vegetationMultiplier: 0.0,
    npcDetail: 'low',
    trafficMultiplier: 0.42,
    pedestrianMultiplier: 0.25,
    particleQuality: 'low',
    animeVfxQuality: 'low',
    maxActiveMonsters: 4,
    maxActiveNpcs: 6,
    maxActiveParticles: 64,
    maxLoadedChunks: 6,
    targetFps: 30,
    maxPhysicsSubsteps: 2,
    npcAiHz: 10,
    enemyAiHz: 8,
    minimapHz: 8,
    hudHz: 8,
  },
  low: {
    label: 'Low (Performance)',
    resolutionScale: 0.68,
    maxPixelRatio: 1.0,
    viewDistance: 270,
    shadowsEnabled: false,
    shadowMapSize: 512,
    shadowDistance: 0,
    shadowQuality: 'off',
    csmShadows: false,
    csmCascades: 1,
    bloomEnabled: false,
    bloomMipmapBlur: false,
    reflectionQuality: 'off',
    planarReflections: false,
    dynamicReflection: false,
    rippleSimulation: false,
    parallaxOcclusion: false,
    leafTranslucency: false,
    volumetricSmoke: true,
    heatHaze: false,
    godRays: false,
    perObjectMotionBlur: false,
    postProcessingMode: 'off',
    antiAliasingMode: 'fxaa',
    textureQuality: 'low',
    maxTextureSize: 512,
    anisotropy: 1,
    vegetationDensity: 'low',
    vegetationMultiplier: 0.3,
    npcDetail: 'low',
    trafficMultiplier: 0.65,
    pedestrianMultiplier: 0.45,
    particleQuality: 'low',
    animeVfxQuality: 'low',
    maxActiveMonsters: 6,
    maxActiveNpcs: 10,
    maxActiveParticles: 96,
    maxLoadedChunks: 10,
    targetFps: 60,
    maxPhysicsSubsteps: 3,
    npcAiHz: 12,
    enemyAiHz: 10,
    minimapHz: 10,
    hudHz: 10,
  },
  medium: {
    label: 'Balanced',
    resolutionScale: 0.85,
    maxPixelRatio: 1.15,
    viewDistance: 370,
    shadowsEnabled: true,
    shadowMapSize: 1024,
    shadowDistance: 85,
    shadowQuality: 'low',
    csmShadows: false,
    csmCascades: 1,
    bloomEnabled: false,
    bloomMipmapBlur: false,
    reflectionQuality: 'low',
    planarReflections: false,
    dynamicReflection: false,
    rippleSimulation: false,
    parallaxOcclusion: false,
    leafTranslucency: false,
    volumetricSmoke: true,
    heatHaze: false,
    godRays: false,
    perObjectMotionBlur: false,
    postProcessingMode: 'off',
    antiAliasingMode: 'fxaa',
    textureQuality: 'medium',
    maxTextureSize: 512,
    anisotropy: 2,
    vegetationDensity: 'medium',
    vegetationMultiplier: 0.6,
    npcDetail: 'medium',
    trafficMultiplier: 0.85,
    pedestrianMultiplier: 0.7,
    particleQuality: 'medium',
    animeVfxQuality: 'medium',
    maxActiveMonsters: 9,
    maxActiveNpcs: 14,
    maxActiveParticles: 160,
    maxLoadedChunks: 14,
    targetFps: 60,
    maxPhysicsSubsteps: 3,
    npcAiHz: 18,
    enemyAiHz: 15,
    minimapHz: 12,
    hudHz: 10,
  },
  high: {
    label: 'High',
    resolutionScale: 1.0,
    maxPixelRatio: 1.35,
    viewDistance: 500,
    shadowsEnabled: true,
    shadowMapSize: 1536,
    shadowDistance: 135,
    shadowQuality: 'high',
    csmShadows: true,
    csmCascades: 2,
    bloomEnabled: true,
    bloomMipmapBlur: true,
    reflectionQuality: 'high',
    planarReflections: true,
    dynamicReflection: true,
    rippleSimulation: true,
    parallaxOcclusion: true,
    leafTranslucency: true,
    volumetricSmoke: true,
    heatHaze: false,
    godRays: true,
    perObjectMotionBlur: true,
    postProcessingMode: 'high',
    antiAliasingMode: 'msaa',
    textureQuality: 'high',
    maxTextureSize: 1024,
    anisotropy: 4,
    vegetationDensity: 'high',
    vegetationMultiplier: 0.88,
    npcDetail: 'high',
    trafficMultiplier: 1.0,
    pedestrianMultiplier: 0.95,
    particleQuality: 'high',
    animeVfxQuality: 'high',
    maxActiveMonsters: 12,
    maxActiveNpcs: 18,
    maxActiveParticles: 240,
    maxLoadedChunks: 20,
    targetFps: 60,
    maxPhysicsSubsteps: 4,
    npcAiHz: 24,
    enemyAiHz: 20,
    minimapHz: 15,
    hudHz: 12,
  },
  ultra: {
    label: 'Ultra',
    resolutionScale: 1.0,
    maxPixelRatio: 1.75,
    viewDistance: 640,
    shadowsEnabled: true,
    shadowMapSize: 2048,
    shadowDistance: 175,
    shadowQuality: 'ultra',
    csmShadows: true,
    csmCascades: 3,
    bloomEnabled: true,
    bloomMipmapBlur: true,
    reflectionQuality: 'ultra',
    planarReflections: true,
    dynamicReflection: true,
    rippleSimulation: true,
    parallaxOcclusion: true,
    leafTranslucency: true,
    volumetricSmoke: true,
    heatHaze: true,
    godRays: true,
    perObjectMotionBlur: true,
    postProcessingMode: 'high',
    antiAliasingMode: 'msaa',
    textureQuality: 'high',
    maxTextureSize: 1024,
    anisotropy: 8,
    vegetationDensity: 'high',
    vegetationMultiplier: 1.0,
    npcDetail: 'high',
    trafficMultiplier: 1.0,
    pedestrianMultiplier: 1.0,
    particleQuality: 'high',
    animeVfxQuality: 'high',
    maxActiveMonsters: 16,
    maxActiveNpcs: 22,
    maxActiveParticles: 320,
    maxLoadedChunks: 26,
    targetFps: 60,
    maxPhysicsSubsteps: 4,
    npcAiHz: 30,
    enemyAiHz: 24,
    minimapHz: 18,
    hudHz: 15,
  },
  auto: {
    // Conservative default metadata when preset === 'auto'; concrete tier is selected by hardware detection!
    label: 'Auto (Hardware)',
    resolutionScale: 0.72,
    maxPixelRatio: 1.0,
    viewDistance: 300,
    shadowsEnabled: false,
    shadowMapSize: 512,
    shadowDistance: 0,
    shadowQuality: 'off',
    csmShadows: false,
    csmCascades: 1,
    bloomEnabled: false,
    bloomMipmapBlur: false,
    reflectionQuality: 'off',
    planarReflections: false,
    dynamicReflection: false,
    rippleSimulation: false,
    parallaxOcclusion: false,
    leafTranslucency: false,
    volumetricSmoke: true,
    heatHaze: false,
    godRays: false,
    perObjectMotionBlur: false,
    postProcessingMode: 'off',
    antiAliasingMode: 'fxaa',
    textureQuality: 'medium',
    maxTextureSize: 512,
    anisotropy: 2,
    vegetationDensity: 'low',
    vegetationMultiplier: 0.45,
    npcDetail: 'medium',
    trafficMultiplier: 0.75,
    pedestrianMultiplier: 0.55,
    particleQuality: 'medium',
    animeVfxQuality: 'medium',
    maxActiveMonsters: 7,
    maxActiveNpcs: 11,
    maxActiveParticles: 128,
    maxLoadedChunks: 11,
    targetFps: 60,
    maxPhysicsSubsteps: 3,
    npcAiHz: 14,
    enemyAiHz: 12,
    minimapHz: 10,
    hudHz: 10,
  },
};

export const PRESET_LABELS: Record<GraphicsPreset, string> = {
  auto: 'Auto (Hardware)',
  minimum: 'Minimum',
  low: 'Low (Performance)',
  medium: 'Balanced',
  high: 'High',
  ultra: 'Ultra',
};

export const DEFAULT_SETTINGS: GameSettings = {
  // Default to Auto (Hardware) so unknown/ordinary laptops NEVER boot into Ultra or heavy High!
  graphicsPreset: 'auto',
  manualPresetOverride: false,
  resolutionScale: 0.78,
  resolutionScaleOption: 'auto',
  adaptiveQuality: true,
  autoPerformanceProtection: true,
  autoHardwarePreset: 'low',
  maxPixelRatio: 1.0,
  viewDistanceScale: 1.0,
  shadowQuality: 'low',
  shadowDistance: 85,
  csmShadowsEnabled: true,
  parallaxOcclusionEnabled: true,
  dynamicReflectionEnabled: true,
  leafTranslucencyEnabled: true,
  rippleSimulationEnabled: true,
  volumetricSmokeEnabled: true,
  heatHazeEnabled: true,
  godRaysEnabled: true,
  perObjectMotionBlurEnabled: true,
  perObjectMotionBlurStrength: 1.0,
  textureQuality: 'medium',
  vegetationDensity: 'medium',
  npcDetail: 'medium',
  particleQuality: 'medium',
  animeVfxQuality: 'medium',
  reflectionsMode: 'low',
  postProcessingMode: 'off',
  antiAliasingMode: 'fxaa',
  antiAliasing: 'fxaa',
  frameRateLimit: 60,
  bloomEnabled: false,
  weather: 'clear',
  timeOfDay: 'day',
  masterVolume: 0.78,
  musicVolume: 0.55,
  sfxVolume: 0.8,
  engineVolume: 0.72,
  reducedMotion: false,
  reducedFlashing: false,
  reducedFreezeFrames: false,
  cameraShakeScale: 1.0,
  showDevDashboard: false,
  invertY: false,
  mouseSensitivity: 1.0,
  touchControlsEnabled: true,
  touchSteeringMode: 'wheel',
  touchAutoThrottle: false,
  touchHapticFeedback: true,
  touchSteeringSensitivity: 1.0,
  transmission: 'automatic',
  speedUnit: 'kmh',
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
  // Gameplay, UI, Audio & Mobile UX defaults
  cameraSensitivity: 1.0,
  steeringSensitivity: 1.0,
  effectsVolume: 0.8,
  ambienceVolume: 0.6,
  muted: false,
  showDebugOverlay: false,
  simplifiedHud: false,
  pointerLockAim: true,
  lowPowerMode: false,
  weatherMode: 'auto',
  timeMode: 'cycle',
  trafficDensityScale: 1.0,
  effectsQuality: 0.8,
  touchControlsMode: 'auto',
  touchLayout: 'standard',
  touchButtonScale: 'standard',
  touchOpacity: 'standard',
  hapticFeedback: true,
};

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function isConcretePreset(p: unknown): p is ConcreteGraphicsPreset {
  return p === 'minimum' || p === 'low' || p === 'medium' || p === 'high' || p === 'ultra';
}

export function isGraphicsPreset(p: unknown): p is GraphicsPreset {
  return p === 'auto' || isConcretePreset(p);
}

export function resolveConcretePreset(
  preset: GraphicsPreset,
  autoHardwarePreset: ConcreteGraphicsPreset
): ConcreteGraphicsPreset {
  if (preset === 'auto') {
    return isConcretePreset(autoHardwarePreset) ? autoHardwarePreset : 'low';
  }
  return preset;
}

export function applyPresetToSettings(
  preset: GraphicsPreset,
  current: GameSettings,
  markManualOverride = true
): GameSettings {
  const cfg = GRAPHICS_PRESETS[preset];
  const concrete = preset === 'auto' ? current.autoHardwarePreset : preset;
  const concreteCfg = GRAPHICS_PRESETS[concrete];

  return {
    ...current,
    graphicsPreset: preset,
    manualPresetOverride: preset === 'auto' ? false : markManualOverride,
    resolutionScale: cfg.resolutionScale,
    resolutionScaleOption: 'auto',
    adaptiveQuality: true,
    maxPixelRatio: cfg.maxPixelRatio,
    viewDistanceScale: 1.0,
    shadowQuality: cfg.shadowQuality,
    shadowDistance: cfg.shadowDistance,
    csmShadowsEnabled: cfg.csmShadows,
    parallaxOcclusionEnabled: cfg.parallaxOcclusion,
    dynamicReflectionEnabled: cfg.dynamicReflection,
    leafTranslucencyEnabled: cfg.leafTranslucency,
    rippleSimulationEnabled: cfg.rippleSimulation,
    volumetricSmokeEnabled: cfg.volumetricSmoke,
    heatHazeEnabled: cfg.heatHaze,
    godRaysEnabled: cfg.godRays,
    perObjectMotionBlurEnabled: cfg.perObjectMotionBlur,
    textureQuality: cfg.textureQuality,
    vegetationDensity: cfg.vegetationDensity,
    npcDetail: cfg.npcDetail,
    particleQuality: cfg.particleQuality,
    animeVfxQuality: cfg.animeVfxQuality,
    reflectionsMode: concreteCfg.reflectionQuality === 'off' ? 'off' : cfg.dynamicReflection ? 'high' : 'low',
    postProcessingMode: cfg.postProcessingMode,
    antiAliasingMode: cfg.antiAliasingMode,
    bloomEnabled: cfg.bloomEnabled,
    frameRateLimit: concrete === 'minimum' ? 30 : 60,
    autoHardwarePreset: concrete,
  };
}

export function sanitizeSettings(raw: Partial<GameSettings> | null | undefined): GameSettings {
  const base: GameSettings = { ...DEFAULT_SETTINGS };
  if (!raw || typeof raw !== 'object') return base;

  // Backward-compatible preset parsing: preserve valid presets including legacy 'low'|'medium'|'high'|'ultra',
  // plus new 'auto'|'minimum'. Corrupted values safely fall back to 'low' (in ['low','medium','high','ultra']).
  if (isGraphicsPreset(raw.graphicsPreset)) {
    base.graphicsPreset = raw.graphicsPreset;
  } else if (raw.graphicsPreset !== undefined) {
    base.graphicsPreset = 'low';
  }

  if (typeof raw.manualPresetOverride === 'boolean') {
    base.manualPresetOverride = raw.manualPresetOverride;
  } else if (raw.graphicsPreset === 'high' || raw.graphicsPreset === 'ultra') {
    // Legacy saves that explicitly had 'high' or 'ultra' keep manualPresetOverride only if not auto-protection needed
    base.manualPresetOverride = true;
  }

  if (isConcretePreset(raw.autoHardwarePreset)) {
    base.autoHardwarePreset = raw.autoHardwarePreset;
  }

  if (typeof raw.resolutionScale === 'number' && Number.isFinite(raw.resolutionScale)) {
    base.resolutionScale = clamp(raw.resolutionScale, 0.4, 1.25);
  }
  if (
    raw.resolutionScaleOption === 'auto' ||
    raw.resolutionScaleOption === '50' ||
    raw.resolutionScaleOption === '65' ||
    raw.resolutionScaleOption === '75' ||
    raw.resolutionScaleOption === '85' ||
    raw.resolutionScaleOption === '100'
  ) {
    base.resolutionScaleOption = raw.resolutionScaleOption;
  }
  if (typeof raw.adaptiveQuality === 'boolean') base.adaptiveQuality = raw.adaptiveQuality;
  if (typeof raw.autoPerformanceProtection === 'boolean') {
    base.autoPerformanceProtection = raw.autoPerformanceProtection;
  }
  if (typeof raw.maxPixelRatio === 'number' && Number.isFinite(raw.maxPixelRatio)) {
    base.maxPixelRatio = clamp(raw.maxPixelRatio, 0.5, 2.0);
  }
  if (typeof raw.viewDistanceScale === 'number' && Number.isFinite(raw.viewDistanceScale)) {
    base.viewDistanceScale = clamp(raw.viewDistanceScale, 0.5, 1.3);
  }

  if (
    raw.shadowQuality === 'off' ||
    raw.shadowQuality === 'low' ||
    raw.shadowQuality === 'medium' ||
    raw.shadowQuality === 'high' ||
    raw.shadowQuality === 'ultra'
  ) {
    base.shadowQuality = raw.shadowQuality;
  }
  if (typeof raw.shadowDistance === 'number' && Number.isFinite(raw.shadowDistance)) {
    base.shadowDistance = clamp(raw.shadowDistance, 30, 220);
  }
  if (typeof raw.csmShadowsEnabled === 'boolean') base.csmShadowsEnabled = raw.csmShadowsEnabled;
  if (typeof raw.parallaxOcclusionEnabled === 'boolean') {
    base.parallaxOcclusionEnabled = raw.parallaxOcclusionEnabled;
  }
  if (typeof raw.dynamicReflectionEnabled === 'boolean') {
    base.dynamicReflectionEnabled = raw.dynamicReflectionEnabled;
  }
  if (typeof raw.leafTranslucencyEnabled === 'boolean') {
    base.leafTranslucencyEnabled = raw.leafTranslucencyEnabled;
  }
  if (typeof raw.rippleSimulationEnabled === 'boolean') {
    base.rippleSimulationEnabled = raw.rippleSimulationEnabled;
  }
  if (typeof raw.volumetricSmokeEnabled === 'boolean') {
    base.volumetricSmokeEnabled = raw.volumetricSmokeEnabled;
  }
  if (typeof raw.heatHazeEnabled === 'boolean') base.heatHazeEnabled = raw.heatHazeEnabled;
  if (typeof raw.godRaysEnabled === 'boolean') base.godRaysEnabled = raw.godRaysEnabled;
  if (typeof raw.perObjectMotionBlurEnabled === 'boolean') {
    base.perObjectMotionBlurEnabled = raw.perObjectMotionBlurEnabled;
  }
  if (typeof raw.perObjectMotionBlurStrength === 'number' && Number.isFinite(raw.perObjectMotionBlurStrength)) {
    base.perObjectMotionBlurStrength = clamp(raw.perObjectMotionBlurStrength, 0.0, 1.6);
  }
  if (raw.textureQuality === 'low' || raw.textureQuality === 'medium' || raw.textureQuality === 'high') {
    base.textureQuality = raw.textureQuality;
  }
  if (
    raw.vegetationDensity === 'off' ||
    raw.vegetationDensity === 'low' ||
    raw.vegetationDensity === 'medium' ||
    raw.vegetationDensity === 'high'
  ) {
    base.vegetationDensity = raw.vegetationDensity;
  }
  if (raw.npcDetail === 'low' || raw.npcDetail === 'medium' || raw.npcDetail === 'high') {
    base.npcDetail = raw.npcDetail;
  }
  if (raw.particleQuality === 'low' || raw.particleQuality === 'medium' || raw.particleQuality === 'high') {
    base.particleQuality = raw.particleQuality;
  }
  if (raw.animeVfxQuality === 'low' || raw.animeVfxQuality === 'medium' || raw.animeVfxQuality === 'high') {
    base.animeVfxQuality = raw.animeVfxQuality;
  }
  if (raw.reflectionsMode === 'off' || raw.reflectionsMode === 'low' || raw.reflectionsMode === 'high') {
    base.reflectionsMode = raw.reflectionsMode;
  }
  if (raw.postProcessingMode === 'off' || raw.postProcessingMode === 'low' || raw.postProcessingMode === 'high') {
    base.postProcessingMode = raw.postProcessingMode;
  }
  const rawAA = raw.antiAliasingMode ?? raw.antiAliasing;
  if (rawAA === 'off' || rawAA === 'fxaa' || rawAA === 'msaa') {
    base.antiAliasingMode = rawAA;
    base.antiAliasing = rawAA;
  }
  if (raw.frameRateLimit === 0 || raw.frameRateLimit === 30 || raw.frameRateLimit === 60 || raw.frameRateLimit === 120) {
    base.frameRateLimit = raw.frameRateLimit;
  }
  if (typeof raw.bloomEnabled === 'boolean') base.bloomEnabled = raw.bloomEnabled;

  const rawWeather = raw.weatherMode ?? raw.weather;
  if (
    rawWeather === 'auto' ||
    rawWeather === 'clear' ||
    rawWeather === 'cloudy' ||
    rawWeather === 'fog' ||
    rawWeather === 'golden' ||
    rawWeather === 'sunset' ||
    rawWeather === 'rain' ||
    rawWeather === 'overcast' ||
    rawWeather === 'cycle'
  ) {
    base.weatherMode = rawWeather;
    base.weather = rawWeather === 'auto' ? 'cycle' : rawWeather;
  }
  const rawTime = raw.timeMode ?? raw.timeOfDay;
  if (
    rawTime === 'day' ||
    rawTime === 'morning' ||
    rawTime === 'noon' ||
    rawTime === 'golden' ||
    rawTime === 'sunset' ||
    rawTime === 'night' ||
    rawTime === 'cycle'
  ) {
    base.timeMode = rawTime;
    base.timeOfDay = rawTime;
  }

  if (typeof raw.masterVolume === 'number' && Number.isFinite(raw.masterVolume)) {
    base.masterVolume = clamp(raw.masterVolume, 0, 1);
  }
  if (typeof raw.musicVolume === 'number' && Number.isFinite(raw.musicVolume)) {
    base.musicVolume = clamp(raw.musicVolume, 0, 1);
  }
  const rawSfx = raw.effectsVolume ?? raw.sfxVolume;
  if (typeof rawSfx === 'number' && Number.isFinite(rawSfx)) {
    base.effectsVolume = clamp(rawSfx, 0, 1);
    base.sfxVolume = base.effectsVolume;
  }
  if (typeof raw.ambienceVolume === 'number' && Number.isFinite(raw.ambienceVolume)) {
    base.ambienceVolume = clamp(raw.ambienceVolume, 0, 1);
  }
  if (typeof raw.engineVolume === 'number' && Number.isFinite(raw.engineVolume)) {
    base.engineVolume = clamp(raw.engineVolume, 0, 1);
  }
  if (typeof raw.muted === 'boolean') base.muted = raw.muted;
  if (typeof raw.reducedMotion === 'boolean') base.reducedMotion = raw.reducedMotion;
  if (typeof raw.reducedFlashing === 'boolean') base.reducedFlashing = raw.reducedFlashing;
  if (typeof raw.reducedFreezeFrames === 'boolean') base.reducedFreezeFrames = raw.reducedFreezeFrames;
  if (typeof raw.cameraShakeScale === 'number' && Number.isFinite(raw.cameraShakeScale)) {
    base.cameraShakeScale = clamp(raw.cameraShakeScale, 0, 1.5);
  }
  const rawDbg = raw.showDebugOverlay ?? raw.showDevDashboard;
  if (typeof rawDbg === 'boolean') {
    base.showDebugOverlay = rawDbg;
    base.showDevDashboard = rawDbg;
  }
  if (typeof raw.simplifiedHud === 'boolean') base.simplifiedHud = raw.simplifiedHud;
  if (typeof raw.pointerLockAim === 'boolean') base.pointerLockAim = raw.pointerLockAim;
  if (typeof raw.lowPowerMode === 'boolean') base.lowPowerMode = raw.lowPowerMode;
  if (typeof raw.invertY === 'boolean') base.invertY = raw.invertY;
  const rawCamSens = raw.cameraSensitivity ?? raw.mouseSensitivity;
  if (typeof rawCamSens === 'number' && Number.isFinite(rawCamSens)) {
    base.cameraSensitivity = clamp(rawCamSens, 0.3, 2.0);
    base.mouseSensitivity = base.cameraSensitivity;
  }
  const rawSteerSens = raw.steeringSensitivity ?? raw.touchSteeringSensitivity;
  if (typeof rawSteerSens === 'number' && Number.isFinite(rawSteerSens)) {
    base.steeringSensitivity = clamp(rawSteerSens, 0.4, 1.6);
    base.touchSteeringSensitivity = base.steeringSensitivity;
  }
  if (typeof raw.trafficDensityScale === 'number' && Number.isFinite(raw.trafficDensityScale)) {
    base.trafficDensityScale = clamp(raw.trafficDensityScale, 0.25, 1.3);
  }
  if (typeof raw.effectsQuality === 'number' && Number.isFinite(raw.effectsQuality)) {
    base.effectsQuality = clamp(raw.effectsQuality, 0.2, 1.0);
  }
  if (raw.touchControlsMode === 'auto' || raw.touchControlsMode === 'on' || raw.touchControlsMode === 'off') {
    base.touchControlsMode = raw.touchControlsMode;
    base.touchControlsEnabled = raw.touchControlsMode !== 'off';
  } else if (typeof raw.touchControlsEnabled === 'boolean') {
    base.touchControlsEnabled = raw.touchControlsEnabled;
    base.touchControlsMode = raw.touchControlsEnabled ? 'auto' : 'off';
  }
  if (raw.touchSteeringMode === 'wheel' || raw.touchSteeringMode === 'buttons') {
    base.touchSteeringMode = raw.touchSteeringMode;
  }
  if (typeof raw.touchAutoThrottle === 'boolean') base.touchAutoThrottle = raw.touchAutoThrottle;
  const rawHap = raw.hapticFeedback ?? raw.touchHapticFeedback;
  if (typeof rawHap === 'boolean') {
    base.hapticFeedback = rawHap;
    base.touchHapticFeedback = rawHap;
  }
  if (raw.touchLayout === 'standard' || raw.touchLayout === 'lefty') base.touchLayout = raw.touchLayout;
  if (raw.touchButtonScale === 'compact' || raw.touchButtonScale === 'standard' || raw.touchButtonScale === 'large') {
    base.touchButtonScale = raw.touchButtonScale;
  }
  if (raw.touchOpacity === 'subtle' || raw.touchOpacity === 'standard' || raw.touchOpacity === 'solid') {
    base.touchOpacity = raw.touchOpacity;
  }
  if (raw.transmission === 'automatic' || raw.transmission === 'manual') {
    base.transmission = raw.transmission;
  }
  if (raw.speedUnit === 'kmh' || raw.speedUnit === 'mph') {
    base.speedUnit = raw.speedUnit;
  }
  if (typeof raw.combatAimAssist === 'boolean') base.combatAimAssist = raw.combatAimAssist;
  if (typeof raw.animeVfxEnabled === 'boolean') base.animeVfxEnabled = raw.animeVfxEnabled;
  if (typeof raw.freezeFramesEnabled === 'boolean') base.freezeFramesEnabled = raw.freezeFramesEnabled;
  if (typeof raw.silhouetteFlashEnabled === 'boolean') base.silhouetteFlashEnabled = raw.silhouetteFlashEnabled;
  if (typeof raw.colorInvertFlashEnabled === 'boolean') base.colorInvertFlashEnabled = raw.colorInvertFlashEnabled;
  if (typeof raw.mangaSpeedLinesEnabled === 'boolean') base.mangaSpeedLinesEnabled = raw.mangaSpeedLinesEnabled;
  if (typeof raw.impactSparksEnabled === 'boolean') base.impactSparksEnabled = raw.impactSparksEnabled;
  if (typeof raw.weaponTrailsEnabled === 'boolean') base.weaponTrailsEnabled = raw.weaponTrailsEnabled;
  if (typeof raw.impactRingsEnabled === 'boolean') base.impactRingsEnabled = raw.impactRingsEnabled;
  if (typeof raw.cameraPunchInEnabled === 'boolean') base.cameraPunchInEnabled = raw.cameraPunchInEnabled;
  if (typeof raw.mangaImpactTextEnabled === 'boolean') base.mangaImpactTextEnabled = raw.mangaImpactTextEnabled;

  return base;
}

export function resolveGraphicsConfig(
  settings: GameSettings,
  adaptiveFactor: number | boolean,
  protection?: AutoProtectionModifiers | null
): ResolvedGraphicsConfig {
  const adaptiveOn =
    typeof adaptiveFactor === 'boolean' ? adaptiveFactor : settings.adaptiveQuality;
  const adaptiveScale =
    typeof adaptiveFactor === 'number' && Number.isFinite(adaptiveFactor)
      ? clamp(adaptiveFactor, 0.45, 1.0)
      : 1.0;

  // Determine active concrete preset (Auto uses hardware-detected concrete preset; never defaults unknown hardware to Ultra!)
  let activeConcrete = resolveConcretePreset(settings.graphicsPreset, settings.autoHardwarePreset);
  if (protection?.targetPresetOverride) {
    // Auto-protection can cap down to Low or Minimum under severe pressure
    const rank: Record<ConcreteGraphicsPreset, number> = { minimum: 0, low: 1, medium: 2, high: 3, ultra: 4 };
    if (rank[protection.targetPresetOverride] < rank[activeConcrete]) {
      activeConcrete = protection.targetPresetOverride;
    }
  }

  const preset = GRAPHICS_PRESETS[activeConcrete];
  const presetCeiling =
    activeConcrete === 'minimum'
      ? 0.55
      : activeConcrete === 'low'
        ? 0.78
        : activeConcrete === 'medium'
          ? 1.0
          : activeConcrete === 'high'
            ? 1.25
            : 1.75;

  const baseScale =
    settings.resolutionScaleOption === 'auto'
      ? Math.min(settings.resolutionScale, preset.resolutionScale)
      : Math.min(settings.resolutionScale, preset.resolutionScale);

  const protectResMult = protection ? protection.extraResolutionMultiplier : 1.0;
  const effectiveResolutionScale = clamp(
    baseScale * (adaptiveOn ? adaptiveScale : 1.0) * protectResMult,
    0.4,
    Math.min(1.0, preset.resolutionScale * 1.15)
  );

  // Shadows: strictly off on minimum & low, single lightweight shadow on medium, selective CSM only on high/ultra
  let shadowsEnabled = preset.shadowsEnabled && settings.shadowQuality !== 'off';
  let shadowQuality: ShadowQuality = preset.shadowQuality;
  let shadowMapSize = preset.shadowMapSize;
  let shadowDistance = Math.min(preset.shadowDistance, settings.shadowDistance);
  let csmShadows = preset.csmShadows && settings.csmShadowsEnabled;

  if (settings.shadowQuality === 'off') {
    shadowsEnabled = false;
    csmShadows = false;
    shadowDistance = 0;
  } else if (settings.shadowQuality === 'low') {
    shadowsEnabled = activeConcrete !== 'minimum';
    shadowQuality = 'low';
    shadowMapSize = 512;
    shadowDistance = Math.min(75, settings.shadowDistance);
    csmShadows = false;
  } else if (settings.shadowQuality === 'medium') {
    shadowsEnabled = true;
    shadowQuality = 'medium';
    shadowMapSize = 1024;
    shadowDistance = Math.min(115, settings.shadowDistance);
    csmShadows = activeConcrete === 'high' || activeConcrete === 'ultra' ? settings.csmShadowsEnabled : false;
  } else if (settings.shadowQuality === 'high') {
    shadowsEnabled = true;
    shadowQuality = 'high';
    shadowMapSize = 1536;
    shadowDistance = Math.min(155, settings.shadowDistance);
    csmShadows = (activeConcrete === 'high' || activeConcrete === 'ultra') && settings.csmShadowsEnabled;
  } else if (settings.shadowQuality === 'ultra') {
    shadowsEnabled = true;
    shadowQuality = 'ultra';
    shadowMapSize = 2048;
    shadowDistance = Math.min(200, settings.shadowDistance);
    csmShadows = (activeConcrete === 'high' || activeConcrete === 'ultra') && settings.csmShadowsEnabled;
  }

  if (protection?.forceDisableShadows) {
    shadowsEnabled = false;
    csmShadows = false;
    shadowQuality = 'off';
    shadowDistance = 0;
  }

  // Post-processing & Bloom: genuinely OFF on minimum, low, and medium unless user explicitly picks high AND preset allows
  let postProcessingMode: PostProcessingMode = 'off';
  if (!protection?.forceDisablePostProcessing) {
    if (settings.postProcessingMode === 'off') {
      postProcessingMode = 'off';
    } else if (settings.postProcessingMode === 'low') {
      postProcessingMode = activeConcrete === 'minimum' ? 'off' : 'low';
    } else {
      postProcessingMode = preset.postProcessingMode;
    }
  }
  const bloomEnabled =
    postProcessingMode !== 'off' &&
    preset.bloomEnabled &&
    settings.bloomEnabled &&
    !protection?.forceDisablePostProcessing;

  // Reflections: genuinely OFF on minimum & low, cheap sky IBL on medium, dynamic/planar only on high/ultra
  let dynamicReflection =
    preset.dynamicReflection &&
    settings.dynamicReflectionEnabled &&
    settings.reflectionsMode !== 'off' &&
    !protection?.forceDisableReflections;
  let planarReflections =
    preset.planarReflections &&
    settings.reflectionsMode !== 'off' &&
    !protection?.forceDisableReflections;
  let reflectionQuality = preset.reflectionQuality;

  if (protection?.forceDisableReflections || settings.reflectionsMode === 'off') {
    dynamicReflection = false;
    planarReflections = false;
    reflectionQuality = 'off';
  } else if (settings.reflectionsMode === 'low') {
    dynamicReflection = false;
    planarReflections = activeConcrete === 'high' || activeConcrete === 'ultra';
    reflectionQuality = activeConcrete === 'minimum' || activeConcrete === 'low' ? 'off' : 'low';
  }

  // Heavy AAA shaders gated strictly by concrete preset (NEVER active on minimum/low/medium unless high/ultra!)
  const allowHeavyShaders = activeConcrete === 'high' || activeConcrete === 'ultra';
  const parallaxOcclusion = allowHeavyShaders && preset.parallaxOcclusion && settings.parallaxOcclusionEnabled;
  const leafTranslucency = allowHeavyShaders && preset.leafTranslucency && settings.leafTranslucencyEnabled;
  const rippleSimulation = allowHeavyShaders && preset.rippleSimulation && settings.rippleSimulationEnabled;
  const heatHaze =
    activeConcrete === 'ultra' &&
    preset.heatHaze &&
    settings.heatHazeEnabled &&
    postProcessingMode === 'high' &&
    !protection?.forceDisablePostProcessing;
  const godRays =
    (activeConcrete === 'high' || activeConcrete === 'ultra') &&
    preset.godRays &&
    settings.godRaysEnabled &&
    postProcessingMode === 'high' &&
    !protection?.forceDisablePostProcessing;
  const perObjectMotionBlur =
    allowHeavyShaders &&
    preset.perObjectMotionBlur &&
    settings.perObjectMotionBlurEnabled &&
    settings.perObjectMotionBlurStrength > 0.05 &&
    postProcessingMode === 'high' &&
    !protection?.forceDisablePostProcessing;
  const volumetricSmoke =
    preset.volumetricSmoke &&
    settings.volumetricSmokeEnabled &&
    !protection?.forceLowEffects &&
    activeConcrete !== 'minimum';

  // Texture quality cap
  const effectiveTextureQuality: TextureQualityLevel =
    activeConcrete === 'minimum' || protection?.forceLowEffects
      ? 'low'
      : settings.textureQuality === 'low'
        ? 'low'
        : activeConcrete === 'low' && settings.textureQuality === 'high'
          ? 'medium'
          : settings.textureQuality;
  const maxTextureSize =
    effectiveTextureQuality === 'low'
      ? Math.min(512, preset.maxTextureSize)
      : effectiveTextureQuality === 'medium'
        ? Math.min(1024, Math.max(512, preset.maxTextureSize))
        : preset.maxTextureSize;
  const anisotropy = effectiveTextureQuality === 'low' ? 1 : Math.min(preset.anisotropy, effectiveTextureQuality === 'medium' ? 2 : 8);

  // Vegetation density
  let vegLevel: VegetationDensityLevel =
    protection?.forceLowEffects && settings.vegetationDensity === 'high'
      ? 'low'
      : settings.vegetationDensity === 'off'
        ? 'off'
        : activeConcrete === 'minimum'
          ? 'off'
          : activeConcrete === 'low' && settings.vegetationDensity === 'high'
            ? 'medium'
            : settings.vegetationDensity;
  const vegetationMultiplier =
    vegLevel === 'off'
      ? 0.0
      : (vegLevel === 'low' ? 0.3 : vegLevel === 'medium' ? 0.62 : 0.95) *
        preset.vegetationMultiplier *
        (protection?.forceLowEffects ? 0.5 : 1.0);

  // NPC, Particle & Anime VFX quality
  const npcDetail: DetailQualityLevel =
    activeConcrete === 'minimum' || protection?.forceLowEffects
      ? 'low'
      : activeConcrete === 'low' && settings.npcDetail === 'high'
        ? 'medium'
        : settings.npcDetail;
  const particleQuality: DetailQualityLevel =
    activeConcrete === 'minimum' || activeConcrete === 'low' || protection?.forceLowEffects
      ? 'low'
      : settings.particleQuality;
  const animeVfxQuality: DetailQualityLevel =
    activeConcrete === 'minimum' || protection?.forceLowEffects
      ? 'low'
      : activeConcrete === 'low' && settings.animeVfxQuality === 'high'
        ? 'medium'
        : settings.animeVfxQuality;

  const npcMult = protection?.npcDensityMultiplier ?? 1.0;
  const trafficMultiplier = clamp(
    preset.trafficMultiplier * (npcDetail === 'low' ? 0.72 : npcDetail === 'high' ? 1.1 : 1.0) * npcMult,
    0.25,
    1.0
  );
  const pedestrianMultiplier = clamp(
    preset.pedestrianMultiplier * (npcDetail === 'low' ? 0.68 : npcDetail === 'high' ? 1.1 : 1.0) * npcMult,
    0.15,
    1.0
  );

  // View distance
  const viewDistance = Math.round(
    preset.viewDistance * clamp(settings.viewDistanceScale, 0.5, 1.25) * (protection?.viewDistanceMultiplier ?? 1.0)
  );

  const maxActiveParticles =
    particleQuality === 'low'
      ? Math.min(96, preset.maxActiveParticles)
      : particleQuality === 'medium'
        ? Math.min(192, preset.maxActiveParticles)
        : preset.maxActiveParticles;

  const dprCap = Math.min(
    presetCeiling,
    settings.maxPixelRatio,
    protection?.forceLowEffects ? 1.0 : 2.0
  );

  const targetFps = preset.targetFps;
  const frameRateLimit = settings.frameRateLimit;

  const particleScaleVal = clamp(
    (particleQuality === 'low' ? 0.4 : particleQuality === 'medium' ? 0.72 : 1.0) *
      (protection?.forceLowEffects ? 0.5 : 1.0) *
      settings.effectsQuality,
    0.15,
    1.0
  );
  const cloudQuality: 'off' | 'low' | 'medium' | 'high' =
    activeConcrete === 'minimum'
      ? 'off'
      : activeConcrete === 'low' || protection?.forceLowEffects
        ? 'low'
        : activeConcrete === 'medium'
          ? 'medium'
          : 'high';
  const shaderQuality: 'low' | 'medium' | 'high' | 'ultra' =
    activeConcrete === 'ultra'
      ? 'ultra'
      : activeConcrete === 'high'
        ? 'high'
        : activeConcrete === 'medium'
          ? 'medium'
          : 'low';
  const effectiveTargetFps = settings.lowPowerMode ? 30 : targetFps;
  const effectiveFrameLimit: FrameRateLimitOption =
    settings.lowPowerMode && settings.frameRateLimit === 0 ? 30 : settings.frameRateLimit;
  const reflectionsMode: ReflectionsMode =
    reflectionQuality === 'off'
      ? 'off'
      : reflectionQuality === 'low'
        ? 'low'
        : 'high';

  return {
    activeConcretePreset: activeConcrete,
    preset: activeConcrete,
    shaderQuality,
    resolutionScale: preset.resolutionScale,
    effectiveResolutionScale,
    minResolutionScale: activeConcrete === 'minimum' ? 0.45 : activeConcrete === 'low' ? 0.55 : 0.65,
    dprCap,
    maxDpr: dprCap,
    maxPixelRatio: dprCap,
    viewDistance,
    shadowsEnabled,
    shadowMapSize,
    shadowDistance,
    shadowQuality,
    csmShadows,
    csmShadowsEnabled: csmShadows,
    csmCascades: preset.csmCascades,
    bloomEnabled,
    bloomMipmapBlur: preset.bloomMipmapBlur,
    reflectionQuality,
    reflectionsMode,
    planarReflections,
    planarWaterReflections: planarReflections,
    dynamicReflection,
    dynamicReflectionEnabled: dynamicReflection,
    rippleSimulation,
    rippleSimulationEnabled: rippleSimulation,
    parallaxOcclusion,
    parallaxOcclusionEnabled: parallaxOcclusion,
    leafTranslucency,
    leafTranslucencyEnabled: leafTranslucency,
    volumetricSmoke,
    volumetricSmokeEnabled: volumetricSmoke,
    heatHaze,
    heatHazeEnabled: heatHaze,
    godRays,
    perObjectMotionBlur,
    perObjectMotionBlurEnabled: perObjectMotionBlur,
    perObjectMotionBlurStrength: settings.perObjectMotionBlurStrength,
    postProcessingMode,
    antiAliasingMode: preset.antiAliasingMode,
    antialiasingMode: preset.antiAliasingMode === 'msaa',
    textureQuality: effectiveTextureQuality,
    maxTextureSize,
    anisotropy,
    vegetationDensity: vegLevel,
    vegetationMultiplier,
    npcDetail,
    npcDensity: clamp(settings.trafficDensityScale * (protection ? protection.npcDensityMultiplier : 1.0), 0.25, 1.15),
    trafficMultiplier,
    pedestrianMultiplier,
    particleQuality,
    particleScale: particleScaleVal,
    cloudQuality,
    animeVfxQuality,
    maxActiveMonsters: preset.maxActiveMonsters,
    maxActiveNpcs: preset.maxActiveNpcs,
    maxActiveParticles,
    maxLoadedChunks: preset.maxLoadedChunks,
    targetFps: effectiveTargetFps,
    targetFrameMs: 1000 / Math.max(15, effectiveTargetFps),
    frameRateLimit: effectiveFrameLimit,
    maxPhysicsSubsteps: preset.maxPhysicsSubsteps,
    npcAiHz: preset.npcAiHz,
    enemyAiHz: preset.enemyAiHz,
    minimapHz: preset.minimapHz,
    hudHz: preset.hudHz,
  };
}
