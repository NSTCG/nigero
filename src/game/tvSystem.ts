import * as THREE from 'three';
import { createRng } from '../procgen/labGenerator';
import { LabLayout } from '../types';
import { getPerfProfile } from './quality';
import { LocationTheme } from './themes';
import { pickLevelFragments, StoryFragment } from './storySystem';

/**
 * NIGERO // MEMORY TRIGGER TV NETWORK
 * ---------------------------------------------------------------------------
 * Wall-mounted archive TVs scattered through the sector. Each streams ONE
 * fragmented voice log / project test recording — bits and pieces, never all
 * at once. Walking near powers a TV up (static -> typewriter transcript);
 * interacting replays it. Recovering fragments rebuilds the erased memories.
 */

export interface TvAudioHooks {
  /** short static burst when a TV powers on / fragment advances */
  staticBlip: (volume?: number) => void;
  /** chime when a memory fragment is fully recovered */
  memoryChime: () => void;
}

export interface TvUnit {
  id: string;
  group: THREE.Group;
  fragment: StoryFragment;
  collected: boolean;
  powered: boolean;
  /** internal */
  screenCanvas: HTMLCanvasElement;
  screenCtx: CanvasRenderingContext2D;
  screenTex: THREE.CanvasTexture;
  ledMat: THREE.MeshBasicMaterial;
  state: 'idle' | 'active' | 'done';
  lineIdx: number;
  charCount: number;
  spokenLines: number;
  typeTimer: number;
  redrawTimer: number;
  glitchTimer: number;
  powerGlow: number;
}

export interface TvNetwork {
  group: THREE.Group;
  units: TvUnit[];
  total: number;
  collectedCount: number;
  update: (dt: number, nowMs: number, playerPos: { x: number; z: number }) => void;
  nearestTv: (pos: { x: number; z: number }, maxDist?: number) => TvUnit | null;
  /** Replay / recover the fragment on a TV. Returns true if newly collected. */
  interact: (unit: TvUnit) => boolean;
  disposeSpeech: () => void;
}

const SCREEN_W = 512;
const SCREEN_H = 288;
const TYPE_CPS = 30; // characters per second — "bit by bit"

function makeScreenCanvas(): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
} {
  const canvas = document.createElement('canvas');
  canvas.width = SCREEN_W;
  canvas.height = SCREEN_H;
  return { canvas, ctx: canvas.getContext('2d')! };
}

function drawIdleScreen(unit: TvUnit, nowMs: number, theme: LocationTheme): void {
  const { screenCtx: ctx } = unit;
  ctx.fillStyle = '#04080c';
  ctx.fillRect(0, 0, SCREEN_W, SCREEN_H);

  // Faint dead static
  for (let i = 0; i < 220; i++) {
    ctx.fillStyle = `rgba(160,200,210,${0.02 + Math.random() * 0.05})`;
    ctx.fillRect(
      Math.random() * SCREEN_W,
      Math.random() * SCREEN_H,
      2 + Math.random() * 3,
      1.5
    );
  }

  const blink = Math.floor(nowMs / 700) % 2 === 0;
  ctx.fillStyle = blink ? '#5a7482' : '#31424c';
  ctx.font = 'bold 26px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`${unit.id} // STANDBY`, SCREEN_W / 2, SCREEN_H / 2 - 16);
  ctx.fillStyle = '#3d525e';
  ctx.font = '18px monospace';
  ctx.fillText('APPROACH TO RECEIVE TRANSMISSION', SCREEN_W / 2, SCREEN_H / 2 + 24);

  // Channel number corner
  ctx.fillStyle = theme.wallPalette.accent;
  ctx.globalAlpha = 0.6;
  ctx.font = 'bold 20px monospace';
  ctx.textAlign = 'left';
  ctx.fillText(`CH-${unit.id.slice(-2)}`, 18, 26);
  ctx.globalAlpha = 1;

  // Scanlines
  ctx.fillStyle = 'rgba(255,255,255,0.02)';
  for (let y = 0; y < SCREEN_H; y += 4) ctx.fillRect(0, y, SCREEN_W, 1);
}

function drawActiveScreen(
  unit: TvUnit,
  nowMs: number,
  theme: LocationTheme,
  glitch: boolean
): void {
  const { screenCtx: ctx } = unit;
  const accent = theme.wallPalette.accent;

  ctx.fillStyle = '#050d12';
  ctx.fillRect(0, 0, SCREEN_W, SCREEN_H);

  // Animated static bands
  for (let i = 0; i < 90; i++) {
    ctx.fillStyle = `rgba(140,190,200,${0.015 + Math.random() * 0.035})`;
    ctx.fillRect(
      Math.random() * SCREEN_W,
      Math.random() * SCREEN_H,
      2 + Math.random() * 4,
      1.5
    );
  }

  // Header bar
  ctx.fillStyle = 'rgba(10, 22, 30, 0.92)';
  ctx.fillRect(0, 0, SCREEN_W, 44);
  ctx.fillStyle = accent;
  ctx.fillRect(0, 44, SCREEN_W, 3);

  // REC dot
  const recBlink = Math.floor(nowMs / 500) % 2 === 0;
  ctx.fillStyle = recBlink ? '#ff4757' : '#5c1f26';
  ctx.beginPath();
  ctx.arc(28, 22, 8, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#e8f4f6';
  ctx.font = 'bold 21px monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(`[${unit.fragment.kind}] ${unit.fragment.title}`, 48, 23);

  // Transcript lines (typed bit by bit)
  ctx.font = '19px monospace';
  let y = 78;
  for (let li = 0; li <= unit.lineIdx && li < unit.fragment.lines.length; li++) {
    const full = unit.fragment.lines[li];
    const shown =
      li < unit.lineIdx ? full : full.slice(0, unit.charCount);
    const isCurrent = li === unit.lineIdx;
    ctx.fillStyle = isCurrent ? '#f2fbfc' : '#9db8bf';
    ctx.fillText(`> ${shown}`, 22, y);
    if (isCurrent && Math.floor(nowMs / 380) % 2 === 0) {
      const w = ctx.measureText(`> ${shown}`).width;
      ctx.fillStyle = accent;
      ctx.fillRect(26 + w, y - 10, 10, 20);
    }
    y += 34;
  }

  // Waveform footer
  ctx.strokeStyle = accent;
  ctx.globalAlpha = 0.85;
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let x = 0; x < SCREEN_W; x += 6) {
    const amp =
      Math.sin(x * 0.09 + nowMs * 0.012) * 8 +
      Math.sin(x * 0.23 - nowMs * 0.02) * 5;
    const yy = SCREEN_H - 26 + amp;
    if (x === 0) ctx.moveTo(x, yy);
    else ctx.lineTo(x, yy);
  }
  ctx.stroke();
  ctx.globalAlpha = 1;

  // Fragment progress
  ctx.fillStyle = '#6d8891';
  ctx.font = '15px monospace';
  ctx.textAlign = 'right';
  ctx.fillText(
    unit.collected ? 'FRAGMENT RECOVERED ✓' : 'TRANSMISSION LIVE',
    SCREEN_W - 16,
    SCREEN_H - 8
  );

  // Glitch flash
  if (glitch) {
    ctx.fillStyle = 'rgba(190, 235, 240, 0.10)';
    ctx.fillRect(0, Math.random() * SCREEN_H, SCREEN_W, 6 + Math.random() * 18);
  }

  // Scanlines
  ctx.fillStyle = 'rgba(255,255,255,0.025)';
  for (let sy = 0; sy < SCREEN_H; sy += 4) ctx.fillRect(0, sy, SCREEN_W, 1);
}

function speakLine(text: string): void {
  try {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.rate = 0.97;
    u.pitch = 0.72;
    u.volume = 0.85;
    window.speechSynthesis.speak(u);
  } catch {
    // Speech unavailable — transcripts still carry the story
  }
}

export function buildTvNetwork(
  layout: LabLayout,
  theme: LocationTheme,
  seed: number,
  tvCount: number,
  audio: TvAudioHooks
): TvNetwork {
  const rng = createRng((seed ^ 0x71c9be41) >>> 0);
  const group = new THREE.Group();
  const units: TvUnit[] = [];
  const { gridSize, cellSize } = layout;

  const fragments = pickLevelFragments(seed, Math.min(tvCount, 14));

  // Candidate wall faces: wall cells adjacent to walkable cells
  interface Candidate {
    x: number;
    z: number;
    rotY: number;
  }
  const candidates: Candidate[] = [];
  const dirs = [
    { dx: 1, dz: 0 },
    { dx: -1, dz: 0 },
    { dx: 0, dz: 1 },
    { dx: 0, dz: -1 },
  ];
  for (let z = 0; z < gridSize; z++) {
    for (let x = 0; x < gridSize; x++) {
      if (layout.cells[z][x] !== 'wall') continue;
      for (const d of dirs) {
        const nx = x + d.dx;
        const nz = z + d.dz;
        if (nx < 0 || nz < 0 || nx >= gridSize || nz >= gridSize) continue;
        if (layout.cells[nz][nx] === 'wall') continue;
        candidates.push({
          x: (x + 0.5) * cellSize + d.dx * (cellSize * 0.5 - 0.12),
          z: (z + 0.5) * cellSize + d.dz * (cellSize * 0.5 - 0.12),
          rotY: Math.atan2(-d.dx, -d.dz),
        });
      }
    }
  }

  // Shuffle & filter out spots clashing with shelves / cabins / exit / pods / other TVs
  for (let i = candidates.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
  }

  const frameMat = new THREE.MeshStandardMaterial({
    color: theme.metalTint,
    metalness: 0.75,
    roughness: 0.4,
  });
  const bezelMat = new THREE.MeshStandardMaterial({
    color: 0x0c1216,
    metalness: 0.4,
    roughness: 0.7,
  });
  const bracketMat = new THREE.MeshStandardMaterial({
    color: 0x232c33,
    metalness: 0.7,
    roughness: 0.5,
  });

  const tooClose = (x: number, z: number): boolean => {
    for (const s of layout.shelves) {
      if (Math.hypot(s.x - x, s.z - z) < 2.6) return true;
    }
    for (const h of layout.hidingSpots) {
      if (Math.hypot(h.x - x, h.z - z) < 2.9) return true;
    }
    if (Math.hypot(layout.exitPosition.x - x, layout.exitPosition.z - z) < 3.4) {
      return true;
    }
    for (const p of layout.podPositions) {
      if (Math.hypot(p.x - x, p.z - z) < 3.2) return true;
    }
    for (const u of units) {
      if (Math.hypot(u.group.position.x - x, u.group.position.z - z) < 3.6) {
        return true;
      }
    }
    return false;
  };

  let fi = 0;
  for (const c of candidates) {
    if (units.length >= tvCount || fi >= fragments.length) break;
    if (tooClose(c.x, c.z)) continue;

    const unitGroup = new THREE.Group();
    unitGroup.position.set(c.x, 1.78, c.z);
    unitGroup.rotation.y = c.rotY;

    const frame = new THREE.Mesh(
      new THREE.BoxGeometry(0.98, 0.62, 0.09),
      frameMat
    );
    unitGroup.add(frame);

    const bezel = new THREE.Mesh(
      new THREE.PlaneGeometry(0.9, 0.54),
      bezelMat
    );
    bezel.position.z = 0.047;
    unitGroup.add(bezel);

    const { canvas, ctx } = makeScreenCanvas();
    const screenTex = new THREE.CanvasTexture(canvas);
    screenTex.colorSpace = THREE.SRGBColorSpace;
    const screen = new THREE.Mesh(
      new THREE.PlaneGeometry(0.84, 0.48),
      new THREE.MeshBasicMaterial({ map: screenTex })
    );
    screen.position.z = 0.052;
    unitGroup.add(screen);

    const ledMat = new THREE.MeshBasicMaterial({ color: 0xff4757 });
    const led = new THREE.Mesh(
      new THREE.BoxGeometry(0.035, 0.035, 0.02),
      ledMat
    );
    led.position.set(0.42, -0.26, 0.05);
    unitGroup.add(led);

    const bracket = new THREE.Mesh(
      new THREE.BoxGeometry(0.3, 0.3, 0.12),
      bracketMat
    );
    bracket.position.z = -0.1;
    unitGroup.add(bracket);

    // Archive label plate under the screen
    const labelCanvas = document.createElement('canvas');
    labelCanvas.width = 256;
    labelCanvas.height = 48;
    const lctx = labelCanvas.getContext('2d')!;
    lctx.fillStyle = '#0a1116';
    lctx.fillRect(0, 0, 256, 48);
    lctx.strokeStyle = theme.wallPalette.accent;
    lctx.lineWidth = 3;
    lctx.strokeRect(3, 3, 250, 42);
    lctx.fillStyle = '#b9d2d8';
    lctx.font = 'bold 20px monospace';
    lctx.textAlign = 'center';
    lctx.textBaseline = 'middle';
    lctx.fillText(`VOICE LOG ARCHIVE`, 128, 25);
    const labelTex = new THREE.CanvasTexture(labelCanvas);
    labelTex.colorSpace = THREE.SRGBColorSpace;
    const label = new THREE.Mesh(
      new THREE.PlaneGeometry(0.5, 0.09),
      new THREE.MeshBasicMaterial({ map: labelTex })
    );
    label.position.set(0, -0.38, 0.05);
    unitGroup.add(label);

    const unit: TvUnit = {
      id: `tv-${units.length}`,
      group: unitGroup,
      fragment: fragments[fi++],
      collected: false,
      powered: false,
      screenCanvas: canvas,
      screenCtx: ctx,
      screenTex,
      ledMat,
      state: 'idle',
      lineIdx: 0,
      charCount: 0,
      spokenLines: 0,
      typeTimer: 0,
      redrawTimer: Math.random() * 0.4,
      glitchTimer: 0,
      powerGlow: 0,
    };

    group.add(unitGroup);
    units.push(unit);
  }

  let collectedCount = 0;

  const startFragment = (unit: TvUnit, audio2: TvAudioHooks): void => {
    unit.state = 'active';
    unit.lineIdx = 0;
    unit.charCount = 0;
    unit.spokenLines = 0;
    unit.typeTimer = 0;
    unit.ledMat.color.setHex(0x2ed573);
    audio2.staticBlip(0.5);
  };

  const markCollected = (unit: TvUnit, audio2: TvAudioHooks): void => {
    if (unit.collected) return;
    unit.collected = true;
    collectedCount++;
    unit.ledMat.color.setHex(0xffd166);
    audio2.memoryChime();
  };

  const network: TvNetwork = {
    group,
    units,
    total: units.length,
    get collectedCount() {
      return collectedCount;
    },
    update: (dt, nowMs, playerPos) => {
      // Canvas-screen uploads are expensive on weak GPUs — phones redraw at
      // half rate via the perf profile (active ~7fps, idle ~1fps).
      const redrawScale = getPerfProfile().tvRedrawScale;
      for (const unit of units) {
        const d = Math.hypot(
          unit.group.position.x - playerPos.x,
          unit.group.position.z - playerPos.z
        );

        // Power on when the player is close — the facility "remembers" them
        const shouldPower = d < 4.6;
        if (shouldPower && !unit.powered) {
          unit.powered = true;
          if (unit.state === 'idle') startFragment(unit, audio);
          else unit.state = 'active';
        } else if (!shouldPower && unit.powered) {
          unit.powered = false;
        }

        // Typewriter progression while powered & active
        if (unit.powered && unit.state === 'active') {
          unit.typeTimer += dt;
          const line = unit.fragment.lines[unit.lineIdx] ?? '';
          if (unit.typeTimer >= 1 / TYPE_CPS) {
            unit.typeTimer = 0;
            if (unit.charCount < line.length) {
              unit.charCount++;
              // Speak each completed line as a voice log
              if (unit.charCount === line.length && unit.spokenLines <= unit.lineIdx) {
                speakLine(line);
                unit.spokenLines = unit.lineIdx + 1;
              }
            } else {
              // Line complete -> next line
              if (unit.lineIdx < unit.fragment.lines.length - 1) {
                unit.lineIdx++;
                unit.charCount = 0;
                audio.staticBlip(0.25);
              } else {
                unit.state = 'done';
                markCollected(unit, audio);
              }
            }
          }
        }

        // Occasional glitch flicker on live screens
        unit.glitchTimer -= dt;
        if (unit.glitchTimer <= 0) {
          unit.glitchTimer = unit.powered ? 0.6 + Math.random() * 2.4 : 999;
        }

        // Throttled redraws (active ~14fps, idle ~2fps)
        unit.redrawTimer -= dt;
        if (unit.redrawTimer <= 0) {
          const active = unit.powered && unit.state !== 'idle';
          unit.redrawTimer = active ? 0.07 * redrawScale : 0.5 * redrawScale;
          if (active) {
            drawActiveScreen(
              unit,
              nowMs,
              theme,
              unit.glitchTimer < 0.08 && Math.random() < 0.4
            );
          } else {
            drawIdleScreen(unit, nowMs, theme);
          }
          unit.screenTex.needsUpdate = true;
        }
      }
    },
    nearestTv: (pos, maxDist = 2.9) => {
      let best: TvUnit | null = null;
      let bestD = maxDist;
      for (const unit of units) {
        const d = Math.hypot(
          unit.group.position.x - pos.x,
          unit.group.position.z - pos.z
        );
        if (d < bestD) {
          bestD = d;
          best = unit;
        }
      }
      return best;
    },
    interact: (unit) => {
      const before = unit.collected;
      if (unit.state === 'done' || unit.collected) {
        // Replay from the top
        startFragment(unit, audio);
      } else {
        startFragment(unit, audio);
      }
      // Interacting also force-recovers the fragment currently on screen
      markCollected(unit, audio);
      return !before && unit.collected;
    },
    disposeSpeech: () => {
      try {
        if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
          window.speechSynthesis.cancel();
        }
      } catch {
        // noop
      }
    },
  };

  return network;
}