import * as THREE from 'three';
import { getPerfProfile } from './quality';
import { ThemePalette } from './themes';

export interface PbrTextureSet {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

export type WallPattern = 'panel' | 'strata' | 'hex' | 'circuit' | 'riveted';
export type FloorPattern = 'tile' | 'plate' | 'fracture';

/** Neutral fallback palettes keep every call-site backward compatible. */
const DEFAULT_WALL_PALETTE: ThemePalette = {
  base: '#28343e',
  secondary: '#1c262e',
  seam: '#0e1419',
  accent: '#39e5c6',
  stain: '#541c10',
  hazard: '#b9831a',
};

const DEFAULT_FLOOR_PALETTE: ThemePalette = {
  base: '#18222a',
  secondary: '#10181f',
  seam: '#090e12',
  accent: '#334654',
  stain: '#411612',
  hazard: '#b9831a',
};

const DEFAULT_CEIL_PALETTE: ThemePalette = {
  base: '#0f161c',
  secondary: '#0b1014',
  seam: '#060a0d',
  accent: '#2a3844',
  stain: '#101820',
  hazard: '#b9831a',
};

function finalizeTex(
  canvas: HTMLCanvasElement,
  repeatX = 1,
  repeatY = 1,
  srgb = true
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  // Anisotropic filtering keeps grazing-angle floors/walls crisp. Desktop
  // gets the full 16 taps; phones drop to 4 (sampling cost on weak GPUs).
  tex.anisotropy = getPerfProfile().anisotropy;
  return tex;
}

/**
 * Canvas resolution for the big PBR sets (floor / wall / ceiling).
 * Desktop paints 1024² via a 2x transform over 512-space coordinates;
 * phones halve to 512² through the perf profile — texture memory bandwidth
 * and mipmap upload cost matter a lot on tiled mobile GPUs. All painting
 * code stays in 512-space, so only the scale factor changes.
 */
function bigTexSize(): { size: number; drawScale: number } {
  const size = Math.max(256, Math.round(1024 * getPerfProfile().textureScale));
  return { size, drawScale: size / 512 };
}

/** True when a canvas backend exists (browsers / XR webviews, not node tests). */
export function hasCanvasBackend(): boolean {
  return typeof document !== 'undefined';
}

function makeCanvas(size: number): {
  col: HTMLCanvasElement;
  bump: HTMLCanvasElement;
  rough: HTMLCanvasElement;
  cCtx: CanvasRenderingContext2D;
  bCtx: CanvasRenderingContext2D;
  rCtx: CanvasRenderingContext2D;
} {
  const col = document.createElement('canvas');
  const bump = document.createElement('canvas');
  const rough = document.createElement('canvas');
  col.width = bump.width = rough.width = size;
  col.height = bump.height = rough.height = size;
  return {
    col,
    bump,
    rough,
    cCtx: col.getContext('2d')!,
    bCtx: bump.getContext('2d')!,
    rCtx: rough.getContext('2d')!,
  };
}

function grainPass(
  cCtx: CanvasRenderingContext2D,
  bCtx: CanvasRenderingContext2D,
  size: number,
  count: number
): void {
  for (let i = 0; i < count; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const w = 1 + Math.random() * 3;
    cCtx.fillStyle =
      Math.random() > 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.08)';
    cCtx.fillRect(x, y, w, w);
    bCtx.fillStyle =
      Math.random() > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)';
    bCtx.fillRect(x, y, w, w);
  }
}

/**
 * 512x512 Industrial floor PBR set — palette & pattern driven so each
 * LOCATION re-skins the ground procedurally (tiles / bolted plates / fractures).
 */
export function createFloorTextures(
  repeat: number,
  palette: ThemePalette = DEFAULT_FLOOR_PALETTE,
  pattern: FloorPattern = 'tile'
): PbrTextureSet {
  // PBR canvas painted in 512-space via a scale transform: desktop renders
  // 1024², phones drop to 512² (see bigTexSize) with zero coordinate churn.
  const { size, drawScale } = bigTexSize();
  const { col, bump, rough, cCtx, bCtx, rCtx } = makeCanvas(size);
  cCtx.scale(drawScale, drawScale);
  bCtx.scale(drawScale, drawScale);
  rCtx.scale(drawScale, drawScale);

  cCtx.fillStyle = palette.base;
  cCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#c8c8c8';
  rCtx.fillRect(0, 0, size, size);

  grainPass(cCtx, bCtx, 512, 6500);

  const step = pattern === 'plate' ? 256 : 128;
  for (let ty = 0; ty < size; ty += step) {
    for (let tx = 0; tx < size; tx += step) {
      cCtx.fillStyle =
        (tx / step + ty / step) % 2 === 0
          ? 'rgba(255,255,255,0.018)'
          : 'rgba(0,0,0,0.04)';
      cCtx.fillRect(tx + 2, ty + 2, step - 4, step - 4);

      cCtx.strokeStyle = palette.seam;
      cCtx.lineWidth = 4;
      cCtx.strokeRect(tx, ty, step, step);
      bCtx.strokeStyle = '#202020';
      bCtx.lineWidth = 4;
      bCtx.strokeRect(tx, ty, step, step);

      bCtx.strokeStyle = '#a8a8a8';
      bCtx.lineWidth = 1;
      bCtx.strokeRect(tx + 3, ty + 3, step - 6, step - 6);

      // Corner bolts (density varies with pattern)
      const bolts =
        pattern === 'plate'
          ? [
              [tx + 14, ty + 14],
              [tx + step / 2, ty + 14],
              [tx + step - 14, ty + 14],
              [tx + 14, ty + step - 14],
              [tx + step / 2, ty + step - 14],
              [tx + step - 14, ty + step - 14],
            ]
          : [
              [tx + 10, ty + 10],
              [tx + step - 10, ty + 10],
              [tx + 10, ty + step - 10],
              [tx + step - 10, ty + step - 10],
            ];
      for (const [bx, by] of bolts) {
        cCtx.fillStyle = palette.accent;
        cCtx.beginPath();
        cCtx.arc(bx, by, 2.5, 0, Math.PI * 2);
        cCtx.fill();
        bCtx.fillStyle = '#dcdcdc';
        bCtx.beginPath();
        bCtx.arc(bx, by, 2.5, 0, Math.PI * 2);
        bCtx.fill();
        rCtx.fillStyle = '#555555';
        rCtx.beginPath();
        rCtx.arc(bx, by, 2.5, 0, Math.PI * 2);
        rCtx.fill();
      }
    }
  }

  if (pattern === 'fracture') {
    // Jagged stress fractures spreading across plates
    for (let f = 0; f < 7; f++) {
      let fx = Math.random() * size;
      let fy = Math.random() * size;
      cCtx.strokeStyle = 'rgba(0,0,0,0.5)';
      cCtx.lineWidth = 2;
      bCtx.strokeStyle = '#151515';
      bCtx.lineWidth = 3;
      cCtx.beginPath();
      bCtx.beginPath();
      cCtx.moveTo(fx, fy);
      bCtx.moveTo(fx, fy);
      for (let s = 0; s < 9; s++) {
        fx += (Math.random() - 0.5) * 70;
        fy += (Math.random() - 0.5) * 70;
        cCtx.lineTo(fx, fy);
        bCtx.lineTo(fx, fy);
      }
      cCtx.stroke();
      bCtx.stroke();
    }
  }

  // Central drainage grate in one tile
  cCtx.fillStyle = palette.secondary;
  cCtx.fillRect(148, 148, 88, 88);
  bCtx.fillStyle = '#303030';
  bCtx.fillRect(148, 148, 88, 88);
  for (let g = 156; g < 232; g += 10) {
    cCtx.fillStyle = palette.accent;
    cCtx.fillRect(154, g, 76, 5);
    bCtx.fillStyle = '#c0c0c0';
    bCtx.fillRect(154, g, 76, 5);
  }

  // Grime & glossy damp patches tinted by location stain color
  for (let i = 0; i < 16; i++) {
    const px = Math.random() * size;
    const py = Math.random() * size;
    const rad = 18 + Math.random() * 44;
    const grad = cCtx.createRadialGradient(px, py, 2, px, py, rad);
    grad.addColorStop(
      0,
      i % 4 === 0 ? `${palette.stain}58` : 'rgba(6, 10, 12, 0.32)'
    );
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    cCtx.fillStyle = grad;
    cCtx.beginPath();
    cCtx.arc(px, py, rad, 0, Math.PI * 2);
    cCtx.fill();

    const rGrad = rCtx.createRadialGradient(px, py, 2, px, py, rad);
    rGrad.addColorStop(0, 'rgba(45, 45, 45, 0.85)');
    rGrad.addColorStop(1, 'rgba(200, 200, 200, 0)');
    rCtx.fillStyle = rGrad;
    rCtx.beginPath();
    rCtx.arc(px, py, rad, 0, Math.PI * 2);
    rCtx.fill();
  }

  // AAA wear pass: dragged-equipment scratches, scuff arcs & polished traffic lanes
  for (let i = 0; i < 90; i++) {
    const sx = Math.random() * 512;
    const sy = Math.random() * 512;
    const len = 14 + Math.random() * 90;
    const ang = Math.random() * Math.PI * 2;
    const ex = sx + Math.cos(ang) * len;
    const ey = sy + Math.sin(ang) * len;
    const light = Math.random() > 0.45;
    cCtx.strokeStyle = light ? 'rgba(210,225,235,0.10)' : 'rgba(0,0,0,0.20)';
    cCtx.lineWidth = 1 + Math.random() * 1.6;
    cCtx.beginPath();
    cCtx.moveTo(sx, sy);
    cCtx.lineTo(ex, ey);
    cCtx.stroke();
    bCtx.strokeStyle = light ? 'rgba(200,200,200,0.25)' : 'rgba(30,30,30,0.3)';
    bCtx.lineWidth = 1.4;
    bCtx.beginPath();
    bCtx.moveTo(sx, sy);
    bCtx.lineTo(ex, ey);
    bCtx.stroke();
  }
  for (let i = 0; i < 26; i++) {
    const sx = Math.random() * 512;
    const sy = Math.random() * 512;
    const rad = 8 + Math.random() * 30;
    cCtx.strokeStyle = 'rgba(8,12,14,0.18)';
    cCtx.lineWidth = 2 + Math.random() * 3;
    cCtx.beginPath();
    cCtx.arc(sx, sy, rad, Math.random() * 3, Math.random() * 3 + 1.6);
    cCtx.stroke();
  }
  // Polished walkway sheen band (smoother = darker in roughness map)
  const lane = rCtx.createLinearGradient(0, 150, 0, 362);
  lane.addColorStop(0, 'rgba(70,70,70,0)');
  lane.addColorStop(0.5, 'rgba(70,70,70,0.55)');
  lane.addColorStop(1, 'rgba(70,70,70,0)');
  rCtx.fillStyle = lane;
  rCtx.fillRect(0, 150, 512, 212);
  const laneCol = cCtx.createLinearGradient(0, 150, 0, 362);
  laneCol.addColorStop(0, 'rgba(255,255,255,0)');
  laneCol.addColorStop(0.5, 'rgba(255,255,255,0.045)');
  laneCol.addColorStop(1, 'rgba(255,255,255,0)');
  cCtx.fillStyle = laneCol;
  cCtx.fillRect(0, 150, 512, 212);

  return {
    map: finalizeTex(col, repeat, repeat, true),
    bumpMap: finalizeTex(bump, repeat, repeat, false),
    roughnessMap: finalizeTex(rough, repeat, repeat, false),
  };
}

/**
 * 512x512 wall PBR set — five procedural pattern variants (panel / strata /
 * hex / circuit / riveted) so every LOCATION reads visually distinct.
 */
export function createWallTextures(
  palette: ThemePalette = DEFAULT_WALL_PALETTE,
  pattern: WallPattern = 'panel'
): PbrTextureSet {
  // PBR canvas painted in 512-space via a scale transform: desktop renders
  // 1024², phones drop to 512² (see bigTexSize) with zero coordinate churn.
  const { size, drawScale } = bigTexSize();
  const { col, bump, rough, cCtx, bCtx, rCtx } = makeCanvas(size);
  cCtx.scale(drawScale, drawScale);
  bCtx.scale(drawScale, drawScale);
  rCtx.scale(drawScale, drawScale);

  cCtx.fillStyle = palette.base;
  cCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#b8b8b8';
  rCtx.fillRect(0, 0, size, size);

  // Lower reinforced wainscot (bottom 36%)
  cCtx.fillStyle = palette.secondary;
  cCtx.fillRect(0, 325, size, 187);
  bCtx.fillStyle = '#9e9e9e';
  bCtx.fillRect(0, 325, size, 187);
  rCtx.fillStyle = '#7c7c7c';
  rCtx.fillRect(0, 325, size, 187);

  // Diagonal hazard stripe band
  const bandY = 448;
  const bandH = 32;
  cCtx.save();
  cCtx.beginPath();
  cCtx.rect(0, bandY, size, bandH);
  cCtx.clip();
  cCtx.fillStyle = palette.seam;
  cCtx.fillRect(0, bandY, size, bandH);
  cCtx.fillStyle = palette.hazard;
  for (let sx = -64; sx < size + 64; sx += 36) {
    cCtx.beginPath();
    cCtx.moveTo(sx, bandY + bandH);
    cCtx.lineTo(sx + 18, bandY + bandH);
    cCtx.lineTo(sx + 38, bandY);
    cCtx.lineTo(sx + 20, bandY);
    cCtx.closePath();
    cCtx.fill();
  }
  cCtx.restore();

  // Horizontal rails & vertical seams (spacing varies per pattern)
  const railYs =
    pattern === 'strata'
      ? [42, 108, 176, 244, 312, 446, 480]
      : pattern === 'riveted'
        ? [60, 150, 240, 322, 446, 480]
        : [60, 322, 446, 480];
  for (const ry of railYs) {
    cCtx.fillStyle = palette.seam;
    cCtx.fillRect(0, ry, size, 5);
    bCtx.fillStyle = '#252525';
    bCtx.fillRect(0, ry, size, 5);
  }
  const seamStep = pattern === 'circuit' ? 64 : 128;
  for (let px = 0; px < size; px += seamStep) {
    cCtx.fillStyle = palette.seam;
    cCtx.fillRect(px, 0, 4, size);
    bCtx.fillStyle = '#282828';
    bCtx.fillRect(px, 0, 4, size);

    for (let py = 82; py < 430; py += pattern === 'riveted' ? 32 : 48) {
      cCtx.fillStyle = palette.accent;
      cCtx.globalAlpha = 0.55;
      cCtx.fillRect(px + 9, py, 4, 4);
      cCtx.globalAlpha = 1;
      bCtx.fillStyle = '#e5e5e5';
      bCtx.fillRect(px + 9, py, 4, 4);
    }
  }

  // Pattern-specific decorative pass
  if (pattern === 'strata') {
    // Sedimentary / frozen strata bands with tonal drift
    for (let i = 0; i < 9; i++) {
      const y = 20 + i * 34 + Math.random() * 10;
      cCtx.fillStyle =
        i % 2 === 0 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.09)';
      cCtx.fillRect(0, y, size, 14 + Math.random() * 10);
    }
  } else if (pattern === 'hex') {
    // Hexagonal bolt clusters
    for (let hy = 60; hy < 320; hy += 90) {
      for (let hx = 40; hx < size; hx += 104) {
        const ox = (hy / 90) % 2 === 0 ? 0 : 52;
        cCtx.strokeStyle = palette.accent;
        cCtx.globalAlpha = 0.4;
        cCtx.lineWidth = 2;
        cCtx.beginPath();
        for (let a = 0; a < 6; a++) {
          const ang = (a / 6) * Math.PI * 2;
          const px = hx + ox + Math.cos(ang) * 20;
          const py = hy + Math.sin(ang) * 20;
          if (a === 0) cCtx.moveTo(px, py);
          else cCtx.lineTo(px, py);
        }
        cCtx.closePath();
        cCtx.stroke();
        cCtx.globalAlpha = 1;
      }
    }
  } else if (pattern === 'circuit') {
    // Glowing circuit traces
    cCtx.strokeStyle = palette.accent;
    cCtx.lineWidth = 2;
    cCtx.globalAlpha = 0.5;
    for (let i = 0; i < 10; i++) {
      let cx = Math.random() * size;
      let cy = 30 + Math.random() * 280;
      cCtx.beginPath();
      cCtx.moveTo(cx, cy);
      for (let s = 0; s < 4; s++) {
        if (s % 2 === 0) cx += 30 + Math.random() * 60;
        else cy += (Math.random() - 0.5) * 80;
        cCtx.lineTo(cx, cy);
      }
      cCtx.stroke();
      cCtx.fillStyle = palette.accent;
      cCtx.beginPath();
      cCtx.arc(cx, cy, 4, 0, Math.PI * 2);
      cCtx.fill();
    }
    cCtx.globalAlpha = 1;
  } else if (pattern === 'riveted') {
    // Heavy pressure ribs
    for (let rx = 30; rx < size; rx += 114) {
      cCtx.fillStyle = 'rgba(0,0,0,0.28)';
      cCtx.fillRect(rx, 20, 16, 300);
      bCtx.fillStyle = '#c8c8c8';
      bCtx.fillRect(rx, 20, 16, 300);
      for (let py = 34; py < 310; py += 38) {
        cCtx.fillStyle = palette.accent;
        cCtx.globalAlpha = 0.6;
        cCtx.beginPath();
        cCtx.arc(rx + 8, py, 3.4, 0, Math.PI * 2);
        cCtx.fill();
        cCtx.globalAlpha = 1;
      }
    }
  }

  // Recessed ventilation grille in upper panel
  cCtx.fillStyle = palette.seam;
  cCtx.fillRect(156, 118, 200, 68);
  bCtx.fillStyle = '#222222';
  bCtx.fillRect(156, 118, 200, 68);
  for (let sy = 126; sy < 180; sy += 9) {
    cCtx.fillStyle = palette.accent;
    cCtx.globalAlpha = 0.5;
    cCtx.fillRect(164, sy, 184, 4);
    cCtx.globalAlpha = 1;
    bCtx.fillStyle = '#c4c4c4';
    bCtx.fillRect(164, sy, 184, 4);
  }

  // Aged rust & bio-grime drips (512-space: canvas is scaled 2x)
  for (let i = 0; i < 54; i++) {
    const gx = Math.random() * 512;
    const gy = Math.random() * (512 - 60);
    const gh = 20 + Math.random() * 85;
    const grad = cCtx.createLinearGradient(gx, gy, gx, gy + gh);
    grad.addColorStop(
      0,
      i % 3 === 0 ? `${palette.stain}59` : 'rgba(10, 14, 18, 0.35)'
    );
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    cCtx.fillStyle = grad;
    cCtx.fillRect(gx, gy, 3 + Math.random() * 10, gh);
  }

  // AAA pass: panel bevel light/shadow pairs so seams read as real machined edges
  for (let px = 0; px < 512; px += seamStep) {
    cCtx.fillStyle = 'rgba(255,255,255,0.07)';
    cCtx.fillRect(px + 4, 0, 2, 512);
    cCtx.fillStyle = 'rgba(0,0,0,0.22)';
    cCtx.fillRect(px + 1, 0, 2, 512);
    bCtx.fillStyle = '#b4b4b4';
    bCtx.fillRect(px + 4, 0, 2, 512);
  }
  for (const ry of railYs) {
    cCtx.fillStyle = 'rgba(255,255,255,0.06)';
    cCtx.fillRect(0, ry + 5, 512, 2);
    bCtx.fillStyle = '#a8a8a8';
    bCtx.fillRect(0, ry + 5, 512, 2);
  }

  // Bottom-edge grime gradient + scuff kicks along the wainscot
  const baseGrime = cCtx.createLinearGradient(0, 400, 0, 512);
  baseGrime.addColorStop(0, 'rgba(0,0,0,0)');
  baseGrime.addColorStop(1, 'rgba(4,6,8,0.5)');
  cCtx.fillStyle = baseGrime;
  cCtx.fillRect(0, 400, 512, 112);
  for (let i = 0; i < 70; i++) {
    const sx = Math.random() * 512;
    const sy = 452 + Math.random() * 56;
    cCtx.fillStyle =
      Math.random() > 0.5 ? 'rgba(200,215,225,0.10)' : 'rgba(0,0,0,0.25)';
    cCtx.fillRect(sx, sy, 2 + Math.random() * 9, 1.5 + Math.random() * 2.5);
  }

  // Stencilled sector marking + warning chevrons (worn, painted-on)
  cCtx.save();
  cCtx.globalAlpha = 0.32;
  cCtx.fillStyle = palette.accent;
  cCtx.font = 'bold 21px monospace';
  cCtx.fillText('SEC-7 // KEEP CLEAR', 18, 92);
  cCtx.font = 'bold 13px monospace';
  cCtx.fillText('PRESSURE SEAL — DO NOT BREACH', 18, 114);
  cCtx.restore();
  cCtx.save();
  cCtx.globalAlpha = 0.5;
  cCtx.fillStyle = palette.hazard;
  for (const bx of [452, 470, 488]) {
    cCtx.beginPath();
    cCtx.moveTo(bx, 96);
    cCtx.lineTo(bx + 12, 96);
    cCtx.lineTo(bx + 4, 116);
    cCtx.lineTo(bx - 8, 116);
    cCtx.closePath();
    cCtx.fill();
  }
  cCtx.restore();

  // Fine surface grain over everything (kills flat CG look)
  grainPass(cCtx, bCtx, 512, 3600);

  return {
    map: finalizeTex(col, 1, 1, true),
    bumpMap: finalizeTex(bump, 1, 1, false),
    roughnessMap: finalizeTex(rough, 1, 1, false),
  };
}

/** 512x512 ceiling acoustic/steel grid texture (palette themed) */
export function createCeilingTextures(
  repeat: number,
  palette: ThemePalette = DEFAULT_CEIL_PALETTE
): PbrTextureSet {
  // PBR canvas painted in 512-space via a scale transform: desktop renders
  // 1024², phones drop to 512² (see bigTexSize) with zero coordinate churn.
  const { size, drawScale } = bigTexSize();
  const { col, bump, rough, cCtx, bCtx, rCtx } = makeCanvas(size);
  cCtx.scale(drawScale, drawScale);
  bCtx.scale(drawScale, drawScale);
  rCtx.scale(drawScale, drawScale);

  cCtx.fillStyle = palette.base;
  cCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#707070';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#d0d0d0';
  rCtx.fillRect(0, 0, size, size);

  const step = 128;
  for (let y = 0; y < size; y += step) {
    for (let x = 0; x < size; x += step) {
      cCtx.strokeStyle = palette.seam;
      cCtx.lineWidth = 6;
      cCtx.strokeRect(x, y, step, step);
      bCtx.strokeStyle = '#252525';
      bCtx.lineWidth = 6;
      bCtx.strokeRect(x, y, step, step);
      // Accent corner nodes
      cCtx.fillStyle = palette.accent;
      cCtx.globalAlpha = 0.4;
      cCtx.fillRect(x + 6, y + 6, 8, 8);
      cCtx.globalAlpha = 1;

      // Acoustic perforation dot field inside each tile
      cCtx.fillStyle = 'rgba(0,0,0,0.35)';
      bCtx.fillStyle = '#3a3a3a';
      for (let py = y + 22; py < y + step - 16; py += 14) {
        for (let px = x + 22; px < x + step - 16; px += 14) {
          cCtx.beginPath();
          cCtx.arc(px, py, 2.2, 0, Math.PI * 2);
          cCtx.fill();
          bCtx.beginPath();
          bCtx.arc(px, py, 2.2, 0, Math.PI * 2);
          bCtx.fill();
        }
      }
      // Recessed tile bevel highlight
      cCtx.strokeStyle = 'rgba(255,255,255,0.05)';
      cCtx.lineWidth = 2;
      cCtx.strokeRect(x + 5, y + 5, step - 10, step - 10);
    }
  }

  // Water stain blooms leaking from seams
  for (let i = 0; i < 10; i++) {
    const px = Math.random() * 512;
    const py = Math.random() * 512;
    const rad = 22 + Math.random() * 55;
    const grad = cCtx.createRadialGradient(px, py, 3, px, py, rad);
    grad.addColorStop(0, 'rgba(20,16,8,0.34)');
    grad.addColorStop(0.75, 'rgba(20,16,8,0.12)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    cCtx.fillStyle = grad;
    cCtx.beginPath();
    cCtx.arc(px, py, rad, 0, Math.PI * 2);
    cCtx.fill();
  }
  grainPass(cCtx, bCtx, 512, 1500);

  return {
    map: finalizeTex(col, repeat, repeat, true),
    bumpMap: finalizeTex(bump, repeat, repeat, false),
    roughnessMap: finalizeTex(rough, repeat, repeat, false),
  };
}

/** Brushed & scratched industrial metal texture set for props/cabinets/doors */
export function createBrushedMetalTextures(
  baseHex = '#485966',
  accentHex?: string
): PbrTextureSet {
  // AAA 512² canvas drawn in 256-space (2x transform) — see floor textures.
  const size = 512;
  const { col, bump, rough, cCtx, bCtx, rCtx } = makeCanvas(size);
  cCtx.scale(2, 2);
  bCtx.scale(2, 2);
  rCtx.scale(2, 2);

  cCtx.fillStyle = baseHex;
  cCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#7a7a7a';
  rCtx.fillRect(0, 0, size, size);

  for (let i = 0; i < 1500; i++) {
    const y = Math.random() * 256;
    const x = Math.random() * 256;
    const len = 18 + Math.random() * 80;
    const light = Math.random() > 0.5;
    cCtx.strokeStyle = light
      ? 'rgba(255,255,255,0.06)'
      : 'rgba(0,0,0,0.09)';
    cCtx.lineWidth = 1;
    cCtx.beginPath();
    cCtx.moveTo(x, y);
    cCtx.lineTo(x + len, y + (Math.random() - 0.5) * 3);
    cCtx.stroke();

    bCtx.strokeStyle = light
      ? 'rgba(220,220,220,0.14)'
      : 'rgba(40,40,40,0.14)';
    bCtx.beginPath();
    bCtx.moveTo(x, y);
    bCtx.lineTo(x + len, y);
    bCtx.stroke();
  }

  if (accentHex) {
    // Faint accent etch lines so themed metal picks up location color
    cCtx.strokeStyle = accentHex;
    cCtx.globalAlpha = 0.14;
    cCtx.lineWidth = 2;
    for (let i = 0; i < 5; i++) {
      const y = Math.random() * 256;
      cCtx.beginPath();
      cCtx.moveTo(0, y);
      cCtx.lineTo(256, y + (Math.random() - 0.5) * 20);
      cCtx.stroke();
    }
    cCtx.globalAlpha = 1;
  }

  // Deep scratches & edge wear (polished bright = low roughness)
  for (let i = 0; i < 40; i++) {
    const sx = Math.random() * 256;
    const sy = Math.random() * 256;
    const len = 8 + Math.random() * 46;
    const ang = Math.random() * Math.PI * 2;
    cCtx.strokeStyle = 'rgba(225,238,245,0.16)';
    cCtx.lineWidth = 1;
    cCtx.beginPath();
    cCtx.moveTo(sx, sy);
    cCtx.lineTo(sx + Math.cos(ang) * len, sy + Math.sin(ang) * len);
    cCtx.stroke();
    rCtx.strokeStyle = 'rgba(40,40,40,0.5)';
    rCtx.lineWidth = 1.4;
    rCtx.beginPath();
    rCtx.moveTo(sx, sy);
    rCtx.lineTo(sx + Math.cos(ang) * len, sy + Math.sin(ang) * len);
    rCtx.stroke();
  }
  // Fingerprint smudges / handling polish patches
  for (let i = 0; i < 12; i++) {
    const px = Math.random() * 256;
    const py = Math.random() * 256;
    const rad = 10 + Math.random() * 26;
    const grad = rCtx.createRadialGradient(px, py, 2, px, py, rad);
    grad.addColorStop(0, 'rgba(52,52,52,0.6)');
    grad.addColorStop(1, 'rgba(52,52,52,0)');
    rCtx.fillStyle = grad;
    rCtx.beginPath();
    rCtx.arc(px, py, rad, 0, Math.PI * 2);
    rCtx.fill();
  }

  cCtx.strokeStyle = 'rgba(0,0,0,0.35)';
  cCtx.lineWidth = 6;
  cCtx.strokeRect(3, 3, 250, 250);
  bCtx.strokeStyle = '#303030';
  bCtx.lineWidth = 6;
  bCtx.strokeRect(3, 3, 250, 250);

  return {
    map: finalizeTex(col, 1, 1, true),
    bumpMap: finalizeTex(bump, 1, 1, false),
    roughnessMap: finalizeTex(rough, 1, 1, false),
  };
}

export function createSignTexture(
  text: string,
  color = '#39e5c6',
  sub = 'BIO-CONTAINMENT SECTOR'
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(2, 2); // draw in 512x128 space at 2x device resolution
  ctx.fillStyle = '#071016';
  ctx.fillRect(0, 0, 512, 128);

  // Brushed panel shading + corner screw heads
  const sheen = ctx.createLinearGradient(0, 0, 0, 128);
  sheen.addColorStop(0, 'rgba(255,255,255,0.06)');
  sheen.addColorStop(0.5, 'rgba(255,255,255,0)');
  sheen.addColorStop(1, 'rgba(0,0,0,0.22)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, 512, 128);
  ctx.fillStyle = 'rgba(255,255,255,0.035)';
  for (let y = 0; y < 128; y += 4) ctx.fillRect(0, y, 512, 1);
  for (const [bx, by] of [
    [16, 16],
    [496, 16],
    [16, 112],
    [496, 112],
  ]) {
    ctx.fillStyle = '#5a6d78';
    ctx.beginPath();
    ctx.arc(bx, by, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#10181e';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(bx - 3, by);
    ctx.lineTo(bx + 3, by);
    ctx.stroke();
  }

  ctx.strokeStyle = color;
  ctx.lineWidth = 6;
  ctx.strokeRect(6, 6, 500, 116);
  // Inner hairline frame
  ctx.lineWidth = 1.5;
  ctx.globalAlpha = 0.55;
  ctx.strokeRect(14, 14, 484, 100);
  ctx.globalAlpha = 1;

  ctx.fillStyle = color;
  ctx.font = 'bold 44px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 256, 54);

  ctx.fillStyle = '#8ea6b3';
  ctx.font = 'bold 18px monospace';
  ctx.fillText(sub, 256, 98);

  // Worn paint chips along the frame edges
  ctx.fillStyle = 'rgba(7,16,22,0.5)';
  for (let i = 0; i < 22; i++) {
    const edge = Math.random();
    const x = Math.random() * 512;
    const y = edge < 0.5 ? 6 + Math.random() * 4 : 118 + Math.random() * 4;
    ctx.fillRect(x, y, 2 + Math.random() * 7, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 16;
  return tex;
}

export function createMonitorTexture(accent = '#39e5c6'): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 384;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(2, 2); // draw in 256x192 space at 2x device resolution
  ctx.fillStyle = '#031218';
  ctx.fillRect(0, 0, 256, 192);

  // Vignette + scanlines for a real CRT/LCD lab display feel
  const vg = ctx.createRadialGradient(128, 96, 30, 128, 96, 190);
  vg.addColorStop(0, 'rgba(255,255,255,0.05)');
  vg.addColorStop(1, 'rgba(0,0,0,0.35)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, 256, 192);
  ctx.fillStyle = 'rgba(0,0,0,0.16)';
  for (let y = 0; y < 192; y += 3) ctx.fillRect(0, y, 256, 1);

  ctx.strokeStyle = `${accent}2e`;
  ctx.lineWidth = 1;
  for (let x = 0; x < 256; x += 24) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 192);
    ctx.stroke();
  }
  for (let y = 0; y < 192; y += 24) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }

  ctx.strokeStyle = accent;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, 108);
  const pts = [
    [35, 108],
    [50, 92],
    [62, 120],
    [76, 36],
    [90, 148],
    [104, 102],
    [140, 108],
    [155, 88],
    [168, 126],
    [182, 32],
    [196, 152],
    [210, 108],
    [256, 108],
  ];
  for (const [x, y] of pts) ctx.lineTo(x, y);
  ctx.stroke();

  ctx.fillStyle = '#ff4757';
  ctx.font = 'bold 16px monospace';
  ctx.fillText('SPECIMEN BREACH!', 14, 24);
  ctx.fillStyle = accent;
  ctx.font = '12px monospace';
  ctx.fillText('VITALS: UNSTABLE', 14, 174);

  // Header chrome: window bar + status dots + clock
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  ctx.fillRect(0, 0, 256, 12);
  ctx.fillStyle = '#ff4757';
  ctx.beginPath();
  ctx.arc(10, 6, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffa502';
  ctx.beginPath();
  ctx.arc(20, 6, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#2ed573';
  ctx.beginPath();
  ctx.arc(30, 6, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = accent;
  ctx.font = 'bold 9px monospace';
  ctx.fillText('NIGERO OS 7.2', 210, 10);

  // Telemetry text rows (left rail) + bar graph (right rail)
  ctx.font = '8px monospace';
  ctx.globalAlpha = 0.85;
  const rows = ['HR  118', 'SpO2 91%', 'TEMP 38.4', 'CO2  612', 'NEURAL 72%', 'SYNC 41%'];
  rows.forEach((r, i) => {
    ctx.fillStyle = i % 2 ? '#ff6b81' : accent;
    ctx.fillText(r, 12, 52 + i * 13);
  });
  for (let b = 0; b < 6; b++) {
    const bh = 8 + ((b * 37) % 42);
    ctx.fillStyle = b === 4 ? '#ff4757' : accent;
    ctx.globalAlpha = 0.75;
    ctx.fillRect(196 + b * 9, 168 - bh, 6, bh);
  }
  ctx.globalAlpha = 1;
  ctx.strokeStyle = accent;
  ctx.globalAlpha = 0.5;
  ctx.lineWidth = 1;
  ctx.strokeRect(192, 112, 58, 60);
  ctx.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export function createBlastDoorTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(2, 2); // draw in 256x512 space at 2x device resolution
  ctx.fillStyle = '#1f2d38';
  ctx.fillRect(0, 0, 256, 512);

  ctx.fillStyle = '#2d3f4d';
  ctx.fillRect(16, 24, 224, 180);
  ctx.fillRect(16, 290, 224, 198);

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 218, 256, 54);
  ctx.clip();
  ctx.fillStyle = '#11161a';
  ctx.fillRect(0, 218, 256, 54);
  ctx.fillStyle = '#d4931b';
  for (let x = -64; x < 320; x += 40) {
    ctx.beginPath();
    ctx.moveTo(x, 272);
    ctx.lineTo(x + 20, 272);
    ctx.lineTo(x + 48, 218);
    ctx.lineTo(x + 28, 218);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  ctx.strokeStyle = '#0b1014';
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, 248, 504);

  // AAA pass: machined bolt columns, panel bevels, stencil + scuff wear
  for (const bx of [22, 234]) {
    for (let by = 36; by < 490; by += 42) {
      ctx.fillStyle = '#6d8291';
      ctx.beginPath();
      ctx.arc(bx, by, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.beginPath();
      ctx.arc(bx - 1.5, by - 1.5, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.09)';
  ctx.lineWidth = 2;
  ctx.strokeRect(20, 28, 216, 172);
  ctx.strokeRect(20, 294, 216, 190);
  ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  ctx.strokeRect(24, 32, 208, 164);
  ctx.strokeRect(24, 298, 208, 182);
  ctx.save();
  ctx.globalAlpha = 0.55;
  ctx.fillStyle = '#c8d6df';
  ctx.font = 'bold 17px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('AIRLOCK-07', 128, 128);
  ctx.font = 'bold 11px monospace';
  ctx.fillText('DUAL AUTH REQUIRED', 128, 150);
  ctx.restore();
  for (let i = 0; i < 60; i++) {
    const sx = Math.random() * 256;
    const sy = Math.random() * 512;
    ctx.fillStyle =
      Math.random() > 0.5 ? 'rgba(210,225,235,0.10)' : 'rgba(0,0,0,0.22)';
    ctx.fillRect(sx, sy, 2 + Math.random() * 12, 1.5 + Math.random() * 2);
  }
  // Vertical rust weep from the hazard band
  for (let i = 0; i < 14; i++) {
    const gx = 20 + Math.random() * 216;
    const grad = ctx.createLinearGradient(gx, 272, gx, 340);
    grad.addColorStop(0, 'rgba(84,28,16,0.4)');
    grad.addColorStop(1, 'rgba(84,28,16,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(gx, 272, 2 + Math.random() * 5, 68);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export function createBioSpillTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(2, 2); // draw in 256-space at 2x device resolution

  const grad = ctx.createRadialGradient(128, 128, 12, 128, 128, 118);
  grad.addColorStop(0, 'rgba(92, 8, 14, 0.92)');
  grad.addColorStop(0.55, 'rgba(62, 5, 10, 0.72)');
  grad.addColorStop(1, 'rgba(40, 2, 6, 0)');
  ctx.fillStyle = grad;

  ctx.beginPath();
  for (let a = 0; a < Math.PI * 2; a += 0.35) {
    const r = 70 + Math.sin(a * 3) * 24 + Math.cos(a * 5) * 16;
    const x = 128 + Math.cos(a) * r;
    const y = 128 + Math.sin(a) * r;
    if (a === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();

  // Satellite droplets flung from the main pool + glossy meniscus highlights
  for (let i = 0; i < 26; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = 92 + Math.random() * 30;
    const x = 128 + Math.cos(a) * r;
    const y = 128 + Math.sin(a) * r;
    const rad = 2 + Math.random() * 6;
    const dg = ctx.createRadialGradient(x, y, 0.5, x, y, rad);
    dg.addColorStop(0, 'rgba(110, 12, 18, 0.85)');
    dg.addColorStop(1, 'rgba(60, 4, 8, 0)');
    ctx.fillStyle = dg;
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = 'rgba(255, 190, 180, 0.20)';
  for (let i = 0; i < 8; i++) {
    const x = 128 + (Math.random() - 0.5) * 110;
    const y = 128 + (Math.random() - 0.5) * 110;
    ctx.beginPath();
    ctx.ellipse(x, y, 3 + Math.random() * 7, 1.5 + Math.random() * 2.5, Math.random() * 3, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Round soft particle sprite — dust/spore point sprites as circles, not squares. */
export function createCircleSpriteTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.45, 'rgba(255,255,255,0.75)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(32, 32, 30, 0, Math.PI * 2);
  ctx.fill();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return tex;
}

/** Small canvas label used on specimen jars / canisters (themed text). */
export function createPropLabelTexture(
  text: string,
  accent = '#39e5c6'
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 192;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(2, 2); // draw in 256x96 space at 2x device resolution
  ctx.fillStyle = '#dfe8e4';
  ctx.fillRect(0, 0, 256, 96);
  // Paper fiber noise + aged corner shadow
  for (let i = 0; i < 500; i++) {
    ctx.fillStyle =
      Math.random() > 0.5 ? 'rgba(120,130,120,0.06)' : 'rgba(255,255,255,0.06)';
    ctx.fillRect(Math.random() * 256, Math.random() * 96, 1.4, 1.4);
  }
  ctx.strokeStyle = '#3a4a44';
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, 248, 88);
  ctx.strokeStyle = 'rgba(58,74,68,0.4)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(10, 10, 236, 76);
  ctx.fillStyle = '#22302b';
  ctx.font = 'bold 26px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text.slice(0, 16), 128, 34);
  ctx.fillStyle = accent;
  ctx.fillRect(24, 54, 208, 8);
  ctx.fillStyle = '#5a6a64';
  ctx.font = '13px monospace';
  ctx.fillText('NIGERO ARCHIVE', 84, 76);
  // Barcode block (reads as a real specimen tag at glancing angles)
  ctx.fillStyle = '#22302b';
  let bx = 172;
  while (bx < 232) {
    const w = 1 + Math.random() * 3;
    if (Math.random() > 0.35) ctx.fillRect(bx, 66, w, 18);
    bx += w + 1.5;
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Graduated beaker glass overlay (measurement lines). */
export function createBeakerTexture(accent = '#39e5c6'): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(2, 2); // draw in 128x256 space at 2x device resolution
  ctx.clearRect(0, 0, 128, 256);
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 3;
  for (let y = 40; y < 240; y += 36) {
    const long = (y - 40) % 72 === 0;
    ctx.beginPath();
    ctx.moveTo(long ? 18 : 34, y);
    ctx.lineTo(long ? 64 : 52, y);
    ctx.stroke();
  }
  // Numeric volume markings + minor subdivisions
  ctx.fillStyle = 'rgba(255,255,255,0.7)';
  ctx.font = 'bold 13px monospace';
  ctx.fillText('500', 70, 44);
  ctx.fillText('250', 70, 116);
  ctx.fillText('ml', 74, 232);
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 2;
  for (let y = 58; y < 240; y += 18) {
    ctx.beginPath();
    ctx.moveTo(40, y);
    ctx.lineTo(48, y);
    ctx.stroke();
  }
  ctx.strokeStyle = accent;
  ctx.globalAlpha = 0.5;
  ctx.lineWidth = 2;
  ctx.strokeRect(6, 6, 116, 244);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Keyboard deck texture for lab terminals. */
export function createKeyboardTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 192;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(2, 2); // draw in 256x96 space at 2x device resolution
  ctx.fillStyle = '#141c22';
  ctx.fillRect(0, 0, 256, 96);
  ctx.fillStyle = '#232f38';
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 13; col++) {
      const kx = 6 + col * 19;
      const ky = 8 + row * 21;
      // Keycap with top bevel highlight + legend dot
      ctx.fillStyle = '#27333e';
      ctx.fillRect(kx, ky, 16, 17);
      ctx.fillStyle = '#3a4956';
      ctx.fillRect(kx + 1, ky + 1, 14, 5);
      ctx.fillStyle = 'rgba(200,220,230,0.5)';
      ctx.fillRect(kx + 6, ky + 9, 4, 3);
    }
  }
  ctx.fillStyle = '#39e5c6';
  ctx.globalAlpha = 0.65;
  ctx.fillRect(6 + 4 * 19, 8 + 3 * 21, 16 * 5 + 4 * 3, 17);
  ctx.globalAlpha = 1;
  // Wrist-wear sheen + cable exit notch shading at the top edge
  const wear = ctx.createLinearGradient(0, 60, 0, 96);
  wear.addColorStop(0, 'rgba(255,255,255,0)');
  wear.addColorStop(1, 'rgba(255,255,255,0.07)');
  ctx.fillStyle = wear;
  ctx.fillRect(0, 60, 256, 36);
  ctx.strokeStyle = '#0b1116';
  ctx.lineWidth = 3;
  ctx.strokeRect(1, 1, 254, 94);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Hazard-drum wrap texture for canisters. */
export function createHazardDrumTexture(
  hazardColor = '#b9831a'
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(2, 2); // draw in 256-space at 2x device resolution
  ctx.fillStyle = '#2c3640';
  ctx.fillRect(0, 0, 256, 256);
  // Vertical brushed streaks + rust weep under the hazard band
  for (let i = 0; i < 260; i++) {
    const x = Math.random() * 256;
    ctx.fillStyle =
      Math.random() > 0.5 ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.08)';
    ctx.fillRect(x, Math.random() * 256, 1.2, 10 + Math.random() * 40);
  }
  ctx.fillStyle = hazardColor;
  ctx.fillRect(0, 96, 256, 64);
  ctx.fillStyle = '#12171b';
  for (let x = -64; x < 320; x += 44) {
    ctx.beginPath();
    ctx.moveTo(x, 160);
    ctx.lineTo(x + 22, 160);
    ctx.lineTo(x + 50, 96);
    ctx.lineTo(x + 28, 96);
    ctx.closePath();
    ctx.fill();
  }
  // Stencilled drum contents + scuffed paint chips on the band
  ctx.fillStyle = '#12171b';
  ctx.font = 'bold 15px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('BIOHAZARD', 64, 122);
  ctx.fillText('BIOHAZARD', 192, 122);
  ctx.font = 'bold 10px monospace';
  ctx.fillText('SEALED', 64, 140);
  ctx.fillText('SEALED', 192, 140);
  for (let i = 0; i < 30; i++) {
    ctx.fillStyle = 'rgba(44,54,64,0.55)';
    ctx.fillRect(Math.random() * 256, 98 + Math.random() * 58, 2 + Math.random() * 6, 2);
  }
  for (let i = 0; i < 16; i++) {
    const gx = Math.random() * 256;
    const grad = ctx.createLinearGradient(gx, 160, gx, 230);
    grad.addColorStop(0, 'rgba(90,40,18,0.4)');
    grad.addColorStop(1, 'rgba(90,40,18,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(gx, 160, 2 + Math.random() * 4, 70);
  }
  // Biohazard-ish trefoil
  ctx.strokeStyle = '#12171b';
  ctx.lineWidth = 7;
  for (let a = 0; a < 3; a++) {
    ctx.beginPath();
    ctx.arc(128, 48, 20, a * 2.09 + 0.4, a * 2.09 + 1.7);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(128, 48, 8, 0, Math.PI * 2);
  ctx.fillStyle = '#12171b';
  ctx.fill();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

// ===========================================================================
// AAA TEXTURE FAMILIES — concrete, timber, fabric, painted metal, paper,
// syringe graduations, agar culture, cooler stencil & hazard striping.
// The PBR-set factories return null when no canvas backend exists (node
// tests) so callers fall back to flat colors there; browsers always get the
// full stylized PBR treatment.
// ===========================================================================

/** Weathered poured concrete (harbor deck slabs, seawall, stair treads). */
export function createConcreteTextures(
  baseHex = '#46545f',
  repeat = 6
): PbrTextureSet | null {
  if (!hasCanvasBackend()) return null;
  const size = 512;
  const { col, bump, rough, cCtx, bCtx, rCtx } = makeCanvas(size);
  cCtx.fillStyle = baseHex;
  cCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#c2c2c2';
  rCtx.fillRect(0, 0, size, size);

  grainPass(cCtx, bCtx, size, 5200);
  // Formwork board lines + tie-hole plugs
  for (let y = 0; y <= size; y += 128) {
    cCtx.fillStyle = 'rgba(0,0,0,0.28)';
    cCtx.fillRect(0, y - 1, size, 3);
    bCtx.fillStyle = '#2a2a2a';
    bCtx.fillRect(0, y - 1, size, 3);
    cCtx.fillStyle = 'rgba(255,255,255,0.05)';
    cCtx.fillRect(0, y + 2, size, 2);
  }
  for (let ty = 64; ty < size; ty += 128) {
    for (const tx of [64, 192, 320, 448]) {
      cCtx.fillStyle = 'rgba(0,0,0,0.3)';
      cCtx.beginPath();
      cCtx.arc(tx, ty, 6, 0, Math.PI * 2);
      cCtx.fill();
      bCtx.fillStyle = '#303030';
      bCtx.beginPath();
      bCtx.arc(tx, ty, 6, 0, Math.PI * 2);
      bCtx.fill();
      cCtx.fillStyle = 'rgba(255,255,255,0.10)';
      cCtx.beginPath();
      cCtx.arc(tx - 1.5, ty - 1.5, 2, 0, Math.PI * 2);
      cCtx.fill();
    }
  }
  // Hairline shrinkage cracks + aggregate speckle + damp bloom
  for (let i = 0; i < 12; i++) {
    let x = Math.random() * size;
    let y = Math.random() * size;
    cCtx.strokeStyle = 'rgba(0,0,0,0.35)';
    cCtx.lineWidth = 1.4;
    bCtx.strokeStyle = '#222222';
    bCtx.lineWidth = 2;
    cCtx.beginPath();
    bCtx.beginPath();
    cCtx.moveTo(x, y);
    bCtx.moveTo(x, y);
    for (let s = 0; s < 7; s++) {
      x += (Math.random() - 0.5) * 64;
      y += (Math.random() - 0.5) * 64;
      cCtx.lineTo(x, y);
      bCtx.lineTo(x, y);
    }
    cCtx.stroke();
    bCtx.stroke();
  }
  for (let i = 0; i < 900; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    cCtx.fillStyle =
      Math.random() > 0.5 ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.10)';
    cCtx.fillRect(x, y, 1.6, 1.6);
  }
  for (let i = 0; i < 14; i++) {
    const px = Math.random() * size;
    const py = Math.random() * size;
    const rad = 24 + Math.random() * 70;
    const grad = cCtx.createRadialGradient(px, py, 3, px, py, rad);
    grad.addColorStop(0, 'rgba(18,24,20,0.30)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    cCtx.fillStyle = grad;
    cCtx.beginPath();
    cCtx.arc(px, py, rad, 0, Math.PI * 2);
    cCtx.fill();
    const rg = rCtx.createRadialGradient(px, py, 3, px, py, rad);
    rg.addColorStop(0, 'rgba(60,60,60,0.7)');
    rg.addColorStop(1, 'rgba(60,60,60,0)');
    rCtx.fillStyle = rg;
    rCtx.beginPath();
    rCtx.arc(px, py, rad, 0, Math.PI * 2);
    rCtx.fill();
  }
  // Salt tide line darkening near the lower edge (seawall splash zone)
  const tide = cCtx.createLinearGradient(0, size * 0.62, 0, size);
  tide.addColorStop(0, 'rgba(10,18,14,0)');
  tide.addColorStop(1, 'rgba(10,18,14,0.42)');
  cCtx.fillStyle = tide;
  cCtx.fillRect(0, size * 0.62, size, size * 0.38);

  return {
    map: finalizeTex(col, repeat, repeat, true),
    bumpMap: finalizeTex(bump, repeat, repeat, false),
    roughnessMap: finalizeTex(rough, repeat, repeat, false),
  };
}

/** Weathered timber planks (pier decking) — silvered grain, nail heads, checks. */
export function createWoodPlankTextures(
  baseHex = '#6b4f36'
): PbrTextureSet | null {
  if (!hasCanvasBackend()) return null;
  const size = 512;
  const { col, bump, rough, cCtx, bCtx, rCtx } = makeCanvas(size);
  cCtx.fillStyle = baseHex;
  cCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#b4b4b4';
  rCtx.fillRect(0, 0, size, size);

  const plankH = 64;
  for (let py = 0; py < size; py += plankH) {
    // Per-plank tone drift (sun-bleached silver to deep brown)
    const drift = Math.random();
    cCtx.fillStyle =
      drift > 0.6
        ? 'rgba(190,175,150,0.16)'
        : drift > 0.3
          ? 'rgba(0,0,0,0.10)'
          : 'rgba(60,38,18,0.18)';
    cCtx.fillRect(0, py, size, plankH);
    // Long grain strokes with waviness
    for (let g = 0; g < 26; g++) {
      const gy = py + 4 + Math.random() * (plankH - 8);
      cCtx.strokeStyle =
        Math.random() > 0.5 ? 'rgba(30,18,8,0.20)' : 'rgba(215,185,140,0.13)';
      cCtx.lineWidth = 0.8 + Math.random() * 1.6;
      cCtx.beginPath();
      cCtx.moveTo(-6, gy);
      for (let x = 0; x <= size + 24; x += 64) {
        cCtx.lineTo(x, gy + Math.sin(x * 0.02 + g) * 2.4 + (Math.random() - 0.5) * 2);
      }
      cCtx.stroke();
      bCtx.strokeStyle = 'rgba(40,40,40,0.18)';
      bCtx.lineWidth = 1.2;
      bCtx.beginPath();
      bCtx.moveTo(0, gy);
      bCtx.lineTo(size, gy + (Math.random() - 0.5) * 3);
      bCtx.stroke();
    }
    // Knots
    for (let k = 0; k < 2; k++) {
      const kx = Math.random() * size;
      const ky = py + 10 + Math.random() * (plankH - 20);
      const kg = cCtx.createRadialGradient(kx, ky, 1, kx, ky, 9);
      kg.addColorStop(0, 'rgba(24,12,4,0.75)');
      kg.addColorStop(0.55, 'rgba(60,36,16,0.45)');
      kg.addColorStop(1, 'rgba(60,36,16,0)');
      cCtx.fillStyle = kg;
      cCtx.beginPath();
      cCtx.arc(kx, ky, 9, 0, Math.PI * 2);
      cCtx.fill();
    }
    // Gap shadow + nail heads near plank ends
    cCtx.fillStyle = 'rgba(8,5,2,0.85)';
    cCtx.fillRect(0, py + plankH - 3, size, 3);
    bCtx.fillStyle = '#141414';
    bCtx.fillRect(0, py + plankH - 3, size, 3);
    for (const nx of [18, size - 18]) {
      cCtx.fillStyle = '#2c2c30';
      cCtx.beginPath();
      cCtx.arc(nx, py + plankH / 2, 3.4, 0, Math.PI * 2);
      cCtx.fill();
      bCtx.fillStyle = '#d8d8d8';
      bCtx.beginPath();
      bCtx.arc(nx, py + plankH / 2, 3.4, 0, Math.PI * 2);
      bCtx.fill();
      rCtx.fillStyle = '#404040';
      rCtx.beginPath();
      rCtx.arc(nx, py + plankH / 2, 3.4, 0, Math.PI * 2);
      rCtx.fill();
    }
  }
  // Salt-water darkening + worn sheen in the middle of the walkway
  const wet = rCtx.createLinearGradient(0, 130, 0, 382);
  wet.addColorStop(0, 'rgba(52,52,52,0)');
  wet.addColorStop(0.5, 'rgba(52,52,52,0.55)');
  wet.addColorStop(1, 'rgba(52,52,52,0)');
  rCtx.fillStyle = wet;
  rCtx.fillRect(0, 130, size, 252);

  return {
    map: finalizeTex(col, 1, 1, true),
    bumpMap: finalizeTex(bump, 1, 1, false),
    roughnessMap: finalizeTex(rough, 1, 1, false),
  };
}

/** Woven fabric PBR set (cushions, pod mattress/pads, blankets, straps). */
export function createFabricTextures(
  baseHex = '#8a9296',
  repeat = 3
): PbrTextureSet | null {
  if (!hasCanvasBackend()) return null;
  const size = 256;
  const { col, bump, rough, cCtx, bCtx, rCtx } = makeCanvas(size);
  cCtx.fillStyle = baseHex;
  cCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#d8d8d8';
  rCtx.fillRect(0, 0, size, size);

  // Plain weave: alternating warp/weft bars in color + bump
  const cell = 8;
  for (let y = 0; y < size; y += cell) {
    for (let x = 0; x < size; x += cell) {
      const even = ((x + y) / cell) % 2 === 0;
      cCtx.fillStyle = even ? 'rgba(255,255,255,0.055)' : 'rgba(0,0,0,0.07)';
      cCtx.fillRect(x, y, cell, cell);
      bCtx.fillStyle = even ? '#9a9a9a' : '#666666';
      bCtx.fillRect(x, y, cell, cell);
    }
  }
  for (let i = 0; i < 3200; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    cCtx.fillStyle =
      Math.random() > 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.06)';
    cCtx.fillRect(x, y, 1.6, 1.6);
  }
  // Faded wear blooms + darker crease shading
  for (let i = 0; i < 10; i++) {
    const px = Math.random() * size;
    const py = Math.random() * size;
    const rad = 16 + Math.random() * 44;
    const grad = cCtx.createRadialGradient(px, py, 2, px, py, rad);
    grad.addColorStop(
      0,
      Math.random() > 0.5 ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.10)'
    );
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    cCtx.fillStyle = grad;
    cCtx.beginPath();
    cCtx.arc(px, py, rad, 0, Math.PI * 2);
    cCtx.fill();
  }

  return {
    map: finalizeTex(col, repeat, repeat, true),
    bumpMap: finalizeTex(bump, repeat, repeat, false),
    roughnessMap: finalizeTex(rough, repeat, repeat, false),
  };
}

/** Worn painted metal (cooler shells, cabinets, drums) — chips, rust, scratches. */
export function createPaintedMetalTextures(
  baseHex = '#b9c4c0',
  repeat = 1
): PbrTextureSet | null {
  if (!hasCanvasBackend()) return null;
  const size = 512;
  const { col, bump, rough, cCtx, bCtx, rCtx } = makeCanvas(size);
  cCtx.fillStyle = baseHex;
  cCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#9a9a9a';
  rCtx.fillRect(0, 0, size, size);

  grainPass(cCtx, bCtx, size, 2600);
  // Paint chips revealing dark primer/steel beneath
  for (let i = 0; i < 130; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const w = 2 + Math.random() * 9;
    cCtx.fillStyle = 'rgba(38,44,48,0.55)';
    cCtx.beginPath();
    cCtx.ellipse(x, y, w, w * 0.55, Math.random() * 3, 0, Math.PI * 2);
    cCtx.fill();
    bCtx.fillStyle = '#4a4a4a';
    bCtx.beginPath();
    bCtx.ellipse(x, y, w, w * 0.55, 0, 0, Math.PI * 2);
    bCtx.fill();
    rCtx.fillStyle = '#5a5a5a';
    rCtx.beginPath();
    rCtx.ellipse(x, y, w, w * 0.55, 0, 0, Math.PI * 2);
    rCtx.fill();
  }
  // Rust freckles + drip streaks
  for (let i = 0; i < 40; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const rad = 3 + Math.random() * 12;
    const grad = cCtx.createRadialGradient(x, y, 1, x, y, rad);
    grad.addColorStop(0, 'rgba(110,52,22,0.5)');
    grad.addColorStop(1, 'rgba(110,52,22,0)');
    cCtx.fillStyle = grad;
    cCtx.beginPath();
    cCtx.arc(x, y, rad, 0, Math.PI * 2);
    cCtx.fill();
    if (Math.random() > 0.55) {
      const lg = cCtx.createLinearGradient(x, y, x, y + 40 + Math.random() * 60);
      lg.addColorStop(0, 'rgba(96,44,20,0.32)');
      lg.addColorStop(1, 'rgba(96,44,20,0)');
      cCtx.fillStyle = lg;
      cCtx.fillRect(x - 1.5, y, 3, 100);
    }
  }
  // Scratches through the paint
  for (let i = 0; i < 70; i++) {
    const sx = Math.random() * size;
    const sy = Math.random() * size;
    const len = 8 + Math.random() * 70;
    const ang = Math.random() * Math.PI * 2;
    cCtx.strokeStyle = 'rgba(200,212,218,0.28)';
    cCtx.lineWidth = 1.2;
    cCtx.beginPath();
    cCtx.moveTo(sx, sy);
    cCtx.lineTo(sx + Math.cos(ang) * len, sy + Math.sin(ang) * len);
    cCtx.stroke();
  }

  return {
    map: finalizeTex(col, repeat, repeat, true),
    bumpMap: finalizeTex(bump, repeat, repeat, false),
    roughnessMap: finalizeTex(rough, repeat, repeat, false),
  };
}

/** Clipboard / report paper texture — ruled lines, header block, coffee ring. */
export function createPaperTexture(
  accent = '#39e5c6',
  title = 'SPECIMEN REPORT'
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 340;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#e9e6da';
  ctx.fillRect(0, 0, 256, 340);
  for (let i = 0; i < 700; i++) {
    ctx.fillStyle =
      Math.random() > 0.5 ? 'rgba(130,120,90,0.05)' : 'rgba(255,255,255,0.06)';
    ctx.fillRect(Math.random() * 256, Math.random() * 340, 1.5, 1.5);
  }
  ctx.fillStyle = '#22302b';
  ctx.font = 'bold 17px monospace';
  ctx.textAlign = 'center';
  ctx.fillText(title, 128, 30);
  ctx.fillStyle = accent;
  ctx.fillRect(24, 40, 208, 5);
  // Ruled handwriting-ish rows
  ctx.strokeStyle = 'rgba(90,110,140,0.35)';
  ctx.lineWidth = 1;
  for (let y = 66; y < 316; y += 18) {
    ctx.beginPath();
    ctx.moveTo(20, y);
    ctx.lineTo(236, y);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(40,50,80,0.55)';
    ctx.beginPath();
    let x = 24;
    const endX = 150 + Math.random() * 74;
    ctx.moveTo(x, y - 4);
    while (x < endX) {
      x += 4 + Math.random() * 7;
      ctx.lineTo(x, y - 4 + (Math.random() - 0.5) * 3);
    }
    ctx.stroke();
    ctx.strokeStyle = 'rgba(90,110,140,0.35)';
  }
  // Coffee ring stain
  ctx.strokeStyle = 'rgba(120,80,30,0.35)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(196, 268, 24, 0.4, 5.2);
  ctx.stroke();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Syringe barrel wrap — fine mL graduations + unit numbers (wraps a cylinder;
 * canvas V runs along the barrel length, U wraps the circumference).
 */
export function createSyringeTexture(accent = '#39e5c6'): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 256);
  ctx.strokeStyle = 'rgba(30,40,46,0.8)';
  ctx.lineWidth = 3;
  // Major ticks along the length (canvas Y), minor subdivisions between
  for (let i = 0; i <= 10; i++) {
    const y = 16 + i * 22;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(8, y);
    ctx.lineTo(46, y);
    ctx.stroke();
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(8, y + 11);
    ctx.lineTo(28, y + 11);
    ctx.stroke();
  }
  // Unit numbers beside the major ticks
  ctx.fillStyle = 'rgba(30,40,46,0.9)';
  ctx.font = 'bold 17px monospace';
  ctx.textAlign = 'left';
  ctx.fillText('10', 54, 22);
  ctx.fillText('5', 54, 132);
  ctx.fillText('0', 54, 242);
  ctx.font = 'bold 13px monospace';
  ctx.fillText('ml', 54, 70);
  ctx.strokeStyle = accent;
  ctx.globalAlpha = 0.5;
  ctx.lineWidth = 2;
  ctx.strokeRect(4, 4, 120, 248);
  ctx.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Speckled agar culture surface for petri dishes. */
export function createAgarTexture(tint = '#c8a878'): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = tint;
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2600; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    ctx.fillStyle =
      Math.random() > 0.5 ? 'rgba(255,255,255,0.10)' : 'rgba(60,40,20,0.10)';
    ctx.fillRect(x, y, 1.8, 1.8);
  }
  // Colony blooms
  for (let i = 0; i < 22; i++) {
    const x = 22 + Math.random() * 212;
    const y = 22 + Math.random() * 212;
    const rad = 4 + Math.random() * 15;
    const grad = ctx.createRadialGradient(x, y, 1, x, y, rad);
    grad.addColorStop(0, 'rgba(255,244,214,0.75)');
    grad.addColorStop(0.7, 'rgba(230,205,150,0.35)');
    grad.addColorStop(1, 'rgba(230,205,150,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Cooler / crate front stencil decal. */
export function createCrateStencilTexture(
  text = 'SPECIMEN',
  accent = '#39e5c6'
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 128);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 4;
  ctx.strokeRect(6, 6, 244, 116);
  ctx.fillStyle = accent;
  ctx.font = 'bold 30px monospace';
  ctx.textAlign = 'center';
  ctx.fillText(text.slice(0, 12), 128, 52);
  ctx.font = 'bold 14px monospace';
  ctx.fillStyle = '#22302b';
  ctx.fillText('HANDLE WITH CARE', 128, 80);
  ctx.fillStyle = accent;
  ctx.fillRect(48, 94, 160, 6);
  // Icon corners
  ctx.strokeStyle = accent;
  ctx.lineWidth = 3;
  for (const [cx, cy] of [
    [26, 30],
    [230, 30],
  ]) {
    ctx.beginPath();
    ctx.arc(cx, cy, 8, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - 8, cy);
    ctx.lineTo(cx + 8, cy);
    ctx.moveTo(cx, cy - 8);
    ctx.lineTo(cx, cy + 8);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Diagonal hazard striping tile (exit frame trim, hatch edges, thresholds). */
export function createHazardStripeTexture(
  hazard = '#c99a1e',
  dark = '#14181c',
  repeat = 4
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = dark;
  ctx.fillRect(0, 0, 256, 64);
  ctx.fillStyle = hazard;
  for (let x = -64; x < 320; x += 56) {
    ctx.beginPath();
    ctx.moveTo(x, 64);
    ctx.lineTo(x + 28, 64);
    ctx.lineTo(x + 56, 0);
    ctx.lineTo(x + 28, 0);
    ctx.closePath();
    ctx.fill();
  }
  // Scuff the paint off the stripes
  for (let i = 0; i < 160; i++) {
    ctx.fillStyle =
      Math.random() > 0.5 ? 'rgba(0,0,0,0.20)' : 'rgba(220,228,235,0.12)';
    ctx.fillRect(Math.random() * 256, Math.random() * 64, 2 + Math.random() * 7, 1.6);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, 1);
  tex.anisotropy = 8;
  return tex;
}