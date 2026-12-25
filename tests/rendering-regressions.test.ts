import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildSolaraBayWorld } from '../src/engine/worldBuilder';
import { createSharedUniforms, PlanarWaterShader, createAnalyticWaterMaterial } from '../src/engine/shaders';
import { CityAISystem } from '../src/engine/aiSystems';
import { LoadedAssets } from '../src/engine/assetLoader';
import { createPlanarOceanSystem } from '../src/engine/planarWater';
import { CSMShadowSystem } from '../src/engine/csmShadows';
import { resolveGraphicsConfig, sanitizeSettings, GraphicsPreset } from '../src/game/settings';

const ROOT = join(__dirname, '..');

function makeEmptyAssets(): LoadedAssets {
  const pbrSet = () => ({
    map: null as THREE.Texture | null,
    normalMap: null as THREE.Texture | null,
    roughnessMap: null as THREE.Texture | null,
    aoMap: null as THREE.Texture | null,
    displacementMap: null as THREE.Texture | null,
  });
  return {
    pbr: {
      roadMarked: pbrSet(),
      asphaltFresh: pbrSet(),
      pavement: pbrSet(),
      concrete: pbrSet(),
      precastWall: pbrSet(),
      redBrick: pbrSet(),
      cobblestone: pbrSet(),
      bark: pbrSet(),
      grass: pbrSet(),
    },
    facades: { curtainwall: null, storefront: null },
    decals: { asphaltDamage: null, asphaltDamageDisp: null, manhole01: null, manhole02: null },
    foliage: { oakAlpha: null, palmAlpha: null, pineAlpha: null },
    hdris: { noon: null, sunset: null, night: null, overcast: null },
    vehicles: {},
    characters: {},
    trees: {},
    weapons: {},
    models: {},
  } as unknown as LoadedAssets;
}

async function buildWorld(preset: GraphicsPreset) {
  const scene = new THREE.Scene();
  const shared = createSharedUniforms();
  const assets = makeEmptyAssets();
  const ai = new CityAISystem(scene, assets, shared);
  const settings = sanitizeSettings({ graphicsPreset: preset });
  const cfg = resolveGraphicsConfig(settings, 1.0, {
    tier: 0,
    forceDisablePostProcessing: false,
    forceDisableReflections: false,
    extraResolutionMultiplier: 1,
    statusLabel: 'OK',
  } as never);
  const world = await buildSolaraBayWorld(scene, assets, shared, ai, preset, cfg);
  return { scene, world, ai, shared };
}

describe('Rendering regressions — asset pipeline integrity', () => {
  it('every /assets/... URL referenced by the asset loader actually exists on disk (no flat-grey fallback city!)', () => {
    const src = readFileSync(join(ROOT, 'src/engine/assetLoader.ts'), 'utf8');
    const urls = [...new Set([...src.matchAll(/'(\/assets\/[^']+)'/g)].map((m) => m[1]))];
    expect(urls.length).toBeGreaterThan(30);
    const missing = urls.filter((u) => !existsSync(join(ROOT, 'public', u.slice(1))));
    expect(missing, `missing asset files: ${missing.join(', ')}`).toEqual([]);
  });
});

describe('Rendering regressions — world scene graph integrity', () => {
  it('builds a healthy scene graph on every preset (finite transforms, normals present, valid colors)', async () => {
    const presets: GraphicsPreset[] = ['minimum', 'low', 'medium', 'high'];
    for (const preset of presets) {
      const { scene, world, ai } = await buildWorld(preset);
      scene.updateMatrixWorld(true);
      let meshCount = 0;
      const problems: string[] = [];
      scene.traverse((obj) => {
        const m = obj as THREE.Mesh;
        if (!m.isMesh) return;
        meshCount++;
        const name = `${preset}:${m.name || m.parent?.name || 'anon'}`;
        if (!m.geometry) {
          problems.push(`${name} has no geometry`);
          return;
        }
        const pos = m.geometry.getAttribute('position');
        if (!pos) {
          problems.push(`${name} geometry has no position attribute`);
        } else {
          const arr = pos.array as Float32Array;
          for (let i = 0; i < arr.length; i++) {
            if (!Number.isFinite(arr[i])) {
              problems.push(`${name} position contains NaN/Inf`);
              break;
            }
          }
          if (pos.count === 0) problems.push(`${name} has zero vertices`);
        }
        if (!m.geometry.getAttribute('normal')) {
          problems.push(`${name} missing normals (would render unlit/black)`);
        }
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        for (const mat of mats) {
          if (!mat) {
            problems.push(`${name} has null material`);
            continue;
          }
          const col = (mat as THREE.MeshStandardMaterial).color;
          if (col && (!Number.isFinite(col.r) || !Number.isFinite(col.g) || !Number.isFinite(col.b))) {
            problems.push(`${name} material color is NaN`);
          }
        }
        m.updateWorldMatrix(true, false);
        const e = m.matrixWorld.elements;
        for (let i = 0; i < 16; i++) {
          if (!Number.isFinite(e[i])) {
            problems.push(`${name} matrixWorld has NaN`);
            break;
          }
        }
      });
      expect(meshCount).toBeGreaterThan(100);
      expect(problems.slice(0, 20)).toEqual([]);
      world.dispose();
      ai.dispose();
    }
  });

  it('instantiates the Solara Botanic Park canopy trees around the lake (-212, 268)', async () => {
    const { scene, world, ai } = await buildWorld('high');
    let parkTreeInstances = 0;
    const mat4 = new THREE.Matrix4();
    scene.traverse((obj) => {
      const inst = obj as THREE.InstancedMesh;
      if (!inst.isInstancedMesh) return;
      for (let i = 0; i < inst.count; i++) {
        inst.getMatrixAt(i, mat4);
        const e = mat4.elements;
        if (Math.hypot(e[12] + 212, e[14] - 268) < 40) parkTreeInstances++;
      }
    });
    expect(parkTreeInstances).toBeGreaterThanOrEqual(12);
    world.dispose();
    ai.dispose();
  });
});

describe('Rendering regressions — ocean water', () => {
  it('updates ocean shader uniforms even when the planar reflection pass never runs', () => {
    const shared = createSharedUniforms();
    const ocean = createPlanarOceanSystem(100, 100, 0, 0, 0, shared);
    const sunDir = new THREE.Vector3(0.4, 0.7, 0.35).normalize();
    const sunColor = new THREE.Color(0xfff5e0);
    const skyTop = new THREE.Color(0x1d6fd4);
    const skyHorizon = new THREE.Color(0xaad6fa);

    // Simulate the Medium-preset path: no reflection rendering at all, only updateUniforms
    ocean.updateUniforms(sunDir, sunColor, skyTop, skyHorizon, 0.4, 123.4);

    const mat = ocean.mesh.material as THREE.ShaderMaterial;
    expect(mat.uniforms.uTime.value).toBe(123.4);
    expect(mat.uniforms.uNightFactor.value).toBe(0.4);

    // Enable planar reflections but never render a mirror pass — the shader must fall back
    // to the analytic sky reflection (uReflectionValid = 0) instead of a black texture!
    ocean.setUsePlanarReflection(true);
    ocean.updateUniforms(sunDir, sunColor, skyTop, skyHorizon, 0.1, 55.5);
    const planar = ocean.mesh.material as THREE.ShaderMaterial;
    expect(planar.uniforms.uTime.value).toBe(55.5);
    expect(planar.uniforms.uReflectionValid.value).toBe(0);
    ocean.dispose();
  });

  it('planar water shader declares the uReflectionValid fallback uniform', () => {
    expect(PlanarWaterShader.uniforms.uReflectionValid).toBeDefined();
    expect(PlanarWaterShader.fragmentShader).toContain('uReflectionValid');
  });

  it('analytic water shares the global shader clock so waves always animate', () => {
    const shared = createSharedUniforms();
    const mat = createAnalyticWaterMaterial(shared);
    expect(mat.uniforms.uTime).toBe(shared.uTime);
    shared.uTime.value = 42.5;
    expect(mat.uniforms.uTime.value).toBe(42.5);
    mat.dispose();
  });
});

describe('Rendering regressions — cascaded shadow maps', () => {
  it('forces the primary sun off (no double-sun) whenever CSM is enabled, even after weather rewrites it', () => {
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.3, 1500);
    const primarySun = new THREE.DirectionalLight(0xfff5e0, 2.5);
    primarySun.castShadow = true;
    scene.add(primarySun);

    const csm = new CSMShadowSystem(scene, camera, primarySun, {
      cascades: 2,
      maxFar: 200,
      shadowMapSize: 512,
    });
    csm.setQuality('high');
    expect(csm.isEnabled()).toBe(true);

    // Simulate WeatherClimateSystem.update() rewriting the sun every frame:
    primarySun.intensity = 3.1;
    primarySun.castShadow = true;

    csm.setSunState(new THREE.Vector3(0.45, 0.72, 0.35).normalize(), new THREE.Color(0xfff2dd), 2.9);
    expect(primarySun.intensity).toBe(0);
    expect(primarySun.castShadow).toBe(false);
    csm.dispose();
  });
});
