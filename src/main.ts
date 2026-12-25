import './style.css';
import { MissionId } from './engine/missions';
import { VEHICLE_SPECS, VehicleClass } from './engine/vehicles';
import { SeasonMode, WeatherMode } from './engine/weatherClimate';
import { LANDMARKS } from './engine/worldData';
import { ApexGame, GraphicsPreset, HudState } from './game/ApexGame';

const root = document.getElementById('game-root')!;
const minimap = document.getElementById('minimap') as HTMLCanvasElement;

const loadingScreen = document.getElementById('loading-screen')!;
const loadingBarFill = document.getElementById('loading-bar-fill')!;
const loadingStatus = document.getElementById('loading-status')!;
const loadingPct = document.getElementById('loading-pct')!;
const loadingTip = document.getElementById('loading-tip')!;

const titleLobby = document.getElementById('title-lobby')!;
const titleCash = document.getElementById('title-cash')!;
const hudEl = document.getElementById('hud')!;

const elRegion = document.getElementById('hud-region')!;
const elWeatherBadge = document.getElementById('hud-weather-badge')!;
const elFps = document.getElementById('hud-fps')!;
const elCam = document.getElementById('hud-cam')!;
const elWantedBar = document.getElementById('wanted-bar')!;
const elWantedStars = document.getElementById('wanted-stars')!;
const elWantedCooldown = document.getElementById('wanted-cooldown')!;
const elMissionTitle = document.getElementById('mission-title')!;
const elMissionTimer = document.getElementById('mission-timer')!;
const elMissionObj = document.getElementById('mission-obj')!;
const elMissionProg = document.getElementById('mission-prog')!;
const elToast = document.getElementById('toast-banner')!;
const elCash = document.getElementById('hud-cash')!;
const elScore = document.getElementById('hud-score')!;
const elCombo = document.getElementById('hud-combo')!;
const elBoardPrompt = document.getElementById('board-prompt')!;
const elVehicle = document.getElementById('hud-vehicle')!;
const elSpeed = document.getElementById('hud-speed')!;
const elUnit = document.getElementById('hud-unit')!;
const elGear = document.getElementById('hud-gear')!;
const elTrans = document.getElementById('hud-trans')!;
const elRpmArc = document.getElementById('hud-rpm-arc') as unknown as SVGCircleElement;
const elFuelFill = document.getElementById('hud-fuel-fill')!;
const elBodyFill = document.getElementById('hud-body-fill')!;
const elNitroFill = document.getElementById('hud-nitro-fill')!;
const elIndLeft = document.getElementById('ind-left')!;
const elIndRight = document.getElementById('ind-right')!;
const elIndBeam = document.getElementById('ind-beam')!;

const lobbyBackdrop = document.getElementById('lobby-backdrop')!;
const modalBackdrop = document.getElementById('modal-backdrop')!;
const modalKicker = document.getElementById('modal-kicker')!;
const modalTitle = document.getElementById('modal-title')!;
const modalBody = document.getElementById('modal-body')!;

const LOADING_TIPS = [
  'Tip: Hold <b>Space</b> in corners to kick the tail out and chain drift multipliers.',
  'Tip: Press <b>C</b> to switch between Chase, Cockpit, Hood, and Cinematic cameras.',
  'Tip: Drive onto green <b>Gas Station</b> pads to refuel and repair your vehicle.',
  'Tip: Press <b>F</b> to exit your car and explore on foot with the rigged character.',
  'Tip: Earn <b>CR</b> from drifting, near misses, and career events to unlock cars in the Store.',
];
let tipIdx = 0;
const tipTimer = window.setInterval(() => {
  tipIdx = (tipIdx + 1) % LOADING_TIPS.length;
  loadingTip.innerHTML = LOADING_TIPS[tipIdx];
}, 2600);

// Persistent vehicle ownership (starter cars unlocked immediately)
const VEHICLE_PRICES: Record<string, number> = {
  ferrari_458: 0,
  ford_focus_rs: 0,
  city_cab: 0,
  bmw_m4: 1800,
  bmw_executive: 2200,
  swat_overland: 2400,
  police_interceptor: 2800,
  chevy_express: 1600,
  american_pickup: 3200,
  nissan_r35: 4200,
  ferrari_corsa_blue: 5500,
};
const ownedVehicles = new Set<string>(['ferrari_458', 'ford_focus_rs', 'city_cab']);

let latestHud: HudState | null = null;
let garageFilter: 'All' | VehicleClass = 'All';
let inTitleLobby = true;

function updateHudDom(hud: HudState): void {
  latestHud = hud;
  titleCash.textContent = `$${hud.cash.toLocaleString()}`;
  elRegion.textContent = hud.regionName;
  elWeatherBadge.textContent = `${hud.weather.toUpperCase()} · ${hud.season.toUpperCase()}`;
  elFps.textContent = `${hud.fps} FPS`;
  elCam.textContent = hud.cameraMode.toUpperCase();

  if (hud.wantedStars > 0) {
    elWantedBar.classList.remove('hidden');
    elWantedStars.textContent = '★'.repeat(hud.wantedStars) + '☆'.repeat(5 - hud.wantedStars);
    elWantedCooldown.textContent = hud.cooldownPct > 0 ? `EVADING ${hud.cooldownPct}%` : 'IN PURSUIT';
  } else {
    elWantedBar.classList.add('hidden');
  }

  elMissionTitle.textContent = hud.mission.title.toUpperCase();
  elMissionObj.textContent = hud.mission.objective;
  elMissionProg.textContent = hud.mission.progressText.toUpperCase();
  elMissionTimer.textContent = hud.mission.timer > 0 ? `${hud.mission.timer.toFixed(1)}s` : '';

  if (hud.toast) {
    elToast.textContent = hud.toast;
    elToast.classList.remove('hidden');
  } else {
    elToast.classList.add('hidden');
  }

  elCash.textContent = `$${hud.cash.toLocaleString()}`;
  elScore.textContent = hud.score.toLocaleString();
  elCombo.textContent = `${hud.combo}`;

  if (!hud.inCar && hud.nearbyVehicleName) {
    elBoardPrompt.textContent = `Press F to drive ${hud.nearbyVehicleName}`;
    elBoardPrompt.classList.remove('hidden');
  } else {
    elBoardPrompt.classList.add('hidden');
  }

  elVehicle.textContent = hud.vehicleName;
  elSpeed.textContent = String(hud.speedDisplay);
  elUnit.textContent = hud.speedUnit.toUpperCase();
  elGear.textContent = hud.gearLabel;
  elTrans.textContent = hud.transmission === 'manual' ? 'MAN' : 'AUTO';

  // Sweep SVG tachometer arc (total arc length = 415 units)
  const rpmRatio = Math.min(1, Math.max(0.06, hud.rpm / Math.max(1000, hud.redlineRpm)));
  const dashOffset = 415 * (1 - rpmRatio);
  elRpmArc.setAttribute('stroke-dashoffset', dashOffset.toFixed(1));
  elRpmArc.classList.toggle('redline', rpmRatio > 0.85);

  elFuelFill.style.width = `${hud.fuel}%`;
  elBodyFill.style.width = `${Math.max(0, 100 - hud.damage)}%`;
  elNitroFill.style.width = `${hud.nitro}%`;

  elIndLeft.classList.toggle('active', hud.indicatorState === -1);
  elIndRight.classList.toggle('active', hud.indicatorState === 1);
  elIndBeam.classList.toggle('active', hud.highBeam);
}

const game = new ApexGame(root, updateHudDom, minimap, (paused) => {
  if (inTitleLobby) return;
  if (paused && modalBackdrop.classList.contains('hidden')) {
    lobbyBackdrop.classList.remove('hidden');
  } else if (!paused) {
    lobbyBackdrop.classList.add('hidden');
    modalBackdrop.classList.add('hidden');
  }
});

game
  .init((pct, status) => {
    loadingBarFill.style.width = `${pct}%`;
    loadingStatus.textContent = status;
    loadingPct.textContent = `${pct}%`;
  })
  .then(() => {
    window.clearInterval(tipTimer);
    loadingScreen.style.opacity = '0';
    setTimeout(() => loadingScreen.remove(), 420);
    // Show full AAA Title Lobby over the live 3D world
    inTitleLobby = true;
    game.setPaused(true);
    titleLobby.classList.remove('hidden');
    hudEl.classList.add('hidden');
  });

function enterGame(): void {
  inTitleLobby = false;
  titleLobby.classList.add('hidden');
  lobbyBackdrop.classList.add('hidden');
  modalBackdrop.classList.add('hidden');
  hudEl.classList.remove('hidden');
  game.audio.init();
  game.setPaused(false);
  (document.activeElement as HTMLElement | null)?.blur?.();
  root.querySelector('canvas')?.focus({ preventScroll: true });
}

function showTitleLobby(): void {
  inTitleLobby = true;
  lobbyBackdrop.classList.add('hidden');
  modalBackdrop.classList.add('hidden');
  hudEl.classList.add('hidden');
  titleLobby.classList.remove('hidden');
  game.setPaused(true);
}

function openModal(kicker: string, title: string, renderFn: (body: HTMLElement) => void): void {
  lobbyBackdrop.classList.add('hidden');
  modalKicker.textContent = kicker;
  modalTitle.textContent = title;
  modalBody.innerHTML = '';
  renderFn(modalBody);
  modalBackdrop.classList.remove('hidden');
  game.setPaused(true);
}

function closeModal(): void {
  modalBackdrop.classList.add('hidden');
  if (inTitleLobby) {
    titleLobby.classList.remove('hidden');
    return;
  }
  lobbyBackdrop.classList.add('hidden');
  game.setPaused(false);
  (document.activeElement as HTMLElement | null)?.blur?.();
  root.querySelector('canvas')?.focus({ preventScroll: true });
}

document.addEventListener('click', (e) => {
  const target = e.target as HTMLElement | null;
  if (target && target.closest('button')) {
    (document.activeElement as HTMLElement | null)?.blur?.();
  }
});

document.getElementById('modal-close')!.addEventListener('click', closeModal);
modalBackdrop.addEventListener('click', (e) => {
  if (e.target === modalBackdrop) closeModal();
});

document.getElementById('title-play')!.addEventListener('click', enterGame);
document.getElementById('lobby-resume')!.addEventListener('click', closeModal);
document.getElementById('lobby-home')!.addEventListener('click', showTitleLobby);
document.getElementById('btn-menu')!.addEventListener('click', () => {
  game.setPaused(true);
  lobbyBackdrop.classList.remove('hidden');
});

function openGarage(): void {
  openModal('YOUR FLEET', 'GARAGE & CUSTOMIZATION', (body) => {
    const toolbar = document.createElement('div');
    toolbar.className = 'toolbar-row';

    (['All', 'Sports', 'Sedan', 'SUV'] as const).forEach((cls) => {
      const btn = document.createElement('button');
      btn.className = `btn-ui ${garageFilter === cls ? 'primary' : ''}`;
      btn.textContent = cls;
      btn.addEventListener('click', () => {
        garageFilter = cls;
        openGarage();
      });
      toolbar.appendChild(btn);
    });

    const swatches = [0xdc2626, 0x00d2ff, 0x18181b, 0xf8fafc, 0xf59e0b, 0x10b981, 0x1d4ed8];
    for (const hex of swatches) {
      const s = document.createElement('button');
      s.className = 'swatch';
      s.style.background = `#${hex.toString(16).padStart(6, '0')}`;
      s.title = 'Repaint active car';
      s.addEventListener('click', () => game.repaintActiveVehicle(hex));
      toolbar.appendChild(s);
    }

    const uploadLabel = document.createElement('label');
    uploadLabel.className = 'btn-ui primary upload-label';
    uploadLabel.innerHTML = 'Import Custom .GLB <input type="file" accept=".glb,.gltf" />';
    const fileInput = uploadLabel.querySelector('input')!;
    fileInput.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      await game.importCustomVehicleGLB(file);
      enterGame();
    });
    toolbar.appendChild(uploadLabel);
    body.appendChild(toolbar);

    const grid = document.createElement('div');
    grid.className = 'grid-cards';
    const filtered = VEHICLE_SPECS.filter(
      (v) => ownedVehicles.has(v.id) && (garageFilter === 'All' || v.vehicleClass === garageFilter)
    );

    for (const v of filtered) {
      const card = document.createElement('div');
      card.className = 'item-card';
      card.innerHTML = `
        <span class="tag">${v.vehicleClass.toUpperCase()} · ${v.category.toUpperCase()}</span>
        <h3>${v.name}</h3>
        <p>${v.physics.maxSpeedKmh} km/h · ${v.physics.massKg} kg · ${v.physics.isAWD ? 'AWD' : 'RWD'}</p>
      `;
      const btn = document.createElement('button');
      btn.className = 'btn-ui primary';
      btn.textContent = 'DRIVE';
      btn.addEventListener('click', () => {
        game.spawnAndBoardVehicle(v.id);
        enterGame();
      });
      card.appendChild(btn);
      grid.appendChild(card);
    }
    body.appendChild(grid);
  });
}

function openStore(): void {
  openModal('DEALERSHIP', 'VEHICLE STORE', (body) => {
    const cr = latestHud?.cash ?? 2500;
    const toolbar = document.createElement('div');
    toolbar.className = 'toolbar-row';
    toolbar.innerHTML = `<span style="font-size:12px;font-weight:800;color:#00d2ff;">AVAILABLE CREDITS: $${cr.toLocaleString()}</span>`;
    body.appendChild(toolbar);

    const grid = document.createElement('div');
    grid.className = 'grid-cards';
    for (const v of VEHICLE_SPECS) {
      const owned = ownedVehicles.has(v.id);
      const price = VEHICLE_PRICES[v.id] ?? 2000;
      const card = document.createElement('div');
      card.className = 'item-card';
      card.innerHTML = `
        <span class="tag">${v.vehicleClass.toUpperCase()} · ${v.category.toUpperCase()}</span>
        <h3>${v.name}</h3>
        <p>${v.physics.maxSpeedKmh} km/h · ${v.physics.massKg} kg · ${v.physics.isAWD ? 'AWD' : 'RWD'}</p>
      `;
      const row = document.createElement('div');
      row.className = 'price-row';
      if (owned) {
        row.innerHTML = `<span class="owned-tag">OWNED</span>`;
        const btn = document.createElement('button');
        btn.className = 'btn-ui primary';
        btn.textContent = 'DRIVE';
        btn.addEventListener('click', () => {
          game.spawnAndBoardVehicle(v.id);
          enterGame();
        });
        row.appendChild(btn);
      } else {
        row.innerHTML = `<span class="price-tag">$${price.toLocaleString()}</span>`;
        const btn = document.createElement('button');
        btn.className = 'btn-ui primary';
        btn.textContent = cr >= price ? 'BUY' : 'NEED CR';
        btn.disabled = cr < price;
        btn.addEventListener('click', () => {
          if (cr < price) return;
          ownedVehicles.add(v.id);
          game.spawnAndBoardVehicle(v.id);
          enterGame();
        });
        row.appendChild(btn);
      }
      card.appendChild(row);
      grid.appendChild(card);
    }
    body.appendChild(grid);
  });
}

function openMissions(): void {
  openModal('CAREER EVENTS', 'CHALLENGES & RACES', (body) => {
    const missions: { id: MissionId; tag: string; title: string; desc: string }[] = [
      { id: 'freeroam', tag: 'OPEN WORLD', title: 'Free Roam Valley', desc: 'Explore 4 districts, traffic signals, and gas stations.' },
      { id: 'taxi', tag: 'JOB · $420+', title: 'Express Yellow Cab', desc: 'Pick up passengers downtown and beat the clock.' },
      { id: 'race', tag: 'CIRCUIT · $900', title: 'Downtown Grand Prix', desc: 'Hit 8 high-speed boulevard checkpoints across the grid.' },
      { id: 'canyon_rush', tag: 'MOUNTAIN · $1,100', title: 'Alpine Canyon Time Attack', desc: 'Carve hairpin switchbacks up to Summit Lodge.' },
      { id: 'heist', tag: 'PURSUIT · $1,600', title: 'High-Heat Police Escape', desc: 'Evade Police Interceptors across the valley for 35s.' },
    ];
    const grid = document.createElement('div');
    grid.className = 'grid-cards';
    for (const m of missions) {
      const card = document.createElement('div');
      card.className = 'item-card';
      card.innerHTML = `<span class="tag">${m.tag}</span><h3>${m.title}</h3><p>${m.desc}</p>`;
      const btn = document.createElement('button');
      btn.className = 'btn-ui primary';
      btn.textContent = 'START EVENT';
      btn.addEventListener('click', () => {
        game.startMission(m.id);
        enterGame();
      });
      card.appendChild(btn);
      grid.appendChild(card);
    }
    body.appendChild(grid);
  });
}

function openMap(): void {
  openModal('NAVIGATION', 'WORLD MAP & FAST TRAVEL', (body) => {
    const grid = document.createElement('div');
    grid.className = 'grid-cards';
    for (const lm of LANDMARKS) {
      const card = document.createElement('div');
      card.className = 'item-card';
      card.innerHTML = `<span class="tag">${lm.region.toUpperCase()}</span><h3>${lm.name}</h3><p>${lm.desc}</p>`;
      const btn = document.createElement('button');
      btn.className = 'btn-ui primary';
      btn.textContent = 'TELEPORT';
      btn.addEventListener('click', () => {
        game.fastTravel(lm.x, lm.z, lm.name);
        enterGame();
      });
      card.appendChild(btn);
      grid.appendChild(card);
    }
    body.appendChild(grid);
  });
}

function openSettings(): void {
  openModal('SYSTEM', 'SETTINGS & ENVIRONMENT', (body) => {
    const gRow = document.createElement('div');
    gRow.className = 'toolbar-row';
    gRow.innerHTML = '<span style="font-size:12px;font-weight:800;margin-right:6px;">Graphics:</span>';
    (['low', 'medium', 'high'] as GraphicsPreset[]).forEach((p) => {
      const b = document.createElement('button');
      b.className = `btn-ui ${game.graphicsPreset === p ? 'primary' : ''}`;
      b.textContent = p.toUpperCase();
      b.addEventListener('click', () => {
        game.setGraphicsPreset(p);
        openSettings();
      });
      gRow.appendChild(b);
    });
    body.appendChild(gRow);

    const dRow = document.createElement('div');
    dRow.className = 'toolbar-row';
    dRow.innerHTML = '<span style="font-size:12px;font-weight:800;margin-right:6px;">Driving:</span>';
    const bAuto = document.createElement('button');
    bAuto.className = `btn-ui ${latestHud?.transmission === 'automatic' ? 'primary' : ''}`;
    bAuto.textContent = 'Automatic';
    bAuto.addEventListener('click', () => {
      game.setTransmission('automatic');
      openSettings();
    });
    const bMan = document.createElement('button');
    bMan.className = `btn-ui ${latestHud?.transmission === 'manual' ? 'primary' : ''}`;
    bMan.textContent = 'Manual (Q/E)';
    bMan.addEventListener('click', () => {
      game.setTransmission('manual');
      openSettings();
    });
    const bKmh = document.createElement('button');
    bKmh.className = `btn-ui ${game.speedUnit === 'kmh' ? 'primary' : ''}`;
    bKmh.textContent = 'KM/H';
    bKmh.addEventListener('click', () => {
      game.setSpeedUnit('kmh');
      openSettings();
    });
    const bMph = document.createElement('button');
    bMph.className = `btn-ui ${game.speedUnit === 'mph' ? 'primary' : ''}`;
    bMph.textContent = 'MPH';
    bMph.addEventListener('click', () => {
      game.setSpeedUnit('mph');
      openSettings();
    });
    dRow.append(bAuto, bMan, bKmh, bMph);
    body.appendChild(dRow);

    const wRow = document.createElement('div');
    wRow.className = 'toolbar-row';
    wRow.innerHTML = '<span style="font-size:12px;font-weight:800;margin-right:6px;">Weather:</span>';
    const weathers: { id: WeatherMode; label: string }[] = [
      { id: 'sunny', label: 'Clear Noon' },
      { id: 'golden', label: 'Golden Hour' },
      { id: 'mist', label: 'Mist' },
      { id: 'storm', label: 'Storm' },
      { id: 'snow', label: 'Snow' },
      { id: 'night', label: 'Night' },
    ];
    for (const w of weathers) {
      const b = document.createElement('button');
      b.className = `btn-ui ${latestHud?.weather === w.id ? 'primary' : ''}`;
      b.textContent = w.label;
      b.addEventListener('click', () => {
        game.setWeather(w.id);
        openSettings();
      });
      wRow.appendChild(b);
    }
    const autoBtn = document.createElement('button');
    autoBtn.className = `btn-ui ${game.autoClimateCycle ? 'primary' : ''}`;
    autoBtn.textContent = game.autoClimateCycle ? 'Auto Cycle: ON' : 'Auto Cycle: OFF';
    autoBtn.addEventListener('click', () => {
      game.autoClimateCycle = !game.autoClimateCycle;
      openSettings();
    });
    wRow.appendChild(autoBtn);
    body.appendChild(wRow);

    const sRow = document.createElement('div');
    sRow.className = 'toolbar-row';
    sRow.innerHTML = '<span style="font-size:12px;font-weight:800;margin-right:6px;">Season:</span>';
    (['spring', 'summer', 'autumn', 'winter'] as SeasonMode[]).forEach((s) => {
      const b = document.createElement('button');
      b.className = `btn-ui ${latestHud?.season === s ? 'primary' : ''}`;
      b.textContent = s.toUpperCase();
      b.addEventListener('click', () => {
        game.setSeason(s);
        openSettings();
      });
      sRow.appendChild(b);
    });
    const festBtn = document.createElement('button');
    festBtn.className = `btn-ui ${latestHud?.festival ? 'primary' : ''}`;
    festBtn.textContent = 'Festival Lights';
    festBtn.addEventListener('click', () => {
      game.toggleFestival();
      openSettings();
    });
    sRow.appendChild(festBtn);
    body.appendChild(sRow);

    const aRow = document.createElement('div');
    aRow.className = 'toolbar-row';
    aRow.innerHTML = `<span style="font-size:12px;font-weight:800;margin-right:6px;">Master Volume:</span>`;
    const slider = document.createElement('input');
    slider.type = 'range';
    slider.min = '0';
    slider.max = '100';
    slider.value = String(Math.round(game.audio.masterVolume * 100));
    slider.addEventListener('input', () => {
      game.audio.init();
      game.audio.setVolume(Number(slider.value) / 100);
    });
    aRow.appendChild(slider);
    body.appendChild(aRow);
  });
}

// Wire buttons across Title Lobby, Pause Menu & HUD
document.getElementById('title-garage')!.addEventListener('click', openGarage);
document.getElementById('title-store')!.addEventListener('click', openStore);
document.getElementById('title-missions')!.addEventListener('click', openMissions);
document.getElementById('title-map')!.addEventListener('click', openMap);
document.getElementById('title-settings')!.addEventListener('click', openSettings);

document.getElementById('btn-garage')!.addEventListener('click', openGarage);
document.getElementById('lobby-garage')!.addEventListener('click', openGarage);
document.getElementById('btn-store')!.addEventListener('click', openStore);
document.getElementById('lobby-store')!.addEventListener('click', openStore);
document.getElementById('btn-missions')!.addEventListener('click', openMissions);
document.getElementById('lobby-missions')!.addEventListener('click', openMissions);
document.getElementById('btn-map')!.addEventListener('click', openMap);
document.getElementById('lobby-map')!.addEventListener('click', openMap);
document.getElementById('btn-settings')!.addEventListener('click', openSettings);
document.getElementById('lobby-settings')!.addEventListener('click', openSettings);

document.getElementById('btn-cam')!.addEventListener('click', () => game.cycleCamera());
const muteBtn = document.getElementById('btn-mute')!;
muteBtn.addEventListener('click', () => {
  const muted = game.toggleMute();
  muteBtn.textContent = muted ? 'Muted' : 'Audio';
});

const touchMap: Record<string, (down: boolean) => void> = {
  gas: (d) => game.setTouchInput({ throttle: d ? 1 : 0 }),
  brake: (d) => game.setTouchInput({ throttle: d ? -1 : 0 }),
  left: (d) => game.setTouchInput({ steer: d ? 1 : 0 }),
  right: (d) => game.setTouchInput({ steer: d ? -1 : 0 }),
  boost: (d) => game.setTouchInput({ boost: d }),
  drift: (d) => game.setTouchInput({ handbrake: d }),
};

document.querySelectorAll<HTMLButtonElement>('[data-touch]').forEach((btn) => {
  const key = btn.dataset.touch!;
  const fn = touchMap[key];
  if (!fn) return;
  btn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    fn(true);
  });
  btn.addEventListener('pointerup', () => fn(false));
  btn.addEventListener('pointercancel', () => fn(false));
  btn.addEventListener('pointerleave', () => fn(false));
});
