import * as THREE from 'three';
import { SharedShaderUniforms } from './shaders';
import { DynamicReflectionSystem } from './dynamicReflection';
import { UPGRADE_DEFS, VehicleCustomState, WHEEL_FINISHES } from '../game/saveSystem';
import { createVehicleMesh, setVehiclePaintColor, setVehicleWheelFinish, VEHICLE_MAP, VehicleInstance } from './vehicles';

/**
 * Dedicated Real-Time 3D Garage Showroom Scene.
 * Renders on the single shared WebGLRenderer when the Garage/Dealership overlay is open — zero extra WebGL contexts, zero leaks!
 * Uses real-time CubeCamera + PMREM Dynamic Reflection Probe so clearcoat metallic flake paint shimmers under studio lights!
 */
export class ShowroomScene {
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public currentVehicle: VehicleInstance | null = null;
  public currentSpecId = '';

  private turntable: THREE.Group;
  private rimRing: THREE.Mesh;
  private spinAngle = 0.45;
  private autoSpin = true;
  private ownedGeos: THREE.BufferGeometry[] = [];
  private ownedMats: THREE.Material[] = [];
  private studioRefl: DynamicReflectionSystem | null = null;
  private studioClock = 0;
  private studioReflEnabled = false;
  private studioReflDirty = true;

  constructor(renderer?: THREE.WebGLRenderer, opts?: { enableDynamicReflection?: boolean }) {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x090e18);
    this.scene.fog = new THREE.Fog(0x090e18, 15, 36);

    this.camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 80);
    this.camera.position.set(5.6, 2.35, 5.8);
    this.camera.lookAt(0, 0.78, 0);

    if (renderer && opts?.enableDynamicReflection) {
      this.studioRefl = new DynamicReflectionSystem(renderer, this.scene, {
        cubeSize: 64,
        updateIntervalMs: 4000,
      });
      this.studioReflEnabled = true;
    }

    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 1.15);
    const keyLight = new THREE.DirectionalLight(0xffffff, 2.2);
    keyLight.position.set(6, 9, 6);
    const cyanRim = new THREE.PointLight(0x00d4ff, 32, 16);
    cyanRim.position.set(-4.5, 2.6, -3.5);
    const warmRim = new THREE.PointLight(0xf59e0b, 22, 14);
    warmRim.position.set(4.8, 2.2, -3.5);
    const rearFill = new THREE.PointLight(0xe2f1ff, 16, 16);
    rearFill.position.set(0, 2.1, -5.2);
    this.scene.add(hemi, keyLight, cyanRim, warmRim, rearFill);

    const floorGeo = new THREE.CylinderGeometry(4.2, 4.5, 0.28, 40);
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x111827,
      metalness: 0.55,
      roughness: 0.35,
    });
    this.ownedGeos.push(floorGeo);
    this.ownedMats.push(floorMat);
    this.turntable = new THREE.Group();
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.position.y = -0.14;
    this.turntable.add(floor);

    const ringGeo = new THREE.TorusGeometry(3.85, 0.045, 8, 48);
    ringGeo.rotateX(Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0x00d4ff });
    this.ownedGeos.push(ringGeo);
    this.ownedMats.push(ringMat);
    this.rimRing = new THREE.Mesh(ringGeo, ringMat);
    this.rimRing.position.y = 0.02;
    this.turntable.add(this.rimRing);

    const wallGeo = new THREE.BoxGeometry(18, 0.3, 18);
    const wallMat = new THREE.MeshStandardMaterial({ color: 0x0b1120, roughness: 0.85 });
    this.ownedGeos.push(wallGeo);
    this.ownedMats.push(wallMat);
    const baseFloor = new THREE.Mesh(wallGeo, wallMat);
    baseFloor.position.y = -0.28;
    this.scene.add(baseFloor, this.turntable);
  }

  public showVehicle(
    specId: string,
    custom: VehicleCustomState | undefined,
    shaderUniforms: SharedShaderUniforms
  ): void {
    if (this.currentVehicle) {
      this.turntable.remove(this.currentVehicle.group);
      this.currentVehicle.dispose();
      this.currentVehicle = null;
    }
    const baseSpec = VEHICLE_MAP[specId] ?? VEHICLE_MAP.veloce_gt;
    const colorHex = custom?.paintHex ?? baseSpec.color;
    const spec = { ...baseSpec, color: colorHex };
    const inst = createVehicleMesh(spec, shaderUniforms, true);
    inst.pos.set(0, 0.04, 0);
    inst.group.position.set(0, 0.04, 0);
    inst.group.rotation.y = 0;

    if (custom) {
      setVehiclePaintColor(inst, custom.paintHex);
      const wf = WHEEL_FINISHES.find((w) => w.id === custom.wheelFinish);
      if (wf) setVehicleWheelFinish(inst, wf.hex);
    }
    this.currentVehicle = inst;
    this.currentSpecId = specId;
    this.turntable.add(inst.group);
    this.studioReflDirty = true;
  }

  public updateCustomization(custom: VehicleCustomState): void {
    if (!this.currentVehicle) return;
    setVehiclePaintColor(this.currentVehicle, custom.paintHex);
    const wf = WHEEL_FINISHES.find((w) => w.id === custom.wheelFinish);
    if (wf) setVehicleWheelFinish(this.currentVehicle, wf.hex);

    const totalUpgrades =
      custom.upgrades.engine + custom.upgrades.tires + custom.upgrades.suspension + custom.upgrades.nitro;
    const ringColor = totalUpgrades >= 8 ? 0xfacc15 : totalUpgrades >= 4 ? 0xf97316 : 0x00d4ff;
    (this.rimRing.material as THREE.MeshBasicMaterial).color.setHex(ringColor);
  }

  public orbitDelta(dx: number): void {
    this.spinAngle += dx * 0.01;
    this.autoSpin = false;
  }

  public resetAutoSpin(): void {
    this.autoSpin = true;
  }

  public getEffectiveStats(
    specId: string,
    custom: VehicleCustomState
  ): {
    maxSpeed: number;
    accel: number;
    handling: number;
    braking: number;
    driftFactor: number;
  } {
    const spec = VEHICLE_MAP[specId] ?? VEHICLE_MAP.veloce_gt;
    const u = custom.upgrades;
    const engineDef = UPGRADE_DEFS.find((d) => d.key === 'engine');
    const tiresDef = UPGRADE_DEFS.find((d) => d.key === 'tires');
    const suspDef = UPGRADE_DEFS.find((d) => d.key === 'suspension');
    const e = u.engine * (engineDef ? 9 : 8);
    const t = u.tires * (tiresDef ? 9 : 9);
    const s = u.suspension * (suspDef ? 8 : 8);
    const n = u.nitro * 6;
    return {
      maxSpeed: Math.min(100, Math.round(spec.maxSpeed + e * 0.6 + n * 0.4)),
      accel: Math.min(100, Math.round(spec.accel + e * 0.7 + s * 0.3)),
      handling: Math.min(100, Math.round(spec.handling + t * 0.6 + s * 0.45)),
      braking: Math.min(100, Math.round(spec.braking + t * 0.85)),
      driftFactor: Math.min(100, Math.round(spec.driftFactor + t * 0.4 + n * 0.35)),
    };
  }

  public setQuality(quality: 'off' | 'low' | 'medium' | 'high' | 'ultra'): void {
    const wantRefl = quality === 'high' || quality === 'ultra';
    this.studioReflEnabled = wantRefl && Boolean(this.studioRefl);
    if (this.studioRefl) {
      this.studioRefl.setQuality(wantRefl ? (quality as 'high' | 'ultra') : 'off');
    }
  }

  public updateAndRender(renderer: THREE.WebGLRenderer, dt: number, aspect: number): void {
    this.camera.aspect = Math.max(0.4, aspect);
    this.camera.updateProjectionMatrix();
    if (this.autoSpin) this.spinAngle += dt * 0.42;
    this.turntable.rotation.y = this.spinAngle;
    this.studioClock += dt * 1000;
    if (this.studioRefl && this.studioReflEnabled && this.studioReflDirty) {
      const hidden: THREE.Object3D[] = this.currentVehicle ? [this.currentVehicle.group] : [];
      if (this.studioRefl.update(this.studioClock, new THREE.Vector3(0, 0.85, 0), hidden, true)) {
        this.studioReflDirty = false;
      }
    }
    renderer.render(this.scene, this.camera);
  }

  public dispose(): void {
    if (this.currentVehicle) {
      this.turntable.remove(this.currentVehicle.group);
      this.currentVehicle.dispose();
      this.currentVehicle = null;
    }
    this.studioRefl?.dispose();
    this.studioRefl = null;
    for (const g of this.ownedGeos) g.dispose();
    this.ownedGeos = [];
    for (const m of this.ownedMats) m.dispose();
    this.ownedMats = [];
  }
}
