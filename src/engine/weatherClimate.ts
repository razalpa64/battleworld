import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { LoadedAssets, ensureHDRI } from './assetLoader';
import { SharedShaderUniforms } from './shaders';
import { WorldObjects } from './worldBuilder';

export type WeatherMode = 'sunny' | 'golden' | 'mist' | 'storm' | 'snow' | 'night';
export type SeasonMode = 'spring' | 'summer' | 'autumn' | 'winter';

export interface WeatherSystem {
  weather: WeatherMode;
  season: SeasonMode;
  festival: boolean;
  nightFactor: number;
  wetness: number;
  sunMesh: THREE.Mesh;
  setWeather: (w: WeatherMode) => void;
  setSeason: (s: SeasonMode) => void;
  setFestival: (on: boolean) => void;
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

function createSoftDiscTex(kind: 'snow' | 'petal' | 'glow'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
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
  world: WorldObjects,
  assets?: LoadedAssets
): WeatherSystem {
  // Physical Preetham Sky dome
  const sky = new Sky();
  sky.scale.setScalar(6500);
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
    wetness: 0.1,
    sunMesh,
    setWeather(w: WeatherMode) {
      currentWeather = w;
      state.weather = w;
      envDirty = true;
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
      // Photorealistic high-contrast natural daylight (NO milky Roblox fog!)
      let sunElev = 32; // crisp diagonal golden-white sun
      let sunAzimuth = 124;
      let sunColHex = 0xfff0cc;
      let sunInt = 3.25;
      let hemiSky = 0x6ea8ff;
      let hemiGround = 0x2c2822;
      let hemiInt = 0.44;
      let fogColHex = 0x7fb2e8;
      let fogDens = 0.00018;
      let targetWet = 0.04;
      let targetNight = 0.0;
      let turbidity = 1.8;
      let rayleigh = 1.65;
      let rayIntensity = 0.05;
      let mistHaze = 0.004;

      if (currentWeather === 'golden') {
        sunElev = 24;
        sunAzimuth = 62;
        sunColHex = 0xffcf96;
        sunInt = 2.85;
        hemiSky = 0xffd2b0;
        hemiGround = 0x453d4f;
        hemiInt = 1.05;
        fogColHex = 0xc99c82;
        fogDens = 0.00072;
        targetWet = 0.16;
        targetNight = 0.14;
        turbidity = 4.5;
        rayleigh = 2.0;
        rayIntensity = 0.14;
        mistHaze = 0.04;
      } else if (currentWeather === 'mist') {
        sunElev = 20;
        sunAzimuth = 115;
        sunColHex = 0xdbeafe;
        sunInt = 1.85;
        hemiSky = 0xcbd5e1;
        hemiGround = 0x475569;
        hemiInt = 0.85;
        fogColHex = 0xb4c7d9;
        fogDens = 0.0024;
        targetWet = 0.35;
        targetNight = 0.1;
        turbidity = 10;
        rayleigh = 1.2;
        rayIntensity = 0.15;
        mistHaze = 0.14;
      } else if (currentWeather === 'storm') {
        sunElev = 18;
        sunAzimuth = 135;
        sunColHex = 0x94a3b8;
        sunInt = 1.15;
        hemiSky = 0x475569;
        hemiGround = 0x1e293b;
        hemiInt = 0.65;
        fogColHex = 0x3b4c5e;
        fogDens = 0.0024;
        targetWet = 0.96;
        targetNight = 0.58;
        turbidity = 14;
        rayleigh = 0.8;
        rayIntensity = 0.06;
        mistHaze = 0.18;

        // Occasional lightning flash
        if (Math.random() < dt * 0.22) {
          lightningFlash = 1.0;
        }
        lightningFlash = Math.max(0, lightningFlash - dt * 5.2);
        sunInt += lightningFlash * 6.5;
      } else if (currentWeather === 'snow') {
        sunElev = 22;
        sunAzimuth = 125;
        sunColHex = 0xe2e8f0;
        sunInt = 1.9;
        hemiSky = 0xdbeafe;
        hemiGround = 0x94a3b8;
        hemiInt = 0.95;
        fogColHex = 0xcbd5e1;
        fogDens = 0.0025;
        targetWet = 0.25;
        targetNight = 0.12;
        turbidity = 9;
        rayleigh = 1.1;
        rayIntensity = 0.12;
        mistHaze = 0.2;
      } else if (currentWeather === 'night') {
        sunElev = -4;
        sunAzimuth = 160;
        sunColHex = 0x7aa2f7;
        sunInt = 0.55;
        hemiSky = 0x1e2b4d;
        hemiGround = 0x0b1120;
        hemiInt = 0.45;
        fogColHex = 0x0d152b;
        fogDens = 0.00145;
        targetWet = 0.3;
        targetNight = 1.0;
        turbidity = 2.0;
        rayleigh = 0.4;
        rayIntensity = 0.02;
        mistHaze = 0.06;
      }

      // Smoothly interpolate
      state.wetness += (targetWet - state.wetness) * Math.min(1, dt * 2.5);
      state.nightFactor += (targetNight - state.nightFactor) * Math.min(1, dt * 2.5);

      const phi = THREE.MathUtils.degToRad(90 - sunElev);
      const theta = THREE.MathUtils.degToRad(sunAzimuth);
      const sunVec = new THREE.Vector3().setFromSphericalCoords(1, phi, theta);

      const skyUniforms = sky.material.uniforms;
      skyUniforms['rayleigh'].value = rayleigh;
      skyUniforms['mieCoefficient'].value =
        (currentWeather === 'mist' ? 0.012 : 0.0025) * (turbidity / 2.0);
      skyUniforms['mieDirectionalG'].value = 0.82;
      skyUniforms['sunPosition'].value.copy(sunVec);
      if (skyUniforms['cloudCoverage']) {
        skyUniforms['cloudCoverage'].value =
          currentWeather === 'storm' ? 0.82 : currentWeather === 'night' ? 0.25 : 0.45;
        skyUniforms['cloudDensity'].value =
          currentWeather === 'storm' ? 0.85 : 0.42;
      }

      shared.uSunDir.value.copy(sunVec).normalize();
      shared.uSunColor.value.lerp(new THREE.Color(sunColHex), dt * 3);
      shared.uFogColor.value.lerp(new THREE.Color(fogColHex), dt * 3);
      shared.uFogDensity.value = fogDens;
      shared.uWetness.value = state.wetness;

      const targetSnow =
        currentSeason === 'winter' ? (currentWeather === 'snow' ? 1.0 : 0.78) : currentWeather === 'snow' ? 0.65 : 0.0;
      shared.uSnowAmount.value += (targetSnow - shared.uSnowAmount.value) * Math.min(1, dt * 1.5);

      fog.color.copy(shared.uFogColor.value);
      fog.density = fogDens;

      // Keep sun shadow frustum centered on player for crisp shadows everywhere in the huge world!
      const shadowSunOffset = sunVec.clone().multiplyScalar(140);
      if (shadowSunOffset.y < 18) shadowSunOffset.y = 35; // moonlight angle at night
      sunLight.position.copy(playerPos).add(shadowSunOffset);
      sunLight.target.position.copy(playerPos);
      sunLight.target.updateMatrixWorld();
      sunLight.color.copy(shared.uSunColor.value);
      sunLight.intensity = sunInt;

      hemiLight.color.lerp(new THREE.Color(hemiSky), dt * 3);
      hemiLight.groundColor.lerp(new THREE.Color(hemiGround), dt * 3);
      hemiLight.intensity = iblEnabled ? hemiInt : hemiInt * 1.28;

      // Update world season & night lights
      world.updateSeasonColors(currentSeason, state.nightFactor);

      sunMesh.position.copy(playerPos).addScaledVector(sunVec, 950);
      sunMesh.visible = sunVec.y > -0.02 && currentWeather !== 'night';
      (sunMesh.material as THREE.MeshBasicMaterial).color.copy(shared.uSunColor.value);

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
                    uTop: { value: new THREE.Color(hemiSky) },
                    uHoriz: { value: new THREE.Color(fogColHex) },
                    uGround: { value: new THREE.Color(hemiGround) },
                    uSunDir: { value: sunVec.clone().normalize() },
                    uSunCol: { value: new THREE.Color(sunColHex) },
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