import * as THREE from 'three';
import { LabLayout, PlayerSnapshot } from '../types';

/**
 * ============================================================================
 * NIGERO // CHARACTERS — THE COUPLE (Player + Partner)
 * ----------------------------------------------------------------------------
 * ALL character generation lives in THIS file and nowhere else:
 *   • 3D model generation  — lofted-surface geometry, sculpted hand rigs,
 *     the luxury bio-watch mesh, and the semi-body avatar (tactical torso +
 *     realistic human head with hair, blinking terrified eyes and a gasping
 *     jaw) used for the partner (and the local player in split-screen).
 *   • Texture generation   — the circular bio-watch radar texture
 *     (`WristWatchRenderer`), consumed by the watch mesh screen, plus the
 *     procedural skin/hair/suit/iris maps painted below.
 *   • Shaders / materials  — every character material (suit, plate, visor
 *     glow, skin, hair, eyes, glove, titanium, camera fade curtain) is
 *     defined by the factories below, so the couple's look is tuned in one place.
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

// ============================================================================
// PROCEDURAL TEXTURE HELPERS (skin pores / hair streaks / suit weave / iris)
// Canvas-generated at runtime; every helper returns null outside the browser
// (Node tests) so materials simply fall back to flat colours there.
// ============================================================================

function mulberry32(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Smoothstep that also works with a > b (reversed edges). */
function ss(a: number, b: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** Deterministic 0..1 hash — the face animator is a pure function of time. */
function hash01(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function makeCanvasTexture(
  size: number,
  draw: (ctx: CanvasRenderingContext2D, size: number) => void,
  repeat = 1
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  draw(ctx, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.anisotropy = 4;
  return tex;
}

/** Near-white luminance skin: mottling + pores + freckles, tinted by material colour. */
function createSkinTexture(seed: number): THREE.CanvasTexture | null {
  return makeCanvasTexture(512, (ctx, size) => {
    const rnd = mulberry32(seed);
    ctx.fillStyle = '#f4ece4';
    ctx.fillRect(0, 0, size, size);
    // Soft tonal blotches (sub-surface variation)
    for (let i = 0; i < 46; i++) {
      const x = rnd() * size;
      const y = rnd() * size;
      const r = 30 + rnd() * 90;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      const dark = rnd() > 0.5;
      g.addColorStop(0, dark ? 'rgba(146,110,88,0.10)' : 'rgba(255,255,255,0.10)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    // Pores / fine grain
    for (let i = 0; i < 3200; i++) {
      ctx.fillStyle =
        rnd() > 0.5 ? 'rgba(90,64,46,0.07)' : 'rgba(255,255,255,0.08)';
      ctx.fillRect(rnd() * size, rnd() * size, 1.4, 1.4);
    }
    // Freckle clusters
    for (let c = 0; c < 9; c++) {
      const cx = rnd() * size;
      const cy = rnd() * size;
      for (let i = 0; i < 26; i++) {
        const a = rnd() * Math.PI * 2;
        const d = rnd() * 26;
        ctx.fillStyle = `rgba(122,78,46,${0.10 + rnd() * 0.20})`;
        ctx.beginPath();
        ctx.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d * 0.6, 0.7 + rnd() * 1.3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // Faint facial flush bands (cheeks read through the tint)
    for (const fx of [0.28, 0.72]) {
      const g = ctx.createRadialGradient(size * fx, size * 0.58, 2, size * fx, size * 0.58, 52);
      g.addColorStop(0, 'rgba(214,120,92,0.13)');
      g.addColorStop(1, 'rgba(214,120,92,0)');
      ctx.fillStyle = g;
      ctx.fillRect(size * fx - 54, size * 0.58 - 54, 108, 108);
    }
  });
}

/** Vertical hair streaks (lightness map — hair colour comes from the material). */
function createHairTexture(seed: number): THREE.CanvasTexture | null {
  return makeCanvasTexture(
    256,
    (ctx, size) => {
      const rnd = mulberry32(seed);
      ctx.fillStyle = '#c9c9c9';
      ctx.fillRect(0, 0, size, size);
      for (let i = 0; i < 900; i++) {
        const x = rnd() * size;
        const y = rnd() * size;
        const len = 14 + rnd() * 46;
        const light = rnd() > 0.45;
        ctx.strokeStyle = light
          ? `rgba(255,255,255,${0.10 + rnd() * 0.22})`
          : `rgba(40,40,40,${0.12 + rnd() * 0.26})`;
        ctx.lineWidth = 0.8 + rnd() * 1.6;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + (rnd() - 0.5) * 5, y + len);
        ctx.stroke();
      }
    },
    3
  );
}

/** Tactical suit weave + panel seams (lightness map, tinted by suit colour). */
function createSuitTexture(seed: number): THREE.CanvasTexture | null {
  return makeCanvasTexture(
    256,
    (ctx, size) => {
      const rnd = mulberry32(seed);
      ctx.fillStyle = '#c4cdd4';
      ctx.fillRect(0, 0, size, size);
      // Woven checker grain
      for (let y = 0; y < size; y += 3) {
        for (let x = 0; x < size; x += 3) {
          if (((x / 3 + y / 3) | 0) % 2 === 0) {
            ctx.fillStyle = 'rgba(255,255,255,0.05)';
          } else {
            ctx.fillStyle = 'rgba(0,0,0,0.07)';
          }
          ctx.fillRect(x, y, 3, 3);
        }
      }
      // Scuff noise
      for (let i = 0; i < 700; i++) {
        ctx.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.08)';
        ctx.fillRect(rnd() * size, rnd() * size, 1 + rnd() * 3, 1);
      }
      // Panel seams + stitching
      ctx.fillStyle = 'rgba(10,14,18,0.55)';
      for (const sy of [0.24, 0.52, 0.78]) ctx.fillRect(0, size * sy, size, 2.5);
      ctx.fillStyle = 'rgba(230,240,248,0.35)';
      for (let x = 2; x < size; x += 7) {
        for (const sy of [0.24, 0.52, 0.78]) ctx.fillRect(x, size * sy - 4, 3, 1.6);
      }
    },
    2
  );
}

/** Radial iris fibres + dark limbal ring, drawn in true iris colours. */
function createIrisTexture(baseColor: string, seed: number): THREE.CanvasTexture | null {
  return makeCanvasTexture(128, (ctx, size) => {
    const rnd = mulberry32(seed);
    const cx = size / 2;
    const cy = size / 2;
    const grad = ctx.createRadialGradient(cx, cy, 2, cx, cy, size / 2);
    grad.addColorStop(0, '#1a0f08');
    grad.addColorStop(0.35, baseColor);
    grad.addColorStop(0.82, baseColor);
    grad.addColorStop(1, '#0a0605');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, size / 2, 0, Math.PI * 2);
    ctx.fill();
    // Fibres
    for (let i = 0; i < 260; i++) {
      const a = rnd() * Math.PI * 2;
      const r0 = size * 0.10 + rnd() * size * 0.12;
      const r1 = size * 0.34 + rnd() * size * 0.15;
      ctx.strokeStyle =
        rnd() > 0.5
          ? `rgba(255,236,200,${0.10 + rnd() * 0.22})`
          : `rgba(0,0,0,${0.14 + rnd() * 0.26})`;
      ctx.lineWidth = 0.8 + rnd() * 1.2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      ctx.stroke();
    }
    // Collarette ring
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, size * 0.20, 0, Math.PI * 2);
    ctx.stroke();
    // Limbal ring
    ctx.strokeStyle = 'rgba(5,3,2,0.85)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(cx, cy, size * 0.475, 0, Math.PI * 2);
    ctx.stroke();
  });
}

/** Soft radial blush sprite (alpha fades out — no hard disc edge). */
function createBlushTexture(): THREE.CanvasTexture | null {
  return makeCanvasTexture(128, (ctx, size) => {
    const g = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
    g.addColorStop(0, 'rgba(232,110,84,0.75)');
    g.addColorStop(0.55, 'rgba(220,96,74,0.32)');
    g.addColorStop(1, 'rgba(220,96,74,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  });
}

/**
 * Semi-body avatar materials for Player (index 0) / Partner (index 1).
 * `suitColor` is the character's identity accent used by the visor/glow.
 * The couple get distinct skin / hair / iris identities (P0 warm-tan +
 * dark brown hair, P1 light skin + black hair + slate eyes) so the two
 * silhouettes never read as clones.
 */
export function createCharacterAvatarMaterials(index: number) {
  const suitColor = getCharacterAccentColor(index);
  const isP1 = index !== 0;
  const skinTex = createSkinTexture(index * 7919 + 13);
  const hairTex = createHairTexture(index * 104729 + 7);
  const suitTex = createSuitTexture(index * 31 + 5);
  const blushTex = createBlushTexture();
  const irisTex = createIrisTexture(isP1 ? '#5f7891' : '#5a3a20', index * 911 + 3);
  const skinColor = isP1 ? 0xdb9f76 : 0xb67a55;
  // Only pass map keys when a canvas texture exists (avoids undefined-map warnings)
  const mapBump = (tex: THREE.Texture | null) =>
    tex ? { map: tex, bumpMap: tex } : {};
  const mapOnly = (tex: THREE.Texture | null) => (tex ? { map: tex } : {});
  return {
    suitColor,
    suitMat: new THREE.MeshStandardMaterial({
      color: 0x222b33,
      ...mapBump(suitTex),
      bumpScale: 0.25,
      roughness: 0.82,
      metalness: 0.12,
      envMapIntensity: 0.45,
    }),
    plateMat: new THREE.MeshStandardMaterial({
      color: 0x3d4e5e,
      roughness: 0.46,
      metalness: 0.55,
      envMapIntensity: 0.55,
    }),
    darkTrimMat: new THREE.MeshStandardMaterial({
      color: 0x10171d,
      roughness: 0.6,
      metalness: 0.35,
      envMapIntensity: 0.4,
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
    // ---- Human face set (realistic head) ----
    // Matte standard materials with restrained env reflection: the scene's
    // RoomEnvironment IBL + close-range flashlight otherwise stack sheen/
    // clearcoat specular into a hue-less white blowout that never matches
    // the dim lab lighting around the character.
    skinMat: new THREE.MeshStandardMaterial({
      color: skinColor,
      ...mapBump(skinTex),
      bumpScale: 0.08,
      roughness: 0.62,
      metalness: 0.0,
      envMapIntensity: 0.4,
    }),
    skinShadowMat: new THREE.MeshStandardMaterial({
      color: isP1 ? 0xb57f5c : 0x8a5c40,
      roughness: 0.74,
      metalness: 0.0,
      envMapIntensity: 0.35,
    }),
    noseMat: new THREE.MeshStandardMaterial({
      color: isP1 ? 0xe2ab84 : 0xc78a62,
      ...mapOnly(skinTex),
      roughness: 0.62,
      metalness: 0.0,
      envMapIntensity: 0.4,
    }),
    lipMat: new THREE.MeshStandardMaterial({
      color: isP1 ? 0xa05f52 : 0x8f5546,
      roughness: 0.52,
      metalness: 0.0,
      envMapIntensity: 0.45,
    }),
    mouthInteriorMat: new THREE.MeshStandardMaterial({
      color: 0x571118,
      roughness: 0.9,
      metalness: 0.0,
    }),
    tongueMat: new THREE.MeshStandardMaterial({
      color: 0xae5f64,
      roughness: 0.5,
      metalness: 0.0,
      envMapIntensity: 0.4,
    }),
    teethMat: new THREE.MeshStandardMaterial({
      color: 0xe8dfca,
      roughness: 0.4,
      metalness: 0.0,
      envMapIntensity: 0.5,
    }),
    hairMat: new THREE.MeshStandardMaterial({
      color: isP1 ? 0x17100b : 0x20150e,
      ...mapBump(hairTex),
      bumpScale: 0.3,
      roughness: 0.78,
      metalness: 0.0,
      envMapIntensity: 0.3,
    }),
    hairDarkMat: new THREE.MeshStandardMaterial({
      color: isP1 ? 0x17100c : 0x20140e,
      roughness: 0.78,
      metalness: 0.0,
    }),
    eyeWhiteMat: new THREE.MeshPhysicalMaterial({
      color: 0xe9e2d4,
      roughness: 0.34,
      metalness: 0.0,
      clearcoat: 0.15,
      clearcoatRoughness: 0.25,
      envMapIntensity: 0.45,
    }),
    irisMat: new THREE.MeshPhysicalMaterial({
      color: irisTex ? 0xffffff : isP1 ? 0x5f7891 : 0x5a3a20,
      ...mapOnly(irisTex),
      roughness: 0.3,
      clearcoat: 0.5,
      clearcoatRoughness: 0.2,
      envMapIntensity: 0.7,
    }),
    pupilMat: new THREE.MeshPhysicalMaterial({
      color: 0x070505,
      roughness: 0.18,
      clearcoat: 0.6,
      clearcoatRoughness: 0.1,
      envMapIntensity: 0.7,
    }),
    blushMat: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      ...mapOnly(blushTex),
      transparent: true,
      opacity: blushTex ? 0.26 : 0,
      depthWrite: false,
      roughness: 1.0,
      metalness: 0.0,
    }),
    sweatMat: new THREE.MeshPhysicalMaterial({
      color: 0xdcedff,
      transparent: true,
      opacity: 0.55,
      roughness: 0.05,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
    }),
    nostrilMat: new THREE.MeshStandardMaterial({
      color: 0x2b130d,
      roughness: 0.95,
      metalness: 0.0,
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
 * Renders the circular Wrist Watch map texture — FULL lab overview:
 * - Zoomed out and centred on the lab so the ENTIRE map (every cell and
 *   wall) always fits inside the circular dial, in fixed north-up
 *   orientation (world +X right, -Z up).
 * - Shows shelves, hiding cabins, the exit door and characters (never the
 *   monster). Each person's arrow is rotated by their own yaw, so their
 *   on-map forward matches their in-world facing on screen.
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
    _exitDiscovered: boolean,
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

    // Zoomed-out fit: the whole lab diagonal fits inside the dial circle,
    // so the full map is always visible wherever the player stands.
    const worldSpan = layout.gridSize * layout.cellSize;
    const pxPerMeter = (radius * 2 - 10) / (worldSpan * Math.SQRT2);
    const cellPx = layout.cellSize * pxPerMeter;
    const mapCenter = worldSpan / 2;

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

    // Fixed north-up transform centred on the lab: canvas +X = world +X,
    // canvas +Y (down) = world +Z, so world -Z (north) is UP on the dial.
    ctx.save();
    ctx.translate(cx, cy);
    ctx.translate(-mapCenter * pxPerMeter, -mapCenter * pxPerMeter);

    // Draw the FULL maze — every cell and wall, always revealed
    for (let z = 0; z < layout.gridSize; z++) {
      for (let x = 0; x < layout.gridSize; x++) {
        const kind = layout.cells[z][x];
        const rx = x * cellPx;
        const rz = z * cellPx;
        if (kind === 'wall') {
          ctx.fillStyle = '#0b151d';
          ctx.fillRect(rx + 0.5, rz + 0.5, cellPx - 1, cellPx - 1);
          continue;
        }
        ctx.fillStyle = kind === 'pod-room' ? '#1b4a5a' : '#14333f';
        ctx.fillRect(rx + 0.5, rz + 0.5, cellPx - 1, cellPx - 1);
        ctx.strokeStyle = 'rgba(57, 229, 198, 0.28)';
        ctx.lineWidth = 1;
        ctx.strokeRect(rx + 0.5, rz + 0.5, cellPx - 1, cellPx - 1);
      }
    }

    // Shelves & hiding cabins — always shown on the full map
    for (const s of layout.shelves) {
      const sx = s.x * pxPerMeter;
      const sz = s.z * pxPerMeter;
      ctx.fillStyle = s.opened ? '#576574' : '#ffa502';
      ctx.fillRect(sx - 2.5, sz - 2.5, 5, 5);
    }

    for (const h of layout.hidingSpots) {
      const hx = h.x * pxPerMeter;
      const hz = h.z * pxPerMeter;
      ctx.strokeStyle = '#2ed573';
      ctx.lineWidth = 1.4;
      ctx.strokeRect(hx - 3, hz - 3, 6, 6);
    }

    // Exit door marker — always visible on the full map
    {
      const ex = layout.exitPosition.x * pxPerMeter;
      const ez = layout.exitPosition.z * pxPerMeter;
      ctx.fillStyle = hasKey ? '#2ed573' : '#ffa502';
      ctx.beginPath();
      ctx.arc(ex, ez, 6.5, 0, Math.PI * 2);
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

    // Local player marker at their true map position, arrow rotated by
    // -yaw so its tip points along their real facing direction.
    if (localP) {
      ctx.save();
      ctx.translate(localP.x * pxPerMeter, localP.z * pxPerMeter);
      ctx.rotate(-localP.yaw);
      // Facing cone (up in the rotated frame = forward)
      ctx.fillStyle = 'rgba(57, 229, 198, 0.20)';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, 26, -Math.PI / 2 - 0.55, -Math.PI / 2 + 0.55);
      ctx.closePath();
      ctx.fill();
      if (localP.downed) {
        ctx.fillStyle = '#ff4757';
        ctx.beginPath();
        ctx.arc(0, 0, 6, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = '#39e5c6';
        ctx.beginPath();
        ctx.moveTo(0, -8);
        ctx.lineTo(5.5, 6);
        ctx.lineTo(0, 3);
        ctx.lineTo(-5.5, 6);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
      ctx.restore();
    }

    ctx.restore(); // Restore world transform

    // Fixed North indicator at the top of the dial (north-up full map)
    ctx.fillStyle = '#ffa502';
    ctx.font = 'bold 11px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', cx, cy - radius + 10);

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

/** One wide, terrified eye: eyeball + retracting upper lid + raised brow. */
export interface CharacterEyeRig {
  /** Eye root on the face (yawed to skull curvature). */
  group: THREE.Group;
  /** Sclera + iris + pupil (squashed vertically by the blink). */
  eyeballGroup: THREE.Group;
  /** Iris + pupil + highlights — darted around by scared saccades. */
  irisGroup: THREE.Group;
  pupil: THREE.Mesh;
  /** Skin lid + lash line; retracts wide when scared, drops on blink. */
  upperLidGroup: THREE.Group;
  lowerLid: THREE.Mesh;
  /** Arched, inner-raised brow (fear). Position/tilt driven per-frame. */
  browGroup: THREE.Group;
  side: number;
}

/** Everything the self-driving terrified-face animator touches. */
export interface CharacterFaceRig {
  /** Inner head pivot inside `headGroup` — recoil/tremble lives here so it
   *  never fights the controller's pitch writes on `headGroup` itself. */
  pivot: THREE.Group;
  leftEye: CharacterEyeRig;
  rightEye: CharacterEyeRig;
  jawGroup: THREE.Group;
  mouthInterior: THREE.Mesh;
  tongue: THREE.Mesh;
  nostrilWingL: THREE.Mesh;
  nostrilWingR: THREE.Mesh;
  hairGroup: THREE.Group;
  /** Sweat beads (forehead/temple) that swell through each gasp. */
  sweatBeads: THREE.Mesh[];
  /** Temple bead that slides down mid-exhale. */
  sweatRunner: THREE.Mesh;
  /** Per-character animation phase offset so the couple never sync. */
  seed: number;
  /** When true, `onBeforeRender` self-drive is suspended (manual posing). */
  manual: boolean;
}

/** Chest parts the gasp synchronises with (breath expansion + glow pulse). */
export interface CharacterBreathRig {
  chestPlate: THREE.Mesh;
  pecL: THREE.Mesh;
  pecR: THREE.Mesh;
  collarRing: THREE.Mesh;
  shoulderL: THREE.Mesh;
  shoulderR: THREE.Mesh;
}

export interface CharacterAvatarRig {
  /** Detached 6DoF torso shell (lofted bust + plate + glow core). */
  torsoGroup: THREE.Group;
  /** Sculpted human head (skin, hair, eyes, gasping jaw). Pitch by controller. */
  headGroup: THREE.Group;
  /** Same sculpted hands as first-person, posed in body space. */
  leftHand: RealisticHandRig;
  rightHand: RealisticHandRig;
  /** Partner's own bio-watch (its own mesh, worn on the avatar left wrist). */
  avatarWatchGroup: THREE.Group;
  /** Pulsing SOS beacon ring shown while this character is downed. */
  sosRing: THREE.Mesh;
  materials: CharacterAvatarMaterials;
  /** Live face rig (eyes / jaw / hair / sweat) for external posing. */
  face: CharacterFaceRig;
  /** Chest parts animated with the gasp cycle. */
  breath: CharacterBreathRig;
  /**
   * Drive the terrified face (blinking, darting gaze, gasping jaw, chest
   * breath) at `timeSec`. Pure function of time — call it from a render
   * loop, or let the built-in `onBeforeRender` self-drive handle it.
   * `fear01` 0..1 scales blink rate, brow raise, pupil dilation, tremble
   * (defaults to a slowly breathing scared baseline when omitted).
   */
  updateFace: (timeSec: number, fear01?: number) => void;
}

// ============================================================================
// HUMAN HEAD — sculpted skull, hair, terrified eyes, gasping jaw
// Face front is -Z, up is +Y (matches the old helmet/visor orientation so
// controller pitch/down poses keep working unchanged).
// ============================================================================

const HEAD_RX = 0.108;
const HEAD_RY = 0.158;
const HEAD_RZ = 0.117;

/**
 * Deforms a unit sphere into an anatomical head: jaw taper, cheekbone
 * widening, flattened face plane, receding forehead/chin. With `hairTuck`
 * the same sculpt (slightly larger) becomes the hair cap — vertices below
 * the hairline curve are radially tucked inside the skull so the cap edge
 * reads as a natural hairline, and clump waves give the hair volume.
 */
function sculptHeadGeometry(
  overall: number,
  hairTuck: boolean,
  seed: number,
  jawTaper = 0.3
): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, 48, 36);
  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const dx = pos.getX(i);
    const dy = pos.getY(i);
    const dz = pos.getZ(i);
    let px = dx * HEAD_RX * overall;
    let py = dy * HEAD_RY * overall;
    let pz = dz * HEAD_RZ * overall;

    // Jaw taper: width closes down toward the chin (less taper = squarer male jaw)
    const jawT = ss(0.03, -0.17, py);
    px *= 1 - jawTaper * jawT;
    // Cheekbone widening just below the eyes
    const cheek = Math.exp(-Math.pow(py + 0.035, 2) / 0.0018);
    px *= 1 + 0.045 * cheek;
    // Flatten the face plane, recede forehead + chin
    if (pz < 0) {
      const faceW = ss(0.0, -0.1, pz);
      pz *= 1 - 0.1 * faceW;
      pz += ss(0.055, 0.16, py) * ss(-0.03, -0.09, pz) * 0.016;
      pz += ss(-0.1, -0.17, py) * 0.012 * faceW;
    }
    // Fuller occiput at the back-low skull
    if (pz > 0) pz *= 1 + 0.03 * ss(-0.02, -0.14, py);

    if (hairTuck) {
      // Sculpted clump waves
      const clump =
        1 +
        0.028 *
          Math.sin(Math.atan2(dz, dx) * 7 + dy * 8 + seed) *
          Math.sin(dy * 11 + seed * 2);
      px *= clump;
      py *= clump;
      pz *= clump;
      // Hairline: front hairline high on the forehead, sweeping down the
      // temples into sideburns; back hair runs to the nape.
      const frontness = -dz;
      const thr = 0.46 - frontness * 0.04 - Math.abs(dx) * 0.52;
      let keep = ss(thr - 0.03, thr + 0.03, dy);
      if (dz > 0.15) keep = Math.max(keep, ss(-0.92, -0.55, dy));
      const radial = 0.86 + 0.14 * keep;
      px *= radial;
      py *= radial;
      pz *= radial;
    }
    pos.setXYZ(i, px, py, pz);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Point on the hair-cap ellipsoid for direction (dx,dy,dz), lifted outward. */
function capPoint(
  dx: number,
  dy: number,
  dz: number,
  lift: number
): THREE.Vector3 {
  const len = Math.hypot(dx, dy, dz) || 1;
  const nx = dx / len;
  const ny = dy / len;
  const nz = dz / len;
  const o = 1.09 + lift;
  return new THREE.Vector3(
    nx * HEAD_RX * o,
    ny * HEAD_RY * o + 0.004,
    nz * HEAD_RZ * o + 0.008
  );
}

/** One tapered-looking hair strand: tube along a smooth curve through points. */
function hairStrand(
  points: THREE.Vector3[],
  radius: number,
  mat: THREE.Material
): THREE.Mesh {
  const curve = new THREE.CatmullRomCurve3(points);
  const geo = new THREE.TubeGeometry(curve, 16, radius, 5, false);
  return new THREE.Mesh(geo, mat);
}

/** Builds one wide scared eye + its raised arched brow. Side s: -1 left, +1 right (character space). */
function buildCharacterEye(
  mats: CharacterAvatarMaterials,
  side: number,
  isFemale: boolean
): CharacterEyeRig {
  const s = side;
  const group = new THREE.Group();
  group.position.set(s * 0.0415, 0.018, -0.0935);
  group.rotation.y = -s * 0.2;

  // Eyeball: sclera + iris group + dilated pupil + catchlights
  const eyeballGroup = new THREE.Group();
  const sclera = new THREE.Mesh(
    new THREE.SphereGeometry(0.0135, 24, 18),
    mats.eyeWhiteMat
  );
  sclera.scale.set(1.32, 0.92, 0.55);
  eyeballGroup.add(sclera);

  const irisGroup = new THREE.Group();
  irisGroup.position.set(0, 0, -0.0072);
  irisGroup.userData.baseZ = -0.0072;
  const iris = new THREE.Mesh(
    new THREE.CircleGeometry(isFemale ? 0.0068 : 0.0062, 24),
    mats.irisMat
  );
  iris.rotation.y = Math.PI;
  iris.position.z = -0.0012;
  irisGroup.add(iris);
  const pupil = new THREE.Mesh(
    new THREE.CircleGeometry(isFemale ? 0.0034 : 0.0039, 20),
    mats.pupilMat
  );
  pupil.rotation.y = Math.PI;
  pupil.position.z = -0.0021;
  irisGroup.add(pupil);
  const catchlight = new THREE.Mesh(
    new THREE.SphereGeometry(0.0015, 8, 6),
    new THREE.MeshBasicMaterial({ color: 0xbfc9d1 })
  );
  catchlight.position.set(0.0026, 0.0028, -0.0026);
  irisGroup.add(catchlight);
  const catchlight2 = new THREE.Mesh(
    new THREE.SphereGeometry(0.0008, 8, 6),
    catchlight.material
  );
  catchlight2.position.set(-0.002, -0.0018, -0.0026);
  irisGroup.add(catchlight2);
  eyeballGroup.add(irisGroup);
  group.add(eyeballGroup);

  // Upper lid: skin ellipsoid riding over the top of the eyeball. Retracted
  // high (scared sclera show) at rest; drops to cover the eye on blink.
  const upperLidGroup = new THREE.Group();
  upperLidGroup.position.set(0, 0.004, -0.004);
  upperLidGroup.userData.baseY = 0.004;
  const lidMesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.0148, 24, 16),
    mats.noseMat
  );
  lidMesh.scale.set(1.32, 0.8, 0.5);
  lidMesh.position.set(0, 0.0115, 0.001);
  upperLidGroup.add(lidMesh);
  // Lash line rides the lid's lower edge
  const lash = new THREE.Mesh(
    new THREE.TorusGeometry(0.0138, isFemale ? 0.0021 : 0.0014, 6, 24, Math.PI * 0.92),
    mats.hairDarkMat
  );
  lash.scale.set(isFemale ? 1.34 : 1.24, isFemale ? 0.78 : 0.68, 1);
  lash.position.set(0, 0.0, -0.009);
  upperLidGroup.add(lash);
  group.add(upperLidGroup);

  // Lower lid: tense, slightly raised when scared
  const lowerLid = new THREE.Mesh(
    new THREE.TorusGeometry(0.0132, 0.0026, 8, 24, Math.PI * 0.8),
    mats.noseMat
  );
  lowerLid.rotation.z = Math.PI * 1.1;
  lowerLid.scale.set(1.24, 0.62, 1);
  lowerLid.position.set(0, -0.001, -0.0075);
  lowerLid.userData.baseY = -0.001;
  group.add(lowerLid);

  // Tear duct hint at the inner corner
  const tearDuct = new THREE.Mesh(
    new THREE.SphereGeometry(0.0021, 8, 6),
    mats.lipMat
  );
  tearDuct.scale.set(1, 0.7, 0.5);
  tearDuct.position.set(-s * 0.0145, -0.0005, -0.0068);
  group.add(tearDuct);

  // Brow: 3 tapered capsules on a slight arch — animator raises + tilts
  // (inner end up) for fear. Built in pivot space, not inside the eye group.
  const browGroup = new THREE.Group();
  const browBaseY = isFemale ? 0.052 : 0.0475;
  browGroup.position.set(s * 0.0425, browBaseY, -0.0905);
  browGroup.rotation.y = -s * 0.22;
  browGroup.userData.baseY = browBaseY;
  const browSegGeo = new THREE.CapsuleGeometry(0.0029, 0.015, 4, 10);
  browSegGeo.rotateZ(Math.PI / 2); // lie along X
  const segScale = [0.72, 1.0, 0.8];
  for (let i = 0; i < 3; i++) {
    const seg = new THREE.Mesh(browSegGeo, mats.hairDarkMat);
    seg.position.set(
      (i - 1) * 0.0115,
      Math.abs(i - 1) === 1 ? -0.0012 : isFemale ? 0.0022 : 0.0012,
      0
    );
    seg.scale.set(1, segScale[i] * (isFemale ? 0.82 : 1.1), 0.5);
    browGroup.add(seg);
  }

  return {
    group,
    eyeballGroup,
    irisGroup,
    pupil,
    upperLidGroup,
    lowerLid,
    browGroup,
    side: s,
  };
}

/**
 * Builds the full human head in `pivot` space: sculpted skin skull, ears,
 * nose, terrified eyes/brows, gasping jaw with mouth interior/tongue/teeth,
 * flushed cheeks, sweat beads, and layered hair (cap + clumps + strands;
 * Partner P1 gets long hair to the shoulders, P0 a short crop).
 */
function buildCharacterFace(
  mats: CharacterAvatarMaterials,
  index: number
): CharacterFaceRig {
  const isP1 = index !== 0;
  const seed = index * 0.37 + 0.29;
  const rnd = mulberry32(index * 7919 + 101);
  const pivot = new THREE.Group();
  const { skinMat, skinShadowMat, noseMat, lipMat, hairMat } = mats;

  // --- Skull + neck (P0 squarer male jaw, P1 softer female taper) ---
  const skull = new THREE.Mesh(
    sculptHeadGeometry(1, false, seed, isP1 ? 0.36 : 0.27),
    skinMat
  );
  pivot.add(skull);
  const neck = new THREE.Mesh(
    new THREE.CylinderGeometry(0.046, 0.058, 0.12, 20),
    skinShadowMat
  );
  neck.position.set(0, -0.145, -0.002);
  pivot.add(neck);

  // --- Ears ---
  for (const s of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.0205, 16, 12), skinMat);
    ear.scale.set(0.5, 1.05, 0.72);
    ear.position.set(s * 0.104, -0.006, 0.004);
    ear.rotation.z = -s * 0.15;
    pivot.add(ear);
    const innerEar = new THREE.Mesh(
      new THREE.SphereGeometry(0.010, 12, 10),
      skinShadowMat
    );
    innerEar.scale.set(0.3, 0.9, 0.55);
    innerEar.position.set(s * 0.1085, -0.004, -0.002);
    innerEar.rotation.y = -s * 0.3;
    pivot.add(innerEar);
  }

  // --- Fear flush only (cheek volume comes from the skull sculpt itself —
  // separate cheek spheres read as protruding bumps, so they are gone) ---
  for (const s of [-1, 1]) {
    const blush = new THREE.Mesh(new THREE.PlaneGeometry(0.036, 0.026), mats.blushMat);
    blush.position.set(s * 0.06, -0.042, -0.0815);
    blush.rotation.set(-0.08, -s * 0.55, 0);
    blush.renderOrder = 2;
    pivot.add(blush);
  }

  // --- Nose: bridge, tip, flaring wings, nostrils ---
  const noseGroup = new THREE.Group();
  noseGroup.position.set(0, -0.016, -0.098);
  const bridge = new THREE.Mesh(
    new THREE.CapsuleGeometry(isP1 ? 0.0068 : 0.0082, 0.03, 4, 12),
    noseMat
  );
  bridge.rotation.x = 0.42;
  bridge.position.set(0, 0.01, 0.002);
  noseGroup.add(bridge);
  const noseTip = new THREE.Mesh(
    new THREE.SphereGeometry(isP1 ? 0.0102 : 0.0115, 16, 12),
    noseMat
  );
  noseTip.scale.set(1.08, 0.82, 0.9);
  noseTip.position.set(0, -0.013, -0.006);
  noseGroup.add(noseTip);
  const wings: THREE.Mesh[] = [];
  for (const s of [-1, 1]) {
    const wing = new THREE.Mesh(new THREE.SphereGeometry(0.0078, 14, 10), noseMat);
    wing.scale.set(1.05, 0.62, 0.75);
    wing.position.set(s * 0.0088, -0.0185, -0.001);
    wing.userData.baseScale = wing.scale.clone();
    noseGroup.add(wing);
    wings.push(wing);
    const nostril = new THREE.Mesh(
      new THREE.SphereGeometry(0.0034, 10, 8),
      mats.nostrilMat
    );
    nostril.scale.set(1, 0.55, 1);
    nostril.rotation.x = 0.5;
    nostril.position.set(s * 0.0046, -0.0235, -0.004);
    noseGroup.add(nostril);
  }
  const columella = new THREE.Mesh(new THREE.SphereGeometry(0.0045, 10, 8), noseMat);
  columella.scale.set(0.8, 0.7, 0.8);
  columella.position.set(0, -0.0205, -0.0035);
  noseGroup.add(columella);
  pivot.add(noseGroup);

  // --- Eyes + brows ---
  const leftEye = buildCharacterEye(mats, -1, isP1);
  const rightEye = buildCharacterEye(mats, 1, isP1);
  pivot.add(leftEye.group, rightEye.group, leftEye.browGroup, rightEye.browGroup);

  // --- Mouth + hinged jaw (gasp) ---
  const mouthGroup = new THREE.Group();
  mouthGroup.position.set(0, -0.08, -0.093);
  const mouthInterior = new THREE.Mesh(
    new THREE.SphereGeometry(0.0165, 20, 14),
    mats.mouthInteriorMat
  );
  mouthInterior.scale.set(1.12, 0.5, 0.5);
  mouthInterior.position.set(0, 0.0005, 0.005);
  mouthGroup.add(mouthInterior);
  const teethTop = new THREE.Mesh(
    new THREE.BoxGeometry(0.016, 0.0042, 0.003),
    mats.teethMat
  );
  teethTop.position.set(0, 0.0052, 0.0045);
  mouthGroup.add(teethTop);
  const upperLip = new THREE.Mesh(
    new THREE.TorusGeometry(0.0128, 0.0032, 8, 24, Math.PI * 0.92),
    lipMat
  );
  upperLip.rotation.z = Math.PI * 0.04;
  upperLip.scale.set(1.15, 0.6, 0.8);
  upperLip.position.set(0, 0.0015, -0.002);
  mouthGroup.add(upperLip);
  for (const s of [-1, 1]) {
    const cupid = new THREE.Mesh(new THREE.SphereGeometry(0.0032, 10, 8), lipMat);
    cupid.scale.set(1.1 * (isP1 ? 1.25 : 1), 0.7, 0.7);
    cupid.position.set(s * 0.005, 0.0042, -0.0032);
    mouthGroup.add(cupid);
  }
  pivot.add(mouthGroup);

  const jawGroup = new THREE.Group();
  jawGroup.position.set(0, -0.06, -0.052);
  const jawFlesh = new THREE.Mesh(new THREE.SphereGeometry(0.03, 18, 14), skinMat);
  jawFlesh.scale.set(1.25, 0.55, 0.95);
  jawFlesh.position.set(0, -0.043, 0.004);
  jawGroup.add(jawFlesh);
  const lowerLip = new THREE.Mesh(
    new THREE.TorusGeometry(0.0128, 0.0032, 8, 24, Math.PI * 0.92),
    lipMat
  );
  lowerLip.rotation.z = Math.PI * 1.04;
  lowerLip.scale.set(1.15, isP1 ? 0.62 : 0.5, 0.8);
  lowerLip.position.set(0, -0.0205, -0.043);
  jawGroup.add(lowerLip);
  const teethBottom = new THREE.Mesh(
    new THREE.BoxGeometry(0.016, 0.004, 0.003),
    mats.teethMat
  );
  teethBottom.position.set(0, -0.0175, -0.04);
  jawGroup.add(teethBottom);
  const tongue = new THREE.Mesh(new THREE.SphereGeometry(0.0105, 16, 12), mats.tongueMat);
  tongue.scale.set(1.05, 0.42, 0.8);
  tongue.position.set(0, -0.018, -0.03);
  tongue.userData.baseScale = tongue.scale.clone();
  jawGroup.add(tongue);
  pivot.add(jawGroup);

  // --- Sweat beads (swell at each gasp; one runner slides down the temple) ---
  const sweatBeads: THREE.Mesh[] = [];
  const beadDefs: Array<[number, number, number, number]> = [
    [0.012, 0.082, -0.0885, 0.0028],
    [-0.028, 0.07, -0.083, 0.0024],
    [0.02, -0.066, -0.088, 0.0022],
    [0.006, 0.008, -0.1065, 0.002],
  ];
  for (const [bx, by, bz, br] of beadDefs) {
    const bead = new THREE.Mesh(new THREE.SphereGeometry(br, 10, 8), mats.sweatMat);
    bead.position.set(bx, by, bz);
    bead.userData.delay = rnd() * 0.12;
    bead.userData.baseScale = 1;
    pivot.add(bead);
    sweatBeads.push(bead);
  }
  const sweatRunner = new THREE.Mesh(
    new THREE.SphereGeometry(0.0028, 10, 8),
    mats.sweatMat
  );
  sweatRunner.position.set(0.072, 0.045, -0.0755);
  sweatRunner.userData.baseY = 0.045;
  sweatRunner.userData.delay = 0.05;
  pivot.add(sweatRunner);
  sweatBeads.push(sweatRunner);

  // --- Hair: cap + back mass + sculpted strands ---
  const hairGroup = new THREE.Group();
  const hairCap = new THREE.Mesh(sculptHeadGeometry(1.09, true, seed * 7), hairMat);
  hairCap.position.set(0, 0.004, 0.008);
  hairGroup.add(hairCap);

  // Back mass sheet (merged with cap): long for P1, nape crop for P0
  const backMassGeo = new THREE.SphereGeometry(1, 28, 20);
  {
    const p = backMassGeo.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const lx = p.getX(i);
      const ly = p.getY(i);
      const taper = ly < -0.25 ? 1 - (-0.25 - ly) * 0.55 : 1;
      p.setXYZ(i, lx * 0.094 * Math.max(0.45, taper), ly, p.getZ(i) * 0.04);
    }
    backMassGeo.computeVertexNormals();
  }
  const backMass = new THREE.Mesh(backMassGeo, hairMat);
  if (isP1) {
    backMass.scale.set(1, 0.2, 1);
    backMass.position.set(0, -0.02, 0.078);
  } else {
    backMass.scale.set(1, 0.115, 1);
    backMass.position.set(0, 0.045, 0.076);
  }
  hairGroup.add(backMass);

  // Crown sweep strands: hairline → over the crown → back
  for (let i = 0; i < 16; i++) {
    const az = (i / 15 - 0.5) * 1.7; // spread across the front hairline
    const pts: THREE.Vector3[] = [];
    const steps = 5;
    for (let k = 0; k <= steps; k++) {
      const f = k / steps;
      const dy = 0.62 - f * 0.75;
      const dz = -Math.cos(az) * (0.72 - f * 1.35) + f * 0.45;
      const dx = Math.sin(az) * (0.72 - f * 0.4);
      pts.push(capPoint(dx, dy, dz, 0.0015 + Math.sin(f * Math.PI) * 0.0025));
    }
    hairGroup.add(hairStrand(pts, 0.0016, hairMat));
  }
  // Side locks tucked behind the ear line, hugging the jaw sides
  // (long for P1, jaw-length crop for P0) — never hanging over the cheek.
  for (const s of [-1, 1]) {
    const endY = isP1 ? -0.3 : -0.185;
    const lockPts = [
      capPoint(s * 0.85, 0.28, -0.3, 0.004),
      new THREE.Vector3(s * 0.112, -0.02, 0.005),
      new THREE.Vector3(s * 0.109, -0.13, 0.02),
      new THREE.Vector3(s * (isP1 ? 0.108 : 0.105), endY, isP1 ? 0.035 : 0.03),
    ];
    hairGroup.add(hairStrand(lockPts, 0.0023, hairMat));
    const lockPts2 = lockPts.map(
      (p) => new THREE.Vector3(p.x * 1.02, p.y - 0.014, p.z + 0.012)
    );
    hairGroup.add(hairStrand(lockPts2, 0.0016, hairMat));
  }
  // Back strands hanging down (long waterfall for P1, short nape wisps for P0)
  const backStrands = isP1 ? 20 : 8;
  for (let i = 0; i < backStrands; i++) {
    const fx = (i / (backStrands - 1) - 0.5) * 1.9;
    const endY = (isP1 ? -0.34 : -0.17) - rnd() * 0.05;
    const wave = (rnd() - 0.5) * 0.02;
    const pts = [
      capPoint(fx * 0.55, 0.42, 0.85, 0.003),
      new THREE.Vector3(fx * 0.05, 0.02, 0.114),
      new THREE.Vector3(fx * 0.048 + wave, -0.16, 0.12),
      new THREE.Vector3(fx * 0.046 - wave, endY, 0.112),
    ];
    hairGroup.add(hairStrand(pts, isP1 ? 0.0026 : 0.0022, hairMat));
  }
  // Damp forehead strands clinging down (sweated-through fear)
  for (const s of [-1, 1]) {
    const pts = [
      capPoint(s * 0.28, 0.58, -0.78, 0.003),
      new THREE.Vector3(s * 0.026, 0.062, -0.0905),
      new THREE.Vector3(s * 0.034, 0.032, -0.0885),
    ];
    hairGroup.add(hairStrand(pts, 0.0016, hairMat));
  }
  // Flyaways at the crown
  for (let i = 0; i < 4; i++) {
    const dx = (rnd() - 0.5) * 0.9;
    const dz = (rnd() - 0.5) * 0.9;
    const base = capPoint(dx, 0.85, dz, 0.003);
    const tip = base.clone();
    tip.x += (rnd() - 0.5) * 0.045;
    tip.y += 0.01 + rnd() * 0.008;
    tip.z += (rnd() - 0.5) * 0.045;
    hairGroup.add(
      hairStrand([base, base.clone().lerp(tip, 0.55), tip], 0.0009, hairMat)
    );
  }
  pivot.add(hairGroup);

  return {
    pivot,
    leftEye,
    rightEye,
    jawGroup,
    mouthInterior,
    tongue,
    nostrilWingL: wings[0],
    nostrilWingR: wings[1],
    hairGroup,
    sweatBeads,
    sweatRunner,
    seed,
    manual: false,
  };
}

// ============================================================================
// TERRIFIED-FACE ANIMATOR — blink, darting gaze, gasp cycle, breath, tremble
// Pure deterministic function of time (closed-form schedules), so it can be
// driven manually via `rig.updateFace(t)` or self-driven (see createCharacterAvatar).
// ============================================================================

interface GaspCycle {
  env: number; // 0 rest … 1 full gasp
  phase: number; // 0..1 within the 3.6s cycle
  flinch: number; // lid squeeze at the gasp peak
  exhale: number; // 0..1 progress through the exhale window
}

function gaspCycle(t: number, seed: number): GaspCycle {
  const G = 3.6;
  const p = (((t / G + seed * 0.29) % 1) + 1) % 1;
  let env = 0;
  if (p < 0.08) env = ss(0, 0.08, p); // sharp inhale
  else if (p < 0.27) env = 0.97 + 0.03 * Math.sin(t * 31 + seed * 9); // trembling hold
  else if (p < 0.47) env = 1 - ss(0.27, 0.47, p); // exhale
  const flinchRaw =
    p > 0.1 && p < 0.3 ? Math.sin((Math.PI * (p - 0.1)) / 0.2) : 0;
  return {
    env: Math.max(0, Math.min(1, env)),
    phase: p,
    flinch: Math.pow(Math.max(0, flinchRaw), 1.5),
    exhale: p > 0.27 && p < 0.47 ? (p - 0.27) / 0.2 : 0,
  };
}

/**
 * Closed-form blink schedule: 0 open … 1 fully closed.
 * Deliberately SEEDLESS: every character (and every multiplayer client
 * driving the face from wall-clock time) shares one blink schedule, and
 * both eyes use the identical closed amount — blinks stay in sync.
 */
function blinkClosed(t: number, fear: number): number {
  const period = 2.7;
  const dur = 0.17 - 0.04 * fear;
  const t0 = 1.2;
  let amount = 0;
  const kCenter = Math.floor((t - t0) / period);
  for (let k = kCenter - 1; k <= kCenter + 1; k++) {
    if (k < 0) continue;
    // Calm characters skip some blinks; scared ones blink at nearly every slot
    if (hash01(k * 7.3 + 11.7) > 0.5 + 0.48 * fear) continue;
    const start = t0 + k * period + (hash01(k * 3.9 + 23.1) - 0.5) * 1.1;
    const p = (t - start) / dur;
    if (p >= 0 && p <= 1) {
      amount = Math.max(amount, Math.pow(Math.sin(Math.PI * p), 1.35));
    }
    // Occasional nervous double-blink
    if (hash01(k * 5.1 + 41.3) > 0.68) {
      const p2 = (t - start - 0.3) / (dur * 0.75);
      if (p2 >= 0 && p2 <= 1) {
        amount = Math.max(amount, 0.8 * Math.pow(Math.sin(Math.PI * p2), 1.35));
      }
    }
  }
  return Math.max(0, Math.min(1, amount));
}

/** Drives one eye with the shared synced blink amount. */
function animateEye(
  eye: CharacterEyeRig,
  closed: number,
  gazeX: number,
  gazeY: number,
  fear: number,
  gaspEnv: number,
  t: number
): void {
  const wide = 1.1 + 0.1 * fear + 0.06 * gaspEnv; // scared sclera exposure
  eye.eyeballGroup.scale.y = wide * (1 - closed) + 0.08 * closed;
  eye.upperLidGroup.position.y =
    eye.upperLidGroup.userData.baseY +
    (fear * 0.0062 + gaspEnv * 0.002) * (1 - closed) -
    closed * 0.0175;
  eye.lowerLid.position.y =
    eye.lowerLid.userData.baseY + closed * 0.0028 + fear * 0.0012;
  eye.irisGroup.position.set(
    gazeX * 0.0042,
    gazeY * 0.0028,
    eye.irisGroup.userData.baseZ
  );
  eye.pupil.scale.setScalar(1 + 0.22 * fear + 0.28 * gaspEnv);
  // Brow: raised + inner-end-up, trembling under fear
  const browRaise =
    fear * 0.0085 +
    gaspEnv * 0.0045 +
    0.0012 * Math.sin(t * 16 + eye.side * 2.1) * (0.3 + fear);
  eye.browGroup.position.y = eye.browGroup.userData.baseY + browRaise;
  eye.browGroup.rotation.z =
    -eye.side * (0.3 + 0.16 * fear + 0.14 * gaspEnv + closed * 0.05);
}

/**
 * Poses the whole terrified face + gasping chest at time `timeSec`.
 * Exported so any controller/test can drive it deterministically; the
 * avatar also self-drives via `onBeforeRender` when `face.manual` is false.
 */
export function animateCharacterAvatarFace(
  rig: CharacterAvatarRig,
  timeSec: number,
  fear01?: number
): void {
  const { face, breath, materials: mats } = rig;
  const t = timeSec;
  const seed = face.seed;
  const fear =
    fear01 !== undefined
      ? Math.max(0, Math.min(1, fear01))
      : Math.max(0, Math.min(1, 0.78 + 0.22 * Math.sin(t * 0.21)));
  const gasp = gaspCycle(t, seed);
  const pant =
    (1 - gasp.env) * (0.5 + 0.5 * Math.sin(t * Math.PI * 2 * 1.45 + seed));
  // Mouth rests CLOSED — the jaw only opens for the gasp itself (plus a
  // whisper of pant between gasps, never a permanently agape mouth).
  const jawOpen = Math.max(
    0,
    Math.min(1, 0.95 * gasp.env + 0.08 * pant * (1 - gasp.env))
  );
  const breath01 = Math.max(0, Math.min(1, gasp.env * 0.85 + pant * 0.45));

  // Scared gaze saccades (fast darts, locked forward at gasp peak)
  const seg = 1.35;
  const gi = Math.floor(t / seg);
  const gp = (t - gi * seg) / seg;
  const saccade = ss(0, 0.09, gp);
  const fromX = hash01(seed * 3.1 + (gi - 1) * 17.3) * 2 - 1;
  const fromY = hash01(seed * 5.3 + (gi - 1) * 11.7) * 0.9 - 0.35;
  const toX = hash01(seed * 3.1 + gi * 17.3) * 2 - 1;
  const toY = hash01(seed * 5.3 + gi * 11.7) * 0.9 - 0.35;
  const gazeLock = 1 - 0.7 * gasp.env;
  const gazeX = (fromX + (toX - fromX) * saccade) * gazeLock;
  const gazeY = (fromY + (toY - fromY) * saccade) * gazeLock;

  // One synced blink for both eyes (and, via wall-clock self-drive, for
  // every character on every multiplayer client).
  const blink = Math.max(
    0,
    Math.min(1, blinkClosed(t, fear) + gasp.flinch * 0.55)
  );
  for (const eye of [face.leftEye, face.rightEye]) {
    animateEye(eye, blink, gazeX, gazeY, fear, gasp.env, t);
  }

  // Jaw + mouth interior + tongue
  face.jawGroup.rotation.x = -(0.015 + 0.44 * jawOpen);
  face.mouthInterior.scale.set(
    1.12 * (1 + 0.1 * gasp.env),
    0.1 + 0.62 * jawOpen,
    0.5
  );
  const tongueBase: THREE.Vector3 = face.tongue.userData.baseScale;
  face.tongue.scale.set(
    tongueBase.x,
    tongueBase.y * (1 + 0.18 * jawOpen),
    tongueBase.z
  );

  // Nostrils flare on the inhale
  for (const wing of [face.nostrilWingL, face.nostrilWingR]) {
    const b: THREE.Vector3 = wing.userData.baseScale;
    const k = 1 + 0.28 * gasp.env + 0.1 * pant;
    wing.scale.set(b.x * k, b.y * (2 - k) * 0.5 + b.y * 0.5, b.z * k);
  }

  // Head micro-recoil + fear tremble (inner pivot only)
  face.pivot.rotation.x =
    0.045 * gasp.env +
    0.012 * Math.sin(t * 2.2 + seed) +
    0.0035 * Math.sin(t * 12.7) * (0.4 + fear);
  face.pivot.rotation.y =
    0.02 * Math.sin(t * 0.83 + seed * 2) * (0.3 + fear) * (1 - 0.6 * gasp.env) +
    0.003 * Math.sin(t * 9.3) * fear;
  face.pivot.rotation.z =
    0.004 * Math.sin(t * 11.1 + seed) * (0.4 + fear) +
    0.03 * gasp.env * Math.sin(t * 1.9);

  // Hair lag bounce against the recoil
  face.hairGroup.rotation.x = -0.04 * gasp.env + 0.004 * Math.sin(t * 2.9 + seed);
  face.hairGroup.rotation.z = 0.005 * Math.sin(t * 1.6 + seed * 3);
  face.hairGroup.position.z = 0.003 * gasp.env;

  // Sweat: beads swell through the gasp; the temple runner slides on exhale
  for (const bead of face.sweatBeads) {
    const delay: number = bead.userData.delay ?? 0;
    const k = 0.35 + 0.85 * ss(delay, delay + 0.12, gasp.phase);
    bead.scale.setScalar(k);
  }
  face.sweatRunner.position.y =
    face.sweatRunner.userData.baseY - gasp.exhale * 0.028;

  // Fear flush deepens with the gasp (soft natural base, stronger on P1)
  const blushBase = seed > 0.5 ? 0.15 : 0.06;
  mats.blushMat.opacity = blushBase + 0.1 * fear + 0.08 * gasp.env;

  // Chest breath + startled shoulder hunch, synced to the gasp
  const chestBase: THREE.Vector3 = breath.chestPlate.userData.baseScale;
  breath.chestPlate.scale.set(
    chestBase.x * (1 + 0.04 * breath01),
    chestBase.y * (1 + 0.02 * breath01),
    chestBase.z * (1 + 0.1 * breath01)
  );
  for (const pec of [breath.pecL, breath.pecR]) {
    const b: THREE.Vector3 = pec.userData.baseScale;
    pec.scale.set(b.x * (1 + 0.03 * breath01), b.y, b.z * (1 + 0.08 * breath01));
  }
  breath.collarRing.position.y =
    breath.collarRing.userData.baseY + breath01 * 0.006;
  const hunch = gasp.env * 0.01 - breath01 * 0.003;
  breath.shoulderL.position.y = breath.shoulderL.userData.baseY + hunch;
  breath.shoulderR.position.y = breath.shoulderR.userData.baseY + hunch;
  mats.visorGlowMat.emissiveIntensity =
    1.05 + 1.5 * gasp.env + 0.25 * Math.sin(t * 5.3) * fear;
}

/**
 * Builds the complete semi-body character model for Player (index 0) or
 * Partner (index 1): lofted tactical bust, sculpted human head with hair,
 * blinking terrified eyes and gasping jaw, chest plate + telemetry core,
 * dorsal spine, sculpted 6DoF hands, the character's own bio-watch, and
 * the downed SOS ring.
 * Groups are returned unparented — the controller adds them to `bodyGroup`.
 */
export function createCharacterAvatar(
  index: number,
  watchTexture: THREE.Texture
): CharacterAvatarRig {
  const mats = createCharacterAvatarMaterials(index);
  const { suitMat, plateMat, darkTrimMat, visorGlowMat } = mats;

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

  // Contoured chest armor + luminous telemetry core (breath-animated)
  const chestPlate = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.115, 0.14, 8, 16),
    plateMat
  );
  chestPlate.rotation.z = Math.PI / 2;
  chestPlate.scale.set(1.0, 0.96, 0.55);
  chestPlate.userData.baseScale = chestPlate.scale.clone();
  chestPlate.position.set(0, 1.24, -0.095);
  torsoGroup.add(chestPlate);

  // Sculpted pec plates over the chest armor
  const pecGeo = new THREE.SphereGeometry(0.075, 20, 14);
  const pecL = new THREE.Mesh(pecGeo, plateMat);
  pecL.scale.set(1.1, 0.75, 0.5);
  pecL.userData.baseScale = pecL.scale.clone();
  pecL.position.set(-0.07, 1.27, -0.125);
  pecL.rotation.set(-0.12, 0.28, 0.05);
  const pecR = new THREE.Mesh(pecGeo, plateMat);
  pecR.scale.set(1.1, 0.75, 0.5);
  pecR.userData.baseScale = pecR.scale.clone();
  pecR.position.set(0.07, 1.27, -0.125);
  pecR.rotation.set(-0.12, -0.28, -0.05);
  torsoGroup.add(pecL, pecR);

  const sternumCore = new THREE.Mesh(
    new THREE.CylinderGeometry(0.028, 0.028, 0.022, 16),
    visorGlowMat
  );
  sternumCore.rotation.x = Math.PI / 2;
  sternumCore.position.set(0, 1.24, -0.165);
  torsoGroup.add(sternumCore);
  const sternumRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.036, 0.005, 8, 24),
    plateMat
  );
  sternumRing.position.set(0, 1.24, -0.162);
  torsoGroup.add(sternumRing);

  // Center zipper with teeth + glowing pull, following the chest contour
  const zipper = new THREE.Group();
  zipper.position.set(0, 1.17, -0.148);
  zipper.rotation.x = -0.15;
  const zipTape = new THREE.Mesh(
    new THREE.BoxGeometry(0.014, 0.34, 0.008),
    darkTrimMat
  );
  zipper.add(zipTape);
  for (let i = 0; i < 9; i++) {
    const tooth = new THREE.Mesh(
      new THREE.BoxGeometry(0.005, 0.012, 0.004),
      plateMat
    );
    tooth.position.set(i % 2 === 0 ? -0.0032 : 0.0032, -0.14 + i * 0.035, -0.005);
    zipper.add(tooth);
  }
  const zipPull = new THREE.Mesh(
    new THREE.TorusGeometry(0.008, 0.0022, 6, 14),
    visorGlowMat
  );
  zipPull.position.set(0, 0.15, -0.008);
  zipper.add(zipPull);
  torsoGroup.add(zipper);

  // Glowing chest piping ring + padded collar segments over the glow ring
  const piping = new THREE.Mesh(
    new THREE.TorusGeometry(1, 0.022, 8, 44),
    visorGlowMat
  );
  piping.rotation.x = Math.PI / 2;
  piping.scale.set(0.208, 0.14, 0.3);
  piping.position.set(0, 1.335, -0.01);
  torsoGroup.add(piping);

  const collarRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.088, 0.009, 10, 26),
    visorGlowMat
  );
  collarRing.rotation.x = Math.PI / 2 + 0.14;
  collarRing.position.set(0, 1.41, -0.006);
  collarRing.userData.baseY = 1.41;
  torsoGroup.add(collarRing);
  for (let i = 0; i < 5; i++) {
    const phi = (-64 + i * 32) * (Math.PI / 180);
    const pad = new THREE.Mesh(
      new THREE.BoxGeometry(0.034, 0.03, 0.016),
      darkTrimMat
    );
    pad.position.set(Math.sin(phi) * 0.082, 1.425, -Math.cos(phi) * 0.082 - 0.004);
    pad.rotation.set(0.14, phi, 0);
    torsoGroup.add(pad);
  }

  // Neck column + trapezius slopes into the shoulders
  const neckColumn = new THREE.Mesh(
    new THREE.CylinderGeometry(0.068, 0.082, 0.09, 20),
    suitMat
  );
  neckColumn.position.set(0, 1.47, -0.002);
  torsoGroup.add(neckColumn);
  for (const s of [-1, 1]) {
    const trap = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.034, 0.1, 6, 12),
      suitMat
    );
    trap.scale.set(1, 1, 0.8);
    trap.position.set(s * 0.1, 1.43, 0.01);
    trap.rotation.z = -s * 1.05;
    torsoGroup.add(trap);
  }

  // Deltoids + plate caps + accent rank lights (hunch with the gasp)
  const shoulderGroups: THREE.Mesh[] = [];
  for (const s of [-1, 1]) {
    const deltoid = new THREE.Mesh(
      new THREE.SphereGeometry(0.078, 20, 14),
      suitMat
    );
    deltoid.scale.set(1.05, 0.8, 0.95);
    deltoid.position.set(s * 0.208, 1.345, -0.005);
    deltoid.userData.baseY = 1.345;
    torsoGroup.add(deltoid);
    shoulderGroups.push(deltoid);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.082, 20, 14), plateMat);
    cap.scale.set(1.08, 0.5, 0.98);
    cap.position.set(s * 0.212, 1.378, -0.005);
    cap.userData.baseY = 1.378;
    torsoGroup.add(cap);
    shoulderGroups.push(cap);
    const rankLight = new THREE.Mesh(
      new THREE.CylinderGeometry(0.016, 0.016, 0.006, 16),
      visorGlowMat
    );
    rankLight.rotation.z = Math.PI / 2;
    rankLight.position.set(s * 0.288, 1.36, -0.005);
    torsoGroup.add(rankLight);
  }

  // Utility belt with pouches + buckle, conforming to the waist ellipse
  const belt = new THREE.Mesh(new THREE.TorusGeometry(1, 0.09, 10, 36), darkTrimMat);
  belt.rotation.x = Math.PI / 2;
  belt.scale.set(0.168, 0.118, 0.14);
  belt.position.set(0, 0.99, -0.002);
  torsoGroup.add(belt);
  for (const s of [-1, 0, 1]) {
    const pouch = new THREE.Mesh(
      new THREE.BoxGeometry(s === 0 ? 0.055 : 0.05, 0.07, 0.028),
      s === 0 ? plateMat : darkTrimMat
    );
    pouch.position.set(s * 0.09, 0.985, s === 0 ? -0.122 : -0.112);
    pouch.rotation.y = -s * 0.45;
    torsoGroup.add(pouch);
  }
  const beltLight = new THREE.Mesh(
    new THREE.BoxGeometry(0.02, 0.008, 0.004),
    visorGlowMat
  );
  beltLight.position.set(0, 1.005, -0.138);
  torsoGroup.add(beltLight);

  // Identity badge with accent bar (left chest)
  const badge = new THREE.Group();
  badge.position.set(-0.105, 1.315, -0.138);
  badge.rotation.set(-0.1, 0.45, 0);
  const badgePlate = new THREE.Mesh(
    new THREE.BoxGeometry(0.05, 0.032, 0.006),
    darkTrimMat
  );
  badge.add(badgePlate);
  const badgeBar = new THREE.Mesh(
    new THREE.BoxGeometry(0.034, 0.007, 0.003),
    visorGlowMat
  );
  badgeBar.position.set(0, 0.006, -0.004);
  badge.add(badgeBar);
  const badgeDot = new THREE.Mesh(
    new THREE.CylinderGeometry(0.004, 0.004, 0.003, 10),
    visorGlowMat
  );
  badgeDot.rotation.x = Math.PI / 2;
  badgeDot.position.set(-0.016, -0.008, -0.004);
  badge.add(badgeDot);
  torsoGroup.add(badge);

  // Dorsal spine + life-support backpack with canisters
  const dorsalSpine = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.045, 0.22, 6, 12),
    plateMat
  );
  dorsalSpine.scale.set(1.2, 1.0, 0.55);
  dorsalSpine.position.set(0, 1.18, 0.135);
  torsoGroup.add(dorsalSpine);

  const backpack = new THREE.Group();
  backpack.position.set(0, 1.21, 0.175);
  const packBody = new THREE.Mesh(
    new THREE.BoxGeometry(0.17, 0.26, 0.075),
    plateMat
  );
  backpack.add(packBody);
  const packLid = new THREE.Mesh(
    new THREE.BoxGeometry(0.18, 0.05, 0.085),
    darkTrimMat
  );
  packLid.position.y = 0.145;
  backpack.add(packLid);
  for (const s of [-1, 1]) {
    const canister = new THREE.Mesh(
      new THREE.CylinderGeometry(0.026, 0.026, 0.19, 14),
      plateMat
    );
    canister.position.set(s * 0.05, 0.01, 0.052);
    backpack.add(canister);
    const canCap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.028, 0.028, 0.025, 14),
      darkTrimMat
    );
    canCap.position.set(s * 0.05, 0.115, 0.052);
    backpack.add(canCap);
  }
  const packStrip = new THREE.Mesh(
    new THREE.BoxGeometry(0.1, 0.014, 0.006),
    visorGlowMat
  );
  packStrip.position.set(0, -0.09, 0.04);
  backpack.add(packStrip);
  torsoGroup.add(backpack);

  // 2) Realistic human head — sculpted skin skull, hair, wide terrified
  // eyes that blink, and a hinged jaw that gasps. Everything lives in the
  // face pivot so the animator's recoil/tremble never fights the
  // controller's pitch writes on `headGroup` itself.
  const face = buildCharacterFace(mats, index);
  headGroup.add(face.pivot);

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

  const rig: CharacterAvatarRig = {
    torsoGroup,
    headGroup,
    leftHand,
    rightHand,
    avatarWatchGroup,
    sosRing,
    materials: mats,
    face,
    breath: {
      chestPlate,
      pecL,
      pecR,
      collarRing,
      shoulderL: shoulderGroups[0],
      shoulderR: shoulderGroups[2],
    },
    updateFace: (timeSec: number, fear01?: number) =>
      animateCharacterAvatarFace(rig, timeSec, fear01),
  };

  // Self-driving terrified face: the controller only poses head/torso
  // groups, so blink/gasp/breath animate from the skull's own render hook.
  // Pure function of clock time — cheap, and safe under multi-eye renders.
  // Set `rig.face.manual = true` to pose the face externally instead.
  const skullMesh = face.pivot.children[0];
  if (skullMesh instanceof THREE.Mesh) {
    skullMesh.onBeforeRender = () => {
      if (!face.manual) {
        // Wall-clock epoch (not performance.now): every multiplayer client
        // evaluates the same blink/gasp schedules at the same instant.
        animateCharacterAvatarFace(rig, Date.now() / 1000);
      }
    };
  }

  // Settle into the breathing scared baseline before first render
  // (phase ~0.75 of the gasp cycle: parted lips, shallow panting).
  animateCharacterAvatarFace(rig, 2.4, 0.85);

  return rig;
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
