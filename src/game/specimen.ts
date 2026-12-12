import * as THREE from 'three';
import {
  CONSTANT_DIFFICULTY,
  DifficultyConfig,
  LabLayout,
  MonsterAIState,
  PlayerSnapshot,
  Vec2,
} from '../types';
import {
  castRayDistance,
  cellCenterWorld,
  dist2D,
  findGridPath,
  hasLineOfSight,
  resolveCircleCollisions,
  worldToCell,
} from './collision';
import { getPerfProfile } from './quality';

function normalizeAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function damp(current: number, target: number, lambda: number, dt: number): number {
  return THREE.MathUtils.lerp(current, target, 1 - Math.exp(-lambda * dt));
}

// ============================================================================
// 1. HIGH-DETAIL NECROTIC PBR TEXTURES & WET-SSS / VEIN GLSL SHADERS
// ============================================================================

interface SpecimenShaderUniforms {
  uTime: { value: number };
  uEnraged: { value: number };
  uScream: { value: number };
  uBreath: { value: number };
}

interface SpecimenPbrTextures {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

function createRealisticSpecimenTextures(): SpecimenPbrTextures | null {
  if (typeof document === 'undefined') return null;
  const size = 1024;
  const col = document.createElement('canvas');
  const bump = document.createElement('canvas');
  const rough = document.createElement('canvas');
  col.width = bump.width = rough.width = size;
  col.height = bump.height = rough.height = size;

  const cCtx = col.getContext('2d')!;
  const bCtx = bump.getContext('2d')!;
  const rCtx = rough.getContext('2d')!;

  // Ashen corpse-grey necrotic base
  cCtx.fillStyle = '#4e423f';
  cCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#a4a4a4';
  rCtx.fillRect(0, 0, size, size);

  // Layer 1: Livor mortis, necrotic rot patches, cyanotic bruising
  for (let i = 0; i < 360; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = 16 + Math.random() * 82;
    const grad = cCtx.createRadialGradient(x, y, 2, x, y, r);
    const kind = i % 5;
    grad.addColorStop(
      0,
      kind === 0
        ? 'rgba(78, 12, 18, 0.38)' // deep blood pooling
        : kind === 1
          ? 'rgba(28, 24, 38, 0.42)' // cyanotic black-blue bruise
          : kind === 2
            ? 'rgba(145, 132, 122, 0.25)' // stretched pale dead skin
            : kind === 3
              ? 'rgba(58, 54, 34, 0.26)' // gangrenous yellow-olive rot
              : 'rgba(20, 12, 14, 0.35)' // dried coagulated grime
    );
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    cCtx.fillStyle = grad;
    cCtx.beginPath();
    cCtx.arc(x, y, r, 0, Math.PI * 2);
    cCtx.fill();
  }

  // Layer 2: Micro-pores, blisters, and skin grain
  for (let i = 0; i < 2800; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = 0.6 + Math.random() * 2.1;
    bCtx.fillStyle = i % 2 === 0 ? 'rgba(48,48,48,0.4)' : 'rgba(205,205,205,0.25)';
    bCtx.beginPath();
    bCtx.arc(x, y, r, 0, Math.PI * 2);
    bCtx.fill();
  }

  // Layer 3: Branching dark veins + glowing bio-fissures + deep glistening lacerations
  for (let i = 0; i < 210; i++) {
    let vx = Math.random() * size;
    let vy = Math.random() * size;
    const isWound = i % 3 === 0;
    cCtx.strokeStyle = isWound
      ? 'rgba(128, 6, 16, 0.92)'
      : 'rgba(18, 8, 22, 0.65)';
    cCtx.lineWidth = isWound ? 4.2 + Math.random() * 5.5 : 1.1 + Math.random() * 2.0;
    bCtx.strokeStyle = isWound ? '#141414' : '#b2b2b2';
    bCtx.lineWidth = cCtx.lineWidth;

    cCtx.beginPath();
    bCtx.beginPath();
    cCtx.moveTo(vx, vy);
    bCtx.moveTo(vx, vy);

    for (let s = 0; s < 7; s++) {
      const nx = vx + (Math.random() - 0.5) * 68;
      const ny = vy + (Math.random() - 0.5) * 68;
      cCtx.lineTo(nx, ny);
      bCtx.lineTo(nx, ny);

      if (isWound) {
        rCtx.strokeStyle = 'rgba(14, 14, 14, 0.95)';
        rCtx.lineWidth = 10;
        rCtx.beginPath();
        rCtx.moveTo(vx, vy);
        rCtx.lineTo(nx, ny);
        rCtx.stroke();
      }
      vx = nx;
      vy = ny;
    }
    cCtx.stroke();
    bCtx.stroke();
  }

  // Layer 4: Brutal surgical autopsy incisions & rusted staples
  for (let i = 0; i < 12; i++) {
    const sx = 90 + Math.random() * (size - 180);
    const sy = 90 + Math.random() * (size - 180);
    const ang = Math.random() * Math.PI;
    cCtx.save();
    bCtx.save();
    rCtx.save();
    cCtx.translate(sx, sy);
    bCtx.translate(sx, sy);
    rCtx.translate(sx, sy);
    cCtx.rotate(ang);
    bCtx.rotate(ang);
    rCtx.rotate(ang);

    cCtx.strokeStyle = 'rgba(42, 4, 8, 0.92)';
    cCtx.lineWidth = 4.8;
    cCtx.beginPath();
    cCtx.moveTo(-76, 0);
    cCtx.lineTo(76, 0);
    cCtx.stroke();

    bCtx.strokeStyle = '#141414';
    bCtx.lineWidth = 4.8;
    bCtx.beginPath();
    bCtx.moveTo(-76, 0);
    bCtx.lineTo(76, 0);
    bCtx.stroke();

    rCtx.strokeStyle = '#181818';
    rCtx.lineWidth = 12;
    rCtx.beginPath();
    rCtx.moveTo(-76, 0);
    rCtx.lineTo(76, 0);
    rCtx.stroke();

    cCtx.strokeStyle = 'rgba(120, 112, 108, 0.95)';
    bCtx.strokeStyle = '#f0f0f0';
    cCtx.lineWidth = 2.4;
    bCtx.lineWidth = 2.6;
    for (let st = -66; st <= 66; st += 12) {
      cCtx.beginPath();
      cCtx.moveTo(st, -10);
      cCtx.lineTo(st + 2, 10);
      cCtx.stroke();
      bCtx.beginPath();
      bCtx.moveTo(st, -10);
      bCtx.lineTo(st + 2, 10);
      bCtx.stroke();
    }

    cCtx.restore();
    bCtx.restore();
    rCtx.restore();
  }

  const finalize = (c: HTMLCanvasElement, srgb: boolean) => {
    const t = new THREE.CanvasTexture(c);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    return t;
  };

  return {
    map: finalize(col, true),
    bumpMap: finalize(bump, false),
    roughnessMap: finalize(rough, false),
  };
}

function createSoftSporeTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(180, 18, 28, 0.88)');
  grad.addColorStop(0.45, 'rgba(82, 6, 12, 0.45)');
  grad.addColorStop(1, 'rgba(20, 0, 2, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * Custom GLSL shader injection on MeshStandardMaterial:
 * - Crawling subcutaneous pulsing vein luminescence
 * - Fake subsurface scattering (blood-red flesh translucency)
 * - Wet mucus Fresnel rim-light silhouette so it reads chillingly in pitch-black halls
 * - High-frequency flesh tremor during screams/enrage
 */
function createBioVeinFleshMaterial(
  baseColor: number,
  textures: SpecimenPbrTextures | null,
  uniforms: SpecimenShaderUniforms,
  roughness = 0.54
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: baseColor,
    ...(textures
      ? {
        map: textures.map,
        bumpMap: textures.bumpMap,
        bumpScale: 0.042,
        roughnessMap: textures.roughnessMap,
      }
      : {}),
    roughness,
    metalness: 0.16,
    transparent: false,
    opacity: 1.0,
    depthWrite: true,
    depthTest: true,
    side: THREE.FrontSide,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uEnraged = uniforms.uEnraged;
    shader.uniforms.uScream = uniforms.uScream;
    shader.uniforms.uBreath = uniforms.uBreath;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform float uTime;
         uniform float uEnraged;
         uniform float uScream;
         varying vec3 vSpecLocalPos;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vSpecLocalPos = position;
         float tremor = sin(position.y * 42.0 + uTime * 36.0) * (uScream * 0.006 + uEnraged * 0.0022);
         transformed += normal * tremor;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform float uTime;
         uniform float uEnraged;
         uniform float uScream;
         uniform float uBreath;
         varying vec3 vSpecLocalPos;`
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
         float veinA = sin(vSpecLocalPos.y * 26.0 + uTime * (3.2 + uEnraged * 5.6)) *
                       cos(vSpecLocalPos.x * 22.0 - vSpecLocalPos.z * 20.0);
         float veinB = sin(vSpecLocalPos.x * 36.0 + vSpecLocalPos.y * 16.0 - uTime * 2.6);
         float veinMask = smoothstep(0.54, 0.92, veinA * 0.72 + veinB * 0.28);
         float pulse = 0.5 + 0.5 * sin(uTime * (4.0 + uEnraged * 7.0));
         vec3 veinColor = mix(vec3(0.85, 0.06, 0.04), vec3(1.0, 0.02, 0.14), uEnraged);

         vec3 N = normalize(vNormal);
         vec3 V = normalize(vViewPosition);
         float ndotv = clamp(dot(N, V), 0.0, 1.0);
         float fresnel = pow(1.0 - ndotv, 2.5);
         float sss = pow(1.0 - ndotv, 1.6) * (0.28 + 0.25 * uBreath);

         vec3 sssCol = mix(vec3(0.22, 0.015, 0.02), vec3(0.45, 0.02, 0.04), uEnraged);
         vec3 wetRim = mix(vec3(0.32, 0.04, 0.05), vec3(0.75, 0.04, 0.09), uEnraged);

         totalEmissiveRadiance += veinColor * veinMask * pulse * (0.65 + uEnraged * 1.1 + uScream * 0.95);
         totalEmissiveRadiance += sssCol * sss;
         totalEmissiveRadiance += wetRim * fresnel * (0.95 + uScream * 0.8);`
      );
  };
  return mat;
}

function createFovRadarShaderMaterial(
  uniforms: SpecimenShaderUniforms,
  maxRange: number
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: uniforms.uTime,
      uEnraged: uniforms.uEnraged,
      uScream: uniforms.uScream,
      uOrigin: { value: new THREE.Vector2(0, 0) },
      uMaxRange: { value: maxRange },
      uChasing: { value: 0 },
    },
    vertexShader: `
      varying vec2 vWorldXZ;
      void main() {
        vWorldXZ = position.xz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uEnraged;
      uniform float uScream;
      uniform vec2 uOrigin;
      uniform float uMaxRange;
      uniform float uChasing;
      varying vec2 vWorldXZ;

      void main() {
        float d = length(vWorldXZ - uOrigin);
        float normD = clamp(d / uMaxRange, 0.0, 1.0);
        float radialFade = pow(1.0 - normD, 1.35);
        float scan = 0.74 + 0.26 * sin(d * 4.5 - uTime * (4.2 + uEnraged * 4.5));
        float pulse = 0.88 + 0.12 * sin(uTime * 10.0) * uChasing;
        vec3 baseCol = mix(vec3(0.9, 0.26, 0.1), vec3(0.95, 0.04, 0.15), max(uEnraged, uChasing * 0.85));
        float alpha = radialFade * scan * pulse * (0.22 + uEnraged * 0.12 + uScream * 0.16);
        gl_FragColor = vec4(baseCol, clamp(alpha, 0.0, 0.5));
      }
    `,
  });
}

// ============================================================================
// 2. ORGANIC ANATOMICAL GEOMETRY HELPERS
// ============================================================================

function createOrganicLimbGeo(
  rTop: number,
  rMid: number,
  rBot: number,
  length: number,
  radialSegs = 14
): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  const steps = 11;
  // Ordered bottom-up (y ascending from -length to 0) so LatheGeometry normals face OUTWARD (solid, never inside-out!)
  for (let i = steps; i >= 0; i--) {
    const t = i / steps;
    const y = -t * length;
    const bell = Math.sin(Math.pow(t, 0.82) * Math.PI);
    const baseR = rTop * (1 - t) + rBot * t;
    const radius = Math.max(0.009, baseR + (rMid - (rTop + rBot) * 0.5) * bell);
    pts.push(new THREE.Vector2(radius, y));
  }
  const geo = new THREE.LatheGeometry(pts, radialSegs);
  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const sinew =
      1 +
      0.085 * Math.sin(y * 22 + x * 26) * Math.cos(z * 24) +
      0.05 * Math.sin(Math.atan2(z, x) * 5);
    pos.setX(i, x * sinew);
    pos.setZ(i, z * sinew);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Gaunt, starved, distorted cranium with deep recessed sockets, sharp cheekbones,
 * hollowed nasal cavity, protruding upper maxilla, and cranial ridge.
 */
function createGauntSkullGeo(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(0.208, 30, 24);
  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    y *= 1.25;
    z *= 1.16;
    x *= 0.84;

    // Sharp skeletal cheekbones
    if (y > -0.045 && y < 0.032 && z > 0.055 && Math.abs(x) > 0.075) {
      x *= 1.12;
      z += 0.022;
    }

    // Starved hollow cheeks
    if (y < -0.02 && y > -0.155 && z > 0.01 && Math.abs(x) > 0.042) {
      x *= 0.74;
      z *= 0.86;
    }

    // Heavy monstrous brow ridge
    if (y > 0.045 && y < 0.118 && z > 0.105) {
      z += 0.036;
    }

    // Deep pitch-black eye sockets
    if (
      y > -0.015 &&
      y < 0.065 &&
      z > 0.1 &&
      Math.abs(x) > 0.03 &&
      Math.abs(x) < 0.135
    ) {
      z -= 0.048;
    }

    // Torn sunken nasal cavity
    if (y > -0.048 && y < 0.022 && z > 0.138 && Math.abs(x) < 0.028) {
      z -= 0.032;
    }

    // Snarling protruding upper jaw
    if (y < -0.052 && z > 0.045) {
      x *= 0.72;
      z += 0.032;
    }

    // Slight cranial asymmetry for uncanny valley dread
    x += Math.sin(y * 12) * 0.006;

    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

// ============================================================================
// 3. EXTREME HORROR BIO-ACOUSTIC & FORMANT SOUND SYNTHESIZER
// ============================================================================

export class SpecimenAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private reverbSend: GainNode | null = null;
  private distortionCurve: Float32Array<ArrayBuffer> | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;

  private lastStep = 0;
  private lastBreath = 0;
  private lastScoutClick = 0;

  public bindAudioContext(
    ctx: AudioContext,
    master: GainNode,
    reverbSend: GainNode | null,
    distortionCurve: Float32Array<ArrayBuffer>,
    noiseBuffer: AudioBuffer
  ): void {
    this.ctx = ctx;
    this.master = master;
    this.reverbSend = reverbSend;
    this.distortionCurve = distortionCurve;
    this.noiseBuffer = noiseBuffer;
  }

  public setMuted(m: boolean): void {
    this.muted = m;
  }

  private playTone(
    freq: number,
    endFreq: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    echo = false,
    delaySec = 0
  ): void {
    if (!this.ctx || !this.master || this.muted) return;
    const now = this.ctx.currentTime + delaySec;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(18, endFreq), now + duration);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(volume, now + Math.min(0.018, duration * 0.2));
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(this.master);
    if (echo && this.reverbSend) gain.connect(this.reverbSend);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  private playNoise(
    duration: number,
    filterType: BiquadFilterType,
    freqStart: number,
    freqEnd: number,
    q: number,
    volume: number,
    echo = false,
    delaySec = 0
  ): void {
    if (!this.ctx || !this.master || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime + delaySec;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(freqStart, now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + duration);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(volume, now + Math.min(0.03, duration * 0.22));
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    if (echo && this.reverbSend) gain.connect(this.reverbSend);
    src.start(now);
    src.stop(now + duration + 0.02);
  }

  /**
   * Blood-curdling dissonant shriek:
   * - Dual detuned vocal cords + tritone screech harmonic
   * - Violent FM throat-flutter routed through 3 vocal-tract formants + distortion
   * - Infrasound dread sub-rumble + wet choking gargle tail
   */
  public playScream(proximity01 = 0.85, enraged = false): void {
    if (!this.ctx || !this.master || this.muted) return;
    const now = this.ctx.currentTime;
    const vol = Math.max(0.3, 0.4 + proximity01 * 0.56);
    const dur = enraged ? 1.42 : 1.22;

    const cordA = this.ctx.createOscillator();
    const cordB = this.ctx.createOscillator();
    const tritone = this.ctx.createOscillator();
    const fmOsc = this.ctx.createOscillator();
    const fmGain = this.ctx.createGain();

    cordA.type = 'sawtooth';
    cordB.type = 'sawtooth';
    tritone.type = 'square';
    fmOsc.type = 'sawtooth';

    // Rooted in Concert D (D4=293.66, D6=1174.66, D1/D2=36.71/73.42) to lock with soundtrack
    const startF = enraged ? 293.66 : 220.0;
    const peakF = enraged ? 1396.91 : 1174.66;
    const endF = enraged ? 349.23 : 293.66;

    cordA.frequency.setValueAtTime(startF, now);
    cordA.frequency.exponentialRampToValueAtTime(peakF, now + 0.11);
    cordA.frequency.exponentialRampToValueAtTime(peakF * 0.82, now + 0.62);
    cordA.frequency.exponentialRampToValueAtTime(endF, now + dur);

    cordB.frequency.setValueAtTime(startF * 1.022, now);
    cordB.frequency.exponentialRampToValueAtTime(peakF * 0.978, now + 0.13);
    cordB.frequency.exponentialRampToValueAtTime(endF * 1.04, now + dur);

    // Dissonant tritone screech (sqrt(2) ratio) for psychological terror
    tritone.frequency.setValueAtTime(startF * 1.414, now);
    tritone.frequency.exponentialRampToValueAtTime(peakF * 1.414, now + 0.12);
    tritone.frequency.exponentialRampToValueAtTime(endF * 1.414, now + dur);

    fmOsc.frequency.setValueAtTime(enraged ? 52 : 38, now);
    fmOsc.frequency.linearRampToValueAtTime(19, now + dur);
    fmGain.gain.setValueAtTime(enraged ? 240 : 170, now);

    fmOsc.connect(fmGain);
    fmGain.connect(cordA.frequency);
    fmGain.connect(cordB.frequency);
    fmGain.connect(tritone.frequency);

    const shaper = this.ctx.createWaveShaper();
    shaper.curve = this.distortionCurve;
    cordA.connect(shaper);
    cordB.connect(shaper);

    const tritoneGain = this.ctx.createGain();
    tritoneGain.gain.value = 0.26;
    tritone.connect(tritoneGain);
    tritoneGain.connect(shaper);

    const formantFreqs = enraged ? [720, 1580, 3200] : [610, 1340, 2750];
    const formantQs = [3.6, 5.2, 6.0];
    const formantGains = [0.58, 0.46, 0.38];

    const mixGain = this.ctx.createGain();
    mixGain.gain.setValueAtTime(0.001, now);
    mixGain.gain.linearRampToValueAtTime(vol * 0.6, now + 0.045);
    mixGain.gain.setValueAtTime(vol * 0.54, now + dur * 0.55);
    mixGain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    formantFreqs.forEach((f, idx) => {
      const bp = this.ctx!.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(f * 0.82, now);
      bp.frequency.exponentialRampToValueAtTime(f * 1.22, now + 0.14);
      bp.frequency.exponentialRampToValueAtTime(f * 0.74, now + dur);
      bp.Q.value = formantQs[idx];

      const g = this.ctx!.createGain();
      g.gain.value = formantGains[idx];
      shaper.connect(bp);
      bp.connect(g);
      g.connect(mixGain);
    });

    mixGain.connect(this.master);
    if (this.reverbSend) mixGain.connect(this.reverbSend);

    cordA.start(now);
    cordB.start(now);
    tritone.start(now);
    fmOsc.start(now);
    cordA.stop(now + dur + 0.05);
    cordB.stop(now + dur + 0.05);
    tritone.stop(now + dur + 0.05);
    fmOsc.stop(now + dur + 0.05);

    // Infrasound chest-shaking dread + wet raspy air shriek + guttural growl (Root D1/D2/D3)
    this.playTone(73.42, 36.71, dur * 0.85, 'sine', vol * 0.72);
    this.playTone(146.83, 36.71, dur * 0.92, 'sawtooth', vol * 0.55, true);
    this.playNoise(dur * 0.9, 'bandpass', 2349, 587.33, 2.8, vol * 0.62, true);
  }

  /**
   * Visceral claw-rend attack: razor swipe + wet flesh tear + bone snap + ear-ringing.
   */
  public playAttackHit(): void {
    this.playScream(1.0, true);
    // Razor talon swipe
    this.playNoise(0.12, 'bandpass', 4186, 1174.66, 2.6, 0.6, false, 0);
    // Wet flesh rip & bone crunch
    this.playNoise(0.32, 'lowpass', 1760, 146.83, 1.3, 0.78, false, 0.025);
    this.playNoise(0.06, 'bandpass', 2349, 880, 5.0, 0.65, false, 0.04); // bone snap
    this.playTone(146.83, 36.71, 0.52, 'sawtooth', 0.65, false, 0.02);
    this.playTone(73.42, 36.71, 0.6, 'sine', 0.82, false, 0.015);
    // Disorienting high-pitched shock tinnitus (F#7 resonance)
    this.playTone(2959.96, 2349.32, 1.35, 'sine', 0.085, false, 0.05);
  }

  /**
   * Wet, asthmatic death-rattle breathing with low guttural throat vibration.
   */
  public playBreath(nowMs: number, proximity01: number, enraged: boolean): void {
    if (proximity01 <= 0.16) return;
    const delay = enraged ? 860 : 1480;
    if (nowMs - this.lastBreath < delay) return;
    this.lastBreath = nowMs;

    const vol = 0.08 + proximity01 * 0.3;
    // Wet strained inhale
    this.playNoise(0.28, 'bandpass', enraged ? 880 : 560, enraged ? 1280 : 820, 4.6, vol * 0.8, true, 0);
    // Guttural wet death-rattle exhale
    this.playNoise(0.46, 'bandpass', enraged ? 1120 : 720, 250, 3.6, vol, true, 0.25);
    this.playTone(enraged ? 115 : 80, 42, 0.44, 'sawtooth', vol * 0.48, true, 0.23);
  }

  /**
   * Heavy wet footstep + subtle metallic clink from broken containment shackles.
   */
  public playFootstep(nowMs: number, proximity01: number, enraged: boolean): void {
    if (proximity01 <= 0.08) return;
    const stepDelay = enraged ? 250 : 430;
    if (nowMs - this.lastStep < stepDelay) return;
    this.lastStep = nowMs;

    const vol = 0.09 + proximity01 * 0.28;
    // Heavy wet slap/thud rooted on D2/A2 -> D1
    this.playTone(110.0, 36.71, 0.12, 'triangle', vol * 1.1);
    this.playTone(73.42, 36.71, 0.15, 'sine', vol * 0.75);
    // Claw scrape
    this.playNoise(0.055, 'bandpass', 2100, 720, 2.6, vol * 0.45, false, 0.015);
    // Subtle rusted chain clink
    this.playTone(2850 + Math.random() * 450, 2400, 0.06, 'sine', vol * 0.14, true, 0.03);
  }

  /**
   * Unnerving throat-clicking (Grudge/Clicker style) + sudden bone-joint crack while scouting.
   */
  public playScoutRattle(nowMs: number, proximity01: number): void {
    if (proximity01 <= 0.14) return;
    if (nowMs - this.lastScoutClick < 2900) return;
    this.lastScoutClick = nowMs;
    const vol = 0.06 + proximity01 * 0.18;

    // Wet rapid throat clicks
    for (let i = 0; i < 4; i++) {
      this.playNoise(
        0.028,
        'bandpass',
        1650 - i * 210,
        440,
        7.0,
        vol * (1 - i * 0.15),
        true,
        i * 0.075
      );
    }
    // Occasional sharp neck/joint bone-crack
    if (Math.random() < 0.45) {
      this.playNoise(0.022, 'bandpass', 3100, 1200, 5.5, vol * 1.1, true, 0.34);
    }
  }
}

// ============================================================================
// 4. EXTREME HORROR SPECIMEN CONTROLLER (RIG, UNCANNY ANIMATION, FOV, AI)
// ============================================================================

export class SpecimenController {
  public readonly group = new THREE.Group();
  public readonly fovMesh: THREE.Mesh;
  public readonly audio = new SpecimenAudio();

  public x: number;
  public z: number;
  public yaw = 0;
  public state: MonsterAIState = 'PATROL';
  public enraged = false;
  public screamTimer = 0;

  private readonly layout: LabLayout;
  private readonly cfg: DifficultyConfig;
  private patrolWaypoints: Vec2[] = [];
  private chaseTargetIdx: number | null = null;
  private lastKnownTarget: Vec2 | null = null;
  private stateTimer = 0;
  private pathRepathTimer = 0;
  private animPhase = 0;
  private breathPhase = 0;
  private chaseRamp = 0;
  private enrageGraceTimer = 0;

  // Uncanny Valley head-spasm & eye-dart timers
  private twitchTimer = 0;
  private twitchAngleZ = 0;
  private twitchAngleY = 0;
  private spasmBurstTimer = 0;
  private eyeDartTimer = 0;
  private eyeOffsetX = 0;
  private eyeOffsetY = 0;
  private attackSlashTimer = 0;
  private chaseScreamTimer = 0;

  // Smooth animation blend weights
  private chaseWeight = 0;
  private screamWeight = 0;
  private investigateWeight = 0;
  private cooldownWeight = 0;

  // Stuck-prevention tracking
  private stuckCheckTimer = 0;
  private lastProgressX: number;
  private lastProgressZ: number;
  private unstuckNudgeTimer = 0;

  private readonly shaderUniforms: SpecimenShaderUniforms = {
    uTime: { value: 0 },
    uEnraged: { value: 0 },
    uScream: { value: 0 },
    uBreath: { value: 0 },
  };

  // Articulated anatomical rig
  private bodyPivot!: THREE.Group;
  private pelvis!: THREE.Group;
  private torso!: THREE.Group;
  private chestGroup!: THREE.Group;
  private heartMesh!: THREE.Mesh;
  private neckGroup!: THREE.Group;
  private head!: THREE.Group;
  private jawGroup!: THREE.Group;
  private leftJawTendon!: THREE.Mesh;
  private rightJawTendon!: THREE.Mesh;
  private salivaStrands: THREE.Mesh[] = [];
  private irises: THREE.Mesh[] = [];
  private leftArm!: THREE.Group;
  private leftForearm!: THREE.Group;
  private rightArm!: THREE.Group;
  private rightForearm!: THREE.Group;
  private leftClaws: THREE.Group[] = [];
  private rightClaws: THREE.Group[] = [];
  private leftThigh!: THREE.Group;
  private leftShin!: THREE.Group;
  private rightThigh!: THREE.Group;
  private rightShin!: THREE.Group;
  private danglingTubes: THREE.Mesh[] = [];
  private danglingChains: THREE.Group[] = [];
  private loinRags: THREE.Mesh[] = [];
  private particles!: THREE.Points;

  private heartMat!: THREE.MeshStandardMaterial;
  private irisMat!: THREE.MeshBasicMaterial;
  private eyeLight!: THREE.PointLight;
  private fovShaderMat!: THREE.ShaderMaterial;
  private auraLight!: THREE.PointLight;

  private readonly rayCount = 28;

  constructor(layout: LabLayout, cfg: DifficultyConfig = CONSTANT_DIFFICULTY) {
    this.layout = layout;
    this.cfg = cfg;
    const spawn = cellCenterWorld(
      layout.monsterSpawnCell.cx,
      layout.monsterSpawnCell.cz,
      layout.cellSize
    );
    this.x = spawn.x;
    this.z = spawn.z;
    this.lastProgressX = this.x;
    this.lastProgressZ = this.z;

    this.buildExperimentMesh();
    this.fovMesh = this.buildFovRadarMesh();
    this.group.position.set(this.x, 0, this.z);
  }

  private buildExperimentMesh(): void {
    const skinTextures = createRealisticSpecimenTextures();
    const sporeTex = createSoftSporeTexture();

    const fleshMat = createBioVeinFleshMaterial(0x74605a, skinTextures, this.shaderUniforms, 0.56);
    const wetMuscleMat = createBioVeinFleshMaterial(0x4c0d14, skinTextures, this.shaderUniforms, 0.18);
    const bloodSoakedMat = createBioVeinFleshMaterial(0x3a050a, skinTextures, this.shaderUniforms, 0.12);

    const boneMat = new THREE.MeshStandardMaterial({
      color: 0xc5b89e,
      roughness: 0.4,
      metalness: 0.05,
    });
    const metalShackleMat = new THREE.MeshStandardMaterial({
      color: 0x323b42,
      metalness: 0.9,
      roughness: 0.34,
    });
    const ragMat = new THREE.MeshStandardMaterial({
      color: 0x1a1f22,
      roughness: 0.95,
      side: THREE.DoubleSide,
    });
    const scleraMat = new THREE.MeshStandardMaterial({
      color: 0xc2b2a4,
      roughness: 0.1,
      metalness: 0.06,
    });
    const salivaMat = new THREE.MeshStandardMaterial({
      color: 0x7a121a,
      roughness: 0.05,
      metalness: 0.1,
      transparent: true,
      opacity: 0.72,
    });
    const socketMat = new THREE.MeshBasicMaterial({ color: 0x020001 });

    this.heartMat = new THREE.MeshStandardMaterial({
      color: 0x8a0814,
      emissive: 0x990410,
      emissiveIntensity: 1.5,
      roughness: 0.14,
      metalness: 0.08,
    });
    this.irisMat = new THREE.MeshBasicMaterial({ color: 0xff1624 });

    this.bodyPivot = new THREE.Group();
    this.group.add(this.bodyPivot);

    // ------------------------------------------------------------------------
    // PELVIS, ILIAC CREST & CONTAINMENT RESTRAINT HARNESS (clean anatomy, no protruding hip cones)
    // ------------------------------------------------------------------------
    this.pelvis = new THREE.Group();
    this.pelvis.position.set(0, 1.0, 0);
    const pelvisCore = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.18, 1),
      fleshMat
    );
    pelvisCore.scale.set(1.06, 0.68, 0.78);
    this.pelvis.add(pelvisCore);

    // Anatomical hip bones / iliac crests hugged to pelvis
    for (const side of [-1, 1]) {
      const iliac = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.055, 0.13, 5, 8),
        boneMat
      );
      iliac.position.set(side * 0.145, 0.04, 0.01);
      iliac.rotation.z = side * 0.52;
      iliac.rotation.x = 0.18;
      this.pelvis.add(iliac);
    }

    // Tight containment waist belt + slim side cloth tatters hugged along outer thighs
    const waistHarness = new THREE.Mesh(
      new THREE.TorusGeometry(0.175, 0.022, 6, 16),
      metalShackleMat
    );
    waistHarness.rotation.x = Math.PI / 2;
    waistHarness.scale.set(1.08, 0.84, 1);
    waistHarness.position.set(0, 0.06, 0);
    this.pelvis.add(waistHarness);

    this.loinRags = [];
    for (const cfg of [
      { x: -0.185, z: -0.02, rz: 0.08, len: 0.34 },
      { x: 0.185, z: -0.02, rz: -0.08, len: 0.34 },
      { x: -0.11, z: -0.14, rz: 0.04, len: 0.38 },
      { x: 0.11, z: -0.14, rz: -0.04, len: 0.38 },
    ]) {
      const stripGeo = new THREE.BoxGeometry(0.06, cfg.len, 0.012);
      stripGeo.translate(0, -cfg.len * 0.5, 0);
      const strip = new THREE.Mesh(stripGeo, ragMat);
      strip.position.set(cfg.x, 0.02, cfg.z);
      strip.rotation.z = cfg.rz;
      this.pelvis.add(strip);
      this.loinRags.push(strip);
    }
    this.bodyPivot.add(this.pelvis);

    // ------------------------------------------------------------------------
    // STARVED HUNCHED TORSO, SCAPULAE & EXPOSED RIBCAGE
    // ------------------------------------------------------------------------
    this.torso = new THREE.Group();
    this.torso.position.set(0, 1.06, 0);
    this.torso.rotation.x = 0.38;
    this.bodyPivot.add(this.torso);

    const abdomen = new THREE.Mesh(
      createOrganicLimbGeo(0.15, 0.115, 0.14, 0.46, 14),
      fleshMat
    );
    abdomen.position.set(0, 0.46, -0.02);
    this.torso.add(abdomen);

    this.chestGroup = new THREE.Group();
    this.chestGroup.position.set(0, 0.46, 0);
    this.torso.add(this.chestGroup);

    const upperChest = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.26, 1),
      wetMuscleMat
    );
    upperChest.position.set(0, 0.2, 0.01);
    upperChest.scale.set(1.14, 1.02, 0.76);
    this.chestGroup.add(upperChest);

    // Collarbones & Protruding Skeletal Shoulder Blades (Scapulae)
    for (const side of [-1, 1]) {
      const clav = new THREE.Mesh(
        new THREE.CylinderGeometry(0.02, 0.027, 0.33, 7),
        boneMat
      );
      clav.position.set(side * 0.17, 0.41, 0.11);
      clav.rotation.z = side * 1.25;
      clav.rotation.y = side * -0.25;
      this.chestGroup.add(clav);

      const scapula = new THREE.Mesh(
        new THREE.ConeGeometry(0.095, 0.24, 4),
        fleshMat
      );
      scapula.position.set(side * 0.17, 0.28, -0.17);
      scapula.rotation.x = -0.35;
      scapula.rotation.z = side * 0.25;
      scapula.scale.set(1.0, 1.0, 0.35);
      this.chestGroup.add(scapula);
    }

    // 5 Curved Ribcage Pairs framing torn chest cavity
    for (let r = 0; r < 5; r++) {
      const y = -0.02 + r * 0.095;
      const rad = 0.215 + (r === 2 || r === 3 ? 0.03 : r === 0 ? -0.025 : 0);
      for (const side of [-1, 1]) {
        const rib = new THREE.Mesh(
          new THREE.TorusGeometry(rad, 0.016, 6, 14, Math.PI * 0.82),
          boneMat
        );
        rib.position.set(side * 0.022, y, 0.02);
        rib.rotation.x = Math.PI / 2 + 0.16;
        rib.rotation.z = side > 0 ? -0.22 : Math.PI + 0.22;
        this.chestGroup.add(rib);
      }
    }

    // Pulsing Wet Anatomical Heart + Aortic Vessels
    this.heartMesh = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.108, 1),
      this.heartMat
    );
    this.heartMesh.scale.set(0.88, 1.28, 0.92);
    this.heartMesh.position.set(0.03, 0.16, 0.115);
    this.chestGroup.add(this.heartMesh);

    for (const side of [-1, 1]) {
      const vessel = new THREE.Mesh(
        new THREE.CylinderGeometry(0.018, 0.011, 0.29, 6),
        bloodSoakedMat
      );
      vessel.position.set(0.03 + side * 0.05, 0.28, 0.105);
      vessel.rotation.z = -side * 0.3;
      this.chestGroup.add(vessel);
    }

    // Protruding Spine & Razor Dorsal Bone Spurs
    for (let i = 0; i < 9; i++) {
      const vert = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.04, 0),
        boneMat
      );
      vert.position.set(0, 0.12 + i * 0.1, -0.175 - Math.sin(i * 0.36) * 0.035);
      this.torso.add(vert);

      if (i % 2 === 1) {
        const spur = new THREE.Mesh(
          new THREE.ConeGeometry(0.024, 0.19, 5),
          boneMat
        );
        spur.position.set(0, 0.12 + i * 0.1, -0.23);
        spur.rotation.x = -1.2;
        this.torso.add(spur);
      }
    }

    // Severed Lab IV Tubes
    this.danglingTubes = [];
    for (const side of [-1, 1]) {
      const tube = new THREE.Mesh(
        new THREE.CylinderGeometry(0.012, 0.008, 0.58, 6),
        bloodSoakedMat
      );
      tube.geometry.translate(0, -0.29, 0);
      tube.position.set(side * 0.24, 0.8, -0.15);
      tube.rotation.z = side * 0.22;
      this.torso.add(tube);
      this.danglingTubes.push(tube);
    }

    // ------------------------------------------------------------------------
    // EXPOSED TRACHEA NECK, BROKEN COLLAR + CHAIN, & NIGHTMARE SKULL
    // ------------------------------------------------------------------------
    this.neckGroup = new THREE.Group();
    this.neckGroup.position.set(0, 0.9, 0.05);
    this.torso.add(this.neckGroup);

    const neckMesh = new THREE.Mesh(
      createOrganicLimbGeo(0.084, 0.07, 0.09, 0.25, 12),
      fleshMat
    );
    neckMesh.position.y = 0.22;
    this.neckGroup.add(neckMesh);

    // Exposed trachea cartilage rings on front of throat
    for (let tr = 0; tr < 4; tr++) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.042, 0.008, 5, 10, Math.PI),
        boneMat
      );
      ring.position.set(0, 0.06 + tr * 0.036, 0.045);
      ring.rotation.x = Math.PI / 2;
      this.neckGroup.add(ring);
    }

    const collar = new THREE.Mesh(
      new THREE.TorusGeometry(0.16, 0.032, 8, 16),
      metalShackleMat
    );
    collar.position.set(0, 0.04, 0.01);
    collar.rotation.x = Math.PI / 2 + 0.18;
    this.neckGroup.add(collar);

    // Dangling broken chain from neck collar
    this.danglingChains = [];
    const buildChain = (links: number) => {
      const chainGroup = new THREE.Group();
      for (let i = 0; i < links; i++) {
        const link = new THREE.Mesh(
          new THREE.TorusGeometry(0.022, 0.006, 5, 8),
          metalShackleMat
        );
        link.position.y = -i * 0.034;
        link.rotation.y = (i % 2) * (Math.PI / 2);
        chainGroup.add(link);
      }
      this.danglingChains.push(chainGroup);
      return chainGroup;
    };

    const neckChain = buildChain(5);
    neckChain.position.set(0, 0.02, 0.17);
    this.neckGroup.add(neckChain);

    this.head = new THREE.Group();
    this.head.position.set(0, 0.26, 0.08);
    this.neckGroup.add(this.head);

    const cranium = new THREE.Mesh(createGauntSkullGeo(), fleshMat);
    cranium.position.set(0, 0.08, 0.02);
    this.head.add(cranium);

    // Surgical steel cranial bolts driven into the temples
    for (const side of [-1, 1]) {
      const bolt = new THREE.Mesh(
        new THREE.CylinderGeometry(0.018, 0.018, 0.09, 6),
        metalShackleMat
      );
      bolt.position.set(side * 0.175, 0.12, 0.02);
      bolt.rotation.z = Math.PI / 2;
      this.head.add(bolt);
    }

    // Sunken sockets + asymmetric bloodshot eyeballs + darting pinpoint irises
    this.irises = [];
    for (const side of [-1, 1]) {
      const socket = new THREE.Mesh(
        new THREE.SphereGeometry(0.058, 10, 10),
        socketMat
      );
      socket.position.set(side * 0.075, 0.102, 0.158);
      socket.scale.set(1.08, side < 0 ? 0.88 : 0.72, 0.54);
      this.head.add(socket);

      const eyeball = new THREE.Mesh(
        new THREE.SphereGeometry(side < 0 ? 0.036 : 0.031, 12, 12),
        scleraMat
      );
      eyeball.position.set(side * 0.075, 0.102, 0.17);
      this.head.add(eyeball);

      const iris = new THREE.Mesh(
        new THREE.SphereGeometry(0.015, 10, 10),
        this.irisMat
      );
      iris.position.set(side * 0.075, 0.102, 0.198);
      this.head.add(iris);
      this.irises.push(iris);
    }

    // Piercing Red Light radiating directly from the Specimen's eyes!
    this.eyeLight = new THREE.PointLight(0xff0b1c, 1.75, 6.2);
    this.eyeLight.position.set(0, 0.102, 0.27);
    this.head.add(this.eyeLight);

    // Upper blood-stained gums & razor needle teeth
    const upperGum = new THREE.Mesh(
      new THREE.TorusGeometry(0.074, 0.019, 6, 12, Math.PI),
      bloodSoakedMat
    );
    upperGum.position.set(0, -0.04, 0.122);
    upperGum.rotation.x = Math.PI / 2;
    this.head.add(upperGum);

    for (let t = -3; t <= 3; t++) {
      const h = 0.042 + (Math.abs(t) === 2 ? 0.03 : (t % 2) * 0.012);
      const tooth = new THREE.Mesh(new THREE.ConeGeometry(0.0095, h, 5), boneMat);
      const ang = t * 0.34;
      tooth.position.set(Math.sin(ang) * 0.074, -0.06, 0.122 + Math.cos(ang) * 0.074);
      tooth.rotation.x = Math.PI + 0.08;
      this.head.add(tooth);
    }

    // Stretching masseter cheek tendons + glistening saliva/blood strands
    const tendonGeo = new THREE.CylinderGeometry(0.013, 0.009, 0.115, 6);
    this.leftJawTendon = new THREE.Mesh(tendonGeo, bloodSoakedMat);
    this.leftJawTendon.position.set(-0.074, -0.058, 0.095);
    this.head.add(this.leftJawTendon);

    this.rightJawTendon = new THREE.Mesh(tendonGeo, bloodSoakedMat);
    this.rightJawTendon.position.set(0.074, -0.058, 0.095);
    this.head.add(this.rightJawTendon);

    this.salivaStrands = [];
    for (let s = -1; s <= 1; s++) {
      const strand = new THREE.Mesh(
        new THREE.CylinderGeometry(0.0025, 0.0018, 0.09, 5),
        salivaMat
      );
      strand.position.set(s * 0.032, -0.068, 0.155 - Math.abs(s) * 0.015);
      this.head.add(strand);
      this.salivaStrands.push(strand);
    }

    // Unhinging Lower Jaw + Lolling Tongue
    this.jawGroup = new THREE.Group();
    this.jawGroup.position.set(0, -0.052, 0.04);

    const jawArch = new THREE.Mesh(
      new THREE.TorusGeometry(0.078, 0.024, 7, 12, Math.PI),
      fleshMat
    );
    jawArch.position.set(0, -0.042, 0.06);
    jawArch.rotation.x = Math.PI / 2;
    this.jawGroup.add(jawArch);

    const chin = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.048, 1),
      bloodSoakedMat
    );
    chin.position.set(0, -0.06, 0.15);
    chin.scale.set(1.06, 0.9, 0.84);
    this.jawGroup.add(chin);

    const mouthThroat = new THREE.Mesh(
      new THREE.SphereGeometry(0.078, 8, 8),
      socketMat
    );
    mouthThroat.position.set(0, 0.0, 0.07);
    mouthThroat.scale.set(0.95, 0.65, 1.12);
    this.jawGroup.add(mouthThroat);

    const tongue = new THREE.Mesh(
      createOrganicLimbGeo(0.026, 0.02, 0.01, 0.12, 8),
      wetMuscleMat
    );
    tongue.position.set(0, -0.02, 0.09);
    tongue.rotation.x = Math.PI / 2 + 0.25;
    this.jawGroup.add(tongue);

    for (let t = -2; t <= 2; t++) {
      const h = 0.04 + (Math.abs(t) === 2 ? 0.025 : 0);
      const tooth = new THREE.Mesh(new THREE.ConeGeometry(0.009, h, 5), boneMat);
      const ang = t * 0.36;
      tooth.position.set(Math.sin(ang) * 0.07, -0.012, 0.07 + Math.cos(ang) * 0.074);
      this.jawGroup.add(tooth);
    }
    this.head.add(this.jawGroup);

    // ------------------------------------------------------------------------
    // ELONGATED BLOOD-SOAKED ARMS, CHAINS & INDEPENDENTLY ARTICULATED TALONS
    // ------------------------------------------------------------------------
    const buildArm = (side: number, scale: number, clawArr: THREE.Group[]) => {
      const shoulder = new THREE.Group();
      shoulder.position.set(side * 0.36, 0.82, 0.02);

      const deltoid = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.105, 1),
        wetMuscleMat
      );
      shoulder.add(deltoid);

      const upperLen = 0.6 * scale;
      const upper = new THREE.Mesh(
        createOrganicLimbGeo(0.08, 0.092, 0.058, upperLen, 14),
        fleshMat
      );
      shoulder.add(upper);

      const forearm = new THREE.Group();
      forearm.position.set(0, -upperLen, 0);

      const elbow = new THREE.Mesh(
        new THREE.SphereGeometry(0.064, 10, 10),
        wetMuscleMat
      );
      forearm.add(elbow);

      const foreLen = 0.66 * scale;
      const lower = new THREE.Mesh(
        createOrganicLimbGeo(0.06, 0.064, 0.036, foreLen, 14),
        bloodSoakedMat
      );
      forearm.add(lower);

      const shackle = new THREE.Mesh(
        new THREE.TorusGeometry(0.062, 0.016, 6, 12),
        metalShackleMat
      );
      shackle.position.y = -foreLen * 0.82;
      shackle.rotation.x = Math.PI / 2;
      forearm.add(shackle);

      const wristChain = buildChain(4);
      wristChain.position.set(0, -foreLen * 0.84, 0.055);
      forearm.add(wristChain);

      const hand = new THREE.Group();
      hand.position.set(0, -foreLen, 0.01);
      const palm = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.056, 1),
        bloodSoakedMat
      );
      palm.scale.set(1.0, 1.42, 0.56);
      hand.add(palm);

      for (let c = -1.5; c <= 1.5; c += 1) {
        const fingerBase = new THREE.Group();
        fingerBase.position.set(c * 0.026, -0.06, 0.01);
        fingerBase.rotation.z = c * 0.16;
        fingerBase.rotation.x = 0.34;

        const phalanx = new THREE.Mesh(
          createOrganicLimbGeo(0.015, 0.012, 0.009, 0.16 * scale, 6),
          bloodSoakedMat
        );
        fingerBase.add(phalanx);

        // Pivot claw at the exact fingertip (-0.155 * scale) & embed base inside flesh so it NEVER floats
        const clawPivot = new THREE.Group();
        clawPivot.position.set(0, -0.152 * scale, 0);
        clawPivot.rotation.x = -0.34;
        const clawGeo = new THREE.ConeGeometry(0.0115, 0.16 * scale, 6);
        clawGeo.rotateX(Math.PI);
        clawGeo.translate(0, -0.068 * scale, 0);
        const clawTip = new THREE.Mesh(clawGeo, boneMat);
        clawPivot.add(clawTip);
        fingerBase.add(clawPivot);

        hand.add(fingerBase);
        clawArr.push(fingerBase);
      }
      forearm.add(hand);
      shoulder.add(forearm);
      this.torso.add(shoulder);
      return { shoulder, forearm };
    };

    const armL = buildArm(-1, 1.18, this.leftClaws);
    const armR = buildArm(1, 1.04, this.rightClaws);
    this.leftArm = armL.shoulder;
    this.leftForearm = armL.forearm;
    this.rightArm = armR.shoulder;
    this.rightForearm = armR.forearm;

    // ------------------------------------------------------------------------
    // ARTICULATED STALKING LEGS
    // ------------------------------------------------------------------------
    const buildLeg = (side: number) => {
      const thighGroup = new THREE.Group();
      thighGroup.position.set(side * 0.185, 0.96, 0);

      const thigh = new THREE.Mesh(
        createOrganicLimbGeo(0.105, 0.115, 0.07, 0.5, 14),
        fleshMat
      );
      thighGroup.add(thigh);

      const shinGroup = new THREE.Group();
      shinGroup.position.set(0, -0.5, 0);

      const knee = new THREE.Mesh(
        new THREE.SphereGeometry(0.074, 10, 10),
        wetMuscleMat
      );
      shinGroup.add(knee);

      const shin = new THREE.Mesh(
        createOrganicLimbGeo(0.07, 0.062, 0.038, 0.48, 14),
        wetMuscleMat
      );
      shinGroup.add(shin);

      const foot = new THREE.Mesh(
        new THREE.BoxGeometry(0.11, 0.056, 0.26),
        bloodSoakedMat
      );
      foot.position.set(0, -0.46, 0.075);
      shinGroup.add(foot);

      thighGroup.add(shinGroup);
      this.bodyPivot.add(thighGroup);
      return { thighGroup, shinGroup };
    };

    const legL = buildLeg(-1);
    const legR = buildLeg(1);
    this.leftThigh = legL.thighGroup;
    this.leftShin = legL.shinGroup;
    this.rightThigh = legR.thighGroup;
    this.rightShin = legR.shinGroup;

    // Dark crimson bio-mist particles
    const pCount = 32;
    const pPos = new Float32Array(pCount * 3);
    for (let i = 0; i < pCount; i++) {
      pPos[i * 3] = (Math.random() - 0.5) * 1.25;
      pPos[i * 3 + 1] = 0.35 + Math.random() * 1.95;
      pPos[i * 3 + 2] = (Math.random() - 0.5) * 1.25;
    }
    const pGeom = new THREE.BufferGeometry();
    pGeom.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
    this.particles = new THREE.Points(
      pGeom,
      new THREE.PointsMaterial({
        color: 0xa81220,
        ...(sporeTex ? { map: sporeTex } : {}),
        size: 0.18,
        transparent: true,
        opacity: 0.48,
        depthWrite: false,
      })
    );
    this.group.add(this.particles);

    this.auraLight = new THREE.PointLight(0xaa101a, 1.35, 8.2);
    this.auraLight.position.set(0, 1.55, 0.25);
    // Weak GPUs skip the ambient aura light entirely (the piercing eye light
    // stays — it's the scare). A detached light costs zero shader time; the
    // intensity/color animations below keep running harmlessly on it.
    if (!getPerfProfile().lowEndGpu) {
      this.group.add(this.auraLight);
    }
  }

  private buildFovRadarMesh(): THREE.Mesh {
    const geom = new THREE.BufferGeometry();
    const positions = new Float32Array((this.rayCount + 2) * 3);
    const indices: number[] = [];
    for (let i = 1; i <= this.rayCount; i++) {
      indices.push(0, i, i + 1);
    }
    geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geom.setIndex(indices);

    this.fovShaderMat = createFovRadarShaderMaterial(
      this.shaderUniforms,
      this.cfg.monsterVisionRange
    );
    const mesh = new THREE.Mesh(geom, this.fovShaderMat);
    mesh.position.y = 0.04;
    return mesh;
  }

  public setEnraged(enraged: boolean): void {
    this.enraged = enraged;
    this.shaderUniforms.uEnraged.value = enraged ? 1 : 0;
    if (enraged) {
      // Dramatic roar transformation pause + grace period so squad can seek hideouts
      this.screamTimer = 2.0;
      this.spasmBurstTimer = 1.4;
      this.enrageGraceTimer = 5.5;
      this.chaseRamp = 0;
      if (this.state !== 'COOLDOWN') {
        this.state = 'COOLDOWN';
        this.stateTimer = 1.65;
        this.chaseTargetIdx = null;
      }
      this.heartMat.color.setHex(0xd4081c);
      this.heartMat.emissive.setHex(0xe00018);
      this.heartMat.emissiveIntensity = 2.6;
      this.irisMat.color.setHex(0xff081e);
      this.eyeLight.intensity = 2.85;
      this.auraLight.color.setHex(0xe00e20);
      this.auraLight.intensity = 2.15;
    } else {
      this.heartMat.color.setHex(0x8a0814);
      this.heartMat.emissive.setHex(0x990410);
      this.heartMat.emissiveIntensity = 1.5;
      this.irisMat.color.setHex(0xff1624);
      this.eyeLight.intensity = 1.75;
      this.auraLight.color.setHex(0xaa101a);
      this.auraLight.intensity = 1.35;
    }
  }

  public detectPlayerInFov(players: PlayerSnapshot[]): number | null {
    const halfFovRad = THREE.MathUtils.degToRad(this.cfg.monsterFovDeg * 0.5);
    const fwdX = Math.sin(this.yaw);
    const fwdZ = Math.cos(this.yaw);

    let closestIdx: number | null = null;
    let closestDist = Infinity;

    for (const p of players) {
      if (!p.alive || p.downed || p.hidingSpotId !== null) continue;
      const dx = p.x - this.x;
      const dz = p.z - this.z;
      const dist = Math.hypot(dx, dz);
      if (dist > this.cfg.monsterVisionRange || dist < 0.01) continue;

      if (dist > 1.25) {
        const dot = (dx * fwdX + dz * fwdZ) / dist;
        const angle = Math.acos(Math.max(-1, Math.min(1, dot)));
        if (angle > halfFovRad) continue;
      }

      if (hasLineOfSight(this.x, this.z, p.x, p.z, this.layout.colliders)) {
        if (dist < closestDist) {
          closestDist = dist;
          closestIdx = p.index;
        }
      }
    }
    return closestIdx;
  }

  public update(
    dt: number,
    players: PlayerSnapshot[],
    callbacks: {
      onDetect: (playerIndex: number, distToPlayer: number) => void;
      onAttack: (playerIndex: number) => void;
      onChaseScream?: (distToPlayer: number) => void;
    }
  ): void {
    this.shaderUniforms.uTime.value += dt;
    this.stateTimer = Math.max(0, this.stateTimer - dt);
    this.pathRepathTimer = Math.max(0, this.pathRepathTimer - dt);
    this.screamTimer = Math.max(0, this.screamTimer - dt);
    this.attackSlashTimer = Math.max(0, this.attackSlashTimer - dt);
    this.unstuckNudgeTimer = Math.max(0, this.unstuckNudgeTimer - dt);
    this.spasmBurstTimer = Math.max(0, this.spasmBurstTimer - dt);
    this.enrageGraceTimer = Math.max(0, this.enrageGraceTimer - dt);
    this.shaderUniforms.uScream.value = this.screamTimer > 0 ? 1 : 0;

    // Uncanny violent head-spasms ("Jacob's Ladder" snaps)
    this.twitchTimer -= dt;
    if (this.twitchTimer <= 0) {
      this.twitchTimer = 0.45 + Math.random() * 1.75;
      this.twitchAngleZ = (Math.random() - 0.5) * 1.15;
      this.twitchAngleY = (Math.random() - 0.5) * 0.9;
      if (Math.random() < 0.35) {
        this.spasmBurstTimer = 0.18 + Math.random() * 0.16;
      }
    } else {
      this.twitchAngleZ *= Math.max(0, 1 - dt * 8.5);
      this.twitchAngleY *= Math.max(0, 1 - dt * 8.5);
    }

    // Erratic independent eye darting
    this.eyeDartTimer -= dt;
    if (this.eyeDartTimer <= 0) {
      this.eyeDartTimer = 0.2 + Math.random() * 0.85;
      this.eyeOffsetX = (Math.random() - 0.5) * 0.014;
      this.eyeOffsetY = (Math.random() - 0.5) * 0.012;
    }

    const seenIdx =
      this.state !== 'COOLDOWN' ? this.detectPlayerInFov(players) : null;

    if (seenIdx !== null) {
      const target = players.find((p) => p.index === seenIdx)!;
      if (this.state !== 'CHASE') {
        this.state = 'CHASE';
        this.chaseTargetIdx = seenIdx;
        this.screamTimer = 1.2;
        this.spasmBurstTimer = 0.35;
        this.chaseScreamTimer = 3.2 + Math.random() * 1.4;
        callbacks.onDetect(seenIdx, dist2D(this.x, this.z, target.x, target.z));
      } else {
        this.chaseTargetIdx = seenIdx;
      }
      this.lastKnownTarget = { x: target.x, z: target.z };
      this.stateTimer = 2.6;
    }

    // Periodic blood-curdling screams while actively chasing
    if (this.state === 'CHASE') {
      this.chaseScreamTimer -= dt;
      if (this.chaseScreamTimer <= 0) {
        this.chaseScreamTimer = 3.1 + Math.random() * 1.6;
        this.screamTimer = 0.9;
        this.spasmBurstTimer = 0.25;
        const aliveDists = players
          .filter((p) => p.alive)
          .map((p) => dist2D(this.x, this.z, p.x, p.z));
        const nearest = aliveDists.length ? Math.min(...aliveDists) : 8;
        callbacks.onChaseScream?.(nearest);
      }
    }

    let moveTarget: Vec2 | null = null;
    let speed = this.enraged
      ? this.cfg.monsterEnragedSpeed
      : this.cfg.monsterBaseSpeed;

    if (this.state === 'COOLDOWN') {
      speed = 0;
      this.chaseRamp = Math.max(0, this.chaseRamp - dt * 0.6);
      if (this.stateTimer <= 0) {
        this.state = 'PATROL';
        this.patrolWaypoints = [];
      }
    } else if (this.state === 'CHASE') {
      this.chaseRamp = Math.min(1, this.chaseRamp + dt / 4.2);
      if (this.enraged) {
        const graceFactor = this.enrageGraceTimer > 0 ? 0.35 : 1.0;
        const ramp = Math.min(1, this.chaseRamp * graceFactor);
        speed =
          this.cfg.monsterChaseSpeed +
          (this.cfg.monsterEnragedChaseSpeed - this.cfg.monsterChaseSpeed) *
            ramp;
      } else {
        speed = this.cfg.monsterChaseSpeed;
      }

      if (this.screamTimer > 0.5 && !this.enraged) {
        speed *= 1.04;
      }

      const nearExposed = players
        .filter(
          (p) =>
            p.alive &&
            !p.downed &&
            p.hidingSpotId === null &&
            dist2D(this.x, this.z, p.x, p.z) < 4.5 &&
            hasLineOfSight(this.x, this.z, p.x, p.z, this.layout.colliders)
        )
        .sort(
          (a, b) =>
            dist2D(this.x, this.z, a.x, a.z) - dist2D(this.x, this.z, b.x, b.z)
        )[0];

      let chased = players.find(
        (p) =>
          p.index === this.chaseTargetIdx &&
          p.alive &&
          !p.downed &&
          p.hidingSpotId === null
      );

      // If original target hid inside a cabin while partner is exposed nearby, switch target immediately!
      if (!chased && nearExposed) {
        this.chaseTargetIdx = nearExposed.index;
        chased = nearExposed;
        this.lastKnownTarget = { x: nearExposed.x, z: nearExposed.z };
        this.stateTimer = Math.max(this.stateTimer, 2.2);
      }

      if (chased && (seenIdx === chased.index || nearExposed?.index === chased.index)) {
        if (this.unstuckNudgeTimer > 0) {
          const cell = worldToCell(this.x, this.z, this.layout);
          moveTarget = cellCenterWorld(cell.cx, cell.cz, this.layout.cellSize);
        } else {
          moveTarget = { x: chased.x, z: chased.z };
        }
      } else if (this.lastKnownTarget && this.stateTimer > 0) {
        if (this.pathRepathTimer <= 0 || this.patrolWaypoints.length === 0) {
          this.patrolWaypoints = findGridPath(
            this.layout,
            this.x,
            this.z,
            this.lastKnownTarget.x,
            this.lastKnownTarget.z
          );
          this.pathRepathTimer = 0.42;
        }
        moveTarget = this.consumeWaypoints();
        if (!moveTarget) {
          this.state = 'INVESTIGATE';
          this.stateTimer = 2.3;
        }
      } else {
        this.state = 'PATROL';
        this.patrolWaypoints = [];
      }
    } else if (this.state === 'INVESTIGATE') {
      this.chaseRamp = Math.max(0, this.chaseRamp - dt * 0.45);
      speed *= 0.82;
      this.yaw = normalizeAngle(
        this.yaw + Math.sin(this.animPhase * 2.4) * dt * 2.4
      );
      if (this.stateTimer <= 0) {
        this.state = 'PATROL';
        this.patrolWaypoints = [];
      }
    } else {
      this.chaseRamp = Math.max(0, this.chaseRamp - dt * 0.45);
      if (this.patrolWaypoints.length === 0) {
        const randCell =
          this.layout.walkableCells[
          Math.floor(Math.random() * this.layout.walkableCells.length)
          ];
        const dest = cellCenterWorld(
          randCell.cx,
          randCell.cz,
          this.layout.cellSize
        );
        this.patrolWaypoints = findGridPath(
          this.layout,
          this.x,
          this.z,
          dest.x,
          dest.z
        );
      }
      moveTarget = this.consumeWaypoints();
    }

    // Immediate melee slash on ANY exposed standing player/AI within claw reach
    if (this.state !== 'COOLDOWN') {
      const hitTarget = players.find(
        (p) =>
          p.alive &&
          !p.downed &&
          p.hidingSpotId === null &&
          dist2D(this.x, this.z, p.x, p.z) < 1.48 &&
          hasLineOfSight(this.x, this.z, p.x, p.z, this.layout.colliders)
      );
      if (hitTarget) {
        callbacks.onAttack(hitTarget.index);
        this.state = 'COOLDOWN';
        this.stateTimer = 1.75;
        this.attackSlashTimer = 0.8;
        this.chaseTargetIdx = null;
        moveTarget = null;
        speed = 0;
      }
    }

    if (moveTarget && speed > 0) {
      const dx = moveTarget.x - this.x;
      const dz = moveTarget.z - this.z;
      const d = Math.hypot(dx, dz);
      if (d > 0.05) {
        const desiredYaw = Math.atan2(dx, dz);
        const turnRate = this.state === 'CHASE' ? 11.5 : 5.4;
        const diff = normalizeAngle(desiredYaw - this.yaw);
        this.yaw = normalizeAngle(
          this.yaw + Math.sign(diff) * Math.min(Math.abs(diff), turnRate * dt)
        );

        const step = Math.min(d, speed * dt);
        const nextPos = resolveCircleCollisions(
          this.x + (dx / d) * step,
          this.z + (dz / d) * step,
          0.38,
          this.layout.colliders
        );
        this.x = nextPos.x;
        this.z = nextPos.z;

        this.stuckCheckTimer += dt;
        if (this.stuckCheckTimer >= 0.55) {
          const moved = dist2D(this.x, this.z, this.lastProgressX, this.lastProgressZ);
          if (moved < 0.14) {
            const cell = worldToCell(this.x, this.z, this.layout);
            const center = cellCenterWorld(cell.cx, cell.cz, this.layout.cellSize);
            this.patrolWaypoints = [center];
            this.unstuckNudgeTimer = 0.65;
            if (this.state === 'PATROL') {
              this.patrolWaypoints = [];
            }
          }
          this.lastProgressX = this.x;
          this.lastProgressZ = this.z;
          this.stuckCheckTimer = 0;
        }
      }
    } else {
      this.stuckCheckTimer = 0;
      this.lastProgressX = this.x;
      this.lastProgressZ = this.z;
    }

    this.animateHorrorRig(dt);
    this.updateFovRadarGeometry();
  }

  public syncRemoteState(
    dt: number,
    remote: {
      x: number;
      z: number;
      yaw: number;
      state: MonsterAIState;
      enraged: boolean;
      screamTimer: number;
    }
  ): void {
    this.shaderUniforms.uTime.value += dt;
    this.x += (remote.x - this.x) * Math.min(1, dt * 16);
    this.z += (remote.z - this.z) * Math.min(1, dt * 16);
    const diff = normalizeAngle(remote.yaw - this.yaw);
    this.yaw = normalizeAngle(this.yaw + diff * Math.min(1, dt * 16));
    if (this.enraged !== remote.enraged) {
      this.setEnraged(remote.enraged);
    }
    this.state = remote.state;
    this.screamTimer = remote.screamTimer;
    this.shaderUniforms.uScream.value = this.screamTimer > 0 ? 1 : 0;
    this.animateHorrorRig(dt);
    this.updateFovRadarGeometry();
  }

  private animateHorrorRig(dt: number): void {
    this.group.position.set(this.x, 0, this.z);
    this.group.rotation.y = this.yaw;

    const isChasing = this.state === 'CHASE';
    const isScreaming = this.screamTimer > 0;
    const isInvestigating = this.state === 'INVESTIGATE';
    const isCooldown = this.state === 'COOLDOWN';
    const isSlashing = this.attackSlashTimer > 0;

    this.chaseWeight = damp(this.chaseWeight, isChasing ? 1 : 0, 9.0, dt);
    this.screamWeight = damp(this.screamWeight, isScreaming ? 1 : 0, 15.0, dt);
    this.investigateWeight = damp(this.investigateWeight, isInvestigating ? 1 : 0, 6.5, dt);
    this.cooldownWeight = damp(this.cooldownWeight, isCooldown ? 1 : 0, 7.0, dt);

    const animSpeed = THREE.MathUtils.lerp(
      isCooldown ? 3.8 : 5.4,
      this.enraged ? 15.8 : 12.8,
      this.chaseWeight
    );
    this.animPhase += dt * animSpeed;
    this.breathPhase += dt * (this.enraged ? 4.6 : isChasing ? 3.6 : 1.85);

    const breath01 = 0.5 + 0.5 * Math.sin(this.breathPhase);
    this.shaderUniforms.uBreath.value = breath01;

    // Heaving ribcage + frantic heartbeat
    const chestScale = 1 + breath01 * (0.055 + this.chaseWeight * 0.035);
    this.chestGroup.scale.set(chestScale, 1 + breath01 * 0.03, chestScale);

    const heartbeat =
      1 + 0.19 * Math.pow(Math.max(0, Math.sin(this.animPhase * 1.5)), 4);
    this.heartMesh.scale.set(0.88 * heartbeat, 1.28 * heartbeat, 0.92 * heartbeat);
    this.auraLight.intensity =
      (this.enraged ? 2.1 : 1.35) +
      (isChasing ? 0.7 : 0.22) * Math.sin(this.animPhase * 2.4);
    this.eyeLight.intensity =
      (this.enraged ? 2.85 : 1.75) +
      this.chaseWeight * 0.65 +
      this.screamWeight * 0.95;

    // Asymmetric broken-limp stalking bob -> predatory loping sprint
    const limpBias = (1 - this.chaseWeight) * Math.max(0, Math.sin(this.animPhase)) * 0.045;
    const bob =
      Math.abs(Math.sin(this.animPhase)) * (0.035 + this.chaseWeight * 0.095) -
      limpBias -
      this.investigateWeight * 0.1;
    this.bodyPivot.position.y = bob;
    this.pelvis.rotation.z =
      Math.sin(this.animPhase) * (0.055 + this.chaseWeight * 0.06) + limpBias * 1.2;

    // Hunched predatory torso
    const targetTorsoX =
      0.36 +
      this.chaseWeight * 0.28 +
      this.investigateWeight * 0.2 -
      this.screamWeight * 0.42 +
      Math.sin(this.breathPhase) * 0.04;
    this.torso.rotation.x = targetTorsoX;
    this.torso.rotation.z = -Math.sin(this.animPhase) * (0.065 + this.chaseWeight * 0.04);
    this.torso.rotation.y = Math.sin(this.animPhase) * (0.07 + this.chaseWeight * 0.11);

    // Violent jaw unhinging + stretching cheek tendons & saliva strands
    const jawOpen =
      0.1 +
      breath01 * 0.1 +
      this.chaseWeight * (0.38 + Math.sin(this.animPhase * 3.4) * 0.1) +
      this.screamWeight * (0.72 + Math.sin(this.animPhase * 6.5) * 0.18);
    this.jawGroup.rotation.x = jawOpen;

    const tendonStretch = 1 + jawOpen * 1.35;
    this.leftJawTendon.scale.y = tendonStretch;
    this.rightJawTendon.scale.y = tendonStretch;

    for (let i = 0; i < this.salivaStrands.length; i++) {
      this.salivaStrands[i].scale.y = 0.65 + jawOpen * 1.9;
    }

    // Uncanny high-frequency head spasm jitter
    const spasmJitterZ =
      this.spasmBurstTimer > 0 ? Math.sin(this.shaderUniforms.uTime.value * 65) * 0.26 : 0;
    const spasmJitterY =
      this.spasmBurstTimer > 0 ? Math.cos(this.shaderUniforms.uTime.value * 58) * 0.18 : 0;

    this.neckGroup.rotation.x =
      0.14 - this.chaseWeight * 0.4 - this.screamWeight * 0.22 + this.investigateWeight * 0.16;
    this.head.rotation.x =
      0.04 -
      this.chaseWeight * 0.2 -
      this.screamWeight * 0.26 +
      Math.sin(this.animPhase * 4.8) * 0.12 * this.screamWeight;
    this.head.rotation.z =
      this.twitchAngleZ +
      spasmJitterZ +
      Math.sin(this.animPhase * 1.4) * 0.14 +
      Math.sin(this.animPhase * 7.2) * 0.36 * this.screamWeight +
      Math.sin(this.breathPhase * 0.9) * 0.28 * this.investigateWeight;
    this.head.rotation.y =
      this.twitchAngleY +
      spasmJitterY +
      Math.cos(this.animPhase * 5.6) * 0.22 * this.screamWeight +
      Math.sin(this.breathPhase * 1.25) * 0.36 * this.investigateWeight;

    // Darting pinpoint irises
    if (this.irises.length === 2) {
      this.irises[0].position.x = -0.075 + this.eyeOffsetX;
      this.irises[0].position.y = 0.102 + this.eyeOffsetY;
      this.irises[1].position.x = 0.075 + this.eyeOffsetX * 0.7;
      this.irises[1].position.y = 0.102 - this.eyeOffsetY * 0.5;
    }

    // Stalking / Sprinting leg stride
    const stride = THREE.MathUtils.lerp(
      isCooldown ? 0.08 : 0.46,
      0.94,
      this.chaseWeight
    );
    const lAng = Math.sin(this.animPhase) * stride;
    const rAng = -Math.sin(this.animPhase) * stride;
    this.leftThigh.rotation.x = lAng - this.investigateWeight * 0.18;
    this.rightThigh.rotation.x = rAng - this.investigateWeight * 0.18;
    this.leftShin.rotation.x = Math.max(0, -lAng) * 0.94 + 0.18 + this.investigateWeight * 0.24;
    this.rightShin.rotation.x = Math.max(0, -rAng) * 0.94 + 0.18 + this.investigateWeight * 0.24;

    // Arms: Brutal Lunge-Rend Slash -> Scream -> Chase -> Patrol
    if (isSlashing) {
      const p = 1 - this.attackSlashTimer / 0.8;
      const slash =
        p < 0.24
          ? -Math.sin((p / 0.24) * (Math.PI * 0.5)) * 0.8
          : Math.sin(((p - 0.24) / 0.76) * Math.PI) * 2.8;
      this.leftArm.rotation.x = -2.2 + slash;
      this.rightArm.rotation.x = -2.0 + slash * 0.94;
      this.leftArm.rotation.z = -0.5 + slash * 0.28;
      this.rightArm.rotation.z = 0.5 - slash * 0.28;
      this.leftForearm.rotation.x = -0.28;
      this.rightForearm.rotation.x = -0.28;
      this.torso.rotation.y += Math.sin(p * Math.PI) * 0.48;
      this.bodyPivot.position.z = Math.sin(p * Math.PI) * 0.22; // predatory lunge forward
    } else {
      this.bodyPivot.position.z = damp(this.bodyPivot.position.z, 0, 10, dt);

      const patrolLX = -0.44 - Math.sin(this.animPhase) * 0.34;
      const patrolRX = -0.24 + Math.sin(this.animPhase) * 0.28;
      const chaseLX = -1.35 - Math.sin(this.animPhase) * 0.62;
      const chaseRX = -1.35 + Math.sin(this.animPhase) * 0.62;
      const screamLX = -1.72 + Math.sin(this.animPhase * 4.2) * 0.32;
      const screamRX = -1.72 - Math.sin(this.animPhase * 4.2) * 0.32;

      let lx = THREE.MathUtils.lerp(patrolLX, chaseLX, this.chaseWeight);
      let rx = THREE.MathUtils.lerp(patrolRX, chaseRX, this.chaseWeight);
      lx = THREE.MathUtils.lerp(lx, screamLX, this.screamWeight);
      rx = THREE.MathUtils.lerp(rx, screamRX, this.screamWeight);

      this.leftArm.rotation.x = lx;
      this.rightArm.rotation.x = rx;
      this.leftArm.rotation.z = -0.14 - this.chaseWeight * 0.12 - this.screamWeight * 0.48;
      this.rightArm.rotation.z = 0.14 + this.chaseWeight * 0.12 + this.screamWeight * 0.48;
      this.leftForearm.rotation.x =
        -0.32 - this.chaseWeight * 0.34 + Math.cos(this.animPhase) * (0.12 + this.chaseWeight * 0.1);
      this.rightForearm.rotation.x =
        -0.38 - this.chaseWeight * 0.28 - Math.cos(this.animPhase) * (0.12 + this.chaseWeight * 0.1);
    }

    // Individual twitching & splaying talons
    const clawSplay = isSlashing || isScreaming ? -0.22 : 0.34;
    for (let i = 0; i < this.leftClaws.length; i++) {
      const twitch = Math.sin(this.shaderUniforms.uTime.value * (9 + i * 2.3)) * 0.14;
      this.leftClaws[i].rotation.x = clawSplay + twitch;
      this.rightClaws[i].rotation.x = clawSplay - twitch;
    }

    // Secondary motion: dangling IV tubes, rusted chains & torn rags
    const swayAmp = 0.14 + this.chaseWeight * 0.32 + this.screamWeight * 0.2;
    for (let i = 0; i < this.danglingTubes.length; i++) {
      this.danglingTubes[i].rotation.x = 0.22 + Math.sin(this.animPhase - i * 0.8) * swayAmp;
    }
    for (let i = 0; i < this.danglingChains.length; i++) {
      this.danglingChains[i].rotation.x = Math.sin(this.animPhase * 1.15 + i) * swayAmp;
      this.danglingChains[i].rotation.z = Math.cos(this.animPhase + i) * (swayAmp * 0.65);
    }
    for (let i = 0; i < this.loinRags.length; i++) {
      this.loinRags[i].rotation.z = Math.sin(this.animPhase + i * 0.9) * (0.09 + this.chaseWeight * 0.18);
    }

    this.particles.rotation.y += dt * (this.enraged ? 2.8 : 1.0);
  }

  private consumeWaypoints(): Vec2 | null {
    while (this.patrolWaypoints.length > 0) {
      const wp = this.patrolWaypoints[0];
      if (dist2D(this.x, this.z, wp.x, wp.z) < 0.75) {
        this.patrolWaypoints.shift();
      } else {
        return wp;
      }
    }
    return null;
  }

  private updateFovRadarGeometry(): void {
    const posAttr = this.fovMesh.geometry.getAttribute(
      'position'
    ) as THREE.BufferAttribute;
    const arr = posAttr.array as Float32Array;
    arr[0] = this.x;
    arr[1] = 0.03;
    arr[2] = this.z;

    const halfFov = THREE.MathUtils.degToRad(this.cfg.monsterFovDeg * 0.5);
    const range = this.cfg.monsterVisionRange;

    for (let i = 0; i <= this.rayCount; i++) {
      const t = i / this.rayCount;
      const angle = this.yaw - halfFov + t * (halfFov * 2);
      const dirX = Math.sin(angle);
      const dirZ = Math.cos(angle);
      const hitDist = castRayDistance(
        this.x,
        this.z,
        dirX,
        dirZ,
        range,
        this.layout.colliders
      );
      const idx = (i + 1) * 3;
      arr[idx] = this.x + dirX * hitDist;
      arr[idx + 1] = 0.03;
      arr[idx + 2] = this.z + dirZ * hitDist;
    }

    posAttr.needsUpdate = true;

    this.fovShaderMat.uniforms.uOrigin.value.set(this.x, this.z);
    this.fovShaderMat.uniforms.uChasing.value = this.state === 'CHASE' ? 1 : 0;
  }
}