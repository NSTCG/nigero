import * as THREE from 'three';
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
  tex.anisotropy = 8;
  return tex;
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
  const size = 512;
  const { col, bump, rough, cCtx, bCtx, rCtx } = makeCanvas(size);

  cCtx.fillStyle = palette.base;
  cCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#c8c8c8';
  rCtx.fillRect(0, 0, size, size);

  grainPass(cCtx, bCtx, size, 2400);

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
  const size = 512;
  const { col, bump, rough, cCtx, bCtx, rCtx } = makeCanvas(size);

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

  // Aged rust & bio-grime drips
  for (let i = 0; i < 36; i++) {
    const gx = Math.random() * size;
    const gy = Math.random() * (size - 60);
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
  const size = 512;
  const { col, bump, rough, cCtx, bCtx, rCtx } = makeCanvas(size);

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
    }
  }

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
  const size = 256;
  const { col, bump, rough, cCtx, bCtx, rCtx } = makeCanvas(size);

  cCtx.fillStyle = baseHex;
  cCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#7a7a7a';
  rCtx.fillRect(0, 0, size, size);

  for (let i = 0; i < 420; i++) {
    const y = Math.random() * size;
    const x = Math.random() * size;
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
      const y = Math.random() * size;
      cCtx.beginPath();
      cCtx.moveTo(0, y);
      cCtx.lineTo(size, y + (Math.random() - 0.5) * 20);
      cCtx.stroke();
    }
    cCtx.globalAlpha = 1;
  }

  cCtx.strokeStyle = 'rgba(0,0,0,0.35)';
  cCtx.lineWidth = 6;
  cCtx.strokeRect(3, 3, size - 6, size - 6);
  bCtx.strokeStyle = '#303030';
  bCtx.lineWidth = 6;
  bCtx.strokeRect(3, 3, size - 6, size - 6);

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
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#071016';
  ctx.fillRect(0, 0, 512, 128);

  ctx.fillStyle = 'rgba(255,255,255,0.03)';
  for (let y = 0; y < 128; y += 4) ctx.fillRect(0, y, 512, 1);

  ctx.strokeStyle = color;
  ctx.lineWidth = 6;
  ctx.strokeRect(6, 6, 500, 116);

  ctx.fillStyle = color;
  ctx.font = 'bold 44px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 256, 54);

  ctx.fillStyle = '#8ea6b3';
  ctx.font = 'bold 18px monospace';
  ctx.fillText(sub, 256, 98);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function createMonitorTexture(accent = '#39e5c6'): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 192;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#031218';
  ctx.fillRect(0, 0, 256, 192);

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

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createBlastDoorTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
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

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createBioSpillTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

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
  canvas.width = 256;
  canvas.height = 96;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#dfe8e4';
  ctx.fillRect(0, 0, 256, 96);
  ctx.strokeStyle = '#3a4a44';
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, 248, 88);
  ctx.fillStyle = '#22302b';
  ctx.font = 'bold 26px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text.slice(0, 16), 128, 38);
  ctx.fillStyle = accent;
  ctx.fillRect(24, 62, 208, 8);
  ctx.fillStyle = '#5a6a64';
  ctx.font = '16px monospace';
  ctx.fillText('NIGERO ARCHIVE', 128, 80);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Graduated beaker glass overlay (measurement lines). */
export function createBeakerTexture(accent = '#39e5c6'): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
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
  canvas.width = 256;
  canvas.height = 96;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#141c22';
  ctx.fillRect(0, 0, 256, 96);
  ctx.fillStyle = '#232f38';
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 13; col++) {
      ctx.fillRect(6 + col * 19, 8 + row * 21, 16, 17);
    }
  }
  ctx.fillStyle = '#39e5c6';
  ctx.globalAlpha = 0.65;
  ctx.fillRect(6 + 4 * 19, 8 + 3 * 21, 16 * 5 + 4 * 3, 17);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Hazard-drum wrap texture for canisters. */
export function createHazardDrumTexture(
  hazardColor = '#b9831a'
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#2c3640';
  ctx.fillRect(0, 0, 256, 256);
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
  return tex;
}