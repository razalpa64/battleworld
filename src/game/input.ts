import {
  MobileContextState,
  MobileDriveOutput,
  MobileTouchController,
  triggerHaptic,
} from './mobileControls';
import { TouchSteeringMode } from './settings';

export interface DrivingInputState {
  throttle: number; // 0..1
  brake: number; // 0..1 (S / Down / LT)
  steer: number; // -1..1 (+1 = left, -1 = right, matches vehicle physics convention)
  handbrake: boolean;
  boost: boolean;
  shiftUp: boolean;
  shiftDown: boolean;
  interact: boolean; // E ALWAYS works cleanly (exit/enter car, interact with stations/events)
  horn: boolean;
  resetVehicle: boolean;
  toggleCamera: boolean;
  toggleMap: boolean;
  togglePause: boolean;
  toggleDebug: boolean;
  toggleLights: boolean;
  indicatorLeft: boolean;
  indicatorRight: boolean;
  moveX: number; // on-foot (-1..1, +1 = screen right)
  moveZ: number; // on-foot (-1..1, +1 = screen forward)
  sprint: boolean;
  // Full GTA-style On-Foot & Weapons Combat inputs
  jump: boolean;
  fireWeapon: boolean; // left click / F / mobile FIRE / gamepad RT
  fireWeaponJustPressed: boolean;
  aimWeapon: boolean; // right click / Q / mobile AIM
  reloadWeapon: boolean; // R on foot
  weaponSlot: number | null; // 1..7 pressed on keyboard
  cycleWeaponDelta: number; // +1 / -1 from mouse wheel or mobile WEAPON button
  cycleOutfit: boolean; // O key on foot
  // Anime Action RPG & Hand-to-Hand Combat inputs
  meleeLightPressed: boolean;
  meleeLightHeld: boolean;
  meleeHeavyPressed: boolean;
  meleeSpecialPressed: boolean;
  dodgePressed: boolean;
  blockHeld: boolean;
  toggleLockOn: boolean;
  togglePointerLock: boolean;
  usingGamepad: boolean;
  usingTouch: boolean;
}

export interface TouchInputState {
  throttle: number;
  brake: number;
  steer: number; // +1 left, -1 right
  handbrake: boolean;
  boost: boolean;
  moveX?: number;
  moveZ?: number;
  sprint?: boolean;
  fire?: boolean;
  aim?: boolean;
}

export type ActionCallback = (
  action: 'pause' | 'camera' | 'reset' | 'map' | 'debug' | 'interact' | 'lights' | 'horn' | 'garage' | 'career' | 'save' | 'toggleAutoThrottle' | 'progression'
) => void;

function applyDeadzone(v: number, dz = 0.14): number {
  if (Math.abs(v) < dz) return 0;
  const sign = v > 0 ? 1 : -1;
  return sign * Math.pow((Math.abs(v) - dz) / (1 - dz), 1.35);
}

export class InputManager {
  private keys = new Set<string>();
  private pressedOnce = new Set<string>();
  private mobileCtrl: MobileTouchController;
  private prevGamepadButtons: boolean[] = [];
  private pendingShiftUp = false;
  private pendingShiftDown = false;
  private pendingFireClick = false;
  private pendingFireHold = false;
  private pendingRightAim = false;
  private pendingMeleeHeavy = false;
  private pendingMeleeSpecial = false;
  private pendingDodge = false;
  private pendingToggleLockOn = false;
  private pendingTogglePointerLock = false;
  private pendingWheelDelta = 0;
  private pendingMobileFire = false;
  private pendingMobileCycleWeapon = false;
  private pendingMobileJump = false;
  private pendingMobileReload = false;
  private pointerDownX = 0;
  private pointerDownY = 0;
  private pointerDownAt = 0;
  private pointerDragged = false;
  private pointerLocked = false;
  private meleeMode = false;
  private enabled = false;
  private touchWanted = false;
  private inCar = true;
  private actionHandler: ActionCallback | null = null;
  private onCameraDrag: ((dx: number, dy: number) => void) | null = null;
  private onFirstInteraction: (() => void) | null = null;
  private onTouchDetected: (() => void) | null = null;
  private canvasEl: HTMLElement | null = null;
  private cameraPointerId: number | null = null;
  private lastDragX = 0;
  private lastDragY = 0;
  private interacted = false;
  private touchSeenSession = false;
  private hapticEnabled = true;
  private isEditableTarget: (target: EventTarget | null) => boolean;

  constructor() {
    this.isEditableTarget = (target) => {
      if (!target || !(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
    };
    this.mobileCtrl = new MobileTouchController((action) => {
      if (action === 'interact') {
        this.pressedOnce.add('KeyE');
        this.actionHandler?.('interact');
      } else if (action === 'camera') {
        this.actionHandler?.('camera');
      } else if (action === 'reset') {
        this.actionHandler?.('reset');
      } else if (action === 'lights') {
        this.actionHandler?.('lights');
      } else if (action === 'horn') {
        this.actionHandler?.('horn');
      } else if (action === 'toggleAutoThrottle') {
        this.actionHandler?.('toggleAutoThrottle');
      } else if ((action as string) === 'fire') {
        this.pendingMobileFire = true;
        this.pendingFireClick = true;
      } else if ((action as string) === 'cycleWeapon') {
        this.pendingMobileCycleWeapon = true;
      } else if ((action as string) === 'jump') {
        this.pendingMobileJump = true;
      } else if ((action as string) === 'reload') {
        this.pendingMobileReload = true;
      } else if (action === 'map' || action === 'garage' || action === 'career' || action === 'pause') {
        this.actionHandler?.(action);
      }
    });
  }

  attach(onAction: ActionCallback, onTouchDetected?: () => void): void {
    this.actionHandler = onAction;
    this.onTouchDetected = onTouchDetected ?? null;
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.clearAll);
    window.addEventListener('pointerdown', this.handleGlobalInteract, { passive: true });
  }

  configureTouch(opts: {
    enabled: boolean;
    inCar: boolean;
    steeringMode: TouchSteeringMode;
    autoThrottle: boolean;
    hapticFeedback: boolean;
    steeringSensitivity: number;
  }): void {
    this.inCar = opts.inCar;
    this.touchWanted = opts.enabled;
    this.hapticEnabled = opts.hapticFeedback;
    this.mobileCtrl.configure({ ...opts, enabled: this.enabled && opts.enabled });
  }

  updateTouchContext(ctx: MobileContextState): void {
    this.mobileCtrl.updateContextDom(ctx);
  }

  triggerHapticPulse(pattern: number | number[]): void {
    triggerHaptic(pattern, this.hapticEnabled);
  }

  bindCanvasOrbit(
    canvas: HTMLElement,
    onDrag: (dx: number, dy: number) => void,
    onFirstInteraction: () => void
  ): void {
    this.canvasEl = canvas;
    this.onCameraDrag = onDrag;
    this.onFirstInteraction = onFirstInteraction;
    canvas.addEventListener('pointerdown', this.handlePointerDown);
    canvas.addEventListener('contextmenu', this.handleContextMenu);
    canvas.addEventListener('wheel', this.handleWheel, { passive: true });
    window.addEventListener('pointermove', this.handlePointerMove, { passive: true });
    window.addEventListener('pointerup', this.handlePointerUp, { passive: true });
    canvas.addEventListener('pointercancel', this.handlePointerUp, { passive: true });
    document.addEventListener('pointerlockchange', this.handlePointerLockChange);
  }

  public setMeleeMode(on: boolean): void {
    this.meleeMode = on;
  }

  public isPointerLocked(): boolean {
    return this.pointerLocked;
  }

  public togglePointerLock(): boolean {
    if (typeof document === 'undefined' || !this.canvasEl) return false;
    if (this.pointerLocked) {
      try {
        document.exitPointerLock?.();
      } catch {
        // ignore
      }
      this.pointerLocked = false;
      return false;
    }
    try {
      const res = this.canvasEl.requestPointerLock?.() as unknown as Promise<void> | undefined;
      if (res && typeof res.catch === 'function') res.catch(() => {});
      return true;
    } catch {
      return false;
    }
  }

  private handlePointerLockChange = (): void => {
    this.pointerLocked = typeof document !== 'undefined' && document.pointerLockElement === this.canvasEl;
  };

  bindTouchButtons(root: ParentNode): void {
    this.mobileCtrl.bindDom(root);
  }

  private handleContextMenu = (e: MouseEvent): void => {
    if (!this.inCar) e.preventDefault();
  };

  private handleWheel = (e: WheelEvent): void => {
    if (!this.enabled || this.inCar) return;
    if (Math.abs(e.deltaY) > 4) {
      this.pendingWheelDelta = e.deltaY > 0 ? 1 : -1;
    }
  };

  private handleGlobalInteract = (e: PointerEvent): void => {
    if (!this.interacted) {
      this.interacted = true;
      this.onFirstInteraction?.();
    }
    if (e.pointerType === 'touch' && !this.touchSeenSession) {
      this.touchSeenSession = true;
      this.onTouchDetected?.();
    }
  };

  private handlePointerDown = (e: PointerEvent): void => {
    this.handleGlobalInteract(e);
    if (!this.enabled) return;
    if (e.button === 2 && !this.inCar) {
      this.pendingRightAim = true;
      return;
    }
    if (this.pointerLocked && e.button === 0 && !this.inCar && e.pointerType === 'mouse') {
      if (e.shiftKey) {
        this.pendingMeleeHeavy = true;
      } else {
        this.pendingFireHold = true;
        this.pendingFireClick = true;
      }
      return;
    }
    // Non-pointer-locked desktop:
    // - Shift + LMB or Middle Click in melee triggers heavy attack
    // - Holding RMB + dragging aims camera freely WITHOUT firing a bullet!
    // - Plain LMB click (< 6px drag) fires cleanly on release; dragging LMB orbits camera WITHOUT accidental misfiring!
    if (e.button === 1 && !this.inCar) {
      e.preventDefault();
      if (this.meleeMode) {
        this.pendingMeleeHeavy = true;
      } else {
        this.pendingToggleLockOn = true;
      }
      return;
    }
    if (this.cameraPointerId !== null) return;
    this.cameraPointerId = e.pointerId;
    this.pointerDownX = e.clientX;
    this.pointerDownY = e.clientY;
    this.pointerDownAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this.pointerDragged = false;
    this.lastDragX = e.clientX;
    this.lastDragY = e.clientY;
    if (e.button === 0 && !this.inCar && e.pointerType === 'mouse') {
      if (e.shiftKey) {
        this.pendingMeleeHeavy = true;
      } else if (this.pendingRightAim) {
        // RMB held (Aiming) + LMB down = continuous accurate fire!
        this.pendingFireHold = true;
        this.pendingFireClick = true;
      } else {
        this.pendingFireClick = true;
      }
    }
    try {
      if (typeof this.canvasEl?.setPointerCapture === 'function') {
        this.canvasEl.setPointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (this.pointerLocked) {
      const dx = e.movementX || 0;
      const dy = e.movementY || 0;
      if (dx !== 0 || dy !== 0) this.onCameraDrag?.(dx, dy);
      return;
    }
    if (this.cameraPointerId === null || e.pointerId !== this.cameraPointerId) return;
    const dx = e.clientX - this.lastDragX;
    const dy = e.clientY - this.lastDragY;
    if (Math.hypot(e.clientX - this.pointerDownX, e.clientY - this.pointerDownY) > 6) {
      this.pointerDragged = true;
      // Dragging mouse to look around cancels accidental single click fire!
      if (!this.pendingRightAim) {
        this.pendingFireClick = false;
      }
    }
    this.lastDragX = e.clientX;
    this.lastDragY = e.clientY;
    this.onCameraDrag?.(dx, dy);
  };

  private handlePointerUp = (e: PointerEvent): void => {
    if (e.button === 2) {
      this.pendingRightAim = false;
    }
    if (e.button === 0) {
      this.pendingFireHold = false;
    }
    if (this.cameraPointerId !== null && e.pointerId === this.cameraPointerId) {
      this.cameraPointerId = null;
    }
    void this.pointerDownAt;
  };

  detach(): void {
    this.mobileCtrl.detachDom();
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.clearAll);
    window.removeEventListener('pointerdown', this.handleGlobalInteract);
    this.canvasEl?.removeEventListener('pointerdown', this.handlePointerDown);
    this.canvasEl?.removeEventListener('contextmenu', this.handleContextMenu);
    this.canvasEl?.removeEventListener('wheel', this.handleWheel);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    this.canvasEl?.removeEventListener('pointercancel', this.handlePointerUp);
    document.removeEventListener('pointerlockchange', this.handlePointerLockChange);
    this.clearAll();
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    this.mobileCtrl.configure({ enabled: on && this.touchWanted });
    if (!on) {
      this.keys.clear();
      this.pressedOnce.clear();
      this.pendingFireHold = false;
      this.pendingRightAim = false;
      this.clearTouch();
    }
  }

  setTouchInput(patch: Partial<TouchInputState>): void {
    this.mobileCtrl.setTouchInputPatch(patch);
  }

  clearTouch(): void {
    this.mobileCtrl.clearAll();
  }

  queueShift(dir: 'up' | 'down'): void {
    if (dir === 'up') this.pendingShiftUp = true;
    else this.pendingShiftDown = true;
  }

  clearAll = (): void => {
    this.keys.clear();
    this.pressedOnce.clear();
    this.pendingFireClick = false;
    this.pendingFireHold = false;
    this.pendingRightAim = false;
    this.pendingMeleeHeavy = false;
    this.pendingMeleeSpecial = false;
    this.pendingDodge = false;
    this.pendingToggleLockOn = false;
    this.pendingTogglePointerLock = false;
    this.pendingWheelDelta = 0;
    this.pendingMobileFire = false;
    this.pendingMobileCycleWeapon = false;
    this.pendingMobileJump = false;
    this.pendingMobileReload = false;
    this.clearTouch();
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (this.isEditableTarget(e.target)) return;
    const code = e.code;

    if (!e.repeat) {
      if (code === 'F3' || code === 'F4') {
        e.preventDefault();
        this.actionHandler?.('debug');
        return;
      }
      if (code === 'Escape' || code === 'KeyP') {
        this.actionHandler?.('pause');
        return;
      }
      if (code === 'KeyM') {
        this.actionHandler?.('map');
        return;
      }
      if (code === 'KeyU' || code === 'KeyI') {
        e.preventDefault();
        this.actionHandler?.('progression');
        return;
      }
      if (code === 'KeyG' || (code === 'Tab' && this.inCar)) {
        e.preventDefault();
        this.actionHandler?.('garage');
        return;
      }
      if (code === 'KeyJ') {
        this.actionHandler?.('career');
        return;
      }
      if (code === 'F5') {
        e.preventDefault();
        this.actionHandler?.('save');
        return;
      }
      if (!this.inCar) {
        if (code === 'KeyT' || code === 'Tab') {
          e.preventDefault();
          this.pendingToggleLockOn = true;
          return;
        }
        if (code === 'KeyV') {
          e.preventDefault();
          this.pendingTogglePointerLock = true;
          return;
        }
        if (code === 'KeyK') {
          this.pendingMeleeHeavy = true;
        } else if (code === 'KeyX') {
          this.pendingMeleeSpecial = true;
        } else if (code === 'AltLeft' || code === 'ControlLeft') {
          e.preventDefault();
          this.pendingDodge = true;
        }
      }
    }

    if (!this.enabled) return;

    if (
      code === 'Space' ||
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight'
    ) {
      e.preventDefault();
    }

    if (!this.keys.has(code)) {
      this.pressedOnce.add(code);
      if (code === 'KeyC') this.actionHandler?.('camera');
      else if (code === 'KeyL') this.actionHandler?.('lights');
      else if (code === 'KeyH') this.actionHandler?.('horn');
    }
    this.keys.add(code);
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  poll(isManualTransmission: boolean, steeringSensitivity = 1.0): DrivingInputState {
    let kbFwd = 0;
    let kbSteer = 0;
    let kbHandbrake = false;
    let kbBoost = false;
    let shiftUp = this.pendingShiftUp;
    let shiftDown = this.pendingShiftDown;
    this.pendingShiftUp = false;
    this.pendingShiftDown = false;

    // CRITICAL FIX: KeyE ALWAYS triggers interact (enter/exit car & world stations) — NEVER blocked by manual transmission or WASD!
    const interactPressed = this.pressedOnce.has('KeyE');
    if (isManualTransmission) {
      if (this.pressedOnce.has('BracketRight') || this.pressedOnce.has('PageUp')) shiftUp = true;
      if (this.pressedOnce.has('BracketLeft') || this.pressedOnce.has('PageDown')) shiftDown = true;
    }

    const indL = this.pressedOnce.has('KeyZ');
    const indR = this.inCar && this.pressedOnce.has('KeyX');
    const jumpPressed = this.pressedOnce.has('Space') || this.pendingMobileJump;
    const resetPressed = this.pressedOnce.has('KeyR');
    const outfitPressed = this.pressedOnce.has('KeyO');
    const fireKeyJust = this.pressedOnce.has('KeyF');
    const meleeHeavyPressed = !this.inCar && (this.pendingMeleeHeavy || this.pressedOnce.has('KeyK'));
    const meleeSpecialPressed = !this.inCar && (this.pendingMeleeSpecial || this.pressedOnce.has('KeyX'));
    const dodgePressed = !this.inCar && (this.pendingDodge || this.pressedOnce.has('AltLeft') || this.pressedOnce.has('ControlLeft'));
    const toggleLockOn = !this.inCar && this.pendingToggleLockOn;
    const togglePointerLock = !this.inCar && this.pendingTogglePointerLock;
    const kbBlockHeld = !this.inCar && (this.keys.has('KeyB') || (this.meleeMode && (this.pendingRightAim || this.keys.has('KeyQ'))));

    let weaponSlot: number | null = null;
    for (let s = 1; s <= 7; s++) {
      if (this.pressedOnce.has(`Digit${s}`)) {
        weaponSlot = s;
      }
    }

    let cycleWeaponDelta = this.pendingWheelDelta + (this.pressedOnce.has('BracketRight') && !this.inCar ? 1 : 0);
    if (this.pendingMobileCycleWeapon) cycleWeaponDelta += 1;

    const mouseFireJust = (this.pendingFireClick && !this.pointerDragged) || (this.pointerLocked && this.pendingFireClick);
    this.pendingFireClick = false;
    this.pendingMeleeHeavy = false;
    this.pendingMeleeSpecial = false;
    this.pendingDodge = false;
    this.pendingToggleLockOn = false;
    this.pendingTogglePointerLock = false;
    this.pendingWheelDelta = 0;
    this.pendingMobileCycleWeapon = false;
    this.pendingMobileJump = false;
    this.pendingMobileReload = false;
    this.pressedOnce.clear();

    if (!this.enabled) {
      return {
        throttle: 0,
        brake: 0,
        steer: 0,
        handbrake: false,
        boost: false,
        shiftUp: false,
        shiftDown: false,
        interact: false,
        horn: false,
        resetVehicle: false,
        toggleCamera: false,
        toggleMap: false,
        togglePause: false,
        toggleDebug: false,
        toggleLights: false,
        indicatorLeft: false,
        indicatorRight: false,
        moveX: 0,
        moveZ: 0,
        sprint: false,
        jump: false,
        fireWeapon: false,
        fireWeaponJustPressed: false,
        aimWeapon: false,
        reloadWeapon: false,
        weaponSlot: null,
        cycleWeaponDelta: 0,
        cycleOutfit: false,
        meleeLightPressed: false,
        meleeLightHeld: false,
        meleeHeavyPressed: false,
        meleeSpecialPressed: false,
        dodgePressed: false,
        blockHeld: false,
        toggleLockOn: false,
        togglePointerLock: false,
        usingGamepad: false,
        usingTouch: false,
      };
    }

    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) kbFwd += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) kbFwd -= 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) kbSteer += 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) kbSteer -= 1;
    kbHandbrake = this.keys.has('Space');
    kbBoost = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');

    const touchOut: MobileDriveOutput = this.mobileCtrl.poll(
      typeof performance !== 'undefined' ? performance.now() : Date.now()
    );
    const usingTouch =
      touchOut.throttle > 0.01 ||
      touchOut.brake > 0.01 ||
      Math.abs(touchOut.steer) > 0.01 ||
      touchOut.handbrake ||
      touchOut.boost ||
      Math.abs(touchOut.moveX) > 0.01 ||
      Math.abs(touchOut.moveZ) > 0.01;

    if (touchOut.shiftUp) shiftUp = true;
    if (touchOut.shiftDown) shiftDown = true;

    // Poll Standard Gamepad API
    let gpThrottle = 0;
    let gpBrake = 0;
    let gpSteer = 0;
    let gpHandbrake = false;
    let gpBoost = false;
    let gpFire = false;
    let gpFireJust = false;
    let gpAim = false;
    let gpInteract = false;
    let gpJump = false;
    let usingGamepad = false;

    if (typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function') {
      const pads = navigator.getGamepads();
      for (let i = 0; i < pads.length; i++) {
        const gp = pads[i];
        if (!gp || !gp.connected) continue;
        usingGamepad = true;
        const b = gp.buttons;
        const prev = this.prevGamepadButtons;

        const rt = b[7]?.value ?? 0;
        const lt = b[6]?.value ?? 0;
        const leftX = applyDeadzone(gp.axes[0] ?? 0, 0.14);
        const btnA = Boolean(b[0]?.pressed);
        const btnB = Boolean(b[1]?.pressed);
        const btnX = Boolean(b[2]?.pressed);
        const btnY = Boolean(b[3]?.pressed);
        const btnLB = Boolean(b[4]?.pressed);
        const btnRB = Boolean(b[5]?.pressed);
        const btnStart = Boolean(b[9]?.pressed);
        const btnBack = Boolean(b[8]?.pressed);

        if (rt > 0.12) gpThrottle = Math.max(gpThrottle, rt);
        if (lt > 0.12) gpBrake = Math.max(gpBrake, lt);
        if (Math.abs(leftX) > 0.01) gpSteer = -leftX;
        if (btnA) gpHandbrake = true;
        if (btnB) gpBoost = true;
        if (btnX && !prev[2]) this.actionHandler?.('reset');
        if (btnY && !prev[3]) this.actionHandler?.('camera');
        if (btnStart && !prev[9]) this.actionHandler?.('pause');
        if (btnBack && !prev[8]) this.actionHandler?.('map');
        if (btnLB && !prev[4]) shiftDown = true;
        if (btnRB && !prev[5]) shiftUp = true;
        if ((b[14]?.pressed && !prev[14]) || (b[12]?.pressed && !prev[12])) gpInteract = true;

        // On-foot gamepad combat & interaction
        if (!this.inCar) {
          if (rt > 0.25) gpFire = true;
          if (rt > 0.25 && !(prev[7] ?? false)) gpFireJust = true;
          if (lt > 0.25) gpAim = true;
          if (btnA && !prev[0]) gpJump = true;
          if (btnY && !prev[3]) gpInteract = true;
        }

        this.prevGamepadButtons = b.map((btn, bi) => (bi === 7 ? (btn.value > 0.25 ? 1 : 0) : btn.pressed ? 1 : 0) as unknown as boolean);
        break;
      }
    }

    const kbThrottle = Math.max(0, kbFwd);
    const kbBrake = Math.max(0, -kbFwd);
    const throttle = Math.max(kbThrottle, gpThrottle, touchOut.throttle);
    const brake = Math.max(kbBrake, gpBrake, touchOut.brake);
    const kbGpSteer = Math.max(-1, Math.min(1, (kbSteer + gpSteer) * steeringSensitivity));
    const steer = Math.abs(touchOut.steer) > 0.001 ? touchOut.steer : kbGpSteer;

    const kbMoveX = -kbGpSteer;
    const kbMoveZ = kbFwd;
    const moveX = Math.abs(touchOut.moveX) > 0.001 ? touchOut.moveX : kbMoveX;
    const moveZ = Math.abs(touchOut.moveZ) > 0.001 ? touchOut.moveZ : kbMoveZ;

    const kbFireHold = !this.inCar && (this.keys.has('KeyF') || this.pendingFireHold);
    const fireWeaponJustPressed = !this.inCar && (fireKeyJust || mouseFireJust || this.pendingMobileFire || gpFireJust);
    const fireWeapon = kbFireHold || touchOut.fireHeld || this.pendingMobileFire || gpFire;
    this.pendingMobileFire = false;

    const aimWeapon = !this.inCar && !this.meleeMode && (this.pendingRightAim || this.keys.has('KeyQ') || gpAim);
    const reloadWeapon = !this.inCar && (resetPressed || this.pendingMobileReload);

    return {
      throttle,
      brake,
      steer,
      handbrake: kbHandbrake || touchOut.handbrake || gpHandbrake,
      boost: kbBoost || touchOut.boost || gpBoost,
      shiftUp,
      shiftDown,
      interact: interactPressed || gpInteract,
      horn: false,
      resetVehicle: this.inCar && resetPressed,
      toggleCamera: false,
      toggleMap: false,
      togglePause: false,
      toggleDebug: false,
      toggleLights: false,
      indicatorLeft: indL,
      indicatorRight: indR,
      moveX,
      moveZ,
      sprint: kbBoost || touchOut.sprint || gpBoost,
      jump: !this.inCar && (jumpPressed || gpJump),
      fireWeapon,
      fireWeaponJustPressed,
      aimWeapon,
      reloadWeapon,
      weaponSlot,
      cycleWeaponDelta,
      cycleOutfit: !this.inCar && outfitPressed,
      meleeLightPressed: fireWeaponJustPressed,
      meleeLightHeld: fireWeapon,
      meleeHeavyPressed,
      meleeSpecialPressed,
      dodgePressed,
      blockHeld: kbBlockHeld,
      toggleLockOn,
      togglePointerLock,
      usingGamepad,
      usingTouch,
    };
  }
}
