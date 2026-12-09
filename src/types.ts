export type GameMode = 'coop-ai' | 'coop-split' | 'coop-peer' | 'solo';

export type GamePhase =
  | 'menu'
  | 'waking'
  | 'playing'
  | 'escaping'
  | 'paused'
  | 'level-complete'
  | 'game-over';

export type CellKind = 'wall' | 'corridor' | 'pod-room' | 'lab-room' | 'exit-room';

export interface Vec2 {
  x: number;
  z: number;
}

export interface AABB {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  tag?: string;
}

export interface ShelfData {
  id: string;
  cellX: number;
  cellZ: number;
  x: number;
  z: number;
  rotY: number;
  hasKey: boolean;
  opened: boolean;
  keyTaken: boolean;
  openProgress: number; // 0..1 animation
}

export interface HidingSpotData {
  id: string;
  cellX: number;
  cellZ: number;
  x: number;
  z: number;
  rotY: number;
  occupants: number[]; // up to 2 player indices (0 and/or 1)
}

export interface LightFixtureData {
  id: string;
  cellX: number;
  cellZ: number;
  x: number;
  z: number;
  baseIntensity: number;
}

export interface LabLayout {
  seed: number;
  level: number;
  gridSize: number;
  cellSize: number;
  cells: CellKind[][];
  roomNames: (string | null)[][];
  startCell: { cx: number; cz: number };
  exitCell: { cx: number; cz: number };
  exitPosition: Vec2;
  exitFacingRotY: number;
  podPositions: [Vec2, Vec2];
  shelves: ShelfData[];
  hidingSpots: HidingSpotData[];
  lights: LightFixtureData[];
  colliders: AABB[];
  walkableCells: { cx: number; cz: number }[];
  monsterSpawnCell: { cx: number; cz: number };
}

export type MonsterAIState = 'PATROL' | 'INVESTIGATE' | 'CHASE' | 'COOLDOWN';

export interface PlayerSnapshot {
  index: number; // 0 or 1
  x: number;
  z: number;
  yaw: number;
  alive: boolean;
  downed: boolean;
  bleedTimer: number;
  hidingSpotId: string | null;
  emergencyStimUsed: boolean;
  scanningExit: boolean;
  watchRaised: boolean;
  discoveredCells: Set<string>;
}

export interface LeaderboardEntry {
  id: string;
  teamName: string;
  bestLevelTimeMs: number;
  totalRunTimeMs: number;
  levelsCleared: number;
  mode: GameMode;
  timestamp: number;
}

export interface DifficultyConfig {
  levelDurationSec: number;
  monsterBaseSpeed: number;
  monsterEnragedSpeed: number;
  monsterChaseSpeed: number;
  monsterEnragedChaseSpeed: number;
  monsterFovDeg: number;
  monsterVisionRange: number;
  monsterNearFlickerRange: number;
  playerWalkSpeed: number;
  reviveDurationSec: number;
  authDurationSec: number;
  bleedoutDurationSec: number;
}

/**
 * Constant balanced difficulty across all infinite levels as requested:
 * - "8mins max constrain for one level even a dumb person should be able to finish within 8 mins"
 * - "all level have same level of difficulties"
 */
export const CONSTANT_DIFFICULTY: DifficultyConfig = {
  levelDurationSec: 480, // 8:00 max per level
  monsterBaseSpeed: 2.75,
  monsterEnragedSpeed: 3.45,
  monsterChaseSpeed: 4.9,
  monsterEnragedChaseSpeed: 5.72, // Faster than player (5.4) so prolonged chases still catch up, with room to find a hideout
  monsterFovDeg: 80,
  monsterVisionRange: 18.5, // Long hallway sightline for dramatic distant scream & charge
  monsterNearFlickerRange: 15.5,
  playerWalkSpeed: 5.4,
  reviveDurationSec: 2.0,
  authDurationSec: 2.2,
  bleedoutDurationSec: 25.0,
};
