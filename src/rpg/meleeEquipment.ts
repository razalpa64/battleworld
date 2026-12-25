export type MeleeWeaponId =
  | 'bare_fists'
  | 'storm_gauntlets'
  | 'neon_katana'
  | 'twin_daggers'
  | 'titanium_staff'
  | 'spirit_glaive'
  | 'gravity_hammer'
  | 'spectral_claws';

export type WeaponTrailStyle = 'fist_flare' | 'heavy_burst' | 'crescent_arc' | 'rapid_slash' | 'sweep_ring' | 'aether_wave' | 'seismic_slam' | 'wraith_claw';

export type LootRarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary';

export interface MeleeWeaponDef {
  id: MeleeWeaponId;
  name: string;
  styleLabel: string;
  description: string;
  rarity: LootRarity;
  baseDamage: number;
  comboSpeedMult: number; // >1 faster combos
  reach: number; // meters
  poiseDamage: number;
  spiritScaling: number; // 0..1 bonus from Spirit
  critBonus: number; // 0..0.3
  specialDamageMult: number;
  trailColorHex: number;
  trailStyle: WeaponTrailStyle;
  costCredits: number;
  costCores: number;
  unlockLevel: number;
}

export interface CharacterAuraSkinDef {
  id: string;
  name: string;
  title: string;
  description: string;
  costCredits: number;
  costCores: number;
  unlockLevel: number;
  outfitId: 'player_street' | 'player_tactical' | 'anime_hero' | 'samurai_warrior';
  tintHex: number;
  auraHex: number;
  trailOverrideHex?: number;
  bonusSpiritPct: number;
  bonusMeleePct: number;
}

export interface CombatRelicDef {
  id: string;
  name: string;
  rarity: LootRarity;
  description: string;
  bonusMeleePower?: number;
  bonusMaxHp?: number;
  bonusMaxStamina?: number;
  bonusMaxSpirit?: number;
  bonusCritPct?: number;
  bonusSkillPower?: number;
  bonusDefense?: number;
  colorHex: number;
}

export const RARITY_META: Record<LootRarity, { label: string; colorHex: number; textColor: string }> = {
  common: { label: 'Common', colorHex: 0xcbd5e1, textColor: '#cbd5e1' },
  uncommon: { label: 'Uncommon', colorHex: 0x4ade80, textColor: '#4ade80' },
  rare: { label: 'Rare', colorHex: 0x38bdf8, textColor: '#38bdf8' },
  epic: { label: 'Epic', colorHex: 0xc084fc, textColor: '#c084fc' },
  legendary: { label: 'Legendary', colorHex: 0xfbbf24, textColor: '#fbbf24' },
};

export const MELEE_WEAPONS: Record<MeleeWeaponId, MeleeWeaponDef> = {
  bare_fists: {
    id: 'bare_fists',
    name: 'Solara Martial Fists',
    styleLabel: 'Anime Hand-to-Hand',
    description: 'Balanced street-to-anime martial arts stance. Fast 3-hit strings, blazing impact sparks, zero stamina penalty.',
    rarity: 'common',
    baseDamage: 22,
    comboSpeedMult: 1.15,
    reach: 2.35,
    poiseDamage: 22,
    spiritScaling: 0.45,
    critBonus: 0.08,
    specialDamageMult: 1.15,
    trailColorHex: 0x38bdf8,
    trailStyle: 'fist_flare',
    costCredits: 0,
    costCores: 0,
    unlockLevel: 1,
  },
  storm_gauntlets: {
    id: 'storm_gauntlets',
    name: 'Riftbreaker Gauntlets',
    styleLabel: 'Heavy Brawler',
    description: 'Armored shockwave gauntlets forged from Solara alloy. Crushes enemy guard and amplifies heavy finishers.',
    rarity: 'uncommon',
    baseDamage: 30,
    comboSpeedMult: 0.96,
    reach: 2.55,
    poiseDamage: 40,
    spiritScaling: 0.5,
    critBonus: 0.09,
    specialDamageMult: 1.25,
    trailColorHex: 0xf59e0b,
    trailStyle: 'heavy_burst',
    costCredits: 850,
    costCores: 2,
    unlockLevel: 1,
  },
  neon_katana: {
    id: 'neon_katana',
    name: 'Solaris Edge Katana',
    styleLabel: 'Anime Blade',
    description: 'High-frequency urban blade leaving vivid cyan-crimson crescent trails. Wide cleave arc and razor criticals.',
    rarity: 'rare',
    baseDamage: 29,
    comboSpeedMult: 1.18,
    reach: 3.15,
    poiseDamage: 27,
    spiritScaling: 0.55,
    critBonus: 0.16,
    specialDamageMult: 1.24,
    trailColorHex: 0xf43f5e,
    trailStyle: 'crescent_arc',
    costCredits: 1500,
    costCores: 3,
    unlockLevel: 2,
  },
  twin_daggers: {
    id: 'twin_daggers',
    name: 'Mirage Fang Blades',
    styleLabel: 'Hyper Speed',
    description: 'Dual photon-edged daggers built for blinding anime rushdowns and multi-hit critical chains.',
    rarity: 'rare',
    baseDamage: 24,
    comboSpeedMult: 1.38,
    reach: 2.45,
    poiseDamage: 20,
    spiritScaling: 0.52,
    critBonus: 0.2,
    specialDamageMult: 1.18,
    trailColorHex: 0xa855f7,
    trailStyle: 'rapid_slash',
    costCredits: 1650,
    costCores: 3,
    unlockLevel: 3,
  },
  titanium_staff: {
    id: 'titanium_staff',
    name: 'Monolith Bo Staff',
    styleLabel: 'Long Reach Cleave',
    description: 'Reinforced alloy martial staff. Sweeps wide crowds and builds rapid poise breaks.',
    rarity: 'uncommon',
    baseDamage: 27,
    comboSpeedMult: 1.08,
    reach: 3.55,
    poiseDamage: 34,
    spiritScaling: 0.48,
    critBonus: 0.1,
    specialDamageMult: 1.2,
    trailColorHex: 0x22d3ee,
    trailStyle: 'sweep_ring',
    costCredits: 1100,
    costCores: 2,
    unlockLevel: 2,
  },
  spirit_glaive: {
    id: 'spirit_glaive',
    name: 'Aether Crescent Glaive',
    styleLabel: 'Supernatural Polearm',
    description: 'Infused with Solara ley-energy. Massive reach, sweeping luminous arcs, and immense Anime Art scaling.',
    rarity: 'epic',
    baseDamage: 35,
    comboSpeedMult: 1.04,
    reach: 3.8,
    poiseDamage: 38,
    spiritScaling: 0.85,
    critBonus: 0.14,
    specialDamageMult: 1.42,
    trailColorHex: 0x2dd4bf,
    trailStyle: 'aether_wave',
    costCredits: 2600,
    costCores: 5,
    unlockLevel: 4,
  },
  gravity_hammer: {
    id: 'gravity_hammer',
    name: 'Aurora Breaker Hammer',
    styleLabel: 'Colossus Crusher',
    description: 'Seismic impact maul that cracks the asphalt with every slam. Devastating poise break and boss stagger.',
    rarity: 'epic',
    baseDamage: 44,
    comboSpeedMult: 0.82,
    reach: 3.1,
    poiseDamage: 62,
    spiritScaling: 0.42,
    critBonus: 0.11,
    specialDamageMult: 1.5,
    trailColorHex: 0xfbbf24,
    trailStyle: 'seismic_slam',
    costCredits: 2900,
    costCores: 6,
    unlockLevel: 5,
  },
  spectral_claws: {
    id: 'spectral_claws',
    name: 'Moonveil Talons',
    styleLabel: 'Phantom Assassin',
    description: 'Supernatural wraith claws pulsing with twilight flame. Ultra-fast anime slashes with life-steal spirit resonance.',
    rarity: 'legendary',
    baseDamage: 38,
    comboSpeedMult: 1.32,
    reach: 2.75,
    poiseDamage: 32,
    spiritScaling: 0.92,
    critBonus: 0.22,
    specialDamageMult: 1.48,
    trailColorHex: 0xc084fc,
    trailStyle: 'wraith_claw',
    costCredits: 4200,
    costCores: 8,
    unlockLevel: 6,
  },
};

export const MELEE_WEAPON_LIST: MeleeWeaponDef[] = Object.values(MELEE_WEAPONS);

export const CHARACTER_AURA_SKINS: CharacterAuraSkinDef[] = [
  {
    id: 'solara_vanguard',
    name: 'Solara Vanguard',
    title: 'Urban Martial Streetwear',
    description: 'Crisp coastal streetwear silhouette with electric cyan combat sparks.',
    costCredits: 0,
    costCores: 0,
    unlockLevel: 1,
    outfitId: 'player_street',
    tintHex: 0xffffff,
    auraHex: 0x00e5ff,
    bonusSpiritPct: 0,
    bonusMeleePct: 0,
  },
  {
    id: 'crimson_striker',
    name: 'Crimson Striker',
    title: 'Solaris Katana Style',
    description: 'Fierce crimson-coral anime aura with heightened melee pressure.',
    costCredits: 900,
    costCores: 1,
    unlockLevel: 1,
    outfitId: 'anime_hero',
    tintHex: 0xffe4e6,
    auraHex: 0xf43f5e,
    trailOverrideHex: 0xf43f5e,
    bonusSpiritPct: 0.05,
    bonusMeleePct: 0.06,
  },
  {
    id: 'azure_storm',
    name: 'Azure Storm',
    title: 'Coastal Tactical Ronin',
    description: 'Tactical storm-blue aura that sharpens agility and focus.',
    costCredits: 1200,
    costCores: 2,
    unlockLevel: 2,
    outfitId: 'player_tactical',
    tintHex: 0xe0f2fe,
    auraHex: 0x38bdf8,
    bonusSpiritPct: 0.08,
    bonusMeleePct: 0.05,
  },
  {
    id: 'shadow_ronin',
    name: 'Shadow Ronin',
    title: 'Moonveil Duelist',
    description: 'Sleek midnight-violet martial aura favored by night hunters.',
    costCredits: 1600,
    costCores: 3,
    unlockLevel: 3,
    outfitId: 'samurai_warrior',
    tintHex: 0xede9fe,
    auraHex: 0xa855f7,
    trailOverrideHex: 0xc084fc,
    bonusSpiritPct: 0.1,
    bonusMeleePct: 0.07,
  },
  {
    id: 'aether_sage',
    name: 'Aether Sage',
    title: 'Spirit Ley-Weaver',
    description: 'Luminous teal-emerald ley aura amplifying supernatural anime arts.',
    costCredits: 2200,
    costCores: 4,
    unlockLevel: 4,
    outfitId: 'anime_hero',
    tintHex: 0xccfbf1,
    auraHex: 0x2dd4bf,
    trailOverrideHex: 0x2dd4bf,
    bonusSpiritPct: 0.16,
    bonusMeleePct: 0.04,
  },
  {
    id: 'sovereign_gold',
    name: 'Sovereign Gold',
    title: 'Skybreaker Champion',
    description: 'Radiant gold-white anime aura reserved for Solara Bay apex champions.',
    costCredits: 3400,
    costCores: 6,
    unlockLevel: 5,
    outfitId: 'samurai_warrior',
    tintHex: 0xfef3c7,
    auraHex: 0xfbbf24,
    trailOverrideHex: 0xfbbf24,
    bonusSpiritPct: 0.14,
    bonusMeleePct: 0.14,
  },
];

export const COMBAT_RELICS: CombatRelicDef[] = [
  {
    id: 'relic_striker_wraps',
    name: 'Striker Handwraps',
    rarity: 'common',
    description: 'Woven martial wraps that steady every punch.',
    bonusMeleePower: 3,
    colorHex: 0xcbd5e1,
  },
  {
    id: 'relic_verdant_charm',
    name: 'Verdant Bark Charm',
    rarity: 'uncommon',
    description: 'Warm forest talisman that reinforces vitality and stamina.',
    bonusMaxHp: 22,
    bonusMaxStamina: 16,
    colorHex: 0x4ade80,
  },
  {
    id: 'relic_astral_prism',
    name: 'Lumen Prism',
    rarity: 'rare',
    description: 'Condensed starlight that expands Spirit reserves and skill output.',
    bonusMaxSpirit: 24,
    bonusSkillPower: 7,
    colorHex: 0x38bdf8,
  },
  {
    id: 'relic_rift_fang',
    name: 'Rift Fang Pendant',
    rarity: 'rare',
    description: 'Sleek obsidian fang that sharpens critical strikes.',
    bonusMeleePower: 6,
    bonusCritPct: 0.06,
    colorHex: 0xf43f5e,
  },
  {
    id: 'relic_umbral_veil',
    name: 'Moonveil Ribbon',
    rarity: 'epic',
    description: 'Woven mist cloth boosting Spirit arts, crit rate, and stamina.',
    bonusMeleePower: 8,
    bonusMaxStamina: 28,
    bonusMaxSpirit: 30,
    bonusCritPct: 0.08,
    colorHex: 0xc084fc,
  },
  {
    id: 'relic_alloy_heart',
    name: 'Alloy Reactor Heart',
    rarity: 'epic',
    description: 'Precision dynamo reinforcing armor, health, and melee force.',
    bonusMaxHp: 45,
    bonusMeleePower: 12,
    bonusDefense: 8,
    colorHex: 0x00e5ff,
  },
  {
    id: 'relic_skybreaker_sigil',
    name: 'Skybreaker Sovereign Sigil',
    rarity: 'legendary',
    description: 'Radiant crest of the Storm Titan. Transforms martial and supernatural mastery.',
    bonusMeleePower: 18,
    bonusMaxHp: 65,
    bonusMaxStamina: 40,
    bonusMaxSpirit: 45,
    bonusCritPct: 0.12,
    bonusSkillPower: 16,
    bonusDefense: 12,
    colorHex: 0xfbbf24,
  },
];

export const COMBAT_RELIC_MAP: Record<string, CombatRelicDef> = Object.fromEntries(
  COMBAT_RELICS.map((r) => [r.id, r])
);
