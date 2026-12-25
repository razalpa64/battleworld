import { worldToScreen } from './engine/mapRenderer';
import { MissionCompletionSummary } from './engine/missions';
import { LANDMARKS, SERVICE_STATIONS } from './engine/worldData';
import { ApexGame, AppScreen, HudSnapshot } from './game/ApexGame';
import { computeCareerLevel, createDefaultVehicleCustom, SaveData } from './game/saveSystem';
import {
  detectMobileLayoutInfo,
  GameSettings,
  GraphicsPreset,
  TouchButtonScale,
  TouchControlsMode,
  TouchLayoutMode,
  TouchOpacity,
  TouchSteeringMode,
} from './game/settings';

const DESKTOP_TIPS = [
  'Hold Space while cornering to initiate controlled drifts and earn bonus credits.',
  'Press Shift to fire Nitro boost — boost recharges automatically as you drive.',
  'Pull into any cyan Service Station to repair vehicle body and refill nitro for free.',
  'Switch between Chase, Hood, Cockpit, and Cinematic cameras anytime with C.',
  'Complete Street Races, Time Trials, Drift Runs, and Cargo Deliveries to unlock supercars.',
  'Press F3 anytime to inspect live FPS, frame times, draw calls, triangles, and physics cost.',
  'Visit all 8 landmarks across Solara Bay to earn discovery credits and career XP.',
];

const MOBILE_TIPS = [
  'Slide your left thumb on the STEER pad and hold GAS to accelerate — tap AUTO GAS for effortless driving.',
  'Hold DRIFT while turning into corners to chain drift combos and earn bonus credits.',
  'Tap MAP anytime to set GPS routes or fast-travel directly to Service Stations and Dealership.',
  'Tap CAM to cycle Chase, Hood, Cockpit, and Cinematic views — or drag the road to look around.',
  'Tap EVENTS to launch Street Races, Time Trials, Drift Challenges, and Cargo Deliveries.',
  'Pull into any cyan Service Station to repair your vehicle and refill nitro for free.',
  'Rotate your phone to Landscape for the widest, smoothest driving view across Solara Bay.',
];

const MISSION_TYPE_LABEL: Record<string, string> = {
  street_race: 'Street Race',
  time_trial: 'Time Trial',
  drift_challenge: 'Drift Challenge',
  delivery: 'Cargo Delivery',
  landmark_tour: 'Landmark Tour',
};

function formatCredits(n: number): string {
  return `₵${Math.max(0, Math.floor(n)).toLocaleString()}`;
}

function formatTime(sec: number): string {
  const s = Math.max(0, sec);
  const mins = Math.floor(s / 60);
  const rem = s - mins * 60;
  return `${mins}:${rem < 10 ? '0' : ''}${rem.toFixed(1)}`;
}

function hexToCss(hex: number): string {
  return `#${(hex & 0xffffff).toString(16).padStart(6, '0')}`;
}

class BattleworldApp {
  private game!: ApexGame;
  private tipInterval: number | null = null;
  private toastTimers: number[] = [];

  private garageFilter: 'all' | 'owned' | 'dealer' = 'all';
  private garageMobileTab: 'custom' | 'upgrades' | 'stats' = 'custom';
  private selectedGarageId = 'veloce_gt';
  private careerFilter = 'all';
  private mapTab: 'events' | 'stations' | 'landmarks' = 'events';
  private mapSelectedId: string | null = null;
  private settingsTab: 'graphics' | 'driving' | 'world' | 'audio' | 'save' = 'graphics';
  private lastHud: HudSnapshot | null = null;
  private selectedEventHighlight: string | undefined = undefined;
  private currentSave!: SaveData;

  constructor() {
    this.applyInitialDeviceClasses();
    this.bindStaticUiEvents();
    this.startLoadingTips();
    this.bootGame();
  }

  private el<T extends HTMLElement = HTMLElement>(id: string): T {
    return document.getElementById(id) as T;
  }

  private applyInitialDeviceClasses(): void {
    const layout = detectMobileLayoutInfo();
    document.body.classList.toggle('is-touch', layout.isMobileViewport || layout.isCoarsePointer);
    document.body.classList.toggle('is-mobile', layout.isMobileViewport);
    document.body.classList.toggle('is-portrait', layout.isPortrait);
    document.body.classList.toggle('is-landscape-mobile', layout.isLandscapeMobile);
  }

  private syncDeviceClasses(settings?: GameSettings, hud?: HudSnapshot | null): void {
    const layout = detectMobileLayoutInfo();
    const touchOn = hud ? hud.touchEnabled : layout.isMobileViewport || layout.isCoarsePointer;
    const mobileView = hud ? hud.isMobileViewport : layout.isMobileViewport;
    const portrait = hud ? hud.isPortrait : layout.isPortrait;
    const landscapeMob = hud ? hud.isLandscapeMobile : layout.isLandscapeMobile;

    const body = document.body;
    body.classList.toggle('is-touch', touchOn);
    body.classList.toggle('is-mobile', mobileView);
    body.classList.toggle('is-portrait', portrait);
    body.classList.toggle('is-landscape-mobile', landscapeMob);

    const s = settings ?? this.game?.getSettings();
    if (s) {
      body.classList.toggle('layout-lefty', s.touchLayout === 'lefty');
      body.classList.toggle('touch-scale-compact', s.touchButtonScale === 'compact');
      body.classList.toggle('touch-scale-standard', s.touchButtonScale === 'standard');
      body.classList.toggle('touch-scale-large', s.touchButtonScale === 'large');
      body.classList.toggle('touch-opacity-subtle', s.touchOpacity === 'subtle');
      body.classList.toggle('touch-opacity-standard', s.touchOpacity === 'standard');
      body.classList.toggle('touch-opacity-solid', s.touchOpacity === 'solid');
    }

    const touchBadge = document.getElementById('menu-touch-badge');
    if (touchBadge) {
      touchBadge.textContent = landscapeMob
        ? 'LANDSCAPE TOUCH MODE · READY'
        : portrait
          ? 'PORTRAIT & LANDSCAPE TOUCH READY'
          : 'TOUCH CONTROLS ENABLED';
    }
  }

  private toggleFullscreen(): void {
    try {
      const doc = document as Document & {
        webkitExitFullscreen?: () => void;
      };
      const docEl = document.documentElement as HTMLElement & {
        webkitRequestFullscreen?: () => Promise<void> | void;
      };
      if (document.fullscreenElement || (doc as unknown as { webkitFullscreenElement?: Element }).webkitFullscreenElement) {
        if (document.exitFullscreen) void document.exitFullscreen();
        else doc.webkitExitFullscreen?.();
        this.showToast('Exited fullscreen', 'info');
      } else if (docEl.requestFullscreen) {
        void docEl.requestFullscreen()
          .then(() => {
            const orient = screen.orientation as (ScreenOrientation & { lock?: (o: string) => Promise<void> }) | undefined;
            if (orient && typeof orient.lock === 'function') {
              orient.lock('landscape').catch(() => {
                // Optional — user may stay in portrait if preferred
              });
            }
            this.showToast('Fullscreen active', 'success');
          })
          .catch(() => {
            this.showToast('Fullscreen not permitted by this browser', 'info');
          });
      } else if (docEl.webkitRequestFullscreen) {
        docEl.webkitRequestFullscreen();
      } else {
        this.showToast('On iPhone Safari, tap Share → Add to Home Screen for fullscreen', 'info');
      }
    } catch {
      this.showToast('Fullscreen unavailable in this browser', 'info');
    }
  }

  private bindStaticUiEvents(): void {
    this.el('loading-retry').addEventListener('click', () => {
      window.location.reload();
    });

    // Main Menu Buttons
    this.el('btn-play-now').addEventListener('click', () => {
      this.el('result-overlay').classList.add('hidden');
      this.game.playNow(false);
    });
    this.el('btn-continue-save').addEventListener('click', () => {
      this.el('result-overlay').classList.add('hidden');
      this.game.playNow(true);
    });
    this.el('btn-menu-garage').addEventListener('click', () => {
      this.selectedGarageId = this.currentSave.equippedVehicleId;
      this.game.openGarage(this.selectedGarageId, false);
    });
    this.el('btn-menu-career').addEventListener('click', () => this.game.openCareer());
    this.el('btn-menu-map').addEventListener('click', () => this.game.openWorldMap());
    this.el('btn-menu-settings').addEventListener('click', () => this.game.openSettings());
    this.el('btn-mobile-fullscreen').addEventListener('click', () => this.toggleFullscreen());

    // HUD Quick Actions
    this.el('btn-hud-minimap').addEventListener('click', () => this.game.openWorldMap());
    this.el('btn-minimap-north').addEventListener('click', (e) => {
      e.stopPropagation();
      const headingUp = this.game.toggleMinimapHeadingUp();
      this.el('btn-minimap-north').textContent = headingUp ? '▲' : 'N';
    });
    this.el('hud-btn-garage').addEventListener('click', () => {
      this.selectedGarageId = this.currentSave.equippedVehicleId;
      this.game.openGarage(this.selectedGarageId, false);
    });
    this.el('hud-btn-career').addEventListener('click', () => this.game.openCareer());
    this.el('hud-btn-map').addEventListener('click', () => this.game.openWorldMap());
    this.el('hud-btn-save').addEventListener('click', () => this.game.saveNowManual());
    this.el('hud-btn-pause').addEventListener('click', () => this.game.setScreen('paused'));
    this.el('hud-btn-cam').addEventListener('click', () => this.game.cycleCamera());
    this.el('hud-btn-exit').addEventListener('click', () => this.game.handleEnterExitOrDealershipPublic());
    this.el('hud-btn-recover').addEventListener('click', () => this.game.recoverVehicleToNearestRoad());
    this.el('hud-btn-mute').addEventListener('click', () => this.game.toggleMute());
    this.el('btn-cancel-mission').addEventListener('click', () => this.game.abortActiveMission());

    // On-Foot Weapon Dock & Combat Buttons (7-weapon GTA-style!)
    document.querySelectorAll<HTMLButtonElement>('[data-wslot]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const slot = Number(btn.dataset.wslot || 2);
        this.game?.selectWeaponBySlot(slot);
      });
    });
    this.el('hud-btn-fire').addEventListener('click', () => this.game?.triggerFireWeaponPublic());
    this.el('hud-btn-reload').addEventListener('click', () => this.game?.reloadCurrentWeapon());
    this.el('hud-btn-outfit').addEventListener('click', () => this.game?.cyclePlayerOutfit());
    this.el('hud-prompt').addEventListener('click', () => {
      if (this.lastHud?.canInteract) {
        this.game.handleEnterExitOrDealershipPublic();
      }
    });

    // Resize / orientation change class sync
    window.addEventListener('resize', () => this.syncDeviceClasses(this.game?.getSettings(), this.lastHud));

    // Pause Menu
    this.el('btn-pause-resume').addEventListener('click', () => this.game.resumePlaying());
    this.el('pause-garage').addEventListener('click', () => {
      this.selectedGarageId = this.currentSave.equippedVehicleId;
      this.game.openGarage(this.selectedGarageId, false);
    });
    this.el('pause-career').addEventListener('click', () => this.game.openCareer());
    this.el('pause-map').addEventListener('click', () => this.game.openWorldMap());
    this.el('pause-settings').addEventListener('click', () => this.game.openSettings());
    this.el('pause-save').addEventListener('click', () => this.game.saveNowManual());
    this.el('pause-menu').addEventListener('click', () => {
      this.el('result-overlay').classList.add('hidden');
      this.game.returnToMainMenu();
    });

    // Garage Controls
    this.el('btn-garage-close').addEventListener('click', () => this.game.closeOverlayScreen());
    document.querySelectorAll<HTMLButtonElement>('[data-gfilter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.garageFilter = (btn.dataset.gfilter as 'all' | 'owned' | 'dealer') || 'all';
        document.querySelectorAll('[data-gfilter]').forEach((b) => b.classList.toggle('active', b === btn));
        this.renderGarage();
      });
    });
    document.querySelectorAll<HTMLButtonElement>('[data-gtab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.garageMobileTab = (btn.dataset.gtab as 'custom' | 'upgrades' | 'stats') || 'custom';
        document.querySelectorAll('[data-gtab]').forEach((b) => b.classList.toggle('active', b === btn));
        const pane = document.querySelector<HTMLElement>('.garage-right');
        if (pane) pane.dataset.gactiveTab = this.garageMobileTab;
      });
    });
    const glbInput = this.el<HTMLInputElement>('custom-glb-input');
    glbInput.addEventListener('change', async () => {
      const file = glbInput.files?.[0];
      if (file && this.game) {
        await this.game.importCustomCarGLB(file);
        glbInput.value = '';
      }
    });

    // World Map Controls (interactive hillshaded topographic map: zoom, pan, layer filters & click-to-set GPS waypoint!)
    this.el('btn-map-close').addEventListener('click', () => this.game.closeOverlayScreen());
    this.el('btn-map-clear-route').addEventListener('click', () => {
      this.game.clearCustomWaypoint();
      this.showToast('GPS route cleared', 'info');
      this.renderWorldMap();
    });
    this.el('btn-map-zoom-in').addEventListener('click', () => {
      const view = this.game.getWorldMapView();
      this.game.updateWorldMapView({ zoom: Math.min(3.6, view.zoom * 1.32) });
      this.renderWorldMap();
    });
    this.el('btn-map-zoom-out').addEventListener('click', () => {
      const view = this.game.getWorldMapView();
      this.game.updateWorldMapView({ zoom: Math.max(1.0, view.zoom / 1.32) });
      this.renderWorldMap();
    });
    this.el('btn-map-recenter').addEventListener('click', () => {
      this.game.resetWorldMapView();
      this.renderWorldMap();
    });
    this.el('btn-map-style-toggle').addEventListener('click', () => {
      const view = this.game.getWorldMapView();
      const nextStyle = view.topoStyle === 'satellite' ? 'tactical' : 'satellite';
      this.game.updateWorldMapView({ topoStyle: nextStyle });
      this.el('btn-map-style-toggle').textContent = nextStyle === 'satellite' ? 'SAT' : 'TAC';
      this.renderWorldMap();
    });
    const bindLayerChip = (id: string, key: 'showLandmarks' | 'showEvents' | 'showStations') => {
      const btn = this.el<HTMLButtonElement>(id);
      btn.addEventListener('click', () => {
        const view = this.game.getWorldMapView();
        const next = !view[key];
        this.game.updateWorldMapView({ [key]: next });
        btn.classList.toggle('active', next);
        this.renderWorldMap();
      });
    };
    bindLayerChip('btn-layer-landmarks', 'showLandmarks');
    bindLayerChip('btn-layer-events', 'showEvents');
    bindLayerChip('btn-layer-stations', 'showStations');

    document.querySelectorAll<HTMLButtonElement>('[data-mtab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.mapTab = (btn.dataset.mtab as 'events' | 'stations' | 'landmarks') || 'events';
        this.mapSelectedId = null;
        this.selectedEventHighlight = undefined;
        document.querySelectorAll('[data-mtab]').forEach((b) => b.classList.toggle('active', b === btn));
        this.renderWorldMap();
      });
    });
    const mapCanvas = this.el<HTMLCanvasElement>('worldmap-canvas');
    let isMapDragging = false;
    let mapDragMoved = false;
    let dragStartX = 0;
    let dragStartY = 0;
    let dragStartCenterX = 0;
    let dragStartCenterZ = 0;
    let dragStartZoom = 1;

    mapCanvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const view = this.game.getWorldMapView();
      const rect = mapCanvas.getBoundingClientRect();
      const px = ((e.clientX - rect.left) / Math.max(1, rect.width)) * mapCanvas.width;
      const py = ((e.clientY - rect.top) / Math.max(1, rect.height)) * mapCanvas.height;
      const anchor = this.game.worldMapScreenToWorld(px, py, mapCanvas.width, mapCanvas.height);
      const factor = e.deltaY < 0 ? 1.24 : 1 / 1.24;
      const nextZoom = Math.min(3.6, Math.max(1.0, view.zoom * factor));
      const ratio = view.zoom / nextZoom;
      this.game.updateWorldMapView({
        zoom: nextZoom,
        centerX: anchor.x + (view.centerX - anchor.x) * ratio,
        centerZ: anchor.z + (view.centerZ - anchor.z) * ratio,
      });
      this.renderWorldMap();
    }, { passive: false });

    mapCanvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const view = this.game.getWorldMapView();
      isMapDragging = true;
      mapDragMoved = false;
      dragStartX = e.clientX;
      dragStartY = e.clientY;
      dragStartCenterX = view.centerX;
      dragStartCenterZ = view.centerZ;
      dragStartZoom = view.zoom;
      mapCanvas.setPointerCapture?.(e.pointerId);
    });
    mapCanvas.addEventListener('pointermove', (e) => {
      if (!isMapDragging) return;
      const dx = e.clientX - dragStartX;
      const dy = e.clientY - dragStartY;
      if (Math.hypot(dx, dy) > 6) mapDragMoved = true;
      if (!mapDragMoved) return;
      const rect = mapCanvas.getBoundingClientRect();
      const scaleX = mapCanvas.width / Math.max(1, rect.width);
      const scaleY = mapCanvas.height / Math.max(1, rect.height);
      const worldPerPx = (1200 / mapCanvas.width) / dragStartZoom;
      this.game.updateWorldMapView({
        centerX: dragStartCenterX - dx * scaleX * worldPerPx,
        centerZ: dragStartCenterZ - dy * scaleY * worldPerPx,
      });
      this.renderWorldMap();
    });
    mapCanvas.addEventListener('pointerup', (e) => {
      if (!isMapDragging) return;
      isMapDragging = false;
      mapCanvas.releasePointerCapture?.(e.pointerId);
      if (!mapDragMoved) {
        this.handleWorldMapCanvasTap(e, mapCanvas);
      }
    });

    // Career Controls
    this.el('btn-career-close').addEventListener('click', () => this.game.closeOverlayScreen());
    document.querySelectorAll<HTMLButtonElement>('[data-cfilter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.careerFilter = btn.dataset.cfilter || 'all';
        document.querySelectorAll('[data-cfilter]').forEach((b) => b.classList.toggle('active', b === btn));
        this.renderCareer();
      });
    });

    // Settings Controls
    this.el('btn-settings-close').addEventListener('click', () => this.game.closeOverlayScreen());
    document.querySelectorAll<HTMLButtonElement>('[data-stab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.settingsTab = (btn.dataset.stab as 'graphics' | 'driving' | 'world' | 'audio' | 'save') || 'graphics';
        document.querySelectorAll('[data-stab]').forEach((b) => b.classList.toggle('active', b === btn));
        this.renderSettings();
      });
    });

    // Mission Completion Result Controls
    this.el('btn-result-drive').addEventListener('click', () => {
      this.el('result-overlay').classList.add('hidden');
      this.game.resumePlaying();
    });
    this.el('btn-result-garage').addEventListener('click', () => {
      this.el('result-overlay').classList.add('hidden');
      this.selectedGarageId = this.currentSave.equippedVehicleId;
      this.game.openGarage(this.selectedGarageId, false);
    });
  }

  private handleWorldMapCanvasTap(e: MouseEvent, canvas: HTMLCanvasElement): void {
    if (!this.game) return;
    const rect = canvas.getBoundingClientRect();
    const cx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * canvas.width;
    const cy = ((e.clientY - rect.top) / Math.max(1, rect.height)) * canvas.height;
    const view = this.game.getWorldMapView();
    const toPt = (wx: number, wz: number) => worldToScreen(wx, wz, view, canvas.width, canvas.height);

    let bestDistSq = 28 * 28;
    let bestMatch: { tab: 'events' | 'stations' | 'landmarks'; id: string } | null = null;

    if (view.showEvents) {
      for (const m of this.game.getMissionCatalog()) {
        const p = toPt(m.startX, m.startZ);
        const dSq = (p.x - cx) ** 2 + (p.y - cy) ** 2;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestMatch = { tab: 'events', id: m.id };
        }
      }
    }
    if (view.showStations) {
      for (const st of SERVICE_STATIONS) {
        const p = toPt(st.x, st.z);
        const dSq = (p.x - cx) ** 2 + (p.y - cy) ** 2;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestMatch = { tab: 'stations', id: st.id };
        }
      }
    }
    if (view.showLandmarks) {
      for (const lm of LANDMARKS) {
        const p = toPt(lm.x, lm.z);
        const dSq = (p.x - cx) ** 2 + (p.y - cy) ** 2;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestMatch = { tab: 'landmarks', id: lm.id };
        }
      }
    }

    if (bestMatch) {
      this.mapTab = bestMatch.tab;
      this.mapSelectedId = bestMatch.id;
      this.selectedEventHighlight = bestMatch.tab === 'events' ? bestMatch.id : undefined;
      document.querySelectorAll<HTMLButtonElement>('[data-mtab]').forEach((b) =>
        b.classList.toggle('active', b.dataset.mtab === bestMatch!.tab)
      );
      this.renderWorldMap();
    } else {
      // Clicked open road or map terrain: place a custom GPS waypoint right there!
      const worldPt = this.game.worldMapScreenToWorld(cx, cy, canvas.width, canvas.height);
      this.game.setCustomWaypoint(worldPt.x, worldPt.z, 'Custom Waypoint');
      this.renderWorldMap();
    }
  }

  private startLoadingTips(): void {
    const layout = detectMobileLayoutInfo();
    const tips = layout.isMobileViewport || layout.isCoarsePointer ? MOBILE_TIPS : DESKTOP_TIPS;
    let idx = 0;
    this.el('loading-tip').innerHTML = tips[0];
    this.tipInterval = window.setInterval(() => {
      idx = (idx + 1) % tips.length;
      this.el('loading-tip').innerHTML = tips[idx];
    }, 3200);
  }

  private stopLoadingTips(): void {
    if (this.tipInterval !== null) {
      clearInterval(this.tipInterval);
      this.tipInterval = null;
    }
  }

  private async bootGame(): Promise<void> {
    const root = this.el('game-root');
    try {
      this.game = new ApexGame(root, {
        onLoadProgress: (stage, fraction, detail) => {
          const pct = Math.round(Math.max(0, Math.min(1, fraction)) * 100);
          this.el('loading-bar-fill').style.width = `${pct}%`;
          this.el('loading-pct').textContent = `${pct}%`;
          this.el('loading-stage').textContent = stage;
          this.el('loading-detail').textContent = detail;
        },
        onReady: () => {
          this.stopLoadingTips();
          this.currentSave = this.game.getSaveData();
          this.syncDeviceClasses(this.currentSave.settings, null);
          this.el('loading-screen').classList.add('hidden');
          this.applyScreenVisibility('menu');
          this.renderMenuProfile();
        },
        onScreenChanged: (screen) => {
          this.applyScreenVisibility(screen);
        },
        onHudUpdate: (hud) => {
          this.updateHud(hud);
        },
        onToast: (msg, tone) => {
          this.showToast(msg, tone);
        },
        onMissionFinished: (summary, leveledUp, newLevel) => {
          this.showMissionResult(summary, leveledUp, newLevel);
        },
        onGarageStateChanged: () => {
          this.currentSave = this.game.getSaveData();
          this.renderGarage();
          this.renderMenuProfile();
        },
        onSaveChanged: (save) => {
          this.currentSave = save;
          this.syncDeviceClasses(save.settings, this.lastHud);
          this.renderMenuProfile();
          this.updateWalletDisplays();
        },
      });

      await this.game.init();
    } catch (err) {
      this.stopLoadingTips();
      const errBox = this.el('loading-error');
      const errMsg = this.el('loading-error-msg');
      errBox.classList.remove('hidden');
      errMsg.textContent =
        err instanceof Error
          ? err.message
          : 'WebGL2 renderer failed to initialize. Please enable hardware acceleration in your browser.';
    }
  }

  private applyScreenVisibility(screen: AppScreen): void {
    this.el('main-menu').classList.toggle('hidden', screen !== 'menu');
    this.el('hud').classList.toggle('hidden', screen !== 'playing');
    this.el('pause-overlay').classList.toggle('hidden', screen !== 'paused');
    this.el('garage-overlay').classList.toggle('hidden', screen !== 'garage');
    this.el('worldmap-overlay').classList.toggle('hidden', screen !== 'worldmap');
    this.el('career-overlay').classList.toggle('hidden', screen !== 'career');
    this.el('settings-overlay').classList.toggle('hidden', screen !== 'settings');

    if (screen === 'menu') {
      this.currentSave = this.game.getSaveData();
      this.renderMenuProfile();
    } else if (screen === 'garage') {
      this.currentSave = this.game.getSaveData();
      this.selectedGarageId = this.currentSave.equippedVehicleId;
      this.renderGarage();
    } else if (screen === 'worldmap') {
      this.renderWorldMap();
    } else if (screen === 'career') {
      this.currentSave = this.game.getSaveData();
      this.renderCareer();
    } else if (screen === 'settings') {
      this.currentSave = this.game.getSaveData();
      this.renderSettings();
    }
  }

  private renderMenuProfile(): void {
    if (!this.currentSave || !this.game) return;
    const save = this.currentSave;
    const lvl = computeCareerLevel(save.career.xp);
    const equippedSpec = this.game.getVehicleSpecs().find((v) => v.id === save.equippedVehicleId);
    const discoveredCount = save.career.discoveredLandmarks.length;
    const presetLabel = save.settings.graphicsPreset.toUpperCase();

    this.el('menu-level-badge').textContent = `LVL ${lvl.level}`;
    this.el('menu-level-title').textContent = lvl.title;
    this.el('menu-equipped-car').textContent = equippedSpec ? equippedSpec.name : 'Veloce V8 Strada';
    this.el('menu-credits').textContent = formatCredits(save.credits);
    this.el('menu-garage-sub').textContent = `${save.ownedVehicles.length} Owned · Paint & Upgrades`;
    this.el('menu-career-sub').textContent = `${save.career.eventsCompletedCount} Completed · 8 Events`;
    this.el('menu-map-sub').textContent = `${discoveredCount}/${LANDMARKS.length} Landmarks · 4 Districts`;
    this.el('menu-settings-sub').textContent = `${presetLabel} · ${save.settings.adaptiveQuality ? 'Auto Quality' : 'Locked'}`;

    const contBtn = this.el('btn-continue-save');
    contBtn.classList.toggle('hidden', !save.safePosition);
  }

  private updateWalletDisplays(): void {
    if (!this.currentSave) return;
    this.el('menu-credits').textContent = formatCredits(this.currentSave.credits);
    this.el('garage-credits').textContent = formatCredits(this.currentSave.credits);
    this.el('hud-credits').textContent = formatCredits(this.currentSave.credits);
  }

  private updateHud(hud: HudSnapshot): void {
    this.lastHud = hud;
    this.syncDeviceClasses(this.game.getSettings(), hud);
    if (hud.screen !== 'playing') return;

    const fpsEl = this.el('hud-fps');
    if (hud.simplifiedHud && !this.game.getSettings().showDebugOverlay) {
      fpsEl.classList.add('hidden');
    } else {
      fpsEl.classList.remove('hidden');
      fpsEl.textContent = `${hud.fps} FPS`;
    }

    const hudRoot = this.el('hud');
    hudRoot.classList.toggle('on-foot-mode', !hud.inCar);

    this.el('hud-district').textContent = hud.districtName;
    this.el('hud-clock').textContent = hud.timeLabel;
    this.el('hud-weather').textContent = hud.weather.toUpperCase();
    this.el('hud-camera-mode').textContent = hud.inCar ? hud.cameraMode.toUpperCase() : '3RD PERSON';
    this.el('hud-credits').textContent = formatCredits(hud.credits);
    this.el('hud-level').textContent = `LV ${hud.level}`;
    this.el('hud-xp-fill').style.width = `${Math.round(hud.levelProgress * 100)}%`;

    // Mode Pill (DRIVING vs ON FOOT · ARMED)
    const modePill = this.el('hud-mode-pill');
    modePill.textContent = hud.inCar ? 'DRIVING' : 'ON FOOT · ARMED';
    modePill.classList.toggle('on-foot', !hud.inCar);

    // On-Foot Combat HUD (Crosshair, Hitmarker, Weapon Top Pill, 7-Slot Weapon Dock)
    const crosshairEl = this.el('hud-crosshair');
    const weaponPillEl = this.el('hud-foot-weapon-pill');
    const footCombatEl = this.el('hud-foot-combat');
    const showFootCombat = !hud.inCar && !hud.simplifiedHud;
    crosshairEl.classList.toggle('hidden', hud.inCar || hud.weaponId === 'fists');
    weaponPillEl.classList.toggle('hidden', !showFootCombat);
    footCombatEl.classList.toggle('hidden', !showFootCombat);

    if (!hud.inCar) {
      this.el('hud-hitmarker').classList.toggle('show', hud.hitMarkerTimer > 0);
      this.el('hud-weapon-slot-tag').textContent = `SLOT ${hud.weaponSlot}`;
      this.el('hud-weapon-name').textContent = hud.isReloading ? `${hud.weaponName} · RELOADING...` : hud.weaponName;
      this.el('hud-weapon-sub').textContent = hud.wantedHeat >= 1 ? `${hud.outfitLabel.toUpperCase()} · HEAT ${Math.ceil(hud.wantedHeat)}★` : hud.outfitLabel.toUpperCase();
      this.el('hud-ammo-cur').textContent = hud.weaponId === 'fists' ? '∞' : `${hud.ammoMag}`;
      this.el('hud-ammo-res').textContent = hud.weaponId === 'fists' ? 'MELEE' : hud.ammoReserve >= 999 ? '∞' : `${hud.ammoReserve}`;
      document.querySelectorAll<HTMLButtonElement>('[data-wslot]').forEach((btn) => {
        btn.classList.toggle('active', Number(btn.dataset.wslot) === hud.weaponSlot);
      });
    }

    // Mission / Objective card
    const m = hud.mission;
    const cancelBtn = this.el('btn-cancel-mission');
    const badge = this.el('hud-mission-badge');
    const timerEl = this.el('hud-mission-timer');
    const titleEl = this.el('hud-mission-title');
    const detailEl = this.el('hud-mission-detail');
    const progEl = this.el('hud-mission-progress');
    const barWrap = this.el('hud-mission-bar-wrap');
    const barFill = this.el('hud-mission-bar');

    if (m.activeMission) {
      const def = m.activeMission;
      badge.textContent = (MISSION_TYPE_LABEL[def.type] ?? 'EVENT').toUpperCase();
      badge.classList.add('active');
      cancelBtn.classList.remove('hidden');
      const activeTimer = def.type === 'time_trial' ? m.timeRemaining : m.elapsedTime;
      timerEl.textContent = formatTime(activeTimer);
      titleEl.textContent = def.title;

      if (def.type === 'street_race') {
        detailEl.textContent = `Race rivals through every checkpoint`;
        progEl.textContent = `CP ${Math.min(m.checkpointIndex + 1, m.totalCheckpoints)}/${m.totalCheckpoints} · POS ${m.playerRank}/${m.totalRacers} · ${Math.round(m.distanceToNext)}m`;
      } else if (def.type === 'drift_challenge') {
        detailEl.textContent = `Chain clean drifts across zones`;
        progEl.textContent = `SCORE ${Math.floor(m.driftScore)} / ${m.driftTarget} · CP ${m.checkpointIndex}/${m.totalCheckpoints}`;
      } else if (def.type === 'delivery') {
        detailEl.textContent = `Deliver cargo intact for bonus credits`;
        progEl.textContent = `CP ${Math.min(m.checkpointIndex + 1, m.totalCheckpoints)}/${m.totalCheckpoints} · ${Math.round(m.distanceToNext)}m · BODY ${hud.condition}%`;
      } else {
        detailEl.textContent = `Clear checkpoints before timer expires`;
        progEl.textContent = `CP ${Math.min(m.checkpointIndex + 1, m.totalCheckpoints)}/${m.totalCheckpoints} · ${Math.round(m.distanceToNext)}m`;
      }
      barWrap.classList.remove('hidden');
      const pct =
        def.type === 'drift_challenge' && m.driftTarget > 0
          ? Math.min(100, (m.driftScore / m.driftTarget) * 100)
          : m.totalCheckpoints > 0
            ? (m.checkpointIndex / m.totalCheckpoints) * 100
            : 0;
      barFill.style.width = `${Math.round(pct)}%`;
    } else {
      badge.textContent = hud.activeRouteTarget ? 'GPS NAVIGATION' : 'FREE ROAM';
      badge.classList.remove('active');
      cancelBtn.classList.add('hidden');
      timerEl.textContent = '';
      if (hud.activeRouteTarget) {
        titleEl.textContent = `Routing to ${hud.activeRouteTarget}`;
        detailEl.textContent = 'Follow cyan GPS markers along Solara Bay roads';
        progEl.textContent = hud.touchEnabled ? 'TAP MAP TO CHANGE ROUTE' : 'PRESS M TO CHANGE ROUTE';
        barWrap.classList.add('hidden');
      } else {
        titleEl.textContent = hud.inCar ? 'Explore Solara Bay' : 'Solara Bay · On Foot';
        detailEl.textContent = hud.inCar
          ? hud.touchEnabled
            ? 'Tap EXIT to step out & use weapons · Events for Races · Map for GPS'
            : 'Press E to Exit Car & Use Weapons · J for Events · M for Map'
          : hud.touchEnabled
            ? 'Walk & aim with left thumb · Tap FIRE / WEAPON · ENTER near any car'
            : '1-7 Switch Weapons · Click/F Fire · Space Jump · O Outfit · E Enter Car';
        progEl.textContent = hud.inCar ? `Driving ${hud.vehicleName}` : `Armed: ${hud.weaponName}`;
        barWrap.classList.add('hidden');
      }
    }

    // Drift Banner
    const driftBanner = this.el('drift-banner');
    if (hud.isDrifting && hud.driftComboScore > 20) {
      this.el('drift-pts').textContent = `${hud.driftComboScore} PTS`;
      driftBanner.classList.remove('hidden');
    } else {
      driftBanner.classList.add('hidden');
    }

    // Tappable Prompt
    const promptEl = this.el<HTMLButtonElement>('hud-prompt');
    if (hud.nearbyPrompt) {
      promptEl.textContent = hud.nearbyPrompt;
      promptEl.classList.toggle('can-action', hud.canInteract);
      promptEl.classList.remove('hidden');
    } else {
      promptEl.classList.add('hidden');
    }

    // Enter/Exit & contextual quick buttons + hints
    this.el('hud-btn-exit').innerHTML = hud.inCar ? 'Exit Car <kbd>E</kbd>' : 'Enter Car <kbd>E</kbd>';
    this.el('hud-btn-recover').innerHTML = hud.inCar ? 'Recover <kbd>R</kbd>' : 'Reload <kbd>R</kbd>';
    const hintsEl = this.el('hud-hints');
    if (hud.inCar) {
      hintsEl.innerHTML =
        '<span><kbd>WASD</kbd> Drive</span><span><kbd>E</kbd> Exit Car &amp; Weapons</span><span><kbd>SPACE</kbd> Drift</span><span><kbd>SHIFT</kbd> Nitro</span><span><kbd>L</kbd> Lights</span><span><kbd>H</kbd> Horn</span>';
    } else {
      hintsEl.innerHTML =
        '<span><kbd>WASD</kbd> Walk</span><span><kbd>SPACE</kbd> Jump</span><span><kbd>1-7</kbd> Weapons</span><span><kbd>CLICK / F</kbd> Fire</span><span><kbd>R</kbd> Reload</span><span><kbd>E</kbd> Enter Car</span>';
    }

    // Speedometer & Tachometer (Desktop Dial + Mobile Compact Telemetry Bar)
    const speedText = hud.inCar ? `${hud.speedDisplay}` : '--';
    const unitText = hud.inCar ? (hud.speedUnit === 'mph' ? 'MPH' : 'KM/H') : 'FOOT';

    this.el('hud-speed').textContent = speedText;
    this.el('hud-speed-unit').textContent = unitText;
    this.el('hud-trans-mode').textContent = hud.inCar
      ? this.game.getSettings().transmission.toUpperCase().slice(0, 3)
      : 'WALK';
    this.el('hud-gear').textContent = hud.gearLabel;
    this.el('hud-veh-name').textContent = hud.inCar ? hud.vehicleName : 'On Foot · Solara Bay';

    // Mobile Compact Horizontal Telemetry Bar
    this.el('hud-mob-speed').textContent = speedText;
    this.el('hud-mob-unit').textContent = unitText;
    this.el('hud-mob-gear').textContent = hud.gearLabel;
    const mobDrift = this.el('hud-mob-drift');
    mobDrift.classList.toggle('hidden', !hud.isDrifting);
    const mobBoost = this.el('hud-mob-boost');
    mobBoost.classList.toggle('hidden', !hud.isBoosting);

    const driftFlag = this.el('hud-drift-flag');
    driftFlag.classList.toggle('hidden', !hud.isDrifting);
    const boostFlag = this.el('hud-boost-flag');
    boostFlag.classList.toggle('hidden', !hud.isBoosting);

    const rpmRatio = Math.max(0, Math.min(1, hud.rpm / Math.max(3000, hud.redlineRpm)));
    const arcLen = 405;
    const arcOffset = Math.round(arcLen * (1 - rpmRatio));
    const rpmArc = this.el('hud-rpm-arc');
    rpmArc.style.strokeDashoffset = `${arcOffset}`;
    rpmArc.style.stroke = rpmRatio > 0.88 ? '#ff3b5c' : hud.isBoosting ? '#00e5ff' : '#38bdf8';

    const condFill = this.el('hud-condition-fill');
    const mobCondFill = this.el('hud-mob-cond-fill');
    condFill.style.width = `${hud.condition}%`;
    mobCondFill.style.width = `${hud.condition}%`;
    condFill.classList.toggle('warn', hud.condition < 55 && hud.condition >= 28);
    condFill.classList.toggle('crit', hud.condition < 28);
    mobCondFill.classList.toggle('warn', hud.condition < 55 && hud.condition >= 28);
    mobCondFill.classList.toggle('crit', hud.condition < 28);
    this.el('hud-condition-num').textContent = `${hud.condition}%`;

    const nitroFill = this.el('hud-nitro-fill');
    const mobNitroFill = this.el('hud-mob-nitro-fill');
    nitroFill.style.width = `${hud.nitro}%`;
    mobNitroFill.style.width = `${hud.nitro}%`;
    this.el('hud-nitro-num').textContent = `${hud.nitro}%`;

    // Touch Controls Visibility & Live Multi-Touch Context (Zero inline bottom/transform hacks!)
    const touchEl = this.el('touch-controls');
    const showTouch = hud.touchEnabled && hud.screen === 'playing';
    touchEl.classList.toggle('hidden', !showTouch);

    if (showTouch) {
      const interactShortLabel = hud.interactActionLabel ?? (hud.inCar ? 'EXIT' : 'ENTER');
      this.game.syncTouchContext({
        inCar: hud.inCar,
        canInteract: hud.canInteract || !hud.inCar,
        interactShortLabel,
        nitroPct: hud.nitro,
        autoThrottle: hud.touchAutoThrottle,
        steeringMode: hud.touchSteeringMode,
        isManualTransmission: this.game.getSettings().transmission === 'manual',
      });
    }
  }

  private showToast(message: string, tone: 'info' | 'success' | 'warn' = 'info'): void {
    const stack = this.el('toast-stack');
    const item = document.createElement('div');
    item.className = `toast-item ${tone}`;
    item.textContent = message;
    stack.appendChild(item);
    while (stack.children.length > 3) {
      stack.removeChild(stack.firstChild!);
    }
    const timer = window.setTimeout(() => {
      item.remove();
    }, 3200);
    this.toastTimers.push(timer);
  }

  private showMissionResult(summary: MissionCompletionSummary, leveledUp: boolean, newLevel: number): void {
    this.el('result-kicker').textContent = summary.success
      ? leveledUp
        ? `LEVEL UP · REACHED LEVEL ${newLevel}`
        : 'EVENT COMPLETE'
      : 'EVENT FAILED';
    this.el('result-title').textContent = summary.title;
    const gradeEl = this.el('result-grade');
    gradeEl.textContent = summary.success ? (summary.rank === 1 ? 'S' : summary.rank === 2 ? 'A' : 'B') : '✕';
    gradeEl.classList.toggle('fail', !summary.success);
    this.el('result-msg').textContent = summary.message;

    const metrics = this.el('result-metrics');
    const thirdVal =
      summary.type === 'drift_challenge'
        ? `${Math.floor(summary.driftScore)}`
        : summary.totalRacers > 1
          ? `#${summary.rank}/${summary.totalRacers}`
          : formatTime(summary.finishTime);
    const thirdLbl =
      summary.type === 'drift_challenge' ? 'DRIFT SCORE' : summary.totalRacers > 1 ? 'POSITION' : 'FINISH TIME';

    metrics.innerHTML = `
      <div class="rm-box"><span>CREDITS</span><b>+${formatCredits(summary.creditsEarned)}</b></div>
      <div class="rm-box"><span>CAREER XP</span><b>+${summary.xpEarned} XP</b></div>
      <div class="rm-box"><span>${thirdLbl}</span><b>${thirdVal}</b></div>
    `;
    this.el('result-overlay').classList.remove('hidden');
    this.currentSave = this.game.getSaveData();
    this.updateWalletDisplays();
  }

  // ==================== GARAGE & DEALERSHIP ====================
  private renderGarage(): void {
    if (!this.game) return;
    const save = this.game.getSaveData();
    this.currentSave = save;
    this.el('garage-credits').textContent = formatCredits(save.credits);

    const specs = this.game.getVehicleSpecs();
    const listEl = this.el('garage-vehicle-list');
    listEl.innerHTML = '';

    const filtered = specs.filter((s) => {
      const owned = this.game.saveSystem.isOwned(s.id);
      if (this.garageFilter === 'owned') return owned;
      if (this.garageFilter === 'dealer') return !owned;
      return true;
    });

    for (const spec of filtered) {
      const owned = this.game.saveSystem.isOwned(spec.id);
      const equipped = save.equippedVehicleId === spec.id;
      const locked = lvlBelow(save.career.xp, spec.unlockLevel);
      const btn = document.createElement('button');
      btn.className = `veh-list-item ${this.selectedGarageId === spec.id ? 'active' : ''}`;
      btn.innerHTML = `
        <div class="vli-top">
          <span class="vli-name">${spec.name}</span>
          <span class="vli-badge ${equipped ? 'equipped' : owned ? 'owned' : 'dealer'}">
            ${equipped ? 'Equipped' : owned ? 'Owned' : locked ? `LV ${spec.unlockLevel}` : formatCredits(spec.price)}
          </span>
        </div>
        <div class="vli-sub">
          <span>${spec.brand} · ${spec.vehicleClass}</span>
          <span>${spec.physics.maxSpeedKmh} km/h</span>
        </div>
      `;
      btn.addEventListener('click', () => {
        this.selectedGarageId = spec.id;
        if (!owned) this.garageMobileTab = 'stats';
        this.syncGarageMobileTabUi();
        this.game.selectShowroomVehicle(spec.id);
        this.renderGarage();
      });
      listEl.appendChild(btn);
    }

    const spec = specs.find((v) => v.id === this.selectedGarageId) ?? specs[0];
    if (!spec) return;

    const owned = this.game.saveSystem.isOwned(spec.id);
    const equipped = save.equippedVehicleId === spec.id;
    const custom = save.vehicleCustoms[spec.id] ?? createDefaultVehicleCustom(spec.id);
    const effective = this.game.getShowroomEffectiveStats(spec.id);
    const lvl = computeCareerLevel(save.career.xp).level;

    this.el('garage-selected-info').innerHTML = `
      <div class="bw-kicker">${spec.brand} · ${spec.category.toUpperCase()}</div>
      <h3>${spec.name}</h3>
      <div class="garage-car-sub">${spec.vehicleClass} · ${spec.physics.isAWD ? 'AWD' : 'RWD'} · ${spec.physics.maxSpeedKmh} km/h base · ${spec.physics.redlineRpm} RPM</div>
    `;

    const statRows: [string, number, number][] = [
      ['Top Speed', effective.maxSpeed, spec.maxSpeed],
      ['Accel', effective.accel, spec.accel],
      ['Handling', effective.handling, spec.handling],
      ['Braking', effective.braking, spec.braking],
      ['Drift', effective.driftFactor, spec.driftFactor],
    ];
    this.el('garage-stats-bars').innerHTML = statRows
      .map(
        ([label, val, base]) => `
      <div class="stat-bar-row">
        <span>${label}</span>
        <div class="stat-track"><div class="stat-fill ${val > base ? 'upgraded' : ''}" style="width:${val}%"></div></div>
        <span>${val}</span>
      </div>
    `
      )
      .join('');

    const customSection = this.el('garage-custom-section');
    if (owned) {
      const paints = this.game.getPaintSwatches();
      const wheels = this.game.getWheelFinishes();
      customSection.innerHTML = `
        <h4>Paint Finish</h4>
        <div class="swatch-grid">
          ${paints
            .map(
              (p) => `
            <button class="swatch-btn ${custom.paintHex === p.hex ? 'active' : ''}"
              title="${p.name} (${p.finish})"
              style="background:${hexToCss(p.hex)}"
              data-paint="${p.hex}"></button>
          `
            )
            .join('')}
        </div>
        <h4 style="margin-top:12px;">Wheel Finish</h4>
        <div class="wheel-row">
          ${wheels
            .map(
              (w) => `
            <button class="wheel-btn ${custom.wheelFinish === w.id ? 'active' : ''}" data-wheel="${w.id}">
              <span class="wheel-dot" style="background:${hexToCss(w.hex)}"></span>
              <span>${w.name}</span>
            </button>
          `
            )
            .join('')}
        </div>
      `;
      customSection.querySelectorAll<HTMLButtonElement>('[data-paint]').forEach((b) => {
        b.addEventListener('click', () => {
          const hex = Number(b.dataset.paint);
          this.game.setVehiclePaint(spec.id, hex);
        });
      });
      customSection.querySelectorAll<HTMLButtonElement>('[data-wheel]').forEach((b) => {
        b.addEventListener('click', () => {
          this.game.setVehicleWheels(spec.id, b.dataset.wheel as 'silver' | 'black' | 'gold' | 'bronze');
        });
      });
    } else {
      customSection.innerHTML = `
        <h4>Dealership Vehicle</h4>
        <div class="garage-car-sub">Purchase this vehicle to unlock custom metallic paints, wheel finishes, and Stage 1–3 performance tuning.</div>
      `;
    }

    const upgSection = this.el('garage-upgrade-section');
    if (owned) {
      const defs = this.game.getUpgradeDefs();
      upgSection.innerHTML = `
        <h4>Performance Upgrades</h4>
        <div class="upgrade-list">
          ${defs
            .map((d) => {
              const stage = custom.upgrades[d.key];
              const maxed = stage >= 3;
              const cost = maxed ? 0 : d.costs[stage];
              const canAfford = save.credits >= cost;
              return `
                <div class="upgrade-card">
                  <div>
                    <div class="upg-name">${d.name} <span style="color:var(--cyan);font-size:11px;">STG ${stage}/3</span></div>
                    <div class="upg-desc">${d.effectLabel}</div>
                    <div class="upg-pips">
                      ${[1, 2, 3].map((n) => `<span class="upg-pip ${stage >= n ? 'on' : ''}"></span>`).join('')}
                    </div>
                  </div>
                  <button class="bw-btn ${!maxed && canAfford ? 'primary' : ''}"
                    data-upg="${d.key}"
                    ${maxed || !canAfford ? 'disabled' : ''}>
                    ${maxed ? 'MAX' : `+${formatCredits(cost)}`}
                  </button>
                </div>
              `;
            })
            .join('')}
        </div>
      `;
      upgSection.querySelectorAll<HTMLButtonElement>('[data-upg]').forEach((b) => {
        b.addEventListener('click', () => {
          const key = b.dataset.upg as 'engine' | 'tires' | 'suspension' | 'nitro';
          const res = this.game.buyUpgrade(spec.id, key);
          if (!res.ok && res.reason) this.showToast(res.reason, 'warn');
        });
      });
    } else {
      upgSection.innerHTML = '';
    }

    const footer = this.el('garage-action-footer');
    if (owned) {
      footer.innerHTML = `
        <button id="btn-garage-equip" class="bw-btn primary btn-full" ${equipped ? 'disabled' : ''}>
          ${equipped ? 'CURRENTLY EQUIPPED' : 'EQUIP VEHICLE'}
        </button>
        <button id="btn-garage-import" class="bw-btn subtle btn-full">
          Import Custom .GLB Model
        </button>
      `;
      this.el('btn-garage-equip').addEventListener('click', () => {
        this.game.equipVehicle(spec.id, true);
      });
      this.el('btn-garage-import').addEventListener('click', () => {
        this.el<HTMLInputElement>('custom-glb-input').click();
      });
    } else {
      const levelMet = lvl >= spec.unlockLevel;
      const canBuy = levelMet && save.credits >= spec.price;
      footer.innerHTML = `
        <button id="btn-garage-buy" class="bw-btn amber btn-full" ${!canBuy ? 'disabled' : ''}>
          ${!levelMet ? `REQUIRES CAREER LEVEL ${spec.unlockLevel}` : save.credits < spec.price ? `NEED ${formatCredits(spec.price)}` : `BUY & EQUIP · ${formatCredits(spec.price)}`}
        </button>
      `;
      this.el('btn-garage-buy').addEventListener('click', () => {
        const res = this.game.purchaseVehicle(spec.id);
        if (!res.ok && res.reason) this.showToast(res.reason, 'warn');
      });
    }
    this.syncGarageMobileTabUi();
  }

  private syncGarageMobileTabUi(): void {
    document.querySelectorAll<HTMLButtonElement>('[data-gtab]').forEach((b) =>
      b.classList.toggle('active', b.dataset.gtab === this.garageMobileTab)
    );
    const pane = document.querySelector<HTMLElement>('.garage-right');
    if (pane) pane.dataset.gactiveTab = this.garageMobileTab;
  }

  // ==================== WORLD MAP ====================
  private renderWorldMap(): void {
    if (!this.game) return;
    const listEl = this.el('worldmap-list');
    const detailEl = this.el('worldmap-detail');
    listEl.innerHTML = '';

    type MapEntry = {
      id: string;
      title: string;
      sub: string;
      x: number;
      z: number;
      kind: 'event' | 'station' | 'landmark';
      locked?: boolean;
    };
    let items: MapEntry[] = [];

    if (this.mapTab === 'events') {
      const catalog = this.game.getMissionCatalog();
      items = catalog.map((m) => ({
        id: m.id,
        title: m.title,
        sub: `${MISSION_TYPE_LABEL[m.type]} · ${m.district} · ${formatCredits(m.rewardCredits)}`,
        x: m.startX,
        z: m.startZ,
        kind: 'event',
        locked: m.locked,
      }));
    } else if (this.mapTab === 'stations') {
      items = SERVICE_STATIONS.map((s) => ({
        id: s.id,
        title: s.name,
        sub: `${s.region.toUpperCase()} · ${s.type === 'dealership' ? 'Dealership & Garage' : 'Free Repair & Nitro'}`,
        x: s.x,
        z: s.z,
        kind: 'station',
      }));
    } else {
      const foundSet = new Set(this.game.getSaveData().career.discoveredLandmarks);
      items = LANDMARKS.map((l) => ({
        id: l.id,
        title: l.name,
        sub: `${l.region.toUpperCase()} · ${foundSet.has(l.id) ? 'Discovered' : 'Undiscovered (+₵250)'}`,
        x: l.x,
        z: l.z,
        kind: 'landmark',
      }));
    }

    if (!this.mapSelectedId && items.length > 0) {
      this.mapSelectedId = items[0].id;
      if (this.mapTab === 'events') this.selectedEventHighlight = items[0].id;
    }

    for (const item of items) {
      const btn = document.createElement('button');
      btn.className = `map-item ${this.mapSelectedId === item.id ? 'active' : ''}`;
      btn.innerHTML = `
        <div>
          <div class="mi-title">${item.title}</div>
          <div class="mi-sub">${item.sub}</div>
        </div>
        <span style="font-family:var(--font-mono);font-size:10px;color:var(--cyan);">${item.kind.toUpperCase()}</span>
      `;
      btn.addEventListener('click', () => {
        this.mapSelectedId = item.id;
        this.selectedEventHighlight = item.kind === 'event' ? item.id : undefined;
        this.renderWorldMap();
      });
      listEl.appendChild(btn);
    }

    const selected = items.find((i) => i.id === this.mapSelectedId) ?? items[0];
    if (selected) {
      const isEvent = selected.kind === 'event';
      const isStation = selected.kind === 'station';
      const evDef = isEvent ? this.game.getMissionCatalog().find((m) => m.id === selected.id) : undefined;
      detailEl.innerHTML = `
        <div style="font-weight:800;font-size:14px;">${selected.title}</div>
        <div class="mi-sub">${evDef ? evDef.blurb : selected.sub}</div>
        <div class="wm-actions">
          <button id="wm-btn-route" class="bw-btn primary">Set GPS Route</button>
          ${isStation ? `<button id="wm-btn-travel" class="bw-btn amber">Fast Travel</button>` : ''}
          ${isEvent && evDef && !evDef.locked ? `<button id="wm-btn-launch" class="bw-btn amber">Start Event</button>` : ''}
          ${isEvent && evDef && evDef.locked ? `<button class="bw-btn" disabled>Requires LV ${evDef.unlockLevel}</button>` : ''}
        </div>
      `;
      this.el('wm-btn-route')?.addEventListener('click', () => {
        this.game.setNavigationTarget(selected.x, selected.z, selected.title);
      });
      this.el('wm-btn-travel')?.addEventListener('click', () => {
        this.el('result-overlay').classList.add('hidden');
        this.game.fastTravelToStation(selected.id);
      });
      this.el('wm-btn-launch')?.addEventListener('click', () => {
        this.el('result-overlay').classList.add('hidden');
        this.game.launchMission(selected.id);
      });
    } else {
      detailEl.innerHTML = '';
    }

    const mapCanvas = this.el<HTMLCanvasElement>('worldmap-canvas');
    this.game.renderFullWorldMap(
      mapCanvas,
      this.selectedEventHighlight,
      this.mapTab === 'landmarks' ? this.mapSelectedId ?? undefined : undefined,
      this.mapTab === 'stations' ? this.mapSelectedId ?? undefined : undefined
    );
  }

  // ==================== CAREER & EVENTS ====================
  private renderCareer(): void {
    if (!this.game) return;
    const save = this.game.getSaveData();
    this.currentSave = save;
    const lvl = computeCareerLevel(save.career.xp);
    const landmarksFound = save.career.discoveredLandmarks.length;

    this.el('career-summary-strip').innerHTML = `
      <div class="summary-stat"><span class="lbl">Career Level</span><span class="val">LV ${lvl.level} · ${lvl.title}</span></div>
      <div class="summary-stat"><span class="lbl">Credits / XP</span><span class="val" style="color:#fbbf24;">${formatCredits(save.credits)} · ${save.career.xp} XP</span></div>
      <div class="summary-stat"><span class="lbl">Events / Distance</span><span class="val">${save.career.eventsCompletedCount} Done · ${save.career.distanceDrivenKm.toFixed(1)} km</span></div>
      <div class="summary-stat"><span class="lbl">Landmarks / Drift</span><span class="val">${landmarksFound}/${LANDMARKS.length} · ${Math.floor(save.career.driftScoreTotal)} pts</span></div>
    `;

    const events = this.game.getMissionCatalog();
    const listEl = this.el('career-events-list');
    listEl.innerHTML = '';

    const filtered =
      this.careerFilter === 'all' ? events : events.filter((e) => e.type === this.careerFilter);

    for (const ev of filtered) {
      const card = document.createElement('div');
      card.className = `event-card ${ev.locked ? 'locked' : ''}`;
      const bestText = ev.bestTime !== null
        ? `Best ${formatTime(ev.bestTime)}`
        : ev.bestScore !== null
          ? `Best ${ev.bestScore} pts`
          : 'Not yet completed';
      card.innerHTML = `
        <div>
          <span class="ev-type ${ev.type}">${MISSION_TYPE_LABEL[ev.type]}</span>
          <div class="ev-title">${ev.title}</div>
          <div class="ev-blurb">${ev.blurb}</div>
          <div class="ev-meta">
            <span>${ev.district}</span>
            <span class="ev-reward">+${formatCredits(ev.rewardCredits)} · +${ev.rewardXp} XP</span>
            <span>${ev.completedCount > 0 ? `${ev.completedCount}× completed · ${bestText}` : bestText}</span>
          </div>
        </div>
        <div>
          <button class="bw-btn ${ev.locked ? '' : 'primary'}" data-launch="${ev.id}" ${ev.locked ? 'disabled' : ''}>
            ${ev.locked ? `LV ${ev.unlockLevel}` : 'Start Event'}
          </button>
        </div>
      `;
      card.querySelector<HTMLButtonElement>('[data-launch]')?.addEventListener('click', () => {
        this.el('result-overlay').classList.add('hidden');
        this.game.launchMission(ev.id);
      });
      listEl.appendChild(card);
    }

    const lmList = this.el('career-landmarks-list');
    lmList.innerHTML = LANDMARKS.map((lm) => {
      const found = save.career.discoveredLandmarks.includes(lm.id);
      return `
        <div class="lm-item ${found ? 'found' : ''}">
          <div>
            <div style="font-weight:700;">${lm.name}</div>
            <div style="font-size:11px;color:var(--text-muted);">${lm.region.toUpperCase()} · ${lm.desc}</div>
          </div>
          <span style="font-weight:800;font-size:11px;color:${found ? '#34d399' : '#94a3b8'};">
            ${found ? 'FOUND' : '+₵250'}
          </span>
        </div>
      `;
    }).join('');
  }

  // ==================== SETTINGS ====================
  private renderSettings(): void {
    if (!this.game) return;
    const s = this.game.getSettings();
    const body = this.el('settings-body');
    body.innerHTML = '';

    const update = (patch: Partial<GameSettings>) => {
      this.game.applySettings({ ...this.game.getSettings(), ...patch });
      this.currentSave = this.game.getSaveData();
    };

    if (this.settingsTab === 'graphics') {
      const presets: GraphicsPreset[] = ['low', 'medium', 'high', 'ultra'];
      body.innerHTML = `
        <div class="setting-row">
          <div class="setting-label">
            <span class="setting-name">Graphics Quality Preset</span>
            <span class="setting-desc">Adjusts shadows, draw distance, traffic, vegetation &amp; effects</span>
          </div>
          <div class="setting-control">
            ${presets
              .map(
                (p) => `<button class="seg-btn ${s.graphicsPreset === p ? 'active' : ''}" data-preset="${p}">${p.toUpperCase()}</button>`
              )
              .join('')}
          </div>
        </div>
        <div class="setting-row">
          <div class="setting-label">
            <span class="setting-name">Dynamic Adaptive Quality</span>
            <span class="setting-desc">Automatically scales resolution under sustained FPS drops with hysteresis</span>
          </div>
          <div class="setting-control">
            <button id="set-adaptive" class="seg-btn ${s.adaptiveQuality ? 'active' : ''}">${s.adaptiveQuality ? 'ENABLED' : 'OFF'}</button>
          </div>
        </div>
        <div class="setting-row">
          <div class="setting-label">
            <span class="setting-name">Render Resolution Scale</span>
            <span class="setting-desc">Lower for higher FPS on modest GPUs, higher for sharper visuals</span>
          </div>
          <div class="setting-control">
            <input id="set-res-scale" type="range" min="0.55" max="1.25" step="0.05" value="${s.resolutionScale}" />
            <span id="val-res-scale" class="setting-val">${Math.round(s.resolutionScale * 100)}%</span>
          </div>
        </div>
        <div class="setting-row">
          <div class="setting-label">
            <span class="setting-name">Shadow Quality</span>
            <span class="setting-desc">Dynamic sun shadow maps for vehicles, buildings &amp; trees</span>
          </div>
          <div class="setting-control">
            <select id="set-shadows">
              <option value="off" ${s.shadowQuality === 'off' ? 'selected' : ''}>Off</option>
              <option value="low" ${s.shadowQuality === 'low' ? 'selected' : ''}>Low (512)</option>
              <option value="medium" ${s.shadowQuality === 'medium' ? 'selected' : ''}>Medium (1024)</option>
              <option value="high" ${s.shadowQuality === 'high' ? 'selected' : ''}>High (2048)</option>
            </select>
          </div>
        </div>
        <div class="setting-row">
          <div class="setting-label">
            <span class="setting-name">View Distance &amp; Traffic Density</span>
            <span class="setting-desc">Controls streaming radius and active city traffic volume</span>
          </div>
          <div class="setting-control">
            <span style="font-size:11px;color:var(--text-muted);">Dist</span>
            <input id="set-viewdist" type="range" min="0.6" max="1.25" step="0.05" value="${s.viewDistanceScale}" />
            <span id="val-viewdist" class="setting-val">${Math.round(s.viewDistanceScale * 100)}%</span>
            <span style="font-size:11px;color:var(--text-muted);margin-left:8px;">Traffic</span>
            <input id="set-traffic" type="range" min="0.3" max="1.25" step="0.05" value="${s.trafficDensityScale}" />
            <span id="val-traffic" class="setting-val">${Math.round(s.trafficDensityScale * 100)}%</span>
          </div>
        </div>
        <div class="setting-row">
          <div class="setting-label">
            <span class="setting-name">Effects Quality &amp; Frame Cap</span>
            <span class="setting-desc">Particles, rain spray, tire smoke, and optional FPS limiter</span>
          </div>
          <div class="setting-control">
            <input id="set-fx" type="range" min="0.25" max="1.0" step="0.05" value="${s.effectsQuality}" />
            <span id="val-fx" class="setting-val">${Math.round(s.effectsQuality * 100)}%</span>
            <select id="set-fpscap" style="margin-left:8px;">
              <option value="0" ${s.frameRateLimit === 0 ? 'selected' : ''}>Uncapped</option>
              <option value="30" ${s.frameRateLimit === 30 ? 'selected' : ''}>30 FPS</option>
              <option value="60" ${s.frameRateLimit === 60 ? 'selected' : ''}>60 FPS</option>
              <option value="120" ${s.frameRateLimit === 120 ? 'selected' : ''}>120 FPS</option>
            </select>
          </div>
        </div>
        <div class="setting-row">
          <div class="setting-label">
            <span class="setting-name">AAA Rendering Pipeline</span>
            <span class="setting-desc">Photorealistic shaders, lighting, water simulation &amp; post-processing</span>
          </div>
          <div class="setting-control aaa-toggle-grid">
            <button class="seg-btn ${s.csmShadowsEnabled ? 'active' : ''}" data-aaa="csmShadowsEnabled">CSM Shadows</button>
            <button class="seg-btn ${s.parallaxOcclusionEnabled ? 'active' : ''}" data-aaa="parallaxOcclusionEnabled">Parallax POM</button>
            <button class="seg-btn ${s.dynamicReflectionEnabled ? 'active' : ''}" data-aaa="dynamicReflectionEnabled">Dynamic Reflections</button>
            <button class="seg-btn ${s.leafTranslucencyEnabled ? 'active' : ''}" data-aaa="leafTranslucencyEnabled">Leaf Translucency</button>
            <button class="seg-btn ${s.rippleSimulationEnabled ? 'active' : ''}" data-aaa="rippleSimulationEnabled">Ripple Simulation</button>
            <button class="seg-btn ${s.volumetricSmokeEnabled ? 'active' : ''}" data-aaa="volumetricSmokeEnabled">Volumetric Smoke</button>
            <button class="seg-btn ${s.heatHazeEnabled ? 'active' : ''}" data-aaa="heatHazeEnabled">Heat Haze</button>
            <button class="seg-btn ${s.godRaysEnabled ? 'active' : ''}" data-aaa="godRaysEnabled">God Rays</button>
            <button class="seg-btn ${s.perObjectMotionBlurEnabled ? 'active' : ''}" data-aaa="perObjectMotionBlurEnabled">Per-Object Motion Blur</button>
          </div>
        </div>
        <div class="setting-row">
          <div class="setting-label">
            <span class="setting-name">Per-Object Motion Blur Strength</span>
            <span class="setting-desc">Velocity-buffer blur intensity on speeding vehicles &amp; drifting tires</span>
          </div>
          <div class="setting-control">
            <input id="set-mb-strength" type="range" min="0.0" max="1.6" step="0.1" value="${s.perObjectMotionBlurStrength}" />
            <span id="val-mb-strength" class="setting-val">${Math.round(s.perObjectMotionBlurStrength * 100)}%</span>
          </div>
        </div>
        <div class="setting-row">
          <div class="setting-label">
            <span class="setting-name">Live Telemetry Overlay [F3]</span>
            <span class="setting-desc">Display unfaked FPS, frame ms, draw calls, triangles, AAA shaders &amp; photoscanned assets</span>
          </div>
          <div class="setting-control">
            <button id="set-debug" class="seg-btn ${s.showDebugOverlay ? 'active' : ''}">${s.showDebugOverlay ? 'VISIBLE' : 'HIDDEN'}</button>
          </div>
        </div>
      `;

      body.querySelectorAll<HTMLButtonElement>('[data-preset]').forEach((b) => {
        b.addEventListener('click', () => {
          this.game.selectGraphicsPreset(b.dataset.preset as GraphicsPreset);
          this.renderSettings();
        });
      });
      const aaaKeys: (keyof Pick<
        GameSettings,
        | 'csmShadowsEnabled'
        | 'parallaxOcclusionEnabled'
        | 'dynamicReflectionEnabled'
        | 'leafTranslucencyEnabled'
        | 'rippleSimulationEnabled'
        | 'volumetricSmokeEnabled'
        | 'heatHazeEnabled'
        | 'godRaysEnabled'
        | 'perObjectMotionBlurEnabled'
      >)[] = [
        'csmShadowsEnabled',
        'parallaxOcclusionEnabled',
        'dynamicReflectionEnabled',
        'leafTranslucencyEnabled',
        'rippleSimulationEnabled',
        'volumetricSmokeEnabled',
        'heatHazeEnabled',
        'godRaysEnabled',
        'perObjectMotionBlurEnabled',
      ];
      body.querySelectorAll<HTMLButtonElement>('[data-aaa]').forEach((b) => {
        b.addEventListener('click', () => {
          const key = b.dataset.aaa as (typeof aaaKeys)[number];
          if (!aaaKeys.includes(key)) return;
          update({ [key]: !s[key] } as Partial<GameSettings>);
          this.renderSettings();
        });
      });
      this.bindRange('set-mb-strength', 'val-mb-strength', (v) => Math.round(v * 100) + '%', (v) =>
        update({ perObjectMotionBlurStrength: v })
      );
      this.el('set-adaptive').addEventListener('click', () => {
        update({ adaptiveQuality: !s.adaptiveQuality });
        this.renderSettings();
      });
      this.bindRange('set-res-scale', 'val-res-scale', (v) => Math.round(v * 100) + '%', (v) =>
        update({ resolutionScale: v })
      );
      this.el<HTMLSelectElement>('set-shadows').addEventListener('change', (e) => {
        update({ shadowQuality: (e.target as HTMLSelectElement).value as GameSettings['shadowQuality'] });
      });
      this.bindRange('set-viewdist', 'val-viewdist', (v) => Math.round(v * 100) + '%', (v) =>
        update({ viewDistanceScale: v })
      );
      this.bindRange('set-traffic', 'val-traffic', (v) => Math.round(v * 100) + '%', (v) =>
        update({ trafficDensityScale: v })
      );
      this.bindRange('set-fx', 'val-fx', (v) => Math.round(v * 100) + '%', (v) =>
        update({ effectsQuality: v })
      );
      this.el<HTMLSelectElement>('set-fpscap').addEventListener('change', (e) => {
        update({ frameRateLimit: Number((e.target as HTMLSelectElement).value) as GameSettings['frameRateLimit'] });
      });
      this.el('set-debug').addEventListener('click', () => {
        this.game.toggleDebugPanel();
        update({ showDebugOverlay: !s.showDebugOverlay });
        this.renderSettings();
      });
    } else if (this.settingsTab === 'driving') {
      body.innerHTML = `
        <div class="setting-row">
          <div class="setting-label">
            <span class="setting-name">Mobile Touch Controls</span>
            <span class="setting-desc">Auto-detect phones/tablets, force on anytime, or hide</span>
          </div>
          <div class="setting-control">
            <button class="seg-btn ${s.touchControlsMode === 'auto' ? 'active' : ''}" data-tctrl="auto">AUTO</button>
            <button class="seg-btn ${s.touchControlsMode === 'on' ? 'active' : ''}" data-tctrl="on">ALWAYS ON</button>
            <button class="seg-btn ${s.touchControlsMode === 'off' ? 'active' : ''}" data-tctrl="off">OFF</button>
          </div>
        </div>
        <div class="setting-row">
          <div class="setting-label">
            <span class="setting-name">Touch Steering Input</span>
            <span class="setting-desc">Smooth proportional analog steering wheel or tactile arrow buttons</span>
          </div>
          <div class="setting-control">
            <button class="seg-btn ${s.touchSteeringMode === 'wheel' ? 'active' : ''}" data-tsteer="wheel">ANALOG WHEEL</button>
            <button class="seg-btn ${s.touchSteeringMode === 'buttons' ? 'active' : ''}" data-tsteer="buttons">ARROWS</button>
          </div>
        </div>
        <div class="setting-row">
          <div class="setting-label">
            <span class="setting-name">Auto-Gas Cruise &amp; Haptics</span>
            <span class="setting-desc">Automatic throttle while steering + subtle vibration feedback</span>
          </div>
          <div class="setting-control">
            <button id="set-autogas" class="seg-btn ${s.touchAutoThrottle ? 'active' : ''}">${s.touchAutoThrottle ? 'AUTO-GAS ON' : 'AUTO-GAS OFF'}</button>
            <button id="set-haptic" class="seg-btn ${s.hapticFeedback ? 'active' : ''}" style="margin-left:6px;">${s.hapticFeedback ? 'HAPTICS ON' : 'HAPTICS OFF'}</button>
          </div>
        </div>
        <div class="setting-row">
          <div class="setting-label">
            <span class="setting-name">Touch Handedness &amp; Button Size</span>
            <span class="setting-desc">Swap steering/pedals for left-handed driving and adjust thumb pad size</span>
          </div>
          <div class="setting-control">
            <button class="seg-btn ${s.touchLayout === 'standard' ? 'active' : ''}" data-tlayout="standard">RIGHT PEDALS</button>
            <button class="seg-btn ${s.touchLayout === 'lefty' ? 'active' : ''}" data-tlayout="lefty">LEFT-HANDED</button>
            <button class="seg-btn ${s.touchButtonScale === 'compact' ? 'active' : ''}" data-tscale="compact" style="margin-left:6px;">S</button>
            <button class="seg-btn ${s.touchButtonScale === 'standard' ? 'active' : ''}" data-tscale="standard">M</button>
            <button class="seg-btn ${s.touchButtonScale === 'large' ? 'active' : ''}" data-tscale="large">L</button>
          </div>
        </div>
        <div class="setting-row">
          <div class="setting-label">
            <span class="setting-name">Touch Control Opacity</span>
            <span class="setting-desc">Adjust transparency of driving thumb buttons over the road</span>
          </div>
          <div class="setting-control">
            <button class="seg-btn ${s.touchOpacity === 'subtle' ? 'active' : ''}" data-topac="subtle">SUBTLE</button>
            <button class="seg-btn ${s.touchOpacity === 'standard' ? 'active' : ''}" data-topac="standard">STANDARD</button>
            <button class="seg-btn ${s.touchOpacity === 'solid' ? 'active' : ''}" data-topac="solid">SOLID</button>
          </div>
        </div>
        <div class="setting-row">
          <div class="setting-label">
            <span class="setting-name">Transmission Mode</span>
            <span class="setting-desc">Automatic shifting or Manual (touch −/+ buttons or E/Q keys)</span>
          </div>
          <div class="setting-control">
            <button class="seg-btn ${s.transmission === 'automatic' ? 'active' : ''}" data-trans="automatic">AUTOMATIC</button>
            <button class="seg-btn ${s.transmission === 'manual' ? 'active' : ''}" data-trans="manual">MANUAL</button>
          </div>
        </div>
        <div class="setting-row">
          <div class="setting-label">
            <span class="setting-name">Speedometer Units</span>
            <span class="setting-desc">Display speed in Kilometers/hour or Miles/hour</span>
          </div>
          <div class="setting-control">
            <button class="seg-btn ${s.speedUnit === 'kmh' ? 'active' : ''}" data-unit="kmh">KM/H</button>
            <button class="seg-btn ${s.speedUnit === 'mph' ? 'active' : ''}" data-unit="mph">MPH</button>
          </div>
        </div>
        <div class="setting-row">
          <div class="setting-label">
            <span class="setting-name">Steering &amp; Camera Sensitivity</span>
            <span class="setting-desc">Fine-tune turn response and swipe/mouse camera orbit speed</span>
          </div>
          <div class="setting-control">
            <span style="font-size:11px;color:var(--text-muted);">Steer</span>
            <input id="set-steer" type="range" min="0.5" max="1.6" step="0.05" value="${s.steeringSensitivity}" />
            <span id="val-steer" class="setting-val">${s.steeringSensitivity.toFixed(2)}</span>
            <span style="font-size:11px;color:var(--text-muted);margin-left:8px;">Cam</span>
            <input id="set-camsens" type="range" min="0.4" max="2.0" step="0.05" value="${s.cameraSensitivity}" />
            <span id="val-camsens" class="setting-val">${s.cameraSensitivity.toFixed(2)}</span>
          </div>
        </div>
        <div class="setting-row">
          <div class="setting-label">
            <span class="setting-name">Camera Shake &amp; Simplified HUD</span>
            <span class="setting-desc">Impact/speed shake scale and minimalist driving display</span>
          </div>
          <div class="setting-control">
            <input id="set-shake" type="range" min="0" max="1.2" step="0.05" value="${s.cameraShakeScale}" />
            <span id="val-shake" class="setting-val">${Math.round(s.cameraShakeScale * 100)}%</span>
            <button id="set-simplehud" class="seg-btn ${s.simplifiedHud ? 'active' : ''}" style="margin-left:8px;">${s.simplifiedHud ? 'MINIMAL HUD' : 'FULL HUD'}</button>
          </div>
        </div>
      `;

      body.querySelectorAll<HTMLButtonElement>('[data-tctrl]').forEach((b) => {
        b.addEventListener('click', () => {
          update({ touchControlsMode: b.dataset.tctrl as TouchControlsMode });
          this.renderSettings();
        });
      });
      body.querySelectorAll<HTMLButtonElement>('[data-tsteer]').forEach((b) => {
        b.addEventListener('click', () => {
          update({ touchSteeringMode: b.dataset.tsteer as TouchSteeringMode });
          this.renderSettings();
        });
      });
      body.querySelectorAll<HTMLButtonElement>('[data-tlayout]').forEach((b) => {
        b.addEventListener('click', () => {
          update({ touchLayout: b.dataset.tlayout as TouchLayoutMode });
          this.renderSettings();
        });
      });
      body.querySelectorAll<HTMLButtonElement>('[data-tscale]').forEach((b) => {
        b.addEventListener('click', () => {
          update({ touchButtonScale: b.dataset.tscale as TouchButtonScale });
          this.renderSettings();
        });
      });
      body.querySelectorAll<HTMLButtonElement>('[data-topac]').forEach((b) => {
        b.addEventListener('click', () => {
          update({ touchOpacity: b.dataset.topac as TouchOpacity });
          this.renderSettings();
        });
      });
      this.el('set-autogas').addEventListener('click', () => {
        update({ touchAutoThrottle: !s.touchAutoThrottle });
        this.renderSettings();
      });
      this.el('set-haptic').addEventListener('click', () => {
        update({ hapticFeedback: !s.hapticFeedback });
        this.renderSettings();
      });
      body.querySelectorAll<HTMLButtonElement>('[data-trans]').forEach((b) => {
        b.addEventListener('click', () => {
          update({ transmission: b.dataset.trans as GameSettings['transmission'] });
          this.renderSettings();
        });
      });
      body.querySelectorAll<HTMLButtonElement>('[data-unit]').forEach((b) => {
        b.addEventListener('click', () => {
          update({ speedUnit: b.dataset.unit as GameSettings['speedUnit'] });
          this.renderSettings();
        });
      });
      this.bindRange('set-steer', 'val-steer', (v) => v.toFixed(2), (v) => update({ steeringSensitivity: v }));
      this.bindRange('set-camsens', 'val-camsens', (v) => v.toFixed(2), (v) => update({ cameraSensitivity: v }));
      this.bindRange('set-shake', 'val-shake', (v) => Math.round(v * 100) + '%', (v) => update({ cameraShakeScale: v }));
      this.el('set-simplehud').addEventListener('click', () => {
        update({ simplifiedHud: !s.simplifiedHud });
        this.renderSettings();
      });
    } else if (this.settingsTab === 'world') {
      body.innerHTML = `
        <div class="setting-row">
          <div class="setting-label">
            <span class="setting-name">Time of Day</span>
            <span class="setting-desc">Full dynamic day/night solar cycle or lock to a specific lighting mood</span>
          </div>
          <div class="setting-control">
            <select id="set-time">
              <option value="cycle" ${s.timeMode === 'cycle' ? 'selected' : ''}>Dynamic Day/Night Cycle</option>
              <option value="morning" ${s.timeMode === 'morning' ? 'selected' : ''}>Morning (08:30)</option>
              <option value="noon" ${s.timeMode === 'noon' ? 'selected' : ''}>Midday (12:30)</option>
              <option value="sunset" ${s.timeMode === 'sunset' ? 'selected' : ''}>Golden Sunset (18:15)</option>
              <option value="night" ${s.timeMode === 'night' ? 'selected' : ''}>Night (21:45)</option>
            </select>
          </div>
        </div>
        <div class="setting-row">
          <div class="setting-label">
            <span class="setting-name">Weather &amp; Wet Roads</span>
            <span class="setting-desc">Dynamic coastal climate, rain spray, fog &amp; wet asphalt reflections</span>
          </div>
          <div class="setting-control">
            <select id="set-weather">
              <option value="auto" ${s.weatherMode === 'auto' ? 'selected' : ''}>Auto Coastal Climate</option>
              <option value="clear" ${s.weatherMode === 'clear' ? 'selected' : ''}>Clear Sunny</option>
              <option value="cloudy" ${s.weatherMode === 'cloudy' ? 'selected' : ''}>Overcast / Mist</option>
              <option value="rain" ${s.weatherMode === 'rain' ? 'selected' : ''}>Rainstorm (Wet Grip)</option>
              <option value="fog" ${s.weatherMode === 'fog' ? 'selected' : ''}>Coastal Fog</option>
              <option value="sunset" ${s.weatherMode === 'sunset' ? 'selected' : ''}>Golden Hour</option>
            </select>
          </div>
        </div>
        <div class="setting-row">
          <div class="setting-label">
            <span class="setting-name">Seasonal Foliage &amp; Night Lights</span>
            <span class="setting-desc">Change Solara Bay seasonal palette or toggle city festival lights</span>
          </div>
          <div class="setting-control">
            <button class="seg-btn" data-season="spring">Spring</button>
            <button class="seg-btn" data-season="summer">Summer</button>
            <button class="seg-btn" data-season="autumn">Autumn</button>
            <button class="seg-btn" data-season="winter">Winter</button>
            <button id="set-festival" class="seg-btn amber" style="margin-left:8px;">Festival Lights</button>
          </div>
        </div>
      `;
      this.el<HTMLSelectElement>('set-time').addEventListener('change', (e) => {
        update({ timeMode: (e.target as HTMLSelectElement).value as GameSettings['timeMode'] });
      });
      this.el<HTMLSelectElement>('set-weather').addEventListener('change', (e) => {
        update({ weatherMode: (e.target as HTMLSelectElement).value as GameSettings['weatherMode'] });
      });
      body.querySelectorAll<HTMLButtonElement>('[data-season]').forEach((b) => {
        b.addEventListener('click', () => {
          this.game.setSeason(b.dataset.season as 'spring' | 'summer' | 'autumn' | 'winter');
        });
      });
      this.el('set-festival').addEventListener('click', () => {
        this.game.toggleFestival();
      });
    } else if (this.settingsTab === 'audio') {
      body.innerHTML = `
        <div class="setting-row">
          <div class="setting-label">
            <span class="setting-name">Mute All Audio</span>
            <span class="setting-desc">Toggle master mute for engine, tires, wind, rain, and UI</span>
          </div>
          <div class="setting-control">
            <button id="set-mute" class="seg-btn ${s.muted ? 'active' : ''}">${s.muted ? 'MUTED' : 'SOUND ON'}</button>
          </div>
        </div>
        <div class="setting-row">
          <div class="setting-label">
            <span class="setting-name">Master Volume</span>
            <span class="setting-desc">Overall audio output level</span>
          </div>
          <div class="setting-control">
            <input id="set-vol-master" type="range" min="0" max="1" step="0.02" value="${s.masterVolume}" />
            <span id="val-vol-master" class="setting-val">${Math.round(s.masterVolume * 100)}%</span>
          </div>
        </div>
        <div class="setting-row">
          <div class="setting-label">
            <span class="setting-name">Engine &amp; Vehicle SFX</span>
            <span class="setting-desc">RPM engine harmonics, turbo/nitro, tire skid &amp; collisions</span>
          </div>
          <div class="setting-control">
            <input id="set-vol-sfx" type="range" min="0" max="1" step="0.02" value="${s.effectsVolume}" />
            <span id="val-vol-sfx" class="setting-val">${Math.round(s.effectsVolume * 100)}%</span>
          </div>
        </div>
        <div class="setting-row">
          <div class="setting-label">
            <span class="setting-name">City, Wind &amp; Rain Ambience</span>
            <span class="setting-desc">Coastal breeze, downtown pulse, harbor air &amp; storm rain</span>
          </div>
          <div class="setting-control">
            <input id="set-vol-amb" type="range" min="0" max="1" step="0.02" value="${s.ambienceVolume}" />
            <span id="val-vol-amb" class="setting-val">${Math.round(s.ambienceVolume * 100)}%</span>
          </div>
        </div>
        <div class="setting-row">
          <div class="setting-label">
            <span class="setting-name">Ambient Synth &amp; Menu Audio</span>
            <span class="setting-desc">Showroom &amp; menu atmosphere level</span>
          </div>
          <div class="setting-control">
            <input id="set-vol-music" type="range" min="0" max="1" step="0.02" value="${s.musicVolume}" />
            <span id="val-vol-music" class="setting-val">${Math.round(s.musicVolume * 100)}%</span>
          </div>
        </div>
      `;
      this.el('set-mute').addEventListener('click', () => {
        this.game.toggleMute();
        this.renderSettings();
      });
      this.bindRange('set-vol-master', 'val-vol-master', (v) => Math.round(v * 100) + '%', (v) =>
        update({ masterVolume: v })
      );
      this.bindRange('set-vol-sfx', 'val-vol-sfx', (v) => Math.round(v * 100) + '%', (v) =>
        update({ effectsVolume: v })
      );
      this.bindRange('set-vol-amb', 'val-vol-amb', (v) => Math.round(v * 100) + '%', (v) =>
        update({ ambienceVolume: v })
      );
      this.bindRange('set-vol-music', 'val-vol-music', (v) => Math.round(v * 100) + '%', (v) =>
        update({ musicVolume: v })
      );
    } else {
      const save = this.game.getSaveData();
      const updatedStr = new Date(save.updatedAt).toLocaleString();
      body.innerHTML = `
        <div class="setting-row">
          <div class="setting-label">
            <span class="setting-name">Save Status (v${save.version})</span>
            <span class="setting-desc">Auto-saved safely on events, upgrades, landmarks, and every few seconds while driving</span>
          </div>
          <div class="setting-control">
            <span class="setting-val" style="min-width:150px;color:#cbd5e1;">Last saved: ${updatedStr}</span>
            <button id="set-save-now" class="bw-btn primary">Save Now</button>
          </div>
        </div>
        <div class="setting-row">
          <div class="setting-label">
            <span class="setting-name">Mobile Fullscreen</span>
            <span class="setting-desc">Expand game to full viewport (locks landscape where supported)</span>
          </div>
          <div class="setting-control">
            <button id="set-fullscreen" class="bw-btn">Toggle Fullscreen</button>
          </div>
        </div>
        <div class="setting-row">
          <div class="setting-label">
            <span class="setting-name">Reset Career Progress</span>
            <span class="setting-desc">Resets credits, owned cars, upgrades, and event records back to starter state</span>
          </div>
          <div class="setting-control">
            <button id="set-reset-save" class="bw-btn danger">Reset Save Data</button>
          </div>
        </div>
      `;
      this.el('set-save-now').addEventListener('click', () => {
        this.game.saveNowManual();
        this.renderSettings();
      });
      this.el('set-fullscreen').addEventListener('click', () => this.toggleFullscreen());
      this.el('set-reset-save').addEventListener('click', () => {
        const btn = this.el('set-reset-save');
        if (btn.dataset.confirm !== '1') {
          btn.dataset.confirm = '1';
          btn.textContent = 'Click Again to Confirm Reset';
          return;
        }
        this.game.resetAllProgress();
        this.renderSettings();
      });
    }
  }

  private bindRange(
    inputId: string,
    valId: string,
    fmt: (v: number) => string,
    onChange: (v: number) => void
  ): void {
    const inp = this.el<HTMLInputElement>(inputId);
    const val = this.el(valId);
    inp.addEventListener('input', () => {
      const v = Number(inp.value);
      val.textContent = fmt(v);
      onChange(v);
    });
  }
}

function lvlBelow(xp: number, requiredLevel: number): boolean {
  return computeCareerLevel(xp).level < requiredLevel;
}

new BattleworldApp();
