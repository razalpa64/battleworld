import { GameSettings, sanitizeSettings } from './settings';
import {
  AttributeKey,
  awardRPGXp,
  createDefaultRPGProgress,
  RPGProgressData,
  sanitizeRPGProgress,
  SkillNodeId,
  unlockSkillNode,
} from '../rpg/progression';
import { MeleeWeaponId } from '../rpg/meleeEquipment';
import { MonsterFamilyId } from '../rpg/monsterCatalog';

export const SAVE_STORAGE_KEY = 'battleworld_save_v2';
export const LEGACY_KEYS = ['battleworld_save', 'battleworld_progress', 'battleworld_cash'];
export const CURRENT_SAVE_VERSION = 2;

export interface VehicleCustomState {
  paintHex: number;
  wheelFinish: 'silver' | 'black' | 'gold' | 'bronze';
  upgrades: {
    engine: number; // 0..3
    tires: number; // 0..3
    suspension: number; // 0..3
    nitro: number; // 0..3
  };
}

export interface EventRecord {
  completed: boolean;
  completions: number;
  bestTimeSec: number | null;
  bestScore: number | null;
  bestGrade: string | null;
}

export interface SafePosition {
  x: number;
  z: number;
  heading: number;
  vehicleId: string;
}

export interface CareerProgress {
  xp: number;
  level: number;
  totalCreditsEarned: number;
  distanceDrivenKm: number;
  driftScoreTotal: number;
  eventsCompletedCount: number;
  discoveredLandmarks: string[];
  eventRecords: Record<string, EventRecord>;
}

export interface SaveData {
  version: number;
  updatedAt: number;
  credits: number;
  ownedVehicles: string[];
  equippedVehicleId: string;
  vehicleCustoms: Record<string, VehicleCustomState>;
  career: CareerProgress;
  settings: GameSettings;
  safePosition: SafePosition | null;
  tutorialTipsSeen: number;
  rpg: RPGProgressData;
}

export const STARTER_VEHICLES = ['metro_sedan', 'veloce_gt', 'city_cab'] as const;

export const LEGACY_VEHICLE_ID_MAP: Record<string, string> = {
  ferrari_458: 'veloce_gt',
  ferrari_corsa_blue: 'veloce_corsa',
  bmw_m4: 'bavaria_m4',
  bmw_executive: 'solara_exec',
  nissan_r35: 'kurogane_r35',
  ford_focus_rs: 'metro_sedan',
  city_cab: 'city_cab',
  police_interceptor: 'metro_patrol',
  swat_overland: 'summit_4x4',
  fadeswat_suv: 'summit_4x4',
  american_pickup: 'titan_raptor',
  chevy_express: 'harbor_van',
};

export const DEFAULT_PAINT_BY_VEHICLE: Record<string, number> = {
  veloce_gt: 0xd92626,
  kurogane_r35: 0xe8edf3,
  bavaria_m4: 0x0284c7,
  veloce_corsa: 0x0ea5e9,
  solara_exec: 0x1e293b,
  metro_sedan: 0x334155,
  city_cab: 0xeab308,
  metro_patrol: 0x0f172a,
  summit_4x4: 0x15803d,
  titan_raptor: 0xb91c1c,
  harbor_van: 0xe2e8f0,
};

export const PAINT_SWATCHES: { id: string; name: string; hex: number; finish: string }[] = [
  { id: 'crimson', name: 'Solar Crimson', hex: 0xd92626, finish: 'Metallic' },
  { id: 'cyan', name: 'Pacific Cyan', hex: 0x00b4d8, finish: 'Pearlescent' },
  { id: 'obsidian', name: 'Obsidian Noir', hex: 0x15181e, finish: 'Satin' },
  { id: 'pearl', name: 'Glacier Pearl', hex: 0xf4f6f9, finish: 'Pearl' },
  { id: 'amber', name: 'Sunset Amber', hex: 0xf59e0b, finish: 'Metallic' },
  { id: 'emerald', name: 'Coastal Emerald', hex: 0x10b981, finish: 'Metallic' },
  { id: 'cobalt', name: 'Monaco Cobalt', hex: 0x1d4ed8, finish: 'Gloss' },
  { id: 'copper', name: 'Bronze Copper', hex: 0xc26d3a, finish: 'Metallic' },
  { id: 'violet', name: 'Midnight Violet', hex: 0x7c3aed, finish: 'Pearlescent' },
  { id: 'silver', name: 'Titanium Silver', hex: 0x94a3b8, finish: 'Metallic' },
  { id: 'slate', name: 'Nardo Slate', hex: 0x475569, finish: 'Matte' },
  { id: 'gold', name: 'Championship Gold', hex: 0xd4af37, finish: 'Metallic' },
];

export const WHEEL_FINISHES: { id: VehicleCustomState['wheelFinish']; name: string; hex: number }[] = [
  { id: 'silver', name: 'Forged Silver', hex: 0xd8dee9 },
  { id: 'black', name: 'Satin Black', hex: 0x1c2028 },
  { id: 'gold', name: 'Braid Gold', hex: 0xd4a34a },
  { id: 'bronze', name: 'Bronze Alloy', hex: 0x8f6138 },
];

export interface UpgradeDef {
  key: keyof VehicleCustomState['upgrades'];
  name: string;
  desc: string;
  costs: [number, number, number];
  effectLabel: string;
}

export const UPGRADE_DEFS: UpgradeDef[] = [
  {
    key: 'engine',
    name: 'Engine & ECU Tune',
    desc: 'Higher torque output and increased top speed.',
    costs: [900, 1800, 3200],
    effectLabel: '+8% Power & Speed / stage',
  },
  {
    key: 'tires',
    name: 'Sport Tires & Brakes',
    desc: 'Sharper cornering grip and shorter stopping distance.',
    costs: [750, 1500, 2800],
    effectLabel: '+9% Grip & Braking / stage',
  },
  {
    key: 'suspension',
    name: 'Coilover Suspension',
    desc: 'Flatter cornering, faster turn-in and reduced body roll.',
    costs: [650, 1300, 2400],
    effectLabel: '+8% Turn Response / stage',
  },
  {
    key: 'nitro',
    name: 'Nitro & Drift Kit',
    desc: 'Extended nitrous capacity, faster recharge and cleaner drifts.',
    costs: [800, 1600, 2900],
    effectLabel: '+16% Boost & Drift Control / stage',
  },
];

export function createDefaultVehicleCustom(vehicleId: string): VehicleCustomState {
  return {
    paintHex: DEFAULT_PAINT_BY_VEHICLE[vehicleId] ?? 0xd92626,
    wheelFinish: 'silver',
    upgrades: {
      engine: 0,
      tires: 0,
      suspension: 0,
      nitro: 0,
    },
  };
}

export function computeCareerLevel(xp: number): { level: number; title: string; nextLevelXp: number; progress01: number } {
  const thresholds = [0, 300, 800, 1600, 2800, 4400, 6500, 9500, 14000];
  const titles = [
    'Rookie Driver',
    'Street Enthusiast',
    'Circuit Contender',
    'Pro Wheelman',
    'Apex Specialist',
    'Bayfront Ace',
    'Master Drifter',
    'Grand Champion',
    'Solara Legend',
  ];
  let level = 1;
  for (let i = 0; i < thresholds.length; i++) {
    if (xp >= thresholds[i]) level = i + 1;
  }
  const maxed = level >= thresholds.length;
  const curBase = thresholds[Math.min(level - 1, thresholds.length - 1)];
  const nextXp = maxed ? curBase : thresholds[level];
  const progress01 = maxed ? 1 : Math.max(0, Math.min(1, (xp - curBase) / Math.max(1, nextXp - curBase)));
  return {
    level,
    title: titles[Math.min(level - 1, titles.length - 1)],
    nextLevelXp: nextXp,
    progress01,
  };
}

export function createDefaultSave(settings?: GameSettings): SaveData {
  const owned = [...STARTER_VEHICLES];
  const customs: Record<string, VehicleCustomState> = {};
  for (const id of owned) {
    customs[id] = createDefaultVehicleCustom(id);
  }
  return {
    version: CURRENT_SAVE_VERSION,
    updatedAt: Date.now(),
    credits: 2400,
    ownedVehicles: owned,
    equippedVehicleId: 'veloce_gt',
    vehicleCustoms: customs,
    career: {
      xp: 0,
      level: 1,
      totalCreditsEarned: 2400,
      distanceDrivenKm: 0,
      driftScoreTotal: 0,
      eventsCompletedCount: 0,
      discoveredLandmarks: ['aurora-plaza'],
      eventRecords: {},
    },
    settings: settings ?? sanitizeSettings(null),
    safePosition: null,
    tutorialTipsSeen: 0,
    rpg: createDefaultRPGProgress(),
  };
}

function sanitizeCustom(raw: unknown, vehicleId: string): VehicleCustomState {
  const def = createDefaultVehicleCustom(vehicleId);
  if (!raw || typeof raw !== 'object') return def;
  const r = raw as Partial<VehicleCustomState>;
  const u = (r.upgrades ?? {}) as Partial<VehicleCustomState['upgrades']>;
  const clampInt = (v: unknown, max: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(max, Math.floor(v))) : 0;
  const validFinishes = ['silver', 'black', 'gold', 'bronze'] as const;
  return {
    paintHex: typeof r.paintHex === 'number' && Number.isFinite(r.paintHex) ? (r.paintHex & 0xffffff) : def.paintHex,
    wheelFinish:
      typeof r.wheelFinish === 'string' && (validFinishes as readonly string[]).includes(r.wheelFinish)
        ? (r.wheelFinish as VehicleCustomState['wheelFinish'])
        : def.wheelFinish,
    upgrades: {
      engine: clampInt(u.engine, 3),
      tires: clampInt(u.tires, 3),
      suspension: clampInt(u.suspension, 3),
      nitro: clampInt(u.nitro, 3),
    },
  };
}

export function sanitizeSaveData(raw: unknown, validVehicleIds: Set<string>): SaveData {
  const fallback = createDefaultSave();
  if (!raw || typeof raw !== 'object') return fallback;
  const r = raw as Partial<SaveData>;

  const credits =
    typeof r.credits === 'number' && Number.isFinite(r.credits)
      ? Math.max(0, Math.min(9_999_999, Math.floor(r.credits)))
      : fallback.credits;

  const ownedSet = new Set<string>(STARTER_VEHICLES);
  if (Array.isArray(r.ownedVehicles)) {
    for (const rawId of r.ownedVehicles) {
      if (typeof rawId !== 'string') continue;
      const mapped = LEGACY_VEHICLE_ID_MAP[rawId] ?? rawId;
      if (validVehicleIds.has(mapped)) ownedSet.add(mapped);
    }
  }
  const ownedVehicles = Array.from(ownedSet);

  let equippedVehicleId = typeof r.equippedVehicleId === 'string' ? (LEGACY_VEHICLE_ID_MAP[r.equippedVehicleId] ?? r.equippedVehicleId) : fallback.equippedVehicleId;
  if (typeof r.equippedVehicleId === 'string' && validVehicleIds.has(equippedVehicleId)) {
    // Preserve valid equipped vehicle from migrated legacy saves if not yet listed in ownedVehicles
    if (!ownedSet.has(equippedVehicleId)) {
      ownedSet.add(equippedVehicleId);
      ownedVehicles.push(equippedVehicleId);
    }
  }
  if (!ownedSet.has(equippedVehicleId)) {
    equippedVehicleId = ownedSet.has(fallback.equippedVehicleId) ? fallback.equippedVehicleId : ownedVehicles[0];
  }

  const vehicleCustoms: Record<string, VehicleCustomState> = {};
  const rawCustoms = (r.vehicleCustoms && typeof r.vehicleCustoms === 'object' ? r.vehicleCustoms : {}) as Record<string, unknown>;
  for (const id of ownedVehicles) {
    const legacyMatch = Object.entries(LEGACY_VEHICLE_ID_MAP).find(([, v]) => v === id)?.[0];
    vehicleCustoms[id] = sanitizeCustom(rawCustoms[id] ?? (legacyMatch ? rawCustoms[legacyMatch] : undefined), id);
  }

  const rawCareer = (r.career && typeof r.career === 'object' ? r.career : {}) as Partial<CareerProgress>;
  const num = (v: unknown, min: number, max: number, fb: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : fb;

  const discovered = Array.isArray(rawCareer.discoveredLandmarks)
    ? rawCareer.discoveredLandmarks.filter((x): x is string => typeof x === 'string')
    : ['aurora-plaza'];
  if (!discovered.includes('aurora-plaza')) discovered.push('aurora-plaza');

  const eventRecords: Record<string, EventRecord> = {};
  if (rawCareer.eventRecords && typeof rawCareer.eventRecords === 'object') {
    for (const [k, rec] of Object.entries(rawCareer.eventRecords)) {
      if (!rec || typeof rec !== 'object') continue;
      const rr = rec as Partial<EventRecord>;
      eventRecords[k] = {
        completed: Boolean(rr.completed),
        completions: Math.max(0, Math.floor(num(rr.completions, 0, 9999, 0))),
        bestTimeSec: typeof rr.bestTimeSec === 'number' && Number.isFinite(rr.bestTimeSec) && rr.bestTimeSec > 0 ? rr.bestTimeSec : null,
        bestScore: typeof rr.bestScore === 'number' && Number.isFinite(rr.bestScore) && rr.bestScore >= 0 ? rr.bestScore : null,
        bestGrade: typeof rr.bestGrade === 'string' ? rr.bestGrade.slice(0, 12) : null,
      };
    }
  }

  const xp = Math.floor(num(rawCareer.xp, 0, 10_000_000, 0));
  const lvl = computeCareerLevel(xp).level;

  let safePosition: SafePosition | null = null;
  if (r.safePosition && typeof r.safePosition === 'object') {
    const sp = r.safePosition as Partial<SafePosition>;
    if (typeof sp.x === 'number' && Number.isFinite(sp.x) && typeof sp.z === 'number' && Number.isFinite(sp.z)) {
      const clampedX = Math.max(-650, Math.min(650, sp.x));
      const clampedZ = Math.max(-650, Math.min(650, sp.z));
      const vId = typeof sp.vehicleId === 'string' && ownedSet.has(sp.vehicleId) ? sp.vehicleId : equippedVehicleId;
      safePosition = {
        x: clampedX,
        z: clampedZ,
        heading: typeof sp.heading === 'number' && Number.isFinite(sp.heading) ? sp.heading : 0,
        vehicleId: vId,
      };
    }
  }

  return {
    version: CURRENT_SAVE_VERSION,
    updatedAt: typeof r.updatedAt === 'number' && Number.isFinite(r.updatedAt) ? r.updatedAt : Date.now(),
    credits,
    ownedVehicles,
    equippedVehicleId,
    vehicleCustoms,
    career: {
      xp,
      level: lvl,
      totalCreditsEarned: Math.floor(num(rawCareer.totalCreditsEarned, 0, 99_999_999, credits)),
      distanceDrivenKm: num(rawCareer.distanceDrivenKm, 0, 999_999, 0),
      driftScoreTotal: Math.floor(num(rawCareer.driftScoreTotal, 0, 99_999_999, 0)),
      eventsCompletedCount: Math.floor(num(rawCareer.eventsCompletedCount, 0, 99_999, 0)),
      discoveredLandmarks: Array.from(new Set(discovered)),
      eventRecords,
    },
    settings: sanitizeSettings(r.settings),
    safePosition,
    tutorialTipsSeen: Math.floor(num(r.tutorialTipsSeen, 0, 999, 0)),
    rpg: sanitizeRPGProgress((r as { rpg?: unknown }).rpg),
  };
}

export class SaveSystem {
  private data: SaveData;
  private validVehicleIds: Set<string>;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private lastError: string | null = null;

  constructor(validVehicleIds: string[]) {
    this.validVehicleIds = new Set(validVehicleIds);
    this.data = this.load();
  }

  get state(): SaveData {
    return this.data;
  }

  get lastLoadError(): string | null {
    return this.lastError;
  }

  private load(): SaveData {
    try {
      if (typeof localStorage === 'undefined') {
        return createDefaultSave();
      }
      const rawStr = localStorage.getItem(SAVE_STORAGE_KEY);
      if (rawStr) {
        const parsed = JSON.parse(rawStr);
        this.data = sanitizeSaveData(parsed, this.validVehicleIds);
        return this.data;
      }
      // Attempt graceful migration from legacy keys if present
      for (const lk of LEGACY_KEYS) {
        const legacy = localStorage.getItem(lk);
        if (!legacy) continue;
        try {
          const parsed = JSON.parse(legacy);
          if (parsed && typeof parsed === 'object') {
            this.data = sanitizeSaveData(parsed, this.validVehicleIds);
            return this.data;
          }
          const numVal = Number(legacy);
          if (Number.isFinite(numVal) && numVal >= 0) {
            const def = createDefaultSave();
            def.credits = Math.min(9_999_999, Math.floor(numVal));
            this.data = def;
            return this.data;
          }
        } catch {
          // ignore invalid legacy entry
        }
      }
      return createDefaultSave();
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : 'Corrupted save data recovered cleanly';
      return createDefaultSave();
    }
  }

  saveNow(): boolean {
    this.data.updatedAt = Date.now();
    try {
      if (typeof localStorage === 'undefined') return false;
      localStorage.setItem(SAVE_STORAGE_KEY, JSON.stringify(this.data));
      return true;
    } catch {
      return false;
    }
  }

  scheduleDebouncedSave(delayMs = 1500): void {
    if (this.saveTimer !== null) {
      clearTimeout(this.saveTimer);
    }
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.saveNow();
    }, delayMs);
  }

  dispose(): void {
    if (this.saveTimer !== null) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    this.saveNow();
  }

  flushPendingSave(): void {
    if (this.saveTimer !== null) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    this.saveNow();
  }

  addCredits(amount: number): number {
    if (!Number.isFinite(amount) || amount === 0) return this.data.credits;
    const delta = Math.floor(amount);
    this.data.credits = Math.max(0, Math.min(9_999_999, this.data.credits + delta));
    if (delta > 0) this.data.career.totalCreditsEarned += delta;
    this.saveNow();
    return this.data.credits;
  }

  trySpendCredits(cost: number): boolean {
    if (!Number.isFinite(cost) || cost < 0) return false;
    const c = Math.floor(cost);
    if (this.data.credits < c) return false;
    this.data.credits -= c;
    this.saveNow();
    return true;
  }

  isOwned(vehicleId: string): boolean {
    return this.data.ownedVehicles.includes(vehicleId);
  }

  purchaseVehicle(vehicleId: string, price: number): { ok: boolean; reason?: string } {
    if (!this.validVehicleIds.has(vehicleId)) return { ok: false, reason: 'Unknown vehicle' };
    if (this.isOwned(vehicleId)) return { ok: false, reason: 'Already owned' };
    if (!Number.isFinite(price) || price < 0) return { ok: false, reason: 'Invalid price' };
    if (this.data.credits < price) return { ok: false, reason: 'Insufficient credits' };
    this.data.credits -= Math.floor(price);
    this.data.ownedVehicles.push(vehicleId);
    if (!this.data.vehicleCustoms[vehicleId]) {
      this.data.vehicleCustoms[vehicleId] = createDefaultVehicleCustom(vehicleId);
    }
    this.saveNow();
    return { ok: true };
  }

  equipVehicle(vehicleId: string): boolean {
    if (!this.isOwned(vehicleId)) return false;
    this.data.equippedVehicleId = vehicleId;
    this.saveNow();
    return true;
  }

  getVehicleCustom(vehicleId: string): VehicleCustomState {
    if (!this.data.vehicleCustoms[vehicleId]) {
      this.data.vehicleCustoms[vehicleId] = createDefaultVehicleCustom(vehicleId);
    }
    return this.data.vehicleCustoms[vehicleId];
  }

  setVehiclePaint(vehicleId: string, paintHex: number): boolean {
    if (!this.isOwned(vehicleId) || !Number.isFinite(paintHex)) return false;
    const c = this.getVehicleCustom(vehicleId);
    c.paintHex = paintHex & 0xffffff;
    this.saveNow();
    return true;
  }

  setVehicleWheels(vehicleId: string, wheelFinish: VehicleCustomState['wheelFinish']): boolean {
    if (!this.isOwned(vehicleId)) return false;
    const c = this.getVehicleCustom(vehicleId);
    c.wheelFinish = wheelFinish;
    this.saveNow();
    return true;
  }

  purchaseUpgrade(vehicleId: string, key: keyof VehicleCustomState['upgrades']): { ok: boolean; newLevel: number; reason?: string } {
    if (!this.isOwned(vehicleId)) return { ok: false, newLevel: 0, reason: 'Vehicle not owned' };
    const def = UPGRADE_DEFS.find((u) => u.key === key);
    if (!def) return { ok: false, newLevel: 0, reason: 'Unknown upgrade' };
    const custom = this.getVehicleCustom(vehicleId);
    const curLvl = custom.upgrades[key];
    if (curLvl >= 3) return { ok: false, newLevel: curLvl, reason: 'Already max level' };
    const cost = def.costs[curLvl];
    if (this.data.credits < cost) return { ok: false, newLevel: curLvl, reason: 'Insufficient credits' };
    this.data.credits -= cost;
    custom.upgrades[key] = curLvl + 1;
    this.saveNow();
    return { ok: true, newLevel: custom.upgrades[key] };
  }

  addXp(amount: number): { leveledUp: boolean; level: number; title: string } {
    const prevLevel = this.data.career.level;
    this.data.career.xp = Math.max(0, this.data.career.xp + Math.max(0, Math.floor(amount)));
    const info = computeCareerLevel(this.data.career.xp);
    this.data.career.level = info.level;
    this.saveNow();
    return { leveledUp: info.level > prevLevel, level: info.level, title: info.title };
  }

  recordEventCompletion(
    eventId: string,
    res: { reward: number; xp: number; timeSec?: number; score?: number; grade?: string }
  ): void {
    this.addCredits(res.reward);
    this.addXp(res.xp);
    const existing = this.data.career.eventRecords[eventId] ?? {
      completed: false,
      completions: 0,
      bestTimeSec: null,
      bestScore: null,
      bestGrade: null,
    };
    existing.completed = true;
    existing.completions += 1;
    if (typeof res.timeSec === 'number' && Number.isFinite(res.timeSec) && res.timeSec > 0) {
      existing.bestTimeSec =
        existing.bestTimeSec === null ? res.timeSec : Math.min(existing.bestTimeSec, res.timeSec);
    }
    if (typeof res.score === 'number' && Number.isFinite(res.score) && res.score >= 0) {
      existing.bestScore =
        existing.bestScore === null ? Math.floor(res.score) : Math.max(existing.bestScore, Math.floor(res.score));
    }
    if (typeof res.grade === 'string') {
      existing.bestGrade = res.grade;
    }
    this.data.career.eventRecords[eventId] = existing;
    this.data.career.eventsCompletedCount += 1;
    this.saveNow();
  }

  discoverLandmark(landmarkId: string, rewardCredits = 250, rewardXp = 100): boolean {
    if (this.data.career.discoveredLandmarks.includes(landmarkId)) return false;
    this.data.career.discoveredLandmarks.push(landmarkId);
    this.addCredits(rewardCredits);
    this.addXp(rewardXp);
    this.saveNow();
    return true;
  }

  updateSettings(patch: Partial<GameSettings>): void {
    this.data.settings = sanitizeSettings({ ...this.data.settings, ...patch });
    this.scheduleDebouncedSave(300);
  }

  updateSafePosition(x: number, z: number, heading: number, vehicleId: string): void {
    if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(heading)) return;
    this.data.safePosition = { x, z, heading, vehicleId };
    this.scheduleDebouncedSave(4000);
  }

  resetProgress(settings?: GameSettings): void {
    this.data = createDefaultSave(settings ?? this.data.settings);
    this.saveNow();
  }

  // === Anime Action RPG & Combat Persistence Helpers ===
  addRPGXp(amount: number): { levelsGained: number; newLevel: number; attrPointsGained: number; skillPointsGained: number } {
    const res = awardRPGXp(this.data.rpg, amount);
    this.saveNow();
    return res;
  }

  allocateRPGAttribute(key: AttributeKey): boolean {
    if (this.data.rpg.unspentAttributePoints <= 0 || this.data.rpg.attributes[key] >= 60) return false;
    this.data.rpg.unspentAttributePoints -= 1;
    this.data.rpg.attributes[key] += 1;
    this.saveNow();
    return true;
  }

  unlockRPGSkill(nodeId: SkillNodeId): { ok: boolean; reason?: string } {
    const res = unlockSkillNode(this.data.rpg, nodeId);
    if (res.ok) this.saveNow();
    return res;
  }

  purchaseOrEquipMeleeWeapon(
    weaponId: MeleeWeaponId,
    costCredits: number,
    costCores: number,
    unlockLevel: number
  ): { ok: boolean; reason?: string; action: 'equipped' | 'purchased' } {
    const rpg = this.data.rpg;
    if (rpg.ownedMeleeWeapons.includes(weaponId)) {
      rpg.equippedMeleeWeapon = weaponId;
      this.saveNow();
      return { ok: true, action: 'equipped' };
    }
    if (rpg.level < unlockLevel) return { ok: false, reason: `Requires Level ${unlockLevel}`, action: 'equipped' };
    if (this.data.credits < costCredits) return { ok: false, reason: 'Insufficient Credits', action: 'purchased' };
    if (rpg.monsterCores < costCores) return { ok: false, reason: `Requires ${costCores} Monster Cores`, action: 'purchased' };
    this.data.credits -= costCredits;
    rpg.monsterCores -= costCores;
    rpg.ownedMeleeWeapons.push(weaponId);
    rpg.equippedMeleeWeapon = weaponId;
    this.saveNow();
    return { ok: true, action: 'purchased' };
  }

  upgradeMeleeWeaponRank(weaponId: MeleeWeaponId, costCredits: number, costCores: number): { ok: boolean; newRank: number; reason?: string } {
    const rpg = this.data.rpg;
    if (!rpg.ownedMeleeWeapons.includes(weaponId)) return { ok: false, newRank: 1, reason: 'Weapon not owned' };
    const cur = rpg.meleeWeaponRanks[weaponId] ?? 1;
    if (cur >= 5) return { ok: false, newRank: cur, reason: 'Max rank reached (+5)' };
    if (this.data.credits < costCredits) return { ok: false, newRank: cur, reason: 'Insufficient Credits' };
    if (rpg.monsterCores < costCores) return { ok: false, newRank: cur, reason: `Requires ${costCores} Monster Cores` };
    this.data.credits -= costCredits;
    rpg.monsterCores -= costCores;
    rpg.meleeWeaponRanks[weaponId] = cur + 1;
    this.saveNow();
    return { ok: true, newRank: cur + 1 };
  }

  purchaseOrEquipSkin(skinId: string, costCredits: number, costCores: number, unlockLevel: number): { ok: boolean; reason?: string } {
    const rpg = this.data.rpg;
    if (rpg.ownedSkins.includes(skinId)) {
      rpg.equippedSkinId = skinId;
      this.saveNow();
      return { ok: true };
    }
    if (rpg.level < unlockLevel) return { ok: false, reason: `Requires Level ${unlockLevel}` };
    if (this.data.credits < costCredits) return { ok: false, reason: 'Insufficient Credits' };
    if (rpg.monsterCores < costCores) return { ok: false, reason: `Requires ${costCores} Monster Cores` };
    this.data.credits -= costCredits;
    rpg.monsterCores -= costCores;
    rpg.ownedSkins.push(skinId);
    rpg.equippedSkinId = skinId;
    this.saveNow();
    return { ok: true };
  }

  toggleEquipRelic(relicId: string): { ok: boolean; reason?: string } {
    const rpg = this.data.rpg;
    if (!rpg.ownedRelics.includes(relicId)) return { ok: false, reason: 'Relic not owned' };
    const idx = rpg.equippedRelicIds.indexOf(relicId);
    if (idx >= 0) {
      rpg.equippedRelicIds.splice(idx, 1);
      this.saveNow();
      return { ok: true };
    }
    if (rpg.equippedRelicIds.length >= 3) {
      return { ok: false, reason: 'Maximum 3 relics equipped — unequip one first' };
    }
    rpg.equippedRelicIds.push(relicId);
    this.saveNow();
    return { ok: true };
  }

  addMonsterReward(monsterId: MonsterFamilyId, isBoss: boolean, xp: number, credits: number, cores: number): void {
    const rpg = this.data.rpg;
    const entry = rpg.monsterJournal[monsterId] ?? { discovered: true, kills: 0, bossDefeats: 0, lastSeenAt: null };
    entry.discovered = true;
    entry.kills += 1;
    if (isBoss) entry.bossDefeats += 1;
    entry.lastSeenAt = Date.now();
    rpg.monsterJournal[monsterId] = entry;
    rpg.totalEnemiesDefeated += 1;
    if (isBoss) rpg.totalBossesDefeated += 1;
    rpg.monsterCores += Math.max(0, Math.floor(cores));
    this.addCredits(credits);
    this.addRPGXp(xp);
  }
}

export const createDefaultSaveData = createDefaultSave;
