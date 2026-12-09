import * as THREE from 'three';
import {
  createBeakerTexture,
  createHazardDrumTexture,
  createKeyboardTexture,
  createMonitorTexture,
  createPropLabelTexture,
} from './textures';
import { FLAVOR_SAMPLE_NAMES, LocationTheme } from './themes';

/**
 * NIGERO // HIGH-QUALITY LAB PROP MESHES
 * ---------------------------------------------------------------------------
 * Replaces the old flat boxes/cylinders on shelves & workstations with proper
 * multi-part 3D meshes: lofted glass, emissive liquids, metal caps, labels,
 * graduated beakers, syringes, centrifuges, microscopes & hazard drums —
 * all with correct PBR shading (roughness/metalness per material role).
 */

export interface PropMaterials {
  glass: THREE.MeshStandardMaterial;
  glassLid: THREE.MeshStandardMaterial;
  steel: THREE.MeshStandardMaterial;
  darkSteel: THREE.MeshStandardMaterial;
  rubber: THREE.MeshStandardMaterial;
  paper: THREE.MeshStandardMaterial;
}

export function createPropMaterials(theme: LocationTheme): PropMaterials {
  return {
    glass: new THREE.MeshStandardMaterial({
      color: 0xcfeef2,
      transparent: true,
      opacity: 0.24,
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
      opacity: 0.32,
      roughness: 0.1,
      metalness: 0.1,
      depthWrite: false,
    }),
    steel: new THREE.MeshStandardMaterial({
      color: 0x8a99a6,
      metalness: 0.85,
      roughness: 0.3,
    }),
    darkSteel: new THREE.MeshStandardMaterial({
      color: 0x39434d,
      metalness: 0.78,
      roughness: 0.42,
    }),
    rubber: new THREE.MeshStandardMaterial({
      color: 0x181e22,
      metalness: 0.05,
      roughness: 0.92,
    }),
    paper: new THREE.MeshStandardMaterial({
      color: 0xe8e4d8,
      metalness: 0.0,
      roughness: 0.85,
    }),
  };
}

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

/** Specimen jar: bolted metal cap, glass cylinder, glowing fluid + floating sample, paper label. */
export function createSpecimenJar(
  theme: LocationTheme,
  mats: PropMaterials,
  sampleIndex: number
): THREE.Group {
  const g = new THREE.Group();
  const names = FLAVOR_SAMPLE_NAMES[theme.propFlavor];
  const labelName = names[sampleIndex % names.length];

  // Base ring
  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(0.085, 0.095, 0.03, 14),
    mats.darkSteel
  );
  base.position.y = 0.015;
  g.add(base);

  // Fluid column
  const fluid = new THREE.Mesh(
    new THREE.CylinderGeometry(0.068, 0.068, 0.17, 14),
    liquidMaterial(theme, 0.9)
  );
  fluid.position.y = 0.115;
  g.add(fluid);

  // Floating sample mass (deformed icosahedron)
  const sample = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.035, 1),
    new THREE.MeshStandardMaterial({
      color: theme.specimenTint,
      roughness: 0.55,
      metalness:0.08,
      emissive: theme.tankEmissive,
      emissiveIntensity: 0.25,
    })
  );
  sample.position.y = 0.13;
  sample.scale.set(1, 1.35, 0.9);
  sample.rotation.set(0.4, sampleIndex, 0.2);
  g.add(sample);

  // Glass cylinder
  const glass = new THREE.Mesh(
    new THREE.CylinderGeometry(0.078, 0.078, 0.22, 16, 1, true),
    mats.glass
  );
  glass.position.y = 0.14;
  g.add(glass);

  // Bolted metal cap
  const cap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.088, 0.082, 0.045, 14),
    mats.steel
  );
  cap.position.y = 0.27;
  g.add(cap);
  for (let b = 0; b < 4; b++) {
    const bolt = new THREE.Mesh(
      new THREE.CylinderGeometry(0.008, 0.008, 0.02, 6),
      mats.darkSteel
    );
    const a = (b / 4) * Math.PI * 2 + 0.4;
    bolt.position.set(Math.cos(a) * 0.06, 0.3, Math.sin(a) * 0.06);
    g.add(bolt);
  }

  // Paper label on the glass
  const label = new THREE.Mesh(
    new THREE.PlaneGeometry(0.1, 0.045),
    new THREE.MeshStandardMaterial({
      map: createPropLabelTexture(labelName, `#${theme.cryoGlow.toString(16).padStart(6, '0')}`),
      roughness: 0.8,
      metalness: 0,
    })
  );
  label.position.set(0, 0.11, 0.081);
  g.add(label);

  return g;
}

/** Laboratory microscope: weighted base, curved arm, stage, objective turret, eyepiece. */
export function createMicroscope(mats: PropMaterials): THREE.Group {
  const g = new THREE.Group();

  const base = new THREE.Mesh(
    new THREE.BoxGeometry(0.16, 0.035, 0.2),
    mats.darkSteel
  );
  base.position.y = 0.017;
  g.add(base);

  const foot = new THREE.Mesh(
    new THREE.CylinderGeometry(0.05, 0.06, 0.03, 12),
    mats.steel
  );
  foot.position.set(0, 0.05, -0.04);
  g.add(foot);

  // Curved arm (half torus)
  const arm = new THREE.Mesh(
    new THREE.TorusGeometry(0.07, 0.018, 10, 18, Math.PI * 0.85),
    mats.steel
  );
  arm.position.set(0, 0.13, -0.045);
  arm.rotation.z = Math.PI * 0.08;
  g.add(arm);

  // Stage plate
  const stage = new THREE.Mesh(
    new THREE.BoxGeometry(0.12, 0.012, 0.1),
    mats.darkSteel
  );
  stage.position.set(0, 0.1, 0.03);
  g.add(stage);

  // Slide on stage
  const slide = new THREE.Mesh(
    new THREE.BoxGeometry(0.06, 0.004, 0.022),
    new THREE.MeshStandardMaterial({
      color: 0xbfe8ee,
      transparent: true,
      opacity: 0.5,
      roughness: 0.1,
    })
  );
  slide.position.set(0, 0.108, 0.03);
  g.add(slide);

  // Objective turret + 3 objectives
  const turret = new THREE.Mesh(
    new THREE.CylinderGeometry(0.03, 0.034, 0.02, 10),
    mats.steel
  );
  turret.position.set(0, 0.185, 0.02);
  g.add(turret);
  for (let o = 0; o < 3; o++) {
    const obj = new THREE.Mesh(
      new THREE.CylinderGeometry(0.008, 0.011, 0.035, 8),
      mats.darkSteel
    );
    const a = (o / 3) * Math.PI * 2;
    obj.position.set(Math.cos(a) * 0.02, 0.16, 0.02 + Math.sin(a) * 0.02);
    obj.rotation.z = Math.cos(a) * 0.18;
    obj.rotation.x = Math.sin(a) * 0.18;
    g.add(obj);
  }

  // Eyepiece tube (angled toward viewer)
  const eye = new THREE.Mesh(
    new THREE.CylinderGeometry(0.016, 0.02, 0.09, 10),
    mats.rubber
  );
  eye.position.set(0, 0.235, -0.01);
  eye.rotation.x = -0.5;
  g.add(eye);
  const eyeRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.017, 0.004, 8, 14),
    mats.steel
  );
  eyeRing.position.set(0, 0.272, 0.012);
  eyeRing.rotation.x = -0.5 + Math.PI / 2;
  g.add(eyeRing);

  // Focus knobs
  for (const s of [-1, 1]) {
    const knob = new THREE.Mesh(
      new THREE.CylinderGeometry(0.016, 0.016, 0.014, 12),
      mats.rubber
    );
    knob.position.set(s * 0.055, 0.09, -0.045);
    knob.rotation.z = Math.PI / 2;
    g.add(knob);
  }

  return g;
}

/** Benchtop centrifuge: body, domed lid, rotor hub, glowing control strip. */
export function createCentrifuge(
  theme: LocationTheme,
  mats: PropMaterials
): THREE.Group {
  const g = new THREE.Group();

  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(0.085, 0.095, 0.09, 18),
    mats.steel
  );
  body.position.y = 0.045;
  g.add(body);

  const lid = new THREE.Mesh(
    new THREE.SphereGeometry(0.083, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2),
    mats.glassLid
  );
  lid.position.y = 0.09;
  lid.scale.y = 0.55;
  g.add(lid);

  const rotor = new THREE.Mesh(
    new THREE.CylinderGeometry(0.05, 0.05, 0.02, 8),
    mats.darkSteel
  );
  rotor.position.y = 0.095;
  g.add(rotor);
  for (let r = 0; r < 6; r++) {
    const tube = new THREE.Mesh(
      new THREE.CylinderGeometry(0.007, 0.007, 0.03, 6),
      liquidMaterial(theme, 0.6)
    );
    const a = (r / 6) * Math.PI * 2;
    tube.position.set(Math.cos(a) * 0.035, 0.108, Math.sin(a) * 0.035);
    g.add(tube);
  }

  const strip = new THREE.Mesh(
    new THREE.BoxGeometry(0.07, 0.016, 0.006),
    new THREE.MeshStandardMaterial({
      color: 0x0a1418,
      emissive: theme.cryoGlow,
      emissiveIntensity: 1.4,
    })
  );
  strip.position.set(0, 0.05, 0.093);
  g.add(strip);

  return g;
}

/** Graduated glass beaker with colored fluid. */
export function createBeaker(
  theme: LocationTheme,
  mats: PropMaterials,
  fluidIndex = 0
): THREE.Group {
  const g = new THREE.Group();
  const fluidColors = [theme.tankLiquid, 0xffa502, 0x2ed573, 0x54a0ff];
  const fc = fluidColors[fluidIndex % fluidColors.length];

  const glass = new THREE.Mesh(
    new THREE.CylinderGeometry(0.038, 0.034, 0.1, 14, 1, true),
    mats.glass
  );
  glass.position.y = 0.05;
  g.add(glass);

  const fluid = new THREE.Mesh(
    new THREE.CylinderGeometry(0.033, 0.03, 0.055, 14),
    new THREE.MeshStandardMaterial({
      color: fc,
      emissive: fc,
      emissiveIntensity: 0.35,
      transparent: true,
      opacity: 0.8,
      roughness: 0.1,
    })
  );
  fluid.position.y = 0.032;
  g.add(fluid);

  // Rim
  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(0.038, 0.0035, 8, 18),
    mats.glassLid
  );
  rim.position.y = 0.1;
  rim.rotation.x = Math.PI / 2;
  g.add(rim);

  // Graduation overlay
  const grads = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0385, 0.0345, 0.1, 14, 1, true),
    new THREE.MeshBasicMaterial({
      map: createBeakerTexture(`#${theme.cryoGlow.toString(16).padStart(6, '0')}`),
      transparent: true,
      opacity: 0.75,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  grads.position.y = 0.05;
  g.add(grads);

  return g;
}

/** Erlenmeyer flask with neck & fluid. */
export function createFlask(theme: LocationTheme, mats: PropMaterials): THREE.Group {
  const g = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(0.016, 0.05, 0.09, 14),
    mats.glass
  );
  body.position.y = 0.045;
  g.add(body);

  const neck = new THREE.Mesh(
    new THREE.CylinderGeometry(0.014, 0.016, 0.05, 10, 1, true),
    mats.glass
  );
  neck.position.y = 0.11;
  g.add(neck);

  const fluid = new THREE.Mesh(
    new THREE.CylinderGeometry(0.036, 0.046, 0.045, 14),
    liquidMaterial(theme, 0.8)
  );
  fluid.position.y = 0.03;
  g.add(fluid);

  const lip = new THREE.Mesh(
    new THREE.TorusGeometry(0.015, 0.003, 8, 14),
    mats.glassLid
  );
  lip.position.y = 0.135;
  lip.rotation.x = Math.PI / 2;
  g.add(lip);

  return g;
}

/** Test-tube rack: steel rack + 6 capped, fluid-filled tubes. */
export function createTubeRack(theme: LocationTheme, mats: PropMaterials): THREE.Group {
  const g = new THREE.Group();

  const rackBase = new THREE.Mesh(
    new THREE.BoxGeometry(0.19, 0.02, 0.06),
    mats.darkSteel
  );
  rackBase.position.y = 0.01;
  g.add(rackBase);

  const rackTop = new THREE.Mesh(
    new THREE.BoxGeometry(0.19, 0.014, 0.05),
    mats.steel
  );
  rackTop.position.y = 0.09;
  g.add(rackTop);

  for (const s of [-1, 1]) {
    const post = new THREE.Mesh(
      new THREE.BoxGeometry(0.012, 0.09, 0.05),
      mats.darkSteel
    );
    post.position.set(s * 0.09, 0.055, 0);
    g.add(post);
  }

  const tubeColors = [theme.tankLiquid, 0xff6b81, 0x7bed9f, 0x70a1ff, 0xffa502, 0xeccc68];
  for (let t = 0; t < 6; t++) {
    const x = -0.075 + t * 0.03;
    const tube = new THREE.Mesh(
      new THREE.CylinderGeometry(0.009, 0.009, 0.11, 8, 1, true),
      mats.glass
    );
    tube.position.set(x, 0.075, 0);
    g.add(tube);

    const fluid = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0075, 0.0075, 0.05 + (t % 3) * 0.015, 8),
      new THREE.MeshStandardMaterial({
        color: tubeColors[t],
        emissive: tubeColors[t],
        emissiveIntensity: 0.4,
        transparent: true,
        opacity: 0.85,
        roughness: 0.15,
      })
    );
    fluid.position.set(x, 0.05, 0);
    g.add(fluid);

    const cap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0105, 0.0105, 0.014, 8),
      mats.rubber
    );
    cap.position.set(x, 0.135, 0);
    g.add(cap);
  }

  return g;
}

/** Lab terminal: cased monitor with themed screen + keyboard deck. */
export function createTerminal(theme: LocationTheme, mats: PropMaterials): THREE.Group {
  const g = new THREE.Group();
  const accentHex = `#${theme.cryoGlow.toString(16).padStart(6, '0')}`;

  const caseMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.24, 0.19, 0.16),
    mats.darkSteel
  );
  caseMesh.position.y = 0.095;
  g.add(caseMesh);

  const screen = new THREE.Mesh(
    new THREE.PlaneGeometry(0.2, 0.145),
    new THREE.MeshBasicMaterial({ map: createMonitorTexture(accentHex) })
  );
  screen.position.set(0, 0.105, 0.083);
  g.add(screen);

  const bezel = new THREE.Mesh(
    new THREE.PlaneGeometry(0.22, 0.165),
    new THREE.MeshStandardMaterial({ color: 0x0b1116, roughness: 0.6 })
  );
  bezel.position.set(0, 0.105, 0.0815);
  g.add(bezel);

  const kb = new THREE.Mesh(
    new THREE.BoxGeometry(0.24, 0.015, 0.09),
    new THREE.MeshStandardMaterial({
      map: createKeyboardTexture(),
      roughness: 0.7,
      metalness: 0.2,
    })
  );
  kb.position.set(0, 0.008, 0.14);
  kb.rotation.x = 0.12;
  g.add(kb);

  return g;
}

/** Hazard drum/canister with wrap texture, cap & carry handle. */
export function createHazardCanister(theme: LocationTheme, mats: PropMaterials): THREE.Group {
  const g = new THREE.Group();

  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(0.07, 0.07, 0.16, 16),
    new THREE.MeshStandardMaterial({
      map: createHazardDrumTexture(theme.wallPalette.hazard),
      metalness: 0.55,
      roughness: 0.5,
    })
  );
  body.position.y = 0.08;
  g.add(body);

  const cap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.045, 0.05, 0.03, 12),
    mats.darkSteel
  );
  cap.position.y = 0.175;
  g.add(cap);

  const handle = new THREE.Mesh(
    new THREE.TorusGeometry(0.05, 0.007, 8, 16, Math.PI),
    mats.steel
  );
  handle.position.y = 0.185;
  handle.rotation.y = Math.PI / 2;
  g.add(handle);

  // Ridges
  for (const ry of [0.045, 0.115]) {
    const ridge = new THREE.Mesh(
      new THREE.TorusGeometry(0.071, 0.005, 8, 20),
      mats.darkSteel
    );
    ridge.position.y = ry;
    ridge.rotation.x = Math.PI / 2;
    g.add(ridge);
  }

  return g;
}

/** Stack of petri dishes with agar cultures + glass lids. */
export function createPetriStack(theme: LocationTheme, mats: PropMaterials): THREE.Group {
  const g = new THREE.Group();
  for (let d = 0; d < 3; d++) {
    const y = 0.012 + d * 0.03;
    const dish = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055, 0.055, 0.018, 18, 1, true),
      mats.glass
    );
    dish.position.y = y;
    g.add(dish);

    const agar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.05, 0.05, 0.008, 18),
      new THREE.MeshStandardMaterial({
        color: d === 1 ? theme.tankLiquid : 0xC8A878,
        emissive: d === 1 ? theme.tankEmissive : 0x000000,
        emissiveIntensity: 0.5,
        roughness: 0.35,
      })
    );
    agar.position.y = y - 0.004;
    g.add(agar);

    // Culture colonies on top dish
    if (d === 2) {
      for (let c = 0; c < 4; c++) {
        const colony = new THREE.Mesh(
          new THREE.SphereGeometry(0.006 + c * 0.001, 8, 6),
          new THREE.MeshStandardMaterial({
            color: theme.specimenTint,
            roughness: 0.4,
          })
        );
        const a = c * 1.7;
        colony.position.set(Math.cos(a) * 0.025, y + 0.004, Math.sin(a) * 0.025);
        colony.scale.y = 0.5;
        g.add(colony);
      }
    }

    const lid = new THREE.Mesh(
      new THREE.CylinderGeometry(0.058, 0.058, 0.006, 18),
      mats.glassLid
    );
    lid.position.y = y + 0.014;
    g.add(lid);
  }
  return g;
}

/** Steel tray with foam insert holding two syringes. */
export function createSyringeTray(theme: LocationTheme, mats: PropMaterials): THREE.Group {
  const g = new THREE.Group();

  const tray = new THREE.Mesh(
    new THREE.BoxGeometry(0.22, 0.02, 0.1),
    mats.steel
  );
  tray.position.y = 0.01;
  g.add(tray);

  const foam = new THREE.Mesh(
    new THREE.BoxGeometry(0.2, 0.014, 0.085),
    new THREE.MeshStandardMaterial({ color: 0x20262b, roughness: 0.95 })
  );
  foam.position.y = 0.02;
  g.add(foam);

  for (let s = 0; s < 2; s++) {
    const z = s === 0 ? -0.022 : 0.022;
    const barrel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.011, 0.011, 0.075, 10, 1, true),
      mats.glass
    );
    barrel.rotation.z = Math.PI / 2;
    barrel.position.set(-0.02, 0.032, z);
    g.add(barrel);

    const fluid = new THREE.Mesh(
      new THREE.CylinderGeometry(0.009, 0.009, 0.04, 10),
      liquidMaterial(theme, 0.7)
    );
    fluid.rotation.z = Math.PI / 2;
    fluid.position.set(-0.032, 0.032, z);
    g.add(fluid);

    const plunger = new THREE.Mesh(
      new THREE.CylinderGeometry(0.004, 0.004, 0.05, 8),
      mats.steel
    );
    plunger.rotation.z = Math.PI / 2;
    plunger.position.set(0.035, 0.032, z);
    g.add(plunger);

    const pad = new THREE.Mesh(
      new THREE.CylinderGeometry(0.012, 0.012, 0.006, 10),
      mats.rubber
    );
    pad.rotation.z = Math.PI / 2;
    pad.position.set(0.062, 0.032, z);
    g.add(pad);

    const needle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0012, 0.0012, 0.035, 6),
      mats.steel
    );
    needle.rotation.z = Math.PI / 2;
    needle.position.set(-0.075, 0.032, z);
    g.add(needle);
  }

  return g;
}

/** Sealed sample cooler box with latches. */
export function createSampleCooler(mats: PropMaterials): THREE.Group {
  const g = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(0.2, 0.11, 0.14),
    new THREE.MeshStandardMaterial({
      color: 0xdde5e2,
      roughness: 0.55,
      metalness: 0.1,
    })
  );
  body.position.y = 0.055;
  g.add(body);

  const lid = new THREE.Mesh(
    new THREE.BoxGeometry(0.205, 0.03, 0.145),
    new THREE.MeshStandardMaterial({
      color: 0xb9c4c0,
      roughness: 0.5,
      metalness: 0.15,
    })
  );
  lid.position.y = 0.125;
  g.add(lid);

  for (const s of [-1, 1]) {
    const latch = new THREE.Mesh(
      new THREE.BoxGeometry(0.02, 0.035, 0.012),
      mats.darkSteel
    );
    latch.position.set(s * 0.06, 0.105, 0.073);
    g.add(latch);
  }

  return g;
}

/**
 * Populate one shelf tier with 1-3 quality props chosen by flavor & position.
 * `tierY` is the shelf plate top surface; props sit on it centered around x=0.
 */
export function populatePropTier(
  parent: THREE.Object3D,
  theme: LocationTheme,
  mats: PropMaterials,
  tierY: number,
  seedIdx: number,
  sampleBase: number
): void {
  const pick = (seedIdx * 7 + sampleBase * 13) % 5;

  const place = (obj: THREE.Object3D, x: number, z = 0) => {
    obj.position.set(x, tierY, z);
    obj.rotation.y = ((seedIdx * 37 + x * 91) % 60) * 0.01 - 0.3;
    parent.add(obj);
  };

  if (pick === 0) {
    place(createSpecimenJar(theme, mats, sampleBase), -0.3);
    place(createBeaker(theme, mats, sampleBase + 1), 0.05);
    place(createTubeRack(theme, mats), 0.42);
  } else if (pick === 1) {
    place(createMicroscope(mats), -0.35);
    place(createFlask(theme, mats), 0.05);
    place(createPetriStack(theme, mats), 0.4);
  } else if (pick === 2) {
    place(createCentrifuge(theme, mats), -0.35);
    place(createSpecimenJar(theme, mats, sampleBase + 2), 0.05);
    place(createSyringeTray(theme, mats), 0.45);
  } else if (pick === 3) {
    place(createHazardCanister(theme, mats), -0.4);
    place(createBeaker(theme, mats, sampleBase + 2), 0.0);
    place(createBeaker(theme, mats, sampleBase + 3), 0.22);
  } else {
    place(createTerminal(theme, mats), -0.38);
    place(createSampleCooler(mats), 0.18);
    place(createFlask(theme, mats), 0.48);
  }
}

/** Desk-top dressing: beakers, syringes, jar — replaces the old plain vials. */
export function populateDeskProps(
  desk: THREE.Group,
  theme: LocationTheme,
  mats: PropMaterials,
  seedIdx: number
): void {
  const y = 0.88; // desk top surface
  const jar = createSpecimenJar(theme, mats, seedIdx + 1);
  jar.position.set(0.34, y, -0.12);
  desk.add(jar);

  const beaker = createBeaker(theme, mats, seedIdx);
  beaker.position.set(0.14, y, 0.12);
  desk.add(beaker);

  const tray = createSyringeTray(theme, mats);
  tray.position.set(-0.05, y, 0.16);
  tray.rotation.y = 0.3;
  desk.add(tray);

  const rack = createTubeRack(theme, mats);
  rack.position.set(0.52, y, 0.14);
  rack.rotation.y = -0.4;
  desk.add(rack);
}