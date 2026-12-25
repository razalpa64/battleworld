export type GraphicsPreset = 'low' | 'medium' | 'high' | 'ultra';
export type SpeedUnit = 'kmh' | 'mph';
export type TransmissionMode = 'automatic' | 'manual';
export type FrameRateLimit = 0 | 30 | 60 | 120;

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
};

export function detectRecommendedPreset(): GraphicsPreset {
  if (typeof window === 'undefined') return 'high';
  const nav = navigator as Navigator & { deviceMemory?: number };
  const isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 1;
  const cores = navigator.hardwareConcurrency ?? 4;
  const mem = nav.deviceMemory ?? 8;
  const smallScreen = Math.min(window.innerWidth, window.innerHeight) < 540;
  if (isTouch && smallScreen) return 'low';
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

  return {
    preset: settings.graphicsPreset,
    effectiveResolutionScale,
    maxDpr: p.maxDpr,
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
  };
}
