import * as THREE from 'three';
import { GameSettings } from '../game/settings';
import { AnimeParticlePreset, EffekseerAnimeEmitter } from './effekseerEmitter';

export type AnimeImpactEventType =
  | 'light_hit'
  | 'heavy_hit'
  | 'finisher'
  | 'perfect_parry'
  | 'guard_break'
  | 'special_skill'
  | 'dodge_dash'
  | 'ranged_shot'
  | 'ranged_crit'
  | 'boss_phase'
  | 'level_up';

export interface AnimeImpactRequest {
  type: AnimeImpactEventType;
  worldPos: THREE.Vector3;
  dir: THREE.Vector3;
  colorHex?: number;
  label?: string;
  intensity?: number;
}

/**
 * Reusable Anime Impact VFX Manager for BATTLEWORLD.
 * Orchestrates world-space 3D Effekseer-style bursts + crisp DOM/CSS anime screen overlays:
 * - Hit-stop freeze frames (rate-limited & reduced-motion safe)
 * - Silhouette flash overlay
 * - Optional color-inversion flash (accessibility-safe & toggleable)
 * - Manga radial burst/speed lines
 * - Camera punch-in & micro-shake impulse
 * - Optional stylized manga impact badge (PARRY! / BREAK! / CRITICAL! / FINISH!)
 * - Non-graphic cinematic ranged shooting sparks & tracers
 */
export class AnimeVfxManager {
  public readonly emitter: EffekseerAnimeEmitter;
  private settings: GameSettings;
  private qualityScale = 1.0;
  private vfxQualityTier: 'low' | 'medium' | 'high' = 'medium';

  // Hit-stop freeze frame state
  private freezeTimerSec = 0;
  private freezeCooldownSec = 0;

  // Camera impulse outputs read by CombatCameraDirector / CameraRig
  private punchInImpulse = 0;
  private shakeImpulse = 0;

  // DOM overlay nodes (gracefully optional in headless happy-dom tests!)
  private overlayRoot: HTMLElement | null = null;
  private invertLayer: HTMLElement | null = null;
  private silhouetteLayer: HTMLElement | null = null;
  private mangaLinesLayer: HTMLElement | null = null;
  private mangaBadgeLayer: HTMLElement | null = null;

  private invertTimer = 0;
  private silhouetteTimer = 0;
  private mangaLinesTimer = 0;
  private badgeTimer = 0;
  private flashCooldown = 0;

  public stats = {
    totalImpactsTriggered: 0,
    freezeFramesTriggered: 0,
    parriesFlashed: 0,
    rangedShotsVisualized: 0,
  };

  constructor(settings: GameSettings, mountEl?: HTMLElement | null) {
    this.settings = settings;
    this.emitter = new EffekseerAnimeEmitter();
    this.ensureDomOverlay(mountEl ?? (typeof document !== 'undefined' ? document.getElementById('game-root') : null));
  }

  public get root(): THREE.Group {
    return this.emitter.root;
  }

  public applySettings(settings: GameSettings): void {
    this.settings = settings;
  }

  public setQualityScale(scale: number): void {
    this.qualityScale = Math.max(0.35, Math.min(1.25, scale));
  }

  public setQualityTier(tier: 'low' | 'medium' | 'high'): void {
    this.vfxQualityTier = tier;
    this.emitter.setQualityTier(tier);
    if (tier === 'low') {
      this.qualityScale = 0.55;
    } else if (tier === 'medium') {
      this.qualityScale = 0.82;
    } else {
      this.qualityScale = 1.0;
    }
  }

  public getQualityTier(): 'low' | 'medium' | 'high' {
    return this.vfxQualityTier;
  }

  public getActiveParticleCount(): number {
    return this.emitter.getActiveCount();
  }

  public isFrozen(): boolean {
    return this.freezeTimerSec > 0;
  }

  public getFreezeTimer(): number {
    return this.freezeTimerSec;
  }

  public consumeCameraImpulses(): { punchIn: number; shake: number } {
    const out = { punchIn: this.punchInImpulse, shake: this.shakeImpulse };
    this.punchInImpulse *= 0.25;
    this.shakeImpulse *= 0.25;
    return out;
  }

  public triggerImpact(req: AnimeImpactRequest): void {
    this.stats.totalImpactsTriggered++;
    const s = this.settings;
    const enabled = s.animeVfxEnabled;
    const intensity = req.intensity ?? 1.0;
    const colorHex = req.colorHex ?? this.defaultColorForType(req.type);

    // 1. Always emit clean world-space 3D impact particles if sparks/rings/trails enabled
    const allowSparks = s.impactSparksEnabled || !enabled;
    const allowRings = s.impactRingsEnabled || !enabled;
    const allowTrails = s.weaponTrailsEnabled || !enabled;

    if (allowSparks || allowRings || allowTrails) {
      const preset = this.presetForEvent(req.type);
      this.emitter.emitBurst(preset, req.worldPos, req.dir, colorHex, intensity, this.qualityScale);
    }

    // Ranged shot visual stats
    if (req.type === 'ranged_shot' || req.type === 'ranged_crit') {
      this.stats.rangedShotsVisualized++;
      if (!enabled) return;
      if (req.type === 'ranged_crit') {
        this.triggerMangaLines(0.22, colorHex);
        this.triggerMangaBadge(req.label ?? 'CRITICAL!', '#38bdf8');
        if (s.cameraPunchInEnabled && !s.reducedMotion) {
          this.punchInImpulse = Math.max(this.punchInImpulse, 0.45 * intensity);
        }
      }
      return;
    }

    if (!enabled) return;

    const canFlash = !s.reducedFlashing && this.flashCooldown <= 0;
    const canMotion = !s.reducedMotion;
    const allowHeavyDomOverlays = this.vfxQualityTier !== 'low';

    // 2. Hit-Stop Freeze Frame (rate-limited & capped when reducedMotion / reducedFreezeFrames is enabled)
    if (s.freezeFramesEnabled && !s.reducedFreezeFrames && this.freezeCooldownSec <= 0) {
      const dur = this.freezeDurationForEvent(req.type, s.reducedMotion || this.vfxQualityTier === 'low');
      if (dur > 0) {
        const cap = s.reducedMotion || s.reducedFreezeFrames ? 0.02 : this.vfxQualityTier === 'low' ? 0.035 : 0.09;
        this.freezeTimerSec = Math.min(cap, dur);
        this.freezeCooldownSec = this.vfxQualityTier === 'low' ? 0.28 : 0.18;
        this.stats.freezeFramesTriggered++;
      }
    }

    // 3. Camera Punch-In & Micro-Shake Impulse
    if (s.cameraPunchInEnabled && canMotion) {
      const punch = this.punchForEvent(req.type) * (this.vfxQualityTier === 'low' ? 0.65 : 1.0);
      this.punchInImpulse = Math.max(this.punchInImpulse, punch * intensity);
      this.shakeImpulse = Math.max(this.shakeImpulse, punch * 0.85 * intensity);
    }

    // 4. Color Inversion Flash (optional, accessibility-gated, skipped on low VFX tier)
    if (s.colorInvertFlashEnabled && allowHeavyDomOverlays && canFlash && this.shouldInvert(req.type)) {
      this.triggerInvertFlash(s.reducedMotion ? 0.03 : 0.055);
      this.flashCooldown = 0.22;
    }

    // 5. Anime Silhouette / High-Contrast Rim Flash
    if (s.silhouetteFlashEnabled && allowHeavyDomOverlays && canFlash && this.shouldSilhouette(req.type)) {
      this.triggerSilhouetteFlash(colorHex, s.reducedMotion ? 0.05 : 0.11);
    }

    // 6. Manga Radial Burst / Speed Lines
    if (s.mangaSpeedLinesEnabled && allowHeavyDomOverlays && (this.shouldMangaLines(req.type) || canMotion)) {
      if (this.shouldMangaLines(req.type)) {
        this.triggerMangaLines(s.reducedMotion ? 0.12 : 0.24, colorHex);
      }
    }

    // 7. Stylized Manga Impact Text Badge (optional, non-graphic)
    if (s.mangaImpactTextEnabled && req.label) {
      this.triggerMangaBadge(req.label, this.cssColor(colorHex));
      if (req.type === 'perfect_parry') this.stats.parriesFlashed++;
    }
  }

  public triggerSlashTrail(origin: THREE.Vector3, dir: THREE.Vector3, colorHex: number, scale = 1.0): void {
    if (!this.settings.weaponTrailsEnabled) return;
    this.emitter.emitBurst('slash_crescent', origin, dir, colorHex, scale, this.qualityScale);
  }

  public triggerDodgeAfterimage(origin: THREE.Vector3, colorHex: number, scale = 1.0): void {
    if (!this.settings.animeVfxEnabled || !this.settings.weaponTrailsEnabled) return;
    this.emitter.emitBurst('dodge_afterimage', origin, new THREE.Vector3(0, 1, 0), colorHex, scale, this.qualityScale);
    if (this.settings.mangaSpeedLinesEnabled && !this.settings.reducedMotion) {
      this.triggerMangaLines(0.14, colorHex);
    }
  }

  public update(realDt: number): void {
    if (this.freezeTimerSec > 0) this.freezeTimerSec = Math.max(0, this.freezeTimerSec - realDt);
    if (this.freezeCooldownSec > 0) this.freezeCooldownSec = Math.max(0, this.freezeCooldownSec - realDt);
    if (this.flashCooldown > 0) this.flashCooldown = Math.max(0, this.flashCooldown - realDt);

    this.punchInImpulse = Math.max(0, this.punchInImpulse - realDt * 4.2);
    this.shakeImpulse = Math.max(0, this.shakeImpulse - realDt * 5.2);

    this.emitter.update(realDt);

    // Decay DOM overlay timers
    if (this.invertTimer > 0) {
      this.invertTimer = Math.max(0, this.invertTimer - realDt);
      if (this.invertLayer) {
        this.invertLayer.style.opacity = String(Math.min(0.85, (this.invertTimer / 0.055) * 0.75));
        if (this.invertTimer <= 0) this.invertLayer.classList.add('hidden');
      }
    }
    if (this.silhouetteTimer > 0) {
      this.silhouetteTimer = Math.max(0, this.silhouetteTimer - realDt);
      if (this.silhouetteLayer) {
        this.silhouetteLayer.style.opacity = String(Math.min(0.55, (this.silhouetteTimer / 0.11) * 0.5));
        if (this.silhouetteTimer <= 0) this.silhouetteLayer.classList.add('hidden');
      }
    }
    if (this.mangaLinesTimer > 0) {
      this.mangaLinesTimer = Math.max(0, this.mangaLinesTimer - realDt);
      if (this.mangaLinesLayer) {
        this.mangaLinesLayer.style.opacity = String(Math.min(0.72, (this.mangaLinesTimer / 0.24) * 0.68));
        if (this.mangaLinesTimer <= 0) this.mangaLinesLayer.classList.add('hidden');
      }
    }
    if (this.badgeTimer > 0) {
      this.badgeTimer = Math.max(0, this.badgeTimer - realDt);
      if (this.mangaBadgeLayer) {
        const p = Math.min(1, this.badgeTimer / 0.72);
        this.mangaBadgeLayer.style.opacity = String(Math.min(1, p * 1.8));
        if (this.badgeTimer <= 0) this.mangaBadgeLayer.classList.add('hidden');
      }
    }
  }

  private ensureDomOverlay(mountEl: HTMLElement | null): void {
    if (!mountEl || typeof document === 'undefined') return;
    if (document.getElementById('anime-vfx-overlay')) {
      this.overlayRoot = document.getElementById('anime-vfx-overlay');
      this.invertLayer = document.getElementById('avfx-invert');
      this.silhouetteLayer = document.getElementById('avfx-silhouette');
      this.mangaLinesLayer = document.getElementById('avfx-manga-lines');
      this.mangaBadgeLayer = document.getElementById('avfx-manga-badge');
      return;
    }
    const root = document.createElement('div');
    root.id = 'anime-vfx-overlay';
    root.className = 'anime-vfx-overlay';
    root.innerHTML = `
      <div id="avfx-silhouette" class="avfx-silhouette hidden"></div>
      <div id="avfx-invert" class="avfx-invert hidden"></div>
      <div id="avfx-manga-lines" class="avfx-manga-lines hidden"></div>
      <div id="avfx-manga-badge" class="avfx-manga-badge hidden"></div>
    `;
    mountEl.appendChild(root);
    this.overlayRoot = root;
    this.invertLayer = root.querySelector('#avfx-invert');
    this.silhouetteLayer = root.querySelector('#avfx-silhouette');
    this.mangaLinesLayer = root.querySelector('#avfx-manga-lines');
    this.mangaBadgeLayer = root.querySelector('#avfx-manga-badge');
  }

  private triggerInvertFlash(duration: number): void {
    if (!this.invertLayer) return;
    this.invertTimer = duration;
    this.invertLayer.style.opacity = '0.75';
    this.invertLayer.classList.remove('hidden');
  }

  private triggerSilhouetteFlash(colorHex: number, duration: number): void {
    if (!this.silhouetteLayer) return;
    this.silhouetteTimer = duration;
    const col = this.cssColor(colorHex);
    this.silhouetteLayer.style.boxShadow = `inset 0 0 110px ${col}`;
    this.silhouetteLayer.style.background = `radial-gradient(circle at center, transparent 38%, ${col}55 100%)`;
    this.silhouetteLayer.style.opacity = '0.5';
    this.silhouetteLayer.classList.remove('hidden');
  }

  private triggerMangaLines(duration: number, colorHex: number): void {
    if (!this.mangaLinesLayer) return;
    this.mangaLinesTimer = duration;
    const col = this.cssColor(colorHex);
    this.mangaLinesLayer.style.background = `repeating-conic-gradient(from 0deg at 50% 50%, transparent 0deg 9deg, ${col}88 9.5deg 10.5deg, transparent 11deg 18deg)`;
    this.mangaLinesLayer.style.opacity = '0.68';
    this.mangaLinesLayer.classList.remove('hidden');
  }

  private triggerMangaBadge(text: string, colorCss: string): void {
    if (!this.mangaBadgeLayer) return;
    this.badgeTimer = 0.72;
    this.mangaBadgeLayer.textContent = text;
    this.mangaBadgeLayer.style.color = colorCss;
    this.mangaBadgeLayer.style.opacity = '1';
    this.mangaBadgeLayer.classList.remove('hidden');
  }

  private presetForEvent(type: AnimeImpactEventType): AnimeParticlePreset {
    switch (type) {
      case 'light_hit': return 'spark_burst';
      case 'heavy_hit': return 'heavy_impact';
      case 'finisher': return 'heavy_impact';
      case 'perfect_parry': return 'parry_clash';
      case 'guard_break': return 'parry_clash';
      case 'special_skill': return 'spirit_nova';
      case 'dodge_dash': return 'dodge_afterimage';
      case 'ranged_shot': return 'muzzle_star';
      case 'ranged_crit': return 'parry_clash';
      case 'boss_phase': return 'spirit_nova';
      case 'level_up': return 'level_pillar';
    }
  }

  private defaultColorForType(type: AnimeImpactEventType): number {
    switch (type) {
      case 'light_hit': return 0x38bdf8;
      case 'heavy_hit': return 0xf59e0b;
      case 'finisher': return 0xf43f5e;
      case 'perfect_parry': return 0xfef08a;
      case 'guard_break': return 0xfb923c;
      case 'special_skill': return 0xc084fc;
      case 'dodge_dash': return 0x38bdf8;
      case 'ranged_shot': return 0xfde047;
      case 'ranged_crit': return 0x38bdf8;
      case 'boss_phase': return 0xf43f5e;
      case 'level_up': return 0xfbbf24;
    }
  }

  private freezeDurationForEvent(type: AnimeImpactEventType, reduced: boolean): number {
    const cap = reduced ? 0.025 : 0.09;
    switch (type) {
      case 'light_hit': return Math.min(cap, reduced ? 0.015 : 0.036);
      case 'heavy_hit': return Math.min(cap, reduced ? 0.02 : 0.062);
      case 'finisher': return Math.min(cap, reduced ? 0.025 : 0.085);
      case 'perfect_parry': return Math.min(cap, reduced ? 0.025 : 0.088);
      case 'guard_break': return Math.min(cap, reduced ? 0.025 : 0.075);
      case 'special_skill': return Math.min(cap, reduced ? 0.025 : 0.07);
      case 'boss_phase': return Math.min(cap, reduced ? 0.02 : 0.075);
      default: return 0;
    }
  }

  private punchForEvent(type: AnimeImpactEventType): number {
    switch (type) {
      case 'light_hit': return 0.25;
      case 'heavy_hit': return 0.55;
      case 'finisher': return 0.72;
      case 'perfect_parry': return 0.78;
      case 'guard_break': return 0.68;
      case 'special_skill': return 0.85;
      case 'ranged_crit': return 0.4;
      case 'boss_phase': return 0.88;
      default: return 0;
    }
  }

  private shouldInvert(type: AnimeImpactEventType): boolean {
    return type === 'finisher' || type === 'perfect_parry' || type === 'special_skill';
  }

  private shouldSilhouette(type: AnimeImpactEventType): boolean {
    return type === 'heavy_hit' || type === 'finisher' || type === 'perfect_parry' || type === 'special_skill' || type === 'guard_break';
  }

  private shouldMangaLines(type: AnimeImpactEventType): boolean {
    return type === 'heavy_hit' || type === 'finisher' || type === 'perfect_parry' || type === 'special_skill' || type === 'dodge_dash' || type === 'boss_phase';
  }

  private cssColor(hex: number): string {
    return `#${(hex & 0xffffff).toString(16).padStart(6, '0')}`;
  }

  public dispose(): void {
    this.emitter.dispose();
    this.overlayRoot?.remove();
  }
}
