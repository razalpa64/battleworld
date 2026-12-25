import * as THREE from 'three';
import { MeleeWeaponDef } from '../rpg/meleeEquipment';
import { DerivedCombatStats } from '../rpg/progression';

export type MeleeState =
  | 'idle'
  | 'strafe'
  | 'walk'
  | 'jog'
  | 'sprint'
  | 'jump'
  | 'light_attack_1'
  | 'light_attack_2'
  | 'light_attack_3'
  | 'heavy_attack'
  | 'air_attack'
  | 'special_skill'
  | 'block'
  | 'parry'
  | 'dodge_dash'
  | 'hitstun'
  | 'launch'
  | 'knockback'
  | 'victory_pose'
  | 'ko';

export type BufferedCombatAction = 'light' | 'heavy' | 'special' | 'dodge' | 'parry';

export interface CombatInputFrame {
  moveX: number; // -1..1 (+1 = screen right)
  moveZ: number; // -1..1 (+1 = forward)
  sprint: boolean;
  jump: boolean;
  lightPressed: boolean;
  lightHeld: boolean;
  heavyPressed: boolean;
  specialPressed: boolean;
  blockHeld: boolean;
  dodgePressed: boolean;
  cameraYaw: number;
}

export interface MeleeStrikeEvent {
  kind: 'light' | 'heavy' | 'finisher' | 'air' | 'special';
  comboStep: number;
  damage: number;
  poiseDamage: number;
  reach: number;
  cleaveCos: number;
  knockback: number;
  launchPower: number;
  isCrit: boolean;
  forwardLunge: number;
  isArcaneNova: boolean;
  isBladeTempest: boolean;
}

export interface MeleeActionFxEvent {
  kind: 'dodge_start' | 'parry_window' | 'special_cast' | 'block_start' | 'guard_break_player';
  dirX: number;
  dirZ: number;
}

interface QueuedInput {
  action: BufferedCombatAction;
  ttl: number;
}

/**
 * Anime Action Hand-to-Hand Combat & Explicit Animation State Machine.
 * Features:
 * - Explicit animation state machine (19 states)
 * - Responsive 220ms input buffering queue (chains light -> light -> finisher -> dodge/parry seamlessly)
 * - Hit-confirm active frames, forward lunge impulses, aerial launch & air attacks
 * - Timed Perfect Parry window, i-frame anime Dodge Dash, Spirit Special Art with cooldown
 * - Combo counter & letter grade (D -> C -> B -> A -> S -> SS)
 */
export class MeleeCombatStateMachine {
  public state: MeleeState = 'idle';
  public stateTimer = 0;
  public stateDuration = 0;
  public animClipName = 'idle-a';
  public animSpeedScale = 1.0;

  // Combat resources & live state
  public hp = 175;
  public maxHp = 175;
  public stamina = 140;
  public maxStamina = 140;
  public spirit = 115;
  public maxSpirit = 115;
  public poise = 45;
  public maxPoise = 45;

  // Combat timers
  public isBlocking = false;
  public parryWindowTimer = 0;
  public parryCooldownTimer = 0;
  public invulnTimer = 0;
  public specialCooldown = 0;
  public hitFlashTimer = 0;
  public counterEmpoweredTimer = 0;
  public comboCount = 0;
  public comboDisplayTimer = 0;
  public comboRank: 'D' | 'C' | 'B' | 'A' | 'S' | 'SS' = 'D';
  public lastMoveLabel = 'READY';

  // Movement & physics impulses applied back to playerController
  public impulseVel = new THREE.Vector3();
  public dodgeDir = new THREE.Vector3(0, 0, 1);
  public isDodgeActive = false;
  public attackFacingYaw = 0;

  // Input buffer queue
  private inputQueue: QueuedInput[] = [];
  private attackHitEmitted = false;
  private nextComboStep = 0; // 0 -> 1 -> 2 -> 3

  // Telemetry
  public perfectParriesCount = 0;
  public dodgesCount = 0;
  public peakCombo = 0;
  public totalMeleeDamage = 0;

  private onStrike?: (ev: MeleeStrikeEvent) => void;
  private onActionFx?: (ev: MeleeActionFxEvent) => void;

  constructor(stats: DerivedCombatStats) {
    this.applyStats(stats, true);
  }

  public setCallbacks(
    onStrike: (ev: MeleeStrikeEvent) => void,
    onActionFx: (ev: MeleeActionFxEvent) => void
  ): void {
    this.onStrike = onStrike;
    this.onActionFx = onActionFx;
  }

  public applyStats(stats: DerivedCombatStats, refill = false): void {
    const hpDelta = stats.maxHp - this.maxHp;
    this.maxHp = stats.maxHp;
    this.maxStamina = stats.maxStamina;
    this.maxSpirit = stats.maxSpirit;
    this.maxPoise = stats.guardPoise;
    if (refill) {
      this.hp = this.maxHp;
      this.stamina = this.maxStamina;
      this.spirit = this.maxSpirit;
      this.poise = this.maxPoise;
    } else {
      this.hp = Math.min(this.maxHp, Math.max(1, this.hp + Math.max(0, hpDelta)));
      this.stamina = Math.min(this.maxStamina, this.stamina);
      this.spirit = Math.min(this.maxSpirit, this.spirit);
      this.poise = this.maxPoise;
    }
  }

  public restoreAll(): void {
    this.hp = this.maxHp;
    this.stamina = this.maxStamina;
    this.spirit = this.maxSpirit;
    this.poise = this.maxPoise;
    this.setState('idle', 0, 'idle-a');
  }

  public isAttacking(): boolean {
    return (
      this.state === 'light_attack_1' ||
      this.state === 'light_attack_2' ||
      this.state === 'light_attack_3' ||
      this.state === 'heavy_attack' ||
      this.state === 'air_attack' ||
      this.state === 'special_skill'
    );
  }

  public isDodgeInvulnerable(): boolean {
    return this.isDodgeActive || this.invulnTimer > 0;
  }

  public canActFreely(): boolean {
    return (
      this.state === 'idle' ||
      this.state === 'strafe' ||
      this.state === 'walk' ||
      this.state === 'jog' ||
      this.state === 'sprint' ||
      this.state === 'jump' ||
      this.state === 'block' ||
      this.state === 'parry'
    );
  }

  public registerComboHit(damage: number, killBonus = false): void {
    this.comboCount += killBonus ? 2 : 1;
    if (this.comboCount > this.peakCombo) this.peakCombo = this.comboCount;
    this.totalMeleeDamage += Math.round(damage);
    this.comboDisplayTimer = 3.4;
    if (this.comboCount >= 14) this.comboRank = 'SS';
    else if (this.comboCount >= 10) this.comboRank = 'S';
    else if (this.comboCount >= 7) this.comboRank = 'A';
    else if (this.comboCount >= 4) this.comboRank = 'B';
    else if (this.comboCount >= 2) this.comboRank = 'C';
    else this.comboRank = 'D';
  }

  /**
   * Evaluates incoming enemy damage against Dodge i-frames, Perfect Parry, and Guard.
   */
  public receiveIncomingDamage(
    rawDamage: number,
    attackerPos: THREE.Vector3,
    attackerFacingDir: THREE.Vector3,
    poiseDamage: number,
    stats: DerivedCombatStats
  ): {
    outcome: 'dodged' | 'perfect_parry' | 'blocked' | 'hit' | 'ko';
    damageTaken: number;
    counterBonus: boolean;
  } {
    if (this.state === 'ko') return { outcome: 'hit', damageTaken: 0, counterBonus: false };

    if (this.isDodgeInvulnerable()) {
      return { outcome: 'dodged', damageTaken: 0, counterBonus: false };
    }

    // Check facing alignment for block / parry (within ~115 deg cone in front of player)
    const fwdX = Math.sin(this.attackFacingYaw);
    const fwdZ = Math.cos(this.attackFacingYaw);
    const toAtkX = attackerPos.x - (attackerPos.x - fwdX); // dot against incoming vector from attacker
    void toAtkX;
    // Compute dot from player's position passed via attackerFacingDir (pointing from attacker toward player)
    const facingDot = fwdX * -attackerFacingDir.x + fwdZ * -attackerFacingDir.z;
    const facingAttacker = facingDot > 0.15 || this.parryWindowTimer > 0;

    // 1. Timed Perfect Parry!
    if (this.parryWindowTimer > 0 && facingAttacker) {
      this.parryWindowTimer = 0;
      this.parryCooldownTimer = 0.45;
      this.perfectParriesCount++;
      this.counterEmpoweredTimer = stats.hasPerfectCounter ? 4.2 : 2.6;
      this.spirit = Math.min(this.maxSpirit, this.spirit + 26);
      this.stamina = Math.min(this.maxStamina, this.stamina + 22);
      this.setState('parry', 0.24, 'punch-cross');
      return { outcome: 'perfect_parry', damageTaken: 0, counterBonus: true };
    }

    // 2. Active Guard Block (consumes stamina, mitigates 78% damage)
    if (this.isBlocking && this.stamina >= 16 && facingAttacker) {
      this.stamina = Math.max(0, this.stamina - 16 - poiseDamage * 0.3);
      const chip = Math.max(1, Math.round((rawDamage - stats.defense * 0.5) * 0.22));
      this.hp = Math.max(1, this.hp - chip);
      this.poise = Math.max(0, this.poise - poiseDamage * 0.4);
      if (this.stamina <= 4) {
        this.isBlocking = false;
        this.setState('hitstun', 0.45, 'idle-a');
        this.onActionFx?.({ kind: 'guard_break_player', dirX: -attackerFacingDir.x, dirZ: -attackerFacingDir.z });
      }
      return { outcome: 'blocked', damageTaken: chip, counterBonus: false };
    }

    // 3. Direct Hit -> Defense mitigation, Hitstun / Knockback / KO
    const mitigation = Math.max(0.25, 1 - stats.defense * 0.018);
    const dmg = Math.max(2, Math.round(rawDamage * mitigation));
    this.hp = Math.max(0, this.hp - dmg);
    this.hitFlashTimer = 0.24;
    this.poise = Math.max(0, this.poise - poiseDamage);
    this.comboCount = 0;
    this.comboDisplayTimer = 0;

    this.impulseVel.set(-attackerFacingDir.x * 6.5, 0, -attackerFacingDir.z * 6.5);
    if (this.hp <= 0) {
      this.setState('ko', 1.5, 'idle-a');
      return { outcome: 'ko', damageTaken: dmg, counterBonus: false };
    }
    if (poiseDamage >= 34 && this.poise <= 0) {
      this.poise = this.maxPoise;
      this.setState('knockback', 0.42, 'idle-a');
    } else {
      this.setState('hitstun', 0.25, 'idle-a');
    }
    return { outcome: 'hit', damageTaken: dmg, counterBonus: false };
  }

  public queueAction(action: BufferedCombatAction): void {
    if (this.inputQueue.length >= 3) this.inputQueue.shift();
    this.inputQueue.push({ action, ttl: 0.24 });
  }

  public update(
    dt: number,
    input: CombatInputFrame,
    stats: DerivedCombatStats,
    weapon: MeleeWeaponDef,
    playerIsAirborne: boolean
  ): void {
    // 1. Regenerate combat resources smoothly
    if (this.state !== 'ko') {
      const staminaDelay = this.isAttacking() || this.isDodgeActive ? 0.25 : 1.0;
      this.stamina = Math.min(this.maxStamina, this.stamina + stats.staminaRegen * staminaDelay * dt);
      this.spirit = Math.min(this.maxSpirit, this.spirit + stats.spiritRegen * dt);
      this.poise = Math.min(this.maxPoise, this.poise + dt * 12);
    }

    // 2. Decay timers
    if (this.stateTimer > 0) this.stateTimer = Math.max(0, this.stateTimer - dt);
    if (this.parryWindowTimer > 0) this.parryWindowTimer = Math.max(0, this.parryWindowTimer - dt);
    if (this.parryCooldownTimer > 0) this.parryCooldownTimer = Math.max(0, this.parryCooldownTimer - dt);
    if (this.invulnTimer > 0) this.invulnTimer = Math.max(0, this.invulnTimer - dt);
    if (this.specialCooldown > 0) this.specialCooldown = Math.max(0, this.specialCooldown - dt);
    if (this.hitFlashTimer > 0) this.hitFlashTimer = Math.max(0, this.hitFlashTimer - dt);
    if (this.counterEmpoweredTimer > 0) this.counterEmpoweredTimer = Math.max(0, this.counterEmpoweredTimer - dt);
    if (this.comboDisplayTimer > 0) {
      this.comboDisplayTimer = Math.max(0, this.comboDisplayTimer - dt);
      if (this.comboDisplayTimer <= 0) {
        this.comboCount = 0;
        this.comboRank = 'D';
      }
    }
    for (let i = this.inputQueue.length - 1; i >= 0; i--) {
      this.inputQueue[i].ttl -= dt;
      if (this.inputQueue[i].ttl <= 0) this.inputQueue.splice(i, 1);
    }

    // 3. Capture fresh inputs into buffer (zero missed inputs!)
    if (input.dodgePressed) this.queueAction('dodge');
    if (input.specialPressed) this.queueAction('special');
    if (input.heavyPressed) this.queueAction('heavy');
    if (input.lightPressed) this.queueAction('light');

    // 4. Active attack hitbox emission at exact impact frame of state!
    if (this.isAttacking() && !this.attackHitEmitted) {
      const progress = this.stateDuration > 0 ? 1 - this.stateTimer / this.stateDuration : 1;
      const triggerRatio = this.state === 'heavy_attack' ? 0.36 : this.state === 'special_skill' ? 0.34 : 0.28;
      if (progress >= triggerRatio) {
        this.attackHitEmitted = true;
        this.emitMeleeStrike(stats, weapon);
      }
    }

    // 5. Decay impulses
    this.impulseVel.multiplyScalar(Math.max(0, 1 - dt * 7.5));

    // 6. Handle active Dodge Dash movement
    if (this.state === 'dodge_dash') {
      const dashSpeed = 16.5 * Math.max(0.35, this.stateTimer / Math.max(0.05, this.stateDuration));
      this.impulseVel.x = this.dodgeDir.x * dashSpeed;
      this.impulseVel.z = this.dodgeDir.z * dashSpeed;
      if (this.stateTimer <= 0) {
        this.isDodgeActive = false;
        this.setState('idle', 0, 'idle-a');
      }
      return;
    }

    // 7. Handle hitstun / knockback / KO recovery
    if (this.state === 'hitstun' || this.state === 'knockback' || this.state === 'launch') {
      if (this.stateTimer <= 0) this.setState('idle', 0, 'idle-a');
      return;
    }
    if (this.state === 'ko') return;

    // 8. Allow responsive canceling of attack recovery (past 58% progress) into buffered actions!
    const canCancelRecovery =
      this.isAttacking() &&
      this.stateTimer > 0 &&
      (this.stateTimer / Math.max(0.01, this.stateDuration) <= 0.44 || (this.attackHitEmitted && this.stateTimer <= 0.19));

    const stateFinished = !this.isAttacking() || this.stateTimer <= 0 || canCancelRecovery;

    if (stateFinished && this.inputQueue.length > 0) {
      const next = this.inputQueue.shift()!;
      const started = this.tryStartBufferedAction(next.action, input, stats, weapon, playerIsAirborne);
      if (started) return;
    }

    // 9. Continuous light attack held (optional smooth rhythm chaining)
    if (stateFinished && input.lightHeld && !input.blockHeld && this.stamina >= 7) {
      this.startLightAttack(input, stats, weapon, playerIsAirborne);
      return;
    }

    // 10. If active attack finished and nothing buffered, return smoothly to locomotion/guard
    if (this.isAttacking() && this.stateTimer <= 0) {
      this.nextComboStep = 0;
      this.setState('idle', 0, 'idle-a');
    }

    // 11. Guard / Timed Parry
    if (input.blockHeld) {
      if (!this.isBlocking) {
        this.isBlocking = true;
        if (this.parryCooldownTimer <= 0 && this.stamina >= 8) {
          this.parryWindowTimer = 0.22;
          this.parryCooldownTimer = 0.55;
          this.stamina = Math.max(0, this.stamina - 6);
          this.setState('parry', 0.22, 'idle-a');
          this.lastMoveLabel = 'PERFECT GUARD';
          this.onActionFx?.({ kind: 'parry_window', dirX: Math.sin(this.attackFacingYaw), dirZ: Math.cos(this.attackFacingYaw) });
          return;
        }
      }
      if (this.state !== 'parry' || this.stateTimer <= 0) {
        this.setState('block', 0, 'idle-a');
        this.lastMoveLabel = 'GUARD';
      }
      return;
    } else {
      this.isBlocking = false;
    }

    // 12. Locomotion state synchronization
    if (!this.isAttacking()) {
      const moveMag = Math.hypot(input.moveX, input.moveZ);
      if (playerIsAirborne) {
        this.setState('jump', 0, 'jump-2');
        this.animSpeedScale = 1.15;
      } else if (moveMag < 0.08) {
        this.setState('idle', 0, 'idle-a');
        this.animSpeedScale = 1.0;
      } else if (input.sprint) {
        this.setState('sprint', 0, 'jog');
        this.animSpeedScale = 1.42;
      } else if (moveMag > 0.72) {
        this.setState('jog', 0, 'jog');
        this.animSpeedScale = 1.05;
      } else if (moveMag > 0.22) {
        this.setState('walk', 0, 'walk');
        this.animSpeedScale = 1.05;
      } else {
        this.setState('strafe', 0, 'walk');
        this.animSpeedScale = 0.9;
      }
    }
  }

  private tryStartBufferedAction(
    action: BufferedCombatAction,
    input: CombatInputFrame,
    stats: DerivedCombatStats,
    weapon: MeleeWeaponDef,
    playerIsAirborne: boolean
  ): boolean {
    if (action === 'dodge') {
      return this.startDodgeDash(input, stats);
    }
    if (action === 'special') {
      return this.startSpecialSkill(input, stats, weapon);
    }
    if (action === 'heavy') {
      return this.startHeavyAttack(input, stats, weapon);
    }
    if (action === 'light') {
      return this.startLightAttack(input, stats, weapon, playerIsAirborne);
    }
    return false;
  }

  private computeWorldMoveDir(input: CombatInputFrame): { x: number; z: number } {
    const sinY = Math.sin(input.cameraYaw);
    const cosY = Math.cos(input.cameraYaw);
    // Screen Right = (-cosY, +sinY), Forward = (+sinY, +cosY)
    const wx = input.moveX * -cosY + input.moveZ * sinY;
    const wz = input.moveX * sinY + input.moveZ * cosY;
    const len = Math.hypot(wx, wz);
    if (len < 0.08) {
      return { x: Math.sin(this.attackFacingYaw), z: Math.cos(this.attackFacingYaw) };
    }
    return { x: wx / len, z: wz / len };
  }

  private startLightAttack(
    input: CombatInputFrame,
    stats: DerivedCombatStats,
    weapon: MeleeWeaponDef,
    playerIsAirborne: boolean
  ): boolean {
    const cost = 7;
    if (this.stamina < cost) return false;
    this.stamina -= cost;
    this.isBlocking = false;
    this.attackFacingYaw = input.cameraYaw;
    this.attackHitEmitted = false;

    if (playerIsAirborne) {
      const dur = 0.28 / Math.max(0.75, stats.attackSpeedMult);
      this.setState('air_attack', dur, 'kick-roundhouse');
      this.animSpeedScale = 1.55;
      this.lastMoveLabel = 'AERIAL STRIKE';
      this.impulseVel.set(Math.sin(this.attackFacingYaw) * 6.2, 0, Math.cos(this.attackFacingYaw) * 6.2);
      return true;
    }

    const step = (this.nextComboStep % 3) + 1;
    this.nextComboStep = step;
    const speed = Math.max(0.7, stats.attackSpeedMult * weapon.comboSpeedMult);
    if (step === 1) {
      const dur = 0.27 / speed;
      this.setState('light_attack_1', dur, 'punch-cross');
      this.animSpeedScale = 1.45 * speed;
      this.lastMoveLabel = 'LIGHT STRIKE I';
    } else if (step === 2) {
      const dur = 0.29 / speed;
      this.setState('light_attack_2', dur, 'kick-roundhouse');
      this.animSpeedScale = 1.5 * speed;
      this.lastMoveLabel = 'LIGHT STRIKE II';
    } else {
      const dur = 0.37 / speed;
      this.setState('light_attack_3', dur, 'punch-cross');
      this.animSpeedScale = 1.6 * speed;
      this.lastMoveLabel = 'ANIME FINISHER';
    }
    const lunge = step === 3 ? 8.2 : 5.4;
    this.impulseVel.set(Math.sin(this.attackFacingYaw) * lunge, 0, Math.cos(this.attackFacingYaw) * lunge);
    return true;
  }

  private startHeavyAttack(
    input: CombatInputFrame,
    stats: DerivedCombatStats,
    weapon: MeleeWeaponDef
  ): boolean {
    const cost = 18;
    if (this.stamina < cost) return false;
    this.stamina -= cost;
    this.isBlocking = false;
    this.attackFacingYaw = input.cameraYaw;
    this.attackHitEmitted = false;
    this.nextComboStep = 0;

    const dur = 0.48 / Math.max(0.75, stats.attackSpeedMult * (0.7 + weapon.comboSpeedMult * 0.3));
    this.setState('heavy_attack', dur, 'kick-roundhouse');
    this.animSpeedScale = 1.42;
    this.lastMoveLabel = weapon.trailStyle === 'seismic_slam' ? 'SEISMIC SLAM' : 'HEAVY BREAKER';
    this.impulseVel.set(Math.sin(this.attackFacingYaw) * 7.6, 0, Math.cos(this.attackFacingYaw) * 7.6);
    return true;
  }

  private startSpecialSkill(
    input: CombatInputFrame,
    stats: DerivedCombatStats,
    weapon: MeleeWeaponDef
  ): boolean {
    const cost = 28;
    if (this.spirit < cost || this.specialCooldown > 0) return false;
    this.spirit -= cost;
    this.specialCooldown = Math.max(2.2, 5.2 * (1 - stats.cdrPct));
    this.isBlocking = false;
    this.attackFacingYaw = input.cameraYaw;
    this.attackHitEmitted = false;

    const dur = 0.52 / Math.max(0.8, stats.attackSpeedMult);
    this.setState('special_skill', dur, 'backflip');
    this.animSpeedScale = 1.55;
    this.lastMoveLabel = stats.hasArcaneNova ? 'ARCANE NOVA ART' : 'SPIRIT ART BURST';
    this.impulseVel.set(Math.sin(this.attackFacingYaw) * 9.2, 0, Math.cos(this.attackFacingYaw) * 9.2);
    this.onActionFx?.({
      kind: 'special_cast',
      dirX: Math.sin(this.attackFacingYaw),
      dirZ: Math.cos(this.attackFacingYaw),
    });
    void weapon;
    return true;
  }

  private startDodgeDash(input: CombatInputFrame, stats: DerivedCombatStats): boolean {
    const cost = 16;
    if (this.stamina < cost) return false;
    this.stamina -= cost;
    this.isBlocking = false;
    this.attackHitEmitted = true; // allow clean dodge cancel!
    this.nextComboStep = 0;

    const dir = this.computeWorldMoveDir(input);
    this.dodgeDir.set(dir.x, 0, dir.z);
    this.attackFacingYaw = Math.atan2(dir.x, dir.z);
    this.isDodgeActive = true;
    this.invulnTimer = stats.dodgeIFramesSec;
    this.dodgesCount++;
    this.lastMoveLabel = 'PHANTOM DASH';

    const dur = 0.26;
    this.setState('dodge_dash', dur, 'jog');
    this.animSpeedScale = 1.75;
    this.onActionFx?.({ kind: 'dodge_start', dirX: dir.x, dirZ: dir.z });
    return true;
  }

  private emitMeleeStrike(stats: DerivedCombatStats, weapon: MeleeWeaponDef): void {
    const dirX = Math.sin(this.attackFacingYaw);
    const dirZ = Math.cos(this.attackFacingYaw);
    const isCrit = Math.random() < stats.critChance;
    const critFactor = isCrit ? stats.critMult : 1.0;
    const counterBoost = this.counterEmpoweredTimer > 0 ? (stats.hasPerfectCounter ? 1.45 : 1.25) : 1.0;
    if (this.counterEmpoweredTimer > 0) this.counterEmpoweredTimer = 0;

    const lowHpAscended = stats.hasAscendedForm && this.hp < this.maxHp * 0.5 ? 1.25 : 1.0;
    const comboStep = this.state === 'light_attack_1' ? 1 : this.state === 'light_attack_2' ? 2 : this.state === 'light_attack_3' ? 3 : 0;
    const comboScaling = comboStep === 3 && stats.hasDragonFist ? 1.3 : comboStep === 3 ? 1.24 : comboStep === 2 ? 1.12 : 1.0;

    let kind: MeleeStrikeEvent['kind'] = 'light';
    let baseDmg = stats.meleePower * comboScaling;
    let poiseDamage = weapon.poiseDamage + stats.guardPoise * 0.35;
    let reach = weapon.reach + stats.meleeReachBonus;
    let cleaveCos = 0.15;
    let knockback = 4.2;
    let launchPower = 0;

    if (this.state === 'light_attack_3') {
      kind = 'finisher';
      knockback = 8.6;
      poiseDamage *= 1.45;
      if (stats.hasSeismicUppercut) launchPower = 6.2;
    } else if (this.state === 'air_attack') {
      kind = 'air';
      baseDmg *= 1.28;
      poiseDamage *= 1.25;
      knockback = 6.4;
    } else if (this.state === 'heavy_attack') {
      kind = 'heavy';
      baseDmg *= 1.62;
      poiseDamage *= 2.05;
      reach += 0.45;
      cleaveCos = -0.1;
      knockback = 10.6;
      if (stats.hasSeismicUppercut || weapon.trailStyle === 'seismic_slam') launchPower = 7.4;
    } else if (this.state === 'special_skill') {
      kind = 'special';
      baseDmg = stats.skillPower * 1.55 + stats.meleePower * 0.7;
      poiseDamage *= 2.8;
      reach += 2.6;
      cleaveCos = -0.45;
      knockback = 13.5;
      launchPower = 8.2;
    }

    const finalDmg = Math.max(4, Math.round(baseDmg * critFactor * counterBoost * lowHpAscended));
    this.onStrike?.({
      kind,
      comboStep,
      damage: finalDmg,
      poiseDamage: Math.round(poiseDamage),
      reach,
      cleaveCos,
      knockback,
      launchPower,
      isCrit,
      forwardLunge: dirX * 2,
      isArcaneNova: kind === 'special' && stats.hasArcaneNova,
      isBladeTempest: kind === 'heavy' && stats.hasBladeTempest,
    });
    void dirZ;
  }

  private setState(next: MeleeState, duration: number, clip: string): void {
    this.state = next;
    this.stateDuration = duration;
    this.stateTimer = duration;
    this.animClipName = clip;
  }
}
