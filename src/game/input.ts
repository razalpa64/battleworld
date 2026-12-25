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
  interact: boolean; // E at service station / dealership / event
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
}

export type ActionCallback = (
  action: 'pause' | 'camera' | 'reset' | 'map' | 'debug' | 'interact' | 'lights' | 'horn' | 'garage' | 'career' | 'save' | 'toggleAutoThrottle'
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
      } else {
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
    window.addEventListener('pointermove', this.handlePointerMove, { passive: true });
    window.addEventListener('pointerup', this.handlePointerUp, { passive: true });
    canvas.addEventListener('pointercancel', this.handlePointerUp, { passive: true });
  }

  bindTouchButtons(root: ParentNode): void {
    this.mobileCtrl.bindDom(root);
  }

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
    if (this.cameraPointerId !== null) return;
    this.cameraPointerId = e.pointerId;
    this.lastDragX = e.clientX;
    this.lastDragY = e.clientY;
    try {
      if (typeof this.canvasEl?.setPointerCapture === 'function') {
        this.canvasEl.setPointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (this.cameraPointerId === null || e.pointerId !== this.cameraPointerId) return;
    const dx = e.clientX - this.lastDragX;
    const dy = e.clientY - this.lastDragY;
    this.lastDragX = e.clientX;
    this.lastDragY = e.clientY;
    this.onCameraDrag?.(dx, dy);
  };

  private handlePointerUp = (e: PointerEvent): void => {
    if (this.cameraPointerId !== null && e.pointerId === this.cameraPointerId) {
      this.cameraPointerId = null;
    }
  };

  detach(): void {
    this.mobileCtrl.detachDom();
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.clearAll);
    window.removeEventListener('pointerdown', this.handleGlobalInteract);
    this.canvasEl?.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    this.canvasEl?.removeEventListener('pointercancel', this.handlePointerUp);
    this.clearAll();
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    this.mobileCtrl.configure({ enabled: on && this.touchWanted });
    if (!on) {
      this.keys.clear();
      this.pressedOnce.clear();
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
      if (code === 'KeyG' || code === 'Tab') {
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
      else if (code === 'KeyR') this.actionHandler?.('reset');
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

    let interactPressed =
      this.pressedOnce.has('KeyE') &&
      (!isManualTransmission ||
        (!this.keys.has('KeyW') && !this.keys.has('KeyS') && !this.keys.has('KeyA') && !this.keys.has('KeyD')));
    if (this.pressedOnce.has('KeyE') && isManualTransmission) {
      shiftUp = true;
    }
    if (this.pressedOnce.has('KeyQ') && isManualTransmission) {
      shiftDown = true;
    }
    const indL = this.pressedOnce.has('KeyZ');
    const indR = this.pressedOnce.has('KeyX');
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
        usingGamepad: false,
        usingTouch: false,
      };
    }

    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) kbFwd += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) kbFwd -= 1;
    // Steering: A/Left = +1, D/Right = -1
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) kbSteer += 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) kbSteer -= 1;
    kbHandbrake = this.keys.has('Space');
    kbBoost = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');

    // Poll Multi-Pointer Mobile Touch Controller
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

        if (rt > 0.05) gpThrottle = Math.max(gpThrottle, rt);
        if (lt > 0.05) gpBrake = Math.max(gpBrake, lt);
        if (Math.abs(leftX) > 0.01) gpSteer = -leftX;
        if (btnA) gpHandbrake = true;
        if (btnB) gpBoost = true;
        if (btnX && !prev[2]) this.actionHandler?.('reset');
        if (btnY && !prev[3]) this.actionHandler?.('camera');
        if (btnStart && !prev[9]) this.actionHandler?.('pause');
        if (btnBack && !prev[8]) this.actionHandler?.('map');
        if (btnLB && !prev[4]) shiftDown = true;
        if (btnRB && !prev[5]) shiftUp = true;
        if ((b[14]?.pressed && !prev[14]) || (b[12]?.pressed && !prev[12])) interactPressed = true;

        this.prevGamepadButtons = b.map((btn) => btn.pressed);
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

    return {
      throttle,
      brake,
      steer,
      handbrake: kbHandbrake || touchOut.handbrake || gpHandbrake,
      boost: kbBoost || touchOut.boost || gpBoost,
      shiftUp,
      shiftDown,
      interact: interactPressed,
      horn: false,
      resetVehicle: false,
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
      usingGamepad,
      usingTouch,
    };
  }
}
