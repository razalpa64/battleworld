import {
  COMBAT_RELIC_MAP,
  CombatRelicDef,
  LootRarity,
  MELEE_WEAPONS,
  MeleeWeaponId,
} from './meleeEquipment';
import { MONSTER_FAMILY_LIST, MonsterFamilyId } from './monsterCatalog';

export type AttributeKey = 'vitality' | 'stamina' | 'strength' | 'agility' | 'focus' | 'spirit';

export type SkillBranchId = 'brawler' | 'blade' | 'marksman' | 'supernatural';

export type SkillNodeId =
  // Brawler / Hand-to-Hand
  | 'brawler_iron_jaw'
  | 'brawler_blazing_combo'
  | 'brawler_seismic_uppercut'
  | 'brawler_perfect_counter'
  | 'brawler_dragon_fist'
  // Blade / Melee Weapon Mastery
  | 'blade_edge_alignment'
  | 'blade_crescent_reach'
  | 'blade_relentless_flow'
  | 'blade_weapon_resonance'
  | 'blade_tempest'
  // Marksman / Tactical
  | 'marksman_steady_aim'
  | 'marksman_quick_draw'
  | 'marksman_weakspot'
  | 'marksman_kinetic_chamber'
  | 'marksman_deadeye'
  // Supernatural / Spirit
  | 'spirit_well'
  | 'spirit_anime_surge'
  | 'spirit_phantom_step'
  | 'spirit_arcane_nova'
  | 'spirit_ascended_form';

export interface SkillNodeDef {
  id: SkillNodeId;
  branch: SkillBranchId;
  tier: number; // 1..5
  name: string;
  description: string;
  costPoints: number;
  requiredLevel: number;
  prereqId: SkillNodeId | null;
  icon: string;
}

export const ATTRIBUTE_KEYS: AttributeKey[] = [
  'vitality',
  'stamina',
  'strength',
  'agility',
  'focus',
  'spirit',
];

export const ATTRIBUTE_META: Record<
  AttributeKey,
  { label: string; short: string; desc: string; perPoint: string; colorHex: number }
> = {
  vitality: {
    label: 'Vitality',
    short: 'VIT',
    desc: 'Maximum health, poise resilience & overall defense.',
    perPoint: '+16 HP · +3 Poise · +1.2 Def',
    colorHex: 0xf43f5e,
  },
  stamina: {
    label: 'Stamina',
    short: 'STA',
    desc: 'Maximum combat stamina, faster recovery & dodge endurance.',
    perPoint: '+12 Stamina · +2.5% Regen',
    colorHex: 0x4ade80,
  },
  strength: {
    label: 'Strength',
    short: 'STR',
    desc: 'Hand-to-hand & weapon melee damage plus guard break power.',
    perPoint: '+3.4 Melee Power · +2.5 Poise Dmg',
    colorHex: 0xf97316,
  },
  agility: {
    label: 'Agility',
    short: 'AGI',
    desc: 'Attack tempo, critical chance, dodge i-frame window & reload speed.',
    perPoint: '+1.8% Atk Speed · +1.1% Crit',
    colorHex: 0x38bdf8,
  },
  focus: {
    label: 'Focus',
    short: 'FOC',
    desc: 'Spirit reserve, skill cooldown reduction & ranged damage accuracy.',
    perPoint: '+8 Spirit · +2.5% CDR · +2.2 Ranged',
    colorHex: 0x818cf8,
  },
  spirit: {
    label: 'Spirit',
    short: 'SPI',
    desc: 'Supernatural Anime Art power, shockwave radius & aura strength.',
    perPoint: '+4.2 Anime Skill Power · +1.5% Spirit Res',
    colorHex: 0xc084fc,
  },
};

export const SKILL_BRANCH_META: Record<
  SkillBranchId,
  { name: string; subtitle: string; colorHex: number; accentCss: string }
> = {
  brawler: {
    name: 'Brawler · Hand-to-Hand',
    subtitle: 'Anime fists, launchers, parries & finishers',
    colorHex: 0xf97316,
    accentCss: '#fb923c',
  },
  blade: {
    name: 'Blade · Melee Mastery',
    subtitle: 'Weapon reach, crit arcs, flow & tempests',
    colorHex: 0xf43f5e,
    accentCss: '#fb7185',
  },
  marksman: {
    name: 'Marksman · Tactical',
    subtitle: 'Precision shooting, reloads & crit streaks',
    colorHex: 0x38bdf8,
    accentCss: '#38bdf8',
  },
  supernatural: {
    name: 'Supernatural · Spirit',
    subtitle: 'Anime VFX surge, phantom steps & arcane bursts',
    colorHex: 0xc084fc,
    accentCss: '#c084fc',
  },
};

export const SKILL_TREE_NODES: SkillNodeDef[] = [
  // Brawler
  {
    id: 'brawler_iron_jaw',
    branch: 'brawler',
    tier: 1,
    name: 'Iron Jaw',
    description: '+25% poise stability & reduced stagger during melee combos.',
    costPoints: 1,
    requiredLevel: 1,
    prereqId: null,
    icon: '🥊',
  },
  {
    id: 'brawler_blazing_combo',
    branch: 'brawler',
    tier: 2,
    name: 'Blazing Combo',
    description: '+14% melee damage & faster combo transitions.',
    costPoints: 1,
    requiredLevel: 2,
    prereqId: 'brawler_iron_jaw',
    icon: '🔥',
  },
  {
    id: 'brawler_seismic_uppercut',
    branch: 'brawler',
    tier: 3,
    name: 'Seismic Uppercut',
    description: 'Heavy finishers launch enemies upward with a shockwave ring.',
    costPoints: 1,
    requiredLevel: 3,
    prereqId: 'brawler_blazing_combo',
    icon: '⚡',
  },
  {
    id: 'brawler_perfect_counter',
    branch: 'brawler',
    tier: 4,
    name: 'Perfect Counter',
    description: 'Successful Perfect Parries stun foes longer & empower next strike by +45%.',
    costPoints: 1,
    requiredLevel: 4,
    prereqId: 'brawler_seismic_uppercut',
    icon: '🛡️',
  },
  {
    id: 'brawler_dragon_fist',
    branch: 'brawler',
    tier: 5,
    name: 'Dragon Fist Finisher',
    description: '+30% damage on 3rd combo finisher & bonus freeze-frame impact.',
    costPoints: 2,
    requiredLevel: 6,
    prereqId: 'brawler_perfect_counter',
    icon: '🐉',
  },
  // Blade
  {
    id: 'blade_edge_alignment',
    branch: 'blade',
    tier: 1,
    name: 'Edge Alignment',
    description: '+10% melee critical strike chance.',
    costPoints: 1,
    requiredLevel: 1,
    prereqId: null,
    icon: '⚔️',
  },
  {
    id: 'blade_crescent_reach',
    branch: 'blade',
    tier: 2,
    name: 'Crescent Reach',
    description: '+22% melee attack reach and wider cleave cone.',
    costPoints: 1,
    requiredLevel: 2,
    prereqId: 'blade_edge_alignment',
    icon: '🌙',
  },
  {
    id: 'blade_relentless_flow',
    branch: 'blade',
    tier: 3,
    name: 'Relentless Flow',
    description: 'Combo hits refund 6 Stamina and extend combo decay window.',
    costPoints: 1,
    requiredLevel: 3,
    prereqId: 'blade_crescent_reach',
    icon: '🌀',
  },
  {
    id: 'blade_weapon_resonance',
    branch: 'blade',
    tier: 4,
    name: 'Weapon Resonance',
    description: '+20% melee weapon damage & stronger anime trail glow.',
    costPoints: 1,
    requiredLevel: 4,
    prereqId: 'blade_relentless_flow',
    icon: '✨',
  },
  {
    id: 'blade_tempest',
    branch: 'blade',
    tier: 5,
    name: 'Blade Tempest',
    description: 'Heavy cleaves trigger a 360° shockwave ring around you.',
    costPoints: 2,
    requiredLevel: 6,
    prereqId: 'blade_weapon_resonance',
    icon: '🌪️',
  },
  // Marksman
  {
    id: 'marksman_steady_aim',
    branch: 'marksman',
    tier: 1,
    name: 'Steady Aim',
    description: '-35% ranged weapon spread & reduced recoil kick.',
    costPoints: 1,
    requiredLevel: 1,
    prereqId: null,
    icon: '🎯',
  },
  {
    id: 'marksman_quick_draw',
    branch: 'marksman',
    tier: 2,
    name: 'Quick Draw',
    description: '+28% reload speed & quicker weapon switching.',
    costPoints: 1,
    requiredLevel: 2,
    prereqId: 'marksman_steady_aim',
    icon: '🔫',
  },
  {
    id: 'marksman_weakspot',
    branch: 'marksman',
    tier: 3,
    name: 'Precision Weakspot',
    description: '+18% critical hit damage on ranged & melee precision hits.',
    costPoints: 1,
    requiredLevel: 3,
    prereqId: 'marksman_quick_draw',
    icon: '💥',
  },
  {
    id: 'marksman_kinetic_chamber',
    branch: 'marksman',
    tier: 4,
    name: 'Kinetic Chamber',
    description: '+18% ranged weapon damage & +50% reserve ammo capacity.',
    costPoints: 1,
    requiredLevel: 4,
    prereqId: 'marksman_weakspot',
    icon: '📡',
  },
  {
    id: 'marksman_deadeye',
    branch: 'marksman',
    tier: 5,
    name: 'Deadeye Burst',
    description: '+12% ranged crit chance & luminous anime crit spark bursts.',
    costPoints: 2,
    requiredLevel: 6,
    prereqId: 'marksman_kinetic_chamber',
    icon: '🔭',
  },
  // Supernatural
  {
    id: 'spirit_well',
    branch: 'supernatural',
    tier: 1,
    name: 'Spirit Well',
    description: '+30 Max Spirit & +25% Spirit regeneration rate.',
    costPoints: 1,
    requiredLevel: 1,
    prereqId: null,
    icon: '🔮',
  },
  {
    id: 'spirit_anime_surge',
    branch: 'supernatural',
    tier: 2,
    name: 'Anime Surge',
    description: '+22% Supernatural Anime Skill damage & wider impact rings.',
    costPoints: 1,
    requiredLevel: 2,
    prereqId: 'spirit_well',
    icon: '🌊',
  },
  {
    id: 'spirit_phantom_step',
    branch: 'supernatural',
    tier: 3,
    name: 'Phantom Step',
    description: '+0.10s dodge i-frames & brighter dash afterimage trails.',
    costPoints: 1,
    requiredLevel: 3,
    prereqId: 'spirit_anime_surge',
    icon: '💨',
  },
  {
    id: 'spirit_arcane_nova',
    branch: 'supernatural',
    tier: 4,
    name: 'Arcane Nova',
    description: 'Anime Special Art unleashes a double expanding energy nova.',
    costPoints: 1,
    requiredLevel: 4,
    prereqId: 'spirit_phantom_step',
    icon: '☄️',
  },
  {
    id: 'spirit_ascended_form',
    branch: 'supernatural',
    tier: 5,
    name: 'Ascended Form',
    description: 'When below 50% HP, +25% melee & supernatural damage with radiant aura.',
    costPoints: 2,
    requiredLevel: 6,
    prereqId: 'spirit_arcane_nova',
    icon: '👑',
  },
];

export interface MonsterJournalEntry {
  discovered: boolean;
  kills: number;
  bossDefeats: number;
  lastSeenAt: number | null;
}

export interface RPGProgressData {
  level: number;
  xp: number;
  unspentAttributePoints: number;
  unspentSkillPoints: number;
  attributes: Record<AttributeKey, number>;
  unlockedSkills: SkillNodeId[];
  ownedMeleeWeapons: MeleeWeaponId[];
  equippedMeleeWeapon: MeleeWeaponId;
  meleeWeaponRanks: Record<MeleeWeaponId, number>;
  ownedSkins: string[];
  equippedSkinId: string;
  ownedRelics: string[];
  equippedRelicIds: string[]; // up to 3 equipped relics
  monsterCores: number;
  monsterJournal: Record<MonsterFamilyId, MonsterJournalEntry>;
  discoveredShrines: string[];
  lastRestedShrineId: string;
  totalEnemiesDefeated: number;
  totalBossesDefeated: number;
  invasionsCleared: number;
  trainingBestCombo: number;
  trainingTotalDamage: number;
}

export interface DerivedCombatStats {
  maxHp: number;
  maxStamina: number;
  maxSpirit: number;
  staminaRegen: number;
  spiritRegen: number;
  meleePower: number;
  rangedPower: number;
  skillPower: number;
  critChance: number; // 0..0.65
  critMult: number;
  defense: number;
  guardPoise: number;
  attackSpeedMult: number;
  dodgeIFramesSec: number;
  cdrPct: number; // 0..0.45
  meleeReachBonus: number;
  spreadMult: number;
  recoilMult: number;
  reloadSpeedMult: number;
  hasSeismicUppercut: boolean;
  hasPerfectCounter: boolean;
  hasDragonFist: boolean;
  hasBladeTempest: boolean;
  hasArcaneNova: boolean;
  hasAscendedForm: boolean;
  hasRelentlessFlow: boolean;
  auraHex: number;
}

export const SHRINE_CHECKPOINTS: {
  id: string;
  name: string;
  district: string;
  x: number;
  z: number;
  heading: number;
  desc: string;
}[] = [
  {
    id: 'shrine_aurora_plaza',
    name: 'Aurora Lantern Sanctuary',
    district: 'Aurora Downtown',
    x: 18,
    z: -12,
    heading: 0,
    desc: 'Central safe resting point at Solara Plaza. Restores HP, Stamina, Spirit & Ammo.',
  },
  {
    id: 'shrine_pacific_marina',
    name: 'Marina Beacon Shrine',
    district: 'Pacific Waterfront',
    x: 298,
    z: 12,
    heading: Math.PI / 2,
    desc: 'Seaside lantern sanctuary overlooking Solaris Pier.',
  },
  {
    id: 'shrine_whispering_wilds',
    name: 'Whispering Wilds Sanctuary',
    district: 'Whispering Wilds Forest',
    x: -245,
    z: -225,
    heading: 0.4,
    desc: 'Forest glade resting stone inside the monster-wilds perimeter.',
  },
  {
    id: 'shrine_sierra_summit',
    name: 'Sierra Crest Summit Shrine',
    district: 'Sierra Crest Highlands',
    x: -52,
    z: -285,
    heading: 0.2,
    desc: 'Highland sanctuary overlooking Sierra Falls and the Skybreaker altar.',
  },
];

export function xpRequiredForLevel(level: number): number {
  return Math.round(120 + (level - 1) * 95 + Math.pow(Math.max(0, level - 1), 1.55) * 38);
}

export function createDefaultRPGProgress(): RPGProgressData {
  const journal = {} as Record<MonsterFamilyId, MonsterJournalEntry>;
  for (const m of MONSTER_FAMILY_LIST) {
    journal[m.id] = { discovered: false, kills: 0, bossDefeats: 0, lastSeenAt: null };
  }
  return {
    level: 1,
    xp: 0,
    unspentAttributePoints: 3, // generous starter points so RPG feels engaging immediately!
    unspentSkillPoints: 1, // starter skill point so player can unlock Tier 1 right away!
    attributes: {
      vitality: 5,
      stamina: 5,
      strength: 5,
      agility: 5,
      focus: 5,
      spirit: 5,
    },
    unlockedSkills: [],
    ownedMeleeWeapons: ['bare_fists', 'storm_gauntlets'],
    equippedMeleeWeapon: 'bare_fists',
    meleeWeaponRanks: {
      bare_fists: 1,
      storm_gauntlets: 1,
      neon_katana: 1,
      twin_daggers: 1,
      titanium_staff: 1,
      spirit_glaive: 1,
      gravity_hammer: 1,
      spectral_claws: 1,
    },
    ownedSkins: ['solara_vanguard'],
    equippedSkinId: 'solara_vanguard',
    ownedRelics: ['relic_striker_wraps'],
    equippedRelicIds: ['relic_striker_wraps'],
    monsterCores: 2,
    monsterJournal: journal,
    discoveredShrines: ['shrine_aurora_plaza'],
    lastRestedShrineId: 'shrine_aurora_plaza',
    totalEnemiesDefeated: 0,
    totalBossesDefeated: 0,
    invasionsCleared: 0,
    trainingBestCombo: 0,
    trainingTotalDamage: 0,
  };
}

export function sanitizeRPGProgress(raw: unknown): RPGProgressData {
  const def = createDefaultRPGProgress();
  if (!raw || typeof raw !== 'object') return def;
  const r = raw as Partial<RPGProgressData>;
  const clampInt = (v: unknown, lo: number, hi: number, fb: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.floor(v))) : fb;

  const level = clampInt(r.level, 1, 99, 1);
  const attributes = { ...def.attributes };
  if (r.attributes && typeof r.attributes === 'object') {
    for (const k of ATTRIBUTE_KEYS) {
      attributes[k] = clampInt((r.attributes as Record<string, unknown>)[k], 1, 60, 5);
    }
  }

  const validSkillIds = new Set(SKILL_TREE_NODES.map((s) => s.id));
  const unlockedSkills = Array.isArray(r.unlockedSkills)
    ? Array.from(new Set(r.unlockedSkills.filter((s): s is SkillNodeId => typeof s === 'string' && validSkillIds.has(s as SkillNodeId))))
    : [];

  const validWeaponIds = new Set(Object.keys(MELEE_WEAPONS) as MeleeWeaponId[]);
  const ownedMeleeSet = new Set<MeleeWeaponId>(['bare_fists']);
  if (Array.isArray(r.ownedMeleeWeapons)) {
    for (const wid of r.ownedMeleeWeapons) {
      if (typeof wid === 'string' && validWeaponIds.has(wid as MeleeWeaponId)) ownedMeleeSet.add(wid as MeleeWeaponId);
    }
  }
  const ownedMeleeWeapons = Array.from(ownedMeleeSet);
  const equippedMeleeWeapon =
    typeof r.equippedMeleeWeapon === 'string' && ownedMeleeSet.has(r.equippedMeleeWeapon as MeleeWeaponId)
      ? (r.equippedMeleeWeapon as MeleeWeaponId)
      : 'bare_fists';

  const meleeWeaponRanks = { ...def.meleeWeaponRanks };
  if (r.meleeWeaponRanks && typeof r.meleeWeaponRanks === 'object') {
    for (const wid of validWeaponIds) {
      meleeWeaponRanks[wid] = clampInt((r.meleeWeaponRanks as Record<string, unknown>)[wid], 1, 5, 1);
    }
  }

  const validSkinIds = new Set(['solara_vanguard', 'crimson_striker', 'azure_storm', 'shadow_ronin', 'aether_sage', 'sovereign_gold']);
  const ownedSkinSet = new Set<string>(['solara_vanguard']);
  if (Array.isArray(r.ownedSkins)) {
    for (const sid of r.ownedSkins) {
      if (typeof sid === 'string' && validSkinIds.has(sid)) ownedSkinSet.add(sid);
    }
  }
  const equippedSkinId =
    typeof r.equippedSkinId === 'string' && ownedSkinSet.has(r.equippedSkinId) ? r.equippedSkinId : 'solara_vanguard';

  const validRelicIds = new Set(Object.keys(COMBAT_RELIC_MAP));
  const ownedRelicSet = new Set<string>();
  if (Array.isArray(r.ownedRelics)) {
    for (const rid of r.ownedRelics) {
      if (typeof rid === 'string' && validRelicIds.has(rid)) ownedRelicSet.add(rid);
    }
  }
  const equippedRelicIds = Array.isArray(r.equippedRelicIds)
    ? Array.from(new Set(r.equippedRelicIds.filter((x): x is string => typeof x === 'string' && ownedRelicSet.has(x)))).slice(0, 3)
    : [];

  const monsterJournal = { ...def.monsterJournal };
  if (r.monsterJournal && typeof r.monsterJournal === 'object') {
    for (const m of MONSTER_FAMILY_LIST) {
      const e = (r.monsterJournal as Record<string, unknown>)[m.id] as Partial<MonsterJournalEntry> | undefined;
      if (e && typeof e === 'object') {
        monsterJournal[m.id] = {
          discovered: Boolean(e.discovered),
          kills: clampInt(e.kills, 0, 99999, 0),
          bossDefeats: clampInt(e.bossDefeats, 0, 9999, 0),
          lastSeenAt: typeof e.lastSeenAt === 'number' && Number.isFinite(e.lastSeenAt) ? e.lastSeenAt : null,
        };
      }
    }
  }

  const validShrines = new Set(SHRINE_CHECKPOINTS.map((s) => s.id));
  const discoveredShrines = Array.isArray(r.discoveredShrines)
    ? Array.from(new Set(['shrine_aurora_plaza', ...r.discoveredShrines.filter((s): s is string => typeof s === 'string' && validShrines.has(s))]))
    : ['shrine_aurora_plaza'];

  const lastRestedShrineId =
    typeof r.lastRestedShrineId === 'string' && validShrines.has(r.lastRestedShrineId)
      ? r.lastRestedShrineId
      : 'shrine_aurora_plaza';

  return {
    level,
    xp: clampInt(r.xp, 0, 9999999, 0),
    unspentAttributePoints: clampInt(r.unspentAttributePoints, 0, 999, def.unspentAttributePoints),
    unspentSkillPoints: clampInt(r.unspentSkillPoints, 0, 999, def.unspentSkillPoints),
    attributes,
    unlockedSkills,
    ownedMeleeWeapons,
    equippedMeleeWeapon,
    meleeWeaponRanks,
    ownedSkins: Array.from(ownedSkinSet),
    equippedSkinId,
    ownedRelics: Array.from(ownedRelicSet),
    equippedRelicIds,
    monsterCores: clampInt(r.monsterCores, 0, 99999, def.monsterCores),
    monsterJournal,
    discoveredShrines,
    lastRestedShrineId,
    totalEnemiesDefeated: clampInt(r.totalEnemiesDefeated, 0, 999999, 0),
    totalBossesDefeated: clampInt(r.totalBossesDefeated, 0, 99999, 0),
    invasionsCleared: clampInt(r.invasionsCleared, 0, 9999, 0),
    trainingBestCombo: clampInt(r.trainingBestCombo, 0, 99999, 0),
    trainingTotalDamage: clampInt(r.trainingTotalDamage, 0, 9999999, 0),
  };
}

export function computeDerivedStats(rpg: RPGProgressData): DerivedCombatStats {
  const a = rpg.attributes;
  const skills = new Set(rpg.unlockedSkills);
  const weapon = MELEE_WEAPONS[rpg.equippedMeleeWeapon] ?? MELEE_WEAPONS.bare_fists;
  const weaponRank = rpg.meleeWeaponRanks[rpg.equippedMeleeWeapon] ?? 1;
  const rankMult = 1 + (weaponRank - 1) * 0.14;
  const skin = rpg.equippedSkinId;

  let relicMelee = 0;
  let relicHp = 0;
  let relicStamina = 0;
  let relicSpirit = 0;
  let relicCrit = 0;
  let relicSkill = 0;
  let relicDef = 0;
  for (const rid of rpg.equippedRelicIds) {
    const rel = COMBAT_RELIC_MAP[rid];
    if (!rel) continue;
    relicMelee += rel.bonusMeleePower ?? 0;
    relicHp += rel.bonusMaxHp ?? 0;
    relicStamina += rel.bonusMaxStamina ?? 0;
    relicSpirit += rel.bonusMaxSpirit ?? 0;
    relicCrit += rel.bonusCritPct ?? 0;
    relicSkill += rel.bonusSkillPower ?? 0;
    relicDef += rel.bonusDefense ?? 0;
  }

  let skinMeleeBonus = 0;
  let skinSpiritBonus = 0;
  let auraHex = weapon.trailColorHex;
  if (skin === 'crimson_striker') {
    skinMeleeBonus = 0.06;
    skinSpiritBonus = 0.05;
    auraHex = 0xf43f5e;
  } else if (skin === 'azure_storm') {
    skinMeleeBonus = 0.05;
    skinSpiritBonus = 0.08;
    auraHex = 0x38bdf8;
  } else if (skin === 'shadow_ronin') {
    skinMeleeBonus = 0.07;
    skinSpiritBonus = 0.10;
    auraHex = 0xa855f7;
  } else if (skin === 'aether_sage') {
    skinMeleeBonus = 0.04;
    skinSpiritBonus = 0.16;
    auraHex = 0x2dd4bf;
  } else if (skin === 'sovereign_gold') {
    skinMeleeBonus = 0.14;
    skinSpiritBonus = 0.14;
    auraHex = 0xfbbf24;
  }

  let skillMeleeBonus = 0;
  let skillRangedBonus = 0;
  let skillMaxSpiritBonus = 0;
  let skillSpiritRegenBonus = 0;
  let skillCritBonus = 0;
  let skillCritMultBonus = 0;
  let skillAtkSpeedBonus = 0;
  let skillDodgeBonus = 0;
  let skillReloadBonus = 0;
  let skillSpreadMult = 1.0;
  let skillRecoilMult = 1.0;
  let skillReachBonus = 0;
  let skillPowerMult = 1.0 + relicSkill * 0.015;
  let skillPoiseMult = 1.0;

  if (skills.has('brawler_iron_jaw')) skillPoiseMult += 0.25;
  if (skills.has('brawler_blazing_combo')) {
    skillMeleeBonus += 0.14;
    skillAtkSpeedBonus += 0.1;
  }
  if (skills.has('blade_edge_alignment')) skillCritBonus += 0.1;
  if (skills.has('blade_crescent_reach')) skillReachBonus += 0.55;
  if (skills.has('blade_weapon_resonance')) skillMeleeBonus += 0.2;
  if (skills.has('marksman_steady_aim')) {
    skillSpreadMult *= 0.65;
    skillRecoilMult *= 0.74;
  }
  if (skills.has('marksman_quick_draw')) skillReloadBonus += 0.28;
  if (skills.has('marksman_weakspot')) skillCritMultBonus += 0.22;
  if (skills.has('marksman_kinetic_chamber')) skillRangedBonus += 0.18;
  if (skills.has('marksman_deadeye')) skillCritBonus += 0.12;
  if (skills.has('spirit_well')) {
    skillMaxSpiritBonus += 30;
    skillSpiritRegenBonus += 4.5;
  }
  if (skills.has('spirit_anime_surge')) skillPowerMult += 0.22;
  if (skills.has('spirit_phantom_step')) skillDodgeBonus += 0.1;

  const maxHp = Math.round(115 + a.vitality * 16 + (rpg.level - 1) * 12 + relicHp);
  const maxStamina = Math.round(90 + a.stamina * 12 + (rpg.level - 1) * 4 + relicStamina);
  const maxSpirit = Math.round(75 + a.focus * 8 + (rpg.level - 1) * 3 + skillMaxSpiritBonus + relicSpirit);
  const meleePower = Math.round((weapon.baseDamage * rankMult + a.strength * 3.4 + (rpg.level - 1) * 2.4 + relicMelee) * (1 + skillMeleeBonus + skinMeleeBonus));
  const rangedPower = Math.round((18 + a.focus * 2.2 + a.agility * 1.4 + (rpg.level - 1) * 1.8) * (1 + skillRangedBonus));
  const skillPower = Math.round((28 + a.spirit * 4.2 + a.focus * 1.4 + (rpg.level - 1) * 2.8) * weapon.specialDamageMult * skillPowerMult * (1 + skinSpiritBonus));
  const critChance = Math.min(0.65, 0.05 + weapon.critBonus + a.agility * 0.011 + relicCrit + skillCritBonus);
  const critMult = 1.65 + skillCritMultBonus;
  const defense = Math.round(4 + a.vitality * 1.2 + (rpg.level - 1) * 0.9 + relicDef);
  const guardPoise = Math.round((30 + a.vitality * 3 + weapon.poiseDamage * 0.4) * skillPoiseMult);

  return {
    maxHp,
    maxStamina,
    maxSpirit,
    staminaRegen: 22 + a.stamina * 0.55,
    spiritRegen: 10 + a.focus * 0.4 + skillSpiritRegenBonus,
    meleePower,
    rangedPower,
    skillPower,
    critChance,
    critMult,
    defense,
    guardPoise,
    attackSpeedMult: Math.min(1.65, weapon.comboSpeedMult * (1 + (a.agility - 5) * 0.018 + skillAtkSpeedBonus)),
    dodgeIFramesSec: 0.28 + a.agility * 0.006 + skillDodgeBonus,
    cdrPct: Math.min(0.45, a.focus * 0.025),
    meleeReachBonus: skillReachBonus,
    spreadMult: skillSpreadMult,
    recoilMult: skillRecoilMult,
    reloadSpeedMult: 1 + skillReloadBonus + a.agility * 0.015,
    hasSeismicUppercut: skills.has('brawler_seismic_uppercut'),
    hasPerfectCounter: skills.has('brawler_perfect_counter'),
    hasDragonFist: skills.has('brawler_dragon_fist'),
    hasBladeTempest: skills.has('blade_tempest'),
    hasArcaneNova: skills.has('spirit_arcane_nova'),
    hasAscendedForm: skills.has('spirit_ascended_form'),
    hasRelentlessFlow: skills.has('blade_relentless_flow'),
    auraHex,
  };
}

export function allocateAttributePoint(
  rpg: RPGProgressData,
  key: AttributeKey
): { ok: boolean; reason?: string } {
  if (!ATTRIBUTE_KEYS.includes(key)) return { ok: false, reason: 'Invalid attribute' };
  if (rpg.unspentAttributePoints <= 0) return { ok: false, reason: 'No attribute points available' };
  if (rpg.attributes[key] >= 60) return { ok: false, reason: 'Attribute already at maximum (60)' };
  rpg.unspentAttributePoints -= 1;
  rpg.attributes[key] += 1;
  return { ok: true };
}

export function canUnlockSkill(rpg: RPGProgressData, node: SkillNodeDef): { ok: boolean; reason?: string } {
  if (rpg.unlockedSkills.includes(node.id)) return { ok: false, reason: 'Already unlocked' };
  if (rpg.level < node.requiredLevel) return { ok: false, reason: `Requires Level ${node.requiredLevel}` };
  if (rpg.unspentSkillPoints < node.costPoints) return { ok: false, reason: `Requires ${node.costPoints} Skill Point(s)` };
  if (node.prereqId && !rpg.unlockedSkills.includes(node.prereqId)) {
    const pre = SKILL_TREE_NODES.find((n) => n.id === node.prereqId);
    return { ok: false, reason: `Requires ${pre?.name ?? node.prereqId}` };
  }
  return { ok: true };
}

export function unlockSkillNode(rpg: RPGProgressData, nodeId: SkillNodeId): { ok: boolean; reason?: string } {
  const node = SKILL_TREE_NODES.find((n) => n.id === nodeId);
  if (!node) return { ok: false, reason: 'Unknown skill' };
  const check = canUnlockSkill(rpg, node);
  if (!check.ok) return check;
  rpg.unspentSkillPoints -= node.costPoints;
  rpg.unlockedSkills.push(nodeId);
  return { ok: true };
}

export function awardRPGXp(
  rpg: RPGProgressData,
  xpGain: number
): { levelsGained: number; newLevel: number; attrPointsGained: number; skillPointsGained: number } {
  let levelsGained = 0;
  let attrPointsGained = 0;
  let skillPointsGained = 0;
  rpg.xp += Math.max(0, Math.floor(xpGain));
  while (rpg.level < 99) {
    const req = xpRequiredForLevel(rpg.level);
    if (rpg.xp < req) break;
    rpg.xp -= req;
    rpg.level += 1;
    levelsGained += 1;
    attrPointsGained += 3;
    rpg.unspentAttributePoints += 3;
    if (rpg.level % 2 === 0 || rpg.level <= 4) {
      skillPointsGained += 1;
      rpg.unspentSkillPoints += 1;
    }
  }
  return { levelsGained, newLevel: rpg.level, attrPointsGained, skillPointsGained };
}

export function rollLootDrop(
  monsterId: MonsterFamilyId,
  isBoss: boolean,
  randomVal = Math.random()
): CombatRelicDef {
  let rarity: LootRarity = 'common';
  if (isBoss || randomVal > 0.92) rarity = 'legendary';
  else if (randomVal > 0.78) rarity = 'epic';
  else if (randomVal > 0.54) rarity = 'rare';
  else if (randomVal > 0.25) rarity = 'uncommon';

  const pool: Record<LootRarity, string[]> = {
    common: ['relic_striker_wraps'],
    uncommon: ['relic_verdant_charm'],
    rare: monsterId === 'lumen_wisp' ? ['relic_astral_prism'] : ['relic_rift_fang', 'relic_astral_prism'],
    epic: monsterId === 'alloy_colossus' ? ['relic_alloy_heart', 'relic_umbral_veil'] : ['relic_umbral_veil', 'relic_alloy_heart'],
    legendary: ['relic_skybreaker_sigil'],
  };
  const ids = pool[rarity];
  const picked = ids[Math.floor(Math.random() * ids.length)] ?? ids[0];
  return COMBAT_RELIC_MAP[picked];
}

export function recordMonsterDefeatInJournal(
  rpg: RPGProgressData,
  monsterId: MonsterFamilyId,
  isBoss: boolean
): void {
  const entry = rpg.monsterJournal[monsterId] ?? {
    discovered: true,
    kills: 0,
    bossDefeats: 0,
    lastSeenAt: null,
  };
  entry.discovered = true;
  entry.kills += 1;
  if (isBoss) entry.bossDefeats += 1;
  entry.lastSeenAt = Date.now();
  rpg.monsterJournal[monsterId] = entry;
  rpg.totalEnemiesDefeated += 1;
  if (isBoss) rpg.totalBossesDefeated += 1;
}
