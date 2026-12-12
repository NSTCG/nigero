import { AABB, HidingSpotData, LabLayout, Vec2 } from '../types';

export const MAX_CABIN_OCCUPANTS = 2;

export function hasCabinSpace(
  spot: HidingSpotData,
  playerIndex?: number
): boolean {
  if (playerIndex !== undefined && spot.occupants.includes(playerIndex)) {
    return false;
  }
  return spot.occupants.length < MAX_CABIN_OCCUPANTS;
}

export function addCabinOccupant(
  spot: HidingSpotData,
  playerIndex: number
): void {
  if (!spot.occupants.includes(playerIndex)) {
    spot.occupants.push(playerIndex);
  }
}

export function removeCabinOccupant(
  spot: HidingSpotData,
  playerIndex: number
): void {
  spot.occupants = spot.occupants.filter((idx) => idx !== playerIndex);
}

/**
 * Computes each player's dedicated bay inside the 2-person hiding cabin
 * so P1 and P2 sit cleanly side by side and remain visible to each other.
 */
export function getCabinSlotWorldPos(
  spot: HidingSpotData,
  playerIndex: number
): Vec2 {
  const localX = playerIndex === 0 ? -0.42 : 0.42;
  const localZ = -0.04;
  const cosR = Math.cos(spot.rotY);
  const sinR = Math.sin(spot.rotY);
  return {
    x: spot.x + localX * cosR + localZ * sinR,
    z: spot.z - localX * sinR + localZ * cosR,
  };
}

/**
 * Computes the corridor exit position just outside a player's cabin bay.
 */
export function getCabinExitWorldPos(
  spot: HidingSpotData,
  playerIndex: number
): Vec2 {
  const localX = playerIndex === 0 ? -0.34 : 0.34;
  const localZ = 1.16;
  const cosR = Math.cos(spot.rotY);
  const sinR = Math.sin(spot.rotY);
  return {
    x: spot.x + localX * cosR + localZ * sinR,
    z: spot.z - localX * sinR + localZ * cosR,
  };
}

export function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function dist2D(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(bx - ax, bz - az);
}

/**
 * Resolves circle vs AABB collisions with smooth wall sliding.
 */
export function resolveCircleCollisions(
  x: number,
  z: number,
  radius: number,
  colliders: AABB[]
): Vec2 {
  let px = x;
  let pz = z;

  for (let pass = 0; pass < 3; pass++) {
    // Early-out: when a pass resolves every overlap, further passes are
    // pure waste — the common case on open floors skips 2/3 of the work.
    let anyHit = false;
    for (let i = 0; i < colliders.length; i++) {
      const box = colliders[i];
      const closestX = clamp(px, box.minX, box.maxX);
      const closestZ = clamp(pz, box.minZ, box.maxZ);
      const dx = px - closestX;
      const dz = pz - closestZ;
      const distSq = dx * dx + dz * dz;

      if (distSq < radius * radius) {
        anyHit = true;
        const dist = Math.sqrt(distSq);
        if (dist > 1e-5) {
          const push = radius - dist;
          px += (dx / dist) * push;
          pz += (dz / dist) * push;
        } else {
          // Center inside AABB: push out along shallowest axis
          const leftPen = px - box.minX;
          const rightPen = box.maxX - px;
          const topPen = pz - box.minZ;
          const bottomPen = box.maxZ - pz;
          const minPen = Math.min(leftPen, rightPen, topPen, bottomPen);
          if (minPen === leftPen) px = box.minX - radius;
          else if (minPen === rightPen) px = box.maxX + radius;
          else if (minPen === topPen) pz = box.minZ - radius;
          else pz = box.maxZ + radius;
        }
      }
    }
    if (!anyHit) break;
  }

  return { x: px, z: pz };
}

/**
 * Ray-AABB segment intersection returning t in [0, 1] if hit, else null.
 */
export function raySegmentAABB(
  ox: number,
  oz: number,
  dx: number,
  dz: number,
  box: AABB
): number | null {
  let tmin = 0;
  let tmax = 1;

  if (Math.abs(dx) < 1e-8) {
    if (ox < box.minX || ox > box.maxX) return null;
  } else {
    const invD = 1 / dx;
    let t1 = (box.minX - ox) * invD;
    let t2 = (box.maxX - ox) * invD;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }

  if (Math.abs(dz) < 1e-8) {
    if (oz < box.minZ || oz > box.maxZ) return null;
  } else {
    const invD = 1 / dz;
    let t1 = (box.minZ - oz) * invD;
    let t2 = (box.maxZ - oz) * invD;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }

  return tmin;
}

/**
 * Casts a ray from (ox, oz) along (dirX, dirZ) up to maxDist against wall colliders.
 * Returns closest hit distance.
 */
export function castRayDistance(
  ox: number,
  oz: number,
  dirX: number,
  dirZ: number,
  maxDist: number,
  colliders: AABB[]
): number {
  let bestT = 1;
  const dx = dirX * maxDist;
  const dz = dirZ * maxDist;

  for (let i = 0; i < colliders.length; i++) {
    const t = raySegmentAABB(ox, oz, dx, dz, colliders[i]);
    if (t !== null && t < bestT) {
      bestT = t;
    }
  }
  return bestT * maxDist;
}

/**
 * True if line segment from A to B is unobstructed by wall colliders.
 */
export function hasLineOfSight(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  colliders: AABB[]
): boolean {
  const dx = bx - ax;
  const dz = bz - az;
  for (let i = 0; i < colliders.length; i++) {
    const box = colliders[i];
    if (box.tag === 'prop') continue; // Low lab tables don't block high sightlines if needed, walls always block
    const t = raySegmentAABB(ax, az, dx, dz, box);
    if (t !== null && t < 0.995) {
      return false;
    }
  }
  return true;
}

export function worldToCell(
  x: number,
  z: number,
  layout: LabLayout
): { cx: number; cz: number } {
  const cx = clamp(Math.floor(x / layout.cellSize), 0, layout.gridSize - 1);
  const cz = clamp(Math.floor(z / layout.cellSize), 0, layout.gridSize - 1);
  return { cx, cz };
}

export function cellCenterWorld(
  cx: number,
  cz: number,
  cellSize: number
): Vec2 {
  return {
    x: (cx + 0.5) * cellSize,
    z: (cz + 0.5) * cellSize,
  };
}

/**
 * Shortest grid path between two world coordinates on walkable cells.
 */
export function findGridPath(
  layout: LabLayout,
  fromX: number,
  fromZ: number,
  toX: number,
  toZ: number
): Vec2[] {
  const start = worldToCell(fromX, fromZ, layout);
  const goal = worldToCell(toX, toZ, layout);

  if (start.cx === goal.cx && start.cz === goal.cz) {
    return [{ x: toX, z: toZ }];
  }

  const N = layout.gridSize;
  const visited = new Uint8Array(N * N);
  const parent = new Int16Array(N * N).fill(-1);
  const queue: number[] = [];

  const sIdx = start.cz * N + start.cx;
  const gIdx = goal.cz * N + goal.cx;

  visited[sIdx] = 1;
  queue.push(sIdx);

  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];

  let found = false;
  let head = 0;
  while (head < queue.length) {
    const curr = queue[head++];
    if (curr === gIdx) {
      found = true;
      break;
    }
    const cx = curr % N;
    const cz = Math.floor(curr / N);

    for (let d = 0; d < dirs.length; d++) {
      const nx = cx + dirs[d][0];
      const nz = cz + dirs[d][1];
      if (nx < 0 || nz < 0 || nx >= N || nz >= N) continue;
      if (layout.cells[nz][nx] === 'wall') continue;
      const nIdx = nz * N + nx;
      if (visited[nIdx]) continue;
      visited[nIdx] = 1;
      parent[nIdx] = curr;
      queue.push(nIdx);
    }
  }

  if (!found) {
    return [{ x: toX, z: toZ }];
  }

  const waypoints: Vec2[] = [];
  let cur = gIdx;
  while (cur !== -1 && cur !== sIdx) {
    const cx = cur % N;
    const cz = Math.floor(cur / N);
    if (cur === gIdx) {
      waypoints.push({ x: toX, z: toZ });
    } else {
      waypoints.push(cellCenterWorld(cx, cz, layout.cellSize));
    }
    cur = parent[cur];
  }
  waypoints.reverse();
  return waypoints;
}
