import * as THREE from 'three';

export interface PbrTextureSet {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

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

/**
 * 512x512 Industrial Bio-Lab Floor PBR texture set:
 * interlocking epoxy-steel tiles, corner rivets, drainage grates,
 * wet puddle specular variation, and aged lab grime.
 */
export function createFloorTextures(repeat: number): PbrTextureSet {
  const size = 512;
  const col = document.createElement('canvas');
  const bump = document.createElement('canvas');
  const rough = document.createElement('canvas');
  col.width = bump.width = rough.width = size;
  col.height = bump.height = rough.height = size;

  const cCtx = col.getContext('2d')!;
  const bCtx = bump.getContext('2d')!;
  const rCtx = rough.getContext('2d')!;

  // Base epoxy concrete
  cCtx.fillStyle = '#18222a';
  cCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#c8c8c8'; // mostly matte
  rCtx.fillRect(0, 0, size, size);

  // Subtle concrete grain noise
  for (let i = 0; i < 2400; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const w = 1 + Math.random() * 3;
    const shade = Math.random() > 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.08)';
    cCtx.fillStyle = shade;
    cCtx.fillRect(x, y, w, w);
    bCtx.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)';
    bCtx.fillRect(x, y, w, w);
  }

  // Tile seams & corner rivets (4x4 tiles per 512px)
  const step = 128;
  for (let ty = 0; ty < size; ty += step) {
    for (let tx = 0; tx < size; tx += step) {
      // Subtle tile tone variation
      cCtx.fillStyle = (tx / step + ty / step) % 2 === 0 ? 'rgba(255,255,255,0.018)' : 'rgba(0,0,0,0.04)';
      cCtx.fillRect(tx + 2, ty + 2, step - 4, step - 4);

      // Recessed tile grout seam
      cCtx.strokeStyle = '#090e12';
      cCtx.lineWidth = 4;
      cCtx.strokeRect(tx, ty, step, step);
      bCtx.strokeStyle = '#202020';
      bCtx.lineWidth = 4;
      bCtx.strokeRect(tx, ty, step, step);

      // Inner bevel highlight
      bCtx.strokeStyle = '#a8a8a8';
      bCtx.lineWidth = 1;
      bCtx.strokeRect(tx + 3, ty + 3, step - 6, step - 6);

      // Metal corner bolts
      for (const [bx, by] of [
        [tx + 10, ty + 10],
        [tx + step - 10, ty + 10],
        [tx + 10, ty + step - 10],
        [tx + step - 10, ty + step - 10],
      ]) {
        cCtx.fillStyle = '#334654';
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

  // Central metal drainage grate in one tile
  cCtx.fillStyle = '#10181f';
  cCtx.fillRect(148, 148, 88, 88);
  bCtx.fillStyle = '#303030';
  bCtx.fillRect(148, 148, 88, 88);
  for (let g = 156; g < 232; g += 10) {
    cCtx.fillStyle = '#283845';
    cCtx.fillRect(154, g, 76, 5);
    bCtx.fillStyle = '#c0c0c0';
    bCtx.fillRect(154, g, 76, 5);
  }

  // Grime & glossy damp coolant/rust patches
  for (let i = 0; i < 16; i++) {
    const px = Math.random() * size;
    const py = Math.random() * size;
    const rad = 18 + Math.random() * 44;
    const grad = cCtx.createRadialGradient(px, py, 2, px, py, rad);
    grad.addColorStop(0, i % 4 === 0 ? 'rgba(65, 22, 18, 0.34)' : 'rgba(6, 10, 12, 0.32)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    cCtx.fillStyle = grad;
    cCtx.beginPath();
    cCtx.arc(px, py, rad, 0, Math.PI * 2);
    cCtx.fill();

    // Wet patches look glossy (darker roughness)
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
 * 512x512 Reinforced Bio-Lab Wall PBR texture set:
 * Segmented steel/concrete armor panels, hazard stripe baseboard,
 * ventilation slits, bolts, and rust/bio-stain streaks.
 */
export function createWallTextures(): PbrTextureSet {
  const size = 512;
  const col = document.createElement('canvas');
  const bump = document.createElement('canvas');
  const rough = document.createElement('canvas');
  col.width = bump.width = rough.width = size;
  col.height = bump.height = rough.height = size;

  const cCtx = col.getContext('2d')!;
  const bCtx = bump.getContext('2d')!;
  const rCtx = rough.getContext('2d')!;

  // Upper concrete-composite wall
  cCtx.fillStyle = '#28343e';
  cCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#b8b8b8';
  rCtx.fillRect(0, 0, size, size);

  // Lower reinforced steel wainscot (bottom 36%)
  cCtx.fillStyle = '#1c262e';
  cCtx.fillRect(0, 325, size, 187);
  bCtx.fillStyle = '#9e9e9e';
  bCtx.fillRect(0, 325, size, 187);
  rCtx.fillStyle = '#7c7c7c';
  rCtx.fillRect(0, 325, size, 187);

  // Diagonal yellow/black hazard stripe band
  const bandY = 448;
  const bandH = 32;
  cCtx.save();
  cCtx.beginPath();
  cCtx.rect(0, bandY, size, bandH);
  cCtx.clip();
  cCtx.fillStyle = '#12171b';
  cCtx.fillRect(0, bandY, size, bandH);
  cCtx.fillStyle = '#b9831a';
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

  // Horizontal steel rail & vertical panel seams
  for (const ry of [60, 322, 446, 480]) {
    cCtx.fillStyle = '#0e1419';
    cCtx.fillRect(0, ry, size, 5);
    bCtx.fillStyle = '#252525';
    bCtx.fillRect(0, ry, size, 5);
  }
  for (let px = 0; px < size; px += 128) {
    cCtx.fillStyle = '#11181e';
    cCtx.fillRect(px, 0, 4, size);
    bCtx.fillStyle = '#282828';
    bCtx.fillRect(px, 0, 4, size);

    // Rivets along seams
    for (let py = 82; py < 430; py += 48) {
      cCtx.fillStyle = '#475a69';
      cCtx.fillRect(px + 9, py, 4, 4);
      bCtx.fillStyle = '#e5e5e5';
      bCtx.fillRect(px + 9, py, 4, 4);
    }
  }

  // Recessed ventilation grille in upper panel
  cCtx.fillStyle = '#0b1014';
  cCtx.fillRect(156, 118, 200, 68);
  bCtx.fillStyle = '#222222';
  bCtx.fillRect(156, 118, 200, 68);
  for (let sy = 126; sy < 180; sy += 9) {
    cCtx.fillStyle = '#2a3844';
    cCtx.fillRect(164, sy, 184, 4);
    bCtx.fillStyle = '#c4c4c4';
    bCtx.fillRect(164, sy, 184, 4);
  }

  // Aged rust & bio-grime drips from seams
  for (let i = 0; i < 36; i++) {
    const gx = Math.random() * size;
    const gy = Math.random() * (size - 60);
    const gh = 20 + Math.random() * 85;
    const grad = cCtx.createLinearGradient(gx, gy, gx, gy + gh);
    grad.addColorStop(0, i % 3 === 0 ? 'rgba(84, 28, 16, 0.35)' : 'rgba(10, 14, 18, 0.35)');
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

/**
 * 512x512 Ceiling acoustic/steel grid texture
 */
export function createCeilingTextures(repeat: number): PbrTextureSet {
  const size = 512;
  const col = document.createElement('canvas');
  const bump = document.createElement('canvas');
  const rough = document.createElement('canvas');
  col.width = bump.width = rough.width = size;
  col.height = bump.height = rough.height = size;

  const cCtx = col.getContext('2d')!;
  const bCtx = bump.getContext('2d')!;
  const rCtx = rough.getContext('2d')!;

  cCtx.fillStyle = '#0f161c';
  cCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#707070';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#d0d0d0';
  rCtx.fillRect(0, 0, size, size);

  const step = 128;
  for (let y = 0; y < size; y += step) {
    for (let x = 0; x < size; x += step) {
      cCtx.strokeStyle = '#060a0d';
      cCtx.lineWidth = 6;
      cCtx.strokeRect(x, y, step, step);
      bCtx.strokeStyle = '#252525';
      bCtx.lineWidth = 6;
      bCtx.strokeRect(x, y, step, step);
    }
  }

  return {
    map: finalizeTex(col, repeat, repeat, true),
    bumpMap: finalizeTex(bump, repeat, repeat, false),
    roughnessMap: finalizeTex(rough, repeat, repeat, false),
  };
}

/**
 * Brushed & scratched industrial metal texture set for props/cabinets/doors
 */
export function createBrushedMetalTextures(baseHex = '#485966'): PbrTextureSet {
  const size = 256;
  const col = document.createElement('canvas');
  const bump = document.createElement('canvas');
  const rough = document.createElement('canvas');
  col.width = bump.width = rough.width = size;
  col.height = bump.height = rough.height = size;

  const cCtx = col.getContext('2d')!;
  const bCtx = bump.getContext('2d')!;
  const rCtx = rough.getContext('2d')!;

  cCtx.fillStyle = baseHex;
  cCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#7a7a7a';
  rCtx.fillRect(0, 0, size, size);

  // Horizontal brushed grain & scratches
  for (let i = 0; i < 420; i++) {
    const y = Math.random() * size;
    const x = Math.random() * size;
    const len = 18 + Math.random() * 80;
    const light = Math.random() > 0.5;
    cCtx.strokeStyle = light ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.09)';
    cCtx.lineWidth = 1;
    cCtx.beginPath();
    cCtx.moveTo(x, y);
    cCtx.lineTo(x + len, y + (Math.random() - 0.5) * 3);
    cCtx.stroke();

    bCtx.strokeStyle = light ? 'rgba(220,220,220,0.14)' : 'rgba(40,40,40,0.14)';
    bCtx.beginPath();
    bCtx.moveTo(x, y);
    bCtx.lineTo(x + len, y);
    bCtx.stroke();
  }

  // Border panel bevel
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

  // Subtle scanlines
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

export function createMonitorTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 192;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#031218';
  ctx.fillRect(0, 0, 256, 192);

  ctx.strokeStyle = 'rgba(57, 229, 198, 0.18)';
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

  // ECG bio-waveform
  ctx.strokeStyle = '#39e5c6';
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
  ctx.fillStyle = '#39e5c6';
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

  // Armor ribs
  ctx.fillStyle = '#2d3f4d';
  ctx.fillRect(16, 24, 224, 180);
  ctx.fillRect(16, 290, 224, 198);

  // Hazard stripe across middle lock bar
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
