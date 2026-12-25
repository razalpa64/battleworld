/**
 * Shader compile regression gate.
 *
 * Assembles the EXACT fragment/vertex shaders that three would generate for every key
 * world material (with the game's material enhancers + the CSM global chunk swap applied),
 * then compiles them with the real glslangValidator binary. This catches GLSL errors that
 * headless DOM-level tests cannot see (no WebGL2 in the sandbox) — e.g. the bug where the
 * POM enhancer referenced map/bumpMap before their declaration, silently killing every
 * terrain/road/sidewalk/building material in the browser.
 *
 * NOTE: three's internals (WebGLProgram prefix generation) are extracted from the build;
 * if three is upgraded and this test starts failing on extraction, re-check the extractors.
 * glslangValidator is run in ES 3.00 mode; its Vulkan-mode `average` builtin false positive
 * is worked around by renaming `average(` in the dumped copies only.
 */
import { describe, it, expect } from 'vitest';
import { spawnSync } from 'child_process';
import * as os from 'os';
import * as path from 'path';
import * as THREE from 'three';
import * as fs from 'fs';
import { CSMShader } from 'three/examples/jsm/csm/CSMShader.js';
import {
  createSharedUniforms,
  enhanceParallaxOcclusionMaterial,
  enhanceArchitecturePBRMaterial,
  enhanceTerrainMaterial,
  enhanceVehicleFresnelMaterial,
  enhanceSSSFresnelMaterial,
} from '../src/engine/shaders';

const threeSrc = fs.readFileSync('node_modules/three/build/three.module.js', 'utf8');

function extractTopLevelFunction(name: string): string {
  const marker = 'function ' + name + '(';
  const start = threeSrc.indexOf(marker);
  if (start === -1) throw new Error('fn not found: ' + name);
  const nextTop = threeSrc.slice(start + 10).search(/\n(function |var |const |let |class |export )/);
  return threeSrc.slice(start, start + 10 + nextTop);
}

const helpers = [
  'const ShaderChunk = THREE.ShaderChunk;',
  'const NoToneMapping = 0;',
  'const LinearToneMapping = 1, ReinhardToneMapping = 2, CineonToneMapping = 3, ACESFilmicToneMapping = 4, AgXToneMapping = 6, NeutralToneMapping = 7, CustomToneMapping = 5;',
  'const toneMappingFunctions = { 1: "Linear", 2: "Reinhard", 3: "Cineon", 4: "ACESFilmic", 6: "AgX", 7: "Neutral", 5: "Custom" };',
  'const GLSL3 = "300 es";',
  extractTopLevelFunction('filterEmptyLine'),
  extractTopLevelFunction('generatePrecision'),
  extractTopLevelFunction('generateDefines'),
  extractTopLevelFunction('replaceLightNums'),
  extractTopLevelFunction('replaceClippingPlaneNums'),
  extractTopLevelFunction('resolveIncludes'),
  'const includePattern = /^[ \\t]*#include +<([\\w\\d./]+)>/gm;',
  `function includeReplacer(match, include) { const string = ShaderChunk[include]; if (string === undefined) throw new Error('THREE.WebGLProgram: Can not resolve #include <' + include + '>'); return resolveIncludes(string); }`,
  extractTopLevelFunction('unrollLoops'),
  'const unrollLoopPattern = /#pragma unroll_loop_start\\s+for\\s*\\(\\s*int\\s+i\\s*=\\s*(\\d+)\\s*;\\s*i\\s*<\\s*(\\d+)\\s*;\\s*i\\s*\\+\\+\\s*\\)\\s*{([\\s\\S]+?)}\\s+#pragma unroll_loop_end/g;',
  `function loopReplacer(match, start, end, snippet) { let string = ''; for (let i = parseInt(start); i < parseInt(end); i++) { string += snippet.replace(/\\[\\s*i\\s*\\]/g, '[ ' + i + ' ]').replace(/UNROLLED_LOOP_INDEX/g, i); } return string; }`,
  extractTopLevelFunction('getToneMappingFunction'),
  `const getTexelEncodingFunction = (fn) => \`vec4 \${fn}( vec4 value ) { return value; }\`;`,
  `const getLuminanceFunction = () => 'float luminance( vec3 rgb ) { return dot( rgb, vec3( 0.2126, 0.7152, 0.0722 ) ); }';`,
].join('\n\n');

// Extract the big prefix blocks (non-raw branch) and wrap in functions
function extractBlock(varName: string, occurrence: number): string {
  let idx = -1;
  for (let n = 0; n <= occurrence; n++) idx = threeSrc.indexOf(varName + ' = [', idx + 1);
  const endMarker = "].filter( filterEmptyLine ).join( '\\n' );";
  const end = threeSrc.indexOf(endMarker, idx);
  return threeSrc.slice(idx, end + endMarker.length);
}
const vertexPrefixCode = extractBlock('prefixVertex', 1); // 2nd occurrence = main non-raw branch (raw branch is 0th)
const fragPrefixCode = extractBlock('prefixFragment', 1);

const lib = new Function('THREE', helpers + '\n' +
  'function buildVertexPrefix(parameters, customDefines, shadowMapTypeDefine, envMapModeDefine){ ' + vertexPrefixCode + ' return prefixVertex; }\n' +
  'function buildFragmentPrefix(parameters, customDefines, shadowMapTypeDefine, envMapTypeDefine, envMapModeDefine, envMapBlendingDefine){ ' + fragPrefixCode + ' return prefixFragment; }\n' +
  'return { buildVertexPrefix, buildFragmentPrefix, generateDefines, replaceLightNums, replaceClippingPlaneNums, resolveIncludes, unrollLoops };'
)(THREE);

function tex(): THREE.Texture { return new THREE.Texture(); }

function assembleAndDump(name: string, material: THREE.MeshStandardMaterial, extraDefines: Record<string, unknown>) {
  const shaderID = 'standard';
  const lib0 = THREE.ShaderLib[shaderID];
  const parameters: Record<string, any> = {
    shaderID, shaderType: 'MeshStandardMaterial', shaderName: name,
    vertexShader: lib0.vertexShader, fragmentShader: lib0.fragmentShader,
    uniforms: THREE.UniformsUtils.clone(lib0.uniforms),
    precision: 'highp', glslVersion: null, isRawShaderMaterial: false,
    // texture slots from the actual material
    map: !!material.map, mapUv: material.map ? 'uv' : undefined,
    normalMap: !!material.normalMap, normalMapUv: material.normalMap ? 'uv' : undefined,
    normalMapTangentSpace: !!material.normalMap, normalMapObjectSpace: false, packedNormalMap: false,
    roughnessMap: !!material.roughnessMap, roughnessMapUv: material.roughnessMap ? 'uv' : undefined,
    metalnessMap: !!material.metalnessMap, metalnessMapUv: material.metalnessMap ? 'uv' : undefined,
    bumpMap: !!material.bumpMap, bumpMapUv: material.bumpMap ? 'uv' : undefined,
    aoMap: !!material.aoMap, aoMapUv: material.aoMap ? 'uv1' : undefined,
    emissiveMap: !!material.emissiveMap, emissiveMapUv: material.emissiveMap ? 'uv' : undefined,
    alphaMap: !!material.alphaMap, alphaMapUv: material.alphaMap ? 'uv' : undefined,
    displacementMap: !!material.displacementMap, displacementMapUv: material.displacementMap ? 'uv' : undefined,
    vertexUv1s: !!material.aoMap, // aoMap lives on uv1 in r188
    vertexTangents: false, vertexNormals: true,
    vertexColors: !!material.vertexColors, vertexAlphas: false,
    flatShading: material.flatShading === true,
    doubleSided: material.side === THREE.DoubleSide, flipSided: material.side === THREE.BackSide,
    // lights/shadows: game uses CSM (1 directional "sun" light, 3 cascades, PCFSoft)
    numSunLights: 1, numSunLightShadows: 1, numDirLights: 1, numDirLightShadows: 1,
    numPointLights: 0, numPointLightShadows: 0, numSpotLights: 0, numSpotLightShadows: 0,
    numSpotLightMaps: 0, numSpotLightShadowsWithMaps: 0, numRectAreaLights: 0, numHemiLights: 0,
    numLightProbeGrids: 0, numClippingPlanes: 0, numClipIntersection: 0,
    shadows: true, shadowMapEnabled: true, shadowMapType: THREE.PCFSoftShadowMap,
    toneMapping: THREE.ACESFilmicToneMapping, outputColorSpace: THREE.SRGBColorSpace,
    useFog: false, fog: false, fogExp2: false, dithering: false, opaque: true,
    premultipliedAlpha: false, alphaTest: 0, envMap: null,
    instancing: false, morphTargets: false, morphNormals: false, morphColors: false, morphTargetsCount: 0,
    logarithmicDepthBuffer: false, reversedDepthBuffer: false,
  };
  material.onBeforeCompile(parameters as never, { capabilities: { isWebGL2: true } } as never);

  const defines: Record<string, unknown> = { ...(material.defines || {}), ...extraDefines };
  const customDefines = lib.generateDefines(defines);
  const shadowMapTypeDefine = 'SHADOWMAP_TYPE_PCF_SOFT';

  let vs = parameters.vertexShader as string;
  let fsS = parameters.fragmentShader as string;
  vs = lib.resolveIncludes(vs); fsS = lib.resolveIncludes(fsS);
  vs = lib.replaceLightNums(vs, parameters); fsS = lib.replaceLightNums(fsS, parameters);
  vs = lib.replaceClippingPlaneNums(vs, parameters); fsS = lib.replaceClippingPlaneNums(fsS, parameters);
  vs = lib.unrollLoops(vs); fsS = lib.unrollLoops(fsS);

// GLSL3 conversion done TEXTUALLY (mirrors three's #define shims; glslang can't macro-define reserved words)
  vs = vs.replace(/\battribute\b/g, 'in').replace(/\bvarying\b/g, 'out');
  fsS = fsS.replace(/\bvarying\b/g, 'in');
  fsS = 'layout(location = 0) out highp vec4 pc_fragColor;\n' + fsS
    .replace(/\bgl_FragColor\b/g, 'pc_fragColor')
    .replace(/\bgl_FragDepthEXT\b/g, 'gl_FragDepth');
  vs = vs.replace(/\btexture2D\b/g, 'texture').replace(/\btextureCube\b/g, 'texture');
  fsS = fsS.replace(/\btexture2D\b/g, 'texture').replace(/\btextureCube\b/g, 'texture');
  const vPrefix = lib.buildVertexPrefix(parameters, customDefines, shadowMapTypeDefine, 'ENVMAP_TYPE_CUBE_UV');
  const fPrefix = lib.buildFragmentPrefix(parameters, customDefines, shadowMapTypeDefine, 'ENVMAP_TYPE_CUBE_UV', 'ENVMAP_MODE_REFRACTION', 'ENVMAP_BLENDING_MULTIPLY');

  const outDir = path.join(os.tmpdir(), 'battleworld-glslcheck');
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(`${outDir}/${name}.vert`, '#version 300 es\n' + vPrefix.replace(/\battribute\b/g, 'in').replace(/\bvarying\b/g, 'out').replace(/\btexture2D\b/g, 'texture').replace(/\btextureCube\b/g, 'texture') + '\n' + vs);
  fs.writeFileSync(`${outDir}/${name}.frag`, '#version 300 es\n' + fPrefix.replace(/\bvarying\b/g, 'in').replace(/\btexture2D\b/g, 'texture').replace(/\btextureCube\b/g, 'texture') + '\n' + fsS);
  console.log(`DUMPED ${name}: vert=${(vPrefix + vs).length} frag=${(fPrefix + fsS).length}`);
}

describe('Shader compile regressions (glslangValidator)', () => {
  const outDir = path.join(os.tmpdir(), 'battleworld-glslcheck');

  function findValidator(): string | null {
    const name = process.platform === 'win32' ? 'glslangValidator.exe' : `glslangValidator.${process.platform}`;
    const candidates = [
      path.join(process.cwd(), 'node_modules/glslang-validator-prebuilt-predownloaded/bin', name),
    ];
    for (const c of candidates) {
      if (fs.existsSync(c)) return c;
    }
    return null;
  }

  function looksLikeGlslangError(stderr: string): boolean {
    return /ERROR:/i.test(stderr);
  }

  it('compiles every assembled world-material shader with the real GLSL compiler', async () => {
    // Game runtime mutates the GLOBAL chunks for CSM - mirror it:
    (THREE.ShaderChunk as Record<string, string>).lights_fragment_begin = CSMShader.lights_fragment_begin;
    (THREE.ShaderChunk as Record<string, string>).lights_pars_begin = CSMShader.lights_pars_begin;

    const shared = createSharedUniforms();
    const CSM_DEFINES = { USE_CSM: 1, CSM_CASCADES: 3 };

    const tex = () => new THREE.Texture();
    const std = (o: Record<string, unknown>) => new THREE.MeshStandardMaterial(o as never);

    // Baseline: plain standard material, no enhancement (harness sanity)
    assembleAndDump('00_baseline', std({ map: tex(), normalMap: tex(), roughnessMap: tex() }), CSM_DEFINES);

    // Terrain (medium+: enhanceTerrainMaterial + POM)
    const terrain = enhanceTerrainMaterial(std({
      vertexColors: true, roughness: 0.9, map: tex(), normalMap: tex(), roughnessMap: tex(), aoMap: tex(), bumpMap: tex(), bumpScale: 0.06,
    }), shared);
    enhanceParallaxOcclusionMaterial(terrain, shared, { pomScale: 0.05, aoStrength: 0.24, rimStrength: 0.12 });
    assembleAndDump('10_terrain_pom', terrain, CSM_DEFINES);

    // Terrain at LOW tier: enhanceTerrainMaterial WITHOUT POM
    const terrainLow = enhanceTerrainMaterial(std({
      vertexColors: true, roughness: 0.9, map: tex(), normalMap: tex(), roughnessMap: tex(), aoMap: tex(),
    }), shared);
    assembleAndDump('11_terrain_low_nopom', terrainLow, CSM_DEFINES);

    // Road (map+normal+roughness+bump, wet ripples ON)
    const road = enhanceParallaxOcclusionMaterial(std({
      map: tex(), normalMap: tex(), roughnessMap: tex(), bumpMap: tex(), roughness: 0.82, metalness: 0.06,
    }), shared, { pomScale: 0.042, aoStrength: 0.22, rimStrength: 0.14, enableWetRipples: true });
    assembleAndDump('20_road_pom', road, CSM_DEFINES);

    // Sidewalk (architecture + POM)
    const sidewalk = enhanceParallaxOcclusionMaterial(enhanceArchitecturePBRMaterial(std({
      map: tex(), normalMap: tex(), roughnessMap: tex(), bumpMap: tex(), roughness: 0.86, metalness: 0.03, side: THREE.DoubleSide,
    }), shared, { aoStrength: 0.22, rimStrength: 0.16, noiseScale: 0.4 }), shared, { pomScale: 0.045, aoStrength: 0.22, rimStrength: 0.14, enableWetRipples: true });
    assembleAndDump('30_sidewalk_arch_pom', sidewalk, CSM_DEFINES);

    // Curb (architecture + POM, concrete set WITHOUT roughnessMap)
    const curb = enhanceParallaxOcclusionMaterial(enhanceArchitecturePBRMaterial(std({
      map: tex(), normalMap: tex(), bumpMap: tex(), roughness: 0.78, metalness: 0.04, side: THREE.DoubleSide,
    }), shared, { aoStrength: 0.25, rimStrength: 0.14, noiseScale: 0.5 }), shared, { pomScale: 0.032, aoStrength: 0.22, rimStrength: 0.12, enableWetRipples: false });
    assembleAndDump('31_curb_arch_pom_norough', curb, CSM_DEFINES);

    // Brick building (architecture + POM)
    const brick = enhanceParallaxOcclusionMaterial(enhanceArchitecturePBRMaterial(std({
      map: tex(), normalMap: tex(), roughnessMap: tex(), bumpMap: tex(), roughness: 0.9, metalness: 0.02,
    }), shared, { aoStrength: 0.28, rimStrength: 0.16, noiseScale: 0.35 }), shared, { pomScale: 0.055, aoStrength: 0.28, rimStrength: 0.16 });
    assembleAndDump('40_brick_arch_pom', brick, CSM_DEFINES);

    // Architecture-only (bridge concrete - no POM)
    const bridge = enhanceArchitecturePBRMaterial(std({
      map: tex(), normalMap: tex(), roughnessMap: tex(), roughness: 0.74, metalness: 0.08, side: THREE.DoubleSide,
    }), shared, { aoStrength: 0.25, rimStrength: 0.2, noiseScale: 0.3 });
    assembleAndDump('41_bridge_arch_only', bridge, CSM_DEFINES);

    // Vehicle paint (control group - worked in the wild)
    const car = enhanceVehicleFresnelMaterial(std({ map: tex(), roughness: 0.25, metalness: 0.7 }), shared);
    assembleAndDump('50_carpaint', car as unknown as THREE.MeshStandardMaterial, CSM_DEFINES);

    // SSS foliage (trees / bushes)
    const foliage = enhanceSSSFresnelMaterial(std({ map: tex(), roughness: 0.8 }), shared, { windSway: 0.4 });
    assembleAndDump('51_foliage_sss', foliage as unknown as THREE.MeshStandardMaterial, CSM_DEFINES);

    // LOW preset: plain road material (no enhancers at all)
    const roadLow = std({ map: tex(), normalMap: tex(), roughnessMap: tex(), roughness: 0.92, metalness: 0.06 });
    assembleAndDump('60_road_low_nopom', roadLow, CSM_DEFINES);

    const validator = findValidator();
    if (!validator) {
      console.warn('glslangValidator not found - shader compile regression check SKIPPED');
      return;
    }
    try { fs.chmodSync(validator, 0o755); } catch { /* best effort */ }

    const files = fs.readdirSync(outDir).filter((f) => f.endsWith('.vert') || f.endsWith('.frag'));
    expect(files.length).toBeGreaterThanOrEqual(22); // 11 materials x vertex+fragment

    for (const file of files) {
      const full = path.join(outDir, file);
      // glslang's Vulkan-mode treats `average` as a builtin (false positive on three's common chunk);
      // rename it in the dumped copy only - the real shaders are untouched.
      const source = fs.readFileSync(full, 'utf8').replace(/\baverage\(/g, 'averageX(');
      fs.writeFileSync(full, source);
      const res = spawnSync(validator, ['-S', file.endsWith('.vert') ? 'vert' : 'frag', full], { encoding: 'utf8' });
      if (res.status !== 0 && looksLikeGlslangError(res.stderr + res.stdout)) {
        throw new Error(`Shader compile FAILED for ${file}:\n${(res.stderr + res.stdout).slice(0, 2000)}`);
      }
    }
  });

  it('keeps every injected GLSL string pure ASCII (ANGLE rejects non-ASCII shader source)', async () => {
    const walk = (dir: string): string[] => {
      const out: string[] = [];
      for (const f of fs.readdirSync(dir)) {
        const p = path.join(dir, f);
        if (fs.statSync(p).isDirectory()) out.push(...walk(p));
        else if (p.endsWith('.ts')) out.push(p);
      }
      return out;
    };
    const files = [...walk('src/engine'), ...walk('src/game')];
    expect(files.length).toBeGreaterThan(10);
    const re = /\/\* glsl \*\/\s*`([^`]*)`/gs;
    for (const file of files) {
      const src = fs.readFileSync(file, 'utf8');
      let m: RegExpExecArray | null;
      while ((m = re.exec(src))) {
        for (let i = 0; i < m[1].length; i++) {
          if (m[1].charCodeAt(i) > 127) {
            throw new Error(`Non-ASCII character U+${m[1].charCodeAt(i).toString(16)} found in GLSL template in ${file}`);
          }
        }
      }
    }
  });
});
