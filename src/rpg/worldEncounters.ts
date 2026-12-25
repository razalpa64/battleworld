import { MonsterFamilyId } from './monsterCatalog';
import { EnemyDifficultyTier } from './monsterCatalog';

export interface SafeRestingPoint {
  id: string;
  name: string;
  district: string;
  x: number;
  z: number;
  heading: number;
  radius: number;
  colorHex: number;
  description: string;
}

export interface CityInvasionZone {
  id: string;
  name: string;
  district: string;
  x: number;
  z: number;
  radius: number;
  waves: number;
  primaryMonsters: MonsterFamilyId[];
  bossMonster: MonsterFamilyId;
  tier: EnemyDifficultyTier;
  rewardCredits: number;
  rewardXp: number;
  desc: string;
}

export interface ForestWildsSpawnPoint {
  id: string;
  regionName: string;
  x: number;
  z: number;
  patrolRadius: number;
  monsters: {
    familyId: MonsterFamilyId;
    tier: EnemyDifficultyTier;
    count: number;
    isBoss?: boolean;
  }[];
}

export type TrainingOpponentPresetId =
  | 'static_dummy'
  | 'sparring_easy'
  | 'sparring_medium'
  | 'vanguard_hard'
  | 'boss_automaton'
  | 'target_gallery';

export interface TrainingOpponentPreset {
  id: TrainingOpponentPresetId;
  name: string;
  subtitle: string;
  familyId: MonsterFamilyId;
  tier: EnemyDifficultyTier;
  isPassiveDummy?: boolean;
  respawnSec: number;
  desc: string;
}

export const TRAINING_ARENA_CENTER = { x: 116, z: -60, heading: 0 };

export const SAFE_RESTING_POINTS: SafeRestingPoint[] = [
  {
    id: 'shrine_aurora_plaza',
    name: 'Aurora Lantern Sanctuary',
    district: 'Aurora Downtown',
    x: 20,
    z: -24,
    heading: 0,
    radius: 8.5,
    colorHex: 0x00e5ff,
    description: 'Safe resting sanctuary in Solara Plaza. Rest to restore HP, Stamina, Spirit & Ammo.',
  },
  {
    id: 'shrine_pacific_marina',
    name: 'Marina Beacon Shrine',
    district: 'Pacific Waterfront',
    x: 298,
    z: 12,
    heading: Math.PI / 2,
    radius: 8.5,
    colorHex: 0x38bdf8,
    description: 'Coastal lantern sanctuary overlooking Solaris Pier.',
  },
  {
    id: 'shrine_whispering_wilds',
    name: 'Whispering Wilds Sanctuary',
    district: 'Whispering Wilds Forest',
    x: -245,
    z: -225,
    heading: 0.4,
    radius: 9.5,
    colorHex: 0x34d399,
    description: 'Ancient forest shrine on the edge of the Whispering Wilds monster region.',
  },
  {
    id: 'shrine_sierra_summit',
    name: 'Sierra Crest Summit Shrine',
    district: 'Sierra Crest Highlands',
    x: -52,
    z: -285,
    heading: 0.2,
    radius: 10.0,
    colorHex: 0xfbbf24,
    description: 'Highland sanctuary near Sierra Falls and the Skybreaker Titan arena.',
  },
];

export const CITY_INVASION_ZONES: CityInvasionZone[] = [
  {
    id: 'invasion_aurora_plaza',
    name: 'Aurora Plaza Rift Breach',
    district: 'Aurora Downtown',
    x: 20,
    z: -18,
    radius: 22,
    waves: 2,
    primaryMonsters: ['rift_hound', 'neon_wraith', 'lumen_wisp'],
    bossMonster: 'neon_wraith',
    tier: 'standard',
    rewardCredits: 950,
    rewardXp: 420,
    desc: 'Dimensional rift opening in front of Aurora Plaza — repel 2 monster waves and defeat the Neon Wraith Alpha.',
  },
  {
    id: 'invasion_downtown_blvd',
    name: 'Boulevard Alloy Siege',
    district: 'Aurora Downtown',
    x: -86,
    z: -24,
    radius: 24,
    waves: 2,
    primaryMonsters: ['rift_hound', 'moonveil_phantom', 'neon_wraith'],
    bossMonster: 'alloy_colossus',
    tier: 'veteran',
    rewardCredits: 1400,
    rewardXp: 620,
    desc: 'An Alloy Colossus has breached Downtown Boulevard. Clear the rift pack and shatter its reactor core.',
  },
  {
    id: 'invasion_marina',
    name: 'Solaris Pier Mist Incursion',
    district: 'Pacific Waterfront',
    x: 295,
    z: -32,
    radius: 22,
    waves: 2,
    primaryMonsters: ['lumen_wisp', 'moonveil_phantom', 'rift_hound'],
    bossMonster: 'moonveil_phantom',
    tier: 'veteran',
    rewardCredits: 1250,
    rewardXp: 560,
    desc: 'Moonveil Phantoms are emerging from the Pacific sea-mist along the boardwalk.',
  },
  {
    id: 'invasion_ironworks',
    name: 'Ironworks Docks Titan Assault',
    district: 'Ironworks Docks',
    x: 318,
    z: 210,
    radius: 25,
    waves: 2,
    primaryMonsters: ['alloy_colossus', 'rift_hound', 'neon_wraith'],
    bossMonster: 'alloy_colossus',
    tier: 'elite',
    rewardCredits: 1750,
    rewardXp: 780,
    desc: 'Heavy seismic signatures detected at Ironworks Docks — boss-class Alloy Colossus inbound.',
  },
  {
    id: 'invasion_sierra_summit',
    name: 'Skybreaker Sovereign Awakening',
    district: 'Sierra Crest Highlands',
    x: -52,
    z: -312,
    radius: 26,
    waves: 1,
    primaryMonsters: ['thornbound_guardian', 'lumen_wisp'],
    bossMonster: 'skybreaker_titan',
    tier: 'boss',
    rewardCredits: 2600,
    rewardXp: 1250,
    desc: 'Apex multi-phase boss battle against the Skybreaker Titan atop Sierra Crest Highlands.',
  },
];

/**
 * Expanded Forest Monster Region ("Whispering Wilds & Sierra Ruins"):
 * Spans the dense northwest forest trails and Sierra Falls highlands.
 */
export const FOREST_MONSTER_SPAWNS: ForestWildsSpawnPoint[] = [
  {
    id: 'wilds_grove_west',
    regionName: 'Whispering Wilds Outer Trail',
    x: -225,
    z: -175,
    patrolRadius: 22,
    monsters: [
      { familyId: 'mossback_stalker', tier: 'novice', count: 2 },
      { familyId: 'lumen_wisp', tier: 'novice', count: 2 },
    ],
  },
  {
    id: 'wilds_shrine_ring',
    regionName: 'Whispering Wilds Heart Glade',
    x: -280,
    z: -265,
    patrolRadius: 26,
    monsters: [
      { familyId: 'mossback_stalker', tier: 'standard', count: 2 },
      { familyId: 'thornbound_guardian', tier: 'veteran', count: 1 },
    ],
  },
  {
    id: 'wilds_sierra_ruins',
    regionName: 'Sierra Falls Ancient Ruins',
    x: -145,
    z: -295,
    patrolRadius: 24,
    monsters: [
      { familyId: 'lumen_wisp', tier: 'standard', count: 2 },
      { familyId: 'thornbound_guardian', tier: 'elite', count: 1, isBoss: true },
    ],
  },
  {
    id: 'wilds_summit_altar',
    regionName: 'Skybreaker Summit Altar',
    x: -62,
    z: -318,
    patrolRadius: 22,
    monsters: [
      { familyId: 'skybreaker_titan', tier: 'boss', count: 1, isBoss: true },
    ],
  },
  // Occasional light city-edge encounters so player can immediately test combat right near Solara Bay too!
  {
    id: 'city_edge_alley_east',
    regionName: 'Aurora East Promenade',
    x: 112,
    z: -32,
    patrolRadius: 14,
    monsters: [
      { familyId: 'rift_hound', tier: 'novice', count: 1 },
      { familyId: 'lumen_wisp', tier: 'novice', count: 1 },
    ],
  },
];

export const TRAINING_OPPONENT_PRESETS: TrainingOpponentPreset[] = [
  {
    id: 'static_dummy',
    name: 'Combat Training Dummy',
    subtitle: 'Passive Combo & Anime VFX Practice',
    familyId: 'alloy_colossus',
    tier: 'novice',
    isPassiveDummy: true,
    respawnSec: 1.6,
    desc: 'Regenerates HP continuously. Perfect for testing hand-to-hand combos, parries, trails & shooting feedback.',
  },
  {
    id: 'sparring_easy',
    name: 'Sparring Drone · Novice',
    subtitle: 'Readable Telegraphs & Counter Timing',
    familyId: 'lumen_wisp',
    tier: 'novice',
    respawnSec: 2.2,
    desc: 'Gentle automated sparring partner with slow telegraphs to master dodge timing and combos.',
  },
  {
    id: 'sparring_medium',
    name: 'Cyber Shinobi · Standard',
    subtitle: 'Active Martial Sparring',
    familyId: 'neon_wraith',
    tier: 'standard',
    respawnSec: 2.6,
    desc: 'Fast martial sparring opponent that strafes, telegraphs strikes, and rewards Perfect Parries.',
  },
  {
    id: 'vanguard_hard',
    name: 'Thornbound Guardian · Hard',
    subtitle: 'Armored Guard-Break Duel',
    familyId: 'thornbound_guardian',
    tier: 'veteran',
    respawnSec: 3.0,
    desc: 'High-poise opponent that tests heavy guard breaks, anime skills, and dodge reads.',
  },
  {
    id: 'boss_automaton',
    name: 'Alloy Colossus · Boss Sparring',
    subtitle: 'Multi-Phase Arena Boss Drill',
    familyId: 'alloy_colossus',
    tier: 'boss',
    respawnSec: 4.0,
    desc: 'Full multi-phase boss practice inside the Solara Training Arena with zero death penalty.',
  },
  {
    id: 'target_gallery',
    name: 'Tactical Target · Gallery',
    subtitle: 'Ranged Cinematic Shooting & Quick Melee',
    familyId: 'automaton_sentinel' as unknown as MonsterFamilyId,
    tier: 'novice',
    isPassiveDummy: true,
    respawnSec: 1.4,
    desc: 'Precision range target for testing 3rd-person aiming, recoil, muzzle sparks, and quick combos.',
  },
];
