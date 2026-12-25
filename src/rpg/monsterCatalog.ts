export type MonsterFamilyId =
  | 'mossback_stalker'
  | 'lumen_wisp'
  | 'thornbound_guardian'
  | 'moonveil_phantom'
  | 'rift_hound'
  | 'alloy_colossus'
  | 'neon_wraith'
  | 'skybreaker_titan';

export type EnemyDifficultyTier = 'novice' | 'standard' | 'veteran' | 'elite' | 'boss';

export type SupernaturalAbilityKind =
  | 'briar_pounce'
  | 'spore_cloud'
  | 'arcane_bolt'
  | 'blink_shift'
  | 'pulse_radiance'
  | 'rootquake_slam'
  | 'bramble_aegis'
  | 'thorn_volley'
  | 'shadow_step'
  | 'crescent_wave'
  | 'veil_phase'
  | 'rift_lunge'
  | 'void_howl'
  | 'seismic_stomp'
  | 'plasma_barrage'
  | 'overdrive_core'
  | 'cyber_dash_slash'
  | 'neon_shuriken'
  | 'grid_overload'
  | 'thunderclap_cleave'
  | 'storm_pillars'
  | 'cataclysm_rift';

export interface SupernaturalAbilityDef {
  id: SupernaturalAbilityKind;
  name: string;
  description: string;
  kind: 'dash_strike' | 'aoe_ring' | 'projectile_fan' | 'blink_strike' | 'buff_shield' | 'summon_pulse';
  cooldownSec: number;
  telegraphSec: number;
  damage: number;
  radius: number;
  range: number;
  colorHex: number;
  knockback: number;
  unlockPhase: number; // 1, 2, or 3 for bosses
}

export interface MonsterFamilyDef {
  id: MonsterFamilyId;
  name: string;
  title: string;
  habitat: string;
  lore: string;
  weakness: string;
  elementalTheme: 'verdant' | 'astral' | 'terra' | 'umbral' | 'rift' | 'alloy' | 'neon' | 'storm';
  primaryColor: number;
  accentColor: number;
  auraColor: number;
  scale: number;
  height: number;
  baseHp: number;
  baseDamage: number;
  baseSpeed: number;
  basePoise: number;
  xpReward: number;
  creditReward: number;
  coreDropChance: number;
  defaultTier: EnemyDifficultyTier;
  canBeBoss: boolean;
  bossPhases: number;
  preferredDistrict: 'forest' | 'city' | 'harbor' | 'mountain' | 'any';
  lootHint: string;
  abilities: SupernaturalAbilityDef[];
}

export interface DifficultyTierModifiers {
  tier: EnemyDifficultyTier;
  label: string;
  hpMult: number;
  damageMult: number;
  speedMult: number;
  aggression: number; // 0..1
  blockChance: number; // 0..1
  dodgeChance: number; // 0..1
  telegraphScale: number; // higher = slower windup
  cooldownMult: number;
  xpMult: number;
}

export const ENEMY_DIFFICULTY_TIERS: Record<EnemyDifficultyTier, DifficultyTierModifiers> = {
  novice: {
    tier: 'novice',
    label: 'Novice',
    hpMult: 0.72,
    damageMult: 0.65,
    speedMult: 0.82,
    aggression: 0.35,
    blockChance: 0.04,
    dodgeChance: 0.02,
    telegraphScale: 1.45,
    cooldownMult: 1.35,
    xpMult: 0.85,
  },
  standard: {
    tier: 'standard',
    label: 'Standard',
    hpMult: 1.0,
    damageMult: 1.0,
    speedMult: 1.0,
    aggression: 0.58,
    blockChance: 0.14,
    dodgeChance: 0.08,
    telegraphScale: 1.12,
    cooldownMult: 1.0,
    xpMult: 1.0,
  },
  veteran: {
    tier: 'veteran',
    label: 'Veteran',
    hpMult: 1.28,
    damageMult: 1.22,
    speedMult: 1.12,
    aggression: 0.74,
    blockChance: 0.26,
    dodgeChance: 0.18,
    telegraphScale: 0.92,
    cooldownMult: 0.85,
    xpMult: 1.35,
  },
  elite: {
    tier: 'elite',
    label: 'Elite',
    hpMult: 1.65,
    damageMult: 1.42,
    speedMult: 1.18,
    aggression: 0.86,
    blockChance: 0.32,
    dodgeChance: 0.22,
    telegraphScale: 0.82,
    cooldownMult: 0.72,
    xpMult: 1.8,
  },
  boss: {
    tier: 'boss',
    label: 'Apex Boss',
    hpMult: 3.4,
    damageMult: 1.68,
    speedMult: 1.14,
    aggression: 0.92,
    blockChance: 0.36,
    dodgeChance: 0.16,
    telegraphScale: 0.96,
    cooldownMult: 0.66,
    xpMult: 3.2,
  },
};

export const MONSTER_FAMILIES: Record<MonsterFamilyId, MonsterFamilyDef> = {
  mossback_stalker: {
    id: 'mossback_stalker',
    name: 'Mossback Stalker',
    title: 'Verdant Forest Ambush Predator',
    habitat: 'Whispering Wilds & Sierra Trails',
    lore: 'Camouflaged beasts fused with ancient Solara flora. They lie dormant beside mossy boulders before lunging through pine mist.',
    weakness: 'Heavy strikes & Ember/Impact bursts',
    elementalTheme: 'verdant',
    primaryColor: 0x2f6f4e,
    accentColor: 0x6ee7b7,
    auraColor: 0x34d399,
    scale: 1.08,
    height: 1.65,
    baseHp: 95,
    baseDamage: 14,
    baseSpeed: 4.9,
    basePoise: 28,
    xpReward: 75,
    creditReward: 110,
    coreDropChance: 0.35,
    defaultTier: 'novice',
    canBeBoss: false,
    bossPhases: 1,
    preferredDistrict: 'forest',
    lootHint: 'Verdant Core · Uncommon Charms',
    abilities: [
      {
        id: 'briar_pounce',
        name: 'Briar Pounce',
        description: 'Coils and launches forward in a thorny lunge.',
        kind: 'dash_strike',
        cooldownSec: 5.2,
        telegraphSec: 0.62,
        damage: 18,
        radius: 2.1,
        range: 9.5,
        colorHex: 0x34d399,
        knockback: 8.5,
        unlockPhase: 1,
      },
      {
        id: 'spore_cloud',
        name: 'Spore Cloud',
        description: 'Releases a pulsing verdant shockwave around itself.',
        kind: 'aoe_ring',
        cooldownSec: 7.4,
        telegraphSec: 0.85,
        damage: 15,
        radius: 4.6,
        range: 5.0,
        colorHex: 0x4ade80,
        knockback: 5.0,
        unlockPhase: 1,
      },
    ],
  },
  lumen_wisp: {
    id: 'lumen_wisp',
    name: 'Lumen Wisp',
    title: 'Astral Forest Spirit',
    habitat: 'Whispering Wilds & Misty Coastline',
    lore: 'Floating crystalline lights born where Solara Bay ley-lines cross pine groves. Harmless from afar, deadly in resonant swarms.',
    weakness: 'Agile dodges & Ranged precision',
    elementalTheme: 'astral',
    primaryColor: 0x38bdf8,
    accentColor: 0xe0f2fe,
    auraColor: 0x7dd3fc,
    scale: 0.95,
    height: 1.45,
    baseHp: 78,
    baseDamage: 15,
    baseSpeed: 5.4,
    basePoise: 20,
    xpReward: 85,
    creditReward: 125,
    coreDropChance: 0.42,
    defaultTier: 'novice',
    canBeBoss: false,
    bossPhases: 1,
    preferredDistrict: 'forest',
    lootHint: 'Astral Shard · Spirit Relics',
    abilities: [
      {
        id: 'arcane_bolt',
        name: 'Lumen Bolt',
        description: 'Fires a crisp seeking starlight bolt.',
        kind: 'projectile_fan',
        cooldownSec: 4.2,
        telegraphSec: 0.58,
        damage: 16,
        radius: 1.5,
        range: 16.0,
        colorHex: 0x38bdf8,
        knockback: 4.5,
        unlockPhase: 1,
      },
      {
        id: 'blink_shift',
        name: 'Blink Shift',
        description: 'Phases backward and reappears in a flash of cyan starlight.',
        kind: 'blink_strike',
        cooldownSec: 6.4,
        telegraphSec: 0.45,
        damage: 13,
        radius: 2.4,
        range: 11.0,
        colorHex: 0x7dd3fc,
        knockback: 4.0,
        unlockPhase: 1,
      },
      {
        id: 'pulse_radiance',
        name: 'Pulse Radiance',
        description: 'Emits an expanding ring of blinding astral resonance.',
        kind: 'aoe_ring',
        cooldownSec: 8.2,
        telegraphSec: 0.78,
        damage: 19,
        radius: 5.2,
        range: 5.5,
        colorHex: 0xbae6fd,
        knockback: 6.5,
        unlockPhase: 2,
      },
    ],
  },
  thornbound_guardian: {
    id: 'thornbound_guardian',
    name: 'Thornbound Guardian',
    title: 'Ancient Ruin Sentinel',
    habitat: 'Whispering Wilds Ruins & Sierra Falls',
    lore: 'Living suits of woven ironwood and obsidian stone sworn to guard the forgotten shrines of Solara.',
    weakness: 'Perfect Parry & Heavy Guard Breakers',
    elementalTheme: 'terra',
    primaryColor: 0x57534e,
    accentColor: 0xf59e0b,
    auraColor: 0xfbbf24,
    scale: 1.48,
    height: 2.35,
    baseHp: 195,
    baseDamage: 22,
    baseSpeed: 3.6,
    basePoise: 64,
    xpReward: 155,
    creditReward: 210,
    coreDropChance: 0.62,
    defaultTier: 'veteran',
    canBeBoss: true,
    bossPhases: 2,
    preferredDistrict: 'forest',
    lootHint: 'Terra Core · Rare Heavy Equipment',
    abilities: [
      {
        id: 'rootquake_slam',
        name: 'Rootquake Slam',
        description: 'Slams the earth sending out a jagged golden shockwave.',
        kind: 'aoe_ring',
        cooldownSec: 6.8,
        telegraphSec: 0.92,
        damage: 28,
        radius: 5.6,
        range: 6.2,
        colorHex: 0xf59e0b,
        knockback: 11.5,
        unlockPhase: 1,
      },
      {
        id: 'bramble_aegis',
        name: 'Bramble Aegis',
        description: 'Hardens bark armor and pulses retaliatory thorn energy.',
        kind: 'buff_shield',
        cooldownSec: 9.5,
        telegraphSec: 0.7,
        damage: 12,
        radius: 3.6,
        range: 4.0,
        colorHex: 0x84cc16,
        knockback: 5.0,
        unlockPhase: 1,
      },
      {
        id: 'thorn_volley',
        name: 'Thorn Volley',
        description: 'Launches three razor-sharp amber spikes forward.',
        kind: 'projectile_fan',
        cooldownSec: 6.0,
        telegraphSec: 0.68,
        damage: 22,
        radius: 1.8,
        range: 15.0,
        colorHex: 0xfbbf24,
        knockback: 6.0,
        unlockPhase: 2,
      },
    ],
  },
  moonveil_phantom: {
    id: 'moonveil_phantom',
    name: 'Moonveil Phantom',
    title: 'Umbral Mist Duelist',
    habitat: 'Solara Night Streets & Ironworks Harbor',
    lore: 'Silent apparitions born from twilight reflections along the bay, wielding crescent blades of condensed moonlight.',
    weakness: 'Lock-On Tracking & Spirit Bursts',
    elementalTheme: 'umbral',
    primaryColor: 0x6d28d9,
    accentColor: 0xc4b5fd,
    auraColor: 0xa855f7,
    scale: 1.12,
    height: 1.88,
    baseHp: 138,
    baseDamage: 20,
    baseSpeed: 5.8,
    basePoise: 34,
    xpReward: 140,
    creditReward: 195,
    coreDropChance: 0.55,
    defaultTier: 'veteran',
    canBeBoss: true,
    bossPhases: 2,
    preferredDistrict: 'harbor',
    lootHint: 'Umbral Core · Epic Spectral Claws',
    abilities: [
      {
        id: 'shadow_step',
        name: 'Shadow Step',
        description: 'Vanishes into violet mist and strikes from your flank.',
        kind: 'blink_strike',
        cooldownSec: 5.4,
        telegraphSec: 0.52,
        damage: 24,
        radius: 2.6,
        range: 12.5,
        colorHex: 0xa855f7,
        knockback: 6.5,
        unlockPhase: 1,
      },
      {
        id: 'crescent_wave',
        name: 'Moonlit Crescent',
        description: 'Sends a sweeping violet crescent blade across the ground.',
        kind: 'projectile_fan',
        cooldownSec: 5.8,
        telegraphSec: 0.62,
        damage: 23,
        radius: 2.2,
        range: 17.5,
        colorHex: 0xc084fc,
        knockback: 7.5,
        unlockPhase: 1,
      },
      {
        id: 'veil_phase',
        name: 'Veil Phase',
        description: 'Unleashes an umbral nova that blinks and recoils nearby foes.',
        kind: 'aoe_ring',
        cooldownSec: 8.0,
        telegraphSec: 0.8,
        damage: 25,
        radius: 5.8,
        range: 6.2,
        colorHex: 0x9333ea,
        knockback: 10.0,
        unlockPhase: 2,
      },
    ],
  },
  rift_hound: {
    id: 'rift_hound',
    name: 'Rift Hound',
    title: 'Dimensional Breach Stalker',
    habitat: 'City Invasions & Sierra Fissures',
    lore: 'Predatory hunters that sprint through glowing crimson rifts during Solara incursions, hunting in ruthless packs.',
    weakness: 'Dodge Counter & Heavy Knockback',
    elementalTheme: 'rift',
    primaryColor: 0x991b1b,
    accentColor: 0xf43f5e,
    auraColor: 0xfb7185,
    scale: 1.15,
    height: 1.52,
    baseHp: 132,
    baseDamage: 21,
    baseSpeed: 6.5,
    basePoise: 30,
    xpReward: 135,
    creditReward: 180,
    coreDropChance: 0.52,
    defaultTier: 'standard',
    canBeBoss: false,
    bossPhases: 1,
    preferredDistrict: 'city',
    lootHint: 'Rift Core · Uncommon Agility Relics',
    abilities: [
      {
        id: 'rift_lunge',
        name: 'Rift Lunge',
        description: 'Surges in a crimson blur across the street with claw energy.',
        kind: 'dash_strike',
        cooldownSec: 4.4,
        telegraphSec: 0.5,
        damage: 23,
        radius: 2.3,
        range: 11.5,
        colorHex: 0xf43f5e,
        knockback: 9.0,
        unlockPhase: 1,
      },
      {
        id: 'void_howl',
        name: 'Void Howl',
        description: 'Unleashes a crimson rift ring that rattles poise and staggers.',
        kind: 'aoe_ring',
        cooldownSec: 7.2,
        telegraphSec: 0.76,
        damage: 18,
        radius: 5.0,
        range: 5.5,
        colorHex: 0xfb7185,
        knockback: 8.5,
        unlockPhase: 1,
      },
    ],
  },
  alloy_colossus: {
    id: 'alloy_colossus',
    name: 'Alloy Colossus',
    title: 'Siege-Class Automaton Titan',
    habitat: 'Aurora Downtown & Ironworks Docks Invasions',
    lore: 'Massive runic-alloy constructs breached from Solara subterranean vaults. Heavy armor resists weak flurries.',
    weakness: 'Flank Dashes, Guard Breakers & Thunder Specials',
    elementalTheme: 'alloy',
    primaryColor: 0x334155,
    accentColor: 0x38bdf8,
    auraColor: 0x00e5ff,
    scale: 1.65,
    height: 2.75,
    baseHp: 285,
    baseDamage: 28,
    baseSpeed: 3.4,
    basePoise: 82,
    xpReward: 220,
    creditReward: 310,
    coreDropChance: 0.78,
    defaultTier: 'elite',
    canBeBoss: true,
    bossPhases: 3,
    preferredDistrict: 'city',
    lootHint: 'Alloy Core · Epic Gravity Hammer & Armor',
    abilities: [
      {
        id: 'seismic_stomp',
        name: 'Seismic Stomp',
        description: 'Slams the asphalt sending out a glowing cyan seismic ring.',
        kind: 'aoe_ring',
        cooldownSec: 6.2,
        telegraphSec: 0.88,
        damage: 32,
        radius: 6.4,
        range: 7.0,
        colorHex: 0x00e5ff,
        knockback: 12.5,
        unlockPhase: 1,
      },
      {
        id: 'plasma_barrage',
        name: 'Plasma Barrage',
        description: 'Fires a 3-bolt burst of condensed cyan plasma.',
        kind: 'projectile_fan',
        cooldownSec: 5.6,
        telegraphSec: 0.72,
        damage: 25,
        radius: 2.0,
        range: 19.0,
        colorHex: 0x38bdf8,
        knockback: 7.0,
        unlockPhase: 1,
      },
      {
        id: 'overdrive_core',
        name: 'Overdrive Core',
        description: 'Overclocks its reactor core with twin explosive pulses.',
        kind: 'summon_pulse',
        cooldownSec: 8.8,
        telegraphSec: 0.95,
        damage: 36,
        radius: 7.6,
        range: 8.0,
        colorHex: 0x22d3ee,
        knockback: 14.0,
        unlockPhase: 2,
      },
    ],
  },
  neon_wraith: {
    id: 'neon_wraith',
    name: 'Neon Wraith',
    title: 'Cyber-Phantom Shinobi',
    habitat: 'Aurora Plaza Night Invasions',
    lore: 'Hyper-agile urban spirits crackling with neon magenta voltage, dashing between skyscrapers in bursts of static light.',
    weakness: 'Timed Perfect Parry & Rapid Combos',
    elementalTheme: 'neon',
    primaryColor: 0x0f172a,
    accentColor: 0xf472b6,
    auraColor: 0xe879f9,
    scale: 1.12,
    height: 1.92,
    baseHp: 168,
    baseDamage: 24,
    baseSpeed: 6.4,
    basePoise: 38,
    xpReward: 185,
    creditReward: 255,
    coreDropChance: 0.68,
    defaultTier: 'elite',
    canBeBoss: true,
    bossPhases: 2,
    preferredDistrict: 'city',
    lootHint: 'Neon Core · Rare Neon Katana Mods',
    abilities: [
      {
        id: 'cyber_dash_slash',
        name: 'Cyber Dash Slash',
        description: 'Blinks forward leaving a magenta neon slash arc.',
        kind: 'dash_strike',
        cooldownSec: 4.6,
        telegraphSec: 0.48,
        damage: 27,
        radius: 2.5,
        range: 12.0,
        colorHex: 0xe879f9,
        knockback: 8.0,
        unlockPhase: 1,
      },
      {
        id: 'neon_shuriken',
        name: 'Neon Arc Fan',
        description: 'Throws twin razor arcs of pink-cyan light.',
        kind: 'projectile_fan',
        cooldownSec: 5.0,
        telegraphSec: 0.55,
        damage: 22,
        radius: 1.9,
        range: 16.5,
        colorHex: 0xf472b6,
        knockback: 5.5,
        unlockPhase: 1,
      },
      {
        id: 'grid_overload',
        name: 'Grid Overload',
        description: 'Detonates a high-voltage ring across the pavement.',
        kind: 'aoe_ring',
        cooldownSec: 7.4,
        telegraphSec: 0.78,
        damage: 31,
        radius: 6.0,
        range: 6.5,
        colorHex: 0xf0abfc,
        knockback: 11.0,
        unlockPhase: 2,
      },
    ],
  },
  skybreaker_titan: {
    id: 'skybreaker_titan',
    name: 'Skybreaker Titan',
    title: 'Apex Sovereign of the Rift Storm',
    habitat: 'Sierra Crest Summit & Apex City Incursions',
    lore: 'A towering storm-forged colossus wreathed in azure lightning and fractured monolith shards. Requires mastery of dodges, parries, and anime skills.',
    weakness: 'Perfect Parries, Supernatural Arts & Endurance',
    elementalTheme: 'storm',
    primaryColor: 0x1e293b,
    accentColor: 0xfacc15,
    auraColor: 0x38bdf8,
    scale: 1.95,
    height: 3.25,
    baseHp: 420,
    baseDamage: 34,
    baseSpeed: 3.8,
    basePoise: 100,
    xpReward: 460,
    creditReward: 620,
    coreDropChance: 1.0,
    defaultTier: 'boss',
    canBeBoss: true,
    bossPhases: 3,
    preferredDistrict: 'mountain',
    lootHint: 'Titan Sovereign Core · Legendary Relics & Skin',
    abilities: [
      {
        id: 'thunderclap_cleave',
        name: 'Thunderclap Cleave',
        description: 'Executes a massive lightning-infused cleave shockwave.',
        kind: 'dash_strike',
        cooldownSec: 5.2,
        telegraphSec: 0.84,
        damage: 38,
        radius: 4.2,
        range: 12.5,
        colorHex: 0xfacc15,
        knockback: 14.0,
        unlockPhase: 1,
      },
      {
        id: 'storm_pillars',
        name: 'Storm Pillars',
        description: 'Summons twin columns of storm energy radiating outwards.',
        kind: 'aoe_ring',
        cooldownSec: 6.8,
        telegraphSec: 0.94,
        damage: 40,
        radius: 7.8,
        range: 8.5,
        colorHex: 0x38bdf8,
        knockback: 13.0,
        unlockPhase: 1,
      },
      {
        id: 'cataclysm_rift',
        name: 'Cataclysm Rift',
        description: 'Tears open a triple storm-rift barrage around the arena.',
        kind: 'summon_pulse',
        cooldownSec: 8.2,
        telegraphSec: 1.05,
        damage: 46,
        radius: 9.2,
        range: 12.0,
        colorHex: 0x818cf8,
        knockback: 16.5,
        unlockPhase: 2,
      },
    ],
  },
};

export const MONSTER_FAMILY_LIST: MonsterFamilyDef[] = Object.values(MONSTER_FAMILIES);

export function getBossPhaseForHp(hpRatio: number, maxPhases: number): number {
  if (maxPhases <= 1) return 1;
  if (maxPhases === 2) return hpRatio <= 0.5 ? 2 : 1;
  if (hpRatio <= 0.33) return 3;
  if (hpRatio <= 0.66) return 2;
  return 1;
}
