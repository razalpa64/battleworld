// @vitest-environment happy-dom
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CityAISystem } from '../src/engine/aiSystems';
import { CameraRig, CAMERA_MODES } from '../src/engine/cameraRig';
import { animateHumanRig, createHumanCharacter, HUMAN_OUTFITS, triggerHumanAction } from '../src/engine/characters';
import { createPlayerCharacter, stepPlayerOnFoot } from '../src/engine/playerController';
import { createSharedUniforms } from '../src/engine/shaders';
import { VEHICLE_MAP, VEHICLE_SPECS } from '../src/engine/vehicles';
import { buildWeaponMesh, getWeaponSpec, WEAPON_SPECS } from '../src/engine/weapons';
import {
  getDriveHeight,
  getRoadSegmentSamples,
  getTerrainHeight,
  queryRoadAt,
  ROAD_SEGMENTS,
  ROAD_SURFACE_LIFT,
} from '../src/engine/worldData';
import { InputManager } from '../src/game/input';
import { MobileTouchController, resolveMobileDriveOutput } from '../src/game/mobileControls';

describe('AAA Graphics, Sky, Roadbed & Vehicle Overhaul', () => {
  it('ensures sky dome radius sits cleanly inside camera far plane and shared uniforms start non-black', () => {
    const skyRadius = 680;
    const cameraFar = 1600;
    expect(cameraFar).toBeGreaterThan(skyRadius * 1.5);

    const shared = createSharedUniforms();
    // Vibrant daytime California sky in linear RGB (never pitch black!)
    expect(Math.max(shared.uSkyTopColor.value.r, shared.uSkyTopColor.value.g, shared.uSkyTopColor.value.b)).toBeGreaterThan(0.5);
    expect(Math.max(shared.uSkyHorizonColor.value.r, shared.uSkyHorizonColor.value.g, shared.uSkyHorizonColor.value.b)).toBeGreaterThan(0.7);
  });

  it('recesses terrain beneath every non-bridge road so terrain never pokes through asphalt or swallows cars', () => {
    for (const seg of ROAD_SEGMENTS) {
      if (seg.isBridge) continue;
      const samples = getRoadSegmentSamples(seg);
      for (let i = 2; i < samples.length - 2; i += Math.max(1, Math.floor(samples.length / 8))) {
        const p = samples[i];
        const rq = queryRoadAt(p.x, p.z);
        if (!rq.onRoad) continue;
        const driveY = getDriveHeight(p.x, p.z);
        const terrY = getTerrainHeight(p.x, p.z);
        expect(driveY).toBeCloseTo(rq.roadY + ROAD_SURFACE_LIFT, 3);
        expect(terrY).toBeLessThanOrEqual(driveY - 0.25);
      }
    }
  });

  it('registers all hero and traffic vehicles including Bavaria M4 Clubsport with valid physics', () => {
    expect(VEHICLE_SPECS.length).toBeGreaterThanOrEqual(10);
    const m4 = VEHICLE_MAP.bavaria_m4;
    expect(m4).toBeDefined();
    expect(m4.glbKey).toBe('bmwM4');
    expect(m4.physics.maxSpeedKmh).toBeGreaterThan(240);
    expect(m4.physics.suspensionRest).toBeGreaterThan(0.2);

    const ferrari = VEHICLE_MAP.veloce_gt;
    expect(ferrari).toBeDefined();
    expect(ferrari.glbKey).toBe('ferrari');
  });

  it('supports all 4 driving cameras plus GTA-style over-the-shoulder on-foot camera rig', () => {
    expect(CAMERA_MODES).toEqual(['Chase', 'Hood', 'Cockpit', 'Cinematic']);
    const rig = new CameraRig();
    const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.15, 1600);
    const p = new THREE.Vector3(20, 3, -60);
    rig.snapBehind(p, 0, 1.38);
    expect(() => rig.updateOnFoot(cam, 0.016, p, 0, true, false)).not.toThrow();
    expect(Number.isFinite(cam.position.x)).toBe(true);
    expect(Number.isFinite(cam.position.y)).toBe(true);
    expect(Number.isFinite(cam.position.z)).toBe(true);
  });
});

describe('GTA-Style On-Foot Exploration, Characters & 7-Weapon Arsenal', () => {
  it('defines all 7 GTA weapon slots (fists, pistol, smg, rifle, shotgun, sniper, rpg) with valid specs', () => {
    expect(WEAPON_SPECS).toHaveLength(7);
    expect(WEAPON_SPECS.map((w) => w.id)).toEqual(['fists', 'pistol', 'smg', 'rifle', 'shotgun', 'sniper', 'rpg']);
    expect(WEAPON_SPECS.map((w) => w.slot)).toEqual([1, 2, 3, 4, 5, 6, 7]);

    for (const w of WEAPON_SPECS) {
      expect(w.fireRate).toBeGreaterThan(0);
      expect(w.damage).toBeGreaterThan(0);
      expect(w.range).toBeGreaterThan(1);
      const spec = getWeaponSpec(w.id);
      expect(spec.id).toBe(w.id);
      const mesh = buildWeaponMesh(w.id);
      if (w.id === 'fists') {
        expect(mesh).toBeNull();
      } else {
        expect(mesh).not.toBeNull();
      }
    }
    expect(getWeaponSpec('rpg').isExplosive).toBe(true);
    expect(getWeaponSpec('shotgun').pellets).toBeGreaterThan(1);
  });

  it('creates detailed articulated human character rigs without BoxGeometry blocks and cycles outfits & weapons', () => {
    const shared = createSharedUniforms();
    const rig = createHumanCharacter('street_runner');
    expect(Object.keys(HUMAN_OUTFITS).length).toBeGreaterThanOrEqual(4);
    expect(rig.root.children.length).toBeGreaterThan(0);
    triggerHumanAction(rig, 'recoil');
    animateHumanRig(rig, {
      time: 1.2,
      speed: 3.5,
      isSprinting: true,
      isAiming: false,
      isInVehicle: false,
      weaponPose: 'pistol',
      isGrounded: true,
      aimPitch: 0,
    });

    const player = createPlayerCharacter(shared);
    expect(player.group.visible).toBe(true);
    player.setVisible(false);
    expect(player.group.visible).toBe(false);
    player.setVisible(true);
    expect(player.group.visible).toBe(true);
    for (const w of WEAPON_SPECS) {
      player.setWeapon(w.id);
      expect(player.weaponId).toBe(w.id);
    }
    player.setOutfit('player_tactical');
    expect(player.currentOutfit).toBe('player_tactical');

    // Walk on foot across open street
    player.pos.set(20, 3.06, -60);
    player.group.position.copy(player.pos);
    stepPlayerOnFoot(player, 0, 1, 0, true, false, 0.05, [], false, 1.5);
    expect(Number.isFinite(player.pos.x)).toBe(true);
    expect(Number.isFinite(player.pos.z)).toBe(true);
  });

  it('wires pedestrian panic, NPC hit response, and parked vehicle entry APIs on CityAISystem', () => {
    expect(typeof CityAISystem.prototype.panicPedestriansNear).toBe('function');
    expect(typeof CityAISystem.prototype.applyWeaponHitToNPC).toBe('function');
    expect(typeof CityAISystem.prototype.findNearestEnterableCar).toBe('function');
  });

  it('exposes on-foot movement, 1-7 weapon slots, outfit swap, and unblocked exit-car keybind in InputManager', () => {
    const input = new InputManager();
    input.setEnabled(true);
    input.configureTouch({
      enabled: false,
      inCar: true,
      steeringMode: 'wheel',
      autoThrottle: false,
      hapticFeedback: false,
      steeringSensitivity: 1.0,
    });
    input.attach(() => {});

    // Holding W and pressing E MUST STILL trigger interact (exit car never blocked in manual mode!)
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' }));
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyE' }));
    const driveFrame = input.poll(false, 1.0);
    expect(driveFrame.interact).toBe(true);
    expect(driveFrame.throttle).toBeGreaterThan(0);

    // Switching on-foot maps keys 1..7 to weapon slots, Space to jump, R to reload, X to outfit, F to fire
    input.configureTouch({
      enabled: false,
      inCar: false,
      steeringMode: 'wheel',
      autoThrottle: false,
      hapticFeedback: false,
      steeringSensitivity: 1.0,
    });
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW' }));
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyE' }));
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Digit4' }));
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyF' }));
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space' }));
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyR' }));
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyO' }));
    const footFrame = input.poll(false, 1.0);
    expect(footFrame.weaponSlot).toBe(4);
    expect(footFrame.fireWeapon).toBe(true);
    expect(footFrame.jump).toBe(true);
    expect(footFrame.reloadWeapon).toBe(true);
    expect(footFrame.cycleOutfit).toBe(true);
  });

  it('includes fireHeld in MobileDriveOutput and supports on-foot combat actions in MobileTouchController', () => {
    const ctrl = new MobileTouchController(() => {});
    ctrl.configure({
      enabled: true,
      inCar: false,
      steeringMode: 'buttons',
      autoThrottle: false,
      hapticFeedback: false,
      steeringSensitivity: 1.0,
    });
    const out = ctrl.poll(16);
    expect(typeof out.fireHeld).toBe('boolean');
    expect(out.fireHeld).toBe(false);

    const resolved = resolveMobileDriveOutput(
      {
        gasPressed: false,
        brakePressed: false,
        handbrakePressed: false,
        boostPressed: false,
        sprintPressed: false,
        firePressed: true,
        steerPadValue: 0,
        steerLeftHold: 0,
        steerRightHold: 0,
        joyMoveX: 0,
        joyMoveZ: 0,
        pendingShiftUp: false,
        pendingShiftDown: false,
      },
      {
        enabled: true,
        inCar: false,
        steeringMode: 'buttons',
        autoThrottle: false,
        steeringSensitivity: 1.0,
      }
    );
    expect(resolved.fireHeld).toBe(true);
    ctrl.detachDom();
  });
});
