import { TouchSteeringMode } from './settings';

export interface MobileDriveOutput {
  throttle: number; // 0..1
  brake: number; // 0..1
  steer: number; // -1..1 (+1 left, -1 right, matches physicsWorld convention)
  handbrake: boolean;
  boost: boolean;
  shiftUp: boolean;
  shiftDown: boolean;
  moveX: number; // on-foot -1..1 (+1 right, -1 left)
  moveZ: number; // on-foot -1..1 (+1 forward, -1 back)
  sprint: boolean;
  fireHeld: boolean;
}

export interface MobileControllerOptions {
  steeringMode: TouchSteeringMode;
  autoThrottle: boolean;
  hapticFeedback: boolean;
  steeringSensitivity: number;
}

export interface MobileContextState {
  inCar: boolean;
  canInteract: boolean;
  interactShortLabel: string;
  nitroPct: number;
  autoThrottle: boolean;
  steeringMode: TouchSteeringMode;
  isManualTransmission: boolean;
}

/**
 * Pure math: converts horizontal drag inside analog steering pad into steer in [-1..1].
 * Physics convention: +1 = steer LEFT (deltaX < 0), -1 = steer RIGHT (deltaX > 0).
 */
export function computeAnalogSteerFromDrag(
  deltaX: number,
  halfWidth: number,
  deadzone = 0.08
): { steer: number; normalizedOffset: number } {
  const safeHalf = Math.max(24, halfWidth);
  const norm = Math.max(-1, Math.min(1, deltaX / safeHalf));
  const abs = Math.abs(norm);
  if (abs <= deadzone) return { steer: 0, normalizedOffset: 0 };
  const scaled = (abs - deadzone) / (1 - deadzone);
  const shaped = Math.pow(scaled, 1.12);
  const signedScreen = (deltaX >= 0 ? 1 : -1) * shaped; // +1 right, -1 left
  // Invert for physics convention (+1 left, -1 right)
  return {
    steer: Math.max(-1, Math.min(1, -signedScreen)),
    normalizedOffset: signedScreen,
  };
}

/**
 * Pure math: converts 2D thumb drag inside an on-foot virtual joystick into
 * movement vector (+1 right, +1 forward) plus clamped visual knob offset.
 */
export function computeJoystickVector(
  deltaX: number,
  deltaY: number,
  maxRadius: number,
  deadzone = 0.14
): { moveX: number; moveZ: number; knobX: number; knobY: number } {
  const r = Math.max(24, maxRadius);
  const dist = Math.hypot(deltaX, deltaY);
  if (dist < 0.001) return { moveX: 0, moveZ: 0, knobX: 0, knobY: 0 };
  const clampedDist = Math.min(r, dist);
  const knobX = (deltaX / dist) * clampedDist;
  const knobY = (deltaY / dist) * clampedDist;
  const mag = clampedDist / r;
  if (mag <= deadzone) return { moveX: 0, moveZ: 0, knobX, knobY };
  const scaledMag = (mag - deadzone) / (1 - deadzone);
  const shaped = Math.pow(scaledMag, 1.08);
  const nx = knobX / r;
  const ny = knobY / r;
  return {
    moveX: Math.max(-1, Math.min(1, nx * shaped)),
    moveZ: Math.max(-1, Math.min(1, (-ny) * shaped)), // drag UP (negative dy) => +1 forward
    knobX,
    knobY,
  };
}

/**
 * Pure evaluator combining multi-touch state into deterministic driving / on-foot input.
 */
export function resolveMobileDriveOutput(
  state: {
    gasPressed: boolean;
    brakePressed: boolean;
    handbrakePressed: boolean;
    boostPressed: boolean;
    sprintPressed: boolean;
    firePressed?: boolean;
    steerPadValue: number; // -1..1 (+1 left, -1 right)
    steerLeftHold: number; // 0..1
    steerRightHold: number; // 0..1
    joyMoveX: number; // -1..1 (+1 right)
    joyMoveZ: number; // -1..1 (+1 forward)
    pendingShiftUp: boolean;
    pendingShiftDown: boolean;
  },
  opts: {
    enabled: boolean;
    inCar: boolean;
    steeringMode: TouchSteeringMode;
    autoThrottle: boolean;
    steeringSensitivity: number;
  }
): MobileDriveOutput {
  if (!opts.enabled) {
    return {
      throttle: 0,
      brake: 0,
      steer: 0,
      handbrake: false,
      boost: false,
      shiftUp: false,
      shiftDown: false,
      moveX: 0,
      moveZ: 0,
      sprint: false,
      fireHeld: false,
    };
  }

  if (!opts.inCar) {
    // On foot: left joystick drives moveX/moveZ, RUN sprints, FIRE fires weapon/melee
    return {
      throttle: 0,
      brake: 0,
      steer: 0,
      handbrake: false,
      boost: false,
      shiftUp: false,
      shiftDown: false,
      moveX: state.joyMoveX,
      moveZ: state.joyMoveZ,
      sprint: state.sprintPressed || state.boostPressed,
      fireHeld: state.firePressed ?? false,
    };
  }

  // In vehicle
  let steer = 0;
  if (opts.steeringMode === 'wheel') {
    steer = state.steerPadValue;
  } else {
    steer = state.steerLeftHold - state.steerRightHold;
  }
  steer = Math.max(-1, Math.min(1, steer * opts.steeringSensitivity));

  let throttle = state.gasPressed ? 1 : 0;
  const brake = state.brakePressed ? 1 : 0;

  if (opts.autoThrottle) {
    if (brake > 0.05) {
      // Braking overrides auto-throttle cleanly
      throttle = 0;
    } else if (state.handbrakePressed) {
      // Keep light throttle during drift if manually pressing gas, otherwise gentle cruise
      throttle = state.gasPressed ? 1 : 0.42;
    } else {
      // Smooth full auto-cruise throttle
      throttle = Math.max(throttle, 0.92);
    }
  }

  return {
    throttle,
    brake,
    steer,
    handbrake: state.handbrakePressed,
    boost: state.boostPressed,
    shiftUp: state.pendingShiftUp,
    shiftDown: state.pendingShiftDown,
    moveX: -steer,
    moveZ: throttle - brake,
    sprint: state.boostPressed,
    fireHeld: false,
  };
}

export function triggerHaptic(
  pattern: number | number[],
  enabled: boolean
): void {
  if (!enabled) return;
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern);
    }
  } catch {
    // Silently ignore unsupported / blocked vibration API
  }
}

/**
 * Multi-pointer mobile touch controller.
 * Tracks individual pointerIds per button/pad so 3-finger driving (steer + gas + drift/nitro)
 * and canvas camera orbiting work reliably on iOS Safari & Android Chrome without dropped inputs.
 */
export class MobileTouchController {
  private gasPointers = new Set<number>();
  private brakePointers = new Set<number>();
  private handbrakePointers = new Set<number>();
  private boostPointers = new Set<number>();
  private sprintPointers = new Set<number>();
  private firePointers = new Set<number>();
  private leftPointers = new Set<number>();
  private rightPointers = new Set<number>();

  private steerPadPointerId: number | null = null;
  private steerPadValue = 0;
  private steerPadNormOffset = 0;

  private joyPointerId: number | null = null;
  private joyCenterX = 0;
  private joyCenterY = 0;
  private joyMoveX = 0;
  private joyMoveZ = 0;

  private steerLeftRamp = 0;
  private steerRightRamp = 0;
  private shiftUpQueued = false;
  private shiftDownQueued = false;

  private enabled = false;
  private inCar = true;
  private steeringMode: TouchSteeringMode = 'wheel';
  private autoThrottle = false;
  private hapticFeedback = true;
  private steeringSensitivity = 1.0;

  private nitroPct = 100;
  private lastFrameTimeMs = 0;

  private root: ParentNode | null = null;
  private cleanupFns: (() => void)[] = [];

  private onAction: (action: 'interact' | 'camera' | 'reset' | 'lights' | 'horn' | 'map' | 'garage' | 'career' | 'pause' | 'toggleAutoThrottle' | 'fire' | 'cycleWeapon' | 'jump' | 'reload') => void;
  private onStateFeedback?: (control: string, active: boolean) => void;

  constructor(
    onAction: MobileTouchController['onAction'],
    onStateFeedback?: MobileTouchController['onStateFeedback']
  ) {
    this.onAction = onAction;
    this.onStateFeedback = onStateFeedback;
  }

  public get isEnabled(): boolean {
    return this.enabled;
  }

  public configure(opts: Partial<MobileControllerOptions & { enabled: boolean; inCar: boolean }>): void {
    if (typeof opts.enabled === 'boolean') {
      this.enabled = opts.enabled;
      if (!opts.enabled) this.clearAll();
    }
    if (typeof opts.inCar === 'boolean') {
      if (this.inCar !== opts.inCar) {
        this.inCar = opts.inCar;
        this.clearAll();
      }
    }
    if (opts.steeringMode) this.steeringMode = opts.steeringMode;
    if (typeof opts.autoThrottle === 'boolean') this.autoThrottle = opts.autoThrottle;
    if (typeof opts.hapticFeedback === 'boolean') this.hapticFeedback = opts.hapticFeedback;
    if (typeof opts.steeringSensitivity === 'number') this.steeringSensitivity = opts.steeringSensitivity;
  }

  public queueShift(dir: 'up' | 'down'): void {
    if (dir === 'up') this.shiftUpQueued = true;
    else this.shiftDownQueued = true;
  }

  public clearAll(): void {
    this.gasPointers.clear();
    this.brakePointers.clear();
    this.handbrakePointers.clear();
    this.boostPointers.clear();
    this.sprintPointers.clear();
    this.firePointers.clear();
    this.leftPointers.clear();
    this.rightPointers.clear();
    this.steerPadPointerId = null;
    this.steerPadValue = 0;
    this.steerPadNormOffset = 0;
    this.joyPointerId = null;
    this.joyMoveX = 0;
    this.joyMoveZ = 0;
    this.steerLeftRamp = 0;
    this.steerRightRamp = 0;
    this.shiftUpQueued = false;
    this.shiftDownQueued = false;

    if (this.root) {
      this.root.querySelectorAll('.t-btn.pressed, .steer-pad.pressed, .move-joy.pressed').forEach((el) => {
        el.classList.remove('pressed');
      });
      const pad = this.root.querySelector<HTMLElement>('#touch-steer-pad');
      pad?.style.setProperty('--knob-x', '0px');
      const joy = this.root.querySelector<HTMLElement>('#touch-move-joy');
      joy?.style.setProperty('--joy-x', '0px');
      joy?.style.setProperty('--joy-y', '0px');
    }
  }

  public setTouchInputPatch(patch: {
    throttle?: number;
    brake?: number;
    steer?: number;
    handbrake?: boolean;
    boost?: boolean;
    moveX?: number;
    moveZ?: number;
    sprint?: boolean;
    fire?: boolean;
  }): void {
    if (typeof patch.throttle === 'number') {
      if (patch.throttle > 0.1) this.gasPointers.add(-1);
      else this.gasPointers.delete(-1);
    }
    if (typeof patch.brake === 'number') {
      if (patch.brake > 0.1) this.brakePointers.add(-1);
      else this.brakePointers.delete(-1);
    }
    if (typeof patch.steer === 'number') {
      this.steerPadValue = Math.max(-1, Math.min(1, patch.steer));
    }
    if (typeof patch.handbrake === 'boolean') {
      if (patch.handbrake) this.handbrakePointers.add(-1);
      else this.handbrakePointers.delete(-1);
    }
    if (typeof patch.boost === 'boolean') {
      if (patch.boost) this.boostPointers.add(-1);
      else this.boostPointers.delete(-1);
    }
    if (typeof patch.moveX === 'number') this.joyMoveX = Math.max(-1, Math.min(1, patch.moveX));
    if (typeof patch.moveZ === 'number') this.joyMoveZ = Math.max(-1, Math.min(1, patch.moveZ));
    if (typeof patch.sprint === 'boolean') {
      if (patch.sprint) this.sprintPointers.add(-1);
      else this.sprintPointers.delete(-1);
    }
    if (typeof patch.fire === 'boolean') {
      if (patch.fire) this.firePointers.add(-1);
      else this.firePointers.delete(-1);
    }
  }

  public bindDom(root: ParentNode): void {
    this.detachDom();
    this.root = root;

    const bindHoldButton = (id: string, set: Set<number>, controlName: string) => {
      const el = root.querySelector<HTMLElement>(`#${id}`);
      if (!el) return;
      const down = (e: PointerEvent) => {
        if (!this.enabled) return;
        e.preventDefault();
        e.stopPropagation();
        this.captureSafe(el, e.pointerId);
        const wasEmpty = set.size === 0;
        set.add(e.pointerId);
        el.classList.add('pressed');
        if (wasEmpty) {
          triggerHaptic(8, this.hapticFeedback);
          this.onStateFeedback?.(controlName, true);
        }
      };
      const up = (e: PointerEvent) => {
        if (!set.has(e.pointerId)) return;
        e.preventDefault();
        set.delete(e.pointerId);
        if (set.size === 0) {
          el.classList.remove('pressed');
          this.onStateFeedback?.(controlName, false);
        }
      };
      el.addEventListener('pointerdown', down);
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
      el.addEventListener('lostpointercapture', up);
      this.cleanupFns.push(() => {
        el.removeEventListener('pointerdown', down);
        el.removeEventListener('pointerup', up);
        el.removeEventListener('pointercancel', up);
        el.removeEventListener('lostpointercapture', up);
      });
    };

    // Classic arrow steering buttons
    bindHoldButton('touch-left', this.leftPointers, 'steerLeft');
    bindHoldButton('touch-right', this.rightPointers, 'steerRight');

    // Driving pedals
    bindHoldButton('touch-gas', this.gasPointers, 'gas');
    bindHoldButton('touch-brake', this.brakePointers, 'brake');
    bindHoldButton('touch-handbrake', this.handbrakePointers, 'handbrake');
    bindHoldButton('touch-nitro', this.boostPointers, 'nitro');
    bindHoldButton('touch-shift-up', this.shiftUpDummySet, 'shiftUp');
    bindHoldButton('touch-shift-down', this.shiftDownDummySet, 'shiftDown');

    // On-foot sprint & combat buttons
    bindHoldButton('touch-sprint', this.sprintPointers, 'sprint');
    bindHoldButton('touch-fire', this.firePointers, 'fire');

    // Dedicated shift clicks for reliable single-tap shifting
    const bindTap = (id: string, cb: () => void) => {
      const el = root.querySelector<HTMLElement>(`#${id}`);
      if (!el) return;
      const handler = (e: Event) => {
        e.preventDefault();
        e.stopPropagation();
        triggerHaptic(10, this.hapticFeedback);
        cb();
      };
      el.addEventListener('pointerdown', handler);
      this.cleanupFns.push(() => el.removeEventListener('pointerdown', handler));
    };

    bindTap('touch-shift-up', () => this.queueShift('up'));
    bindTap('touch-shift-down', () => this.queueShift('down'));
    bindTap('touch-interact', () => this.onAction('interact'));
    bindTap('touch-interact-foot', () => this.onAction('interact'));
    bindTap('touch-cam', () => this.onAction('camera'));
    bindTap('touch-reset', () => this.onAction('reset'));
    bindTap('touch-lights', () => this.onAction('lights'));
    bindTap('touch-horn', () => this.onAction('horn'));
    bindTap('touch-autogas', () => this.onAction('toggleAutoThrottle'));
    bindTap('touch-fire', () => this.onAction('fire'));
    bindTap('touch-weapon-cycle', () => this.onAction('cycleWeapon'));
    bindTap('touch-jump', () => this.onAction('jump'));
    bindTap('touch-reload', () => this.onAction('reload'));

    // Analog Steering Wheel / Pad
    const padEl = root.querySelector<HTMLElement>('#touch-steer-pad');
    if (padEl) {
      const updatePadFromEvent = (e: PointerEvent, rect: DOMRect, isDown: boolean) => {
        const halfW = Math.max(34, rect.width * 0.42);
        const centerX = rect.left + rect.width * 0.5;
        let deltaX = e.clientX - centerX;
        if (isDown && Math.abs(deltaX) < 10) {
          // Tapped dead center — keep neutral until slid
          deltaX = 0;
        }
        const res = computeAnalogSteerFromDrag(deltaX, halfW, 0.08);
        this.steerPadValue = res.steer;
        this.steerPadNormOffset = res.normalizedOffset;
        const maxPx = rect.width * 0.31;
        padEl.style.setProperty('--knob-x', `${Math.round(res.normalizedOffset * maxPx)}px`);
      };

      const padDown = (e: PointerEvent) => {
        if (!this.enabled || !this.inCar) return;
        if (this.steerPadPointerId !== null && this.steerPadPointerId !== e.pointerId) return;
        e.preventDefault();
        e.stopPropagation();
        this.captureSafe(padEl, e.pointerId);
        this.steerPadPointerId = e.pointerId;
        padEl.classList.add('pressed');
        triggerHaptic(8, this.hapticFeedback);
        updatePadFromEvent(e, padEl.getBoundingClientRect(), true);
      };
      const padMove = (e: PointerEvent) => {
        if (this.steerPadPointerId !== e.pointerId) return;
        e.preventDefault();
        updatePadFromEvent(e, padEl.getBoundingClientRect(), false);
      };
      const padUp = (e: PointerEvent) => {
        if (this.steerPadPointerId !== e.pointerId) return;
        e.preventDefault();
        this.steerPadPointerId = null;
        this.steerPadValue = 0;
        this.steerPadNormOffset = 0;
        padEl.classList.remove('pressed');
        padEl.style.setProperty('--knob-x', '0px');
      };

      padEl.addEventListener('pointerdown', padDown);
      window.addEventListener('pointermove', padMove, { passive: false });
      window.addEventListener('pointerup', padUp);
      padEl.addEventListener('pointercancel', padUp);
      padEl.addEventListener('lostpointercapture', padUp);
      this.cleanupFns.push(() => {
        padEl.removeEventListener('pointerdown', padDown);
        window.removeEventListener('pointermove', padMove);
        window.removeEventListener('pointerup', padUp);
        padEl.removeEventListener('pointercancel', padUp);
        padEl.removeEventListener('lostpointercapture', padUp);
      });
    }

    // 360° On-Foot Virtual Joystick
    const joyEl = root.querySelector<HTMLElement>('#touch-move-joy');
    if (joyEl) {
      const joyDown = (e: PointerEvent) => {
        if (!this.enabled || this.inCar) return;
        if (this.joyPointerId !== null && this.joyPointerId !== e.pointerId) return;
        e.preventDefault();
        e.stopPropagation();
        this.captureSafe(joyEl, e.pointerId);
        const rect = joyEl.getBoundingClientRect();
        this.joyCenterX = rect.left + rect.width * 0.5;
        this.joyCenterY = rect.top + rect.height * 0.5;
        this.joyPointerId = e.pointerId;
        joyEl.classList.add('pressed');
        triggerHaptic(8, this.hapticFeedback);
        const res = computeJoystickVector(e.clientX - this.joyCenterX, e.clientY - this.joyCenterY, rect.width * 0.38);
        this.joyMoveX = res.moveX;
        this.joyMoveZ = res.moveZ;
        joyEl.style.setProperty('--joy-x', `${Math.round(res.knobX)}px`);
        joyEl.style.setProperty('--joy-y', `${Math.round(res.knobY)}px`);
      };
      const joyMove = (e: PointerEvent) => {
        if (this.joyPointerId !== e.pointerId) return;
        e.preventDefault();
        const rect = joyEl.getBoundingClientRect();
        const res = computeJoystickVector(e.clientX - this.joyCenterX, e.clientY - this.joyCenterY, rect.width * 0.38);
        this.joyMoveX = res.moveX;
        this.joyMoveZ = res.moveZ;
        joyEl.style.setProperty('--joy-x', `${Math.round(res.knobX)}px`);
        joyEl.style.setProperty('--joy-y', `${Math.round(res.knobY)}px`);
      };
      const joyUp = (e: PointerEvent) => {
        if (this.joyPointerId !== e.pointerId) return;
        e.preventDefault();
        this.joyPointerId = null;
        this.joyMoveX = 0;
        this.joyMoveZ = 0;
        joyEl.classList.remove('pressed');
        joyEl.style.setProperty('--joy-x', '0px');
        joyEl.style.setProperty('--joy-y', '0px');
      };

      joyEl.addEventListener('pointerdown', joyDown);
      window.addEventListener('pointermove', joyMove, { passive: false });
      window.addEventListener('pointerup', joyUp);
      joyEl.addEventListener('pointercancel', joyUp);
      joyEl.addEventListener('lostpointercapture', joyUp);
      this.cleanupFns.push(() => {
        joyEl.removeEventListener('pointerdown', joyDown);
        window.removeEventListener('pointermove', joyMove);
        window.removeEventListener('pointerup', joyUp);
        joyEl.removeEventListener('pointercancel', joyUp);
        joyEl.removeEventListener('lostpointercapture', joyUp);
      });
    }

    const preventCtxMenu = (e: Event) => {
      if (this.enabled) e.preventDefault();
    };
    const tc = root.querySelector('#touch-controls');
    tc?.addEventListener('contextmenu', preventCtxMenu);
    this.cleanupFns.push(() => tc?.removeEventListener('contextmenu', preventCtxMenu));
  }

  // Dummy sets for shift buttons (handled by bindTap)
  private shiftUpDummySet = new Set<number>();
  private shiftDownDummySet = new Set<number>();

  private captureSafe(el: HTMLElement, pointerId: number): void {
    try {
      if (typeof el.setPointerCapture === 'function') {
        el.setPointerCapture(pointerId);
      }
    } catch {
      // ignore if pointer cannot be captured
    }
  }

  public updateContextDom(state: MobileContextState): void {
    this.inCar = state.inCar;
    this.autoThrottle = state.autoThrottle;
    this.steeringMode = state.steeringMode;
    this.nitroPct = state.nitroPct;
    if (!this.root) return;

    const tc = this.root.querySelector<HTMLElement>('#touch-controls');
    if (tc) {
      tc.classList.toggle('on-foot', !state.inCar);
      tc.classList.toggle('mode-wheel', state.steeringMode === 'wheel');
      tc.classList.toggle('mode-buttons', state.steeringMode === 'buttons');
      tc.classList.toggle('auto-gas-on', state.autoThrottle && state.inCar);
      tc.classList.toggle('manual-trans', state.isManualTransmission && state.inCar);
    }

    const interactBtn = this.root.querySelector<HTMLElement>('#touch-interact');
    const interactLbl = this.root.querySelector<HTMLElement>('#touch-interact-label');
    const interactFootBtn = this.root.querySelector<HTMLElement>('#touch-interact-foot');
    const interactFootLbl = this.root.querySelector<HTMLElement>('#touch-interact-foot-label');
    if (interactBtn) {
      interactBtn.classList.toggle('ready', state.canInteract);
    }
    if (interactFootBtn) {
      interactFootBtn.classList.toggle('ready', state.canInteract);
    }
    if (interactLbl) {
      interactLbl.textContent = state.interactShortLabel;
    }
    if (interactFootLbl) {
      interactFootLbl.textContent = state.interactShortLabel === 'EXIT' ? 'ENTER' : state.interactShortLabel;
    }

    const autoGasBtn = this.root.querySelector<HTMLElement>('#touch-autogas');
    if (autoGasBtn) {
      autoGasBtn.classList.toggle('active', state.autoThrottle);
      autoGasBtn.setAttribute('aria-pressed', state.autoThrottle ? 'true' : 'false');
    }

    const nitroBtn = this.root.querySelector<HTMLElement>('#touch-nitro');
    if (nitroBtn) {
      nitroBtn.style.setProperty('--nitro-pct', `${Math.max(0, Math.min(100, Math.round(state.nitroPct)))}%`);
      nitroBtn.classList.toggle('empty', state.nitroPct < 4);
    }
  }

  public poll(nowMs: number): MobileDriveOutput {
    const dt = this.lastFrameTimeMs > 0 ? Math.min(0.05, Math.max(0.001, (nowMs - this.lastFrameTimeMs) * 0.001)) : 0.016;
    this.lastFrameTimeMs = nowMs;

    // Smooth progressive ramp for arrow button steering
    const targetL = this.leftPointers.size > 0 ? 1 : 0;
    const targetR = this.rightPointers.size > 0 ? 1 : 0;
    this.steerLeftRamp =
      targetL > this.steerLeftRamp
        ? Math.min(1, this.steerLeftRamp + dt * 7.5)
        : Math.max(0, this.steerLeftRamp - dt * 14.0);
    this.steerRightRamp =
      targetR > this.steerRightRamp
        ? Math.min(1, this.steerRightRamp + dt * 7.5)
        : Math.max(0, this.steerRightRamp - dt * 14.0);

    const pendingShiftUp = this.shiftUpQueued;
    const pendingShiftDown = this.shiftDownQueued;
    this.shiftUpQueued = false;
    this.shiftDownQueued = false;

    return resolveMobileDriveOutput(
      {
        gasPressed: this.gasPointers.size > 0,
        brakePressed: this.brakePointers.size > 0,
        handbrakePressed: this.handbrakePointers.size > 0,
        boostPressed: this.boostPointers.size > 0,
        sprintPressed: this.sprintPointers.size > 0,
        firePressed: this.firePointers.size > 0,
        steerPadValue: this.steerPadValue,
        steerLeftHold: this.steerLeftRamp,
        steerRightHold: this.steerRightRamp,
        joyMoveX: this.joyMoveX,
        joyMoveZ: this.joyMoveZ,
        pendingShiftUp,
        pendingShiftDown,
      },
      {
        enabled: this.enabled,
        inCar: this.inCar,
        steeringMode: this.steeringMode,
        autoThrottle: this.autoThrottle,
        steeringSensitivity: this.steeringSensitivity,
      }
    );
  }

  public detachDom(): void {
    for (const fn of this.cleanupFns) fn();
    this.cleanupFns = [];
    this.root = null;
  }
}
