import * as THREE from 'three';
import { createAnalyticWaterMaterial, createPlanarWaterMaterial, SharedShaderUniforms } from './shaders';

export interface PlanarOceanSystem {
  mesh: THREE.Mesh;
  setUsePlanarReflection: (enabled: boolean) => void;
  setPlanarResolution?: (size: number) => void;
  updateUniforms: (
    sunDir: THREE.Vector3,
    sunColor: THREE.Color,
    skyTop: THREE.Color,
    skyHorizon: THREE.Color,
    nightFactor: number,
    time: number
  ) => void;
  renderWithReflection: (
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    sunDir: THREE.Vector3,
    sunColor: THREE.Color,
    skyTop: THREE.Color,
    skyHorizon: THREE.Color,
    nightFactor: number,
    time: number
  ) => void;
  dispose: () => void;
}

/**
 * Real-Time Planar Reflection + Water Caustics + Fresnel + Shoreline Surf Ocean System.
 * Uses an optimized 512x512 offscreen planar mirror camera (reflector pattern) updated every 2nd frame
 * on Medium/High/Ultra for genuine mirrored reflections of Bayview Bridge, yachts, palm trees & skyline
 * in Solara Bay water, with automatic zero-overhead fallback to analytic Fresnel+caustics on Low preset!
 */
export function createPlanarOceanSystem(
  width: number,
  depth: number,
  waterLevel: number,
  centerX: number,
  centerZ: number,
  shared: SharedShaderUniforms
): PlanarOceanSystem {
  const geo = new THREE.PlaneGeometry(width, depth, 1, 1);
  geo.rotateX(-Math.PI / 2);

  // 1. Lazy Planar Reflection Render Target (ZERO GPU VRAM allocated unless setUsePlanarReflection(true)!)
  let reflRT: THREE.WebGLRenderTarget | null = null;
  let reflSize = 256;

  const planarMat = createPlanarWaterMaterial();
  const analyticMat = createAnalyticWaterMaterial(shared);

  let usePlanar = false;
  let frameCounter = 0;
  let planarMatrixReady = false;

  const mesh = new THREE.Mesh(geo, analyticMat);
  mesh.position.set(centerX, waterLevel, centerZ);
  mesh.name = 'SolaraBayOcean';
  mesh.receiveShadow = false;
  mesh.frustumCulled = false;

  const ensureReflRT = (size = reflSize): THREE.WebGLRenderTarget | null => {
    if (reflRT && reflSize === size) return reflRT;
    if (reflRT) {
      reflRT.dispose();
      reflRT = null;
      planarMatrixReady = false;
    }
    reflSize = size;
    try {
      reflRT = new THREE.WebGLRenderTarget(size, size, {
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        format: THREE.RGBAFormat,
        depthBuffer: true,
      });
      planarMat.uniforms.tDiffuse.value = reflRT.texture;
    } catch {
      reflRT = null;
    }
    return reflRT;
  };

  // Planar mirror camera math (Three.js Reflector algorithm — mirrored across Y = waterLevel)
  const mirrorCam = new THREE.PerspectiveCamera();
  const textureMatrix = new THREE.Matrix4();
  const rotMat = new THREE.Matrix4();
  const lookTarget = new THREE.Vector3();
  const camPos = new THREE.Vector3();
  const camRot = new THREE.Matrix4();

  function computePlanarReflection(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera): void {
    if (!reflRT) return;
    camera.getWorldPosition(camPos);
    // Skip planar mirror pass if camera is submerged or extremely far from coast (x < 120)
    if (camPos.y <= waterLevel + 0.08 || camPos.x < 90) return;

    // Mirror camera position & orientation across plane y = waterLevel
    const mirrorY = 2 * waterLevel - camPos.y;
    mirrorCam.position.set(camPos.x, mirrorY, camPos.z);

    camRot.extractRotation(camera.matrixWorld);
    const lookDir = new THREE.Vector3(0, 0, -1).applyMatrix4(camRot);
    lookDir.y = -lookDir.y;
    lookTarget.copy(mirrorCam.position).add(lookDir);

    const upVec = new THREE.Vector3(0, 1, 0).applyMatrix4(camRot);
    upVec.y = -upVec.y;
    upVec.negate();
    mirrorCam.up.copy(upVec);
    mirrorCam.lookAt(lookTarget);
    mirrorCam.near = camera.near;
    mirrorCam.far = camera.far;
    mirrorCam.fov = camera.fov;
    mirrorCam.aspect = camera.aspect;
    mirrorCam.updateMatrixWorld();
    mirrorCam.projectionMatrix.copy(camera.projectionMatrix);

    // Build projective texture bias matrix
    textureMatrix.set(
      0.5, 0.0, 0.0, 0.5,
      0.0, 0.5, 0.0, 0.5,
      0.0, 0.0, 0.5, 0.5,
      0.0, 0.0, 0.0, 1.0
    );
    textureMatrix.multiply(mirrorCam.projectionMatrix);
    textureMatrix.multiply(mirrorCam.matrixWorldInverse);

    // Oblique near-plane clipping against y = waterLevel (prevents underwater seabed leaking into reflection!)
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -waterLevel - 0.05);
    plane.applyMatrix4(mirrorCam.matrixWorldInverse);
    const clipPlane = new THREE.Vector4(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const projMat = mirrorCam.projectionMatrix;
    const q = new THREE.Vector4(
      (Math.sign(clipPlane.x) + projMat.elements[8]) / projMat.elements[0],
      (Math.sign(clipPlane.y) + projMat.elements[9]) / projMat.elements[5],
      -1.0,
      (1.0 + projMat.elements[10]) / projMat.elements[14]
    );
    clipPlane.multiplyScalar(2.0 / clipPlane.dot(q));
    projMat.elements[2] = clipPlane.x;
    projMat.elements[6] = clipPlane.y;
    projMat.elements[10] = clipPlane.z + 1.0;
    projMat.elements[14] = clipPlane.w;

    void rotMat;

    // Hide ocean mesh during reflection pass so it doesn't self-occlude
    const prevVisible = mesh.visible;
    mesh.visible = false;
    const prevRT = renderer.getRenderTarget();
    const prevShadowAuto = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(reflRT);
    renderer.clear();
    renderer.render(scene, mirrorCam);
    renderer.setRenderTarget(prevRT);
    renderer.shadowMap.autoUpdate = prevShadowAuto;
    mesh.visible = prevVisible;

    planarMat.uniforms.textureMatrix.value.copy(textureMatrix);
    planarMatrixReady = true;
  }

  function updateUniforms(
    sunDir: THREE.Vector3,
    sunColor: THREE.Color,
    skyTop: THREE.Color,
    skyHorizon: THREE.Color,
    nightFactor: number,
    time: number
  ): void {
    analyticMat.uniforms.uTime.value = time;
    analyticMat.uniforms.uNightFactor.value = nightFactor;
    planarMat.uniforms.uTime.value = time;
    planarMat.uniforms.uSunDir.value.copy(sunDir);
    planarMat.uniforms.uSunColor.value.copy(sunColor);
    planarMat.uniforms.uSkyTopColor.value.copy(skyTop);
    planarMat.uniforms.uSkyHorizonColor.value.copy(skyHorizon);
    planarMat.uniforms.uNightFactor.value = nightFactor;
    // Synchronize live GPU Ripple Simulation uniforms into ocean water shaders
    if (shared.uRippleTex.value) {
      planarMat.uniforms.uRippleTex.value = shared.uRippleTex.value;
      planarMat.uniforms.uHasRippleTex.value = 1.0;
      planarMat.uniforms.uRippleCenter.value.copy(shared.uRippleCenter.value);
      planarMat.uniforms.uRippleHalfSize.value = shared.uRippleHalfSize.value;
    }
    // If no planar reflection has ever been rendered (e.g. camera inland), tell the planar
    // shader to fall back to the analytic sky reflection instead of sampling an empty target.
    planarMat.uniforms.uReflectionValid.value = usePlanar && planarMatrixReady ? 1.0 : 0.0;
  }

  return {
    mesh,
    updateUniforms,
    setUsePlanarReflection(enabled: boolean) {
      if (enabled) {
        const rt = ensureReflRT(reflSize);
        usePlanar = Boolean(rt);
      } else {
        usePlanar = false;
        planarMatrixReady = false;
        if (reflRT) {
          reflRT.dispose();
          reflRT = null;
        }
      }
      mesh.material = usePlanar ? planarMat : analyticMat;
      planarMat.uniforms.uReflectionValid.value = 0.0;
    },
    setPlanarResolution(size: number) {
      const clamped = Math.max(128, Math.min(512, Math.round(size)));
      if (clamped === reflSize) return;
      if (usePlanar) {
        ensureReflRT(clamped);
      } else {
        reflSize = clamped;
      }
    },
    renderWithReflection(renderer, scene, camera, sunDir, sunColor, skyTop, skyHorizon, nightFactor, time) {
      updateUniforms(sunDir, sunColor, skyTop, skyHorizon, nightFactor, time);

      if (!usePlanar || !reflRT) return;
      frameCounter++;
      if (!planarMatrixReady || frameCounter % 2 === 0) {
        computePlanarReflection(renderer, scene, camera);
      }
      planarMat.uniforms.uReflectionValid.value = planarMatrixReady ? 1.0 : 0.0;
    },
    dispose() {
      geo.dispose();
      planarMat.dispose();
      analyticMat.dispose();
      reflRT?.dispose();
    },
  };
}
