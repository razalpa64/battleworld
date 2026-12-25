import * as THREE from 'three';
import { AnimeVfxManager } from '../combat/animeVfxManager';
import { EnemyCombatAISystem } from '../combat/enemyAI';
import { TrainingOpponentPreset, TRAINING_ARENA_CENTER, TRAINING_OPPONENT_PRESETS } from './worldEncounters';
import { MeleeWeaponId } from './meleeEquipment';

export interface TrainingSessionStats {
  active: boolean;
  presetId: string;
  presetName: string;
  elapsedSec: number;
  totalDamageDealt: number;
  hitsLanded: number;
  highestCombo: number;
  parriesPerformed: number;
  dodgesPerformed: number;
  opponentsDefeated: number;
  equippedWeaponId: MeleeWeaponId;
  dps: number;
}

export type TrainingHitKind = 'light' | 'heavy' | 'special' | 'parry' | 'dodge';

/**
 * Interactive Combat Training Arena Controller.
 * Allows players to spar against any of 6 configurable training modes (Stationary Dummy,
 * Easy/Medium Sparring, Vanguard Hard, Automaton Boss, Target Gallery) at the Solara Combat Training Arena.
 */
export class TrainingArenaController {
  public stats: TrainingSessionStats = {
    active: false,
    presetId: 'static_dummy',
    presetName: 'Stationary Practice Dummy',
    elapsedSec: 0,
    totalDamageDealt: 0,
    hitsLanded: 0,
    highestCombo: 0,
    parriesPerformed: 0,
    dodgesPerformed: 0,
    opponentsDefeated: 0,
    equippedWeaponId: 'bare_fists',
    dps: 0,
  };

  private originPos = new THREE.Vector3(TRAINING_ARENA_CENTER.x, 3, TRAINING_ARENA_CENTER.z);
  private originHeading = TRAINING_ARENA_CENTER.heading;
  private comboResetTimer = 0;
  private currentCombo = 0;

  public getPresets(): TrainingOpponentPreset[] {
    return TRAINING_OPPONENT_PRESETS;
  }

  public isNearArena(playerPos: THREE.Vector3, radius = 18): boolean {
    const dx = playerPos.x - TRAINING_ARENA_CENTER.x;
    const dz = playerPos.z - TRAINING_ARENA_CENTER.z;
    return dx * dx + dz * dz <= radius * radius;
  }

  public startSession(
    presetId: string,
    playerPos: THREE.Vector3,
    playerHeading: number,
    enemyAI: EnemyCombatAISystem,
    animeVfx: AnimeVfxManager,
    teleportToArena = true
  ): TrainingOpponentPreset {
    const preset =
      TRAINING_OPPONENT_PRESETS.find((p) => p.id === presetId) ?? TRAINING_OPPONENT_PRESETS[0];
    this.originPos.copy(
      teleportToArena
        ? new THREE.Vector3(TRAINING_ARENA_CENTER.x, playerPos.y, TRAINING_ARENA_CENTER.z)
        : playerPos
    );
    this.originHeading = teleportToArena ? TRAINING_ARENA_CENTER.heading : playerHeading;

    this.stats = {
      active: true,
      presetId: preset.id,
      presetName: preset.name,
      elapsedSec: 0,
      totalDamageDealt: 0,
      hitsLanded: 0,
      highestCombo: 0,
      parriesPerformed: 0,
      dodgesPerformed: 0,
      opponentsDefeated: 0,
      equippedWeaponId: this.stats.equippedWeaponId,
      dps: 0,
    };
    this.currentCombo = 0;
    this.comboResetTimer = 0;

    enemyAI.startTrainingSession(preset.id);
    animeVfx.triggerImpact({
      type: 'special_skill',
      worldPos: this.originPos.clone().add(new THREE.Vector3(0, 1.2, 0)),
      dir: new THREE.Vector3(0, 1, 0),
      colorHex: 0x00e5ff,
      label: `ARENA: ${preset.name}`,
      intensity: 0.8,
    });
    return preset;
  }

  public endSession(enemyAI: EnemyCombatAISystem): void {
    if (!this.stats.active) return;
    this.stats.active = false;
    enemyAI.stopTrainingSession();
  }

  public setEquippedTrainingWeapon(weaponId: MeleeWeaponId): void {
    this.stats.equippedWeaponId = weaponId;
  }

  public recordCombatEvent(kind: TrainingHitKind, amount: number): void {
    if (!this.stats.active) return;
    if (kind === 'parry') {
      this.stats.parriesPerformed++;
      return;
    }
    if (kind === 'dodge') {
      this.stats.dodgesPerformed++;
      return;
    }
    if (amount > 0) {
      this.stats.totalDamageDealt += amount;
      this.stats.hitsLanded++;
      this.currentCombo++;
      this.comboResetTimer = 2.4;
      if (this.currentCombo > this.stats.highestCombo) {
        this.stats.highestCombo = this.currentCombo;
      }
    }
  }

  public recordOpponentDefeated(): void {
    if (!this.stats.active) return;
    this.stats.opponentsDefeated++;
  }

  public getTeleportTarget(): { pos: THREE.Vector3; heading: number } {
    return { pos: this.originPos.clone(), heading: this.originHeading };
  }

  public update(dt: number): void {
    if (!this.stats.active) return;
    this.stats.elapsedSec += dt;
    if (this.comboResetTimer > 0) {
      this.comboResetTimer = Math.max(0, this.comboResetTimer - dt);
      if (this.comboResetTimer <= 0) this.currentCombo = 0;
    }
    this.stats.dps = this.stats.elapsedSec > 0.5 ? this.stats.totalDamageDealt / this.stats.elapsedSec : 0;
  }
}
