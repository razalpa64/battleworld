import * as THREE from 'three';
import {
  BloomEffect,
  EffectComposer,
  EffectPass,
  GodRaysEffect,
  NormalPass,
  RenderPass,
  SMAAEffect,
  SSAOEffect,
  ToneMappingEffect,
  ToneMappingMode,
  VignetteEffect,
} from 'postprocessing';
import { AISystem, createAISystem } from '../engine/aiSystems';
import { ensureVehicleGLB, loadCustomGLBFile, LoadedAssets, preloadAllAssets } from '../engine/assetLoader';
import { inferEngineProfile, SoundEngine } from '../engine/audio';
import { createMissionController, MissionController, MissionId, MissionSnapshot } from '../engine/missions';
import { PhysicsWorld, TransmissionMode, VehicleTelemetry } from '../engine/physicsWorld';
import { createPlayerCharacter, PlayerCharacter, stepPlayerOnFoot } from '../engine/playerController';
import { createSharedUniforms } from '../engine/shaders';
import {
  applyVehicleDamage,
  createVehicleMesh,
  normalizeAndApplyCustomGLB,
  setVehicleAssetsRef,
  setVehiclePaintColor,
  syncVehicleToRapier,
  updateVehicleVisualLights,
  VEHICLE_SPECS,
  VehicleInstance,
} from '../engine/vehicles';
import { createVFXSystem, VFXSystem } from '../engine/vfxSystem';
import { getWeaponSpec, WEAPON_SPECS, WeaponId } from '../engine/weapons';
import { createWeatherSystem, SeasonMode, WeatherMode, WeatherSystem } from '../engine/weatherClimate';
import { buildWorld, WorldObjects } from '../engine/worldBuilder';
import {
  getDriveHeight,
  getRegionAt,
  getRegionDisplayName,
  LANDMARKS,
  queryRoadAt,
  ROAD_NODES,
  ROAD_SEGMENTS,
  SERVICE_STATIONS,
} from '../engine/worldData';

export type GraphicsPreset = 'low' | 'medium' | 'high';
export type SpeedUnit = 'kmh' | 'mph';
export type CameraMode = 'Chase' | 'Cockpit' | 'Hood' | 'Cinematic';
const CAMERA_MODES: CameraMode[] = ['Chase', 'Cockpit', 'Hood', 'Cinematic'];

export interface HudState {
  inCar: boolean;
  vehicleName: string;
  speedKmh: number;
  speedDisplay: number;
  speedUnit: SpeedUnit;
  rpm: number;
  redlineRpm: number;
  gearLabel: string;
  transmission: TransmissionMode;
  fuel: number;
  damage: number;
  nitro: number;
  indicatorState: -1 | 0 | 1;
  highBeam: boolean;
  regionName: string;
  wantedStars: number;
  cooldownPct: number;
  cash: number;
  score: number;
  combo: number;
  weather: WeatherMode;
  timeLabel: string;
  season: SeasonMode;
  festival: boolean;
  cameraMode: CameraMode;
  graphicsPreset: GraphicsPreset;
  mission: MissionSnapshot;
  nearbyVehicleName: string | null;
  toast: string | null;
  fps: number;
  paused: boolean;
}

export class ApexGame {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private composer: EffectComposer | null = null;
  private renderPass: RenderPass | null = null;
  private normalPass: NormalPass | null = null;
  private mainEffectPass: EffectPass | null = null;
  private bloomEffect: BloomEffect | null = null;
  private toneMappingEffect: ToneMappingEffect | null = null;
  private smaaEffect: SMAAEffect | null = null;
  private ssaoEffect: SSAOEffect | null = null;
  private godRaysEffect: GodRaysEffect | null = null;

  private shared = createSharedUniforms();
  private assets!: LoadedAssets;
  private physics = new PhysicsWorld();
  private world!: WorldObjects;
  private weather!: WeatherSystem;
  private playerChar!: PlayerCharacter;
  private heroVehicles: VehicleInstance[] = [];
  private activeVehicle: VehicleInstance | null = null;
  private ai!: AISystem;
  private missions!: MissionController;
  public audio = new SoundEngine();

  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private vfx!: VFXSystem;
  private prevGearForVfx = 1;
  private cameraShake = 0;
  private damageSmokeTimer = 0;
  private autoClimateTimer = 0;
  private autoClimateIdx = 0;
  public autoClimateCycle = true;

  private keys = new Set<string>();
  private touchControls = { throttle: 0, steer: 0, boost: false, handbrake: false };
  private cameraModeIdx = 0;
  private camYaw = 0;
  private camPitch = 0.16;
  private camLookPos = new THREE.Vector3();
  private isDragging = false;

  public graphicsPreset: GraphicsPreset = 'high';
  public speedUnit: SpeedUnit = 'kmh';
  public trafficDensity = 20;
  public paused = false;

  private wantedStars = 0;
  private wantedCooldown = 0;
  private cash = 2500;
  private score = 0;
  private combo = 1;
  private comboTimer = 0;
  private toastText: string | null = null;
  private toastTimer = 0;
  private shiftUpPending = false;
  private shiftDownPending = false;
  private lastTelemetry: VehicleTelemetry | null = null;
  private serviceCooldown = 0;
  private fireCooldown = 0;
  private playerHp = 100;
  private punchCombo = 0;
  private isAiming = false;
  private leftMouseDown = false;
  private crosshairEl: HTMLElement | null = null;
  private crosshairFlashTimer = 0;
  private readonly tmpAimDir = new THREE.Vector3();
  private readonly tmpMuzzlePos = new THREE.Vector3();

  private lastFrameMs = performance.now();
  private elapsedTime = 0;
  private fpsFrames = 0;
  private fpsClock = 0;
  private currentFps = 60;
  private hudTimer = 0;
  private minimapTimer = 0;
  private readonly tmpChassisPos = new THREE.Vector3();
  private readonly tmpChassisQuat = new THREE.Quaternion();
  private readonly tmpChassisVel = new THREE.Vector3();
  private readonly tmpDesiredCam = new THREE.Vector3();
  private readonly tmpLookTarget = new THREE.Vector3();
  private readonly tmpEyeLocal = new THREE.Vector3();
  private readonly tmpLookLocal = new THREE.Vector3();
  private readonly tmpVfxPos = new THREE.Vector3();
  private readonly tmpVfxDir = new THREE.Vector3();
  private readonly tmpZeroVel = new THREE.Vector3();
  private vignetteEffect: VignetteEffect | null = null;
  private dprCap = 1.25;
  private dynamicDpr = 1.25;
  private fpsGovTimer = 0;
  private animFrameId = 0;
  private ready = false;
  private onHudUpdate: (hud: HudState) => void;
  private onPauseToggle?: (paused: boolean) => void;
  private minimapCanvas: HTMLCanvasElement | null = null;

  constructor(
    container: HTMLElement,
    onHudUpdate: (hud: HudState) => void,
    minimapCanvas: HTMLCanvasElement | null,
    onPauseToggle?: (paused: boolean) => void
  ) {
    this.container = container;
    this.onHudUpdate = onHudUpdate;
    this.minimapCanvas = minimapCanvas;
    this.onPauseToggle = onPauseToggle;

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.25));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.domElement.tabIndex = 0;
    this.renderer.domElement.style.outline = 'none';
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(
      62,
      container.clientWidth / container.clientHeight,
      0.22,
      5600
    );

    this.hemiLight = new THREE.HemisphereLight(0x7cb8ff, 0x363029, 0.56);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff2d6, 2.35);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 220;
    const d = 62;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.00035;
    this.sunLight.shadow.normalBias = 0.028;
    this.scene.add(this.sunLight, this.sunLight.target);
  }

  private rebuildPostProcessing(preset: GraphicsPreset): void {
    // LOW & MEDIUM render directly through native WebGL2 MSAA + ACES Filmic (~2.5-3x faster on laptops!)
    // HIGH enables EffectComposer (Bloom + SSAO + GodRays + SMAA + Vignette + ACES Filmic).
    if (preset !== 'high') {
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = preset === 'low' ? 0.84 : 0.86;
      return;
    }

    if (!this.composer) {
      this.composer = new EffectComposer(this.renderer, { frameBufferType: THREE.HalfFloatType });
      this.renderPass = new RenderPass(this.scene, this.camera);
      this.bloomEffect = new BloomEffect({
        mipmapBlur: true,
        luminanceThreshold: 1.95,
        luminanceSmoothing: 0.25,
        intensity: 0.36,
      });
      this.smaaEffect = new SMAAEffect();
      this.vignetteEffect = new VignetteEffect({ offset: 0.28, darkness: 0.32 });
      this.toneMappingEffect = new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC });
    }

    this.renderer.toneMapping = THREE.NoToneMapping;
    this.composer.removeAllPasses();
    this.composer.addPass(this.renderPass!);

    this.bloomEffect!.intensity = preset === 'high' ? 0.46 : 0.36;

    // Skip God Rays on MEDIUM preset for 40–60 FPS on laptops; keep Bloom + SMAA + ACES Filmic!
    // On HIGH, enable lean half-res God Rays + SSAO.
    if (preset === 'high') {
      if (!this.godRaysEffect && this.weather?.sunMesh) {
        this.godRaysEffect = new GodRaysEffect(this.camera, this.weather.sunMesh, {
          resolutionScale: 0.35,
          density: 0.62,
          decay: 0.92,
          weight: 0.08,
          exposure: 0.16,
          samples: 16,
          clampMax: 0.72,
        });
      }
      if (!this.normalPass) {
        this.normalPass = new NormalPass(this.scene, this.camera);
      }
      this.composer.addPass(this.normalPass);

      if (!this.ssaoEffect) {
        this.ssaoEffect = new SSAOEffect(this.camera, this.normalPass.texture, {
          intensity: 1.25,
          radius: 0.26,
          bias: 0.025,
          samples: 8,
          rings: 2,
          resolutionScale: 0.5,
          luminanceInfluence: 0.65,
        });
      }

      const effects = [
        this.ssaoEffect,
        ...(this.godRaysEffect ? [this.godRaysEffect] : []),
        this.bloomEffect!,
        this.smaaEffect!,
        this.vignetteEffect!,
        this.toneMappingEffect!,
      ];
      this.mainEffectPass = new EffectPass(this.camera, ...effects);
    } else {
      this.mainEffectPass = new EffectPass(
        this.camera,
        this.bloomEffect!,
        this.smaaEffect!,
        this.vignetteEffect!,
        this.toneMappingEffect!
      );
    }
    this.composer.addPass(this.mainEffectPass);
  }

  async init(onProgress?: (pct: number, status: string) => void): Promise<void> {
    this.assets = await preloadAllAssets(onProgress);
    setVehicleAssetsRef(this.assets);

    await this.physics.init([]);
    this.world = buildWorld(this.scene, this.shared, this.assets, this.physics);
    this.physics.registerBuildings(this.world.colliders);
    this.weather = createWeatherSystem(this.scene, this.shared, this.world, this.assets);
    this.playerChar = createPlayerCharacter(this.shared, this.assets);
    this.scene.add(this.playerChar.group);

    // Hero Spawn Vehicle on Downtown Grand Boulevard (all 11 GLB vehicles available in Garage!)
    const showcaseOffsets: [number, number, number, number][] = [
      [0, -60, -110, 0.0], // Ferrari 458 Italia
    ];
    for (const [specIdx, sx, sz, heading] of showcaseOffsets) {
      const car = createVehicleMesh(VEHICLE_SPECS[specIdx], this.shared, true);
      car.pos.set(sx, getDriveHeight(sx, sz), sz);
      car.heading = heading;
      car.group.position.copy(car.pos);
      car.group.rotation.y = heading;
      this.scene.add(car.group);
      this.heroVehicles.push(car);
    }

    this.ai = createAISystem(this.scene, this.shared, this.assets, this.physics);
    this.missions = createMissionController(this.scene, this.shared);
    this.vfx = createVFXSystem(this.scene);

    this.enterVehicle(this.heroVehicles[0]);
    this.snapCameraToTarget(this.heroVehicles[0].pos, this.heroVehicles[0].heading);
    const gl = this.renderer.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const glRenderer = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '') : '';
    this.isSwiftShader = /swiftshader/i.test(glRenderer);
    this.setGraphicsPreset(this.isSwiftShader ? 'low' : 'medium');
    // Pre-compile all WebGL2 shaders once during load so the first drive has zero micro-stutters!
    try {
      this.renderer.compile(this.scene, this.camera);
    } catch {
      /* ignore */
    }
    this.showToast('WASD Drive · Space Drift · C Cam · Esc Menu');

    this.bindEvents();
    this.ready = true;
    this.lastFrameMs = performance.now();
    this.animFrameId = requestAnimationFrame(this.loop);
  }

  public setPaused(p: boolean): void {
    this.paused = p;
    this.onPauseToggle?.(p);
  }

  public setGraphicsPreset(preset: GraphicsPreset): void {
    this.graphicsPreset = preset;
    if (preset === 'low') {
      this.dprCap = this.isSwiftShader ? 0.78 : 1.0;
      this.dynamicDpr = this.dprCap;
      this.renderer.setPixelRatio(this.dynamicDpr);
      this.renderer.shadowMap.enabled = false;
      this.sunLight.castShadow = false;
      this.weather?.setParticleScale(0.5);
      this.weather?.setIblEnabled(true); // keep crisp clearcoat reflections even on Low!
      this.vfx?.setQualityScale(0.5);
      this.trafficDensity = 10;
    } else if (preset === 'medium') {
      this.dprCap = Math.min(window.devicePixelRatio, 1.25);
      this.dynamicDpr = this.dprCap;
      this.renderer.setPixelRatio(this.dynamicDpr);
      this.renderer.shadowMap.enabled = true;
      this.sunLight.castShadow = true;
      this.sunLight.shadow.mapSize.set(1024, 1024);
      this.sunLight.shadow.map?.dispose();
      this.sunLight.shadow.map = null;
      this.weather?.setParticleScale(0.65);
      this.weather?.setIblEnabled(true);
      this.vfx?.setQualityScale(0.75);
      this.trafficDensity = 16;
    } else {
      this.dprCap = Math.min(window.devicePixelRatio, 1.5);
      this.dynamicDpr = this.dprCap;
      this.renderer.setPixelRatio(this.dynamicDpr);
      this.renderer.shadowMap.enabled = true;
      this.sunLight.castShadow = true;
      this.sunLight.shadow.mapSize.set(2048, 2048);
      this.sunLight.shadow.map?.dispose();
      this.sunLight.shadow.map = null;
      this.weather?.setParticleScale(1.0);
      this.weather?.setIblEnabled(true);
      this.vfx?.setQualityScale(1.0);
      this.trafficDensity = 22;
    }
    this.rebuildPostProcessing(preset);
    this.handleResize();
  }

  public setTransmission(mode: TransmissionMode): void {
    this.physics.transmission = mode;
    this.showToast(`Transmission: ${mode.toUpperCase()}`);
  }

  public setSpeedUnit(unit: SpeedUnit): void {
    this.speedUnit = unit;
  }

  public repaintActiveVehicle(hex: number): void {
    if (!this.activeVehicle) return;
    setVehiclePaintColor(this.activeVehicle, hex);
    this.showToast('Custom paint applied!');
  }

  public async importCustomVehicleGLB(file: File): Promise<void> {
    if (!this.activeVehicle) this.enterVehicle(this.heroVehicles[0]);
    if (!this.activeVehicle) return;
    const customGroup = await loadCustomGLBFile(file);
    normalizeAndApplyCustomGLB(this.activeVehicle, customGroup);
    this.activeVehicle.spec = {
      ...this.activeVehicle.spec,
      name: file.name.replace(/\.(glb|gltf)$/i, ''),
    };
    this.showToast(`Imported custom model: ${this.activeVehicle.spec.name}`);
  }

  private showToast(msg: string): void {
    this.toastText = msg;
    this.toastTimer = 3.8;
  }

  private handlePointerDown = (e: PointerEvent): void => {
    this.renderer.domElement.focus({ preventScroll: true });
    this.audio.init();
    if (this.paused) return;

    if (e.button === 2) {
      this.isAiming = true;
      this.isDragging = true;
      return;
    }
    if (e.button === 1) {
      e.preventDefault();
      this.performCombatAction(true); // Middle-click = Heavy Kick!
      return;
    }
    if (e.button === 0) {
      this.leftMouseDown = true;
      this.isDragging = true;
      if (!this.activeVehicle) {
        this.performCombatAction(false); // Left-click = Shoot / Punch combo!
        if (document.pointerLockElement !== this.renderer.domElement && this.renderer.domElement.requestPointerLock) {
          try {
            this.renderer.domElement.requestPointerLock();
          } catch {
            /* graceful drag fallback */
          }
        }
      }
    }
  };

  private handlePointerUp = (e: PointerEvent): void => {
    if (e.button === 2) this.isAiming = false;
    if (e.button === 0) this.leftMouseDown = false;
    this.isDragging = this.isAiming || this.leftMouseDown;
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (this.paused) return;
    const locked = document.pointerLockElement === this.renderer.domElement;
    if (!locked && !this.isDragging) return;
    const sens = this.isAiming ? 0.0028 : 0.0046;
    this.camYaw -= e.movementX * sens;
    this.camPitch = Math.max(-0.32, Math.min(1.12, this.camPitch + e.movementY * sens * 0.85));
  };

  private handleWheel = (e: WheelEvent): void => {
    if (this.paused || this.activeVehicle) return;
    const idx = WEAPON_SPECS.findIndex((w) => w.id === this.playerChar.weaponId);
    const nextIdx = (idx + (e.deltaY > 0 ? 1 : -1) + WEAPON_SPECS.length) % WEAPON_SPECS.length;
    const spec = WEAPON_SPECS[nextIdx];
    this.playerChar.setWeapon(spec.id);
    this.showToast(`[${spec.slot}] ${spec.name}`);
  };

  private handleContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  private bindEvents(): void {
    this.crosshairEl = document.getElementById('crosshair');
    window.addEventListener('keydown', this.handleKeyDown, { capture: true });
    window.addEventListener('keyup', this.handleKeyUp, { capture: true });
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('blur', this.clearKeys);
    document.addEventListener('visibilitychange', this.clearKeys);
    this.renderer.domElement.addEventListener('pointerdown', this.handlePointerDown);
    this.renderer.domElement.addEventListener('contextmenu', this.handleContextMenu);
    this.renderer.domElement.addEventListener('wheel', this.handleWheel, { passive: true });
    window.addEventListener('pointerup', this.handlePointerUp);
    window.addEventListener('pointermove', this.handlePointerMove);
  }

  private clearKeys = (): void => {
    this.keys.clear();
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    this.audio.init();
    const code = e.code;

    if (code === 'Escape') {
      this.setPaused(!this.paused);
      return;
    }
    if (this.paused) return;

    // Prevent focused HUD buttons or scroll containers from stealing Space / Arrow keys
    if (
      code === 'Space' ||
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight'
    ) {
      e.preventDefault();
    }

    this.keys.add(code);

    if (code === 'KeyF') {
      this.toggleVehicleBoard();
    } else if (code === 'KeyC') {
      this.cycleCamera();
    } else if (code === 'KeyH' && this.activeVehicle) {
      this.audio.playHorn();
    } else if (code === 'KeyL' && this.activeVehicle) {
      this.activeVehicle.highBeam = !this.activeVehicle.highBeam;
      this.showToast(this.activeVehicle.highBeam ? 'High Beams ON' : 'Low Beams');
    } else if (code === 'KeyZ' && this.activeVehicle) {
      this.activeVehicle.indicatorState = this.activeVehicle.indicatorState === -1 ? 0 : -1;
    } else if (code === 'KeyX' && this.activeVehicle) {
      this.activeVehicle.indicatorState = this.activeVehicle.indicatorState === 1 ? 0 : 1;
    } else if (code === 'KeyT') {
      const next: TransmissionMode =
        this.physics.transmission === 'automatic' ? 'manual' : 'automatic';
      this.setTransmission(next);
    } else if (code === 'KeyE') {
      this.shiftUpPending = true;
    } else if (code === 'KeyQ') {
      this.shiftDownPending = true;
    } else if (code === 'KeyG' && !this.activeVehicle) {
      const hailed = this.ai.hailNearestTraffic(this.playerChar.pos);
      this.showToast(hailed ? 'Hailed passing car! Press F to board.' : 'No traffic close enough.');
    } else if (code === 'Digit1' || code === 'Digit2' || code === 'Digit3' || code === 'Digit4' || code === 'Digit5' || code === 'Digit6' || code === 'Digit7') {
      const slotIdx = Number(code.replace('Digit', '')) - 1;
      const spec = WEAPON_SPECS[slotIdx];
      if (spec) {
        this.playerChar.setWeapon(spec.id);
        this.showToast(`[${spec.slot}] ${spec.name}`);
      }
    } else if (code === 'KeyJ') {
      this.performCombatAction(false);
    } else if (code === 'KeyK') {
      this.performCombatAction(true);
    } else if (code === 'KeyR' && this.activeVehicle) {
      const v = this.activeVehicle;
      const y = getDriveHeight(v.pos.x, v.pos.z) + 0.5;
      v.pos.y = y;
      this.physics.teleportVehicle(v.pos, v.heading);
      this.showToast('Vehicle recovered!');
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private handleResize = (): void => {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (w === 0 || h === 0) return;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.composer?.setSize(w, h);
  };

  public performCombatAction(isHeavy = false): void {
    if (this.paused || this.fireCooldown > 0) return;
    this.audio.init();
    const wId: WeaponId = this.activeVehicle
      ? this.playerChar.weaponId === 'fists'
        ? 'pistol'
        : this.playerChar.weaponId
      : this.playerChar.weaponId;
    const spec = getWeaponSpec(wId);
    const originPos = this.getPlayerWorldPos();
    const heading = this.activeVehicle ? this.activeVehicle.heading : this.playerChar.heading;

    if (spec.id === 'fists' || isHeavy) {
      this.fireCooldown = isHeavy ? 0.45 : 0.28;
      this.punchCombo = (this.punchCombo + 1) % 3;
      const label = isHeavy ? 'HEAVY KICK!' : this.punchCombo === 0 ? 'UPPERCUT!' : this.punchCombo === 1 ? 'JAB!' : 'HOOK!';
      const res = this.ai.resolveMelee(
        originPos,
        heading,
        isHeavy ? 48 : spec.damage + this.punchCombo * 8,
        isHeavy || this.punchCombo === 0,
        this.vfx,
        this.audio
      );
      this.playerChar.attackKind = isHeavy ? 'kick' : 'punch';
      this.playerChar.attackTimer = 0.24;
      this.cameraShake = Math.max(this.cameraShake, res.hits > 0 ? 0.22 : 0.04);
      if (res.hits > 0) {
        this.score += res.hits * 80 + res.kills * 250;
        this.cash += res.kills * 120;
        this.wantedStars = Math.min(5, Math.max(this.wantedStars, res.kills > 0 ? 2 : 1));
        this.wantedCooldown = 0;
        this.showToast(`${label} ${res.kills > 0 ? 'KO!' : 'HIT!'}`);
      } else {
        this.audio.playPunch(isHeavy);
      }
      this.ai.alertNearby(originPos, 18, true);
      return;
    }

    // Fire firearm or RPG-7 Launcher!
    this.fireCooldown = 1 / Math.max(0.4, spec.fireRate);
    this.playerChar.recoilKick = Math.min(1.0, spec.recoil * 3.0);
    this.audio.playGunshot(spec.soundKind as 'pistol' | 'smg' | 'rifle' | 'shotgun' | 'sniper' | 'rpg', 1.0);
    this.cameraShake = Math.max(this.cameraShake, spec.recoil * 0.65);

    const aimYaw = this.activeVehicle ? heading : this.camYaw;
    if (!this.activeVehicle) {
      // Snap player cleanly to face crosshair aim direction when firing!
      this.playerChar.heading = this.camYaw;
    }
    const fx = Math.sin(aimYaw);
    const fz = Math.cos(aimYaw);
    this.tmpMuzzlePos.set(
      originPos.x + fx * (this.activeVehicle ? 1.1 : 0.75) + Math.cos(aimYaw) * 0.28,
      originPos.y + (this.activeVehicle ? 1.15 : spec.id === 'rpg' ? 1.48 : 1.28),
      originPos.z + fz * (this.activeVehicle ? 1.1 : 0.75) - Math.sin(aimYaw) * 0.28
    );
    // Fire accurately along exact camera crosshair direction (horizontal yaw + vertical pitch!)
    this.camera.getWorldDirection(this.tmpAimDir).normalize();
    this.vfx.emitMuzzleFlash(this.tmpMuzzlePos, this.tmpAimDir, spec.isExplosive ? 1.8 : 1.0);
    this.crosshairFlashTimer = 0.1;

    let totalHits = 0;
    let anyExploded = false;
    for (let p = 0; p < spec.pellets; p++) {
      const dir = this.tmpAimDir.clone();
      dir.x += (Math.random() - 0.5) * spec.spread;
      dir.y += (Math.random() - 0.5) * spec.spread * 0.6;
      dir.z += (Math.random() - 0.5) * spec.spread;
      dir.normalize();
      const shot = this.ai.resolveShot(
        this.tmpMuzzlePos,
        dir,
        spec.range,
        spec.damage,
        Boolean(spec.isExplosive),
        this.vfx,
        this.audio
      );
      if (shot.hitPed || shot.hitCar) totalHits++;
      if (shot.exploded) anyExploded = true;
      if (shot.killedPed) {
        this.score += 300;
        this.cash += 150;
      }
    }

    this.ai.alertNearby(originPos, spec.isExplosive ? 80 : 48, true);
    if (anyExploded) {
      this.cameraShake = Math.max(this.cameraShake, 0.85);
      this.wantedStars = Math.min(5, Math.max(this.wantedStars, 3));
      this.wantedCooldown = 0;
      this.score += 500;
      this.showToast('BOOM! Massive Explosion!');
    } else if (totalHits > 0) {
      this.wantedStars = Math.min(5, Math.max(this.wantedStars, 1));
      this.wantedCooldown = 0;
    }
  }

  public cycleCamera(): void {
    this.cameraModeIdx = (this.cameraModeIdx + 1) % CAMERA_MODES.length;
  }

  public setTouchInput(patch: Partial<typeof this.touchControls>): void {
    this.audio.init();
    Object.assign(this.touchControls, patch);
  }

  public setWeather(w: WeatherMode): void {
    this.autoClimateCycle = false; // manual override pauses auto cycle
    this.weather.setWeather(w);
    this.showToast(`Weather: ${w.toUpperCase()}`);
  }

  public setSeason(s: SeasonMode): void {
    this.weather.setSeason(s);
    this.showToast(`Season: ${s.toUpperCase()}`);
  }

  public toggleFestival(): void {
    const next = !this.weather.festival;
    this.weather.setFestival(next);
    this.showToast(next ? 'Festival Mode ON' : 'Festival Mode Off');
  }

  public toggleMute(): boolean {
    this.audio.init();
    return this.audio.toggleMute();
  }

  public async spawnAndBoardVehicle(specId: string): Promise<void> {
    const spec = VEHICLE_SPECS.find((s) => s.id === specId);
    if (!spec) return;
    if (this.assets && !this.assets.vehicles[spec.glbKey]) {
      this.showToast(`Loading ${spec.name} 3D model...`);
      await ensureVehicleGLB(this.assets, spec.glbKey);
    }
    const pos = this.getPlayerWorldPos();
    const heading = this.activeVehicle ? this.activeVehicle.heading : this.playerChar.heading;

    if (this.activeVehicle) {
      this.scene.add(this.playerChar.group);
      this.activeVehicle.occupiedByPlayer = false;
      this.activeVehicle.driverType = 'none';
      this.scene.remove(this.activeVehicle.group);
      const idx = this.heroVehicles.indexOf(this.activeVehicle);
      if (idx >= 0) this.heroVehicles.splice(idx, 1);
    }

    const car = createVehicleMesh(spec, this.shared, true);
    car.pos.set(pos.x, getDriveHeight(pos.x, pos.z), pos.z);
    car.heading = heading;
    car.group.position.copy(car.pos);
    this.scene.add(car.group);
    this.heroVehicles.push(car);
    this.enterVehicle(car);
  }

  public fastTravel(x: number, z: number, label: string): void {
    const y = getDriveHeight(x, z);
    if (this.activeVehicle) {
      this.activeVehicle.pos.set(x, y, z);
      this.physics.teleportVehicle(this.activeVehicle.pos, this.activeVehicle.heading);
      this.snapCameraToTarget(this.activeVehicle.pos, this.activeVehicle.heading);
    } else {
      this.playerChar.pos.set(x, y, z);
      this.snapCameraToTarget(this.playerChar.pos, this.playerChar.heading);
    }
    this.showToast(`Fast traveled to ${label}`);
  }

  public startMission(id: MissionId): void {
    this.audio.init();
    if (id === 'taxi' && (!this.activeVehicle || !this.activeVehicle.spec.isTaxi)) {
      this.spawnAndBoardVehicle('city_cab');
    } else if (!this.activeVehicle) {
      this.enterVehicle(this.heroVehicles[0]);
    }
    this.missions.startMission(
      id,
      this.getPlayerWorldPos(),
      (stars) => {
        this.wantedStars = stars;
      },
      (tx, tz, hd) => {
        if (this.activeVehicle) {
          this.activeVehicle.pos.set(tx, getDriveHeight(tx, tz), tz);
          this.activeVehicle.heading = hd;
          this.physics.teleportVehicle(this.activeVehicle.pos, hd);
        }
      }
    );
    this.showToast(`Mission: ${this.missions.snapshot.title}`);
  }

  public toggleVehicleBoard(): void {
    if (this.activeVehicle) {
      const v = this.activeVehicle;
      // Restore outer car body visibility in case player exited from Cockpit/Hood camera!
      const ob = v.bodyGroup.getObjectByName('outerBody');
      const oc = v.bodyGroup.getObjectByName('outerCabin');
      const ch = v.bodyGroup.getObjectByName('cockpitHood');
      if (ob) ob.visible = true;
      if (oc) oc.visible = true;
      if (ch) ch.visible = false;
      if (CAMERA_MODES[this.cameraModeIdx] === 'Cockpit' || CAMERA_MODES[this.cameraModeIdx] === 'Hood') {
        this.cameraModeIdx = 0; // return cleanly to Chase camera on foot
      }
      v.occupiedByPlayer = false;
      v.driverType = 'none';
      this.physics.unmountPlayerVehicle();
      const exitX = v.pos.x - Math.cos(v.heading) * 2.6;
      const exitZ = v.pos.z + Math.sin(v.heading) * 2.6;
      // Re-attach player character back to scene at full standing scale beside driver door
      this.scene.add(this.playerChar.group);
      this.playerChar.group.scale.setScalar(1.0);
      this.playerChar.group.rotation.set(0, v.heading, 0);
      this.playerChar.pos.set(exitX, getDriveHeight(exitX, exitZ), exitZ);
      this.playerChar.group.position.copy(this.playerChar.pos);
      this.playerChar.heading = v.heading;
      this.playerChar.group.visible = true;
      this.activeVehicle = null;
      this.lastTelemetry = null;
      if (this.playerChar.weaponId === 'fists') {
        this.playerChar.setWeapon('pistol');
      } else {
        this.playerChar.weaponMount.visible = true;
      }
      this.showToast('On foot! LMB Shoot · RMB Aim · Scroll/1-7 Guns · F Board');
    } else {
      const nearest = this.findNearestVehicle(7.5);
      if (nearest) {
        this.enterVehicle(nearest);
      }
    }
  }

  private findNearestVehicle(maxDist: number): VehicleInstance | null {
    let best: VehicleInstance | null = null;
    let bestD = maxDist;
    const pool = [...this.heroVehicles, ...this.ai.allVehicles];
    for (const v of pool) {
      const d = v.pos.distanceTo(this.playerChar.pos);
      if (d < bestD) {
        bestD = d;
        best = v;
      }
    }
    return best;
  }

  private snapCameraToTarget(pos: THREE.Vector3, heading: number): void {
    this.camYaw = heading;
    const dist = 7.4;
    const height = 2.25;
    this.camera.position.set(
      pos.x - Math.sin(this.camYaw) * dist,
      pos.y + height + Math.sin(this.camPitch) * dist * 0.35,
      pos.z - Math.cos(this.camYaw) * dist
    );
    this.camLookPos.set(pos.x, pos.y + 1.25, pos.z);
    this.camera.lookAt(this.camLookPos);
  }

  private enterVehicle(v: VehicleInstance): void {
    v.occupiedByPlayer = true;
    v.driverType = 'player';
    this.activeVehicle = v;
    // Mount the rigged player character cleanly INSIDE the cabin behind the steering wheel!
    v.bodyGroup.add(this.playerChar.group);
    const isFerrari = v.spec.glbKey === 'ferrari';
    const isTall = Boolean(v.spec.isLifted);
    const driverX = isFerrari ? 0.34 : 0.36;
    const seatY = isFerrari ? 0.08 : isTall ? 0.42 : 0.14;
    const seatZ = isFerrari ? 0.06 : 0.02;
    this.playerChar.group.position.set(driverX, seatY, seatZ);
    this.playerChar.group.rotation.set(-0.14, 0, 0);
    // Scaled to fit inside the cabin without poking through the roof!
    this.playerChar.group.scale.setScalar(isFerrari ? 0.56 : 0.54);
    this.playerChar.group.visible = true;
    this.playerChar.weaponMount.visible = false; // hide gun while seated inside car!
    this.camYaw = v.heading;
    this.physics.mountPlayerVehicle(v.pos, v.heading, v.spec.physics, false);
    this.audio.setEngineProfile(inferEngineProfile(v.spec.id, v.spec.vehicleClass));
    this.audio.playIgnition();
    this.showToast(`${v.spec.name} (${v.spec.category})`);
  }

  private getPlayerWorldPos(): THREE.Vector3 {
    return this.activeVehicle ? this.activeVehicle.pos : this.playerChar.pos;
  }

  private emitDriftSmoke(v: VehicleInstance): void {
    const trackH = v.spec.physics.trackHalf;
    const wbH = v.spec.physics.wheelBaseHalf;
    const groundY = getDriveHeight(v.pos.x, v.pos.z);
    for (const side of [-trackH, trackH]) {
      const rx = v.pos.x - Math.sin(v.heading) * wbH + Math.cos(v.heading) * side;
      const rz = v.pos.z - Math.cos(v.heading) * wbH - Math.sin(v.heading) * side;
      this.tmpVfxPos.set(rx, groundY + 0.14, rz);
      this.vfx.emitTireSmoke(this.tmpVfxPos, v.vel, 0.95);
      this.vfx.addSkidMark(this.tmpVfxPos, v.heading, 0.34, 0.65);
    }
  }

  private isSwiftShader = false;
  private loop = (): void => {
    this.animFrameId = requestAnimationFrame(this.loop);
    if (!this.ready) return;

    const nowMs = performance.now();
    const rawDt = Math.min(0.05, Math.max(0.001, (nowMs - this.lastFrameMs) / 1000));
    this.lastFrameMs = nowMs;

    const dt = this.paused ? 0 : rawDt;
    this.elapsedTime += dt;
    this.shared.uTime.value = this.elapsedTime;

    if (!this.paused) {
      if (this.toastTimer > 0) {
        this.toastTimer -= dt;
        if (this.toastTimer <= 0) this.toastText = null;
      }
      if (this.comboTimer > 0) {
        this.comboTimer -= dt;
        if (this.comboTimer <= 0) this.combo = 1;
      }
      if (this.serviceCooldown > 0) this.serviceCooldown -= dt;
      if (this.fireCooldown > 0) this.fireCooldown -= dt;
      if (this.crosshairFlashTimer > 0) this.crosshairFlashTimer -= dt;
      if ((this.keys.has('KeyJ') || this.leftMouseDown) && this.fireCooldown <= 0 && !this.activeVehicle) {
        const wSpec = getWeaponSpec(this.playerChar.weaponId);
        if (wSpec.id === 'smg' || wSpec.id === 'rifle' || wSpec.id === 'fists') {
          this.performCombatAction(false);
        }
      }
      if (this.crosshairEl) {
        const showReticle = !this.paused && (!this.activeVehicle || this.isAiming);
        this.crosshairEl.classList.toggle('hidden', !showReticle);
        this.crosshairEl.classList.toggle('ads', this.isAiming);
        this.crosshairEl.classList.toggle('hit', this.crosshairFlashTimer > 0);
      }

      const fwd =
        (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) -
        (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0) +
        this.touchControls.throttle;
      const steerIn =
        (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0) -
        (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) +
        this.touchControls.steer;
      const boost = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.touchControls.boost;
      const handbrake = this.keys.has('Space') || this.touchControls.handbrake;

      const shiftUp = this.shiftUpPending;
      const shiftDown = this.shiftDownPending;
      this.shiftUpPending = false;
      this.shiftDownPending = false;

      const chassisPos = this.tmpChassisPos;
      const chassisQuat = this.tmpChassisQuat;
      const chassisVel = this.tmpChassisVel;

      if (this.activeVehicle) {
        const throttle = Math.max(0, Math.min(1, fwd));
        const brake = Math.max(0, Math.min(1, -fwd));
        const tel = this.physics.step(
          dt,
          {
            throttle,
            brake,
            steer: Math.max(-1, Math.min(1, steerIn)),
            handbrake,
            boost,
            shiftUp,
            shiftDown,
          },
          this.weather.wetness,
          chassisPos,
          chassisQuat,
          chassisVel
        );
        if (tel) {
          this.lastTelemetry = tel;
          syncVehicleToRapier(this.activeVehicle, chassisPos, chassisQuat, chassisVel, tel, this.elapsedTime);
          applyVehicleDamage(this.activeVehicle, tel.damage);

          // Genuine horizontal crash impacts only (no false sparks from bumps/ramps!)
          if (tel.lastImpactForce > 0.25) {
            this.audio.playCrash(tel.lastImpactForce);
            this.cameraShake = Math.max(this.cameraShake, tel.lastImpactForce * 0.55);
            this.tmpVfxPos.set(
              this.activeVehicle.pos.x + Math.sin(this.activeVehicle.heading) * 1.9,
              this.activeVehicle.pos.y + 0.5,
              this.activeVehicle.pos.z + Math.cos(this.activeVehicle.heading) * 1.9
            );
            this.vfx.emitSparks(this.tmpVfxPos, undefined, Math.round(6 + tel.lastImpactForce * 14));
          }

          // Progressive engine hood smoke when damaged!
          if (tel.damage > 35) {
            this.damageSmokeTimer += dt;
            const interval = tel.damage > 70 ? 0.06 : 0.14;
            if (this.damageSmokeTimer >= interval) {
              this.damageSmokeTimer = 0;
              const v = this.activeVehicle;
              this.tmpVfxPos.set(
                v.pos.x + Math.sin(v.heading) * 1.55,
                v.pos.y + 0.92,
                v.pos.z + Math.cos(v.heading) * 1.55
              );
              const shade = tel.damage > 70 ? 0.2 : 0.58;
              this.vfx.emitTireSmoke(this.tmpVfxPos, v.vel, shade);
            }
          }

          if (tel.isDrifting) {
            this.emitDriftSmoke(this.activeVehicle);
            this.score += Math.round(dt * 120 * this.combo);
            this.comboTimer = 3.5;
          } else if (tel.speedKmh > 22 && !queryRoadAt(this.activeVehicle.pos.x, this.activeVehicle.pos.z).onRoad) {
            // Off-road dirt/sand dust plumes behind rear tires (makes off-road driving feel grounded!)
            const v = this.activeVehicle;
            const wbH = v.spec.physics.wheelBaseHalf;
            const tH = v.spec.physics.trackHalf;
            const isDesert = getRegionAt(v.pos.x, v.pos.z) === 'canyon';
            const dustTone = isDesert ? 0.82 : 0.62;
            for (const side of [-tH, tH]) {
              const rx = v.pos.x - Math.sin(v.heading) * wbH + Math.cos(v.heading) * side;
              const rz = v.pos.z - Math.cos(v.heading) * wbH - Math.sin(v.heading) * side;
              this.tmpVfxPos.set(rx, v.pos.y + 0.14, rz);
              this.vfx.emitTireSmoke(this.tmpVfxPos, v.vel, dustTone);
            }
          } else if (tel.speedKmh > 35 && this.weather.wetness > 0.28) {
            const v = this.activeVehicle;
            const wbH = v.spec.physics.wheelBaseHalf;
            const tH = v.spec.physics.trackHalf;
            for (const side of [-tH, tH]) {
              const rx = v.pos.x - Math.sin(v.heading) * wbH + Math.cos(v.heading) * side;
              const rz = v.pos.z - Math.cos(v.heading) * wbH - Math.sin(v.heading) * side;
              this.tmpVfxPos.set(rx, getDriveHeight(rx, rz) + 0.16, rz);
              this.vfx.emitWaterSpray(this.tmpVfxPos, v.vel, this.weather.wetness);
            }
          }

          // Only pop exhaust backfire on aggressive HIGH-SPEED NITRO upshifts (no random sparks!)
          if (tel.isBoosting && tel.gear > this.prevGearForVfx && tel.gear >= 2 && tel.speedKmh > 120) {
            const v = this.activeVehicle;
            this.tmpVfxDir.set(-Math.sin(v.heading), 0.04, -Math.cos(v.heading));
            const exhaustDist = v.spec.glbKey === 'ferrari' ? 2.28 : 2.38;
            this.tmpVfxPos.set(
              v.pos.x + this.tmpVfxDir.x * exhaustDist,
              v.pos.y + 0.34,
              v.pos.z + this.tmpVfxDir.z * exhaustDist
            );
            this.vfx.emitBackfire(this.tmpVfxPos, this.tmpVfxDir);
          }
          this.prevGearForVfx = tel.gear;
        }
      } else {
        this.physics.step(dt, null, this.weather.wetness, chassisPos, chassisQuat, chassisVel);
        const moveX =
          (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) -
          (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0) -
          this.touchControls.steer;
        const moveZ =
          (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) -
          (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0) +
          this.touchControls.throttle;
        stepPlayerOnFoot(
          this.playerChar,
          moveX,
          moveZ,
          this.camYaw,
          boost,
          handbrake,
          dt,
          this.world.colliders
        );
      }

      const playerPos = this.getPlayerWorldPos();
      const playerVel = this.activeVehicle ? this.activeVehicle.vel : this.tmpZeroVel;

      // Check Gas Station Refuel & Repair Pad
      if (this.activeVehicle && this.serviceCooldown <= 0) {
        for (const st of SERVICE_STATIONS) {
          if (st.type !== 'gas') continue;
          const d = Math.hypot(playerPos.x - st.x, playerPos.z - st.z);
          if (d < 13 && (this.lastTelemetry?.fuel ?? 100) < 98 || (d < 13 && (this.lastTelemetry?.damage ?? 0) > 2)) {
            this.physics.refuelAndRepair();
            applyVehicleDamage(this.activeVehicle, 0);
            this.serviceCooldown = 5.0;
            this.audio.playPickup();
            this.showToast(`${st.name}: Refueled & Repaired!`);
            break;
          }
        }
      }

      for (const hv of this.heroVehicles) {
        updateVehicleVisualLights(hv, this.elapsedTime, this.weather.nightFactor);
      }

      // Smooth continuous 24h solar clock handles morning->noon->evening->night naturally!
      // Only subtly vary weather climate overlay (Clear / Mist / Storm) independently every ~65s.
      this.weather.setAutoCycle(this.autoClimateCycle);
      if (this.autoClimateCycle) {
        this.autoClimateTimer += dt;
        if (this.autoClimateTimer >= 65) {
          this.autoClimateTimer = 0;
          const weatherCycle: WeatherMode[] = ['sunny', 'sunny', 'mist', 'storm', 'sunny'];
          this.autoClimateIdx = (this.autoClimateIdx + 1) % weatherCycle.length;
          this.weather.setWeather(weatherCycle[this.autoClimateIdx], false);
          this.showToast(`Weather Shift: ${weatherCycle[this.autoClimateIdx].toUpperCase()}`);
        }
      }

      // Update seated player character idle animation inside the car
      if (this.activeVehicle && this.playerChar.mixer && this.playerChar.group.visible) {
        this.playerChar.mixer.update(dt * 0.45);
      }

      // World animations & Traffic Signals (single-pass analytic ocean needs zero hide/show!)
      this.world.updateTrafficSignals(this.elapsedTime);
      this.world.waterMesh.visible = true;
      this.world.lighthousePivot.rotation.y = this.elapsedTime * 0.65;
      this.world.pierWheelPivot.rotation.z = this.elapsedTime * 0.22;
      for (let w = 0; w < this.world.windmillRotors.length; w++) {
        this.world.windmillRotors[w].rotation.z = -this.elapsedTime * (0.65 + (w % 3) * 0.14);
      }
      for (let j = 0; j < this.world.fountainJets.length; j++) {
        const s = 0.86 + Math.sin(this.elapsedTime * 4.5 + j * 1.1) * 0.18;
        this.world.fountainJets[j].scale.set(1, s, 1);
      }
      for (const b of this.world.boats) {
        b.mesh.position.y = b.basePos.y + Math.sin(this.elapsedTime * 1.8 + b.phase) * 0.22;
        b.mesh.rotation.z = Math.sin(this.elapsedTime * 1.4 + b.phase) * 0.04;
      }

      this.vfx.update(dt);

      this.weather.update(
        dt,
        this.elapsedTime,
        playerPos,
        this.sunLight,
        this.hemiLight,
        this.scene,
        this.renderer
      );

      const aiEvents = this.ai.update(
        dt,
        this.elapsedTime,
        playerPos,
        playerVel,
        this.activeVehicle,
        this.wantedStars,
        this.weather.nightFactor,
        this.world,
        this.world.colliders,
        this.vfx,
        this.audio
      );

      if (aiEvents.playerTookDamage > 0) {
        this.playerHp = Math.max(0, this.playerHp - aiEvents.playerTookDamage);
        this.cameraShake = Math.max(this.cameraShake, 0.25);
        if (this.playerHp <= 0) {
          this.playerHp = 100;
          this.wantedStars = 0;
          this.showToast('KO! Recovered & back in action!');
        }
      }

      if (aiEvents.playerHitPedestrian) {
        this.wantedStars = Math.min(5, Math.max(this.wantedStars, 2) + 1);
        this.wantedCooldown = 0;
        this.cameraShake = Math.max(this.cameraShake, 0.32);
        this.audio.playCrash(0.72);
        this.showToast(`POLICE ALERT! Wanted Level ${this.wantedStars}★`);
      } else if (aiEvents.playerHitTraffic) {
        this.cameraShake = Math.max(this.cameraShake, 0.4);
        this.audio.playCrash(0.65);
        if (this.wantedStars === 0) {
          this.wantedStars = 1;
          this.showToast('Traffic Collision! Police alerted (1★)');
        }
        this.wantedCooldown = 0;
      }

      if (aiEvents.nearMissCount > 0 && this.activeVehicle) {
        this.combo = Math.min(8, this.combo + 1);
        this.comboTimer = 4.5;
        const bonus = 150 * this.combo;
        this.score += bonus;
        this.cash += Math.round(bonus * 0.2);
        this.audio.playPickup();
        this.showToast(`NEAR MISS ×${this.combo}! +${bonus} pts`);
      }

      if (this.wantedStars > 0 && this.missions.activeMission !== 'heist') {
        if (aiEvents.nearestCopDist > 135) {
          this.wantedCooldown += dt;
          if (this.wantedCooldown >= 10) {
            this.wantedStars = 0;
            this.wantedCooldown = 0;
            this.cash += 500;
            this.audio.playPickup();
            this.showToast('POLICE EVADED! +$500');
          }
        } else {
          this.wantedCooldown = Math.max(0, this.wantedCooldown - dt * 1.5);
        }
      }

      const prevFinished = this.missions.snapshot.finished;
      this.missions.update(
        dt,
        this.elapsedTime,
        playerPos,
        this.score,
        this.world.colliders,
        this.weather.wetness,
        this.weather.nightFactor,
        (amt) => {
          this.cash += amt;
          this.audio.playPickup();
        },
        (stars) => {
          this.wantedStars = stars;
        }
      );
      if (!prevFinished && this.missions.snapshot.finished) {
        const m = this.missions.snapshot;
        this.showToast(
          m.success
            ? `MISSION COMPLETE! Earned $${m.rewardEarned ?? 0}`
            : 'Mission Failed — Try again!'
        );
      }

      this.updateCamera(dt, playerPos);

      const cityProx = Math.max(0, 1 - Math.hypot(playerPos.x, playerPos.z) / 360);
      this.audio.update(
        this.elapsedTime,
        Boolean(this.activeVehicle),
        this.lastTelemetry?.speedMps ?? 0,
        this.lastTelemetry?.rpm ?? 900,
        this.lastTelemetry?.gear ?? 1,
        Math.max(0, fwd),
        Boolean(this.lastTelemetry?.isBoosting),
        Boolean(this.lastTelemetry?.isDrifting),
        this.wantedStars > 0 || Boolean(this.activeVehicle?.sirenActive),
        this.weather.weather === 'storm' ? 1 : 0,
        cityProx,
        handbrake
      );
      this.audio.updateSpatial(
        playerPos.x,
        playerPos.z,
        this.activeVehicle ? this.activeVehicle.heading : this.playerChar.heading,
        this.ai.getAudioEmitters(),
        this.elapsedTime
      );
    }

    const pPos = this.getPlayerWorldPos();
    if (this.graphicsPreset !== 'high' || !this.composer) {
      this.renderer.render(this.scene, this.camera);
    } else {
      this.composer.render();
    }

    this.fpsFrames++;
    this.fpsClock += rawDt;
    if (this.fpsClock >= 0.5) {
      this.currentFps = Math.round(this.fpsFrames / this.fpsClock);
      this.fpsFrames = 0;
      this.fpsClock = 0;

      // Smooth automatic FPS governor keeps gameplay fluid across laptops & integrated GPUs
      if (!this.isSwiftShader && !this.paused && this.graphicsPreset === 'high') {
        this.fpsGovTimer += 0.5;
        if (this.fpsGovTimer >= 2.0) {
          this.fpsGovTimer = 0;
          const prevDpr = this.dynamicDpr;
          if (this.currentFps < 38 && this.dynamicDpr > 0.85) {
            this.dynamicDpr = Math.max(0.85, this.dynamicDpr - 0.1);
          } else if (this.currentFps > 56 && this.dynamicDpr < this.dprCap) {
            this.dynamicDpr = Math.min(this.dprCap, this.dynamicDpr + 0.05);
          }
          if (Math.abs(this.dynamicDpr - prevDpr) > 0.01) {
            this.renderer.setPixelRatio(this.dynamicDpr);
            this.handleResize();
          }
        }
      }
    }

    // Throttle minimap canvas redraw to ~12 Hz to cut CPU overhead
    this.minimapTimer += rawDt;
    if (this.minimapTimer >= 0.08) {
      this.minimapTimer = 0;
      this.drawMinimap(pPos);
    }

    // Throttle DOM HUD updates to ~15 Hz to eliminate layout thrashing
    this.hudTimer += rawDt;
    if (this.hudTimer < 0.066) return;
    this.hudTimer = 0;

    const nearby = !this.activeVehicle ? this.findNearestVehicle(7.5) : null;
    const kmh = Math.round(this.lastTelemetry?.speedKmh ?? 0);
    const speedDisplay = this.speedUnit === 'mph' ? Math.round(kmh * 0.621371) : kmh;

    this.onHudUpdate({
      inCar: Boolean(this.activeVehicle),
      vehicleName: this.activeVehicle ? this.activeVehicle.spec.name : 'On Foot',
      speedKmh: kmh,
      speedDisplay,
      speedUnit: this.speedUnit,
      rpm: Math.round(this.lastTelemetry?.rpm ?? 900),
      redlineRpm: this.activeVehicle?.spec.physics.redlineRpm ?? 7800,
      gearLabel: this.activeVehicle ? this.lastTelemetry?.gearLabel ?? '1' : 'FOOT',
      transmission: this.physics.transmission,
      fuel: Math.round(this.lastTelemetry?.fuel ?? 100),
      damage: Math.round(this.lastTelemetry?.damage ?? 0),
      nitro: Math.round(this.lastTelemetry?.nitro ?? 100),
      indicatorState: this.activeVehicle?.indicatorState ?? 0,
      highBeam: Boolean(this.activeVehicle?.highBeam),
      regionName: getRegionDisplayName(getRegionAt(pPos.x, pPos.z)),
      wantedStars: this.wantedStars,
      cooldownPct: this.wantedStars > 0 ? Math.round((this.wantedCooldown / 10) * 100) : 0,
      cash: this.cash,
      score: this.score,
      combo: this.combo,
      weather: this.weather.weather,
      timeLabel: this.weather.timeLabel,
      season: this.weather.season,
      festival: this.weather.festival,
      cameraMode: CAMERA_MODES[this.cameraModeIdx],
      graphicsPreset: this.graphicsPreset,
      mission: this.missions.snapshot,
      nearbyVehicleName: nearby ? nearby.spec.name : null,
      toast: this.toastText,
      fps: this.currentFps,
      paused: this.paused,
    });
  };

  private updateCamera(dt: number, targetPos: THREE.Vector3): void {
    const mode = CAMERA_MODES[this.cameraModeIdx];
    const inCar = Boolean(this.activeVehicle);

    if (this.activeVehicle) {
      const isCockpit = mode === 'Cockpit';
      const isHood = mode === 'Hood';
      // Hide seated player only in Cockpit/Hood cameras so camera never clips inside the head
      this.playerChar.group.visible = !isCockpit && !isHood;
      const ob = this.activeVehicle.bodyGroup.getObjectByName('outerBody');
      const oc = this.activeVehicle.bodyGroup.getObjectByName('outerCabin');
      const ch = this.activeVehicle.bodyGroup.getObjectByName('cockpitHood');
      if (ob) ob.visible = !isCockpit;
      if (oc) oc.visible = !isCockpit;
      if (ch) ch.visible = isCockpit;
    }

    if (mode === 'Cockpit' && this.activeVehicle) {
      const v = this.activeVehicle;
      const lift = v.spec.isLifted ? 0.22 : 0;
      this.tmpEyeLocal.set(0.36, 1.32 + lift, 0.14).applyQuaternion(v.group.quaternion);
      this.tmpLookLocal.set(0.34, 1.2 + lift, 20.0).applyQuaternion(v.group.quaternion);
      this.camera.position.copy(v.pos).add(this.tmpEyeLocal);
      this.camera.lookAt(this.tmpLookTarget.copy(v.pos).add(this.tmpLookLocal));
      this.camera.fov = 70;
      this.camera.updateProjectionMatrix();
      return;
    }

    if (mode === 'Hood' && this.activeVehicle) {
      const v = this.activeVehicle;
      this.tmpEyeLocal.set(0, 1.48, 0.88).applyQuaternion(v.group.quaternion);
      this.tmpLookLocal.set(0, 1.12, 28.0).applyQuaternion(v.group.quaternion);
      this.camera.position.copy(v.pos).add(this.tmpEyeLocal);
      this.camera.lookAt(this.tmpLookTarget.copy(v.pos).add(this.tmpLookLocal));
      this.camera.fov = 68 + Math.min(16, Math.abs(v.speed) * 0.2);
      this.camera.updateProjectionMatrix();
      return;
    }

    const heading = this.activeVehicle ? this.activeVehicle.heading : this.playerChar.heading;
    if (mode === 'Cinematic' && inCar) {
      this.camYaw += dt * 0.28;
    } else if (!this.isDragging && inCar) {
      let diff = heading - this.camYaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.camYaw += diff * Math.min(1, dt * 4.8);
    }

    const longG = this.lastTelemetry?.longitudinalG ?? 0;
    const adsOnFoot = !inCar && this.isAiming;
    if (adsOnFoot) {
      // Smoothly turn player toward mouse crosshair while aiming down sights
      this.playerChar.heading = this.camYaw;
    }
    const distBase = !inCar ? (adsOnFoot ? 2.65 : 4.8) : mode === 'Cinematic' ? 9.8 : 7.2;
    // Weighty camera anticipation: pulls back subtly under acceleration/nitro, dips on hard braking
    const dist = distBase + (inCar && mode === 'Chase' ? Math.max(-0.55, Math.min(1.05, longG * 0.48)) + (this.activeVehicle?.isBoosting ? 0.65 : 0) : 0);
    const height = !inCar ? (adsOnFoot ? 1.72 : 2.1) : mode === 'Cinematic' ? 3.2 : 2.15;
    const shoulderOffset = adsOnFoot ? 0.65 : 0;

    this.tmpDesiredCam.set(
      targetPos.x - Math.sin(this.camYaw) * Math.cos(this.camPitch * 0.4) * dist + Math.cos(this.camYaw) * shoulderOffset,
      targetPos.y + height + Math.sin(this.camPitch) * dist * 0.35,
      targetPos.z - Math.cos(this.camYaw) * Math.cos(this.camPitch * 0.4) * dist - Math.sin(this.camYaw) * shoulderOffset
    );
    const minGroundY = getDriveHeight(this.tmpDesiredCam.x, this.tmpDesiredCam.z) + 1.2;
    if (this.tmpDesiredCam.y < minGroundY) this.tmpDesiredCam.y = minGroundY;

    this.camera.position.lerp(this.tmpDesiredCam, 1 - Math.exp(-dt * (adsOnFoot ? 14 : 9.5)));
    if (this.cameraShake > 0.008) {
      this.camera.position.x += (Math.random() - 0.5) * this.cameraShake * 0.65;
      this.camera.position.y += (Math.random() - 0.5) * this.cameraShake * 0.45;
      this.cameraShake = Math.max(0, this.cameraShake - dt * 2.8);
    }
    this.tmpLookTarget.set(
      targetPos.x + Math.cos(this.camYaw) * shoulderOffset + Math.sin(this.camYaw) * (adsOnFoot ? 12 : 0),
      targetPos.y + (inCar ? 1.32 : adsOnFoot ? 1.48 - Math.sin(this.camPitch) * 4.5 : 1.45),
      targetPos.z - Math.sin(this.camYaw) * shoulderOffset + Math.cos(this.camYaw) * (adsOnFoot ? 12 : 0)
    );
    this.camLookPos.lerp(this.tmpLookTarget, 1 - Math.exp(-dt * 14));
    this.camera.lookAt(this.camLookPos);

    const spd = this.activeVehicle ? Math.abs(this.activeVehicle.speed) : 0;
    const targetFov = adsOnFoot ? 44 : 58 + Math.min(18, spd * 0.22) + (this.activeVehicle?.isBoosting ? 6.5 : 0);
    const nextFov = this.camera.fov + (targetFov - this.camera.fov) * (1 - Math.exp(-dt * 6));
    if (Math.abs(nextFov - this.camera.fov) > 0.05) {
      this.camera.fov = nextFov;
      this.camera.updateProjectionMatrix();
    }
  }

  private drawMinimap(playerPos: THREE.Vector3): void {
    const canvas = this.minimapCanvas;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const scale = 0.095;
    const cx = w / 2;
    const cy = h / 2;

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(10, 14, 22, 0.92)';
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = 'rgba(14, 116, 144, 0.36)';
    const waterX = cx + (430 - playerPos.x) * scale;
    ctx.fillRect(waterX, 0, w, h);

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.52)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (const seg of ROAD_SEGMENTS) {
      const a = ROAD_NODES[seg.a];
      const b = ROAD_NODES[seg.b];
      ctx.moveTo(cx + (a.x - playerPos.x) * scale, cy + (a.z - playerPos.z) * scale);
      ctx.lineTo(cx + (b.x - playerPos.x) * scale, cy + (b.z - playerPos.z) * scale);
    }
    ctx.stroke();

    // Gas stations (green dots)
    ctx.fillStyle = '#10b981';
    for (const st of SERVICE_STATIONS) {
      if (st.type !== 'gas') continue;
      ctx.fillRect(cx + (st.x - playerPos.x) * scale - 2.5, cy + (st.z - playerPos.z) * scale - 2.5, 5, 5);
    }

    for (const lm of LANDMARKS) {
      ctx.fillStyle = lm.color;
      ctx.beginPath();
      ctx.arc(cx + (lm.x - playerPos.x) * scale, cy + (lm.z - playerPos.z) * scale, 3, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = '#e2e8f0';
    for (const t of this.ai.traffic) {
      if (!t.vehicle.group.visible) continue;
      ctx.fillRect(cx + (t.vehicle.pos.x - playerPos.x) * scale - 1.5, cy + (t.vehicle.pos.z - playerPos.z) * scale - 1.5, 3, 3);
    }

    for (const c of this.ai.police) {
      ctx.fillStyle = Math.sin(this.elapsedTime * 14) > 0 ? '#ef4444' : '#3b82f6';
      ctx.beginPath();
      ctx.arc(cx + (c.vehicle.pos.x - playerPos.x) * scale, cy + (c.vehicle.pos.z - playerPos.z) * scale, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    if (this.missions.beaconPos) {
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx + (this.missions.beaconPos.x - playerPos.x) * scale, cy + (this.missions.beaconPos.z - playerPos.z) * scale, 6, 0, Math.PI * 2);
      ctx.stroke();
    }

    const heading = this.activeVehicle ? this.activeVehicle.heading : this.playerChar.heading;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-heading + Math.PI);
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.moveTo(0, -6);
    ctx.lineTo(4.5, 5);
    ctx.lineTo(0, 2.5);
    ctx.lineTo(-4.5, 5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  public dispose(): void {
    cancelAnimationFrame(this.animFrameId);
    window.removeEventListener('keydown', this.handleKeyDown, { capture: true });
    window.removeEventListener('keyup', this.handleKeyUp, { capture: true });
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('blur', this.clearKeys);
    document.removeEventListener('visibilitychange', this.clearKeys);
    this.renderer.domElement.removeEventListener('pointerdown', this.handlePointerDown);
    this.renderer.domElement.removeEventListener('contextmenu', this.handleContextMenu);
    this.renderer.domElement.removeEventListener('wheel', this.handleWheel);
    window.removeEventListener('pointerup', this.handlePointerUp);
    window.removeEventListener('pointermove', this.handlePointerMove);
    this.vfx?.dispose();
    this.renderer.dispose();
  }
}
