import * as THREE from 'three';

export interface SharedShaderUniforms {
  uTime: { value: number };
  uSunDir: { value: THREE.Vector3 };
  uSunColor: { value: THREE.Color };
  uSkyTopColor: { value: THREE.Color };
  uSkyHorizonColor: { value: THREE.Color };
  uFogColor: { value: THREE.Color };
  uNightFactor: { value: number };
  uWetness: { value: number };
  uFogDensity: { value: number };
  uWindStrength: { value: number };
}

export function createSharedUniforms(): SharedShaderUniforms {
  return {
    uTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0.45, 0.72, 0.35).normalize() },
    uSunColor: { value: new THREE.Color(0xfff5e6) },
    uSkyTopColor: { value: new THREE.Color(0x1d6fd4) },
    uSkyHorizonColor: { value: new THREE.Color(0xa6d4fa) },
    uFogColor: { value: new THREE.Color(0xb7d8f6) },
    uNightFactor: { value: 0 },
    uWetness: { value: 0 },
    uFogDensity: { value: 0.0022 },
    uWindStrength: { value: 0.55 },
  };
}

/**
 * 1. ATMOSPHERIC RAYLEIGH + MIE SCATTERING SKY DOME WITH PROCEDURAL VOLUMETRIC CLOUDS
 *    - Guaranteed never black: smooth horizon-to-zenith physical scattering
 *    - Crisp glowing sun disc + Mie aureole, crescent/full moon & twinkling night stars
 *    - Multi-octave FBM drifting cumulus clouds with sun-lit silver/golden linings
 */
export function createAtmosphericSkyMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(0.45, 0.72, 0.35).normalize() },
      uSunColor: { value: new THREE.Color(0xfff4dc) },
      uZenithColor: { value: new THREE.Color(0x1862c8) },
      uHorizonColor: { value: new THREE.Color(0xaad6fa) },
      uGroundColor: { value: new THREE.Color(0x4b6e8a) },
      uSunsetColor: { value: new THREE.Color(0xff8b42) },
      uSunIntensity: { value: 1.15 },
      uCloudCover: { value: 0.42 },
      uCloudSpeed: { value: 0.012 },
      uNightFactor: { value: 0.0 },
      uFogHorizonBoost: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uZenithColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uGroundColor;
      uniform vec3 uSunsetColor;
      uniform float uSunIntensity;
      uniform float uCloudCover;
      uniform float uCloudSpeed;
      uniform float uNightFactor;
      uniform float uFogHorizonBoost;

      varying vec3 vWorldDir;

      float hash21(vec2 p) {
        p = fract(p * vec2(234.34, 435.345));
        p += dot(p, p + 34.23);
        return fract(p.x * p.y);
      }

      float noise2(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
      }

      float fbmClouds(vec2 p) {
        float v = 0.0;
        float a = 0.52;
        mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
        for (int i = 0; i < 4; i++) {
          v += a * noise2(p);
          p = rot * p * 2.04 + vec2(17.1, 31.7);
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        float elev = dir.y;
        vec3 sunDir = normalize(uSunDir);

        // Smooth horizon-to-zenith Rayleigh gradient
        float hUp = clamp(elev, 0.0, 1.0);
        float horizonBlend = pow(1.0 - hUp, 2.6);
        vec3 skyCol = mix(uZenithColor, uHorizonColor, horizonBlend);

        // Subtle lower hemisphere haze (never black!)
        if (elev < 0.0) {
          float dn = clamp(-elev * 3.2, 0.0, 1.0);
          skyCol = mix(uHorizonColor * 0.94, uGroundColor, dn);
        }

        // Mie forward scattering + Golden/Amber sunset horizon band
        float sunCos = max(dot(dir, sunDir), 0.0);
        float sunElev = clamp(sunDir.y, -0.25, 1.0);
        float sunsetFactor = smoothstep(0.34, 0.02, abs(sunElev)) * (1.0 - uNightFactor * 0.85);
        float horizonSun = pow(sunCos, 3.0) * pow(1.0 - clamp(abs(elev), 0.0, 1.0), 3.2);
        skyCol = mix(skyCol, uSunsetColor * 1.25, clamp(horizonSun * (0.42 + sunsetFactor * 0.95), 0.0, 0.92));

        // Mie scattering glow around the sun
        float mieGlow = pow(sunCos, 7.0) * 0.34 + pow(sunCos, 42.0) * 0.58;
        float twilightVis = 1.0 - uNightFactor * 0.92;
        skyCol += uSunColor * mieGlow * (0.55 + sunsetFactor * 0.9) * twilightVis;

        // Crisp Solar Disc (anti-aliased edge)
        float sunDisc = smoothstep(0.9982, 0.99945, sunCos) * twilightVis;
        skyCol += uSunColor * sunDisc * 3.2 * uSunIntensity;

        // Moon & Starfield at night
        if (uNightFactor > 0.04 && elev > 0.0) {
          vec3 moonDir = normalize(-sunDir + vec3(0.18, 0.35, -0.15));
          float moonCos = max(dot(dir, moonDir), 0.0);
          float moonDisc = smoothstep(0.9988, 0.9995, moonCos);
          float moonHalo = pow(moonCos, 28.0) * 0.28;
          skyCol += vec3(0.88, 0.93, 1.0) * (moonDisc * 2.2 + moonHalo) * uNightFactor;

          // Crisp pinpoint stars
          vec2 starUV = dir.xz / (dir.y + 0.35) * 145.0;
          vec2 cell = floor(starUV);
          vec2 f = fract(starUV) - 0.5;
          float rnd = hash21(cell);
          if (rnd > 0.988) {
            float twinkle = 0.65 + 0.35 * sin(uTime * 2.4 + rnd * 90.0);
            float d = length(f);
            float star = smoothstep(0.24, 0.03, d) * twinkle * smoothstep(0.04, 0.28, elev);
            skyCol += vec3(0.85, 0.92, 1.0) * star * uNightFactor * 1.35;
          }
        }

        // Procedural Volumetric Cumulus Cloud Deck (projected onto curved sky plane)
        if (elev > 0.015 && uCloudCover > 0.02) {
          vec2 cloudUV = dir.xz / (elev + 0.16) * 0.85 + vec2(uTime * uCloudSpeed, uTime * uCloudSpeed * 0.45);
          float n1 = fbmClouds(cloudUV * 2.1);
          float n2 = fbmClouds(cloudUV * 4.8 + vec2(3.4, -2.1));
          float density = n1 * 0.72 + n2 * 0.28;
          float cloudMask = smoothstep(0.66 - uCloudCover * 0.28, 0.92 - uCloudCover * 0.16, density);
          cloudMask *= smoothstep(0.015, 0.16, elev) * (1.0 - smoothstep(0.78, 1.0, elev) * 0.35);

          // Fake volumetric self-shadowing along sun direction for sun-lit silver linings!
          vec2 sunStep = normalize(sunDir.xz + vec2(0.001)) * 0.18;
          float neighbor = fbmClouds((cloudUV + sunStep) * 2.1);
          float lit = clamp((n1 - neighbor) * 2.4 + 0.58, 0.15, 1.0);
          float silverLining = pow(sunCos, 4.0) * (1.0 - cloudMask * 0.55) * 0.6;

          vec3 cloudBright = mix(vec3(1.0, 0.98, 0.95), uSunsetColor * 1.35, sunsetFactor * 0.78);
          vec3 cloudDark = mix(uZenithColor * 0.72 + vec3(0.22, 0.26, 0.34), vec3(0.14, 0.18, 0.28), uNightFactor);
          vec3 cloudCol = mix(cloudDark, cloudBright * (0.75 + 0.45 * lit) + uSunColor * silverLining, lit);
          cloudCol = mix(cloudCol, vec3(0.11, 0.15, 0.24) + cloudCol * 0.25, uNightFactor * 0.85);
          cloudCol = mix(cloudCol, uHorizonColor, smoothstep(0.32, 0.02, elev) * 0.65);

          skyCol = mix(skyCol, cloudCol, clamp(cloudMask * 0.92, 0.0, 0.95));
        }

        // Volumetric atmospheric horizon fog blend
        skyCol = mix(skyCol, uHorizonColor * (1.0 + uFogHorizonBoost * 0.1), uFogHorizonBoost * horizonBlend * 0.45);

        // Gentle dithering to eliminate 8-bit sky banding
        float dither = (hash21(gl_FragCoord.xy * 0.5) - 0.5) / 255.0;
        gl_FragColor = vec4(max(skyCol + dither, vec3(0.02, 0.04, 0.08)), 1.0);
      }
    `,
  });
}

/**
 * 2. SUBSURFACE SCATTERING + FRESNEL RIM LIGHT MATERIAL ENHANCER
 *    For Blender-sculpted tree foliage, palm fronds, grass blades & organic surfaces.
 */
export function enhanceSSSFresnelMaterial<T extends THREE.MeshStandardMaterial>(
  mat: T,
  shared: SharedShaderUniforms,
  opts?: {
    sssColor?: THREE.Color;
    sssStrength?: number;
    rimStrength?: number;
    windSway?: number;
    windFreq?: number;
  }
): T {
  const sssColor = opts?.sssColor ?? new THREE.Color(0x6bbf59);
  const sssStrength = opts?.sssStrength ?? 0.42;
  const rimStrength = opts?.rimStrength ?? 0.38;
  const windSway = opts?.windSway ?? 0.0;
  const windFreq = opts?.windFreq ?? 1.6;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = shared.uTime;
    shader.uniforms.uSunDir = shared.uSunDir;
    shader.uniforms.uSunColor = shared.uSunColor;
    shader.uniforms.uNightFactor = shared.uNightFactor;
    shader.uniforms.uWindStrength = shared.uWindStrength;
    shader.uniforms.uSSSColor = { value: sssColor };
    shader.uniforms.uSSSStrength = { value: sssStrength };
    shader.uniforms.uRimStrength = { value: rimStrength };
    shader.uniforms.uWindSway = { value: windSway };
    shader.uniforms.uWindFreq = { value: windFreq };

    shader.vertexShader = /* glsl */ `
      uniform float uTime;
      uniform float uWindStrength;
      uniform float uWindSway;
      uniform float uWindFreq;
      varying vec3 vWorldNormalSSS;
      varying vec3 vWorldPosSSS;
    ` + shader.vertexShader;

    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      /* glsl */ `
        #include <begin_vertex>
        vec4 instOrigin = vec4(0.0, 0.0, 0.0, 1.0);
        #ifdef USE_INSTANCING
          instOrigin = instanceMatrix * instOrigin;
        #endif
        vec3 swayPos = (modelMatrix * instOrigin).xyz;
        if (uWindSway > 0.001) {
          float hMask = clamp(position.y * 0.45 + 0.35, 0.15, 1.25);
          float wave = sin(uTime * uWindFreq + swayPos.x * 0.25 + swayPos.z * 0.21 + position.y * 0.6)
                     + 0.45 * sin(uTime * uWindFreq * 1.9 + swayPos.z * 0.45);
          transformed.x += wave * uWindSway * uWindStrength * hMask;
          transformed.z += wave * uWindSway * 0.55 * uWindStrength * hMask;
        }
      `
    );

    shader.vertexShader = shader.vertexShader.replace(
      '#include <worldpos_vertex>',
      /* glsl */ `
        #include <worldpos_vertex>
        vec4 wpSSS = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          wpSSS = instanceMatrix * wpSSS;
        #endif
        wpSSS = modelMatrix * wpSSS;
        vWorldPosSSS = wpSSS.xyz;
        vec3 nLocal = objectNormal;
        #ifdef USE_INSTANCING
          nLocal = mat3(instanceMatrix) * nLocal;
        #endif
        vWorldNormalSSS = normalize(mat3(modelMatrix) * nLocal);
      `
    );

    shader.fragmentShader = /* glsl */ `
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform float uNightFactor;
      uniform vec3 uSSSColor;
      uniform float uSSSStrength;
      uniform float uRimStrength;
      varying vec3 vWorldNormalSSS;
      varying vec3 vWorldPosSSS;
    ` + shader.fragmentShader;

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <dithering_fragment>',
      /* glsl */ `
        #include <dithering_fragment>
        vec3 N = normalize(vWorldNormalSSS);
        vec3 V = normalize(cameraPosition - vWorldPosSSS);
        vec3 L = normalize(uSunDir);
        // Backlit Subsurface Scattering (translucency when sun shines behind leaf/frond)
        float backLight = pow(clamp(dot(-V, L) * 0.5 + 0.5, 0.0, 1.0), 3.0);
        float thinWrap = clamp(dot(N, L) * 0.5 + 0.5, 0.0, 1.0);
        float sssTerm = (backLight * 0.75 + pow(thinWrap, 2.0) * 0.45) * uSSSStrength * (1.0 - uNightFactor * 0.78);
        // Schlick Fresnel Rim Light along silhouette edges
        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.2);
        vec3 sssLight = uSSSColor * uSunColor * sssTerm;
        vec3 rimLight = mix(uSunColor, vec3(0.45, 0.72, 1.0), uNightFactor) * fresnel * uRimStrength * 0.55;
        gl_FragColor.rgb += diffuseColor.rgb * sssLight + rimLight * (0.35 + diffuseColor.rgb * 0.65);
      `
    );
  };
  mat.customProgramCacheKey = () => `sss_fresnel_${sssStrength}_${rimStrength}_${windSway}`;
  mat.needsUpdate = true;
  return mat;
}

/**
 * 3. ARCHITECTURAL PBR PROCEDURAL NOISE + CREVICE AO + FRESNEL RIM LIGHT
 *    Elevates buildings, concrete, masonry & props with micro-grain, ambient occlusion & rim sheen.
 */
export function enhanceArchitecturePBRMaterial<T extends THREE.MeshStandardMaterial>(
  mat: T,
  shared: SharedShaderUniforms,
  opts?: { aoStrength?: number; rimStrength?: number; noiseScale?: number }
): T {
  const aoStrength = opts?.aoStrength ?? 0.28;
  const rimStrength = opts?.rimStrength ?? 0.22;
  const noiseScale = opts?.noiseScale ?? 0.35;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSunColor = shared.uSunColor;
    shader.uniforms.uNightFactor = shared.uNightFactor;
    shader.uniforms.uWetness = shared.uWetness;
    shader.uniforms.uArchAO = { value: aoStrength };
    shader.uniforms.uArchRim = { value: rimStrength };
    shader.uniforms.uArchNoiseScale = { value: noiseScale };

    shader.vertexShader = /* glsl */ `
      varying vec3 vArchWorldPos;
      varying vec3 vArchWorldNorm;
    ` + shader.vertexShader;

    shader.vertexShader = shader.vertexShader.replace(
      '#include <worldpos_vertex>',
      /* glsl */ `
        #include <worldpos_vertex>
        vec4 wpA = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          wpA = instanceMatrix * wpA;
        #endif
        wpA = modelMatrix * wpA;
        vArchWorldPos = wpA.xyz;
        vec3 nA = objectNormal;
        #ifdef USE_INSTANCING
          nA = mat3(instanceMatrix) * nA;
        #endif
        vArchWorldNorm = normalize(mat3(modelMatrix) * nA);
      `
    );

    shader.fragmentShader = /* glsl */ `
      uniform vec3 uSunColor;
      uniform float uNightFactor;
      uniform float uWetness;
      uniform float uArchAO;
      uniform float uArchRim;
      uniform float uArchNoiseScale;
      varying vec3 vArchWorldPos;
      varying vec3 vArchWorldNorm;

      float archHash(vec3 p) {
        p = fract(p * 0.3183099 + 0.1);
        p *= 17.0;
        return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
      }
      float archNoise(vec3 x) {
        vec3 i = floor(x);
        vec3 f = fract(x);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(mix(archHash(i + vec3(0,0,0)), archHash(i + vec3(1,0,0)), f.x),
              mix(archHash(i + vec3(0,1,0)), archHash(i + vec3(1,1,0)), f.x), f.y),
          mix(mix(archHash(i + vec3(0,0,1)), archHash(i + vec3(1,0,1)), f.x),
              mix(archHash(i + vec3(0,1,1)), archHash(i + vec3(1,1,1)), f.x), f.y),
          f.z
        );
      }
    ` + shader.fragmentShader;

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      /* glsl */ `
        #include <color_fragment>
        float n1 = archNoise(vArchWorldPos * uArchNoiseScale);
        float n2 = archNoise(vArchWorldPos * uArchNoiseScale * 3.1);
        float grime = n1 * 0.65 + n2 * 0.35;
        // Ground-level crevice ambient occlusion & subtle architectural weathering
        float baseAO = mix(1.0 - uArchAO, 1.0, smoothstep(2.2, 14.0, vArchWorldPos.y));
        diffuseColor.rgb *= (0.90 + grime * 0.18) * baseAO;
      `
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <dithering_fragment>',
      /* glsl */ `
        #include <dithering_fragment>
        vec3 N = normalize(vArchWorldNorm);
        vec3 V = normalize(cameraPosition - vArchWorldPos);
        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.6);
        vec3 rimTint = mix(uSunColor, vec3(0.32, 0.62, 1.0), uNightFactor);
        float wetSheen = uWetness * 0.22 * max(N.y, 0.0);
        gl_FragColor.rgb += rimTint * fresnel * (uArchRim + wetSheen);
      `
    );
  };
  mat.customProgramCacheKey = () => `arch_pbr_${aoStrength}_${rimStrength}_${noiseScale}`;
  mat.needsUpdate = true;
  return mat;
}

/**
 * 4. AUTOMOTIVE CLEARCOAT + FRESNEL RIM LIGHT + RAIN WETNESS ON VEHICLE PAINT
 */
export function enhanceVehicleFresnelMaterial<T extends THREE.MeshStandardMaterial>(
  mat: T,
  shared: SharedShaderUniforms,
  rimIntensity = 0.45
): T {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWetness = shared.uWetness;
    shader.uniforms.uNightFactor = shared.uNightFactor;
    shader.uniforms.uSunColor = shared.uSunColor;
    shader.uniforms.uRimIntensity = { value: rimIntensity };

    shader.vertexShader = /* glsl */ `
      varying vec3 vWorldNormalCar;
      varying vec3 vWorldPosCar;
    ` + shader.vertexShader;

    shader.vertexShader = shader.vertexShader.replace(
      '#include <worldpos_vertex>',
      /* glsl */ `
        #include <worldpos_vertex>
        vec4 wpC = modelMatrix * vec4(transformed, 1.0);
        vWorldPosCar = wpC.xyz;
        vWorldNormalCar = normalize(mat3(modelMatrix) * objectNormal);
      `
    );

    shader.fragmentShader = /* glsl */ `
      uniform float uWetness;
      uniform float uNightFactor;
      uniform vec3 uSunColor;
      uniform float uRimIntensity;
      varying vec3 vWorldNormalCar;
      varying vec3 vWorldPosCar;
    ` + shader.fragmentShader;

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <roughnessmap_fragment>',
      /* glsl */ `
        #include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor - uWetness * 0.08, 0.06, 0.95);
      `
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <dithering_fragment>',
      /* glsl */ `
        #include <dithering_fragment>
        vec3 N = normalize(vWorldNormalCar);
        vec3 V = normalize(cameraPosition - vWorldPosCar);
        float rim = pow(1.0 - max(dot(N, V), 0.0), 3.0);
        vec3 rimTint = mix(vec3(0.75, 0.90, 1.0) * uSunColor, vec3(0.38, 0.78, 1.0), uNightFactor);
        gl_FragColor.rgb += rimTint * rim * uRimIntensity * 0.28;
      `
    );
  };
  mat.customProgramCacheKey = () => `veh_fresnel_${rimIntensity}`;
  mat.needsUpdate = true;
  return mat;
}

/**
 * 5. TERRAIN PBR PROCEDURAL NOISE + NORMAL/ROUGHNESS/AO + WETNESS + FRESNEL
 */
export function enhanceTerrainMaterial<T extends THREE.MeshStandardMaterial>(
  mat: T,
  shared: SharedShaderUniforms
): T {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWetness = shared.uWetness;
    shader.uniforms.uTime = shared.uTime;

    shader.vertexShader = /* glsl */ `
      varying vec3 vTerrainWorldPos;
    ` + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <worldpos_vertex>',
      /* glsl */ `
        #include <worldpos_vertex>
        vec4 wpT = modelMatrix * vec4(transformed, 1.0);
        vTerrainWorldPos = wpT.xyz;
      `
    );

    shader.fragmentShader = /* glsl */ `
      uniform float uWetness;
      uniform float uTime;
      varying vec3 vTerrainWorldPos;

      float tHash(vec2 p) {
        p = fract(p * vec2(127.1, 311.7));
        p += dot(p, p + 34.5);
        return fract(p.x * p.y);
      }
      float tNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(tHash(i), tHash(i + vec2(1,0)), u.x), mix(tHash(i + vec2(0,1)), tHash(i + vec2(1,1)), u.x), u.y);
      }
      float tFbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 3; i++) {
          v += a * tNoise(p);
          p *= 2.05;
          a *= 0.5;
        }
        return v;
      }
    ` + shader.fragmentShader;

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      /* glsl */ `
        #include <color_fragment>
        float macroN = tFbm(vTerrainWorldPos.xz * 0.045);
        float microN = tFbm(vTerrainWorldPos.xz * 0.42);
        // Procedural multi-scale organic ground variation & subtle crevice AO
        float slopeAO = smoothstep(0.0, 0.25, 1.0 - abs(dFdx(macroN)) * 2.0);
        diffuseColor.rgb *= (0.84 + macroN * 0.22 + microN * 0.10) * (0.88 + slopeAO * 0.12);
        // Wet rain darkening & richness
        diffuseColor.rgb *= (1.0 - uWetness * 0.18);
      `
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <roughnessmap_fragment>',
      /* glsl */ `
        #include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.28, uWetness * 0.65);
      `
    );
  };
  mat.customProgramCacheKey = () => 'terrain_pbr_aaa';
  mat.needsUpdate = true;
  return mat;
}

/**
 * 6. REAL PLANAR REFLECTION + WATER CAUSTICS + FRESNEL + SHORELINE FOAM OCEAN SHADER
 */
export const PlanarWaterShader = {
  uniforms: {
    color: { value: new THREE.Color(0x063955) },
    tDiffuse: { value: null as THREE.Texture | null },
    textureMatrix: { value: new THREE.Matrix4() },
    uTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0.4, 0.75, 0.35).normalize() },
    uSunColor: { value: new THREE.Color(0xfff5e0) },
    uSkyTopColor: { value: new THREE.Color(0x1d6fd4) },
    uSkyHorizonColor: { value: new THREE.Color(0xaad6fa) },
    uNightFactor: { value: 0 },
    uWaveStrength: { value: 0.032 },
    uCausticsStrength: { value: 0.55 },
    uFresnelStrength: { value: 0.78 },
    uCoastShallowX: { value: 420.0 },
  },
  vertexShader: /* glsl */ `
    uniform mat4 textureMatrix;
    varying vec4 vUvReflect;
    varying vec3 vWorldPos;
    void main() {
      vec4 wp = modelMatrix * vec4(position, 1.0);
      vWorldPos = wp.xyz;
      vUvReflect = textureMatrix * vec4(position, 1.0);
      gl_Position = projectionMatrix * viewMatrix * wp;
    }
  `,
  fragmentShader: /* glsl */ `
    uniform vec3 color;
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform vec3 uSunDir;
    uniform vec3 uSunColor;
    uniform vec3 uSkyTopColor;
    uniform vec3 uSkyHorizonColor;
    uniform float uNightFactor;
    uniform float uWaveStrength;
    uniform float uCausticsStrength;
    uniform float uFresnelStrength;
    uniform float uCoastShallowX;

    varying vec4 vUvReflect;
    varying vec3 vWorldPos;

    float hashW(vec2 p) {
      p = fract(p * vec2(127.1, 311.7));
      p += dot(p, p + 19.19);
      return fract(p.x * p.y);
    }

    float voronoiCaustics(vec2 p, float t) {
      vec2 g = floor(p);
      vec2 f = fract(p);
      float md = 1.0;
      for (int j = -1; j <= 1; j++) {
        for (int i = -1; i <= 1; i++) {
          vec2 o = vec2(float(i), float(j));
          vec2 h = vec2(hashW(g + o), hashW(g + o + vec2(17.3, 31.7)));
          vec2 pt = o + 0.5 + 0.42 * sin(t + 6.2831 * h) - f;
          md = min(md, dot(pt, pt));
        }
      }
      return pow(clamp(1.0 - md, 0.0, 1.0), 3.5);
    }

    void main() {
      vec2 wp = vWorldPos.xz;
      float t = uTime;

      // Dual-scale animated Gerstner-style wave ripples
      float w1x = cos(wp.x * 0.24 + wp.y * 0.14 - t * 1.65) * 0.5;
      float w1z = sin(wp.y * 0.28 - wp.x * 0.11 + t * 1.35) * 0.5;
      float w2x = cos(wp.x * 0.72 - wp.y * 0.54 + t * 2.35) * 0.32;
      float w2z = sin(wp.x * 0.55 + wp.y * 0.78 - t * 2.05) * 0.32;
      float w3x = sin(wp.x * 1.85 + wp.y * 1.42 - t * 3.1) * 0.14;
      float w3z = cos(wp.y * 1.92 - wp.x * 1.51 + t * 2.8) * 0.14;

      vec2 waveSlope = vec2(w1x + w2x + w3x, w1z + w2z + w3z);
      vec3 N = normalize(vec3(waveSlope.x * uWaveStrength * 6.5, 1.0, waveSlope.y * uWaveStrength * 6.5));
      vec3 V = normalize(cameraPosition - vWorldPos);

      // Coastal depth gradient: turquoise shallows near shore -> deep Pacific sapphire
      float shoreProx = smoothstep(180.0, 0.0, abs(vWorldPos.x - uCoastShallowX));
      float bayFactor = smoothstep(0.0, 1.0, shoreProx);
      vec3 deepCol = mix(vec3(0.025, 0.14, 0.27), vec3(0.015, 0.045, 0.10), uNightFactor);
      vec3 shallowCol = mix(vec3(0.07, 0.36, 0.44), vec3(0.03, 0.12, 0.22), uNightFactor);
      vec3 waterBase = mix(deepCol, shallowCol, bayFactor * 0.78) + color * 0.16;

      // Animated Voronoi Water Caustics in sunlit shallows
      float c1 = voronoiCaustics(wp * 0.22 + waveSlope * 0.4, t * 1.15);
      float c2 = voronoiCaustics(wp * 0.34 - waveSlope * 0.3 + vec2(4.2, 1.7), t * 1.45);
      float caustics = (c1 * 0.6 + c2 * 0.4) * uCausticsStrength * (0.35 + bayFactor * 0.65) * (1.0 - uNightFactor * 0.8);
      waterBase += vec3(0.28, 0.62, 0.68) * caustics * 0.42;

      // Real Planar Reflection distorted by animated ripples!
      vec2 reflUV = vUvReflect.xy / max(vUvReflect.w, 0.0001);
      reflUV += waveSlope * 0.028;
      reflUV = clamp(reflUV, vec2(0.002), vec2(0.998));
      vec3 planarRefl = texture2D(tDiffuse, reflUV).rgb;

      // Schlick Fresnel blending water base with real planar reflection
      float NdotV = max(dot(N, V), 0.0);
      float fresnel = clamp(0.04 + 0.96 * pow(1.0 - NdotV, 4.2), 0.06, 0.96) * uFresnelStrength;
      fresnel = clamp(fresnel + 0.22, 0.18, 0.92);

      vec3 skyFallback = mix(uSkyHorizonColor, uSkyTopColor, clamp(NdotV, 0.0, 1.0));
      vec3 reflCol = mix(planarRefl, skyFallback, 0.18);
      vec3 finalCol = mix(waterBase, reflCol, fresnel);

      // GGX-inspired crisp sun specular glitter
      vec3 L = normalize(uSunDir);
      vec3 H = normalize(L + V);
      float NdotH = max(dot(N, H), 0.0);
      float spec = pow(NdotH, 180.0) * 1.9 + pow(NdotH, 28.0) * 0.25;
      finalCol += uSunColor * spec * (1.0 - uNightFactor * 0.75);

      // Animated white shoreline surf foam bands
      float foamWave = sin(vWorldPos.z * 0.35 - t * 2.2 + sin(vWorldPos.x * 0.15)) * 0.5 + 0.5;
      float foamNoise = sin(wp.x * 0.9 + t) * cos(wp.y * 0.85 - t * 1.3) * 0.5 + 0.5;
      float surfZone = smoothstep(28.0, 4.0, abs(vWorldPos.x - (uCoastShallowX + 12.0)));
      float foam = surfZone * smoothstep(0.56, 0.88, foamWave * 0.65 + foamNoise * 0.35) * (1.0 - uNightFactor * 0.6);
      finalCol = mix(finalCol, vec3(0.92, 0.96, 1.0), foam * 0.78);

      gl_FragColor = vec4(finalCol, 0.96);
    }
  `,
};

export function createPlanarWaterMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.clone(PlanarWaterShader.uniforms),
    vertexShader: PlanarWaterShader.vertexShader,
    fragmentShader: PlanarWaterShader.fragmentShader,
    transparent: true,
    depthWrite: true,
  });
}

/**
 * 7. ANALYTIC FRESNEL + WATER CAUSTICS + SUN GLITTER MATERIAL (Ultra-fast low/mobile fallback)
 */
export function createAnalyticWaterMaterial(shared: SharedShaderUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: true,
    uniforms: {
      uTime: shared.uTime,
      uSunDir: shared.uSunDir,
      uSunColor: shared.uSunColor,
      uSkyTopColor: shared.uSkyTopColor,
      uSkyHorizonColor: shared.uSkyHorizonColor,
      uNightFactor: shared.uNightFactor,
      uCoastShallowX: { value: 420.0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uSkyTopColor;
      uniform vec3 uSkyHorizonColor;
      uniform float uNightFactor;
      uniform float uCoastShallowX;
      varying vec3 vWorldPos;

      void main() {
        vec2 wp = vWorldPos.xz;
        float t = uTime;
        float w1 = cos(wp.x * 0.22 + wp.y * 0.14 - t * 1.6);
        float w2 = sin(wp.y * 0.27 - wp.x * 0.12 + t * 1.4);
        float w3 = cos(wp.x * 0.68 - wp.y * 0.56 + t * 2.3);
        vec3 N = normalize(vec3((w1 + w3 * 0.5) * 0.18, 1.0, (w2 - w3 * 0.5) * 0.18));
        vec3 V = normalize(cameraPosition - vWorldPos);

        float shoreProx = smoothstep(180.0, 0.0, abs(vWorldPos.x - uCoastShallowX));
        vec3 deepCol = mix(vec3(0.03, 0.16, 0.30), vec3(0.02, 0.06, 0.13), uNightFactor);
        vec3 shallowCol = mix(vec3(0.08, 0.42, 0.50), vec3(0.04, 0.14, 0.24), uNightFactor);
        vec3 waterCol = mix(deepCol, shallowCol, shoreProx * 0.72);

        // Animated water caustics
        float c = pow(max(0.0, sin(wp.x * 0.45 + t * 1.4) * cos(wp.y * 0.42 - t * 1.1) * 0.5 + 0.5), 3.0);
        waterCol += vec3(0.22, 0.54, 0.60) * c * shoreProx * 0.35 * (1.0 - uNightFactor * 0.8);

        float fresnel = clamp(0.05 + 0.95 * pow(1.0 - max(dot(N, V), 0.0), 4.0), 0.12, 0.92);
        vec3 R = reflect(-V, N);
        vec3 skyRefl = mix(uSkyHorizonColor, uSkyTopColor, clamp(R.y, 0.0, 1.0));
        vec3 col = mix(waterCol, skyRefl, fresnel);

        vec3 L = normalize(uSunDir);
        vec3 H = normalize(L + V);
        col += uSunColor * pow(max(dot(N, H), 0.0), 140.0) * 1.5 * (1.0 - uNightFactor * 0.75);
        gl_FragColor = vec4(col, 0.95);
      }
    `,
  });
}

/**
 * 8. VOLUMETRIC FOG & SUN GOD RAYS POST-PROCESS SHADER
 *    Lightweight single-pass atmospheric god rays & subtle filmic vignette/color balance.
 */
export const VolumetricFogGodRaysShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uSunScreenPos: { value: new THREE.Vector2(0.5, 0.72) },
    uSunScreenVis: { value: 1.0 },
    uRayStrength: { value: 0.24 },
    uRayColor: { value: new THREE.Color(0xffe7c4) },
    uFogTint: { value: new THREE.Color(0xb7d8f6) },
    uFogAmount: { value: 0.08 },
    uTime: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uSunScreenPos;
    uniform float uSunScreenVis;
    uniform float uRayStrength;
    uniform vec3 uRayColor;
    uniform vec3 uFogTint;
    uniform float uFogAmount;
    uniform float uTime;
    varying vec2 vUv;

    void main() {
      vec4 base = texture2D(tDiffuse, vUv);

      // 8-tap radial volumetric god rays toward the sun screen position
      vec2 delta = (uSunScreenPos - vUv) * (1.0 / 8.0) * 0.72;
      vec2 sampleUv = vUv;
      float decay = 1.0;
      float rayAccum = 0.0;
      for (int i = 0; i < 8; i++) {
        sampleUv += delta;
        vec3 s = texture2D(tDiffuse, clamp(sampleUv, 0.001, 0.999)).rgb;
        float lum = dot(s, vec3(0.299, 0.587, 0.114));
        rayAccum += smoothstep(0.68, 1.35, lum) * decay;
        decay *= 0.86;
      }

      float distSun = length(vUv - uSunScreenPos);
      float sunMask = smoothstep(1.15, 0.05, distSun) * uSunScreenVis * uRayStrength;
      vec3 rays = uRayColor * (rayAccum * 0.16) * sunMask;

      // Subtle atmospheric height fog lift near lower/mid frame + gentle filmic vignette
      float edgeDist = length((vUv - 0.5) * vec2(1.0, 0.85));
      float vignette = 1.0 - smoothstep(0.42, 0.92, edgeDist) * 0.22;
      float heightFog = smoothstep(0.65, 0.0, vUv.y) * uFogAmount * 0.25;

      vec3 col = mix(base.rgb, uFogTint, heightFog) + rays;
      col *= vignette;
      gl_FragColor = vec4(col, base.a);
    }
  `,
};

/**
 * Helper: Generates a soft radial emissive bloom halo sprite texture (ZERO square particles!)
 */
let _glowSpriteTex: THREE.DataTexture | null = null;
export function createEmissiveGlowSpriteData(): THREE.DataTexture {
  if (_glowSpriteTex) return _glowSpriteTex;
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  const c = (size - 1) * 0.5;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const r = Math.hypot(x - c, y - c) / c;
      const a = Math.max(0, Math.pow(Math.max(0, 1 - r), 2.8));
      const p = (y * size + x) * 4;
      data[p] = 255;
      data[p + 1] = 255;
      data[p + 2] = 255;
      data[p + 3] = Math.round(a * 255);
    }
  }
  _glowSpriteTex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  _glowSpriteTex.needsUpdate = true;
  return _glowSpriteTex;
}
