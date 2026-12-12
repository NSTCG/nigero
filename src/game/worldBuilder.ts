import * as THREE from 'three';
import { createRng } from '../procgen/labGenerator';
import { LabLayout } from '../types';
import { getPerfProfile } from './quality';
import {
  createBioSpillTexture,
  createBlastDoorTexture,
  createBrushedMetalTextures,
  createCeilingTextures,
  createCircleSpriteTexture,
  createFabricTextures,
  createFloorTextures,
  createHazardStripeTexture,
  createKeyboardTexture,
  createMonitorTexture,
  createPropLabelTexture,
  createSignTexture,
  createWallTextures,
} from './textures';
import {
  createCrate,
  createGasCylinder,
  createPetriStack,
  createPropMaterials,
  createSpecimenJar,
  populateDeskProps,
  populatePropTier,
} from './props';
import { LOCATION_THEMES, LocationTheme } from './themes';

export interface ShelfVisual {
  id: string;
  group: THREE.Group;
  leftDoor: THREE.Mesh;
  rightDoor: THREE.Mesh;
  keyMesh: THREE.Group | null;
  statusLight: THREE.Mesh;
}

export interface HidingVisual {
  id: string;
  group: THREE.Group;
  doorPivot: THREE.Group;
  beaconLight: THREE.Mesh;
}

export interface LightVisual {
  id: string;
  x: number;
  z: number;
  baseIntensity: number;
  tubeMat: THREE.MeshBasicMaterial;
}

export interface WorldVisuals {
  root: THREE.Group;
  cryoPodDoors: THREE.Mesh[];
  shelves: Map<string, ShelfVisual>;
  hidingSpots: Map<string, HidingVisual>;
  lights: LightVisual[];
  lightPool: THREE.PointLight[];
  exitLeftDoor: THREE.Mesh;
  exitRightDoor: THREE.Mesh;
  scannerPads: [THREE.Mesh, THREE.Mesh];
  exitBeacon: THREE.PointLight;
  ambientLight: THREE.AmbientLight;
  openExitDoorway: () => void;
  closeExitDoorway: () => void;
  animateProps: (dt: number, nowMs: number) => void;
}

export function buildLabWorld(
  layout: LabLayout,
  isSinglePlayer: boolean,
  theme: LocationTheme = LOCATION_THEMES[0]
): WorldVisuals {
  const root = new THREE.Group();
  const rng = createRng((layout.seed ^ 0x9e3779b9) >>> 0);
  const { gridSize, cellSize } = layout;
  const worldSize = gridSize * cellSize;
  const wallHeight = 3.9;
  const accentHex = `#${theme.cryoGlow.toString(16).padStart(6, '0')}`;

  // Ambient + subtle hemisphere fill tinted by the active LOCATION theme
  const ambientLight = new THREE.AmbientLight(theme.ambientColor, theme.ambientIntensity);
  root.add(ambientLight);
  const hemi = new THREE.HemisphereLight(theme.lightTubeColor, theme.fogColor, 0.42);
  root.add(hemi);

  // PBR Material Library — fully procedural per location theme
  const floorTex = createFloorTextures(
    gridSize * 2,
    theme.floorPalette,
    theme.floorPattern
  );
  const floorMat = new THREE.MeshStandardMaterial({
    map: floorTex.map,
    bumpMap: floorTex.bumpMap,
    bumpScale: 0.04,
    roughnessMap: floorTex.roughnessMap,
    roughness: 0.85,
    metalness: 0.25,
  });

  const ceilTex = createCeilingTextures(gridSize * 2, theme.ceilingPalette);
  const ceilMat = new THREE.MeshStandardMaterial({
    map: ceilTex.map,
    bumpMap: ceilTex.bumpMap,
    bumpScale: 0.03,
    roughnessMap: ceilTex.roughnessMap,
    roughness: 0.9,
    metalness: 0.15,
  });

  const wallTex = createWallTextures(theme.wallPalette, theme.wallPattern);
  const wallMat = new THREE.MeshStandardMaterial({
    map: wallTex.map,
    bumpMap: wallTex.bumpMap,
    bumpScale: 0.055,
    roughnessMap: wallTex.roughnessMap,
    roughness: 0.78,
    metalness: 0.28,
  });

  const metalBase = `#${theme.metalTint.toString(16).padStart(6, '0')}`;
  const metalTex = createBrushedMetalTextures(metalBase, accentHex);
  const darkMetalMat = new THREE.MeshStandardMaterial({
    map: metalTex.map,
    bumpMap: metalTex.bumpMap,
    bumpScale: 0.03,
    roughnessMap: metalTex.roughnessMap,
    color: 0x3b4a56,
    metalness: 0.72,
    roughness: 0.42,
  });
  const doorSteelMat = new THREE.MeshStandardMaterial({
    map: metalTex.map,
    bumpMap: metalTex.bumpMap,
    bumpScale: 0.03,
    roughnessMap: metalTex.roughnessMap,
    color: 0x627787,
    metalness: 0.65,
    roughness: 0.38,
  });
  const pipeMat = new THREE.MeshStandardMaterial({
    color: 0x35434d,
    metalness: 0.75,
    roughness: 0.35,
  });
  const monitorTex = createMonitorTexture(accentHex);
  const bioSpillTex = createBioSpillTexture();
  const propMats = createPropMaterials(theme);

  // Floor & Ceiling planes
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(worldSize, worldSize),
    floorMat
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(worldSize / 2, 0, worldSize / 2);
  root.add(floor);

  // =========================================================================
  // EXIT WALL PORTAL CELL & INDOOR CEILING CUTOUT FOR ESCAPE STAIRWELL
  // =========================================================================
  const outDirX = -Math.round(Math.sin(layout.exitFacingRotY));
  const outDirZ = -Math.round(Math.cos(layout.exitFacingRotY));
  const exitWallCX = layout.exitCell.cx + outDirX;
  const exitWallCZ = layout.exitCell.cz + outDirZ;

  // Split interior ceiling into 4 seamless strips excluding only the 6x6m stairwell cell
  // so ascending the escape staircase never intersects an indoor ceiling plane.
  const exMinX = exitWallCX * cellSize;
  const exMaxX = (exitWallCX + 1) * cellSize;
  const exMinZ = exitWallCZ * cellSize;
  const exMaxZ = (exitWallCZ + 1) * cellSize;

  const addCeilStrip = (x0: number, x1: number, z0: number, z1: number) => {
    const w = x1 - x0;
    const h = z1 - z0;
    if (w <= 0.05 || h <= 0.05) return;
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(w, h), ceilMat);
    strip.rotation.x = Math.PI / 2;
    strip.position.set((x0 + x1) * 0.5, wallHeight, (z0 + z1) * 0.5);
    root.add(strip);
  };
  addCeilStrip(0, exMinX, 0, worldSize);
  addCeilStrip(exMaxX, worldSize, 0, worldSize);
  addCeilStrip(exMinX, exMaxX, 0, exMinZ);
  addCeilStrip(exMinX, exMaxX, exMaxZ, worldSize);

  const hasWalkableNeighbor = (cx: number, cz: number): boolean => {
    for (const [dx, dz] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const nx = cx + dx;
      const nz = cz + dz;
      if (nx >= 0 && nz >= 0 && nx < gridSize && nz < gridSize) {
        if (layout.cells[nz][nx] !== 'wall') return true;
      }
    }
    return false;
  };

  const wallTransforms: THREE.Vector3[] = [];
  const pipeTransforms: THREE.Vector3[] = [];
  const ductTransforms: THREE.Vector3[] = [];
  const pillarTransforms: THREE.Vector3[] = [];
  // Wall-face dressing (junction boxes / vents) + corridor guide dashes
  interface FacePanelT {
    x: number;
    y: number;
    z: number;
    rotY: number;
  }
  const junctionTransforms: FacePanelT[] = [];
  const ventTransforms: FacePanelT[] = [];
  const guideTransforms: FacePanelT[] = [];

  for (let z = 0; z < gridSize; z++) {
    for (let x = 0; x < gridSize; x++) {
      const wx = (x + 0.5) * cellSize;
      const wz = (z + 0.5) * cellSize;

      if (layout.cells[z][x] === 'wall') {
        if (x === exitWallCX && z === exitWallCZ) continue; // Portal framed by exitGroup
        if (hasWalkableNeighbor(x, z)) {
          wallTransforms.push(new THREE.Vector3(wx, 0, wz));
          // Dress one walkable-facing wall surface with a junction box or vent
          // (mounted on the face, protruding 4cm — inside the wall collider,
          // so players can never clip it: their radius keeps them 0.35m+ away)
          for (const [dx, dz] of [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ] as const) {
            const nx = x + dx;
            const nz = z + dz;
            if (
              nx >= 0 && nz >= 0 && nx < gridSize && nz < gridSize &&
              layout.cells[nz][nx] !== 'wall' && rng() < 0.6
            ) {
              const panel: FacePanelT = {
                x: wx + dx * (cellSize / 2 + 0.04),
                y: 1.3 + rng() * 1.5,
                z: wz + dz * (cellSize / 2 + 0.04),
                rotY: Math.atan2(dx, dz),
              };
              if (rng() < 0.55) junctionTransforms.push(panel);
              else ventTransforms.push(panel);
              break;
            }
          }
        }
      } else {
        if ((x + z) % 2 === 0) {
          pipeTransforms.push(new THREE.Vector3(wx, wallHeight - 0.22, wz - 1.7));
          ductTransforms.push(new THREE.Vector3(wx + 1.8, wallHeight - 0.16, wz));
        }

        // Glowing floor guide dashes at corridor cell exits (wayfinding detail)
        if (layout.cells[z][x] === 'corridor') {
          const eastOpen =
            x + 1 < gridSize && layout.cells[z][x + 1] !== 'wall';
          const southOpen =
            z + 1 < gridSize && layout.cells[z + 1][x] !== 'wall';
          if (eastOpen) {
            guideTransforms.push({ x: wx + cellSize / 2 - 0.45, y: 0.012, z: wz, rotY: 0 });
          }
          if (southOpen) {
            guideTransforms.push({ x: wx, y: 0.012, z: wz + cellSize / 2 - 0.45, rotY: Math.PI / 2 });
          }
        }

        for (const [dx, dz] of [
          [1, 1],
          [-1, 1],
          [1, -1],
          [-1, -1],
        ]) {
          const nx = x + dx;
          const nz = z + dz;
          if (
            nx >= 0 &&
            nz >= 0 &&
            nx < gridSize &&
            nz < gridSize &&
            layout.cells[nz][nx] === 'wall' &&
            rng() < 0.35
          ) {
            pillarTransforms.push(
              new THREE.Vector3(
                wx + dx * (cellSize * 0.5 - 0.16),
                wallHeight / 2,
                wz + dz * (cellSize * 0.5 - 0.16)
              )
            );
          }
        }

        if (layout.cells[z][x] === 'lab-room') {
          const roomLabel = layout.roomNames[z][x];
          if (roomLabel) {
            const sign = new THREE.Mesh(
              new THREE.PlaneGeometry(2.1, 0.52),
              new THREE.MeshBasicMaterial({
                map: createSignTexture(roomLabel, accentHex, theme.signSub),
              })
            );
            sign.position.set(wx, 3.08, wz);
            sign.rotation.x = Math.PI / 5;
            root.add(sign);
          }
        }

        if (!(x === 1 && z === 1) && rng() < 0.28) {
          const spill = new THREE.Mesh(
            new THREE.PlaneGeometry(1.4 + rng() * 1.1, 1.4 + rng() * 1.1),
            new THREE.MeshStandardMaterial({
              map: bioSpillTex,
              transparent: true,
              roughness: 0.18,
              metalness: 0.1,
              depthWrite: false,
            })
          );
          spill.rotation.x = -Math.PI / 2;
          spill.rotation.z = rng() * Math.PI * 2;
          spill.position.set(
            wx + (rng() - 0.5) * 2.2,
            0.015,
            wz + (rng() - 0.5) * 2.2
          );
          root.add(spill);
        }
      }
    }
  }

  const dummy = new THREE.Object3D();
  const plinthMat = new THREE.MeshStandardMaterial({
    color: 0x161d22,
    metalness: 0.5,
    roughness: 0.6,
  });

  // Wall blocks stop 4cm BELOW the ceiling plane (3.9) so their top faces can
  // never z-fight with the ceiling strips when looking up near the dock stairwell.
  const wallBlockH = wallHeight - 0.04;
  if (wallTransforms.length > 0) {
    const wallInst = new THREE.InstancedMesh(
      new THREE.BoxGeometry(cellSize, wallBlockH, cellSize),
      wallMat,
      wallTransforms.length
    );
    const plinthInst = new THREE.InstancedMesh(
      new THREE.BoxGeometry(cellSize + 0.08, 0.22, cellSize + 0.08),
      plinthMat,
      wallTransforms.length
    );
    wallTransforms.forEach((p, idx) => {
      dummy.position.set(p.x, wallBlockH / 2, p.z);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      wallInst.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(p.x, 0.11, p.z);
      dummy.updateMatrix();
      plinthInst.setMatrixAt(idx, dummy.matrix);
    });
    wallInst.instanceMatrix.needsUpdate = true;
    plinthInst.instanceMatrix.needsUpdate = true;
    root.add(wallInst, plinthInst);
  }

  if (pipeTransforms.length > 0) {
    const pipeInst = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.08, 0.08, cellSize, 10),
      pipeMat,
      pipeTransforms.length
    );
    // Parallel thin conduit strapped under each main pipe
    const conduitInst = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.035, 0.035, cellSize, 8),
      darkMetalMat,
      pipeTransforms.length
    );
    pipeTransforms.forEach((p, idx) => {
      dummy.position.copy(p);
      dummy.rotation.set(0, 0, Math.PI / 2);
      dummy.updateMatrix();
      pipeInst.setMatrixAt(idx, dummy.matrix);
      dummy.position.set(p.x, p.y - 0.17, p.z);
      dummy.updateMatrix();
      conduitInst.setMatrixAt(idx, dummy.matrix);
    });
    pipeInst.instanceMatrix.needsUpdate = true;
    conduitInst.instanceMatrix.needsUpdate = true;
    root.add(pipeInst, conduitInst);
  }

  if (ductTransforms.length > 0) {
    const ductInst = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.55, 0.28, cellSize),
      darkMetalMat,
      ductTransforms.length
    );
    // Flanged seam rings wrapping each duct run
    const ductRingTransforms: THREE.Vector3[] = [];
    ductTransforms.forEach((p, idx) => {
      dummy.position.copy(p);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      ductInst.setMatrixAt(idx, dummy.matrix);
      ductRingTransforms.push(new THREE.Vector3(p.x, p.y, p.z - cellSize * 0.28));
      ductRingTransforms.push(new THREE.Vector3(p.x, p.y, p.z + cellSize * 0.28));
    });
    ductInst.instanceMatrix.needsUpdate = true;
    root.add(ductInst);
    const ductRingInst = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.62, 0.35, 0.1),
      doorSteelMat,
      ductRingTransforms.length
    );
    ductRingTransforms.forEach((p, idx) => {
      dummy.position.copy(p);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      ductRingInst.setMatrixAt(idx, dummy.matrix);
    });
    ductRingInst.instanceMatrix.needsUpdate = true;
    root.add(ductRingInst);
  }

  // Wall-face junction boxes + louver vents (instanced dressing)
  const addFacePanels = (list: FacePanelT[], geo: THREE.BufferGeometry, mat: THREE.Material) => {
    if (list.length === 0) return;
    const inst = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((p, idx) => {
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(0, p.rotY, 0);
      dummy.updateMatrix();
      inst.setMatrixAt(idx, dummy.matrix);
    });
    inst.instanceMatrix.needsUpdate = true;
    root.add(inst);
  };
  addFacePanels(junctionTransforms, new THREE.BoxGeometry(0.66, 0.85, 0.09), darkMetalMat);
  addFacePanels(ventTransforms, new THREE.BoxGeometry(0.55, 0.42, 0.07), doorSteelMat);

  // Corridor floor guide dashes (soft themed wayfinding glow)
  if (guideTransforms.length > 0) {
    const guideInst = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.55, 0.012, 0.09),
      new THREE.MeshBasicMaterial({ color: theme.cryoGlow, transparent: true, opacity: 0.38, depthWrite: false }),
      guideTransforms.length
    );
    guideTransforms.forEach((p, idx) => {
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(0, p.rotY, 0);
      dummy.updateMatrix();
      guideInst.setMatrixAt(idx, dummy.matrix);
    });
    guideInst.instanceMatrix.needsUpdate = true;
    root.add(guideInst);
  }

  if (pillarTransforms.length > 0) {
    const pillarInst = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.32, wallHeight, 0.32),
      darkMetalMat,
      pillarTransforms.length
    );
    pillarTransforms.forEach((p, idx) => {
      dummy.position.copy(p);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      pillarInst.setMatrixAt(idx, dummy.matrix);
    });
    pillarInst.instanceMatrix.needsUpdate = true;
    root.add(pillarInst);
  }

  // =========================================================================
  // CRYO SLEEPING PODS (Start Room) — REBUILT CORRECTLY ORIENTED
  // -------------------------------------------------------------------------
  // The old pods were single-sided (FrontSide materials on open half-cylinder
  // shells) with closed pie-slice caps: the interior vanished through the
  // glass and sector caps sliced across the opening, reading as inverted.
  // This rebuild uses: open-ended curved shells with DoubleSide materials,
  // a padded interior liner + standing bed/straps/headrest, a framed glass
  // door (rails/stiles/handle/hinges ride as children of the animated door
  // mesh so the wake-up slide+twist in main.ts carries the whole assembly),
  // external coolant tanks on struts with hard pipes into the crown, and a
  // vented crown with framed status screen + pulsing beacon.
  // Cylinder theta convention: x = r·sinθ, z = r·cosθ → θ=0 is +Z (front,
  // where players spawn facing the pod), θ=π is the back shell centre.
  // =========================================================================
  const cryoPodDoors: THREE.Mesh[] = [];
  const podBeaconMats: THREE.MeshStandardMaterial[] = [];
  const podCount = isSinglePlayer ? 1 : 2;
  const podAccentHex = `#${theme.cryoGlow.toString(16).padStart(6, '0')}`;
  const podFabricTex = createFabricTextures('#54707c', 3);
  const podFabricDarkTex = createFabricTextures('#31434c', 3);

  // DoubleSide shell skin: brushed metal outside, same surface continues
  // inside where the liner doesn't cover it (never culled/invisible).
  const podShellMat = new THREE.MeshStandardMaterial({
    map: metalTex.map,
    bumpMap: metalTex.bumpMap,
    bumpScale: 0.02,
    roughnessMap: metalTex.roughnessMap,
    color: 0xa7bcc8,
    metalness: 0.68,
    roughness: 0.4,
    side: THREE.DoubleSide,
  });
  const podTrimMat = new THREE.MeshStandardMaterial({
    map: metalTex.map,
    bumpMap: metalTex.bumpMap,
    bumpScale: 0.015,
    color: 0x5d6f7a,
    metalness: 0.75,
    roughness: 0.38,
    side: THREE.DoubleSide,
  });
  const podLinerMat = new THREE.MeshStandardMaterial({
    ...(podFabricTex ? { map: podFabricTex.map, bumpMap: podFabricTex.bumpMap, bumpScale: 0.008 } : {}),
    color: podFabricTex ? 0xbfd2da : 0x54707c,
    roughness: 0.92,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });
  const podPadMat = new THREE.MeshStandardMaterial({
    ...(podFabricDarkTex ? { map: podFabricDarkTex.map, bumpMap: podFabricDarkTex.bumpMap, bumpScale: 0.008 } : {}),
    color: podFabricDarkTex ? 0xa8c2cc : 0x31434c,
    roughness: 0.95,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });

  const DOOR_THETA = Math.PI * 0.46; // half-angle of the curved glass door

  for (let i = 0; i < 2; i++) {
    const active = i < podCount;
    const pos = layout.podPositions[i];
    const podGroup = new THREE.Group();
    podGroup.position.set(pos.x, 0, pos.z);

    // Per-pod glass (the old shared material made both pods glow identically)
    const podGlassMat = new THREE.MeshStandardMaterial({
      color: active ? theme.cryoGlow : 0x71838e,
      transparent: true,
      opacity: active ? 0.3 : 0.22,
      emissive: theme.tankEmissive,
      emissiveIntensity: active ? 0.8 : 0.12,
      roughness: 0.08,
      metalness: 0.1,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    // --- Base: bolted plinth, trim rings, glowing floor rings -------------
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.92, 1.0, 0.22, 28), darkMetalMat);
    plinth.position.y = 0.11;
    podGroup.add(plinth);
    const plinthTrim = new THREE.Mesh(new THREE.TorusGeometry(0.82, 0.02, 10, 36), doorSteelMat);
    plinthTrim.rotation.x = Math.PI / 2;
    plinthTrim.position.y = 0.225;
    podGroup.add(plinthTrim);
    const boltGeo = new THREE.CylinderGeometry(0.02, 0.02, 0.03, 6);
    for (let b = 0; b < 10; b++) {
      const a = (b / 10) * Math.PI * 2;
      const bolt = new THREE.Mesh(boltGeo, doorSteelMat);
      bolt.position.set(Math.cos(a) * 0.88, 0.235, Math.sin(a) * 0.88);
      podGroup.add(bolt);
    }

    const upperBase = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.72, 0.2, 28), doorSteelMat);
    upperBase.position.y = 0.32;
    podGroup.add(upperBase);
    const baseGlowRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.665, 0.014, 8, 36),
      new THREE.MeshBasicMaterial({ color: active ? theme.cryoGlow : 0x3d4c54 })
    );
    baseGlowRing.rotation.x = Math.PI / 2;
    baseGlowRing.position.y = 0.42;
    podGroup.add(baseGlowRing);

    for (const [rIn, rOut, yOff, col] of [
      [0.86, 0.94, 0.02, active ? theme.cryoGlow : 0x3d4c54],
      [1.04, 1.1, 0.014, active ? theme.cryoGlow : 0x2c383f],
    ] as const) {
      const floorRing = new THREE.Mesh(
        new THREE.RingGeometry(rIn, rOut, 36),
        new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide })
      );
      floorRing.rotation.x = -Math.PI / 2;
      floorRing.position.y = yOff;
      podGroup.add(floorRing);
    }

    // --- Exterior control arm (front-right): panel, screen, buttons, E-stop
    const ctrlArm = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.6, 0.09), podTrimMat);
    ctrlArm.position.set(0.56, 0.68, 0.3);
    ctrlArm.rotation.z = -0.18;
    podGroup.add(ctrlArm);
    const ctrlPanel = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.24, 0.05), darkMetalMat);
    ctrlPanel.position.set(0.64, 0.98, 0.44);
    ctrlPanel.rotation.set(-0.28, -0.55, 0);
    podGroup.add(ctrlPanel);
    const ctrlScreen = new THREE.Mesh(
      new THREE.PlaneGeometry(0.24, 0.15),
      new THREE.MeshBasicMaterial({ map: monitorTex })
    );
    ctrlScreen.position.set(0, 0.025, 0.027);
    ctrlPanel.add(ctrlScreen);
    const btnCols = [0x2ed573, 0xffa502, 0xff4757];
    btnCols.forEach((bc, bi) => {
      const btn = new THREE.Mesh(
        new THREE.CylinderGeometry(0.014, 0.014, 0.014, 12),
        new THREE.MeshStandardMaterial({ color: bc, emissive: bc, emissiveIntensity: active ? 0.9 : 0.15, roughness: 0.4 })
      );
      btn.rotation.x = Math.PI / 2;
      btn.position.set(-0.07 + bi * 0.07, -0.085, 0.03);
      ctrlPanel.add(btn);
    });
    const estop = new THREE.Mesh(
      new THREE.CylinderGeometry(0.02, 0.024, 0.02, 12),
      new THREE.MeshStandardMaterial({ color: 0xc0392b, roughness: 0.45 })
    );
    estop.rotation.x = Math.PI / 2;
    estop.position.set(0.11, -0.085, 0.032);
    ctrlPanel.add(estop);

    // --- Back shell (open-ended, DoubleSide) + reinforcing bands + edge rails
    const backShell = new THREE.Mesh(
      new THREE.CylinderGeometry(0.56, 0.56, 2.3, 48, 1, true, Math.PI * 0.5, Math.PI),
      podShellMat
    );
    backShell.position.y = 1.52;
    podGroup.add(backShell);
    for (const bandY of [0.82, 1.52, 2.22]) {
      const band = new THREE.Mesh(
        new THREE.CylinderGeometry(0.576, 0.576, 0.075, 48, 1, true, Math.PI * 0.5, Math.PI),
        podTrimMat
      );
      band.position.y = bandY;
      podGroup.add(band);
    }
    for (const s of [-1, 1]) {
      const edgeRail = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 2.3, 12), podTrimMat);
      edgeRail.position.set(s * 0.56, 1.52, 0);
      podGroup.add(edgeRail);
    }

    // --- Interior liner + pad bands + headrest + standing bed + straps ----
    const liner = new THREE.Mesh(
      new THREE.CylinderGeometry(0.5, 0.5, 2.25, 48, 1, true, Math.PI * 0.5, Math.PI),
      podLinerMat
    );
    liner.position.y = 1.5;
    podGroup.add(liner);
    for (const padY of [0.92, 1.5, 2.08]) {
      const pad = new THREE.Mesh(
        new THREE.CylinderGeometry(0.487, 0.487, 0.4, 48, 1, true, Math.PI * 0.5, Math.PI),
        podPadMat
      );
      pad.position.y = padY;
      podGroup.add(pad);
    }
    const headrest = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.24, 0.1), podPadMat);
    headrest.position.set(0, 2.3, -0.42);
    headrest.rotation.x = -0.12;
    podGroup.add(headrest);

    const bedMat = new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.46, 0.06, 28), podPadMat);
    bedMat.position.y = 0.47;
    podGroup.add(bedMat);
    const bedGlow = new THREE.Mesh(
      new THREE.TorusGeometry(0.3, 0.012, 8, 32),
      new THREE.MeshBasicMaterial({ color: active ? theme.cryoGlow : 0x3d4c54 })
    );
    bedGlow.rotation.x = Math.PI / 2;
    bedGlow.position.y = 0.505;
    podGroup.add(bedGlow);

    for (const strapY of [1.18, 1.66]) {
      const strap = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.07, 0.018), podPadMat);
      strap.position.set(0, strapY, -0.33);
      podGroup.add(strap);
      const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.05, 0.03), doorSteelMat);
      buckle.position.set(0, strapY, -0.31);
      podGroup.add(buckle);
    }
    // Interior light strips hugging both liner edges (visible through glass)
    for (const s of [-1, 1]) {
      const strip = new THREE.Mesh(
        new THREE.BoxGeometry(0.02, 1.95, 0.05),
        new THREE.MeshBasicMaterial({ color: active ? theme.lightTubeColor : 0x39434d })
      );
      strip.position.set(s * 0.487, 1.52, 0.02);
      podGroup.add(strip);
    }

    // --- Coolant tanks on struts, fully clear of the shell, piped to crown -
    for (const side of [-1, 1]) {
      const tx = side * 0.66;
      const tz = -0.14;
      const tankGlass = new THREE.Mesh(
        new THREE.CylinderGeometry(0.095, 0.095, 1.42, 20, 1, true),
        new THREE.MeshStandardMaterial({
          color: 0xcfeef2,
          transparent: true,
          opacity: 0.26,
          roughness: 0.08,
          metalness: 0.08,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      tankGlass.position.set(tx, 1.28, tz);
      podGroup.add(tankGlass);
      const tankFluid = new THREE.Mesh(
        new THREE.CylinderGeometry(0.078, 0.078, 1.3, 18),
        new THREE.MeshStandardMaterial({
          color: theme.cryoGlow,
          emissive: theme.tankEmissive,
          emissiveIntensity: active ? 0.95 : 0.15,
          transparent: true,
          opacity: 0.85,
          roughness: 0.18,
        })
      );
      tankFluid.position.set(tx, 1.26, tz);
      podGroup.add(tankFluid);
      for (const capY of [0.53, 2.03]) {
        const capMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.108, 0.108, 0.09, 18), podTrimMat);
        capMesh.position.set(tx, capY, tz);
        podGroup.add(capMesh);
      }
      for (const bandY of [0.95, 1.6]) {
        const bandMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.101, 0.101, 0.045, 18, 1, true), podTrimMat);
        bandMesh.position.set(tx, bandY, tz);
        podGroup.add(bandMesh);
      }
      // Mounting struts from tank into the shell bands
      for (const strutY of [0.85, 1.7]) {
        const strut = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.045, 0.045), podTrimMat);
        strut.position.set(side * 0.57, strutY, tz);
        podGroup.add(strut);
      }
      // Hard pipe: tank top -> crown underside; drain pipe: tank base -> base
      const feedCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(tx, 2.08, tz),
        new THREE.Vector3(side * 0.63, 2.42, -0.22),
        new THREE.Vector3(side * 0.34, 2.68, -0.28),
      ]);
      podGroup.add(new THREE.Mesh(new THREE.TubeGeometry(feedCurve, 16, 0.028, 10), podTrimMat));
      const drainCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(tx, 0.5, tz),
        new THREE.Vector3(side * 0.6, 0.38, -0.08),
      ]);
      podGroup.add(new THREE.Mesh(new THREE.TubeGeometry(drainCurve, 8, 0.026, 10), podTrimMat));
    }

    // --- Crown: vented housing, dome, framed screen, beacon ---------------
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.63, 0.59, 0.3, 36), darkMetalMat);
    crown.position.y = 2.78;
    podGroup.add(crown);
    const crownRing = new THREE.Mesh(new THREE.TorusGeometry(0.605, 0.022, 10, 36), doorSteelMat);
    crownRing.rotation.x = Math.PI / 2;
    crownRing.position.y = 2.64;
    podGroup.add(crownRing);
    const crownDome = new THREE.Mesh(
      new THREE.SphereGeometry(0.59, 36, 14, 0, Math.PI * 2, 0, Math.PI / 2),
      podShellMat
    );
    crownDome.scale.y = 0.5;
    crownDome.position.y = 2.92;
    podGroup.add(crownDome);
    const crownCap = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 0.07, 18), doorSteelMat);
    crownCap.position.y = 3.2;
    podGroup.add(crownCap);
    // Vent slots around the crown front arc
    for (let v = 0; v < 5; v++) {
      const th = -0.55 + v * 0.275;
      const vent = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.13, 0.016), podTrimMat);
      vent.position.set(Math.sin(th) * 0.615, 2.78, Math.cos(th) * 0.615);
      vent.rotation.y = th;
      podGroup.add(vent);
    }
    const crownFrame = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.32, 0.03), podTrimMat);
    crownFrame.position.set(0, 2.78, 0.6);
    podGroup.add(crownFrame);
    const podScreen = new THREE.Mesh(
      new THREE.PlaneGeometry(0.46, 0.26),
      new THREE.MeshBasicMaterial({ map: monitorTex })
    );
    podScreen.position.set(0, 2.78, 0.617);
    podGroup.add(podScreen);

    const beaconMat = new THREE.MeshStandardMaterial({
      color: active ? 0xff4757 : 0x4a3a3c,
      emissive: 0xff2233,
      emissiveIntensity: active ? 1.2 : 0.08,
      roughness: 0.3,
    });
    if (active) podBeaconMats.push(beaconMat);
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 10), beaconMat);
    beacon.position.set(0.42, 3.08, 0.22);
    podGroup.add(beacon);
    const beaconBase = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.034, 0.03, 10), podTrimMat);
    beaconBase.position.set(0.42, 3.045, 0.22);
    podGroup.add(beaconBase);

    // --- Framed curved glass door (animated by main.ts wake-up) -----------
    // Open-ended segment (no pie caps), DoubleSide glass; frame parts are
    // children so position.y/rotation.y animation carries the whole door.
    const doorGlass = new THREE.Mesh(
      new THREE.CylinderGeometry(0.535, 0.535, 2.18, 48, 1, true, -DOOR_THETA, DOOR_THETA * 2),
      podGlassMat
    );
    doorGlass.position.y = 1.48;
    podGroup.add(doorGlass);
    cryoPodDoors.push(doorGlass);

    // Top/bottom/mid frame bands following the same arc
    for (const [by, bh] of [
      [1.05, 0.1],
      [-1.05, 0.1],
      [0, 0.07],
    ] as const) {
      const bandMesh = new THREE.Mesh(
        new THREE.CylinderGeometry(0.548, 0.548, bh, 48, 1, true, -DOOR_THETA, DOOR_THETA * 2),
        podTrimMat
      );
      bandMesh.position.y = by;
      doorGlass.add(bandMesh);
    }
    // Edge stiles + centre mullion
    for (const s of [-1, 1]) {
      const stile = new THREE.Mesh(new THREE.BoxGeometry(0.055, 2.18, 0.07), podTrimMat);
      const th = s * DOOR_THETA;
      stile.position.set(Math.sin(th) * 0.535, 0, Math.cos(th) * 0.535);
      stile.rotation.y = th;
      doorGlass.add(stile);
    }
    const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.05, 2.18, 0.045), podTrimMat);
    mullion.position.set(0, 0, 0.54);
    doorGlass.add(mullion);
    // Pull handle on standoffs
    for (const hy of [-0.28, -0.02]) {
      const mount = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.035, 0.07), podTrimMat);
      mount.position.set(0.2, hy, 0.545);
      doorGlass.add(mount);
    }
    const pullHandle = new THREE.Mesh(new THREE.CapsuleGeometry(0.016, 0.24, 4, 10), doorSteelMat);
    pullHandle.position.set(0.2, -0.15, 0.585);
    doorGlass.add(pullHandle);
    // Hinge barrels along the left stile
    for (const hy of [-0.72, 0, 0.72]) {
      const hinge = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.17, 12), podTrimMat);
      hinge.position.set(Math.sin(-DOOR_THETA) * 0.555, hy, Math.cos(DOOR_THETA) * 0.555);
      doorGlass.add(hinge);
    }
    // Curved "POD SEALED" decal + subtle glass sheen streak
    const doorDecal = new THREE.Mesh(
      new THREE.CylinderGeometry(0.543, 0.543, 0.13, 16, 1, true, -0.31, 0.62),
      new THREE.MeshStandardMaterial({ map: createPropLabelTexture('POD SEALED', podAccentHex), roughness: 0.8 })
    );
    doorDecal.position.y = 0.52;
    doorGlass.add(doorDecal);
    const sheen = new THREE.Mesh(
      new THREE.CylinderGeometry(0.539, 0.539, 1.8, 8, 1, true, -0.34, 0.12),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.06, depthWrite: false, side: THREE.DoubleSide })
    );
    doorGlass.add(sheen);

    root.add(podGroup);
  }

  // =========================================================================
  // AAA LAB PROPS: SPECIMEN CONTAINMENT TANKS & SURGICAL WORKSTATIONS
  // Placed flush against actual wall corners / wall edges with wide corridor
  // clearance so neither players nor the specimen can ever get pinched.
  // =========================================================================
  const floatingSpecimens: THREE.Group[] = [];
  const tankLiquidMat = new THREE.MeshStandardMaterial({
    color: theme.tankLiquid,
    emissive: theme.tankEmissive,
    emissiveIntensity: 0.85,
    transparent: true,
    opacity: 0.42,
    roughness: 0.12,
  });
  const specimenMat = new THREE.MeshStandardMaterial({
    color: theme.specimenTint,
    roughness: 0.65,
  });

  const isSpotBusy = (px: number, pz: number): boolean => {
    for (const s of layout.shelves) {
      if (Math.hypot(s.x - px, s.z - pz) < 2.25) return true;
    }
    for (const h of layout.hidingSpots) {
      if (Math.hypot(h.x - px, h.z - pz) < 2.25) return true;
    }
    if (Math.hypot(layout.exitPosition.x - px, layout.exitPosition.z - pz) < 2.9) {
      return true;
    }
    return false;
  };

  const isWallCell = (gx: number, gz: number): boolean =>
    gx < 0 || gz < 0 || gx >= gridSize || gz >= gridSize || layout.cells[gz][gx] === 'wall';

  let deskCount = 0;
  for (let z = 0; z < gridSize; z++) {
    for (let x = 0; x < gridSize; x++) {
      if (layout.cells[z][x] !== 'lab-room') continue;
      const cxWorld = (x + 0.5) * cellSize;
      const czWorld = (z + 0.5) * cellSize;

      // Only place a Specimen Tank flush into a TRUE 2-wall corner (no gap behind!)
      const trueCorners = (
        [
          [-1, -1],
          [1, -1],
          [-1, 1],
          [1, 1],
        ] as const
      ).filter(([dx, dz]) => isWallCell(x + dx, z) && isWallCell(x, z + dz));

      let tankX = -999;
      let tankZ = -999;

      if (trueCorners.length > 0) {
        const [cdx, cdz] = trueCorners[Math.floor(rng() * trueCorners.length)];
        const tx = cxWorld + cdx * (cellSize * 0.5 - 0.58);
        const tz = czWorld + cdz * (cellSize * 0.5 - 0.58);

        if (!isSpotBusy(tx, tz)) {
          tankX = tx;
          tankZ = tz;
          const tank = new THREE.Group();
          tank.position.set(tx, 0, tz);

          const ped = new THREE.Mesh(
            new THREE.CylinderGeometry(0.46, 0.52, 0.42, 20),
            darkMetalMat
          );
          ped.position.y = 0.21;
          tank.add(ped);
          // Pedestal trim ring + bolt circle + glowing status strip
          const pedRing = new THREE.Mesh(new THREE.TorusGeometry(0.47, 0.018, 8, 28), doorSteelMat);
          pedRing.rotation.x = Math.PI / 2;
          pedRing.position.y = 0.42;
          tank.add(pedRing);
          for (let b = 0; b < 8; b++) {
            const a = (b / 8) * Math.PI * 2;
            const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.025, 6), doorSteelMat);
            bolt.position.set(Math.cos(a) * 0.42, 0.435, Math.sin(a) * 0.42);
            tank.add(bolt);
          }

          // Glass shell (open cylinder, DoubleSide) around a separate liquid
          // column — the specimen reads suspended IN fluid, not inside a
          // solid glowing slug.
          const glass = new THREE.Mesh(
            new THREE.CylinderGeometry(0.38, 0.38, 1.85, 28, 1, true),
            new THREE.MeshStandardMaterial({
              color: 0xcfeef2,
              transparent: true,
              opacity: 0.16,
              roughness: 0.06,
              metalness: 0.08,
              side: THREE.DoubleSide,
              depthWrite: false,
            })
          );
          glass.position.y = 1.34;
          tank.add(glass);
          const liquid = new THREE.Mesh(
            new THREE.CylinderGeometry(0.335, 0.335, 1.72, 24),
            tankLiquidMat
          );
          liquid.position.y = 1.3;
          tank.add(liquid);

          const topCap = new THREE.Mesh(
            new THREE.CylinderGeometry(0.44, 0.42, 0.25, 20),
            darkMetalMat
          );
          topCap.position.y = 2.38;
          tank.add(topCap);
          for (let b = 0; b < 8; b++) {
            const a = (b / 8) * Math.PI * 2 + 0.2;
            const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.03, 6), doorSteelMat);
            bolt.position.set(Math.cos(a) * 0.39, 2.26, Math.sin(a) * 0.39);
            tank.add(bolt);
          }
          const capVent = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.1, 14), doorSteelMat);
          capVent.position.y = 2.55;
          tank.add(capVent);

          // Side feed pipe with valve wheel + elbow into the cap (room side)
          const rx = -cdx;
          const rz = -cdz;
          const feedPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.9, 10), pipeMat);
          feedPipe.position.set(rx * 0.44, 1.35, rz * 0.44);
          tank.add(feedPipe);
          const elbowCurve = new THREE.CatmullRomCurve3([
            new THREE.Vector3(rx * 0.44, 2.3, rz * 0.44),
            new THREE.Vector3(rx * 0.3, 2.44, rz * 0.3),
            new THREE.Vector3(rx * 0.12, 2.48, rz * 0.12),
          ]);
          tank.add(new THREE.Mesh(new THREE.TubeGeometry(elbowCurve, 12, 0.028, 8), pipeMat));
          const valveWheel = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.011, 8, 16), doorSteelMat);
          valveWheel.position.set(rx * 0.44, 1.95, rz * 0.44);
          valveWheel.rotation.y = Math.atan2(rx, rz);
          tank.add(valveWheel);

          // Pedestal control pod facing the room: gauge + glow strip
          const ctrlGroup = new THREE.Group();
          ctrlGroup.position.set(rx * 0.42, 0.3, rz * 0.42);
          ctrlGroup.rotation.y = Math.atan2(rx, rz);
          const ctrlBox = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.2, 0.07), darkMetalMat);
          ctrlGroup.add(ctrlBox);
          const gaugeDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.02, 16), doorSteelMat);
          gaugeDisc.rotation.x = Math.PI / 2;
          gaugeDisc.position.set(-0.07, 0.02, 0.04);
          ctrlGroup.add(gaugeDisc);
          const gaugeFace = new THREE.Mesh(
            new THREE.CircleGeometry(0.036, 16),
            new THREE.MeshBasicMaterial({ color: 0xe8f0e8 })
          );
          gaugeFace.position.set(-0.07, 0.02, 0.051);
          ctrlGroup.add(gaugeFace);
          const glowStrip = new THREE.Mesh(
            new THREE.BoxGeometry(0.2, 0.025, 0.006),
            new THREE.MeshBasicMaterial({ color: theme.cryoGlow })
          );
          glowStrip.position.set(0.02, -0.06, 0.038);
          ctrlGroup.add(glowStrip);
          tank.add(ctrlGroup);

          const spec = new THREE.Group();
          spec.position.y = 1.35;
          const body = new THREE.Mesh(
            new THREE.DodecahedronGeometry(0.17, 1),
            specimenMat
          );
          body.scale.set(0.85, 1.4, 0.85);
          spec.add(body);
          // Eye stalks + satellite buds on the specimen body
          for (let e = 0; e < 3; e++) {
            const ea = -0.5 + e * 0.5;
            const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.018, 0.12, 6), specimenMat);
            stalk.position.set(Math.sin(ea) * 0.09, 0.26, Math.cos(ea) * 0.08);
            stalk.rotation.set(0.2, 0, -ea * 0.5);
            spec.add(stalk);
            const eye = new THREE.Mesh(
              new THREE.SphereGeometry(0.028, 10, 8),
              new THREE.MeshStandardMaterial({ color: theme.tankLiquid, emissive: theme.tankEmissive, emissiveIntensity: 1.1, roughness: 0.25 })
            );
            eye.position.set(Math.sin(ea) * 0.11, 0.33, Math.cos(ea) * 0.1);
            spec.add(eye);
          }
          for (let t = 0; t < 5; t++) {
            const tendril = new THREE.Mesh(
              new THREE.CylinderGeometry(0.025, 0.008, 0.4, 5),
              specimenMat
            );
            const ta = (t / 5) * Math.PI * 2;
            tendril.position.set(Math.cos(ta) * 0.09, -0.3, Math.sin(ta) * 0.09);
            tendril.rotation.set(Math.sin(ta) * 0.3, 0, -Math.cos(ta) * 0.3);
            spec.add(tendril);
          }
          tank.add(spec);
          floatingSpecimens.push(spec);

          // Theme gas cylinder chained beside the tank (room side)
          const gasCyl = createGasCylinder(theme, propMats);
          gasCyl.position.set(rx * 0.62, 0, rz * 0.62);
          gasCyl.rotation.y = Math.atan2(rx, rz);
          tank.add(gasCyl);

          root.add(tank);
          layout.colliders.push({
            minX: tx - 0.68,
            maxX: tx + 0.68,
            minZ: tz - 0.68,
            maxZ: tz + 0.68,
            tag: 'prop',
          });
        }
      }

      // Place Surgical Workstation FLUSH against a solid wall edge (zero gap behind!)
      const wallEdges = [
        { dx: 0, dz: -1, rotY: 0 },
        { dx: 0, dz: 1, rotY: Math.PI },
        { dx: -1, dz: 0, rotY: Math.PI / 2 },
        { dx: 1, dz: 0, rotY: -Math.PI / 2 },
      ].filter((e) => isWallCell(x + e.dx, z + e.dz));

      if (wallEdges.length > 0 && rng() < 0.7) {
        const edge = wallEdges[Math.floor(rng() * wallEdges.length)];
        const dx = cxWorld + edge.dx * (cellSize * 0.5 - 0.42);
        const dz = czWorld + edge.dz * (cellSize * 0.5 - 0.42);
        if (!isSpotBusy(dx, dz) && Math.hypot(dx - tankX, dz - tankZ) > 1.85) {
          const desk = new THREE.Group();
          desk.position.set(dx, 0, dz);
          desk.rotation.y = edge.rotY;

          const top = new THREE.Mesh(
            new THREE.BoxGeometry(1.45, 0.08, 0.72),
            doorSteelMat
          );
          top.position.y = 0.84;
          desk.add(top);
          // Desk edge trim + under-front cable channel
          const edgeTrim = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.025, 0.02), darkMetalMat);
          edgeTrim.position.set(0, 0.812, 0.365);
          desk.add(edgeTrim);

          for (const lx of [-0.64, 0.64]) {
            for (const lz of [-0.28, 0.28]) {
              const leg = new THREE.Mesh(
                new THREE.BoxGeometry(0.07, 0.82, 0.07),
                darkMetalMat
              );
              leg.position.set(lx, 0.41, lz);
              desk.add(leg);
            }
          }

          // Drawer pedestal under the right half: carcass + 3 fronts + pulls
          const drawerUnit = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.72, 0.58), darkMetalMat);
          drawerUnit.position.set(0.4, 0.44, -0.02);
          desk.add(drawerUnit);
          for (let dr = 0; dr < 3; dr++) {
            const dy = 0.22 + dr * 0.22;
            const front = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.17, 0.018), doorSteelMat);
            front.position.set(0.4, dy, 0.28);
            desk.add(front);
            const pull = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.018, 0.02), darkMetalMat);
            pull.position.set(0.4, dy + 0.04, 0.295);
            desk.add(pull);
          }
          // Modesty panel closing the back under the top
          const modesty = new THREE.Mesh(new THREE.BoxGeometry(1.28, 0.52, 0.035), darkMetalMat);
          modesty.position.set(-0.05, 0.52, -0.3);
          desk.add(modesty);

          const monCase = new THREE.Mesh(
            new THREE.BoxGeometry(0.46, 0.36, 0.32),
            darkMetalMat
          );
          monCase.position.set(-0.35, 1.06, -0.08);
          monCase.rotation.y = 0.25;
          const monFace = new THREE.Mesh(
            new THREE.PlaneGeometry(0.38, 0.28),
            new THREE.MeshBasicMaterial({ map: monitorTex })
          );
          monFace.position.set(0, 0, 0.165);
          monCase.add(monFace);
          // Bezel frame + power LED on the CRT case
          const bezelTop = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.025, 0.01), new THREE.MeshStandardMaterial({ color: 0x0b1116, roughness: 0.6 }));
          bezelTop.position.set(0, 0.155, 0.163);
          monCase.add(bezelTop);
          const bezelBot = bezelTop.clone();
          bezelBot.position.y = -0.155;
          monCase.add(bezelBot);
          const monLed = new THREE.Mesh(new THREE.SphereGeometry(0.006, 8, 8), new THREE.MeshBasicMaterial({ color: theme.cryoGlow }));
          monLed.position.set(0.17, -0.14, 0.166);
          monCase.add(monLed);
          desk.add(monCase);
          // Power cable drooping from the CRT rear to the desk back edge
          const monCableCurve = new THREE.CatmullRomCurve3([
            new THREE.Vector3(-0.42, 0.98, -0.22),
            new THREE.Vector3(-0.38, 0.6, -0.3),
            new THREE.Vector3(-0.2, 0.3, -0.31),
            new THREE.Vector3(-0.05, 0.12, -0.28),
          ]);
          desk.add(new THREE.Mesh(new THREE.TubeGeometry(monCableCurve, 16, 0.012, 7), pipeMat));

          // Keyboard + mouse station in front of the CRT
          const kbGroup = new THREE.Group();
          kbGroup.position.set(-0.3, 0.885, 0.16);
          kbGroup.rotation.y = 0.25;
          const kbBase = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.018, 0.15), darkMetalMat);
          kbBase.position.y = 0.009;
          kbGroup.add(kbBase);
          const kbFace = new THREE.Mesh(
            new THREE.PlaneGeometry(0.4, 0.135),
            new THREE.MeshStandardMaterial({ map: createKeyboardTexture(), roughness: 0.7 })
          );
          kbFace.rotation.x = -Math.PI / 2;
          kbFace.position.y = 0.019;
          kbGroup.add(kbFace);
          const deskMouse = new THREE.Mesh(new THREE.SphereGeometry(0.028, 16, 12), darkMetalMat);
          deskMouse.scale.set(0.85, 0.5, 1.25);
          deskMouse.position.set(0.3, 0.014, 0.01);
          kbGroup.add(deskMouse);
          desk.add(kbGroup);

          const tray = new THREE.Mesh(
            new THREE.BoxGeometry(0.42, 0.03, 0.28),
            doorSteelMat
          );
          tray.position.set(0.32, 0.895, 0.06);
          desk.add(tray);

          // Operator stool tucked at the desk front (inside the collider)
          const stool = new THREE.Group();
          stool.position.set(-0.18, 0, 0.58);
          stool.rotation.y = 0.4;
          const seatFabric = createFabricTextures('#3d4c54', 2);
          const seatMat = new THREE.MeshStandardMaterial({
            ...(seatFabric ? { map: seatFabric.map, bumpMap: seatFabric.bumpMap, bumpScale: 0.015 } : {}),
            color: seatFabric ? 0xffffff : 0x3d4c54,
            roughness: 0.9,
          });
          const stoolSeat = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.19, 0.06, 20), seatMat);
          stoolSeat.position.y = 0.62;
          stool.add(stoolSeat);
          const stoolBack = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.28, 0.045), seatMat);
          stoolBack.position.set(0, 0.94, 0.23);
          stoolBack.rotation.x = 0.16;
          stool.add(stoolBack);
          const backStem = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.3, 0.03), darkMetalMat);
          backStem.position.set(0, 0.76, 0.21);
          backStem.rotation.x = 0.16;
          stool.add(backStem);
          const stoolPole = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.52, 12), doorSteelMat);
          stoolPole.position.y = 0.32;
          stool.add(stoolPole);
          const stoolBase = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.27, 0.03, 20), darkMetalMat);
          stoolBase.position.y = 0.025;
          stool.add(stoolBase);
          desk.add(stool);

          // STORY-GRADE DESK PROPS: jars, beakers, syringes & tube racks
          // replace the old flat vial cylinders (proper meshes + PBR shading)
          populateDeskProps(desk, theme, propMats, deskCount);
          deskCount++;

          root.add(desk);
          // Perpendicular half-extent covers desk + tucked stool (0.78m reach)
          const halfW = edge.dx === 0 ? 0.76 : 0.82;
          const halfD = edge.dz === 0 ? 0.76 : 0.82;
          layout.colliders.push({
            minX: dx - halfW,
            maxX: dx + halfW,
            minZ: dz - halfD,
            maxZ: dz + halfD,
            tag: 'prop',
          });
        }
      }
    }
  }

  // =========================================================================
  // UPGRADED OPENABLE BIO-SHELVES — interior tiers stocked with proper
  // multi-part 3D props (specimen jars, microscopes, racks, beakers, drums)
  // instead of flat boxes. Prop MEANING follows the active LOCATION theme.
  // =========================================================================
  const shelves = new Map<string, ShelfVisual>();
  layout.shelves.forEach((s, shelfIdx) => {
    const g = new THREE.Group();
    g.position.set(s.x, 0, s.z);
    g.rotation.y = s.rotY;

    const back = new THREE.Mesh(
      new THREE.BoxGeometry(1.56, 2.08, 0.14),
      darkMetalMat
    );
    back.position.set(0, 1.04, -0.32);
    g.add(back);

    const sideL = new THREE.Mesh(
      new THREE.BoxGeometry(0.11, 2.08, 0.74),
      darkMetalMat
    );
    sideL.position.set(-0.72, 1.04, 0);
    g.add(sideL);

    const sideR = new THREE.Mesh(
      new THREE.BoxGeometry(0.11, 2.08, 0.74),
      darkMetalMat
    );
    sideR.position.set(0.72, 1.04, 0);
    g.add(sideR);

    const top = new THREE.Mesh(
      new THREE.BoxGeometry(1.56, 0.12, 0.76),
      darkMetalMat
    );
    top.position.set(0, 2.04, 0);
    g.add(top);

    for (const sy of [0.68, 1.28]) {
      const shelfPlate = new THREE.Mesh(
        new THREE.BoxGeometry(1.36, 0.06, 0.62),
        doorSteelMat
      );
      shelfPlate.position.set(0, sy, 0);
      g.add(shelfPlate);
      // Front retaining lip so props read as sitting IN the shelf, not on a slab
      const lip = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.045, 0.018), darkMetalMat);
      lip.position.set(0, sy + 0.045, 0.31);
      g.add(lip);
    }

    const bottom = new THREE.Mesh(
      new THREE.BoxGeometry(1.56, 0.14, 0.74),
      darkMetalMat
    );
    bottom.position.set(0, 0.07, 0);
    g.add(bottom);

    // Front corner posts + top cornice trim (cabinet joinery detail)
    for (const px of [-0.72, 0.72]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.09, 2.08, 0.09), doorSteelMat);
      post.position.set(px, 1.04, 0.36);
      g.add(post);
    }
    const cornice = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.07, 0.82), doorSteelMat);
    cornice.position.set(0, 2.13, 0);
    g.add(cornice);

    // Stored crates on top of the cabinet (archive overflow)
    const topCrate = createCrate(theme, propMats);
    topCrate.position.set(-0.38, 2.165, -0.02);
    topCrate.rotation.y = 0.18;
    g.add(topCrate);
    const topBox = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.24, 0.34), darkMetalMat);
    topBox.position.set(0.42, 2.285, 0.02);
    topBox.rotation.y = -0.12;
    g.add(topBox);
    const topBoxLid = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.04, 0.36), doorSteelMat);
    topBoxLid.position.set(0.42, 2.42, 0.02);
    topBoxLid.rotation.y = -0.12;
    g.add(topBoxLid);

    // Hinged cabinet doors with handles & viewing slits
    const makeDoor = (isLeft: boolean) => {
      const door = new THREE.Mesh(
        new THREE.BoxGeometry(0.68, 1.84, 0.06),
        doorSteelMat
      );
      door.geometry.translate(isLeft ? 0.34 : -0.34, 0, 0);
      door.position.set(isLeft ? -0.68 : 0.68, 1.04, 0.35);

      const handle = new THREE.Mesh(
        new THREE.BoxGeometry(0.05, 0.24, 0.06),
        darkMetalMat
      );
      handle.position.set(isLeft ? 0.58 : -0.58, 0, 0.05);
      door.add(handle);
      // Recessed viewing window (dark smoked pane + frame) + hinge barrels
      const winCx = isLeft ? 0.34 : -0.34;
      const winFrame = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.13, 0.012), darkMetalMat);
      winFrame.position.set(winCx, 0.62, 0.032);
      door.add(winFrame);
      const winPane = new THREE.Mesh(
        new THREE.BoxGeometry(0.38, 0.09, 0.006),
        new THREE.MeshStandardMaterial({ color: 0x0d1c24, roughness: 0.12, metalness: 0.4 })
      );
      winPane.position.set(winCx, 0.62, 0.039);
      door.add(winPane);
      for (const hy of [-0.62, 0, 0.62]) {
        const hinge = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.14, 10), darkMetalMat);
        hinge.position.set(isLeft ? 0.015 : -0.015, hy, 0.02);
        door.add(hinge);
      }
      return door;
    };

    const leftDoor = makeDoor(true);
    const rightDoor = makeDoor(false);
    g.add(leftDoor, rightDoor);

    const statusHousing = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.14, 0.05), darkMetalMat);
    statusHousing.position.set(0, 2.13, 0.4);
    g.add(statusHousing);
    const statusLight = new THREE.Mesh(
      new THREE.BoxGeometry(0.28, 0.09, 0.09),
      new THREE.MeshBasicMaterial({ color: 0xffa502 })
    );
    statusLight.position.set(0, 2.13, 0.42);
    g.add(statusLight);

    // Lower shelf tier: a full set of quality lab props (theme-flavored)
    populatePropTier(g, theme, propMats, 0.71, shelfIdx, shelfIdx);

    let keyMesh: THREE.Group | null = null;
    if (s.hasKey) {
      keyMesh = new THREE.Group();
      keyMesh.position.set(0, 1.48, 0.05);
      const card = new THREE.Mesh(
        new THREE.BoxGeometry(0.36, 0.23, 0.04),
        new THREE.MeshStandardMaterial({
          color: 0xffe066,
          emissive: 0xffb703,
          emissiveIntensity: 2.2,
          metalness: 0.4,
        })
      );
      const stripe = new THREE.Mesh(
        new THREE.BoxGeometry(0.365, 0.05, 0.045),
        new THREE.MeshBasicMaterial({ color: 0x111111 })
      );
      stripe.position.y = 0.05;
      keyMesh.add(card, stripe);
      g.add(keyMesh);
      // Flanking props on the key tier (key card stays the glowing centrepiece)
      const keyPetri = createPetriStack(theme, propMats);
      keyPetri.position.set(0.46, 1.31, -0.04);
      g.add(keyPetri);
      const keyJar = createSpecimenJar(theme, propMats, shelfIdx + 5);
      keyJar.position.set(-0.46, 1.31, 0.02);
      g.add(keyJar);
    } else {
      // Middle tier: single hero specimen jar (glowing fluid + labeled sample)
      const heroJar = createSpecimenJar(theme, propMats, shelfIdx + 2);
      heroJar.position.set(-0.15 + (shelfIdx % 3) * 0.18, 1.31, 0);
      g.add(heroJar);

      const petri = createPetriStack(theme, propMats);
      petri.position.set(0.42, 1.31, -0.05);
      g.add(petri);
    }

    root.add(g);
    shelves.set(s.id, {
      id: s.id,
      group: g,
      leftDoor,
      rightDoor,
      keyMesh,
      statusLight,
    });
  });

  // =========================================================================
  // UPGRADED HIDING LOCKERS (with louvered vents & hazard stencil)
  // =========================================================================
  const hidingSpots = new Map<string, HidingVisual>();
  const lockerMat = new THREE.MeshStandardMaterial({
    map: metalTex.map,
    bumpMap: metalTex.bumpMap,
    bumpScale: 0.03,
    color: 0x1e424c,
    metalness: 0.62,
    roughness: 0.42,
  });
  const hideSignTex = createSignTexture('2P SAFE CABIN', '#2ed573', 'DUAL HIDEOUT');
  const cabinInteriorMat = new THREE.MeshStandardMaterial({
    map: metalTex.map,
    bumpMap: metalTex.bumpMap,
    bumpScale: 0.038,
    color: 0x3b6370,
    emissive: 0x0a1c22,
    emissiveIntensity: 0.35,
    roughness: 0.46,
    metalness: 0.42,
  });
  const cabinFloorMat = new THREE.MeshStandardMaterial({
    map: floorTex.map,
    bumpMap: floorTex.bumpMap,
    bumpScale: 0.03,
    color: 0x324650,
    metalness: 0.5,
    roughness: 0.55,
  });
  const cabinStripMat = new THREE.MeshBasicMaterial({ color: 0x72f7ca });

  for (const h of layout.hidingSpots) {
    const g = new THREE.Group();
    g.position.set(h.x, 0, h.z);
    g.rotation.y = h.rotY;

    // Spacious 2-person safe cabin (2.06m wide x 1.22m deep) so both players fit comfortably
    // without touching the textured interior wall or door
    const back = new THREE.Mesh(
      new THREE.BoxGeometry(2.06, 2.38, 0.12),
      lockerMat
    );
    back.position.set(0, 1.19, -0.55);
    g.add(back);

    const interiorBack = new THREE.Mesh(
      new THREE.BoxGeometry(1.84, 2.16, 0.04),
      cabinInteriorMat
    );
    interiorBack.position.set(0, 1.16, -0.47);
    g.add(interiorBack);

    // Textured structural ribs inside the cabin back wall so interior has realistic depth
    for (const rx of [-0.62, 0, 0.62]) {
      const rib = new THREE.Mesh(
        new THREE.BoxGeometry(0.06, 2.12, 0.045),
        darkMetalMat
      );
      rib.position.set(rx, 1.16, -0.445);
      g.add(rib);
    }

    const cabinFloor = new THREE.Mesh(
      new THREE.BoxGeometry(1.88, 0.04, 1.06),
      cabinFloorMat
    );
    // Raised 1.5cm above the lab floor plane (bottom face was exactly coplanar -> z-fight)
    cabinFloor.position.set(0, 0.035, 0.04);
    g.add(cabinFloor);

    const sideL = new THREE.Mesh(
      new THREE.BoxGeometry(0.11, 2.38, 1.22),
      lockerMat
    );
    sideL.position.set(-0.975, 1.19, 0.01);
    g.add(sideL);

    const sideR = new THREE.Mesh(
      new THREE.BoxGeometry(0.11, 2.38, 1.22),
      lockerMat
    );
    sideR.position.set(0.975, 1.19, 0.01);
    g.add(sideR);

    const top = new THREE.Mesh(
      new THREE.BoxGeometry(2.06, 0.12, 1.24),
      lockerMat
    );
    top.position.set(0, 2.34, 0.01);
    g.add(top);

    const ceilingStrip = new THREE.Mesh(
      new THREE.BoxGeometry(1.48, 0.04, 0.14),
      cabinStripMat
    );
    ceilingStrip.position.set(0, 2.26, 0.04);
    g.add(ceilingStrip);

    // Interior fit-out (visible when the cabin door swings open):
    // bench seat along the back wall, ceiling vent fan, first-aid box,
    // coat-hook rail and a floor drain.
    const bench = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.09, 0.34), cabinInteriorMat);
    bench.position.set(0, 0.47, -0.26);
    g.add(bench);
    for (const bx of [-0.7, 0.7]) {
      const benchLeg = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.42, 0.28), darkMetalMat);
      benchLeg.position.set(bx, 0.23, -0.26);
      g.add(benchLeg);
    }
    const benchCushion = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.05, 0.3), lockerMat);
    benchCushion.position.set(0, 0.54, -0.26);
    g.add(benchCushion);

    const fanRing = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.022, 10, 24), darkMetalMat);
    fanRing.rotation.x = Math.PI / 2;
    fanRing.position.set(0.55, 2.24, -0.2);
    g.add(fanRing);
    const fanHub = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.04, 12), doorSteelMat);
    fanHub.position.set(0.55, 2.24, -0.2);
    g.add(fanHub);
    for (let fb = 0; fb < 3; fb++) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.008, 0.07), doorSteelMat);
      const fa = (fb / 3) * Math.PI * 2;
      blade.position.set(0.55 + Math.cos(fa) * 0.09, 2.235, -0.2 + Math.sin(fa) * 0.09);
      blade.rotation.y = -fa;
      blade.rotation.z = 0.35;
      g.add(blade);
    }

    const firstAid = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.24, 0.09),
      new THREE.MeshStandardMaterial({ color: 0xe8ecec, roughness: 0.5 })
    );
    firstAid.position.set(-0.72, 1.55, -0.42);
    g.add(firstAid);
    const crossMat = new THREE.MeshBasicMaterial({ color: 0xc0392b });
    const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.15, 0.006), crossMat);
    crossV.position.set(-0.72, 1.55, -0.372);
    g.add(crossV);
    const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.045, 0.006), crossMat);
    crossH.position.set(-0.72, 1.55, -0.372);
    g.add(crossH);

    const hookRail = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.05, 0.03), darkMetalMat);
    hookRail.position.set(0.3, 1.78, -0.43);
    g.add(hookRail);
    for (let hk = 0; hk < 3; hk++) {
      const hook = new THREE.Mesh(new THREE.TorusGeometry(0.035, 0.008, 6, 12, Math.PI), doorSteelMat);
      hook.position.set(-0.1 + hk * 0.4, 1.74, -0.4);
      hook.rotation.x = Math.PI / 2;
      g.add(hook);
    }
    const drain = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.006, 16), darkMetalMat);
    drain.position.set(0.5, 0.058, 0.32);
    g.add(drain);

    // Door mounted cleanly on front face (z = +0.58); swings OUTWARD (negative rotation.y)
    const doorPivot = new THREE.Group();
    doorPivot.position.set(-0.91, 1.17, 0.58);
    const door = new THREE.Mesh(
      new THREE.BoxGeometry(1.82, 2.16, 0.06),
      new THREE.MeshStandardMaterial({
        map: metalTex.map,
        bumpMap: metalTex.bumpMap,
        bumpScale: 0.03,
        color: 0x2b5d69,
        metalness: 0.55,
        roughness: 0.45,
      })
    );
    door.position.set(0.91, 0, 0);
    doorPivot.add(door);

    // Dual louvered observation vent slats (left bay & right bay)
    for (const bayX of [0.51, 1.31]) {
      for (let sIdx = 0; sIdx < 4; sIdx++) {
        const slat = new THREE.Mesh(
          new THREE.BoxGeometry(0.56, 0.05, 0.03),
          darkMetalMat
        );
        slat.position.set(bayX, 0.72 - sIdx * 0.1, 0.038);
        doorPivot.add(slat);
      }
    }

    const handle = new THREE.Mesh(
      new THREE.BoxGeometry(0.06, 0.28, 0.06),
      darkMetalMat
    );
    handle.position.set(1.68, 0, 0.05);
    doorPivot.add(handle);

    // Kick plate + hinge barrels on the door's swing edge
    const kickPlate = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.26, 0.012), darkMetalMat);
    kickPlate.position.set(0.91, -0.88, 0.038);
    doorPivot.add(kickPlate);
    for (const hy of [-0.75, 0, 0.75]) {
      const hinge = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.18, 10), darkMetalMat);
      hinge.position.set(0.03, hy, 0.03);
      doorPivot.add(hinge);
    }

    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(1.18, 0.28),
      new THREE.MeshBasicMaterial({ map: hideSignTex })
    );
    sign.position.set(0.91, 0.18, 0.045);
    doorPivot.add(sign);
    g.add(doorPivot);

    const beaconLight = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.09, 0.09),
      new THREE.MeshBasicMaterial({ color: 0x2ed573 })
    );
    beaconLight.position.set(0, 2.44, 0.56);
    g.add(beaconLight);

    root.add(g);
    hidingSpots.set(h.id, { id: h.id, group: g, doorPivot, beaconLight });
  }

  // =========================================================================
  // UPGRADED EXIT AIRLOCK BLAST DOOR & DUAL BIOMETRIC SCANNERS
  // =========================================================================
  const exitGroup = new THREE.Group();
  exitGroup.position.set(layout.exitPosition.x, 0, layout.exitPosition.z);
  exitGroup.rotation.y = layout.exitFacingRotY;

  const blastDoorTex = createBlastDoorTexture();
  const doorSlabMat = new THREE.MeshStandardMaterial({
    map: blastDoorTex,
    bumpMap: metalTex.bumpMap,
    bumpScale: 0.04,
    metalness: 0.72,
    roughness: 0.34,
  });

  // Top edge kept 4cm below the ceiling plane (z-fight guard with ceiling strips)
  const frameTop = new THREE.Mesh(
    new THREE.BoxGeometry(6.1, 1.04, 0.56),
    wallMat
  );
  frameTop.position.set(0, 3.34, 0);
  exitGroup.add(frameTop);

  // Left & Right bunker flank walls sealing the 6m cell around the 2.8m blast door opening
  for (const side of [-1, 1]) {
    const flank = new THREE.Mesh(
      new THREE.BoxGeometry(1.65, wallHeight, 0.56),
      wallMat
    );
    flank.position.set(side * 2.22, wallHeight / 2, 0);
    exitGroup.add(flank);
  }

  const frameL = new THREE.Mesh(
    new THREE.BoxGeometry(0.42, 3.0, 0.62),
    darkMetalMat
  );
  frameL.position.set(-1.59, 1.5, 0);
  exitGroup.add(frameL);

  const frameR = new THREE.Mesh(
    new THREE.BoxGeometry(0.42, 3.0, 0.62),
    darkMetalMat
  );
  frameR.position.set(1.59, 1.5, 0);
  exitGroup.add(frameR);

  const exitLeftDoor = new THREE.Mesh(
    new THREE.BoxGeometry(1.4, 2.74, 0.2),
    doorSlabMat
  );
  exitLeftDoor.position.set(-0.7, 1.37, 0);
  exitGroup.add(exitLeftDoor);

  const exitRightDoor = new THREE.Mesh(
    new THREE.BoxGeometry(1.4, 2.74, 0.2),
    doorSlabMat
  );
  exitRightDoor.position.set(0.7, 1.37, 0);
  exitGroup.add(exitRightDoor);

  // Door furniture riding on the slabs: centre meeting astragal + hinge barrels
  const astragalL = new THREE.Mesh(new THREE.BoxGeometry(0.07, 2.7, 0.03), darkMetalMat);
  astragalL.position.set(0.68, 0, 0.105);
  exitLeftDoor.add(astragalL);
  const astragalR = new THREE.Mesh(new THREE.BoxGeometry(0.07, 2.7, 0.03), darkMetalMat);
  astragalR.position.set(-0.68, 0, 0.105);
  exitRightDoor.add(astragalR);
  for (const hy of [-1.05, 0, 1.05]) {
    const hingeL = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.32, 12), darkMetalMat);
    hingeL.position.set(-0.72, hy, 0);
    exitLeftDoor.add(hingeL);
    const hingeR = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.32, 12), darkMetalMat);
    hingeR.position.set(0.72, hy, 0);
    exitRightDoor.add(hingeR);
  }

  // Hazard-striped frame uprights + overhead light bar over the doorway
  const hazardTexV = createHazardStripeTexture(theme.wallPalette.hazard, '#14181c', 1);
  hazardTexV.repeat.set(1, 7);
  const hazardMatV = new THREE.MeshStandardMaterial({ map: hazardTexV, roughness: 0.6, metalness: 0.3 });
  for (const fx of [-1.59, 1.59]) {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.44, 2.9, 0.02), hazardMatV);
    strip.position.set(fx, 1.5, 0.32);
    exitGroup.add(strip);
  }
  const lightBarHousing = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.09, 0.1), darkMetalMat);
  lightBarHousing.position.set(0, 2.9, 0.34);
  exitGroup.add(lightBarHousing);
  const lightBar = new THREE.Mesh(
    new THREE.BoxGeometry(1.58, 0.045, 0.05),
    new THREE.MeshBasicMaterial({ color: 0x2ed573 })
  );
  lightBar.position.set(0, 2.878, 0.36);
  exitGroup.add(lightBar);

  // Steel threshold plate with hazard nosing on the lab floor
  const threshold = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.025, 0.7), doorSteelMat);
  threshold.position.set(0, 0.014, 0.55);
  exitGroup.add(threshold);
  const hazardTexH = createHazardStripeTexture(theme.wallPalette.hazard, '#14181c', 7);
  const thresholdEdge = new THREE.Mesh(
    new THREE.BoxGeometry(3.0, 0.028, 0.09),
    new THREE.MeshStandardMaterial({ map: hazardTexH, roughness: 0.55, metalness: 0.3 })
  );
  thresholdEdge.position.set(0, 0.015, 0.885);
  exitGroup.add(thresholdEdge);

  const exitSignBack = new THREE.Mesh(
    new THREE.BoxGeometry(2.58, 0.58, 0.03),
    darkMetalMat
  );
  exitSignBack.position.set(0, 3.04, 0.295);
  exitGroup.add(exitSignBack);

  // Sign plane floats 4cm clear of the backing plate (was 5mm -> z-fighting "exit panel")
  const exitSign = new THREE.Mesh(
    new THREE.PlaneGeometry(2.5, 0.52),
    new THREE.MeshBasicMaterial({
      map: createSignTexture('EXIT AIRLOCK', '#2ed573', theme.exitSignSub),
    })
  );
  exitSign.position.set(0, 3.04, 0.355);
  exitGroup.add(exitSign);

  // Detailed Biometric Scanner Pedestals
  const buildScanner = (lx: number, visible: boolean) => {
    const pedGroup = new THREE.Group();
    pedGroup.position.set(lx, 0, 0.34);
    pedGroup.visible = visible;

    const stand = new THREE.Mesh(
      new THREE.BoxGeometry(0.28, 1.15, 0.24),
      darkMetalMat
    );
    stand.position.y = 0.575;
    pedGroup.add(stand);

    const padMat = new THREE.MeshStandardMaterial({
      color: 0xff4757,
      emissive: 0xff4757,
      emissiveIntensity: 1.2,
    });
    const pad = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.4, 0.12), padMat);
    pad.position.set(0, 1.28, 0.04);
    pad.rotation.x = -0.35;
    pedGroup.add(pad);
    // Scanner display inset on the pad face + status LEDs
    const padScreen = new THREE.Mesh(
      new THREE.PlaneGeometry(0.22, 0.24),
      new THREE.MeshBasicMaterial({ map: monitorTex })
    );
    padScreen.position.set(0, 0.03, 0.062);
    pad.add(padScreen);
    for (let li = 0; li < 3; li++) {
      const ledDot = new THREE.Mesh(
        new THREE.SphereGeometry(0.009, 8, 8),
        new THREE.MeshBasicMaterial({ color: li === 0 ? 0xff4757 : 0x39434d })
      );
      ledDot.position.set(-0.06 + li * 0.06, -0.15, 0.062);
      pad.add(ledDot);
    }
    // Floor base plate + cable from stand rear down into the floor duct
    const basePlate = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.03, 0.38), doorSteelMat);
    basePlate.position.y = 0.015;
    pedGroup.add(basePlate);
    const cableCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 1.1, -0.12),
      new THREE.Vector3(0.05, 0.55, -0.18),
      new THREE.Vector3(0.02, 0.12, -0.22),
      new THREE.Vector3(0, 0.02, -0.3),
    ]);
    pedGroup.add(new THREE.Mesh(new THREE.TubeGeometry(cableCurve, 16, 0.016, 7), darkMetalMat));

    exitGroup.add(pedGroup);
    return pad;
  };

  const pad1 = buildScanner(-1.55, true);
  const pad2 = buildScanner(1.55, !isSinglePlayer);

  const exitBeacon = new THREE.PointLight(0x2ed573, 2.4, 11);
  exitBeacon.position.set(0, 2.65, 1.25);
  exitGroup.add(exitBeacon);
  root.add(exitGroup);

  // =========================================================================
  // CEILING FLUORESCENT LIGHTS + INSTANCED HOUSINGS + 3-LIGHT POOL (90 FPS)
  // =========================================================================
  const lights: LightVisual[] = [];
  const housingGeo = new THREE.BoxGeometry(1.52, 0.08, 0.42);
  const fixtureGeo = new THREE.BoxGeometry(1.38, 0.06, 0.28);

  if (layout.lights.length > 0) {
    const housingInst = new THREE.InstancedMesh(
      housingGeo,
      darkMetalMat,
      layout.lights.length
    );
    layout.lights.forEach((lf, idx) => {
      // Housing top kept below the ceiling plane to avoid coplanar z-fighting
      dummy.position.set(lf.x, wallHeight - 0.075, lf.z);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      housingInst.setMatrixAt(idx, dummy.matrix);

      const tubeMat = new THREE.MeshBasicMaterial({
        color: theme.lightTubeColor,
      });
      const fixture = new THREE.Mesh(fixtureGeo, tubeMat);
      fixture.position.set(lf.x, wallHeight - 0.09, lf.z);
      root.add(fixture);

      lights.push({
        id: lf.id,
        x: lf.x,
        z: lf.z,
        baseIntensity: lf.baseIntensity,
        tubeMat,
      });
    });
    housingInst.instanceMatrix.needsUpdate = true;
    root.add(housingInst);
  }

  // Light pool: the N nearest fixtures get real PointLights each frame.
  // Weak GPUs run 2 instead of 3 — every dynamic light is a per-fragment
  // cost on ALL standard materials in forward rendering, so one fewer light
  // is a ~15% lighting-shader win with a barely-noticeable coverage change
  // (the third-nearest fixture still glows via its emissive tube material).
  const lightPoolSize = getPerfProfile().lowEndGpu ? 2 : 3;
  const lightPool: THREE.PointLight[] = [];
  for (let i = 0; i < lightPoolSize; i++) {
    const pl = new THREE.PointLight(0x9be7ff, 1.7, 14.5, 1.55);
    pl.position.set(0, wallHeight - 0.36, 0);
    root.add(pl);
    lightPool.push(pl);
  }

  // =========================================================================
  // FLOATING AIRBORNE LAB DUST / BIO-SPORES
  // Transparent point sprites cost overdraw — phones get half the count.
  // =========================================================================
  const dustCount = Math.round(440 * getPerfProfile().particleScale);
  const dustPos = new Float32Array(dustCount * 3);
  for (let i = 0; i < dustCount; i++) {
    dustPos[i * 3] = rng() * worldSize;
    dustPos[i * 3 + 1] = 0.25 + rng() * (wallHeight - 0.6);
    dustPos[i * 3 + 2] = rng() * worldSize;
  }
  const dustGeom = new THREE.BufferGeometry();
  dustGeom.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  const dustSprite = createCircleSpriteTexture();
  const dustPoints = new THREE.Points(
    dustGeom,
    new THREE.PointsMaterial({
      color: 0x9bd3de,
      size: 0.045,
      transparent: true,
      opacity: 0.36,
      // Round soft sprites instead of square point quads
      map: dustSprite,
      depthWrite: false,
    })
  );
  root.add(dustPoints);

  // Second, larger & fainter spore layer drifting the opposite way
  const dust2Count = Math.round(160 * getPerfProfile().particleScale);
  const dust2Pos = new Float32Array(dust2Count * 3);
  for (let i = 0; i < dust2Count; i++) {
    dust2Pos[i * 3] = rng() * worldSize;
    dust2Pos[i * 3 + 1] = 0.4 + rng() * (wallHeight - 0.9);
    dust2Pos[i * 3 + 2] = rng() * worldSize;
  }
  const dust2Geom = new THREE.BufferGeometry();
  dust2Geom.setAttribute('position', new THREE.BufferAttribute(dust2Pos, 3));
  const dustPoints2 = new THREE.Points(
    dust2Geom,
    new THREE.PointsMaterial({
      color: theme.specimenTint,
      size: 0.1,
      transparent: true,
      opacity: 0.14,
      map: dustSprite,
      depthWrite: false,
    })
  );
  root.add(dustPoints2);

  const animateProps = (dt: number, nowMs: number) => {
    const t = nowMs * 0.0015;
    for (let i = 0; i < floatingSpecimens.length; i++) {
      const sp = floatingSpecimens[i];
      sp.position.y = 1.35 + Math.sin(t + i * 1.4) * 0.12;
      sp.rotation.y += dt * 0.45;
    }
    // Cryo pod warning beacons pulse while a pod is powered
    podBeaconMats.forEach((m, bi) => {
      m.emissiveIntensity = 0.9 + 0.8 * Math.sin(t * 2.2 + bi * 1.7);
    });
    dustPoints.rotation.y += dt * 0.008;
    dustPoints2.rotation.y -= dt * 0.005;
  };

  const savedExitWallBox = {
    minX: exitWallCX * cellSize,
    maxX: (exitWallCX + 1) * cellSize,
    minZ: exitWallCZ * cellSize,
    maxZ: (exitWallCZ + 1) * cellSize,
    tag: 'wall',
  };

  // Axis-aligned guide rails flanking the staircase & pier so players walk cleanly into the boat
  const makeEscapeRailBox = (rMin: number, rMax: number) => {
    const p1x = layout.exitPosition.x + outDirX * -0.1 + (-outDirZ) * rMin;
    const p1z = layout.exitPosition.z + outDirZ * -0.1 + outDirX * rMin;
    const p2x = layout.exitPosition.x + outDirX * 12.6 + (-outDirZ) * rMax;
    const p2z = layout.exitPosition.z + outDirZ * 12.6 + outDirX * rMax;
    return {
      minX: Math.min(p1x, p2x),
      maxX: Math.max(p1x, p2x),
      minZ: Math.min(p1z, p2z),
      maxZ: Math.max(p1z, p2z),
      tag: 'escape-rail',
    };
  };
  const escapeRails = [
    makeEscapeRailBox(-2.95, -1.42),
    makeEscapeRailBox(1.42, 2.95),
  ];

  const openExitDoorway = () => {
    const idx = layout.colliders.findIndex(
      (b) =>
        b.tag === 'wall' &&
        Math.abs(b.minX - savedExitWallBox.minX) < 0.05 &&
        Math.abs(b.minZ - savedExitWallBox.minZ) < 0.05
    );
    if (idx >= 0) {
      layout.colliders.splice(idx, 1);
    }
    if (!layout.colliders.some((b) => b.tag === 'escape-rail')) {
      layout.colliders.push(escapeRails[0], escapeRails[1]);
    }
  };

  const closeExitDoorway = () => {
    for (let i = layout.colliders.length - 1; i >= 0; i--) {
      if (layout.colliders[i].tag === 'escape-rail') {
        layout.colliders.splice(i, 1);
      }
    }
    const exists = layout.colliders.some(
      (b) =>
        b.tag === 'wall' &&
        Math.abs(b.minX - savedExitWallBox.minX) < 0.05 &&
        Math.abs(b.minZ - savedExitWallBox.minZ) < 0.05
    );
    if (!exists) {
      layout.colliders.push({ ...savedExitWallBox });
    }
  };

  return {
    root,
    cryoPodDoors,
    shelves,
    hidingSpots,
    lights,
    lightPool,
    exitLeftDoor,
    exitRightDoor,
    scannerPads: [pad1, pad2],
    exitBeacon,
    ambientLight,
    openExitDoorway,
    closeExitDoorway,
    animateProps,
  };
}
