import * as THREE from 'three';
import { CityAISystem, getDistrictLabel } from '../engine/aiSystems';
import { loadCoreAssetsWithProgress, LoadedAssets, loadCustomGLBFile } from '../engine/assetLoader';
import { SoundEngine } from '../engine/audio';
import { CameraMode, CameraRig } from '../engine/cameraRig';
import { HumanOutfitId } from '../engine/characters';
import { CSMShadowSystem } from '../engine/csmShadows';
import { DynamicReflectionSystem } from '../engine/dynamicReflection';
import {
  DEFAULT_WORLD_MAP_VIEW,
  renderSolaraMinimap,
  renderSolaraWorldMap,
  screenToWorld,
  WorldMapViewState,
} from '../engine/mapRenderer';
import { VelocityObjectEntry } from '../engine/motionBlur';
import { MissionDef, MISSION_CATALOG, MissionCompletionSummary, MissionManager, MissionProgress } from '../engine/missions';
import { FIXED_DT, PhysicsWorld, VehicleControlsInput, VehicleTelemetry } from '../engine/physicsWorld';
import { AAAPostPipeline } from '../engine/postProcessing';
import { createPlayerCharacter, PlayerCharacter, stepPlayerOnFoot } from '../engine/playerController';
import { RippleSimulationSystem } from '../engine/rippleSimulation';
import { createSharedUniforms, SharedShaderUniforms } from '../engine/shaders';
import { ShowroomScene } from '../engine/showroomScene';
import {
  applyVehicleDamage,
  createVehicleMesh,
  ensureAndApplyVehicleGLB,
  normalizeAndApplyCustomGLB,
  setVehicleAssetsRef,
  setVehiclePaintColor,
  setVehicleViewModeVisuals,
  setVehicleWheelFinish,
  syncVehicleVisual,
  updateVehicleVisualLights,
  VEHICLE_MAP,
  VEHICLE_SPECS,
  VehicleInstance,
  VehicleSpec,
} from '../engine/vehicles';
import { createVFXSystem, VFXSystem } from '../engine/vfxSystem';
import { getWeaponSpec, WEAPON_SPECS, WeaponId } from '../engine/weapons';
import { createWeatherClimateSystem, WeatherClimateSystem, WeatherMode } from '../engine/weatherClimate';
import { buildSolaraBayWorld, WorldBuildResult } from '../engine/worldBuilder';
import {
  findRoadRoute,
  getDriveHeight,
  getRoadSegmentSamples,
  LANDMARKS,
  PLAYER_START_SPAWN,
  ROAD_SEGMENTS,
  SERVICE_STATIONS,
  WATER_LEVEL,
  WORLD_HALF,
} from '../engine/worldData';
import { ActionCallback, DrivingInputState, InputManager } from './input';
import { MobileContextState } from './mobileControls';
import { PerformanceMonitor, PerfSnapshot } from './perfMonitor';
import {
  computeCareerLevel,
  createDefaultVehicleCustom,
  PAINT_SWATCHES,
  SaveData,
  SaveSystem,
  UPGRADE_DEFS,
  VehicleCustomState,
  WHEEL_FINISHES,
} from './saveSystem';
import {
  applyPresetToSettings,
  detectMobileLayoutInfo,
  GameSettings,
  GraphicsPreset,
  MobileLayoutInfo,
  ResolvedGraphicsConfig,
  resolveGraphicsConfig,
  sanitizeSettings,
  shouldEnableTouchControls,
  SpeedUnit,
  TouchLayoutMode,
  TouchSteeringMode,
} from './settings';
export type { GraphicsPreset };

export type AppScreen = 'menu' | 'playing' | 'garage' | 'worldmap' | 'career' | 'settings' | 'paused';

export interface HudSnapshot {
  screen: AppScreen;
  inCar: boolean;
  vehicleId: string;
  vehicleName: string;
  vehicleClass: string;
  speedDisplay: number;
  speedUnit: SpeedUnit;
  rpm: number;
  redlineRpm: number;
  gearLabel: string;
  nitro: number;
  condition: number;
  isDrifting: boolean;
  driftComboScore: number;
  isBoosting: boolean;
  highBeam: boolean;
  districtName: string;
  timeLabel: string;
  weather: WeatherMode;
  cameraMode: CameraMode;
  credits: number;
  level: number;
  levelTitle: string;
  levelProgress: number;
  mission: MissionProgress;
  nearbyPrompt: string | null;
  activeRouteTarget: string | null;
  fps: number;
  lowHealth: boolean;
  touchEnabled: boolean;
  isMobileViewport: boolean;
  isPortrait: boolean;
  isLandscapeMobile: boolean;
  touchAutoThrottle: boolean;
  touchSteeringMode: TouchSteeringMode;
  touchLayout: TouchLayoutMode;
  canInteract: boolean;
  interactActionLabel: string | null;
  simplifiedHud: boolean;
  // Full GTA-style On-Foot & Weapons Combat HUD state
  weaponId: WeaponId;
  weaponSlot: number;
  weaponName: string;
  ammoMag: number;
  ammoReserve: number;
  isReloading: boolean;
  outfitLabel: string;
  hitMarkerTimer: number;
  wantedHeat: number;
}

export interface MissionCatalogSummary extends MissionDef {
  locked: boolean;
  completedCount: number;
  bestTime: number | null;
  bestScore: number | null;
}

export interface EventCallbacks {
  onLoadProgress?: (stage: string, fraction: number, detail: string) => void;
  onReady?: () => void;
  onHudUpdate?: (hud: HudSnapshot) => void;
  onToast?: (message: string, tone?: 'info' | 'success' | 'warn') => void;
  onMissionFinished?: (summary: MissionCompletionSummary, leveledUp: boolean, newLevel: number) => void;
  onGarageStateChanged?: () => void;
  onSaveChanged?: (save: SaveData) => void;
  onScreenChanged?: (screen: AppScreen) => void;
}

export class ApexGame {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly audio = new SoundEngine();
  public readonly saveSystem: SaveSystem;
  public readonly perfMonitor = new PerformanceMonitor();
  public readonly cameraRig = new CameraRig();

  public callbacks: EventCallbacks = {};
  public screen: AppScreen = 'menu';
  public ready = false;
  public activeGraphicsConfig: ResolvedGraphicsConfig;
  public adaptiveActive = false;

  private shared: SharedShaderUniforms = createSharedUniforms();
  private assets!: LoadedAssets;
  private physics = new PhysicsWorld();
  private lastTelemetry!: VehicleTelemetry;
  private world!: WorldBuildResult;
  private weather!: WeatherClimateSystem;
  private playerChar!: PlayerCharacter;
  private ai!: CityAISystem;
  private missions!: MissionManager;
  public vfx!: VFXSystem;
  private showroom!: ShowroomScene;
  private input = new InputManager();
  private postPipeline!: AAAPostPipeline;
  private csmShadows: CSMShadowSystem | null = null;
  private dynamicReflection: DynamicReflectionSystem | null = null;
  private rippleSim: RippleSimulationSystem | null = null;
  private sunScreenPos = new THREE.Vector2(0.5, 0.5);
  private sunColorScratch = new THREE.Color(0xfff5e0);
  private exhaustSmokeTimer = 0;
  private coastalRippleTimer = 0;
  private waterfallRippleTimer = 0;
  private worldMapView: WorldMapViewState = { ...DEFAULT_WORLD_MAP_VIEW };
  private customWaypoint: { x: number; z: number; label?: string } | null = null;
  private minimapHeadingUp = false;
  private vehicleVelScratch = new THREE.Vector3();

  // GTA-style On-Foot Weapons & Combat state
  private weaponAmmo: Record<WeaponId, { mag: number; magMax: number; reserve: number }> = {
    fists: { mag: 0, magMax: 0, reserve: 0 },
    pistol: { mag: 12, magMax: 12, reserve: 999 },
    smg: { mag: 30, magMax: 30, reserve: 180 },
    rifle: { mag: 30, magMax: 30, reserve: 180 },
    shotgun: { mag: 8, magMax: 8, reserve: 48 },
    sniper: { mag: 5, magMax: 5, reserve: 30 },
    rpg: { mag: 1, magMax: 1, reserve: 8 },
  };
  private weaponFireCooldown = 0;
  private reloadTimer = 0;
  private hitMarkerTimer = 0;
  private wantedHeat = 0;
  private meleeToggle: 'punch' | 'kick' = 'punch';
  private pendingProgrammaticFire = false;

  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private ambientLight: THREE.AmbientLight;

  private playerVehicle!: VehicleInstance;
  private menuShowcaseVehicle!: VehicleInstance;
  private inCar = true;
  private activeCustomConfig: VehicleCustomState;

  private rafId: number | null = null;
  private lastFrameMs = 0;
  private lastRenderMs = 0;
  private elapsedTime = 0;
  private isHidden = false;
  private accumulator = 0;
  private hudTimer = 0;
  private minimapTimer = 0;
  private debugTimer = 0;
  private autosaveTimer = 0;

  private interpPos = new THREE.Vector3();
  private interpQuat = new THREE.Quaternion();
  private interpVel = new THREE.Vector3();
  private interpWheels: [number, number, number, number] = [0, 0, 0, 0];
  private onFootPos = new THREE.Vector3();
  private fixedPos = new THREE.Vector3();
  private fixedQuat = new THREE.Quaternion();
  private fixedVel = new THREE.Vector3();
  private vehicleCtrlIn: VehicleControlsInput = {
    throttle: 0,
    brake: 0,
    steer: 0,
    handbrake: false,
    boost: false,
    shiftUp: false,
    shiftDown: false,
  };
  private tmpUpAxis = new THREE.Vector3(0, 1, 0);
  private tmpScratchA = new THREE.Vector3();
  private tmpScratchB = new THREE.Vector3();

  private vehicleCondition = 100;
  private driftComboScore = 0;
  private driftComboTimer = 0;
  private wasDrifting = false;
  private skidTimer = 0;
  private stationCooldown = 0;
  private activeRoutePts: { x: number; z: number }[] = [];
  private activeRouteLabel: string | null = null;
  private activeRouteWorldMarker: THREE.Mesh | null = null;
  private nearbyPrompt: string | null = null;
  private nearbyPromptIsAction = false;
  private nearbyInteractShortLabel: string | null = null;
  private touchEnabled = false;
  private touchSeenThisSession = false;
  private mobileLayout: MobileLayoutInfo = detectMobileLayoutInfo();
  private wasBoosting = false;
  private previewSpecId = 'veloce_gt';
  private debugPanelEl: HTMLElement | null = null;
  private debugGraphCanvas: HTMLCanvasElement | null = null;
  private debugVisible = false;
  private lastPerfSnap!: PerfSnapshot;

  private autoQualityTimer = 0;
  private autoQualityLowStreak = 0;
  private autoQualityHighStreak = 0;
  private adaptiveScaleFactor = 1.0;
  private lastAppliedScale = 1.0;
  private pausedFromScreen: AppScreen = 'playing';

  constructor(canvasContainer: HTMLElement, callbacks: EventCallbacks = {}) {
    this.callbacks = callbacks;
    this.saveSystem = new SaveSystem(VEHICLE_SPECS.map((v) => v.id));
    this.mobileLayout = detectMobileLayoutInfo();

    const initialSettings = this.saveSystem.state.settings;
    this.touchEnabled = shouldEnableTouchControls(initialSettings.touchControlsMode, this.mobileLayout, false);
    this.activeGraphicsConfig = resolveGraphicsConfig(initialSettings, 1.0);
    this.lastAppliedScale = this.activeGraphicsConfig.effectiveResolutionScale;
    this.cameraRig.sensitivity = initialSettings.cameraSensitivity;
    this.cameraRig.shakeScale = initialSettings.cameraShakeScale;
    this.audio.applyVolumes({
      master: initialSettings.masterVolume,
      music: initialSettings.musicVolume,
      sfx: initialSettings.effectsVolume,
      ambience: initialSettings.ambienceVolume,
      muted: initialSettings.muted,
    });

    const w = canvasContainer.clientWidth || window.innerWidth;
    const h = canvasContainer.clientHeight || window.innerHeight;
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.touchEnabled && this.activeGraphicsConfig.antialiasing,
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.activeGraphicsConfig.maxDpr));
    this.renderer.setSize(w, h);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.enabled = this.activeGraphicsConfig.shadowsEnabled;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.id = 'battleworld-canvas';
    canvasContainer.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x9bc7f2, 0.00085);

    this.camera = new THREE.PerspectiveCamera(60, w / Math.max(1, h), 0.25, 1800);

    this.hemiLight = new THREE.HemisphereLight(0xa8d4ff, 0x3b4a3f, 1.1);
    this.ambientLight = new THREE.AmbientLight(0xdbeafe, 0.28);
    this.sunLight = new THREE.DirectionalLight(0xfff5e0, 2.35);
    this.sunLight.position.set(85, 130, 65);
    // Authoritative directional sunlight & Cascaded Shadow Maps are managed by WeatherClimateSystem + CSMShadowSystem
    this.sunLight.castShadow = false;
    this.sunLight.intensity = 0;
    this.scene.add(this.hemiLight, this.ambientLight, this.sunLight, this.sunLight.target);

    this.showroom = new ShowroomScene(this.renderer);

    this.activeCustomConfig = this.saveSystem.getVehicleCustom(this.saveSystem.state.equippedVehicleId);

    const actionCb: ActionCallback = (action) => this.handleInputAction(action);
    this.input.attach(actionCb, () => {
      this.touchSeenThisSession = true;
      this.syncMobileState();
    });
    this.input.bindCanvasOrbit(
      this.renderer.domElement,
      (dx, dy) => {
        if (this.screen === 'garage') this.showroom.orbitDelta(dx);
        else this.cameraRig.rotateDelta(dx, dy);
      },
      () => this.audio.unlock()
    );
    this.input.bindTouchButtons(document);
    this.syncMobileState();
  }

  private syncMobileState(): void {
    this.mobileLayout = detectMobileLayoutInfo();
    const s = this.saveSystem.state.settings;
    this.touchEnabled = shouldEnableTouchControls(s.touchControlsMode, this.mobileLayout, this.touchSeenThisSession);
    this.input.configureTouch({
      enabled: this.screen === 'playing' && this.touchEnabled,
      inCar: this.inCar,
      steeringMode: s.touchSteeringMode,
      autoThrottle: s.touchAutoThrottle,
      hapticFeedback: s.hapticFeedback,
      steeringSensitivity: s.steeringSensitivity,
    });
  }

  private triggerHaptic(pattern: number | number[]): void {
    this.input.triggerHapticPulse(pattern);
  }

  public async init(): Promise<void> {
    try {
      this.callbacks.onLoadProgress?.('Initializing renderer & WebGL pipeline', 0.04, 'Calibrating graphics quality');

      this.assets = await loadCoreAssetsWithProgress((frac, label) => {
        this.callbacks.onLoadProgress?.('Loading Solara Bay assets', 0.06 + frac * 0.44, label);
      });
      setVehicleAssetsRef(this.assets);

      this.callbacks.onLoadProgress?.('Initializing city systems & physics', 0.54, 'Preparing spatial hash & climate');
      await new Promise((r) => setTimeout(r, 0));

      this.vfx = createVFXSystem(this.scene);
      this.vfx.setQualityScale(this.activeGraphicsConfig.particleScale);
      this.missions = new MissionManager(this.scene, this.shared);
      this.ai = new CityAISystem(this.scene, this.assets, this.shared);

      this.world = await buildSolaraBayWorld(
        this.scene,
        this.assets,
        this.shared,
        this.ai,
        this.activeGraphicsConfig.preset,
        this.activeGraphicsConfig,
        (frac: number, label: string) => {
          this.callbacks.onLoadProgress?.(label, 0.58 + frac * 0.36, 'Streaming Solara Bay districts');
        }
      );

      await this.physics.init(this.world.colliders);
      this.cameraRig.registerColliders(this.world.colliders);

      this.callbacks.onLoadProgress?.('Spawning Solara Bay vehicles & traffic', 0.96, 'Ready to cruise');
      await new Promise((r) => setTimeout(r, 0));

      this.ai.initAll(this.activeGraphicsConfig.preset);
      this.weather = createWeatherClimateSystem(this.scene, this.shared, this.assets);
      this.applyTimeAndWeatherFromSettings();

      this.postPipeline = new AAAPostPipeline(this.renderer, this.scene, this.camera);

      // Initialize AAA Rendering Modules: Cascaded Shadow Maps, Dynamic Reflections, GPU Ripple Simulation
      try {
        this.csmShadows = new CSMShadowSystem(this.scene, this.camera, this.weather.sunLight, {
          cascades: 3,
          maxFar: 320,
          shadowMapSize: this.activeGraphicsConfig.preset === 'ultra' ? 2048 : 1536,
          lightMargin: 140,
        });
      } catch {
        this.csmShadows = null;
      }

      try {
        this.dynamicReflection = new DynamicReflectionSystem(this.renderer, this.scene, {
          cubeSize: 128,
          updateIntervalMs: 420,
        });
        this.weather.setDynamicEnvManaged(this.activeGraphicsConfig.dynamicReflectionEnabled);
      } catch {
        this.dynamicReflection = null;
      }

      try {
        this.rippleSim = new RippleSimulationSystem(this.renderer, this.shared);
        // Seed initial live coastal surf & waterfall ripple rings
        this.rippleSim.triggerCoastalSplash(415, -25, 0.72);
        this.rippleSim.triggerCoastalSplash(432, 55, 0.65);
        if (this.world?.waterfallImpactPos) {
          const wf = this.world.waterfallImpactPos;
          this.rippleSim.addRipple(wf.x, wf.z, 0.85, 2.8, 8.5);
        }
      } catch {
        this.rippleSim = null;
      }

      this.applyPostPipelineConfig();

      const equippedSpec = VEHICLE_MAP[this.saveSystem.state.equippedVehicleId] ?? VEHICLE_MAP.veloce_gt;
      const eqCustom = this.saveSystem.getVehicleCustom(equippedSpec.id);

      this.playerVehicle = createVehicleMesh({ ...equippedSpec, color: eqCustom.paintHex }, this.shared, true);
      setVehiclePaintColor(this.playerVehicle, eqCustom.paintHex);
      const wf0 = WHEEL_FINISHES.find((w) => w.id === eqCustom.wheelFinish);
      if (wf0) setVehicleWheelFinish(this.playerVehicle, wf0.hex);
      this.playerVehicle.driverType = 'player';
      this.playerVehicle.occupiedByPlayer = true;
      this.scene.add(this.playerVehicle.group);

      const showcaseCustom = this.saveSystem.getVehicleCustom('veloce_gt');
      this.menuShowcaseVehicle = createVehicleMesh(
        { ...VEHICLE_MAP.veloce_gt, color: showcaseCustom.paintHex },
        this.shared,
        true
      );
      setVehiclePaintColor(this.menuShowcaseVehicle, showcaseCustom.paintHex);
      const showcaseWf = WHEEL_FINISHES.find((w) => w.id === showcaseCustom.wheelFinish);
      if (showcaseWf) setVehicleWheelFinish(this.menuShowcaseVehicle, showcaseWf.hex);
      const showcaseY = getDriveHeight(20, -60);
      this.menuShowcaseVehicle.pos.set(20, showcaseY, -60);
      this.menuShowcaseVehicle.heading = Math.PI / 2.4;
      this.menuShowcaseVehicle.group.position.copy(this.menuShowcaseVehicle.pos);
      this.menuShowcaseVehicle.group.rotation.y = this.menuShowcaseVehicle.heading;
      this.menuShowcaseVehicle.driverType = 'parked';
      this.scene.add(this.menuShowcaseVehicle.group);
      this.playerVehicle.group.visible = false;

      this.playerChar = createPlayerCharacter(this.shared, this.assets);
      this.playerChar.group.visible = false;
      this.scene.add(this.playerChar.group);

      // Register all scene PBR materials with 3-Cascade CSM Shadows (non-destructively preserving POM, Clearcoat Flake & Leaf Translucency!)
      if (this.csmShadows) {
        this.csmShadows.registerObject(this.scene);
      }

      this.resetPlayerToSpawn(PLAYER_START_SPAWN.x, PLAYER_START_SPAWN.z, PLAYER_START_SPAWN.heading, false);

      const rmGeo = new THREE.ConeGeometry(1.4, 3.0, 4);
      rmGeo.rotateX(Math.PI);
      const rmMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
      this.activeRouteWorldMarker = new THREE.Mesh(rmGeo, rmMat);
      this.activeRouteWorldMarker.visible = false;
      this.scene.add(this.activeRouteWorldMarker);

      window.addEventListener('resize', this.handleResize);
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
      window.addEventListener('beforeunload', this.handleBeforeUnload);

      this.ready = true;
      this.input.setEnabled(false);
      this.callbacks.onLoadProgress?.('Ready', 1.0, 'Welcome to Solara Bay');
      this.callbacks.onReady?.();
      this.startLoop();
    } catch (err) {
      console.error('[BATTLEWORLD] Initialization error:', err);
      this.callbacks.onToast?.('WebGL initialization failed — check browser WebGL support.', 'warn');
      throw err;
    }
  }

  private applyTimeAndWeatherFromSettings(): void {
    if (!this.weather) return;
    const s = this.saveSystem.state.settings;
    this.weather.setPresetLock(s.weatherMode, s.timeMode);
    this.applyPostPipelineConfig();
  }

  private applyPostPipelineConfig(): void {
    const cfg = this.activeGraphicsConfig;
    if (this.postPipeline) {
      this.postPipeline.configure(cfg, this.adaptiveScaleFactor, this.touchEnabled);
      const w = this.renderer.domElement.clientWidth || window.innerWidth;
      const h = this.renderer.domElement.clientHeight || window.innerHeight;
      this.postPipeline.setSize(w, h);
    }
    if (this.csmShadows) {
      const csmOn = cfg.csmShadowsEnabled && !this.touchEnabled && this.adaptiveScaleFactor >= 0.72;
      this.csmShadows.setQuality(csmOn ? cfg.preset : 'low');
      if (!csmOn && this.weather) {
        this.weather.sunLight.castShadow = cfg.shadowsEnabled;
      }
    }
    if (this.dynamicReflection) {
      const dynOn = cfg.dynamicReflectionEnabled && !this.touchEnabled && this.adaptiveScaleFactor >= 0.72;
      this.dynamicReflection.setQuality(dynOn ? cfg.preset : 'low');
      this.weather?.setDynamicEnvManaged(dynOn);
    }
    if (this.rippleSim) {
      if (cfg.rippleSimulationEnabled) {
        this.rippleSim.setQuality(cfg.preset);
      } else {
        this.shared.uHasRippleTex.value = 0;
      }
    }
    // Live shader toggles for Parallax Occlusion Mapping & Leaf Translucency
    this.shared.uPomQuality.value = cfg.parallaxOcclusionEnabled
      ? cfg.preset === 'ultra'
        ? 3.0
        : cfg.preset === 'high'
          ? 2.0
          : 1.0
      : 0.0;
    this.shared.uLeafTranslucencyScale.value = cfg.leafTranslucencyEnabled ? 1.0 : 0.0;
    if (this.world) {
      const enablePlanar =
        !this.touchEnabled && (cfg.preset === 'high' || cfg.preset === 'ultra' || (cfg.preset === 'medium' && this.adaptiveScaleFactor >= 0.82));
      this.world.setPlanarReflections(enablePlanar);
    }
  }

  private collectMotionBlurEntries(focusPos: THREE.Vector3): VelocityObjectEntry[] {
    const entries: VelocityObjectEntry[] = [];
    if (!this.activeGraphicsConfig.perObjectMotionBlurEnabled) return entries;

    if (this.inCar && this.playerVehicle?.group) {
      const sp = this.fixedVel.length();
      if (sp > 1.8 || this.lastTelemetry?.isDrifting || this.lastTelemetry?.isBoosting) {
        entries.push({
          object: this.playerVehicle.group,
          velocity: this.fixedVel,
          angularSpeed: this.lastTelemetry?.isDrifting ? 4.2 : 0,
          speedBoost: this.lastTelemetry?.isBoosting ? 1.55 : this.lastTelemetry?.isDrifting ? 1.35 : 1.0,
          radius: 2.35,
          heightOffset: 0.78,
        });
      }
    } else if (!this.inCar && this.playerChar?.group) {
      this.vehicleVelScratch.set(Math.sin(this.playerChar.heading), 0, Math.cos(this.playerChar.heading));
      const onFootSp = this.playerChar.isSprinting ? 6.8 : this.playerChar.isAiming ? 0 : 2.2;
      if (this.playerChar.isSprinting) {
        this.vehicleVelScratch.multiplyScalar(onFootSp);
        entries.push({
          object: this.playerChar.group,
          velocity: this.vehicleVelScratch,
          speedBoost: 1.35,
          radius: 1.0,
          heightOffset: 1.15,
        });
      }
    }

    // Nearby fast AI traffic vehicles for genuine per-object motion blur across traffic!
    if (this.ai?.traffic) {
      for (let i = 0; i < this.ai.traffic.length && entries.length < 14; i++) {
        const tv = this.ai.traffic[i];
        if (!tv || !tv.active || !tv.vehicle.group.visible) continue;
        const dSq = tv.vehicle.pos.distanceToSquared(focusPos);
        if (dSq > 65 * 65) continue;
        const spd = Math.abs(tv.currentSpeed);
        if (spd < 3.2) continue;
        const hdg = tv.vehicle.heading;
        this.vehicleVelScratch.set(Math.sin(hdg) * spd, 0, Math.cos(hdg) * spd);
        entries.push({
          object: tv.vehicle.group,
          velocity: this.vehicleVelScratch.clone(),
          speedBoost: 1.0,
          radius: 2.1,
          heightOffset: 0.75,
        });
      }
    }

    // Active mission rival racers
    if (this.missions?.progress?.rivals?.length) {
      const rivals = this.missions.getRivalInstances();
      for (let i = 0; i < rivals.length && entries.length < 18; i++) {
        const r = rivals[i];
        if (r.vehicle.pos.distanceToSquared(focusPos) > 85 * 85) continue;
        const hdg = r.vehicle.heading;
        this.vehicleVelScratch.set(Math.sin(hdg) * r.speed, 0, Math.cos(hdg) * r.speed);
        entries.push({
          object: r.vehicle.group,
          velocity: this.vehicleVelScratch.clone(),
          speedBoost: 1.25,
          radius: 2.2,
          heightOffset: 0.75,
        });
      }
    }

    return entries;
  }

  private renderWorldFrame(dt = 1 / 60): void {
    const focusPos =
      this.screen === 'menu' && this.menuShowcaseVehicle
        ? this.menuShowcaseVehicle.pos
        : this.inCar && this.playerVehicle
          ? this.playerVehicle.pos
          : this.playerChar
            ? this.playerChar.pos
            : this.camera.position;

    // 1. Update Cascaded Shadow Maps frustums & texel-snapped cascade positions
    if (this.csmShadows && this.weather) {
      this.csmShadows.setSunState(this.shared.uSunDir.value, this.weather.sunLight.color, this.weather.sunIntensity);
      this.csmShadows.update(this.camera.position);
    }

    // 2. Update Dynamic Environment Reflection Probe around active vehicle/player
    if (this.dynamicReflection && this.weather) {
      this.dynamicReflection.setLightingState(this.weather.nightFactor, this.weather.wetness);
      this.shared.uDynamicReflStrength.value = this.dynamicReflection.getDynamicStrength();
      const hideList: THREE.Object3D[] = [];
      if (this.inCar && this.playerVehicle?.group) hideList.push(this.playerVehicle.group);
      if (this.screen === 'menu' && this.menuShowcaseVehicle?.group) hideList.push(this.menuShowcaseVehicle.group);
      this.dynamicReflection.update(performance.now(), focusPos, hideList);
    }

    const doFinalRender = () => {
      if (this.postPipeline && this.weather) {
        this.tmpScratchA.copy(this.shared.uSunDir.value).normalize();
        this.sunColorScratch.copy(this.shared.uSunColor.value);
        const fogCol =
          this.scene.fog instanceof THREE.FogExp2
            ? this.scene.fog.color
            : this.shared.uSkyHorizonColor.value;
        const heatSources = this.vfx?.getHeatSources() ?? [];
        const focusHeatSources: Array<{ worldPos: THREE.Vector3; radius: number; intensity: number }> = [...heatSources];
        // Add live exhaust/nitro thermal shimmer source behind player vehicle when revving or boosting!
        if (this.inCar && this.playerVehicle && this.screen === 'playing') {
          const rpmFrac = (this.lastTelemetry?.rpm ?? 0) / Math.max(4000, this.playerVehicle.spec.physics.redlineRpm);
          const load = this.lastTelemetry?.isBoosting ? 1.65 : Math.max(0, rpmFrac - 0.45) * 1.25;
          if (load > 0.12) {
            const hdg = this.playerVehicle.heading;
            focusHeatSources.push({
              worldPos: new THREE.Vector3(
                this.playerVehicle.pos.x - Math.sin(hdg) * 2.35,
                this.playerVehicle.pos.y + 0.55,
                this.playerVehicle.pos.z - Math.cos(hdg) * 2.35
              ),
              radius: this.lastTelemetry?.isBoosting ? 2.8 : 1.85,
              intensity: load,
            });
          }
        }

        const sunHeatFactor =
          this.weather.weather === 'clear' ? 0.72 : this.weather.weather === 'partly_cloudy' ? 0.35 : 0.05;
        const heatIntensity = (0.0019 + sunHeatFactor * 0.0016) * (this.activeGraphicsConfig.heatHazeEnabled ? 1.0 : 0.0);
        this.shared.uHeatIntensity.value = heatIntensity;

        const velocityEntries =
          this.screen === 'playing' || this.screen === 'menu'
            ? this.collectMotionBlurEntries(focusPos)
            : [];

        this.postPipeline.render(
          this.scene,
          this.camera,
          this.tmpScratchA,
          this.sunColorScratch,
          fogCol,
          this.weather.nightFactor,
          this.scene.fog instanceof THREE.FogExp2 ? this.scene.fog.density : 0.001,
          this.elapsedTime,
          {
            dt,
            heatIntensity,
            heatSources: focusHeatSources,
            sunHeatFactor,
            windDir: this.weather.windDir,
            velocityEntries,
            wetness: this.weather.wetness,
          }
        );
      } else {
        this.renderer.render(this.scene, this.camera);
      }
    };

    if (this.world?.oceanSystem && this.weather) {
      this.tmpScratchA.copy(this.shared.uSunDir.value).normalize();
      this.sunColorScratch.copy(this.shared.uSunColor.value);
      this.world.oceanSystem.renderWithReflection(
        this.renderer,
        this.scene,
        this.camera,
        this.tmpScratchA,
        this.sunColorScratch,
        this.shared.uSkyTopColor.value,
        this.shared.uSkyHorizonColor.value,
        this.weather.nightFactor,
        this.elapsedTime
      );
    }
    doFinalRender();
  }

  private startLoop(): void {
    this.lastFrameMs = performance.now();
    const tick = (nowMs: number) => {
      this.rafId = requestAnimationFrame(tick);
      if (this.isHidden) {
        this.lastFrameMs = nowMs;
        return;
      }

      const rawDtMs = Math.max(0.1, nowMs - this.lastFrameMs);
      const fpsCap = this.saveSystem.state.settings.frameRateLimit;
      if (fpsCap > 0) {
        const minFrameMs = 1000 / fpsCap;
        if (nowMs - this.lastRenderMs < minFrameMs - 1.2) return;
      }
      this.lastRenderMs = nowMs;
      this.lastFrameMs = nowMs;
      const dtMs = Math.min(rawDtMs, 50);
      const dt = dtMs * 0.001;
      this.elapsedTime += dt;

      this.stepAutoQuality(dt);

      if (this.screen === 'garage') {
        const r0 = performance.now();
        this.showroom.updateAndRender(
          this.renderer,
          dt,
          this.renderer.domElement.clientWidth / Math.max(1, this.renderer.domElement.clientHeight)
        );
        const rMs = performance.now() - r0;
        this.lastPerfSnap = this.perfMonitor.recordFrame(rawDtMs, 0, rMs, {
          drawCalls: this.renderer.info.render.calls,
          triangles: this.renderer.info.render.triangles,
          loadedChunks: 0,
          totalChunks: 0,
          activeVehicles: 1,
          activeNpcs: 0,
          physicsMs: 0,
          renderMs: rMs,
          preset: this.activeGraphicsConfig.preset,
          resolutionScale: this.lastAppliedScale,
          adaptiveActive: this.adaptiveActive,
        });
        return;
      }

      if (this.screen === 'menu') {
        this.updateMenuBackdrop(dt, rawDtMs);
        return;
      }

      const isSimRunning = this.screen === 'playing';
      const s = this.saveSystem.state.settings;
      const frameIn = this.input.poll(s.transmission === 'manual', s.steeringSensitivity);

      const pStart = performance.now();
      const simDt = isSimRunning ? dt : 0;
      const wetness = this.weather?.wetness ?? 0.05;

      if (isSimRunning && frameIn.interact) {
        this.handleEnterExitOrDealership();
      }

      if (isSimRunning && this.inCar) {
        this.vehicleCtrlIn.throttle = frameIn.throttle;
        this.vehicleCtrlIn.brake = frameIn.brake;
        this.vehicleCtrlIn.steer = frameIn.steer;
        this.vehicleCtrlIn.handbrake = frameIn.handbrake;
        this.vehicleCtrlIn.boost = frameIn.boost;
        this.vehicleCtrlIn.shiftUp = frameIn.shiftUp;
        this.vehicleCtrlIn.shiftDown = frameIn.shiftDown;

        this.accumulator = Math.min(this.accumulator + simDt, FIXED_DT * 4);
        while (this.accumulator >= FIXED_DT) {
          const tel = this.physics.stepFixed(
            FIXED_DT,
            this.vehicleCtrlIn,
            wetness,
            this.fixedPos,
            this.fixedQuat,
            this.fixedVel
          );
          if (tel) this.lastTelemetry = tel;
          this.accumulator -= FIXED_DT;
        }
      } else {
        this.accumulator = 0;
      }

      const interp = this.physics.sampleInterpolated(
        isSimRunning ? this.accumulator / FIXED_DT : 1,
        this.interpPos,
        this.interpQuat
      );
      this.interpWheels = interp.wheelSpin;

      if (isSimRunning) {
        this.stepGameplaySimulation(simDt, frameIn);
      }

      const physMs = performance.now() - pStart;

      const rStart = performance.now();
      const focusPos = this.inCar ? this.playerVehicle.pos : this.playerChar.pos;
      this.world.updateStreaming(focusPos, this.activeGraphicsConfig);
      this.world.updateSeasonColors(this.weather.getSeasonLabel().toLowerCase(), this.weather.nightFactor);
      this.world.updateAmbience(this.elapsedTime, this.activeGraphicsConfig);

      // CRITICAL AAA SKY FIX: Pass camera.position so Rayleigh+Mie sky dome ALWAYS stays centered inside camera.far!
      this.weather.update(
        simDt || (this.screen === 'worldmap' ? 0 : dt * 0.25),
        this.elapsedTime,
        focusPos,
        this.camera.position,
        this.activeGraphicsConfig.preset,
        1.0
      );

      this.ai.update(
        simDt,
        this.elapsedTime,
        focusPos,
        this.inCar ? this.playerVehicle.heading : this.playerChar.heading,
        this.inCar,
        this.weather.nightFactor,
        () => this.audio.playHonk()
      );

      // GPU 2D Wave-Equation Ripple Simulation (Ocean surf, Sierra Falls cascade & Rain ripples!)
      if (this.rippleSim) {
        this.rippleSim.setRainIntensity(this.weather.getRainIntensity());
        const waterSurfX = 418 + Math.sin(this.elapsedTime * 0.4) * 18;
        const waterSurfZ = -35 + Math.cos(this.elapsedTime * 0.31) * 85;
        this.coastalRippleTimer += dt;
        if (this.coastalRippleTimer >= 1.15) {
          this.coastalRippleTimer = 0;
          this.rippleSim.addRipple(waterSurfX, waterSurfZ, 0.55 + Math.random() * 0.25, 2.2, 9.5);
        }
        // Sierra Falls waterfall plunge pool ripples when nearby
        if (this.world?.waterfallImpactPos) {
          const wf = this.world.waterfallImpactPos;
          if (Math.hypot(focusPos.x - wf.x, focusPos.z - wf.z) < 160) {
            this.waterfallRippleTimer += dt;
            if (this.waterfallRippleTimer >= 0.45) {
              this.waterfallRippleTimer = 0;
              this.rippleSim.addRipple(
                wf.x + (Math.random() - 0.5) * 3.5,
                wf.z + (Math.random() - 0.5) * 2.5,
                0.78,
                2.4,
                8.2
              );
            }
          }
        }
        this.rippleSim.update(dt, focusPos.x, focusPos.z, 420);
      }

      if (isSimRunning) {
        this.vfx.update(
          simDt,
          this.elapsedTime,
          this.shared.uSunDir.value,
          this.shared.uSunColor.value,
          this.weather.windDir
        );
      }

      if (this.inCar) {
        this.cameraRig.updateDriving(
          this.camera,
          isSimRunning ? dt : dt * 0.2,
          this.elapsedTime,
          this.playerVehicle.pos,
          this.playerVehicle.heading,
          true,
          this.playerVehicle.measuredH,
          this.lastTelemetry.forwardSpeedMps,
          this.lastTelemetry.longitudinalG,
          this.lastTelemetry.isBoosting,
          this.screen === 'paused'
        );
      } else {
        this.cameraRig.updateOnFoot(
          this.camera,
          isSimRunning ? dt : dt * 0.2,
          this.playerChar.pos,
          this.playerChar.heading,
          this.playerChar.isAiming,
          this.playerChar.isSprinting
        );
      }

      this.renderWorldFrame(dt);
      const renderMs = performance.now() - rStart;

      const distLabel = getDistrictLabel(focusPos.x, focusPos.z);
      this.audio.updateContinuousAudio(
        dt,
        this.lastTelemetry.rpm,
        this.playerVehicle.spec.physics.redlineRpm,
        this.lastTelemetry.speedKmh,
        this.vehicleCtrlIn.throttle,
        this.lastTelemetry.isDrifting,
        this.lastTelemetry.isBoosting,
        this.inCar && isSimRunning,
        this.weather.getRainIntensity(),
        distLabel.includes('WATERFRONT') || distLabel.includes('DOCKS'),
        distLabel.includes('DOWNTOWN'),
        false,
        this.elapsedTime
      );

      this.lastPerfSnap = this.perfMonitor.recordFrame(rawDtMs, physMs, renderMs, {
        drawCalls: this.renderer.info.render.calls,
        triangles: this.renderer.info.render.triangles,
        loadedChunks: this.world.getLoadedChunkCount(),
        totalChunks: this.world.getTotalChunkCount(),
        activeVehicles: this.ai.getActiveVehicleCount() + (this.inCar ? 1 : 0) + this.missions.getActiveRivalCount(),
        activeNpcs: this.ai.getActiveNPCCount(),
        physicsMs: physMs,
        renderMs,
        preset: this.activeGraphicsConfig.preset,
        resolutionScale: this.lastAppliedScale,
        adaptiveActive: this.adaptiveActive,
      });

      this.stepUiTimers(dt);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private updateMenuBackdrop(dt: number, rawDtMs: number): void {
    this.input.poll(false, 1.0);
    this.menuShowcaseVehicle.group.visible = true;
    this.menuShowcaseVehicle.headLightsMat.emissiveIntensity = 2.4;
    this.menuShowcaseVehicle.brakeLightsMat.emissiveIntensity = 1.4;

    this.world.updateStreaming(this.menuShowcaseVehicle.pos, this.activeGraphicsConfig);
    this.world.updateAmbience(this.elapsedTime, this.activeGraphicsConfig);
    this.weather.update(
      dt,
      this.elapsedTime,
      this.menuShowcaseVehicle.pos,
      this.camera.position,
      this.activeGraphicsConfig.preset,
      1.0
    );
    this.ai.update(dt, this.elapsedTime, this.menuShowcaseVehicle.pos, 0, false, this.weather.nightFactor);
    this.cameraRig.updateMenuCinematic(this.camera, this.elapsedTime);

    const r0 = performance.now();
    this.vfx?.update(dt, this.elapsedTime, this.shared.uSunDir.value, this.shared.uSunColor.value, this.weather.windDir);
    this.rippleSim?.update(dt, this.menuShowcaseVehicle.pos.x, this.menuShowcaseVehicle.pos.z, 420);
    this.renderWorldFrame(dt);
    const renderMs = performance.now() - r0;

    this.audio.updateContinuousAudio(
      dt,
      1000,
      8000,
      0,
      0,
      false,
      false,
      false,
      0,
      true,
      true,
      true,
      this.elapsedTime
    );

    this.lastPerfSnap = this.perfMonitor.recordFrame(rawDtMs, 0, renderMs, {
      drawCalls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
      loadedChunks: this.world.getLoadedChunkCount(),
      totalChunks: this.world.getTotalChunkCount(),
      activeVehicles: this.ai.getActiveVehicleCount(),
      activeNpcs: this.ai.getActiveNPCCount(),
      physicsMs: 0,
      renderMs,
      preset: this.activeGraphicsConfig.preset,
      resolutionScale: this.lastAppliedScale,
      adaptiveActive: this.adaptiveActive,
    });
    this.stepUiTimers(dt);
  }

  private stepGameplaySimulation(dt: number, frameIn: DrivingInputState): void {
    this.stationCooldown = Math.max(0, this.stationCooldown - dt);
    this.weaponFireCooldown = Math.max(0, this.weaponFireCooldown - dt);
    this.hitMarkerTimer = Math.max(0, this.hitMarkerTimer - dt);
    this.wantedHeat = Math.max(0, this.wantedHeat - dt * 0.35);
    if (this.reloadTimer > 0) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0) {
        this.reloadTimer = 0;
        const ammo = this.weaponAmmo[this.playerChar.weaponId];
        if (ammo && ammo.magMax > 0) {
          if (ammo.reserve === 999) {
            ammo.mag = ammo.magMax;
          } else {
            const need = ammo.magMax - ammo.mag;
            const take = Math.min(need, ammo.reserve);
            ammo.mag += take;
            ammo.reserve -= take;
          }
          this.audio.playReload();
          this.callbacks.onToast?.(`${getWeaponSpec(this.playerChar.weaponId).name} reloaded`, 'info');
        }
      }
    }

    const s = this.saveSystem.state;

    if (this.inCar) {
      if (!this.lastTelemetry) {
        const snap = this.physics.getTelemetrySnapshot();
        if (snap) this.lastTelemetry = snap;
      }
      if (this.interpPos && this.interpQuat) {
        syncVehicleVisual(
          this.playerVehicle,
          this.interpPos,
          this.interpQuat,
          this.fixedVel,
          this.lastTelemetry,
          this.interpWheels,
          dt,
          this.elapsedTime
        );
      }
      this.playerVehicle.damageLevel = this.lastTelemetry.damage;
      this.playerVehicle.indicatorState = frameIn.indicatorLeft ? -1 : frameIn.indicatorRight ? 1 : 0;
      updateVehicleVisualLights(this.playerVehicle, this.elapsedTime, this.weather.nightFactor);

      const tel = this.lastTelemetry;
      const speedAbs = Math.abs(tel.forwardSpeedMps);

      if (tel.isBoosting && !this.wasBoosting) {
        this.triggerHaptic(14);
      }
      this.wasBoosting = tel.isBoosting;

      if (tel.lastImpactForce > 0.22) {
        this.vehicleCondition = Math.max(0, 100 - tel.damage);
        applyVehicleDamage(this.playerVehicle, tel.damage);
        this.cameraRig.addShake(Math.min(1.0, tel.lastImpactForce * 1.15));
        this.audio.playCollision(tel.lastImpactForce);
        if (tel.lastImpactForce > 0.42) this.triggerHaptic([22, 25, 32]);
        this.tmpScratchA.set(this.playerVehicle.pos.x, this.playerVehicle.pos.y + 0.55, this.playerVehicle.pos.z);
        this.tmpScratchB.set(-Math.sin(this.playerVehicle.heading), 0.25, -Math.cos(this.playerVehicle.heading));
        this.vfx.emitSparks(this.tmpScratchA, this.tmpScratchB, 10);
        tel.lastImpactForce = 0;
      }

      this.tmpScratchA.set(
        this.playerVehicle.pos.x - Math.sin(this.playerVehicle.heading) * 1.45,
        this.playerVehicle.pos.y + 0.18,
        this.playerVehicle.pos.z - Math.cos(this.playerVehicle.heading) * 1.45
      );
      if (this.weather.wetness > 0.25 && speedAbs > 7 && this.activeGraphicsConfig.particleScale > 0.2) {
        this.vfx.emitWaterSpray(this.tmpScratchA, this.fixedVel, this.weather.wetness);
        if (this.rippleSim && Math.random() < 0.35) {
          this.rippleSim.addRipple(this.tmpScratchA.x, this.tmpScratchA.z, 0.42, 1.8, 8.5);
        }
      }

      // Volumetric FBM Exhaust Smoke + Nitro Heat Distortion Plume
      this.exhaustSmokeTimer += dt;
      const loadFactor = tel.isBoosting ? 1.0 : Math.min(1, tel.rpm / Math.max(4200, this.playerVehicle.spec.physics.redlineRpm));
      if (this.exhaustSmokeTimer >= (tel.isBoosting ? 0.035 : 0.085) && this.activeGraphicsConfig.volumetricSmokeEnabled) {
        this.exhaustSmokeTimer = 0;
        const backDir = this.tmpScratchB.set(-Math.sin(this.playerVehicle.heading), 0, -Math.cos(this.playerVehicle.heading));
        this.vfx.emitExhaustSmoke(this.tmpScratchA, backDir, loadFactor, tel.isBoosting);
        if (tel.isBoosting && Math.random() < 0.45) {
          this.vfx.emitBackfire(this.tmpScratchA, backDir, false);
        }
      }

      let driftGain = 0;
      if (tel.isDrifting && speedAbs > 6.5) {
        this.driftComboScore += (speedAbs * 4.2 + Math.abs(tel.driftAngleDeg) * 2.2) * dt;
        this.driftComboTimer = 1.15;
        this.wasDrifting = true;
        driftGain = this.driftComboScore * 0.15;
        this.skidTimer += dt;
        if (this.activeGraphicsConfig.particleScale > 0.25 && this.skidTimer > 0.05) {
          this.skidTimer = 0;
          this.vfx.emitTireSmoke(this.tmpScratchA, this.fixedVel, 1.0);
          this.vfx.addSkidMark(this.tmpScratchA, this.playerVehicle.heading, 2.0, 0.72);
        }
      } else if (this.wasDrifting) {
        this.driftComboTimer -= dt;
        if (this.driftComboTimer <= 0) {
          if (this.driftComboScore > 140) {
            const bonusCredits = Math.min(250, Math.round(this.driftComboScore * 0.12));
            this.saveSystem.addCredits(bonusCredits);
            this.saveSystem.state.career.driftScoreTotal += Math.round(this.driftComboScore);
            const xpRes = this.saveSystem.addXp(Math.round(this.driftComboScore * 0.05));
            this.audio.playCheckpoint();
            this.triggerHaptic([16, 22, 16]);
            this.callbacks.onToast?.(`Clean Drift! +${Math.round(this.driftComboScore)} pts · +₵${bonusCredits}`, 'success');
            if (xpRes.leveledUp) this.callbacks.onToast?.(`Career Level ${xpRes.level}: ${xpRes.title}!`, 'success');
            this.callbacks.onSaveChanged?.(this.saveSystem.state);
          }
          this.driftComboScore = 0;
          this.wasDrifting = false;
        }
      }

      const finished = this.missions.update(
        dt,
        this.elapsedTime,
        this.playerVehicle.pos,
        driftGain,
        this.vehicleCondition,
        () => {
          this.audio.playCheckpoint();
          this.triggerHaptic(14);
        }
      );
      if (finished) this.handleMissionFinished(finished);

      s.career.distanceDrivenKm += (speedAbs * dt) / 1000;
    } else {
      // === FULL GTA-STYLE ON-FOOT EXPLORATION & 7-WEAPON COMBAT ===
      if (frameIn.weaponSlot !== null) {
        this.selectWeaponBySlot(frameIn.weaponSlot);
      } else if (frameIn.cycleWeaponDelta !== 0) {
        this.cycleWeapon(frameIn.cycleWeaponDelta);
      }
      if (frameIn.cycleOutfit) {
        this.cyclePlayerOutfit();
      }
      if (frameIn.reloadWeapon) {
        this.reloadCurrentWeapon();
      }

      const wantFire = frameIn.fireWeapon || frameIn.fireWeaponJustPressed || this.pendingProgrammaticFire;
      this.pendingProgrammaticFire = false;
      const aimLocked = frameIn.aimWeapon || wantFire;
      this.playerChar.setAiming(aimLocked);

      stepPlayerOnFoot(
        this.playerChar,
        frameIn.moveX,
        frameIn.moveZ,
        this.cameraRig.camYaw,
        frameIn.sprint,
        frameIn.jump,
        dt,
        this.world.colliders,
        aimLocked,
        this.elapsedTime
      );

      if (wantFire && this.weaponFireCooldown <= 0 && this.reloadTimer <= 0) {
        this.fireCurrentWeapon();
      }

      updateVehicleVisualLights(this.playerVehicle, this.elapsedTime, this.weather.nightFactor);
      const finished = this.missions.update(
        dt,
        this.elapsedTime,
        this.playerChar.pos,
        0,
        this.vehicleCondition,
        () => {
          this.audio.playCheckpoint();
          this.triggerHaptic(14);
        }
      );
      if (finished) this.handleMissionFinished(finished);
    }

    const focusPos = this.inCar ? this.playerVehicle.pos : this.playerChar.pos;
    const focusSpeed = this.inCar ? Math.abs(this.lastTelemetry.forwardSpeedMps) : 0;

    for (let i = 0; i < LANDMARKS.length; i++) {
      const lm = LANDMARKS[i];
      if (s.career.discoveredLandmarks.includes(lm.id)) continue;
      if (Math.hypot(focusPos.x - lm.x, focusPos.z - lm.z) < (lm.radius ?? 28)) {
        if (this.saveSystem.discoverLandmark(lm.id, 250, 80)) {
          this.audio.playRewardChime();
          this.triggerHaptic([18, 24, 18]);
          this.callbacks.onToast?.(`Landmark Discovered: ${lm.name} (+₵250 · +80 XP)`, 'success');
          this.callbacks.onSaveChanged?.(this.saveSystem.state);
        }
      }
    }

    this.nearbyPrompt = null;
    this.nearbyPromptIsAction = false;
    this.nearbyInteractShortLabel = null;
    const useTouchText = this.touchEnabled;

    for (let i = 0; i < SERVICE_STATIONS.length; i++) {
      const st = SERVICE_STATIONS[i];
      const d = Math.hypot(focusPos.x - st.x, focusPos.z - st.z);
      if (d < (st.radius ?? 12)) {
        if (st.type === 'service') {
          if (this.inCar && this.stationCooldown <= 0 && focusSpeed < 4.5) {
            this.vehicleCondition = 100;
            this.physics.refuelAndRepair();
            applyVehicleDamage(this.playerVehicle, 0);
            this.stationCooldown = 6.0;
            this.saveSystem.saveNow();
            this.audio.playRewardChime();
            this.triggerHaptic([14, 20, 14]);
            this.callbacks.onToast?.(`${st.name}: Repaired 100% & Nitro Refilled (Free)`, 'success');
          } else if (!this.inCar) {
            this.nearbyPrompt = useTouchText ? `Tap ENTER · ${this.playerVehicle.spec.name}` : `[E] Enter ${this.playerVehicle.spec.name} · ${st.name}`;
            this.nearbyPromptIsAction = true;
            this.nearbyInteractShortLabel = 'ENTER';
          }
        } else if (this.inCar && focusSpeed < 1.8) {
          this.nearbyPrompt = useTouchText
            ? `Tap GARAGE for ${st.name} · Tap EXIT for On-Foot Weapons`
            : `[G] Enter ${st.name} Dealership · [E] Exit Car`;
          this.nearbyPromptIsAction = true;
          this.nearbyInteractShortLabel = 'EXIT';
        }
      }
    }

    if (!this.inCar && !this.nearbyPrompt) {
      const dOwn = Math.hypot(this.playerVehicle.pos.x - this.playerChar.pos.x, this.playerVehicle.pos.z - this.playerChar.pos.z);
      if (dOwn < 6.5) {
        this.nearbyPrompt = useTouchText
          ? `Tap ENTER · Drive ${this.playerVehicle.spec.name}`
          : `[E] Enter ${this.playerVehicle.spec.name} · 1-7 Weapons · Click/F Fire`;
        this.nearbyPromptIsAction = true;
        this.nearbyInteractShortLabel = 'ENTER';
      } else {
        const parked = this.ai.findNearestEnterableCar(this.playerChar.pos, 7.5);
        if (parked) {
          this.nearbyPrompt = useTouchText
            ? `Tap ENTER · Drive ${parked.vehicle.spec.name}`
            : `[E] Drive ${parked.vehicle.spec.name} · 1-7 Weapons · Click/F Fire`;
          this.nearbyPromptIsAction = true;
          this.nearbyInteractShortLabel = 'DRIVE';
        } else {
          this.nearbyPrompt = useTouchText
            ? 'ON FOOT · Move near any car & tap ENTER · Tap WEAPON / FIRE'
            : 'ON FOOT · [WASD] Walk · [1-7] Weapons · [Click / F] Fire · [E] Enter Vehicle';
        }
      }
    } else if (this.inCar && !this.nearbyPrompt) {
      // ALWAYS give clear, immediate Exit Car hint while driving!
      this.nearbyPrompt = useTouchText
        ? 'Tap EXIT anytime to get out of car & use weapons!'
        : '[E] Exit Car & Explore on Foot · [J] Events · [M] Map';
      this.nearbyPromptIsAction = true;
      this.nearbyInteractShortLabel = 'EXIT';
    }

    if (this.activeRouteWorldMarker && this.activeRoutePts.length > 0 && !this.missions.progress.activeMission) {
      let nearestIdx = 0;
      let bestSq = Infinity;
      for (let i = 0; i < this.activeRoutePts.length; i++) {
        const pt = this.activeRoutePts[i];
        const dSq = (pt.x - focusPos.x) ** 2 + (pt.z - focusPos.z) ** 2;
        if (dSq < bestSq) {
          bestSq = dSq;
          nearestIdx = i;
        }
      }
      const targetIdx = Math.min(this.activeRoutePts.length - 1, nearestIdx + (bestSq < 100 ? 2 : 0));
      const pt = this.activeRoutePts[targetIdx];
      const ty = getDriveHeight(pt.x, pt.z);
      this.activeRouteWorldMarker.visible = true;
      this.activeRouteWorldMarker.position.set(pt.x, ty + 4.2 + Math.sin(this.elapsedTime * 4) * 0.45, pt.z);
      this.activeRouteWorldMarker.rotation.y = this.elapsedTime * 1.8;
      if (nearestIdx === this.activeRoutePts.length - 1 && bestSq < 144) {
        this.clearNavigationRoute();
        this.callbacks.onToast?.(`Arrived at ${this.activeRouteLabel ?? 'destination'}`, 'info');
      }
    } else if (this.activeRouteWorldMarker) {
      this.activeRouteWorldMarker.visible = false;
    }
  }

  private stepUiTimers(dt: number): void {
    this.hudTimer += dt;
    if (this.hudTimer >= 1 / 15) {
      this.hudTimer = 0;
      this.emitHudSnapshot();
    }

    this.minimapTimer += dt;
    if (this.minimapTimer >= 1 / 20) {
      this.minimapTimer = 0;
      const miniCanvas = document.getElementById('minimap-canvas') as HTMLCanvasElement | null;
      if (miniCanvas && this.screen === 'playing') {
        this.renderMinimap(miniCanvas);
      }
    }

    if (this.debugVisible) {
      this.debugTimer += dt;
      if (this.debugTimer >= 0.16) {
        this.debugTimer = 0;
        this.updateDebugPanelDom();
      }
    }

    if (this.screen === 'playing') {
      this.autosaveTimer += dt;
      if (this.autosaveTimer >= 5.0) {
        this.autosaveTimer = 0;
        this.persistSafePosition();
      }
    }
  }

  private handleInputAction(action: Parameters<ActionCallback>[0]): void {
    if (!this.ready) return;
    this.audio.unlock();
    this.audio.playUiClick();

    if (action === 'debug') {
      this.toggleDebugPanel();
      return;
    }
    if (action === 'pause') {
      if (this.screen === 'garage' || this.screen === 'worldmap' || this.screen === 'career' || this.screen === 'settings') {
        this.closeOverlayScreen();
      } else if (this.screen === 'playing') {
        this.setScreen('paused');
      } else if (this.screen === 'paused') {
        this.setScreen('playing');
      }
      return;
    }
    if (action === 'map') {
      if (this.screen === 'playing' || this.screen === 'worldmap') {
        if (this.screen === 'worldmap') this.closeOverlayScreen();
        else this.openWorldMap();
      }
      return;
    }
    if (action === 'garage') {
      if (this.screen === 'playing') this.openGarage(this.saveSystem.state.equippedVehicleId);
      else if (this.screen === 'garage') this.closeOverlayScreen();
      return;
    }
    if (action === 'career') {
      if (this.screen === 'playing') this.openCareer();
      else if (this.screen === 'career') this.closeOverlayScreen();
      return;
    }
    if (action === 'save') {
      if (this.screen === 'playing') this.saveNowManual();
      return;
    }

    if (this.screen !== 'playing') return;

    if (action === 'toggleAutoThrottle') {
      this.toggleTouchAutoThrottle();
    } else if (action === 'camera') {
      const nextMode = this.cameraRig.cycle();
      this.applyCockpitVisibility();
      this.triggerHaptic(10);
      this.callbacks.onToast?.(`Camera: ${nextMode}`, 'info');
    } else if (action === 'reset') {
      this.triggerHaptic(12);
      this.recoverVehicleToNearestRoad();
    } else if (action === 'lights') {
      this.playerVehicle.highBeam = !this.playerVehicle.highBeam;
      this.triggerHaptic(10);
      this.callbacks.onToast?.(this.playerVehicle.highBeam ? 'Headlights: High Beam' : 'Headlights: Standard', 'info');
    } else if (action === 'horn') {
      this.audio.playHonk();
    } else if (action === 'interact') {
      this.handleEnterExitOrDealership();
    }
  }

  // ==================== GTA-STYLE ON-FOOT WEAPONS & COMBAT ====================
  public selectWeaponBySlot(slot: number): void {
    const spec = WEAPON_SPECS.find((w) => w.slot === slot);
    if (!spec) return;
    this.reloadTimer = 0;
    this.playerChar.setWeapon(spec.id);
    this.audio.playUiClick();
    this.triggerHaptic(8);
    const a = this.weaponAmmo[spec.id];
    this.callbacks.onToast?.(
      spec.id === 'fists' ? `Equipped: ${spec.name}` : `Equipped: ${spec.name} (${a.mag}/${a.reserve === 999 ? '∞' : a.reserve})`,
      'info'
    );
    this.emitHudSnapshot();
  }

  public cycleWeapon(delta: number): void {
    const curSpec = getWeaponSpec(this.playerChar.weaponId);
    const nextSlot = ((curSpec.slot - 1 + (delta >= 0 ? 1 : -1) + WEAPON_SPECS.length) % WEAPON_SPECS.length) + 1;
    this.selectWeaponBySlot(nextSlot);
  }

  public reloadCurrentWeapon(): void {
    if (this.inCar) return;
    const id = this.playerChar.weaponId;
    if (id === 'fists' || this.reloadTimer > 0) return;
    const a = this.weaponAmmo[id];
    if (!a || a.magMax <= 0 || a.mag >= a.magMax) return;
    if (a.reserve <= 0) {
      this.callbacks.onToast?.('Out of reserve ammo', 'warn');
      return;
    }
    this.reloadTimer = id === 'shotgun' || id === 'sniper' || id === 'rpg' ? 1.55 : 1.15;
    this.audio.playReload();
    this.callbacks.onToast?.('Reloading...', 'info');
  }

  public triggerFireWeaponPublic(): void {
    if (this.screen !== 'playing' || this.inCar) return;
    this.pendingProgrammaticFire = true;
    if (this.weaponFireCooldown <= 0 && this.reloadTimer <= 0) {
      this.pendingProgrammaticFire = false;
      this.fireCurrentWeapon();
    }
  }

  public cyclePlayerOutfit(): void {
    if (this.inCar) return;
    const next: HumanOutfitId = this.playerChar.currentOutfit === 'player_street' ? 'player_tactical' : 'player_street';
    this.playerChar.setOutfit(next);
    this.audio.playUiClick();
    this.callbacks.onToast?.(`Outfit: ${this.playerChar.outfitLabel}`, 'info');
    this.emitHudSnapshot();
  }

  private fireCurrentWeapon(): void {
    const id = this.playerChar.weaponId;
    const spec = getWeaponSpec(id);
    const ammo = this.weaponAmmo[id];
    this.weaponFireCooldown = 1 / Math.max(0.4, spec.fireRate);

    if (id === 'fists') {
      const atkKind = this.meleeToggle;
      this.meleeToggle = this.meleeToggle === 'punch' ? 'kick' : 'punch';
      this.playerChar.triggerAttack(atkKind);
      this.audio.playWeaponFire('punch');
      this.triggerHaptic(14);

      const origin = this.tmpScratchA.set(this.playerChar.pos.x, this.playerChar.pos.y + 1.25, this.playerChar.pos.z);
      const dir = this.tmpScratchB.set(Math.sin(this.playerChar.heading), 0, Math.cos(this.playerChar.heading));
      const hit = this.ai.applyWeaponHitToNPC(origin, dir, spec.range, spec.damage * 1.4, true);
      if (hit) {
        this.hitMarkerTimer = 0.28;
        this.cameraRig.addShake(0.14);
        this.vfx.emitSparks(hit.hitPos, dir, 6);
        this.wantedHeat = Math.min(5, this.wantedHeat + (hit.isPolice ? 2.2 : 0.6));
        this.callbacks.onToast?.(hit.downed ? 'Target knocked out!' : (atkKind === 'kick' ? 'Roundhouse Kick Hit!' : 'Punch Landed!'), 'success');
      }
      return;
    }

    if (!ammo || ammo.mag <= 0) {
      this.audio.playUiClick();
      if (ammo && ammo.reserve > 0) {
        this.reloadCurrentWeapon();
      } else {
        this.callbacks.onToast?.('No ammo — press R to restock or switch weapons [1-7]', 'warn');
        // Emergency street resupply from unlimited reserve for open-world fun
        if (ammo) {
          ammo.reserve = ammo.magMax * 3;
          this.reloadCurrentWeapon();
        }
      }
      return;
    }

    ammo.mag = Math.max(0, ammo.mag - 1);
    this.playerChar.triggerRecoil();
    this.audio.playWeaponFire(spec.soundKind);
    this.triggerHaptic(spec.isExplosive ? [28, 35, 28] : 12);
    this.cameraRig.addShake(spec.recoil * 0.9);

    // World-space muzzle position
    this.playerChar.group.updateMatrixWorld(true);
    const muzzlePos = new THREE.Vector3();
    this.playerChar.muzzlePoint.getWorldPosition(muzzlePos);

    // Camera/aim ray direction (hits straight through crosshair!)
    const camDir = new THREE.Vector3();
    this.camera.getWorldDirection(camDir);
    // Flatten slight upward camera bias toward crosshair center in third-person
    const aimOrigin = new THREE.Vector3().copy(muzzlePos);
    const targetPoint = new THREE.Vector3().copy(this.camera.position).addScaledVector(camDir, spec.range);
    const baseDir = targetPoint.clone().sub(aimOrigin).normalize();

    if (spec.isExplosive) {
      const impactDist = 36;
      const impactPos = new THREE.Vector3().copy(aimOrigin).addScaledVector(baseDir, impactDist);
      impactPos.y = Math.max(getDriveHeight(impactPos.x, impactPos.z) + 0.35, impactPos.y);
      this.vfx.emitMuzzleFlash(muzzlePos, baseDir);
      this.vfx.emitTracer(muzzlePos, impactPos, 0xff6b2b);
      this.vfx.emitExplosion(impactPos);
      this.audio.playExplosion();
      this.cameraRig.addShake(0.95);
      this.ai.panicPedestriansNear(impactPos, 42);
      this.wantedHeat = Math.min(5, this.wantedHeat + 2.0);
      this.callbacks.onToast?.('RPG-7 Detonation!', 'warn');
      return;
    }

    this.vfx.emitMuzzleFlash(muzzlePos, baseDir);
    this.ai.panicPedestriansNear(muzzlePos, 32);

    let anyHit = false;
    for (let p = 0; p < spec.pellets; p++) {
      const spreadX = (Math.random() - 0.5) * spec.spread * 2;
      const spreadY = (Math.random() - 0.5) * spec.spread * 2;
      const shotDir = baseDir.clone();
      shotDir.x += spreadX;
      shotDir.y += spreadY;
      shotDir.normalize();

      const endPos = new THREE.Vector3().copy(aimOrigin).addScaledVector(shotDir, Math.min(spec.range, 85));
      endPos.y = Math.max(getDriveHeight(endPos.x, endPos.z) + 0.05, endPos.y);
      this.vfx.emitTracer(muzzlePos, endPos, spec.tracerColor);

      const hit = this.ai.applyWeaponHitToNPC(aimOrigin, shotDir, spec.range, spec.damage, false);
      if (hit) {
        anyHit = true;
        this.vfx.emitSparks(hit.hitPos, shotDir.clone().negate(), 6);
        this.wantedHeat = Math.min(5, this.wantedHeat + (hit.isPolice ? 1.8 : 0.45));
        if (hit.downed) {
          this.callbacks.onToast?.(hit.isPolice ? 'Solara PD alerted — Police heat raised!' : 'Target neutralized', 'warn');
        }
      }
    }

    if (anyHit) {
      this.hitMarkerTimer = 0.24;
    }
  }

  public handleEnterExitOrDealershipPublic(): void {
    if (this.screen === 'playing') this.handleEnterExitOrDealership();
  }

  private handleEnterExitOrDealership(): void {
    if (this.inCar) {
      // CRITICAL USER REQUEST FIX: Exiting car NEVER gets blocked by speed > 4.0 or manual transmission!
      // Immediately bring vehicle smoothly to rest and step player out safely onto the street!
      const curSpeed = Math.abs(this.lastTelemetry?.forwardSpeedMps ?? 0);
      this.inCar = false;
      this.playerVehicle.occupiedByPlayer = false;
      this.playerVehicle.speed = 0;
      this.playerVehicle.vel.set(0, 0, 0);
      this.physics.unmountPlayerVehicle();

      // Step out onto clean open curb/sidewalk beside the car (fallback right side if blocked)
      const hdg = this.playerVehicle.heading;
      const side1X = this.playerVehicle.pos.x - Math.cos(hdg) * 2.35;
      const side1Z = this.playerVehicle.pos.z + Math.sin(hdg) * 2.35;
      const side2X = this.playerVehicle.pos.x + Math.cos(hdg) * 2.35;
      const side2Z = this.playerVehicle.pos.z - Math.sin(hdg) * 2.35;
      let pickX = side1X;
      let pickZ = side1Z;
      if (this.cameraRig.isPointInsideBuilding(pickX, getDriveHeight(pickX, pickZ) + 1, pickZ)) {
        pickX = side2X;
        pickZ = side2Z;
      }
      if (this.cameraRig.isPointInsideBuilding(pickX, getDriveHeight(pickX, pickZ) + 1, pickZ)) {
        pickX = this.playerVehicle.pos.x;
        pickZ = this.playerVehicle.pos.z;
      }
      this.onFootPos.set(pickX, getDriveHeight(pickX, pickZ), pickZ);
      this.playerChar.pos.copy(this.onFootPos);
      this.playerChar.velY = 0;
      this.playerChar.heading = hdg;
      this.playerChar.group.position.copy(this.playerChar.pos);
      this.playerChar.group.rotation.y = this.playerChar.heading;
      this.playerChar.setVisible(true);
      this.playerChar.setWeapon(this.playerChar.weaponId === 'fists' ? 'pistol' : this.playerChar.weaponId);
      this.playerVehicle.group.visible = true;
      setVehicleViewModeVisuals(this.playerVehicle, 'chase');
      this.cameraRig.snapBehind(this.playerChar.pos, this.playerChar.heading, 1.72);
      this.syncMobileState();
      this.triggerHaptic([14, 18, 14]);
      this.audio.playUiClick();
      this.callbacks.onToast?.(
        this.touchEnabled
          ? `Exited ${this.playerVehicle.spec.name}${curSpeed > 4 ? ' (braked)' : ''} — Walk, tap FIRE / WEAPON, or ENTER any car`
          : `Exited ${this.playerVehicle.spec.name} — On Foot! [WASD] Walk · [1-7] Weapons · [Click/F] Fire · [E] Enter Car`,
        'success'
      );
      this.emitHudSnapshot();
    } else {
      const dOwn = Math.hypot(
        this.playerVehicle.pos.x - this.playerChar.pos.x,
        this.playerVehicle.pos.z - this.playerChar.pos.z
      );
      if (dOwn < 6.5) {
        this.inCar = true;
        this.playerVehicle.occupiedByPlayer = true;
        this.playerVehicle.group.visible = true;
        this.playerChar.setVisible(false);
        this.mountPhysicsForCurrentCar(this.playerVehicle.pos, this.playerVehicle.heading);
        this.cameraRig.snapBehind(this.playerVehicle.pos, this.playerVehicle.heading, this.playerVehicle.measuredH);
        this.applyCockpitVisibility();
        this.syncMobileState();
        this.triggerHaptic(12);
        this.callbacks.onToast?.(`Driving ${this.playerVehicle.spec.name}`, 'info');
        this.emitHudSnapshot();
      } else {
        const parked = this.ai.findNearestEnterableCar(this.playerChar.pos, 7.5);
        if (parked) {
          const pos = parked.vehicle.pos.clone();
          const hdg = parked.vehicle.heading;
          parked.vehicle.group.visible = false;
          this.playerVehicle.pos.copy(pos);
          this.playerVehicle.heading = hdg;
          this.playerVehicle.group.position.copy(pos);
          this.playerVehicle.group.rotation.y = hdg;
          this.inCar = true;
          this.playerVehicle.occupiedByPlayer = true;
          this.playerVehicle.group.visible = true;
          this.playerChar.setVisible(false);
          this.mountPhysicsForCurrentCar(pos, hdg);
          this.cameraRig.snapBehind(pos, hdg, this.playerVehicle.measuredH);
          this.applyCockpitVisibility();
          this.syncMobileState();
          this.triggerHaptic(12);
          this.callbacks.onToast?.(`Entered ${parked.vehicle.spec.name}`, 'success');
          this.emitHudSnapshot();
        } else {
          this.callbacks.onToast?.('Walk closer to your car or any parked vehicle to enter [E]', 'warn');
        }
      }
    }
  }

  private mountPhysicsForCurrentCar(pos: THREE.Vector3, heading: number, keepState = false): void {
    const spec = this.playerVehicle.spec;
    const custom = this.activeCustomConfig;
    this.physics.transmission = this.saveSystem.state.settings.transmission;
    this.physics.mountPlayerVehicle(pos, heading, spec.physics, custom.upgrades, keepState);
    const rest = spec.physics.suspensionRest;
    this.lastTelemetry = {
      speedMps: 0,
      speedKmh: 0,
      forwardSpeedMps: 0,
      lateralSpeedMps: 0,
      longitudinalG: 0,
      lateralG: 0,
      rpm: 900,
      gear: 1,
      gearLabel: '1',
      fuel: 100,
      damage: 0,
      nitro: 100,
      isDrifting: false,
      driftAngleDeg: 0,
      isBoosting: false,
      brakingLights: false,
      reverseLights: false,
      lastImpactForce: 0,
      impactSide: 0,
      wheelSuspensionLen: [rest, rest, rest, rest],
      wheelSteer: [0, 0, 0, 0],
      wheelRotation: [0, 0, 0, 0],
      wheelInContact: [true, true, true, true],
      surfaceRumble: 0,
      isOffRoad: false,
      slopePitch: 0,
      slopeRoll: 0,
    };
  }

  private applyCockpitVisibility(): void {
    const modeStr = this.inCar ? this.cameraRig.mode.toLowerCase() : 'chase';
    setVehicleViewModeVisuals(this.playerVehicle, modeStr);
    const outer = this.playerVehicle.bodyGroup.getObjectByName('outerBody');
    if (outer) {
      // In Cockpit view, hide opaque exterior roof shell so scenic panoramic windshield + sleek digital dash stay crystal clear!
      outer.visible = !(this.inCar && this.cameraRig.mode === 'Cockpit');
    }
  }

  public cycleCamera(): void {
    const nextMode = this.cameraRig.cycle();
    this.applyCockpitVisibility();
    this.audio.playUiClick();
    this.callbacks.onToast?.(`Camera: ${nextMode}`, 'info');
  }

  public recoverVehicleToNearestRoad(): void {
    const cur = this.inCar ? this.playerVehicle.pos : this.playerChar.pos;
    const sp = this.saveSystem.state.safePosition ?? {
      x: PLAYER_START_SPAWN.x,
      z: PLAYER_START_SPAWN.z,
      heading: PLAYER_START_SPAWN.heading,
      vehicleId: this.saveSystem.state.equippedVehicleId,
    };
    let bestX = sp.x;
    let bestZ = sp.z;
    let bestHdg = sp.heading;
    let bestDistSq = Infinity;

    for (const seg of ROAD_SEGMENTS) {
      const pts = getRoadSegmentSamples(seg);
      for (let i = 0; i < pts.length; i += 2) {
        const p = pts[i];
        const dSq = (p.x - cur.x) ** 2 + (p.z - cur.z) ** 2;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestX = p.x;
          bestZ = p.z;
          const next = pts[Math.min(pts.length - 1, i + 1)];
          bestHdg = Math.atan2(next.x - p.x, next.z - p.z);
        }
      }
    }
    this.resetPlayerToSpawn(bestX, bestZ, bestHdg, true);
    this.callbacks.onToast?.('Vehicle recovered safely to road', 'info');
  }

  public resetPlayerToSpawn(x: number, z: number, heading: number, snapCam = true): void {
    const y = getDriveHeight(x, z);
    this.inCar = true;
    this.playerVehicle.occupiedByPlayer = true;
    this.playerVehicle.group.visible = true;
    this.playerVehicle.pos.set(x, y, z);
    this.playerVehicle.heading = heading;
    this.playerVehicle.group.position.copy(this.playerVehicle.pos);
    this.playerVehicle.group.rotation.y = heading;
    this.playerChar.group.visible = false;
    this.onFootPos.set(x, y, z);

    this.activeCustomConfig = this.saveSystem.getVehicleCustom(this.saveSystem.state.equippedVehicleId);
    this.mountPhysicsForCurrentCar(this.playerVehicle.pos, heading, false);
    this.applyCockpitVisibility();
    if (snapCam) {
      this.cameraRig.snapBehind(this.playerVehicle.pos, heading, this.playerVehicle.measuredH);
    }
  }

  public setScreen(next: AppScreen): void {
    this.screen = next;
    this.input.setEnabled(next === 'playing');
    this.syncMobileState();
    if (this.menuShowcaseVehicle) {
      this.menuShowcaseVehicle.group.visible = next === 'menu';
    }
    if (this.playerVehicle) {
      this.playerVehicle.group.visible = next !== 'menu';
    }
    this.callbacks.onScreenChanged?.(next);
    this.emitHudSnapshot();
  }

  public playNow(resumeSavedPos = false): void {
    this.audio.unlock();
    this.audio.playUiClick();
    const sp = this.saveSystem.state.safePosition;
    if (resumeSavedPos && sp) {
      this.equipVehicle(this.saveSystem.state.equippedVehicleId, false);
      this.resetPlayerToSpawn(sp.x, sp.z, sp.heading, true);
    } else {
      this.equipVehicle(this.saveSystem.state.equippedVehicleId, false);
      this.resetPlayerToSpawn(PLAYER_START_SPAWN.x, PLAYER_START_SPAWN.z, PLAYER_START_SPAWN.heading, true);
    }
    this.setScreen('playing');
    this.callbacks.onToast?.(
      this.touchEnabled
        ? 'Welcome to Solara Bay — Use touch controls to cruise, drift, or tap Events!'
        : 'Welcome to Solara Bay — Cruise freely or launch an Event [J]!',
      'info'
    );
  }

  public returnToMainMenu(): void {
    this.persistSafePosition();
    this.saveSystem.saveNow();
    this.missions.abortMission();
    this.clearNavigationRoute();
    this.cameraRig.setMode('Chase');
    this.setScreen('menu');
  }

  public openGarage(specId?: string, dealershipMode = false): void {
    this.audio.unlock();
    this.audio.playUiClick();
    this.pausedFromScreen = this.screen === 'menu' ? 'menu' : 'playing';
    this.previewSpecId = specId || this.saveSystem.state.equippedVehicleId;
    this.setScreen('garage');
    this.loadShowroomVehicle(this.previewSpecId);

    const spec = VEHICLE_MAP[this.previewSpecId] ?? VEHICLE_MAP.veloce_gt;
    if (this.assets && !this.assets.vehicles[spec.glbKey] && this.showroom.currentVehicle) {
      this.callbacks.onToast?.(`Loading 3D model: ${spec.name}...`, 'info');
      void ensureAndApplyVehicleGLB(this.showroom.currentVehicle, spec, this.shared, this.assets).then(() => {
        if (this.screen === 'garage' && this.previewSpecId === spec.id) {
          this.loadShowroomVehicle(this.previewSpecId);
        }
      });
    }
    void dealershipMode;
    this.callbacks.onGarageStateChanged?.();
  }

  public closeOverlayScreen(): void {
    this.audio.playUiClick();
    if (this.pausedFromScreen === 'menu') {
      this.setScreen('menu');
    } else {
      this.setScreen('playing');
    }
  }

  public openWorldMap(): void {
    this.audio.unlock();
    this.audio.playUiClick();
    this.pausedFromScreen = this.screen === 'menu' ? 'menu' : 'playing';
    this.setScreen('worldmap');
  }

  public openCareer(): void {
    this.audio.unlock();
    this.audio.playUiClick();
    this.pausedFromScreen = this.screen === 'menu' ? 'menu' : 'playing';
    this.setScreen('career');
  }

  public openSettings(): void {
    this.audio.unlock();
    this.audio.playUiClick();
    this.pausedFromScreen = this.screen === 'menu' ? 'menu' : this.screen === 'paused' ? 'paused' : 'playing';
    this.setScreen('settings');
  }

  public resumePlaying(): void {
    this.setScreen('playing');
  }

  private loadShowroomVehicle(specId: string): void {
    const spec = VEHICLE_MAP[specId] ?? VEHICLE_MAP.veloce_gt;
    const custom = this.saveSystem.state.vehicleCustoms[specId] ?? createDefaultVehicleCustom(specId);
    this.showroom.showVehicle(specId, custom, this.shared);
    this.showroom.updateCustomization(custom);
  }

  public selectShowroomVehicle(specId: string): void {
    this.audio.playUiClick();
    this.previewSpecId = specId;
    this.loadShowroomVehicle(specId);
    this.callbacks.onGarageStateChanged?.();
  }

  public rotateShowroomVehicle(deltaX: number): void {
    this.showroom.orbitDelta(deltaX);
  }

  public getShowroomEffectiveStats(specId: string) {
    const custom = this.saveSystem.state.vehicleCustoms[specId] ?? createDefaultVehicleCustom(specId);
    return this.showroom.getEffectiveStats(specId, custom);
  }

  public setVehiclePaint(specId: string, hex: number): boolean {
    if (!this.saveSystem.isOwned(specId)) return false;
    this.saveSystem.setVehiclePaint(specId, hex);
    const custom = this.saveSystem.getVehicleCustom(specId);
    this.showroom.updateCustomization(custom);
    if (specId === this.saveSystem.state.equippedVehicleId && this.playerVehicle) {
      setVehiclePaintColor(this.playerVehicle, hex);
    }
    if (specId === 'veloce_gt' && this.menuShowcaseVehicle) {
      setVehiclePaintColor(this.menuShowcaseVehicle, hex);
    }
    this.audio.playUiClick();
    this.callbacks.onSaveChanged?.(this.saveSystem.state);
    this.callbacks.onGarageStateChanged?.();
    return true;
  }

  public setVehicleWheels(specId: string, finish: VehicleCustomState['wheelFinish']): boolean {
    if (!this.saveSystem.isOwned(specId)) return false;
    this.saveSystem.setVehicleWheels(specId, finish);
    const wf = WHEEL_FINISHES.find((w) => w.id === finish);
    const custom = this.saveSystem.getVehicleCustom(specId);
    this.showroom.updateCustomization(custom);
    if (wf && specId === this.saveSystem.state.equippedVehicleId && this.playerVehicle) {
      setVehicleWheelFinish(this.playerVehicle, wf.hex);
    }
    this.audio.playUiClick();
    this.callbacks.onSaveChanged?.(this.saveSystem.state);
    this.callbacks.onGarageStateChanged?.();
    return true;
  }

  public buyUpgrade(
    specId: string,
    kind: keyof VehicleCustomState['upgrades']
  ): { ok: boolean; reason?: string } {
    const res = this.saveSystem.purchaseUpgrade(specId, kind);
    if (!res.ok) return { ok: false, reason: res.reason };

    const custom = this.saveSystem.getVehicleCustom(specId);
    this.showroom.updateCustomization(custom);
    if (specId === this.saveSystem.state.equippedVehicleId) {
      this.activeCustomConfig = custom;
      this.physics.updateUpgrades(custom.upgrades);
    }
    this.audio.playRewardChime();
    this.callbacks.onToast?.(`${kind.toUpperCase()} upgraded to Stage ${res.newLevel}!`, 'success');
    this.callbacks.onSaveChanged?.(this.saveSystem.state);
    this.callbacks.onGarageStateChanged?.();
    return { ok: true };
  }

  public purchaseVehicle(specId: string): { ok: boolean; reason?: string } {
    const spec = VEHICLE_MAP[specId];
    if (!spec) return { ok: false, reason: 'Unknown vehicle' };
    const levelInfo = computeCareerLevel(this.saveSystem.state.career.xp);
    if (levelInfo.level < spec.unlockLevel) {
      return { ok: false, reason: `Requires Career Level ${spec.unlockLevel}` };
    }
    const res = this.saveSystem.purchaseVehicle(specId, spec.price);
    if (!res.ok) return res;
    this.equipVehicle(specId, false);
    this.audio.playRewardChime();
    this.callbacks.onToast?.(`Purchased & equipped ${spec.name}!`, 'success');
    this.callbacks.onSaveChanged?.(this.saveSystem.state);
    this.callbacks.onGarageStateChanged?.();
    return { ok: true };
  }

  public equipVehicle(specId: string, notify = true): void {
    if (!this.saveSystem.equipVehicle(specId)) return;
    const spec = VEHICLE_MAP[specId] ?? VEHICLE_MAP.veloce_gt;
    const custom = this.saveSystem.getVehicleCustom(specId);
    this.activeCustomConfig = custom;

    if (this.playerVehicle) {
      this.scene.remove(this.playerVehicle.group);
      this.playerVehicle.dispose();
    }

    this.playerVehicle = createVehicleMesh({ ...spec, color: custom.paintHex }, this.shared, true);
    setVehiclePaintColor(this.playerVehicle, custom.paintHex);
    const wf = WHEEL_FINISHES.find((w) => w.id === custom.wheelFinish);
    if (wf) setVehicleWheelFinish(this.playerVehicle, wf.hex);
    this.playerVehicle.driverType = 'player';
    this.playerVehicle.occupiedByPlayer = this.inCar;
    this.scene.add(this.playerVehicle.group);

    if (this.assets && !this.assets.vehicles[spec.glbKey]) {
      void ensureAndApplyVehicleGLB(this.playerVehicle, spec, this.shared, this.assets).then(() => {
        setVehiclePaintColor(this.playerVehicle, custom.paintHex);
        if (wf) setVehicleWheelFinish(this.playerVehicle, wf.hex);
      });
    }

    this.mountPhysicsForCurrentCar(this.playerVehicle.pos, this.playerVehicle.heading, false);
    this.applyCockpitVisibility();

    if (notify) {
      this.audio.playUiClick();
      this.callbacks.onToast?.(`Equipped ${spec.name}`, 'info');
    }
    this.callbacks.onSaveChanged?.(this.saveSystem.state);
    this.callbacks.onGarageStateChanged?.();
  }

  public async importCustomCarGLB(file: File): Promise<boolean> {
    try {
      const gltfRoot = await loadCustomGLBFile(file);
      normalizeAndApplyCustomGLB(this.playerVehicle, gltfRoot);
      this.callbacks.onToast?.(`Imported custom GLB: ${file.name}`, 'success');
      return true;
    } catch {
      this.callbacks.onToast?.('Failed to parse custom GLB file', 'warn');
      return false;
    }
  }

  public getMissionCatalog(): MissionCatalogSummary[] {
    const lvl = computeCareerLevel(this.saveSystem.state.career.xp).level;
    const records = this.saveSystem.state.career.eventRecords;
    return MISSION_CATALOG.map((m) => {
      const rec = records[m.id];
      return {
        ...m,
        locked: lvl < m.unlockLevel,
        completedCount: rec?.completions ?? 0,
        bestTime: rec?.bestTimeSec ?? null,
        bestScore: rec?.bestScore ?? null,
      };
    });
  }

  public launchMission(missionId: string): boolean {
    const def = this.missions.startMission(missionId);
    if (!def) return false;
    this.clearNavigationRoute();

    const firstCp = def.checkpoints[0];
    const hdg = Math.atan2(firstCp.x - def.startX, firstCp.z - def.startZ);
    this.resetPlayerToSpawn(def.startX, def.startZ, hdg, true);
    this.vehicleCondition = 100;
    this.physics.refuelAndRepair();
    this.setScreen('playing');
    this.audio.playCheckpoint();
    this.triggerHaptic([14, 20, 14]);
    this.callbacks.onToast?.(`${def.title} Started! Hit every checkpoint.`, 'info');
    return true;
  }

  public abortActiveMission(): void {
    if (!this.missions.progress.activeMission) return;
    this.missions.abortMission();
    this.callbacks.onToast?.('Event cancelled — Free Roam active', 'info');
  }

  private handleMissionFinished(summary: MissionCompletionSummary): void {
    const xpRes = this.saveSystem.addXp(summary.xpEarned);
    if (summary.success) {
      const grade = summary.rank === 1 ? 'S' : summary.rank === 2 ? 'A' : 'B';
      this.saveSystem.recordEventCompletion(summary.missionId, {
        reward: summary.creditsEarned,
        xp: summary.xpEarned,
        timeSec: summary.finishTime,
        score: summary.driftScore,
        grade,
      });
    } else {
      this.saveSystem.addCredits(summary.creditsEarned);
    }
    if (summary.success) {
      this.audio.playRewardChime();
      this.triggerHaptic([22, 35, 28]);
    } else {
      this.audio.playCollision(0.4);
      this.triggerHaptic([28, 35, 28]);
    }
    this.callbacks.onSaveChanged?.(this.saveSystem.state);
    this.callbacks.onMissionFinished?.(summary, xpRes.leveledUp, xpRes.level);
  }

  public setNavigationTarget(x: number, z: number, label: string): void {
    const focusPos = this.inCar ? this.playerVehicle.pos : this.playerChar.pos;
    this.activeRoutePts = findRoadRoute(focusPos.x, focusPos.z, x, z);
    this.activeRouteLabel = label;
    this.audio.playUiClick();
    this.callbacks.onToast?.(`GPS Route set to ${label}`, 'info');
    this.emitHudSnapshot();
  }

  public clearNavigationRoute(): void {
    this.activeRoutePts = [];
    this.activeRouteLabel = null;
    this.customWaypoint = null;
    if (this.activeRouteWorldMarker) this.activeRouteWorldMarker.visible = false;
  }

  public setWeatherMode(mode: WeatherMode): void {
    if (!this.weather) return;
    this.weather.setWeather(mode, false);
    this.audio.playUiClick();
    this.callbacks.onToast?.(`Weather: ${mode.toUpperCase()}`, 'info');
  }

  public setTimeOfDay(hour: number): void {
    if (!this.weather) return;
    this.weather.setTimeOfDay(hour);
    this.callbacks.onToast?.(`Time set to ${Math.floor(hour).toString().padStart(2, '0')}:00`, 'info');
  }

  public setSeason(season: 'spring' | 'summer' | 'autumn' | 'winter'): void {
    if (!this.weather || !this.world) return;
    this.weather.setSeason(season);
    this.world.updateSeasonColors(season, this.weather.nightFactor);
    this.callbacks.onToast?.(`Season: ${season.toUpperCase()}`, 'info');
  }

  public toggleFestival(): boolean {
    if (!this.weather) return false;
    const next = !this.weather.festival;
    this.weather.setFestival(next);
    this.callbacks.onToast?.(next ? 'Solara Night Lights: ON' : 'Solara Night Lights: OFF', 'info');
    return next;
  }

  public toggleMute(): boolean {
    const next = !this.saveSystem.state.settings.muted;
    this.applySettings({ ...this.saveSystem.state.settings, muted: next });
    this.callbacks.onToast?.(next ? 'Audio Muted' : 'Audio Unmuted', 'info');
    return next;
  }

  public toggleTouchAutoThrottle(): boolean {
    const next = !this.saveSystem.state.settings.touchAutoThrottle;
    this.applySettings({ ...this.saveSystem.state.settings, touchAutoThrottle: next });
    this.triggerHaptic(12);
    this.callbacks.onToast?.(
      next ? 'Auto-Gas ON — Car cruises automatically while you steer' : 'Auto-Gas OFF — Hold GAS pedal to accelerate',
      'info'
    );
    return next;
  }

  public setTouchInput(patch: Partial<import('./input').TouchInputState>): void {
    this.input.setTouchInput(patch);
  }

  public syncTouchContext(ctx: MobileContextState): void {
    this.input.updateTouchContext(ctx);
  }

  public fastTravelToStation(stationId: string): void {
    const st = SERVICE_STATIONS.find((s) => s.id === stationId);
    if (!st) return;
    this.resetPlayerToSpawn(st.x, st.z, st.rotY, true);
    this.clearNavigationRoute();
    this.setScreen('playing');
    this.callbacks.onToast?.(`Fast traveled to ${st.name}`, 'info');
  }

  public getSaveData(): SaveData {
    return this.saveSystem.state;
  }

  public applySettings(next: GameSettings): void {
    const clean = sanitizeSettings(next);
    this.saveSystem.updateSettings(clean);
    this.cameraRig.sensitivity = clean.cameraSensitivity;
    this.cameraRig.shakeScale = clean.cameraShakeScale;
    this.audio.applyVolumes({
      master: clean.masterVolume,
      music: clean.musicVolume,
      sfx: clean.effectsVolume,
      ambience: clean.ambienceVolume,
      muted: clean.muted,
    });

    this.adaptiveScaleFactor = 1.0;
    this.adaptiveActive = clean.adaptiveQuality;
    this.activeGraphicsConfig = resolveGraphicsConfig(clean, 1.0);
    this.lastAppliedScale = this.activeGraphicsConfig.effectiveResolutionScale;

    this.renderer.shadowMap.enabled = this.activeGraphicsConfig.shadowsEnabled;
    const sRes = Math.max(512, this.activeGraphicsConfig.shadowMapSize || 512);
    this.sunLight.castShadow = this.activeGraphicsConfig.shadowsEnabled;
    this.sunLight.shadow.mapSize.set(sRes, sRes);
    this.physics.transmission = clean.transmission;
    if (this.debugVisible !== clean.showDebugOverlay) {
      this.toggleDebugPanel();
    }
    if (this.weather) this.applyTimeAndWeatherFromSettings();

    this.syncMobileState();
    this.applyResolutionAndSystems();
    this.emitHudSnapshot();
    this.callbacks.onSaveChanged?.(this.saveSystem.state);
  }

  public selectGraphicsPreset(preset: GraphicsPreset): void {
    const updated = applyPresetToSettings(preset, this.saveSystem.state.settings);
    this.applySettings(updated);
    this.audio.playUiClick();
    this.callbacks.onToast?.(`Graphics preset: ${preset.toUpperCase()}`, 'info');
  }

  private applyResolutionAndSystems(): void {
    const baseDpr = Math.min(window.devicePixelRatio || 1, this.activeGraphicsConfig.maxDpr);
    this.renderer.setPixelRatio(Math.max(0.55, baseDpr * this.lastAppliedScale));
    const w = this.renderer.domElement.clientWidth || window.innerWidth;
    const h = this.renderer.domElement.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    if (this.postPipeline) this.postPipeline.setSize(w, h);

    if (this.vfx) this.vfx.setQualityScale(this.activeGraphicsConfig.particleScale);
    if (this.weather) {
      this.applyTimeAndWeatherFromSettings();
    }
    if (this.ai) {
      this.ai.applyQualityPreset(this.activeGraphicsConfig.preset);
    }
  }

  private stepAutoQuality(dt: number): void {
    const s = this.saveSystem.state.settings;
    if (!s.adaptiveQuality) {
      if (this.adaptiveActive || Math.abs(this.adaptiveScaleFactor - 1.0) > 0.01) {
        this.adaptiveActive = false;
        this.adaptiveScaleFactor = 1.0;
        this.activeGraphicsConfig = resolveGraphicsConfig(s, 1.0);
        this.lastAppliedScale = this.activeGraphicsConfig.effectiveResolutionScale;
        this.applyResolutionAndSystems();
      }
      return;
    }

    this.autoQualityTimer += dt;
    if (this.autoQualityTimer < 1.0) return;
    this.autoQualityTimer = 0;

    const fps = this.perfMonitor.getCurrentFps();
    const nowSec = this.elapsedTime;

    if (fps < 44) {
      this.autoQualityLowStreak++;
      this.autoQualityHighStreak = 0;
    } else if (fps > 57) {
      this.autoQualityHighStreak++;
      this.autoQualityLowStreak = 0;
    } else {
      this.autoQualityLowStreak = Math.max(0, this.autoQualityLowStreak - 1);
      this.autoQualityHighStreak = Math.max(0, this.autoQualityHighStreak - 1);
    }

    if (this.autoQualityLowStreak >= 3 && this.perfMonitor.canAdjustQuality(nowSec, 3.5)) {
      this.autoQualityLowStreak = 0;
      this.adaptiveActive = true;
      if (this.adaptiveScaleFactor > 0.68) {
        this.adaptiveScaleFactor = Math.max(0.65, Number((this.adaptiveScaleFactor - 0.1).toFixed(2)));
        this.activeGraphicsConfig = resolveGraphicsConfig(s, this.adaptiveScaleFactor);
        this.lastAppliedScale = this.activeGraphicsConfig.effectiveResolutionScale;
        this.applyResolutionAndSystems();
      } else {
        const order: GraphicsPreset[] = ['low', 'medium', 'high', 'ultra'];
        const idx = order.indexOf(s.graphicsPreset);
        if (idx > 0) {
          const stepped = applyPresetToSettings(order[idx - 1], s);
          this.activeGraphicsConfig = resolveGraphicsConfig(stepped, 0.85);
          this.lastAppliedScale = this.activeGraphicsConfig.effectiveResolutionScale;
          this.applyResolutionAndSystems();
        }
      }
    } else if (this.autoQualityHighStreak >= 6 && this.perfMonitor.canAdjustQuality(nowSec, 6.0)) {
      this.autoQualityHighStreak = 0;
      if (this.adaptiveScaleFactor < 0.99) {
        this.adaptiveScaleFactor = Math.min(1.0, Number((this.adaptiveScaleFactor + 0.08).toFixed(2)));
        this.activeGraphicsConfig = resolveGraphicsConfig(s, this.adaptiveScaleFactor);
        this.lastAppliedScale = this.activeGraphicsConfig.effectiveResolutionScale;
        this.applyResolutionAndSystems();
      }
    }
  }

  public renderMinimap(canvas: HTMLCanvasElement): void {
    if (!this.ready) return;
    const focus = this.inCar ? this.playerVehicle.pos : this.playerChar.pos;
    const focusHdg = this.inCar ? this.playerVehicle.heading : this.playerChar.heading;
    const mProg = this.missions?.progress;
    const trafficBlips: { x: number; z: number; hostile?: boolean }[] = [];
    if (this.ai?.traffic) {
      for (let i = 0; i < this.ai.traffic.length; i++) {
        const tv = this.ai.traffic[i];
        if (!tv || !tv.active || !tv.vehicle.group.visible) continue;
        if (Math.hypot(tv.vehicle.pos.x - focus.x, tv.vehicle.pos.z - focus.z) < 165) {
          trafficBlips.push({ x: tv.vehicle.pos.x, z: tv.vehicle.pos.z });
        }
      }
    }
    renderSolaraMinimap(canvas, {
      playerX: focus.x,
      playerZ: focus.z,
      playerHeading: focusHdg,
      inCar: this.inCar,
      viewRadius: 175,
      headingUp: this.minimapHeadingUp,
      activeRoutePts: this.activeRoutePts,
      customWaypoint: this.customWaypoint,
      checkpoints: mProg?.activeMission ? mProg.activeMission.checkpoints : undefined,
      checkpointIndex: mProg?.checkpointIndex,
      rivals: mProg?.activeMission ? mProg.rivals.map((r) => ({ x: r.pos.x, z: r.pos.z })) : undefined,
      trafficBlips,
    });
  }

  public renderFullWorldMap(
    canvas: HTMLCanvasElement,
    selectedEventId?: string,
    selectedLandmarkId?: string,
    selectedStationId?: string
  ): void {
    if (!this.ready) return;
    const focus = this.inCar ? this.playerVehicle.pos : this.playerChar.pos;
    const hdg = this.inCar ? this.playerVehicle.heading : this.playerChar.heading;
    renderSolaraWorldMap(canvas, {
      playerX: focus.x,
      playerZ: focus.z,
      playerHeading: hdg,
      inCar: this.inCar,
      discoveredLandmarks: this.saveSystem.state.career.discoveredLandmarks,
      selectedEventId,
      selectedLandmarkId,
      selectedStationId,
      customWaypoint: this.customWaypoint,
      activeRoutePts: this.activeRoutePts,
      missions: MISSION_CATALOG.map((m) => ({
        id: m.id,
        title: m.title,
        type: m.type,
        startX: m.startX,
        startZ: m.startZ,
        checkpoints: m.checkpoints,
      })),
      view: this.worldMapView,
      timeSec: this.elapsedTime,
      nightFactor: this.weather?.nightFactor ?? 0,
    });
  }

  public getWorldMapView(): WorldMapViewState {
    return { ...this.worldMapView };
  }

  public updateWorldMapView(patch: Partial<WorldMapViewState>): WorldMapViewState {
    this.worldMapView = { ...this.worldMapView, ...patch };
    return this.worldMapView;
  }

  public resetWorldMapView(): WorldMapViewState {
    const focus = this.inCar ? this.playerVehicle.pos : this.playerChar.pos;
    this.worldMapView = {
      ...DEFAULT_WORLD_MAP_VIEW,
      centerX: focus.x,
      centerZ: focus.z,
      zoom: 1.65,
    };
    return this.worldMapView;
  }

  public worldMapScreenToWorld(px: number, py: number, canvasW: number, canvasH: number): { x: number; z: number } {
    return screenToWorld(px, py, this.worldMapView, canvasW, canvasH);
  }

  public setCustomWaypoint(x: number, z: number, label = 'Custom Waypoint'): void {
    const focus = this.inCar ? this.playerVehicle.pos : this.playerChar.pos;
    this.customWaypoint = { x, z, label };
    this.activeRoutePts = findRoadRoute(focus.x, focus.z, x, z);
    this.activeRouteLabel = label;
    this.audio.playUiClick();
    const dist = Math.round(Math.hypot(x - focus.x, z - focus.z));
    this.callbacks.onToast?.(`Waypoint set (${dist}m away)`, 'info');
    this.emitHudSnapshot();
  }

  public clearCustomWaypoint(): void {
    this.customWaypoint = null;
    this.clearNavigationRoute();
    this.audio.playUiClick();
  }

  public toggleMinimapHeadingUp(): boolean {
    this.minimapHeadingUp = !this.minimapHeadingUp;
    this.callbacks.onToast?.(this.minimapHeadingUp ? 'Minimap: Heading-Up Mode' : 'Minimap: North-Up Mode', 'info');
    return this.minimapHeadingUp;
  }

  public toggleDebugPanel(): void {
    this.debugVisible = !this.debugVisible;
    if (this.debugVisible && !this.debugPanelEl) {
      this.createDebugPanelDom();
    }
    if (this.debugPanelEl) {
      this.debugPanelEl.classList.toggle('hidden', !this.debugVisible);
    }
    if (this.debugVisible) this.updateDebugPanelDom();
  }

  private createDebugPanelDom(): void {
    const el = document.createElement('div');
    el.id = 'perf-debug-panel';
    el.className = 'perf-debug-panel';
    el.innerHTML = `
      <div class="dbg-head">
        <span>BATTLEWORLD TELEMETRY [F3]</span>
        <span id="dbg-adaptive" class="dbg-badge">STATIC</span>
      </div>
      <div class="dbg-grid" id="dbg-stats"></div>
      <canvas id="dbg-graph" width="220" height="44"></canvas>
    `;
    document.body.appendChild(el);
    this.debugPanelEl = el;
    this.debugGraphCanvas = el.querySelector('#dbg-graph');
  }

  private updateDebugPanelDom(): void {
    if (!this.debugPanelEl || !this.lastPerfSnap) return;
    const snap: PerfSnapshot = this.lastPerfSnap;
    const statsEl = this.debugPanelEl.querySelector('#dbg-stats');
    const badgeEl = this.debugPanelEl.querySelector('#dbg-adaptive');
    if (badgeEl) {
      badgeEl.textContent = snap.adaptiveActive ? 'ADAPTIVE ON' : 'LOCKED';
      badgeEl.classList.toggle('adaptive-on', snap.adaptiveActive);
    }
    if (statsEl) {
      const heapText =
        snap.memoryUsedMb !== null
          ? `${snap.memoryUsedMb.toFixed(1)} / ${(snap.memoryLimitMb ?? 0).toFixed(0)} MB`
          : 'N/A';
      statsEl.innerHTML = `
        <div><span>FPS / AVG</span><b>${snap.fps} / ${snap.avgFps}</b></div>
        <div><span>FRAME / P95</span><b>${snap.frameTimeMs.toFixed(1)} / ${snap.p95FrameTimeMs.toFixed(1)} ms</b></div>
        <div><span>DRAW CALLS</span><b>${snap.drawCalls}</b></div>
        <div><span>TRIANGLES</span><b>${snap.triangles.toLocaleString()}</b></div>
        <div><span>CHUNKS</span><b>${snap.loadedChunks} / ${snap.totalChunks}</b></div>
        <div><span>VEH / NPC</span><b>${snap.activeVehicles} / ${snap.activeNpcs}</b></div>
        <div><span>PHYS / RND</span><b>${snap.physicsMs.toFixed(2)} / ${snap.renderMs.toFixed(2)} ms</b></div>
        <div><span>JS HEAP</span><b>${heapText}</b></div>
        <div><span>PRESET</span><b>${snap.preset.toUpperCase()}</b></div>
        <div><span>RES SCALE</span><b>${Math.round(snap.resolutionScale * 100)}%</b></div>
        <div><span>AAA SHADERS</span><b>${[
          this.csmShadows?.isEnabled() ? 'CSM' : null,
          this.dynamicReflection?.isEnabled() ? 'DynRefl' : null,
          this.activeGraphicsConfig.parallaxOcclusionEnabled ? 'POM' : null,
          this.activeGraphicsConfig.leafTranslucencyEnabled ? 'LeafSSS' : null,
        ]
          .filter(Boolean)
          .join(' · ')}</b></div>
        <div><span>AAA FX</span><b>${[
          this.rippleSim ? 'Ripple' : null,
          this.activeGraphicsConfig.volumetricSmokeEnabled ? 'VolSmoke' : null,
          this.postPipeline?.isGodRaysActive() ? 'GodRays' : null,
          this.postPipeline?.isHeatHazeActive() ? 'HeatHaze' : null,
          this.postPipeline?.isPerObjectMotionBlurActive() ? 'ObjMB' : null,
        ]
          .filter(Boolean)
          .join(' · ')}</b></div>
        <div><span>PHOTO SCAN</span><b>${this.world?.getPhotoscannedPropCount() ?? 0} props</b></div>
      `;
    }
    if (this.debugGraphCanvas) {
      const ctx = this.debugGraphCanvas.getContext('2d');
      if (ctx) {
        const w = this.debugGraphCanvas.width;
        const h = this.debugGraphCanvas.height;
        ctx.clearRect(0, 0, w, h);
        ctx.fillStyle = 'rgba(5, 12, 24, 0.85)';
        ctx.fillRect(0, 0, w, h);
        const y30 = h - Math.min(h - 2, (33.33 / 50) * h);
        const y60 = h - Math.min(h - 2, (16.67 / 50) * h);
        ctx.strokeStyle = 'rgba(34, 197, 94, 0.35)';
        ctx.beginPath();
        ctx.moveTo(0, y60);
        ctx.lineTo(w, y60);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(250, 204, 21, 0.35)';
        ctx.beginPath();
        ctx.moveTo(0, y30);
        ctx.lineTo(w, y30);
        ctx.stroke();

        const hist = snap.samples;
        if (hist.length > 1) {
          ctx.beginPath();
          for (let i = 0; i < hist.length; i++) {
            const x = (i / (hist.length - 1)) * w;
            const y = h - Math.min(h - 1, (hist[i] / 50) * h);
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = '#38bdf8';
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
      }
    }
  }

  private emitHudSnapshot(): void {
    if (!this.playerVehicle) return;
    const tel = this.lastTelemetry;
    const lvl = computeCareerLevel(this.saveSystem.state.career.xp);
    const focus = this.inCar ? this.playerVehicle.pos : this.playerChar.pos;
    const unit = this.saveSystem.state.settings.speedUnit;
    const kmh = this.inCar ? Math.abs(tel.speedKmh) : 0;

    this.callbacks.onHudUpdate?.({
      screen: this.screen,
      inCar: this.inCar,
      vehicleId: this.playerVehicle.spec.id,
      vehicleName: this.playerVehicle.spec.name,
      vehicleClass: this.playerVehicle.spec.vehicleClass,
      speedDisplay: unit === 'mph' ? Math.round(kmh * 0.621371) : Math.round(kmh),
      speedUnit: unit,
      rpm: tel.rpm,
      redlineRpm: this.playerVehicle.spec.physics.redlineRpm,
      gearLabel: this.inCar ? tel.gearLabel : 'FOOT',
      nitro: Math.round(tel.nitro),
      condition: Math.round(this.vehicleCondition),
      isDrifting: tel.isDrifting,
      driftComboScore: Math.round(this.driftComboScore),
      isBoosting: tel.isBoosting,
      highBeam: this.playerVehicle.highBeam,
      districtName: getDistrictLabel(focus.x, focus.z),
      timeLabel: this.weather?.timeLabel ?? '10:30',
      weather: this.weather?.weather ?? 'sunny',
      cameraMode: this.cameraRig.mode,
      credits: this.saveSystem.state.credits,
      level: lvl.level,
      levelTitle: lvl.title,
      levelProgress: lvl.progress01,
      mission: this.missions?.progress ?? {
        activeMission: null,
        completed: false,
        failed: false,
        finishTime: 0,
        timeRemaining: 0,
        elapsedTime: 0,
        checkpointIndex: 0,
        totalCheckpoints: 0,
        distanceToNext: 0,
        nextCheckpointPos: new THREE.Vector3(),
        playerRank: 1,
        totalRacers: 1,
        driftScore: 0,
        driftTarget: 0,
        deliveryConditionBonus: 0,
        rivals: [],
      },
      nearbyPrompt: this.nearbyPrompt,
      activeRouteTarget: this.activeRouteLabel,
      fps: this.perfMonitor.getCurrentFps(),
      lowHealth: this.vehicleCondition < 28,
      touchEnabled: this.touchEnabled,
      isMobileViewport: this.mobileLayout.isMobileViewport,
      isPortrait: this.mobileLayout.isPortrait,
      isLandscapeMobile: this.mobileLayout.isLandscapeMobile,
      touchAutoThrottle: this.saveSystem.state.settings.touchAutoThrottle,
      touchSteeringMode: this.saveSystem.state.settings.touchSteeringMode,
      touchLayout: this.saveSystem.state.settings.touchLayout,
      canInteract: this.nearbyPromptIsAction,
      interactActionLabel: this.nearbyInteractShortLabel,
      simplifiedHud: this.saveSystem.state.settings.simplifiedHud,
      weaponId: this.playerChar?.weaponId ?? 'pistol',
      weaponSlot: getWeaponSpec(this.playerChar?.weaponId ?? 'pistol').slot,
      weaponName: getWeaponSpec(this.playerChar?.weaponId ?? 'pistol').name,
      ammoMag: this.weaponAmmo[this.playerChar?.weaponId ?? 'pistol']?.mag ?? 12,
      ammoReserve: this.weaponAmmo[this.playerChar?.weaponId ?? 'pistol']?.reserve ?? 999,
      isReloading: this.reloadTimer > 0,
      outfitLabel: this.playerChar?.outfitLabel ?? 'Solara Streetwear',
      hitMarkerTimer: this.hitMarkerTimer,
      wantedHeat: this.wantedHeat,
    });
  }

  private persistSafePosition(): void {
    if (!this.ready || this.screen === 'menu') return;
    const pos = this.inCar ? this.playerVehicle.pos : this.playerChar.pos;
    const hdg = this.inCar ? this.playerVehicle.heading : this.playerChar.heading;
    if (pos.y > WATER_LEVEL + 0.3 && Math.abs(pos.x) < WORLD_HALF - 25 && Math.abs(pos.z) < WORLD_HALF - 25) {
      this.saveSystem.updateSafePosition(
        Number(pos.x.toFixed(1)),
        Number(pos.z.toFixed(1)),
        Number(hdg.toFixed(3)),
        this.playerVehicle.spec.id
      );
    }
  }

  public saveNowManual(): void {
    this.persistSafePosition();
    const ok = this.saveSystem.saveNow();
    if (ok) {
      this.audio.playUiClick();
      this.callbacks.onToast?.('Progress saved to local storage', 'success');
    } else {
      this.callbacks.onToast?.('Storage unavailable — progress kept in memory', 'warn');
    }
  }

  public resetAllProgress(): void {
    this.saveSystem.resetProgress(this.saveSystem.state.settings);
    this.applySettings(this.saveSystem.state.settings);
    this.equipVehicle(this.saveSystem.state.equippedVehicleId, false);
    this.resetPlayerToSpawn(PLAYER_START_SPAWN.x, PLAYER_START_SPAWN.z, PLAYER_START_SPAWN.heading, true);
    this.callbacks.onSaveChanged?.(this.saveSystem.state);
    this.callbacks.onToast?.('Save data reset to fresh starter career', 'info');
  }

  public getSettings(): GameSettings {
    return this.saveSystem.state.settings;
  }
  public getVehicleSpecs(): VehicleSpec[] {
    return VEHICLE_SPECS;
  }
  public getPaintSwatches() {
    return PAINT_SWATCHES;
  }
  public getWheelFinishes() {
    return WHEEL_FINISHES;
  }
  public getUpgradeDefs() {
    return UPGRADE_DEFS;
  }

  private handleResize = (): void => {
    const w = window.innerWidth;
    const h = Math.max(1, window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.syncMobileState();
    this.applyResolutionAndSystems();
    this.emitHudSnapshot();
  };

  private handleVisibilityChange = (): void => {
    this.isHidden = document.hidden;
    if (this.isHidden) {
      this.persistSafePosition();
      this.saveSystem.flushPendingSave();
      this.input.clearAll();
      if (this.ready && this.screen === 'playing' && this.touchEnabled) {
        this.setScreen('paused');
      }
    } else {
      this.lastFrameMs = performance.now();
      this.syncMobileState();
      if (!this.saveSystem.state.settings.muted) this.audio.unlock();
    }
  };

  private handleBeforeUnload = (): void => {
    this.persistSafePosition();
    this.saveSystem.flushPendingSave();
  };

  public dispose(): void {
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.handleResize);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    window.removeEventListener('beforeunload', this.handleBeforeUnload);
    this.input.detach();
    this.saveSystem.flushPendingSave();
    this.world?.dispose();
    this.ai?.dispose();
    this.missions?.dispose();
    this.vfx?.dispose();
    this.showroom?.dispose();
    this.playerVehicle?.dispose();
    this.menuShowcaseVehicle?.dispose();
    this.csmShadows?.dispose();
    this.dynamicReflection?.dispose();
    this.rippleSim?.dispose();
    this.weather?.dispose();
    this.postPipeline?.dispose();
    this.renderer.dispose();
  }
}
