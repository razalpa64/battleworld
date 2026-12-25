import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { LoadedAssets, ensureHDRI } from './assetLoader';
import { SharedShaderUniforms } from './shaders';
import { WorldBuildResult } from './worldBuilder';

export type WeatherMode = 'sunny' | 'golden' | 'mist' | 'storm' | 'snow' | 'night';
export type SeasonMode = 'spring' | 'summer' | 'autumn' | 'winter';

export interface WeatherSystem {
  weather: WeatherMode;
  season: SeasonMode;
  festival: boolean;
  nightFactor: number;
  wetness: number;
  timeOfDay: number; // 0..24 continuous solar clock!
  autoCycle: boolean;
  timeLabel: string;
  sunMesh: THREE.Mesh;
  setWeather: (w: WeatherMode, jumpClock?: boolean) => void;
  setSeason: (s: SeasonMode) => void;
  setFestival: (on: boolean) => void;
  setTimeOfDay: (hour: number) => void;
  setAutoCycle: (on: boolean) => void;
  setParticleScale: (scale: number) => void;
  setIblEnabled: (enabled: boolean) => void;
  update: (
    dt: number,
    time: number,
    playerPos: THREE.Vector3,
    sunLight: THREE.DirectionalLight,
    hemiLight: THREE.HemisphereLight,
    scene: THREE.Scene,
    renderer: THREE.WebGLRenderer,
    fogPassUniforms?: Record<string, { value: unknown }>
  ) => void;
}

function createSoftDiscTex(kind: 'snow' | 'petal' | 'glow'): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  if (!ctx) {
    const dt = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    dt.needsUpdate = true;
    dt.colorSpace = THREE.SRGBColorSpace;
    return dt;
  }
  if (kind === 'petal') {
    ctx.translate(32, 32);
    ctx.rotate(-0.4);
    const g = ctx.createRadialGradient(0, -2, 2, 0, 0, 22);
    g.addColorStop(0, 'rgba(255,240,246,0.95)');
    g.addColorStop(0.55, 'rgba(255,180,210,0.85)');
    g.addColorStop(1, 'rgba(255,150,190,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(0, 0, 14, 22, 0, 0, Math.PI * 2);
    ctx.fill();
  } else {
    const g = ctx.createRadialGradient(32, 32, 1, 32, 32, 28);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.4, kind === 'snow' ? 'rgba(235,244,255,0.75)' : 'rgba(255,240,210,0.55)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function createWeatherSystem(
  scene: THREE.Scene,
  shared: SharedShaderUniforms,
  world: Pick<WorldBuildResult, 'updateSeasonColors' | 'setWetness'>,
  assets?: LoadedAssets
): WeatherSystem {
  // Crisp Calibrated Atmospheric Sky Dome (rich California blue noon, golden sunset, starry indigo night — ZERO whiteout!)
  const skyUniformsCustom = {
    uZenith: { value: new THREE.Color(0x1f6fd4) },
    uHorizon: { value: new THREE.Color(0x9bc7f2) },
    uSunDir: { value: new THREE.Vector3(0.4, 0.7, 0.4).normalize() },
    uSunCol: { value: new THREE.Color(0xfff4d6) },
    uNight: { value: 0.0 },
  };
  const skyDome = new THREE.Mesh(
    new THREE.SphereGeometry(5200, 28, 18),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: skyUniformsCustom,
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uZenith;
        uniform vec3 uHorizon;
        uniform vec3 uSunDir;
        uniform vec3 uSunCol;
        uniform float uNight;
        varying vec3 vDir;
        float hash21(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
        }
        void main() {
          float h = clamp(vDir.y, 0.0, 1.0);
          vec3 col = mix(uHorizon, uZenith, pow(h, 0.48));
          // Subtle crisp sun disc & warm atmospheric halo (never washes out sky!)
          float sunAmt = max(dot(normalize(vDir), normalize(uSunDir)), 0.0);
          float halo = pow(sunAmt, 16.0) * 0.22 * (1.0 - uNight * 0.85);
          float disc = smoothstep(0.9985, 0.9996, sunAmt) * (1.0 - uNight * 0.9);
          col += uSunCol * (halo + disc * 1.1);
          // Soft subtle cloud wisps above horizon
          if (vDir.y > 0.08) {
            vec2 cUv = vDir.xz / (vDir.y + 0.18) * 1.8;
            float n = sin(cUv.x * 1.7 + cUv.y * 0.9) * cos(cUv.y * 1.5 - cUv.x * 0.6) * 0.5 + 0.5;
            float cloud = smoothstep(0.62, 0.92, n) * smoothstep(0.08, 0.3, vDir.y) * (1.0 - uNight * 0.8);
            col = mix(col, mix(vec3(0.96, 0.97, 1.0), uSunCol, 0.18), cloud * 0.28);
          }
          // Crisp night stars
          if (uNight > 0.35 && vDir.y > 0.05) {
            float st = hash21(floor(vDir.xz * 240.0 + vDir.y * 160.0));
            if (st > 0.9965) col += vec3(0.85, 0.92, 1.0) * uNight * smoothstep(0.05, 0.3, vDir.y);
          }
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    })
  );
  scene.add(skyDome);
  const sky = new Sky();
  sky.scale.setScalar(6500);
  sky.visible = false; // replaced by calibrated skyDome for rich blue skies & zero whiteout!
  scene.add(sky);

  const fog = new THREE.FogExp2(0x7fb2e8, 0.00018);
  scene.fog = fog;

  // Rain streaks particle system
  const rainCount = 1600;
  const rainGeo = new THREE.BufferGeometry();
  const rainPos = new Float32Array(rainCount * 6); // 2 verts per streak
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
  const rainMat = new THREE.LineBasicMaterial({
    color: 0xcbe8ff,
    transparent: true,
    opacity: 0.45,
  });
  const rainLines = new THREE.LineSegments(rainGeo, rainMat);
  rainLines.frustumCulled = false;
  rainLines.visible = false;
  scene.add(rainLines);

  const rainOffsets = new Float32Array(rainCount * 3);
  for (let i = 0; i < rainCount; i++) {
    rainOffsets[i * 3] = (Math.random() - 0.5) * 90;
    rainOffsets[i * 3 + 1] = Math.random() * 48;
    rainOffsets[i * 3 + 2] = (Math.random() - 0.5) * 90;
  }

  // Snowfall particle system
  const snowCount = 1400;
  const snowGeo = new THREE.BufferGeometry();
  const snowPos = new Float32Array(snowCount * 3);
  for (let i = 0; i < snowCount; i++) {
    snowPos[i * 3] = (Math.random() - 0.5) * 100;
    snowPos[i * 3 + 1] = Math.random() * 45;
    snowPos[i * 3 + 2] = (Math.random() - 0.5) * 100;
  }
  snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPos, 3));
  const snowMat = new THREE.PointsMaterial({
    map: createSoftDiscTex('snow'),
    color: 0xf8fafc,
    size: 0.42,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
    alphaTest: 0.01,
  });
  const snowPoints = new THREE.Points(snowGeo, snowMat);
  snowPoints.frustumCulled = false;
  snowPoints.visible = false;
  scene.add(snowPoints);

  // Festival Sky Lanterns
  const lanternCount = 48;
  const skyLanternGeo = new THREE.SphereGeometry(0.65, 8, 8);
  const skyLanternMat = new THREE.MeshBasicMaterial({ color: 0xffaa44 });
  const skyLanterns = new THREE.InstancedMesh(skyLanternGeo, skyLanternMat, lanternCount);
  skyLanterns.visible = false;
  scene.add(skyLanterns);
  const lanternSeeds = Array.from({ length: lanternCount }, (_, i) => ({
    x: ((Math.sin(i * 41.3) * 0.5) * 520) - 40,
    z: ((Math.cos(i * 17.9) * 0.5) * 520) + 220,
    yBase: 14 + (i % 7) * 8,
    speed: 2.2 + (i % 5) * 0.6,
    phase: i * 0.7,
  }));

  // Festival Fireworks Burst Pool
  const fwCount = 120;
  const fwGeo = new THREE.BufferGeometry();
  const fwPos = new Float32Array(fwCount * 3);
  const fwCol = new Float32Array(fwCount * 3);
  fwGeo.setAttribute('position', new THREE.BufferAttribute(fwPos, 3));
  fwGeo.setAttribute('color', new THREE.BufferAttribute(fwCol, 3));
  const fwMat = new THREE.PointsMaterial({
    map: createSoftDiscTex('glow'),
    size: 2.8,
    vertexColors: true,
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    alphaTest: 0.01,
  });
  const fwPoints = new THREE.Points(fwGeo, fwMat);
  fwPoints.frustumCulled = false;
  fwPoints.visible = false;
  scene.add(fwPoints);

  const fwVel = new Float32Array(fwCount * 3);
  let fwOrigin = new THREE.Vector3(-60, 75, 450);
  let fwAge = 0;
  let fwPeriod = 2.6;

  let currentWeather: WeatherMode = 'sunny';
  let currentSeason: SeasonMode = 'spring';
  let festivalActive = false;
  let particleScale = 1.0;
  let iblEnabled = true;
  let envDirty = true;
  let lightningFlash = 0;

  // Smooth continuous 24-hour clock: starts at 9:30 AM (bright crisp morning!)
  // Full 24h cycle = 240 seconds (4 minutes) -> silky natural transitions!
  let timeOfDay = 9.5;
  let autoCycle = true;

  // Reusable local warm streetlamp glow pool that follows the player at night (readable streets!)
  const nightLampLight = new THREE.PointLight(0xffcb80, 0, 52, 1.35);
  scene.add(nightLampLight);

  const curSunCol = new THREE.Color(0xfff0cc);
  const curHemiSky = new THREE.Color(0x7cb8ff);
  const curHemiGnd = new THREE.Color(0x363029);
  const curFogCol = new THREE.Color(0x7fb2e8);
  const tmpColA = new THREE.Color();
  const tmpColB = new THREE.Color();
  const tmpColC = new THREE.Color();
  const tmpColD = new THREE.Color();
  const tmpColE = new THREE.Color();
  const tmpColF = new THREE.Color();
  const tmpFogSample = new THREE.Color();
  const tmpMistCol = new THREE.Color(0xaec2d4);
  const tmpStormCol = new THREE.Color(0x3a4a5e);
  const tmpSnowCol = new THREE.Color(0xcbd5e1);
  const tmpSunVec = new THREE.Vector3();
  const tmpSkySunVec = new THREE.Vector3();
  const tmpShadowOff = new THREE.Vector3();

  const formatClock = (h: number): string => {
    const wrapped = ((h % 24) + 24) % 24;
    const hh = Math.floor(wrapped);
    const mm = Math.floor((wrapped - hh) * 60);
    const phase =
      wrapped >= 5 && wrapped < 7.5
        ? 'DAWN'
        : wrapped >= 7.5 && wrapped < 11.5
        ? 'MORNING'
        : wrapped >= 11.5 && wrapped < 15.5
        ? 'NOON'
        : wrapped >= 15.5 && wrapped < 18.0
        ? 'AFTERNOON'
        : wrapped >= 18.0 && wrapped < 20.0
        ? 'EVENING'
        : 'NIGHT';
    return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')} · ${phase}`;
  };

  interface TimeKeyframe {
    hour: number;
    elev: number;
    azimuth: number;
    sun: number;
    sunInt: number;
    hemiSky: number;
    hemiGnd: number;
    hemiInt: number;
    fog: number;
    fogDens: number;
    night: number;
    turbidity: number;
    rayleigh: number;
  }

  const SOLAR_KEYFRAMES: TimeKeyframe[] = [
    // Deep readable moonlit night (NEVER pitch black!)
    { hour: 0.0,  elev: 34, azimuth: 165, sun: 0x8cb8ff, sunInt: 1.05, hemiSky: 0x354f85, hemiGnd: 0x1e2636, hemiInt: 0.72, fog: 0x1c2b48, fogDens: 0.00038, night: 1.0, turbidity: 1.6, rayleigh: 0.4 },
    { hour: 4.5,  elev: 28, azimuth: 130, sun: 0x84a8e8, sunInt: 0.95, hemiSky: 0x2e4578, hemiGnd: 0x1b2230, hemiInt: 0.68, fog: 0x22304f, fogDens: 0.0004,  night: 0.95, turbidity: 1.8, rayleigh: 0.55 },
    // Dawn / Sunrise
    { hour: 6.2,  elev: 12, azimuth: 82,  sun: 0xffa870, sunInt: 1.75, hemiSky: 0x8a82bf, hemiGnd: 0x383032, hemiInt: 0.58, fog: 0xc29285, fogDens: 0.00032, night: 0.35, turbidity: 3.2, rayleigh: 1.65 },
    // Crisp Morning (rich blue sky, ZERO nuclear white glare!)
    { hour: 9.0,  elev: 42, azimuth: 62,  sun: 0xfff2d6, sunInt: 2.25, hemiSky: 0x458de8, hemiGnd: 0x38312a, hemiInt: 0.48, fog: 0x6ba2e0, fogDens: 0.00013, night: 0.0, turbidity: 0.9, rayleigh: 1.9 },
    // Clear High Noon (deep vivid blue sky, zero whiteout!)
    { hour: 12.5, elev: 62, azimuth: 132, sun: 0xfff6e5, sunInt: 2.35, hemiSky: 0x3d84e3, hemiGnd: 0x3b352c, hemiInt: 0.46, fog: 0x629ad9, fogDens: 0.00012, night: 0.0, turbidity: 0.85, rayleigh: 1.95 },
    // Golden Afternoon
    { hour: 16.5, elev: 32, azimuth: 230, sun: 0xffcf8e, sunInt: 2.45, hemiSky: 0x7da4e0, hemiGnd: 0x3a322a, hemiInt: 0.54, fog: 0xb29882, fogDens: 0.0002, night: 0.05, turbidity: 2.2, rayleigh: 1.45 },
    // Evening / Sunset
    { hour: 18.7, elev: 9,  azimuth: 256, sun: 0xff8d4d, sunInt: 1.9,  hemiSky: 0x7d649c, hemiGnd: 0x32282d, hemiInt: 0.6,  fog: 0xb07568, fogDens: 0.00034, night: 0.42, turbidity: 3.8, rayleigh: 1.85 },
    // Dusk into Night
    { hour: 20.5, elev: 24, azimuth: 210, sun: 0x8cb8ff, sunInt: 1.1,  hemiSky: 0x38528a, hemiGnd: 0x1e2636, hemiInt: 0.72, fog: 0x1e2d4d, fogDens: 0.00038, night: 0.92, turbidity: 1.8, rayleigh: 0.48 },
    { hour: 24.0, elev: 34, azimuth: 165, sun: 0x8cb8ff, sunInt: 1.05, hemiSky: 0x354f85, hemiGnd: 0x1e2636, hemiInt: 0.72, fog: 0x1c2b48, fogDens: 0.00038, night: 1.0, turbidity: 1.6, rayleigh: 0.4 },
  ];

  const sampleSolar = (hour: number) => {
    const h = ((hour % 24) + 24) % 24;
    let a = SOLAR_KEYFRAMES[0];
    let b = SOLAR_KEYFRAMES[SOLAR_KEYFRAMES.length - 1];
    for (let i = 0; i < SOLAR_KEYFRAMES.length - 1; i++) {
      if (h >= SOLAR_KEYFRAMES[i].hour && h <= SOLAR_KEYFRAMES[i + 1].hour) {
        a = SOLAR_KEYFRAMES[i];
        b = SOLAR_KEYFRAMES[i + 1];
        break;
      }
    }
    const span = Math.max(0.001, b.hour - a.hour);
    const tRaw = (h - a.hour) / span;
    const t = tRaw * tRaw * (3 - 2 * tRaw); // smoothstep interpolation
    return {
      elev: THREE.MathUtils.lerp(a.elev, b.elev, t),
      azimuth: THREE.MathUtils.lerp(a.azimuth, b.azimuth, t),
      sun: tmpColA.setHex(a.sun).lerp(tmpColB.setHex(b.sun), t),
      sunInt: THREE.MathUtils.lerp(a.sunInt, b.sunInt, t),
      hemiSky: tmpColC.setHex(a.hemiSky).lerp(tmpColE.setHex(b.hemiSky), t),
      hemiGnd: tmpColD.setHex(a.hemiGnd).lerp(tmpColF.setHex(b.hemiGnd), t),
      hemiInt: THREE.MathUtils.lerp(a.hemiInt, b.hemiInt, t),
      fog: tmpFogSample.setHex(a.fog).lerp(tmpColB.setHex(b.fog), t),
      fogDens: THREE.MathUtils.lerp(a.fogDens, b.fogDens, t),
      night: THREE.MathUtils.lerp(a.night, b.night, t),
      turbidity: THREE.MathUtils.lerp(a.turbidity, b.turbidity, t),
      rayleigh: THREE.MathUtils.lerp(a.rayleigh, b.rayleigh, t),
    };
  };

  const pmrem = { gen: null as THREE.PMREMGenerator | null };
  const envRTCache = new Map<string, THREE.WebGLRenderTarget>();
  const dummy = new THREE.Object3D();

  // Sun disc mesh used by screen-space Volumetric GodRaysEffect
  const sunMesh = new THREE.Mesh(
    new THREE.SphereGeometry(48, 16, 12),
    new THREE.MeshBasicMaterial({
      color: 0xfff3d4,
      transparent: true,
      opacity: 0.9,
      fog: false,
      depthWrite: false,
    })
  );
  scene.add(sunMesh);

  // Ambient seasonal leaf/blossom drift particles
  const leafCount = 320;
  const leafGeo = new THREE.BufferGeometry();
  const leafPos = new Float32Array(leafCount * 3);
  for (let i = 0; i < leafCount; i++) {
    leafPos[i * 3] = (Math.random() - 0.5) * 90;
    leafPos[i * 3 + 1] = Math.random() * 22 + 1;
    leafPos[i * 3 + 2] = (Math.random() - 0.5) * 90;
  }
  leafGeo.setAttribute('position', new THREE.BufferAttribute(leafPos, 3));
  const leafMat = new THREE.PointsMaterial({
    map: createSoftDiscTex('petal'),
    color: 0xffb7d5,
    size: 0.36,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
    alphaTest: 0.01,
  });
  const leafPoints = new THREE.Points(leafGeo, leafMat);
  leafPoints.frustumCulled = false;
  scene.add(leafPoints);

  const state: WeatherSystem = {
    weather: currentWeather,
    season: currentSeason,
    festival: festivalActive,
    nightFactor: 0.0,
    wetness: 0.06,
    timeOfDay,
    autoCycle,
    timeLabel: formatClock(timeOfDay),
    sunMesh,
    setWeather(w: WeatherMode, jumpClock = true) {
      currentWeather = w;
      state.weather = w;
      // Only jump solar clock when user manually clicks a time-of-day preset in Settings!
      if (jumpClock) {
        if (w === 'night') timeOfDay = 22.0;
        else if (w === 'golden') timeOfDay = 17.5;
        else if (w === 'sunny') timeOfDay = 10.5;
      }
      state.timeOfDay = timeOfDay;
      state.timeLabel = formatClock(timeOfDay);
      envDirty = true;
    },
    setTimeOfDay(hour: number) {
      timeOfDay = ((hour % 24) + 24) % 24;
      state.timeOfDay = timeOfDay;
      state.timeLabel = formatClock(timeOfDay);
      envDirty = true;
    },
    setAutoCycle(on: boolean) {
      autoCycle = on;
      state.autoCycle = on;
    },
    setSeason(s: SeasonMode) {
      currentSeason = s;
      state.season = s;
      envDirty = true;
    },
    setFestival(on: boolean) {
      festivalActive = on;
      state.festival = on;
      skyLanterns.visible = on;
      fwPoints.visible = on;
    },
    setParticleScale(scale: number) {
      particleScale = Math.max(0.25, Math.min(1, scale));
      rainGeo.setDrawRange(0, Math.floor(rainCount * 2 * particleScale));
      snowGeo.setDrawRange(0, Math.floor(snowCount * particleScale));
      leafGeo.setDrawRange(0, Math.floor(leafCount * particleScale));
    },
    setIblEnabled(enabled: boolean) {
      if (iblEnabled === enabled) return;
      iblEnabled = enabled;
      envDirty = true;
    },
    update(
      dt: number,
      time: number,
      playerPos: THREE.Vector3,
      sunLight: THREE.DirectionalLight,
      hemiLight: THREE.HemisphereLight,
      scn: THREE.Scene,
      renderer: THREE.WebGLRenderer,
      fogPassUniforms?: Record<string, { value: unknown }>
    ) {
      // Advance smooth 24-hour solar clock (1 full day = 240s when autoCycle ON)
      if (autoCycle) {
        timeOfDay = (timeOfDay + dt * (24 / 240)) % 24;
        state.timeOfDay = timeOfDay;
      }
      state.timeLabel = formatClock(timeOfDay);

      // Smoothly interpolate sun, sky, fog, and moonlit night lighting from the 24h solar curve!
      const solar = sampleSolar(timeOfDay);
      let sunElev = solar.elev;
      const sunAzimuth = solar.azimuth;
      curSunCol.copy(solar.sun);
      let sunInt = solar.sunInt;
      curHemiSky.copy(solar.hemiSky);
      curHemiGnd.copy(solar.hemiGnd);
      let hemiInt = solar.hemiInt;
      curFogCol.copy(solar.fog);
      let fogDens = solar.fogDens;
      let targetWet = 0.05;
      const targetNight = solar.night;
      let turbidity = solar.turbidity;
      let rayleigh = solar.rayleigh;
      let rayIntensity = 0.05;
      let mistHaze = 0.004;

      // Apply weather climate overlays smoothly ON TOP of time-of-day (never snaps to sudden night!)
      if (currentWeather === 'mist') {
        sunInt *= 0.72;
        hemiInt *= 1.08;
        curFogCol.lerp(tmpMistCol, 0.55);
        fogDens = Math.max(fogDens, 0.0014);
        targetWet = 0.35;
        turbidity = 9;
        mistHaze = 0.12;
      } else if (currentWeather === 'storm') {
        sunInt *= 0.52;
        hemiInt *= 0.85;
        curFogCol.lerp(tmpStormCol, 0.65);
        fogDens = Math.max(fogDens, 0.0015);
        targetWet = 0.96;
        turbidity = 12;
        rayleigh = 0.8;
        mistHaze = 0.14;
        if (Math.random() < dt * 0.2) lightningFlash = 1.0;
        lightningFlash = Math.max(0, lightningFlash - dt * 5.2);
        sunInt += lightningFlash * 4.5;
      } else if (currentWeather === 'snow') {
        sunInt *= 0.78;
        hemiInt *= 1.1;
        curFogCol.lerp(tmpSnowCol, 0.55);
        fogDens = Math.max(fogDens, 0.0013);
        targetWet = 0.25;
        turbidity = 8;
        mistHaze = 0.16;
      }

      // Smoothly update dynamic wetness & nightFactor
      state.wetness += (targetWet - state.wetness) * Math.min(1, dt * 1.6);
      state.nightFactor += (targetNight - state.nightFactor) * Math.min(1, dt * 2.2);

      // Subtle warm golden streetlamp pool following the player at dusk/night so streets stay richly readable!
      nightLampLight.position.set(playerPos.x, playerPos.y + 8.5, playerPos.z);
      nightLampLight.intensity = state.nightFactor * 42;

      const phi = THREE.MathUtils.degToRad(90 - Math.max(4, sunElev));
      const theta = THREE.MathUtils.degToRad(sunAzimuth);
      const sunVec = tmpSunVec.setFromSphericalCoords(1, phi, theta);

      // Drive the Preetham Sky dome below the horizon smoothly at dusk/night
      // so 21:00 looks like real starry twilight indigo (NOT a bright blue daytime sky!)
      // while keeping sunLight angled from +34° as crisp moonlight for street readability.
      const skyElev = THREE.MathUtils.lerp(Math.max(2, sunElev), -14, Math.pow(state.nightFactor, 0.85));
      const skyPhi = THREE.MathUtils.degToRad(90 - skyElev);
      const skySunVec = tmpSkySunVec.setFromSphericalCoords(1, skyPhi, theta);

      skyUniformsCustom.uZenith.value
        .copy(curHemiSky)
        .lerp(tmpColA.setHex(state.nightFactor > 0.5 ? 0x0b1736 : 0x1a68d1), state.nightFactor > 0.5 ? 0.65 : 0.45);
      skyUniformsCustom.uHorizon.value.copy(curFogCol);
      skyUniformsCustom.uSunDir.value.copy(skySunVec);
      skyUniformsCustom.uSunCol.value.copy(curSunCol);
      skyUniformsCustom.uNight.value = state.nightFactor;
      skyDome.position.copy(playerPos);

      shared.uSunDir.value.copy(sunVec).normalize();
      shared.uSunColor.value.copy(curSunCol);
      shared.uFogColor.value.copy(curFogCol);
      shared.uFogDensity.value = fogDens;
      shared.uWetness.value = state.wetness;

      const targetSnow =
        currentSeason === 'winter' ? (currentWeather === 'snow' ? 1.0 : 0.78) : currentWeather === 'snow' ? 0.65 : 0.0;
      shared.uSnowAmount.value += (targetSnow - shared.uSnowAmount.value) * Math.min(1, dt * 1.5);

      fog.color.copy(curFogCol);
      fog.density = fogDens;

      // Keep sun shadow frustum centered on player for crisp shadows everywhere!
      const shadowSunOffset = tmpShadowOff.copy(sunVec).multiplyScalar(140);
      if (shadowSunOffset.y < 22) shadowSunOffset.y = 40;
      sunLight.position.copy(playerPos).add(shadowSunOffset);
      sunLight.target.position.copy(playerPos);
      sunLight.target.updateMatrixWorld();
      sunLight.color.copy(curSunCol);
      sunLight.intensity = sunInt;

      hemiLight.color.copy(curHemiSky);
      hemiLight.groundColor.copy(curHemiGnd);
      hemiLight.intensity = iblEnabled ? hemiInt : hemiInt * 1.25;

      // Update world season & night lights
      world.updateSeasonColors(currentSeason, state.nightFactor);
      world.setWetness(state.wetness);

      sunMesh.position.copy(playerPos).addScaledVector(sunVec, 950);
      sunMesh.visible = state.nightFactor < 0.75;
      (sunMesh.material as THREE.MeshBasicMaterial).color.copy(curSunCol);

      // Update optional legacy Volumetric Fog / God Rays Post-Process uniforms
      if (fogPassUniforms) {
        (fogPassUniforms.uSunColor.value as THREE.Color).copy(shared.uSunColor.value);
        (fogPassUniforms.uFogColor.value as THREE.Color).copy(shared.uFogColor.value);
        fogPassUniforms.uRayIntensity.value = rayIntensity;
        fogPassUniforms.uMistHaze.value = mistHaze;
      }

      // Seasonal petal/leaf drift
      leafPoints.visible =
        (currentSeason === 'spring' || currentSeason === 'autumn') && currentWeather !== 'storm';
      if (leafPoints.visible) {
        leafMat.color.setHex(currentSeason === 'autumn' ? 0xf97316 : 0xffb7d5);
        const lattr = leafGeo.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < leafCount; i++) {
          let lx = lattr.getX(i) + Math.sin(time * 0.9 + i) * dt * 2.4;
          let ly = lattr.getY(i) - dt * 1.45;
          let lz = lattr.getZ(i) + Math.cos(time * 0.7 + i) * dt * 2.0;
          if (ly < playerPos.y - 1) ly = playerPos.y + 20 + Math.random() * 6;
          if (Math.abs(lx - playerPos.x) > 50) lx = playerPos.x + (Math.random() - 0.5) * 90;
          if (Math.abs(lz - playerPos.z) > 50) lz = playerPos.z + (Math.random() - 0.5) * 90;
          lattr.setXYZ(i, lx, ly, lz);
        }
        lattr.needsUpdate = true;
      }

      // Bake & cache clean HDRI (Poly Haven CC0) or gradient PMREM environment cubemap
      if (envDirty) {
        envDirty = false;
        if (!iblEnabled) {
          scn.environment = null;
        } else {
          if (!pmrem.gen) {
            pmrem.gen = new THREE.PMREMGenerator(renderer);
          }
          const hdriKey =
            currentWeather === 'night'
              ? 'night'
              : currentWeather === 'golden'
              ? 'sunset'
              : currentWeather === 'storm' || currentWeather === 'mist' || currentWeather === 'snow'
              ? 'overcast'
              : 'noon';

          let cachedRT = envRTCache.get(hdriKey);
          if (!cachedRT) {
            const hdrTex = assets?.hdris?.[hdriKey] ?? null;
            if (hdrTex) {
              cachedRT = pmrem.gen.fromEquirectangular(hdrTex);
            } else {
              if (assets) {
                ensureHDRI(assets, hdriKey).then((loaded) => {
                  if (loaded) {
                    envRTCache.delete(hdriKey);
                    envDirty = true;
                  }
                });
              }
              const envScene = new THREE.Scene();
              const envDome = new THREE.Mesh(
                new THREE.SphereGeometry(50, 24, 16),
                new THREE.ShaderMaterial({
                  side: THREE.BackSide,
                  uniforms: {
                    uTop: { value: curHemiSky.clone() },
                    uHoriz: { value: curFogCol.clone() },
                    uGround: { value: curHemiGnd.clone() },
                    uSunDir: { value: sunVec.clone().normalize() },
                    uSunCol: { value: curSunCol.clone() },
                  },
                  vertexShader: `
                    varying vec3 vDir;
                    void main() {
                      vDir = normalize(position);
                      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
                    }
                  `,
                  fragmentShader: `
                    uniform vec3 uTop;
                    uniform vec3 uHoriz;
                    uniform vec3 uGround;
                    uniform vec3 uSunDir;
                    uniform vec3 uSunCol;
                    varying vec3 vDir;
                    void main() {
                      float h = vDir.y;
                      vec3 col = h >= 0.0
                        ? mix(uHoriz, uTop, pow(h, 0.55))
                        : mix(uHoriz, uGround, pow(-h, 0.6));
                      float sunSpot = pow(max(dot(normalize(vDir), uSunDir), 0.0), 48.0);
                      col += uSunCol * sunSpot * 2.0;
                      gl_FragColor = vec4(col, 1.0);
                    }
                  `,
                })
              );
              envScene.add(envDome);
              cachedRT = pmrem.gen.fromScene(envScene, 0.04);
              envDome.geometry.dispose();
              (envDome.material as THREE.Material).dispose();
            }
            envRTCache.set(hdriKey, cachedRT);
          }
          scn.environment = cachedRT.texture;
          scn.environmentIntensity =
            currentWeather === 'night' ? 0.3 : currentWeather === 'storm' ? 0.45 : 0.62;
        }
      }

      // Rain Particles
      rainLines.visible = currentWeather === 'storm';
      if (rainLines.visible) {
        const attr = rainGeo.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < rainCount; i++) {
          let oy = rainOffsets[i * 3 + 1] - dt * 56;
          if (oy < -2) oy += 48;
          rainOffsets[i * 3 + 1] = oy;
          const rx = playerPos.x + rainOffsets[i * 3];
          const ry = playerPos.y + oy;
          const rz = playerPos.z + rainOffsets[i * 3 + 2];
          attr.setXYZ(i * 2, rx, ry, rz);
          attr.setXYZ(i * 2 + 1, rx - 0.18, ry - 1.65, rz - 0.1);
        }
        attr.needsUpdate = true;
      }

      // Snow Particles
      snowPoints.visible = currentWeather === 'snow' || (currentSeason === 'winter' && currentWeather === 'mist');
      if (snowPoints.visible) {
        const attr = snowGeo.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < snowCount; i++) {
          let sx = attr.getX(i) + Math.sin(time * 1.4 + i) * dt * 2.2;
          let sy = attr.getY(i) - dt * 5.2;
          let sz = attr.getZ(i) + Math.cos(time * 1.1 + i) * dt * 2.2;
          if (sy < playerPos.y - 4) sy = playerPos.y + 38;
          if (Math.abs(sx - playerPos.x) > 55) sx = playerPos.x + (Math.random() - 0.5) * 100;
          if (Math.abs(sz - playerPos.z) > 55) sz = playerPos.z + (Math.random() - 0.5) * 100;
          attr.setXYZ(i, sx, sy, sz);
        }
        attr.needsUpdate = true;
      }

      // Festival Sky Lanterns & Fireworks
      if (festivalActive) {
        for (let i = 0; i < lanternCount; i++) {
          const s = lanternSeeds[i];
          const y = s.yBase + ((time * s.speed + s.phase * 15) % 85);
          dummy.position.set(
            s.x + Math.sin(time * 0.7 + s.phase) * 6,
            y,
            s.z + Math.cos(time * 0.6 + s.phase) * 6
          );
          dummy.scale.set(1, 1.3, 1);
          dummy.updateMatrix();
          skyLanterns.setMatrixAt(i, dummy.matrix);
        }
        skyLanterns.instanceMatrix.needsUpdate = true;

        // Fireworks burst
        fwAge += dt;
        const posAttr = fwGeo.attributes.position as THREE.BufferAttribute;
        const colAttr = fwGeo.attributes.color as THREE.BufferAttribute;
        if (fwAge > fwPeriod) {
          fwAge = 0;
          fwOrigin.set(
            playerPos.x + (Math.random() - 0.5) * 180,
            65 + Math.random() * 45,
            playerPos.z + (Math.random() - 0.5) * 180
          );
          const palette = [
            new THREE.Color(0xff3898),
            new THREE.Color(0x38bdf8),
            new THREE.Color(0xfacc15),
            new THREE.Color(0x34d399),
          ];
          const c = palette[Math.floor(Math.random() * palette.length)];
          for (let i = 0; i < fwCount; i++) {
            const theta = Math.random() * Math.PI * 2;
            const phi = Math.acos(2 * Math.random() - 1);
            const spd = 14 + Math.random() * 18;
            fwVel[i * 3] = Math.sin(phi) * Math.cos(theta) * spd;
            fwVel[i * 3 + 1] = Math.cos(phi) * spd;
            fwVel[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * spd;
            posAttr.setXYZ(i, fwOrigin.x, fwOrigin.y, fwOrigin.z);
            colAttr.setXYZ(i, c.r * 2.2, c.g * 2.2, c.b * 2.2);
          }
          colAttr.needsUpdate = true;
        } else {
          for (let i = 0; i < fwCount; i++) {
            fwVel[i * 3 + 1] -= 9.5 * dt;
            fwVel[i * 3] *= 1 - dt * 0.65;
            fwVel[i * 3 + 2] *= 1 - dt * 0.65;
            posAttr.setXYZ(
              i,
              posAttr.getX(i) + fwVel[i * 3] * dt,
              posAttr.getY(i) + fwVel[i * 3 + 1] * dt,
              posAttr.getZ(i) + fwVel[i * 3 + 2] * dt
            );
          }
        }
        posAttr.needsUpdate = true;
        fwMat.opacity = Math.max(0, 1 - fwAge / fwPeriod);
      }
    },
  };

  return state;
}