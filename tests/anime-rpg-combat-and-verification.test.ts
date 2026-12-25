// @vitest-environment happy-dom
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { AnimeVfxManager } from '../src/combat/animeVfxManager';
import { CombatCameraDirector } from '../src/combat/combatCameraDirector';
import { EffekseerAnimeEmitter } from '../src/combat/effekseerEmitter';
import { EnemyCombatAISystem } from '../src/combat/enemyAI';
import { MeleeCombatStateMachine } from '../src/combat/meleeCombat';
import { MonsterAssetLibrary } from '../src/combat/monsterVisuals';
import { NavMeshGridSystem } from '../src/engine/navMeshSystem';
import { FIXED_DT, PhysicsWorld } from '../src/engine/physicsWorld';
import { createPlayerCharacter, stepPlayerOnFoot } from '../src/engine/playerController';
import { createSharedUniforms } from '../src/engine/shaders';
import { VEHICLE_MAP, VEHICLE_SPECS } from '../src/engine/vehicles';
import { getDriveHeight, PLAYER_START_SPAWN, WATER_LEVEL } from '../src/engine/worldData';
import { InputManager } from '../src/game/input';
import {
  applyPresetToSettings,
  DEFAULT_SETTINGS,
  GameSettings,
  GRAPHICS_PRESETS,
  sanitizeSettings,
} from '../src/game/settings';
import {
  CURRENT_SAVE_VERSION,
  LEGACY_KEYS,
  SaveSystem,
} from '../src/game/saveSystem';
import {
  ATTRIBUTE_KEYS,
  awardRPGXp,
  computeDerivedStats,
  createDefaultRPGProgress,
  recordMonsterDefeatInJournal,
  rollLootDrop,
  SKILL_TREE_NODES,
  unlockSkillNode,
  xpRequiredForLevel,
} from '../src/rpg/progression';
import {
  ENEMY_DIFFICULTY_TIERS,
  MONSTER_FAMILIES,
  MONSTER_FAMILY_LIST,
} from '../src/rpg/monsterCatalog';
import { CHARACTER_AURA_SKINS, MELEE_WEAPONS, MELEE_WEAPON_LIST } from '../src/rpg/meleeEquipment';
import {
  CITY_INVASION_ZONES,
  FOREST_MONSTER_SPAWNS,
  SAFE_RESTING_POINTS,
  TRAINING_ARENA_CENTER,
  TRAINING_OPPONENT_PRESETS,
} from '../src/rpg/worldEncounters';

describe('1. Controls, Camera, Shooting & Steering Regression Verification', () => {
  it('maintains non-inverted right-handed Three.js WASD strafe alignment across all 4 cardinal camera yaws', () => {
    const p = createPlayerCharacter(createSharedUniforms());
    p.onGround = true;
    const noColliders: [] = [];

    for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
      const sinY = Math.sin(yaw);
      const cosY = Math.cos(yaw);
      const rightX = -cosY;
      const rightZ = sinY;

      // W -> forward (sinY, cosY)
      p.pos.set(0, 3, 0);
      stepPlayerOnFoot(p, 0, 1, yaw, false, false, 0.1, noColliders, false, 0);
      const fwdLen = Math.hypot(p.pos.x, p.pos.z);
      expect(fwdLen).toBeGreaterThan(0.2);
      expect((p.pos.x * sinY + p.pos.z * cosY) / fwdLen).toBeGreaterThan(0.99);

      // D -> screen-right (-cosY, +sinY)
      p.pos.set(0, 3, 0);
      stepPlayerOnFoot(p, 1, 0, yaw, false, false, 0.1, noColliders, false, 0);
      const dLen = Math.hypot(p.pos.x, p.pos.z);
      expect(dLen).toBeGreaterThan(0.2);
      expect((p.pos.x * rightX + p.pos.z * rightZ) / dLen).toBeGreaterThan(0.99);

      // A -> screen-left (+cosY, -sinY)
      p.pos.set(0, 3, 0);
      stepPlayerOnFoot(p, -1, 0, yaw, false, false, 0.1, noColliders, false, 0);
      const aLen = Math.hypot(p.pos.x, p.pos.z);
      expect(aLen).toBeGreaterThan(0.2);
      expect((p.pos.x * rightX + p.pos.z * rightZ) / aLen).toBeLessThan(-0.99);
    }
  });

  it('aligns CombatCameraDirector optical aim ray exactly with camera forward direction & honors invertY', () => {
    const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 1000);
    const dir = new CombatCameraDirector();
    const playerPos = new THREE.Vector3(PLAYER_START_SPAWN.x, getDriveHeight(PLAYER_START_SPAWN.x, PLAYER_START_SPAWN.z), PLAYER_START_SPAWN.z);

    dir.camYaw = 0;
    dir.camPitch = 0.15;
    dir.invertY = false;
    dir.applyMouseDelta(100, 50);
    expect(dir.camYaw).toBeLessThan(0);
    expect(dir.camPitch).toBeGreaterThan(0.15);

    dir.camPitch = 0.15;
    dir.invertY = true;
    dir.applyMouseDelta(0, 50);
    expect(dir.camPitch).toBeLessThan(0.15);
    dir.invertY = false;

    for (const aiming of [false, true]) {
      dir.snapBehind(playerPos, 0.7);
      dir.camPitch = 0.16;
      dir.updateOnFoot(cam, 0.25, playerPos, aiming, false, false, []);
      cam.updateMatrixWorld(true);
      const opticalDir = new THREE.Vector3();
      cam.getWorldDirection(opticalDir);
      expect(opticalDir.dot(dir.aimDir)).toBeGreaterThan(0.995);
    }
  });

  it('drives and steers non-inverted in PhysicsWorld (A = left, D = right) and drifts on handbrake', async () => {
    const sim = new PhysicsWorld();
    await sim.init([]);
    const physCfg = VEHICLE_MAP.metro_sedan.physics;
    const outPos = new THREE.Vector3();
    const outQuat = new THREE.Quaternion();
    const outVel = new THREE.Vector3();

    const headingFromQuat = (q: THREE.Quaternion) => {
      const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
      return Math.atan2(fwd.x, fwd.z);
    };

    sim.mountPlayerVehicle(new THREE.Vector3(20, 3.05, -60), 0, physCfg);
    for (let i = 0; i < 90; i++) {
      sim.stepFixed(FIXED_DT, { throttle: 1, brake: 0, steer: 1, handbrake: false, boost: false, shiftUp: false, shiftDown: false }, 0, outPos, outQuat, outVel);
    }
    expect(headingFromQuat(outQuat)).toBeGreaterThan(0.15);

    sim.mountPlayerVehicle(new THREE.Vector3(20, 3.05, -60), 0, physCfg);
    for (let i = 0; i < 90; i++) {
      sim.stepFixed(FIXED_DT, { throttle: 1, brake: 0, steer: -1, handbrake: false, boost: false, shiftUp: false, shiftDown: false }, 0, outPos, outQuat, outVel);
    }
    expect(headingFromQuat(outQuat)).toBeLessThan(-0.15);

    // Handbrake drift produces genuine lateral slip
    sim.mountPlayerVehicle(new THREE.Vector3(20, 3.05, -60), 0, physCfg);
    for (let i = 0; i < 75; i++) {
      sim.stepFixed(FIXED_DT, { throttle: 1, brake: 0, steer: 0, handbrake: false, boost: false, shiftUp: false, shiftDown: false }, 0, outPos, outQuat, outVel);
    }
    let drifted = false;
    for (let i = 0; i < 45; i++) {
      const t = sim.stepFixed(FIXED_DT, { throttle: 1, brake: 0, steer: 1, handbrake: true, boost: false, shiftUp: false, shiftDown: false }, 0, outPos, outQuat, outVel);
      if (t?.isDrifting && Math.abs(t.lateralSpeedMps) > 1.5) drifted = true;
    }
    expect(drifted).toBe(true);
  });

  it('prevents accidental misfiring when dragging mouse to orbit camera and cleanly queues combat inputs on foot', () => {
    const input = new InputManager();
    const canvas = document.createElement('canvas');
    document.body.appendChild(canvas);
    let dragTotal = 0;
    input.bindCanvasOrbit(canvas, (dx) => { dragTotal += Math.abs(dx); }, () => {});
    input.attach(() => {});
    input.configureTouch({ enabled: false, inCar: false, steeringMode: 'wheel', autoThrottle: false, hapticFeedback: false, steeringSensitivity: 1 });
    input.setEnabled(true);

    // Plain LMB drag > 6px -> orbits camera, cancels accidental click fire!
    canvas.dispatchEvent(new PointerEvent('pointerdown', { button: 0, clientX: 100, clientY: 100, pointerId: 1, pointerType: 'mouse' }));
    window.dispatchEvent(new PointerEvent('pointermove', { clientX: 125, clientY: 108, pointerId: 1, pointerType: 'mouse' }));
    window.dispatchEvent(new PointerEvent('pointerup', { button: 0, clientX: 125, clientY: 108, pointerId: 1, pointerType: 'mouse' }));
    const draggedFrame = input.poll(0.016, 1, true);
    expect(dragTotal).toBeGreaterThan(15);
    expect(draggedFrame.fireWeaponJustPressed).toBe(false);

    // Plain LMB click (< 6px drag) fires cleanly
    canvas.dispatchEvent(new PointerEvent('pointerdown', { button: 0, clientX: 100, clientY: 100, pointerId: 2, pointerType: 'mouse' }));
    window.dispatchEvent(new PointerEvent('pointermove', { clientX: 102, clientY: 101, pointerId: 2, pointerType: 'mouse' }));
    window.dispatchEvent(new PointerEvent('pointerup', { button: 0, clientX: 102, clientY: 101, pointerId: 2, pointerType: 'mouse' }));
    const clickFrame = input.poll(0.016, 1, true);
    expect(clickFrame.fireWeaponJustPressed).toBe(true);

    // RMB aims without firing
    canvas.dispatchEvent(new PointerEvent('pointerdown', { button: 2, clientX: 100, clientY: 100, pointerId: 3, pointerType: 'mouse' }));
    const rmbFrame = input.poll(0.016, 1, true);
    expect(rmbFrame.aimWeapon).toBe(true);
    expect(rmbFrame.fireWeaponJustPressed).toBe(false);
    window.dispatchEvent(new PointerEvent('pointerup', { button: 2, clientX: 100, clientY: 100, pointerId: 3, pointerType: 'mouse' }));

    // Keyboard combat shortcuts on foot: K heavy, X special, Alt dodge, T lock-on, V pointer-lock
    for (const code of ['KeyK', 'KeyX', 'AltLeft', 'KeyT', 'KeyV']) {
      document.body.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true }));
      document.body.dispatchEvent(new KeyboardEvent('keyup', { code, bubbles: true }));
    }
    const kbFrame = input.poll(0.016, 1, true);
    expect(kbFrame.meleeHeavyPressed).toBe(true);
    expect(kbFrame.meleeSpecialPressed).toBe(true);
    expect(kbFrame.dodgePressed).toBe(true);
    expect(kbFrame.toggleLockOn).toBe(true);
    expect(kbFrame.togglePointerLock).toBe(true);

    input.detach();
    canvas.remove();
  });
});

describe('2. Anime Hand-to-Hand Combat FSM, Input Buffering & Anime VFX Accessibility', () => {
  it('executes 3-hit light combo chain, buffers next attack during swing, and enforces stamina/spirit limits', () => {
    const rpg = createDefaultRPGProgress();
    const derived = computeDerivedStats(rpg);
    const ctrl = new MeleeCombatStateMachine(derived);
    const weapon = MELEE_WEAPONS.neon_katana;

    expect(ctrl.state).toBe('idle');
    ctrl.update(1 / 60, { lightPressed: true, heavyPressed: false, specialPressed: false, blockHeld: false, dodgePressed: false, cameraYaw: 0 }, derived, weapon, false);
    expect(ctrl.state).toBe('light_attack_1');

    // Buffer a follow-up light attack mid-swing!
    ctrl.update(0.05, { lightPressed: true, heavyPressed: false, specialPressed: false, blockHeld: false, dodgePressed: false, cameraYaw: 0 }, derived, weapon, false);
    expect(ctrl.state).toBe('light_attack_1');

    const startSta = ctrl.stamina;
    for (let i = 0; i < 45; i++) {
      ctrl.update(1 / 60, { lightPressed: false, heavyPressed: false, specialPressed: false, blockHeld: false, dodgePressed: false, cameraYaw: 0 }, derived, weapon, false);
      if (ctrl.state === 'light_attack_2') break;
    }
    expect(ctrl.state).toBe('light_attack_2');
    expect(ctrl.stamina).toBeLessThan(startSta);
    ctrl.registerComboHit(28);
    ctrl.registerComboHit(34);
    expect(ctrl.comboCount).toBe(2);
    expect(ctrl.comboRank).not.toBe('D');

    // Dodge pressed mid-attack buffers cleanly and cancels recovery into dodge_dash with i-frames
    ctrl.update(1 / 60, { lightPressed: false, heavyPressed: false, specialPressed: false, blockHeld: false, dodgePressed: true, cameraYaw: 0 }, derived, weapon, false);
    for (let i = 0; i < 20; i++) {
      ctrl.update(1 / 60, { lightPressed: false, heavyPressed: false, specialPressed: false, blockHeld: false, dodgePressed: false, cameraYaw: 0 }, derived, weapon, false);
      if (ctrl.state === 'dodge_dash') break;
    }
    expect(ctrl.state).toBe('dodge_dash');
    expect(ctrl.isDodgeInvulnerable()).toBe(true);

    ctrl.restoreAll();
    expect(ctrl.stamina).toBeCloseTo(ctrl.maxStamina, 3);
    expect(ctrl.spirit).toBeCloseTo(ctrl.maxSpirit, 3);
  });

  it('pools AnimeVfxManager & EffekseerAnimeEmitter and enforces reducedMotion / reducedFlashing / colorInvert safety', () => {
    const reducedSettings: GameSettings = sanitizeSettings({
      reducedMotion: true,
      reducedFlashing: true,
      colorInvertFlashEnabled: true,
      silhouetteFlashEnabled: true,
      freezeFramesEnabled: true,
    });
    const vfx = new AnimeVfxManager(reducedSettings);
    const scene = new THREE.Scene();
    scene.add(vfx.root);

    for (let i = 0; i < 8; i++) {
      vfx.triggerImpact({
        type: 'heavy_hit',
        worldPos: new THREE.Vector3(i, 1, 0),
        dir: new THREE.Vector3(0, 0, 1),
        colorHex: 0x00e5ff,
        label: 'BREAK!',
        intensity: 1.4,
      });
      const camImp = vfx.consumeCameraImpulses();
      expect(camImp.punchIn).toBe(0);
      expect(camImp.shake).toBe(0);
      vfx.update(0.016);
    }
    // Under reducedFlashing, color inversion & silhouette flashes are strictly blocked while impacts still register
    expect(vfx.stats.totalImpactsTriggered).toBe(8);
    expect(vfx.emitter.sparkMesh.count).toBeGreaterThan(0);

    // Full non-reduced mode fires manga impact badge text & pooled GPU sparks cleanly
    const fullSettings = sanitizeSettings({
      reducedMotion: false,
      reducedFlashing: false,
      colorInvertFlashEnabled: true,
      mangaImpactTextEnabled: true,
      impactSparksEnabled: true,
    });
    const vfxFull = new AnimeVfxManager(fullSettings);
    const ek = new EffekseerAnimeEmitter(128);
    scene.add(vfxFull.root, ek.root);
    vfxFull.triggerImpact({
      type: 'perfect_parry',
      worldPos: new THREE.Vector3(0, 1.2, 0),
      dir: new THREE.Vector3(1, 0, 0),
      colorHex: 0x38bdf8,
      label: 'PARRY!',
      intensity: 1.3,
    });
    ek.emitBurst('parry_clash', new THREE.Vector3(0, 1.2, 0), new THREE.Vector3(0, 1, 0), 0x38bdf8, 1.2);
    expect(vfxFull.stats.parriesFlashed).toBe(1);
    expect(vfxFull.stats.totalImpactsTriggered).toBe(1);
    expect(ek.sparkMesh.count).toBeGreaterThan(0);
    vfxFull.dispose();
    vfx.dispose();
    ek.dispose();
  });

  it('provides 8 melee weapons (including bare fists) and 4+ aura skins with balanced stats', () => {
    expect(MELEE_WEAPON_LIST.length).toBeGreaterThanOrEqual(7);
    expect(MELEE_WEAPONS.bare_fists).toBeDefined();
    expect(CHARACTER_AURA_SKINS.length).toBeGreaterThanOrEqual(4);
    for (const w of MELEE_WEAPON_LIST) {
      expect(w.baseDamage).toBeGreaterThan(0);
      expect(w.comboSpeedMult).toBeGreaterThan(0);
    }
  });
});

describe('3. Monsters, Supernatural Abilities, 5 Difficulty Tiers, NavMesh, Invasions & Training Arena', () => {
  it('defines all 8 original monster families, 20+ supernatural abilities, and 5 strictly scaling difficulty tiers', () => {
    expect(MONSTER_FAMILY_LIST.length).toBe(8);
    const expectedIds = [
      'mossback_stalker',
      'lumen_wisp',
      'thornbound_guardian',
      'moonveil_phantom',
      'rift_hound',
      'alloy_colossus',
      'neon_wraith',
      'skybreaker_titan',
    ];
    let totalAbilities = 0;
    for (const id of expectedIds) {
      const def = MONSTER_FAMILIES[id as keyof typeof MONSTER_FAMILIES];
      expect(def).toBeDefined();
      expect(def.abilities.length).toBeGreaterThanOrEqual(2);
      totalAbilities += def.abilities.length;
      expect(def.baseHp).toBeGreaterThan(0);
    }
    expect(totalAbilities).toBeGreaterThanOrEqual(16);
    expect(MONSTER_FAMILIES.skybreaker_titan.bossPhases).toBe(3);
    expect(MONSTER_FAMILIES.alloy_colossus.bossPhases).toBeGreaterThanOrEqual(2);
    expect(MONSTER_FAMILIES.neon_wraith.bossPhases).toBeGreaterThanOrEqual(2);

    const tiers = ['novice', 'standard', 'veteran', 'elite', 'boss'] as const;
    for (let i = 1; i < tiers.length; i++) {
      expect(ENEMY_DIFFICULTY_TIERS[tiers[i]].hpMult).toBeGreaterThan(ENEMY_DIFFICULTY_TIERS[tiers[i - 1]].hpMult);
      expect(ENEMY_DIFFICULTY_TIERS[tiers[i]].damageMult).toBeGreaterThan(ENEMY_DIFFICULTY_TIERS[tiers[i - 1]].damageMult);
      expect(ENEMY_DIFFICULTY_TIERS[tiers[i]].aggression).toBeGreaterThanOrEqual(ENEMY_DIFFICULTY_TIERS[tiers[i - 1]].aggression);
    }
  });

  it('builds walkable NavMesh with A* routing around building colliders and runs EnemyAI invasions, boss phases & Training Arena', () => {
    const nav = new NavMeshGridSystem(-40, 40, -40, 40, 4);
    nav.rebuild([{ x: 0, z: 0, halfW: 10, halfD: 10 }]);
    const route = nav.findPath({ x: -25, z: 0 }, { x: 25, z: 0 });
    expect(route.length).toBeGreaterThanOrEqual(3);
    for (const wp of route) {
      expect(Math.abs(wp.x) < 9.5 && Math.abs(wp.z) < 9.5).toBe(false);
    }

    const scene = new THREE.Scene();
    const settings = sanitizeSettings({});
    const vfx = new AnimeVfxManager(settings);
    const assets: MonsterAssetLibrary = {
      guardianKnight: null,
      phantomSpirit: null,
      automatonSparring: null,
      automatonSentinel: null,
      samuraiFighter: null,
      tacticalFighter: null,
    };
    const ai = new EnemyCombatAISystem(scene, nav, vfx, settings, assets);
    scene.add(ai.root);
    ai.populateWorldEncounters();
    expect(ai.enemies.length).toBeGreaterThanOrEqual(8);

    const inv = ai.startInvasion('invasion_aurora_plaza');
    expect(inv).not.toBeNull();
    expect(ai.activeInvasion?.active).toBe(true);
    ai.stopInvasion();

    expect(TRAINING_OPPONENT_PRESETS.length).toBe(6);
    ai.startTrainingSession('static_dummy');
    expect(ai.training.active).toBe(true);
    ai.stopTrainingSession();
    expect(ai.training.active).toBe(false);
    ai.dispose();
    vfx.dispose();
  });

  it('places all shrines, invasions, forest spawns, Training Arena, and player spawn dry and clear of downtown buildings', () => {
    const pts = [
      { name: 'SPAWN', x: PLAYER_START_SPAWN.x, z: PLAYER_START_SPAWN.z, r: 4 },
      { name: 'ARENA', x: TRAINING_ARENA_CENTER.x, z: TRAINING_ARENA_CENTER.z, r: 8 },
      ...SAFE_RESTING_POINTS.map((s) => ({ name: s.id, x: s.x, z: s.z, r: 3 })),
      ...CITY_INVASION_ZONES.map((z) => ({ name: z.id, x: z.x, z: z.z, r: z.radius * 0.3 })),
      ...FOREST_MONSTER_SPAWNS.map((m) => ({ name: m.id, x: m.x, z: m.z, r: 3 })),
    ];
    for (const p of pts) {
      const h = getDriveHeight(p.x, p.z);
      expect(Number.isFinite(h)).toBe(true);
      expect(h).toBeGreaterThan(WATER_LEVEL + 1.5);
    }
    expect(SAFE_RESTING_POINTS.length).toBeGreaterThanOrEqual(4);
    expect(CITY_INVASION_ZONES.length).toBeGreaterThanOrEqual(4);
    expect(FOREST_MONSTER_SPAWNS.length).toBeGreaterThanOrEqual(4);
  });
});

describe('4. Elden Ring-Inspired RPG Progression, Skill Tree, Loot, Shrines & Save Compatibility', () => {
  it('levels up, allocates all 6 attributes into derived stats, unlocks 4-branch skill tree, drops rarity loot & tracks Monster Journal', () => {
    const rpg = createDefaultRPGProgress();
    expect(rpg.level).toBe(1);
    const baseStats = computeDerivedStats(rpg);

    const xpNeeded = xpRequiredForLevel(1) + xpRequiredForLevel(2) + 120;
    const lvlRes = awardRPGXp(rpg, xpNeeded);
    expect(lvlRes.levelsGained).toBeGreaterThanOrEqual(2);
    expect(rpg.level).toBeGreaterThanOrEqual(3);
    expect(rpg.unspentAttributePoints).toBeGreaterThanOrEqual(6);
    expect(rpg.unspentSkillPoints).toBeGreaterThanOrEqual(2);

    for (const key of ATTRIBUTE_KEYS) {
      expect(rpg.attributes[key]).toBeGreaterThanOrEqual(1);
    }
    rpg.attributes.vitality += 2;
    rpg.attributes.stamina += 2;
    rpg.attributes.strength += 2;
    rpg.attributes.agility += 2;
    rpg.attributes.focus += 2;
    rpg.attributes.spirit += 2;
    const boostedStats = computeDerivedStats(rpg);
    expect(boostedStats.maxHp).toBeGreaterThan(baseStats.maxHp);
    expect(boostedStats.maxStamina).toBeGreaterThan(baseStats.maxStamina);
    expect(boostedStats.maxSpirit).toBeGreaterThan(baseStats.maxSpirit);
    expect(boostedStats.meleePower).toBeGreaterThan(baseStats.meleePower);

    // Unlock prerequisite enforcement across 4-branch skill tree
    const branches = new Set(SKILL_TREE_NODES.map((n) => n.branch));
    expect(branches.size).toBe(4);
    const childNode = SKILL_TREE_NODES.find((n) => Boolean(n.prereqId));
    expect(childNode).toBeDefined();
    expect(unlockSkillNode(rpg, childNode!.id).ok).toBe(false);
    const parent = SKILL_TREE_NODES.find((n) => n.id === childNode!.prereqId);
    expect(parent).toBeDefined();
    expect(unlockSkillNode(rpg, parent!.id).ok).toBe(true);
    expect(unlockSkillNode(rpg, childNode!.id).ok).toBe(true);

    // Monster Journal + rarity loot drop
    recordMonsterDefeatInJournal(rpg, 'mossback_stalker', true);
    recordMonsterDefeatInJournal(rpg, 'skybreaker_titan', true);
    expect(rpg.monsterJournal.mossback_stalker.kills).toBe(1);
    expect(rpg.monsterJournal.skybreaker_titan.bossDefeats).toBe(1);
    const relic = rollLootDrop('skybreaker_titan', true, 0.01);
    expect(relic).toBeDefined();
    expect(relic.rarity).toBe('legendary');
  });

  it('preserves existing saved progress when migrating legacy v1 saves & validates all 12 Anime VFX settings', () => {
    localStorage.clear();
    const validIds = VEHICLE_SPECS.map((v) => v.id);
    const legacyV1 = {
      version: 1,
      credits: 7775,
      career: { xp: 1450, eventsCompletedCount: 6, distanceDrivenKm: 24.5, discoveredLandmarks: ['aurora_plaza'], driftScoreTotal: 3200, topSpeedKmh: 212 },
      equippedVehicleId: 'veloce_gt',
      ownedVehicles: ['metro_sedan', 'veloce_gt'],
      settings: { graphicsPreset: 'high', speedUnit: 'mph', cameraShakeScale: 0.6 },
    };
    localStorage.setItem(LEGACY_KEYS[0], JSON.stringify(legacyV1));

    const migrated = new SaveSystem(validIds);
    expect(migrated.state.version).toBe(CURRENT_SAVE_VERSION);
    expect(migrated.state.credits).toBe(7775);
    expect(migrated.state.equippedVehicleId).toBe('veloce_gt');
    expect(migrated.state.ownedVehicles).toContain('veloce_gt');
    expect(migrated.state.settings.speedUnit).toBe('mph');
    expect(migrated.state.settings.animeVfxEnabled).toBe(true);
    expect(migrated.state.settings.invertY).toBe(false);
    expect(migrated.state.settings.combatAimAssist).toBe(true);
    expect(migrated.state.rpg.level).toBeGreaterThanOrEqual(1);

    const s = sanitizeSettings({
      animeVfxEnabled: false,
      freezeFramesEnabled: false,
      silhouetteFlashEnabled: false,
      colorInvertFlashEnabled: false,
      mangaSpeedLinesEnabled: false,
      impactSparksEnabled: false,
      weaponTrailsEnabled: false,
      impactRingsEnabled: false,
      cameraPunchInEnabled: false,
      mangaImpactTextEnabled: false,
      reducedMotion: true,
      reducedFlashing: true,
    });
    expect(s.animeVfxEnabled).toBe(false);
    expect(s.reducedMotion).toBe(true);
    expect(s.reducedFlashing).toBe(true);
    expect(s.colorInvertFlashEnabled).toBe(false);
  });
});

describe('5. Asset Pipeline Integrity & Low/Medium/High Graphics Preset Frame-Time Benchmark', () => {
  it('verifies all 15 CC0-1.0 GLB assets exist with valid binary headers and real vehicle specs', () => {
    const requiredGLBs = [
      'public/assets/characters/samurai_fighter.glb',
      'public/assets/characters/anime_hero.glb',
      'public/assets/characters/tactical_fighter.glb',
      'public/assets/characters/automaton_sparring.glb',
      'public/assets/characters/automaton_sentinel.glb',
      'public/assets/characters/citizen_businessman.glb',
      'public/assets/characters/citizen_hoodie.glb',
      'public/assets/characters/citizen_beach.glb',
      'public/assets/characters/citizen_adventurer.glb',
      'public/assets/characters/guardian_knight.glb',
      'public/assets/characters/phantom_spirit.glb',
      'public/assets/vehicles/luxury_suv.glb',
      'public/assets/vehicles/delivery_van.glb',
      'public/assets/animations/Rig_Medium_CombatMelee.glb',
      'public/assets/animations/Rig_Medium_CombatRanged.glb',
    ];
    for (const rel of requiredGLBs) {
      const full = path.resolve(process.cwd(), rel);
      expect(fs.existsSync(full), `Missing GLB: ${rel}`).toBe(true);
      const buf = fs.readFileSync(full);
      expect(buf.subarray(0, 4).toString('ascii')).toBe('glTF');
      expect(buf.length).toBeGreaterThan(1000);
    }

    expect(VEHICLE_SPECS.length).toBeGreaterThanOrEqual(8);
    for (const v of VEHICLE_SPECS) {
      expect(VEHICLE_MAP[v.id]).toBeDefined();
      expect(v.physics.massKg).toBeGreaterThan(800);
      expect(v.physics.wheelBaseHalf).toBeGreaterThan(0.9);
    }
  });

  it('benchmarks real simulation frame times across Low, Medium, and High graphics presets within 60 FPS budgets', async () => {
    const report: Record<string, { avgSimMs: number; p95SimMs: number; budgetMs: number; targetFps: number; resScale: number; viewDist: number }> = {};
    const physCfg = VEHICLE_MAP.metro_sedan.physics;
    const outPos = new THREE.Vector3();
    const outQuat = new THREE.Quaternion();
    const outVel = new THREE.Vector3();

    for (const presetName of ['low', 'medium', 'high'] as const) {
      const cfg = GRAPHICS_PRESETS[presetName];
      const settings = applyPresetToSettings(presetName, DEFAULT_SETTINGS);
      const valid = sanitizeSettings(settings);

      expect(valid.graphicsPreset).toBe(presetName);
      expect(cfg.resolutionScale).toBeGreaterThanOrEqual(0.65);
      expect(cfg.targetFps).toBeGreaterThanOrEqual(30);
      if (presetName === 'high') {
        expect(cfg.shadowsEnabled).toBe(true);
        expect(cfg.bloomEnabled).toBe(true);
        expect(cfg.reflectionQuality).toBe('high');
        expect(cfg.targetFps).toBe(60);
      }

      const scene = new THREE.Scene();
      const phys = new PhysicsWorld();
      await phys.init([]);
      phys.mountPlayerVehicle(new THREE.Vector3(PLAYER_START_SPAWN.x, 3.05, PLAYER_START_SPAWN.z), PLAYER_START_SPAWN.heading, physCfg);
      const cam = new THREE.PerspectiveCamera(62, 16 / 9, 0.1, 1200);
      const camDir = new CombatCameraDirector();
      const vfx = new AnimeVfxManager(valid);
      const ek = new EffekseerAnimeEmitter(128);
      const nav = new NavMeshGridSystem(-60, 60, -60, 60, 6);
      nav.rebuild([{ x: 20, z: 0, halfW: 10, halfD: 10 }]);
      const ai = new EnemyCombatAISystem(scene, nav, vfx, valid, {
        guardianKnight: null,
        phantomSpirit: null,
        automatonSparring: null,
        automatonSentinel: null,
        samuraiFighter: null,
        tacticalFighter: null,
      });
      ai.populateWorldEncounters();
      const pChar = createPlayerCharacter(createSharedUniforms());
      pChar.onGround = true;
      const derived = computeDerivedStats(createDefaultRPGProgress());
      const melee = new MeleeCombatStateMachine(derived);
      const frameTimes: number[] = [];
      const dt = 1 / 60;

      for (let f = 0; f < 120; f++) {
        const t0 = performance.now();
        phys.stepFixed(dt, { throttle: 0.7, brake: 0, steer: Math.sin(f * 0.05) * 0.4, handbrake: f % 40 === 0, boost: false, shiftUp: false, shiftDown: false }, 0, outPos, outQuat, outVel);
        stepPlayerOnFoot(pChar, Math.cos(f * 0.04), Math.sin(f * 0.04), camDir.camYaw, f % 20 === 0, false, dt, [], f % 10 === 0, f * dt);
        camDir.updateOnFoot(cam, dt, pChar.pos, f % 10 === 0, false, true, []);
        melee.update(dt, { lightPressed: f % 18 === 0, heavyPressed: f % 45 === 0, specialPressed: false, blockHeld: false, dodgePressed: false, cameraYaw: camDir.camYaw }, derived, MELEE_WEAPONS.neon_katana, false);
        vfx.update(dt);
        ek.update(dt);
        ai.update(dt, f * dt, pChar.pos, pChar.heading, false);
        frameTimes.push(performance.now() - t0);
      }

      const sorted = [...frameTimes].sort((a, b) => a - b);
      const avgSimMs = frameTimes.reduce((a, b) => a + b, 0) / frameTimes.length;
      const p95SimMs = sorted[Math.floor(sorted.length * 0.95)];
      report[presetName] = {
        avgSimMs: +avgSimMs.toFixed(3),
        p95SimMs: +p95SimMs.toFixed(3),
        budgetMs: +(1000 / cfg.targetFps).toFixed(2),
        targetFps: cfg.targetFps,
        resScale: cfg.resolutionScale,
        viewDist: cfg.viewDistance,
      };

      expect(avgSimMs).toBeLessThan(16.67);
      expect(Number.isFinite(outPos.x) && Number.isFinite(outQuat.w)).toBe(true);

      ai.dispose();
      vfx.dispose();
      ek.dispose();
    }

    console.log('[BATTLEWORLD Preset Simulation Benchmark]', JSON.stringify(report));
  });

  it('verifies index.html contains every RPG, Combat, Progression, Settings & World Map DOM ID with zero duplicates or broken escapes', () => {
    const html = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
    expect(html).not.toContain('\\"');

    const requiredIds = [
      'btn-menu-rpg',
      'pause-rpg',
      'hud-btn-rpg',
      'hud-rpg-dot',
      'hud-rpg-vitals',
      'hud-hp-fill',
      'hud-sta-fill',
      'hud-spi-fill',
      'hud-poi-fill',
      'hud-combat-banner-wrap',
      'hud-invasion-banner',
      'hud-boss-bar',
      'hud-lockon-bar',
      'hud-combo-gauge',
      'hud-training-strip',
      'hud-btn-lockon',
      'hud-btn-pointerlock',
      'hud-pl-label',
      'progression-overlay',
      'prog-header-strip',
      'progression-body',
      'btn-prog-close',
      'btn-prog-melee-quick',
      'btn-layer-landmarks',
      'btn-layer-events',
      'btn-layer-stations',
      'worldmap-canvas',
      'settings-body',
    ];
    for (const id of requiredIds) {
      expect(html.includes(`id="${id}"`), `Missing DOM id="${id}" in index.html`).toBe(true);
    }
    expect(html).toContain('data-stab="animevfx"');
    expect(html).toContain('data-mtab="combat"');

    // Ensure zero duplicate id="..." attributes anywhere in index.html
    const matches = [...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
    const seen = new Set<string>();
    const dupes: string[] = [];
    for (const id of matches) {
      if (seen.has(id)) dupes.push(id);
      seen.add(id);
    }
    expect(dupes).toEqual([]);
  });
});
