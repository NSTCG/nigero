import * as THREE from 'three';
import { LabLayout, PlayerSnapshot } from '../types';

/**
 * ============================================================================
 * NIGERO // CHARACTERS — THE COUPLE (Player + Partner)
 * ----------------------------------------------------------------------------
 * ALL character generation lives in THIS file and nowhere else:
 *   • 3D model generation  — lofted-surface geometry, sculpted hand rigs,
 *     the luxury bio-watch mesh, and the semi-body avatar (torso/head/visor)
 *     used for the partner (and the local player in split-screen).
 *   • Texture generation   — the circular bio-watch radar texture
 *     (`WristWatchRenderer`), consumed by the watch mesh screen.
 *   • Shaders / materials  — every character material (suit, plate, visor,
 *     skin, glove, titanium, glow accents, camera fade curtain) is defined
 *     by the factories below, so the couple's look is tuned in one place.
 *
 * `playerController.ts` keeps only controller logic (movement, camera,
 * state, animation timing) and imports the generated rigs from here.
 * The monster (Specimen) is deliberately NOT here — see `specimen.ts`.
 * ============================================================================
 */

// ============================================================================
// GEOMETRY GENERATION
// ============================================================================

/**
 * Generates a single smoothly-lofted organic BufferGeometry mesh along Z
 * from cross-section stations so the palm, carpus, wrist, and forearm blend seamlessly.
 */
export function createLoftedSurface(
  stations: {
    z: number;
    cx: number;
    cy: number;
    rx: number;
    ry: number;
    archY?: number;
    cupY?: number;
  }[],
  radialSegments = 24
): THREE.BufferGeometry {
  const rings = stations.length;
  const stride = radialSegments + 1;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < rings; i++) {
    const s = stations[i];
    const vCoord = i / (rings - 1);
    const arch = s.archY ?? 0;
    const cup = s.cupY ?? 0;

    for (let j = 0; j <= radialSegments; j++) {
      const uCoord = j / radialSegments;
      const a = uCoord * Math.PI * 2;
      const cosA = Math.cos(a);
      const sinA = Math.sin(a);

      // Squircle-blended anatomical oval + dorsal arch & hollow palm cup
      const sqPow = 0.86;
      const sx = Math.sign(cosA) * Math.pow(Math.abs(cosA), sqPow);
      const sy = Math.sign(sinA) * Math.pow(Math.abs(sinA), sqPow);

      let x = s.cx + sx * s.rx;
      let y = s.cy + sy * s.ry;

      // Dorsal arch along top (+Y), subtle palm hollow on underside (-Y)
      if (sinA > 0) {
        y += arch * Math.pow(sinA, 1.5);
      } else {
        y += cup * Math.pow(-sinA, 1.5);
      }

      // Pinch metacarpal edges slightly for realistic palm profile
      if (Math.abs(cosA) > 0.7) {
        x *= 0.985;
      }

      positions.push(x, y, s.z);
      uvs.push(uCoord, vCoord);
    }
  }

  const flipWinding =
    rings >= 2 && stations[rings - 1].z > stations[0].z;

  for (let i = 0; i < rings - 1; i++) {
    for (let j = 0; j < radialSegments; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = (i + 1) * stride + (j + 1);
      const d = i * stride + (j + 1);
      if (flipWinding) {
        indices.push(a, d, b);
        indices.push(b, d, c);
      } else {
        indices.push(a, b, d);
        indices.push(b, c, d);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// ============================================================================
// MATERIALS / SHADERS
// ============================================================================

/** Per-character accent identity: P1 teal (0x2ec4b6), P2 blue (0x3b82f6). */
export function getCharacterAccentColor(index: number): number {
  return index === 0 ? 0x2ec4b6 : 0x3b82f6;
}

/** Bio-watch materials (titanium case, carbon, cyan glow, strap). */
export function createBioWatchMaterials() {
  return {
    titaniumMat: new THREE.MeshStandardMaterial({
      color: 0x42505d,
      metalness: 0.9,
      roughness: 0.22,
    }),
    darkCarbonMat: new THREE.MeshStandardMaterial({
      color: 0x0f151b,
      metalness: 0.42,
      roughness: 0.48,
    }),
    cyanAccentMat: new THREE.MeshStandardMaterial({
      color: 0x39e5c6,
      emissive: 0x18b599,
      emissiveIntensity: 1.2,
      roughness: 0.2,
    }),
    strapMat: new THREE.MeshStandardMaterial({
      color: 0x161f27,
      roughness: 0.72,
      metalness: 0.16,
    }),
  };
}

/** Hand-rig materials. Trim accent follows hand side (left teal / right blue). */
export function createHandMaterials(isLeft: boolean) {
  return {
    skinMat: new THREE.MeshStandardMaterial({
      color: 0x997764,
      roughness: 0.62,
      metalness: 0.04,
    }),
    nailMat: new THREE.MeshStandardMaterial({
      color: 0xb99a89,
      roughness: 0.38,
      metalness: 0.06,
    }),
    gloveMat: new THREE.MeshStandardMaterial({
      color: 0x1b242c,
      roughness: 0.56,
      metalness: 0.24,
    }),
    sleeveFabricMat: new THREE.MeshStandardMaterial({
      color: 0x222d37,
      roughness: 0.72,
      metalness: 0.16,
    }),
    armorMat: new THREE.MeshStandardMaterial({
      color: 0x33424e,
      roughness: 0.34,
      metalness: 0.7,
    }),
    trimMat: new THREE.MeshStandardMaterial({
      color: isLeft ? 0x2ec4b6 : 0x3b82f6,
      emissive: isLeft ? 0x12665e : 0x164187,
      emissiveIntensity: 0.8,
      roughness: 0.25,
    }),
  };
}

/**
 * Semi-body avatar materials for Player (index 0) / Partner (index 1).
 * `suitColor` is the character's identity accent used by the visor/glow.
 */
export function createCharacterAvatarMaterials(index: number) {
  const suitColor = getCharacterAccentColor(index);
  return {
    suitColor,
    suitMat: new THREE.MeshStandardMaterial({
      color: 0x1a242c,
      roughness: 0.62,
      metalness: 0.28,
    }),
    plateMat: new THREE.MeshStandardMaterial({
      color: 0x344350,
      roughness: 0.32,
      metalness: 0.74,
    }),
    darkTrimMat: new THREE.MeshStandardMaterial({
      color: 0x10171d,
      roughness: 0.45,
      metalness: 0.55,
    }),
    visorGlassMat: new THREE.MeshStandardMaterial({
      color: 0x123244,
      emissive: suitColor,
      emissiveIntensity: 0.55,
      roughness: 0.14,
      metalness: 0.82,
    }),
    visorGlowMat: new THREE.MeshStandardMaterial({
      color: 0xaaf7ff,
      emissive: suitColor,
      emissiveIntensity: 1.15,
      roughness: 0.2,
    }),
  };
}
export type CharacterAvatarMaterials = ReturnType<
  typeof createCharacterAvatarMaterials
>;

/** Fullscreen black dimming curtain mounted inside a character camera. */
export function createCameraFadeCurtain(): {
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
} {
  const material = new THREE.MeshBasicMaterial({
    color: 0x000000,
    transparent: true,
    opacity: 0,
    side: THREE.BackSide,
    depthTest: false,
    depthWrite: false,
    fog: false,
    toneMapped: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 8), material);
  mesh.renderOrder = 9999;
  mesh.frustumCulled = false;
  mesh.visible = false;
  return { mesh, material };
}

// ============================================================================
// MODEL GENERATION — BIO-WATCH (worn by both characters on the left wrist)
// ============================================================================

/**
 * Builds a high-detail tactical Bio-Watch whose contoured strap wraps directly
 * around the forearm/wrist while the chamfered titanium dial housing sits cleanly ON TOP.
 * The circular screen displays `watchTexture` (see WristWatchRenderer below).
 */
export function createLuxuryBioWatchMesh(
  watchTexture: THREE.Texture
): THREE.Group {
  const watch = new THREE.Group();
  const { titaniumMat, darkCarbonMat, cyanAccentMat, strapMat } =
    createBioWatchMaterials();

  // Elliptical watch strap contoured snugly around forearm cross-section (center at y = -0.025 below watch bottom)
  // Using extruded cross-section torus scaled flat along Z (wide cuff strap) and oval around wrist (rx=0.041, ry=0.029)
  const strapLoop = new THREE.Mesh(
    new THREE.TorusGeometry(1.0, 0.14, 12, 32),
    strapMat
  );
  strapLoop.position.set(0, -0.029, 0);
  strapLoop.scale.set(0.042, 0.0285, 0.155);
  watch.add(strapLoop);

  // Subtle ribbed strap keepers & clasp on underside of wrist
  for (const lz of [-0.046, 0.046]) {
    const keeper = new THREE.Mesh(
      new THREE.TorusGeometry(1.0, 0.06, 8, 28),
      titaniumMat
    );
    keeper.position.set(0, -0.029, lz);
    keeper.scale.set(0.0435, 0.03, 0.055);
    watch.add(keeper);
  }

  // Case back resting cleanly ON TOP of the strap's top saddle (y = -0.002 .. +0.015)
  const caseBack = new THREE.Mesh(
    new THREE.CylinderGeometry(0.042, 0.036, 0.006, 16),
    darkCarbonMat
  );
  caseBack.position.y = -0.002;
  watch.add(caseBack);

  // Chamfered octagonal titanium main housing sitting proudly on top of strap
  const caseBody = new THREE.Mesh(
    new THREE.CylinderGeometry(0.048, 0.051, 0.013, 8),
    titaniumMat
  );
  caseBody.rotation.y = Math.PI / 8;
  caseBody.position.y = 0.0065;
  watch.add(caseBody);

  // Inner dark carbon ring + luminous cyan bezel ring
  const innerBezel = new THREE.Mesh(
    new THREE.CylinderGeometry(0.042, 0.045, 0.0145, 24),
    darkCarbonMat
  );
  innerBezel.position.y = 0.007;
  watch.add(innerBezel);

  const glowRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.041, 0.0022, 8, 32),
    cyanAccentMat
  );
  glowRing.rotation.x = Math.PI / 2;
  glowRing.position.y = 0.0146;
  watch.add(glowRing);

  // Angled curved lugs seamlessly bridging case to top of strap
  for (const s of [-1, 1]) {
    const lug = new THREE.Mesh(
      new THREE.CylinderGeometry(0.014, 0.017, 0.022, 8),
      titaniumMat
    );
    lug.rotation.z = Math.PI / 2;
    lug.rotation.y = Math.PI / 2;
    lug.position.set(0, 0.001, s * 0.049);
    lug.scale.set(0.75, 1.0, 0.55);
    watch.add(lug);
  }

  // Knurled Crown + 2 Tactical Side Pushers
  const crown = new THREE.Mesh(
    new THREE.CylinderGeometry(0.006, 0.006, 0.012, 10),
    titaniumMat
  );
  crown.rotation.z = Math.PI / 2;
  crown.position.set(0.052, 0.007, 0);
  watch.add(crown);

  for (const pz of [-0.019, 0.019]) {
    const pusher = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0038, 0.0038, 0.01, 8),
      cyanAccentMat
    );
    pusher.rotation.z = Math.PI / 2;
    pusher.position.set(0.049, 0.007, pz);
    watch.add(pusher);
  }

  // Circular OLED Radar Screen on top of watch housing
  const screen = new THREE.Mesh(
    new THREE.CircleGeometry(0.039, 32),
    new THREE.MeshBasicMaterial({ map: watchTexture, toneMapped: false })
  );
  screen.rotation.x = -Math.PI / 2;
  screen.position.y = 0.015;
  watch.add(screen);
  watch.userData.screen = screen;

  return watch;
}

// ============================================================================
// MODEL GENERATION — HANDS (shared by Player FP, Partner avatar, VR hands)
// ============================================================================

export interface ArticulatedFinger {
  prox: THREE.Group;
  mid: THREE.Group;
  dist: THREE.Group;
}

export interface RealisticHandRig {
  root: THREE.Group;
  wristPivot: THREE.Group;
  watchMount: THREE.Group;
  thumbProx: THREE.Group;
  thumbDist: THREE.Group;
  fingers: ArticulatedFinger[]; // [index, middle, ring, pinky]
  laserLine: THREE.Line;
  laserDot: THREE.Mesh;
}

/**
 * Builds a smooth, continuously-merged anatomical hand + detailed tactical forearm/wrist cuff rig.
 */
export function createRealisticHandRig(isLeft: boolean): RealisticHandRig {
  const root = new THREE.Group();
  const wristPivot = new THREE.Group();
  root.add(wristPivot);

  const { skinMat, nailMat, gloveMat, sleeveFabricMat, armorMat, trimMat } =
    createHandMaterials(isLeft);

  const sideSign = isLeft ? 1 : -1;

  // =========================================================================
  // 1. CONTINUOUSLY MERGED SKIN WRIST -> PALM -> KNUCKLE BRIDGE (NO BLOCKS!)
  // =========================================================================
  const wristPalmGeo = createLoftedSurface(
    [
      { z: 0.048, cx: 0, cy: -0.002, rx: 0.031, ry: 0.022, archY: 0.002, cupY: 0.0 },
      { z: 0.024, cx: 0, cy: -0.001, rx: 0.031, ry: 0.020, archY: 0.002, cupY: 0.0 },
      { z: 0.002, cx: 0, cy: 0.0, rx: 0.034, ry: 0.017, archY: 0.003, cupY: -0.001 },
      { z: -0.022, cx: sideSign * 0.004, cy: 0.001, rx: 0.041, ry: 0.015, archY: 0.004, cupY: 0.002 },
      { z: -0.048, cx: sideSign * 0.001, cy: 0.001, rx: 0.042, ry: 0.014, archY: 0.004, cupY: 0.002 },
      { z: -0.068, cx: 0, cy: 0.001, rx: 0.040, ry: 0.0125, archY: 0.003, cupY: 0.001 },
      { z: -0.077, cx: 0, cy: 0.001, rx: 0.035, ry: 0.0095, archY: 0.001, cupY: 0.0 },
      { z: -0.081, cx: 0, cy: 0.001, rx: 0.012, ry: 0.004, archY: 0.0, cupY: 0.0 },
    ],
    26
  );
  const handCore = new THREE.Mesh(wristPalmGeo, gloveMat);
  wristPivot.add(handCore);

  // Smooth sculpted thenar muscle bulge & backhand ergonomic composite shell
  const thenarPad = new THREE.Mesh(
    new THREE.SphereGeometry(0.024, 14, 12),
    gloveMat
  );
  thenarPad.scale.set(0.92, 0.56, 1.38);
  thenarPad.position.set(sideSign * 0.024, -0.006, -0.019);
  wristPivot.add(thenarPad);

  const dorsalShell = new THREE.Mesh(
    new THREE.SphereGeometry(0.038, 16, 12),
    armorMat
  );
  dorsalShell.scale.set(1.02, 0.24, 0.85);
  dorsalShell.position.set(0, 0.011, -0.036);
  wristPivot.add(dorsalShell);

  const knuckleArch = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.009, 0.062, 6, 12),
    armorMat
  );
  knuckleArch.rotation.z = Math.PI / 2;
  knuckleArch.scale.set(1.0, 0.72, 1.0);
  knuckleArch.position.set(0, 0.0095, -0.068);
  wristPivot.add(knuckleArch);

  // =========================================================================
  // 2. DETAILED FOREARM + WRIST CUFF + COMPRESSION BELLOWS + BRACER
  // =========================================================================
  const forearmGeo = createLoftedSurface(
    [
      { z: 0.29, cx: 0, cy: -0.007, rx: 0.052, ry: 0.043, archY: 0.002 },
      { z: 0.22, cx: 0, cy: -0.006, rx: 0.048, ry: 0.039, archY: 0.002 },
      { z: 0.145, cx: 0, cy: -0.004, rx: 0.043, ry: 0.032, archY: 0.002 },
      { z: 0.088, cx: 0, cy: -0.002, rx: 0.039, ry: 0.028, archY: 0.002 },
      { z: 0.054, cx: 0, cy: -0.002, rx: 0.037, ry: 0.0255, archY: 0.002 },
      { z: 0.032, cx: 0, cy: -0.002, rx: 0.0335, ry: 0.023, archY: 0.001 },
    ],
    24
  );
  const forearmMesh = new THREE.Mesh(forearmGeo, sleeveFabricMat);
  wristPivot.add(forearmMesh);

  // Ribbed neoprene compression rings near the wrist seal
  for (let rIdx = 0; rIdx < 4; rIdx++) {
    const rz = 0.034 + rIdx * 0.011;
    const rib = new THREE.Mesh(
      new THREE.TorusGeometry(1.0, 0.09, 8, 22),
      gloveMat
    );
    rib.position.set(0, -0.002, rz);
    rib.scale.set(0.0355 + rIdx * 0.0007, 0.0245 + rIdx * 0.0006, 0.038);
    wristPivot.add(rib);
  }

  // Biometric Sleeve Gasket Ring + Metallic Latch Collar at wrist junction
  const wristSeal = new THREE.Mesh(
    new THREE.TorusGeometry(1.0, 0.095, 10, 24),
    trimMat
  );
  wristSeal.position.set(0, -0.002, 0.027);
  wristSeal.scale.set(0.034, 0.023, 0.042);
  wristPivot.add(wristSeal);

  // Outer Forearm Composite Bracer Spine + Side Fasteners (sits cleanly behind watch mount)
  const bracerSpine = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.018, 0.145, 6, 12),
    armorMat
  );
  bracerSpine.rotation.x = Math.PI / 2;
  bracerSpine.scale.set(1.45, 0.36, 1.0);
  bracerSpine.position.set(0, 0.028, 0.175);
  wristPivot.add(bracerSpine);

  const bracerConduit = new THREE.Mesh(
    new THREE.CylinderGeometry(0.003, 0.003, 0.14, 8),
    trimMat
  );
  bracerConduit.rotation.x = Math.PI / 2;
  bracerConduit.position.set(sideSign * 0.022, 0.022, 0.17);
  wristPivot.add(bracerConduit);

  for (const fz of [0.115, 0.175, 0.235]) {
    for (const fs of [-1, 1]) {
      const stud = new THREE.Mesh(
        new THREE.CylinderGeometry(0.004, 0.004, 0.005, 8),
        armorMat
      );
      stud.rotation.z = fs * 0.9;
      stud.position.set(fs * 0.038, 0.006, fz);
      wristPivot.add(stud);
    }
  }

  // Exact Watch Mount Anchor ON TOP OF the forearm/wrist contour (z = 0.078, y = top radius +0.026)
  // Watch strap drops -0.029 from watchMount, wrapping cleanly around the forearm centered at y = -0.003!
  const watchMount = new THREE.Group();
  watchMount.position.set(0, 0.0265, 0.078);
  watchMount.rotation.set(0.04, 0, 0);
  wristPivot.add(watchMount);

  // =========================================================================
  // 3. SMOOTH ORGANIC 2-JOINT THUMB & 4x 3-PHALANX FINGERS (CAPSULES + NAILS)
  // =========================================================================
  const makeCapsulePhalanx = (
    rBase: number,
    rTip: number,
    len: number,
    mat: THREE.Material,
    withNail = false
  ): THREE.Group => {
    const g = new THREE.Group();
    const kSphere = new THREE.Mesh(new THREE.SphereGeometry(rBase, 10, 8), mat);
    kSphere.scale.set(1.0, 0.88, 1.0);
    g.add(kSphere);

    const shaft = new THREE.Mesh(
      new THREE.CylinderGeometry(rTip, rBase * 0.98, len, 12),
      mat
    );
    shaft.rotation.x = Math.PI / 2;
    shaft.position.z = -len * 0.5;
    shaft.scale.set(1.02, 1.0, 0.86);
    g.add(shaft);

    const tip = new THREE.Mesh(new THREE.SphereGeometry(rTip, 10, 8), mat);
    tip.position.z = -len;
    tip.scale.set(1.0, 0.86, 1.15);
    g.add(tip);

    if (withNail) {
      const nail = new THREE.Mesh(
        new THREE.SphereGeometry(rTip * 0.72, 8, 6),
        nailMat
      );
      nail.scale.set(0.95, 0.25, 1.25);
      nail.position.set(0, rTip * 0.74, -len * 0.74);
      g.add(nail);
    }
    return g;
  };

  // Thumb
  const thumbProx = new THREE.Group();
  thumbProx.position.set(sideSign * 0.036, -0.004, -0.016);
  thumbProx.rotation.z = sideSign * 0.44;
  thumbProx.rotation.y = sideSign * -0.46;
  thumbProx.add(makeCapsulePhalanx(0.0118, 0.0098, 0.034, skinMat));

  const thumbDist = new THREE.Group();
  thumbDist.position.set(0, 0, -0.034);
  thumbDist.add(makeCapsulePhalanx(0.0098, 0.008, 0.028, skinMat, true));
  thumbProx.add(thumbDist);
  wristPivot.add(thumbProx);

  // Fingers [index, middle, ring, pinky]
  const fingers: ArticulatedFinger[] = [];
  const xOffsets = isLeft
    ? [0.0285, 0.0095, -0.0095, -0.028]
    : [-0.0285, -0.0095, 0.0095, 0.028];
  const lengths = [0.072, 0.079, 0.072, 0.058];
  const radii = [0.0088, 0.0093, 0.0088, 0.0076];

  for (let i = 0; i < 4; i++) {
    const L1 = lengths[i] * 0.45;
    const L2 = lengths[i] * 0.31;
    const L3 = lengths[i] * 0.24;
    const r = radii[i];

    const prox = new THREE.Group();
    prox.position.set(xOffsets[i], 0.001, -0.072);
    prox.add(makeCapsulePhalanx(r * 1.06, r * 0.92, L1, gloveMat));

    const mid = new THREE.Group();
    mid.position.set(0, 0, -L1);
    mid.add(makeCapsulePhalanx(r * 0.92, r * 0.8, L2, skinMat));

    const dist = new THREE.Group();
    dist.position.set(0, 0, -L2);
    dist.add(makeCapsulePhalanx(r * 0.8, r * 0.64, L3, skinMat, true));

    mid.add(dist);
    prox.add(mid);
    wristPivot.add(prox);
    fingers.push({ prox, mid, dist });
  }

  // Right-hand pointer laser for VR & 3D spatial UI
  const rayGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0, 0, -0.07),
    new THREE.Vector3(0, 0, -4.5),
  ]);
  const laserLine = new THREE.Line(
    rayGeo,
    new THREE.LineBasicMaterial({
      color: 0x39e5c6,
      transparent: true,
      opacity: 0.65,
      toneMapped: false,
    })
  );
  laserLine.visible = false;
  wristPivot.add(laserLine);

  const laserDot = new THREE.Mesh(
    new THREE.SphereGeometry(0.015, 8, 8),
    new THREE.MeshBasicMaterial({ color: 0x39e5c6, toneMapped: false })
  );
  laserDot.visible = false;
  wristPivot.add(laserDot);

  return {
    root,
    wristPivot,
    watchMount,
    thumbProx,
    thumbDist,
    fingers,
    laserLine,
    laserDot,
  };
}

/**
 * Smoothly curls multi-jointed hand fingers & thumb based on analog trigger & grip values [0..1].
 */
export function animateHandFingers(
  hand: RealisticHandRig,
  trigger01: number,
  grip01: number
): void {
  const t = Math.max(0, Math.min(1, trigger01));
  const g = Math.max(0, Math.min(1, grip01));

  // Index finger responds mainly to analog trigger pull
  const idxCurl = Math.max(t * 0.95, g * 0.55);
  const f0 = hand.fingers[0];
  f0.prox.rotation.x = -0.14 - idxCurl * 0.92;
  f0.mid.rotation.x = -0.18 - idxCurl * 1.15;
  f0.dist.rotation.x = -0.12 - idxCurl * 0.78;

  // Middle, ring, pinky respond to grip + slight sympathetic trigger follow-through
  for (let i = 1; i < 4; i++) {
    const fi = hand.fingers[i];
    const curl = Math.min(1, g * (0.9 + i * 0.04) + t * 0.16);
    fi.prox.rotation.x = -0.12 - curl * 1.02;
    fi.mid.rotation.x = -0.18 - curl * 1.24;
    fi.dist.rotation.x = -0.12 - curl * 0.85;
  }

  // Thumb opposes slightly inward during squeeze/trigger
  const thumbCurl = Math.max(t * 0.45, g * 0.78);
  hand.thumbProx.rotation.x = -0.1 - thumbCurl * 0.52;
  hand.thumbDist.rotation.x = -0.12 - thumbCurl * 0.68;
}

// ============================================================================
// TEXTURE GENERATION — BIO-WATCH RADAR SCREEN
// ============================================================================

/**
 * Renders the circular rotating Wrist Watch radar map texture:
 * - Rotates with the character's facing direction so whatever direction the
 *   player looks is ALWAYS straight UP (12 o'clock) on the circular map.
 * - Shows discovered rooms, shelves, hiding lockers, and ONLY characters
 *   (never the monster).
 * - Shows the Exit Door icon ONLY AFTER the exit door has been discovered.
 */
export class WristWatchRenderer {
  public readonly canvas: HTMLCanvasElement;
  public readonly ctx: CanvasRenderingContext2D;
  public readonly texture: THREE.CanvasTexture;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 256;
    this.canvas.height = 256;
    this.ctx = this.canvas.getContext('2d')!;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    // Crisp flat UI texture: no mip blur, unaffected by room brightness
    this.texture.generateMipmaps = false;
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
  }

  public render(
    layout: LabLayout,
    players: PlayerSnapshot[],
    exitDiscovered: boolean,
    hasKey: boolean,
    hudMirrorCanvas?: HTMLCanvasElement | null,
    localPlayerIndex = 0
  ): void {
    const { ctx, canvas } = this;
    const size = canvas.width;
    const cx = size / 2;
    const cy = size / 2;
    const radius = size / 2 - 6;

    const localP = players[localPlayerIndex] ?? players[0];
    const pxCenter = localP ? localP.x : 9;
    const pzCenter = localP ? localP.z : 9;
    const playerYaw = localP ? localP.yaw : 0;

    // Pixels per world meter on the circular watch radar
    const pxPerMeter = 4.6;
    const cellPx = layout.cellSize * pxPerMeter;

    ctx.clearRect(0, 0, size, size);

    // Circular radar background + clipping mask
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fillStyle = '#040d14';
    ctx.fill();
    ctx.clip();

    // Subtle concentric radar rings
    ctx.strokeStyle = 'rgba(57, 229, 198, 0.12)';
    ctx.lineWidth = 1;
    for (const r of [radius * 0.35, radius * 0.68]) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Rotate & translate world around the local player's position and facing yaw
    // so player's forward view (-sin(yaw), -cos(yaw)) always points UP!
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(playerYaw);
    ctx.translate(-pxCenter * pxPerMeter, -pzCenter * pxPerMeter);

    const allDiscovered = new Set<string>();
    for (const p of players) {
      for (const k of p.discoveredCells) allDiscovered.add(k);
    }

    // Draw maze cells
    for (let z = 0; z < layout.gridSize; z++) {
      for (let x = 0; x < layout.gridSize; x++) {
        const kind = layout.cells[z][x];
        if (kind === 'wall') continue;

        const rx = x * cellPx;
        const rz = z * cellPx;
        const disc = allDiscovered.has(`${x},${z}`);
        ctx.fillStyle =
          kind === 'pod-room'
            ? disc
              ? '#154450'
              : '#0b222a'
            : disc
              ? '#183f4f'
              : '#0a1c25';
        ctx.fillRect(rx + 0.5, rz + 0.5, cellPx - 1, cellPx - 1);

        if (disc) {
          ctx.strokeStyle = 'rgba(57, 229, 198, 0.34)';
          ctx.lineWidth = 1;
          ctx.strokeRect(rx + 0.5, rz + 0.5, cellPx - 1, cellPx - 1);
        }
      }
    }

    // Draw discovered Shelves & Hiding Spots
    for (const s of layout.shelves) {
      if (!allDiscovered.has(`${s.cellX},${s.cellZ}`)) continue;
      const sx = s.x * pxPerMeter;
      const sz = s.z * pxPerMeter;
      ctx.fillStyle = s.opened ? '#576574' : '#ffa502';
      ctx.fillRect(sx - 3, sz - 3, 6, 6);
    }

    for (const h of layout.hidingSpots) {
      if (!allDiscovered.has(`${h.cellX},${h.cellZ}`)) continue;
      const hx = h.x * pxPerMeter;
      const hz = h.z * pxPerMeter;
      ctx.strokeStyle = '#2ed573';
      ctx.lineWidth = 1.4;
      ctx.strokeRect(hx - 3, hz - 3, 6, 6);
    }

    // Exit door marker ONLY visible after discovery!
    if (exitDiscovered) {
      const ex = layout.exitPosition.x * pxPerMeter;
      const ez = layout.exitPosition.z * pxPerMeter;
      ctx.fillStyle = hasKey ? '#2ed573' : '#ffa502';
      ctx.beginPath();
      ctx.arc(ex, ez, 7.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }

    // Draw Teammates (never monster!)
    for (const p of players) {
      if (p.index === localPlayerIndex) continue;
      const px = p.x * pxPerMeter;
      const pz = p.z * pxPerMeter;
      ctx.save();
      ctx.translate(px, pz);
      ctx.rotate(-p.yaw);
      if (p.downed) {
        ctx.fillStyle = '#ff4757';
        ctx.beginPath();
        ctx.arc(0, 0, 6, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = '#54a0ff';
        ctx.beginPath();
        ctx.moveTo(0, -7);
        ctx.lineTo(5, 5);
        ctx.lineTo(0, 2.5);
        ctx.lineTo(-5, 5);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    ctx.restore(); // Restore world transform

    // Fixed forward cone & center chevron for Local Player (always facing UP!)
    const coneGrad = ctx.createRadialGradient(cx, cy, 2, cx, cy, 46);
    coneGrad.addColorStop(0, 'rgba(57, 229, 198, 0.28)');
    coneGrad.addColorStop(1, 'rgba(57, 229, 198, 0)');
    ctx.fillStyle = coneGrad;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, 46, -Math.PI / 2 - 0.55, -Math.PI / 2 + 0.55);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = localP?.downed ? '#ff4757' : '#39e5c6';
    ctx.beginPath();
    ctx.moveTo(cx, cy - 8);
    ctx.lineTo(cx + 5.5, cy + 6);
    ctx.lineTo(cx, cy + 3);
    ctx.lineTo(cx - 5.5, cy + 6);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Rotating North indicator on outer ring
    const northAngle = -Math.PI / 2 + playerYaw;
    const nx = cx + Math.cos(northAngle) * (radius - 10);
    const ny = cy + Math.sin(northAngle) * (radius - 10);
    ctx.fillStyle = '#ffa502';
    ctx.font = 'bold 11px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', nx, ny);

    ctx.restore(); // Restore circular clip

    // Outer metallic bezel ring
    ctx.strokeStyle = '#39e5c6';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.stroke();

    this.texture.needsUpdate = true;

    if (hudMirrorCanvas) {
      const hCtx = hudMirrorCanvas.getContext('2d');
      if (hCtx) {
        hCtx.clearRect(0, 0, hudMirrorCanvas.width, hudMirrorCanvas.height);
        hCtx.drawImage(canvas, 0, 0, hudMirrorCanvas.width, hudMirrorCanvas.height);
      }
    }
  }
}

// ============================================================================
// MODEL GENERATION — FIRST-PERSON CHARACTER HANDS (Player, PC/Mobile/VR mount)
// ============================================================================

export interface FirstPersonCharacterRig {
  leftHand: RealisticHandRig;
  rightHand: RealisticHandRig;
  wristWatchGroup: THREE.Group;
}

/**
 * Builds the local player's first-person hands + wrist-watch, pre-posed at
 * their rest transform. Per-frame posing (walk sway, watch raise, reach)
 * stays in `playerController.ts`; generation lives here.
 */
export function createFirstPersonCharacterHands(
  watchTexture: THREE.Texture
): FirstPersonCharacterRig {
  const wristWatchGroup = createLuxuryBioWatchMesh(watchTexture);

  const leftHand = createRealisticHandRig(true);
  leftHand.root.position.set(-0.23, -0.23, -0.34);
  leftHand.root.rotation.set(0.18, -0.24, -0.16);
  wristWatchGroup.position.set(0, 0, 0);
  wristWatchGroup.rotation.set(0, 0, 0);
  leftHand.watchMount.add(wristWatchGroup);

  const rightHand = createRealisticHandRig(false);
  rightHand.root.position.set(0.24, -0.24, -0.35);
  rightHand.root.rotation.set(0.16, 0.24, 0.14);

  return { leftHand, rightHand, wristWatchGroup };
}

// ============================================================================
// MODEL GENERATION — SEMI-BODY AVATAR (Partner body / split-screen body)
// ============================================================================

export interface CharacterAvatarRig {
  /** Detached 6DoF torso shell (lofted bust + plate + glow core). */
  torsoGroup: THREE.Group;
  /** Sculpted helmet/head with panoramic visor. Pitch is driven by controller. */
  headGroup: THREE.Group;
  /** Same sculpted hands as first-person, posed in body space. */
  leftHand: RealisticHandRig;
  rightHand: RealisticHandRig;
  /** Partner's own bio-watch (its own mesh, worn on the avatar left wrist). */
  avatarWatchGroup: THREE.Group;
  /** Pulsing SOS beacon ring shown while this character is downed. */
  sosRing: THREE.Mesh;
  materials: CharacterAvatarMaterials;
}

/**
 * Builds the complete semi-body character model for Player (index 0) or
 * Partner (index 1): lofted tactical bust, seamless helmet with glowing
 * visor, chest plate + telemetry core, dorsal spine, sculpted 6DoF hands,
 * the character's own bio-watch, and the downed SOS ring.
 * Groups are returned unparented — the controller adds them to `bodyGroup`.
 */
export function createCharacterAvatar(
  index: number,
  watchTexture: THREE.Texture
): CharacterAvatarRig {
  const mats = createCharacterAvatarMaterials(index);
  const { suitMat, plateMat, darkTrimMat, visorGlassMat, visorGlowMat } = mats;

  const torsoGroup = new THREE.Group();
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 1.56, 0);

  // 1) Sleek Blended Semi-Body Tactical Bust (smooth torso-to-shoulder-to-neck silhouette)
  const torsoLoft = createLoftedSurface(
    [
      { z: 1.54, cx: 0, cy: 0.0, rx: 0.068, ry: 0.068 },
      { z: 1.44, cx: 0, cy: 0.002, rx: 0.078, ry: 0.076 },
      { z: 1.38, cx: 0, cy: 0.008, rx: 0.165, ry: 0.112 },
      { z: 1.30, cx: 0, cy: 0.014, rx: 0.238, ry: 0.144, archY: 0.012 },
      { z: 1.15, cx: 0, cy: 0.01, rx: 0.205, ry: 0.132, archY: 0.01 },
      { z: 0.98, cx: 0, cy: 0.002, rx: 0.162, ry: 0.112 },
      { z: 0.85, cx: 0, cy: 0.0, rx: 0.125, ry: 0.09 },
      { z: 0.78, cx: 0, cy: 0.0, rx: 0.004, ry: 0.004 },
    ],
    28
  );
  torsoLoft.rotateX(-Math.PI / 2);
  const torsoShell = new THREE.Mesh(torsoLoft, suitMat);
  torsoGroup.add(torsoShell);

  // Subtle contoured chest armor collar & luminous telemetry core
  const chestPlate = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.115, 0.14, 8, 16),
    plateMat
  );
  chestPlate.rotation.z = Math.PI / 2;
  chestPlate.scale.set(1.0, 0.96, 0.55);
  chestPlate.position.set(0, 1.24, -0.095);
  torsoGroup.add(chestPlate);

  const sternumCore = new THREE.Mesh(
    new THREE.CylinderGeometry(0.028, 0.028, 0.022, 16),
    visorGlowMat
  );
  sternumCore.rotation.x = Math.PI / 2;
  sternumCore.position.set(0, 1.24, -0.155);
  torsoGroup.add(sternumCore);

  const collarRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.088, 0.014, 10, 26),
    visorGlowMat
  );
  collarRing.rotation.x = Math.PI / 2 + 0.14;
  collarRing.position.set(0, 1.41, -0.006);
  torsoGroup.add(collarRing);

  const dorsalSpine = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.045, 0.22, 6, 12),
    plateMat
  );
  dorsalSpine.scale.set(1.2, 1.0, 0.55);
  dorsalSpine.position.set(0, 1.18, 0.135);
  const dorsalStrip = new THREE.Mesh(
    new THREE.BoxGeometry(0.018, 0.18, 0.016),
    visorGlowMat
  );
  dorsalStrip.position.set(0, 1.18, 0.16);
  torsoGroup.add(dorsalSpine, dorsalStrip);

  // 2) Elegant Seamless Head / Helmet Silhouette (clean front visor, outward normals, full up/down pitch)
  const headLoft = createLoftedSurface(
    [
      { z: 0.165, cx: 0, cy: 0.008, rx: 0.004, ry: 0.004 },
      { z: 0.148, cx: 0, cy: 0.008, rx: 0.082, ry: 0.092 },
      { z: 0.105, cx: 0, cy: 0.012, rx: 0.114, ry: 0.13, archY: 0.01 },
      { z: 0.035, cx: 0, cy: 0.01, rx: 0.118, ry: 0.136, archY: 0.012 },
      { z: -0.035, cx: 0, cy: 0.006, rx: 0.108, ry: 0.125, archY: 0.01 },
      { z: -0.095, cx: 0, cy: 0.014, rx: 0.082, ry: 0.096 },
      { z: -0.138, cx: 0, cy: 0.012, rx: 0.056, ry: 0.062 },
      { z: -0.15, cx: 0, cy: 0.006, rx: 0.004, ry: 0.004 },
    ],
    28
  );
  headLoft.rotateX(-Math.PI / 2);
  const cranium = new THREE.Mesh(headLoft, plateMat);
  headGroup.add(cranium);

  // Clean sleek wrap-around panoramic visor on the -Z face + subtle glowing eye band
  const visorGlass = new THREE.Mesh(
    new THREE.CylinderGeometry(0.119, 0.11, 0.072, 24, 1, false, -0.92, 1.84),
    visorGlassMat
  );
  visorGlass.rotation.y = Math.PI;
  visorGlass.position.set(0, 0.015, -0.025);
  headGroup.add(visorGlass);

  const visorRim = new THREE.Mesh(
    new THREE.TorusGeometry(0.114, 0.008, 8, 24, Math.PI * 0.96),
    darkTrimMat
  );
  visorRim.rotation.x = Math.PI / 2;
  visorRim.rotation.z = Math.PI * 0.02;
  visorRim.position.set(0, 0.052, -0.025);
  headGroup.add(visorRim);

  const eyeGlowStrip = new THREE.Mesh(
    new THREE.CylinderGeometry(0.121, 0.119, 0.014, 22, 1, false, -0.72, 1.44),
    visorGlowMat
  );
  eyeGlowStrip.rotation.y = Math.PI;
  eyeGlowStrip.position.set(0, 0.018, -0.026);
  headGroup.add(eyeGlowStrip);

  // 3) Same realistic sculpted 3D Hands + Left-Wrist Bio-Watch for 6DoF partner!
  const leftHand = createRealisticHandRig(true);
  const avatarWatchGroup = createLuxuryBioWatchMesh(watchTexture);
  leftHand.watchMount.add(avatarWatchGroup);
  leftHand.root.position.set(-0.24, 1.18, -0.32);

  const rightHand = createRealisticHandRig(false);
  rightHand.root.position.set(0.24, 1.18, -0.32);

  // SOS Beacon Ring when downed
  const sosRing = new THREE.Mesh(
    new THREE.RingGeometry(0.55, 0.75, 24),
    new THREE.MeshBasicMaterial({
      color: 0xff4757,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
      toneMapped: false,
    })
  );
  sosRing.rotation.x = -Math.PI / 2;
  sosRing.position.y = 0.06;
  sosRing.visible = false;

  return {
    torsoGroup,
    headGroup,
    leftHand,
    rightHand,
    avatarWatchGroup,
    sosRing,
    materials: mats,
  };
}

// ============================================================================
// CHARACTER POSES — downed (“lying flat”) hand targets
// Hands rest palm-down on the floor beside the torso, fingers relaxed & splayed.
// `playerController.ts` blends the avatar rig between standing and these targets.
// ============================================================================

export const CHARACTER_DOWNED_LEFT_HAND_POS = new THREE.Vector3(-0.38, 0.05, -0.62);
export const CHARACTER_DOWNED_RIGHT_HAND_POS = new THREE.Vector3(0.38, 0.05, -0.62);
export const CHARACTER_DOWNED_LEFT_HAND_QUAT = new THREE.Quaternion().setFromEuler(
  new THREE.Euler(-0.1, 0.3, -0.16)
);
export const CHARACTER_DOWNED_RIGHT_HAND_QUAT = new THREE.Quaternion().setFromEuler(
  new THREE.Euler(-0.1, -0.3, 0.16)
);

/** Rest positions for the avatar's detached 6DoF hands in body space. */
export const CHARACTER_AVATAR_LEFT_HAND_REST = new THREE.Vector3(-0.24, 1.18, -0.32);
export const CHARACTER_AVATAR_RIGHT_HAND_REST = new THREE.Vector3(0.24, 1.18, -0.32);
