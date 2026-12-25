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
  // AAA rendering uniforms (POM, Leaf Translucency, Dynamic Reflection, Ripple Simulation, Heat Haze)
  uPomQuality: { value: number };
  uLeafTranslucencyScale: { value: number };
  uDynamicReflStrength: { value: number };
  uRippleTex: { value: THREE.Texture | null };
  uHasRippleTex: { value: number };
  uRippleCenter: { value: THREE.Vector2 };
  uRippleHalfSize: { value: number };
  uWorldRipples: { value: THREE.Vector4[] };
  uHeatIntensity: { value: number };
}

export const MAX_WORLD_RIPPLES = 12;

export type ShaderQualityTier = 'low' | 'medium' | 'high' | 'ultra';
let currentShaderQualityTier: ShaderQualityTier = 'medium';

/** Sets global GLSL shader injection tier so Minimum/Low presets skip expensive POM/SSS/archNoise/Clearcoat shaders cleanly! */
export function setShaderQualityTier(tier: ShaderQualityTier): void {
  currentShaderQualityTier = tier;
}

export function getShaderQualityTier(): ShaderQualityTier {
  return currentShaderQualityTier;
}

export function createSharedUniforms(): SharedShaderUniforms {
  const ripples: THREE.Vector4[] = Array.from({ length: MAX_WORLD_RIPPLES }, () => new THREE.Vector4(0, 0, 0, 0));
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
    uPomQuality: { value: 0.0 },
    uLeafTranslucencyScale: { value: 0.0 },
    uDynamicReflStrength: { value: 0.0 },
    uRippleTex: { value: null },
    uHasRippleTex: { value: 0 },
    uRippleCenter: { value: new THREE.Vector2(420, 0) },
    uRippleHalfSize: { value: 260 },
    uWorldRipples: { value: ripples },
    uHeatIntensity: { value: 0.55 },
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
      uCloudQuality: { value: 2.0 },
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
      uniform float uCloudQuality;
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

        // Procedural Volumetric Cumulus Cloud Deck (projected onto curved sky plane, quality-scaled!)
        if (elev > 0.015 && uCloudCover > 0.02 && uCloudQuality > 0.5) {
          vec2 cloudUV = dir.xz / (elev + 0.16) * 0.85 + vec2(uTime * uCloudSpeed, uTime * uCloudSpeed * 0.45);
          float n1 = fbmClouds(cloudUV * 2.1);
          float density = n1;
          float lit = 0.78;
          if (uCloudQuality > 2.5) {
            float n2 = fbmClouds(cloudUV * 4.8 + vec2(3.4, -2.1));
            density = n1 * 0.72 + n2 * 0.28;
            vec2 sunStep = normalize(sunDir.xz + vec2(0.001)) * 0.18;
            float neighbor = fbmClouds((cloudUV + sunStep) * 2.1);
            lit = clamp((n1 - neighbor) * 2.4 + 0.58, 0.15, 1.0);
          }
          float cloudMask = smoothstep(0.66 - uCloudCover * 0.28, 0.92 - uCloudCover * 0.16, density);
          cloudMask *= smoothstep(0.015, 0.16, elev) * (1.0 - smoothstep(0.78, 1.0, elev) * 0.35);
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
 * 2. PHYSICALLY-BASED LEAF TRANSLUCENCY + SUBSURFACE SCATTERING + CHLOROPHYLL TRANSMISSION
 *    For Blender-sculpted tree foliage, palm fronds, photoscanned ferns, coastal succulents & grass blades.
 */
export function enhanceSSSFresnelMaterial<T extends THREE.MeshStandardMaterial>(
  mat: T,
  shared: SharedShaderUniforms,
  opts?: {
    sssColor?: THREE.Color;
    translucencyColor?: THREE.Color;
    sssStrength?: number;
    translucencyStrength?: number;
    rimStrength?: number;
    windSway?: number;
    windFreq?: number;
  }
): T {
  if (currentShaderQualityTier === 'low') return mat;
  const sssColor = opts?.sssColor ?? new THREE.Color(0x6bbf59);
  const translucencyColor = opts?.translucencyColor ?? new THREE.Color(0xd8e85b);
  const sssStrength = opts?.sssStrength ?? 0.52;
  const translucencyStrength = opts?.translucencyStrength ?? 0.72;
  const rimStrength = opts?.rimStrength ?? 0.42;
  const windSway = opts?.windSway ?? 0.0;
  const windFreq = opts?.windFreq ?? 1.6;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = shared.uTime;
    shader.uniforms.uSunDir = shared.uSunDir;
    shader.uniforms.uSunColor = shared.uSunColor;
    shader.uniforms.uNightFactor = shared.uNightFactor;
    shader.uniforms.uWindStrength = shared.uWindStrength;
    shader.uniforms.uSSSColor = { value: sssColor };
    shader.uniforms.uTransColor = { value: translucencyColor };
    shader.uniforms.uSSSStrength = { value: sssStrength };
    shader.uniforms.uTransStrength = { value: translucencyStrength };
    shader.uniforms.uRimStrength = { value: rimStrength };
    shader.uniforms.uLeafTranslucencyScale = shared.uLeafTranslucencyScale;
    shader.uniforms.uWindSway = { value: windSway };
    shader.uniforms.uWindFreq = { value: windFreq };

    shader.vertexShader = /* glsl */ `
      uniform float uTime;
      uniform float uWindStrength;
      uniform float uWindSway;
      uniform float uWindFreq;
      varying vec3 vWorldNormalSSS;
      varying vec3 vWorldPosSSS;
      varying float vLocalHeightSSS;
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
        vLocalHeightSSS = position.y;
        if (uWindSway > 0.001) {
          float hMask = clamp(position.y * 0.45 + 0.35, 0.15, 1.25);
          float wave = sin(uTime * uWindFreq + swayPos.x * 0.25 + swayPos.z * 0.21 + position.y * 0.6)
                     + 0.45 * sin(uTime * uWindFreq * 1.9 + swayPos.z * 0.45)
                     + 0.18 * sin(uTime * uWindFreq * 3.7 + position.x * 4.2);
          transformed.x += wave * uWindSway * uWindStrength * hMask;
          transformed.z += wave * uWindSway * 0.55 * uWindStrength * hMask;
          transformed.y += abs(wave) * uWindSway * 0.14 * uWindStrength;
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
      uniform vec3 uTransColor;
      uniform float uSSSStrength;
      uniform float uTransStrength;
      uniform float uRimStrength;
      uniform float uLeafTranslucencyScale;
      varying vec3 vWorldNormalSSS;
      varying vec3 vWorldPosSSS;
      varying float vLocalHeightSSS;
    ` + shader.fragmentShader;

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <dithering_fragment>',
      /* glsl */ `
        #include <dithering_fragment>
        vec3 N = normalize(vWorldNormalSSS);
        vec3 V = normalize(cameraPosition - vWorldPosSSS);
        vec3 L = normalize(uSunDir);
        // Two-sided leaf normal for thin botanical sheets & alpha fronds
        vec3 Nleaf = gl_FrontFacing ? N : -N;
        float NdotL = dot(Nleaf, L);
        float absWrap = clamp(NdotL * 0.55 + 0.45, 0.0, 1.0);
        // Forward backlit leaf translucency (sun shining THROUGH leaves/fronds!)
        float backScatter = pow(clamp(dot(-V, L), 0.0, 1.0), 3.8);
        float forwardWrap = pow(clamp(-NdotL * 0.5 + 0.5, 0.0, 1.0), 2.2);
        // Thin upper canopy transmits more warm golden-green light than thick shaded interior
        float thinness = clamp(0.45 + diffuseColor.g * 0.95 + smoothstep(-1.0, 4.5, vLocalHeightSSS) * 0.35, 0.35, 1.35);
        float dayVis = 1.0 - uNightFactor * 0.78;

        float sssTerm = (backScatter * 0.85 + pow(absWrap, 2.0) * 0.55) * uSSSStrength * dayVis * uLeafTranslucencyScale;
        float transTerm = (backScatter * 1.15 + forwardWrap * 0.55) * uTransStrength * thinness * dayVis * uLeafTranslucencyScale;

        // Schlick Fresnel Rim Light along leaf silhouette edges
        float fresnel = pow(1.0 - abs(dot(Nleaf, V)), 3.0);
        vec3 sssLight = uSSSColor * uSunColor * sssTerm;
        vec3 transLight = uTransColor * uSunColor * transTerm * (0.55 + diffuseColor.rgb * 0.85);
        vec3 rimLight = mix(uSunColor, vec3(0.45, 0.72, 1.0), uNightFactor) * fresnel * uRimStrength * 0.58;
        gl_FragColor.rgb += diffuseColor.rgb * (sssLight + transLight * 0.78) + rimLight * (0.32 + diffuseColor.rgb * 0.68);
      `
    );
  };
  mat.customProgramCacheKey = () => `leaf_translucency_${sssStrength}_${translucencyStrength}_${rimStrength}_${windSway}`;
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
  if (currentShaderQualityTier === 'low') return mat;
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
 * 4. AUTOMOTIVE CLEARCOAT METALLIC FLAKE + PEARL FLIP + ORANGE-PEEL + DYNAMIC REFLECTION SHADER
 *    True multi-layer automotive paint (Forza/GT style):
 *    - Micro-metallic aluminum flake sparkle reacting to sun & view angle
 *    - Pearlescent view-angle color flip between facing & grazing angles
 *    - Dual-lobe clearcoat Fresnel reflection + subtle orange-peel clearcoat micro-normal
 *    - Rain wetness bead roughness modulation + dynamic environment reflection boost
 */
export function enhanceVehicleFresnelMaterial<T extends THREE.MeshStandardMaterial>(
  mat: T,
  shared: SharedShaderUniforms,
  rimIntensity = 0.45,
  flakeStrength = 0.85
): T {
  if (currentShaderQualityTier === 'low') return mat;
  const phys = mat as unknown as THREE.MeshPhysicalMaterial;
  if (phys.isMeshPhysicalMaterial) {
    phys.clearcoat = 1.0;
    phys.clearcoatRoughness = 0.065;
  }

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWetness = shared.uWetness;
    shader.uniforms.uNightFactor = shared.uNightFactor;
    shader.uniforms.uSunDir = shared.uSunDir;
    shader.uniforms.uSunColor = shared.uSunColor;
    shader.uniforms.uDynamicReflStrength = shared.uDynamicReflStrength;
    shader.uniforms.uRimIntensity = { value: rimIntensity };
    shader.uniforms.uFlakeStrength = { value: flakeStrength };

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
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform float uDynamicReflStrength;
      uniform float uRimIntensity;
      uniform float uFlakeStrength;
      varying vec3 vWorldNormalCar;
      varying vec3 vWorldPosCar;

      float flakeHash3(vec3 p) {
        p = fract(p * vec3(443.897, 441.423, 437.195));
        p += dot(p, p.yxz + 19.19);
        return fract((p.x + p.y) * p.z);
      }
      vec3 flakeHash33(vec3 p) {
        p = fract(p * vec3(443.897, 441.423, 437.195));
        p += dot(p, p.yxz + 19.19);
        return fract((p.xxy + p.yxx) * p.zyx);
      }
    ` + shader.fragmentShader;

    // Subtle clearcoat orange-peel + metallic flake micro-normal in normal_fragment_maps
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_maps>',
      /* glsl */ `
        #include <normal_fragment_maps>
        // Ultra-fine automotive clearcoat orange-peel ripple
        vec3 cellCoord = floor(vWorldPosCar * 165.0);
        vec3 flakeRand = flakeHash33(cellCoord) - 0.5;
        float orangePeel = sin(vWorldPosCar.x * 72.0) * cos(vWorldPosCar.y * 68.0 + vWorldPosCar.z * 74.0);
        normal = normalize(normal + vec3(flakeRand.xy * 0.075 * uFlakeStrength, orangePeel * 0.014));
      `
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <roughnessmap_fragment>',
      /* glsl */ `
        #include <roughnessmap_fragment>
        // Rain creates tight water-bead specular sharpness; base paint stays glossy clearcoat
        vec3 flakeRandRough = flakeHash33(floor(vWorldPosCar * 165.0)) - 0.5;
        roughnessFactor = clamp(roughnessFactor * (1.0 - uWetness * 0.18) + flakeRandRough.z * 0.045 * uFlakeStrength, 0.05, 0.92);
      `
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <metalnessmap_fragment>',
      /* glsl */ `
        #include <metalnessmap_fragment>
        // Micro-metallic aluminum flakes modulate metallic response at high spatial frequency
        float flakeSpark = smoothstep(0.62, 0.96, flakeHash3(floor(vWorldPosCar * 165.0)));
        metalnessFactor = clamp(metalnessFactor + flakeSpark * 0.26 * uFlakeStrength, 0.12, 0.94);
      `
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <dithering_fragment>',
      /* glsl */ `
        #include <dithering_fragment>
        vec3 N = normalize(vWorldNormalCar);
        vec3 V = normalize(cameraPosition - vWorldPosCar);
        vec3 L = normalize(uSunDir);
        vec3 H = normalize(L + V);
        float NdotV = max(dot(N, V), 0.0);
        float NdotH = max(dot(N, H), 0.0);

        // 1. Micro-metallic flake directional sparkle glints
        vec3 microCell = floor(vWorldPosCar * 165.0);
        vec3 flakeN = normalize(N + (flakeHash33(microCell) - 0.5) * 0.95);
        float flakeSpec = pow(max(dot(flakeN, H), 0.0), 42.0);
        float flakeGlint = pow(flakeSpec, 2.2) * (0.45 + 0.55 * flakeHash3(microCell + 7.3)) * uFlakeStrength;
        float lightVis = 0.35 + (1.0 - uNightFactor * 0.62) * 0.85;
        vec3 flakeTint = mix(vec3(1.0, 0.98, 0.95) * uSunColor, vec3(0.85, 0.94, 1.0), uNightFactor);
        gl_FragColor.rgb += flakeTint * flakeGlint * 0.95 * lightVis;

        // 2. Pearlescent automotive color flip (rich deeper chroma + subtle sky-flip at grazing angles)
        float fresnel = pow(1.0 - NdotV, 3.4);
        vec3 baseRgb = max(diffuseColor.rgb, vec3(0.04));
        vec3 pearlShift = mix(baseRgb * 1.25 + vec3(0.06, 0.10, 0.16), vec3(0.75, 0.90, 1.0) * uSunColor, 0.45);
        vec3 clearcoatRim = mix(pearlShift, vec3(0.45, 0.78, 1.0), uNightFactor * 0.82);

        // 3. Crisp clearcoat specular highlight & grazing clearcoat Fresnel sheen
        float clearcoatSpec = pow(NdotH, 160.0) * 1.45 * lightVis;
        gl_FragColor.rgb += uSunColor * clearcoatSpec * (1.0 - uNightFactor * 0.72);
        gl_FragColor.rgb += clearcoatRim * fresnel * uRimIntensity * (0.32 + uDynamicReflStrength * 0.35);
      `
    );
  };
  mat.customProgramCacheKey = () => `veh_clearcoat_flake_${rimIntensity}_${flakeStrength}`;
  mat.needsUpdate = true;
  return mat;
}

/**
 * 4b. TRUE GLSL PARALLAX OCCLUSION MAPPING (POM) + SELF-SHADOWING + WET-ASPHALT RIPPLE SIMULATION
 *     Uses cotangent frame (dFdx/dFdy — works on ANY merged/instanced geometry!) to raymarch photoscanned
 *     displacement maps on asphalt, sidewalks, brick masonry, precast concrete & cobblestones, PLUS
 *     renders live expanding raindrop & tire-splash ripples & dynamic sky reflections on wet roads!
 */
export function enhanceParallaxOcclusionMaterial<T extends THREE.MeshStandardMaterial>(
  mat: T,
  shared: SharedShaderUniforms,
  opts?: {
    pomScale?: number;
    pomBias?: number;
    enableWetRipples?: boolean;
    aoStrength?: number;
    rimStrength?: number;
  }
): T {
  if (currentShaderQualityTier === 'low') return mat;
  const pomScale = opts?.pomScale ?? 0.042;
  const pomBias = opts?.pomBias ?? 0.022;
  const enableWetRipples = opts?.enableWetRipples ?? false;
  const aoStrength = opts?.aoStrength ?? 0.24;
  const rimStrength = opts?.rimStrength ?? 0.16;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSunDir = shared.uSunDir;
    shader.uniforms.uSunColor = shared.uSunColor;
    shader.uniforms.uSkyTopColor = shared.uSkyTopColor;
    shader.uniforms.uSkyHorizonColor = shared.uSkyHorizonColor;
    shader.uniforms.uNightFactor = shared.uNightFactor;
    shader.uniforms.uWetness = shared.uWetness;
    shader.uniforms.uPomQuality = shared.uPomQuality;
    shader.uniforms.uDynamicReflStrength = shared.uDynamicReflStrength;
    shader.uniforms.uPomScale = { value: pomScale };
    shader.uniforms.uPomBias = { value: pomBias };
    shader.uniforms.uArchAO = { value: aoStrength };
    shader.uniforms.uArchRim = { value: rimStrength };
    shader.uniforms.uWorldRipples = shared.uWorldRipples;

    shader.vertexShader = /* glsl */ `
      varying vec3 vPomWorldPos;
      varying vec3 vPomWorldNorm;
      varying vec3 vPomViewNormal;
    ` + shader.vertexShader;

    shader.vertexShader = shader.vertexShader.replace(
      '#include <worldpos_vertex>',
      /* glsl */ `
        #include <worldpos_vertex>
        vec4 wpP = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          wpP = instanceMatrix * wpP;
        #endif
        wpP = modelMatrix * wpP;
        vPomWorldPos = wpP.xyz;
        vec3 nP = objectNormal;
        #ifdef USE_INSTANCING
          nP = mat3(instanceMatrix) * nP;
        #endif
        vPomWorldNorm = normalize(mat3(modelMatrix) * nP);
        vPomViewNormal = normalize(normalMatrix * nP);
      `
    );

    shader.fragmentShader = /* glsl */ `
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uSkyTopColor;
      uniform vec3 uSkyHorizonColor;
      uniform float uNightFactor;
      uniform float uWetness;
      uniform float uPomQuality;
      uniform float uDynamicReflStrength;
      uniform float uPomScale;
      uniform float uPomBias;
      uniform float uArchAO;
      uniform float uArchRim;
      uniform vec4 uWorldRipples[${MAX_WORLD_RIPPLES}];
      varying vec3 vPomWorldPos;
      varying vec3 vPomWorldNorm;
      varying vec3 vPomViewNormal;
    ` + shader.fragmentShader;

    // The POM helper functions sample `map`/`bumpMap`, which three only declares in
    // map_pars_fragment/bumpmap_pars_fragment. Prepending them at the top of the shader
    // referenced those uniforms BEFORE declaration -> shader compile failure -> every
    // POM material (terrain, roads, sidewalks, curbs, ALL buildings) failed to compile
    // and silently vanished from the world! GLSL requires declaration before use, so the
    // functions must be injected just before `void main()`, i.e. AFTER the pars chunks.
    shader.fragmentShader = shader.fragmentShader.replace(
      'void main()',
      /* glsl */ `
      float pomHeightSample(vec2 uv) {
        #ifdef USE_BUMPMAP
          return texture2D(bumpMap, uv).x;
        #elif defined(USE_MAP)
          return dot(texture2D(map, uv).rgb, vec3(0.299, 0.587, 0.114));
        #else
          return 0.5;
        #endif
      }

      vec2 parallaxOcclusionOffset(vec2 uv, vec3 viewDirTS, float scale, float bias, float quality) {
        if (quality < 0.5) return uv;
        float numLayers = quality > 2.5 ? 14.0 : (quality > 1.5 ? 9.0 : 5.0);
        float layerDepth = 1.0 / numLayers;
        float curLayerDepth = 0.0;
        vec2 pDelta = (viewDirTS.xy / max(abs(viewDirTS.z), 0.14)) * scale / numLayers;
        vec2 curUv = uv;
        float curH = 1.0 - pomHeightSample(curUv);
        float prevH = curH;
        vec2 prevUv = curUv;
        for (int i = 0; i < 14; i++) {
          if (float(i) >= numLayers || curLayerDepth >= curH) break;
          prevUv = curUv;
          prevH = curH;
          curUv -= pDelta;
          curH = 1.0 - pomHeightSample(curUv);
          curLayerDepth += layerDepth;
        }
        float afterH = curH - curLayerDepth;
        float beforeH = prevH - (curLayerDepth - layerDepth);
        float weight = afterH / max(abs(afterH - beforeH), 0.0005);
        vec2 hitUv = mix(curUv, prevUv, clamp(weight, 0.0, 1.0));
        return clamp(hitUv + vec2(bias * 0.001), vec2(-4.0), vec2(5.0));
      }

      void main()`
    );

    // Apply POM UV shift to diffuse, normal, roughness, and AO maps (WebGL2 GLSL ES 3.00 safe — never assigns to read-only `in` varyings!)
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      /* glsl */ `
        vec2 pomUv = vec2(0.0);
        #ifdef USE_MAP
          vec3 dpx = dFdx(-vViewPosition);
          vec3 dpy = dFdy(-vViewPosition);
          vec2 dux = dFdx(vMapUv);
          vec2 duy = dFdy(vMapUv);
          vec3 nBasePom = normalize(vPomViewNormal);
          vec3 dp2perp = cross(dpy, nBasePom);
          vec3 dp1perp = cross(nBasePom, dpx);
          vec3 Tcot = dp2perp * dux.x + dp1perp * duy.x;
          vec3 Bcot = dp2perp * dux.y + dp1perp * duy.y;
          float invmax = inversesqrt(max(max(dot(Tcot, Tcot), dot(Bcot, Bcot)), 1e-6));
          mat3 cotFrame = mat3(Tcot * invmax, Bcot * invmax, nBasePom);
          vec3 viewDirTS = normalize(cotFrame * normalize(vViewPosition));
          pomUv = parallaxOcclusionOffset(vMapUv, viewDirTS, uPomScale, uPomBias, uPomQuality);
          vec4 sampledDiffuseColor = texture2D(map, pomUv);
          #ifdef DECODE_VIDEO_TEXTURE
            sampledDiffuseColor = sRGBTransferEOTF(sampledDiffuseColor);
          #endif
          diffuseColor *= sampledDiffuseColor;
        #endif
      `
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      /* glsl */ `
        #include <color_fragment>
        // Crevice depth darkening & micro-AO boosted by photoscanned height depth
        float hVal = pomHeightSample(pomUv);
        float creviceAO = mix(1.0 - uArchAO, 1.0, smoothstep(0.08, 0.72, hVal));
        float baseHeightAO = mix(0.88, 1.0, smoothstep(2.2, 14.0, vPomWorldPos.y));
        diffuseColor.rgb *= creviceAO * baseHeightAO * (1.0 - uWetness * 0.22);
      `
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <roughnessmap_fragment>',
      /* glsl */ `
        float roughnessFactor = roughness;
        #ifdef USE_ROUGHNESSMAP
          vec4 texelRoughness = texture2D(roughnessMap, pomUv);
          roughnessFactor *= texelRoughness.g;
        #endif
        // Wet puddles pool in low POM crevices -> mirror-like gloss in depressions, damp sheen on ridges!
        float puddleMask = smoothstep(0.55, 0.12, hVal) * uWetness;
        roughnessFactor = mix(roughnessFactor, 0.07, clamp(uWetness * 0.45 + puddleMask * 0.55, 0.0, 0.94));
        // Dry asphalt/concrete must never become mirror-glossy (strong sky reflections made
        // dry roads look like blue water!) - enforce a matte floor while the surface is dry.
        roughnessFactor = max(roughnessFactor, mix(0.55, 0.07, clamp(uWetness, 0.0, 1.0)));
      `
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_maps>',
      /* glsl */ `
        #ifdef USE_NORMALMAP_OBJECTSPACE
          normal = texture2D(normalMap, vNormalMapUv).xyz * 2.0 - 1.0;
          #ifdef FLIP_SIDED
            normal = -normal;
          #endif
          #ifdef DOUBLE_SIDED
            normal = normal * faceDirection;
          #endif
          normal = normalize(normalMatrix * normal);
        #elif defined( USE_NORMALMAP_TANGENTSPACE )
          vec3 mapN = texture2D(normalMap, pomUv).xyz * 2.0 - 1.0;
          #if defined( USE_PACKED_NORMALMAP )
            mapN = vec3(mapN.xy, sqrt(saturate(1.0 - dot(mapN.xy, mapN.xy))));
          #endif
          mapN.xy *= normalScale;
          normal = normalize(tbn * mapN);
        #elif defined( USE_BUMPMAP )
          vec2 pomDx = dFdx(pomUv);
          vec2 pomDy = dFdy(pomUv);
          float h0 = bumpScale * pomHeightSample(pomUv);
          float hdx = bumpScale * pomHeightSample(pomUv + pomDx) - h0;
          float hdy = bumpScale * pomHeightSample(pomUv + pomDy) - h0;
          normal = perturbNormalArb(-vViewPosition, normal, vec2(hdx, hdy), faceDirection);
        #endif
      `
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <aomap_fragment>',
      /* glsl */ `
        #ifdef USE_AOMAP
          float ambientOcclusion = (texture2D(aoMap, pomUv).r - 1.0) * aoMapIntensity + 1.0;
          #if defined( STANDARD )
            reflectedLight.indirectDiffuse *= computeMultiBounceOcclusion(ambientOcclusion, material.diffuseContribution);
          #else
            reflectedLight.indirectDiffuse *= ambientOcclusion;
          #endif
          #if defined( USE_CLEARCOAT )
            clearcoatSpecularIndirect *= computeSpecularOcclusion(saturate(dot(geometryClearcoatNormal, geometryViewDir)), ambientOcclusion, material.clearcoatRoughness);
          #endif
          #if defined( USE_SHEEN )
            sheenSpecularIndirect *= ambientOcclusion;
          #endif
          #if defined( STANDARD )
            float dotNV = saturate(dot(geometryNormal, geometryViewDir));
            float specularOcclusion = computeSpecularOcclusion(dotNV, ambientOcclusion, material.roughness);
            reflectedLight.indirectSpecular *= computeMultiBounceOcclusion(specularOcclusion, material.specularColorBlended);
          #endif
        #endif
      `
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <dithering_fragment>',
      /* glsl */ `
        #include <dithering_fragment>
        vec3 Nw = normalize(vPomWorldNorm);
        vec3 Vw = normalize(cameraPosition - vPomWorldPos);
        float NdotVw = max(dot(Nw, Vw), 0.0);
        float fresnelW = pow(1.0 - NdotVw, 3.8);

        // Wet-surface dynamic sky + city Fresnel reflection & real-time raindrop/splash ripple rings!
        if (uWetness > 0.08) {
          float wetFlat = uWetness * smoothstep(0.45, 0.92, Nw.y);
          vec3 reflDir = reflect(-Vw, Nw);
          vec3 skyRefl = mix(uSkyHorizonColor, uSkyTopColor, clamp(reflDir.y * 1.6 + 0.25, 0.0, 1.0));
          vec3 wetTint = mix(skyRefl, vec3(0.45, 0.72, 1.0), uNightFactor);
          float rippleSpec = 0.0;
          ${enableWetRipples ? `
          for (int ri = 0; ri < ${MAX_WORLD_RIPPLES}; ri++) {
            vec4 rp = uWorldRipples[ri];
            if (rp.w <= 0.005) continue;
            vec2 diffR = vPomWorldPos.xz - rp.xy;
            float distR = length(diffR);
            float band = exp(-abs(distR - rp.z) * 3.8) * rp.w;
            float ringWave = sin((distR - rp.z) * 22.0);
            rippleSpec += band * (0.55 + 0.45 * ringWave);
          }
          ` : ''}
          // Blend the sky reflection INTO the surface (Fresnel-weighted mix) instead of adding it,
          // so wet roads/sidewalks never wash out to flat sky-blue, and cap ripple highlights.
          float reflMix = clamp(wetFlat * (0.08 + fresnelW * 0.32) * (0.6 + uDynamicReflStrength * 0.4), 0.0, 0.45);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, wetTint, reflMix);
          gl_FragColor.rgb += vec3(0.75, 0.90, 1.0) * clamp(rippleSpec, 0.0, 0.5) * wetFlat * (0.2 + fresnelW * 0.3);
        } else {
          float rim = pow(1.0 - NdotVw, 3.6);
          vec3 rimTint = mix(uSunColor, vec3(0.35, 0.65, 1.0), uNightFactor);
          gl_FragColor.rgb += rimTint * rim * uArchRim * 0.55;
        }
      `
    );
  };
  mat.customProgramCacheKey = () => `pom_aaa_${pomScale}_${enableWetRipples ? 1 : 0}`;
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
  if (currentShaderQualityTier === 'low') return mat;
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
 * 6. REAL PLANAR REFLECTION + GPU RIPPLE SIMULATION + WATER CAUSTICS + FRESNEL + SHORELINE FOAM OCEAN SHADER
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
    uRippleTex: { value: null as THREE.Texture | null },
    uHasRippleTex: { value: 0.0 },
    uRippleCenter: { value: new THREE.Vector2(0, 0) },
    uRippleHalfSize: { value: 120.0 },
    uReflectionValid: { value: 0.0 },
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
    uniform sampler2D uRippleTex;
    uniform float uHasRippleTex;
    uniform vec2 uRippleCenter;
    uniform float uRippleHalfSize;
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
    uniform float uReflectionValid;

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

      // Live GPU PDE Ripple Simulation (height in R, dH/dx in G, dH/dz in B, foam/crest in A)
      vec2 ripUv = (wp - uRippleCenter) / max(uRippleHalfSize * 2.0, 1.0) + 0.5;
      vec4 ripSample = vec4(0.0);
      float ripMask = 0.0;
      if (uHasRippleTex > 0.5 && all(greaterThan(ripUv, vec2(0.01))) && all(lessThan(ripUv, vec2(0.99)))) {
        ripMask = smoothstep(0.49, 0.36, max(abs(ripUv.x - 0.5), abs(ripUv.y - 0.5)));
        ripSample = texture2D(uRippleTex, ripUv) * ripMask;
      }

      vec2 waveSlope = vec2(w1x + w2x + w3x, w1z + w2z + w3z) + ripSample.gb * 2.8;
      vec3 N = normalize(vec3(waveSlope.x * uWaveStrength * 6.5, 1.0, waveSlope.y * uWaveStrength * 6.5));
      vec3 V = normalize(cameraPosition - vWorldPos);

      // Coastal depth gradient: turquoise shallows near shore -> deep Pacific sapphire
      float shoreProx = smoothstep(180.0, 0.0, abs(vWorldPos.x - uCoastShallowX));
      float bayFactor = smoothstep(0.0, 1.0, shoreProx);
      vec3 deepCol = mix(vec3(0.025, 0.14, 0.27), vec3(0.015, 0.045, 0.10), uNightFactor);
      vec3 shallowCol = mix(vec3(0.07, 0.36, 0.44), vec3(0.03, 0.12, 0.22), uNightFactor);
      vec3 waterBase = mix(deepCol, shallowCol, bayFactor * 0.78) + color * 0.16;
      waterBase += vec3(0.16, 0.28, 0.34) * ripSample.r * 1.4;

      // Animated Voronoi Water Caustics in sunlit shallows
      float c1 = voronoiCaustics(wp * 0.22 + waveSlope * 0.4, t * 1.15);
      float c2 = voronoiCaustics(wp * 0.34 - waveSlope * 0.3 + vec2(4.2, 1.7), t * 1.45);
      float caustics = (c1 * 0.6 + c2 * 0.4) * uCausticsStrength * (0.35 + bayFactor * 0.65) * (1.0 - uNightFactor * 0.8);
      waterBase += vec3(0.28, 0.62, 0.68) * caustics * 0.42;

      // Real Planar Reflection distorted by animated ripples + live GPU ripple PDE!
      vec2 reflUV = vUvReflect.xy / max(vUvReflect.w, 0.0001);
      reflUV += waveSlope * 0.028 + ripSample.gb * 0.045;
      reflUV = clamp(reflUV, vec2(0.002), vec2(0.998));
      vec3 planarRefl = texture2D(tDiffuse, reflUV).rgb;
      // When no live planar reflection is available (camera inland / not yet rendered),
      // fall back to the analytic sky reflection instead of sampling an empty black target!
      vec3 skyFallbackEarly = mix(uSkyHorizonColor, uSkyTopColor, clamp(dot(N, V), 0.0, 1.0));
      planarRefl = mix(skyFallbackEarly, planarRefl, uReflectionValid);

      // Schlick Fresnel blending water base with real planar reflection
      float NdotV = max(dot(N, V), 0.0);
      float fresnel = clamp(0.04 + 0.96 * pow(1.0 - NdotV, 4.2), 0.06, 0.96) * uFresnelStrength;
      fresnel = clamp(fresnel + 0.22, 0.18, 0.92);

      vec3 skyFallback = mix(uSkyHorizonColor, uSkyTopColor, clamp(NdotV, 0.0, 1.0));
      vec3 reflCol = mix(planarRefl, skyFallback, 0.18);
      vec3 finalCol = mix(waterBase, reflCol, fresnel);

      // GGX-inspired crisp sun specular glitter + ripple crest glints
      vec3 L = normalize(uSunDir);
      vec3 H = normalize(L + V);
      float NdotH = max(dot(N, H), 0.0);
      float spec = pow(NdotH, 180.0) * 1.9 + pow(NdotH, 28.0) * 0.25;
      finalCol += uSunColor * spec * (1.0 - uNightFactor * 0.75);

      // Animated white shoreline surf foam + dynamic ripple splash crest foam
      float foamWave = sin(vWorldPos.z * 0.35 - t * 2.2 + sin(vWorldPos.x * 0.15)) * 0.5 + 0.5;
      float foamNoise = sin(wp.x * 0.9 + t) * cos(wp.y * 0.85 - t * 1.3) * 0.5 + 0.5;
      float surfZone = smoothstep(28.0, 4.0, abs(vWorldPos.x - (uCoastShallowX + 12.0)));
      float foam = surfZone * smoothstep(0.56, 0.88, foamWave * 0.65 + foamNoise * 0.35) * (1.0 - uNightFactor * 0.6);
      float splashFoam = clamp(ripSample.a * 0.95, 0.0, 1.0) * (1.0 - uNightFactor * 0.5);
      finalCol = mix(finalCol, vec3(0.92, 0.96, 1.0), clamp(foam * 0.78 + splashFoam * 0.75, 0.0, 0.92));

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
 * 7. ANALYTIC FRESNEL + GPU RIPPLE SIMULATION + WATER CAUSTICS + SUN GLITTER MATERIAL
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
      uRippleTex: shared.uRippleTex,
      uHasRippleTex: shared.uHasRippleTex,
      uRippleCenter: shared.uRippleCenter,
      uRippleHalfSize: shared.uRippleHalfSize,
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
      uniform sampler2D uRippleTex;
      uniform float uHasRippleTex;
      uniform vec2 uRippleCenter;
      uniform float uRippleHalfSize;
      uniform float uCoastShallowX;
      varying vec3 vWorldPos;

      void main() {
        vec2 wp = vWorldPos.xz;
        float t = uTime;
        float w1 = cos(wp.x * 0.22 + wp.y * 0.14 - t * 1.6);
        float w2 = sin(wp.y * 0.27 - wp.x * 0.12 + t * 1.4);
        float w3 = cos(wp.x * 0.68 - wp.y * 0.56 + t * 2.3);

        vec2 ripSlope = vec2(0.0);
        float ripCrest = 0.0;
        vec2 ripUv = (wp - uRippleCenter) / max(uRippleHalfSize * 2.0, 1.0) + 0.5;
        if (uHasRippleTex > 0.5 && all(greaterThan(ripUv, vec2(0.02))) && all(lessThan(ripUv, vec2(0.98)))) {
          float rm = smoothstep(0.48, 0.34, max(abs(ripUv.x - 0.5), abs(ripUv.y - 0.5)));
          vec4 rs = texture2D(uRippleTex, ripUv) * rm;
          ripSlope = rs.gb * 2.4;
          ripCrest = rs.a;
        }

        vec3 N = normalize(vec3((w1 + w3 * 0.5) * 0.18 + ripSlope.x, 1.0, (w2 - w3 * 0.5) * 0.18 + ripSlope.y));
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
        col = mix(col, vec3(0.92, 0.97, 1.0), clamp(ripCrest * 0.75, 0.0, 0.85));
        gl_FragColor = vec4(col, 0.95);
      }
    `,
  });
}

/**
 * 8a. OCCLUSION-MASKED VOLUMETRIC GOD RAYS (CREPUSCULAR SUN SHAFTS)
 *     Extracts only true bright sky/sun radiance while rejecting dark occluded buildings/trees/hills,
 *     so sunbeams genuinely stream around skyscrapers, palm crowns, bridges, and mountain ridges!
 */
export const GodRaysOcclusionShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uSunScreenPos: { value: new THREE.Vector2(0.5, 0.72) },
    uThreshold: { value: 0.84 },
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
    uniform float uThreshold;
    varying vec2 vUv;
    void main() {
      vec3 col = texture2D(tDiffuse, vUv).rgb;
      float lum = dot(col, vec3(0.299, 0.587, 0.114));
      // Bright sky & solar disc pass through; dark buildings/terrain/trees occlude to black!
      float skyMask = smoothstep(uThreshold, uThreshold + 0.35, lum);
      float sunProx = smoothstep(1.25, 0.08, length(vUv - uSunScreenPos));
      gl_FragColor = vec4(col * skyMask * (0.35 + 0.65 * sunProx), 1.0);
    }
  `,
};

export const GodRaysRadialBlurShader = {
  uniforms: {
    tOcclusion: { value: null as THREE.Texture | null },
    tDiffuse: { value: null as THREE.Texture | null },
    uSunScreenPos: { value: new THREE.Vector2(0.5, 0.72) },
    uSunScreenVis: { value: 1.0 },
    uRayStrength: { value: 0.34 },
    uRayColor: { value: new THREE.Color(0xffe7c4) },
    uRayDensity: { value: 0.92 },
    uRayDecay: { value: 0.945 },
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
    uniform sampler2D tOcclusion;
    uniform sampler2D tDiffuse;
    uniform vec2 uSunScreenPos;
    uniform float uSunScreenVis;
    uniform float uRayStrength;
    uniform vec3 uRayColor;
    uniform float uRayDensity;
    uniform float uRayDecay;
    uniform float uTime;
    varying vec2 vUv;

    float shaftHash(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
    }

    void main() {
      vec3 scene = texture2D(tDiffuse, vUv).rgb;
      const int SAMPLES = 16;
      vec2 deltaTex = (vUv - uSunScreenPos) * (uRayDensity / float(SAMPLES));
      vec2 uvStep = vUv - deltaTex * shaftHash(vUv * 371.0 + fract(uTime * 0.1));
      float illumDecay = 1.0;
      vec3 accum = vec3(0.0);
      for (int i = 0; i < SAMPLES; i++) {
        uvStep -= deltaTex;
        accum += texture2D(tOcclusion, clamp(uvStep, 0.002, 0.998)).rgb * illumDecay;
        illumDecay *= uRayDecay;
      }
      float distSun = length(vUv - uSunScreenPos);
      float radialFalloff = smoothstep(1.32, 0.04, distSun);
      float cloudDrift = 0.88 + 0.12 * sin(vUv.x * 5.0 + uTime * 0.45) * cos(vUv.y * 4.2 - uTime * 0.3);
      vec3 rays = uRayColor * (accum / float(SAMPLES)) * uRayStrength * uSunScreenVis * radialFalloff * cloudDrift;
      // Warm golden atmospheric scattering + crepuscular shafts streaming past occluders
      gl_FragColor = vec4(scene + rays, 1.0);
    }
  `,
};

/**
 * 8b. VOLUMETRIC FOG & SUN GOD RAYS COMPOSITE SHADER (with occlusion ray texture support!)
 */
export const VolumetricFogGodRaysShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    tGodRays: { value: null as THREE.Texture | null },
    uSunScreenPos: { value: new THREE.Vector2(0.5, 0.72) },
    uSunScreenVis: { value: 1.0 },
    uRayStrength: { value: 0.28 },
    uRayColor: { value: new THREE.Color(0xffe7c4) },
    uFogTint: { value: new THREE.Color(0xb7d8f6) },
    uFogAmount: { value: 0.08 },
    uUseOcclusionRays: { value: 1.0 },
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
    uniform sampler2D tGodRays;
    uniform vec2 uSunScreenPos;
    uniform float uSunScreenVis;
    uniform float uRayStrength;
    uniform vec3 uRayColor;
    uniform vec3 uFogTint;
    uniform float uFogAmount;
    uniform float uUseOcclusionRays;
    uniform float uTime;
    varying vec2 vUv;

    void main() {
      vec4 base = texture2D(tDiffuse, vUv);
      vec3 rays = vec3(0.0);

      if (uUseOcclusionRays > 0.5) {
        // Crisp high-res scene + smooth bilinearly upsampled occlusion crepuscular shafts
        rays = texture2D(tGodRays, vUv).rgb * uRayColor * uRayStrength * uSunScreenVis;
      } else {
        // Fallback inline 10-tap radial crepuscular streak
        vec2 delta = (uSunScreenPos - vUv) * (1.0 / 10.0) * 0.78;
        vec2 sampleUv = vUv;
        float decay = 1.0;
        float rayAccum = 0.0;
        for (int i = 0; i < 10; i++) {
          sampleUv += delta;
          vec3 s = texture2D(tDiffuse, clamp(sampleUv, 0.001, 0.999)).rgb;
          float lum = dot(s, vec3(0.299, 0.587, 0.114));
          rayAccum += smoothstep(0.72, 1.35, lum) * decay;
          decay *= 0.88;
        }
        float distSun = length(vUv - uSunScreenPos);
        rays = uRayColor * (rayAccum * 0.16) * smoothstep(1.15, 0.05, distSun) * uSunScreenVis * uRayStrength;
      }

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
 * 9. HEAT HAZE DISTORTION SHADER
 *    Screen-space thermal shimmer anchored to live world-space heat sources (vehicle exhausts, nitro,
 *    weapon/RPG fireballs, burning wrecks) plus sunlit hot-asphalt horizon mirage refraction!
 */
export const MAX_HEAT_SOURCES = 4;
export const HeatHazeDistortionShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uHeatIntensity: { value: 0.0018 },
    uSunHeatFactor: { value: 0.55 },
    uWindDir: { value: new THREE.Vector2(0.25, 0.1) },
    // xy = NDC screen pos (0..1), z = screen radius, w = intensity
    uHeatSources: {
      value: [
        new THREE.Vector4(0.5, 0.45, 0.12, 0),
        new THREE.Vector4(0.5, 0.45, 0.12, 0),
        new THREE.Vector4(0.5, 0.45, 0.12, 0),
        new THREE.Vector4(0.5, 0.45, 0.12, 0),
      ],
    },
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
    uniform float uTime;
    uniform float uHeatIntensity;
    uniform float uSunHeatFactor;
    uniform vec2 uWindDir;
    uniform vec4 uHeatSources[${MAX_HEAT_SOURCES}];
    varying vec2 vUv;

    float hNoise(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      float a = fract(sin(dot(i, vec2(127.1, 311.7))) * 43758.5453);
      float b = fract(sin(dot(i + vec2(1.0, 0.0), vec2(127.1, 311.7))) * 43758.5453);
      float c = fract(sin(dot(i + vec2(0.0, 1.0), vec2(127.1, 311.7))) * 43758.5453);
      float d = fract(sin(dot(i + vec2(1.0, 1.0), vec2(127.1, 311.7))) * 43758.5453);
      return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
    }

    void main() {
      // Rising thermal convection shimmer field (biassed upward & along wind)
      vec2 p = vUv * vec2(24.0, 14.0) + vec2(-uWindDir.x * uTime * 0.6, -uTime * 2.1);
      float n1 = hNoise(p) * 0.6 + hNoise(p * 2.13 + vec2(3.1, 7.4)) * 0.4;
      float n2 = hNoise(p * 1.47 + vec2(11.3, 2.8)) * 0.6 + hNoise(p * 2.71 - vec2(5.2, 4.1)) * 0.4;
      vec2 shimmer = vec2(n1 - 0.5, n2 - 0.5);

      // Sunlit asphalt road mirage band (strongest near lower-mid horizon)
      float horizonBand = smoothstep(0.58, 0.24, vUv.y) * smoothstep(0.02, 0.18, vUv.y);
      float mirageStrength = horizonBand * uSunHeatFactor * 0.55;

      // Localized heat sources (exhaust flames, nitro afterburners, explosions)
      float localHeat = 0.0;
      vec2 localDir = vec2(0.0);
      for (int i = 0; i < ${MAX_HEAT_SOURCES}; i++) {
        vec4 hs = uHeatSources[i];
        if (hs.w <= 0.01) continue;
        vec2 d = (vUv - hs.xy) * vec2(1.0, 1.35);
        float r = max(hs.z, 0.02);
        float mask = exp(-dot(d, d) / (r * r)) * hs.w;
        // Heat rises slightly above source center
        float riseMask = smoothstep(-r * 1.4, r * 0.65, vUv.y - hs.y);
        localHeat += mask * (0.45 + 0.55 * riseMask);
        localDir += d * mask * 0.6;
      }

      float totalHeat = clamp(mirageStrength + localHeat, 0.0, 2.4);
      vec2 offset = (shimmer * vec2(1.0, 1.45) + localDir * 0.25) * uHeatIntensity * totalHeat;
      vec3 col = texture2D(tDiffuse, clamp(vUv + offset, 0.001, 0.999)).rgb;

      // Subtle warm air-glow tint near intense fire/nitro sources
      col += vec3(0.14, 0.06, 0.01) * clamp(localHeat * 0.22, 0.0, 0.35);
      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

/**
 * 10. PER-OBJECT MOTION BLUR SHADER
 *     True directional per-object motion blur driven by a real per-object velocity buffer!
 *     Fast-moving vehicles, drifting cars, spinning wheels, swinging weapons, and sprinting characters
 *     blur sharply along their exact screen-space velocity vector while static background stays razor-sharp!
 */
export const PerObjectMotionBlurShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    tVelocity: { value: null as THREE.Texture | null },
    uMotionBlurStrength: { value: 1.0 },
    uMaxRadiusUv: { value: 0.032 },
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
    uniform sampler2D tVelocity;
    uniform float uMotionBlurStrength;
    uniform float uMaxRadiusUv;
    varying vec2 vUv;

    void main() {
      vec4 centerCol = texture2D(tDiffuse, vUv);
      vec2 vel = (texture2D(tVelocity, vUv).rg - 0.5) * 2.0;
      float speed = length(vel);

      // If current pixel is static, check a small 4-neighborhood so fast moving edges bleed cleanly
      if (speed < 0.008) {
        vec2 px = vec2(0.004, 0.004);
        vec2 vL = (texture2D(tVelocity, clamp(vUv - vec2(px.x, 0.0), 0.001, 0.999)).rg - 0.5) * 2.0;
        vec2 vR = (texture2D(tVelocity, clamp(vUv + vec2(px.x, 0.0), 0.001, 0.999)).rg - 0.5) * 2.0;
        vec2 vD = (texture2D(tVelocity, clamp(vUv - vec2(0.0, px.y), 0.001, 0.999)).rg - 0.5) * 2.0;
        vec2 vU = (texture2D(tVelocity, clamp(vUv + vec2(0.0, px.y), 0.001, 0.999)).rg - 0.5) * 2.0;
        vec2 vMax = length(vL) > speed ? vL : vel;
        speed = length(vMax) > speed ? length(vMax) : speed;
        vMax = length(vR) > speed ? vR : vMax;
        speed = length(vR) > speed ? length(vR) : speed;
        vMax = length(vD) > speed ? vD : vMax;
        speed = length(vD) > speed ? length(vD) : speed;
        vMax = length(vU) > speed ? vU : vMax;
        vel = vMax;
        speed = length(vel);
      }

      if (speed < 0.008 || uMotionBlurStrength < 0.01) {
        gl_FragColor = centerCol;
        return;
      }

      vec2 blurVec = vel * uMotionBlurStrength;
      float lenB = length(blurVec);
      if (lenB > uMaxRadiusUv) {
        blurVec = (blurVec / lenB) * uMaxRadiusUv;
      }

      // 9-tap directional per-object motion blur along exact velocity vector
      vec3 acc = centerCol.rgb;
      float wSum = 1.0;
      for (int i = -4; i <= 4; i++) {
        if (i == 0) continue;
        float t = float(i) / 4.0;
        float w = 1.0 - abs(t) * 0.45;
        vec2 suv = clamp(vUv + blurVec * t, 0.001, 0.999);
        vec2 sv = (texture2D(tVelocity, suv).rg - 0.5) * 2.0;
        float sim = clamp(dot(normalize(sv + vec2(0.0001)), normalize(blurVec + vec2(0.0001))), 0.0, 1.0);
        float weight = w * (0.35 + 0.65 * sim);
        acc += texture2D(tDiffuse, suv).rgb * weight;
        wSum += weight;
      }
      gl_FragColor = vec4(acc / wSum, centerCol.a);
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
