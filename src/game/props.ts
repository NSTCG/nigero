import * as THREE from 'three';
import {
  createAgarTexture,
  createBeakerTexture,
  createBrushedMetalTextures,
  createCrateStencilTexture,
  createFabricTextures,
  createHazardDrumTexture,
  createKeyboardTexture,
  createMonitorTexture,
  createPaintedMetalTextures,
  createPaperTexture,
  createPropLabelTexture,
  createSyringeTexture,
} from './textures';
import { FLAVOR_SAMPLE_NAMES, LocationTheme } from './themes';

/**
 * NIGERO // AAA LAB PROP MESHES
 * ---------------------------------------------------------------------------
 * Every shelf/desk prop is a proper multi-part 3D model: lathe-turned
 * glassware with real wall thickness, knurled bolted caps, brushed-metal PBR
 * sets (map + bump + roughness), fabric weave on rubber/straps, curved glass
 * labels that follow the vessel, cable runs, control panels and wear. No flat
 * single-box stand-ins anywhere — characters.ts is untouched, this file only
 * dresses the environment.
 */

export interface PropMaterials {
  glass: THREE.MeshStandardMaterial;
  glassLid: THREE.MeshStandardMaterial;
  steel: THREE.MeshStandardMaterial;
  darkSteel: THREE.MeshStandardMaterial;
  rubber: THREE.MeshStandardMaterial;
  paper: THREE.MeshStandardMaterial;
  brass: THREE.MeshStandardMaterial;
  painted: THREE.MeshStandardMaterial;
}

export function createPropMaterials(theme: LocationTheme): PropMaterials {
  const steelTex = createBrushedMetalTextures('#8a99a6', `#${theme.cryoGlow.toString(16).padStart(6, '0')}`);
  const darkTex = createBrushedMetalTextures('#3d4954');
  const fabricTex = createFabricTextures('#232b30', 2);
  const paintedTex = createPaintedMetalTextures('#aebcb6');
  return {
    glass: new THREE.MeshStandardMaterial({
      color: 0xcfeef2,
      transparent: true,
      opacity: 0.22,
      roughness: 0.06,
      metalness: 0.05,
      emissive: theme.cryoGlow,
      emissiveIntensity: 0.05,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
    glassLid: new THREE.MeshStandardMaterial({
      color: 0xbfdde4,
      transparent: true,
      opacity: 0.34,
      roughness: 0.09,
      metalness: 0.1,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
    steel: new THREE.MeshStandardMaterial({
      map: steelTex.map,
      bumpMap: steelTex.bumpMap,
      bumpScale: 0.012,
      roughnessMap: steelTex.roughnessMap,
      color: 0xb9c6d0,
      metalness: 0.88,
      roughness: 0.42,
    }),
    darkSteel: new THREE.MeshStandardMaterial({
      map: darkTex.map,
      bumpMap: darkTex.bumpMap,
      bumpScale: 0.014,
      roughnessMap: darkTex.roughnessMap,
      color: 0x7e8b96,
      metalness: 0.8,
      roughness: 0.5,
    }),
    rubber: new THREE.MeshStandardMaterial({
      ...(fabricTex
        ? { map: fabricTex.map, bumpMap: fabricTex.bumpMap, bumpScale: 0.01 }
        : {}),
      color: 0x39424a,
      metalness: 0.05,
      roughness: 0.92,
    }),
    paper: new THREE.MeshStandardMaterial({
      color: 0xe8e4d8,
      metalness: 0.0,
      roughness: 0.85,
      side: THREE.DoubleSide,
    }),
    brass: new THREE.MeshStandardMaterial({
      color: 0xb08a3e,
      metalness: 0.92,
      roughness: 0.34,
    }),
    painted: new THREE.MeshStandardMaterial({
      ...(paintedTex
        ? {
            map: paintedTex.map,
            bumpMap: paintedTex.bumpMap,
            bumpScale: 0.014,
            roughnessMap: paintedTex.roughnessMap,
          }
        : {}),
      color: paintedTex ? 0xffffff : 0xaebcb6,
      metalness: 0.35,
      roughness: 0.55,
    }),
  };
}

// ---------------------------------------------------------------------------
// Small construction helpers shared by every prop below
// ---------------------------------------------------------------------------

function liquidMaterial(theme: LocationTheme, emissiveMul = 1): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: theme.tankLiquid,
    emissive: theme.tankEmissive,
    emissiveIntensity: 0.8 * emissiveMul,
    transparent: true,
    opacity: 0.72,
    roughness: 0.15,
    metalness: 0.05,
  });
}

/** Lathe-turned profile (glassware, drums, bottles) — smooth AAA silhouette. */
function latheMesh(
  profile: ReadonlyArray<readonly [number, number]>,
  mat: THREE.Material,
  segments = 28
): THREE.Mesh {
  const pts = profile.map(([x, y]) => new THREE.Vector2(Math.max(0.0001, x), y));
  const mesh = new THREE.Mesh(new THREE.LatheGeometry(pts, segments), mat);
  return mesh;
}

/** Ring of hex bolts standing proud of a surface at height y. */
function boltRing(
  parent: THREE.Object3D,
  radius: number,
  y: number,
  count: number,
  mat: THREE.Material,
  boltR = 0.009,
  boltH = 0.016
): void {
  const geo = new THREE.CylinderGeometry(boltR, boltR, boltH, 6);
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const bolt = new THREE.Mesh(geo, mat);
    bolt.position.set(Math.cos(a) * radius, y, Math.sin(a) * radius);
    bolt.rotation.y = -a;
    parent.add(bolt);
  }
}

/** Knurled rim: short vertical ridges around a cap edge. */
function knurlRing(
  parent: THREE.Object3D,
  radius: number,
  y: number,
  count: number,
  mat: THREE.Material,
  ridgeH = 0.02
): void {
  const geo = new THREE.BoxGeometry(0.006, ridgeH, 0.006);
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const ridge = new THREE.Mesh(geo, mat);
    ridge.position.set(Math.cos(a) * radius, y, Math.sin(a) * radius);
    ridge.rotation.y = -a;
    parent.add(ridge);
  }
}

/** Label that wraps a cylindrical vessel (conforms to curvature, no float). */
function curvedLabel(
  radius: number,
  height: number,
  tex: THREE.Texture,
  thetaLength = 1.5
): THREE.Mesh {
  const mesh = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius, height, 16, 1, true, -thetaLength / 2, thetaLength),
    new THREE.MeshStandardMaterial({ map: tex, roughness: 0.82, metalness: 0 })
  );
  return mesh;
}

/** Smooth cable/hose run through points (Catmull-Rom tube). */
function cableRun(
  points: ReadonlyArray<readonly [number, number, number]>,
  radius: number,
  mat: THREE.Material
): THREE.Mesh {
  const curve = new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
  return new THREE.Mesh(new THREE.TubeGeometry(curve, 20, radius, 7, false), mat);
}

function box(w: number, h: number, d: number, mat: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  return m;
}

function cyl(
  rTop: number,
  rBottom: number,
  h: number,
  mat: THREE.Material,
  x = 0,
  y = 0,
  z = 0,
  seg = 20
): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBottom, h, seg), mat);
  m.position.set(x, y, z);
  return m;
}

// ---------------------------------------------------------------------------
// Specimen jar — lathe glass with thick base, fluid, tendrilled sample,
// knurled bolted cap, curved archive label.
// ---------------------------------------------------------------------------
export function createSpecimenJar(
  theme: LocationTheme,
  mats: PropMaterials,
  sampleIndex: number
): THREE.Group {
  const g = new THREE.Group();
  const names = FLAVOR_SAMPLE_NAMES[theme.propFlavor];
  const labelName = names[sampleIndex % names.length];
  const accentHex = `#${theme.cryoGlow.toString(16).padStart(6, '0')}`;

  // Bolted steel base ring + rubber gasket
  g.add(cyl(0.088, 0.1, 0.03, mats.darkSteel, 0, 0.015, 0, 24));
  g.add(cyl(0.082, 0.082, 0.012, mats.rubber, 0, 0.036, 0, 24));
  boltRing(g, 0.082, 0.034, 8, mats.steel, 0.007, 0.014);

  // Glass vessel: lathe profile with heavy punted bottom + shoulder lip
  const glass = latheMesh(
    [
      [0.001, 0.03],
      [0.055, 0.03],
      [0.074, 0.038],
      [0.079, 0.055],
      [0.079, 0.225],
      [0.083, 0.24],
      [0.083, 0.25],
    ],
    mats.glass,
    28
  );
  g.add(glass);

  // Fluid column + glossy meniscus disc
  g.add(cyl(0.07, 0.07, 0.175, liquidMaterial(theme, 0.9), 0, 0.12, 0, 24));
  const meniscus = cyl(
    0.07,
    0.07,
    0.004,
    new THREE.MeshStandardMaterial({
      color: theme.tankLiquid,
      emissive: theme.tankEmissive,
      emissiveIntensity: 1.1,
      transparent: true,
      opacity: 0.9,
      roughness: 0.05,
    }),
    0,
    0.208,
    0,
    24
  );
  g.add(meniscus);

  // Floating sample mass with dangling tendrils
  const sample = new THREE.Group();
  sample.position.y = 0.125;
  sample.rotation.set(0.4, sampleIndex * 1.3, 0.2);
  const core = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.036, 1),
    new THREE.MeshStandardMaterial({
      color: theme.specimenTint,
      roughness: 0.5,
      metalness: 0.08,
      emissive: theme.tankEmissive,
      emissiveIntensity: 0.3,
      bumpMap: createFabricTextures('#7c3e44', 1)?.bumpMap,
      bumpScale: 0.008,
    })
  );
  core.scale.set(1, 1.35, 0.9);
  sample.add(core);
  for (let t = 0; t < 4; t++) {
    const tendril = new THREE.Mesh(
      new THREE.CylinderGeometry(0.004, 0.0015, 0.055, 6),
      core.material as THREE.Material
    );
    const a = (t / 4) * Math.PI * 2 + 0.5;
    tendril.position.set(Math.cos(a) * 0.024, -0.055, Math.sin(a) * 0.024);
    tendril.rotation.set(Math.sin(a) * 0.35, 0, Math.cos(a) * 0.35);
    sample.add(tendril);
  }
  g.add(sample);

  // Knurled metal cap + top handle loop
  g.add(cyl(0.089, 0.083, 0.045, mats.steel, 0, 0.268, 0, 24));
  knurlRing(g, 0.09, 0.268, 20, mats.darkSteel, 0.024);
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.032, 0.006, 8, 18, Math.PI), mats.steel);
  handle.position.y = 0.292;
  g.add(handle);
  boltRing(g, 0.055, 0.3, 4, mats.darkSteel, 0.007, 0.016);

  // Curved archive label hugging the glass (front)
  const label = curvedLabel(0.0815, 0.052, createPropLabelTexture(labelName, accentHex), 1.35);
  label.position.y = 0.105;
  g.add(label);

  return g;
}

// ---------------------------------------------------------------------------
// Microscope — cast base with feet, jointed arm, mechanical stage with slide
// + cover slip, condenser, revolving turret, binocular tube with lenses,
// knurled focus/coarse knobs and a power cable.
// ---------------------------------------------------------------------------
export function createMicroscope(mats: PropMaterials): THREE.Group {
  const g = new THREE.Group();

  // Weighted base + rubber feet
  g.add(box(0.17, 0.032, 0.21, mats.darkSteel, 0, 0.02, 0));
  g.add(box(0.15, 0.014, 0.18, mats.steel, 0, 0.042, 0));
  for (const fx of [-0.065, 0.065]) {
    for (const fz of [-0.08, 0.08]) {
      g.add(cyl(0.014, 0.016, 0.012, mats.rubber, fx, 0.006, fz, 10));
    }
  }

  // Illuminator housing under the stage + condenser lens
  g.add(cyl(0.032, 0.04, 0.045, mats.steel, 0, 0.072, 0.035, 16));
  const lampLens = cyl(
    0.02,
    0.02,
    0.006,
    new THREE.MeshStandardMaterial({ color: 0xbfe0ee, emissive: 0x9fd4e8, emissiveIntensity: 0.7, roughness: 0.1 }),
    0,
    0.097,
    0.035,
    16
  );
  g.add(lampLens);

  // Upright pillar with joint discs
  g.add(box(0.05, 0.19, 0.045, mats.steel, 0, 0.14, -0.065));
  for (const jy of [0.07, 0.21]) {
    const joint = cyl(0.032, 0.032, 0.062, mats.darkSteel, 0, jy, -0.065, 16);
    joint.rotation.z = Math.PI / 2;
    g.add(joint);
  }

  // Mechanical stage: plate, slide rails, specimen slide + cover slip
  g.add(box(0.13, 0.014, 0.11, mats.darkSteel, 0, 0.125, 0.03));
  g.add(box(0.13, 0.006, 0.012, mats.steel, 0, 0.135, 0.075));
  g.add(box(0.012, 0.006, 0.09, mats.steel, -0.045, 0.135, 0.03));
  const slide = box(
    0.062,
    0.004,
    0.024,
    new THREE.MeshStandardMaterial({ color: 0xbfe8ee, transparent: true, opacity: 0.55, roughness: 0.08 }),
    0.005,
    0.136,
    0.03
  );
  g.add(slide);
  const specimenDot = cyl(
    0.007,
    0.007,
    0.003,
    new THREE.MeshStandardMaterial({ color: 0x7c3e44, emissive: 0x3d1418, emissiveIntensity: 0.5, roughness: 0.4 }),
    0.005,
    0.14,
    0.03,
    12
  );
  g.add(specimenDot);
  g.add(box(0.02, 0.0015, 0.02, mats.glassLid, 0.005, 0.142, 0.03));

  // Curved arm over the stage
  const arm = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.017, 12, 22, Math.PI * 0.8), mats.steel);
  arm.position.set(0, 0.2, -0.055);
  arm.rotation.z = Math.PI * 0.1;
  g.add(arm);

  // Revolving nosepiece + 4 objectives with colored bands
  g.add(cyl(0.032, 0.036, 0.022, mats.darkSteel, 0, 0.235, 0.025, 16));
  const bandColors = [0xc0392b, 0xe8c832, 0x2e7fc2, 0xffffff];
  for (let o = 0; o < 4; o++) {
    const a = (o / 4) * Math.PI * 2 + 0.4;
    const og = new THREE.Group();
    og.position.set(Math.cos(a) * 0.021, 0.218, 0.025 + Math.sin(a) * 0.021);
    og.rotation.set(Math.sin(a) * 0.16, 0, -Math.cos(a) * 0.16);
    og.add(cyl(0.008, 0.011, 0.038, mats.steel, 0, 0, 0, 12));
    og.add(cyl(0.0115, 0.0115, 0.008, new THREE.MeshStandardMaterial({ color: bandColors[o], roughness: 0.5 }), 0, -0.012, 0, 12));
    og.add(cyl(0.005, 0.007, 0.01, mats.brass, 0, -0.023, 0, 10));
    g.add(og);
  }

  // Binocular head: twin angled tubes with glass lenses + rubber eye cups
  for (const s of [-1, 1]) {
    const tube = cyl(0.015, 0.019, 0.085, mats.darkSteel, s * 0.028, 0.3, -0.005, 14);
    tube.rotation.x = -0.55;
    tube.rotation.z = s * -0.18;
    g.add(tube);
    const cup = cyl(0.021, 0.017, 0.016, mats.rubber, s * 0.036, 0.33, 0.018, 14);
    cup.rotation.x = -0.55;
    cup.rotation.z = s * -0.18;
    g.add(cup);
    const lens = cyl(
      0.013,
      0.013,
      0.004,
      new THREE.MeshStandardMaterial({ color: 0x9fd4e8, emissive: 0x2a5a72, emissiveIntensity: 0.6, roughness: 0.05, metalness: 0.3 }),
      s * 0.037,
      0.326,
      0.023,
      14
    );
    lens.rotation.x = -0.55;
    lens.rotation.z = s * -0.18;
    g.add(lens);
  }
  g.add(box(0.07, 0.045, 0.06, mats.steel, 0, 0.268, -0.02));

  // Coarse + fine focus knobs (knurled discs on both sides, axis along X)
  for (const s of [-1, 1]) {
    const coarse = cyl(0.02, 0.02, 0.016, mats.rubber, s * 0.045, 0.15, -0.065, 18);
    coarse.rotation.z = Math.PI / 2;
    g.add(coarse);
    // Knurl ridges around the X axis (in the YZ plane at the knob face)
    const ridgeGeo = new THREE.BoxGeometry(0.014, 0.004, 0.004);
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      const ridge = new THREE.Mesh(ridgeGeo, mats.darkSteel);
      ridge.position.set(s * 0.045, 0.15 + Math.cos(a) * 0.02, -0.065 + Math.sin(a) * 0.02);
      ridge.rotation.x = -a;
      g.add(ridge);
    }
    const fine = cyl(0.013, 0.013, 0.014, mats.steel, s * 0.062, 0.15, -0.065, 14);
    fine.rotation.z = Math.PI / 2;
    g.add(fine);
  }

  // Power cable drooping from the base rear
  g.add(cableRun([[0, 0.03, -0.1], [0.05, 0.012, -0.16], [0.11, 0.008, -0.13], [0.15, 0.01, -0.18]], 0.004, mats.rubber));

  return g;
}

// ---------------------------------------------------------------------------
// Benchtop centrifuge — lathed body, domed lid with handle, rotor with angled
// tube buckets, display panel, vents, feet.
// ---------------------------------------------------------------------------
export function createCentrifuge(theme: LocationTheme, mats: PropMaterials): THREE.Group {
  const g = new THREE.Group();
  const accentHex = `#${theme.cryoGlow.toString(16).padStart(6, '0')}`;

  for (const fx of [-0.055, 0.055]) {
    for (const fz of [-0.055, 0.055]) {
      g.add(cyl(0.013, 0.015, 0.01, mats.rubber, fx, 0.005, fz, 10));
    }
  }

  const body = latheMesh(
    [
      [0.001, 0.008],
      [0.08, 0.008],
      [0.094, 0.02],
      [0.096, 0.055],
      [0.09, 0.085],
      [0.082, 0.092],
    ],
    mats.steel,
    32
  );
  g.add(body);

  // Cooling vents around the lower body
  for (let v = 0; v < 10; v++) {
    const a = (v / 10) * Math.PI * 2;
    const vent = box(0.012, 0.03, 0.004, mats.darkSteel, Math.cos(a) * 0.095, 0.04, Math.sin(a) * 0.095);
    vent.rotation.y = -a;
    g.add(vent);
  }

  // Rotor disc + angled tube buckets with glowing fills
  g.add(cyl(0.055, 0.055, 0.018, mats.darkSteel, 0, 0.1, 0, 24));
  for (let r = 0; r < 8; r++) {
    const a = (r / 8) * Math.PI * 2;
    const bucket = new THREE.Group();
    bucket.position.set(Math.cos(a) * 0.037, 0.104, Math.sin(a) * 0.037);
    bucket.rotation.set(Math.sin(a) * 0.28, 0, -Math.cos(a) * 0.28);
    bucket.add(cyl(0.0085, 0.0085, 0.034, mats.steel, 0, 0.006, 0, 12));
    bucket.add(cyl(0.007, 0.007, 0.026, liquidMaterial(theme, 0.65), 0, 0.008, 0, 10));
    bucket.add(cyl(0.0095, 0.0095, 0.007, mats.rubber, 0, 0.026, 0, 12));
    g.add(bucket);
  }
  g.add(cyl(0.012, 0.016, 0.02, mats.brass, 0, 0.115, 0, 12));

  // Domed glass lid + steel handle arch
  const lid = new THREE.Mesh(
    new THREE.SphereGeometry(0.086, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2),
    mats.glassLid
  );
  lid.position.y = 0.093;
  lid.scale.y = 0.6;
  g.add(lid);
  const lidHandle = new THREE.Mesh(new THREE.TorusGeometry(0.035, 0.006, 8, 18, Math.PI), mats.darkSteel);
  lidHandle.position.y = 0.145;
  g.add(lidHandle);

  // Front display: curved screen hugging the lathe body + radial knob + LEDs.
  // (Cylinder theta: x = r·sinθ, z = r·cosθ — θ=0 faces +Z/front.)
  const disp = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0975, 0.0975, 0.042, 20, 1, true, -0.42, 0.84),
    new THREE.MeshBasicMaterial({ map: createMonitorTexture(accentHex) })
  );
  disp.position.y = 0.056;
  g.add(disp);
  const knobTheta = 0.62;
  const knob = cyl(0.011, 0.011, 0.014, mats.rubber, Math.sin(knobTheta) * 0.098, 0.052, Math.cos(knobTheta) * 0.098, 14);
  knob.rotation.set(Math.PI / 2, 0, 0);
  knob.rotateY(knobTheta);
  g.add(knob);
  for (let l = 0; l < 3; l++) {
    const th = -0.3 + l * 0.16;
    const led = new THREE.Mesh(
      new THREE.SphereGeometry(0.004, 8, 8),
      new THREE.MeshBasicMaterial({ color: l === 1 ? 0xffa502 : theme.cryoGlow })
    );
    led.position.set(Math.sin(th) * 0.098, 0.031, Math.cos(th) * 0.098);
    g.add(led);
  }

  return g;
}

// ---------------------------------------------------------------------------
// Graduated beaker — lathe glass with spouted lip, thick base, fluid with
// meniscus, stir rod and printed graduations.
// ---------------------------------------------------------------------------
export function createBeaker(
  theme: LocationTheme,
  mats: PropMaterials,
  fluidIndex = 0
): THREE.Group {
  const g = new THREE.Group();
  const fluidColors = [theme.tankLiquid, 0xffa502, 0x2ed573, 0x54a0ff];
  const fc = fluidColors[fluidIndex % fluidColors.length];

  const glass = latheMesh(
    [
      [0.001, 0.004],
      [0.03, 0.004],
      [0.036, 0.01],
      [0.038, 0.03],
      [0.04, 0.095],
      [0.042, 0.1],
    ],
    mats.glass,
    24
  );
  g.add(glass);

  const fluid = latheMesh(
    [
      [0.001, 0.008],
      [0.03, 0.008],
      [0.033, 0.016],
      [0.034, 0.052],
      [0.001, 0.056],
    ],
    new THREE.MeshStandardMaterial({
      color: fc,
      emissive: fc,
      emissiveIntensity: 0.4,
      transparent: true,
      opacity: 0.82,
      roughness: 0.08,
    }),
    24
  );
  g.add(fluid);

  // Poured lip (partial torus flare) + flat stir rod leaning in the fluid
  const lip = new THREE.Mesh(
    new THREE.TorusGeometry(0.04, 0.004, 8, 18, Math.PI * 0.7),
    mats.glassLid
  );
  lip.position.y = 0.1;
  lip.rotation.x = Math.PI / 2;
  lip.rotation.z = 0.4;
  g.add(lip);
  const rod = cyl(0.0028, 0.0028, 0.13, mats.glassLid, 0.018, 0.075, 0.008, 8);
  rod.rotation.z = -0.22;
  rod.rotation.x = 0.12;
  g.add(rod);

  const grads = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0405, 0.0365, 0.1, 24, 1, true),
    new THREE.MeshBasicMaterial({
      map: createBeakerTexture(`#${theme.cryoGlow.toString(16).padStart(6, '0')}`),
      transparent: true,
      opacity: 0.8,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  grads.position.y = 0.05;
  g.add(grads);

  return g;
}

// ---------------------------------------------------------------------------
// Erlenmeyer flask — single lathe profile (cone body flowing into neck),
// matching liquid lathe, boiling chips, cork stopper.
// ---------------------------------------------------------------------------
export function createFlask(theme: LocationTheme, mats: PropMaterials): THREE.Group {
  const g = new THREE.Group();

  const glass = latheMesh(
    [
      [0.001, 0.003],
      [0.044, 0.003],
      [0.05, 0.01],
      [0.048, 0.02],
      [0.02, 0.085],
      [0.0155, 0.1],
      [0.0145, 0.135],
      [0.017, 0.142],
      [0.017, 0.148],
    ],
    mats.glass,
    28
  );
  g.add(glass);

  const fluid = latheMesh(
    [
      [0.001, 0.007],
      [0.042, 0.007],
      [0.046, 0.014],
      [0.037, 0.052],
      [0.001, 0.054],
    ],
    liquidMaterial(theme, 0.85),
    24
  );
  g.add(fluid);

  // Boiling chips at the bottom + cork stopper in the neck
  const chipMat = new THREE.MeshStandardMaterial({ color: 0x9aa4a8, roughness: 0.9 });
  for (let c = 0; c < 5; c++) {
    const chip = new THREE.Mesh(new THREE.TetrahedronGeometry(0.006), chipMat);
    chip.position.set((c % 3 - 1) * 0.016, 0.01, ((c * 2) % 3 - 1) * 0.013);
    chip.rotation.set(c, c * 1.7, c * 0.6);
    g.add(chip);
  }
  const cork = latheMesh(
    [
      [0.001, 0.12],
      [0.013, 0.12],
      [0.0155, 0.145],
      [0.019, 0.16],
      [0.001, 0.164],
    ],
    new THREE.MeshStandardMaterial({ color: 0xb08a5a, roughness: 0.95 }),
    18
  );
  g.add(cork);

  return g;
}

// ---------------------------------------------------------------------------
// Test-tube rack — drilled top plate, feet, numbered tubes with rounded
// bottoms, colored fills, ridged caps and a color-coded dot band.
// ---------------------------------------------------------------------------
export function createTubeRack(theme: LocationTheme, mats: PropMaterials): THREE.Group {
  const g = new THREE.Group();

  g.add(box(0.2, 0.018, 0.062, mats.darkSteel, 0, 0.012, 0));
  const topPlate = box(0.2, 0.014, 0.052, mats.steel, 0, 0.092, 0);
  g.add(topPlate);
  // Side pillars + carry handles
  for (const s of [-1, 1]) {
    g.add(box(0.013, 0.092, 0.05, mats.darkSteel, s * 0.093, 0.056, 0));
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.004, 6, 14, Math.PI), mats.steel);
    handle.position.set(s * 0.093, 0.1, 0);
    handle.rotation.z = Math.PI / 2;
    handle.rotation.y = Math.PI / 2;
    g.add(handle);
  }
  for (const fx of [-0.08, 0.08]) {
    for (const fz of [-0.02, 0.02]) {
      g.add(cyl(0.008, 0.009, 0.008, mats.rubber, fx, 0.004, fz, 8));
    }
  }

  const tubeColors = [theme.tankLiquid, 0xff6b81, 0x7bed9f, 0x70a1ff, 0xffa502, 0xeccc68];
  for (let t = 0; t < 6; t++) {
    const x = -0.075 + t * 0.03;
    // Dark hole collar on the top plate where the tube passes through
    g.add(cyl(0.0115, 0.0115, 0.006, mats.rubber, x, 0.1, 0, 14));

    const tube = new THREE.Group();
    tube.position.set(x, 0.078, 0);
    const wall = new THREE.Mesh(new THREE.CylinderGeometry(0.0095, 0.0095, 0.105, 14, 1, true), mats.glass);
    tube.add(wall);
    const bottom = new THREE.Mesh(new THREE.SphereGeometry(0.0095, 14, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), mats.glass);
    bottom.position.y = -0.052;
    tube.add(bottom);
    const fluidH = 0.045 + (t % 3) * 0.014;
    tube.add(
      cyl(
        0.008,
        0.008,
        fluidH,
        new THREE.MeshStandardMaterial({
          color: tubeColors[t],
          emissive: tubeColors[t],
          emissiveIntensity: 0.45,
          transparent: true,
          opacity: 0.88,
          roughness: 0.12,
        }),
        0,
        -0.052 + fluidH / 2 + 0.004,
        0,
        12
      )
    );
    // Ridged screw cap + color dot on top
    tube.add(cyl(0.011, 0.011, 0.015, mats.rubber, 0, 0.058, 0, 14));
    knurlRing(tube, 0.011, 0.058, 10, mats.darkSteel, 0.01);
    tube.add(
      cyl(0.005, 0.005, 0.003, new THREE.MeshStandardMaterial({ color: tubeColors[t], roughness: 0.5 }), 0, 0.067, 0, 10)
    );
    g.add(tube);
  }

  return g;
}

// ---------------------------------------------------------------------------
// Lab terminal — beveled case, framed screen with glass sheen, stand,
// textured keyboard deck with cable, mouse on a pad.
// ---------------------------------------------------------------------------
export function createTerminal(theme: LocationTheme, mats: PropMaterials): THREE.Group {
  const g = new THREE.Group();
  const accentHex = `#${theme.cryoGlow.toString(16).padStart(6, '0')}`;

  // Case with corner-trim battens + side vents
  g.add(box(0.25, 0.2, 0.17, mats.darkSteel, 0, 0.1, 0));
  g.add(box(0.26, 0.016, 0.18, mats.steel, 0, 0.202, 0));
  for (const sx of [-1, 1]) {
    for (let v = 0; v < 4; v++) {
      g.add(box(0.004, 0.012, 0.09, mats.rubber, sx * 0.127, 0.07 + v * 0.028, -0.02));
    }
  }
  // Front bezel frame (4 bars) + screwed corners
  g.add(box(0.23, 0.018, 0.006, mats.rubber, 0, 0.185, 0.088));
  g.add(box(0.23, 0.018, 0.006, mats.rubber, 0, 0.03, 0.088));
  g.add(box(0.018, 0.17, 0.006, mats.rubber, -0.106, 0.107, 0.088));
  g.add(box(0.018, 0.17, 0.006, mats.rubber, 0.106, 0.107, 0.088));
  for (const sx of [-1, 1]) {
    for (const sy of [0.045, 0.17]) {
      const screw = cyl(0.004, 0.004, 0.004, mats.steel, sx * 0.106, sy, 0.092, 8);
      screw.rotation.x = Math.PI / 2;
      g.add(screw);
    }
  }

  const screen = new THREE.Mesh(
    new THREE.PlaneGeometry(0.2, 0.145),
    new THREE.MeshBasicMaterial({ map: createMonitorTexture(accentHex) })
  );
  screen.position.set(0, 0.107, 0.087);
  g.add(screen);
  // Glass sheen pane just proud of the display
  const sheen = new THREE.Mesh(
    new THREE.PlaneGeometry(0.2, 0.145),
    new THREE.MeshStandardMaterial({
      color: 0xd8f2ff,
      transparent: true,
      opacity: 0.07,
      roughness: 0.05,
      metalness: 0.4,
      depthWrite: false,
    })
  );
  sheen.position.set(0, 0.107, 0.0895);
  g.add(sheen);

  // Power LED + drive slot under the screen
  const led = new THREE.Mesh(new THREE.SphereGeometry(0.004, 8, 8), new THREE.MeshBasicMaterial({ color: theme.cryoGlow }));
  led.position.set(0.09, 0.022, 0.089);
  g.add(led);
  g.add(box(0.07, 0.006, 0.004, mats.rubber, -0.05, 0.022, 0.089));

  // Keyboard deck: base slab + textured top face plate + coiled cable
  const kbBase = box(0.25, 0.012, 0.095, mats.darkSteel, -0.02, 0.008, 0.145);
  kbBase.rotation.x = 0.1;
  g.add(kbBase);
  const kbTop = new THREE.Mesh(
    new THREE.PlaneGeometry(0.24, 0.088),
    new THREE.MeshStandardMaterial({ map: createKeyboardTexture(), roughness: 0.65, metalness: 0.15 })
  );
  kbTop.position.set(-0.02, 0.0155, 0.145);
  kbTop.rotation.x = -Math.PI / 2 + 0.1;
  g.add(kbTop);
  g.add(cableRun([[0.06, 0.012, 0.1], [0.1, 0.006, 0.05], [0.08, 0.005, -0.01]], 0.0035, mats.rubber));

  // Mouse on a pad to the right of the keyboard
  const pad = box(0.085, 0.004, 0.11, mats.rubber, 0.17, 0.003, 0.145);
  pad.rotation.y = 0.15;
  g.add(pad);
  const mouse = new THREE.Group();
  mouse.position.set(0.17, 0.005, 0.145);
  mouse.rotation.y = 0.15;
  const mouseBody = new THREE.Mesh(new THREE.SphereGeometry(0.028, 18, 12), mats.darkSteel);
  mouseBody.scale.set(0.85, 0.5, 1.25);
  mouseBody.position.y = 0.012;
  mouse.add(mouseBody);
  mouse.add(box(0.003, 0.004, 0.02, mats.rubber, 0, 0.024, -0.012));
  const wheel = cyl(0.005, 0.005, 0.004, mats.steel, 0, 0.022, -0.016, 10);
  wheel.rotation.z = Math.PI / 2;
  mouse.add(wheel);
  g.add(mouse);
  g.add(cableRun([[0.17, 0.01, 0.11], [0.15, 0.005, 0.06], [0.12, 0.004, 0.02]], 0.0028, mats.rubber));

  return g;
}

// ---------------------------------------------------------------------------
// Hazard drum — lathe ribbed body, bung caps, bail handle, curved stencil.
// ---------------------------------------------------------------------------
export function createHazardCanister(theme: LocationTheme, mats: PropMaterials): THREE.Group {
  const g = new THREE.Group();

  const body = latheMesh(
    [
      [0.001, 0.004],
      [0.062, 0.004],
      [0.071, 0.012],
      [0.071, 0.05],
      [0.076, 0.058],
      [0.076, 0.068],
      [0.071, 0.076],
      [0.071, 0.112],
      [0.076, 0.12],
      [0.076, 0.13],
      [0.071, 0.138],
      [0.064, 0.155],
      [0.05, 0.162],
      [0.001, 0.164],
    ],
    new THREE.MeshStandardMaterial({
      map: createHazardDrumTexture(theme.wallPalette.hazard),
      metalness: 0.5,
      roughness: 0.52,
    }),
    28
  );
  g.add(body);

  // Main bung + secondary vent bung with hex flats
  g.add(cyl(0.028, 0.032, 0.022, mats.darkSteel, -0.02, 0.172, 0, 6));
  g.add(cyl(0.013, 0.015, 0.016, mats.brass, 0.032, 0.169, 0.01, 6));

  // Bail handle on pivot lugs
  for (const s of [-1, 1]) {
    g.add(box(0.012, 0.03, 0.018, mats.steel, s * 0.068, 0.15, 0));
  }
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.068, 0.006, 8, 22, Math.PI), mats.steel);
  handle.position.y = 0.162;
  handle.rotation.y = Math.PI / 2;
  g.add(handle);

  // Small contents tag tucked below the lower rib (body texture carries the
  // hazard band + BIOHAZARD stencil around the full wrap)
  const tag = curvedLabel(0.0725, 0.032, createPropLabelTexture('SPECIMEN X', '#c99a1e'), 1.1);
  tag.position.y = 0.04;
  g.add(tag);

  return g;
}

// ---------------------------------------------------------------------------
// Petri dish stack — lathe dishes with textured agar, colony blooms, rims.
// ---------------------------------------------------------------------------
export function createPetriStack(theme: LocationTheme, mats: PropMaterials): THREE.Group {
  const g = new THREE.Group();
  const agarTexA = createAgarTexture('#d8c090');
  const agarTexB = createAgarTexture(`#${theme.tankLiquid.toString(16).padStart(6, '0')}`);

  for (let d = 0; d < 3; d++) {
    const y = 0.004 + d * 0.032;
    // Dish: flat bottom + short wall in one lathe profile
    const dish = latheMesh(
      [
        [0.001, 0],
        [0.048, 0],
        [0.055, 0.004],
        [0.056, 0.02],
        [0.058, 0.024],
      ],
      mats.glass,
      28
    );
    dish.position.y = y;
    g.add(dish);

    const agar = cyl(
      0.05,
      0.05,
      0.009,
      new THREE.MeshStandardMaterial({
        map: d === 1 ? agarTexB : agarTexA,
        roughness: 0.3,
        emissive: d === 1 ? theme.tankEmissive : 0x000000,
        emissiveIntensity: 0.45,
      }),
      0,
      y + 0.006,
      0,
      28
    );
    g.add(agar);

    // Lid with rolled rim
    g.add(cyl(0.059, 0.059, 0.005, mats.glassLid, 0, y + 0.026, 0, 28));
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.058, 0.0028, 8, 28), mats.glassLid);
    rim.position.y = y + 0.024;
    rim.rotation.x = Math.PI / 2;
    g.add(rim);

    if (d === 2) {
      for (let c = 0; c < 6; c++) {
        const colony = new THREE.Mesh(
          new THREE.SphereGeometry(0.005 + (c % 3) * 0.002, 10, 8),
          new THREE.MeshStandardMaterial({ color: theme.specimenTint, roughness: 0.35 })
        );
        const a = c * 1.35;
        colony.position.set(Math.cos(a) * 0.028, y + 0.013, Math.sin(a) * 0.028);
        colony.scale.y = 0.45;
        g.add(colony);
      }
    }
  }
  return g;
}

// ---------------------------------------------------------------------------
// Steel tray with foam insert + two graduated syringes (hubs, flanges,
// plungers, needles) — barrel graduations wrap texture.
// ---------------------------------------------------------------------------
export function createSyringeTray(theme: LocationTheme, mats: PropMaterials): THREE.Group {
  const g = new THREE.Group();
  const accentHex = `#${theme.cryoGlow.toString(16).padStart(6, '0')}`;

  // Tray: floor + raised lip walls + corner feet
  g.add(box(0.23, 0.012, 0.105, mats.steel, 0, 0.008, 0));
  g.add(box(0.23, 0.022, 0.007, mats.steel, 0, 0.016, -0.05));
  g.add(box(0.23, 0.022, 0.007, mats.steel, 0, 0.016, 0.05));
  g.add(box(0.007, 0.022, 0.105, mats.steel, -0.112, 0.016, 0));
  g.add(box(0.007, 0.022, 0.105, mats.steel, 0.112, 0.016, 0));

  // Foam insert with syringe slots (dark recess strips)
  g.add(box(0.205, 0.014, 0.086, mats.rubber, 0, 0.016, 0));
  for (const sz of [-0.022, 0.022]) {
    g.add(box(0.16, 0.004, 0.02, new THREE.MeshStandardMaterial({ color: 0x0c1013, roughness: 1 }), 0, 0.024, sz));
  }

  for (let s = 0; s < 2; s++) {
    const z = s === 0 ? -0.022 : 0.022;
    const sy = createSyringe(theme, mats, accentHex, s);
    sy.position.set(0, 0.032, z);
    g.add(sy);
  }

  return g;
}

function createSyringe(
  theme: LocationTheme,
  mats: PropMaterials,
  accentHex: string,
  variant: number
): THREE.Group {
  const g = new THREE.Group();
  const along = (m: THREE.Object3D) => {
    m.rotation.z = Math.PI / 2;
    g.add(m);
    return m;
  };

  // Glass barrel with graduated wrap + finger flange at the rear
  const barrel = new THREE.Mesh(
    new THREE.CylinderGeometry(0.011, 0.011, 0.078, 16, 1, true),
    mats.glass
  );
  barrel.position.x = -0.018;
  along(barrel);
  const gradWrap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0114, 0.0114, 0.07, 16, 1, true),
    new THREE.MeshBasicMaterial({
      map: createSyringeTexture(accentHex),
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  gradWrap.position.x = -0.018;
  along(gradWrap);

  // Fluid column (fill level varies by variant)
  const fillLen = variant === 0 ? 0.042 : 0.027;
  const fluid = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, fillLen, 14), liquidMaterial(theme, 0.75));
  fluid.position.x = -0.052 + fillLen / 2;
  along(fluid);

  // Plunger rod + thumb pad with grip ridges
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.0038, 0.0038, 0.052, 10), mats.steel);
  rod.position.x = 0.04;
  along(rod);
  const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.006, 14), mats.rubber);
  pad.position.x = 0.068;
  along(pad);
  const flange = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.034, 0.02), mats.glassLid);
  flange.position.x = 0.022;
  g.add(flange);

  // Luer hub (colored) + needle with protective cap on the second syringe
  const hub = new THREE.Mesh(
    new THREE.CylinderGeometry(0.007, 0.009, 0.014, 12),
    new THREE.MeshStandardMaterial({ color: variant === 0 ? 0x2e7fc2 : 0xe8c832, roughness: 0.5 })
  );
  hub.position.x = -0.062;
  along(hub);
  if (variant === 0) {
    const needle = new THREE.Mesh(new THREE.CylinderGeometry(0.0011, 0.0006, 0.04, 6), mats.steel);
    needle.position.x = -0.088;
    along(needle);
  } else {
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.006, 0.038, 12), mats.rubber);
    cap.position.x = -0.086;
    along(cap);
  }
  return g;
}

// ---------------------------------------------------------------------------
// Sealed sample cooler — worn painted shell, lids, hinges, latches, carry
// handle, corner bumpers and a front stencil decal.
// ---------------------------------------------------------------------------
export function createSampleCooler(theme: LocationTheme, mats: PropMaterials): THREE.Group {
  const g = new THREE.Group();
  const accentHex = `#${theme.cryoGlow.toString(16).padStart(6, '0')}`;

  g.add(box(0.21, 0.11, 0.145, mats.painted, 0, 0.058, 0));
  // Lid: slab + slightly domed top inset + seam gasket line
  g.add(box(0.215, 0.016, 0.15, mats.rubber, 0, 0.114, 0));
  g.add(box(0.216, 0.03, 0.151, mats.painted, 0, 0.136, 0));
  g.add(box(0.17, 0.012, 0.11, mats.painted, 0, 0.156, 0));

  // Rubber corner bumpers
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      g.add(box(0.02, 0.1, 0.02, mats.rubber, sx * 0.1, 0.055, sz * 0.068));
    }
  }

  // Rear hinges + front draw latches (base plate + lever + loop)
  for (const sx of [-0.06, 0.06]) {
    g.add(box(0.024, 0.018, 0.01, mats.darkSteel, sx, 0.12, -0.076));
    const hingePin = cyl(0.005, 0.005, 0.028, mats.steel, sx, 0.12, -0.08, 10);
    hingePin.rotation.z = Math.PI / 2;
    g.add(hingePin);
  }
  for (const sx of [-0.06, 0.06]) {
    g.add(box(0.022, 0.03, 0.006, mats.darkSteel, sx, 0.1, 0.075));
    const lever = box(0.014, 0.032, 0.008, mats.steel, sx, 0.106, 0.079);
    lever.rotation.x = 0.25;
    g.add(lever);
    const loop = new THREE.Mesh(new THREE.TorusGeometry(0.009, 0.0025, 6, 12, Math.PI), mats.steel);
    loop.position.set(sx, 0.118, 0.076);
    g.add(loop);
  }

  // Top carry handle on mounts + front stencil
  for (const sx of [-0.045, 0.045]) {
    g.add(box(0.014, 0.016, 0.02, mats.darkSteel, sx, 0.164, 0));
  }
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.006, 8, 18, Math.PI), mats.steel);
  handle.position.set(0, 0.17, 0);
  handle.rotation.y = Math.PI / 2;
  g.add(handle);
  const stencil = new THREE.Mesh(
    new THREE.PlaneGeometry(0.15, 0.075),
    new THREE.MeshStandardMaterial({
      map: createCrateStencilTexture('SPECIMEN', accentHex),
      transparent: true,
      roughness: 0.6,
    })
  );
  stencil.position.set(0, 0.06, 0.0745);
  g.add(stencil);
  // Drain plug on the side
  const plug = cyl(0.011, 0.011, 0.012, mats.rubber, 0.108, 0.03, 0.04, 12);
  plug.rotation.z = Math.PI / 2;
  g.add(plug);

  return g;
}

// ---------------------------------------------------------------------------
// NEW dressing props — gas cylinder, pipette stand, books, clipboard, mug,
// desk lamp, storage crate. These fill shelves/desks/floors with the layered
// clutter a real lab accumulates (all still cheap shared-material meshes).
// ---------------------------------------------------------------------------

/** Tall gas cylinder: lathe bottle, shoulder, valve wheel, regulator gauge. */
export function createGasCylinder(theme: LocationTheme, mats: PropMaterials): THREE.Group {
  const g = new THREE.Group();
  const bodyColors: Record<string, number> = {
    bio: 0x2e7d5b,
    ice: 0x7fa8c9,
    abyss: 0x2a6b7c,
    ember: 0xb06a2e,
    void: 0x5a4a8c,
  };
  const bodyMat = new THREE.MeshStandardMaterial({
    color: bodyColors[theme.propFlavor] ?? 0x2e7d5b,
    metalness: 0.55,
    roughness: 0.42,
    bumpMap: createPaintedMetalTextures('#8a9296', 1)?.bumpMap,
    bumpScale: 0.006,
  });

  const body = latheMesh(
    [
      [0.001, 0.006],
      [0.058, 0.006],
      [0.068, 0.02],
      [0.069, 0.3],
      [0.066, 0.36],
      [0.045, 0.41],
      [0.02, 0.44],
      [0.018, 0.465],
    ],
    bodyMat,
    28
  );
  g.add(body);
  // Base foot ring
  g.add(cyl(0.07, 0.074, 0.02, mats.darkSteel, 0, 0.01, 0, 24));
  // Shoulder band + contents label
  g.add(cyl(0.0705, 0.0705, 0.018, mats.steel, 0, 0.3, 0, 28));
  const label = curvedLabel(0.0705, 0.1, createPropLabelTexture('GAS — N₂', `#${theme.cryoGlow.toString(16).padStart(6, '0')}`), 1.5);
  label.position.y = 0.2;
  g.add(label);
  // Valve block + hand wheel + regulator with gauge face
  g.add(box(0.045, 0.035, 0.045, mats.brass, 0, 0.478, 0));
  const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.028, 0.006, 8, 18), mats.rubber);
  wheel.position.set(0, 0.505, 0);
  wheel.rotation.x = Math.PI / 2;
  g.add(wheel);
  for (let sp = 0; sp < 3; sp++) {
    const spoke = box(0.052, 0.005, 0.005, mats.rubber, 0, 0.505, 0);
    spoke.rotation.y = (sp * Math.PI) / 3;
    g.add(spoke);
  }
  const reg = cyl(0.016, 0.02, 0.04, mats.brass, 0.045, 0.478, 0, 14);
  reg.rotation.z = Math.PI / 2;
  g.add(reg);
  const gauge = cyl(0.024, 0.024, 0.012, mats.steel, 0.075, 0.49, 0, 18);
  gauge.rotation.z = Math.PI / 2;
  g.add(gauge);
  const gaugeFace = new THREE.Mesh(
    new THREE.CircleGeometry(0.019, 18),
    new THREE.MeshBasicMaterial({ color: 0xe8f0e8 })
  );
  gaugeFace.position.set(0.082, 0.49, 0);
  gaugeFace.rotation.y = Math.PI / 2;
  g.add(gaugeFace);
  const needle = box(0.002, 0.015, 0.001, new THREE.MeshBasicMaterial({ color: 0xc0392b }), 0.083, 0.494, 0.004);
  needle.rotation.x = 0.7;
  g.add(needle);

  return g;
}

/** Pipette stand: weighted base, angled rest slots, 3 pipettes with tips. */
export function createPipetteStand(theme: LocationTheme, mats: PropMaterials): THREE.Group {
  const g = new THREE.Group();
  g.add(box(0.2, 0.02, 0.09, mats.darkSteel, 0, 0.01, 0));
  g.add(box(0.03, 0.11, 0.03, mats.steel, -0.07, 0.07, -0.02));
  const rest = box(0.2, 0.014, 0.03, mats.steel, 0, 0.125, -0.02);
  rest.rotation.x = 0.35;
  g.add(rest);

  const tipColors = [0x70a1ff, 0xffa502, 0x7bed9f];
  for (let p = 0; p < 3; p++) {
    const pip = new THREE.Group();
    pip.position.set(-0.06 + p * 0.06, 0.03, 0.01 + p * 0.004);
    pip.rotation.x = 0.5;
    pip.add(cyl(0.006, 0.006, 0.09, mats.glassLid, 0, 0.045, 0, 10));
    pip.add(
      cyl(
        0.0055,
        0.0055,
        0.05,
        new THREE.MeshStandardMaterial({
          color: tipColors[p],
          emissive: tipColors[p],
          emissiveIntensity: 0.35,
          transparent: true,
          opacity: 0.85,
          roughness: 0.2,
        }),
        0,
        0.02,
        0,
        10
      )
    );
    pip.add(cyl(0.0015, 0.005, 0.028, mats.glassLid, 0, -0.02, 0, 10));
    pip.add(cyl(0.009, 0.009, 0.016, mats.rubber, 0, 0.098, 0, 12));
    pip.add(cyl(0.004, 0.004, 0.014, mats.steel, 0, 0.112, 0, 10));
    void theme;
    g.add(pip);
  }
  return g;
}

/** Stack of cloth-bound lab manuals with page blocks and spine labels. */
export function createBooksStack(mats: PropMaterials): THREE.Group {
  const g = new THREE.Group();
  const covers = [0x51313a, 0x2e4a5a, 0x3d4a2e];
  let y = 0;
  for (let b = 0; b < 3; b++) {
    const w = 0.17 - b * 0.018;
    const d = 0.23 - b * 0.015;
    const h = 0.032;
    const book = new THREE.Group();
    book.position.y = y + h / 2;
    book.rotation.y = (b - 1) * 0.16;
    const coverMat = new THREE.MeshStandardMaterial({
      color: covers[b],
      roughness: 0.72,
      bumpMap: createFabricTextures('#333a3e', 2)?.bumpMap,
      bumpScale: 0.008,
    });
    book.add(box(w, h, d, coverMat));
    // Page block protrudes 3mm past the fore-edge so the paper shows
    book.add(box(w - 0.006, h - 0.008, d - 0.01, mats.paper, 0.006, 0, 0));
    // Spine label + headband stripes
    book.add(box(0.003, h * 0.55, d * 0.4, mats.brass, -w / 2 - 0.001, 0, 0));
    g.add(book);
    y += h + 0.002;
  }
  return g;
}

/** Clipboard with a specimen-report sheet and a pen. */
export function createClipboard(mats: PropMaterials): THREE.Group {
  const g = new THREE.Group();
  const board = box(
    0.23,
    0.008,
    0.31,
    new THREE.MeshStandardMaterial({ color: 0x6b4a2e, roughness: 0.8 }),
    0,
    0.004,
    0
  );
  g.add(board);
  const sheet = new THREE.Mesh(
    new THREE.PlaneGeometry(0.2, 0.27),
    new THREE.MeshStandardMaterial({ map: createPaperTexture(), roughness: 0.85 })
  );
  sheet.rotation.x = -Math.PI / 2;
  sheet.position.set(0, 0.0095, 0.012);
  g.add(sheet);
  // Spring clip + hanging loop
  g.add(box(0.07, 0.012, 0.032, mats.steel, 0, 0.013, -0.135));
  g.add(box(0.05, 0.008, 0.014, mats.darkSteel, 0, 0.017, -0.135));
  // Pen clipped at the side
  const pen = new THREE.Group();
  pen.position.set(0.085, 0.013, 0.03);
  pen.rotation.y = 0.12;
  pen.add(cyl(0.004, 0.004, 0.13, new THREE.MeshStandardMaterial({ color: 0x24333e, roughness: 0.4 }), 0, 0, 0, 10));
  pen.children[0].rotation.x = Math.PI / 2;
  pen.add(box(0.002, 0.004, 0.03, mats.steel, 0.004, 0.002, -0.04));
  g.add(pen);
  return g;
}

/** Enamel lab mug with handle and dark coffee surface. */
export function createMug(mats: PropMaterials): THREE.Group {
  const g = new THREE.Group();
  const mug = latheMesh(
    [
      [0.001, 0.004],
      [0.032, 0.004],
      [0.038, 0.012],
      [0.039, 0.07],
      [0.041, 0.078],
    ],
    new THREE.MeshStandardMaterial({ color: 0xd8dde2, roughness: 0.32, metalness: 0.15 }),
    24
  );
  g.add(mug);
  const coffee = cyl(
    0.035,
    0.035,
    0.003,
    new THREE.MeshStandardMaterial({ color: 0x1c0f08, roughness: 0.12 }),
    0,
    0.068,
    0,
    24
  );
  g.add(coffee);
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.005, 8, 16, Math.PI), mats.steel);
  handle.position.set(0.04, 0.04, 0);
  handle.rotation.z = -Math.PI / 2;
  g.add(handle);
  // Faded stripe decal band
  const band = curvedLabel(0.0395, 0.014, createPropLabelTexture('NIGERO', '#39e5c6'), Math.PI * 1.2);
  band.position.y = 0.05;
  g.add(band);
  return g;
}

/** Articulated desk lamp: weighted base, twin arms, conical shade, warm bulb. */
export function createDeskLamp(theme: LocationTheme, mats: PropMaterials): THREE.Group {
  const g = new THREE.Group();
  g.add(cyl(0.055, 0.065, 0.02, mats.darkSteel, 0, 0.01, 0, 24));
  const lampMat = new THREE.MeshStandardMaterial({ color: 0x2e4a52, metalness: 0.6, roughness: 0.4 });

  const arm1 = cyl(0.006, 0.007, 0.24, lampMat, 0.05, 0.13, 0, 10);
  arm1.rotation.z = -0.42;
  g.add(arm1);
  const joint = new THREE.Mesh(new THREE.SphereGeometry(0.014, 12, 10), mats.steel);
  joint.position.set(0.1, 0.24, 0);
  g.add(joint);
  const arm2 = cyl(0.006, 0.007, 0.22, lampMat, 0.17, 0.3, 0.02, 10);
  arm2.rotation.z = 0.5;
  arm2.rotation.x = -0.2;
  g.add(arm2);

  const shade = new THREE.Group();
  shade.position.set(0.225, 0.345, 0.045);
  shade.rotation.z = 0.85;
  shade.rotation.x = -0.25;
  const shadeMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.02, 0.055, 0.09, 20, 1, true),
    new THREE.MeshStandardMaterial({ color: 0x2e4a52, metalness: 0.6, roughness: 0.4, side: THREE.DoubleSide })
  );
  shade.add(shadeMesh);
  // Emissive brand ring around the shade neck (themed accent)
  const neckRing = new THREE.Mesh(
    new THREE.CylinderGeometry(0.022, 0.022, 0.008, 16),
    new THREE.MeshStandardMaterial({ color: 0x10181c, emissive: theme.cryoGlow, emissiveIntensity: 1.2 })
  );
  neckRing.position.y = 0.042;
  shade.add(neckRing);
  const bulb = new THREE.Mesh(
    new THREE.SphereGeometry(0.018, 14, 10),
    new THREE.MeshStandardMaterial({
      color: 0xfff2d8,
      emissive: 0xffd9a0,
      emissiveIntensity: 1.1,
      roughness: 0.2,
    })
  );
  bulb.position.y = -0.03;
  shade.add(bulb);
  g.add(shade);

  // Power cable to the desk edge
  g.add(cableRun([[-0.03, 0.012, -0.03], [-0.1, 0.006, -0.09], [-0.17, 0.005, -0.05]], 0.0035, mats.rubber));
  return g;
}

/** Framed storage crate with corner battens and a stencil decal. */
export function createCrate(theme: LocationTheme, mats: PropMaterials): THREE.Group {
  const g = new THREE.Group();
  const accentHex = `#${theme.cryoGlow.toString(16).padStart(6, '0')}`;
  const W = 0.42;
  const H = 0.3;
  const D = 0.3;
  g.add(box(W, H, D, mats.painted, 0, H / 2, 0));
  // Corner battens + top/bottom frame rails
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      g.add(box(0.028, H, 0.028, mats.darkSteel, sx * (W / 2 - 0.014), H / 2, sz * (D / 2 - 0.014)));
    }
  }
  for (const yy of [0.02, H - 0.02]) {
    g.add(box(W + 0.004, 0.03, 0.014, mats.darkSteel, 0, yy, D / 2));
    g.add(box(W + 0.004, 0.03, 0.014, mats.darkSteel, 0, yy, -D / 2));
    g.add(box(0.014, 0.03, D, mats.darkSteel, -W / 2, yy, 0));
    g.add(box(0.014, 0.03, D, mats.darkSteel, W / 2, yy, 0));
  }
  // Lid seam + stencil
  g.add(box(W + 0.006, 0.008, D + 0.006, mats.rubber, 0, H - 0.045, 0));
  const stencil = new THREE.Mesh(
    new THREE.PlaneGeometry(0.24, 0.12),
    new THREE.MeshStandardMaterial({
      map: createCrateStencilTexture('ARCHIVE', accentHex),
      transparent: true,
      roughness: 0.65,
    })
  );
  stencil.position.set(0, H / 2, D / 2 + 0.002);
  g.add(stencil);
  return g;
}

// ---------------------------------------------------------------------------
// Shelf-tier population — denser, better-spaced arrangements with height
// variety and small clutter (books/clipboard) layered between hero props.
// ---------------------------------------------------------------------------
export function populatePropTier(
  parent: THREE.Object3D,
  theme: LocationTheme,
  mats: PropMaterials,
  tierY: number,
  seedIdx: number,
  sampleBase: number
): void {
  const pick = (seedIdx * 7 + sampleBase * 13) % 6;

  const place = (obj: THREE.Object3D, x: number, z = 0, rotY?: number) => {
    obj.position.set(x, tierY, z);
    obj.rotation.y = rotY ?? (((seedIdx * 37 + Math.round(x * 91)) % 60) * 0.01 - 0.3);
    parent.add(obj);
  };

  if (pick === 0) {
    place(createSpecimenJar(theme, mats, sampleBase), -0.44);
    place(createBeaker(theme, mats, sampleBase + 1), -0.08, 0.05);
    place(createTubeRack(theme, mats), 0.28);
    place(createBooksStack(mats), 0.58, -0.02, 0.3);
  } else if (pick === 1) {
    place(createMicroscope(mats), -0.42);
    place(createFlask(theme, mats), 0.02, 0.06);
    place(createPetriStack(theme, mats), 0.3);
    place(createClipboard(mats), 0.56, 0.1, -0.5);
  } else if (pick === 2) {
    place(createCentrifuge(theme, mats), -0.44);
    place(createSpecimenJar(theme, mats, sampleBase + 2), 0.0);
    place(createSyringeTray(theme, mats), 0.42, 0.02, 0.2);
    place(createMug(mats), -0.08, -0.14);
  } else if (pick === 3) {
    place(createHazardCanister(theme, mats), -0.48);
    place(createBeaker(theme, mats, sampleBase + 2), -0.14, -0.04);
    place(createBeaker(theme, mats, sampleBase + 3), 0.08, 0.07);
    place(createPipetteStand(theme, mats), 0.46, 0, -0.25);
  } else if (pick === 4) {
    place(createTerminal(theme, mats), -0.44);
    place(createSampleCooler(theme, mats), 0.16, -0.02, 0.15);
    place(createFlask(theme, mats), 0.5, 0.05);
    place(createBooksStack(mats), 0.08, -0.16, -0.2);
  } else {
    place(createGasCylinder(theme, mats), -0.5);
    place(createSpecimenJar(theme, mats, sampleBase + 4), -0.08);
    place(createTubeRack(theme, mats), 0.3);
    place(createHazardCanister(theme, mats), 0.58, -0.03);
  }
}

/** Desk-top dressing: lamp, banks of glassware, reports, mug — lived-in. */
export function populateDeskProps(
  desk: THREE.Group,
  theme: LocationTheme,
  mats: PropMaterials,
  seedIdx: number
): void {
  const y = 0.88; // desk top surface

  const lamp = createDeskLamp(theme, mats);
  lamp.position.set(-0.64, y, -0.26);
  lamp.rotation.y = 0.9;
  desk.add(lamp);

  const jar = createSpecimenJar(theme, mats, seedIdx + 1);
  jar.position.set(0.52, y, -0.22);
  desk.add(jar);

  const beaker = createBeaker(theme, mats, seedIdx);
  beaker.position.set(0.1, y, -0.16);
  desk.add(beaker);
  const beaker2 = createBeaker(theme, mats, seedIdx + 2);
  beaker2.position.set(-0.02, y, -0.04);
  desk.add(beaker2);

  const tray = createSyringeTray(theme, mats);
  tray.position.set(-0.16, y, 0.16);
  tray.rotation.y = 0.25;
  desk.add(tray);

  const clipboard = createClipboard(mats);
  clipboard.position.set(-0.44, y, 0.18);
  clipboard.rotation.y = 0.5;
  desk.add(clipboard);

  const books = createBooksStack(mats);
  books.position.set(-0.08, y, -0.27);
  books.rotation.y = -0.15;
  desk.add(books);

  const mug = createMug(mats);
  mug.position.set(0.2, y, 0.24);
  desk.add(mug);

  const rack = createTubeRack(theme, mats);
  rack.position.set(0.58, y, 0.18);
  rack.rotation.y = -0.5;
  desk.add(rack);
}
