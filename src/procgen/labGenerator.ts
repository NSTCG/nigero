import {
  AABB,
  CellKind,
  HidingSpotData,
  LabLayout,
  LightFixtureData,
  ShelfData,
  Vec2,
} from '../types';

/** Mulberry32 fast deterministic PRNG */
export function createRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s += 0x6d2b79f5;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const LAB_ROOM_LABELS = [
  'SPECIMEN BAY',
  'BIO-ARCHIVE',
  'QUARANTINE',
  'GENOME LAB',
  'CHEM VAULT',
  'STASIS ANNEX',
  'NEURO WARD',
  'AUTOPSY ROOM',
];

interface WallEdge {
  cx: number;
  cz: number;
  dirX: number; // +1/-1/0 pointing from cell center toward the wall
  dirZ: number;
  rotY: number; // facing INTO the room (away from wall)
}

function getAdjacentWalls(
  cells: CellKind[][],
  cx: number,
  cz: number,
  gridSize: number
): WallEdge[] {
  const dirs: { dx: number; dz: number; rotY: number }[] = [
    { dx: 0, dz: -1, rotY: 0 }, // North wall -> face South (+Z)
    { dx: 0, dz: 1, rotY: Math.PI }, // South wall -> face North (-Z)
    { dx: -1, dz: 0, rotY: Math.PI / 2 }, // West wall -> face East (+X)
    { dx: 1, dz: 0, rotY: -Math.PI / 2 }, // East wall -> face West (-X)
  ];
  const out: WallEdge[] = [];
  for (const d of dirs) {
    const nx = cx + d.dx;
    const nz = cz + d.dz;
    if (nx >= 0 && nz >= 0 && nx < gridSize && nz < gridSize) {
      if (cells[nz][nx] === 'wall') {
        out.push({ cx, cz, dirX: d.dx, dirZ: d.dz, rotY: d.rotY });
      }
    }
  }
  return out;
}

/**
 * Generates a compact, braided procedural bio-lab level guaranteed to be solvable
 * well under the 8-minute time constraint across infinite levels at consistent difficulty.
 * `labels` optionally overrides the room-name set (LOCATION themes re-mean the props).
 */
export function generateLabLayout(
  level: number,
  seed?: number,
  labels?: string[],
  podRoomLabel = 'CRYO POD BAY'
): LabLayout {
  const actualSeed =
    seed ?? ((Date.now() ^ Math.imul(level + 1, 2654435761)) >>> 0);
  const rng = createRng(actualSeed);
  const roomLabelPool =
    labels && labels.length >= 4 ? labels : LAB_ROOM_LABELS;

  const gridSize = 11; // 11x11 grid => 5x5 inner junctions, 6m cell => 66m x 66m total
  const cellSize = 6.0;

  const cells: CellKind[][] = Array.from({ length: gridSize }, () =>
    Array<CellKind>(gridSize).fill('wall')
  );
  const roomNames: (string | null)[][] = Array.from({ length: gridSize }, () =>
    Array<string | null>(gridSize).fill(null)
  );

  // 1. Randomized Depth-First Search maze on odd coordinates (1,3,5,7,9)
  const visited = new Set<string>();
  const stack: { cx: number; cz: number }[] = [{ cx: 1, cz: 1 }];
  cells[1][1] = 'pod-room';
  roomNames[1][1] = podRoomLabel;
  visited.add('1,1');

  const stepDirs = [
    [2, 0],
    [-2, 0],
    [0, 2],
    [0, -2],
  ];

  while (stack.length > 0) {
    const curr = stack[stack.length - 1];
    const neighbors: { nx: number; nz: number; mx: number; mz: number }[] = [];
    for (const [dx, dz] of stepDirs) {
      const nx = curr.cx + dx;
      const nz = curr.cz + dz;
      if (nx > 0 && nz > 0 && nx < gridSize - 1 && nz < gridSize - 1) {
        if (!visited.has(`${nx},${nz}`)) {
          neighbors.push({
            nx,
            nz,
            mx: curr.cx + dx / 2,
            mz: curr.cz + dz / 2,
          });
        }
      }
    }
    if (neighbors.length === 0) {
      stack.pop();
    } else {
      const pick = neighbors[Math.floor(rng() * neighbors.length)];
      visited.add(`${pick.nx},${pick.nz}`);
      cells[pick.mz][pick.mx] = 'corridor';
      cells[pick.nz][pick.nx] = 'corridor';
      stack.push({ cx: pick.nx, cz: pick.nz });
    }
  }

  // 2. Braid the maze (remove ~38% of interior separating walls) to create tactical loops
  // so players can turn corners and flank the monster instead of getting trapped.
  for (let z = 1; z < gridSize - 1; z++) {
    for (let x = 1; x < gridSize - 1; x++) {
      if (cells[z][x] !== 'wall') continue;
      const horizOpen =
        cells[z][x - 1] !== 'wall' &&
        cells[z][x + 1] !== 'wall' &&
        cells[z - 1][x] === 'wall' &&
        cells[z + 1][x] === 'wall';
      const vertOpen =
        cells[z - 1][x] !== 'wall' &&
        cells[z + 1][x] !== 'wall' &&
        cells[z][x - 1] === 'wall' &&
        cells[z][x + 1] === 'wall';
      if ((horizOpen || vertOpen) && rng() < 0.36) {
        cells[z][x] = 'corridor';
      }
    }
  }

  // 3. BFS distances from Cryo Pod Bay (1,1)
  const distMap = new Map<string, number>();
  const bfsQueue: { cx: number; cz: number; d: number }[] = [
    { cx: 1, cz: 1, d: 0 },
  ];
  distMap.set('1,1', 0);

  const walkableCells: { cx: number; cz: number }[] = [];
  let head = 0;
  while (head < bfsQueue.length) {
    const { cx, cz, d } = bfsQueue[head++];
    walkableCells.push({ cx, cz });
    for (const [dx, dz] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const nx = cx + dx;
      const nz = cz + dz;
      if (nx < 0 || nz < 0 || nx >= gridSize || nz >= gridSize) continue;
      if (cells[nz][nx] === 'wall') continue;
      const key = `${nx},${nz}`;
      if (!distMap.has(key)) {
        distMap.set(key, d + 1);
        bfsQueue.push({ cx: nx, cz: nz, d: d + 1 });
      }
    }
  }

  // 4. Pick Exit Room on the outer perimeter (cx=1|9 or cz=1|9) facing OUTWARD
  // so opening the blast doors reveals the outdoor pier, boat, water & procedural sky!
  const getPerimeterWalls = (cx: number, cz: number) =>
    getAdjacentWalls(cells, cx, cz, gridSize).filter(
      (w) =>
        cx + w.dirX === 0 ||
        cx + w.dirX === gridSize - 1 ||
        cz + w.dirZ === 0 ||
        cz + w.dirZ === gridSize - 1
    );

  const exitCandidates = walkableCells
    .filter((c) => {
      const d = distMap.get(`${c.cx},${c.cz}`) ?? 0;
      const pWalls = getPerimeterWalls(c.cx, c.cz);
      return d >= 6 && pWalls.length >= 1 && !(c.cx === 1 && c.cz === 1);
    })
    .sort(
      (a, b) =>
        (distMap.get(`${b.cx},${b.cz}`) ?? 0) -
        (distMap.get(`${a.cx},${a.cz}`) ?? 0)
    );

  const exitCell =
    exitCandidates[Math.floor(rng() * Math.min(4, exitCandidates.length))] ??
    walkableCells.find((c) => getPerimeterWalls(c.cx, c.cz).length >= 1 && !(c.cx === 1 && c.cz === 1)) ??
    walkableCells[walkableCells.length - 1];
  cells[exitCell.cz][exitCell.cx] = 'exit-room';
  roomNames[exitCell.cz][exitCell.cx] = 'EXIT AIRLOCK';

  const exitWalls = getPerimeterWalls(exitCell.cx, exitCell.cz);
  const exitWall = exitWalls[Math.floor(rng() * exitWalls.length)] ?? {
    cx: exitCell.cx,
    cz: exitCell.cz,
    dirX: 1,
    dirZ: 0,
    rotY: -Math.PI / 2,
  };
  const exitCenterX = (exitCell.cx + 0.5) * cellSize;
  const exitCenterZ = (exitCell.cz + 0.5) * cellSize;
  const exitPosition: Vec2 = {
    x: exitCenterX + exitWall.dirX * (cellSize * 0.5 - 0.12),
    z: exitCenterZ + exitWall.dirZ * (cellSize * 0.5 - 0.12),
  };

  // 5. Designate themed Lab Rooms on odd nodes (excluding start and exit)
  let labelIdx = Math.floor(rng() * roomLabelPool.length);
  for (const c of walkableCells) {
    if (c.cx === 1 && c.cz === 1) continue;
    if (c.cx === exitCell.cx && c.cz === exitCell.cz) continue;
    if (c.cx % 2 === 1 && c.cz % 2 === 1 && rng() < 0.72) {
      cells[c.cz][c.cx] = 'lab-room';
      roomNames[c.cz][c.cx] = roomLabelPool[labelIdx % roomLabelPool.length];
      labelIdx++;
    }
  }

  // 6. Place 7 Openable Shelves in distinct rooms (never in start room or exit wall)
  const shelfRoomCandidates = walkableCells.filter((c) => {
    if (c.cx === 1 && c.cz === 1) return false;
    if (c.cx === exitCell.cx && c.cz === exitCell.cz) return false;
    const walls = getAdjacentWalls(cells, c.cx, c.cz, gridSize);
    return walls.length >= 1;
  });

  // Shuffle candidates prioritizing lab-rooms first
  shelfRoomCandidates.sort((a, b) => {
    const aLab = cells[a.cz][a.cx] === 'lab-room' ? 0 : 1;
    const bLab = cells[b.cz][b.cx] === 'lab-room' ? 0 : 1;
    if (aLab !== bLab) return aLab - bLab;
    return rng() - 0.5;
  });

  const targetShelves = Math.min(7, shelfRoomCandidates.length);
  const shelves: ShelfData[] = [];
  const usedWallKeys = new Set<string>();
  usedWallKeys.add(
    `${exitCell.cx},${exitCell.cz},${exitWall.dirX},${exitWall.dirZ}`
  );

  for (let i = 0; i < targetShelves; i++) {
    const c = shelfRoomCandidates[i];
    const walls = getAdjacentWalls(cells, c.cx, c.cz, gridSize);
    const edge = walls[Math.floor(rng() * walls.length)];
    usedWallKeys.add(`${c.cx},${c.cz},${edge.dirX},${edge.dirZ}`);

    const cxWorld = (c.cx + 0.5) * cellSize;
    const czWorld = (c.cz + 0.5) * cellSize;
    shelves.push({
      id: `shelf-${i}`,
      cellX: c.cx,
      cellZ: c.cz,
      x: cxWorld + edge.dirX * (cellSize * 0.5 - 0.52),
      z: czWorld + edge.dirZ * (cellSize * 0.5 - 0.52),
      rotY: edge.rotY,
      hasKey: false,
      opened: false,
      keyTaken: false,
      openProgress: 0,
    });
  }

  // Hide the Bio-Key inside a shelf preferably at distance >= 4 from start
  const keyShelfIndices = shelves
    .map((s, idx) => ({
      idx,
      d: distMap.get(`${s.cellX},${s.cellZ}`) ?? 0,
    }))
    .sort((a, b) => b.d - a.d);
  if (keyShelfIndices.length > 0) {
    const topHalf = Math.max(1, Math.ceil(keyShelfIndices.length * 0.65));
    const chosen = keyShelfIndices[Math.floor(rng() * topHalf)].idx;
    shelves[chosen].hasKey = true;
  }

  // 7. Place 5 Hiding Spots (Lockers/Cabinets) spread across walkable cells
  const hidingCandidates = walkableCells.filter((c) => {
    if (c.cx === 1 && c.cz === 1) return false;
    const walls = getAdjacentWalls(cells, c.cx, c.cz, gridSize).filter(
      (w) => !usedWallKeys.has(`${c.cx},${c.cz},${w.dirX},${w.dirZ}`)
    );
    return walls.length >= 1;
  });
  hidingCandidates.sort(() => rng() - 0.5);

  const hidingSpots: HidingSpotData[] = [];
  for (const c of hidingCandidates) {
    if (hidingSpots.length >= 5) break;
    // Keep hiding spots reasonably spaced
    const tooClose = hidingSpots.some(
      (h) => Math.hypot(h.cellX - c.cx, h.cellZ - c.cz) < 2.2
    );
    if (tooClose) continue;

    const walls = getAdjacentWalls(cells, c.cx, c.cz, gridSize).filter(
      (w) => !usedWallKeys.has(`${c.cx},${c.cz},${w.dirX},${w.dirZ}`)
    );
    if (walls.length === 0) continue;
    const edge = walls[Math.floor(rng() * walls.length)];
    usedWallKeys.add(`${c.cx},${c.cz},${edge.dirX},${edge.dirZ}`);

    const cxWorld = (c.cx + 0.5) * cellSize;
    const czWorld = (c.cz + 0.5) * cellSize;
    hidingSpots.push({
      id: `hide-${hidingSpots.length}`,
      cellX: c.cx,
      cellZ: c.cz,
      x: cxWorld + edge.dirX * (cellSize * 0.5 - 0.62),
      z: czWorld + edge.dirZ * (cellSize * 0.5 - 0.62),
      rotY: edge.rotY,
      occupants: [],
    });
  }

  // 8. Build Wall Colliders + Cryo Pod Colliders
  const colliders: AABB[] = [];
  for (let z = 0; z < gridSize; z++) {
    for (let x = 0; x < gridSize; x++) {
      if (cells[z][x] === 'wall') {
        colliders.push({
          minX: x * cellSize,
          maxX: (x + 1) * cellSize,
          minZ: z * cellSize,
          maxZ: (z + 1) * cellSize,
          tag: 'wall',
        });
      }
    }
  }

  // 9. Cryo Pod positions inside cell (1,1)
  const podCenter = { x: 1.5 * cellSize, z: 1.5 * cellSize };
  const podPositions: [Vec2, Vec2] = [
    { x: podCenter.x - 1.25, z: podCenter.z - 0.6 },
    { x: podCenter.x + 1.25, z: podCenter.z - 0.6 },
  ];

  // 10. Ceiling Light Fixtures on walkable cells (spaced nicely so nearby blinking reads clearly)
  const lights: LightFixtureData[] = [];
  for (const c of walkableCells) {
    if (
      c.cx === 1 && c.cz === 1 ||
      c.cx === exitCell.cx && c.cz === exitCell.cz ||
      cells[c.cz][c.cx] === 'lab-room' ||
      (c.cx + c.cz) % 2 === 0
    ) {
      lights.push({
        id: `light-${c.cx}-${c.cz}`,
        cellX: c.cx,
        cellZ: c.cz,
        x: (c.cx + 0.5) * cellSize,
        z: (c.cz + 0.5) * cellSize,
        baseIntensity: cells[c.cz][c.cx] === 'exit-room' ? 2.1 : 1.7,
      });
    }
  }

  // 11. Monster spawn: far from Cryo Pod Bay (dist >= 7)
  const monsterCandidates = walkableCells
    .filter((c) => (distMap.get(`${c.cx},${c.cz}`) ?? 0) >= 7)
    .sort(() => rng() - 0.5);
  const monsterSpawnCell = monsterCandidates[0] ?? exitCell;

  return {
    seed: actualSeed,
    level,
    gridSize,
    cellSize,
    cells,
    roomNames,
    startCell: { cx: 1, cz: 1 },
    exitCell,
    exitPosition,
    exitFacingRotY: exitWall.rotY,
    podPositions,
    shelves,
    hidingSpots,
    lights,
    colliders,
    walkableCells,
    monsterSpawnCell,
  };
}
