import * as THREE from 'three';
import {
  createBrushedMetalTextures,
  createCircleSpriteTexture,
  createFabricTextures,
  hasCanvasBackend,
} from './textures';

export const BOAT_DECK_Y = 3.88;

export interface RescueBoatModel {
  group: THREE.Group;
  boardRing: THREE.Mesh;
  localDeckY: number;
  cockpitOffsetZ: number;
  updateAnimation: (
    dt: number,
    nowMs: number,
    baseY: number,
    baseZ: number,
    sailing: boolean,
    showBoardRing: boolean
  ) => number;
  reset: (baseY: number, baseZ: number) => void;
}

function createHelmDisplayTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.scale(2, 2); // draw in 256x128 space at 2x device resolution
  ctx.fillStyle = '#071b26';
  ctx.fillRect(0, 0, 256, 128);
  ctx.strokeStyle = '#39e5c6';
  ctx.lineWidth = 2;
  ctx.strokeRect(4, 4, 248, 120);

  // Chart grid + coastline route plot
  ctx.strokeStyle = 'rgba(57,229,198,0.14)';
  ctx.lineWidth = 1;
  for (let gx = 16; gx < 256; gx += 24) {
    ctx.beginPath();
    ctx.moveTo(gx, 8);
    ctx.lineTo(gx, 120);
    ctx.stroke();
  }
  for (let gy = 16; gy < 128; gy += 24) {
    ctx.beginPath();
    ctx.moveTo(8, gy);
    ctx.lineTo(248, gy);
    ctx.stroke();
  }
  ctx.strokeStyle = '#39e5c6';
  ctx.lineWidth = 2;
  ctx.setLineDash([6, 4]);
  ctx.beginPath();
  ctx.moveTo(30, 100);
  ctx.lineTo(96, 84);
  ctx.lineTo(150, 58);
  ctx.lineTo(216, 40);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = '#ffb703';
  for (const [wx, wy] of [
    [96, 84],
    [150, 58],
  ]) {
    ctx.beginPath();
    ctx.arc(wx, wy, 4, 0, Math.PI * 2);
    ctx.fill();
  }
  // Own-ship marker + range rings
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(30, 100, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(57,229,198,0.35)';
  for (const r of [24, 48, 72]) {
    ctx.beginPath();
    ctx.arc(128, 108, r, Math.PI * 1.1, Math.PI * 1.9);
    ctx.stroke();
  }
  // Data blocks: depth, fuel, engine temps
  ctx.fillStyle = 'rgba(57,229,198,0.85)';
  ctx.font = 'bold 11px monospace';
  ctx.fillText('DEPTH 12.4M', 176, 92);
  ctx.fillText('FUEL 78%', 176, 106);
  ctx.fillStyle = '#2ed573';
  ctx.font = 'bold 12px monospace';
  ctx.fillText('AUTOPILOT: SAFE HARBOR READY', 18, 114);
  ctx.fillStyle = '#39e5c6';
  ctx.font = 'bold 14px monospace';
  ctx.fillText('HDG 000°  SPD 14.2 KN', 18, 26);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Analog gauge cluster + switch panel face for the helm console. */
function createGaugePanelTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 192;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#10181e';
  ctx.fillRect(0, 0, 512, 192);
  ctx.strokeStyle = '#2a3944';
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, 504, 184);

  const dial = (cx: number, cy: number, r: number, label: string, frac: number, col: string) => {
    ctx.fillStyle = '#e8eef2';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = col;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, cy, r - 2, Math.PI * 0.75, Math.PI * 0.75 + frac * Math.PI * 1.5);
    ctx.stroke();
    ctx.strokeStyle = '#22303a';
    ctx.lineWidth = 2;
    for (let t = 0; t <= 8; t++) {
      const a = Math.PI * 0.75 + (t / 8) * Math.PI * 1.5;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * (r - 9), cy + Math.sin(a) * (r - 9));
      ctx.lineTo(cx + Math.cos(a) * (r - 2), cy + Math.sin(a) * (r - 2));
      ctx.stroke();
    }
    const na = Math.PI * 0.75 + frac * Math.PI * 1.5;
    ctx.strokeStyle = '#c0392b';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(na) * (r - 12), cy + Math.sin(na) * (r - 12));
    ctx.stroke();
    ctx.fillStyle = '#22303a';
    ctx.font = 'bold 13px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(label, cx, cy + r + 18);
  };
  dial(80, 74, 52, 'RPM', 0.62, '#1d7a8c');
  dial(200, 74, 52, 'RPM', 0.58, '#1d7a8c');
  dial(320, 74, 40, 'TRIM', 0.45, '#c0392b');
  dial(420, 74, 40, 'VOLTS', 0.8, '#2e7d32');

  // Switch + indicator row along the bottom
  const swCols = ['#2ed573', '#ffb703', '#ff4757', '#39e5c6', '#ffffff', '#2ed573'];
  for (let i = 0; i < 6; i++) {
    const x = 60 + i * 72;
    ctx.fillStyle = '#0a0f13';
    ctx.fillRect(x - 14, 150, 28, 20);
    ctx.fillStyle = swCols[i];
    ctx.beginPath();
    ctx.arc(x, 160, 6, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Transom name board. */
function createNameBoardTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#101e2c';
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = '#c9a13a';
  ctx.lineWidth = 5;
  ctx.strokeRect(8, 8, 496, 112);
  ctx.fillStyle = '#eef3f7';
  ctx.font = 'bold 44px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('NIGERO RESCUE', 256, 58);
  ctx.fillStyle = '#c9a13a';
  ctx.font = 'bold 22px monospace';
  ctx.fillText('HARBOR-07 · SECTOR 7', 256, 94);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function createTeakDeckTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 1024;
  const ctx = c.getContext('2d')!;
  ctx.scale(2, 2); // draw in 256x512 space at 2x device resolution
  ctx.fillStyle = '#8b603c';
  ctx.fillRect(0, 0, 256, 512);

  // Yacht teak: long planks with butt joints, wavy grain, knots, bunged screws
  const plankCount = 12;
  const plankW = 256 / plankCount;
  for (let i = 0; i < plankCount; i++) {
    const tone = i % 2 === 0 ? '#8c613c' : '#7f5534';
    ctx.fillStyle = tone;
    ctx.fillRect(i * plankW + 1, 0, plankW - 2, 512);

    // Wavy grain lines running the length of the plank
    for (let g = 0; g < 7; g++) {
      const gx = i * plankW + 3 + g * 2.8 + Math.sin(i * 7 + g) * 1.2;
      ctx.strokeStyle =
        g % 2 ? 'rgba(46,26,12,0.20)' : 'rgba(214,178,128,0.13)';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(gx, -4);
      for (let y = 0; y <= 512; y += 64) {
        ctx.lineTo(gx + Math.sin(y * 0.03 + g * 2 + i) * 1.6, y);
      }
      ctx.stroke();
    }
    // Butt joints (staggered per plank) + teak bung screw plugs on the seams
    const jointY = ((i * 173) % 380) + 60;
    ctx.fillStyle = '#221710';
    ctx.fillRect(i * plankW, jointY, plankW, 2.5);
    for (let sy = 26; sy < 512; sy += 52) {
      ctx.fillStyle = '#4a3018';
      ctx.beginPath();
      ctx.arc(i * plankW + plankW / 2, sy + (i % 3) * 9, 2.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,220,170,0.25)';
      ctx.beginPath();
      ctx.arc(i * plankW + plankW / 2 - 0.7, sy + (i % 3) * 9 - 0.7, 0.9, 0, Math.PI * 2);
      ctx.fill();
    }
    // Occasional knot
    if (i % 3 === 1) {
      const kx = i * plankW + plankW / 2;
      const ky = 90 + (i * 97) % 330;
      const kg = ctx.createRadialGradient(kx, ky, 1, kx, ky, 7);
      kg.addColorStop(0, 'rgba(30,16,6,0.8)');
      kg.addColorStop(0.6, 'rgba(70,42,18,0.45)');
      kg.addColorStop(1, 'rgba(70,42,18,0)');
      ctx.fillStyle = kg;
      ctx.beginPath();
      ctx.arc(kx, ky, 7, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = '#221710';
    ctx.fillRect(i * plankW, 0, 2, 512);
  }
  // Sun-silvered wear patches + salt sheen streaks
  for (let i = 0; i < 16; i++) {
    const px = Math.random() * 256;
    const py = Math.random() * 512;
    const rad = 16 + Math.random() * 42;
    const grad = ctx.createRadialGradient(px, py, 2, px, py, rad);
    grad.addColorStop(0, 'rgba(214,196,160,0.10)');
    grad.addColorStop(1, 'rgba(214,196,160,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(px, py, rad, 0, Math.PI * 2);
    ctx.fill();
  }
  // Margin board border & transom caulk
  ctx.strokeStyle = '#221710';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, 252, 508);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 16;
  return tex;
}

/**
 * Isolated AAA Rescue / Escape Yacht & Patrol Boat module:
 * - Zero coplanar Z-fighting floor/hull layering
 * - Procedural teak planked deck, wraparound lounge, table, twin bolster seats
 * - Aerodynamic T-Top canopy with rotating radar dome, VHF whip & LED floodlights
 * - Helm station with 3-spoke brushed steering wheel, throttle levers, GPS & analog gauges
 * - Bow anchor + cleats + hull fenders + twin spinning outboards + GLSL stern wake shader
 */
export function createRescueBoatModel(boatBaseY: number): RescueBoatModel {
  const boatGroup = new THREE.Group();
  const localDeckY = BOAT_DECK_Y - boatBaseY;

  const wakeUniforms = {
    uTime: { value: 0 },
    uSpeed: { value: 0 },
  };

  // Stylized PBR skins (guarded for headless node tests where document is absent)
  const hullWhiteTex = hasCanvasBackend() ? createBrushedMetalTextures('#dfe8ef') : null;
  const hullNavyTex = hasCanvasBackend() ? createBrushedMetalTextures('#1d3d5c') : null;
  const cushionTex = createFabricTextures('#ddd6c4', 4);
  const bolsterTex = createFabricTextures('#1c4566', 4);

  // Gloss fiberglass hull material enhanced with animated waterline wet sheen
  const hullWhiteMat = new THREE.MeshStandardMaterial({
    ...(hullWhiteTex
      ? { map: hullWhiteTex.map, bumpMap: hullWhiteTex.bumpMap, bumpScale: 0.006, roughnessMap: hullWhiteTex.roughnessMap }
      : {}),
    color: hullWhiteTex ? 0xffffff : 0xeef3f7,
    roughness: 0.34,
    metalness: 0.18,
  });
  hullWhiteMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = wakeUniforms.uTime;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         varying float vBoatLocalY;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vBoatLocalY = position.y;`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform float uTime;
         varying float vBoatLocalY;`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
         float wetBand = smoothstep(0.18, -0.05, vBoatLocalY);
         roughnessFactor = mix(roughnessFactor, 0.05, wetBand);`
      );
  };

  const hullNavyMat = new THREE.MeshStandardMaterial({
    ...(hullNavyTex
      ? { map: hullNavyTex.map, bumpMap: hullNavyTex.bumpMap, bumpScale: 0.006, roughnessMap: hullNavyTex.roughnessMap }
      : {}),
    color: hullNavyTex ? 0xffffff : 0x133856,
    roughness: 0.42,
    metalness: 0.26,
  });
  const stripeMat = new THREE.MeshStandardMaterial({
    color: 0xc93b3b,
    roughness: 0.28,
    metalness: 0.18,
  });
  const teakTex = createTeakDeckTexture();
  const teakDeckMat = new THREE.MeshStandardMaterial({
    color: teakTex ? 0xffffff : 0x7b5638,
    ...(teakTex ? { map: teakTex, bumpMap: teakTex, bumpScale: 0.018 } : {}),
    roughness: 0.62,
    metalness: 0.06,
  });
  const cushionMat = new THREE.MeshStandardMaterial({
    ...(cushionTex ? { map: cushionTex.map, bumpMap: cushionTex.bumpMap, bumpScale: 0.01 } : {}),
    color: cushionTex ? 0xffffff : 0xe6e0d4,
    roughness: 0.72,
  });
  const bolsterAccentMat = new THREE.MeshStandardMaterial({
    ...(bolsterTex ? { map: bolsterTex.map, bumpMap: bolsterTex.bumpMap, bumpScale: 0.01 } : {}),
    color: bolsterTex ? 0xffffff : 0x1c4566,
    roughness: 0.65,
  });
  const bronzeMat = new THREE.MeshStandardMaterial({
    color: 0x9a7b4f,
    roughness: 0.34,
    metalness: 0.9,
  });
  const steelTrimMat = new THREE.MeshStandardMaterial({
    color: 0x748696,
    roughness: 0.22,
    metalness: 0.9,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x112a38,
    roughness: 0.08,
    metalness: 0.65,
    transparent: true,
    opacity: 0.72,
  });
  const gunmetalMat = new THREE.MeshStandardMaterial({
    color: 0x192026,
    roughness: 0.34,
    metalness: 0.84,
  });

  // Sculpted planing hull silhouette
  const hullShape = new THREE.Shape();
  hullShape.moveTo(-1.2, 2.38);
  hullShape.lineTo(1.2, 2.38);
  hullShape.quadraticCurveTo(1.4, 0.35, 1.16, -1.35);
  hullShape.quadraticCurveTo(0.76, -2.55, 0, -3.22);
  hullShape.quadraticCurveTo(-0.76, -2.55, -1.16, -1.35);
  hullShape.quadraticCurveTo(-1.4, 0.35, -1.2, 2.38);

  // Lower Deep-V Hull (top surface strictly at y = +0.11 — well below deck y = +0.34, zero Z-fighting!)
  const lowerHullGeo = new THREE.ExtrudeGeometry(hullShape, {
    depth: 0.42,
    bevelEnabled: true,
    bevelSegments: 3,
    bevelSize: 0.11,
    bevelThickness: 0.08,
  });
  lowerHullGeo.rotateX(Math.PI / 2);
  const lowerHull = new THREE.Mesh(lowerHullGeo, hullNavyMat);
  lowerHull.position.y = 0.03;
  boatGroup.add(lowerHull);

  // Upper Bilge / Topside Hull Shell (top surface strictly at localDeckY - 0.07 -> zero overlap with teak deck!)
  const upperHullGeo = new THREE.ExtrudeGeometry(hullShape, {
    depth: 0.22,
    bevelEnabled: true,
    bevelSegments: 2,
    bevelSize: 0.06,
    bevelThickness: 0.04,
  });
  upperHullGeo.rotateX(Math.PI / 2);
  const upperHull = new THREE.Mesh(upperHullGeo, hullWhiteMat);
  upperHull.scale.set(1.03, 1.0, 1.02);
  upperHull.position.y = localDeckY - 0.11;
  boatGroup.add(upperHull);

  // Crimson waterline boot stripe & Dark Rub-Rail Bumper Molding
  const bootStripe = new THREE.Mesh(upperHullGeo, stripeMat);
  bootStripe.scale.set(1.052, 0.24, 1.028);
  bootStripe.position.y = localDeckY - 0.18;
  boatGroup.add(bootStripe);

  // Teak-Planked Interior Cockpit Deck (top face cleanly raised at localDeckY + 0.02!)
  const teakFloor = new THREE.Mesh(
    new THREE.BoxGeometry(2.04, 0.06, 4.18),
    teakDeckMat
  );
  teakFloor.position.set(0, localDeckY - 0.01, 0.14);
  boatGroup.add(teakFloor);

  // Aft Teak Swim / Boarding Platform strictly behind floor (z = 2.48, no overlap!)
  const swimPlatform = new THREE.Mesh(
    new THREE.BoxGeometry(2.18, 0.08, 0.56),
    teakDeckMat
  );
  swimPlatform.position.set(0, localDeckY + 0.01, 2.51);
  boatGroup.add(swimPlatform);

  // Deep-V keel fin running the hull bottom centerline
  const keel = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.16, 3.1), hullNavyMat);
  keel.position.set(0, -0.52, 0.35);
  keel.rotation.x = 0.06;
  boatGroup.add(keel);

  // Hull strakes: stepped chines along both quarters that catch the light
  for (const bs of [-1, 1]) {
    for (const [sy, sxOff] of [
      [localDeckY - 0.3, 1.3],
      [localDeckY - 0.05, 1.34],
    ] as const) {
      const strake = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.05, 3.9), hullNavyMat);
      strake.position.set(bs * sxOff, sy, 0.35);
      strake.rotation.y = bs * -0.045;
      boatGroup.add(strake);
    }
  }

  // Transom name board + trim plate facing the swim platform
  const nameTex = createNameBoardTexture();
  const nameBoard = new THREE.Mesh(
    new THREE.BoxGeometry(1.15, 0.3, 0.04),
    new THREE.MeshStandardMaterial({
      ...(nameTex ? { map: nameTex } : {}),
      color: nameTex ? 0xffffff : 0x101e2c,
      roughness: 0.4,
      metalness: 0.3,
    })
  );
  nameBoard.position.set(0, localDeckY - 0.08, 2.42);
  boatGroup.add(nameBoard);

  // Boarding swim ladder on the stern (rails + 3 rungs) off the platform edge
  const ladderGroup = new THREE.Group();
  ladderGroup.position.set(0.78, 0, 2.82);
  for (const lx of [-0.16, 0.16]) {
    const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.85, 10), steelTrimMat);
    rail.position.set(lx, localDeckY - 0.25, 0);
    ladderGroup.add(rail);
  }
  for (const ry of [localDeckY - 0.05, localDeckY - 0.32, localDeckY - 0.58]) {
    const rung = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, 0.34, 10), steelTrimMat);
    rung.rotation.z = Math.PI / 2;
    rung.position.set(0, ry, 0);
    ladderGroup.add(rung);
  }
  boatGroup.add(ladderGroup);

  // Port & Starboard Sculpted Bulwarks, Padded Coaming, Rub Rails, Chrome Cleats & Mooring Fenders
  for (const bs of [-1, 1]) {
    const gunwale = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.64, 4.46),
      hullWhiteMat
    );
    gunwale.position.set(bs * 1.14, localDeckY + 0.28, 0.08);
    boatGroup.add(gunwale);

    const rubRail = new THREE.Mesh(
      new THREE.BoxGeometry(0.06, 0.07, 4.5),
      gunmetalMat
    );
    rubRail.position.set(bs * 1.27, localDeckY + 0.14, 0.08);
    boatGroup.add(rubRail);

    const grabRail = new THREE.Mesh(
      new THREE.CylinderGeometry(0.024, 0.024, 3.65, 10),
      steelTrimMat
    );
    grabRail.rotation.x = Math.PI / 2;
    grabRail.position.set(bs * 1.14, localDeckY + 0.68, -0.05);
    boatGroup.add(grabRail);

    const paddedSide = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.11, 2.0, 6, 10),
      cushionMat
    );
    paddedSide.rotation.x = Math.PI / 2;
    paddedSide.scale.set(1.2, 0.9, 1.0);
    paddedSide.position.set(bs * 0.9, localDeckY + 0.22, 0.72);
    boatGroup.add(paddedSide);

    // Chrome cleats (base + crossbar) & hanging white mooring fenders on lines
    for (const cz of [-1.2, 0.85, 1.85]) {
      const cleat = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.035, 0.16), steelTrimMat);
      cleat.position.set(bs * 1.14, localDeckY + 0.615, cz);
      boatGroup.add(cleat);
      const cleatBar = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.022, 0.045), steelTrimMat);
      cleatBar.position.set(bs * 1.14, localDeckY + 0.645, cz);
      boatGroup.add(cleatBar);
    }
    for (const fz of [-0.7, 0.85, 1.8]) {
      const fender = new THREE.Mesh(new THREE.CapsuleGeometry(0.105, 0.26, 6, 12), hullWhiteMat);
      fender.position.set(bs * 1.34, localDeckY - 0.08, fz);
      boatGroup.add(fender);
      const fenderLine = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.34, 6), gunmetalMat);
      fenderLine.position.set(bs * 1.3, localDeckY + 0.22, fz);
      fenderLine.rotation.z = bs * 0.18;
      boatGroup.add(fenderLine);
    }

    // Fuel filler cap + drink holder recess on the gunwale cap rail
    const fuelCap = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.055, 0.025, 16), steelTrimMat);
    fuelCap.position.set(bs * 1.14, localDeckY + 0.615, -0.9);
    boatGroup.add(fuelCap);
    const holder = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.04, 0.02, 16), gunmetalMat);
    holder.position.set(bs * 1.14, localDeckY + 0.605, 1.35);
    boatGroup.add(holder);
  }

  // Forward Foredeck Sunpad, Stainless Anchor Roller & Chrome Anchor
  const foredeck = new THREE.Mesh(
    new THREE.BoxGeometry(2.02, 0.34, 1.72),
    hullWhiteMat
  );
  foredeck.position.set(0, localDeckY + 0.2, -1.66);
  boatGroup.add(foredeck);

  const bowCushion = new THREE.Mesh(
    new THREE.BoxGeometry(1.58, 0.12, 1.28),
    cushionMat
  );
  bowCushion.position.set(0, localDeckY + 0.4, -1.66);
  boatGroup.add(bowCushion);
  // Sunpad cushion seams + accent piping strips
  for (const sz of [-1.95, -1.66, -1.37]) {
    const seam = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.014, 0.03), bolsterAccentMat);
    seam.position.set(0, localDeckY + 0.465, sz);
    boatGroup.add(seam);
  }

  // Flush foredeck hatch with hinge knuckles + recessed handle
  const hatch = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.07, 0.82), hullWhiteMat);
  hatch.position.set(0, localDeckY + 0.4, -1.05);
  boatGroup.add(hatch);
  const hatchTrim = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.025, 0.86), gunmetalMat);
  hatchTrim.position.set(0, localDeckY + 0.372, -1.05);
  boatGroup.add(hatchTrim);
  for (const hx of [-0.2, 0, 0.2]) {
    const hinge = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.09, 8), steelTrimMat);
    hinge.rotation.z = Math.PI / 2;
    hinge.position.set(hx, localDeckY + 0.43, -0.65);
    boatGroup.add(hinge);
  }
  const hatchHandle = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.012, 8, 16, Math.PI), steelTrimMat);
  hatchHandle.rotation.x = Math.PI / 2;
  hatchHandle.position.set(0, localDeckY + 0.44, -1.32);
  boatGroup.add(hatchHandle);

  // Anchor roller + proper plow anchor (shank, stock bar, twin flukes)
  const anchorRoller = new THREE.Mesh(
    new THREE.BoxGeometry(0.14, 0.08, 0.38),
    steelTrimMat
  );
  anchorRoller.position.set(0, localDeckY + 0.38, -2.95);
  const rollerWheel = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.05, 14), gunmetalMat);
  rollerWheel.rotation.z = Math.PI / 2;
  rollerWheel.position.set(0, localDeckY + 0.44, -3.08);
  boatGroup.add(anchorRoller, rollerWheel);

  const anchorGroup = new THREE.Group();
  anchorGroup.position.set(0, localDeckY + 0.3, -3.18);
  anchorGroup.rotation.x = 0.5;
  const shank = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.5, 0.07), steelTrimMat);
  anchorGroup.add(shank);
  const stock = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.045, 0.045), steelTrimMat);
  stock.position.y = 0.18;
  anchorGroup.add(stock);
  for (const fs of [-1, 1]) {
    const fluke = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.22, 4), steelTrimMat);
    fluke.scale.set(1, 1, 0.35);
    fluke.position.set(fs * 0.11, -0.28, 0.03);
    fluke.rotation.z = fs * 0.7;
    fluke.rotation.x = Math.PI;
    anchorGroup.add(fluke);
  }
  const anchorRing = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.012, 8, 14), steelTrimMat);
  anchorRing.position.y = 0.3;
  anchorGroup.add(anchorRing);
  boatGroup.add(anchorGroup);

  // Windlass drum + coiled chain pile behind the hatch
  const windlass = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.16, 16), gunmetalMat);
  windlass.rotation.z = Math.PI / 2;
  windlass.position.set(0, localDeckY + 0.44, -2.35);
  boatGroup.add(windlass);
  const windlassBase = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.07, 0.2), hullWhiteMat);
  windlassBase.position.set(0, localDeckY + 0.38, -2.35);
  boatGroup.add(windlassBase);
  for (let ring = 0; ring < 3; ring++) {
    const chainCoil = new THREE.Mesh(new THREE.TorusGeometry(0.09 - ring * 0.016, 0.016, 8, 20), steelTrimMat);
    chainCoil.rotation.x = Math.PI / 2;
    chainCoil.position.set(0.32, localDeckY + 0.48 + ring * 0.026, -2.3);
    boatGroup.add(chainCoil);
  }

  for (const bs of [-1, 1]) {
    const bowRail = new THREE.Mesh(
      new THREE.CylinderGeometry(0.024, 0.024, 1.88, 10),
      steelTrimMat
    );
    bowRail.rotation.x = Math.PI / 2;
    bowRail.rotation.y = bs * -0.28;
    bowRail.position.set(bs * 0.56, localDeckY + 0.72, -2.08);
    boatGroup.add(bowRail);
    // Stanchion posts dropping the bow rail to the foredeck + mid rail
    for (const pz of [-1.5, -2.05, -2.6]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.02, 0.34, 8), steelTrimMat);
      post.position.set(bs * (0.78 - Math.abs(pz + 2.05) * 0.12), localDeckY + 0.55, pz);
      boatGroup.add(post);
      const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.04, 0.018, 10), steelTrimMat);
      foot.position.set(post.position.x, localDeckY + 0.39, pz);
      boatGroup.add(foot);
    }
    const midRail = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 1.7, 8), steelTrimMat);
    midRail.rotation.x = Math.PI / 2;
    midRail.rotation.y = bs * -0.28;
    midRail.position.set(bs * 0.58, localDeckY + 0.55, -2.08);
    boatGroup.add(midRail);
  }

  // Helm Console, Curved Wrap Windshield, Chartplotter GPS, Twin Gauges, 3-Spoke Wheel, Dual Throttles
  const consoleBox = new THREE.Mesh(
    new THREE.BoxGeometry(1.1, 0.94, 0.86),
    hullWhiteMat
  );
  consoleBox.position.set(0, localDeckY + 0.44, -0.58);
  boatGroup.add(consoleBox);

  const consoleTopTrim = new THREE.Mesh(
    new THREE.BoxGeometry(1.12, 0.12, 0.82),
    gunmetalMat
  );
  consoleTopTrim.position.set(0, localDeckY + 0.92, -0.58);
  boatGroup.add(consoleTopTrim);

  const windshield = new THREE.Mesh(
    new THREE.BoxGeometry(1.16, 0.54, 0.05),
    glassMat
  );
  windshield.rotation.x = 0.46;
  windshield.position.set(0, localDeckY + 1.18, -0.78);
  boatGroup.add(windshield);

  const gpsTex = createHelmDisplayTexture();
  const gpsScreen = new THREE.Mesh(
    new THREE.PlaneGeometry(0.42, 0.22),
    new THREE.MeshBasicMaterial({
      ...(gpsTex ? { map: gpsTex } : {}),
      color: gpsTex ? 0xffffff : 0x39e5c6,
    })
  );
  gpsScreen.rotation.x = -0.35;
  gpsScreen.position.set(-0.22, localDeckY + 0.86, -0.14);
  boatGroup.add(gpsScreen);

  // Twin Analog RPM Gauges
  for (const gx of [0.08, 0.22]) {
    const gauge = new THREE.Mesh(
      new THREE.CylinderGeometry(0.048, 0.048, 0.02, 14),
      new THREE.MeshBasicMaterial({ color: 0x39e5c6 })
    );
    gauge.rotation.x = Math.PI / 2 - 0.35;
    gauge.position.set(gx, localDeckY + 0.9, -0.15);
    boatGroup.add(gauge);
  }

  // Analog gauge cluster panel spanning the console aft face (behind GPS/wheel)
  const gaugeTex = createGaugePanelTexture();
  const gaugePanel = new THREE.Mesh(
    new THREE.PlaneGeometry(1.0, 0.375),
    new THREE.MeshBasicMaterial({
      ...(gaugeTex ? { map: gaugeTex } : {}),
      color: gaugeTex ? 0xffffff : 0x10181e,
    })
  );
  gaugePanel.position.set(0, localDeckY + 0.8, -0.143);
  gaugePanel.rotation.x = -0.06;
  boatGroup.add(gaugePanel);

  // Toggle switch row standing proud of the lower panel edge
  for (let ti = 0; ti < 5; ti++) {
    const tx = -0.36 + ti * 0.18;
    const toggle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.009, 0.013, 0.045, 8),
      ti === 2 ? stripeMat : gunmetalMat
    );
    toggle.rotation.x = Math.PI / 2 - 0.5;
    toggle.position.set(tx, localDeckY + 0.655, -0.115);
    boatGroup.add(toggle);
  }

  // Magnetic compass: binnacle base + glass dome + floating card ball
  const compassBase = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.065, 0.05, 14), gunmetalMat);
  compassBase.position.set(-0.38, localDeckY + 1.0, -0.5);
  boatGroup.add(compassBase);
  const compassBall = new THREE.Mesh(
    new THREE.SphereGeometry(0.052, 18, 12),
    new THREE.MeshStandardMaterial({ color: 0x22303a, roughness: 0.25, metalness: 0.2 })
  );
  compassBall.position.set(-0.38, localDeckY + 1.05, -0.5);
  boatGroup.add(compassBall);
  const compassBand = new THREE.Mesh(new THREE.TorusGeometry(0.052, 0.008, 8, 20), bronzeMat);
  compassBand.rotation.x = Math.PI / 2;
  compassBand.position.copy(compassBall.position);
  boatGroup.add(compassBand);
  const compassDome = new THREE.Mesh(
    new THREE.SphereGeometry(0.062, 18, 12, 0, Math.PI * 2, 0, Math.PI / 2),
    glassMat
  );
  compassDome.position.set(-0.38, localDeckY + 1.03, -0.5);
  boatGroup.add(compassDome);

  // Twin air horns on the console top front edge
  for (const hx of [-0.28, 0.28]) {
    const horn = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.042, 0.2, 12), steelTrimMat);
    horn.rotation.x = -Math.PI / 2 + 0.12;
    horn.position.set(hx, localDeckY + 1.02, -0.88);
    boatGroup.add(horn);
    const hornMount = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.07, 0.04), gunmetalMat);
    hornMount.position.set(hx, localDeckY + 0.97, -0.82);
    boatGroup.add(hornMount);
  }

  // VHF radio box on the console starboard cheek with knobs + mic clip
  const vhf = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.16, 0.3), gunmetalMat);
  vhf.position.set(0.575, localDeckY + 0.68, -0.5);
  boatGroup.add(vhf);
  for (const kz of [-0.58, -0.42]) {
    const vknob = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.025, 10), steelTrimMat);
    vknob.rotation.z = Math.PI / 2;
    vknob.position.set(0.61, localDeckY + 0.68, kz);
    boatGroup.add(vknob);
  }
  const mic = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.09, 0.055), gunmetalMat);
  mic.position.set(0.6, localDeckY + 0.52, -0.38);
  mic.rotation.x = 0.2;
  boatGroup.add(mic);

  // 3-Spoke Brushed Steel Steering Wheel
  const helmGroup = new THREE.Group();
  helmGroup.position.set(0.24, localDeckY + 0.8, -0.09);
  helmGroup.rotation.x = 0.52;
  const wheelRim = new THREE.Mesh(
    new THREE.TorusGeometry(0.16, 0.02, 8, 22),
    gunmetalMat
  );
  helmGroup.add(wheelRim);
  // Steering column + hub cap reaching back into the console
  const wheelColumn = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.035, 0.2, 12), steelTrimMat);
  wheelColumn.rotation.x = Math.PI / 2;
  wheelColumn.position.z = -0.09;
  helmGroup.add(wheelColumn);
  const wheelHub = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.035, 14), steelTrimMat);
  wheelHub.rotation.x = Math.PI / 2;
  helmGroup.add(wheelHub);
  for (let s = 0; s < 3; s++) {
    const spoke = new THREE.Mesh(
      new THREE.BoxGeometry(0.02, 0.15, 0.015),
      steelTrimMat
    );
    const a = (s * Math.PI * 2) / 3;
    spoke.rotation.z = a;
    spoke.position.set(-Math.sin(a) * 0.075, Math.cos(a) * 0.075, 0);
    helmGroup.add(spoke);
  }
  boatGroup.add(helmGroup);

  // Twin Chrome Throttle Levers
  const throttleBase = new THREE.Mesh(
    new THREE.BoxGeometry(0.14, 0.16, 0.16),
    steelTrimMat
  );
  throttleBase.position.set(0.46, localDeckY + 0.8, -0.22);
  boatGroup.add(throttleBase);
  for (const tx of [-0.03, 0.03]) {
    const lever = new THREE.Mesh(
      new THREE.CylinderGeometry(0.012, 0.012, 0.14, 8),
      gunmetalMat
    );
    lever.rotation.x = -0.35;
    lever.position.set(0.46 + tx, localDeckY + 0.92, -0.22);
    boatGroup.add(lever);
  }

  // Twin Captain/Passenger bolster helm seats: cushions, leaning backrests
  // with accent stripes + headrests, pedestals and foot rings. Kept forward
  // (backrest aft face ≈ z 0.72) so the boarding ring at z 0.92 stays clear.
  for (const sx of [-0.27, 0.27]) {
    const seatBase = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.16, 0.48), bolsterAccentMat);
    seatBase.position.set(sx, localDeckY + 0.24, 0.32);
    boatGroup.add(seatBase);
    const seatCushion = new THREE.Mesh(new THREE.BoxGeometry(0.47, 0.14, 0.45), cushionMat);
    seatCushion.position.set(sx, localDeckY + 0.38, 0.32);
    boatGroup.add(seatCushion);

    const backrest = new THREE.Group();
    backrest.position.set(sx, localDeckY + 0.45, 0.56);
    backrest.rotation.x = 0.18;
    const backPad = new THREE.Mesh(new THREE.BoxGeometry(0.47, 0.55, 0.12), cushionMat);
    backPad.position.y = 0.27;
    backrest.add(backPad);
    const backStripe = new THREE.Mesh(new THREE.BoxGeometry(0.47, 0.1, 0.02), bolsterAccentMat);
    backStripe.position.set(0, 0.38, -0.062);
    backrest.add(backStripe);
    const headrest = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.14, 0.09), bolsterAccentMat);
    headrest.position.set(0, 0.6, 0.01);
    backrest.add(headrest);
    boatGroup.add(backrest);

    // Suspension pedestal + deck disc + foot ring
    const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.075, 0.26, 14), gunmetalMat);
    pedestal.position.set(sx, localDeckY + 0.11, 0.34);
    boatGroup.add(pedestal);
    const pedBase = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 0.03, 18), gunmetalMat);
    pedBase.position.set(sx, localDeckY + 0.035, 0.34);
    boatGroup.add(pedBase);
    const footRing = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.016, 8, 20), steelTrimMat);
    footRing.rotation.x = Math.PI / 2;
    footRing.position.set(sx, localDeckY + 0.16, 0.3);
    boatGroup.add(footRing);
  }

  // Fire extinguisher bottle clamped by the helm seat pedestal
  const extinguisher = new THREE.Group();
  extinguisher.position.set(0.52, localDeckY + 0.02, 0.52);
  const extBody = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.042, 0.22, 14), stripeMat);
  extBody.position.y = 0.11;
  extinguisher.add(extBody);
  const extTop = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.03, 0.05, 10), steelTrimMat);
  extTop.position.y = 0.24;
  extinguisher.add(extTop);
  const extNozzle = new THREE.Mesh(new THREE.ConeGeometry(0.02, 0.07, 10), gunmetalMat);
  extNozzle.rotation.z = 0.9;
  extNozzle.position.set(0.045, 0.25, 0);
  extinguisher.add(extNozzle);
  boatGroup.add(extinguisher);

  // Sculpted Aerodynamic T-Top Roof Canopy + Tripod Arch + Rotating Marine Radar Dome + VHF Antenna
  for (const bs of [-1, 1]) {
    const rearLeg = new THREE.Mesh(
      new THREE.CylinderGeometry(0.034, 0.04, 1.66, 10),
      steelTrimMat
    );
    rearLeg.position.set(bs * 0.98, localDeckY + 1.08, 0.26);
    const frontLeg = new THREE.Mesh(
      new THREE.CylinderGeometry(0.03, 0.034, 1.68, 10),
      steelTrimMat
    );
    frontLeg.rotation.x = 0.24;
    frontLeg.position.set(bs * 0.72, localDeckY + 1.1, -0.45);
    boatGroup.add(rearLeg, frontLeg);
  }

  const tTopCanopy = new THREE.Mesh(
    new THREE.BoxGeometry(2.16, 0.09, 1.65),
    hullWhiteMat
  );
  tTopCanopy.position.set(0, localDeckY + 1.92, -0.05);
  const tTopTrim = new THREE.Mesh(
    new THREE.BoxGeometry(2.2, 0.04, 1.69),
    bolsterAccentMat
  );
  tTopTrim.position.set(0, localDeckY + 1.88, -0.05);
  boatGroup.add(tTopCanopy, tTopTrim);
  // Roof stiffening ribs + underside LED courtesy light bars + speakers
  for (const rz of [-0.5, -0.05, 0.4]) {
    const rib = new THREE.Mesh(new THREE.BoxGeometry(2.18, 0.025, 0.06), gunmetalMat);
    rib.position.set(0, localDeckY + 1.975, rz);
    boatGroup.add(rib);
  }
  const tTopLightMat = new THREE.MeshBasicMaterial({ color: 0xd8f4ff });
  for (const lx of [-0.55, 0.55]) {
    const lightBar = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.025, 0.09), tTopLightMat);
    lightBar.position.set(lx, localDeckY + 1.845, -0.55);
    boatGroup.add(lightBar);
  }
  for (const sx of [-0.92, 0.92]) {
    const speaker = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.09, 0.2), gunmetalMat);
    speaker.position.set(sx, localDeckY + 1.82, 0.55);
    boatGroup.add(speaker);
    const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.065, 0.02, 14), steelTrimMat);
    cone.position.set(sx, localDeckY + 1.77, 0.55);
    boatGroup.add(cone);
  }

  // Rotating Marine Radar Radome + VHF Whip Antenna on T-Top
  const radarDome = new THREE.Mesh(
    new THREE.CylinderGeometry(0.24, 0.26, 0.14, 18),
    hullWhiteMat
  );
  radarDome.position.set(0, localDeckY + 2.04, -0.2);
  // Rotating scanner bar riding on the radome (its spin now reads visually)
  const radarBar = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.045, 0.14), hullWhiteMat);
  radarBar.position.y = 0.095;
  radarDome.add(radarBar);
  for (const bx of [-0.39, 0.39]) {
    const endCap = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.05, 0.15), gunmetalMat);
    endCap.position.set(bx, 0.095, 0);
    radarDome.add(endCap);
  }
  const vhfMast = new THREE.Mesh(
    new THREE.CylinderGeometry(0.008, 0.015, 0.85, 6),
    steelTrimMat
  );
  vhfMast.rotation.x = 0.18;
  vhfMast.position.set(-0.78, localDeckY + 2.34, 0.35);
  boatGroup.add(radarDome, vhfMast);
  // Antenna base insulator + GPS puck + remote searchlight on the T-top
  const antBase = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.07, 10), gunmetalMat);
  antBase.position.set(-0.78, localDeckY + 2.0, 0.42);
  boatGroup.add(antBase);
  const gpsPuck = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.07, 0.035, 16), hullWhiteMat);
  gpsPuck.position.set(0.55, localDeckY + 1.985, 0.45);
  boatGroup.add(gpsPuck);
  const searchlight = new THREE.Group();
  searchlight.position.set(0, localDeckY + 2.02, -0.82);
  const slBody = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.075, 0.17, 14), gunmetalMat);
  slBody.rotation.x = Math.PI / 2 - 0.18;
  searchlight.add(slBody);
  const slLens = new THREE.Mesh(
    new THREE.CircleGeometry(0.055, 16),
    new THREE.MeshBasicMaterial({ color: 0xfff3d1 })
  );
  slLens.position.set(0, -0.016, -0.086);
  slLens.rotation.x = 0.18;
  slLens.rotation.y = Math.PI;
  searchlight.add(slLens);
  const slYoke = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.09, 0.03), steelTrimMat);
  slYoke.position.y = -0.09;
  searchlight.add(slYoke);
  boatGroup.add(searchlight);

  // Life ring hung on the port rear T-top leg (white buoy + red grab straps)
  const lifeRing = new THREE.Group();
  lifeRing.position.set(-0.98, localDeckY + 1.25, 0.38);
  const ringBody = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.052, 10, 24), hullWhiteMat);
  lifeRing.add(ringBody);
  for (let li = 0; li < 4; li++) {
    const la = (li / 4) * Math.PI * 2 + Math.PI / 4;
    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.11, 0.115), stripeMat);
    strap.position.set(Math.cos(la) * 0.2, Math.sin(la) * 0.2, 0);
    strap.rotation.z = la;
    lifeRing.add(strap);
  }
  boatGroup.add(lifeRing);

  // Nav Beacons + Spreader Cockpit Deck Light
  const portNav = new THREE.Mesh(
    new THREE.SphereGeometry(0.065, 8, 8),
    new THREE.MeshBasicMaterial({ color: 0xff3b3b })
  );
  portNav.position.set(-1.08, localDeckY + 1.94, -0.78);
  const stbdNav = new THREE.Mesh(
    new THREE.SphereGeometry(0.065, 8, 8),
    new THREE.MeshBasicMaterial({ color: 0x2ed573 })
  );
  stbdNav.position.set(1.08, localDeckY + 1.94, -0.78);
  const mastBeaconMat = new THREE.MeshBasicMaterial({ color: 0xfff3d1 });
  const mastBeacon = new THREE.Mesh(
    new THREE.SphereGeometry(0.09, 8, 8),
    mastBeaconMat
  );
  mastBeacon.position.set(0, localDeckY + 2.18, 0.55);
  const cockpitGlow = new THREE.PointLight(0xffdfb0, 1.6, 8.5);
  cockpitGlow.position.set(0, localDeckY + 1.75, 0.35);
  boatGroup.add(portNav, stbdNav, mastBeacon, cockpitGlow);

  // Cockpit side furniture (kept hard against the gunwales, center path clear):
  // port cooler chest + starboard storage bench with cushion top
  const cooler = new THREE.Group();
  cooler.position.set(-0.82, localDeckY + 0.02, 1.55);
  const coolerBody = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.3, 0.62), hullWhiteMat);
  coolerBody.position.y = 0.15;
  cooler.add(coolerBody);
  const coolerLid = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.06, 0.64), bolsterAccentMat);
  coolerLid.position.y = 0.33;
  cooler.add(coolerLid);
  const coolerHandle = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.012, 8, 16, Math.PI), steelTrimMat);
  coolerHandle.position.y = 0.36;
  coolerHandle.rotation.y = Math.PI / 2;
  cooler.add(coolerHandle);
  boatGroup.add(cooler);

  const storageBench = new THREE.Group();
  storageBench.position.set(0.82, localDeckY + 0.02, 1.55);
  const benchBody = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.28, 0.62), hullNavyMat);
  benchBody.position.y = 0.14;
  storageBench.add(benchBody);
  const benchTop = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.09, 0.64), cushionMat);
  benchTop.position.y = 0.325;
  storageBench.add(benchTop);
  const benchLatch = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.07, 0.02), steelTrimMat);
  benchLatch.position.set(0, 0.2, -0.32);
  storageBench.add(benchLatch);
  boatGroup.add(storageBench);

  // In-floor bilge hatch outline on the starboard cockpit sole
  const floorHatch = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.014, 0.4), gunmetalMat);
  floorHatch.position.set(0.58, localDeckY + 0.032, 1.3);
  boatGroup.add(floorHatch);
  const floorHatchInset = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.016, 0.32), teakDeckMat);
  floorHatchInset.position.set(0.58, localDeckY + 0.033, 1.3);
  boatGroup.add(floorHatchInset);

  // Stern all-round light pole on the swim platform corner
  const sternPole = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.018, 0.85, 8), steelTrimMat);
  sternPole.position.set(1.0, localDeckY + 0.45, 2.68);
  boatGroup.add(sternPole);
  const sternLampMat = new THREE.MeshBasicMaterial({ color: 0xfff3d1 });
  const sternLamp = new THREE.Mesh(new THREE.SphereGeometry(0.04, 10, 8), sternLampMat);
  sternLamp.position.set(1.0, localDeckY + 0.9, 2.68);
  boatGroup.add(sternLamp);

  // Boarding Target Ring on Cockpit Center (clean +0.025m above teakFloor top!)
  const cockpitOffsetZ = 0.92;
  const boardRing = new THREE.Mesh(
    new THREE.RingGeometry(0.42, 0.54, 28),
    new THREE.MeshBasicMaterial({
      color: 0x2ed573,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.78,
    })
  );
  boardRing.rotation.x = -Math.PI / 2;
  boardRing.position.set(0, localDeckY + 0.045, cockpitOffsetZ);
  boatGroup.add(boardRing);

  // Twin Exterior Outboard Motors + Spinning 3-Blade Bronze Propellers:
  // vented cowlings, shaft housings, cavitation plates, fuel lines, tie-bar.
  const props: THREE.Group[] = [];
  for (const ms of [-0.66, 0.66]) {
    const cowling = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.18, 0.28, 6, 14),
      gunmetalMat
    );
    cowling.scale.set(0.95, 1.15, 1.35);
    cowling.position.set(ms, localDeckY + 0.34, 2.86);
    boatGroup.add(cowling);
    const engineStripe = new THREE.Mesh(
      new THREE.BoxGeometry(0.35, 0.06, 0.42),
      stripeMat
    );
    engineStripe.position.set(ms, localDeckY + 0.42, 2.86);
    boatGroup.add(engineStripe);
    // Cowling intake vents + carry handle + brand band
    for (const vs of [-1, 1]) {
      for (let v = 0; v < 3; v++) {
        const vent = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.028, 0.15), hullWhiteMat);
        vent.position.set(ms + vs * 0.172, localDeckY + 0.3 + v * 0.075, 2.8);
        boatGroup.add(vent);
      }
    }
    const cowlingHandle = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.011, 8, 14, Math.PI), steelTrimMat);
    cowlingHandle.position.set(ms, localDeckY + 0.56, 2.8);
    boatGroup.add(cowlingHandle);

    // Swivel bracket + shaft housing down to the gearcase/skeg
    const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.18, 0.14), steelTrimMat);
    bracket.position.set(ms, localDeckY + 0.12, 2.78);
    boatGroup.add(bracket);
    const shaftHouse = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.72, 0.19), gunmetalMat);
    shaftHouse.position.set(ms, localDeckY - 0.18, 2.9);
    boatGroup.add(shaftHouse);
    const skeg = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.3, 0.34), steelTrimMat);
    skeg.position.set(ms, localDeckY - 0.52, 2.98);
    skeg.rotation.x = 0.12;
    boatGroup.add(skeg);
    // Anti-ventilation cavitation plate above the propeller
    const cavPlate = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.025, 0.3), gunmetalMat);
    cavPlate.position.set(ms, localDeckY - 0.16, 3.02);
    boatGroup.add(cavPlate);

    // Fuel line arcing from the transom into the cowling
    const fuelCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(ms * 0.8, localDeckY + 0.05, 2.44),
      new THREE.Vector3(ms * 0.95, localDeckY + 0.16, 2.62),
      new THREE.Vector3(ms, localDeckY + 0.28, 2.74),
    ]);
    const fuelLine = new THREE.Mesh(new THREE.TubeGeometry(fuelCurve, 12, 0.017, 7), gunmetalMat);
    boatGroup.add(fuelLine);

    const propGroup = new THREE.Group();
    propGroup.position.set(ms, localDeckY - 0.3, 3.08);
    const hubCone = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.13, 12), bronzeMat);
    hubCone.rotation.x = -Math.PI / 2;
    hubCone.position.z = 0.03;
    propGroup.add(hubCone);
    for (let b = 0; b < 3; b++) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.17, 0.012), bronzeMat);
      const a = (b * Math.PI * 2) / 3;
      blade.rotation.z = a;
      blade.rotation.y = 0.45;
      blade.position.set(Math.sin(a) * -0.075, Math.cos(a) * 0.075, 0);
      propGroup.add(blade);
    }
    props.push(propGroup);
    boatGroup.add(propGroup);
  }
  // Steering tie-bar linking both outboards
  const tieBar = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.32, 8), steelTrimMat);
  tieBar.rotation.z = Math.PI / 2;
  tieBar.position.set(0, localDeckY + 0.48, 2.66);
  boatGroup.add(tieBar);

  // Animated GLSL Sea-Foam Stern Wake Shader Trail behind hull
  const wakeMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: wakeUniforms,
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uSpeed;
      varying vec2 vUv;
      void main() {
        float taper = smoothstep(0.0, 0.45, 1.0 - abs(vUv.x - 0.5) * 2.0 / mix(0.35, 1.0, vUv.y));
        float ripples = sin(vUv.y * 28.0 - uTime * 9.0 + sin(vUv.x * 16.0) * 1.4) * 0.5 + 0.5;
        float foam = taper * smoothstep(0.3, 0.9, ripples) * (1.0 - vUv.y) * uSpeed;
        gl_FragColor = vec4(0.84, 0.95, 1.0, foam * 0.72);
      }
    `,
  });
  const wakeMesh = new THREE.Mesh(new THREE.PlaneGeometry(3.8, 12.0), wakeMat);
  wakeMesh.rotation.x = -Math.PI / 2;
  wakeMesh.position.set(0, -0.3, 8.9);
  boatGroup.add(wakeMesh);

  // Bow spray: soft sprite points kicked up at the waterline while sailing
  const sprayCount = 90;
  const sprayPos = new Float32Array(sprayCount * 3);
  for (let i = 0; i < sprayCount; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    sprayPos[i * 3] = side * (0.85 + Math.random() * 0.55);
    sprayPos[i * 3 + 1] = -0.34 + Math.random() * 0.4;
    sprayPos[i * 3 + 2] = -2.1 - Math.random() * 1.3;
  }
  const sprayGeom = new THREE.BufferGeometry();
  sprayGeom.setAttribute('position', new THREE.BufferAttribute(sprayPos, 3));
  const sprayMat = new THREE.PointsMaterial({
    color: 0xd8f2ff,
    size: 0.11,
    transparent: true,
    opacity: 0,
    ...(hasCanvasBackend() ? { map: createCircleSpriteTexture() } : {}),
    depthWrite: false,
  });
  const bowSpray = new THREE.Points(sprayGeom, sprayMat);
  bowSpray.visible = false;
  boatGroup.add(bowSpray);

  let sailDist = 0;
  let speed01 = 0;

  return {
    group: boatGroup,
    boardRing,
    localDeckY,
    cockpitOffsetZ,
    reset: (baseY: number, baseZ: number) => {
      sailDist = 0;
      speed01 = 0;
      wakeUniforms.uSpeed.value = 0;
      boardRing.visible = true;
      boatGroup.position.set(0, baseY, baseZ);
      boatGroup.rotation.set(0, 0, 0);
    },
    updateAnimation: (
      dt: number,
      nowMs: number,
      baseY: number,
      baseZ: number,
      sailing: boolean,
      showBoardRing: boolean
    ) => {
      const t = nowMs * 0.001;
      wakeUniforms.uTime.value = t;

      const targetSpeed = sailing ? 1 : 0;
      speed01 += (targetSpeed - speed01) * Math.min(1, dt * 2.2);
      wakeUniforms.uSpeed.value = speed01;

      if (sailing) {
        sailDist += dt * 4.0 * Math.max(0.25, speed01);
      }

      const propSpin = dt * (3.5 + speed01 * 28.0);
      for (const p of props) {
        p.rotation.z += propSpin;
      }
      radarDome.rotation.y += dt * 2.6;
      helmGroup.rotation.z = Math.sin(t * 0.9) * 0.09 * speed01;
      mastBeaconMat.color.setHSL(0.11, 0.8, 0.75 + 0.2 * Math.sin(t * 3.2));
      sternLampMat.color.setHSL(0.11, 0.7, 0.8 + 0.12 * Math.sin(t * 3.2 + 1.2));

      // Bow spray fades in with speed and churns with the hull motion
      bowSpray.visible = speed01 > 0.08;
      sprayMat.opacity = speed01 * 0.75;
      if (bowSpray.visible) {
        bowSpray.position.y = Math.sin(t * 11) * 0.05 * speed01;
        bowSpray.rotation.z = Math.sin(t * 7.3) * 0.03 * speed01;
      }

      boardRing.visible = showBoardRing;
      if (showBoardRing) {
        const s = 0.95 + 0.08 * Math.sin(t * 4.0);
        boardRing.scale.set(s, s, 1);
      }

      boatGroup.position.z = baseZ - sailDist;
      boatGroup.position.y = baseY + Math.sin(t * 1.7) * 0.065;
      boatGroup.rotation.z = Math.sin(t * 1.35) * 0.032;
      boatGroup.rotation.x = Math.cos(t * 1.6) * 0.022 - speed01 * 0.04;
      return sailDist;
    },
  };
}
