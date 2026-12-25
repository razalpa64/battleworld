import * as THREE from 'three';

export type HumanOutfitId =
  | 'player_street'
  | 'player_tactical'
  | 'executive'
  | 'coastal_hoodie'
  | 'summer_linen'
  | 'bomber_street'
  | 'athletic_jogger'
  | 'police_officer';

export type WeaponHoldPose = 'none' | 'holstered' | 'pistol' | 'two_handed' | 'melee' | 'rpg';

export interface HumanOutfitPalette {
  id: HumanOutfitId;
  label: string;
  skin: number;
  hair: number;
  hairStyle: 'fade' | 'swept' | 'bun' | 'cap' | 'police_cap' | 'beanie';
  topColor: number;
  innerColor: number;
  sleeveColor: number;
  bottomColor: number;
  shoeColor: number;
  accentColor: number;
  isPolice?: boolean;
  hasJacket?: boolean;
}

export const HUMAN_OUTFITS: Record<HumanOutfitId, HumanOutfitPalette> = {
  player_street: {
    id: 'player_street',
    label: 'Solara Streetwear',
    skin: 0xd9a47c,
    hair: 0x1c1714,
    hairStyle: 'fade',
    topColor: 0x1e293b, // Sleek charcoal-navy bomber jacket
    innerColor: 0xe2e8f0, // Clean white tee
    sleeveColor: 0x273449,
    bottomColor: 0x1d283a, // Indigo slim jeans
    shoeColor: 0xf1f5f9, // White & crimson sneakers
    accentColor: 0xe11d48,
    hasJacket: true,
  },
  player_tactical: {
    id: 'player_tactical',
    label: 'Coastal Tactical',
    skin: 0xc8926b,
    hair: 0x14110f,
    hairStyle: 'fade',
    topColor: 0x262f2a, // Matte olive-charcoal tactical jacket
    innerColor: 0x181f1c,
    sleeveColor: 0x2d3832,
    bottomColor: 0x1f2622,
    shoeColor: 0x161b18,
    accentColor: 0xf59e0b,
    hasJacket: true,
  },
  executive: {
    id: 'executive',
    label: 'Aurora Executive',
    skin: 0xe2b594,
    hair: 0x3b2b20,
    hairStyle: 'swept',
    topColor: 0x1e3a5f, // Tailored navy blazer
    innerColor: 0xf8fafc,
    sleeveColor: 0x1e3a5f,
    bottomColor: 0x334155, // Slate trousers
    shoeColor: 0x1c1917,
    accentColor: 0x94a3b8,
    hasJacket: true,
  },
  coastal_hoodie: {
    id: 'coastal_hoodie',
    label: 'Harbor Hoodie',
    skin: 0xb87d5a,
    hair: 0x171310,
    hairStyle: 'bun',
    topColor: 0x0f766e, // Ocean teal hoodie
    innerColor: 0x134e4a,
    sleeveColor: 0x115e59,
    bottomColor: 0x262b36,
    shoeColor: 0xe2e8f0,
    accentColor: 0x2dd4bf,
    hasJacket: false,
  },
  summer_linen: {
    id: 'summer_linen',
    label: 'Palm Heights Resort',
    skin: 0xd49d78,
    hair: 0x5c3a21,
    hairStyle: 'swept',
    topColor: 0xf1ece1, // Crisp coastal linen shirt
    innerColor: 0xdbeafe,
    sleeveColor: 0xeadfcf,
    bottomColor: 0xc2ab8e, // Sand chinos
    shoeColor: 0x78716c,
    accentColor: 0x0284c7,
    hasJacket: false,
  },
  bomber_street: {
    id: 'bomber_street',
    label: 'Downtown Street',
    skin: 0x7c4e35,
    hair: 0x111111,
    hairStyle: 'cap',
    topColor: 0x334155, // Urban slate hoodie/jacket
    innerColor: 0x18181b,
    sleeveColor: 0x475569,
    bottomColor: 0x18181b,
    shoeColor: 0x0f172a,
    accentColor: 0xf97316,
    hasJacket: true,
  },
  athletic_jogger: {
    id: 'athletic_jogger',
    label: 'Oceanfront Runner',
    skin: 0xe5b899,
    hair: 0x6b4423,
    hairStyle: 'bun',
    topColor: 0xbe123c, // Athletic running top
    innerColor: 0x881337,
    sleeveColor: 0xbe123c,
    bottomColor: 0x1e293b,
    shoeColor: 0x38bdf8,
    accentColor: 0xfde047,
    hasJacket: false,
  },
  police_officer: {
    id: 'police_officer',
    label: 'Solara PD Officer',
    skin: 0xd4a07a,
    hair: 0x181410,
    hairStyle: 'police_cap',
    topColor: 0x162540, // Crisp police navy uniform
    innerColor: 0x0f1b2e,
    sleeveColor: 0x162540,
    bottomColor: 0x111c30,
    shoeColor: 0x090d14,
    accentColor: 0xfbbf24, // Gold badge
    isPolice: true,
    hasJacket: true,
  },
};

export const CIVILIAN_OUTFIT_POOL: HumanOutfitId[] = [
  'executive',
  'coastal_hoodie',
  'summer_linen',
  'bomber_street',
  'athletic_jogger',
  'player_street',
];

export interface HumanCharacterRig {
  root: THREE.Group;
  pelvis: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  leftArm: THREE.Group;
  leftForearm: THREE.Group;
  rightArm: THREE.Group;
  rightForearm: THREE.Group;
  rightHandSocket: THREE.Group;
  leftLeg: THREE.Group;
  leftShin: THREE.Group;
  rightLeg: THREE.Group;
  rightShin: THREE.Group;
  outfitId: HumanOutfitId;
  isFemale: boolean;
  phaseOffset: number;
  walkCycle: number;
  currentWeaponMesh: THREE.Object3D | null;
  currentWeaponId: string | null;
  currentPose: WeaponHoldPose;
  recoilTimer: number;
  meleeTimer: number;
  meleeType: 'punch' | 'kick';
  ownedMats: THREE.Material[];
}

// Shared anatomical geometries (built once & reused across ALL characters -> low VRAM & fast init!)
let _sharedGeos: {
  cranium: THREE.SphereGeometry;
  jaw: THREE.SphereGeometry;
  nose: THREE.ConeGeometry;
  ear: THREE.SphereGeometry;
  hairCap: THREE.SphereGeometry;
  hairBun: THREE.SphereGeometry;
  capBrim: THREE.BoxGeometry;
  eyeWhite: THREE.SphereGeometry;
  eyeIris: THREE.SphereGeometry;
  neck: THREE.CylinderGeometry;
  upperTorso: THREE.CylinderGeometry;
  lowerTorso: THREE.CylinderGeometry;
  chestDetail: THREE.BoxGeometry;
  belt: THREE.CylinderGeometry;
  pelvisGeo: THREE.CylinderGeometry;
  shoulderCap: THREE.SphereGeometry;
  upperLimb: THREE.CylinderGeometry;
  lowerLimb: THREE.CylinderGeometry;
  hand: THREE.CapsuleGeometry;
  shoe: THREE.BoxGeometry;
  shoeSole: THREE.BoxGeometry;
  badge: THREE.BoxGeometry;
} | null = null;

function getSharedHumanGeos() {
  if (_sharedGeos) return _sharedGeos;
  const lowerTorso = new THREE.CylinderGeometry(0.175, 0.148, 0.25, 12);
  const upperTorso = new THREE.CylinderGeometry(0.215, 0.172, 0.30, 12);
  const pelvisGeo = new THREE.CylinderGeometry(0.155, 0.175, 0.16, 12);
  const neck = new THREE.CylinderGeometry(0.056, 0.064, 0.10, 10);
  const belt = new THREE.CylinderGeometry(0.162, 0.166, 0.048, 12);
  const upperLimb = new THREE.CylinderGeometry(0.068, 0.054, 0.28, 10);
  const lowerLimb = new THREE.CylinderGeometry(0.052, 0.042, 0.27, 10);
  const shoe = new THREE.BoxGeometry(0.115, 0.095, 0.255);
  const shoeSole = new THREE.BoxGeometry(0.122, 0.032, 0.265);
  const hand = new THREE.CapsuleGeometry(0.038, 0.075, 4, 8);

  _sharedGeos = {
    cranium: new THREE.SphereGeometry(0.112, 14, 12),
    jaw: new THREE.SphereGeometry(0.088, 12, 10),
    nose: new THREE.ConeGeometry(0.022, 0.052, 6),
    ear: new THREE.SphereGeometry(0.022, 7, 6),
    hairCap: new THREE.SphereGeometry(0.119, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.62),
    hairBun: new THREE.SphereGeometry(0.068, 10, 8),
    capBrim: new THREE.BoxGeometry(0.19, 0.022, 0.13),
    eyeWhite: new THREE.SphereGeometry(0.018, 8, 6),
    eyeIris: new THREE.SphereGeometry(0.011, 8, 6),
    neck,
    upperTorso,
    lowerTorso,
    chestDetail: new THREE.BoxGeometry(0.11, 0.24, 0.04),
    belt,
    pelvisGeo,
    shoulderCap: new THREE.SphereGeometry(0.072, 10, 8),
    upperLimb,
    lowerLimb,
    hand,
    shoe,
    shoeSole,
    badge: new THREE.BoxGeometry(0.055, 0.065, 0.02),
  };
  return _sharedGeos;
}

const _skinTones = [0xe2b594, 0xd19b74, 0xb57b56, 0x8b583c, 0x6b422d, 0xe8c0a2];
const _hairColors = [0x14110f, 0x2b1e16, 0x4a3222, 0x1f1c1a, 0x6e4b2a, 0x0f0e0d];
const _pedOutfitCache = new Map<string, HumanOutfitPalette>();

function getRandomizedPalette(outfitId: HumanOutfitId, variantSeed?: number): HumanOutfitPalette {
  if (outfitId === 'police_officer' || (outfitId === 'player_street' && variantSeed === undefined)) {
    return HUMAN_OUTFITS[outfitId];
  }
  const key = `${outfitId}_${variantSeed ?? 0}`;
  if (variantSeed !== undefined && _pedOutfitCache.has(key)) {
    return _pedOutfitCache.get(key)!;
  }
  const base = HUMAN_OUTFITS[outfitId] || HUMAN_OUTFITS.player_street;
  const h = variantSeed !== undefined ? Math.abs(Math.sin(variantSeed * 12.9898 + 78.233) * 43758.5453) % 1 : 0;
  const idx = Math.floor(h * 100);
  const pal: HumanOutfitPalette = {
    ...base,
    skin: _skinTones[idx % _skinTones.length],
    hair: _hairColors[(idx * 3 + 1) % _hairColors.length],
  };
  if (variantSeed !== undefined) _pedOutfitCache.set(key, pal);
  return pal;
}

/**
 * Creates a realistic, anatomically proportioned, articulated GTA-style 3D human character (~1.78m tall).
 * Zero Roblox block cubes! Smooth organic proportions, realistic face/hair, collared layered streetwear,
 * full joint hierarchy for natural walking, sprinting, jumping, aiming, shooting, punching & kicking!
 */
export function createHumanCharacter(
  outfitId: HumanOutfitId = 'player_street',
  options?: { detailed?: boolean; isFemale?: boolean; variantSeed?: number }
): HumanCharacterRig {
  const detailed = options?.detailed ?? true;
  const isFemale = options?.isFemale ?? ((options?.variantSeed ?? 0) % 2 === 1);
  const pal = getRandomizedPalette(outfitId, options?.variantSeed);
  const geos = getSharedHumanGeos();
  const ownedMats: THREE.Material[] = [];

  const skinMat = new THREE.MeshStandardMaterial({ color: pal.skin, roughness: 0.64, metalness: 0.02 });
  const hairMat = new THREE.MeshStandardMaterial({ color: pal.hair, roughness: 0.78, metalness: 0.05 });
  const topMat = new THREE.MeshStandardMaterial({ color: pal.topColor, roughness: 0.74, metalness: 0.04 });
  const innerMat = new THREE.MeshStandardMaterial({ color: pal.innerColor, roughness: 0.82, metalness: 0.02 });
  const sleeveMat = new THREE.MeshStandardMaterial({ color: pal.sleeveColor, roughness: 0.74, metalness: 0.04 });
  const bottomMat = new THREE.MeshStandardMaterial({ color: pal.bottomColor, roughness: 0.80, metalness: 0.03 });
  const shoeMat = new THREE.MeshStandardMaterial({ color: pal.shoeColor, roughness: 0.58, metalness: 0.06 });
  const soleMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.85, metalness: 0.02 });
  const beltMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.45, metalness: 0.2 });
  const accentMat = new THREE.MeshStandardMaterial({ color: pal.accentColor, roughness: 0.35, metalness: 0.45 });
  ownedMats.push(skinMat, hairMat, topMat, innerMat, sleeveMat, bottomMat, shoeMat, soleMat, beltMat, accentMat);

  const root = new THREE.Group();
  root.name = `human_${outfitId}`;

  // Realistic human height ~1.78m (slightly leaner/scaled ~0.95 for varied height across citizens)
  const heightScale = isFemale ? 0.93 : 1.0 + ((options?.variantSeed ?? 0) % 5) * 0.014;
  const widthScale = isFemale ? 0.89 : 1.0;
  root.scale.set(widthScale * heightScale, heightScale, widthScale * heightScale);

  const pelvis = new THREE.Group();
  pelvis.position.y = 0.90;
  root.add(pelvis);

  // Pelvis / Waist / Jeans upper
  const pelvisMesh = new THREE.Mesh(geos.pelvisGeo, bottomMat);
  pelvisMesh.castShadow = detailed;
  pelvis.add(pelvisMesh);

  const beltMesh = new THREE.Mesh(geos.belt, beltMat);
  beltMesh.position.y = 0.085;
  pelvis.add(beltMesh);

  // Torso (sculpted tapered organic silhouette — NOT a box!)
  const torso = new THREE.Group();
  torso.position.y = 0.08;
  pelvis.add(torso);

  const lowerTorso = new THREE.Mesh(geos.lowerTorso, pal.hasJacket ? innerMat : topMat);
  lowerTorso.position.y = 0.14;
  lowerTorso.castShadow = detailed;
  torso.add(lowerTorso);

  const upperTorso = new THREE.Mesh(geos.upperTorso, topMat);
  upperTorso.position.y = 0.39;
  upperTorso.scale.set(1.0, 1.0, isFemale ? 0.88 : 0.94);
  upperTorso.castShadow = detailed;
  torso.add(upperTorso);

  // Open jacket lapels / inner shirt V-collar & chest tailoring detail
  if (detailed) {
    const shirtPlacket = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.36, 0.19), innerMat);
    shirtPlacket.position.set(0, 0.32, 0.015);
    torso.add(shirtPlacket);

    // Subtle collar / jacket trim
    const collarL = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.12, 0.14), topMat);
    collarL.position.set(-0.08, 0.50, 0.03);
    collarL.rotation.z = 0.26;
    const collarR = collarL.clone();
    collarR.position.x = 0.08;
    collarR.rotation.z = -0.26;
    torso.add(collarL, collarR);

    // Back jacket stripe / hood / shoulder yoke for authentic GTA silhouette from behind!
    const backYoke = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.14, 0.12), topMat);
    backYoke.position.set(0, 0.43, -0.14);
    if (outfitId === 'coastal_hoodie') {
      const hoodDrape = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), topMat);
      hoodDrape.position.set(0, 0.49, -0.13);
      hoodDrape.scale.set(1.15, 0.65, 0.85);
      torso.add(hoodDrape);
    } else {
      torso.add(backYoke);
    }
  }

  if (pal.isPolice) {
    // Gold police badge, duty belt, holster & shoulder epaulets
    const badge = new THREE.Mesh(geos.badge, accentMat);
    badge.position.set(-0.11, 0.42, 0.175);
    const dutyBelt = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.06, 0.28), beltMat);
    dutyBelt.position.set(0, -0.02, 0);
    const holster = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.18, 0.11), beltMat);
    holster.position.set(0.18, -0.06, 0.02);
    torso.add(badge, dutyBelt, holster);
  }

  // Neck & Anatomical Human Head (real cranium + jaw + nose + eyes + ears + styled hair!)
  const neckMesh = new THREE.Mesh(geos.neck, skinMat);
  neckMesh.position.y = 0.56;
  torso.add(neckMesh);

  const head = new THREE.Group();
  head.position.y = 0.63;
  torso.add(head);

  const cranium = new THREE.Mesh(geos.cranium, skinMat);
  cranium.position.set(0, 0.12, 0.0);
  cranium.scale.set(0.94, 1.12, 1.0);
  cranium.castShadow = detailed;
  head.add(cranium);

  const jaw = new THREE.Mesh(geos.jaw, skinMat);
  jaw.position.set(0, 0.045, 0.028);
  jaw.scale.set(0.95, 0.9, 0.98);
  head.add(jaw);

  // Real hair / cap silhouette (completely eliminates the bald Roblox cube-head look!)
  const hairCap = new THREE.Mesh(geos.hairCap, hairMat);
  hairCap.position.set(0, 0.145, -0.012);
  hairCap.scale.set(0.98, 1.12, 1.04);
  head.add(hairCap);

  if (pal.hairStyle === 'bun' || isFemale) {
    const bun = new THREE.Mesh(geos.hairBun, hairMat);
    bun.position.set(0, 0.17, -0.115);
    head.add(bun);
    // Side hair volume framing cheeks
    const sideHairL = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.16, 0.12), hairMat);
    sideHairL.position.set(-0.105, 0.08, -0.02);
    const sideHairR = sideHairL.clone();
    sideHairR.position.x = 0.105;
    head.add(sideHairL, sideHairR);
  } else if (pal.hairStyle === 'swept') {
    const quiff = new THREE.Mesh(new THREE.SphereGeometry(0.095, 10, 8), hairMat);
    quiff.position.set(0.02, 0.22, 0.05);
    quiff.scale.set(1.05, 0.55, 1.15);
    head.add(quiff);
  } else if (pal.hairStyle === 'cap' || pal.hairStyle === 'police_cap') {
    const capCrown = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.122, 0.09, 14), pal.isPolice ? topMat : accentMat);
    capCrown.position.set(0, 0.21, 0.0);
    const brim = new THREE.Mesh(geos.capBrim, beltMat);
    brim.position.set(0, 0.175, 0.135);
    head.add(capCrown, brim);
    if (pal.isPolice) {
      const capBadge = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.035, 0.02), accentMat);
      capBadge.position.set(0, 0.215, 0.118);
      head.add(capBadge);
    }
  }

  if (detailed) {
    // Nose, ears, eyes, brows -> unmistakably human face!
    const nose = new THREE.Mesh(geos.nose, skinMat);
    nose.position.set(0, 0.092, 0.115);
    nose.rotation.x = Math.PI * 0.42;
    head.add(nose);

    const earL = new THREE.Mesh(geos.ear, skinMat);
    earL.position.set(-0.108, 0.10, -0.005);
    const earR = earL.clone();
    earR.position.x = 0.108;
    head.add(earL, earR);

    const eyeWhiteMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.2 });
    const eyeIrisMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.15 });
    ownedMats.push(eyeWhiteMat, eyeIrisMat);
    for (const ex of [-0.038, 0.038]) {
      const ew = new THREE.Mesh(geos.eyeWhite, eyeWhiteMat);
      ew.position.set(ex, 0.125, 0.098);
      const ei = new THREE.Mesh(geos.eyeIris, eyeIrisMat);
      ei.position.set(ex, 0.125, 0.111);
      head.add(ew, ei);
    }
    // Eyebrows
    for (const bx of [-0.042, 0.042]) {
      const brow = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.013, 0.02), hairMat);
      brow.position.set(bx, 0.152, 0.105);
      head.add(brow);
    }
  }

  // --- Articulated Arms (organic shoulder cap -> upper arm -> elbow -> forearm -> hand) ---
  const buildArm = (side: -1 | 1) => {
    const shoulderX = side * (isFemale ? 0.205 : 0.232);
    const arm = new THREE.Group();
    arm.position.set(shoulderX, 0.46, 0);
    torso.add(arm);

    const cap = new THREE.Mesh(geos.shoulderCap, sleeveMat);
    cap.position.y = 0.01;
    const upper = new THREE.Mesh(geos.upperLimb, sleeveMat);
    upper.position.y = -0.145;
    upper.castShadow = detailed;
    arm.add(cap, upper);

    const forearm = new THREE.Group();
    forearm.position.y = -0.285;
    arm.add(forearm);

    const lower = new THREE.Mesh(geos.lowerLimb, sleeveMat);
    lower.position.y = -0.13;
    lower.castShadow = detailed;
    forearm.add(lower);

    const hand = new THREE.Mesh(geos.hand, skinMat);
    hand.position.y = -0.285;
    forearm.add(hand);

    return { arm, forearm };
  };

  const left = buildArm(-1);
  const right = buildArm(1);

  // Right-hand weapon socket (aligned so weapon points cleanly along +Z forward when arm raises!)
  const rightHandSocket = new THREE.Group();
  rightHandSocket.position.set(0, -0.29, 0.03);
  right.forearm.add(rightHandSocket);

  // --- Articulated Legs (hip -> thigh -> knee -> calf -> athletic shoe) ---
  const buildLeg = (side: -1 | 1) => {
    const hipX = side * 0.102;
    const leg = new THREE.Group();
    leg.position.set(hipX, -0.05, 0);
    pelvis.add(leg);

    const thigh = new THREE.Mesh(geos.upperLimb, bottomMat);
    thigh.scale.set(1.22, 1.32, 1.22);
    thigh.position.y = -0.22;
    thigh.castShadow = detailed;
    leg.add(thigh);

    const shin = new THREE.Group();
    shin.position.y = -0.44;
    leg.add(shin);

    const calf = new THREE.Mesh(geos.lowerLimb, bottomMat);
    calf.scale.set(1.12, 1.32, 1.12);
    calf.position.y = -0.20;
    calf.castShadow = detailed;
    shin.add(calf);

    const shoe = new THREE.Mesh(geos.shoe, shoeMat);
    shoe.position.set(0, -0.42, 0.055);
    shoe.castShadow = detailed;
    const sole = new THREE.Mesh(geos.shoeSole, soleMat);
    sole.position.set(0, -0.475, 0.055);
    shin.add(shoe, sole);

    return { leg, shin };
  };

  const leftL = buildLeg(-1);
  const rightL = buildLeg(1);

  return {
    root,
    pelvis,
    torso,
    head,
    leftArm: left.arm,
    leftForearm: left.forearm,
    rightArm: right.arm,
    rightForearm: right.forearm,
    rightHandSocket,
    leftLeg: leftL.leg,
    leftShin: leftL.shin,
    rightLeg: rightL.leg,
    rightShin: rightL.shin,
    outfitId,
    isFemale,
    phaseOffset: (options?.variantSeed ?? 0) * 1.37,
    walkCycle: 0,
    currentWeaponMesh: null,
    currentWeaponId: null,
    currentPose: 'none',
    recoilTimer: 0,
    meleeTimer: 0,
    meleeType: 'punch',
    ownedMats,
  };
}

export interface HumanAnimState {
  speedMps: number;
  isGrounded: boolean;
  isAiming: boolean;
  isSprinting: boolean;
  weaponPose: WeaponHoldPose;
}

/** Triggers visual weapon recoil or melee punch/kick animation */
export function triggerHumanAction(rig: HumanCharacterRig, action: 'recoil' | 'punch' | 'kick'): void {
  if (action === 'recoil') {
    rig.recoilTimer = 0.16;
  } else {
    rig.meleeTimer = 0.34;
    rig.meleeType = action;
  }
}

/**
 * Smoothly animates an articulated human rig for idle/walk/jog/sprint/jump/aim/shoot/punch/kick.
 */
export function animateHumanRig(
  rig: HumanCharacterRig,
  state: HumanAnimState,
  dt: number,
  time: number
): void {
  rig.currentPose = state.weaponPose;
  const speed = Math.abs(state.speedMps);
  const moveFactor = THREE.MathUtils.clamp(speed / 3.8, 0, 1);
  const sprintFactor = THREE.MathUtils.clamp((speed - 4.0) / 4.5, 0, 1);
  const freq = 4.2 + speed * 1.45;
  if (state.isGrounded && speed > 0.15) {
    rig.walkCycle += dt * freq;
  } else {
    rig.walkCycle += dt * 1.4;
  }

  const s = Math.sin(rig.walkCycle);
  const c = Math.cos(rig.walkCycle);
  const idleBreath = Math.sin(time * 2.2 + rig.phaseOffset) * 0.018;
  const lerpK = Math.min(1, dt * 14);

  if (rig.recoilTimer > 0) rig.recoilTimer = Math.max(0, rig.recoilTimer - dt);
  if (rig.meleeTimer > 0) rig.meleeTimer = Math.max(0, rig.meleeTimer - dt);
  const meleeProg = rig.meleeTimer > 0 ? Math.sin((1 - rig.meleeTimer / 0.34) * Math.PI) : 0;

  // Base pelvis height & subtle stride bob
  const strideBob = state.isGrounded ? Math.abs(s) * (0.032 + sprintFactor * 0.04) * moveFactor : 0.05;
  rig.pelvis.position.y = THREE.MathUtils.lerp(rig.pelvis.position.y, 0.90 + strideBob + idleBreath * 0.25, lerpK);

  // Torso lean & twist
  const targetTorsoPitch =
    state.isAiming
      ? 0.09
      : !state.isGrounded
        ? 0.14
        : moveFactor * (0.08 + sprintFactor * 0.18);
  rig.torso.rotation.x = THREE.MathUtils.lerp(rig.torso.rotation.x, targetTorsoPitch, lerpK);
  rig.torso.rotation.y = THREE.MathUtils.lerp(
    rig.torso.rotation.y,
    state.isAiming ? -0.18 : s * 0.09 * moveFactor,
    lerpK
  );
  rig.head.rotation.x = THREE.MathUtils.lerp(rig.head.rotation.x, state.isAiming ? -0.06 : -targetTorsoPitch * 0.5, lerpK);

  // Legs animation (grounded stride vs airborne jump tuck vs melee kick)
  let lHipTarget = 0;
  let rHipTarget = 0;
  let lKneeTarget = 0;
  let rKneeTarget = 0;

  if (!state.isGrounded) {
    lHipTarget = -0.58;
    lKneeTarget = 0.85;
    rHipTarget = 0.32;
    rKneeTarget = 0.65;
  } else if (rig.meleeTimer > 0 && rig.meleeType === 'kick') {
    rHipTarget = -1.25 * meleeProg;
    rKneeTarget = 0.25 * (1 - meleeProg);
    lHipTarget = 0.15 * meleeProg;
  } else {
    const legAmp = 0.56 + sprintFactor * 0.42;
    lHipTarget = s * legAmp * moveFactor;
    rHipTarget = -s * legAmp * moveFactor;
    lKneeTarget = Math.max(0, -c * (0.72 + sprintFactor * 0.5) * moveFactor);
    rKneeTarget = Math.max(0, c * (0.72 + sprintFactor * 0.5) * moveFactor);
  }

  rig.leftLeg.rotation.x = THREE.MathUtils.lerp(rig.leftLeg.rotation.x, lHipTarget, lerpK);
  rig.rightLeg.rotation.x = THREE.MathUtils.lerp(rig.rightLeg.rotation.x, rHipTarget, lerpK);
  rig.leftShin.rotation.x = THREE.MathUtils.lerp(rig.leftShin.rotation.x, lKneeTarget, lerpK);
  rig.rightShin.rotation.x = THREE.MathUtils.lerp(rig.rightShin.rotation.x, rKneeTarget, lerpK);

  // Arms animation (weapon holding, aiming, shooting recoil, melee punch, or natural swing!)
  const recoilKick = rig.recoilTimer > 0 ? (rig.recoilTimer / 0.16) * 0.28 : 0;
  let lArmX = -s * (0.52 + sprintFactor * 0.35) * moveFactor;
  let rArmX = s * (0.52 + sprintFactor * 0.35) * moveFactor;
  let lArmZ = -0.08;
  let rArmZ = 0.08;
  let lForeX = -0.22 - moveFactor * 0.35 - sprintFactor * 0.45;
  let rForeX = -0.22 - moveFactor * 0.35 - sprintFactor * 0.45;

  if (!state.isGrounded) {
    lArmX = -0.85;
    rArmX = -0.85;
    lArmZ = -0.35;
    rArmZ = 0.35;
  } else if (rig.meleeTimer > 0 && rig.meleeType === 'punch') {
    rArmX = -1.55 * meleeProg - 0.3;
    rForeX = -0.15;
    lArmX = -0.45;
    lForeX = -1.15;
  } else if (state.weaponPose === 'pistol') {
    if (state.isAiming) {
      rArmX = -1.52 + recoilKick;
      rForeX = -0.08;
      rArmZ = 0.06;
      lArmX = -1.22;
      lForeX = -0.42;
      lArmZ = 0.32;
    } else {
      rArmX = -0.68 + s * 0.16 * moveFactor + recoilKick * 0.5;
      rForeX = -0.55;
      rArmZ = 0.12;
      lArmX = -s * 0.38 * moveFactor;
      lForeX = -0.35;
    }
  } else if (state.weaponPose === 'two_handed' || state.weaponPose === 'rpg') {
    if (state.isAiming) {
      rArmX = -1.28 + recoilKick;
      rForeX = -0.45 + recoilKick * 0.5;
      rArmZ = 0.14;
      lArmX = -1.18;
      lForeX = -0.62;
      lArmZ = 0.42;
    } else {
      // Tactical low-ready carry across chest (iconic GTA V / tactical third-person stance!)
      rArmX = -0.78 + s * 0.14 * moveFactor + recoilKick * 0.6;
      rForeX = -0.72;
      rArmZ = 0.22;
      lArmX = -0.92;
      lForeX = -0.85;
      lArmZ = 0.38;
    }
  } else if (state.weaponPose === 'melee') {
    rArmX = -0.45 + s * 0.22 * moveFactor;
    rForeX = -0.95;
    rArmZ = 0.16;
    lArmX = -0.28 - s * 0.25 * moveFactor;
    lForeX = -0.82;
  }

  rig.leftArm.rotation.x = THREE.MathUtils.lerp(rig.leftArm.rotation.x, lArmX, lerpK);
  rig.rightArm.rotation.x = THREE.MathUtils.lerp(rig.rightArm.rotation.x, rArmX, lerpK);
  rig.leftArm.rotation.z = THREE.MathUtils.lerp(rig.leftArm.rotation.z, lArmZ, lerpK);
  rig.rightArm.rotation.z = THREE.MathUtils.lerp(rig.rightArm.rotation.z, rArmZ, lerpK);
  rig.leftForearm.rotation.x = THREE.MathUtils.lerp(rig.leftForearm.rotation.x, lForeX, lerpK);
  rig.rightForearm.rotation.x = THREE.MathUtils.lerp(rig.rightForearm.rotation.x, rForeX, lerpK);
}

export function disposeHumanCharacter(rig: HumanCharacterRig): void {
  for (const m of rig.ownedMats) m.dispose();
  rig.ownedMats.length = 0;
}
