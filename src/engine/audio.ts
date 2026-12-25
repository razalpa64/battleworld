import type { SpatialAudioEmitter } from './aiSystems';

export type EngineSoundProfile = 'exotic_v8' | 'turbo_v6' | 'inline_6' | 'commuter_4' | 'heavy_v8';

interface ProfileTuning {
  pitchScale: number;
  baseHz: number;
  maxHz: number;
  filterBase: number;
  filterSpan: number;
  harmonicRatio: number;
  turbo: boolean;
  sampleGain: number;
  oscGain: number;
}

const ENGINE_PROFILES: Record<EngineSoundProfile, ProfileTuning> = {
  exotic_v8: {
    pitchScale: 1.24,
    baseHz: 58,
    maxHz: 210,
    filterBase: 380,
    filterSpan: 1150,
    harmonicRatio: 1.5,
    turbo: false,
    sampleGain: 0.24,
    oscGain: 0.085,
  },
  turbo_v6: {
    pitchScale: 1.08,
    baseHz: 52,
    maxHz: 175,
    filterBase: 320,
    filterSpan: 950,
    harmonicRatio: 2.0,
    turbo: true,
    sampleGain: 0.22,
    oscGain: 0.08,
  },
  inline_6: {
    pitchScale: 0.96,
    baseHz: 46,
    maxHz: 152,
    filterBase: 280,
    filterSpan: 820,
    harmonicRatio: 1.98,
    turbo: false,
    sampleGain: 0.22,
    oscGain: 0.085,
  },
  commuter_4: {
    pitchScale: 0.88,
    baseHz: 42,
    maxHz: 128,
    filterBase: 230,
    filterSpan: 600,
    harmonicRatio: 2.02,
    turbo: false,
    sampleGain: 0.16,
    oscGain: 0.06,
  },
  heavy_v8: {
    pitchScale: 0.72,
    baseHz: 34,
    maxHz: 108,
    filterBase: 190,
    filterSpan: 560,
    harmonicRatio: 1.5,
    turbo: false,
    sampleGain: 0.24,
    oscGain: 0.095,
  },
};

export function inferEngineProfile(specId: string, vehicleClass: string): EngineSoundProfile {
  const id = specId.toLowerCase();
  if (id.includes('ferrari')) return 'exotic_v8';
  if (id.includes('nissan') || id.includes('r35')) return 'turbo_v6';
  if (id.includes('bmw')) return 'inline_6';
  if (vehicleClass === 'SUV' || id.includes('pickup') || id.includes('van') || id.includes('police') || id.includes('swat')) {
    return 'heavy_v8';
  }
  return 'commuter_4';
}

interface RpmLayer {
  src: AudioBufferSourceNode;
  gain: GainNode;
  center: number; // 0..1 normalized RPM center
}

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineOsc1: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;

  // 6-band crossfading RPM engine loop layers (engine_rpm_0..5.wav)
  private rpmLayers: RpmLayer[] = [];

  // Turbo spool whistle for twin-turbo cars
  private turboOsc: OscillatorNode | null = null;
  private turboGain: GainNode | null = null;

  private driftSampleGain: GainNode | null = null;
  private driftNoiseGain: GainNode | null = null;
  private windGain: GainNode | null = null;
  private cityAmbGain: GainNode | null = null;
  private sirenOsc: OscillatorNode | null = null;
  private sirenGain: GainNode | null = null;
  private rainGain: GainNode | null = null;
  private stormSampleGain: GainNode | null = null;

  // Spatialized nearby NPC / traffic / harbor audio nodes
  private trafficOsc: OscillatorNode | null = null;
  private trafficFilter: BiquadFilterNode | null = null;
  private trafficPanner: StereoPannerNode | null = null;
  private trafficGain: GainNode | null = null;
  private pedPanner: StereoPannerNode | null = null;
  private pedGain: GainNode | null = null;
  private harborGain: GainNode | null = null;
  private lastBirdTime = 0;

  private buffers: Record<string, AudioBuffer> = {};
  private buffersLoading = false;
  private lastGear = 1;
  private wasHandbraking = false;
  private currentProfile: EngineSoundProfile = 'exotic_v8';
  private lastThrottle = 0;
  public muted = false;
  public masterVolume = 0.48;

  private safeTarget(param: AudioParam | undefined | null, val: number, now: number, tau: number): void {
    if (!param || !Number.isFinite(val) || !Number.isFinite(now)) return;
    param.setTargetAtTime(val, now, tau);
  }

  setEngineProfile(profile: EngineSoundProfile): void {
    this.currentProfile = profile;
  }

  init(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    this.ctx = ctx;

    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : this.masterVolume;
    master.connect(ctx.destination);
    this.masterGain = master;

    // 1. Multi-Oscillator Engine Core + Lowpass Load Filter
    const engFilter = ctx.createBiquadFilter();
    engFilter.type = 'lowpass';
    engFilter.frequency.value = 340;
    engFilter.Q.value = 1.8;

    const engGain = ctx.createGain();
    engGain.gain.value = 0;

    const osc1 = ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc1.frequency.value = 55;

    const osc2 = ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.value = 110;

    osc1.connect(engFilter);
    osc2.connect(engFilter);
    engFilter.connect(engGain);
    engGain.connect(master);

    osc1.start();
    osc2.start();
    this.engineOsc1 = osc1;
    this.engineOsc2 = osc2;
    this.engineFilter = engFilter;
    this.engineGain = engGain;

    // 1b. Turbo spool whine oscillator (for turbo_v6 & boost)
    const turboOsc = ctx.createOscillator();
    turboOsc.type = 'sine';
    turboOsc.frequency.value = 1200;
    const turboGain = ctx.createGain();
    turboGain.gain.value = 0;
    turboOsc.connect(turboGain);
    turboGain.connect(master);
    turboOsc.start();
    this.turboOsc = turboOsc;
    this.turboGain = turboGain;

    // Shared pink/white noise buffer for road, wind, rain, city traffic & fallback tire screech
    const bufSize = ctx.sampleRate * 2;
    const noiseBuf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    for (let i = 0; i < bufSize; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      data[i] = Math.max(-1, Math.min(1, (b0 + b1 + white * 0.18) * 1.4));
    }

    // 2. Fallback Noise Tire Screech
    const driftSrc = ctx.createBufferSource();
    driftSrc.buffer = noiseBuf;
    driftSrc.loop = true;
    const driftFilter = ctx.createBiquadFilter();
    driftFilter.type = 'bandpass';
    driftFilter.frequency.value = 1320;
    driftFilter.Q.value = 4.2;
    const dGain = ctx.createGain();
    dGain.gain.value = 0;
    driftSrc.connect(driftFilter);
    driftFilter.connect(dGain);
    dGain.connect(master);
    driftSrc.start();
    this.driftNoiseGain = dGain;

    // 3. Road & Wind Aerodynamic Rush
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = noiseBuf;
    windSrc.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 480;
    windFilter.Q.value = 0.7;
    const wGain = ctx.createGain();
    wGain.gain.value = 0;
    windSrc.connect(windFilter);
    windFilter.connect(wGain);
    wGain.connect(master);
    windSrc.start();
    this.windGain = wGain;

    // 4. Busy City Street & Traffic Ambience Bed
    const citySrc = ctx.createBufferSource();
    citySrc.buffer = noiseBuf;
    citySrc.loop = true;
    const cityFilter = ctx.createBiquadFilter();
    cityFilter.type = 'lowpass';
    cityFilter.frequency.value = 260;
    const cGain = ctx.createGain();
    cGain.gain.value = 0;
    citySrc.connect(cityFilter);
    cityFilter.connect(cGain);
    cGain.connect(master);
    citySrc.start();
    this.cityAmbGain = cGain;

    // 5. Rain Ambience
    const rainSrc = ctx.createBufferSource();
    rainSrc.buffer = noiseBuf;
    rainSrc.loop = true;
    const rainFilter = ctx.createBiquadFilter();
    rainFilter.type = 'lowpass';
    rainFilter.frequency.value = 1750;
    const rGain = ctx.createGain();
    rGain.gain.value = 0;
    rainSrc.connect(rainFilter);
    rainFilter.connect(rGain);
    rGain.connect(master);
    rainSrc.start();
    this.rainGain = rGain;

    // 6. Police Siren
    const sOsc = ctx.createOscillator();
    sOsc.type = 'sine';
    sOsc.frequency.value = 660;
    const sGain = ctx.createGain();
    sGain.gain.value = 0;
    sOsc.connect(sGain);
    sGain.connect(master);
    sOsc.start();
    this.sirenOsc = sOsc;
    this.sirenGain = sGain;

    // 7. Spatialized Nearest AI Traffic Engine (Stereo Panned + Doppler pitch)
    const tOsc = ctx.createOscillator();
    tOsc.type = 'sawtooth';
    tOsc.frequency.value = 68;
    const tFilter = ctx.createBiquadFilter();
    tFilter.type = 'lowpass';
    tFilter.frequency.value = 260;
    const tPan = ctx.createStereoPanner();
    const tGain = ctx.createGain();
    tGain.gain.value = 0;
    tOsc.connect(tFilter);
    tFilter.connect(tPan);
    tPan.connect(tGain);
    tGain.connect(master);
    tOsc.start();
    this.trafficOsc = tOsc;
    this.trafficFilter = tFilter;
    this.trafficPanner = tPan;
    this.trafficGain = tGain;

    // 8. Spatialized Sidewalk Pedestrian Footsteps / Urban Murmur
    const pSrc = ctx.createBufferSource();
    pSrc.buffer = noiseBuf;
    pSrc.loop = true;
    const pFilter = ctx.createBiquadFilter();
    pFilter.type = 'bandpass';
    pFilter.frequency.value = 920;
    pFilter.Q.value = 1.4;
    const pPan = ctx.createStereoPanner();
    const pGain = ctx.createGain();
    pGain.gain.value = 0;
    pSrc.connect(pFilter);
    pFilter.connect(pPan);
    pPan.connect(pGain);
    pGain.connect(master);
    pSrc.start();
    this.pedPanner = pPan;
    this.pedGain = pGain;

    // 9. Harbor Ocean Surf Ambience
    const hSrc = ctx.createBufferSource();
    hSrc.buffer = noiseBuf;
    hSrc.loop = true;
    const hFilter = ctx.createBiquadFilter();
    hFilter.type = 'lowpass';
    hFilter.frequency.value = 420;
    const hGain = ctx.createGain();
    hGain.gain.value = 0;
    hSrc.connect(hFilter);
    hFilter.connect(hGain);
    hGain.connect(master);
    hSrc.start();
    this.harborGain = hGain;

    this.loadSampleBuffers();
  }

  private async loadSampleBuffers(): Promise<void> {
    if (this.buffersLoading || !this.ctx || !this.masterGain) return;
    this.buffersLoading = true;

    const files: Record<string, string> = {
      rpm0: '/assets/audio/engine_rpm_0.wav',
      rpm1: '/assets/audio/engine_rpm_1.wav',
      rpm2: '/assets/audio/engine_rpm_2.wav',
      rpm3: '/assets/audio/engine_rpm_3.wav',
      rpm4: '/assets/audio/engine_rpm_4.wav',
      rpm5: '/assets/audio/engine_rpm_5.wav',
      startUp: '/assets/audio/car_start_up.ogg',
      horn: '/assets/audio/car_horn.ogg',
      handbrake: '/assets/audio/car_handbrake.ogg',
      tireScreech: '/assets/audio/tire_screech_loop.wav',
      crash: '/assets/audio/crash_impact.ogg',
      storm: '/assets/audio/storm_ambience.ogg',
    };

    await Promise.all(
      Object.entries(files).map(async ([key, url]) => {
        try {
          const resp = await fetch(url);
          if (!resp.ok) return;
          const arr = await resp.arrayBuffer();
          if (!this.ctx) return;
          this.buffers[key] = await this.ctx.decodeAudioData(arr);
        } catch {
          // Graceful fallback to procedural Web Audio synthesis
        }
      })
    );

    if (!this.ctx || !this.masterGain) return;

    // Build 6-band crossfading RPM engine loop synthesizer
    if (this.rpmLayers.length === 0) {
      const keys = ['rpm0', 'rpm1', 'rpm2', 'rpm3', 'rpm4', 'rpm5'];
      keys.forEach((k, idx) => {
        const buf = this.buffers[k];
        if (!buf || !this.ctx || !this.masterGain) return;
        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        src.loop = true;
        const g = this.ctx.createGain();
        g.gain.value = 0;
        src.connect(g);
        g.connect(this.masterGain);
        src.start();
        this.rpmLayers.push({ src, gain: g, center: idx / (keys.length - 1) });
      });
    }

    if (this.buffers.tireScreech && !this.driftSampleGain) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.buffers.tireScreech;
      src.loop = true;
      const g = this.ctx.createGain();
      g.gain.value = 0;
      src.connect(g);
      g.connect(this.masterGain);
      src.start();
      this.driftSampleGain = g;
    }

    if (this.buffers.storm && !this.stormSampleGain) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.buffers.storm;
      src.loop = true;
      const g = this.ctx.createGain();
      g.gain.value = 0;
      src.connect(g);
      g.connect(this.masterGain);
      src.start();
      this.stormSampleGain = g;
    }
  }

  setVolume(vol: number): void {
    this.masterVolume = Math.max(0, Math.min(1, vol));
    if (this.masterGain && this.ctx && !this.muted) {
      this.masterGain.gain.setTargetAtTime(this.masterVolume, this.ctx.currentTime, 0.04);
    }
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        this.muted ? 0 : this.masterVolume,
        this.ctx.currentTime,
        0.05
      );
    }
    return this.muted;
  }

  playIgnition(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    if (this.buffers.startUp) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.buffers.startUp;
      const g = this.ctx.createGain();
      g.gain.value = 0.5;
      src.connect(g);
      g.connect(this.masterGain);
      src.start();
    }
  }

  playHandbrakeLatch(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    if (this.buffers.handbrake) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.buffers.handbrake;
      const g = this.ctx.createGain();
      g.gain.value = 0.35;
      src.connect(g);
      g.connect(this.masterGain);
      src.start();
    }
  }

  playTurboBlowOff(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const bufLen = Math.floor(this.ctx.sampleRate * 0.18);
    const buf = this.ctx.createBuffer(1, bufLen, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < bufLen; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / bufLen);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.setValueAtTime(3400, now);
    filt.frequency.exponentialRampToValueAtTime(1400, now + 0.18);
    filt.Q.value = 2.6;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    src.connect(filt);
    filt.connect(g);
    g.connect(this.masterGain);
    src.start(now);
  }

  playHorn(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    if (this.buffers.horn) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.buffers.horn;
      const g = this.ctx.createGain();
      g.gain.value = 0.58;
      src.connect(g);
      g.connect(this.masterGain);
      src.start();
      return;
    }
    for (const freq of [392, 494]) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = freq;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.14, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.36);
    }
  }

  update(
    time: number,
    inCar: boolean,
    speedAbs: number,
    rpm: number,
    gear: number,
    throttle: number,
    boosting: boolean,
    drifting: boolean,
    sirenActive: boolean,
    rainIntensity: number,
    cityProximity: number,
    handbrakeActive = false
  ): void {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const safeSpeed = Number.isFinite(speedAbs) ? speedAbs : 0;
    const safeRpm = Number.isFinite(rpm) ? rpm : 850;
    const safeThrottle = Number.isFinite(throttle) ? throttle : 0;
    const safeRain = Number.isFinite(rainIntensity) ? rainIntensity : 0;
    const safeCity = Number.isFinite(cityProximity) ? cityProximity : 0;
    const p = ENGINE_PROFILES[this.currentProfile];

    if (inCar && this.engineOsc1 && this.engineOsc2 && this.engineGain && this.engineFilter) {
      const rpmNorm = Math.max(0, Math.min(1, (safeRpm - 800) / 7600));
      const baseFreq = p.baseHz + rpmNorm * (p.maxHz - p.baseHz) + (boosting ? 32 : 0);
      this.safeTarget(this.engineOsc1.frequency, baseFreq, now, 0.035);
      this.safeTarget(this.engineOsc2.frequency, baseFreq * p.harmonicRatio, now, 0.035);
      this.safeTarget(
        this.engineFilter.frequency,
        p.filterBase + safeThrottle * p.filterSpan * 0.65 + rpmNorm * p.filterSpan * 0.5,
        now,
        0.045
      );
      this.safeTarget(
        this.engineGain.gain,
        p.oscGain * (0.75 + safeThrottle * 0.75 + (boosting ? 0.45 : 0)),
        now,
        0.045
      );

      // 6-band smooth Gaussian crossfade across engine_rpm_0..5.wav
      const bandLoad = 0.62 + safeThrottle * 0.58 + (boosting ? 0.25 : 0);
      for (const layer of this.rpmLayers) {
        const dist = rpmNorm - layer.center;
        const w = Math.exp(-(dist * dist) / (2 * 0.19 * 0.19));
        const rate = (0.78 + (rpmNorm - layer.center) * 0.55) * p.pitchScale * (boosting ? 1.1 : 1.0);
        this.safeTarget(layer.src.playbackRate, Math.max(0.45, Math.min(2.4, rate)), now, 0.045);
        this.safeTarget(layer.gain.gain, w * p.sampleGain * bandLoad, now, 0.045);
      }

      // Turbo spool whistle & blow-off valve on lift/shift
      if (this.turboOsc && this.turboGain) {
        const turboActive = p.turbo || boosting;
        if (turboActive) {
          this.safeTarget(this.turboOsc.frequency, 950 + rpmNorm * 2400 + (boosting ? 900 : 0), now, 0.06);
          this.safeTarget(this.turboGain.gain, (0.015 + safeThrottle * 0.028) * rpmNorm + (boosting ? 0.025 : 0), now, 0.06);
        } else {
          this.safeTarget(this.turboGain.gain, 0, now, 0.08);
        }
        if (turboActive && this.lastThrottle > 0.6 && safeThrottle < 0.15 && rpmNorm > 0.45) {
          this.playTurboBlowOff();
        }
      }

      if (gear !== this.lastGear && gear >= 1 && this.lastGear >= 1) {
        this.playGearShiftPop();
        if (p.turbo && safeThrottle > 0.4) this.playTurboBlowOff();
      }
      this.lastGear = gear;

      if (handbrakeActive && !this.wasHandbraking && safeSpeed > 8) {
        this.playHandbrakeLatch();
      }
      this.wasHandbraking = handbrakeActive;
    } else {
      this.safeTarget(this.engineGain?.gain, 0, now, 0.08);
      this.safeTarget(this.turboGain?.gain, 0, now, 0.08);
      for (const layer of this.rpmLayers) {
        this.safeTarget(layer.gain.gain, 0, now, 0.08);
      }
    }
    this.lastThrottle = safeThrottle;

    // Tire Screech (real sample when loaded, noise fallback otherwise)
    const screechTarget = inCar && drifting ? 0.32 : 0;
    if (this.driftSampleGain) {
      this.safeTarget(this.driftSampleGain.gain, screechTarget, now, 0.04);
      this.safeTarget(this.driftNoiseGain?.gain, 0, now, 0.04);
    } else if (this.driftNoiseGain) {
      this.safeTarget(this.driftNoiseGain.gain, screechTarget * 0.65, now, 0.04);
    }

    // Speed-dependent road & wind rush
    if (this.windGain) {
      const speedNorm = Math.min(1, safeSpeed / 75);
      this.safeTarget(this.windGain.gain, inCar ? speedNorm * speedNorm * 0.22 : 0.025, now, 0.08);
    }

    // Urban street traffic bed
    this.safeTarget(this.cityAmbGain?.gain, 0.035 + safeCity * 0.08, now, 0.2);

    // Rain / Storm ambience (real storm_ambience.ogg blended with pink-noise rain)
    this.safeTarget(this.rainGain?.gain, safeRain * 0.2, now, 0.15);
    this.safeTarget(this.stormSampleGain?.gain, safeRain * 0.24, now, 0.2);

    // Police Two-Tone Yelp / Wail Siren
    if (this.sirenOsc && this.sirenGain) {
      if (sirenActive) {
        const freq = 620 + Math.sin(time * 7.5) * 240;
        this.safeTarget(this.sirenOsc.frequency, freq, now, 0.03);
        this.safeTarget(this.sirenGain.gain, 0.09, now, 0.08);
      } else {
        this.safeTarget(this.sirenGain.gain, 0, now, 0.12);
      }
    }
  }

  updateSpatial(
    listenerX: number,
    listenerZ: number,
    listenerYaw: number,
    emitters: SpatialAudioEmitter[],
    time: number
  ): void {
    if (!this.ctx || this.ctx.state !== 'running' || this.muted) return;
    if (!Number.isFinite(listenerX) || !Number.isFinite(listenerZ)) return;
    const now = this.ctx.currentTime;

    const rightX = Math.cos(listenerYaw);
    const rightZ = -Math.sin(listenerYaw);

    let bestTrafficDist = 95;
    let bestTraffic: SpatialAudioEmitter | null = null;
    let bestPedDist = 36;
    let bestPed: SpatialAudioEmitter | null = null;
    let bestStorkDist = 95;

    for (const em of emitters) {
      const dx = em.x - listenerX;
      const dz = em.z - listenerZ;
      const d = Math.hypot(dx, dz);
      if (em.kind === 'traffic' || em.kind === 'siren') {
        if (d < bestTrafficDist) {
          bestTrafficDist = d;
          bestTraffic = em;
        }
      } else if (em.kind === 'pedestrian') {
        if (d < bestPedDist) {
          bestPedDist = d;
          bestPed = em;
        }
      } else if (em.kind === 'stork') {
        if (d < bestStorkDist) bestStorkDist = d;
      }
    }

    if (bestTraffic && this.trafficOsc && this.trafficFilter && this.trafficPanner && this.trafficGain) {
      const dx = bestTraffic.x - listenerX;
      const dz = bestTraffic.z - listenerZ;
      const inv = 1 / Math.max(1, bestTrafficDist);
      const pan = Math.max(-1, Math.min(1, (dx * rightX + dz * rightZ) * inv));
      const atten = Math.pow(Math.max(0, 1 - bestTrafficDist / 95), 1.5);
      const spd = bestTraffic.speed ?? 12;
      this.safeTarget(this.trafficPanner.pan, pan, now, 0.08);
      this.safeTarget(this.trafficOsc.frequency, 48 + Math.min(35, spd) * 2.2, now, 0.08);
      this.safeTarget(this.trafficFilter.frequency, 220 + Math.min(35, spd) * 14, now, 0.08);
      this.safeTarget(this.trafficGain.gain, atten * (0.045 + Math.min(1, spd / 25) * 0.07), now, 0.1);
    } else {
      this.safeTarget(this.trafficGain?.gain, 0, now, 0.15);
    }

    if (bestPed && this.pedPanner && this.pedGain) {
      const dx = bestPed.x - listenerX;
      const dz = bestPed.z - listenerZ;
      const inv = 1 / Math.max(1, bestPedDist);
      const pan = Math.max(-1, Math.min(1, (dx * rightX + dz * rightZ) * inv));
      const atten = Math.pow(Math.max(0, 1 - bestPedDist / 36), 1.5);
      const stepPulse = 0.55 + 0.45 * Math.abs(Math.sin(time * 5.2));
      this.safeTarget(this.pedPanner.pan, pan, now, 0.08);
      this.safeTarget(this.pedGain.gain, atten * stepPulse * 0.045, now, 0.08);
    } else {
      this.safeTarget(this.pedGain?.gain, 0, now, 0.15);
    }

    // Harbor ocean surf near east coastline
    const harborProx = Math.max(0, Math.min(1, (listenerX - 220) / 160));
    this.safeTarget(this.harborGain?.gain, harborProx * 0.085, now, 0.25);

    // Occasional gentle bird/stork call when near storks
    if (bestStorkDist < 75 && time - this.lastBirdTime > 4.2 && this.masterGain) {
      this.lastBirdTime = time;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1650 + Math.random() * 450, now);
      osc.frequency.exponentialRampToValueAtTime(1250, now + 0.14);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.018 * (1 - bestStorkDist / 85), now);
      g.gain.exponentialRampToValueAtTime(0.0005, now + 0.16);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.17);
    }
  }

  private playGearShiftPop(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(this.currentProfile === 'exotic_v8' ? 190 : 145, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.09);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  playCrash(intensity = 0.6): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const clamped = Math.max(0.15, Math.min(1, intensity));
    if (this.buffers.crash) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.buffers.crash;
      const g = this.ctx.createGain();
      g.gain.value = clamped * 0.68;
      src.connect(g);
      g.connect(this.masterGain);
      src.start();
      return;
    }
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(120, now);
    osc.frequency.exponentialRampToValueAtTime(30, now + 0.22);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(clamped * 0.35, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.25);
  }

  playPickup(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(980, now + 0.14);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.16, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.19);
  }

  private getNoiseBuffer(duration = 1.2): AudioBuffer | null {
    if (!this.ctx) return null;
    const len = Math.floor(this.ctx.sampleRate * duration);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return buf;
  }

  playPunch(heavy = false): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(heavy ? 165 : 210, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + (heavy ? 0.16 : 0.11));
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(heavy ? 0.42 : 0.28, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + (heavy ? 0.18 : 0.12));
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.19);

    const nBuf = this.getNoiseBuffer(0.09);
    if (nBuf) {
      const ns = this.ctx.createBufferSource();
      ns.buffer = nBuf;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(heavy ? 950 : 1400, now);
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(heavy ? 0.28 : 0.18, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
      ns.connect(bp);
      bp.connect(ng);
      ng.connect(this.masterGain);
      ns.start(now);
    }
  }

  playGunshot(kind: 'pistol' | 'smg' | 'rifle' | 'shotgun' | 'sniper' | 'rpg', distScale = 1.0): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const vol = Math.max(0.06, Math.min(1.0, distScale));
    const now = this.ctx.currentTime;

    const cfg =
      kind === 'shotgun'
        ? { f0: 210, f1: 38, dur: 0.36, cutoff: 1450, gain: 0.62, tail: 0.42 }
        : kind === 'sniper'
        ? { f0: 260, f1: 42, dur: 0.48, cutoff: 2600, gain: 0.66, tail: 0.56 }
        : kind === 'rifle'
        ? { f0: 225, f1: 48, dur: 0.24, cutoff: 2200, gain: 0.48, tail: 0.28 }
        : kind === 'smg'
        ? { f0: 280, f1: 72, dur: 0.14, cutoff: 2700, gain: 0.34, tail: 0.15 }
        : kind === 'rpg'
        ? { f0: 140, f1: 60, dur: 0.65, cutoff: 680, gain: 0.52, tail: 0.7 }
        : { f0: 250, f1: 62, dur: 0.2, cutoff: 2400, gain: 0.42, tail: 0.22 };

    // Supersonic crack / chamber punch
    const osc = this.ctx.createOscillator();
    osc.type = kind === 'rpg' ? 'sawtooth' : 'triangle';
    osc.frequency.setValueAtTime(cfg.f0, now);
    osc.frequency.exponentialRampToValueAtTime(cfg.f1, now + cfg.dur * 0.65);
    const og = this.ctx.createGain();
    og.gain.setValueAtTime(cfg.gain * 0.75 * vol, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + cfg.dur * 0.7);
    osc.connect(og);
    og.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + cfg.dur * 0.72);

    // Filtered noise gunshot tail + street echo
    const nBuf = this.getNoiseBuffer(cfg.tail);
    if (nBuf) {
      const ns = this.ctx.createBufferSource();
      ns.buffer = nBuf;
      const lp = this.ctx.createBiquadFilter();
      lp.type = kind === 'rpg' ? 'bandpass' : 'lowpass';
      lp.frequency.setValueAtTime(cfg.cutoff, now);
      lp.frequency.exponentialRampToValueAtTime(220, now + cfg.tail);
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(cfg.gain * vol, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + cfg.tail);
      ns.connect(lp);
      lp.connect(ng);
      ng.connect(this.masterGain);
      ns.start(now);
    }
  }

  playExplosion(intensity = 1.0): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const v = Math.max(0.2, Math.min(1.25, intensity));

    // Sub-bass shockwave boom
    const sub = this.ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(98, now);
    sub.frequency.exponentialRampToValueAtTime(22, now + 0.85);
    const sg = this.ctx.createGain();
    sg.gain.setValueAtTime(0.82 * v, now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 1.1);
    sub.connect(sg);
    sg.connect(this.masterGain);
    sub.start(now);
    sub.stop(now + 1.15);

    // Roaring fireball & tumbling debris tail
    const nBuf = this.getNoiseBuffer(1.65);
    if (nBuf) {
      const ns = this.ctx.createBufferSource();
      ns.buffer = nBuf;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(1650, now);
      lp.frequency.exponentialRampToValueAtTime(140, now + 1.55);
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.76 * v, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 1.6);
      ns.connect(lp);
      lp.connect(ng);
      ng.connect(this.masterGain);
      ns.start(now);
    }
  }
}
