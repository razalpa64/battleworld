import * as THREE from 'three';
import { PerObjectMotionBlurShader } from './shaders';

export interface VelocityObjectEntry {
  object: THREE.Object3D;
  velocity: THREE.Vector3; // world-space linear velocity m/s
  angularSpeed?: number;  // optional spin/drift boost
  speedBoost?: number;    // extra screen blur multiplier (e.g. drifting, nitro, swinging bat)
  radius?: number;        // approximate world-space bounding radius for velocity proxy
  heightOffset?: number;  // vertical center offset above object origin
}

/**
 * Per-Object Velocity-Buffer Motion Blur System.
 *
 * True per-object motion blur (NOT just camera blur!):
 * - Tracks individual moving dynamic objects (player car, traffic cars, drifting/burnout cars,
 *   spinning wheels, sprinting character, swinging melee weapon, speeding projectiles).
 * - Projects each dynamic object's world-space velocity vector into exact 2D screen-space UV velocity.
 * - Renders a clean, low-overhead half-resolution Velocity Buffer RT where static background is
 *   neutral (0.5, 0.5) and each fast-moving object paints its exact directional velocity vector!
 * - Feed directly into `PerObjectMotionBlurShader` inside `AAAPostPipeline` so moving vehicles,
 *   drifting tires, swinging weapons, and speeding bullets get crisp directional per-object blur
 *   while the sunlit buildings, cliffs, and horizon remain tack-sharp!
 */
export class PerObjectMotionBlurSystem {
  private renderer: THREE.WebGLRenderer;
  private width = 640;
  private height = 360;
  private velocityRT: THREE.WebGLRenderTarget | null = null;
  private velocityScene: THREE.Scene;
  private velocityCamera: THREE.OrthographicCamera;

  // Reusable instanced/screen-aligned velocity stamp pool
  private maxStamps = 24;
  private stampGeo: THREE.PlaneGeometry;
  private stampMat: THREE.ShaderMaterial;
  private stampMesh: THREE.InstancedMesh;

  // Per-object directional motion blur composite pass
  private blitScene: THREE.Scene;
  private blitCam: THREE.OrthographicCamera;
  private blitGeo: THREE.PlaneGeometry;
  private blitMat: THREE.ShaderMaterial;

  private enabled = false;
  private strength = 1.0;
  private activeObjectCount = 0;
  private _prevClearColor = new THREE.Color();
  private _neutralColor = new THREE.Color(0.5, 0.5, 0.5);

  private _worldPos = new THREE.Vector3();
  private _projPos = new THREE.Vector3();
  private _projNext = new THREE.Vector3();
  private _mat4 = new THREE.Matrix4();
  private _quat = new THREE.Quaternion();
  private _scale = new THREE.Vector3();
  private _pos2d = new THREE.Vector3();

  constructor(renderer: THREE.WebGLRenderer) {
    this.renderer = renderer;
    // Lazy velocityRT allocation: ZERO GPU VRAM used unless per-object motion blur is explicitly enabled!

    this.velocityScene = new THREE.Scene();
    this.velocityCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    this.stampGeo = new THREE.PlaneGeometry(1, 1);
    this.stampMat = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      transparent: true,
      blending: THREE.NormalBlending,
      vertexShader: /* glsl */ `
        attribute vec4 aVelStamp; // xy = screen UV velocity (-1..1), z = opacity, w = unused
        varying vec2 vUv;
        varying vec4 vStamp;
        void main() {
          vUv = uv;
          vStamp = aVelStamp;
          gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        varying vec4 vStamp;
        void main() {
          // Soft elliptical silhouette matching moving vehicle/character/weapon footprint
          vec2 p = (vUv - 0.5) * 2.0;
          float r2 = dot(p, p);
          if (r2 > 1.0) discard;
          float alpha = smoothstep(1.0, 0.25, r2) * vStamp.z;
          vec2 encoded = clamp(vStamp.xy * 0.5 + 0.5, 0.01, 0.99);
          gl_FragColor = vec4(encoded, 0.5, alpha);
        }
      `,
    });

    // Attach custom instanced attribute
    const stampBuf = new Float32Array(this.maxStamps * 4);
    this.stampGeo.setAttribute('aVelStamp', new THREE.InstancedBufferAttribute(stampBuf, 4));

    this.stampMesh = new THREE.InstancedMesh(this.stampGeo, this.stampMat, this.maxStamps);
    this.stampMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.stampMesh.frustumCulled = false;
    this.velocityScene.add(this.stampMesh);

    // Composite pass using PerObjectMotionBlurShader
    this.blitScene = new THREE.Scene();
    this.blitCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.blitGeo = new THREE.PlaneGeometry(2, 2);
    this.blitMat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.clone(PerObjectMotionBlurShader.uniforms),
      vertexShader: PerObjectMotionBlurShader.vertexShader,
      fragmentShader: PerObjectMotionBlurShader.fragmentShader,
      depthTest: false,
      depthWrite: false,
    });
    this.blitScene.add(new THREE.Mesh(this.blitGeo, this.blitMat));
  }

  private ensureVelocityRT(): THREE.WebGLRenderTarget {
    if (!this.velocityRT) {
      this.initTargets(this.width, this.height);
    }
    return this.velocityRT!;
  }

  private releaseVelocityRT(): void {
    if (this.velocityRT) {
      this.velocityRT.dispose();
      this.velocityRT = null;
    }
  }

  private initTargets(w: number, h: number): void {
    this.width = Math.max(256, Math.floor(w * 0.5));
    this.height = Math.max(180, Math.floor(h * 0.5));
    this.velocityRT = new THREE.WebGLRenderTarget(this.width, this.height, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      stencilBuffer: false,
    });
  }

  public resize(width: number, height: number): void {
    this.width = Math.max(256, Math.floor(width * 0.5));
    this.height = Math.max(180, Math.floor(height * 0.5));
    if (this.velocityRT) {
      this.velocityRT.setSize(this.width, this.height);
    }
  }

  public setEnabled(enabled: boolean, strength = 1.0): void {
    this.enabled = enabled;
    this.strength = strength;
    if (enabled) {
      this.ensureVelocityRT();
    } else {
      this.activeObjectCount = 0;
      this.releaseVelocityRT();
    }
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public getStrength(): number {
    return this.strength;
  }

  public getVelocityTexture(): THREE.Texture | null {
    return this.velocityRT ? this.velocityRT.texture : null;
  }

  public getActiveObjectCount(): number {
    return this.activeObjectCount;
  }

  /**
   * Renders the per-object velocity buffer for all active dynamic moving objects in the current frame.
   */
  public renderVelocityBuffer(
    camera: THREE.PerspectiveCamera,
    entries: VelocityObjectEntry[],
    dt: number
  ): boolean {
    this.activeObjectCount = 0;
    if (!this.enabled || entries.length === 0) return false;

    const safeDt = Math.min(Math.max(dt, 1 / 240), 1 / 25);
    const aspect = this.width / Math.max(this.height, 1);
    const stampAttr = this.stampGeo.getAttribute('aVelStamp') as THREE.InstancedBufferAttribute;
    const stampArr = stampAttr.array as Float32Array;
    let count = 0;

    camera.updateMatrixWorld();

    for (let i = 0; i < entries.length && count < this.maxStamps; i++) {
      const e = entries[i];
      if (!e.object || !e.object.visible) continue;

      const linSpeed = e.velocity.length();
      const angBoost = (e.angularSpeed ?? 0) * 0.25;
      const extraBoost = e.speedBoost ?? 1.0;
      const effSpeed = Math.max(linSpeed, angBoost);
      if (effSpeed < 1.8) continue;

      e.object.updateWorldMatrix(true, false);
      const hOff = e.heightOffset ?? 0.85;
      this._worldPos.set(0, hOff, 0).applyMatrix4(e.object.matrixWorld);

      // Project current position and 1-frame-ahead displaced position to get exact screen-space velocity!
      this._projPos.copy(this._worldPos).project(camera);
      if (this._projPos.z < -1 || this._projPos.z > 1) continue;
      if (Math.abs(this._projPos.x) > 1.35 || Math.abs(this._projPos.y) > 1.35) continue;

      const worldVel = e.velocity;
      this._projNext
        .set(
          this._worldPos.x + worldVel.x * safeDt * 1.45,
          this._worldPos.y + worldVel.y * safeDt * 1.45,
          this._worldPos.z + worldVel.z * safeDt * 1.45
        )
        .project(camera);

      // Convert NDC delta to UV velocity scaled cleanly for dramatic yet natural per-object motion blur
      const vx = (this._projNext.x - this._projPos.x) * 0.5 * aspect * extraBoost;
      const vy = (this._projNext.y - this._projPos.y) * 0.5 * extraBoost;
      const vMag = Math.hypot(vx, vy);
      if (vMag < 0.002) continue;

      const clampedScale = vMag > 1.6 ? 1.6 / vMag : 1.0;
      const ux = this._projPos.x;
      const uy = this._projPos.y;

      // Compute screen-space footprint size from world radius & camera distance
      const dist = Math.max(2.0, camera.position.distanceTo(this._worldPos));
      const radius = e.radius ?? 1.85;
      const fovScale = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
      const ndcHalfW = Math.min(0.48, (radius * 1.15) / (dist * fovScale * aspect));
      const ndcHalfH = Math.min(0.48, (radius * 0.95) / (dist * fovScale));

      // Expand stamp slightly along motion direction so trails stay covered
      const blurLen = Math.min(0.32, vMag * 0.38);
      const stampW = (ndcHalfW * 2 + blurLen * 2.0) * 0.5;
      const stampH = (ndcHalfH * 2 + blurLen * 1.4) * 0.5;

      this._pos2d.set(
        ux + Math.sign(vx) * blurLen * 0.25,
        uy + Math.sign(vy) * blurLen * 0.25,
        0
      );
      this._quat.identity();
      this._scale.set(Math.max(0.02, stampW), Math.max(0.02, stampH), 1);
      this._mat4.compose(this._pos2d, this._quat, this._scale);
      this.stampMesh.setMatrixAt(count, this._mat4);

      const opacity = Math.min(0.95, 0.55 + Math.min(0.45, effSpeed * 0.025));
      stampArr[count * 4 + 0] = vx * clampedScale;
      stampArr[count * 4 + 1] = vy * clampedScale;
      stampArr[count * 4 + 2] = opacity;
      stampArr[count * 4 + 3] = 1.0;
      count++;
    }

    this.activeObjectCount = count;
    if (count === 0) return false;

    const rt = this.ensureVelocityRT();
    this.stampMesh.count = count;
    this.stampMesh.instanceMatrix.needsUpdate = true;
    stampAttr.needsUpdate = true;

    const prevTarget = this.renderer.getRenderTarget();
    this.renderer.getClearColor(this._prevClearColor);
    const prevAlpha = this.renderer.getClearAlpha();

    this.renderer.setRenderTarget(rt);
    // Clear to neutral velocity (0.5, 0.5 -> zero blur)
    this.renderer.setClearColor(this._neutralColor, 1.0);
    this.renderer.clear(true, false, false);
    this.renderer.render(this.velocityScene, this.velocityCamera);

    this.renderer.setClearColor(this._prevClearColor, prevAlpha);
    this.renderer.setRenderTarget(prevTarget);
    return true;
  }

  /**
   * Applies the directional per-object motion blur shader from `inputRT` into `outputRT`.
   */
  public applyToRenderTarget(
    renderer: THREE.WebGLRenderer,
    inputRT: THREE.WebGLRenderTarget,
    outputRT: THREE.WebGLRenderTarget
  ): void {
    if (!this.enabled || this.activeObjectCount === 0 || !this.velocityRT) return;

    this.blitMat.uniforms.tDiffuse.value = inputRT.texture;
    this.blitMat.uniforms.tVelocity.value = this.velocityRT.texture;
    this.blitMat.uniforms.uMotionBlurStrength.value = 0.34 * this.strength;
    this.blitMat.uniforms.uMaxRadiusUv.value = 0.032 * this.strength;

    const prevTarget = renderer.getRenderTarget();
    const prevTone = renderer.toneMapping;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.setRenderTarget(outputRT);
    renderer.clear(true, false, false);
    renderer.render(this.blitScene, this.blitCam);
    renderer.toneMapping = prevTone;
    renderer.setRenderTarget(prevTarget);
  }

  public dispose(): void {
    this.releaseVelocityRT();
    this.stampGeo.dispose();
    this.stampMat.dispose();
    this.blitGeo.dispose();
    this.blitMat.dispose();
  }
}
