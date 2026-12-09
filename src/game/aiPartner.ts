import { CONSTANT_DIFFICULTY, HidingSpotData, LabLayout, Vec2 } from '../types';
import {
  addCabinOccupant,
  dist2D,
  findGridPath,
  getCabinExitWorldPos,
  getCabinSlotWorldPos,
  hasCabinSpace,
  hasLineOfSight,
  removeCabinOccupant,
} from './collision';
import { SpecimenController } from './specimen';
import { PlayerAvatar } from './playerController';

/**
 * AI Wingman for "2P Co-op (AI Partner)" mode so 2-player mechanics
 * (dual hand authentication, teammate revive, shared 2-person cabin hiding)
 * work seamlessly on PC, Mobile, and WebXR!
 */
export class AiPartnerController {
  private waypoints: Vec2[] = [];
  private repathTimer = 0;
  private hideCooldown = 0;

  /** Returns true while AI is adjacent to a downed human actively reviving them. */
  public update(
    dt: number,
    ai: PlayerAvatar,
    human: PlayerAvatar,
    monster: SpecimenController,
    layout: LabLayout,
    hasKey: boolean,
    exitDiscovered: boolean,
    pad2World: Vec2
  ): boolean {
    if (!ai.alive || ai.downed) {
      ai.scanningExit = false;
      return false;
    }

    this.repathTimer = Math.max(0, this.repathTimer - dt);
    this.hideCooldown = Math.max(0, this.hideCooldown - dt);

    const monsterDist = dist2D(ai.x, ai.z, monster.x, monster.z);

    // 1. If currently hiding, leave when monster moves away OR urgently to rescue a downed human!
    if (ai.hidingSpotId !== null) {
      const safeToRescue =
        human.downed &&
        human.alive &&
        (monsterDist > 4.2 ||
          monster.state === 'PATROL' ||
          human.bleedTimer <= 10);
      if ((monsterDist > 12.5 && !human.downed) || safeToRescue) {
        const spot = layout.hidingSpots.find((h) => h.id === ai.hidingSpotId);
        if (spot) {
          removeCabinOccupant(spot, ai.index);
          const out = getCabinExitWorldPos(spot, ai.index);
          ai.x = out.x;
          ai.z = out.z;
        }
        ai.hidingSpotId = null;
        this.hideCooldown = safeToRescue ? 6.0 : 3.0;
        this.waypoints = [];
      } else {
        return false;
      }
    }

    // 2. If monster is close & human is standing, duck into a nearby 2-person cabin (preferring human's cabin if close!)
    const shouldHideWithHuman =
      human.hidingSpotId !== null && monsterDist < 12.0;
    if (
      (monsterDist < 8.5 || shouldHideWithHuman) &&
      this.hideCooldown <= 0 &&
      !human.downed
    ) {
      const availableSpots: HidingSpotData[] = layout.hidingSpots.filter(
        (h) =>
          hasCabinSpace(h, ai.index) &&
          dist2D(ai.x, ai.z, h.x, h.z) < (human.hidingSpotId === h.id ? 6.8 : 4.8)
      );
      availableSpots.sort((a, b) => {
        if (a.id === human.hidingSpotId) return -1;
        if (b.id === human.hidingSpotId) return 1;
        return dist2D(ai.x, ai.z, a.x, a.z) - dist2D(ai.x, ai.z, b.x, b.z);
      });
      const freeSpot = availableSpots[0];
      if (freeSpot) {
        addCabinOccupant(freeSpot, ai.index);
        ai.hidingSpotId = freeSpot.id;
        const slot = getCabinSlotWorldPos(freeSpot, ai.index);
        ai.x = slot.x;
        ai.z = slot.z;
        ai.yaw = freeSpot.rotY + Math.PI;
        ai.scanningExit = false;
        return false;
      }
    }

    // 3. Determine goal:
    // Priority A: Rush & Revive downed human!
    // Priority B: Go to Exit Pad 2 when Key is collected & Exit discovered
    // Priority C: Follow human at comfortable spacing
    let goal: Vec2 = { x: human.x, z: human.z };
    let stopDist = 2.4;
    ai.scanningExit = false;

    if (human.downed && human.alive) {
      goal = { x: human.x, z: human.z };
      stopDist = 2.05;
    } else if (hasKey && exitDiscovered) {
      goal = pad2World;
      stopDist = 0.65;
      if (dist2D(ai.x, ai.z, pad2World.x, pad2World.z) < 1.35) {
        ai.scanningExit = true;
      }
    }

    const distToGoal = dist2D(ai.x, ai.z, goal.x, goal.z);
    if (distToGoal <= stopDist) {
      if (human.downed && human.alive) {
        ai.yaw = Math.atan2(-(human.x - ai.x), -(human.z - ai.z));
        ai.scanningExit = true;
        return true;
      }
      return false;
    }

    const speed =
      human.downed && human.alive
        ? CONSTANT_DIFFICULTY.playerWalkSpeed * 1.06
        : CONSTANT_DIFFICULTY.playerWalkSpeed * 0.94;

    // Direct open-corridor approach when close with clear LOS (avoids grid-center detour stalls)
    if (
      distToGoal < 3.4 &&
      hasLineOfSight(ai.x, ai.z, goal.x, goal.z, layout.colliders)
    ) {
      const dx = goal.x - ai.x;
      const dz = goal.z - ai.z;
      ai.yaw = Math.atan2(-dx, -dz);
      ai.move(1, 0, speed, dt, layout);
      return false;
    }

    if (this.repathTimer <= 0 || this.waypoints.length === 0) {
      this.waypoints = findGridPath(layout, ai.x, ai.z, goal.x, goal.z);
      this.repathTimer = 0.45;
    }

    while (this.waypoints.length > 0) {
      const wp = this.waypoints[0];
      if (dist2D(ai.x, ai.z, wp.x, wp.z) < 0.6) {
        this.waypoints.shift();
      } else {
        const dx = wp.x - ai.x;
        const dz = wp.z - ai.z;
        // PlayerAvatar yaw faces -sin(yaw), -cos(yaw)
        ai.yaw = Math.atan2(-dx, -dz);
        ai.move(1, 0, speed, dt, layout);
        break;
      }
    }
    return false;
  }
}
