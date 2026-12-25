// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { InputManager } from '../src/game/input';
import {
  computeAnalogSteerFromDrag,
  computeJoystickVector,
  MobileTouchController,
  resolveMobileDriveOutput,
  triggerHaptic,
} from '../src/game/mobileControls';
import { SaveSystem } from '../src/game/saveSystem';
import {
  detectMobileLayoutInfo,
  sanitizeSettings,
  shouldEnableTouchControls,
} from '../src/game/settings';
import { VEHICLE_SPECS } from '../src/engine/vehicles';

function createTouchDomFixture(): void {
  document.body.innerHTML = `
    <div id="touch-controls" class="touch-controls">
      <div id="touch-utility-bar">
        <button id="touch-autogas" class="t-pill t-autogas">AUTO GAS</button>
        <button id="touch-cam" class="t-pill">CAM</button>
        <button id="touch-interact" class="t-pill"><span id="touch-interact-label">EXIT</span></button>
        <button id="touch-reset" class="t-pill">RESET</button>
        <button id="touch-lights" class="t-pill">LIGHTS</button>
        <button id="touch-horn" class="t-pill">HORN</button>
      </div>
      <div id="touch-manual-shifters">
        <button id="touch-shift-down">− GEAR</button>
        <button id="touch-shift-up">+ GEAR</button>
      </div>
      <div class="touch-dock">
        <div class="touch-zone-steer">
          <div id="touch-steer-pad" class="steer-pad"></div>
          <div class="steer-arrows">
            <button id="touch-left" class="t-btn">◀</button>
            <button id="touch-right" class="t-btn">▶</button>
          </div>
          <div id="touch-move-joy" class="move-joy"></div>
        </div>
        <div class="touch-zone-pedals">
          <div class="pedals-grid">
            <button id="touch-nitro" class="t-btn"><span>NOS</span></button>
            <button id="touch-handbrake" class="t-btn"><span>DRIFT</span></button>
            <button id="touch-brake" class="t-btn"><span>BRAKE</span></button>
            <button id="touch-gas" class="t-btn"><span>GAS</span></button>
          </div>
          <div class="foot-actions">
            <button id="touch-sprint" class="t-btn">RUN</button>
            <button id="touch-interact-foot" class="t-btn"><span id="touch-interact-foot-label">ENTER</span></button>
          </div>
        </div>
      </div>
    </div>
  `;
}

describe('Smart Mobile Controls & Touch UX', () => {
  beforeEach(() => {
    localStorage.clear();
    createTouchDomFixture();
  });

  it('computes smooth proportional analog steering matching physics sign convention', () => {
    // Center & deadzone produce zero steer
    expect(computeAnalogSteerFromDrag(0, 60).steer).toBe(0);
    expect(computeAnalogSteerFromDrag(3, 60, 0.08).steer).toBe(0);

    // Dragging thumb LEFT (negative deltaX) -> positive steer (+1 left)
    const leftSoft = computeAnalogSteerFromDrag(-30, 60);
    const leftFull = computeAnalogSteerFromDrag(-80, 60);
    expect(leftSoft.steer).toBeGreaterThan(0);
    expect(leftFull.steer).toBeCloseTo(1, 4);

    // Dragging thumb RIGHT (positive deltaX) -> negative steer (-1 right)
    const rightSoft = computeAnalogSteerFromDrag(30, 60);
    const rightFull = computeAnalogSteerFromDrag(90, 60);
    expect(rightSoft.steer).toBeLessThan(0);
    expect(rightFull.steer).toBeCloseTo(-1, 4);
  });

  it('computes 360-degree on-foot virtual joystick vector accurately', () => {
    const idle = computeJoystickVector(0, 0, 50);
    expect(idle.moveX).toBe(0);
    expect(idle.moveZ).toBe(0);

    // Drag UP (negative deltaY) => +1 forward
    const fwd = computeJoystickVector(0, -55, 50);
    expect(fwd.moveZ).toBeGreaterThan(0.9);
    expect(fwd.moveX).toBeCloseTo(0, 4);

    // Drag RIGHT (positive deltaX) => +1 right
    const right = computeJoystickVector(55, 0, 50);
    expect(right.moveX).toBeGreaterThan(0.9);
    expect(right.moveZ).toBeCloseTo(0, 4);

    // Drag DOWN-LEFT => negative moveX and negative moveZ
    const backLeft = computeJoystickVector(-50, 50, 50);
    expect(backLeft.moveX).toBeLessThan(-0.5);
    expect(backLeft.moveZ).toBeLessThan(-0.5);
  });

  it('resolves simultaneous 3-finger driving inputs, auto-throttle brake override, and on-foot mode', () => {
    const baseState = {
      gasPressed: false,
      brakePressed: false,
      handbrakePressed: false,
      boostPressed: false,
      sprintPressed: false,
      steerPadValue: 0,
      steerLeftHold: 0,
      steerRightHold: 0,
      joyMoveX: 0,
      joyMoveZ: 0,
      pendingShiftUp: false,
      pendingShiftDown: false,
    };

    // 3-finger simultaneous steer + gas + drift + nitro
    const driftBoost = resolveMobileDriveOutput(
      { ...baseState, gasPressed: true, steerPadValue: 0.65, handbrakePressed: true, boostPressed: true },
      { enabled: true, inCar: true, steeringMode: 'wheel', autoThrottle: false, steeringSensitivity: 1.0 }
    );
    expect(driftBoost.throttle).toBe(1);
    expect(driftBoost.steer).toBeCloseTo(0.65, 4);
    expect(driftBoost.handbrake).toBe(true);
    expect(driftBoost.boost).toBe(true);

    // Auto-throttle cruises automatically when brake is released, and drops to 0 when brake is held
    const autoCruise = resolveMobileDriveOutput(baseState, {
      enabled: true,
      inCar: true,
      steeringMode: 'wheel',
      autoThrottle: true,
      steeringSensitivity: 1.0,
    });
    expect(autoCruise.throttle).toBeGreaterThan(0.8);
    expect(autoCruise.brake).toBe(0);

    const autoBraking = resolveMobileDriveOutput(
      { ...baseState, brakePressed: true },
      { enabled: true, inCar: true, steeringMode: 'wheel', autoThrottle: true, steeringSensitivity: 1.0 }
    );
    expect(autoBraking.throttle).toBe(0);
    expect(autoBraking.brake).toBe(1);

    // Arrow buttons steering mode
    const arrowTurn = resolveMobileDriveOutput(
      { ...baseState, steerLeftHold: 1, steerRightHold: 0 },
      { enabled: true, inCar: true, steeringMode: 'buttons', autoThrottle: false, steeringSensitivity: 1.0 }
    );
    expect(arrowTurn.steer).toBe(1);

    // On-foot mode uses virtual joystick & sprint, keeps throttle/brake zero
    const onFoot = resolveMobileDriveOutput(
      { ...baseState, joyMoveX: 0.5, joyMoveZ: 0.8, sprintPressed: true },
      { enabled: true, inCar: false, steeringMode: 'wheel', autoThrottle: true, steeringSensitivity: 1.0 }
    );
    expect(onFoot.throttle).toBe(0);
    expect(onFoot.brake).toBe(0);
    expect(onFoot.moveX).toBeCloseTo(0.5, 4);
    expect(onFoot.moveZ).toBeCloseTo(0.8, 4);
    expect(onFoot.sprint).toBe(true);
  });

  it('binds multi-touch DOM controls cleanly across driving, on-foot, pause/resume, and actions', () => {
    const actions: string[] = [];
    const input = new InputManager();
    input.attach((action) => actions.push(action));
    input.bindTouchButtons(document);
    input.setEnabled(true);
    input.configureTouch({
      enabled: true,
      inCar: true,
      steeringMode: 'wheel',
      autoThrottle: false,
      hapticFeedback: false,
      steeringSensitivity: 1.0,
    });

    // Tap action buttons (camera, reset, lights, horn, interact, autogas)
    document.getElementById('touch-cam')!.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    document.getElementById('touch-reset')!.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    document.getElementById('touch-lights')!.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    document.getElementById('touch-horn')!.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    document.getElementById('touch-autogas')!.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(actions).toEqual(['camera', 'reset', 'lights', 'horn', 'toggleAutoThrottle']);

    // Interact button triggers interact flag on next poll
    document.getElementById('touch-interact')!.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    const p1 = input.poll(false, 1.0);
    expect(p1.interact).toBe(true);

    // Programmatic touch input combines cleanly with driving & survives pause/resume toggling
    input.setTouchInput({ throttle: 1, steer: 0.5, handbrake: true, boost: true });
    const driving = input.poll(false, 1.0);
    expect(driving.throttle).toBe(1);
    expect(driving.steer).toBeCloseTo(0.5, 4);
    expect(driving.handbrake).toBe(true);
    expect(driving.boost).toBe(true);
    expect(driving.usingTouch).toBe(true);

    // Pause clears touch inputs, resume re-enables touch controller properly
    input.setEnabled(false);
    expect(input.poll(false, 1.0).throttle).toBe(0);
    input.setEnabled(true);
    input.setTouchInput({ throttle: 1, brake: 0 });
    expect(input.poll(false, 1.0).throttle).toBe(1);

    // Switching to on-foot mode routes joystick movement to moveX/moveZ
    input.configureTouch({
      enabled: true,
      inCar: false,
      steeringMode: 'wheel',
      autoThrottle: false,
      hapticFeedback: false,
      steeringSensitivity: 1.0,
    });
    input.setTouchInput({ moveX: 0.75, moveZ: 0.6, sprint: true });
    const foot = input.poll(false, 1.0);
    expect(foot.moveX).toBeCloseTo(0.75, 4);
    expect(foot.moveZ).toBeCloseTo(0.6, 4);
    expect(foot.sprint).toBe(true);
    expect(foot.throttle).toBe(0);

    input.detach();
  });

  it('updates contextual mobile DOM labels and toggles haptic vibration safely', () => {
    const actions: string[] = [];
    const ctrl = new MobileTouchController((a) => actions.push(a));
    ctrl.configure({ enabled: true, inCar: false, steeringMode: 'wheel', autoThrottle: true, hapticFeedback: false, steeringSensitivity: 1 });
    ctrl.bindDom(document);
    ctrl.updateContextDom({
      inCar: false,
      canInteract: true,
      interactShortLabel: 'DRIVE',
      nitroPct: 75,
      autoThrottle: true,
      steeringMode: 'wheel',
      isManualTransmission: false,
    });
    expect(document.getElementById('touch-controls')!.classList.contains('on-foot')).toBe(true);
    expect(document.getElementById('touch-controls')!.classList.contains('auto-gas-on')).toBe(false);
    expect(document.getElementById('touch-interact-foot-label')!.textContent).toBe('DRIVE');
    expect(document.getElementById('touch-interact-foot')!.classList.contains('ready')).toBe(true);
    expect(document.getElementById('touch-nitro')!.style.getPropertyValue('--nitro-pct')).toBe('75%');

    // Switching back into vehicle enables auto-gas-on class cleanly
    ctrl.updateContextDom({
      inCar: true,
      canInteract: true,
      interactShortLabel: 'DEALER',
      nitroPct: 92,
      autoThrottle: true,
      steeringMode: 'wheel',
      isManualTransmission: true,
    });
    expect(document.getElementById('touch-controls')!.classList.contains('on-foot')).toBe(false);
    expect(document.getElementById('touch-controls')!.classList.contains('auto-gas-on')).toBe(true);
    expect(document.getElementById('touch-controls')!.classList.contains('manual-trans')).toBe(true);
    expect(document.getElementById('touch-interact-label')!.textContent).toBe('DEALER');

    // Haptic wrapper does not throw even if navigator.vibrate is absent or throws
    const vibrateSpy = vi.fn();
    Object.defineProperty(navigator, 'vibrate', { value: vibrateSpy, configurable: true });
    triggerHaptic(15, true);
    expect(vibrateSpy).toHaveBeenCalledWith(15);
    ctrl.detachDom();
  });

  it('sanitizes new mobile settings and migrates existing v2 saves without breaking progress', () => {
    // Corrupted / invalid mobile settings safely normalize
    const bad = sanitizeSettings({
      touchControlsMode: 'bogus',
      touchSteeringMode: 'steering-wheel',
      touchLayout: 'upside-down',
      touchButtonScale: 'huge',
      touchOpacity: 'invisible',
      touchAutoThrottle: 'yes',
      hapticFeedback: 123,
    });
    expect(bad.touchControlsMode).toBe('auto');
    expect(bad.touchSteeringMode).toBe('wheel');
    expect(bad.touchLayout).toBe('standard');
    expect(bad.touchButtonScale).toBe('standard');
    expect(bad.touchOpacity).toBe('standard');
    expect(bad.touchAutoThrottle).toBe(false);
    expect(bad.hapticFeedback).toBe(true);

    // Existing v2 save created before mobile settings existed preserves progress & populates defaults
    localStorage.setItem(
      'battleworld_save_v2',
      JSON.stringify({
        version: 2,
        credits: 6100,
        ownedVehicles: ['veloce_gt', 'bavaria_m4'],
        equippedVehicleId: 'bavaria_m4',
        settings: { graphicsPreset: 'medium', speedUnit: 'mph' },
      })
    );
    const sys = new SaveSystem(VEHICLE_SPECS.map((v) => v.id));
    expect(sys.state.credits).toBe(6100);
    expect(sys.state.equippedVehicleId).toBe('bavaria_m4');
    expect(sys.state.settings.speedUnit).toBe('mph');
    expect(sys.state.settings.touchControlsMode).toBe('auto');
    expect(sys.state.settings.touchSteeringMode).toBe('wheel');
    expect(sys.state.settings.hapticFeedback).toBe(true);
  });

  it('detects mobile layout and resolves touch control visibility across modes', () => {
    const layout = detectMobileLayoutInfo();
    expect(typeof layout.isPortrait).toBe('boolean');
    expect(typeof layout.isLandscapeMobile).toBe('boolean');

    const mobileLandscape = {
      hasTouchHardware: true,
      isCoarsePointer: true,
      isMobileViewport: true,
      isPortrait: false,
      isLandscapeMobile: true,
    };
    const desktop = {
      hasTouchHardware: false,
      isCoarsePointer: false,
      isMobileViewport: false,
      isPortrait: false,
      isLandscapeMobile: false,
    };

    expect(shouldEnableTouchControls('auto', mobileLandscape, false)).toBe(true);
    expect(shouldEnableTouchControls('off', mobileLandscape, false)).toBe(false);
    expect(shouldEnableTouchControls('on', desktop, false)).toBe(true);
    expect(shouldEnableTouchControls('auto', desktop, false)).toBe(false);
    expect(shouldEnableTouchControls('auto', desktop, true)).toBe(true);
  });
});
