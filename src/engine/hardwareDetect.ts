import * as THREE from 'three';
import { ConcreteGraphicsPreset } from '../game/settings';

export type HardwareTier = 'software' | 'low' | 'medium' | 'high' | 'ultra';

export interface HardwareEnvironmentInput {
  webglVersion: 0 | 1 | 2;
  maxTextureSize: number;
  maxRenderbufferSize: number;
  maxVertexUniformVectors: number;
  supportsColorBufferFloat: boolean;
  supportsHalfFloatLinear: boolean;
  supportsTimerQuery: boolean;
  supportsContextLost: boolean;
  rendererString: string;
  vendorString: string;
  deviceMemoryGB: number | null;
  hardwareConcurrency: number;
  devicePixelRatio: number;
  screenWidth: number;
  screenHeight: number;
  isTouchDevice: boolean;
  isMobileUserAgent: boolean;
}

export interface HardwareProfile {
  tier: HardwareTier;
  recommendedPreset: ConcreteGraphicsPreset;
  gpuLabel: string;
  gpuRenderer: string;
  rendererString: string;
  cores: number;
  summary: string;
  webglVersion: 0 | 1 | 2;
  maxTextureSize: number;
  maxSafeTextureSize: number;
  maxSafeDpr: number;
  supportsFloatRT: boolean;
  supportsMSAA: boolean;
  supportsTimerQuery: boolean;
  isSoftwareRenderer: boolean;
  isIntegratedGpu: boolean;
  isDiscreteGpu: boolean;
  isMobile: boolean;
  deviceMemoryGB: number | null;
  hardwareConcurrency: number;
  screenWidth: number;
  screenHeight: number;
  devicePixelRatio: number;
  reasons: string[];
}

export interface RenderContextPlan {
  antialias: boolean;
  powerPreference: WebGLPowerPreference;
  precision: 'highp' | 'mediump' | 'lowp';
  maxDpr: number;
  initialPreset: ConcreteGraphicsPreset;
  hardware: HardwareProfile;
}

function safeNavigator(): Navigator | null {
  return typeof navigator !== 'undefined' ? navigator : null;
}

function safeWindow(): Window | null {
  return typeof window !== 'undefined' ? window : null;
}

export function classifyGpuString(renderer: string, vendor: string): {
  isSoftware: boolean;
  isIntegrated: boolean;
  isDiscrete: boolean;
  gpuLabel: string;
} {
  const combined = `${renderer} ${vendor}`.toLowerCase();

  const isSoftware =
    /swiftshader|llvmpipe|softpipe|software|basic render|microsoft basic|gdi generic|virtualbox|mesa offscreen/.test(
      combined
    );

  const isIntegrated =
    /intel.*(hd|uhd|iris|xe)|mali|adreno|powervr|apple gpu|apple m[1-4]|radeon(\(tm\))?\s*(vega|graphics|680m|780m|880m)|radeon\s+graphics|radeon\s+rx\s+vega/.test(
      combined
    );

  const isMobileGpu = /mali|adreno|powervr|apple a\d|mobile|qualcomm|arm/.test(combined);

  const isDiscrete =
    !isSoftware &&
    !isMobileGpu &&
    /nvidia|geforce|rtx|gtx|quadro|radeon\s+rx\s+\d|radeon\s+pro|rx\s+5\d{3}|rx\s+6\d{3}|rx\s+7\d{3}|rx\s+8\d{3}|rx\s+9\d{3}|arc\s+[ab]\d{3}/.test(
      combined
    );

  let gpuLabel = renderer.trim() || vendor.trim() || 'Unknown GPU';
  if (gpuLabel.length > 56) gpuLabel = gpuLabel.slice(0, 53) + '...';

  return {
    isSoftware,
    isIntegrated: isIntegrated && !isDiscrete,
    isDiscrete,
    gpuLabel,
  };
}

/**
 * Pure hardware classifier: converts probed WebGL & device capabilities into a safe HardwareProfile.
 * Conservative by default — unknown or laptop integrated hardware NEVER receives Ultra or heavy High on boot.
 */
export function classifyHardwareEnvironment(env: HardwareEnvironmentInput): HardwareProfile {
  const gpu = classifyGpuString(env.rendererString, env.vendorString);
  const reasons: string[] = [];
  const totalPixels = Math.max(1, env.screenWidth * env.screenHeight);
  const isHighDpiLaptop =
    !env.isMobileUserAgent && !env.isTouchDevice && env.devicePixelRatio >= 1.35 && totalPixels <= 2560 * 1600;

  let tier: HardwareTier = 'low';
  let recommendedPreset: ConcreteGraphicsPreset = 'low';
  let maxSafeTextureSize = 512;
  let maxSafeDpr = 1.0;

  // 1. Software renderer or missing WebGL2 -> Minimum
  if (env.webglVersion === 0 || gpu.isSoftware) {
    tier = 'software';
    recommendedPreset = 'minimum';
    maxSafeTextureSize = 256;
    maxSafeDpr = 0.75;
    reasons.push(
      env.webglVersion === 0
        ? 'WebGL unavailable — selecting Minimum fallback'
        : `Software rasterizer detected (${gpu.gpuLabel}) — Minimum preset`
    );
  }
  // 2. Mobile / small screen / low memory / low CPU -> Minimum or Low
  else if (env.isMobileUserAgent || (env.isTouchDevice && Math.min(env.screenWidth, env.screenHeight) < 820)) {
    if ((env.deviceMemoryGB !== null && env.deviceMemoryGB <= 3) || env.hardwareConcurrency <= 4 || !env.supportsColorBufferFloat) {
      tier = 'low';
      recommendedPreset = 'minimum';
      maxSafeTextureSize = 256;
      maxSafeDpr = 0.85;
      reasons.push('Mobile/low-memory device — Minimum preset for stable framerate');
    } else {
      tier = 'low';
      recommendedPreset = 'low';
      maxSafeTextureSize = 512;
      maxSafeDpr = 1.0;
      reasons.push('Mobile/touch device — Low Performance preset');
    }
  }
  // 3. Integrated GPU or modest laptop (Intel UHD/HD/Iris, Vega, Apple M-series laptop, <=8GB RAM, <=4 cores, high-DPI laptop)
  else if (
    gpu.isIntegrated ||
    env.isMobileUserAgent ||
    (env.deviceMemoryGB !== null && env.deviceMemoryGB <= 4) ||
    env.hardwareConcurrency <= 4 ||
    env.maxTextureSize <= 4096 ||
    !env.supportsColorBufferFloat ||
    !env.supportsHalfFloatLinear
  ) {
    // Distinguish weak integrated laptop (HD/UHD/Vega/low cores/<=4GB) vs strong modern Apple M / Iris Xe
    const isStrongIntegrated =
      /apple m[1-4]|iris\(r\)\s+xe|iris xe|780m|880m/.test(`${env.rendererString} ${env.vendorString}`.toLowerCase()) &&
      env.webglVersion === 2 &&
      env.supportsColorBufferFloat &&
      env.hardwareConcurrency >= 8 &&
      (env.deviceMemoryGB === null || env.deviceMemoryGB >= 8);

    if (isStrongIntegrated) {
      tier = 'medium';
      recommendedPreset = 'medium';
      maxSafeTextureSize = 512;
      maxSafeDpr = Math.min(env.devicePixelRatio, 1.1);
      reasons.push(`Capable integrated GPU (${gpu.gpuLabel}) — Balanced preset with conservative DPR`);
    } else {
      tier = 'low';
      recommendedPreset = 'low';
      maxSafeTextureSize = 512;
      maxSafeDpr = 1.0;
      reasons.push(
        gpu.isIntegrated
          ? `Integrated GPU detected (${gpu.gpuLabel}) — Low Performance preset for smooth 30–60 FPS`
          : 'Conservative device capability profile — Low Performance preset'
      );
    }
  }
  // 4. Discrete GPU detected (NVIDIA GeForce / AMD Radeon RX / Intel Arc)
  else if (gpu.isDiscrete && env.webglVersion === 2 && env.supportsColorBufferFloat) {
    const highResDesktop = totalPixels >= 2560 * 1440;
    const highEndDiscrete =
      /rtx\s*(3060|3070|3080|3090|4060|4070|4080|4090|50\d{2})|rx\s*(67\d{2}|68\d{2}|69\d{2}|78\d{2}|79\d{2}|90\d{2})/.test(
        env.rendererString.toLowerCase()
      ) &&
      env.hardwareConcurrency >= 8 &&
      (env.deviceMemoryGB === null || env.deviceMemoryGB >= 8);

    if (highEndDiscrete && !isHighDpiLaptop && !highResDesktop) {
      tier = 'high';
      recommendedPreset = 'medium'; // Safe boot: even strong discrete GPUs start in Balanced (smooth 60 FPS) and can opt into High/Ultra!
      maxSafeTextureSize = 1024;
      maxSafeDpr = Math.min(env.devicePixelRatio, 1.35);
      reasons.push(`Discrete GPU detected (${gpu.gpuLabel}) — Balanced 60 FPS default (High/Ultra optional)`);
    } else {
      tier = 'medium';
      recommendedPreset = 'medium';
      maxSafeTextureSize = 512;
      maxSafeDpr = Math.min(env.devicePixelRatio, 1.2);
      reasons.push(`Discrete GPU detected (${gpu.gpuLabel}) — Balanced preset`);
    }
  }
  // 5. Unknown hardware -> Conservative Low Performance Mode (NEVER Ultra or heavy High!)
  else {
    tier = 'low';
    recommendedPreset = 'low';
    maxSafeTextureSize = 512;
    maxSafeDpr = 1.0;
    reasons.push(`Unknown GPU profile (${gpu.gpuLabel}) — safe Low Performance default`);
  }

  const currentTier = tier as HardwareTier;
  const supportsFloatRT =
    env.webglVersion === 2 &&
    env.supportsColorBufferFloat &&
    env.supportsHalfFloatLinear &&
    (currentTier === 'medium' || currentTier === 'high' || currentTier === 'ultra');

  const supportsMSAA =
    env.webglVersion === 2 &&
    !gpu.isSoftware &&
    !env.isTouchDevice &&
    (currentTier === 'medium' || currentTier === 'high' || currentTier === 'ultra');

  const summary = `${currentTier.toUpperCase()} hardware → Auto starts on ${recommendedPreset.toUpperCase()} (${gpu.gpuLabel})`;

  return {
    tier: currentTier,
    recommendedPreset,
    gpuLabel: gpu.gpuLabel,
    gpuRenderer: env.rendererString || gpu.gpuLabel,
    rendererString: env.rendererString,
    cores: env.hardwareConcurrency,
    summary,
    webglVersion: env.webglVersion,
    maxTextureSize: env.maxTextureSize,
    maxSafeTextureSize: Math.min(maxSafeTextureSize, Math.max(256, env.maxTextureSize)),
    maxSafeDpr,
    supportsFloatRT,
    supportsMSAA,
    supportsTimerQuery: env.supportsTimerQuery,
    isSoftwareRenderer: gpu.isSoftware,
    isIntegratedGpu: gpu.isIntegrated,
    isDiscreteGpu: gpu.isDiscrete,
    isMobile: env.isMobileUserAgent || (env.isTouchDevice && Math.min(env.screenWidth, env.screenHeight) < 820),
    deviceMemoryGB: env.deviceMemoryGB,
    hardwareConcurrency: env.hardwareConcurrency,
    screenWidth: env.screenWidth,
    screenHeight: env.screenHeight,
    devicePixelRatio: env.devicePixelRatio,
    reasons,
  };
}

/**
 * Probes the actual browser & WebGL context safely without leaking temporary WebGL contexts.
 * Note: probes an offscreen scratch canvas only if needed, or reads directly from an existing WebGLRenderer.
 */
export function probeHardwareProfile(existingRenderer?: THREE.WebGLRenderer | null): HardwareProfile {
  const win = safeWindow();
  const nav = safeNavigator();

  const isTouchDevice = Boolean(
    nav && ((nav.maxTouchPoints ?? 0) > 0 || ('ontouchstart' in (win ?? {})))
  );
  const ua = nav?.userAgent ?? '';
  const isMobileUserAgent = /android|iphone|ipad|ipod|mobile/i.test(ua);

  const deviceMemoryRaw = (nav as unknown as { deviceMemory?: number } | null)?.deviceMemory;
  const deviceMemoryGB =
    typeof deviceMemoryRaw === 'number' && Number.isFinite(deviceMemoryRaw) ? deviceMemoryRaw : null;

  const hardwareConcurrency =
    typeof nav?.hardwareConcurrency === 'number' && nav.hardwareConcurrency > 0
      ? nav.hardwareConcurrency
      : 4;

  const screenWidth = win?.innerWidth ?? 1280;
  const screenHeight = win?.innerHeight ?? 720;
  const devicePixelRatio = Math.max(0.5, win?.devicePixelRatio ?? 1);

  let webglVersion: 0 | 1 | 2 = 0;
  let maxTextureSize = 4096;
  let maxRenderbufferSize = 4096;
  let maxVertexUniformVectors = 256;
  let supportsColorBufferFloat = false;
  let supportsHalfFloatLinear = false;
  let supportsTimerQuery = false;
  let supportsContextLost = true;
  let rendererString = '';
  let vendorString = '';

  let gl: WebGLRenderingContext | WebGL2RenderingContext | null = null;
  let scratchCanvas: HTMLCanvasElement | null = null;

  try {
    if (existingRenderer && typeof existingRenderer.getContext === 'function') {
      gl = existingRenderer.getContext() as WebGLRenderingContext | WebGL2RenderingContext;
    } else if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
      scratchCanvas = document.createElement('canvas');
      scratchCanvas.width = 16;
      scratchCanvas.height = 16;
      const attrs: WebGLContextAttributes = {
        antialias: false,
        depth: false,
        stencil: false,
        powerPreference: 'default',
        failIfMajorPerformanceCaveat: false,
      };
      gl = (scratchCanvas.getContext('webgl2', attrs) ??
        scratchCanvas.getContext('webgl', attrs) ??
        scratchCanvas.getContext('experimental-webgl', attrs)) as
        | WebGLRenderingContext
        | WebGL2RenderingContext
        | null;
    }

    if (gl) {
      const isWebGL2 =
        typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;
      webglVersion = isWebGL2 ? 2 : 1;
      maxTextureSize = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 4096;
      maxRenderbufferSize = Number(gl.getParameter(gl.MAX_RENDERBUFFER_SIZE)) || 4096;
      maxVertexUniformVectors = Number(gl.getParameter(gl.MAX_VERTEX_UNIFORM_VECTORS)) || 256;
      supportsColorBufferFloat = Boolean(
        isWebGL2 && gl.getExtension('EXT_color_buffer_float')
      );
      supportsHalfFloatLinear = Boolean(
        isWebGL2 || gl.getExtension('OES_texture_half_float_linear')
      );
      supportsTimerQuery = Boolean(
        isWebGL2 && gl.getExtension('EXT_disjoint_timer_query_webgl2')
      );

      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      if (dbg) {
        rendererString = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '');
        vendorString = String(gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) || '');
      } else {
        rendererString = String(gl.getParameter(gl.RENDERER) || '');
        vendorString = String(gl.getParameter(gl.VENDOR) || '');
      }
    }
  } catch {
    // Headless/test/sandbox fallback handled cleanly below
  } finally {
    // Release scratch WebGL context immediately so we NEVER leak WebGL contexts!
    if (scratchCanvas && gl && !existingRenderer) {
      try {
        const lose = gl.getExtension('WEBGL_lose_context');
        lose?.loseContext();
      } catch {
        // ignore
      }
      scratchCanvas.width = 0;
      scratchCanvas.height = 0;
    }
  }

  // In headless/Node/happy-dom tests where no real WebGL exists, return a safe conservative Low profile
  if (!gl) {
    rendererString = 'Headless / No WebGL Context';
    vendorString = 'Unknown';
  }

  return classifyHardwareEnvironment({
    webglVersion,
    maxTextureSize,
    maxRenderbufferSize,
    maxVertexUniformVectors,
    supportsColorBufferFloat,
    supportsHalfFloatLinear,
    supportsTimerQuery,
    supportsContextLost,
    rendererString,
    vendorString,
    deviceMemoryGB,
    hardwareConcurrency,
    devicePixelRatio,
    screenWidth,
    screenHeight,
    isTouchDevice,
    isMobileUserAgent,
  });
}

/**
 * Probes hardware BEFORE constructing WebGLRenderer so we can safely choose MSAA, DPR cap,
 * and powerPreference without ever allocating an oversized MSAA WebGL context on unknown laptops.
 */
export function planRenderContext(existingRenderer?: THREE.WebGLRenderer | null): RenderContextPlan {
  const hardware = probeHardwareProfile(existingRenderer);
  const antialias = hardware.supportsMSAA && hardware.tier === 'high';
  const powerPreference: WebGLPowerPreference =
    hardware.tier === 'high' ? 'high-performance' : 'default';
  return {
    antialias,
    powerPreference,
    precision: hardware.tier === 'software' ? 'mediump' : 'highp',
    maxDpr: hardware.maxSafeDpr,
    initialPreset: hardware.recommendedPreset,
    hardware,
  };
}

/**
 * Recommends a concrete preset after observing real frame times over a sustained window.
 * Uses hysteresis so momentary shader compilation or tab switches do NOT cause unnecessary downgrades.
 */
export function evaluateObservedFrameBudget(
  avgFrameMs: number,
  p95FrameMs: number,
  currentPreset: ConcreteGraphicsPreset
): ConcreteGraphicsPreset {
  const order: ConcreteGraphicsPreset[] = ['minimum', 'low', 'medium', 'high', 'ultra'];
  const idx = Math.max(0, order.indexOf(currentPreset));
  // Sustained severe lag (>48ms avg or >72ms p95) -> step down aggressively
  if (avgFrameMs > 48 || p95FrameMs > 72) {
    return order[Math.max(0, idx - 2)];
  }
  // Sustained below 28 FPS (>35ms avg or >45ms p95) -> step down one level
  if (avgFrameMs > 35 || p95FrameMs > 45) {
    return order[Math.max(0, idx - 1)];
  }
  // Very smooth 60 FPS (<12.5ms avg and <16ms p95) -> allow stepping up at most to 'medium' (never auto-jump to 'ultra'!)
  if (avgFrameMs < 12.5 && p95FrameMs < 16 && idx < 2) {
    return order[idx + 1];
  }
  return currentPreset;
}
