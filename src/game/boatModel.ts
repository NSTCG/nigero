import * as THREE from 'three';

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
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#071b26';
  ctx.fillRect(0, 0, 256, 128);
  ctx.strokeStyle = '#39e5c6';
  ctx.lineWidth = 2;
  ctx.strokeRect(4, 4, 248, 120);

  ctx.strokeStyle = 'rgba(57,229,198,0.35)';
  for (const r of [24, 48, 72]) {
    ctx.beginPath();
    ctx.arc(128, 108, r, Math.PI * 1.1, Math.PI * 1.9);
    ctx.stroke();
  }
  ctx.fillStyle = '#39e5c6';
  ctx.font = 'bold 14px monospace';
  ctx.fillText('HDG 000°  SPD 14.2 KN', 18, 26);
  ctx.fillStyle = '#2ed573';
  ctx.font = 'bold 12px monospace';
  ctx.fillText('AUTOPILOT: SAFE HARBOR READY', 18, 114);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createTeakDeckTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#8b603c';
  ctx.fillRect(0, 0, 256, 512);

  // Realistic teak wood planks with subtle grain & dark marine caulk seams
  const plankCount = 12;
  const plankW = 256 / plankCount;
  for (let i = 0; i < plankCount; i++) {
    const tone = i % 2 === 0 ? '#8c613c' : '#7f5534';
    ctx.fillStyle = tone;
    ctx.fillRect(i * plankW + 1, 0, plankW - 2, 512);

    ctx.fillStyle = '#221710';
    ctx.fillRect(i * plankW, 0, 2, 512);

    ctx.fillStyle = 'rgba(40, 22, 10, 0.16)';
    for (let g = 0; g < 18; g++) {
      ctx.fillRect(i * plankW + 3 + (g * 7) % (plankW - 6), (g * 29) % 490, 1.5, 22);
    }
  }
  // Margin board border & transom caulk
  ctx.strokeStyle = '#221710';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, 252, 508);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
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

  // Gloss fiberglass hull material enhanced with animated waterline wet sheen
  const hullWhiteMat = new THREE.MeshStandardMaterial({
    color: 0xeef3f7,
    roughness: 0.22,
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
    color: 0x133856,
    roughness: 0.3,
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
    ...(teakTex ? { map: teakTex } : {}),
    roughness: 0.62,
    metalness: 0.06,
  });
  const cushionMat = new THREE.MeshStandardMaterial({
    color: 0xe6e0d4,
    roughness: 0.6,
  });
  const bolsterAccentMat = new THREE.MeshStandardMaterial({
    color: 0x1c4566,
    roughness: 0.55,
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

    // Chrome cleats & hanging white mooring fenders
    for (const cz of [-1.2, 1.85]) {
      const cleat = new THREE.Mesh(
        new THREE.BoxGeometry(0.06, 0.04, 0.16),
        steelTrimMat
      );
      cleat.position.set(bs * 1.14, localDeckY + 0.62, cz);
      boatGroup.add(cleat);
    }

    const fender = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.11, 0.28, 6, 10),
      hullWhiteMat
    );
    fender.position.set(bs * 1.33, localDeckY - 0.06, 0.85);
    boatGroup.add(fender);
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

  const anchorRoller = new THREE.Mesh(
    new THREE.BoxGeometry(0.14, 0.08, 0.38),
    steelTrimMat
  );
  anchorRoller.position.set(0, localDeckY + 0.38, -2.95);
  const anchorShank = new THREE.Mesh(
    new THREE.ConeGeometry(0.14, 0.28, 4),
    steelTrimMat
  );
  anchorShank.rotation.x = Math.PI / 2;
  anchorShank.position.set(0, localDeckY + 0.24, -3.14);
  boatGroup.add(anchorRoller, anchorShank);

  for (const bs of [-1, 1]) {
    const bowRail = new THREE.Mesh(
      new THREE.CylinderGeometry(0.024, 0.024, 1.88, 10),
      steelTrimMat
    );
    bowRail.rotation.x = Math.PI / 2;
    bowRail.rotation.y = bs * -0.28;
    bowRail.position.set(bs * 0.56, localDeckY + 0.72, -2.08);
    boatGroup.add(bowRail);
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

  // 3-Spoke Brushed Steel Steering Wheel
  const helmGroup = new THREE.Group();
  helmGroup.position.set(0.24, localDeckY + 0.8, -0.09);
  helmGroup.rotation.x = 0.52;
  const wheelRim = new THREE.Mesh(
    new THREE.TorusGeometry(0.16, 0.02, 8, 22),
    gunmetalMat
  );
  helmGroup.add(wheelRim);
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

  // Captain's Bolster Seat & Aft Bench Cushion
  const helmSeat = new THREE.Mesh(
    new THREE.BoxGeometry(0.98, 0.34, 0.46),
    cushionMat
  );
  helmSeat.position.set(0, localDeckY + 0.34, 0.42);
  const helmSeatTrim = new THREE.Mesh(
    new THREE.BoxGeometry(1.0, 0.14, 0.48),
    bolsterAccentMat
  );
  helmSeatTrim.position.set(0, localDeckY + 0.18, 0.42);
  boatGroup.add(helmSeat, helmSeatTrim);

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

  // Rotating Marine Radar Radome + VHF Whip Antenna on T-Top
  const radarDome = new THREE.Mesh(
    new THREE.CylinderGeometry(0.24, 0.26, 0.14, 18),
    hullWhiteMat
  );
  radarDome.position.set(0, localDeckY + 2.04, -0.2);
  const vhfMast = new THREE.Mesh(
    new THREE.CylinderGeometry(0.008, 0.015, 0.85, 6),
    steelTrimMat
  );
  vhfMast.rotation.x = 0.18;
  vhfMast.position.set(-0.78, localDeckY + 2.34, 0.35);
  boatGroup.add(radarDome, vhfMast);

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

  // Twin Exterior Outboard Motors + Spinning 3-Blade Bronze/Steel Propellers
  const props: THREE.Group[] = [];
  for (const ms of [-0.66, 0.66]) {
    const cowling = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.18, 0.28, 6, 12),
      gunmetalMat
    );
    cowling.scale.set(0.95, 1.15, 1.35);
    cowling.position.set(ms, localDeckY + 0.34, 2.86);
    const engineStripe = new THREE.Mesh(
      new THREE.BoxGeometry(0.35, 0.06, 0.42),
      stripeMat
    );
    engineStripe.position.set(ms, localDeckY + 0.42, 2.86);
    const skeg = new THREE.Mesh(
      new THREE.BoxGeometry(0.12, 0.58, 0.24),
      steelTrimMat
    );
    skeg.position.set(ms, localDeckY - 0.16, 2.9);

    const propGroup = new THREE.Group();
    propGroup.position.set(ms, localDeckY - 0.3, 3.05);
    for (let b = 0; b < 3; b++) {
      const blade = new THREE.Mesh(
        new THREE.BoxGeometry(0.06, 0.16, 0.02),
        steelTrimMat
      );
      blade.rotation.z = (b * Math.PI * 2) / 3;
      blade.position.set(
        Math.sin(blade.rotation.z) * -0.07,
        Math.cos(blade.rotation.z) * 0.07,
        0
      );
      propGroup.add(blade);
    }
    props.push(propGroup);
    boatGroup.add(cowling, engineStripe, skeg, propGroup);
  }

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
