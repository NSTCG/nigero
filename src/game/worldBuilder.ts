import * as THREE from 'three';
import { createRng } from '../procgen/labGenerator';
import { LabLayout } from '../types';
import {
  createBioSpillTexture,
  createBlastDoorTexture,
  createBrushedMetalTextures,
  createCeilingTextures,
  createCircleSpriteTexture,
  createFloorTextures,
  createMonitorTexture,
  createSignTexture,
  createWallTextures,
} from './textures';
import {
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

  for (let z = 0; z < gridSize; z++) {
    for (let x = 0; x < gridSize; x++) {
      const wx = (x + 0.5) * cellSize;
      const wz = (z + 0.5) * cellSize;

      if (layout.cells[z][x] === 'wall') {
        if (x === exitWallCX && z === exitWallCZ) continue; // Portal framed by exitGroup
        if (hasWalkableNeighbor(x, z)) {
          wallTransforms.push(new THREE.Vector3(wx, 0, wz));
        }
      } else {
        if ((x + z) % 2 === 0) {
          pipeTransforms.push(new THREE.Vector3(wx, wallHeight - 0.22, wz - 1.7));
          ductTransforms.push(new THREE.Vector3(wx + 1.8, wallHeight - 0.16, wz));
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
      new THREE.CylinderGeometry(0.08, 0.08, cellSize, 8),
      pipeMat,
      pipeTransforms.length
    );
    pipeTransforms.forEach((p, idx) => {
      dummy.position.copy(p);
      dummy.rotation.set(0, 0, Math.PI / 2);
      dummy.updateMatrix();
      pipeInst.setMatrixAt(idx, dummy.matrix);
    });
    pipeInst.instanceMatrix.needsUpdate = true;
    root.add(pipeInst);
  }

  if (ductTransforms.length > 0) {
    const ductInst = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.55, 0.28, cellSize),
      darkMetalMat,
      ductTransforms.length
    );
    ductTransforms.forEach((p, idx) => {
      dummy.position.copy(p);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      ductInst.setMatrixAt(idx, dummy.matrix);
    });
    ductInst.instanceMatrix.needsUpdate = true;
    root.add(ductInst);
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
  // DETAILED CRYO STASIS PODS (Start Room)
  // =========================================================================
  const cryoPodDoors: THREE.Mesh[] = [];
  const podCount = isSinglePlayer ? 1 : 2;
  const podGlassMat = new THREE.MeshStandardMaterial({
    color: theme.cryoGlow,
    transparent: true,
    opacity: 0.36,
    emissive: theme.tankEmissive,
    emissiveIntensity: 0.75,
    roughness: 0.15,
    metalness: 0.1,
  });

  for (let i = 0; i < 2; i++) {
    const pos = layout.podPositions[i];
    const podGroup = new THREE.Group();
    podGroup.position.set(pos.x, 0, pos.z);

    // Stepped octagonal base plinth
    const plinth = new THREE.Mesh(
      new THREE.CylinderGeometry(0.84, 0.92, 0.22, 8),
      darkMetalMat
    );
    plinth.position.y = 0.11;
    podGroup.add(plinth);

    const upperBase = new THREE.Mesh(
      new THREE.CylinderGeometry(0.62, 0.72, 0.18, 12),
      doorSteelMat
    );
    upperBase.position.y = 0.31;
    podGroup.add(upperBase);

    // Glowing floor cryo ring
    const floorRing = new THREE.Mesh(
      new THREE.RingGeometry(0.86, 0.94, 24),
      new THREE.MeshBasicMaterial({
        color: i < podCount ? theme.cryoGlow : 0x3d4c54,
        side: THREE.DoubleSide,
      })
    );
    floorRing.rotation.x = -Math.PI / 2;
    floorRing.position.y = 0.02;
    podGroup.add(floorRing);

    // Back spine column + coolant tanks
    const backShell = new THREE.Mesh(
      new THREE.CylinderGeometry(
        0.54,
        0.54,
        2.3,
        14,
        1,
        false,
        Math.PI * 0.5,
        Math.PI
      ),
      darkMetalMat
    );
    backShell.position.y = 1.52;
    podGroup.add(backShell);

    for (const side of [-1, 1]) {
      const coolantTank = new THREE.Mesh(
        new THREE.CylinderGeometry(0.11, 0.11, 1.35, 10),
        new THREE.MeshStandardMaterial({
          color: theme.cryoGlow,
          emissive: theme.tankEmissive,
          emissiveIntensity: i < podCount ? 0.9 : 0.15,
          roughness: 0.2,
        })
      );
      coolantTank.position.set(side * 0.44, 1.25, -0.35);
      podGroup.add(coolantTank);
    }

    // Top mechanical crown + status monitor
    const cap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.64, 0.6, 0.28, 14),
      darkMetalMat
    );
    cap.position.y = 2.75;
    podGroup.add(cap);

    const podScreen = new THREE.Mesh(
      new THREE.PlaneGeometry(0.45, 0.26),
      new THREE.MeshBasicMaterial({ map: monitorTex })
    );
    // Pushed clear of the crown cylinder surface (was intersecting it)
    podScreen.position.set(0, 2.75, 0.665);
    podGroup.add(podScreen);

    // Animated Cryo Glass Capsule Door
    const doorGlass = new THREE.Mesh(
      new THREE.CylinderGeometry(
        0.49,
        0.49,
        2.18,
        14,
        1,
        false,
        -Math.PI * 0.48,
        Math.PI * 0.96
      ),
      podGlassMat
    );
    doorGlass.position.y = 1.48;
    podGroup.add(doorGlass);
    cryoPodDoors.push(doorGlass);

    if (i < podCount) {
      podGlassMat.emissiveIntensity = 0.95;
    }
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
            new THREE.CylinderGeometry(0.46, 0.52, 0.42, 12),
            darkMetalMat
          );
          ped.position.y = 0.21;
          tank.add(ped);

          const glass = new THREE.Mesh(
            new THREE.CylinderGeometry(0.38, 0.38, 1.85, 16),
            tankLiquidMat
          );
          glass.position.y = 1.34;
          tank.add(glass);

          const topCap = new THREE.Mesh(
            new THREE.CylinderGeometry(0.44, 0.42, 0.25, 12),
            darkMetalMat
          );
          topCap.position.y = 2.38;
          tank.add(topCap);

          const spec = new THREE.Group();
          spec.position.y = 1.35;
          const body = new THREE.Mesh(
            new THREE.DodecahedronGeometry(0.17, 1),
            specimenMat
          );
          body.scale.set(0.85, 1.4, 0.85);
          spec.add(body);
          for (let t = 0; t < 3; t++) {
            const tendril = new THREE.Mesh(
              new THREE.CylinderGeometry(0.025, 0.01, 0.4, 5),
              specimenMat
            );
            tendril.position.set((t - 1) * 0.08, -0.28, 0.03);
            tendril.rotation.z = (t - 1) * 0.22;
            spec.add(tendril);
          }
          tank.add(spec);
          floatingSpecimens.push(spec);

          root.add(tank);
          layout.colliders.push({
            minX: tx - 0.52,
            maxX: tx + 0.52,
            minZ: tz - 0.52,
            maxZ: tz + 0.52,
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
          desk.add(monCase);

          const tray = new THREE.Mesh(
            new THREE.BoxGeometry(0.42, 0.03, 0.28),
            doorSteelMat
          );
          tray.position.set(0.32, 0.895, 0.06);
          desk.add(tray);

          // STORY-GRADE DESK PROPS: jars, beakers, syringes & tube racks
          // replace the old flat vial cylinders (proper meshes + PBR shading)
          populateDeskProps(desk, theme, propMats, deskCount);
          deskCount++;

          root.add(desk);
          const halfW = edge.dx === 0 ? 0.76 : 0.42;
          const halfD = edge.dz === 0 ? 0.76 : 0.42;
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
    }

    const bottom = new THREE.Mesh(
      new THREE.BoxGeometry(1.56, 0.14, 0.74),
      darkMetalMat
    );
    bottom.position.set(0, 0.07, 0);
    g.add(bottom);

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
      return door;
    };

    const leftDoor = makeDoor(true);
    const rightDoor = makeDoor(false);
    g.add(leftDoor, rightDoor);

    const statusLight = new THREE.Mesh(
      new THREE.BoxGeometry(0.28, 0.09, 0.09),
      new THREE.MeshBasicMaterial({ color: 0xffa502 })
    );
    statusLight.position.set(0, 2.13, 0.34);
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

  const lightPool: THREE.PointLight[] = [];
  for (let i = 0; i < 3; i++) {
    const pl = new THREE.PointLight(0x9be7ff, 1.7, 14.5, 1.55);
    pl.position.set(0, wallHeight - 0.36, 0);
    root.add(pl);
    lightPool.push(pl);
  }

  // =========================================================================
  // FLOATING AIRBORNE LAB DUST / BIO-SPORES
  // =========================================================================
  const dustCount = 220;
  const dustPos = new Float32Array(dustCount * 3);
  for (let i = 0; i < dustCount; i++) {
    dustPos[i * 3] = rng() * worldSize;
    dustPos[i * 3 + 1] = 0.25 + rng() * (wallHeight - 0.6);
    dustPos[i * 3 + 2] = rng() * worldSize;
  }
  const dustGeom = new THREE.BufferGeometry();
  dustGeom.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  const dustPoints = new THREE.Points(
    dustGeom,
    new THREE.PointsMaterial({
      color: 0x9bd3de,
      size: 0.045,
      transparent: true,
      opacity: 0.36,
      // Round soft sprites instead of square point quads
      map: createCircleSpriteTexture(),
      depthWrite: false,
    })
  );
  root.add(dustPoints);

  const animateProps = (dt: number, nowMs: number) => {
    const t = nowMs * 0.0015;
    for (let i = 0; i < floatingSpecimens.length; i++) {
      const sp = floatingSpecimens[i];
      sp.position.y = 1.35 + Math.sin(t + i * 1.4) * 0.12;
      sp.rotation.y += dt * 0.45;
    }
    dustPoints.rotation.y += dt * 0.008;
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
