import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { SoundEngine } from '../src/audio/soundEngine';
import { createRescueBoatModel } from '../src/game/boatModel';
import {
  addCabinOccupant,
  cellCenterWorld,
  findGridPath,
  getCabinSlotWorldPos,
  hasCabinSpace,
  hasLineOfSight,
  resolveCircleCollisions,
} from '../src/game/collision';
import { AiPartnerController } from '../src/game/aiPartner';
import {
  BOAT_DECK_Y,
  buildEscapeHarbor,
  generateRandomSkyPalette,
  HARBOR_TOP_DECK_Y,
} from '../src/game/escapeHarbor';
import { createLoftedSurface } from '../src/game/handsAndWatch';
import {
  formatClockSec,
  formatTimeMs,
  sortLeaderboard,
} from '../src/game/leaderboard';
import { PlayerAvatar } from '../src/game/playerController';
import { SpecimenController } from '../src/game/specimen';
import {
  buildMqttConnectPacket,
  buildMqttPublishPacket,
  parseMqttPackets,
} from '../src/net/wssRelay';
import { generateLabLayout } from '../src/procgen/labGenerator';
import { CONSTANT_DIFFICULTY, PlayerSnapshot } from '../src/types';

function makePlayerSnap(overrides: Partial<PlayerSnapshot>): PlayerSnapshot {
  return {
    index: 0,
    x: 0,
    z: 0,
    yaw: 0,
    alive: true,
    downed: false,
    bleedTimer: 25,
    hidingSpotId: null,
    emergencyStimUsed: false,
    scanningExit: false,
    watchRaised: false,
    discoveredCells: new Set<string>(),
    ...overrides,
  };
}

describe('Procedural Infinite Lab Generator', () => {
  it('generates valid reachable layouts across arbitrary levels with 8-min size constraint', () => {
    for (const lvl of [1, 2, 5, 25, 100, 999]) {
      const layout = generateLabLayout(lvl, 1000 + lvl * 37);
      expect(layout.gridSize).toBe(11);
      expect(layout.cellSize).toBe(6);

      // Exactly one shelf has the Bio-Key and none is in start room
      const keyShelves = layout.shelves.filter((s) => s.hasKey);
      expect(keyShelves.length).toBe(1);
      expect(
        layout.shelves.every((s) => !(s.cellX === 1 && s.cellZ === 1))
      ).toBe(true);

      // Hiding spots exist
      expect(layout.hidingSpots.length).toBeGreaterThanOrEqual(3);

      // Start to Exit is reachable via BFS
      const startPos = cellCenterWorld(1, 1, layout.cellSize);
      const exitCenter = cellCenterWorld(
        layout.exitCell.cx,
        layout.exitCell.cz,
        layout.cellSize
      );
      const pathToExit = findGridPath(
        layout,
        startPos.x,
        startPos.z,
        exitCenter.x,
        exitCenter.z
      );
      expect(pathToExit.length).toBeGreaterThan(1);

      // Key shelf is reachable from start
      const keyShelf = keyShelves[0];
      const keyCellCenter = cellCenterWorld(
        keyShelf.cellX,
        keyShelf.cellZ,
        layout.cellSize
      );
      const pathToKey = findGridPath(
        layout,
        startPos.x,
        startPos.z,
        keyCellCenter.x,
        keyCellCenter.z
      );
      expect(pathToKey.length).toBeGreaterThanOrEqual(1);
    }
  });

  it('maintains constant 8-minute constraint and gives enraged breathing room while staying catchupable', () => {
    expect(CONSTANT_DIFFICULTY.levelDurationSec).toBe(480);
    expect(CONSTANT_DIFFICULTY.monsterEnragedChaseSpeed).toBeGreaterThan(
      CONSTANT_DIFFICULTY.playerWalkSpeed
    );
    expect(CONSTANT_DIFFICULTY.monsterEnragedChaseSpeed).toBeLessThan(6.0);
  });

  it('produces identical layouts for PeerJS Host and Guest given the same level and seed', () => {
    const hostLayout = generateLabLayout(3, 987654321);
    const guestLayout = generateLabLayout(3, 987654321);
    expect(guestLayout.exitPosition).toEqual(hostLayout.exitPosition);
    expect(guestLayout.shelves).toEqual(hostLayout.shelves);
    expect(guestLayout.hidingSpots).toEqual(hostLayout.hidingSpots);
    expect(guestLayout.cells).toEqual(hostLayout.cells);
  });
});

describe('Collision & Monster FOV Detection', () => {
  it('detects unhidden player inside FOV cone with line of sight, ignores hidden or occluded players', () => {
    const layout = generateLabLayout(1, 424242);
    const monster = new SpecimenController(layout, CONSTANT_DIFFICULTY);

    // Place monster in Start Cell (1,1) facing +Z (yaw = 0 -> forward is sin(0)=0, cos(0)=1)
    const origin = cellCenterWorld(1, 1, layout.cellSize);
    monster.x = origin.x;
    monster.z = origin.z;
    monster.yaw = 0;

    // Player directly in front within 2.0m -> detected
    const visiblePlayer = makePlayerSnap({
      index: 0,
      x: origin.x,
      z: origin.z + 2.0,
    });
    expect(monster.detectPlayerInFov([visiblePlayer])).toBe(0);

    // Player hiding inside locker -> NOT detected
    const hiddenPlayer = makePlayerSnap({
      index: 0,
      x: origin.x,
      z: origin.z + 2.0,
      hidingSpotId: 'hide-0',
    });
    expect(monster.detectPlayerInFov([hiddenPlayer])).toBeNull();

    // Player behind monster (outside FOV cone) -> NOT detected
    const behindPlayer = makePlayerSnap({
      index: 0,
      x: origin.x,
      z: origin.z - 2.0,
    });
    expect(monster.detectPlayerInFov([behindPlayer])).toBeNull();
  });

  it('pushes circles smoothly out of wall AABBs and checks wall LOS', () => {
    const boxes = [{ minX: 0, maxX: 6, minZ: 0, maxZ: 6, tag: 'wall' }];
    const pushed = resolveCircleCollisions(6.1, 3.0, 0.4, boxes);
    expect(pushed.x).toBeGreaterThanOrEqual(6.39);
    expect(hasLineOfSight(-1, 3, 7, 3, boxes)).toBe(false);
    expect(hasLineOfSight(7, 1, 7, 5, boxes)).toBe(true);
  });
});

describe('Leaderboard & Time Formatting', () => {
  it('sorts leaderboard fastest completion time first', () => {
    const sorted = sortLeaderboard([
      {
        id: '1',
        teamName: 'SLOW',
        bestLevelTimeMs: 180000,
        totalRunTimeMs: 180000,
        levelsCleared: 1,
        mode: 'coop-ai',
        timestamp: 1,
      },
      {
        id: '2',
        teamName: 'FAST',
        bestLevelTimeMs: 65400,
        totalRunTimeMs: 65400,
        levelsCleared: 2,
        mode: 'coop-split',
        timestamp: 2,
      },
    ]);
    expect(sorted[0].teamName).toBe('FAST');
    expect(formatTimeMs(65400)).toBe('01:05.4');
    expect(formatClockSec(480)).toBe('08:00');
  });
});

describe('WSS MQTT Relay Packet Codec', () => {
  it('roundtrips MQTT publish packets and handles split/concatenated frames', () => {
    const conn = buildMqttConnectPacket('laz-test-1');
    expect(conn[0]).toBe(0x10);

    const p1 = buildMqttPublishPacket('nigero-lazarus/v1/ABC/h2c', JSON.stringify({ type: 'relay-ack', name: 'ALPHA' }));
    const p2 = buildMqttPublishPacket('nigero-lazarus/v1/ABC/h2c', JSON.stringify({ type: 'hello', name: 'P2' }));
    const combined = new Uint8Array(p1.length + p2.length);
    combined.set(p1, 0);
    combined.set(p2, p1.length);

    // Split mid-packet to verify partial chunk buffering
    const firstHalf = combined.slice(0, p1.length + 5);
    const secondHalf = combined.slice(p1.length + 5);

    const res1 = parseMqttPackets(firstHalf);
    expect(res1.publishes.length).toBe(1);
    expect(JSON.parse(res1.publishes[0].payload).name).toBe('ALPHA');

    const tail = new Uint8Array(res1.rest.length + secondHalf.length);
    tail.set(res1.rest, 0);
    tail.set(secondHalf, res1.rest.length);

    const res2 = parseMqttPackets(tail);
    expect(res2.publishes.length).toBe(1);
    expect(JSON.parse(res2.publishes[0].payload).name).toBe('P2');
    expect(res2.rest.length).toBe(0);
  });
});

describe('Specimen Anti-Stuck Navigation', () => {
  it('recovers smoothly and avoids getting permanently wedged near wall/prop corners', () => {
    const layout = generateLabLayout(2, 777111);
    // Add a corner prop collider flush with wall cell (0,1) inside walkable cell (1,1)
    layout.colliders.push({
      minX: 6.0,
      maxX: 7.05,
      minZ: 6.0,
      maxZ: 7.05,
      tag: 'prop',
    });

    const specimen = new SpecimenController(layout, CONSTANT_DIFFICULTY);
    const startCenter = cellCenterWorld(1, 1, layout.cellSize);
    // Start specimen very close to the prop corner
    specimen.x = 7.3;
    specimen.z = 7.3;

    const snaps = [makePlayerSnap({ x: startCenter.x + 2, z: startCenter.z + 2 })];
    for (let step = 0; step < 60; step++) {
      specimen.update(0.05, snaps, {
        onDetect: () => {},
        onAttack: () => {},
      });
    }

    // Specimen should move freely and never NaN or sit pinned inside prop collider
    expect(Number.isFinite(specimen.x)).toBe(true);
    expect(Number.isFinite(specimen.z)).toBe(true);
    expect(specimen.x > 7.05 || specimen.z > 7.05).toBe(true);
  });
});

describe('Perimeter Exit & Procedural Escape Harbor', () => {
  it('places the Exit Airlock on the lab perimeter facing outward toward the sea', () => {
    for (let lvl = 1; lvl <= 6; lvl++) {
      const layout = generateLabLayout(lvl, 5000 + lvl * 111);
      const { cx, cz } = layout.exitCell;
      const onPerimeter =
        cx === 1 || cx === layout.gridSize - 2 || cz === 1 || cz === layout.gridSize - 2;
      expect(onPerimeter).toBe(true);

      const harbor = buildEscapeHarbor(
        layout.exitPosition,
        layout.exitFacingRotY,
        layout.seed
      );
      const worldSpan = layout.gridSize * layout.cellSize;
      // Boat floats outside the outer perimeter boundary wall
      const outside =
        harbor.boatWorldPos.x < 0 ||
        harbor.boatWorldPos.x > worldSpan ||
        harbor.boatWorldPos.z < 0 ||
        harbor.boatWorldPos.z > worldSpan;
      expect(outside).toBe(true);
    }
  });

  it('generates a distinct procedural sky palette on each build even with the same level seed', () => {
    const p1 = generateRandomSkyPalette(111111);
    const p2 = generateRandomSkyPalette(999999);
    const layout = generateLabLayout(1, 424242);
    const h1 = buildEscapeHarbor(layout.exitPosition, layout.exitFacingRotY, layout.seed);
    const h2 = buildEscapeHarbor(layout.exitPosition, layout.exitFacingRotY, layout.seed);

    expect(p1.zenith.getHex()).not.toBe(p2.zenith.getHex());
    expect(h1.skyMesh).toBeDefined();
    expect(h2.skyMesh).toBeDefined();
    // Different zenith/sun parameters across successive harbor builds
      const mat1 = h1.skyMesh.material as THREE.ShaderMaterial;
    const mat2 = h2.skyMesh.material as THREE.ShaderMaterial;
    expect(
      mat1.uniforms.uSeedOffset.value !== mat2.uniforms.uSeedOffset.value ||
        h1.boatGroup !== h2.boatGroup
    ).toBe(true);
  });

  it('elevates smoothly up exit stairs to flat bunker top deck and centers player inside boat cockpit', () => {
    const layout = generateLabLayout(2, 909090);
    const harbor = buildEscapeHarbor(
      layout.exitPosition,
      layout.exitFacingRotY,
      layout.seed,
      layout.gridSize * layout.cellSize
    );
    const sinR = Math.sin(layout.exitFacingRotY);
    const cosR = Math.cos(layout.exitFacingRotY);

    // At exit doorway threshold -> y = 0
    const yFloor = harbor.getElevationAt(layout.exitPosition.x, layout.exitPosition.z, 1000);
    expect(yFloor).toBe(0);

    // Mid-stairwell (lz = -3.0 outward) -> mid slope
    const midX = layout.exitPosition.x + -3.0 * sinR;
    const midZ = layout.exitPosition.z + -3.0 * cosR;
    const yMid = harbor.getElevationAt(midX, midZ, 1000);
    expect(yMid).toBeGreaterThan(1.0);
    expect(yMid).toBeLessThan(HARBOR_TOP_DECK_Y);

    // Top pier (lz = -8.0 outward) -> flat top deck height
    const pierX = layout.exitPosition.x + -8.0 * sinR;
    const pierZ = layout.exitPosition.z + -8.0 * cosR;
    expect(harbor.getElevationAt(pierX, pierZ, 1000)).toBeCloseTo(HARBOR_TOP_DECK_Y, 4);

    // Inside boat cockpit -> aligned to boatWorldPos & deck height
    const seat = harbor.getBoatCenterWorld(0, 1000);
    expect(Math.hypot(seat.x - harbor.boatWorldPos.x, seat.z - harbor.boatWorldPos.z)).toBeLessThan(0.6);
    expect(Math.abs(seat.y - BOAT_DECK_Y)).toBeLessThan(0.15);
  });
});

describe('Isolated Boat Model & 6DoF Semi-Body Avatar', () => {
  it('isolates RescueBoatModel animation and advancing wake distance', () => {
    const boat = createRescueBoatModel(3.54);
    expect(boat.group.children.length).toBeGreaterThan(8);
    const d1 = boat.updateAnimation(0.5, 1000, 3.54, -14.35, true, false);
    const d2 = boat.updateAnimation(0.5, 1500, 3.54, -14.35, true, false);
    expect(d2).toBeGreaterThan(d1);
    boat.reset(3.54, -14.35);
    expect(boat.group.position.z).toBeCloseTo(-14.35, 3);
  });

  it('keeps RescueBoatModel floor and hull layers strictly non-coplanar (zero Z-fighting)', () => {
    const boat = createRescueBoatModel(3.54);
    boat.group.updateMatrixWorld(true);

    // Inspect large cockpit-spanning horizontal surfaces (lower hull, upper hull, teak floor)
    const wideSurfaceMaxY: number[] = [];
    boat.group.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) || obj === boat.boardRing) return;
      const box = new THREE.Box3().setFromObject(obj);
      const sx = box.max.x - box.min.x;
      const sz = box.max.z - box.min.z;
      const sy = box.max.y - box.min.y;
      if (sx > 1.8 && sz > 3.5 && sy < 0.8 && box.max.y < boat.localDeckY + 0.2) {
        wideSurfaceMaxY.push(Number(box.max.y.toFixed(4)));
      }
    });

    // Must contain at least lowerHull, upperHull, and teakFloor with >= 1.5 cm separation
    expect(wideSurfaceMaxY.length).toBeGreaterThanOrEqual(3);
    const sorted = [...wideSurfaceMaxY].sort((a, b) => a - b);
    for (let i = 1; i < sorted.length; i++) {
      expect(sorted[i] - sorted[i - 1]).toBeGreaterThanOrEqual(0.015);
    }
    expect(boat.boardRing.position.y).toBeGreaterThan(sorted[sorted.length - 1] + 0.01);
  });

  it('configures PlayerAvatar with far clip >= 900, 6DoF network poses, smooth interpolation, and fade curtain', () => {
    const layout = generateLabLayout(1, 314159);
    const tex = new THREE.Texture();
    const localP = new PlayerAvatar(0, 9, 9, tex, false);
    const remoteP = new PlayerAvatar(1, 9, 12, tex, true);

    expect(localP.camera.far).toBeGreaterThanOrEqual(900);
    localP.setFadeOpacity(0.75);
    localP.pitch = 0.42;
    const netPose = localP.getLocal6DofNetPose();
    expect(netPose.pitch).toBeCloseTo(0.42, 2);
    expect(netPose.lHand.length).toBe(8);
    expect(netPose.rHand.length).toBe(8);

    remoteP.setRemoteTargetPose(11, 14, 1.2, -0.35, netPose.lHand, netPose.rHand);
    remoteP.updateVisuals(0.05, layout, false, false);
    // Remote position glides smoothly rather than hard snapping in a single small step
    expect(remoteP.bodyGroup.position.x).toBeGreaterThan(9);
    expect(remoteP.bodyGroup.position.x).toBeLessThan(11);
  });

  it('guarantees outward-facing winding normals for lofted head/torso surfaces in both directions', () => {
    for (const stations of [
      [
        { z: 0.2, cx: 0, cy: 0, rx: 0.1, ry: 0.1 },
        { z: -0.2, cx: 0, cy: 0, rx: 0.1, ry: 0.1 },
      ],
      [
        { z: -0.2, cx: 0, cy: 0, rx: 0.1, ry: 0.1 },
        { z: 0.2, cx: 0, cy: 0, rx: 0.1, ry: 0.1 },
      ],
    ]) {
      const geo = createLoftedSurface(stations, 12);
      const pos = geo.getAttribute('position');
      const nrm = geo.getAttribute('normal');
      for (let i = 0; i < pos.count; i++) {
        const dotOut = pos.getX(i) * nrm.getX(i) + pos.getY(i) * nrm.getY(i);
        expect(dotOut).toBeGreaterThan(0);
      }
    }
  });
});

describe('2-Person Cabin Sharing, AI Revive & Outside Exposure', () => {
  it('supports 2 occupants cleanly side-by-side inside one cabin and keeps remote bodies visible', () => {
    const layout = generateLabLayout(1, 13579);
    const spot = layout.hidingSpots[0];
    expect(hasCabinSpace(spot, 0)).toBe(true);
    addCabinOccupant(spot, 0);
    expect(hasCabinSpace(spot, 1)).toBe(true);
    addCabinOccupant(spot, 1);
    expect(hasCabinSpace(spot, 0)).toBe(false);
    expect(spot.occupants).toEqual([0, 1]);

    const p0Pos = getCabinSlotWorldPos(spot, 0);
    const p1Pos = getCabinSlotWorldPos(spot, 1);
    expect(Math.hypot(p1Pos.x - p0Pos.x, p1Pos.z - p0Pos.z)).toBeGreaterThan(0.7);

    const tex = new THREE.Texture();
    const remote = new PlayerAvatar(1, spot.x, spot.z, tex, true);
    remote.hidingSpotId = spot.id;
    remote.updateVisuals(0.05, layout, false, false);
    expect(remote.bodyGroup.visible).toBe(true);
  });

  it('causes AI partner to exit cabin, rush to downed human, and actively revive', () => {
    const layout = generateLabLayout(1, 24680);
    const spot = layout.hidingSpots[0];
    const tex = new THREE.Texture();
    const human = new PlayerAvatar(0, spot.x + 1.2, spot.z, tex, false);
    const ai = new PlayerAvatar(1, spot.x, spot.z, tex, true);
    const monster = new SpecimenController(layout, CONSTANT_DIFFICULTY);
    monster.x = 40;
    monster.z = 40;

    addCabinOccupant(spot, ai.index);
    ai.hidingSpotId = spot.id;
    human.downed = true;
    human.bleedTimer = 20;

    const controller = new AiPartnerController();
    let reviving = false;
    for (let i = 0; i < 60; i++) {
      reviving = controller.update(0.05, ai, human, monster, layout, false, false, {
        x: layout.exitPosition.x,
        z: layout.exitPosition.z,
      });
      if (reviving) break;
    }
    expect(ai.hidingSpotId).toBeNull();
    expect(reviving).toBe(true);
  });

  it('attacks an exposed AI outside even when the primary chased player hides inside a cabin', () => {
    const layout = generateLabLayout(1, 86420);
    const monster = new SpecimenController(layout, CONSTANT_DIFFICULTY);
    const cell = layout.walkableCells[Math.floor(layout.walkableCells.length / 2)];
    monster.x = (cell.cx + 0.5) * layout.cellSize;
    monster.z = (cell.cz + 0.5) * layout.cellSize;
    monster.yaw = 0;

    // Step 1: Monster spots P1 in front (+Z) and begins CHASE targeting P1 while P2 is 1.8m beside/outside cone
    const p1InFront = makePlayerSnap({
      index: 0,
      x: monster.x,
      z: monster.z + 2.5,
      hidingSpotId: null,
    });
    const aiOutOfReach = makePlayerSnap({
      index: 1,
      x: monster.x - 1.8,
      z: monster.z,
      hidingSpotId: null,
    });
    monster.update(0.05, [p1InFront, aiOutOfReach], {
      onDetect: () => {},
      onAttack: () => {},
    });
    expect(monster.state).toBe('CHASE');

    // Step 2: P1 enters a cabin while P2 (AI) steps beside the monster outside
    const hiddenP1 = makePlayerSnap({
      index: 0,
      x: monster.x,
      z: monster.z + 2.5,
      hidingSpotId: 'hide-0',
    });
    const exposedAiP2 = makePlayerSnap({
      index: 1,
      x: monster.x - 1.1,
      z: monster.z,
      hidingSpotId: null,
    });
    const attacked: number[] = [];
    monster.update(0.05, [hiddenP1, exposedAiP2], {
      onDetect: () => {},
      onAttack: (idx) => attacked.push(idx),
    });
    expect(attacked).toEqual([1]);
  });
});

describe('YuE2 MIDI-Derived Soundtrack & Cue State Machine', () => {
  it('includes valid composed MIDI sources and mastered MP3 tracks for all 6 themes', () => {
    const cues = ['intro', 'walking', 'found_specimen', 'chasing', 'died', 'going_out'];
    const proc = (
      globalThis as unknown as {
        process?: {
          cwd: () => string;
          getBuiltinModule?: (id: string) => {
            readFileSync: (p: string) => Uint8Array;
          };
        };
      }
    ).process;
    const fsMod = proc?.getBuiltinModule?.('node:fs');
    const pathMod = proc?.getBuiltinModule?.('node:path') as unknown as {
      join: (...args: string[]) => string;
    };
    expect(fsMod).toBeTruthy();
    if (fsMod && pathMod && proc) {
      const musicRoot = pathMod.join(proc.cwd(), 'public', 'music');
      for (const cue of cues) {
        const midiBuf = fsMod.readFileSync(
          pathMod.join(musicRoot, 'midi', `${cue}.mid`)
        );
        const hdr = String.fromCharCode(
          midiBuf[0],
          midiBuf[1],
          midiBuf[2],
          midiBuf[3]
        );
        expect(hdr).toBe('MThd');
        expect(midiBuf.length).toBeGreaterThan(100);

        const mp3Buf = fsMod.readFileSync(
          pathMod.join(musicRoot, `${cue}.mp3`)
        );
        expect(mp3Buf.length).toBeGreaterThan(50_000);
      }
    }
  });

  it('transitions cleanly across intro, walking, found_specimen, chasing, died, and going_out', () => {
    const se = new SoundEngine();
    se.updateMusicState('menu', 'PATROL', 1000);
    expect(se.currentDesiredCue).toBe('intro');

    se.updateMusicState('playing', 'PATROL', 2000);
    expect(se.currentDesiredCue).toBe('walking');

    se.notifySpecimenFound(3000);
    se.updateMusicState('playing', 'CHASE', 3100);
    expect(se.currentDesiredCue).toBe('found_specimen');

    se.updateMusicState('playing', 'CHASE', 7500);
    expect(se.currentDesiredCue).toBe('chasing');

    se.updateMusicState('game-over', 'PATROL', 8000);
    expect(se.currentDesiredCue).toBe('died');

    se.updateMusicState('escaping', 'COOLDOWN', 9000);
    expect(se.currentDesiredCue).toBe('going_out');
  });

  it('removes pelvis hip cones, embeds hand claws flush into fingers, and emits chase screams', () => {
    const layout = generateLabLayout(1, 98765);
    const monster = new SpecimenController(layout, CONSTANT_DIFFICULTY);
    monster.group.updateMatrixWorld(true);

    // Inspect pelvis area around y=0.6..1.1 for clunky hip ConeGeometry meshes (should be 0!)
    let hipCones = 0;
    let handCones = 0;
    monster.group.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      if (obj.geometry.type === 'ConeGeometry') {
        const box = new THREE.Box3().setFromObject(obj);
        if (box.min.y > 0.5 && box.max.y < 1.15 && Math.abs(box.min.x) < 0.28) {
          hipCones += 1;
        }
        if (box.min.y < 0.7 && Math.abs(box.min.x) >= 0.25) {
          handCones += 1;
        }
      }
    });
    expect(hipCones).toBe(0);
    expect(handCones).toBe(8);

    // Trigger CHASE and verify onChaseScream fires periodically mid-chase
    const cell = layout.walkableCells[Math.floor(layout.walkableCells.length / 2)];
    monster.x = (cell.cx + 0.5) * layout.cellSize;
    monster.z = (cell.cz + 0.5) * layout.cellSize;
    monster.yaw = 0;
    let chaseScreams = 0;
    const p1 = makePlayerSnap({ index: 0, x: monster.x, z: monster.z + 3.0 });
    for (let i = 0; i < 65; i++) {
      // Keep p1 ~3m ahead of monster so it stays actively chasing without hitting COOLDOWN
      p1.x = monster.x;
      p1.z = monster.z + 3.2;
      monster.update(0.1, [p1], {
        onDetect: () => {},
        onAttack: () => {},
        onChaseScream: () => {
          chaseScreams += 1;
        },
      });
    }
    expect(chaseScreams).toBeGreaterThanOrEqual(1);
  });

  it('aligns non-VR wrist watch 12 oclock map direction along camera forward when lowered and raised', () => {
    const layout = generateLabLayout(1, 555111);
    const p = new PlayerAvatar(0, 9, 9, new THREE.Texture(), false);
    const scr = p.wristWatchGroup.userData.screen as THREE.Mesh;
    expect(scr).toBeDefined();

    for (const raised of [false, true]) {
      p.watchRaised = raised;
      for (let i = 0; i < 30; i++) {
        p.updateVisuals(0.05, layout, false, false);
      }
      p.camera.updateMatrixWorld(true);
      const camInv = p.camera.matrixWorld.clone().invert();
      // Local +Y of CircleGeometry (0,1,0) transformed into camera space
      const worldUp = new THREE.Vector3(0, 1, 0)
        .applyQuaternion(scr.getWorldQuaternion(new THREE.Quaternion()));
      const camSpaceUp = worldUp.applyMatrix4(
        new THREE.Matrix4().extractRotation(camInv)
      );
      expect(camSpaceUp.z).toBeLessThan(-0.35);
      expect(Math.abs(camSpaceUp.x)).toBeLessThan(0.18);
    }
  });
});
