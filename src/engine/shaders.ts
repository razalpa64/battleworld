import * as THREE from 'three';

export interface SharedShaderUniforms {
  uTime: { value: number };
  uSunDir: { value: THREE.Vector3 };
  uSunColor: { value: THREE.Color };
  uFogColor: { value: THREE.Color };
  uFogDensity: { value: number };
  uWetness: { value: number };
  uWaterLevel: { value: number };
  uSnowAmount: { value: number };
}

export function createSharedUniforms(): SharedShaderUniforms {
  return {
    uTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0.46, 0.54, 0.7).normalize() },
    uSunColor: { value: new THREE.Color(0xfff0cc) },
    uFogColor: { value: new THREE.Color(0x7fb2e8) },
    uFogDensity: { value: 0.00018 },
    uWetness: { value: 0.15 },
    uWaterLevel: { value: 0.0 },
    uSnowAmount: { value: 0.0 },
  };
}

/**
 * Enhances terrain MeshStandardMaterial with:
 * - Underwater animated Voronoi/wave water caustics below uWaterLevel
 * - Dynamic snow accumulation on upward normals in Winter / high altitude
 * - Wetness darkening & sheen near shore or during storms
 */
export function enhanceTerrainMaterial(
  mat: THREE.MeshStandardMaterial,
  shared: SharedShaderUniforms
): void {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = shared.uTime;
    shader.uniforms.uSunDir = shared.uSunDir;
    shader.uniforms.uWaterLevel = shared.uWaterLevel;
    shader.uniforms.uWetness = shared.uWetness;
    shader.uniforms.uSnowAmount = shared.uSnowAmount;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vTerrainWorldPos;
        varying vec3 vTerrainWorldNorm;`
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vec4 tWp = vec4( transformed, 1.0 );
        #ifdef USE_INSTANCING
          tWp = instanceMatrix * tWp;
        #endif
        tWp = modelMatrix * tWp;
        vTerrainWorldPos = tWp.xyz;
        vTerrainWorldNorm = normalize( mat3( modelMatrix ) * objectNormal );`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uTime;
        uniform vec3 uSunDir;
        uniform float uWaterLevel;
        uniform float uWetness;
        uniform float uSnowAmount;
        varying vec3 vTerrainWorldPos;
        varying vec3 vTerrainWorldNorm;

        float causticPattern(vec2 p, float t) {
          vec2 i = p;
          float c = 0.0;
          float inten = 0.065;
          for (int n = 0; n < 2; n++) {
            float tn = t * (1.0 - (2.8 / float(n + 1)));
            i = p + vec2(
              cos(tn - i.x) + sin(tn + i.y),
              sin(tn - i.y) + cos(tn + i.x)
            );
            c += 1.0 / max(0.05, length(vec2(p.x / (sin(i.x + tn) / inten), p.y / (cos(i.y + tn) / inten))));
          }
          c /= 2.0;
          c = 1.16 - pow(c, 1.38);
          return pow(abs(c), 6.5);
        }
        float terrHash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
        }
        float terrNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(terrHash(i), terrHash(i + vec2(1.0, 0.0)), u.x),
            mix(terrHash(i + vec2(0.0, 1.0)), terrHash(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        // Macro tonal breakup eliminates repetitive flat-looking terrain tiling!
        float macroVar = terrNoise(vTerrainWorldPos.xz * 0.011) * 0.65 + terrNoise(vTerrainWorldPos.xz * 0.042) * 0.35;
        diffuseColor.rgb *= mix(0.84, 1.14, macroVar);

        // Slope-aware rock cliff splatting + high-altitude snow strictly on towering Alpine peaks!
        float slopeUp = clamp(vTerrainWorldNorm.y, 0.0, 1.0);
        float cliffRock = 1.0 - smoothstep(0.62, 0.85, slopeUp);
        vec3 rockTint = mix(vec3(0.28, 0.27, 0.25), vec3(0.42, 0.38, 0.33), macroVar);
        diffuseColor.rgb = mix(diffuseColor.rgb, rockTint, cliffRock * 0.72);

        float altSnow = smoothstep(74.0, 102.0, vTerrainWorldPos.y);
        float snowMask = clamp((uSnowAmount * 0.92 + altSnow * 0.85) * smoothstep(0.45, 0.82, slopeUp), 0.0, 1.0);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.90, 0.94, 0.99), snowMask);

        // Wet shoreline & storm darkening
        float shoreWet = 1.0 - smoothstep(uWaterLevel - 0.5, uWaterLevel + 2.2, vTerrainWorldPos.y);
        float wet = clamp(max(shoreWet, uWetness * 0.65), 0.0, 1.0);
        diffuseColor.rgb *= mix(1.0, 0.62, wet * (1.0 - snowMask * 0.8));`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        float shoreWetR = 1.0 - smoothstep(uWaterLevel - 0.5, uWaterLevel + 2.2, vTerrainWorldPos.y);
        float wetR = clamp(max(shoreWetR, uWetness * 0.78), 0.0, 1.0);
        roughnessFactor = mix(roughnessFactor, 0.16, wetR);`
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        // Animated underwater caustics strictly BELOW water surface (smooth fade prevents glowing white shoreline seam!)
        float subDepth = uWaterLevel - vTerrainWorldPos.y;
        if (subDepth > 0.12) {
          float fadeIn = smoothstep(0.12, 1.8, subDepth);
          float depthFade = 1.0 - smoothstep(2.0, 9.0, subDepth);
          float c1 = causticPattern(vTerrainWorldPos.xz * 0.16, uTime * 0.75);
          float c2 = causticPattern(vTerrainWorldPos.xz * 0.24 + vec2(2.3, -1.7), -uTime * 0.55);
          float sunVis = clamp(uSunDir.y * 1.8, 0.12, 1.0);
          float caustic = min(0.85, (c1 + c2) * 0.35) * fadeIn * depthFade * sunVis;
          reflectedLight.directDiffuse += vec3(0.18, 0.52, 0.68) * caustic;
        }`
      );
  };
  mat.customProgramCacheKey = () => 'terrain-caustics-snow-wet';
}

/**
 * Enhances foliage, sakura blossoms, lantern paper, and pedestrian outfits with
 * Subsurface Scattering (SSS) + Fresnel Rim Lighting.
 */
export function enhanceSSSFresnelMaterial(
  mat: THREE.MeshStandardMaterial,
  shared: SharedShaderUniforms,
  options: { sssColor?: THREE.Color; sssStrength?: number; rimStrength?: number; rimPower?: number } = {}
): void {
  const sssColor = options.sssColor ?? new THREE.Color(0x6de358);
  const sssStrength = options.sssStrength ?? 0.65;
  const rimStrength = options.rimStrength ?? 0.35;
  const rimPower = options.rimPower ?? 3.2;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSunDir = shared.uSunDir;
    shader.uniforms.uSunColor = shared.uSunColor;
    shader.uniforms.uSSSColor = { value: sssColor };
    shader.uniforms.uSSSStrength = { value: sssStrength };
    shader.uniforms.uRimStrength = { value: rimStrength };
    shader.uniforms.uRimPower = { value: rimPower };

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform vec3 uSSSColor;
        uniform float uSSSStrength;
        uniform float uRimStrength;
        uniform float uRimPower;`
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        vec3 sssViewSun = normalize(uSunDir + geometryNormal * 0.45);
        float vDotS = pow(clamp(dot(geometryViewDir, -sssViewSun), 0.0, 1.0), 3.0);
        float wrapLight = clamp((dot(geometryNormal, uSunDir) + 0.5) / 1.5, 0.0, 1.0);
        vec3 sssGlow = uSSSColor * uSunColor * (vDotS * 1.2 + wrapLight * 0.25) * uSSSStrength;
        float fresnelRim = pow(1.0 - saturate(dot(geometryNormal, geometryViewDir)), uRimPower);
        vec3 rimGlow = (uSunColor * 0.6 + vec3(0.45, 0.65, 1.0) * 0.4) * fresnelRim * uRimStrength;
        reflectedLight.directDiffuse += sssGlow;
        reflectedLight.indirectSpecular += rimGlow;`
      );
  };
  mat.customProgramCacheKey = () => `sss-fresnel-${sssStrength}-${rimStrength}`;
}

/**
 * Enhances vehicle clearcoat paint with crisp Fresnel rim lighting & storm wetness sheen.
 */
export function enhanceVehicleFresnelMaterial(
  mat: THREE.MeshPhysicalMaterial,
  shared: SharedShaderUniforms,
  rimBoost = 0.45
): void {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSunDir = shared.uSunDir;
    shader.uniforms.uSunColor = shared.uSunColor;
    shader.uniforms.uWetness = shared.uWetness;
    shader.uniforms.uRimBoost = { value: rimBoost };

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform float uWetness;
        uniform float uRimBoost;`
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        float carFresnel = pow(1.0 - saturate(dot(geometryNormal, geometryViewDir)), 3.8);
        vec3 rimCol = mix(vec3(0.55, 0.78, 1.0), uSunColor, clamp(uSunDir.y + 0.3, 0.0, 1.0));
        reflectedLight.indirectSpecular += rimCol * carFresnel * (uRimBoost + uWetness * 0.35);`
      );
  };
  mat.customProgramCacheKey = () => `car-fresnel-${rimBoost}`;
}

/**
 * Enhances Asphalt road material with dynamic storm wetness puddles & specular sheen.
 */
export function enhanceRoadMaterial(
  mat: THREE.MeshStandardMaterial,
  shared: SharedShaderUniforms
): void {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWetness = shared.uWetness;
    shader.uniforms.uSnowAmount = shared.uSnowAmount;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vRoadWorldPos;`
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vRoadWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uWetness;
        uniform float uSnowAmount;
        varying vec3 vRoadWorldPos;
        float roadHash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
        }
        float roadNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(roadHash(i), roadHash(i + vec2(1.0, 0.0)), u.x),
            mix(roadHash(i + vec2(0.0, 1.0)), roadHash(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float puddle = smoothstep(0.48, 0.72, roadNoise(vRoadWorldPos.xz * 0.09));
        float wetRoad = clamp(uWetness * (0.45 + puddle * 0.75), 0.0, 1.0);
        diffuseColor.rgb *= mix(1.0, 0.52, wetRoad);
        // Light snow dusting on road shoulders in winter
        float frost = uSnowAmount * smoothstep(0.55, 0.9, roadNoise(vRoadWorldPos.xz * 0.14)) * 0.45;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.91, 0.98), frost);`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        float puddleR = smoothstep(0.45, 0.70, roadNoise(vRoadWorldPos.xz * 0.09));
        float wetRoadR = clamp(uWetness * (0.35 + puddleR * 0.85), 0.0, 1.0);
        roughnessFactor = mix(roughnessFactor, 0.07, wetRoadR);`
      );
  };
  mat.customProgramCacheKey = () => 'road-wet-puddles';
}

/**
 * Single-pass analytic Fresnel + Beer-Lambert + GGX Sun-Glint Ocean Shader.
 * Replaces the expensive full-scene double-render Reflector pass for ~2x coastal FPS
 * with crisp sky/horizon reflection, dual-phase flow waves, caustics, and zero blur.
 */
export function createAnalyticWaterMaterial(
  waterNormalTex: THREE.Texture,
  shared: SharedShaderUniforms
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      tNormal: { value: waterNormalTex },
      uTime: shared.uTime,
      uSunDir: shared.uSunDir,
      uSunColor: shared.uSunColor,
      uFogColor: shared.uFogColor,
      uFogDensity: shared.uFogDensity,
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      varying vec2 vTexUv;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vTexUv = wp.xz * 0.022;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D tNormal;
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      varying vec3 vWorldPos;
      varying vec2 vTexUv;

      float waterCaustic(vec2 p, float t) {
        vec2 i = p;
        float c = 0.0;
        float inten = 0.07;
        for (int n = 0; n < 2; n++) {
          float tn = t * (1.0 - (2.8 / float(n + 1)));
          i = p + vec2(cos(tn - i.x) + sin(tn + i.y), sin(tn - i.y) + cos(tn + i.x));
          c += 1.0 / max(0.05, length(vec2(p.x / (sin(i.x + tn) / inten), p.y / (cos(i.y + tn) / inten))));
        }
        c /= 2.0;
        return pow(abs(1.15 - pow(c, 1.35)), 6.0);
      }

      void main() {
        // Dual-phase advected Flow Map field (harbor swell + cross-chop)
        vec2 flowCoord = vWorldPos.xz * 0.011;
        vec2 flowDir = vec2(
          sin(flowCoord.y * 2.1 + flowCoord.x * 0.7) * 0.65 + 0.35,
          cos(flowCoord.x * 1.9 - flowCoord.y * 0.8) * 0.55 - 0.2
        );
        float cycle = uTime * 0.13;
        float phase0 = fract(cycle);
        float phase1 = fract(cycle + 0.5);
        float flowBlend = abs(2.0 * phase0 - 1.0);

        vec2 uv0 = vTexUv - flowDir * phase0 * 0.45;
        vec2 uv1 = vTexUv - flowDir * phase1 * 0.45;
        vec2 uvMicro = vTexUv * 2.1 + vec2(-uTime * 0.02, uTime * 0.026);

        vec3 n0 = texture2D(tNormal, uv0).xyz * 2.0 - 1.0;
        vec3 n1 = texture2D(tNormal, uv1).xyz * 2.0 - 1.0;
        vec3 nFlow = mix(n0, n1, flowBlend);
        vec3 nMicro = texture2D(tNormal, uvMicro).xyz * 2.0 - 1.0;
        vec3 N = normalize(vec3((nFlow.x + nMicro.x * 0.48) * 0.36, 1.0, (nFlow.y + nMicro.y * 0.48) * 0.36));

        vec3 V = normalize(cameraPosition - vWorldPos);
        float NdotV = clamp(dot(N, V), 0.0, 1.0);
        float fresnel = 0.04 + 0.96 * pow(1.0 - NdotV, 4.4);

        // Analytic sky dome reflection matching current time of day & weather!
        vec3 R = reflect(-V, N);
        float skyUp = clamp(R.y, 0.0, 1.0);
        float dayAmt = clamp(uSunDir.y * 1.8 + 0.25, 0.18, 1.0);
        vec3 zenithCol = mix(vec3(0.03, 0.06, 0.14), vec3(0.11, 0.34, 0.68), dayAmt);
        vec3 horizCol = mix(uFogColor * 0.72, uFogColor * 0.92, dayAmt);
        vec3 reflColor = mix(horizCol, zenithCol, pow(skyUp, 0.58));

        // Subtle solar halo inside wave reflection
        float sunRefl = pow(max(dot(R, uSunDir), 0.0), 42.0) * 0.42;
        reflColor += uSunColor * sunRefl * clamp(uSunDir.y * 2.0, 0.0, 1.0);
        reflColor = clamp(reflColor, vec3(0.015), vec3(0.76));

        // Deep Pacific sapphire-teal water with animated caustic scatter
        float caust = min(0.65, waterCaustic(vWorldPos.xz * 0.13, uTime * 0.65));
        vec3 deepBase = vec3(0.015, 0.14, 0.25);
        vec3 shallowTint = vec3(0.04, 0.33, 0.44);
        float coastProx = 1.0 - smoothstep(450.0, 680.0, vWorldPos.x);
        vec3 deepWater = mix(deepBase, shallowTint, clamp(coastProx * 0.55 + caust * 0.28, 0.0, 1.0)) * dayAmt;

        // Crisp GGX-like sun sparkle (clamped so it never flashbangs bloom!)
        vec3 H = normalize(uSunDir + V);
        float spec = pow(max(dot(N, H), 0.0), 280.0) * 0.85;
        vec3 sunSpec = min(uSunColor * spec * clamp(uSunDir.y * 2.4, 0.0, 1.0), vec3(0.62));

        vec3 waterCol = mix(deepWater, reflColor, clamp(fresnel * 0.86, 0.12, 0.68)) + sunSpec;

        // Subtle rolling coastal surf foam ribbons (organic & crisp, never a harsh white border!)
        float surfBand = sin(vWorldPos.x * 0.08 - uTime * 1.4 + nFlow.x * 3.0) * 0.5 + 0.5;
        float foamMask = smoothstep(480.0, 448.0, vWorldPos.x) * smoothstep(0.55, 0.92, surfBand) * 0.34;
        waterCol = mix(waterCol, vec3(0.84, 0.91, 0.96) * dayAmt, foamMask);

        float dist = length(cameraPosition - vWorldPos);
        float fogFactor = 1.0 - exp(-pow(dist * uFogDensity, 2.0));
        waterCol = mix(waterCol, uFogColor, clamp(fogFactor, 0.0, 1.0));

        gl_FragColor = vec4(waterCol, 1.0);
      }
    `,
  });
}

/**
 * Custom Planar Reflection + Fresnel + Caustics + Sun Specular shader for Three.js Reflector.
 * Outputs linear HDR values so UnrealBloomPass & OutputPass handle bloom + ACES Filmic tone mapping.
 */
export function createPlanarWaterShader(
  waterNormalTex: THREE.Texture,
  shared: SharedShaderUniforms
) {
  return {
    name: 'ApexPlanarWaterShader',
    uniforms: {
      color: { value: new THREE.Color(0x0b4b63) },
      tDiffuse: { value: null },
      textureMatrix: { value: new THREE.Matrix4() },
      tNormal: { value: waterNormalTex },
      uTime: shared.uTime,
      uSunDir: shared.uSunDir,
      uSunColor: shared.uSunColor,
      uFogColor: shared.uFogColor,
      uFogDensity: shared.uFogDensity,
    },
    vertexShader: /* glsl */ `
      uniform mat4 textureMatrix;
      varying vec4 vProjUv;
      varying vec3 vWorldPos;
      varying vec2 vTexUv;

      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vTexUv = wp.xz * 0.025;
        vProjUv = textureMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 color;
      uniform sampler2D tDiffuse;
      uniform sampler2D tNormal;
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uFogColor;
      uniform float uFogDensity;

      varying vec4 vProjUv;
      varying vec3 vWorldPos;
      varying vec2 vTexUv;

      float waterCaustic(vec2 p, float t) {
        vec2 i = p;
        float c = 0.0;
        float inten = 0.07;
        for (int n = 0; n < 2; n++) {
          float tn = t * (1.0 - (2.8 / float(n + 1)));
          i = p + vec2(cos(tn - i.x) + sin(tn + i.y), sin(tn - i.y) + cos(tn + i.x));
          c += 1.0 / max(0.05, length(vec2(p.x / (sin(i.x + tn) / inten), p.y / (cos(i.y + tn) / inten))));
        }
        c /= 2.0;
        return pow(abs(1.15 - pow(c, 1.35)), 6.0);
      }

      void main() {
        // Dual-phase advected Flow Map field (harbor current + lagoon eddies)
        vec2 flowCoord = vWorldPos.xz * 0.012;
        vec2 flowDir = vec2(
          sin(flowCoord.y * 2.1 + flowCoord.x * 0.7) * 0.65 + 0.35,
          cos(flowCoord.x * 1.9 - flowCoord.y * 0.8) * 0.55 - 0.2
        );
        float cycle = uTime * 0.14;
        float phase0 = fract(cycle);
        float phase1 = fract(cycle + 0.5);
        float flowBlend = abs(2.0 * phase0 - 1.0);

        vec2 uv0 = vTexUv - flowDir * phase0 * 0.45;
        vec2 uv1 = vTexUv - flowDir * phase1 * 0.45;
        vec2 uvMicro = vTexUv * 1.85 + vec2(-uTime * 0.018, uTime * 0.024);

        vec3 n0 = texture2D(tNormal, uv0).xyz * 2.0 - 1.0;
        vec3 n1 = texture2D(tNormal, uv1).xyz * 2.0 - 1.0;
        vec3 nFlow = mix(n0, n1, flowBlend);
        vec3 nMicro = texture2D(tNormal, uvMicro).xyz * 2.0 - 1.0;
        vec3 N = normalize(vec3((nFlow.x + nMicro.x * 0.5) * 0.34, 1.0, (nFlow.y + nMicro.y * 0.5) * 0.34));

        vec3 V = normalize(cameraPosition - vWorldPos);
        float NdotV = clamp(dot(N, V), 0.0, 1.0);

        // Schlick Fresnel reflection factor
        float fresnel = 0.04 + 0.96 * pow(1.0 - NdotV, 4.2);

        // Clamp planar reflection so bright sky NEVER blows out ocean into blinding white milk!
        vec4 distortedUv = vProjUv;
        distortedUv.xy += N.xz * vProjUv.w * 0.065;
        vec3 reflColor = clamp(texture2DProj(tDiffuse, distortedUv).rgb, vec3(0.02), vec3(0.68));

        // Rich deep Pacific sapphire-teal water with subtle animated caustics
        float caust = min(0.7, waterCaustic(vWorldPos.xz * 0.13, uTime * 0.65));
        vec3 deepBase = vec3(0.02, 0.17, 0.27);
        vec3 shallowTint = vec3(0.05, 0.32, 0.42);
        vec3 deepWater = mix(deepBase, shallowTint, 0.35 + caust * 0.35) * clamp(uSunDir.y * 1.6 + 0.28, 0.25, 1.05);

        // Subtle crisp sun glitter on wave facets (no flashbang bloom!)
        vec3 H = normalize(uSunDir + V);
        float spec = pow(max(dot(N, H), 0.0), 260.0) * 0.75;
        vec3 sunSpec = min(uSunColor * spec * clamp(uSunDir.y * 2.4, 0.0, 1.0), vec3(0.55));

        vec3 waterCol = mix(deepWater, reflColor, clamp(fresnel * 0.78, 0.14, 0.62)) + sunSpec;

        // Exponential squared fog matching scene
        float dist = length(cameraPosition - vWorldPos);
        float fogFactor = 1.0 - exp(-pow(dist * uFogDensity, 2.0));
        waterCol = mix(waterCol, uFogColor, clamp(fogFactor, 0.0, 1.0));

        gl_FragColor = vec4(waterCol, 1.0);
      }
    `,
  };
}

/**
 * Volumetric Fog & Sun God-Rays Post-Process Shader for ShaderPass.
 */
export const VolumetricFogGodRaysShader = {
  uniforms: {
    tDiffuse: { value: null },
    uSunScreenPos: { value: new THREE.Vector2(0.65, 0.72) },
    uSunVisible: { value: 1.0 },
    uSunColor: { value: new THREE.Color(0xffdfa8) },
    uFogColor: { value: new THREE.Color(0x9ab8d9) },
    uRayIntensity: { value: 0.28 },
    uMistHaze: { value: 0.12 },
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
    uniform float uSunVisible;
    uniform vec3 uSunColor;
    uniform vec3 uFogColor;
    uniform float uRayIntensity;
    uniform float uMistHaze;
    varying vec2 vUv;

    void main() {
      vec4 base = texture2D(tDiffuse, vUv);

      // Crepuscular volumetric sun shafts radiating toward sun screen pos
      vec2 delta = (vUv - uSunScreenPos) * (0.95 / 16.0);
      vec2 coord = vUv;
      float illuminationDecay = 1.0;
      vec3 shaftAccum = vec3(0.0);

      for (int i = 0; i < 16; i++) {
        coord -= delta;
        vec2 c = clamp(coord, vec2(0.001), vec2(0.999));
        vec3 s = min(texture2D(tDiffuse, c).rgb, vec3(1.2));
        float lum = dot(s, vec3(0.299, 0.587, 0.114));
        float skyMask = smoothstep(0.75, 1.15, lum);
        shaftAccum += s * skyMask * illuminationDecay;
        illuminationDecay *= 0.86;
      }

      float sunDist = length(vUv - uSunScreenPos);
      float radialFade = exp(-clamp(sunDist, 0.0, 4.0) * 2.4);
      vec3 godRays = clamp((shaftAccum / 16.0) * uSunColor * uRayIntensity * uSunVisible * radialFade, 0.0, 0.16);

      // Subtle atmospheric horizon depth
      float horizonGlow = exp(-abs(vUv.y - 0.52) * 6.0) * (uMistHaze * 0.5);
      vec3 finalCol = max(vec3(0.0), base.rgb + godRays + uFogColor * horizonGlow);

      gl_FragColor = vec4(finalCol, base.a);
    }
  `,
};

export function createWetAsphaltMaterial(
  pbr: { map: THREE.Texture; normalMap?: THREE.Texture; roughnessMap?: THREE.Texture },
  shared: SharedShaderUniforms
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: 0x383d46,
    map: pbr.map,
    normalMap: pbr.normalMap ?? null,
    roughnessMap: pbr.roughnessMap ?? null,
    roughness: 0.84,
    metalness: 0.06,
  });
  enhanceRoadMaterial(mat, shared);
  return mat;
}

export function createWetSidewalkMaterial(
  pbr: { map: THREE.Texture; normalMap?: THREE.Texture; roughnessMap?: THREE.Texture },
  shared: SharedShaderUniforms
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xb4bac4,
    map: pbr.map,
    normalMap: pbr.normalMap ?? null,
    roughnessMap: pbr.roughnessMap ?? null,
    roughness: 0.88,
    metalness: 0.03,
  });
  enhanceRoadMaterial(mat, shared);
  return mat;
}

export function enhanceBuildingPBR(
  pbr: { map: THREE.Texture; normalMap?: THREE.Texture; roughnessMap?: THREE.Texture },
  opts: { roughness?: number; metalness?: number; color?: number } = {}
): THREE.MeshStandardMaterial {
  const map = pbr.map ? pbr.map.clone() : null;
  if (map) {
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.repeat.set(2, 4);
    map.needsUpdate = true;
  }
  const normalMap = pbr.normalMap ? pbr.normalMap.clone() : null;
  if (normalMap) {
    normalMap.wrapS = normalMap.wrapT = THREE.RepeatWrapping;
    normalMap.repeat.set(2, 4);
    normalMap.needsUpdate = true;
  }
  return new THREE.MeshStandardMaterial({
    color: opts.color ?? 0xe2e8f0,
    map,
    normalMap,
    roughness: opts.roughness ?? 0.72,
    metalness: opts.metalness ?? 0.08,
  });
}
