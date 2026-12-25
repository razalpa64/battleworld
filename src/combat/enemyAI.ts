import * as THREE from 'three';
import { AnimeVfxManager } from './animeVfxManager';
import { buildMonsterVisualRig, MonsterAssetLibrary, MonsterVisualRig } from './monsterVisuals';
import { MeleeStrikeEvent } from './meleeCombat';
import { NavMeshGridSystem, NavPoint } from '../engine/navMeshSystem';
import { disposeObject3D } from '../engine/resourceTracker';
import { getDriveHeight } from '../engine/worldData';
import {
  CITY_INVASION_ZONES,
  CityInvasionZone,
  FOREST_MONSTER_SPAWNS,
  TRAINING_ARENA_CENTER,
  TRAINING_OPPONENT_PRESETS,
  TrainingOpponentPresetId,
} from '../rpg/worldEncounters';
import {
  ENEMY_DIFFICULTY_TIERS,
  EnemyDifficultyTier,
  getBossPhaseForHp,
  MONSTER_FAMILIES,
  MonsterFamilyDef,
  MonsterFamilyId,
  SupernaturalAbilityDef,
} from '../rpg/monsterCatalog';

export type EnemyAIState =
  | 'patrol'
  | 'investigate'
  | 'alert'
  | 'chase'
  | 'strafe'
  | 'telegraph'
  | 'attack'
  | 'recover'
  | 'block'
  | 'dodge'
  | 'stagger'
  | 'retreat'
  | 'supernatural_cast'
  | 'phase_shift'
  | 'defeated';

export interface ActiveProjectile {
  mesh: THREE.Mesh;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  damage: number;
  radius: number;
  colorHex: number;
  ownerId: string;
}

export type EnemyAiDistanceTier = 'near' | 'mid' | 'far' | 'inactive';

export interface EnemyUpdateOptions {
  inCar?: boolean;
  playerSpeedMps?: number;
  viewDistance?: number;
  enemyAiHz?: number;
  maxActiveMonsters?: number;
  npcDetail?: 'low' | 'medium' | 'high';
}

export interface ActiveMonsterAgent {
  id: string;
  family: MonsterFamilyDef;
  tier: EnemyDifficultyTier;
  tierMods: typeof ENEMY_DIFFICULTY_TIERS.standard;
  isBoss: boolean;
  isTrainingDummy: boolean;
  isTrainingOpponent: boolean;
  homePos: THREE.Vector3;
  patrolTarget: THREE.Vector3;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  facingYaw: number;
  hp: number;
  maxHp: number;
  poise: number;
  maxPoise: number;
  state: EnemyAIState;
  stateTimer: number;
  attackCooldown: number;
  abilityCooldowns: Record<string, number>;
  activeAbility: SupernaturalAbilityDef | null;
  attackDidFire: boolean;
  bossPhase: number;
  hitFlashTimer: number;
  deathTimer: number;
  shieldTimer: number;
  respawnTimer: number;
  path: NavPoint[];
  pathRecalcTimer: number;
  lastPathTargetX: number;
  lastPathTargetZ: number;
  strafeDir: number;
  animPhase: number;
  aiTier: EnemyAiDistanceTier;
  aiTickAccum: number;
  aiTickPhase: number;
  animLodAccum: number;
  rig: MonsterVisualRig;
}

export interface ActiveInvasionState {
  zone: CityInvasionZone;
  wave: number;
  totalWaves: number;
  killsInWave: number;
  totalKills: number;
  portalGroup: THREE.Group;
  active: boolean;
}

export interface TrainingSessionState {
  active: boolean;
  presetId: TrainingOpponentPresetId;
  presetName: string;
  combo: number;
  maxCombo: number;
  totalDamage: number;
  hitsLanded: number;
  elapsedSec: number;
  perfectParries: number;
  dodges: number;
  opponentId: string | null;
}

export interface EnemyHitOutcome {
  killed: boolean;
  damage: number;
  crit: boolean;
  guardBroken: boolean;
  isBoss: boolean;
  familyId: MonsterFamilyId;
  hitPos: THREE.Vector3;
  knockbackDir: THREE.Vector3;
}

/**
 * Intelligent NPC & Monster Combat AI, Dynamic City Invasions, Forest Monster Region,
 * Multi-Phase Boss Controller, and Training Arena Sparring Manager.
 */
export class EnemyCombatAISystem {
  public readonly root = new THREE.Group();
  public enemies: ActiveMonsterAgent[] = [];
  public projectiles: ActiveProjectile[] = [];
  public activeInvasion: ActiveInvasionState | null = null;
  public training: TrainingSessionState = {
    active: false,
    presetId: 'static_dummy',
    presetName: 'Combat Training Dummy',
    combo: 0,
    maxCombo: 0,
    totalDamage: 0,
    hitsLanded: 0,
    elapsedSec: 0,
    perfectParries: 0,
    dodges: 0,
    opponentId: null,
  };

  private assets: MonsterAssetLibrary;
  private navMesh: NavMeshGridSystem;
  private animeVfx: AnimeVfxManager;
  private nextId = 1;
  private ambientSpawnTimer = 0;
  private invasionCooldown = 48;
  private projGeo = new THREE.OctahedronGeometry(0.28, 1);
  private projMatCache = new Map<number, THREE.MeshBasicMaterial>();
  private projectilePool: THREE.Mesh[] = [];
  private pendingWildernessSpawns: Array<{
    spawnIndex: number;
    monsterIndex: number;
    familyId: MonsterFamilyId;
    x: number;
    z: number;
    tier: EnemyDifficultyTier;
    isBoss: boolean;
    patrolRadius: number;
  }> = [];
  private aiTickCounter = 0;

  // Arena visual props (shown when Training Arena is active)
  private arenaGroup = new THREE.Group();
  private shrineMarkers = new THREE.Group();
  private invasionPortalVisual: THREE.Group | null = null;

  // Callbacks wired by ApexGame
  public onPlayerDamaged?: (
    damage: number,
    attackerPos: THREE.Vector3,
    dir: THREE.Vector3,
    poiseDamage: number,
    attackerName: string
  ) => void;
  public onEnemyDefeated?: (enemy: ActiveMonsterAgent) => void;
  public onBossPhaseShift?: (enemy: ActiveMonsterAgent, newPhase: number) => void;
  public onInvasionWaveCleared?: (wave: number, total: number) => void;
  public onInvasionCompleted?: (zone: CityInvasionZone) => void;
  public onMonsterDiscovered?: (familyId: MonsterFamilyId) => void;

  constructor(assets: MonsterAssetLibrary, navMesh: NavMeshGridSystem, animeVfx: AnimeVfxManager) {
    this.assets = assets;
    this.navMesh = navMesh;
    this.animeVfx = animeVfx;
    this.root.name = 'EnemyCombatAIRoot';
    this.root.add(this.arenaGroup);
    this.root.add(this.shrineMarkers);
    this.buildTrainingArenaVisuals();
    this.queueWorldEncounters();
  }

  private buildTrainingArenaVisuals(): void {
    this.arenaGroup.name = 'SolaraTrainingArena';
    this.arenaGroup.position.set(TRAINING_ARENA_CENTER.x, getDriveHeight(TRAINING_ARENA_CENTER.x, TRAINING_ARENA_CENTER.z), TRAINING_ARENA_CENTER.z);

    const ringMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.55,
      metalness: 0.4,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: 0x00e5ff,
      emissive: new THREE.Color(0x00e5ff),
      emissiveIntensity: 0.85,
      roughness: 0.25,
    });
    const outerPad = new THREE.Mesh(new THREE.CylinderGeometry(11.5, 12.2, 0.35, 32), ringMat);
    outerPad.position.y = 0.16;
    outerPad.receiveShadow = true;
    const neonRing = new THREE.Mesh(new THREE.RingGeometry(8.6, 9.15, 36), trimMat);
    neonRing.rotation.x = -Math.PI / 2;
    neonRing.position.y = 0.36;
    this.arenaGroup.add(outerPad, neonRing);

    // 6 luminous martial arena pillars
    const pillarGeo = new THREE.CylinderGeometry(0.28, 0.36, 4.2, 8);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const pil = new THREE.Mesh(pillarGeo, ringMat);
      pil.position.set(Math.cos(a) * 10.4, 2.1, Math.sin(a) * 10.4);
      const cap = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 0), trimMat);
      cap.position.set(Math.cos(a) * 10.4, 4.5, Math.sin(a) * 10.4);
      this.arenaGroup.add(pil, cap);
    }
  }

  /**
   * Registers wilderness monster clusters for lazy on-demand spawning as the player approaches,
   * preventing dozens of distant 3D monster rigs & cloned materials from bogging down downtown startup.
   */
  public queueWorldEncounters(): void {
    this.pendingWildernessSpawns = [];
    let sIdx = 0;
    for (const sp of FOREST_MONSTER_SPAWNS) {
      const basePos = new THREE.Vector3(sp.x, getDriveHeight(sp.x, sp.z), sp.z);
      let mIdx = 0;
      for (const m of sp.monsters) {
        for (let c = 0; c < m.count; c++) {
          const angle = (sIdx * 1.9 + mIdx * 1.3 + c * 2.1) % (Math.PI * 2);
          const r = c === 0 && m.isBoss ? 0 : 4 + ((mIdx * 3 + c * 2) % Math.min(12, sp.patrolRadius));
          this.pendingWildernessSpawns.push({
            spawnIndex: sIdx,
            monsterIndex: mIdx++,
            familyId: m.familyId,
            x: basePos.x + Math.cos(angle) * r,
            z: basePos.z + Math.sin(angle) * r,
            tier: m.tier,
            isBoss: Boolean(m.isBoss),
            patrolRadius: sp.patrolRadius,
          });
        }
      }
      sIdx++;
    }
  }

  /**
   * Lazily materializes any queued wilderness monster spawns within `radius` of `playerPos`.
   */
  public materializeNearbyWilderness(playerPos: THREE.Vector3, radius = 145): number {
    if (this.pendingWildernessSpawns.length === 0) return 0;
    const rSq = radius * radius;
    let spawned = 0;
    for (let i = this.pendingWildernessSpawns.length - 1; i >= 0; i--) {
      const p = this.pendingWildernessSpawns[i];
      const dx = p.x - playerPos.x;
      const dz = p.z - playerPos.z;
      if (dx * dx + dz * dz <= rSq) {
        this.pendingWildernessSpawns.splice(i, 1);
        this.spawnEnemy(p.familyId, p.x, p.z, p.tier, p.isBoss, false, false);
        spawned++;
      }
    }
    return spawned;
  }

  public populateWorldEncounters(): void {
    // Explicit immediate spawn (used by tests or full-world inspection)
    this.pendingWildernessSpawns = [];
    for (const sp of FOREST_MONSTER_SPAWNS) {
      const basePos = new THREE.Vector3(sp.x, getDriveHeight(sp.x, sp.z), sp.z);
      for (const m of sp.monsters) {
        for (let c = 0; c < m.count; c++) {
          const angle = Math.random() * Math.PI * 2;
          const r = c === 0 && m.isBoss ? 0 : 4 + Math.random() * Math.min(12, sp.patrolRadius);
          const px = basePos.x + Math.cos(angle) * r;
          const pz = basePos.z + Math.sin(angle) * r;
          this.spawnEnemy(m.familyId, px, pz, m.tier, Boolean(m.isBoss), false, false);
        }
      }
    }
  }

  public isEncounterProtected(e: ActiveMonsterAgent): boolean {
    if (e.isTrainingOpponent || e.isTrainingDummy || e.isBoss) return true;
    if (
      e.state === 'alert' ||
      e.state === 'chase' ||
      e.state === 'strafe' ||
      e.state === 'telegraph' ||
      e.state === 'attack' ||
      e.state === 'supernatural_cast' ||
      e.state === 'phase_shift' ||
      e.state === 'stagger'
    ) {
      return true;
    }
    if (this.activeInvasion && this.activeInvasion.active) {
      const z = this.activeInvasion.zone;
      if (Math.hypot(e.homePos.x - z.x, e.homePos.z - z.z) <= z.radius + 14) {
        return true;
      }
    }
    return false;
  }

  public spawnEnemy(
    familyId: MonsterFamilyId,
    x: number,
    z: number,
    tier: EnemyDifficultyTier,
    isBoss = false,
    isTrainingDummy = false,
    isTrainingOpponent = false
  ): ActiveMonsterAgent {
    const safeId = MONSTER_FAMILIES[familyId] ? familyId : 'alloy_colossus';
    const family = MONSTER_FAMILIES[safeId];
    const tierMods = ENEMY_DIFFICULTY_TIERS[isBoss ? 'boss' : tier];
    const mult = isBoss && tier !== 'boss' ? 2.6 : tierMods.hpMult;
    const maxHp = Math.round(family.baseHp * mult * (isTrainingDummy ? 0.75 : 1));
    const maxPoise = Math.round(family.basePoise * (isBoss ? 2.2 : 1.0));

    const rig = buildMonsterVisualRig(family, this.assets, isBoss, isTrainingDummy);
    const wx = isTrainingOpponent ? x : this.navMesh.findNearestWalkable(x, z).x;
    const wz = isTrainingOpponent ? z : this.navMesh.findNearestWalkable(x, z).z;
    const wy = getDriveHeight(wx, wz);

    rig.root.position.set(wx, wy, wz);
    this.root.add(rig.root);

    const abilityCooldowns: Record<string, number> = {};
    for (const ab of family.abilities) {
      abilityCooldowns[ab.id] = 1.2 + Math.random() * 2.0;
    }

    const agent: ActiveMonsterAgent = {
      id: `mob_${this.nextId++}`,
      family,
      tier: isBoss ? 'boss' : tier,
      tierMods,
      isBoss,
      isTrainingDummy,
      isTrainingOpponent,
      homePos: new THREE.Vector3(wx, wy, wz),
      patrolTarget: new THREE.Vector3(wx + (Math.random() - 0.5) * 12, wy, wz + (Math.random() - 0.5) * 12),
      pos: new THREE.Vector3(wx, wy, wz),
      vel: new THREE.Vector3(),
      facingYaw: Math.random() * Math.PI * 2,
      hp: maxHp,
      maxHp,
      poise: maxPoise,
      maxPoise,
      state: isTrainingDummy ? 'patrol' : 'patrol',
      stateTimer: 0.8 + Math.random() * 1.5,
      attackCooldown: 0.8 + Math.random() * 1.4,
      abilityCooldowns,
      activeAbility: null,
      attackDidFire: false,
      bossPhase: 1,
      hitFlashTimer: 0,
      deathTimer: 0,
      shieldTimer: 0,
      respawnTimer: 0,
      path: [],
      pathRecalcTimer: 0,
      lastPathTargetX: wx,
      lastPathTargetZ: wz,
      strafeDir: Math.random() > 0.5 ? 1 : -1,
      animPhase: Math.random() * Math.PI * 2,
      aiTier: 'inactive',
      aiTickAccum: 0,
      aiTickPhase: (this.nextId % 6) / 6,
      animLodAccum: 0,
      rig,
    };
    this.enemies.push(agent);
    return agent;
  }

  public startInvasion(zoneId: string): ActiveInvasionState | null {
    this.stopInvasion();
    const zone = CITY_INVASION_ZONES.find((z) => z.id === zoneId) ?? CITY_INVASION_ZONES[0];
    const portalGroup = this.createRiftPortalMesh(zone.x, zone.z);
    this.root.add(portalGroup);
    this.invasionPortalVisual = portalGroup;

    this.activeInvasion = {
      zone,
      wave: 1,
      totalWaves: zone.waves,
      killsInWave: 0,
      totalKills: 0,
      portalGroup,
      active: true,
    };
    this.spawnInvasionWave(zone, 1);
    this.animeVfx.triggerImpact({
      type: 'boss_phase',
      worldPos: new THREE.Vector3(zone.x, getDriveHeight(zone.x, zone.z) + 1.5, zone.z),
      dir: new THREE.Vector3(0, 1, 0),
      colorHex: 0xf43f5e,
      label: `${zone.name.toUpperCase()}`,
      intensity: 1.2,
    });
    return this.activeInvasion;
  }

  public stopInvasion(): void {
    if (this.invasionPortalVisual) {
      this.root.remove(this.invasionPortalVisual);
      disposeObject3D(this.invasionPortalVisual, { disposeGeometries: true, disposeMaterials: true });
      this.invasionPortalVisual = null;
    }
    if (this.activeInvasion) {
      // Despawn remaining invasion-tagged enemies near portal
      const z = this.activeInvasion.zone;
      this.enemies = this.enemies.filter((e) => {
        const d = Math.hypot(e.homePos.x - z.x, e.homePos.z - z.z);
        if (!e.isTrainingOpponent && d < z.radius + 8 && e.hp > 0) {
          this.root.remove(e.rig.root);
          e.rig.dispose();
          return false;
        }
        return true;
      });
    }
    this.activeInvasion = null;
  }

  private spawnInvasionWave(zone: CityInvasionZone, wave: number): void {
    const isFinal = wave >= zone.waves;
    const count = isFinal ? 3 : 4;
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + 0.4;
      const r = 5.5 + (i % 2) * 4.5;
      const mx = zone.x + Math.cos(ang) * r;
      const mz = zone.z + Math.sin(ang) * r;
      const isBossSlot = isFinal && i === 0;
      const famId = isBossSlot
        ? zone.bossMonster
        : zone.primaryMonsters[(i + wave) % zone.primaryMonsters.length];
      const tier = isBossSlot ? 'boss' : zone.tier;
      this.spawnEnemy(famId, mx, mz, tier, isBossSlot, false, false);
      this.animeVfx.emitter.emitBurst(
        'rift_swirl',
        new THREE.Vector3(mx, getDriveHeight(mx, mz) + 0.4, mz),
        new THREE.Vector3(0, 1, 0),
        0xf43f5e,
        1.3
      );
    }
  }

  private createRiftPortalMesh(x: number, z: number): THREE.Group {
    const g = new THREE.Group();
    g.position.set(x, getDriveHeight(x, z), z);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xf43f5e,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
    });
    const outer = new THREE.Mesh(new THREE.TorusGeometry(2.2, 0.22, 10, 28), ringMat);
    outer.position.y = 2.4;
    const inner = new THREE.Mesh(
      new THREE.CircleGeometry(2.0, 24),
      new THREE.MeshBasicMaterial({
        color: 0x7c3aed,
        transparent: true,
        opacity: 0.45,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    inner.position.y = 2.4;
    g.add(outer, inner);
    return g;
  }

  public startTrainingSession(presetId: TrainingOpponentPresetId): void {
    this.clearTrainingOpponents();
    const preset = TRAINING_OPPONENT_PRESETS.find((p) => p.id === presetId) ?? TRAINING_OPPONENT_PRESETS[0];
    this.training = {
      active: true,
      presetId: preset.id,
      presetName: preset.name,
      combo: 0,
      maxCombo: 0,
      totalDamage: 0,
      hitsLanded: 0,
      elapsedSec: 0,
      perfectParries: 0,
      dodges: 0,
      opponentId: null,
    };
    const dummyX = TRAINING_ARENA_CENTER.x;
    const dummyZ = TRAINING_ARENA_CENTER.z + 2.8;
    const enemy = this.spawnEnemy(
      preset.familyId,
      dummyX,
      dummyZ,
      preset.tier,
      preset.tier === 'boss',
      Boolean(preset.isPassiveDummy),
      true
    );
    this.training.opponentId = enemy.id;
  }

  public stopTrainingSession(): void {
    this.clearTrainingOpponents();
    this.training.active = false;
  }

  private clearTrainingOpponents(): void {
    this.enemies = this.enemies.filter((e) => {
      if (e.isTrainingOpponent) {
        this.root.remove(e.rig.root);
        e.rig.dispose();
        return false;
      }
      return true;
    });
  }

  public getNearestLivingEnemy(pos: THREE.Vector3, maxDist = 22): ActiveMonsterAgent | null {
    let best: ActiveMonsterAgent | null = null;
    let bestSq = maxDist * maxDist;
    for (const e of this.enemies) {
      if (e.hp <= 0) continue;
      const dSq = e.pos.distanceToSquared(pos);
      if (dSq < bestSq) {
        bestSq = dSq;
        best = e;
      }
    }
    return best;
  }

  /**
   * Applies an anime hand-to-hand melee strike hitbox against all nearby living enemies.
   */
  public applyMeleeStrike(
    origin: THREE.Vector3,
    facingDir: THREE.Vector3,
    strike: MeleeStrikeEvent
  ): EnemyHitOutcome[] {
    const outcomes: EnemyHitOutcome[] = [];
    const forward = facingDir.clone().setY(0).normalize();

    for (const e of this.enemies) {
      if (e.hp <= 0) continue;
      const toEnemy = e.pos.clone().sub(origin);
      toEnemy.y = 0;
      const dist = toEnemy.length();
      const hitReach = strike.reach + e.family.scale * 0.65;
      if (dist > hitReach) continue;
      const dirToEnemy = dist > 0.01 ? toEnemy.clone().divideScalar(dist) : forward.clone();
      if (dist > 0.85 && forward.dot(dirToEnemy) < strike.cleaveCos) continue;

      // Enemy reactive block (unless guard broken / heavy / special)
      const isGuardBlocking =
        !e.isTrainingDummy &&
        !e.isBoss &&
        e.state === 'block' &&
        strike.kind === 'light';

      let dmg = strike.damage;
      if (isGuardBlocking) {
        dmg = Math.max(2, Math.round(dmg * 0.28));
      } else if (e.shieldTimer > 0) {
        dmg = Math.max(3, Math.round(dmg * 0.55));
      }

      e.hp = Math.max(0, e.hp - dmg);
      e.hitFlashTimer = 0.16;
      e.poise -= strike.poiseDamage;

      const guardBroken = e.poise <= 0;
      if (guardBroken) {
        e.poise = e.maxPoise;
        e.state = 'stagger';
        e.stateTimer = e.isBoss ? 1.1 : 1.85;
        e.rig.telegraphRing.visible = false;
      } else if (!e.isBoss && strike.kind !== 'light') {
        e.state = 'stagger';
        e.stateTimer = 0.42;
        e.rig.telegraphRing.visible = false;
      }

      if (strike.launchPower > 0 && !e.isBoss) {
        e.vel.y = strike.launchPower;
      }
      const kbMult = e.isBoss ? 0.28 : 1.0;
      e.vel.x += dirToEnemy.x * strike.knockback * kbMult;
      e.vel.z += dirToEnemy.z * strike.knockback * kbMult;
      if (e.state === 'patrol' && !e.isTrainingDummy) {
        e.state = 'alert';
        e.stateTimer = 0.25;
      }

      const hitPos = e.pos.clone();
      hitPos.y += e.family.height * 0.62;
      outcomes.push({
        killed: e.hp <= 0,
        damage: dmg,
        crit: strike.isCrit,
        guardBroken,
        isBoss: e.isBoss,
        familyId: e.family.id,
        hitPos,
        knockbackDir: dirToEnemy,
      });

      if (this.training.active && e.isTrainingOpponent) {
        this.training.combo += 1;
        this.training.hitsLanded += 1;
        this.training.totalDamage += dmg;
        if (this.training.combo > this.training.maxCombo) this.training.maxCombo = this.training.combo;
        // Continuous training dummy regeneration so players never run out of practice
        if (e.hp <= 0) {
          e.hp = e.maxHp;
          e.state = 'stagger';
          e.stateTimer = 0.8;
        }
      } else if (e.hp <= 0) {
        this.handleEnemyKilled(e);
      }
    }
    return outcomes;
  }

  /**
   * Applies a ranged weapon ray/shot against enemies with subtle hit forgiveness.
   */
  public applyRangedShot(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    maxRange: number,
    damage: number,
    isCrit: boolean
  ): { outcome: EnemyHitOutcome | null; endPos: THREE.Vector3 } {
    const endPos = origin.clone().addScaledVector(dir, Math.min(maxRange, 95));
    let closestT = maxRange;
    let hitEnemy: ActiveMonsterAgent | null = null;
    let hitPos = endPos.clone();

    for (const e of this.enemies) {
      if (e.hp <= 0) continue;
      const center = e.pos.clone();
      center.y += e.family.height * 0.55;
      const toC = center.clone().sub(origin);
      const t = toC.dot(dir);
      if (t < 0.4 || t > maxRange || t > closestT) continue;
      const proj = origin.clone().addScaledVector(dir, t);
      const perpDist = proj.distanceTo(center);
      const hitRadius = Math.max(0.95, e.family.scale * 1.05);
      if (perpDist <= hitRadius) {
        closestT = t;
        hitEnemy = e;
        hitPos = proj;
      }
    }

    if (!hitEnemy) return { outcome: null, endPos };

    const dmg = Math.max(4, Math.round(damage * (isCrit ? 1.7 : 1.0)));
    hitEnemy.hp = Math.max(0, hitEnemy.hp - dmg);
    hitEnemy.hitFlashTimer = 0.15;
    hitEnemy.poise -= isCrit ? 22 : 12;
    if (!hitEnemy.isBoss && !hitEnemy.isTrainingDummy) {
      hitEnemy.state = 'alert';
      hitEnemy.stateTimer = 0.2;
    }
    if (hitEnemy.poise <= 0) {
      hitEnemy.poise = hitEnemy.maxPoise;
      hitEnemy.state = 'stagger';
      hitEnemy.stateTimer = 1.15;
    }

    const killed = hitEnemy.hp <= 0;
    const dirFlat = dir.clone().setY(0).normalize();
    if (this.training.active && hitEnemy.isTrainingOpponent) {
      this.training.totalDamage += dmg;
      this.training.hitsLanded += 1;
      if (hitEnemy.hp <= 0) hitEnemy.hp = hitEnemy.maxHp;
    } else if (killed) {
      this.handleEnemyKilled(hitEnemy);
    }

    return {
      outcome: {
        killed,
        damage: dmg,
        crit: isCrit,
        guardBroken: false,
        isBoss: hitEnemy.isBoss,
        familyId: hitEnemy.family.id,
        hitPos,
        knockbackDir: dirFlat,
      },
      endPos: hitPos,
    };
  }

  private handleEnemyKilled(enemy: ActiveMonsterAgent): void {
    enemy.state = 'defeated';
    enemy.deathTimer = 0.85;
    enemy.rig.telegraphRing.visible = false;
    enemy.rig.auraRing.visible = false;
    if (!enemy.isTrainingOpponent) {
      this.onEnemyDefeated?.(enemy);
    }
    if (this.activeInvasion && !enemy.isTrainingOpponent) {
      const z = this.activeInvasion.zone;
      if (Math.hypot(enemy.homePos.x - z.x, enemy.homePos.z - z.z) <= z.radius + 12) {
        this.activeInvasion.killsInWave += 1;
        this.activeInvasion.totalKills += 1;
        const remainingInWave = this.enemies.filter(
          (e) => e.hp > 0 && !e.isTrainingOpponent && Math.hypot(e.homePos.x - z.x, e.homePos.z - z.z) <= z.radius + 12
        );
        if (remainingInWave.length === 0) {
          if (this.activeInvasion.wave < this.activeInvasion.totalWaves) {
            const nextWave = this.activeInvasion.wave + 1;
            this.activeInvasion.wave = nextWave;
            this.activeInvasion.killsInWave = 0;
            this.onInvasionWaveCleared?.(nextWave, this.activeInvasion.totalWaves);
            this.spawnInvasionWave(z, nextWave);
          } else {
            const completedZone = z;
            this.stopInvasion();
            this.onInvasionCompleted?.(completedZone);
          }
        }
      }
    }
  }

  public getActiveMonsterCount(): number {
    let active = 0;
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (e.hp > 0 && e.rig.root.visible) active++;
    }
    return active;
  }

  public getActiveTierCounts(): { near: number; mid: number; far: number; inactive: number; total: number } {
    let near = 0;
    let mid = 0;
    let far = 0;
    let inactive = 0;
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (e.hp <= 0) continue;
      if (e.aiTier === 'near') near++;
      else if (e.aiTier === 'mid') mid++;
      else if (e.aiTier === 'far') far++;
      else inactive++;
    }
    return { near, mid, far, inactive, total: this.enemies.length };
  }

  public update(
    dt: number,
    elapsedTime: number,
    playerPos: THREE.Vector3,
    playerYaw: number,
    inTrainingArena: boolean,
    opts?: EnemyUpdateOptions
  ): void {
    const safeDt = Math.min(0.06, Math.max(0.001, dt));
    this.aiTickCounter++;

    if (this.training.active && inTrainingArena) {
      this.training.elapsedSec += safeDt;
    }

    // Lazily materialize nearby wilderness spawns when player roams toward wilds
    const viewDist = opts?.viewDistance ?? 340;
    const spawnRadius = Math.min(160, Math.max(95, viewDist * 0.45));
    this.materializeNearbyWilderness(playerPos, spawnRadius);

    // Rotate active rift portal visual
    if (this.invasionPortalVisual && this.activeInvasion) {
      this.invasionPortalVisual.rotation.y += safeDt * 1.4;
      this.invasionPortalVisual.position.y =
        getDriveHeight(this.activeInvasion.zone.x, this.activeInvasion.zone.z) + Math.sin(elapsedTime * 2.5) * 0.15;
    }

    // Gentle ambient dynamic city invasion hint timer (never interrupts driving aggressively)
    if (!this.activeInvasion && !inTrainingArena) {
      this.invasionCooldown -= safeDt;
    }

    // Update active supernatural projectiles
    this.updateProjectiles(safeDt, playerPos);

    const inCar = opts?.inCar ?? false;
    const playerSpeedMps = opts?.playerSpeedMps ?? 0;
    const drivingFast = inCar && playerSpeedMps > 12;
    const maxVisDist = Math.min(130, Math.max(85, viewDist * 0.38));
    const nearDist = 32;
    const midDist = Math.min(72, maxVisDist * 0.62);

    // Update enemy agents using distance-based AI tiers & staggered updates
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];

      // Despawn defeated enemies cleanly (never despawns living active encounters!)
      if (e.hp <= 0) {
        e.deathTimer -= safeDt;
        e.rig.bodyPivot.scale.setScalar(Math.max(0.01, e.deathTimer / 0.85));
        e.rig.bodyPivot.rotation.z += safeDt * 2.5;
        if (e.deathTimer <= 0) {
          this.root.remove(e.rig.root);
          e.rig.dispose();
          this.enemies.splice(i, 1);
        }
        continue;
      }

      const distToPlayer = Math.hypot(e.pos.x - playerPos.x, e.pos.z - playerPos.z);
      const protectedEncounter = this.isEncounterProtected(e);
      const effectiveVisDist = protectedEncounter ? Math.max(maxVisDist, 135) : maxVisDist;

      // Tier 3: Inactive (far away & not an active encounter) -> hide visual & skip ALL AI/animation work!
      if (!protectedEncounter && distToPlayer > effectiveVisDist) {
        e.aiTier = 'inactive';
        e.rig.root.visible = false;
        continue;
      }

      // While speeding in a vehicle past non-aggro wilderness monsters, suspend distant enemy sim
      if (drivingFast && !protectedEncounter && distToPlayer > 48) {
        e.aiTier = 'inactive';
        e.rig.root.visible = false;
        continue;
      }

      e.rig.root.visible = true;
      if (distToPlayer < 22 && !e.isTrainingOpponent) {
        this.onMonsterDiscovered?.(e.family.id);
      }

      // Classify distance tier
      const tier: EnemyAiDistanceTier =
        protectedEncounter || distToPlayer <= nearDist
          ? 'near'
          : distToPlayer <= midDist
            ? 'mid'
            : 'far';
      e.aiTier = tier;
      e.aiTickAccum += safeDt;

      // Staggered update cadence per tier (near: every frame or 20Hz, mid: ~15Hz, far: ~6Hz)
      const shouldUpdateAI =
        tier === 'near'
          ? opts?.npcDetail !== 'low' || ((this.aiTickCounter + Math.floor(e.aiTickPhase * 3)) % 2 === 0) || protectedEncounter
          : tier === 'mid'
            ? (this.aiTickCounter + Math.floor(e.aiTickPhase * 6)) % 3 === 0
            : (this.aiTickCounter + Math.floor(e.aiTickPhase * 6)) % 6 === 0;

      if (shouldUpdateAI) {
        const stepDt = Math.min(0.12, e.aiTickAccum);
        e.aiTickAccum = 0;
        this.stepEnemyAI(e, stepDt, elapsedTime, playerPos, playerYaw, distToPlayer);
      }

      // Skeletal / Visual Animation LOD (Requirement 15):
      // Near: full animation; Mid: simplified low-rate bob; Far: frozen pose!
      e.animLodAccum += safeDt;
      if (tier === 'near') {
        this.animateEnemyVisual(e, safeDt, elapsedTime, true);
      } else if (tier === 'mid' && (this.aiTickCounter + Math.floor(e.aiTickPhase * 4)) % 3 === 0) {
        this.animateEnemyVisual(e, Math.min(0.1, e.animLodAccum), elapsedTime, false);
      } else if (tier === 'far') {
        // Far: sync world transform only — zero pivot/crown/emissive animation cost
        e.rig.root.position.copy(e.pos);
        e.rig.root.rotation.y = e.facingYaw;
      }
    }
  }

  private stepEnemyAI(
    e: ActiveMonsterAgent,
    dt: number,
    elapsedTime: number,
    playerPos: THREE.Vector3,
    playerYaw: number,
    distToPlayer: number
  ): void {
    // Decay timers
    if (e.attackCooldown > 0) e.attackCooldown -= dt;
    if (e.hitFlashTimer > 0) e.hitFlashTimer = Math.max(0, e.hitFlashTimer - dt);
    if (e.shieldTimer > 0) e.shieldTimer = Math.max(0, e.shieldTimer - dt);
    if (e.stateTimer > 0) e.stateTimer = Math.max(0, e.stateTimer - dt);
    e.pathRecalcTimer -= dt;
    for (const k of Object.keys(e.abilityCooldowns)) {
      if (e.abilityCooldowns[k] > 0) e.abilityCooldowns[k] = Math.max(0, e.abilityCooldowns[k] - dt);
    }

    // Regenerate poise slowly when not staggered
    if (e.state !== 'stagger') {
      e.poise = Math.min(e.maxPoise, e.poise + dt * (e.isBoss ? 10 : 7));
    }

    // Gravity & knockback physics
    e.vel.y -= 22 * dt;
    e.pos.addScaledVector(e.vel, dt);
    e.vel.x *= Math.max(0, 1 - dt * 5.2);
    e.vel.z *= Math.max(0, 1 - dt * 5.2);
    const groundY = getDriveHeight(e.pos.x, e.pos.z);
    if (e.pos.y <= groundY) {
      e.pos.y = groundY;
      e.vel.y = 0;
    }
    if (!e.isTrainingOpponent) this.navMesh.resolveWalkCollision(e.pos, 0.75);

    // Keep training opponent inside Training Arena ring
    if (e.isTrainingOpponent) {
      const dx = e.pos.x - TRAINING_ARENA_CENTER.x;
      const dz = e.pos.z - TRAINING_ARENA_CENTER.z;
      const d = Math.hypot(dx, dz);
      if (d > 7.6) {
        e.pos.x = TRAINING_ARENA_CENTER.x + (dx / d) * 7.6;
        e.pos.z = TRAINING_ARENA_CENTER.z + (dz / d) * 7.6;
      }
    }

    // Passive Training Dummy: never attacks, gently resets HP if player steps back
    if (e.isTrainingDummy) {
      e.rig.telegraphRing.visible = false;
      if (distToPlayer > 9 && e.hp < e.maxHp) {
        e.hp = Math.min(e.maxHp, e.hp + e.maxHp * 0.5 * dt);
      }
      if (distToPlayer < 4.5) {
        e.facingYaw = Math.atan2(playerPos.x - e.pos.x, playerPos.z - e.pos.z);
      }
      return;
    }

    // Boss multi-phase transitions!
    if (e.isBoss && e.state !== 'phase_shift' && e.state !== 'stagger') {
      const maxPhases = e.family.bossPhases;
      const nextPhase = getBossPhaseForHp(e.hp / Math.max(1, e.maxHp), maxPhases);
      if (nextPhase > e.bossPhase) {
        e.bossPhase = nextPhase;
        e.state = 'phase_shift';
        e.stateTimer = 1.25;
        e.hp = Math.min(e.maxHp, e.hp + Math.round(e.maxHp * 0.12));
        e.rig.telegraphRing.visible = false;
        this.animeVfx.triggerImpact({
          type: 'boss_phase',
          worldPos: e.pos.clone().add(new THREE.Vector3(0, e.family.height * 0.65, 0)),
          dir: new THREE.Vector3(0, 1, 0),
          colorHex: nextPhase === 3 ? 0xf43f5e : e.family.auraColor,
          label: `PHASE ${nextPhase} AWAKENS!`,
          intensity: 1.35,
        });
        this.onBossPhaseShift?.(e, nextPhase);
        return;
      }
    }

    // Stagger / Phase Shift hold
    if (e.state === 'stagger' || e.state === 'phase_shift') {
      if (e.stateTimer <= 0) e.state = 'chase';
      return;
    }

    // Passive training opponent calm until player enters range
    const aggroRadius = e.isTrainingOpponent ? 12.5 : e.isBoss ? 32 : 21;
    const leashRadius = e.isTrainingOpponent ? 18 : 44;
    const distFromHome = Math.hypot(e.pos.x - e.homePos.x, e.pos.z - e.homePos.z);

    if (e.state === 'patrol') {
      e.rig.telegraphRing.visible = false;
      if (distToPlayer < aggroRadius) {
        e.state = 'alert';
        e.stateTimer = 0.45 * e.tierMods.telegraphScale;
      } else {
        this.stepPatrol(e, dt);
      }
      return;
    }

    if (distFromHome > leashRadius && distToPlayer > 18) {
      e.state = 'retreat';
    }

    if (e.state === 'retreat') {
      this.moveEnemyToward(e, e.homePos, dt, e.family.baseSpeed * 1.15);
      if (distFromHome < 3.0) {
        e.state = 'patrol';
        e.hp = Math.min(e.maxHp, e.hp + e.maxHp * 0.25);
      }
      return;
    }

    // Always face player during combat states
    const toPlayerX = playerPos.x - e.pos.x;
    const toPlayerZ = playerPos.z - e.pos.z;
    const faceAngle = Math.atan2(toPlayerX, toPlayerZ);
    this.turnToward(e, faceAngle, dt, 8.5);

    const meleeRange = Math.max(2.1, e.family.scale * 1.85);

    switch (e.state) {
      case 'alert':
        if (e.stateTimer <= 0) {
          e.state = 'chase';
        }
        break;

      case 'chase': {
        // Occasional reactive block or dodge based on difficulty tier!
        if (distToPlayer < meleeRange * 1.5 && Math.random() < e.tierMods.blockChance * dt * 1.4) {
          e.state = 'block';
          e.stateTimer = 0.72;
          break;
        }
        if (distToPlayer < meleeRange * 1.4 && Math.random() < e.tierMods.dodgeChance * dt * 1.4) {
          e.state = 'dodge';
          e.stateTimer = 0.34;
          e.strafeDir = Math.random() > 0.5 ? 1 : -1;
          break;
        }

        // Check supernatural ability cast!
        const readyAbility = this.pickReadyAbility(e, distToPlayer);
        if (readyAbility && e.attackCooldown <= 0.25) {
          e.activeAbility = readyAbility;
          e.state = 'supernatural_cast';
          e.stateTimer = readyAbility.telegraphSec * e.tierMods.telegraphScale;
          e.attackDidFire = false;
          e.rig.telegraphRing.visible = true;
          e.rig.telegraphRing.scale.setScalar(readyAbility.radius * 1.12);
          (e.rig.telegraphRing.material as THREE.MeshBasicMaterial).color.setHex(readyAbility.colorHex);
          break;
        }

        if (distToPlayer <= meleeRange * 1.12) {
          e.state = 'strafe';
          e.stateTimer = 0.45 + Math.random() * 0.6;
          e.strafeDir = Math.random() > 0.5 ? 1 : -1;
        } else {
          // Cached NavMesh pathing: only recalc when timer expired AND player moved >2.8m (saves A* churn!)
          if (e.pathRecalcTimer <= 0 && !e.isTrainingOpponent) {
            const movedSq =
              (playerPos.x - e.lastPathTargetX) * (playerPos.x - e.lastPathTargetX) +
              (playerPos.z - e.lastPathTargetZ) * (playerPos.z - e.lastPathTargetZ);
            if (e.path.length === 0 || movedSq > 7.84) {
              e.path = this.navMesh.findPath(e.pos, playerPos, 180);
              e.lastPathTargetX = playerPos.x;
              e.lastPathTargetZ = playerPos.z;
              e.pathRecalcTimer = 0.95;
            } else {
              e.pathRecalcTimer = 0.45;
            }
          }
          const targetPt = !e.isTrainingOpponent && e.path.length > 0 ? e.path[0] : playerPos;
          if (!e.isTrainingOpponent && e.path.length > 1 && Math.hypot(targetPt.x - e.pos.x, targetPt.z - e.pos.z) < 1.8) {
            e.path.shift();
          }
          const phaseSpeedBoost = e.isBoss && e.bossPhase >= 2 ? 1.18 : 1.0;
          this.moveEnemyToward(e, targetPt, dt, e.family.baseSpeed * e.tierMods.speedMult * phaseSpeedBoost);
        }
        break;
      }

      case 'strafe': {
        const phaseBoost = e.isBoss && e.bossPhase >= 2 ? 1.15 : 1.0;
        const spd = e.family.baseSpeed * 0.72 * e.tierMods.speedMult * phaseBoost;
        const perpX = (toPlayerZ / Math.max(0.1, distToPlayer)) * e.strafeDir;
        const perpZ = (-toPlayerX / Math.max(0.1, distToPlayer)) * e.strafeDir;
        e.pos.x += perpX * spd * dt;
        e.pos.z += perpZ * spd * dt;
        // Keep comfortable melee spacing
        if (distToPlayer > meleeRange * 1.35) {
          e.pos.x += (toPlayerX / distToPlayer) * spd * dt;
          e.pos.z += (toPlayerZ / distToPlayer) * spd * dt;
        } else if (distToPlayer < meleeRange * 0.72) {
          e.pos.x -= (toPlayerX / distToPlayer) * spd * 0.7 * dt;
          e.pos.z -= (toPlayerZ / distToPlayer) * spd * 0.7 * dt;
        }

        const readyAbility = this.pickReadyAbility(e, distToPlayer);
        if (readyAbility && e.attackCooldown <= 0) {
          e.activeAbility = readyAbility;
          e.state = 'supernatural_cast';
          e.stateTimer = readyAbility.telegraphSec * e.tierMods.telegraphScale;
          e.attackDidFire = false;
          e.rig.telegraphRing.visible = true;
          e.rig.telegraphRing.scale.setScalar(readyAbility.radius * 1.12);
          (e.rig.telegraphRing.material as THREE.MeshBasicMaterial).color.setHex(readyAbility.colorHex);
        } else if (e.stateTimer <= 0 && e.attackCooldown <= 0) {
          e.state = 'telegraph';
          e.stateTimer = 0.44 * e.tierMods.telegraphScale;
          e.attackDidFire = false;
          e.rig.telegraphRing.visible = true;
          e.rig.telegraphRing.scale.setScalar(meleeRange * 1.15);
          (e.rig.telegraphRing.material as THREE.MeshBasicMaterial).color.setHex(0xf97316);
        } else if (e.stateTimer <= 0) {
          e.state = 'chase';
        }
        break;
      }

      case 'telegraph': {
        // Expand telegraph ring smoothly so player can read & parry/dodge cleanly!
        const teleMat = e.rig.telegraphRing.material as THREE.MeshBasicMaterial;
        teleMat.opacity = 0.45 + Math.sin(elapsedTime * 26) * 0.25;
        if (e.stateTimer <= 0) {
          e.rig.telegraphRing.visible = false;
          e.state = 'attack';
          e.stateTimer = 0.24;
          e.attackDidFire = false;
        }
        break;
      }

      case 'attack': {
        if (!e.attackDidFire) {
          e.attackDidFire = true;
          // Lunge slightly forward
          e.vel.x += Math.sin(e.facingYaw) * 5.2;
          e.vel.z += Math.cos(e.facingYaw) * 5.2;
          this.animeVfx.emitter.emitBurst(
            'slash_crescent',
            e.pos.clone().add(new THREE.Vector3(Math.sin(e.facingYaw) * 1.1, e.family.height * 0.6, Math.cos(e.facingYaw) * 1.1)),
            new THREE.Vector3(Math.sin(e.facingYaw), 0, Math.cos(e.facingYaw)),
            e.family.accentColor,
            e.family.scale * 1.1
          );
          // Hit check against player
          if (distToPlayer <= meleeRange * 1.28) {
            const dmg = Math.round(e.family.baseDamage * e.tierMods.damageMult * (e.isBoss && e.bossPhase >= 2 ? 1.2 : 1));
            const atkDir = new THREE.Vector3(toPlayerX, 0, toPlayerZ).normalize();
            this.onPlayerDamaged?.(dmg, e.pos.clone(), atkDir, 22, e.family.name);
          }
        }
        if (e.stateTimer <= 0) {
          e.state = 'recover';
          e.stateTimer = 0.52;
          e.attackCooldown = (1.15 + Math.random() * 0.9) * e.tierMods.cooldownMult;
        }
        break;
      }

      case 'supernatural_cast': {
        const teleMat = e.rig.telegraphRing.material as THREE.MeshBasicMaterial;
        teleMat.opacity = 0.5 + Math.sin(elapsedTime * 28) * 0.3;
        if (e.stateTimer <= 0 && e.activeAbility) {
          e.rig.telegraphRing.visible = false;
          this.executeSupernaturalAbility(e, e.activeAbility, playerPos, distToPlayer);
          e.abilityCooldowns[e.activeAbility.id] =
            e.activeAbility.cooldownSec * e.tierMods.cooldownMult * (e.isBoss && e.bossPhase === 3 ? 0.72 : 1.0);
          e.activeAbility = null;
          e.state = 'recover';
          e.stateTimer = 0.58;
          e.attackCooldown = 0.9 * e.tierMods.cooldownMult;
        }
        break;
      }

      case 'block':
        if (e.stateTimer <= 0) e.state = 'chase';
        break;

      case 'dodge':
        e.pos.x += (toPlayerZ / Math.max(0.1, distToPlayer)) * e.strafeDir * 7.5 * dt;
        e.pos.z += (-toPlayerX / Math.max(0.1, distToPlayer)) * e.strafeDir * 7.5 * dt;
        if (e.stateTimer <= 0) e.state = 'chase';
        break;

      case 'recover':
        if (e.stateTimer <= 0) e.state = 'chase';
        break;
    }

    void playerYaw;
  }

  private executeSupernaturalAbility(
    e: ActiveMonsterAgent,
    ab: SupernaturalAbilityDef,
    playerPos: THREE.Vector3,
    distToPlayer: number
  ): void {
    const dmg = Math.round(ab.damage * e.tierMods.damageMult * (e.isBoss && e.bossPhase >= 2 ? 1.22 : 1));
    const centerPos = e.pos.clone().add(new THREE.Vector3(0, 0.5, 0));

    if (ab.kind === 'dash_strike') {
      const dir = new THREE.Vector3(Math.sin(e.facingYaw), 0, Math.cos(e.facingYaw));
      this.animeVfx.emitter.emitBurst('slash_crescent', centerPos, dir, ab.colorHex, 1.5);
      e.vel.x += dir.x * 15.5;
      e.vel.z += dir.z * 15.5;
      if (distToPlayer <= ab.range * 0.72) {
        const atkDir = playerPos.clone().sub(e.pos).setY(0).normalize();
        this.onPlayerDamaged?.(dmg, e.pos.clone(), atkDir, 30, `${e.family.name} · ${ab.name}`);
      }
    } else if (ab.kind === 'aoe_ring' || ab.kind === 'summon_pulse') {
      this.animeVfx.triggerImpact({
        type: 'heavy_hit',
        worldPos: centerPos,
        dir: new THREE.Vector3(0, 1, 0),
        colorHex: ab.colorHex,
        label: ab.name.toUpperCase(),
        intensity: 1.15,
      });
      if (distToPlayer <= ab.radius * 1.1) {
        const atkDir = playerPos.clone().sub(e.pos).setY(0).normalize();
        this.onPlayerDamaged?.(dmg, e.pos.clone(), atkDir, 34, `${e.family.name} · ${ab.name}`);
      }
      if (ab.kind === 'summon_pulse') {
        this.spawnProjectileVolley(e, playerPos, ab.colorHex, dmg, 5, ab.range * 1.25);
      }
    } else if (ab.kind === 'projectile_fan') {
      this.animeVfx.emitter.emitBurst('spirit_nova', centerPos, new THREE.Vector3(0, 1, 0), ab.colorHex, 1.0);
      this.spawnProjectileVolley(e, playerPos, ab.colorHex, dmg, 3, ab.range);
    } else if (ab.kind === 'blink_strike') {
      // Anime blink right beside player's flank!
      const side = Math.random() > 0.5 ? 1 : -1;
      const flankX = playerPos.x + Math.cos(e.facingYaw) * 3.2 * side;
      const flankZ = playerPos.z - Math.sin(e.facingYaw) * 3.2 * side;
      this.animeVfx.emitter.emitBurst('spirit_nova', centerPos, new THREE.Vector3(0, 1, 0), ab.colorHex, 1.0);
      e.pos.x = flankX;
      e.pos.z = flankZ;
      e.pos.y = getDriveHeight(flankX, flankZ);
      this.animeVfx.emitter.emitBurst('parry_clash', e.pos.clone().add(new THREE.Vector3(0, 1, 0)), new THREE.Vector3(0, 1, 0), ab.colorHex, 1.2);
      if (distToPlayer <= ab.range * 1.15) {
        const atkDir = playerPos.clone().sub(e.pos).setY(0).normalize();
        this.onPlayerDamaged?.(dmg, e.pos.clone(), atkDir, 26, `${e.family.name} · ${ab.name}`);
      }
    } else if (ab.kind === 'buff_shield') {
      e.shieldTimer = 4.2;
      e.hp = Math.min(e.maxHp, e.hp + Math.round(e.maxHp * 0.1));
      this.animeVfx.emitter.emitBurst('spirit_nova', centerPos, new THREE.Vector3(0, 1, 0), ab.colorHex, 1.2);
      if (distToPlayer <= ab.radius) {
        const atkDir = playerPos.clone().sub(e.pos).setY(0).normalize();
        this.onPlayerDamaged?.(Math.round(dmg * 0.7), e.pos.clone(), atkDir, 20, `${e.family.name} · ${ab.name}`);
      }
    }
  }

  private spawnProjectileVolley(
    e: ActiveMonsterAgent,
    playerPos: THREE.Vector3,
    colorHex: number,
    damage: number,
    count: number,
    range: number
  ): void {
    let mat = this.projMatCache.get(colorHex);
    if (!mat) {
      mat = new THREE.MeshBasicMaterial({ color: colorHex });
      this.projMatCache.set(colorHex, mat);
    }
    const origin = e.pos.clone();
    origin.y += e.family.height * 0.6;
    const baseDir = playerPos.clone().sub(origin);
    baseDir.y = 0;
    if (baseDir.lengthSq() < 0.01) baseDir.set(0, 0, 1);
    baseDir.normalize();
    const baseAngle = Math.atan2(baseDir.x, baseDir.z);
    const speed = 16.5;

    for (let i = 0; i < count; i++) {
      const spread = (i - (count - 1) * 0.5) * 0.22;
      const ang = baseAngle + spread;
      const vx = Math.sin(ang);
      const vz = Math.cos(ang);
      // Reuse pooled projectile meshes (zero per-volley allocation leak!)
      let mesh = this.projectilePool.pop();
      if (!mesh) {
        mesh = new THREE.Mesh(this.projGeo, mat);
      } else {
        mesh.material = mat;
        mesh.visible = true;
        mesh.scale.set(1, 1, 1);
      }
      mesh.position.copy(origin);
      mesh.rotation.set(0, 0, 0);
      if (!mesh.parent) this.root.add(mesh);
      this.projectiles.push({
        mesh,
        pos: origin.clone(),
        vel: new THREE.Vector3(vx * speed, 0, vz * speed),
        life: Math.max(0.8, range / speed),
        damage: Math.round(damage * 0.82),
        radius: 1.15,
        colorHex,
        ownerId: e.id,
      });
    }
  }

  private updateProjectiles(dt: number, playerPos: THREE.Vector3): void {
    const pCenter = playerPos.clone();
    pCenter.y += 1.0;
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      p.pos.addScaledVector(p.vel, dt);
      p.mesh.position.copy(p.pos);
      p.mesh.rotation.y += dt * 8;
      p.mesh.rotation.x += dt * 5;

      let remove = p.life <= 0;
      if (!remove && p.pos.distanceTo(pCenter) <= p.radius) {
        remove = true;
        const dir = p.vel.clone().setY(0).normalize();
        this.onPlayerDamaged?.(p.damage, p.pos.clone().addScaledVector(dir, -1.2), dir, 16, 'Supernatural Bolt');
        this.animeVfx.emitter.emitBurst('spark_burst', p.pos, dir, p.colorHex, 1.1);
      }
      if (remove) {
        p.mesh.visible = false;
        if (this.projectilePool.length < 24) {
          this.projectilePool.push(p.mesh);
        } else {
          this.root.remove(p.mesh);
        }
        this.projectiles.splice(i, 1);
      }
    }
  }

  private pickReadyAbility(e: ActiveMonsterAgent, distToPlayer: number): SupernaturalAbilityDef | null {
    for (const ab of e.family.abilities) {
      if (ab.unlockPhase > e.bossPhase) continue;
      if ((e.abilityCooldowns[ab.id] ?? 0) > 0) continue;
      if (distToPlayer <= ab.range * 1.15) return ab;
    }
    return null;
  }

  private stepPatrol(e: ActiveMonsterAgent, dt: number): void {
    const distToPatrol = Math.hypot(e.patrolTarget.x - e.pos.x, e.patrolTarget.z - e.pos.z);
    if (distToPatrol < 1.6 || e.stateTimer <= 0) {
      const ang = Math.random() * Math.PI * 2;
      const rad = 3.5 + Math.random() * 6.5;
      e.patrolTarget.set(
        e.homePos.x + Math.cos(ang) * rad,
        e.homePos.y,
        e.homePos.z + Math.sin(ang) * rad
      );
      e.stateTimer = 3.2 + Math.random() * 3.5;
    } else {
      this.moveEnemyToward(e, e.patrolTarget, dt, e.family.baseSpeed * 0.36);
    }
  }

  private moveEnemyToward(e: ActiveMonsterAgent, target: { x: number; z: number }, dt: number, speed: number): void {
    const dx = target.x - e.pos.x;
    const dz = target.z - e.pos.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.2) return;
    e.pos.x += (dx / dist) * speed * dt;
    e.pos.z += (dz / dist) * speed * dt;
    this.turnToward(e, Math.atan2(dx, dz), dt, 6.5);
  }

  private turnToward(e: ActiveMonsterAgent, targetYaw: number, dt: number, rate: number): void {
    let diff = targetYaw - e.facingYaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    e.facingYaw += diff * Math.min(1, dt * rate);
  }

  private animateEnemyVisual(e: ActiveMonsterAgent, dt: number, elapsedTime: number, fullDetail = true): void {
    e.animLodAccum = 0;
    e.animPhase += dt * (e.state === 'chase' || e.state === 'dodge' ? 8.5 : 3.2);
    e.rig.root.position.copy(e.pos);
    e.rig.root.rotation.y = e.facingYaw;

    const floaty = e.family.id === 'lumen_wisp' || e.family.id === 'moonveil_phantom';
    const bob = floaty ? Math.sin(elapsedTime * 3.4 + e.animPhase) * 0.22 + 0.18 : Math.abs(Math.sin(e.animPhase)) * 0.08;
    e.rig.bodyPivot.position.y = bob;

    if (!fullDetail && !e.isBoss && e.hitFlashTimer <= 0) {
      // Simplified mid-range animation LOD — skip expensive per-material emissive color loops
      return;
    }

    // Windup lean / strike lunge / hit flash / boss phase glow
    if (e.state === 'telegraph' || e.state === 'supernatural_cast') {
      e.rig.bodyPivot.rotation.x = -0.22;
      e.rig.bodyPivot.position.y += Math.sin(elapsedTime * 26) * 0.05;
    } else if (e.state === 'attack') {
      e.rig.bodyPivot.rotation.x = 0.34;
    } else if (e.state === 'stagger') {
      e.rig.bodyPivot.rotation.z = Math.sin(elapsedTime * 30) * 0.16;
      e.rig.bodyPivot.rotation.x = 0;
    } else {
      e.rig.bodyPivot.rotation.z = 0;
      e.rig.bodyPivot.rotation.x *= Math.max(0, 1 - dt * 8);
    }

    // Rotate boss crown & elemental aura ring
    if (e.isBoss) {
      e.rig.bossCrown.rotation.y += dt * (1.8 + e.bossPhase * 0.6);
      const phaseScale = 1 + (e.bossPhase - 1) * 0.22;
      e.rig.auraRing.scale.setScalar((2.2 * e.family.scale) * phaseScale + Math.sin(elapsedTime * 4) * 0.12);
    } else {
      e.rig.auraRing.rotation.z += dt * 0.8;
    }

    // Crisp non-graphic hit emissive flash
    for (const [mat, baseCol] of e.rig.baseEmissive.entries()) {
      const baseInt = e.rig.baseEmissiveIntensity.get(mat) ?? 0.2;
      if (e.hitFlashTimer > 0) {
        mat.emissive.setHex(0xffffff);
        mat.emissiveIntensity = 2.4;
      } else if (e.state === 'phase_shift' || e.shieldTimer > 0) {
        mat.emissive.setHex(e.family.auraColor);
        mat.emissiveIntensity = 2.1 + Math.sin(elapsedTime * 18) * 0.4;
      } else {
        mat.emissive.copy(baseCol);
        mat.emissiveIntensity = baseInt + (e.isBoss ? (e.bossPhase - 1) * 0.35 : 0);
      }
    }
  }

  private qualityCfg = {
    viewDistance: 320,
    aiTickHz: 15,
    shadowEnabled: true,
    animationLodDistance: 90,
    densityScale: 1.0,
  };

  public setQualityConfig(cfg: Partial<{
    viewDistance: number;
    aiTickHz: number;
    shadowEnabled: boolean;
    animationLodDistance: number;
    densityScale: number;
  }>): void {
    this.qualityCfg = { ...this.qualityCfg, ...cfg };
    for (const e of this.enemies) {
      e.rig.root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) m.castShadow = this.qualityCfg.shadowEnabled && !e.isTrainingDummy;
      });
    }
  }

  public dispose(): void {
    this.stopInvasion();
    this.stopTrainingSession();
    for (const e of this.enemies) e.rig.dispose();
    this.enemies = [];
    for (const p of this.projectiles) this.root.remove(p.mesh);
    this.projectiles = [];
    for (const pm of this.projectilePool) this.root.remove(pm);
    this.projectilePool = [];
    this.projGeo.dispose();
    for (const m of this.projMatCache.values()) m.dispose();
    this.projMatCache.clear();
    disposeObject3D(this.arenaGroup, { disposeGeometries: true, disposeMaterials: true });
    disposeObject3D(this.shrineMarkers, { disposeGeometries: true, disposeMaterials: true });
  }
}
