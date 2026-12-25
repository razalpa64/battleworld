export interface AudioVolumes {
  master: number;
  music: number;
  sfx: number;
  ambience: number;
  muted: boolean;
}

/**
 * Web Audio Synthesizer for BATTLEWORLD (100% original procedural soundscape, zero copyrighted assets).
 * Features separate Master / Music / SFX / Ambience gain buses, audio-context resume on user gesture,
 * RPM/speed engine synthesis, tire screech, wind rush, rain & ocean/city/district ambience, and UI cues.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private initialized = false;
  private volumes: AudioVolumes = { master: 0.75, music: 0.45, sfx: 0.8, ambience: 0.55, muted: false };

  private masterGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private ambienceGain: GainNode | null = null;

  // Engine nodes
  private engineOsc: OscillatorNode | null = null;
  private engineSubOsc: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;

  // Tire drift / screech nodes
  private screechOsc: OscillatorNode | null = null;
  private screechGain: GainNode | null = null;

  // Speed wind noise
  private windGain: GainNode | null = null;

  // Weather rain noise
  private rainGain: GainNode | null = null;

  // District ambience (ocean waves / urban hum / mountain breeze)
  private oceanGain: GainNode | null = null;
  private cityHumOsc: OscillatorNode | null = null;
  private cityHumGain: GainNode | null = null;

  // Subtle synthwave ambient music pad
  private musicOsc1: OscillatorNode | null = null;
  private musicOsc2: OscillatorNode | null = null;
  private musicPadGain: GainNode | null = null;

  private noiseBuffer: AudioBuffer | null = null;
  private loopSources: AudioScheduledSourceNode[] = [];
  private sirenCooldown = 0;
  private honkCooldown = 0;
  private updateAccum = 0;
  private backgroundSuspended = false;

  public unlock(): void {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
      return;
    }
    try {
      const AudioCtx =
        window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.setupGraph();
      this.initialized = true;
      this.applyVolumes(this.volumes);
    } catch {
      // Graceful fallback if Web Audio is unavailable
    }
  }

  public applyVolumes(vols: AudioVolumes): void {
    this.volumes = { ...vols };
    if (!this.ctx || !this.masterGain || !this.musicGain || !this.sfxGain || !this.ambienceGain) return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.setTargetAtTime(vols.muted ? 0 : vols.master, now, 0.04);
    this.musicGain.gain.setTargetAtTime(vols.music * 0.24, now, 0.08);
    this.sfxGain.gain.setTargetAtTime(vols.sfx, now, 0.04);
    this.ambienceGain.gain.setTargetAtTime(vols.ambience, now, 0.06);
  }

  private createLoopNoiseSource(filterType: BiquadFilterType, freq: number): { src: AudioBufferSourceNode; gain: GainNode } | null {
    if (!this.ctx || !this.noiseBuffer) return null;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const flt = this.ctx.createBiquadFilter();
    flt.type = filterType;
    flt.frequency.value = freq;
    const gain = this.ctx.createGain();
    gain.gain.value = 0;
    src.connect(flt);
    flt.connect(gain);
    src.start();
    this.loopSources.push(src);
    return { src, gain };
  }

  private setupGraph(): void {
    if (!this.ctx) return;
    const ctx = this.ctx;

    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = this.volumes.master;

    // Subtle dynamics compressor so boost + drift + collisions never clip harshly
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -10;
    comp.ratio.value = 4;
    this.masterGain.connect(comp);
    comp.connect(ctx.destination);

    this.musicGain = ctx.createGain();
    this.musicGain.gain.value = this.volumes.music * 0.24;
    this.musicGain.connect(this.masterGain);

    this.sfxGain = ctx.createGain();
    this.sfxGain.gain.value = this.volumes.sfx;
    this.sfxGain.connect(this.masterGain);

    this.ambienceGain = ctx.createGain();
    this.ambienceGain.gain.value = this.volumes.ambience;
    this.ambienceGain.connect(this.masterGain);

    // Pre-generate 2-second pink-ish white noise buffer once
    const len = ctx.sampleRate * 2;
    this.noiseBuffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const ch = this.noiseBuffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      last = (last + 0.06 * w) / 1.06;
      ch[i] = last * 3.0;
    }

    // 1. Vehicle Engine Synthesis (V8/AWD Sawtooth + Sub sine through lowpass)
    this.engineOsc = ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    this.engineOsc.frequency.value = 58;
    this.engineSubOsc = ctx.createOscillator();
    this.engineSubOsc.type = 'triangle';
    this.engineSubOsc.frequency.value = 29;
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 240;
    this.engineFilter.Q.value = 2.2;
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineOsc.connect(this.engineFilter);
    this.engineSubOsc.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.sfxGain);
    this.engineOsc.start();
    this.engineSubOsc.start();

    // 2. Tire Drift Screech
    this.screechOsc = ctx.createOscillator();
    this.screechOsc.type = 'triangle';
    this.screechOsc.frequency.value = 920;
    this.screechGain = ctx.createGain();
    this.screechGain.gain.value = 0;
    this.screechOsc.connect(this.screechGain);
    this.screechGain.connect(this.sfxGain);
    this.screechOsc.start();

    // 3. Wind Rush, Rain & Ocean Waves (shared noise buffer)
    const wind = this.createLoopNoiseSource('bandpass', 420);
    if (wind) {
      this.windGain = wind.gain;
      wind.gain.connect(this.ambienceGain);
    }
    const rain = this.createLoopNoiseSource('highpass', 1450);
    if (rain) {
      this.rainGain = rain.gain;
      rain.gain.connect(this.ambienceGain);
    }
    const ocean = this.createLoopNoiseSource('lowpass', 340);
    if (ocean) {
      this.oceanGain = ocean.gain;
      ocean.gain.connect(this.ambienceGain);
    }

    // 4. Urban City Hum
    this.cityHumOsc = ctx.createOscillator();
    this.cityHumOsc.type = 'sine';
    this.cityHumOsc.frequency.value = 96;
    this.cityHumGain = ctx.createGain();
    this.cityHumGain.gain.value = 0;
    this.cityHumOsc.connect(this.cityHumGain);
    this.cityHumGain.connect(this.ambienceGain);
    this.cityHumOsc.start();

    // 5. Subtle Original Ambient Synthwave Pad
    this.musicOsc1 = ctx.createOscillator();
    this.musicOsc1.type = 'sine';
    this.musicOsc1.frequency.value = 110; // A2
    this.musicOsc2 = ctx.createOscillator();
    this.musicOsc2.type = 'triangle';
    this.musicOsc2.frequency.value = 164.81; // E3
    const padFilter = ctx.createBiquadFilter();
    padFilter.type = 'lowpass';
    padFilter.frequency.value = 320;
    this.musicPadGain = ctx.createGain();
    this.musicPadGain.gain.value = 0.25;
    this.musicOsc1.connect(padFilter);
    this.musicOsc2.connect(padFilter);
    padFilter.connect(this.musicPadGain);
    this.musicPadGain.connect(this.musicGain);
    this.musicOsc1.start();
    this.musicOsc2.start();
    this.loopSources.push(
      this.engineOsc,
      this.engineSubOsc,
      this.screechOsc,
      this.cityHumOsc,
      this.musicOsc1,
      this.musicOsc2
    );
  }

  public suspendForBackground(): void {
    if (!this.ctx || this.backgroundSuspended) return;
    this.backgroundSuspended = true;
    try {
      if (this.ctx.state === 'running') {
        void this.ctx.suspend().catch(() => {});
      }
    } catch {
      // ignore
    }
  }

  public resumeFromBackground(): void {
    if (!this.ctx || !this.backgroundSuspended) return;
    this.backgroundSuspended = false;
    try {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
    } catch {
      // ignore
    }
  }

  public updateContinuousAudio(
    dt: number,
    rpm: number,
    redlineRpm: number,
    speedKmh: number,
    throttle: number,
    isDrifting: boolean,
    isBoosting: boolean,
    inCar: boolean,
    rainIntensity: number,
    isCoastalDistrict: boolean,
    isDowntownDistrict: boolean,
    inMenu: boolean,
    time: number
  ): void {
    if (!this.initialized || !this.ctx || this.backgroundSuspended) return;
    this.sirenCooldown = Math.max(0, this.sirenCooldown - dt);
    this.honkCooldown = Math.max(0, this.honkCooldown - dt);

    // Throttle Web Audio parameter automation to ~12 Hz to save CPU audio-thread churn
    this.updateAccum += dt;
    if (this.updateAccum < 0.08) return;
    this.updateAccum = 0;

    const now = this.ctx.currentTime;

    // Engine sound
    if (this.engineGain && this.engineOsc && this.engineSubOsc && this.engineFilter) {
      const rpmNorm = Math.max(0, Math.min(1, rpm / Math.max(4000, redlineRpm)));
      const baseHz = 42 + rpmNorm * 148 + (isBoosting ? 24 : 0);
      this.engineOsc.frequency.setTargetAtTime(baseHz, now, 0.04);
      this.engineSubOsc.frequency.setTargetAtTime(baseHz * 0.5, now, 0.04);
      this.engineFilter.frequency.setTargetAtTime(180 + rpmNorm * 950 + throttle * 350, now, 0.06);
      const vol = inCar && !inMenu ? 0.11 + throttle * 0.08 + rpmNorm * 0.07 : 0;
      this.engineGain.gain.setTargetAtTime(vol, now, 0.08);
    }

    // Tire drift sound
    if (this.screechGain && this.screechOsc) {
      const screechVol = isDrifting && inCar ? 0.075 : 0;
      this.screechOsc.frequency.setTargetAtTime(760 + Math.min(380, speedKmh * 2.2), now, 0.05);
      this.screechGain.gain.setTargetAtTime(screechVol, now, 0.07);
    }

    // Speed wind rush
    if (this.windGain) {
      const windVol = inCar && !inMenu ? Math.min(0.16, (speedKmh / 220) * 0.16) : inMenu ? 0.04 : 0.02;
      this.windGain.gain.setTargetAtTime(windVol, now, 0.12);
    }

    // Rain ambience
    if (this.rainGain) {
      this.rainGain.gain.setTargetAtTime(rainIntensity * 0.18, now, 0.2);
    }

    // District ambience: ocean waves in Coast/Harbor, city hum in Downtown
    if (this.oceanGain) {
      const swell = 0.6 + 0.4 * Math.sin(time * 0.75);
      const oceanVol = (isCoastalDistrict || inMenu) ? 0.12 * swell : 0.02;
      this.oceanGain.gain.setTargetAtTime(oceanVol, now, 0.25);
    }
    if (this.cityHumGain) {
      const humVol = isDowntownDistrict ? 0.065 : 0.015;
      this.cityHumGain.gain.setTargetAtTime(humVol, now, 0.25);
    }

    // Gentle musical chord swell
    if (this.musicPadGain && this.musicOsc1 && this.musicOsc2) {
      const beat = 0.18 + 0.06 * Math.sin(time * 0.35);
      this.musicPadGain.gain.setTargetAtTime(inMenu ? beat * 1.25 : beat * 0.72, now, 0.3);
      const notes = [110, 130.81, 146.83, 164.81];
      const chordIdx = Math.floor(time / 12) % notes.length;
      this.musicOsc1.frequency.setTargetAtTime(notes[chordIdx], now, 0.6);
      this.musicOsc2.frequency.setTargetAtTime(notes[chordIdx] * 1.5, now, 0.6);
    }
  }

  public playUiClick(): void {
    if (!this.ctx || !this.sfxGain || this.volumes.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(620, now);
    osc.frequency.exponentialRampToValueAtTime(920, now + 0.045);
    g.gain.setValueAtTime(0.11, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  public playCheckpoint(): void {
    if (!this.ctx || !this.sfxGain || this.volumes.muted) return;
    const now = this.ctx.currentTime;
    [523.25, 659.25, 783.99].forEach((freq, idx) => {
      if (!this.ctx || !this.sfxGain) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.055);
      g.gain.setValueAtTime(0.13, now + idx * 0.055);
      g.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.055 + 0.16);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(now + idx * 0.055);
      osc.stop(now + idx * 0.055 + 0.18);
    });
  }

  public playRewardChime(): void {
    if (!this.ctx || !this.sfxGain || this.volumes.muted) return;
    const now = this.ctx.currentTime;
    [440, 554.37, 659.25, 880].forEach((freq, idx) => {
      if (!this.ctx || !this.sfxGain) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + idx * 0.07);
      g.gain.setValueAtTime(0.16, now + idx * 0.07);
      g.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.07 + 0.24);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(now + idx * 0.07);
      osc.stop(now + idx * 0.07 + 0.26);
    });
  }

  public playCollision(intensity: number): void {
    if (!this.ctx || !this.sfxGain || this.volumes.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(110, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.16);
    g.gain.setValueAtTime(Math.min(0.32, 0.1 + intensity * 0.22), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  public playHonk(): void {
    if (!this.ctx || !this.sfxGain || this.volumes.muted || this.honkCooldown > 0) return;
    this.honkCooldown = 1.5;
    const now = this.ctx.currentTime;
    const o1 = this.ctx.createOscillator();
    const o2 = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o1.type = 'sawtooth';
    o2.type = 'sawtooth';
    o1.frequency.value = 392;
    o2.frequency.value = 494;
    g.gain.setValueAtTime(0.1, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    o1.connect(g);
    o2.connect(g);
    g.connect(this.sfxGain);
    o1.start(now);
    o2.start(now);
    o1.stop(now + 0.25);
    o2.stop(now + 0.25);
  }

  public playSirenChirp(): void {
    if (!this.ctx || !this.sfxGain || this.volumes.muted || this.sirenCooldown > 0) return;
    this.sirenCooldown = 1.4;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(680, now);
    osc.frequency.linearRampToValueAtTime(1080, now + 0.22);
    osc.frequency.linearRampToValueAtTime(680, now + 0.45);
    g.gain.setValueAtTime(0.065, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.5);
  }

  /** Punchy procedural weapon firing & melee SFX (zero copyrighted assets) */
  public playWeaponFire(kind: 'punch' | 'pistol' | 'smg' | 'rifle' | 'shotgun' | 'sniper' | 'rpg'): void {
    if (!this.ctx || !this.sfxGain || this.volumes.muted) return;
    const now = this.ctx.currentTime;

    if (kind === 'punch') {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(150, now);
      osc.frequency.exponentialRampToValueAtTime(42, now + 0.11);
      g.gain.setValueAtTime(0.22, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.13);
      return;
    }

    if (kind === 'rpg') {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(220, now);
      osc.frequency.exponentialRampToValueAtTime(52, now + 0.34);
      g.gain.setValueAtTime(0.32, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.38);
      return;
    }

    // Layered punchy gunshot: noise crack + low-end punch body
    const cfg =
      kind === 'shotgun'
        ? { crackFreq: 1100, bodyHz: 125, dur: 0.24, vol: 0.34 }
        : kind === 'sniper'
          ? { crackFreq: 2200, bodyHz: 150, dur: 0.26, vol: 0.34 }
          : kind === 'rifle'
            ? { crackFreq: 1800, bodyHz: 165, dur: 0.13, vol: 0.25 }
            : kind === 'smg'
              ? { crackFreq: 2100, bodyHz: 190, dur: 0.09, vol: 0.20 }
              : { crackFreq: 1950, bodyHz: 175, dur: 0.14, vol: 0.24 }; // pistol

    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const flt = this.ctx.createBiquadFilter();
      flt.type = 'bandpass';
      flt.frequency.setValueAtTime(cfg.crackFreq, now);
      flt.Q.value = 0.9;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(cfg.vol, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + cfg.dur);
      src.connect(flt);
      flt.connect(ng);
      ng.connect(this.sfxGain);
      src.start(now);
      src.stop(now + cfg.dur + 0.02);
    }

    const body = this.ctx.createOscillator();
    const bg = this.ctx.createGain();
    body.type = 'triangle';
    body.frequency.setValueAtTime(cfg.bodyHz, now);
    body.frequency.exponentialRampToValueAtTime(38, now + cfg.dur * 0.75);
    bg.gain.setValueAtTime(cfg.vol * 0.9, now);
    bg.gain.exponentialRampToValueAtTime(0.001, now + cfg.dur * 0.8);
    body.connect(bg);
    bg.connect(this.sfxGain);
    body.start(now);
    body.stop(now + cfg.dur);
  }

  public playExplosion(): void {
    if (!this.ctx || !this.sfxGain || this.volumes.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(115, now);
    osc.frequency.exponentialRampToValueAtTime(22, now + 0.65);
    g.gain.setValueAtTime(0.42, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.7);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.72);
  }

  public playReload(): void {
    if (!this.ctx || !this.sfxGain || this.volumes.muted) return;
    const now = this.ctx.currentTime;
    [0, 0.14].forEach((offset, idx) => {
      if (!this.ctx || !this.sfxGain) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(idx === 0 ? 520 : 840, now + offset);
      g.gain.setValueAtTime(0.09, now + offset);
      g.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.06);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(now + offset);
      osc.stop(now + offset + 0.07);
    });
  }

  /** Anime Hand-to-Hand Combat, Parry, Dodge, Shrine, Invasion & RPG Level-Up SFX (100% original procedural audio) */
  public playCombatCue(
    cue: 'hit_light' | 'hit_heavy' | 'hit_critical' | 'parry' | 'dodge' | 'special_art' | 'level_up' | 'shrine_rest' | 'boss_roar' | 'invasion_alarm' | 'energy_shot'
  ): void {
    if (!this.ctx || !this.sfxGain || this.volumes.muted) return;
    const now = this.ctx.currentTime;

    const tone = (type: OscillatorType, f0: number, f1: number, dur: number, vol: number, delay = 0) => {
      if (!this.ctx || !this.sfxGain) return;
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = type;
      o.frequency.setValueAtTime(f0, now + delay);
      o.frequency.exponentialRampToValueAtTime(Math.max(18, f1), now + delay + dur);
      g.gain.setValueAtTime(vol, now + delay);
      g.gain.exponentialRampToValueAtTime(0.001, now + delay + dur);
      o.connect(g);
      g.connect(this.sfxGain);
      o.start(now + delay);
      o.stop(now + delay + dur + 0.02);
    };

    if (cue === 'hit_light') {
      tone('triangle', 190, 48, 0.11, 0.24);
      tone('sine', 640, 180, 0.06, 0.12);
    } else if (cue === 'hit_heavy') {
      tone('sawtooth', 140, 32, 0.24, 0.34);
      tone('triangle', 520, 95, 0.14, 0.2);
    } else if (cue === 'hit_critical') {
      tone('sawtooth', 180, 28, 0.32, 0.38);
      tone('sine', 1180, 420, 0.18, 0.22);
      tone('triangle', 880, 220, 0.16, 0.18, 0.04);
    } else if (cue === 'parry') {
      tone('sine', 1320, 1580, 0.22, 0.26);
      tone('triangle', 1760, 1320, 0.28, 0.2, 0.03);
      tone('sine', 2400, 1920, 0.18, 0.16, 0.05);
    } else if (cue === 'dodge') {
      tone('sine', 420, 980, 0.14, 0.16);
      tone('triangle', 240, 110, 0.16, 0.14);
    } else if (cue === 'special_art') {
      tone('sawtooth', 320, 1280, 0.28, 0.24);
      tone('sine', 640, 1600, 0.32, 0.24, 0.04);
      tone('triangle', 160, 44, 0.36, 0.32, 0.08);
    } else if (cue === 'level_up') {
      [523.25, 659.25, 783.99, 1046.5].forEach((hz, i) => {
        tone('triangle', hz, hz * 1.01, 0.28, 0.18, i * 0.09);
      });
    } else if (cue === 'shrine_rest') {
      [392.0, 493.88, 587.33, 783.99].forEach((hz, i) => {
        tone('sine', hz, hz * 1.005, 0.55, 0.14, i * 0.11);
      });
    } else if (cue === 'boss_roar') {
      tone('sawtooth', 125, 38, 0.65, 0.36);
      tone('sawtooth', 92, 30, 0.72, 0.32, 0.08);
      tone('triangle', 210, 55, 0.48, 0.22, 0.05);
    } else if (cue === 'invasion_alarm') {
      tone('sawtooth', 440, 620, 0.18, 0.2, 0);
      tone('sawtooth', 440, 620, 0.18, 0.2, 0.22);
      tone('triangle', 220, 160, 0.35, 0.22, 0.05);
    } else if (cue === 'energy_shot') {
      tone('triangle', 980, 220, 0.11, 0.22);
      tone('sine', 1600, 520, 0.09, 0.16);
    }
  }

  public dispose(): void {
    for (const src of this.loopSources) {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // ignore
      }
    }
    this.loopSources = [];
    try {
      this.masterGain?.disconnect();
      this.musicGain?.disconnect();
      this.sfxGain?.disconnect();
      this.ambienceGain?.disconnect();
    } catch {
      // ignore
    }
    if (this.ctx) {
      try {
        void this.ctx.close().catch(() => {});
      } catch {
        // ignore
      }
    }
    this.ctx = null;
    this.initialized = false;
    this.backgroundSuspended = false;
  }
}
