import * as THREE from 'three';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import { LoadedAssets } from './assetLoader';
import { GraphicsPreset } from '../game/settings';
import { createAtmosphericSkyMaterial, createEmissiveGlowSpriteData, SharedShaderUniforms } from './shaders';

export type WeatherMode = 'clear' | 'partly_cloudy' | 'rain' | 'storm' | 'fog' | 'snow';
export type Season = 'spring' | 'summer' | 'autumn' | 'winter';

export interface WeatherClimateSystem {
  update: (
    dt: number,
    elapsed: number,
    playerPos: THREE.Vector3,
    cameraPos: THREE.Vector3,
    preset: GraphicsPreset,
    viewDistance: number
  ) => void;
  setWeather: (w: WeatherMode, jumpClock?: boolean) => void;
  setSeason: (s: Season) => void;
  setTimeOfDay: (hours: number) => void;
  setAutoCycle: (enabled: boolean) => void;
  setPresetLock: (weather: 'auto' | 'clear' | 'cloudy' | 'rain' | 'fog' | 'sunset', time: 'cycle' | 'morning' | 'noon' | 'sunset' | 'night') => void;
  getWeatherLabel: () => string;
  getClockLabel: () => string;
  getSeasonLabel: () => string;
  getNightFactor: () => number;
  getRainIntensity: () => number;
  getWetness: () => number;
  getHourOfDay: () => number;
  isNight: () => boolean;
  readonly nightFactor: number;
  readonly wetness: number;
  readonly timeLabel: string;
  readonly weather: WeatherMode;
  readonly festival: boolean;
  readonly sunLight: THREE.DirectionalLight;
  readonly sunIntensity: number;
  readonly windDir: THREE.Vector2;
  setDynamicEnvManaged: (managed: boolean) => void;
  setEnvIblEnabled: (enabled: boolean) => void;
  warmEnvIbl: () => void;
  setShadowQuality: (enabled: boolean, mapSize: number) => void;
  setFestival: (on: boolean) => void;
  dispose: () => void;
}

export type WeatherSystem = WeatherClimateSystem;
export const createWeatherSystem = createWeatherClimateSystem;

const WEATHER_LABELS: Record<WeatherMode, string> = {
  clear: 'SUNNY',
  partly_cloudy: 'CLOUDY',
  rain: 'RAIN',
  storm: 'STORM',
  fog: 'FOG',
  snow: 'SNOW',
};

const SEASON_LABELS: Record<Season, string> = {
  spring: 'SPRING',
  summer: 'SUMMER',
  autumn: 'AUTUMN',
  winter: 'WINTER',
};

function createParticleTexture(kind: 'rain' | 'snow' | 'petal'): THREE.Texture {
  if (typeof document === 'undefined') {
    const rgba = kind === 'rain' ? [180, 215, 255, 180] : kind === 'petal' ? [245, 200, 210, 150] : [255, 255, 255, 200];
    const t = new THREE.DataTexture(new Uint8Array(rgba), 1, 1);
    t.needsUpdate = true;
    return t;
  }
  const c = document.createElement('canvas');
  c.width = 32;
  c.height = 32;
  const ctx = c.getContext('2d');
  if (!ctx) {
    const t = new THREE.DataTexture(new Uint8Array([255, 255, 255, 200]), 1, 1);
    t.needsUpdate = true;
    return t;
  }
  ctx.clearRect(0, 0, 32, 32);
  if (kind === 'rain') {
    const g = ctx.createLinearGradient(16, 0, 16, 32);
    g.addColorStop(0, 'rgba(210,235,255,0)');
    g.addColorStop(0.35, 'rgba(215,238,255,0.72)');
    g.addColorStop(1, 'rgba(230,245,255,0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(14, 0, 4, 32);
  } else {
    const g = ctx.createRadialGradient(16, 16, 2, 16, 16, 15);
    if (kind === 'petal') {
      g.addColorStop(0, 'rgba(252,218,224,0.78)');
      g.addColorStop(0.55, 'rgba(244,190,204,0.45)');
      g.addColorStop(1, 'rgba(244,190,204,0)');
    } else {
      g.addColorStop(0, 'rgba(255,255,255,0.92)');
      g.addColorStop(0.6, 'rgba(240,248,255,0.45)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
    }
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(16, 16, 15, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Physical Atmospheric Sky, Solar/Lunar Lighting, Dynamic Sky IBL Reflections, Volumetric Fog & Weather System.
 * - Sky Dome radius = 620m (strictly inside camera.far = 1800m — IMPOSSIBLE to clip or go black!)
 * - scene.background dynamically matched to atmospheric horizon every frame — guaranteed vibrant sky!
 * - Procedural Sky PMREM IBL generated per lighting phase — crisp reflections on cars & glass buildings!
 */
export function createWeatherClimateSystem(
  scene: THREE.Scene,
  shared: SharedShaderUniforms,
  assets?: LoadedAssets,
  renderer?: THREE.WebGLRenderer
): WeatherClimateSystem {
  // 1. Physically-inspired Rayleigh + Mie + Volumetric Cumulus Cloud Sky Dome (Radius 620m < camera.far 1800m!)
  const SKY_RADIUS = 620;
  const skyMat = createAtmosphericSkyMaterial();
  const skyGeo = new THREE.SphereGeometry(SKY_RADIUS, 40, 24);
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  skyDome.name = 'AtmosphericSkyDome';
  skyDome.frustumCulled = false;
  skyDome.renderOrder = -100;
  scene.add(skyDome);

  // Guaranteed non-black scene background fallback color
  if (!scene.background || !(scene.background instanceof THREE.Color)) {
    scene.background = new THREE.Color(0x7cc0f5);
  }

  // 2. Crisp Solar & Lunar Celestial Discs + Halo (inside Sky Dome at radius 460m!)
  const sunSpriteMat = new THREE.SpriteMaterial({
    map: createEmissiveGlowSpriteData(),
    color: 0xfff4d4,
    transparent: true,
    opacity: 0.92,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  });
  const sunSprite = new THREE.Sprite(sunSpriteMat);
  sunSprite.scale.set(165, 165, 1);
  sunSprite.frustumCulled = false;
  sunSprite.renderOrder = -95;
  scene.add(sunSprite);

  const moonSpriteMat = new THREE.SpriteMaterial({
    map: createEmissiveGlowSpriteData(),
    color: 0xdbeafe,
    transparent: true,
    opacity: 0.85,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  });
  const moonSprite = new THREE.Sprite(moonSpriteMat);
  moonSprite.scale.set(58, 58, 1);
  moonSprite.frustumCulled = false;
  moonSprite.renderOrder = -95;
  scene.add(moonSprite);

  // 3. Directional Sun/Moon Light with scalable shadows (disabled cleanly on Minimum/Low until configured)
  const sunLight = new THREE.DirectionalLight(0xfff6e5, 2.65);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(1024, 1024);
  sunLight.shadow.camera.near = 6;
  sunLight.shadow.camera.far = 220;
  sunLight.shadow.camera.left = -64;
  sunLight.shadow.camera.right = 64;
  sunLight.shadow.camera.top = 64;
  sunLight.shadow.camera.bottom = -64;
  sunLight.shadow.bias = -0.0004;
  sunLight.shadow.normalBias = 0.032;
  sunLight.shadow.radius = 2.2;
  scene.add(sunLight);
  scene.add(sunLight.target);

  // 4. Hemisphere Atmospheric Bounce Light (Sky -> Ground)
  const hemiLight = new THREE.HemisphereLight(0x9bd3ff, 0x5c6b56, 1.05);
  scene.add(hemiLight);

  // 5. Scene Atmospheric Volumetric Fog
  const fog = new THREE.FogExp2(0xaad4f5, 0.00185);
  scene.fog = fog;

  // 6. Dynamic Procedural Sky PMREM IBL — LAZY allocation only when reflections/IBL enabled (ZERO boot stall on Low/Minimum!)
  let pmremGenerator: THREE.PMREMGenerator | null = null;
  let currentEnvRT: THREE.WebGLRenderTarget | null = null;
  let lastEnvBucket = '';
  let envIblEnabled = false;
  let shadowsConfigured = false;

  // Background Poly Haven HDRIs loaded lazily in case higher fidelity sunset/noon HDRIs are desired
  let loadedNoonHdr: THREE.DataTexture | null = null;
  let loadedSunsetHdr: THREE.DataTexture | null = null;
  let loadedNightHdr: THREE.DataTexture | null = null;
  const hdrLoader = new RGBELoader();
  let hdriLoadStarted = false;

  function ensureOptionalHDRIs(): void {
    if (hdriLoadStarted || !assets) return;
    hdriLoadStarted = true;
    const tryLoad = (url: string, assign: (t: THREE.DataTexture) => void) => {
      hdrLoader.load(
        url,
        (tex) => {
          tex.mapping = THREE.EquirectangularReflectionMapping;
          assign(tex);
        },
        undefined,
        () => {}
      );
    };
    tryLoad('/assets/hdris/derelict_highway_noon_1k.hdr', (t) => {
      loadedNoonHdr = t;
      assets.hdris.noon = t;
    });
    tryLoad('/assets/hdris/highway_bridge_sunset_1k.hdr', (t) => {
      loadedSunsetHdr = t;
      assets.hdris.sunset = t;
    });
    tryLoad('/assets/hdris/dikhololo_night_1k.hdr', (t) => {
      loadedNightHdr = t;
      assets.hdris.night = t;
    });
  }

  function ensurePmremGenerator(): THREE.PMREMGenerator | null {
    if (pmremGenerator) return pmremGenerator;
    if (!renderer) return null;
    try {
      pmremGenerator = new THREE.PMREMGenerator(renderer);
      pmremGenerator.compileEquirectangularShader();
    } catch {
      pmremGenerator = null;
    }
    return pmremGenerator;
  }

  function buildDynamicSkyIBL(
    zenith: THREE.Color,
    horizon: THREE.Color,
    sunCol: THREE.Color,
    sunDir: THREE.Vector3,
    night: number
  ): boolean {
    const gen = ensurePmremGenerator();
    if (!gen) return false;

    try {
      // Build a miniature internal sky scene matching current sun & sky for physically accurate reflections!
      const envScene = new THREE.Scene();
      const envSkyMat = createAtmosphericSkyMaterial();
      envSkyMat.uniforms.uZenithColor.value.copy(zenith);
      envSkyMat.uniforms.uHorizonColor.value.copy(horizon);
      envSkyMat.uniforms.uGroundColor.value.setHex(night > 0.5 ? 0x0c1626 : 0x3d4a3e);
      envSkyMat.uniforms.uSunDir.value.copy(sunDir);
      envSkyMat.uniforms.uSunColor.value.copy(sunCol);
      envSkyMat.uniforms.uSunIntensity.value = night > 0.5 ? 0.35 : 1.25;
      envSkyMat.uniforms.uNightFactor.value = night;
      envSkyMat.uniforms.uCloudCover.value = weatherMode === 'clear' ? 0.36 : 0.72;
      const envSphere = new THREE.Mesh(new THREE.SphereGeometry(10, 20, 12), envSkyMat);
      envScene.add(envSphere);

      const nextRT = gen.fromScene(envScene, 0.035, 0.1, 30);
      envSkyMat.dispose();
      envSphere.geometry.dispose();

      const prevRT = currentEnvRT;
      currentEnvRT = nextRT;
      scene.environment = nextRT.texture;
      // Subtle reflection strength — a full-intensity sky IBL previously washed the whole
      // world out to a mirror-blue (ground/roads reflected the sky like water)!
      scene.environmentIntensity = THREE.MathUtils.lerp(0.35, 0.2, night);
      if (prevRT) prevRT.dispose();
      return true;
    } catch {
      // Graceful fallback to existing environment
      return false;
    }
  }

  /** Cheap HDRI -> PMREM equirectangular environment (single blur chain, NO scene render). */
  function applyHdriEnvironment(hdr: THREE.DataTexture, bucket: string, night: number): boolean {
    if (!pmremGenerator) return false;
    if (bucket === lastEnvBucket && iblInitialized) return true;
    try {
      const rt = pmremGenerator.fromEquirectangular(hdr);
      const prevRT = currentEnvRT;
      currentEnvRT = rt;
      scene.environment = rt.texture;
      scene.environmentIntensity = THREE.MathUtils.lerp(0.35, 0.2, night);
      lastEnvBucket = bucket;
      if (prevRT) prevRT.dispose();
      return true;
    } catch {
      return false;
    }
  }

  // 7. Weather Precipitation (Rain / Storm / Snow) & Subtle Ambient Seasonal Particles
  const PRECIP_COUNT = 420;
  const precipPositions = new Float32Array(PRECIP_COUNT * 3);
  const precipVelocities = new Float32Array(PRECIP_COUNT * 3);
  const precipGeo = new THREE.BufferGeometry();
  precipGeo.setAttribute('position', new THREE.BufferAttribute(precipPositions, 3));

  const rainTex = createParticleTexture('rain');
  const snowTex = createParticleTexture('snow');
  const petalTex = createParticleTexture('petal');

  const precipMat = new THREE.PointsMaterial({
    map: rainTex,
    size: 1.05,
    transparent: true,
    opacity: 0.52,
    depthWrite: false,
    color: 0xe2f1ff,
  });
  const precipPoints = new THREE.Points(precipGeo, precipMat);
  precipPoints.visible = false;
  precipPoints.frustumCulled = false;
  scene.add(precipPoints);

  for (let i = 0; i < PRECIP_COUNT; i++) {
    precipPositions[i * 3] = (Math.random() - 0.5) * 58;
    precipPositions[i * 3 + 1] = Math.random() * 28;
    precipPositions[i * 3 + 2] = (Math.random() - 0.5) * 58;
    precipVelocities[i * 3] = 0;
    precipVelocities[i * 3 + 1] = -26;
    precipVelocities[i * 3 + 2] = 0;
  }

  // Subtle Seasonal Petals / Autumn Leaves (ground-level gentle flurry, never distracting neon dots!)
  const LEAF_COUNT = 90;
  const leafPositions = new Float32Array(LEAF_COUNT * 3);
  const leafPhase = new Float32Array(LEAF_COUNT);
  const leafGeo = new THREE.BufferGeometry();
  leafGeo.setAttribute('position', new THREE.BufferAttribute(leafPositions, 3));
  const leafMat = new THREE.PointsMaterial({
    map: petalTex,
    size: 0.26,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
    color: 0xf5c2cc,
  });
  const leafPoints = new THREE.Points(leafGeo, leafMat);
  leafPoints.visible = false;
  leafPoints.frustumCulled = false;
  scene.add(leafPoints);
  for (let i = 0; i < LEAF_COUNT; i++) {
    leafPositions[i * 3] = (Math.random() - 0.5) * 34;
    leafPositions[i * 3 + 1] = 1.0 + Math.random() * 5.5;
    leafPositions[i * 3 + 2] = (Math.random() - 0.5) * 34;
    leafPhase[i] = Math.random() * Math.PI * 2;
  }

  // State — Start at bright California Morning (10:15 AM) so first impressions are breathtaking!
  let hourOfDay = 10.25;
  let autoCycle = true;
  let timeModeLock: 'cycle' | 'morning' | 'noon' | 'sunset' | 'night' = 'cycle';
  let weatherMode: WeatherMode = 'clear';
  let weatherSetting: 'auto' | 'clear' | 'cloudy' | 'rain' | 'fog' | 'sunset' = 'clear';
  let season: Season = 'summer';
  let rainIntensity = 0;
  let wetness = 0;
  let lightningFlash = 0;
  let nextLightningTimer = 6;
  let autoWeatherTimer = 0;
  let dynamicEnvManaged = false;
  let lastElapsed = 0;
  let dayCount = 1;
  let iblInitialized = false;
  let lastIblBuildSec = -999;

  // Smoothly interpolated color targets (NEVER dark or black!)
  const curZenith = new THREE.Color(0x196bd4);
  const curHorizon = new THREE.Color(0xb2dcfc);
  const curSunColor = new THREE.Color(0xfff5e0);
  const curSunsetColor = new THREE.Color(0xff9248);
  const curGroundCol = new THREE.Color(0x52694f);

  const tgtZenith = new THREE.Color();
  const tgtHorizon = new THREE.Color();
  const tgtSunColor = new THREE.Color();
  const tgtSunsetColor = new THREE.Color();
  const tgtGroundCol = new THREE.Color();

  const sunDir = new THREE.Vector3(0.45, 0.72, 0.35).normalize();
  const moonDir = new THREE.Vector3();
  const shadowAnchor = new THREE.Vector3(99999, 0, 99999);

  function computeClockLabel(): string {
    const totalMins = Math.floor(((hourOfDay % 24) + 24) % 24 * 60);
    const hh = Math.floor(totalMins / 60);
    const mm = totalMins % 60;
    return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  }

  function isNightHour(h: number): number {
    // 0 during full day (07:00..17:30), smoothly ramps to 1 at night (20:00..05:00)
    if (h >= 7.2 && h <= 17.5) return 0;
    if (h > 5.0 && h < 7.2) return THREE.MathUtils.clamp((7.2 - h) / 2.2, 0, 1);
    if (h > 17.5 && h < 20.2) return THREE.MathUtils.clamp((h - 17.5) / 2.7, 0, 1);
    return 1;
  }

  // Color stops for rich California coastal atmosphere across 24h (GUARANTEED vibrant, NEVER black!)
  const COL_NOON_ZENITH = new THREE.Color(0x1564cc);
  const COL_NOON_HORIZON = new THREE.Color(0xb4dcfa);
  const COL_NOON_SUN = new THREE.Color(0xfff7e6);
  const COL_NOON_GROUND = new THREE.Color(0x5e7258);

  const COL_DAWN_ZENITH = new THREE.Color(0x3b6db8);
  const COL_DAWN_HORIZON = new THREE.Color(0xfbc7a4);
  const COL_DAWN_SUN = new THREE.Color(0xffc685);
  const COL_DAWN_SUNSET = new THREE.Color(0xff7d4d);

  const COL_SUNSET_ZENITH = new THREE.Color(0x2b4480);
  const COL_SUNSET_HORIZON = new THREE.Color(0xffa55e);
  const COL_SUNSET_SUN = new THREE.Color(0xff9a4a);
  const COL_SUNSET_BAND = new THREE.Color(0xff5e36);

  // Rich readable moonlit coastal night (deep sapphire/indigo, NEVER pitch black!)
  const COL_NIGHT_ZENITH = new THREE.Color(0x081730);
  const COL_NIGHT_HORIZON = new THREE.Color(0x18365c);
  const COL_NIGHT_SUN = new THREE.Color(0x8eb6f2);
  const COL_NIGHT_GROUND = new THREE.Color(0x162438);

  const COL_OVERCAST_ZENITH = new THREE.Color(0x52657a);
  const COL_OVERCAST_HORIZON = new THREE.Color(0x9db2c7);

  function sampleSolarPalette(hour: number, overcastFactor: number): {
    zenith: THREE.Color;
    horizon: THREE.Color;
    sunCol: THREE.Color;
    sunsetCol: THREE.Color;
    groundCol: THREE.Color;
    sunElevFactor: number;
    nightFactor: number;
  } {
    const h = ((hour % 24) + 24) % 24;
    const nightFactor = isNightHour(h);

    // Elevation curve: sunrise ~6:00, solar noon ~12:30, sunset ~18:30
    const angle = ((h - 6.0) / 12.6) * Math.PI;
    const sinEl = Math.sin(angle);
    const sunElevFactor = Math.max(0, sinEl);

    if (h >= 7.6 && h <= 16.5) {
      // Bright California daytime
      tgtZenith.copy(COL_NOON_ZENITH);
      tgtHorizon.copy(COL_NOON_HORIZON);
      tgtSunColor.copy(COL_NOON_SUN);
      tgtSunsetColor.setHex(0xffb86c);
      tgtGroundCol.copy(COL_NOON_GROUND);
    } else if (h > 5.2 && h < 7.6) {
      // Golden Dawn -> Morning transition (NEVER black at 07:21!)
      const t = THREE.MathUtils.clamp((h - 5.2) / 2.4, 0, 1);
      tgtZenith.copy(COL_DAWN_ZENITH).lerp(COL_NOON_ZENITH, t);
      tgtHorizon.copy(COL_DAWN_HORIZON).lerp(COL_NOON_HORIZON, t);
      tgtSunColor.copy(COL_DAWN_SUN).lerp(COL_NOON_SUN, t);
      tgtSunsetColor.copy(COL_DAWN_SUNSET);
      tgtGroundCol.copy(COL_NOON_GROUND);
    } else if (h > 16.5 && h <= 19.6) {
      // Golden Sunset -> Twilight
      const t1 = THREE.MathUtils.clamp((h - 16.5) / 1.7, 0, 1); // 16.5 -> 18.2
      const t2 = THREE.MathUtils.clamp((h - 18.0) / 1.6, 0, 1); // 18.0 -> 19.6
      tgtZenith.copy(COL_NOON_ZENITH).lerp(COL_SUNSET_ZENITH, t1).lerp(COL_NIGHT_ZENITH, t2 * 0.88);
      tgtHorizon.copy(COL_NOON_HORIZON).lerp(COL_SUNSET_HORIZON, t1).lerp(COL_NIGHT_HORIZON, t2 * 0.85);
      tgtSunColor.copy(COL_NOON_SUN).lerp(COL_SUNSET_SUN, t1).lerp(COL_NIGHT_SUN, t2);
      tgtSunsetColor.copy(COL_SUNSET_BAND);
      tgtGroundCol.copy(COL_NOON_GROUND).lerp(COL_NIGHT_GROUND, t2);
    } else {
      // Deep moonlit night
      tgtZenith.copy(COL_NIGHT_ZENITH);
      tgtHorizon.copy(COL_NIGHT_HORIZON);
      tgtSunColor.copy(COL_NIGHT_SUN);
      tgtSunsetColor.setHex(0x1e3a66);
      tgtGroundCol.copy(COL_NIGHT_GROUND);
    }

    // Blend overcast/storm/fog softness during daytime
    if (overcastFactor > 0.01) {
      const ov = overcastFactor * (1 - nightFactor * 0.55);
      tgtZenith.lerp(COL_OVERCAST_ZENITH, ov * 0.75);
      tgtHorizon.lerp(COL_OVERCAST_HORIZON, ov * 0.8);
      tgtSunColor.lerp(new THREE.Color(0xdbe7f5), ov * 0.7);
    }

    // Seasonal foliage/ground subtle tint
    if (season === 'autumn') {
      tgtGroundCol.lerp(new THREE.Color(0x8a663c), 0.35);
    } else if (season === 'winter') {
      tgtGroundCol.lerp(new THREE.Color(0x8fa4b8), 0.32);
    } else if (season === 'spring') {
      tgtGroundCol.lerp(new THREE.Color(0x5e8554), 0.25);
    }

    return {
      zenith: tgtZenith,
      horizon: tgtHorizon,
      sunCol: tgtSunColor,
      sunsetCol: tgtSunsetColor,
      groundCol: tgtGroundCol,
      sunElevFactor,
      nightFactor,
    };
  }

  return {
    update(dt, elapsed, playerPos, cameraPos, preset, viewDistance) {
      ensureOptionalHDRIs();

      lastElapsed = elapsed;
      // 1. Advance Day/Night Cycle (1 full day ≈ 12 real minutes of play so daytime lasts generously!)
      if (autoCycle && timeModeLock === 'cycle') {
        hourOfDay += dt * 0.028;
        if (hourOfDay >= 24) {
          hourOfDay -= 24;
          dayCount++;
        }
      }

      // Auto weather shifts gently every ~75s ONLY when set to 'auto'
      if (weatherSetting === 'auto') {
        autoWeatherTimer += dt;
        if (autoWeatherTimer > 75) {
          autoWeatherTimer = 0;
          const opts: WeatherMode[] = ['clear', 'clear', 'partly_cloudy', 'clear', 'rain', 'fog'];
          weatherMode = opts[Math.floor(Math.random() * opts.length)];
        }
      }

      const isRainy = weatherMode === 'rain' || weatherMode === 'storm';
      const isSnowy = weatherMode === 'snow' || (season === 'winter' && weatherMode === 'partly_cloudy');
      const isFoggy = weatherMode === 'fog';
      const isCloudy = weatherMode === 'partly_cloudy' || weatherMode === 'rain' || weatherMode === 'storm' || weatherMode === 'fog';

      const targetRain = weatherMode === 'storm' ? 1.0 : weatherMode === 'rain' ? 0.65 : isSnowy ? 0.45 : 0;
      rainIntensity += (targetRain - rainIntensity) * Math.min(1, dt * 1.8);

      const targetWet = weatherMode === 'storm' || weatherMode === 'rain' ? 1.0 : 0;
      wetness += (targetWet - wetness) * Math.min(1, dt * (targetWet > wetness ? 0.9 : 0.14));

      if (weatherMode === 'storm') {
        nextLightningTimer -= dt;
        if (nextLightningTimer <= 0) {
          lightningFlash = 1.0;
          nextLightningTimer = 4.5 + Math.random() * 8;
        }
      }
      lightningFlash = Math.max(0, lightningFlash - dt * 6.5);

      const overcastFactor =
        weatherMode === 'storm'
          ? 0.92
          : weatherMode === 'rain'
          ? 0.68
          : isFoggy
          ? 0.58
          : weatherMode === 'partly_cloudy'
          ? 0.42
          : 0.0;

      // 2. Compute Sun Direction & Atmospheric Palette
      const hNorm = ((hourOfDay - 6.0) / 12.6) * Math.PI;
      const sunY = Math.sin(hNorm);
      const sunAz = ((hourOfDay - 12.0) / 24.0) * Math.PI * 2;
      // Keep sun always slightly above horizon during daytime (07:00..17:30) so scene NEVER plunges black at dawn/afternoon!
      const nightFactor = isNightHour(hourOfDay);
      const clampedSunY = nightFactor > 0.85 ? -0.35 : Math.max(0.22, sunY * 0.88 + 0.14);
      sunDir.set(Math.sin(sunAz) * 0.85, clampedSunY, Math.cos(sunAz) * 0.62 + 0.25).normalize();
      moonDir.set(-sunDir.x * 0.8, Math.max(0.32, -sunY * 0.75 + 0.4), -sunDir.z * 0.8).normalize();

      const pal = sampleSolarPalette(hourOfDay, overcastFactor);
      const lerpRate = iblInitialized ? Math.min(1, dt * 3.5) : 1.0;
      curZenith.lerp(pal.zenith, lerpRate);
      curHorizon.lerp(pal.horizon, lerpRate);
      curSunColor.lerp(pal.sunCol, lerpRate);
      curSunsetColor.lerp(pal.sunsetCol, lerpRate);
      curGroundCol.lerp(pal.groundCol, lerpRate);

      // 3. Update Sky Dome (centered on CAMERA POSITION so it NEVER clips or lags!)
      const skyU = skyMat.uniforms;
      skyU.uTime.value = elapsed;
      skyU.uSunDir.value.copy(sunDir);
      skyU.uSunColor.value.copy(curSunColor);
      skyU.uZenithColor.value.copy(curZenith);
      skyU.uHorizonColor.value.copy(curHorizon);
      skyU.uGroundColor.value.copy(curGroundCol);
      skyU.uSunsetColor.value.copy(curSunsetColor);
      skyU.uNightFactor.value = nightFactor;
      skyU.uCloudCover.value = isFoggy ? 0.78 : weatherMode === 'storm' ? 0.92 : weatherMode === 'rain' ? 0.72 : isCloudy ? 0.62 : 0.36;
      skyU.uCloudSpeed.value = weatherMode === 'storm' ? 0.055 : weatherMode === 'rain' ? 0.032 : 0.011;
      skyU.uSunIntensity.value = (nightFactor > 0.7 ? 0.35 : 1.15) + lightningFlash * 1.4;
      skyU.uFogHorizonBoost.value = isFoggy ? 1.0 : isCloudy ? 0.45 : 0.15;
      // Cloud shader LOD: 0 octaves on Minimum/Low (pure fast Rayleigh sky), 2 on Balanced, 3-4 on High/Ultra
      skyU.uCloudQuality.value = preset === 'minimum' || preset === 'low' ? 0.0 : preset === 'medium' ? 2.0 : preset === 'high' ? 3.0 : 4.0;

      skyDome.position.copy(cameraPos);

      // Configure sun shadow map size & castShadow dynamically from preset (NEVER 2048x2048 on Minimum/Low!)
      if (!shadowsConfigured) {
        shadowsConfigured = true;
        const shadowEnabled = preset !== 'minimum' && preset !== 'low';
        sunLight.castShadow = shadowEnabled;
        const sz = preset === 'medium' ? 1024 : preset === 'high' ? 1536 : 2048;
        if (sunLight.shadow.mapSize.x !== sz) {
          sunLight.shadow.map?.dispose();
          sunLight.shadow.map = null;
          sunLight.shadow.mapSize.set(sz, sz);
        }
      } else if (sunLight.castShadow && (preset === 'minimum' || preset === 'low')) {
        sunLight.castShadow = false;
        sunLight.shadow.map?.dispose();
        sunLight.shadow.map = null;
      } else if (!sunLight.castShadow && preset !== 'minimum' && preset !== 'low') {
        sunLight.castShadow = true;
        const sz = preset === 'medium' ? 1024 : preset === 'high' ? 1536 : 2048;
        if (sunLight.shadow.mapSize.x !== sz) {
          sunLight.shadow.mapSize.set(sz, sz);
        }
      }

      // Always sync scene.background to current atmospheric horizon color (IMPOSSIBLE to ever render black!)
      if (scene.background instanceof THREE.Color) {
        scene.background.copy(curHorizon);
      }

      // Celestial Sun & Moon discs (visible cleanly inside the 620m sky dome!)
      sunSprite.position.copy(cameraPos).addScaledVector(sunDir, 460);
      sunSpriteMat.color.copy(curSunColor);
      sunSpriteMat.opacity = Math.max(0, (1 - nightFactor * 1.2) * (1 - overcastFactor * 0.68));
      sunSprite.visible = sunSpriteMat.opacity > 0.03;

      moonSprite.position.copy(cameraPos).addScaledVector(moonDir, 455);
      moonSpriteMat.opacity = Math.max(0, nightFactor * 0.92);
      moonSprite.visible = nightFactor > 0.1;

      // 4. Update Directional Sun/Moon Light + Soft Shadows anchored around player
      const lightDir = nightFactor > 0.65 ? moonDir : sunDir;
      const sunBaseIntensity =
        nightFactor > 0.7
          ? 0.78 // moonlit night keeps roads & cars cleanly legible, NEVER pitch black!
          : (2.65 + pal.sunElevFactor * 0.45) * (1 - overcastFactor * 0.45);
      sunLight.color.copy(nightFactor > 0.7 ? COL_NIGHT_SUN : curSunColor);
      sunLight.intensity = sunBaseIntensity + lightningFlash * 3.8;

      // Snap shadow camera anchor cleanly to avoid shimmering texels
      const anchorMovedSq = shadowAnchor.distanceToSquared(playerPos);
      if (anchorMovedSq > 4.0 || !iblInitialized) {
        shadowAnchor.set(
          Math.round(playerPos.x / 2) * 2,
          Math.round(playerPos.y / 2) * 2,
          Math.round(playerPos.z / 2) * 2
        );
      }
      sunLight.target.position.copy(shadowAnchor);
      sunLight.position.copy(shadowAnchor).addScaledVector(lightDir, 92);

      // 5. Hemisphere Ambient Fill Light (crucial so shadows stay luminous & colorful, never crushed black!)
      hemiLight.color.copy(curHorizon);
      hemiLight.groundColor.copy(curGroundCol);
      hemiLight.intensity =
        (nightFactor > 0.6 ? 0.72 : 1.12) * (isCloudy ? 1.12 : 1.0) + lightningFlash * 1.2;

      // 6. Atmospheric Volumetric Exponential Fog
      let targetFogDensity = nightFactor > 0.7 ? 0.0021 : 0.00165;
      if (isFoggy) targetFogDensity = 0.0058;
      else if (weatherMode === 'storm') targetFogDensity = 0.0036;
      else if (weatherMode === 'rain') targetFogDensity = 0.0028;
      else if (weatherMode === 'partly_cloudy') targetFogDensity = 0.0021;
      fog.density += (targetFogDensity - fog.density) * Math.min(1, dt * 2.0);
      fog.color.copy(curHorizon);
      if (viewDistance < 420) {
        fog.density = Math.max(fog.density, 0.0024);
      }

      // 7. Update Environment IBL — STRICTLY THROTTLED!
      //    PMREM generation (especially fromScene) is expensive synchronous GPU work. Previously
      //    this rebuilt the environment whenever the sun/sky colors drifted across a rounding
      //    bucket — which happens several times right after boot and on every weather or
      //    time-of-day shift — freezing the page for seconds ("This page isn't responding")
      //    and tanking the frame rate. Now: cheap HDRI equirectangular path first, hard
      //    15-second minimum gap between rebuilds, and the expensive procedural fromScene path
      //    is reserved for high/ultra when no HDRI has loaded yet.
      const allowIbl = envIblEnabled && preset !== 'minimum' && preset !== 'low';
      if (allowIbl && !dynamicEnvManaged && elapsed > 4) {
        const iblCheckTick = Math.floor(elapsed * 0.25) !== Math.floor((elapsed - dt) * 0.25);
        const rebuildDue = !iblInitialized || iblCheckTick;
        if (rebuildDue && (!iblInitialized || elapsed - lastIblBuildSec >= 15)) {
          let built = false;
          if (nightFactor > 0.15 && nightFactor < 0.72 && loadedSunsetHdr && pmremGenerator) {
            built = applyHdriEnvironment(loadedSunsetHdr, `hdr_sunset_${Math.round(nightFactor * 4)}`, nightFactor);
          } else if (nightFactor >= 0.72 && loadedNightHdr && pmremGenerator) {
            built = applyHdriEnvironment(loadedNightHdr, 'hdr_night', nightFactor);
          } else if (loadedNoonHdr && pmremGenerator) {
            built = applyHdriEnvironment(loadedNoonHdr, 'hdr_noon', nightFactor);
          } else if (preset === 'high' || preset === 'ultra') {
            // Only high/ultra may fall back to the expensive procedural sky-scene PMREM,
            // and still no more than once every 15 seconds!
            built = buildDynamicSkyIBL(curZenith, curHorizon, curSunColor, lightDir, nightFactor);
            if (built) lastEnvBucket = `sky_${Math.round(sunDir.y * 6)}_${Math.round(nightFactor * 3)}`;
          }
          if (built) {
            iblInitialized = true;
            lastIblBuildSec = elapsed;
          }
        }
      }

      // 8. Sync shared shader uniforms
      shared.uSunDir.value.copy(lightDir);
      shared.uSunColor.value.copy(curSunColor);
      shared.uSkyTopColor.value.copy(curZenith);
      shared.uSkyHorizonColor.value.copy(curHorizon);
      shared.uFogColor.value.copy(curHorizon);
      shared.uNightFactor.value = nightFactor;
      shared.uWetness.value = wetness;
      shared.uFogDensity.value = fog.density;
      shared.uWindStrength.value = weatherMode === 'storm' ? 1.85 : weatherMode === 'rain' ? 1.25 : 0.55;

      // 9. Update Rain / Snow Precipitation around Player (disabled on minimum/low to protect laptop GPU!)
      const showPrecip = (isRainy || isSnowy) && preset !== 'low' && preset !== 'minimum';
      precipPoints.visible = showPrecip;
      if (showPrecip) {
        const activeCount = preset === 'medium' ? 200 : preset === 'high' ? 320 : PRECIP_COUNT;
        precipGeo.setDrawRange(0, activeCount);
        precipMat.map = isSnowy ? snowTex : rainTex;
        precipMat.size = isSnowy ? 0.58 : weatherMode === 'storm' ? 1.35 : 1.05;
        precipMat.opacity = isSnowy ? 0.72 : weatherMode === 'storm' ? 0.68 : 0.48;
        precipMat.needsUpdate = true;

        const fallSpeed = isSnowy ? 2.4 : weatherMode === 'storm' ? 34 : 22;
        const windX = isSnowy ? Math.sin(elapsed * 0.8) * 1.4 : weatherMode === 'storm' ? 6.5 : 1.6;
        for (let i = 0; i < activeCount; i++) {
          let px = precipPositions[i * 3] + windX * dt;
          let py = precipPositions[i * 3 + 1] - fallSpeed * dt;
          let pz = precipPositions[i * 3 + 2];
          if (py < -2) {
            py = 20 + Math.random() * 10;
            px = playerPos.x + (Math.random() - 0.5) * 54;
            pz = playerPos.z + (Math.random() - 0.5) * 54;
          }
          // Keep precipitation box centered on player
          if (Math.abs(px - playerPos.x) > 32) px = playerPos.x + (Math.random() - 0.5) * 54;
          if (Math.abs(pz - playerPos.z) > 32) pz = playerPos.z + (Math.random() - 0.5) * 54;
          precipPositions[i * 3] = px;
          precipPositions[i * 3 + 1] = py;
          precipPositions[i * 3 + 2] = pz;
        }
        precipGeo.attributes.position.needsUpdate = true;
      }

      // 10. Subtle Seasonal Leaves/Petals (only spring/autumn when clear & not low preset, grounded softly!)
      const showLeaves = !isRainy && !isSnowy && !isFoggy && preset !== 'low' && (season === 'spring' || season === 'autumn');
      leafPoints.visible = showLeaves;
      if (showLeaves) {
        leafMat.color.setHex(season === 'autumn' ? 0xe69f42 : 0xf4c2cc);
        leafMat.opacity = 0.30;
        for (let i = 0; i < LEAF_COUNT; i++) {
          const ph = leafPhase[i];
          let lx = leafPositions[i * 3] + (0.8 + Math.sin(elapsed * 1.3 + ph) * 0.7) * dt;
          let ly = leafPositions[i * 3 + 1] - 0.45 * dt;
          let lz = leafPositions[i * 3 + 2] + Math.cos(elapsed * 1.1 + ph) * 0.6 * dt;
          if (ly < 0.3) {
            ly = 4.5 + Math.random() * 3.0;
            lx = playerPos.x + (Math.random() - 0.5) * 32;
            lz = playerPos.z + (Math.random() - 0.5) * 32;
          }
          if (Math.abs(lx - playerPos.x) > 19) lx = playerPos.x + (Math.random() - 0.5) * 32;
          if (Math.abs(lz - playerPos.z) > 19) lz = playerPos.z + (Math.random() - 0.5) * 32;
          leafPositions[i * 3] = lx;
          leafPositions[i * 3 + 1] = ly;
          leafPositions[i * 3 + 2] = lz;
        }
        leafGeo.attributes.position.needsUpdate = true;
      }
    },

    setWeather(w) {
      weatherMode = w;
    },

    setSeason(s) {
      season = s;
    },

    setTimeOfDay(hours) {
      hourOfDay = ((hours % 24) + 24) % 24;
      lastEnvBucket = ''; // refresh dynamic sky IBL immediately
    },

    setAutoCycle(enabled) {
      autoCycle = enabled;
    },

    setPresetLock(w, t) {
      weatherSetting = w;
      timeModeLock = t;
      autoCycle = t === 'cycle';

      if (w === 'clear') weatherMode = 'clear';
      else if (w === 'cloudy') weatherMode = 'partly_cloudy';
      else if (w === 'rain') weatherMode = 'rain';
      else if (w === 'fog') weatherMode = 'fog';
      else if (w === 'sunset') {
        weatherMode = 'clear';
        hourOfDay = 18.15;
      }

      if (t === 'morning') hourOfDay = 8.8;
      else if (t === 'noon') hourOfDay = 13.0;
      else if (t === 'sunset') hourOfDay = 18.15;
      else if (t === 'night') hourOfDay = 22.8;
      lastEnvBucket = '';
    },

    getWeatherLabel() {
      return WEATHER_LABELS[weatherMode];
    },

    getClockLabel() {
      return computeClockLabel();
    },

    getSeasonLabel() {
      return SEASON_LABELS[season];
    },

    getNightFactor() {
      return isNightHour(hourOfDay);
    },

    getRainIntensity() {
      return rainIntensity;
    },

    getWetness() {
      return wetness;
    },

    getHourOfDay() {
      return hourOfDay;
    },

    isNight() {
      return isNightHour(hourOfDay) > 0.5;
    },

    get nightFactor() {
      return isNightHour(hourOfDay);
    },

    get wetness() {
      return wetness;
    },

    get timeLabel() {
      return this.getClockLabel();
    },

    get weather() {
      return weatherMode;
    },

    get festival() {
      return leafPoints.visible;
    },

    get sunLight() {
      return sunLight;
    },

    get sunIntensity() {
      return sunLight.intensity;
    },

    get windDir() {
      const ws = shared.uWindStrength.value;
      const a = lastElapsed * 0.35;
      return new THREE.Vector2(Math.cos(a) * ws * 0.65, Math.sin(a) * ws * 0.65);
    },

    setDynamicEnvManaged(managed: boolean) {
      dynamicEnvManaged = managed;
    },

    warmEnvIbl() {
      // Called once during the loading screen: starts the optional HDRI downloads and
      // pre-compiles the PMREM equirectangular shaders so the first environment build
      // never hitches the menu or gameplay!
      ensureOptionalHDRIs();
      ensurePmremGenerator();
    },

    setEnvIblEnabled(enabled: boolean) {
      envIblEnabled = enabled;
      if (!enabled) {
        if (scene.environment && currentEnvRT && scene.environment === currentEnvRT.texture) {
          scene.environment = null;
          currentEnvRT.dispose();
          currentEnvRT = null;
          iblInitialized = false;
        }
      } else {
        lastEnvBucket = '';
      }
    },

    setShadowQuality(enabled: boolean, mapSize: number) {
      shadowsConfigured = true;
      sunLight.castShadow = enabled;
      const clamped = Math.max(256, Math.min(2048, Math.round(mapSize)));
      if (enabled && sunLight.shadow.mapSize.x !== clamped) {
        sunLight.shadow.map?.dispose();
        sunLight.shadow.map = null;
        sunLight.shadow.mapSize.set(clamped, clamped);
      } else if (!enabled && sunLight.shadow.map) {
        sunLight.shadow.map.dispose();
        sunLight.shadow.map = null;
      }
    },

    setFestival(on: boolean) {
      leafPoints.visible = on;
    },

    dispose() {
      scene.remove(skyDome, sunSprite, moonSprite, sunLight, sunLight.target, hemiLight, precipPoints, leafPoints);
      skyGeo.dispose();
      skyMat.dispose();
      sunSpriteMat.dispose();
      moonSpriteMat.dispose();
      sunLight.shadow.map?.dispose();
      precipGeo.dispose();
      precipMat.dispose();
      leafGeo.dispose();
      leafMat.dispose();
      currentEnvRT?.dispose();
      pmremGenerator?.dispose();
      loadedNoonHdr?.dispose();
      loadedSunsetHdr?.dispose();
      loadedNightHdr?.dispose();
      if (scene.fog === fog) scene.fog = null;
    },
  };
}
