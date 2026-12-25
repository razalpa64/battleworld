import * as THREE from 'three';
import { AutoPerformanceProtector } from '../engine/autoProtection';
import { CityAISystem, getDistrictLabel } from '../engine/aiSystems';
import {
  hydrateSecondaryAssetsInIdle,
  LoadedAssets,
  loadCustomGLBFile,
  loadStagedCoreAssetsForBoot,
  setAssetTextureBudget,
} from '../engine/assetLoader';
import { SoundEngine } from '../engine/audio';
import { CameraMode, CameraRig } from '../engine/cameraRig';
import { HumanOutfitId } from '../engine/characters';
import { CSMShadowSystem } from '../engine/csmShadows';
import { DynamicReflectionSystem } from '../engine/dynamicReflection';
import { DynamicResolutionController } from '../engine/dynamicResolution';
import {
  HardwareProfile,
  planRenderContext,
  probeHardwareProfile,
} from '../engine/hardwareDetect';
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
import { inspectSceneResources, readJsHeapMB, SceneResourceCensus } from '../engine/resourceTracker';
import { RippleSimulationSystem } from '../engine/rippleSimulation';
import { createSharedUniforms, setShaderQualityTier, SharedShaderUniforms } from '../engine/shaders';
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
import {
  BENCHMARK_STAGES,
  BenchmarkReport,
  PerformanceBenchmarkRunner,
} from './performanceBenchmark';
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
  ConcreteGraphicsPreset,
  detectMobileLayoutInfo,
  GameSettings,
  GraphicsPreset,
  MobileLayoutInfo,
  ResolvedGraphicsConfig,
  resolveGraphicsConfig,
  resolveConcretePreset,
  sanitizeSettings,
  shouldEnableTouchControls,
  SpeedUnit,
  TouchLayoutMode,
  TouchSteeringMode,
} from './settings';
import { NavMeshGridSystem } from '../engine/navMeshSystem';
import { AnimeVfxManager } from '../combat/animeVfxManager';
import { CombatCameraDirector } from '../combat/combatCameraDirector';
import { EnemyCombatAISystem } from '../combat/enemyAI';
import { MeleeActionFxEvent, MeleeCombatStateMachine, MeleeStrikeEvent } from '../combat/meleeCombat';
import { MonsterAssetLibrary } from '../combat/monsterVisuals';
import {
  CHARACTER_AURA_SKINS,
  CharacterAuraSkinDef,
  COMBAT_RELIC_MAP,
  COMBAT_RELICS,
  CombatRelicDef,
  MELEE_WEAPONS,
  MELEE_WEAPON_LIST,
  MeleeWeaponDef,
  MeleeWeaponId,
  RARITY_META,
} from '../rpg/meleeEquipment';
import { MONSTER_FAMILIES, MONSTER_FAMILY_LIST, MonsterFamilyDef, MonsterFamilyId } from '../rpg/monsterCatalog';
import {
  ATTRIBUTE_KEYS,
  ATTRIBUTE_META,
  AttributeKey,
  canUnlockSkill,
  computeDerivedStats,
  DerivedCombatStats,
  RPGProgressData,
  SKILL_BRANCH_META,
  SKILL_TREE_NODES,
  SkillBranchId,
  SkillNodeDef,
  SkillNodeId,
  SHRINE_CHECKPOINTS,
  xpRequiredForLevel,
} from '../rpg/progression';
import {
  CITY_INVASION_ZONES,
  CityInvasionZone,
  SAFE_RESTING_POINTS,
  SafeRestingPoint,
  TRAINING_ARENA_CENTER,
  TRAINING_OPPONENT_PRESETS,
  TrainingOpponentPreset,
} from '../rpg/worldEncounters';
import { TrainingArenaController } from '../rpg/trainingArena';
export type { GraphicsPreset };

export type AppScreen = 'menu' | 'playing' | 'garage' | 'worldmap' | 'career' | 'progression' | 'settings' | 'paused';

function toShaderTier(preset: string): 'low' | 'medium' | 'high' | 'ultra' {
  return preset === 'ultra' ? 'ultra' : preset === 'high' ? 'high' : preset === 'medium' ? 'medium' : 'low';
}
function toCsmTier(preset: string): 'off' | 'low' | 'medium' | 'high' | 'ultra' {
  return preset === 'ultra' ? 'ultra' : preset === 'high' ? 'high' : preset === 'medium' ? 'medium' : preset === 'minimum' ? 'off' : 'low';
}
function toReflTier(preset: string): 'low' | 'medium' | 'high' {
  return preset === 'ultra' || preset === 'high' ? 'high' : preset === 'medium' ? 'medium' : 'low';
}
function toRippleTier(preset: string): 'off' | 'low' | 'medium' | 'high' | 'ultra' {
  return preset === 'ultra' ? 'ultra' : preset === 'high' ? 'high' : preset === 'medium' ? 'medium' : preset === 'minimum' ? 'off' : 'low';
}
function toVfxTier(preset: string): 'low' | 'medium' | 'high' {
  return preset === 'ultra' || preset === 'high' ? 'high' : preset === 'medium' ? 'medium' : 'low';
}
function toCloudTier(preset: string): 'off' | 'low' | 'medium' | 'high' | 'ultra' {
  return preset === 'ultra' ? 'ultra' : preset === 'high' ? 'high' : preset === 'medium' ? 'medium' : preset === 'minimum' ? 'off' : 'low';
}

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
  // Anime Action RPG & Hand-to-Hand Combat HUD state
  rpgLevel: number;
  rpgXp: number;
  rpgXpNeeded: number;
  rpgUnspentAttrPoints: number;
  rpgUnspentSkillPoints: number;
  rpgMonsterCores: number;
  playerHp: number;
  playerMaxHp: number;
  playerStamina: number;
  playerMaxStamina: number;
  playerSpirit: number;
  playerMaxSpirit: number;
  playerPoise: number;
  playerMaxPoise: number;
  meleeWeaponName: string;
  meleeMode: boolean;
  meleeState: string;
  meleeLastMove: string;
  comboCount: number;
  comboRank: string;
  comboDisplayTimer: number;
  specialCooldown: number;
  lockedTargetName: string | null;
  lockedTargetHp: number;
  lockedTargetMaxHp: number;
  lockedTargetIsBoss: boolean;
  lockedTargetBossPhase: number;
  lockedTargetMaxPhases: number;
  activeInvasionName: string | null;
  activeInvasionWave: number;
  activeInvasionTotalWaves: number;
  activeInvasionKills: number;
  activeBossName: string | null;
  activeBossHp: number;
  activeBossMaxHp: number;
  activeBossPhase: number;
  activeBossMaxPhases: number;
  trainingActive: boolean;
  trainingPresetName: string | null;
  trainingCombo: number;
  trainingTotalDamage: number;
  pointerLocked: boolean;
  nearbyShrineName: string | null;
}

export interface MissionCatalogSummary extends MissionDef {
  locked: boolean;
  completedCount: number;
  bestTime: number | null;
  bestScore: number | null;
}

export interface EventCallbacks {
  renderer?: THREE.WebGLRenderer;
  onLoadProgress?: (stage: string, fraction: number, detail: string) => void;
  onReady?: () => void;
  onHudUpdate?: (hud: HudSnapshot) => void;
  onToast?: (message: string, tone?: 'info' | 'success' | 'warn') => void;
  onMissionFinished?: (summary: MissionCompletionSummary, leveledUp: boolean, newLevel: number) => void;
  onGarageStateChanged?: () => void;
  onSaveChanged?: (save: SaveData) => void;
  onScreenChanged?: (screen: AppScreen) => void;
  onBenchmarkUpdate?: (state: {
    running: boolean;
    stageTitle: string;
    stageIndex: number;
    totalStages: number;
    progress01: number;
    lastReport: BenchmarkReport | null;
  }) => void;
}

export class ApexGame {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly audio = new SoundEngine();
  public readonly saveSystem: SaveSystem;
  public readonly perfMonitor = new PerformanceMonitor();
  public readonly cameraRig = new CameraRig();
  public readonly dynamicRes = new DynamicResolutionController();
  public readonly autoProtector = new AutoPerformanceProtector();
  public readonly benchmarkRunner = new PerformanceBenchmarkRunner();
  public readonly hardwareProfile: HardwareProfile;

  public callbacks: EventCallbacks = {};
  public screen: AppScreen = 'menu';
  public ready = false;
  public activeGraphicsConfig: ResolvedGraphicsConfig;
  public adaptiveActive = false;
  public startupLoadMs = 0;
  public lastBenchmarkReport: BenchmarkReport | null = null;

  private bootStartMs = typeof performance !== 'undefined' ? performance.now() : 0;
  private contextLost = false;
  private disposed = false;
  private needsFullRender = true;
  private lastSceneCensus: SceneResourceCensus | null = null;
  private lastCensusSec = -10;
  private lastRenderedScreen: AppScreen | null = null;
  private benchmarkPreviousPreset: GraphicsPreset | null = null;
  private benchmarkPreviousAutoProtect = true;
  private gpuTimerExt: {
    TIME_ELAPSED_EXT: number;
    GPU_DISJOINT_EXT: number;
  } | null = null;
  private lastGpuMs: number | null = null;
  private activeGpuQuery: unknown = null;
  private overlayThrottleTimer = 0;
  private menuRenderAccumSec = 0;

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
  // Anime Action RPG, Combat AI, Melee FSM, Camera Director & Training Arena Systems
  public navMesh = new NavMeshGridSystem();
  public animeVfx!: AnimeVfxManager;
  public monsterAssets!: MonsterAssetLibrary;
  public enemyAI!: EnemyCombatAISystem;
  public meleeCombat!: MeleeCombatStateMachine;
  public combatCamera = new CombatCameraDirector();
  public trainingArena = new TrainingArenaController();
  private derivedStats!: DerivedCombatStats;
  private lockOnTargetId: string | null = null;
  private shrineVisualsGroup = new THREE.Group();
  private shrineCooldown = 0;
  private shrineGlowRings: THREE.Mesh[] = [];
  private csmShadowTick = 0;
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
    this.bootStartMs = performance.now();
    this.hardwareProfile = probeHardwareProfile();

    this.saveSystem = new SaveSystem(VEHICLE_SPECS.map((v) => v.id));
    this.mobileLayout = detectMobileLayoutInfo();

    // Bind hardware-detected safe concrete preset (never defaults unknown/integrated laptops to Ultra or heavy High!)
    let initialSettings = this.saveSystem.state.settings;
    const hwSafeAuto: ConcreteGraphicsPreset =
      this.hardwareProfile.recommendedPreset === 'ultra'
        ? 'high'
        : this.hardwareProfile.recommendedPreset === 'high' && this.hardwareProfile.tier !== 'high'
          ? 'medium'
          : this.hardwareProfile.recommendedPreset;
    if (initialSettings.autoHardwarePreset !== hwSafeAuto) {
      initialSettings = sanitizeSettings({ ...initialSettings, autoHardwarePreset: hwSafeAuto });
      this.saveSystem.updateSettings(initialSettings);
    }

    this.touchEnabled = shouldEnableTouchControls(initialSettings.touchControlsMode, this.mobileLayout, false);
    this.autoProtector.configure({ enabled: initialSettings.autoPerformanceProtection });
    this.activeGraphicsConfig = resolveGraphicsConfig(initialSettings, 1.0, this.autoProtector.getModifiers());
    this.lastAppliedScale = this.activeGraphicsConfig.effectiveResolutionScale;
    this.adaptiveActive = initialSettings.adaptiveQuality;

    this.dynamicRes.configure(
      {
        option: initialSettings.resolutionScaleOption,
        minScale: Math.max(0.45, this.activeGraphicsConfig.minResolutionScale),
        maxScale: this.activeGraphicsConfig.effectiveResolutionScale,
        targetFrameMs: this.activeGraphicsConfig.targetFrameMs,
        dprCap: this.activeGraphicsConfig.maxDpr,
      },
      true
    );

    // Apply shader & asset budgets BEFORE uploading any textures or compiling shaders!
    setShaderQualityTier(this.activeGraphicsConfig.shaderQuality);
    const texBudget =
      this.activeGraphicsConfig.textureQuality === 'low'
        ? { maxDim: 256, aniso: 1 }
        : this.activeGraphicsConfig.textureQuality === 'medium'
          ? { maxDim: 512, aniso: 2 }
          : { maxDim: 1024, aniso: 4 };
    setAssetTextureBudget(texBudget.maxDim, texBudget.aniso);

    this.cameraRig.sensitivity = initialSettings.cameraSensitivity;
    this.cameraRig.shakeScale = initialSettings.cameraShakeScale;
    this.cameraRig.invertY = initialSettings.invertY;
    this.combatCamera.applySettings(initialSettings);
    this.audio.applyVolumes({
      master: initialSettings.masterVolume,
      music: initialSettings.musicVolume,
      sfx: initialSettings.effectsVolume,
      ambience: initialSettings.ambienceVolume,
      muted: initialSettings.muted,
    });

    const w = canvasContainer.clientWidth || window.innerWidth;
    const h = canvasContainer.clientHeight || window.innerHeight;
    const ctxPlan = planRenderContext();
    this.renderer =
      callbacks.renderer ??
      new THREE.WebGLRenderer({
        antialias: ctxPlan.antialias && this.activeGraphicsConfig.antiAliasingMode === 'msaa',
        powerPreference: ctxPlan.powerPreference,
        stencil: false,
        depth: true,
        alpha: false,
      });
    this.renderer.setPixelRatio(
      Math.max(0.5, Math.min(window.devicePixelRatio || 1, this.activeGraphicsConfig.maxDpr) * this.lastAppliedScale)
    );
    this.renderer.setSize(w, h, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.enabled = this.activeGraphicsConfig.shadowsEnabled;
    this.renderer.shadowMap.type =
      this.activeGraphicsConfig.shadowQuality === 'ultra' || this.activeGraphicsConfig.shadowQuality === 'high'
        ? THREE.PCFSoftShadowMap
        : THREE.PCFShadowMap;
    this.renderer.domElement.id = 'battleworld-canvas';
    canvasContainer.appendChild(this.renderer.domElement);

    // Probe optional WebGL2 timer query honestly (never faked if unsupported)
    try {
      const gl = this.renderer.getContext() as unknown as { getExtension?: (name: string) => unknown };
      const ext = gl?.getExtension?.('EXT_disjoint_timer_query_webgl2') as {
        TIME_ELAPSED_EXT: number;
        GPU_DISJOINT_EXT: number;
      } | null;
      this.gpuTimerExt = ext && typeof ext.TIME_ELAPSED_EXT === 'number' ? ext : null;
    } catch {
      this.gpuTimerExt = null;
    }

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x9bc7f2, 0.00085);

    this.camera = new THREE.PerspectiveCamera(
      60,
      w / Math.max(1, h),
      0.3,
      Math.max(1200, this.activeGraphicsConfig.viewDistance + 120)
    );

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
        if (this.screen === 'garage') {
          this.showroom.orbitDelta(dx);
        } else if (!this.inCar) {
          this.combatCamera.applyMouseDelta(dx, dy);
        } else {
          this.cameraRig.rotateDelta(dx, dy);
        }
      },
      () => this.audio.unlock()
    );
    this.input.bindTouchButtons(document);
    this.renderer.domElement.addEventListener('webglcontextlost', this.handleWebGLContextLost, false);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.handleWebGLContextRestored, false);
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
      this.callbacks.onLoadProgress?.('Detecting hardware & configuring safe pipeline', 0.04, this.hardwareProfile.summary);

      this.assets = await loadStagedCoreAssetsForBoot((frac, label) => {
        this.callbacks.onLoadProgress?.('Loading essential Solara Bay assets', 0.06 + frac * 0.42, label);
      });
      setVehicleAssetsRef(this.assets);

      this.callbacks.onLoadProgress?.('Initializing city systems & physics', 0.52, 'Preparing spatial hash & climate');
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
          this.callbacks.onLoadProgress?.(label, 0.56 + frac * 0.38, 'Streaming Solara Bay districts');
        }
      );

      await this.physics.init(this.world.colliders);
      this.cameraRig.registerColliders(this.world.colliders);

      this.callbacks.onLoadProgress?.('Spawning Solara Bay vehicles & traffic', 0.96, 'Ready to cruise');
      await new Promise((r) => setTimeout(r, 0));

      this.ai.initAll(this.activeGraphicsConfig.preset);
      // CRITICAL: pass the WebGLRenderer so the dynamic sky PMREM IBL can actually be generated!
      this.weather = createWeatherClimateSystem(this.scene, this.shared, this.assets, this.renderer);
      // Remove the boot-only fallback lights now that WeatherClimateSystem owns the authoritative
      // sun + hemisphere lighting (keeping both caused washed-out double lighting!).
      this.hemiLight.intensity = 0;
      this.ambientLight.intensity = 0;
      this.sunLight.intensity = 0;
      this.sunLight.castShadow = false;
      this.applyTimeAndWeatherFromSettings();
      // Enable the physically-based sky IBL so PBR materials get real ambient reflections.
      // Skipped on touch devices & Minimum/Low (weak GPUs), and pre-warmed during the loading
      // screen so the first environment build never hitches the menu!
      this.weather.setEnvIblEnabled(this.activeGraphicsConfig.reflectionQuality !== 'off' && !this.touchEnabled);
      this.weather.warmEnvIbl();

      this.postPipeline = new AAAPostPipeline(this.renderer, this.scene, this.camera);

      // Initialize AAA Rendering Modules lazily with low VRAM footprints on Low/Minimum!
      try {
        if (this.activeGraphicsConfig.csmShadowsEnabled && !this.touchEnabled) {
          this.csmShadows = new CSMShadowSystem(this.scene, this.camera, this.weather.sunLight, {
            cascades: this.activeGraphicsConfig.preset === 'ultra' ? 3 : 2,
            maxFar: Math.min(240, this.activeGraphicsConfig.shadowDistance),
            shadowMapSize: this.activeGraphicsConfig.shadowMapSize || 1024,
            lightMargin: 120,
          });
          this.csmShadows.setQuality(toCsmTier(this.activeGraphicsConfig.preset));
        } else {
          this.csmShadows = null;
        }
      } catch {
        this.csmShadows = null;
      }

      try {
        if (this.activeGraphicsConfig.reflectionsMode !== 'off' && !this.touchEnabled) {
          this.dynamicReflection = new DynamicReflectionSystem(this.renderer, this.scene, {
            cubeSize: this.activeGraphicsConfig.reflectionsMode === 'high' ? 128 : 64,
            updateIntervalMs: this.activeGraphicsConfig.reflectionsMode === 'high' ? 360 : 850,
          });
          this.dynamicReflection.setQuality(toReflTier(this.activeGraphicsConfig.preset));
          this.weather.setDynamicEnvManaged(this.activeGraphicsConfig.dynamicReflectionEnabled);
        } else {
          this.dynamicReflection = null;
          this.shared.uDynamicReflStrength.value = 0;
        }
      } catch {
        this.dynamicReflection = null;
      }

      try {
        if (this.activeGraphicsConfig.rippleSimulationEnabled) {
          this.rippleSim = new RippleSimulationSystem(this.renderer, this.shared);
          this.rippleSim.setQuality(toRippleTier(this.activeGraphicsConfig.preset));
          this.rippleSim.triggerCoastalSplash(415, -25, 0.72);
          this.rippleSim.triggerCoastalSplash(432, 55, 0.65);
          if (this.world?.waterfallImpactPos) {
            const wf = this.world.waterfallImpactPos;
            this.rippleSim.addRipple(wf.x, wf.z, 0.85, 2.8, 8.5);
          }
        } else {
          this.rippleSim = null;
          this.shared.uHasRippleTex.value = 0;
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

      // Initialize Anime Action RPG, Hand-to-Hand Combat FSM, Effekseer Anime VFX, NavMesh & Enemy AI
      const gameRootEl = typeof document !== 'undefined' ? document.getElementById('game-root') : null;
      this.animeVfx = new AnimeVfxManager(this.saveSystem.state.settings, gameRootEl);
      this.scene.add(this.animeVfx.emitter.root);
      this.navMesh.rebuild(this.world.colliders);

      this.monsterAssets = {
        guardianKnight: this.assets.characters.guardianKnight,
        phantomSpirit: this.assets.characters.phantomSpirit,
        automatonSparring: this.assets.characters.automatonSparring?.scene ?? null,
        automatonSentinel: this.assets.characters.automatonSentinel,
        samuraiFighter: this.assets.characters.samuraiFighter?.scene ?? null,
        tacticalFighter: this.assets.characters.tacticalFighter?.scene ?? null,
      };
      this.enemyAI = new EnemyCombatAISystem(this.monsterAssets, this.navMesh, this.animeVfx);
      this.scene.add(this.enemyAI.root);
      this.wireEnemyAICallbacks();

      this.derivedStats = computeDerivedStats(this.saveSystem.state.rpg);
      this.meleeCombat = new MeleeCombatStateMachine(this.derivedStats);
      this.wireMeleeCombatCallbacks();
      this.syncPlayerRPGVisuals();

      // Build 4 luminous 3D Safe Resting Shrines across Solara Bay (Elden Ring-inspired sanctuaries!)
      this.buildShrineWorldVisuals();

      // Register all scene PBR materials with CSM Shadows ONLY when CSM is enabled!
      if (this.csmShadows && this.csmShadows.isEnabled()) {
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
      this.needsFullRender = true;
      this.startupLoadMs = Math.round(performance.now() - this.bootStartMs);
      this.input.setEnabled(false);
      this.callbacks.onLoadProgress?.('Ready', 1.0, 'Welcome to Solara Bay');
      this.callbacks.onReady?.();
      this.startLoop();

      // Stage 2: Hydrate optional decorative rigs/props in background idle slices AFTER interactive boot!
      void hydrateSecondaryAssetsInIdle(this.assets, (label) => {
        if (this.disposed) return;
        if (this.assets.characters.samuraiFighter || this.assets.characters.tacticalFighter || this.assets.characters.animeHero) {
          this.playerChar?.refreshActiveOutfit?.();
        }
      });
    } catch (err) {
      console.error('[BATTLEWORLD] Initialization error:', err);
      this.callbacks.onToast?.('WebGL initialization failed — check browser WebGL support.', 'warn');
      throw err;
    }
  }

  private applyTimeAndWeatherFromSettings(): void {
    if (!this.weather) return;
    const s = this.saveSystem.state.settings;
    const wLock = (s.weatherMode === 'golden' ? 'sunset' : s.weatherMode === 'overcast' ? 'cloudy' : s.weatherMode) as
      | 'auto'
      | 'clear'
      | 'cloudy'
      | 'rain'
      | 'fog'
      | 'sunset';
    const tLock = (s.timeMode === 'day' || s.timeMode === 'golden' ? 'cycle' : s.timeMode) as
      | 'cycle'
      | 'morning'
      | 'noon'
      | 'sunset'
      | 'night';
    this.weather.setPresetLock(wLock, tLock);
    this.applyPostPipelineConfig();
  }

  private applyPostPipelineConfig(): void {
    const cfg = this.activeGraphicsConfig;
    const s = this.saveSystem.state.settings;
    const prot = this.autoProtector.getModifiers();
    const allowHeavy = prot.tier <= 1;

    // Keep shader tier synchronized with actual active graphics config
    setShaderQualityTier(toShaderTier(cfg.preset));

    // Dynamic camera far-plane clipping based on viewDistance so distant geometry is cleanly frustum-culled!
    if (this.camera) {
      const desiredFar = Math.max(1200, Math.min(1800, cfg.viewDistance + 140));
      if (Math.abs(this.camera.far - desiredFar) > 16) {
        this.camera.far = desiredFar;
        this.camera.updateProjectionMatrix();
      }
    }

    if (this.postPipeline) {
      this.postPipeline.configure(cfg, this.adaptiveScaleFactor, this.touchEnabled);
      const w = this.renderer.domElement.clientWidth || window.innerWidth;
      const h = this.renderer.domElement.clientHeight || window.innerHeight;
      this.postPipeline.setSize(w, h);
    }

    if (this.csmShadows) {
      const csmOn =
        cfg.csmShadowsEnabled &&
        cfg.shadowsEnabled &&
        !this.touchEnabled &&
        allowHeavy &&
        this.adaptiveScaleFactor >= 0.72;
      this.csmShadows.setQuality(csmOn ? toCsmTier(cfg.preset) : 'low');
      if (!csmOn && this.weather) {
        this.weather.sunLight.castShadow = cfg.shadowsEnabled;
      }
    }

    if (this.dynamicReflection) {
      const dynOn =
        cfg.dynamicReflectionEnabled &&
        cfg.reflectionsMode !== 'off' &&
        !this.touchEnabled &&
        allowHeavy &&
        this.adaptiveScaleFactor >= 0.72;
      this.dynamicReflection.setQuality(dynOn ? toReflTier(cfg.preset) : 'low');
      if (this.weather) this.weather.setDynamicEnvManaged(dynOn);
      if (!dynOn) this.shared.uDynamicReflStrength.value = 0;
    }

    // Keep the procedural sky IBL in sync with the live reflection settings (weatherClimate
    // itself skips Minimum/Low presets and yields to the dynamic probe when it is active).
    if (this.weather) {
      this.weather.setEnvIblEnabled(cfg.reflectionQuality !== 'off' && !prot.forceDisableReflections && !this.touchEnabled);
    }

    if (this.rippleSim) {
      if (cfg.rippleSimulationEnabled && allowHeavy) {
        this.rippleSim.setQuality(toRippleTier(cfg.preset));
      } else {
        this.shared.uHasRippleTex.value = 0;
      }
    }

    // Live shader toggles for Parallax Occlusion Mapping & Leaf Translucency
    this.shared.uPomQuality.value = cfg.parallaxOcclusionEnabled && allowHeavy
      ? cfg.preset === 'ultra'
        ? 3.0
        : cfg.preset === 'high'
          ? 2.0
          : 1.0
      : 0.0;
    this.shared.uLeafTranslucencyScale.value = cfg.leafTranslucencyEnabled && allowHeavy ? 1.0 : 0.0;

    if (this.world) {
      const enablePlanar =
        !this.touchEnabled &&
        allowHeavy &&
        (cfg.reflectionsMode === 'high' ||
          ((cfg.preset === 'high' || cfg.preset === 'ultra') && cfg.reflectionsMode !== 'off'));
      this.world.setPlanarReflections(enablePlanar);
      if (this.world.setGraphicsConfig) this.world.setGraphicsConfig(cfg);
    }

    if (this.animeVfx) {
      this.animeVfx.applySettings(s);
      this.animeVfx.setQualityTier(toVfxTier(cfg.preset));
    }
    if (this.enemyAI) {
      const npcScale = cfg.npcDensity;
      this.enemyAI.setQualityConfig({
        viewDistance: cfg.viewDistance,
        aiTickHz: cfg.npcAiHz,
        shadowEnabled: cfg.shadowsEnabled && prot.tier <= 1,
        animationLodDistance: cfg.preset === 'minimum' ? 35 : cfg.preset === 'low' ? 55 : cfg.preset === 'medium' ? 90 : 150,
        densityScale: npcScale,
      });
    }
    if (this.ai) {
      this.ai.applyQualityConfig({
        preset: cfg.preset,
        viewDistance: cfg.viewDistance,
        trafficDensity: cfg.npcDensity * (cfg.preset === 'minimum' ? 0.35 : cfg.preset === 'low' ? 0.55 : 1.0),
        pedestrianDensity: cfg.npcDensity * (cfg.preset === 'minimum' ? 0.3 : cfg.preset === 'low' ? 0.5 : 1.0),
        parkedCarDensity: cfg.npcDensity * (cfg.preset === 'minimum' ? 0.35 : cfg.preset === 'low' ? 0.6 : 1.0),
        npcAiHz: cfg.npcAiHz,
      });
    }
    if (this.weather) {
      const wc = this.weather as unknown as {
        setQualityConfig?: (c: {
          preset: string;
          particleScale: number;
          cloudQuality: string;
          shadowsEnabled: boolean;
        }) => void;
      };
      wc.setQualityConfig?.({
        preset: cfg.preset,
        particleScale: cfg.particleScale,
        cloudQuality: cfg.cloudQuality,
        shadowsEnabled: cfg.shadowsEnabled,
      });
    }
    if (this.showroom) {
      this.showroom.setQuality?.(toCloudTier(cfg.preset));
    }
    if (this.playerVehicle) {
      const pv = this.playerVehicle as unknown as { setQuality?: (tier: string) => void };
      pv.setQuality?.(cfg.preset);
    }
    this.needsFullRender = true;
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
    if (this.contextLost || this.disposed) return;

    // CRITICAL: advance the shared shader clock EVERY frame (menu + playing). Previously
    // shared.uTime was never written, freezing ocean waves, foliage sway & cloud drift!
    this.shared.uTime.value = this.elapsedTime;

    const focusPos =
      this.screen === 'menu' && this.menuShowcaseVehicle
        ? this.menuShowcaseVehicle.pos
        : this.inCar && this.playerVehicle
          ? this.playerVehicle.pos
          : this.playerChar
            ? this.playerChar.pos
            : this.camera.position;

    const prot = this.autoProtector.getModifiers();

    // 1. Update Cascaded Shadow Maps frustums at safe cadence (disabled on low/minimum/protection L3+)
    if (this.csmShadows?.isEnabled() && this.weather && prot.tier <= 1) {
      // CRITICAL: weather.update() re-writes sunLight.intensity/castShadow EVERY frame, so the
      // CSM must re-assert its sun state EVERY frame (cheap) — previously this only ran every
      // 3rd tick, causing a double-sun lighting & shadow-map flicker on 2 of every 3 frames!
      this.csmShadows.setSunState(this.shared.uSunDir.value, this.weather.sunLight.color, this.weather.sunIntensity);
      this.csmShadowTick++;
      const skipRate = this.activeGraphicsConfig.preset === 'ultra' ? 2 : 3;
      if (this.csmShadowTick % skipRate === 0 || this.csmShadowTick <= 2) {
        this.csmShadows.update(this.camera.position);
      }
    }

    // 2. Update Dynamic Environment Reflection Probe ONLY when enabled & safe
    if (this.dynamicReflection?.isEnabled() && this.weather && prot.tier <= 1) {
      this.dynamicReflection.setLightingState(this.weather.nightFactor, this.weather.wetness);
      this.shared.uDynamicReflStrength.value = this.dynamicReflection.getDynamicStrength();
      const hideList: THREE.Object3D[] = [];
      if (this.inCar && this.playerVehicle?.group) hideList.push(this.playerVehicle.group);
      if (this.screen === 'menu' && this.menuShowcaseVehicle?.group) hideList.push(this.menuShowcaseVehicle.group);
      this.dynamicReflection.update(performance.now(), focusPos, hideList);
    }

    const doFinalRender = () => {
      if (this.postPipeline && this.weather && this.activeGraphicsConfig.postProcessingMode !== 'off' && !prot.forceDisablePostProcessing) {
        this.tmpScratchA.copy(this.shared.uSunDir.value).normalize();
        this.sunColorScratch.copy(this.shared.uSunColor.value);
        const fogCol =
          this.scene.fog instanceof THREE.FogExp2
            ? this.scene.fog.color
            : this.shared.uSkyHorizonColor.value;
        const heatSources = this.vfx?.getHeatSources() ?? [];
        const focusHeatSources: Array<{ worldPos: THREE.Vector3; radius: number; intensity: number }> = [...heatSources];
        if (this.inCar && this.playerVehicle && this.screen === 'playing' && this.activeGraphicsConfig.heatHazeEnabled) {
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
        const heatIntensity = (0.0019 + sunHeatFactor * 0.0016) * (this.activeGraphicsConfig.heatHaze ? 1.0 : 0.0);
        this.shared.uHeatIntensity.value = heatIntensity;

        const velocityEntries =
          this.screen === 'playing' && this.activeGraphicsConfig.perObjectMotionBlur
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
        // Direct lightweight single-pass forward render (Zero FBO/post overhead on Minimum/Low!)
        this.shared.uHeatIntensity.value = 0;
        this.renderer.render(this.scene, this.camera);
      }
    };

    const usePlanarOcean =
      this.world?.oceanSystem &&
      this.weather &&
      !prot.forceDisableReflections &&
      !this.touchEnabled &&
      this.activeGraphicsConfig.reflectionQuality === 'high';

    if (this.world?.oceanSystem && this.weather) {
      // CRITICAL: the ocean shader uniforms (wave time, sun direction, sky colors, night factor)
      // must be updated EVERY frame on ALL presets — previously this was gated behind the High
      // planar-reflection path, leaving the ocean frozen/black on Medium & other configurations.
      this.tmpScratchA.copy(this.shared.uSunDir.value).normalize();
      this.sunColorScratch.copy(this.shared.uSunColor.value);
      if (usePlanarOcean) {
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
      } else {
        this.world.oceanSystem.updateUniforms(
          this.tmpScratchA,
          this.sunColorScratch,
          this.shared.uSkyTopColor.value,
          this.shared.uSkyHorizonColor.value,
          this.weather.nightFactor,
          this.elapsedTime
        );
      }
    }
    doFinalRender();
  }

  private isHeavyOverlayScreen(s: AppScreen): boolean {
    return s === 'paused' || s === 'worldmap' || s === 'career' || s === 'progression' || s === 'settings';
  }

  private sampleSceneTelemetry(nowSec: number): {
    textureCount: number;
    geometryCount: number;
    materialCount: number;
    estimatedGpuMB: number;
    estimatedTextureMB: number;
    jsHeapMB: number | null;
  } {
    if (!this.lastSceneCensus || nowSec - this.lastCensusSec >= 1.5) {
      this.lastCensusSec = nowSec;
      try {
        this.lastSceneCensus = inspectSceneResources(this.scene);
      } catch {
        this.lastSceneCensus = null;
      }
    }
    const c = this.lastSceneCensus;
    const bytesToMb = 1024 * 1024;
    return {
      textureCount: c?.textures ?? this.renderer.info.memory.textures,
      geometryCount: c?.geometries ?? this.renderer.info.memory.geometries,
      materialCount: c?.materials ?? 0,
      estimatedGpuMB: c ? Number((c.estimatedTotalMeshVRAMBytes / bytesToMb).toFixed(1)) : 0,
      estimatedTextureMB: c ? Number((c.estimatedTextureVRAMBytes / bytesToMb).toFixed(1)) : 0,
      jsHeapMB: readJsHeapMB(),
    };
  }

  private pollGpuTimerQuery(): number | null {
    if (!this.gpuTimerExt || !this.activeGpuQuery) return this.lastGpuMs;
    try {
      const gl = this.renderer.getContext() as unknown as {
        getQueryParameter: (q: unknown, pname: number) => unknown;
        getParameter: (pname: number) => unknown;
      };
      const available = gl.getQueryParameter(this.activeGpuQuery, 0x8867 /* QUERY_RESULT_AVAILABLE */);
      const disjoint = gl.getParameter(this.gpuTimerExt.GPU_DISJOINT_EXT);
      if (available) {
        if (!disjoint) {
          const ns = Number(gl.getQueryParameter(this.activeGpuQuery, 0x8866 /* QUERY_RESULT */));
          if (Number.isFinite(ns) && ns >= 0) {
            this.lastGpuMs = Number((ns / 1e6).toFixed(2));
          }
        }
        this.activeGpuQuery = null;
      }
    } catch {
      this.activeGpuQuery = null;
    }
    return this.lastGpuMs;
  }

  private updateBenchmarkDuringFrame(dtSec: number, rawDtMs: number): void {
    if (!this.benchmarkRunner.isRunning()) return;
    const prog = this.benchmarkRunner.getProgress();
    const res = this.benchmarkRunner.stepFrame(
      dtSec,
      rawDtMs,
      this.renderer.info.render.calls,
      this.renderer.info.render.triangles,
      {
        startupLoadMs: this.startupLoadMs,
        activePreset: this.saveSystem.state.settings.graphicsPreset,
        activeConcretePreset: resolveConcretePreset(
          this.saveSystem.state.settings.graphicsPreset,
          this.saveSystem.state.settings.autoHardwarePreset
        ),
        activeResolutionScale: this.lastAppliedScale,
      }
    );
    if (res.context) {
      this.callbacks.onBenchmarkUpdate?.({
        running: true,
        stageTitle: prog.stage.title,
        stageIndex: prog.stageIndex,
        totalStages: prog.totalStages,
        progress01: prog.progress01,
        lastReport: this.lastBenchmarkReport,
      });
    } else if (res.report) {
      this.finishBenchmark(res.report);
    }
  }

  private startLoop(): void {
    if (this.disposed || this.contextLost || this.isHidden) return;
    if (this.rafId !== null) return; // Single authoritative RAF loop guard!
    this.lastFrameMs = performance.now();
    this.lastRenderMs = this.lastFrameMs;

    const tick = (nowMs: number) => {
      if (this.disposed || this.contextLost || this.isHidden) {
        this.rafId = null;
        return;
      }
      this.rafId = requestAnimationFrame(tick);

      const rawDtMs = Math.max(0.1, nowMs - this.lastFrameMs);

      // Skip 3D rendering completely behind heavy menus/overlays (Settings, Map, Career, Progression, Pause)
      const isHeavyOverlay = this.isHeavyOverlayScreen(this.screen);
      if (isHeavyOverlay) {
        this.lastFrameMs = nowMs;
        this.overlayThrottleTimer += rawDtMs * 0.001;
        if (this.debugVisible && this.overlayThrottleTimer >= 0.2) {
          this.overlayThrottleTimer = 0;
          this.updateDebugPanelDom();
        }
        return;
      }

      // Apply user frame rate cap & Low Power Mode (30 FPS) & menu backdrop 30 FPS throttle
      const s = this.saveSystem.state.settings;
      let fpsCap: number = s.lowPowerMode ? 30 : s.frameRateLimit;
      if (this.screen === 'menu') {
        const menuCap =
          this.activeGraphicsConfig.preset === 'minimum'
            ? 20
            : this.activeGraphicsConfig.preset === 'low' || s.lowPowerMode
              ? 30
              : 45;
        fpsCap = fpsCap > 0 ? Math.min(fpsCap, menuCap) : menuCap;
      } else if (this.screen === 'garage' && fpsCap === 0 && this.activeGraphicsConfig.preset === 'minimum') {
        fpsCap = 30;
      }
      void fpsCap;

      if (fpsCap > 0) {
        const minFrameMs = 1000 / fpsCap;
        if (nowMs - this.lastRenderMs < minFrameMs - 1.1) return;
      }

      this.lastRenderMs = nowMs;
      this.lastFrameMs = nowMs;

      // Clamp delta time tightly so tab-switch or GC spikes NEVER cause physics explosions or hangs
      const dtMs = Math.min(rawDtMs, 50);
      const dt = dtMs * 0.001;
      this.elapsedTime += dt;

      // Notify renderer when returning from a heavy overlay so frame draws immediately
      if (this.lastRenderedScreen !== this.screen) {
        this.lastRenderedScreen = this.screen;
        this.needsFullRender = true;
      }

      // Step Dynamic Resolution Scaling + Silent Automatic Performance Protection
      this.stepAutoQuality(dt, rawDtMs);

      if (this.screen === 'garage') {
        const r0 = performance.now();
        this.showroom.updateAndRender(
          this.renderer,
          dt,
          this.renderer.domElement.clientWidth / Math.max(1, this.renderer.domElement.clientHeight)
        );
        const rMs = performance.now() - r0;
        const tel = this.sampleSceneTelemetry(this.elapsedTime);
        this.lastPerfSnap = this.perfMonitor.recordFrame(rawDtMs, 0, rMs, {
          drawCalls: this.renderer.info.render.calls,
          triangles: this.renderer.info.render.triangles,
          loadedChunks: 0,
          totalChunks: 0,
          activeVehicles: 1,
          activeNpcs: 0,
          activeMonsters: 0,
          activeParticles: 0,
          physicsMs: 0,
          aiMs: 0,
          renderMs: rMs,
          gpuMs: this.pollGpuTimerQuery(),
          preset: this.activeGraphicsConfig.preset,
          resolutionScale: this.lastAppliedScale,
          adaptiveActive: this.adaptiveActive,
          ...tel,
          autoProtectionLabel: this.autoProtector.getModifiers().statusLabel,
        });
        this.stepUiTimers(dt);
        return;
      }

      if (this.screen === 'menu') {
        this.updateMenuBackdrop(dt, rawDtMs);
        return;
      }

      const isSimRunning = this.screen === 'playing';
      const frameIn = this.input.poll(s.transmission === 'manual', s.steeringSensitivity ?? s.touchSteeringSensitivity);

      const pStart = performance.now();
      const animeFrozen = Boolean(isSimRunning && this.animeVfx?.isFrozen());
      const simDt = isSimRunning && !animeFrozen ? dt : 0;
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

      if (isSimRunning && !animeFrozen) {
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
        simDt || dt * 0.25,
        this.elapsedTime,
        focusPos,
        this.camera.position,
        this.activeGraphicsConfig.preset,
        1.0
      );
      // Drive road wetness (dry matte <-> wet gloss) — this call was missing entirely, so the
      // rain/wet-road material response never ran and roads kept their creation roughness!
      this.world.setWetness(this.weather.wetness);

      const aiStart = performance.now();
      this.ai.update(
        simDt,
        this.elapsedTime,
        focusPos,
        this.inCar ? this.playerVehicle.heading : this.playerChar.heading,
        this.inCar,
        this.weather.nightFactor,
        () => this.audio.playHonk()
      );
      const aiMs = performance.now() - aiStart;

      // GPU 2D Wave-Equation Ripple Simulation (only when enabled & safe!)
      if (this.rippleSim && this.activeGraphicsConfig.rippleSimulationEnabled && this.autoProtector.getTier() <= 1) {
        this.rippleSim.setRainIntensity(this.weather.getRainIntensity());
        const waterSurfX = 418 + Math.sin(this.elapsedTime * 0.4) * 18;
        const waterSurfZ = -35 + Math.cos(this.elapsedTime * 0.31) * 85;
        this.coastalRippleTimer += dt;
        if (this.coastalRippleTimer >= 1.35) {
          this.coastalRippleTimer = 0;
          this.rippleSim.addRipple(waterSurfX, waterSurfZ, 0.55 + Math.random() * 0.25, 2.2, 9.5);
        }
        if (this.world?.waterfallImpactPos) {
          const wf = this.world.waterfallImpactPos;
          if (Math.hypot(focusPos.x - wf.x, focusPos.z - wf.z) < 160) {
            this.waterfallRippleTimer += dt;
            if (this.waterfallRippleTimer >= 0.55) {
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
        if (this.animeVfx && simDt > 0) {
          this.animeVfx.update(simDt);
          const imp = this.animeVfx.consumeCameraImpulses();
          if (imp.punchIn > 0.01 || imp.shake > 0.01) {
            this.combatCamera.applyAnimePunchIn(imp.punchIn, imp.shake);
          }
        }
        if (this.shrineGlowRings.length > 0) {
          for (let i = 0; i < this.shrineGlowRings.length; i++) {
            const r = this.shrineGlowRings[i];
            const mat = r.material as THREE.MeshBasicMaterial;
            mat.opacity = 0.38 + Math.sin(this.elapsedTime * 2.6 + i * 1.1) * 0.16;
            r.rotation.z = this.elapsedTime * 0.55;
          }
        }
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
          false
        );
      } else {
        const isMeleeActive = this.playerChar.weaponId === 'fists';
        this.combatCamera.updateOnFoot(
          this.camera,
          isSimRunning ? dt : dt * 0.2,
          this.playerChar.pos,
          this.playerChar.isAiming,
          this.playerChar.isSprinting,
          isMeleeActive,
          this.world.colliders
        );
      }

      this.renderWorldFrame(dt);
      const renderMs = performance.now() - rStart;
      this.needsFullRender = false;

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

      const tel = this.sampleSceneTelemetry(this.elapsedTime);
      const activeEnemies = this.enemyAI ? this.enemyAI.enemies.filter((e) => e.hp > 0).length : 0;
      const activeParticles =
        ((this.vfx as unknown as { getActiveCount?: () => number })?.getActiveCount?.() ?? 0) +
        (this.animeVfx?.getActiveParticleCount?.() ?? 0);

      this.lastPerfSnap = this.perfMonitor.recordFrame(rawDtMs, physMs, renderMs, {
        drawCalls: this.renderer.info.render.calls,
        triangles: this.renderer.info.render.triangles,
        loadedChunks: this.world.getLoadedChunkCount(),
        totalChunks: this.world.getTotalChunkCount(),
        activeVehicles: this.ai.getActiveVehicleCount() + (this.inCar ? 1 : 0) + this.missions.getActiveRivalCount(),
        activeNpcs: this.ai.getActiveNPCCount(),
        activeMonsters: activeEnemies,
        activeParticles,
        physicsMs: physMs,
        aiMs,
        renderMs,
        gpuMs: this.pollGpuTimerQuery(),
        preset: this.activeGraphicsConfig.preset,
        resolutionScale: this.lastAppliedScale,
        adaptiveActive: this.adaptiveActive,
        ...tel,
        autoProtectionLabel: this.autoProtector.getModifiers().statusLabel,
      });

      this.updateBenchmarkDuringFrame(dt, rawDtMs);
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
    this.world.setWetness(this.weather.wetness);
    if (this.activeGraphicsConfig.preset !== 'minimum') {
      this.ai.update(dt, this.elapsedTime, this.menuShowcaseVehicle.pos, 0, false, this.weather.nightFactor);
    }
    this.cameraRig.updateMenuCinematic(this.camera, this.elapsedTime);

    const r0 = performance.now();
    this.vfx?.update(dt, this.elapsedTime, this.shared.uSunDir.value, this.shared.uSunColor.value, this.weather.windDir);
    if (this.rippleSim && this.activeGraphicsConfig.rippleSimulationEnabled && this.autoProtector.getTier() <= 1) {
      this.rippleSim.update(dt, this.menuShowcaseVehicle.pos.x, this.menuShowcaseVehicle.pos.z, 420);
    }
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

    const tel = this.sampleSceneTelemetry(this.elapsedTime);
    this.lastPerfSnap = this.perfMonitor.recordFrame(rawDtMs, 0, renderMs, {
      drawCalls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
      loadedChunks: this.world.getLoadedChunkCount(),
      totalChunks: this.world.getTotalChunkCount(),
      activeVehicles: this.ai.getActiveVehicleCount(),
      activeNpcs: this.ai.getActiveNPCCount(),
      activeMonsters: 0,
      activeParticles: (this.vfx as unknown as { getActiveCount?: () => number })?.getActiveCount?.() ?? 0,
      physicsMs: 0,
      aiMs: 0,
      renderMs,
      gpuMs: this.pollGpuTimerQuery(),
      preset: this.activeGraphicsConfig.preset,
      resolutionScale: this.lastAppliedScale,
      adaptiveActive: this.adaptiveActive,
      ...tel,
      autoProtectionLabel: this.autoProtector.getModifiers().statusLabel,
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
      if (this.exhaustSmokeTimer >= (tel.isBoosting ? 0.035 : 0.085) && this.activeGraphicsConfig.volumetricSmoke) {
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
      // === FULL ANIME ACTION RPG + HAND-TO-HAND MELEE + CRISP 7-WEAPON COMBAT ===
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
      if (frameIn.togglePointerLock) {
        const locked = this.input.togglePointerLock();
        this.callbacks.onToast?.(
          locked
            ? 'Pointer Lock ON — Move mouse to aim smoothly, click to attack! [V to release]'
            : 'Pointer Lock OFF — Drag mouse or hold RMB to aim camera',
          'info'
        );
      }
      if (frameIn.toggleLockOn) {
        this.toggleCombatLockOn();
      }

      const isMeleeMode = this.playerChar.weaponId === 'fists';
      this.input.setMeleeMode(isMeleeMode);

      // Resolve live Lock-On target for CombatCameraDirector & Melee orientation
      let lockedEnemy: { pos: THREE.Vector3; heading: number; height: number; name: string } | null = null;
      if (this.lockOnTargetId && this.enemyAI) {
        const found = this.enemyAI.enemies.find((e) => e.id === this.lockOnTargetId && e.hp > 0);
        if (found && found.pos.distanceTo(this.playerChar.pos) < 28) {
          lockedEnemy = {
            pos: found.pos,
            heading: found.facingYaw,
            height: found.family.height,
            name: found.family.name,
          };
          this.combatCamera.setLockedTarget({
            pos: found.pos,
            heading: found.facingYaw,
            height: found.family.height,
          });
        } else {
          this.lockOnTargetId = null;
          this.combatCamera.setLockedTarget(null);
        }
      } else {
        this.combatCamera.setLockedTarget(null);
      }

      let facingOverrideYaw: number | null = null;
      if (lockedEnemy) {
        facingOverrideYaw = Math.atan2(lockedEnemy.pos.x - this.playerChar.pos.x, lockedEnemy.pos.z - this.playerChar.pos.z);
      }

      // Dodge direction relative to camera (or away if stationary)
      const dodgeDir = new THREE.Vector3();
      if (Math.hypot(frameIn.moveX, frameIn.moveZ) > 0.15) {
        const cy = this.combatCamera.camYaw;
        const sinY = Math.sin(cy);
        const cosY = Math.cos(cy);
        dodgeDir.set(-frameIn.moveX * cosY + frameIn.moveZ * sinY, 0, frameIn.moveX * sinY + frameIn.moveZ * cosY).normalize();
      } else {
        dodgeDir.set(Math.sin(this.playerChar.heading), 0, Math.cos(this.playerChar.heading));
      }

      const equippedWeaponDef = MELEE_WEAPONS[this.saveSystem.state.rpg.equippedMeleeWeapon] ?? MELEE_WEAPONS.bare_fists;
      const auraSkin = CHARACTER_AURA_SKINS.find((sk) => sk.id === this.saveSystem.state.rpg.equippedSkinId);
      const weaponWithSkin: MeleeWeaponDef = auraSkin?.trailOverrideHex
        ? { ...equippedWeaponDef, trailColorHex: auraSkin.trailOverrideHex }
        : equippedWeaponDef;

      if (isMeleeMode && this.meleeCombat) {
        this.meleeCombat.update(
          dt,
          {
            moveX: frameIn.moveX,
            moveZ: frameIn.moveZ,
            sprint: frameIn.sprint,
            jump: frameIn.jump,
            lightPressed: frameIn.meleeLightPressed || this.pendingProgrammaticFire,
            lightHeld: frameIn.meleeLightHeld,
            heavyPressed: frameIn.meleeHeavyPressed,
            specialPressed: frameIn.meleeSpecialPressed,
            blockHeld: frameIn.blockHeld,
            dodgePressed: frameIn.dodgePressed,
            cameraYaw: this.combatCamera.camYaw,
          },
          this.derivedStats,
          weaponWithSkin,
          !this.playerChar.onGround && !this.playerChar.isSwimming
        );
        this.pendingProgrammaticFire = false;
        if (this.meleeCombat.isAttacking() || this.meleeCombat.isDodgeActive) {
          facingOverrideYaw = this.meleeCombat.attackFacingYaw;
        }
      } else {
        // Quick dodge or quick melee in ranged weapon slots
        if (frameIn.dodgePressed && this.meleeCombat) {
          this.meleeCombat.queueAction('dodge');
          this.meleeCombat.update(
            dt,
            {
              moveX: frameIn.moveX,
              moveZ: frameIn.moveZ,
              sprint: frameIn.sprint,
              jump: frameIn.jump,
              lightPressed: false,
              lightHeld: false,
              heavyPressed: false,
              specialPressed: false,
              blockHeld: false,
              dodgePressed: true,
              cameraYaw: this.combatCamera.camYaw,
            },
            this.derivedStats,
            weaponWithSkin,
            !this.playerChar.onGround && !this.playerChar.isSwimming
          );
        } else if (this.meleeCombat) {
          this.meleeCombat.impulseVel.multiplyScalar(Math.max(0, 1 - dt * 8));
          this.meleeCombat.isDodgeActive = false;
          if (this.meleeCombat.state !== 'idle') this.meleeCombat.state = 'idle';
        }
        if (frameIn.meleeSpecialPressed || frameIn.meleeHeavyPressed) {
          this.triggerQuickMeleeBash();
        }
      }

      const wantFire = !isMeleeMode && (frameIn.fireWeapon || frameIn.fireWeaponJustPressed || this.pendingProgrammaticFire);
      if (wantFire) this.pendingProgrammaticFire = false;
      const aimLocked = !isMeleeMode && (frameIn.aimWeapon || wantFire || Boolean(lockedEnemy));
      this.playerChar.setAiming(aimLocked);

      const activeCamYaw = lockedEnemy ? this.combatCamera.camYaw : this.combatCamera.camYaw;
      stepPlayerOnFoot(
        this.playerChar,
        frameIn.moveX,
        frameIn.moveZ,
        activeCamYaw,
        frameIn.sprint,
        frameIn.jump,
        dt,
        this.world.colliders,
        aimLocked,
        this.elapsedTime,
        this.meleeCombat?.impulseVel,
        facingOverrideYaw
      );

      // Advance animated GLB skeletal mixer + melee animation state clip
      if (this.playerChar.usingAnimatedGLB) {
        this.playerChar.stepAnimation(
          dt,
          !this.playerChar.onGround && !this.playerChar.isSwimming,
          isMeleeMode ? this.meleeCombat.animClipName : undefined,
          isMeleeMode ? this.meleeCombat.animSpeedScale : 1.0
        );
      }

      if (wantFire && this.weaponFireCooldown <= 0 && this.reloadTimer <= 0) {
        this.fireCurrentWeapon();
      }

      // Update Enemy AI, World Invasions, Bosses, Shrines & Training Arena
      if (this.shrineCooldown > 0) this.shrineCooldown = Math.max(0, this.shrineCooldown - dt);
      if (this.enemyAI) {
        this.enemyAI.update(
          dt,
          this.elapsedTime,
          this.playerChar.pos,
          this.playerChar.heading,
          this.trainingArena.isNearArena(this.playerChar.pos, 22) || this.enemyAI.training.active
        );
      }
      if (this.trainingArena.stats.active) {
        this.trainingArena.update(dt);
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

    // Keep world enemy AI ambient visuals gently animating even while driving
    if (this.inCar && this.enemyAI && dt > 0) {
      this.enemyAI.update(dt * 0.65, this.elapsedTime, this.playerVehicle.pos, this.playerVehicle.heading, false);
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
      const nearShrine = this.getNearestShrine(this.playerChar.pos, 6.5);
      if (nearShrine && this.shrineCooldown <= 0) {
        this.nearbyPrompt = useTouchText
          ? `Tap REST · ${nearShrine.name} (Restore HP/Stamina/Spirit/Ammo)`
          : `[E] Rest at ${nearShrine.name} · Restore HP, Stamina, Spirit & Ammo`;
        this.nearbyPromptIsAction = true;
        this.nearbyInteractShortLabel = 'REST';
      } else if (this.trainingArena.isNearArena(this.playerChar.pos, 14) && !this.enemyAI?.training.active) {
        this.nearbyPrompt = useTouchText
          ? 'Tap ARENA · Solara Combat Training Arena'
          : '[E] / [U] Open Solara Combat Training Arena';
        this.nearbyPromptIsAction = true;
        this.nearbyInteractShortLabel = 'ARENA';
      } else {
        const dOwn = Math.hypot(this.playerVehicle.pos.x - this.playerChar.pos.x, this.playerVehicle.pos.z - this.playerChar.pos.z);
        if (dOwn < 6.5) {
          this.nearbyPrompt = useTouchText
            ? `Tap ENTER · Drive ${this.playerVehicle.spec.name}`
            : `[E] Enter ${this.playerVehicle.spec.name} · [1-7] Weapons · [U] RPG Menu`;
          this.nearbyPromptIsAction = true;
          this.nearbyInteractShortLabel = 'ENTER';
        } else {
          const parked = this.ai.findNearestEnterableCar(this.playerChar.pos, 7.5);
          if (parked) {
            this.nearbyPrompt = useTouchText
              ? `Tap ENTER · Drive ${parked.vehicle.spec.name}`
              : `[E] Drive ${parked.vehicle.spec.name} · [1-7] Weapons · [U] RPG Menu`;
            this.nearbyPromptIsAction = true;
            this.nearbyInteractShortLabel = 'DRIVE';
          } else {
            this.nearbyPrompt = useTouchText
              ? 'On Foot · Tap ENTER / WEAPON / FIRE · Tap RPG Menu'
              : 'On Foot · [1] Melee · [2-7] Ranged · [LMB/F] Attack · [RMB] Aim/Parry · [T] Lock-On · [U] RPG';
          }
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
    // Throttle HUD DOM updates to ~12 Hz (zero DOM churn on heavy overlays)
    const hudInterval = this.screen === 'playing' ? 1 / 12 : 1 / 4;
    this.hudTimer += dt;
    if (this.hudTimer >= hudInterval) {
      this.hudTimer = 0;
      this.emitHudSnapshot();
    }

    // Throttle Minimap canvas to ~12 Hz ONLY while actively playing
    if (this.screen === 'playing') {
      this.minimapTimer += dt;
      if (this.minimapTimer >= 1 / 12) {
        this.minimapTimer = 0;
        const miniCanvas = document.getElementById('minimap-canvas') as HTMLCanvasElement | null;
        if (miniCanvas) {
          this.renderMinimap(miniCanvas);
        }
      }
      this.autosaveTimer += dt;
      if (this.autosaveTimer >= 6.0) {
        this.autosaveTimer = 0;
        this.persistSafePosition();
      }
    } else {
      this.minimapTimer = 0;
    }

    // Throttle F3 Developer Performance Dashboard to ~6 Hz when visible
    if (this.debugVisible) {
      this.debugTimer += dt;
      if (this.debugTimer >= 0.16) {
        this.debugTimer = 0;
        this.updateDebugPanelDom();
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
      if (this.screen === 'garage' || this.screen === 'worldmap' || this.screen === 'career' || this.screen === 'progression' || this.screen === 'settings') {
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
    if (action === 'progression') {
      if (this.screen === 'playing') this.openProgressionMenu();
      else if (this.screen === 'progression') this.closeOverlayScreen();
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
      if (this.meleeCombat) {
        this.meleeCombat.queueAction('light');
      }
      return;
    }

    if (!ammo || ammo.mag <= 0) {
      this.audio.playUiClick();
      if (ammo && ammo.reserve > 0) {
        this.reloadCurrentWeapon();
      } else {
        this.callbacks.onToast?.('Restocking ammo...', 'info');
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
    if (spec.soundKind === 'pistol' || spec.soundKind === 'smg') {
      this.audio.playCombatCue('energy_shot');
    }
    this.triggerHaptic(spec.isExplosive ? [28, 35, 28] : 12);
    this.combatCamera.addShake(spec.recoil * 0.85);
    this.cameraRig.addShake(spec.recoil * 0.9);

    // World-space muzzle position
    this.playerChar.group.updateMatrixWorld(true);
    const muzzlePos = new THREE.Vector3();
    this.playerChar.muzzlePoint.getWorldPosition(muzzlePos);

    // FIXED SHOOTING ALIGNMENT: True crosshair ray from CombatCameraDirector + gentle Aim-Assist Magnetism!
    const aimOrigin = new THREE.Vector3().copy(muzzlePos);
    const camDir = new THREE.Vector3();
    this.camera.getWorldDirection(camDir);
    if (camDir.lengthSq() < 0.01) camDir.copy(this.combatCamera.aimDir);
    camDir.normalize();

    let targetPoint = new THREE.Vector3().copy(this.camera.position).addScaledVector(camDir, Math.min(spec.range, 95));

    // Gentle Aim-Assist Magnetism when combatAimAssist is enabled (makes shooting effortless & fun!)
    if (this.saveSystem.state.settings.combatAimAssist) {
      const assisted = this.findAimAssistTarget(muzzlePos, camDir, Math.min(spec.range, 85), Boolean(this.lockOnTargetId));
      if (assisted) {
        targetPoint = assisted;
      }
    }
    const baseDir = targetPoint.clone().sub(aimOrigin).normalize();
    const spreadScale = this.derivedStats ? this.derivedStats.spreadMult : 1.0;

    if (spec.isExplosive) {
      const impactDist = 34;
      const impactPos = new THREE.Vector3().copy(aimOrigin).addScaledVector(baseDir, impactDist);
      impactPos.y = Math.max(getDriveHeight(impactPos.x, impactPos.z) + 0.35, impactPos.y);
      this.vfx.emitMuzzleFlash(muzzlePos, baseDir);
      this.vfx.emitTracer(muzzlePos, impactPos, 0xff6b2b);
      this.vfx.emitExplosion(impactPos);
      this.audio.playExplosion();
      this.combatCamera.addShake(0.85);
      this.cameraRig.addShake(0.95);
      this.ai.panicPedestriansNear(impactPos, 42);
      // Area blast against monsters too
      if (this.enemyAI) {
        for (const en of [...this.enemyAI.enemies]) {
          if (en.hp <= 0) continue;
          if (en.pos.distanceTo(impactPos) < 9.5) {
            const blastDir = en.pos.clone().sub(impactPos).setY(0).normalize();
            const rHit = this.enemyAI.applyRangedShot(muzzlePos, en.pos.clone().add(new THREE.Vector3(0, 1.1, 0)).sub(muzzlePos).normalize(), 95, spec.damage * 1.9, true);
            if (rHit.outcome) {
              this.hitMarkerTimer = 0.28;
              this.animeVfx?.triggerImpact({ type: 'ranged_crit', worldPos: rHit.outcome.hitPos, dir: blastDir, colorHex: 0xf97316 });
            }
          }
        }
      }
      this.wantedHeat = Math.min(5, this.wantedHeat + 1.5);
      this.callbacks.onToast?.('RPG-7 Detonation!', 'warn');
      return;
    }

    this.vfx.emitMuzzleFlash(muzzlePos, baseDir, 0.85);
    this.ai.panicPedestriansNear(muzzlePos, 30);

    let anyHit = false;
    const rangedDmg = Math.round(spec.damage * (this.derivedStats ? this.derivedStats.rangedPower / 20 : 1.0));

    for (let p = 0; p < spec.pellets; p++) {
      const spreadX = (Math.random() - 0.5) * spec.spread * 1.6 * spreadScale;
      const spreadY = (Math.random() - 0.5) * spec.spread * 1.6 * spreadScale;
      const shotDir = baseDir.clone();
      shotDir.x += spreadX;
      shotDir.y += spreadY;
      shotDir.normalize();

      // 1. Check Monster / Training Arena enemies first!
      let hitMonster = false;
      if (this.enemyAI) {
        const isCrit = Math.random() < (this.derivedStats?.critChance ?? 0.12);
        const mRes = this.enemyAI.applyRangedShot(aimOrigin, shotDir, spec.range, rangedDmg, isCrit);
        if (mRes.outcome) {
          hitMonster = true;
          anyHit = true;
          this.hitMarkerTimer = 0.26;
          // Cinematic non-graphic ranged shooting visual!
          this.animeVfx?.triggerImpact({
            type: isCrit ? 'ranged_crit' : 'ranged_shot',
            worldPos: mRes.outcome.hitPos,
            dir: shotDir.clone().negate(),
            colorHex: isCrit ? 0xfbbf24 : 0x38bdf8,
            label: isCrit ? 'CRITICAL!' : undefined,
          });
          this.vfx.emitTracer(muzzlePos, mRes.endPos, spec.tracerColor);
        }
      }

      if (!hitMonster) {
        const endPos = new THREE.Vector3().copy(aimOrigin).addScaledVector(shotDir, Math.min(spec.range, 85));
        endPos.y = Math.max(getDriveHeight(endPos.x, endPos.z) + 0.05, endPos.y);
        this.vfx.emitTracer(muzzlePos, endPos, spec.tracerColor);

        const hit = this.ai.applyWeaponHitToNPC(aimOrigin, shotDir, spec.range, rangedDmg, false);
        if (hit) {
          anyHit = true;
          this.animeVfx?.triggerImpact({
            type: 'ranged_shot',
            worldPos: hit.hitPos,
            dir: shotDir.clone().negate(),
            colorHex: 0x38bdf8,
          });
          this.wantedHeat = Math.min(5, this.wantedHeat + (hit.isPolice ? 1.6 : 0.35));
          if (hit.downed) {
            this.callbacks.onToast?.(hit.isPolice ? 'Solara PD alerted — Police heat raised!' : 'Target neutralized', 'warn');
          }
        }
      }
    }

    if (anyHit) {
      this.hitMarkerTimer = 0.25;
    }
  }

  public handleEnterExitOrDealershipPublic(): void {
    if (this.screen === 'playing') this.handleEnterExitOrDealership();
  }

  private handleEnterExitOrDealership(): void {
    if (this.inCar) {
      // Exiting car ALWAYS works cleanly and snaps combat camera smoothly behind player!
      this.inCar = false;
      this.playerVehicle.occupiedByPlayer = false;
      this.playerVehicle.speed = 0;
      this.playerVehicle.vel.set(0, 0, 0);
      this.physics.unmountPlayerVehicle();

      const hdg = this.playerVehicle.heading;
      const side1X = this.playerVehicle.pos.x + Math.cos(hdg) * 2.35;
      const side1Z = this.playerVehicle.pos.z - Math.sin(hdg) * 2.35;
      const side2X = this.playerVehicle.pos.x - Math.cos(hdg) * 2.35;
      const side2Z = this.playerVehicle.pos.z + Math.sin(hdg) * 2.35;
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
      if (this.playerChar.weaponId !== 'fists') this.playerChar.setWeapon(this.playerChar.weaponId);
      this.playerVehicle.group.visible = true;
      setVehicleViewModeVisuals(this.playerVehicle, 'chase');
      this.syncPlayerRPGVisuals();
      this.input.setMeleeMode(this.playerChar.weaponId === 'fists');
      this.combatCamera.snapBehind(this.playerChar.pos, this.playerChar.heading);
      this.cameraRig.snapBehind(this.playerChar.pos, this.playerChar.heading, 1.72);
      this.syncMobileState();
      this.triggerHaptic([14, 18, 14]);
      this.audio.playUiClick();
      this.callbacks.onToast?.(
        this.touchEnabled
          ? `Exited ${this.playerVehicle.spec.name} — Walk, fight, or tap ENTER any car`
          : `Exited ${this.playerVehicle.spec.name} — On Foot! [1] Melee · [2-7] Ranged · [T] Lock-On · [V] Pointer Lock · [U] RPG`,
        'success'
      );
      this.emitHudSnapshot();
    } else {
      const nearShrine = this.getNearestShrine(this.playerChar.pos, 6.5);
      if (nearShrine && this.shrineCooldown <= 0) {
        this.restAtShrine(nearShrine);
        return;
      }
      if (this.trainingArena.isNearArena(this.playerChar.pos, 14) && !this.enemyAI?.training.active) {
        this.openProgressionMenu('arena');
        return;
      }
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
    if (next !== 'playing' && this.input.isPointerLocked()) {
      this.input.togglePointerLock();
    }
    this.syncMobileState();
    if (this.menuShowcaseVehicle) {
      this.menuShowcaseVehicle.group.visible = next === 'menu';
    }
    if (this.playerVehicle) {
      this.playerVehicle.group.visible = next !== 'menu';
    }
    this.needsFullRender = true;
    this.callbacks.onScreenChanged?.(next);
    this.emitHudSnapshot();
    if (this.ready && !this.isHidden && !this.contextLost && !this.isHeavyOverlayScreen(next)) {
      this.startLoop();
    }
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

  public openProgressionMenu(_initialTab: 'stats' | 'skills' | 'equipment' | 'journal' | 'arena' = 'stats'): void {
    void _initialTab;
    this.audio.unlock();
    this.audio.playUiClick();
    this.pausedFromScreen = this.screen === 'menu' ? 'menu' : 'playing';
    this.setScreen('progression');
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

  public getHardwareProfile(): HardwareProfile {
    return this.hardwareProfile;
  }

  public applySettings(next: GameSettings): void {
    const prev = this.saveSystem.state.settings;
    const clean = sanitizeSettings(next);
    const presetChanged =
      prev.graphicsPreset !== clean.graphicsPreset ||
      prev.resolutionScaleOption !== clean.resolutionScaleOption ||
      prev.resolutionScale !== clean.resolutionScale;

    this.saveSystem.updateSettings(clean);
    this.cameraRig.sensitivity = clean.cameraSensitivity;
    this.cameraRig.shakeScale = clean.cameraShakeScale;
    this.cameraRig.invertY = clean.invertY;
    this.combatCamera.applySettings(clean);
    this.animeVfx?.applySettings(clean);
    this.audio.applyVolumes({
      master: clean.masterVolume,
      music: clean.musicVolume,
      sfx: clean.effectsVolume,
      ambience: clean.ambienceVolume,
      muted: clean.muted,
    });

    this.autoProtector.configure({ enabled: clean.autoPerformanceProtection });
    if (presetChanged) {
      this.autoProtector.reset?.();
    }

    this.adaptiveScaleFactor = 1.0;
    this.adaptiveActive = clean.adaptiveQuality;
    this.activeGraphicsConfig = resolveGraphicsConfig(clean, 1.0, this.autoProtector.getModifiers());
    this.lastAppliedScale = this.activeGraphicsConfig.effectiveResolutionScale;

    this.dynamicRes.configure(
      {
        option: clean.resolutionScaleOption,
        minScale: Math.max(0.45, this.activeGraphicsConfig.minResolutionScale),
        maxScale: this.activeGraphicsConfig.effectiveResolutionScale,
        targetFrameMs: this.activeGraphicsConfig.targetFrameMs,
        dprCap: this.activeGraphicsConfig.maxDpr,
      },
      presetChanged
    );

    setShaderQualityTier(toShaderTier(this.activeGraphicsConfig.preset));
    const texBudget =
      this.activeGraphicsConfig.textureQuality === 'low'
        ? { maxDim: 256, aniso: 1 }
        : this.activeGraphicsConfig.textureQuality === 'medium'
          ? { maxDim: 512, aniso: 2 }
          : { maxDim: 1024, aniso: 4 };
    setAssetTextureBudget(texBudget.maxDim, texBudget.aniso);

    this.renderer.shadowMap.enabled = this.activeGraphicsConfig.shadowsEnabled;
    const sRes = Math.max(512, this.activeGraphicsConfig.shadowMapSize || 512);
    // NOTE: the boot-only fallback sunLight stays fully disabled — WeatherClimateSystem owns
    // the real sun light & shadow configuration (re-enabling this one caused a wasted second
    // shadow pass and washed-out double lighting).
    this.sunLight.castShadow = false;
    this.sunLight.intensity = 0;
    this.physics.transmission = clean.transmission;
    if (this.debugVisible !== clean.showDebugOverlay) {
      this.toggleDebugPanel();
    }
    if (this.weather) this.applyTimeAndWeatherFromSettings();

    this.syncMobileState();
    this.applyResolutionAndSystems();
    this.needsFullRender = true;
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
    const protMult = this.autoProtector.getModifiers().extraResolutionMultiplier;
    const pixelRatio = Math.max(0.45, Math.min(baseDpr, this.activeGraphicsConfig.maxDpr) * this.lastAppliedScale * protMult);
    this.renderer.setPixelRatio(Number(pixelRatio.toFixed(2)));
    const w = this.renderer.domElement.clientWidth || window.innerWidth;
    const h = this.renderer.domElement.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    if (this.postPipeline) this.postPipeline.setSize(w, h);

    if (this.vfx) this.vfx.setQualityScale(this.activeGraphicsConfig.particleScale);
    if (this.weather) {
      this.applyTimeAndWeatherFromSettings();
    }
    this.applyPostPipelineConfig();
    this.needsFullRender = true;
  }

  private stepAutoQuality(dt: number, rawDtMs: number): void {
    const s = this.saveSystem.state.settings;
    const isPlaying = this.screen === 'playing' && !this.benchmarkRunner.isRunning();

    // 1. Dynamic Resolution Scaling (DRS) — smooth rolling resolution adjustment with hysteresis
    let resChanged = false;
    if (s.adaptiveQuality && s.resolutionScaleOption === 'auto') {
      resChanged = this.dynamicRes.update(this.elapsedTime, rawDtMs, isPlaying);
      this.adaptiveActive = this.dynamicRes.getState().lastDirection !== 'hold' || Math.abs(this.dynamicRes.getScale() - this.activeGraphicsConfig.effectiveResolutionScale) > 0.03;
    } else {
      this.adaptiveActive = false;
    }

    // 2. Silent Automatic Performance Protection (no annoying popups, hysteresis + automatic recovery!)
    const prevTier = this.autoProtector.getTier();
    const p95Ms = this.lastPerfSnap?.p95FrameTimeMs ?? rawDtMs;
    const protChanged = this.autoProtector.update(this.elapsedTime, rawDtMs, p95Ms, isPlaying || this.screen === 'menu');
    if (protChanged || prevTier !== this.autoProtector.getTier()) {
      this.activeGraphicsConfig = resolveGraphicsConfig(s, this.dynamicRes.getScale(), this.autoProtector.getModifiers());
      this.lastAppliedScale = this.activeGraphicsConfig.effectiveResolutionScale;
      this.applyResolutionAndSystems();
      return;
    }

    if (resChanged) {
      this.adaptiveScaleFactor = this.dynamicRes.getScale();
      this.activeGraphicsConfig = resolveGraphicsConfig(s, this.adaptiveScaleFactor, this.autoProtector.getModifiers());
      this.lastAppliedScale = this.activeGraphicsConfig.effectiveResolutionScale;
      this.applyResolutionAndSystems();
    }
  }

  // =========================================================================
  // BUILT-IN CANCELLABLE PERFORMANCE BENCHMARK API
  // =========================================================================
  public startPerformanceBenchmark(): boolean {
    if (!this.ready || this.benchmarkRunner.isRunning()) return false;
    this.benchmarkPreviousPreset = this.saveSystem.state.settings.graphicsPreset;
    this.benchmarkPreviousAutoProtect = this.saveSystem.state.settings.autoPerformanceProtection;
    this.benchmarkRunner.start();
    this.callbacks.onBenchmarkUpdate?.({
      running: true,
      stageTitle: BENCHMARK_STAGES[0].label,
      stageIndex: 0,
      totalStages: BENCHMARK_STAGES.length,
      progress01: 0,
      lastReport: this.lastBenchmarkReport,
    });
    this.callbacks.onToast?.('Running local 4-scenario performance benchmark (cancellable)', 'info');
    return true;
  }

  public cancelPerformanceBenchmark(): void {
    if (!this.benchmarkRunner.isRunning()) return;
    this.benchmarkRunner.cancel();
    if (this.benchmarkPreviousPreset) {
      this.selectGraphicsPreset(this.benchmarkPreviousPreset);
      this.benchmarkPreviousPreset = null;
    }
    this.callbacks.onBenchmarkUpdate?.({
      running: false,
      stageTitle: 'Cancelled',
      stageIndex: 0,
      totalStages: BENCHMARK_STAGES.length,
      progress01: 0,
      lastReport: this.lastBenchmarkReport,
    });
    this.callbacks.onToast?.('Performance benchmark cancelled', 'info');
  }

  private finishBenchmark(report: BenchmarkReport): void {
    this.lastBenchmarkReport = report;
    this.callbacks.onBenchmarkUpdate?.({
      running: false,
      stageTitle: 'Complete',
      stageIndex: BENCHMARK_STAGES.length,
      totalStages: BENCHMARK_STAGES.length,
      progress01: 1,
      lastReport: report,
    });
    this.callbacks.onToast?.(
      `Benchmark complete: ${report.overallAvgFps} FPS avg · Recommended: ${report.recommendedPresetLabel}`,
      'success'
    );
  }

  public applyBenchmarkRecommendation(): void {
    if (!this.lastBenchmarkReport) return;
    this.selectGraphicsPreset(this.lastBenchmarkReport.recommendedPreset);
  }

  public getBenchmarkSummary(): {
    running: boolean;
    stageTitle: string;
    stageIndex: number;
    totalStages: number;
    progress01: number;
    lastReport: BenchmarkReport | null;
  } {
    if (this.benchmarkRunner.isRunning()) {
      const p = this.benchmarkRunner.getProgress();
      return {
        running: true,
        stageTitle: p.stage.title,
        stageIndex: p.stageIndex,
        totalStages: p.totalStages,
        progress01: p.progress01,
        lastReport: this.lastBenchmarkReport,
      };
    }
    return {
      running: false,
      stageTitle: this.lastBenchmarkReport ? 'Complete' : 'Idle',
      stageIndex: 0,
      totalStages: BENCHMARK_STAGES.length,
      progress01: this.lastBenchmarkReport ? 1 : 0,
      lastReport: this.lastBenchmarkReport,
    };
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
      enemyBlips: this.enemyAI
        ? this.enemyAI.enemies
            .filter((e) => e.hp > 0 && e.pos.distanceTo(focus) < 180)
            .map((e) => ({ x: e.pos.x, z: e.pos.z, isBoss: e.isBoss }))
        : undefined,
      activeInvasionZoneIds: this.enemyAI?.activeInvasion ? [this.enemyAI.activeInvasion.zone.id] : [],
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
      activeInvasionZoneIds: this.enemyAI?.activeInvasion ? [this.enemyAI.activeInvasion.zone.id] : [],
      activeBossMarkers: this.enemyAI
        ? this.enemyAI.enemies
            .filter((e) => e.hp > 0 && e.isBoss)
            .map((e) => ({ x: e.pos.x, z: e.pos.z, name: e.family.name }))
        : [],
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
        <span>BATTLEWORLD PERF TELEMETRY [F3]</span>
        <span id="dbg-adaptive" class="dbg-badge">NOMINAL</span>
      </div>
      <div class="dbg-section-label">REAL MEASURED BROWSER METRICS</div>
      <div class="dbg-grid" id="dbg-stats"></div>
      <div class="dbg-section-label">HARDWARE &amp; ESTIMATES (EST.)</div>
      <div class="dbg-grid" id="dbg-est"></div>
      <canvas id="dbg-graph" width="240" height="46"></canvas>
    `;
    document.body.appendChild(el);
    this.debugPanelEl = el;
    this.debugGraphCanvas = el.querySelector('#dbg-graph');
  }

  private updateDebugPanelDom(): void {
    if (!this.debugPanelEl || !this.lastPerfSnap) return;
    const snap: PerfSnapshot = this.lastPerfSnap;
    const statsEl = this.debugPanelEl.querySelector('#dbg-stats');
    const estEl = this.debugPanelEl.querySelector('#dbg-est');
    const badgeEl = this.debugPanelEl.querySelector('#dbg-adaptive');
    const protTier = this.autoProtector.getTier();
    if (badgeEl) {
      badgeEl.textContent = protTier > 0 ? `GUARD L${protTier}` : snap.adaptiveActive ? 'DRS ACTIVE' : 'NOMINAL';
      badgeEl.classList.toggle('adaptive-on', snap.adaptiveActive || protTier > 0);
    }
    if (statsEl) {
      const gpuTimeText =
        snap.gpuTimingAvailable && snap.gpuMs !== null ? `${snap.gpuMs.toFixed(2)} ms (real)` : 'N/A (no ext)';
      const simCpuTotal = (snap.physicsMs + snap.aiMs).toFixed(2);
      statsEl.innerHTML = `
        <div><span>FPS / AVG / MIN</span><b>${snap.fps} / ${snap.avgFps} / ${snap.minFps}</b></div>
        <div><span>FRAME / P95</span><b>${snap.frameTimeMs.toFixed(1)} / ${snap.p95FrameTimeMs.toFixed(1)} ms</b></div>
        <div><span>DRAW CALLS</span><b>${snap.drawCalls}</b></div>
        <div><span>TRIANGLES</span><b>${snap.triangles.toLocaleString()}</b></div>
        <div><span>VEH / NPC / FOE</span><b>${snap.activeVehicles} / ${snap.activeNpcs} / ${snap.activeMonsters}</b></div>
        <div><span>PARTICLES</span><b>${snap.activeParticles}</b></div>
        <div><span>SIM(P+AI) / RND</span><b>${simCpuTotal} / ${snap.renderMs.toFixed(2)} ms</b></div>
        <div><span>GPU TIMER</span><b>${gpuTimeText}</b></div>
        <div><span>CHUNKS</span><b>${snap.loadedChunks} / ${snap.totalChunks}</b></div>
        <div><span>STARTUP</span><b>${this.startupLoadMs} ms (real)</b></div>
      `;
    }
    if (estEl) {
      const hw = this.hardwareProfile;
      const heapText = snap.jsHeapMB !== null ? `${snap.jsHeapMB.toFixed(1)} MB (real)` : 'N/A (browser)';
      const vramText = `${snap.estimatedGpuMB.toFixed(1)} MB (est.)`;
      const texText = `${snap.estimatedTextureMB.toFixed(1)} MB · ${snap.textureCount} tex (est.)`;
      estEl.innerHTML = `
        <div><span>HW PROFILE</span><b>${hw.tier.toUpperCase()} (${hw.cores}c)</b></div>
        <div><span>PRESET (SEL→ACT)</span><b>${this.saveSystem.state.settings.graphicsPreset.toUpperCase()}→${snap.preset.toUpperCase()}</b></div>
        <div><span>RES SCALE</span><b>${Math.round(snap.resolutionScale * 100)}% (${this.dynamicRes.getState().lastDirection})</b></div>
        <div><span>AUTO GUARD</span><b>${snap.autoProtectionLabel}</b></div>
        <div><span>GPU VRAM (EST.)</span><b>${vramText}</b></div>
        <div><span>TEX / JS HEAP</span><b>${texText} · ${heapText}</b></div>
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
            const y = h - Math.min(h - 1, (hist[i].frameTimeMs / 50) * h);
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
    const rpg = this.saveSystem.state.rpg;
    const focus = this.inCar ? this.playerVehicle.pos : this.playerChar.pos;
    const unit = this.saveSystem.state.settings.speedUnit;
    const kmh = this.inCar ? Math.abs(tel.speedKmh) : 0;

    // Resolve locked target & closest active boss within 65m for Boss Health Bar!
    const lockedEnemy = this.lockOnTargetId && this.enemyAI
      ? this.enemyAI.enemies.find((e) => e.id === this.lockOnTargetId && e.hp > 0) ?? null
      : null;
    let nearestBoss = lockedEnemy && lockedEnemy.isBoss ? lockedEnemy : null;
    if (!nearestBoss && this.enemyAI) {
      let bestSq = 65 * 65;
      for (const en of this.enemyAI.enemies) {
        if (!en.isBoss || en.hp <= 0) continue;
        const dSq = en.pos.distanceToSquared(focus);
        if (dSq < bestSq) {
          bestSq = dSq;
          nearestBoss = en;
        }
      }
    }
    const nearShrine = !this.inCar ? this.getNearestShrine(this.playerChar.pos, 12) : null;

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
      // Anime Action RPG & Combat HUD fields
      rpgLevel: rpg.level,
      rpgXp: rpg.xp,
      rpgXpNeeded: xpRequiredForLevel(rpg.level),
      rpgUnspentAttrPoints: rpg.unspentAttributePoints,
      rpgUnspentSkillPoints: rpg.unspentSkillPoints,
      rpgMonsterCores: rpg.monsterCores,
      playerHp: Math.round(this.meleeCombat?.hp ?? this.derivedStats?.maxHp ?? 150),
      playerMaxHp: Math.round(this.meleeCombat?.maxHp ?? this.derivedStats?.maxHp ?? 150),
      playerStamina: Math.round(this.meleeCombat?.stamina ?? this.derivedStats?.maxStamina ?? 120),
      playerMaxStamina: Math.round(this.meleeCombat?.maxStamina ?? this.derivedStats?.maxStamina ?? 120),
      playerSpirit: Math.round(this.meleeCombat?.spirit ?? this.derivedStats?.maxSpirit ?? 100),
      playerMaxSpirit: Math.round(this.meleeCombat?.maxSpirit ?? this.derivedStats?.maxSpirit ?? 100),
      playerPoise: Math.round(this.meleeCombat?.poise ?? 40),
      playerMaxPoise: Math.round(this.meleeCombat?.maxPoise ?? 40),
      meleeWeaponName: (MELEE_WEAPONS[rpg.equippedMeleeWeapon] ?? MELEE_WEAPONS.bare_fists).name,
      meleeMode: !this.inCar && this.playerChar?.weaponId === 'fists',
      meleeState: this.meleeCombat?.state ?? 'idle',
      meleeLastMove: this.meleeCombat?.lastMoveLabel ?? 'READY',
      comboCount: this.meleeCombat?.comboCount ?? 0,
      comboRank: this.meleeCombat?.comboRank ?? 'D',
      comboDisplayTimer: this.meleeCombat?.comboDisplayTimer ?? 0,
      specialCooldown: this.meleeCombat ? Number(this.meleeCombat.specialCooldown.toFixed(1)) : 0,
      lockedTargetName: lockedEnemy?.family.name ?? null,
      lockedTargetHp: lockedEnemy ? Math.round(lockedEnemy.hp) : 0,
      lockedTargetMaxHp: lockedEnemy ? Math.round(lockedEnemy.maxHp) : 0,
      lockedTargetIsBoss: Boolean(lockedEnemy?.isBoss),
      lockedTargetBossPhase: lockedEnemy?.bossPhase ?? 1,
      lockedTargetMaxPhases: lockedEnemy?.family.bossPhases ?? 1,
      activeInvasionName: this.enemyAI?.activeInvasion?.zone.name ?? null,
      activeInvasionWave: this.enemyAI?.activeInvasion?.wave ?? 0,
      activeInvasionTotalWaves: this.enemyAI?.activeInvasion?.totalWaves ?? 0,
      activeInvasionKills: this.enemyAI?.activeInvasion?.totalKills ?? 0,
      activeBossName: nearestBoss?.family.name ?? null,
      activeBossHp: nearestBoss ? Math.round(nearestBoss.hp) : 0,
      activeBossMaxHp: nearestBoss ? Math.round(nearestBoss.maxHp) : 0,
      activeBossPhase: nearestBoss?.bossPhase ?? 1,
      activeBossMaxPhases: nearestBoss?.family.bossPhases ?? 1,
      trainingActive: Boolean(this.enemyAI?.training.active),
      trainingPresetName: this.enemyAI?.training.active ? this.enemyAI.training.presetName : null,
      trainingCombo: this.enemyAI?.training.combo ?? 0,
      trainingTotalDamage: this.enemyAI?.training.totalDamage ?? 0,
      pointerLocked: this.input.isPointerLocked(),
      nearbyShrineName: nearShrine?.name ?? null,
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
    if (this.disposed) return;
    const w = window.innerWidth;
    const h = Math.max(1, window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    this.syncMobileState();
    this.applyResolutionAndSystems();
    this.needsFullRender = true;
    this.emitHudSnapshot();
  };

  private handleVisibilityChange = (): void => {
    if (this.disposed) return;
    this.isHidden = document.hidden;
    if (this.isHidden) {
      // Zero-CPU / Zero-GPU hidden-tab sleep: cancel RAF completely & suspend WebAudio!
      if (this.rafId !== null) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
      this.audio.suspendForBackground?.();
      this.persistSafePosition();
      this.saveSystem.flushPendingSave();
      this.input.clearAll();
      if (this.benchmarkRunner.isRunning()) {
        this.cancelPerformanceBenchmark();
      }
      if (this.ready && this.screen === 'playing' && this.touchEnabled) {
        this.setScreen('paused');
      }
    } else {
      this.lastFrameMs = performance.now();
      this.lastRenderMs = this.lastFrameMs;
      this.needsFullRender = true;
      this.syncMobileState();
      if (!this.saveSystem.state.settings.muted) {
        this.audio.resumeFromBackground?.();
        this.audio.unlock();
      }
      if (this.ready && !this.contextLost) {
        this.startLoop();
      }
    }
  };

  private handleWebGLContextLost = (e: Event): void => {
    e.preventDefault();
    this.contextLost = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.audio.suspendForBackground?.();
    this.autoProtector.triggerEmergencyFallback(this.elapsedTime, 'WebGL context lost');
    this.persistSafePosition();
    this.saveSystem.flushPendingSave();
    this.callbacks.onToast?.('Graphics context paused by browser — switching to safe low memory mode...', 'warn');
  };

  private handleWebGLContextRestored = (): void => {
    if (this.disposed) return;
    this.contextLost = false;
    // Recover safely into conservative Minimum/Low mode so browser never crashes again!
    const safeSettings = applyPresetToSettings('low', this.saveSystem.state.settings);
    this.applySettings(safeSettings);
    this.renderer.shadowMap.enabled = false;
    this.needsFullRender = true;
    if (!this.isHidden) {
      this.startLoop();
    }
    this.callbacks.onToast?.('Graphics restored safely in Low Performance mode', 'info');
  };

  private handleBeforeUnload = (): void => {
    this.persistSafePosition();
    this.saveSystem.flushPendingSave();
  };

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.benchmarkRunner.cancel();
    window.removeEventListener('resize', this.handleResize);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    window.removeEventListener('beforeunload', this.handleBeforeUnload);
    this.renderer?.domElement?.removeEventListener('webglcontextlost', this.handleWebGLContextLost, false);
    this.renderer?.domElement?.removeEventListener('webglcontextrestored', this.handleWebGLContextRestored, false);

    this.input.detach();
    this.saveSystem.flushPendingSave();
    this.audio.dispose?.();
    this.world?.dispose();
    this.ai?.dispose();
    this.missions?.dispose();
    this.vfx?.dispose();
    this.showroom?.dispose();
    this.playerVehicle?.dispose();
    this.menuShowcaseVehicle?.dispose();
    this.playerChar?.dispose?.();
    this.csmShadows?.dispose();
    this.dynamicReflection?.dispose();
    this.rippleSim?.dispose();
    this.enemyAI?.dispose();
    this.animeVfx?.emitter.dispose();
    this.weather?.dispose();
    this.postPipeline?.dispose();
    if (this.shrineVisualsGroup) {
      this.shrineVisualsGroup.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) {
          m.geometry?.dispose();
          if (Array.isArray(m.material)) m.material.forEach((mt) => mt.dispose());
          else m.material?.dispose();
        }
      });
    }
    if (this.activeRouteWorldMarker) {
      this.activeRouteWorldMarker.geometry.dispose();
      (this.activeRouteWorldMarker.material as THREE.Material).dispose();
    }
    if (this.debugPanelEl && this.debugPanelEl.parentNode) {
      this.debugPanelEl.parentNode.removeChild(this.debugPanelEl);
      this.debugPanelEl = null;
      this.debugGraphCanvas = null;
    }
    this.renderer?.dispose();
  }

  // =========================================================================
  // ANIME ACTION RPG, HAND-TO-HAND COMBAT, SHRINES, INVASIONS & TRAINING API
  // =========================================================================

  private wireEnemyAICallbacks(): void {
    if (!this.enemyAI) return;
    this.enemyAI.onPlayerDamaged = (damage, attackerPos, dir, poiseDamage, attackerName) => {
      if (this.inCar || !this.meleeCombat) return;
      const res = this.meleeCombat.receiveIncomingDamage(
        damage,
        attackerPos,
        dir,
        poiseDamage,
        this.derivedStats
      );
      if (res.outcome === 'perfect_parry') {
        this.audio.playCombatCue('parry');
        this.animeVfx?.triggerImpact({
          type: 'perfect_parry',
          worldPos: this.playerChar.pos.clone().add(new THREE.Vector3(0, 1.2, 0)),
          dir: dir.clone().negate(),
          colorHex: 0x38bdf8,
          label: 'PERFECT PARRY!',
          intensity: 1.35,
        });
        this.trainingArena.recordCombatEvent('parry', 0);
        this.callbacks.onToast?.('PERFECT PARRY! Counter strike empowered!', 'success');
      } else if (res.outcome === 'dodged') {
        this.trainingArena.recordCombatEvent('dodge', 0);
        this.animeVfx?.triggerImpact({
          type: 'dodge_dash',
          worldPos: this.playerChar.pos.clone().add(new THREE.Vector3(0, 1.0, 0)),
          dir: dir.clone().negate(),
          colorHex: 0x00e5ff,
          intensity: 0.85,
        });
      } else if (res.outcome === 'blocked') {
        this.audio.playCombatCue('hit_light');
        this.animeVfx?.triggerImpact({
          type: 'light_hit',
          worldPos: this.playerChar.pos.clone().add(new THREE.Vector3(0, 1.15, 0)),
          dir: dir.clone().negate(),
          colorHex: 0xfbbf24,
          intensity: 0.9,
        });
      } else {
        this.audio.playCombatCue('hit_heavy');
        this.combatCamera.addShake(0.26);
        this.animeVfx?.triggerImpact({
          type: 'heavy_hit',
          worldPos: this.playerChar.pos.clone().add(new THREE.Vector3(0, 1.15, 0)),
          dir: dir.clone().negate(),
          colorHex: 0xf43f5e,
          label: res.outcome === 'ko' ? 'SPIRIT SHATTERED' : attackerName.toUpperCase(),
          intensity: 1.1,
        });
        if (res.outcome === 'ko') {
          this.handlePlayerSpiritRevive();
        }
      }
    };

    this.enemyAI.onEnemyDefeated = (enemy) => {
      const isBoss = enemy.isBoss;
      const xp = Math.round(enemy.family.xpReward * (isBoss ? 2.8 : 1.0));
      const credits = Math.round(enemy.family.creditReward * (isBoss ? 3.2 : 1.0));
      const cores = isBoss ? 4 + Math.floor(Math.random() * 3) : 1;
      this.saveSystem.addMonsterReward(enemy.family.id, isBoss, xp, credits, cores);
      this.trainingArena.recordOpponentDefeated();

      // Roll RPG Loot Drop!
      const drop = this.rollAndGrantLootDrop(enemy.family.id, isBoss);
      this.audio.playRewardChime();
      const rpg = this.saveSystem.state.rpg;
      const lootMsg = drop ? ` · Loot: ${drop.name}` : '';
      this.callbacks.onToast?.(
        `${isBoss ? 'BOSS DEFEATED: ' : ''}${enemy.family.name}! +${xp} XP · +₵${credits} · +${cores} Cores${lootMsg}`,
        'success'
      );
      void rpg;
      this.derivedStats = computeDerivedStats(this.saveSystem.state.rpg);
      this.meleeCombat?.applyStats(this.derivedStats, false);
      this.syncPlayerRPGVisuals();
      this.callbacks.onSaveChanged?.(this.saveSystem.state);
    };

    this.enemyAI.onBossPhaseShift = (enemy, newPhase) => {
      this.audio.playCombatCue('boss_roar');
      this.animeVfx?.triggerImpact({
        type: 'boss_phase',
        worldPos: enemy.pos.clone().add(new THREE.Vector3(0, enemy.family.height * 0.7, 0)),
        dir: new THREE.Vector3(0, 1, 0),
        colorHex: enemy.family.auraColor,
        label: `${enemy.family.name.toUpperCase()} · PHASE ${newPhase}`,
        intensity: 1.4,
      });
      this.callbacks.onToast?.(`${enemy.family.name} entered Phase ${newPhase}!`, 'warn');
    };

    this.enemyAI.onInvasionWaveCleared = (nextWave, total) => {
      this.audio.playCombatCue('invasion_alarm');
      this.callbacks.onToast?.(`Invasion Wave ${nextWave} of ${total} incoming!`, 'warn');
    };

    this.enemyAI.onInvasionCompleted = (zone) => {
      this.saveSystem.addCredits(zone.rewardCredits);
      this.saveSystem.addRPGXp(zone.rewardXp);
      this.saveSystem.state.rpg.invasionsCleared += 1;
      this.saveSystem.saveNow();
      this.audio.playCombatCue('level_up');
      this.animeVfx?.triggerImpact({
        type: 'level_up',
        worldPos: (this.inCar ? this.playerVehicle.pos : this.playerChar.pos).clone().add(new THREE.Vector3(0, 1.4, 0)),
        dir: new THREE.Vector3(0, 1, 0),
        colorHex: 0xfbbf24,
        label: 'INVASION REPELLED!',
        intensity: 1.4,
      });
      this.callbacks.onToast?.(
        `${zone.name} Cleared! +${zone.rewardXp} RPG XP · +₵${zone.rewardCredits}`,
        'success'
      );
      this.callbacks.onSaveChanged?.(this.saveSystem.state);
    };
  }

  private wireMeleeCombatCallbacks(): void {
    if (!this.meleeCombat) return;
    this.meleeCombat.setCallbacks(
      (ev: MeleeStrikeEvent) => this.handleMeleeStrike(ev),
      (ev: MeleeActionFxEvent) => this.handleMeleeActionFx(ev)
    );
  }

  private handleMeleeActionFx(ev: MeleeActionFxEvent): void {
    const pPos = this.playerChar.pos.clone().add(new THREE.Vector3(0, 1.1, 0));
    if (ev.kind === 'dodge_start') {
      this.audio.playCombatCue('dodge');
      this.trainingArena.recordCombatEvent('dodge', 0);
      this.animeVfx?.triggerImpact({
        type: 'dodge_dash',
        worldPos: pPos,
        dir: new THREE.Vector3(ev.dirX, 0, ev.dirZ),
        colorHex: 0x00e5ff,
        intensity: 1.0,
      });
    } else if (ev.kind === 'parry_window') {
      this.audio.playCombatCue('parry');
      this.animeVfx?.triggerImpact({
        type: 'perfect_parry',
        worldPos: pPos,
        dir: new THREE.Vector3(ev.dirX, 0, ev.dirZ),
        colorHex: 0x38bdf8,
        label: 'PARRY',
        intensity: 0.75,
      });
    } else if (ev.kind === 'special_cast') {
      this.audio.playCombatCue('special_art');
      this.combatCamera.applyAnimePunchIn(1.0, 0.25);
      this.animeVfx?.triggerImpact({
        type: 'special_skill',
        worldPos: pPos,
        dir: new THREE.Vector3(ev.dirX, 0, ev.dirZ),
        colorHex: this.derivedStats?.auraHex ?? 0x00e5ff,
        label: 'ANIME ART!',
        intensity: 1.45,
      });
    }
  }

  private handleMeleeStrike(strike: MeleeStrikeEvent): void {
    const origin = new THREE.Vector3(this.playerChar.pos.x, this.playerChar.pos.y + 1.15, this.playerChar.pos.z);
    const facing = new THREE.Vector3(Math.sin(this.playerChar.heading), 0, Math.cos(this.playerChar.heading));
    const weaponDef = MELEE_WEAPONS[this.saveSystem.state.rpg.equippedMeleeWeapon] ?? MELEE_WEAPONS.bare_fists;
    const auraSkin = CHARACTER_AURA_SKINS.find((sk) => sk.id === this.saveSystem.state.rpg.equippedSkinId);
    const trailHex = auraSkin?.trailOverrideHex ?? weaponDef.trailColorHex;

    // Forward lunge impulse
    if (strike.forwardLunge > 0) {
      this.meleeCombat.impulseVel.x += facing.x * strike.forwardLunge;
      this.meleeCombat.impulseVel.z += facing.z * strike.forwardLunge;
    }

    // Trigger luminous anime slash trail / fist flare
    if (this.saveSystem.state.settings.weaponTrailsEnabled) {
      this.animeVfx?.triggerSlashTrail(origin, facing, trailHex, strike.kind === 'heavy' || strike.kind === 'special' ? 1.45 : 1.0);
    }

    const hits: { pos: THREE.Vector3; dmg: number; crit: boolean; guardBroken: boolean; killed: boolean }[] = [];

    // 1. Hit Monsters & Training Arena Opponents
    if (this.enemyAI) {
      const outcomes = this.enemyAI.applyMeleeStrike(origin, facing, strike);
      for (const o of outcomes) {
        hits.push({ pos: o.hitPos, dmg: o.damage, crit: o.crit, guardBroken: o.guardBroken, killed: o.killed });
      }
    }

    // Arcane Nova / Blade Tempest AoE expansion
    if ((strike.isArcaneNova || strike.isBladeTempest) && this.enemyAI) {
      const novaRadius = strike.isArcaneNova ? 5.8 : 4.8;
      for (const en of [...this.enemyAI.enemies]) {
        if (en.hp <= 0) continue;
        if (en.pos.distanceTo(this.playerChar.pos) <= novaRadius) {
          const novaDir = en.pos.clone().sub(this.playerChar.pos).setY(0).normalize();
          const o = this.enemyAI.applyMeleeStrike(origin, novaDir, {
            ...strike,
            kind: 'special',
            damage: Math.round(strike.damage * 0.55),
            knockback: strike.knockback * 0.7,
            isArcaneNova: false,
            isBladeTempest: false,
          });
          for (const h of o) hits.push({ pos: h.hitPos, dmg: h.damage, crit: true, guardBroken: true, killed: h.killed });
        }
      }
    }

    // 2. Also hit nearby Street NPCs with hand-to-hand martial strikes!
    const npcHit = this.ai.applyWeaponHitToNPC(origin, facing, strike.reach, strike.damage, true);
    if (npcHit) {
      hits.push({ pos: npcHit.hitPos, dmg: strike.damage, crit: strike.isCrit, guardBroken: false, killed: npcHit.downed });
      this.wantedHeat = Math.min(5, this.wantedHeat + (npcHit.isPolice ? 2.0 : 0.45));
    }

    if (hits.length > 0) {
      let totalDmg = 0;
      for (const h of hits) {
        totalDmg += h.dmg;
        this.meleeCombat.registerComboHit(h.dmg, h.killed);
        this.trainingArena.recordCombatEvent(strike.kind === 'light' ? 'light' : strike.kind === 'special' ? 'special' : 'heavy', h.dmg);
        this.hitMarkerTimer = 0.28;
        this.audio.playCombatCue(h.crit || strike.kind === 'special' ? 'hit_critical' : strike.kind === 'light' ? 'hit_light' : 'hit_heavy');
        this.triggerHaptic(strike.kind === 'light' ? 12 : [22, 24, 18]);
        this.animeVfx?.triggerImpact({
          type: h.guardBroken
            ? 'guard_break'
            : strike.kind === 'special'
              ? 'special_skill'
              : strike.kind === 'finisher'
                ? 'finisher'
                : strike.kind === 'light'
                  ? 'light_hit'
                  : 'heavy_hit',
          worldPos: h.pos,
          dir: facing,
          colorHex: h.crit ? 0xfbbf24 : trailHex,
          label: h.guardBroken ? 'GUARD BREAK!' : h.crit ? 'CRITICAL!' : strike.kind === 'finisher' ? 'FINISHER!' : undefined,
          intensity: strike.kind === 'light' ? 0.95 : 1.3,
        });
      }
      this.combatCamera.addShake(strike.kind === 'light' ? 0.12 : strike.kind === 'special' ? 0.35 : 0.22);
      void totalDmg;
    } else {
      this.audio.playCombatCue('dodge');
    }
  }

  private triggerQuickMeleeBash(): void {
    if (this.weaponFireCooldown > 0) return;
    this.weaponFireCooldown = 0.48;
    this.playerChar.triggerAttack(this.meleeToggle);
    this.meleeToggle = this.meleeToggle === 'punch' ? 'kick' : 'punch';
    this.audio.playCombatCue('hit_heavy');
    const origin = new THREE.Vector3(this.playerChar.pos.x, this.playerChar.pos.y + 1.15, this.playerChar.pos.z);
    const facing = new THREE.Vector3(Math.sin(this.playerChar.heading), 0, Math.cos(this.playerChar.heading));
    if (this.enemyAI) {
      const outcomes = this.enemyAI.applyMeleeStrike(origin, facing, {
        kind: 'heavy',
        comboStep: 3,
        damage: Math.round((this.derivedStats?.meleePower ?? 24) * 1.15),
        poiseDamage: 32,
        reach: 2.8,
        cleaveCos: 0.25,
        knockback: 6.5,
        launchPower: 2.2,
        isCrit: false,
        forwardLunge: 2.5,
        isArcaneNova: false,
        isBladeTempest: false,
      });
      for (const o of outcomes) {
        this.hitMarkerTimer = 0.25;
        this.animeVfx?.triggerImpact({ type: 'heavy_hit', worldPos: o.hitPos, dir: facing, colorHex: 0xf59e0b, intensity: 1.15 });
      }
    }
    this.ai.applyWeaponHitToNPC(origin, facing, 2.6, 34, true);
  }

  private toggleCombatLockOn(): void {
    if (this.lockOnTargetId) {
      this.lockOnTargetId = null;
      this.combatCamera.setLockedTarget(null);
      this.audio.playUiClick();
      this.callbacks.onToast?.('Lock-On released', 'info');
      return;
    }
    if (!this.enemyAI) return;
    const nearest = this.enemyAI.getNearestLivingEnemy(this.inCar ? this.playerVehicle.pos : this.playerChar.pos, 26);
    if (!nearest) {
      this.callbacks.onToast?.('No nearby enemy in Lock-On range', 'info');
      return;
    }
    this.lockOnTargetId = nearest.id;
    this.combatCamera.setLockedTarget({ pos: nearest.pos, heading: nearest.facingYaw, height: nearest.family.height });
    this.audio.playCombatCue('parry');
    this.callbacks.onToast?.(`Locked on: ${nearest.family.name}`, 'success');
  }

  private findAimAssistTarget(
    origin: THREE.Vector3,
    camDir: THREE.Vector3,
    maxRange: number,
    isLockedOn: boolean
  ): THREE.Vector3 | null {
    // If locked onto a monster, pull shots crisply right onto its torso center!
    if (this.lockOnTargetId && this.enemyAI) {
      const locked = this.enemyAI.enemies.find((e) => e.id === this.lockOnTargetId && e.hp > 0);
      if (locked) {
        return new THREE.Vector3(locked.pos.x, locked.pos.y + locked.family.height * 0.56, locked.pos.z);
      }
    }

    let bestTarget: THREE.Vector3 | null = null;
    let bestScore = isLockedOn ? 0.72 : 0.925; // smooth generous cone (~22 deg) near crosshair!
    const center = new THREE.Vector3();

    if (this.enemyAI) {
      for (const en of this.enemyAI.enemies) {
        if (en.hp <= 0) continue;
        center.set(en.pos.x, en.pos.y + en.family.height * 0.55, en.pos.z);
        const to = center.clone().sub(origin);
        const dist = to.length();
        if (dist < 1.2 || dist > maxRange) continue;
        const dot = to.divideScalar(dist).dot(camDir);
        if (dot > bestScore) {
          bestScore = dot;
          bestTarget = center.clone();
        }
      }
    }

    for (const ped of this.ai.pedestrians) {
      if (!ped.group.visible || ped.health <= 0) continue;
      center.set(ped.pos.x, ped.pos.y + 1.08, ped.pos.z);
      const to = center.clone().sub(origin);
      const dist = to.length();
      if (dist < 1.2 || dist > maxRange) continue;
      const dot = to.divideScalar(dist).dot(camDir);
      if (dot > bestScore) {
        bestScore = dot;
        bestTarget = center.clone();
      }
    }

    return bestTarget;
  }

  private handlePlayerSpiritRevive(): void {
    const shrineId = this.saveSystem.state.rpg.lastRestedShrineId || 'shrine_aurora_plaza';
    const shrine = SAFE_RESTING_POINTS.find((s) => s.id === shrineId) ?? SAFE_RESTING_POINTS[0];
    this.playerChar.pos.set(shrine.x, getDriveHeight(shrine.x, shrine.z), shrine.z);
    this.playerChar.velY = 0;
    this.playerChar.group.position.copy(this.playerChar.pos);
    this.combatCamera.snapBehind(this.playerChar.pos, shrine.heading);
    this.meleeCombat?.restoreAll();
    this.refillAllWeaponAmmo();
    this.lockOnTargetId = null;
    this.combatCamera.setLockedTarget(null);
    this.audio.playCombatCue('shrine_rest');
    this.animeVfx?.triggerImpact({
      type: 'level_up',
      worldPos: this.playerChar.pos.clone().add(new THREE.Vector3(0, 1.3, 0)),
      dir: new THREE.Vector3(0, 1, 0),
      colorHex: shrine.colorHex,
      label: 'SANCTUARY RESTORED',
      intensity: 1.2,
    });
    this.callbacks.onToast?.(`Spirit recalled safely to ${shrine.name}`, 'info');
  }

  private refillAllWeaponAmmo(): void {
    for (const k of Object.keys(this.weaponAmmo) as WeaponId[]) {
      const a = this.weaponAmmo[k];
      if (a.magMax > 0) {
        a.mag = a.magMax;
        a.reserve = Math.max(a.reserve, a.magMax * 4);
      }
    }
  }

  private getNearestShrine(pos: THREE.Vector3, radius: number): SafeRestingPoint | null {
    let best: SafeRestingPoint | null = null;
    let bestSq = radius * radius;
    for (const s of SAFE_RESTING_POINTS) {
      const dSq = (pos.x - s.x) ** 2 + (pos.z - s.z) ** 2;
      if (dSq <= bestSq) {
        bestSq = dSq;
        best = s;
      }
    }
    return best;
  }

  private restAtShrine(shrine: SafeRestingPoint): void {
    this.shrineCooldown = 4.0;
    this.meleeCombat?.restoreAll();
    this.refillAllWeaponAmmo();
    this.vehicleCondition = 100;
    this.physics.refuelAndRepair();
    applyVehicleDamage(this.playerVehicle, 0);
    this.playerChar.pos.set(shrine.x, getDriveHeight(shrine.x, shrine.z), shrine.z);
    this.combatCamera.snapBehind(this.playerChar.pos, shrine.heading);

    const rpg = this.saveSystem.state.rpg;
    if (!rpg.discoveredShrines.includes(shrine.id)) {
      rpg.discoveredShrines.push(shrine.id);
      this.saveSystem.addRPGXp(140);
      this.callbacks.onToast?.(`Discovered Sanctuary: ${shrine.name} (+140 RPG XP)`, 'success');
    } else {
      this.callbacks.onToast?.(`Rested at ${shrine.name} — HP, Stamina, Spirit & Ammo Restored`, 'success');
    }
    rpg.lastRestedShrineId = shrine.id;
    this.persistSafePosition();
    this.saveSystem.saveNow();
    this.audio.playCombatCue('shrine_rest');
    this.animeVfx?.triggerImpact({
      type: 'level_up',
      worldPos: this.playerChar.pos.clone().add(new THREE.Vector3(0, 1.0, 0)),
      dir: new THREE.Vector3(0, 1, 0),
      colorHex: shrine.colorHex,
      label: 'SANCTUARY REST',
      intensity: 1.15,
    });
    this.callbacks.onSaveChanged?.(this.saveSystem.state);
  }

  private buildShrineWorldVisuals(): void {
    this.shrineVisualsGroup.name = 'SolaraRestingShrines';
    this.shrineGlowRings = [];
    const plinthGeo = new THREE.CylinderGeometry(2.1, 2.5, 0.45, 16);
    const crystalGeo = new THREE.OctahedronGeometry(0.55, 1);
    const ringGeo = new THREE.RingGeometry(2.2, 2.7, 24);

    for (const s of SAFE_RESTING_POINTS) {
      const g = new THREE.Group();
      const y = getDriveHeight(s.x, s.z);
      g.position.set(s.x, y, s.z);

      const plinth = new THREE.Mesh(
        plinthGeo,
        new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.45, metalness: 0.55 })
      );
      plinth.position.y = 0.22;
      plinth.receiveShadow = true;

      const crystal = new THREE.Mesh(
        crystalGeo,
        new THREE.MeshStandardMaterial({
          color: s.colorHex,
          emissive: s.colorHex,
          emissiveIntensity: 1.45,
          roughness: 0.15,
        })
      );
      crystal.position.y = 1.55;

      const ring = new THREE.Mesh(
        ringGeo,
        new THREE.MeshBasicMaterial({
          color: s.colorHex,
          transparent: true,
          opacity: 0.45,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.48;
      this.shrineGlowRings.push(ring);

      g.add(plinth, crystal, ring);
      this.shrineVisualsGroup.add(g);
    }
    this.scene.add(this.shrineVisualsGroup);
  }

  private rollAndGrantLootDrop(monsterId: MonsterFamilyId, isBoss: boolean): CombatRelicDef | null {
    const rpg = this.saveSystem.state.rpg;
    const roll = Math.random();
    if (!isBoss && roll > 0.45) return null;
    let rarity: 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary' = 'uncommon';
    if (isBoss || roll > 0.93) rarity = 'legendary';
    else if (roll > 0.82) rarity = 'epic';
    else if (roll > 0.64) rarity = 'rare';
    else if (roll > 0.35) rarity = 'uncommon';
    else rarity = 'common';

    const candidates = COMBAT_RELICS.filter((r) => r.rarity === rarity);
    const pick = candidates[Math.floor(Math.random() * candidates.length)] ?? COMBAT_RELICS[0];
    if (!rpg.ownedRelics.includes(pick.id)) {
      rpg.ownedRelics.push(pick.id);
    }
    const bonusCores = rarity === 'legendary' ? 3 : rarity === 'epic' ? 2 : 1;
    this.saveSystem.addMonsterReward(monsterId, isBoss, 0, 0, bonusCores);
    return pick;
  }

  private syncPlayerRPGVisuals(): void {
    if (!this.playerChar) return;
    const rpg = this.saveSystem.state.rpg;
    this.derivedStats = computeDerivedStats(rpg);
    if (this.meleeCombat) {
      this.meleeCombat.applyStats(this.derivedStats, false);
    }
    const skin = CHARACTER_AURA_SKINS.find((sk) => sk.id === rpg.equippedSkinId) ?? CHARACTER_AURA_SKINS[0];
    this.playerChar.setOutfit(skin.outfitId);
    this.playerChar.setSkinAura(skin.tintHex, skin.auraHex);
    const weaponDef = MELEE_WEAPONS[rpg.equippedMeleeWeapon] ?? MELEE_WEAPONS.bare_fists;
    this.playerChar.setMeleeVisual(weaponDef.id, skin.trailOverrideHex ?? weaponDef.trailColorHex);
    this.trainingArena.setEquippedTrainingWeapon(rpg.equippedMeleeWeapon);
  }

  // --- Public RPG & Progression Controller API (used by Progression UI & HUD) ---

  public getRPGProgress(): RPGProgressData {
    return this.saveSystem.state.rpg;
  }

  public getDerivedCombatStats(): DerivedCombatStats {
    return this.derivedStats ?? computeDerivedStats(this.saveSystem.state.rpg);
  }

  public getMeleeWeaponCatalog(): MeleeWeaponDef[] {
    return MELEE_WEAPON_LIST;
  }

  public getAuraSkinCatalog(): CharacterAuraSkinDef[] {
    return CHARACTER_AURA_SKINS;
  }

  public getRelicCatalog(): CombatRelicDef[] {
    return COMBAT_RELICS;
  }

  public getSkillTreeCatalog(): SkillNodeDef[] {
    return SKILL_TREE_NODES;
  }

  public getMonsterCatalog(): MonsterFamilyDef[] {
    return MONSTER_FAMILY_LIST;
  }

  public getShrineCatalog(): SafeRestingPoint[] {
    return SAFE_RESTING_POINTS;
  }

  public getInvasionZoneCatalog(): CityInvasionZone[] {
    return CITY_INVASION_ZONES;
  }

  public getTrainingOpponentPresets(): TrainingOpponentPreset[] {
    return TRAINING_OPPONENT_PRESETS;
  }

  public allocateRPGAttribute(key: AttributeKey): { ok: boolean; reason?: string } {
    const ok = this.saveSystem.allocateRPGAttribute(key);
    if (ok) {
      this.audio.playUiClick();
      this.syncPlayerRPGVisuals();
      this.callbacks.onSaveChanged?.(this.saveSystem.state);
      this.emitHudSnapshot();
      return { ok: true };
    }
    return { ok: false, reason: 'No attribute points available (or attribute at max 60)' };
  }

  public unlockRPGSkill(nodeId: SkillNodeId): { ok: boolean; reason?: string } {
    const res = this.saveSystem.unlockRPGSkill(nodeId);
    if (res.ok) {
      this.audio.playCombatCue('level_up');
      this.syncPlayerRPGVisuals();
      this.callbacks.onSaveChanged?.(this.saveSystem.state);
      this.emitHudSnapshot();
    }
    return res;
  }

  public purchaseOrEquipMeleeWeapon(weaponId: MeleeWeaponId): { ok: boolean; reason?: string } {
    const def = MELEE_WEAPONS[weaponId];
    if (!def) return { ok: false, reason: 'Unknown weapon' };
    const res = this.saveSystem.purchaseOrEquipMeleeWeapon(weaponId, def.costCredits, def.costCores, def.unlockLevel);
    if (res.ok) {
      this.audio.playUiClick();
      this.syncPlayerRPGVisuals();
      if (!this.inCar) {
        this.playerChar.setWeapon('fists');
        this.input.setMeleeMode(true);
      }
      this.callbacks.onToast?.(`Equipped ${def.name}`, 'success');
      this.callbacks.onSaveChanged?.(this.saveSystem.state);
      this.emitHudSnapshot();
    }
    return { ok: res.ok, reason: res.reason };
  }

  public upgradeMeleeWeapon(weaponId: MeleeWeaponId): { ok: boolean; newRank: number; reason?: string } {
    const rpg = this.saveSystem.state.rpg;
    const rank = rpg.meleeWeaponRanks[weaponId] ?? 1;
    const costCredits = 450 * rank;
    const costCores = rank;
    const res = this.saveSystem.upgradeMeleeWeaponRank(weaponId, costCredits, costCores);
    if (res.ok) {
      this.audio.playRewardChime();
      this.syncPlayerRPGVisuals();
      this.callbacks.onToast?.(`Weapon upgraded to +${res.newRank}!`, 'success');
      this.callbacks.onSaveChanged?.(this.saveSystem.state);
    }
    return res;
  }

  public purchaseOrEquipAuraSkin(skinId: string): { ok: boolean; reason?: string } {
    const def = CHARACTER_AURA_SKINS.find((s) => s.id === skinId);
    if (!def) return { ok: false, reason: 'Unknown aura skin' };
    const res = this.saveSystem.purchaseOrEquipSkin(skinId, def.costCredits, def.costCores, def.unlockLevel);
    if (res.ok) {
      this.audio.playCombatCue('parry');
      this.syncPlayerRPGVisuals();
      this.callbacks.onToast?.(`Aura Skin: ${def.name}`, 'success');
      this.callbacks.onSaveChanged?.(this.saveSystem.state);
      this.emitHudSnapshot();
    }
    return res;
  }

  public toggleCombatRelic(relicId: string): { ok: boolean; reason?: string } {
    const res = this.saveSystem.toggleEquipRelic(relicId);
    if (res.ok) {
      this.audio.playUiClick();
      this.syncPlayerRPGVisuals();
      this.callbacks.onSaveChanged?.(this.saveSystem.state);
    }
    return res;
  }

  public startTrainingArenaSession(presetId: string, teleportToArena = true): void {
    if (!this.ready || !this.enemyAI) return;
    this.inCar = false;
    this.playerVehicle.occupiedByPlayer = false;
    this.playerChar.setVisible(true);
    this.playerChar.setWeapon('fists');
    this.input.setMeleeMode(true);
    this.syncPlayerRPGVisuals();

    const preset = this.trainingArena.startSession(
      presetId,
      this.playerChar.pos,
      this.playerChar.heading,
      this.enemyAI,
      this.animeVfx,
      teleportToArena
    );
    if (teleportToArena) {
      const target = this.trainingArena.getTeleportTarget();
      const wy = getDriveHeight(target.pos.x, target.pos.z);
      this.playerChar.pos.set(target.pos.x, wy, target.pos.z);
      this.playerChar.heading = target.heading;
      this.playerChar.group.position.copy(this.playerChar.pos);
      this.playerChar.group.rotation.y = target.heading;
      this.combatCamera.snapBehind(this.playerChar.pos, target.heading);
    }
    this.meleeCombat?.restoreAll();
    this.setScreen('playing');
    this.audio.playCombatCue('parry');
    this.callbacks.onToast?.(`Training Arena Started: ${preset.name} [U to switch / stop]`, 'success');
    this.emitHudSnapshot();
  }

  public stopTrainingArenaSession(): void {
    if (!this.enemyAI) return;
    this.trainingArena.endSession(this.enemyAI);
    this.audio.playUiClick();
    this.callbacks.onToast?.('Training Arena session ended', 'info');
    this.emitHudSnapshot();
  }

  public triggerCityInvasionZone(zoneId: string): boolean {
    if (!this.ready || !this.enemyAI) return false;
    const zone = CITY_INVASION_ZONES.find((z) => z.id === zoneId);
    if (!zone) return false;
    this.trainingArena.endSession(this.enemyAI);
    this.enemyAI.startInvasion(zone.id);
    this.clearNavigationRoute();
    this.setNavigationTarget(zone.x, zone.z, zone.name);
    this.setScreen('playing');
    this.audio.playCombatCue('invasion_alarm');
    this.callbacks.onToast?.(`City Invasion Triggered: ${zone.name}! Follow your GPS marker.`, 'warn');
    return true;
  }

  public restAtShrineById(shrineId: string): boolean {
    const shrine = SAFE_RESTING_POINTS.find((s) => s.id === shrineId);
    if (!shrine || !this.ready) return false;
    this.inCar = false;
    this.playerVehicle.occupiedByPlayer = false;
    this.playerChar.setVisible(true);
    this.playerChar.setWeapon(this.playerChar.weaponId);
    this.syncPlayerRPGVisuals();
    this.restAtShrine(shrine);
    this.setScreen('playing');
    return true;
  }

  public switchToMeleeCombat(): void {
    if (!this.ready) return;
    if (this.inCar) {
      this.handleEnterExitOrDealership();
    }
    this.playerChar.setWeapon('fists');
    this.input.setMeleeMode(true);
    this.syncPlayerRPGVisuals();
    this.audio.playUiClick();
    this.callbacks.onToast?.(
      `Melee Ready: ${(MELEE_WEAPONS[this.saveSystem.state.rpg.equippedMeleeWeapon] ?? MELEE_WEAPONS.bare_fists).name}`,
      'success'
    );
    this.emitHudSnapshot();
  }

  public toggleCombatLockOnPublic(): void {
    if (!this.ready || this.inCar) return;
    this.toggleCombatLockOn();
    this.emitHudSnapshot();
  }

  public togglePointerLockPublic(): void {
    if (!this.ready || this.inCar) return;
    const locked = this.input.togglePointerLock();
    this.callbacks.onToast?.(
      locked ? 'Pointer Lock ON — Move mouse to aim smoothly [V to unlock]' : 'Pointer Lock OFF',
      'info'
    );
    this.emitHudSnapshot();
  }

  public getRPGMetadata() {
    return {
      attributeKeys: ATTRIBUTE_KEYS,
      attributeMeta: ATTRIBUTE_META,
      skillBranchMeta: SKILL_BRANCH_META,
      combatRelicMap: COMBAT_RELIC_MAP,
      rarityMeta: RARITY_META,
    };
  }
}
