import * as THREE from 'three';
import { createRng } from '../procgen/labGenerator';
import { Vec2 } from '../types';
import { BOAT_DECK_Y, createRescueBoatModel } from './boatModel';
import { getPerfProfile } from './quality';
import {
  createConcreteTextures,
  createHazardStripeTexture,
  createWoodPlankTextures,
  hasCanvasBackend,
} from './textures';

export { BOAT_DECK_Y };
export const HARBOR_TOP_DECK_Y = 4.25;
export const HARBOR_WATER_Y = 3.2;

export interface EscapeHarbor {
  root: THREE.Group;
  skyMesh: THREE.Mesh;
  boatGroup: THREE.Group;
  boatWorldPos: Vec2;
  setVisible: (visible: boolean) => void;
  update: (
    dt: number,
    nowMs: number,
    sailing: boolean,
    closeHatch?: boolean
  ) => void;
  resetBoat: () => void;
  getElevationAt: (worldX: number, worldZ: number, nowMs: number) => number;
  getBoatCenterWorld: (
    playerIdx: number,
    nowMs: number
  ) => { x: number; y: number; z: number };
}

export interface SkyPalette {
  zenith: THREE.Color;
  mid: THREE.Color;
  horizon: THREE.Color;
  sun: THREE.Color;
  cloudLit: THREE.Color;
  cloudShadow: THREE.Color;
  waterDeep: THREE.Color;
  sunDir: THREE.Vector3;
  starIntensity: number;
  cloudScale: number;
  cloudDensity: number;
}

export function generateRandomSkyPalette(seed: number): SkyPalette {
  const rng = createRng(seed);

  const zenithHue = rng();
  const horizonHue = (zenithHue + 0.08 + rng() * 0.35) % 1;
  const isNightOrTwilight = rng() < 0.45;

  const zenith = new THREE.Color().setHSL(
    zenithHue,
    0.45 + rng() * 0.4,
    isNightOrTwilight ? 0.09 + rng() * 0.14 : 0.25 + rng() * 0.22
  );
  const mid = new THREE.Color().setHSL(
    (zenithHue + horizonHue) * 0.5,
    0.45 + rng() * 0.35,
    isNightOrTwilight ? 0.18 + rng() * 0.18 : 0.44 + rng() * 0.2
  );
  const horizon = new THREE.Color().setHSL(
    horizonHue,
    0.52 + rng() * 0.38,
    isNightOrTwilight ? 0.24 + rng() * 0.18 : 0.58 + rng() * 0.22
  );
  const sun = new THREE.Color().setHSL(
    (horizonHue + 0.96 + rng() * 0.08) % 1,
    0.7 + rng() * 0.3,
    isNightOrTwilight ? 0.78 : 0.9
  );
  const cloudLit = horizon.clone().lerp(sun, 0.55);
  const cloudShadow = zenith.clone().lerp(mid, 0.65);
  const waterDeep = zenith.clone().lerp(new THREE.Color(0x031824), 0.55);

  const sunAzimuth = (rng() - 0.5) * Math.PI * 1.4;
  const sunElev = 0.14 + rng() * 0.42;
  const sunDir = new THREE.Vector3(
    Math.sin(sunAzimuth) * Math.cos(sunElev),
    Math.sin(sunElev),
    -Math.cos(sunAzimuth) * Math.cos(sunElev)
  ).normalize();

  return {
    zenith,
    mid,
    horizon,
    sun,
    cloudLit,
    cloudShadow,
    waterDeep,
    sunDir,
    starIntensity: isNightOrTwilight ? 0.65 + rng() * 0.35 : rng() * 0.18,
    cloudScale: 1.65 + rng() * 1.45,
    cloudDensity: 0.42 + rng() * 0.26,
  };
}

function createSkyReflectionTexture(
  pal: SkyPalette,
  seed: number
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const w = 256;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, `#${pal.zenith.getHexString()}`);
  grad.addColorStop(0.32, `#${pal.mid.getHexString()}`);
  grad.addColorStop(0.52, `#${pal.horizon.getHexString()}`);
  grad.addColorStop(1, `#${pal.waterDeep.getHexString()}`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  const sunU = (Math.atan2(pal.sunDir.z, pal.sunDir.x) / (Math.PI * 2) + 1) % 1;
  const sunV = 0.5 - Math.asin(pal.sunDir.y) / Math.PI;
  const sx = sunU * w;
  const sy = sunV * h;
  const sGrad = ctx.createRadialGradient(sx, sy, 2, sx, sy, 52);
  sGrad.addColorStop(0, `#${pal.sun.getHexString()}`);
  sGrad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = sGrad;
  ctx.beginPath();
  ctx.arc(sx, sy, 52, 0, Math.PI * 2);
  ctx.fill();

  const rng = createRng(seed + 77);
  ctx.fillStyle = `rgba(${Math.round(pal.cloudLit.r * 255)}, ${Math.round(
    pal.cloudLit.g * 255
  )}, ${Math.round(pal.cloudLit.b * 255)}, 0.34)`;
  for (let i = 0; i < 24; i++) {
    ctx.beginPath();
    ctx.ellipse(
      rng() * w,
      16 + rng() * 44,
      14 + rng() * 28,
      5 + rng() * 9,
      0,
      0,
      Math.PI * 2
    );
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

/**
 * Builds the complete Escape Harbor & Submersed Bunker Exterior:
 * - Grid-free 3D Simplex FBM procedural skydome (unique on every try)
 * - 360° reflective ocean water surrounding the ENTIRE lab (forward & behind!)
 * - Single flat bunker top deck covering the submersed lab, lit by the procedural sky
 * - Illuminated Escape Staircase climbing up out of the final exit onto the pier
 * - Sliding armored stair hatch closing flush with the flat top once boarded
 * - High-detail Rescue Boat receiving the players right inside its cockpit center
 */
export function buildEscapeHarbor(
  exitPos: Vec2,
  exitFacingRotY: number,
  seed: number,
  worldSize = 66
): EscapeHarbor {
  const uniqueSeed = (seed ^ Math.floor(Math.random() * 0xffffffff)) >>> 0;
  const pal = generateRandomSkyPalette(uniqueSeed);
  const skyReflectTex = createSkyReflectionTexture(pal, uniqueSeed);
  const labCenter = worldSize * 0.5;

  const root = new THREE.Group();

  // =========================================================================
  // 1. SMOOTH 3D SIMPLEX-NOISE PROCEDURAL SKYDOME (ZERO GRID ARTIFACTS!)
  // =========================================================================
  const skyUniforms = {
    uTime: { value: 0 },
    uZenith: { value: pal.zenith },
    uMid: { value: pal.mid },
    uHorizon: { value: pal.horizon },
    uSunCol: { value: pal.sun },
    uCloudLit: { value: pal.cloudLit },
    uCloudShadow: { value: pal.cloudShadow },
    uSunDir: { value: pal.sunDir },
    uStars: { value: pal.starIntensity },
    uCloudScale: { value: pal.cloudScale },
    uCloudDensity: { value: pal.cloudDensity },
    uSeedOffset: { value: (uniqueSeed % 997) * 0.37 },
  };

  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: skyUniforms,
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uZenith;
      uniform vec3 uMid;
      uniform vec3 uHorizon;
      uniform vec3 uSunCol;
      uniform vec3 uCloudLit;
      uniform vec3 uCloudShadow;
      uniform vec3 uSunDir;
      uniform float uStars;
      uniform float uCloudScale;
      uniform float uCloudDensity;
      uniform float uSeedOffset;
      varying vec3 vDir;

      // Smooth 3D Simplex Noise (Ashima Arts) — tetrahedral lattice eliminates square grid lines!
      vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
      vec4 mod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
      vec4 permute(vec4 x) { return mod289(((x * 34.0) + 1.0) * x); }
      vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }

      float snoise(vec3 v) {
        const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
        const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
        vec3 i  = floor(v + dot(v, C.yyy));
        vec3 x0 = v - i + dot(i, C.xxx);

        vec3 g = step(x0.yzx, x0.xyz);
        vec3 l = 1.0 - g;
        vec3 i1 = min(g.xyz, l.zxy);
        vec3 i2 = max(g.xyz, l.zxy);

        vec3 x1 = x0 - i1 + C.xxx;
        vec3 x2 = x0 - i2 + C.yyy;
        vec3 x3 = x0 - D.yyy;

        i = mod289(i);
        vec4 p = permute(permute(permute(
                  i.z + vec4(0.0, i1.z, i2.z, 1.0))
                + i.y + vec4(0.0, i1.y, i2.y, 1.0))
                + i.x + vec4(0.0, i1.x, i2.x, 1.0));

        float n_ = 0.142857142857;
        vec3 ns = n_ * D.wyz - D.xzx;
        vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
        vec4 x_ = floor(j * ns.z);
        vec4 y_ = floor(j - 7.0 * x_);
        vec4 x = x_ * ns.x + ns.yyyy;
        vec4 y = y_ * ns.x + ns.yyyy;
        vec4 h = 1.0 - abs(x) - abs(y);
        vec4 b0 = vec4(x.xy, y.xy);
        vec4 b1 = vec4(x.zw, y.zw);
        vec4 s0 = floor(b0) * 2.0 + 1.0;
        vec4 s1 = floor(b1) * 2.0 + 1.0;
        vec4 sh = -step(h, vec4(0.0));
        vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
        vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
        vec3 p0 = vec3(a0.xy, h.x);
        vec3 p1 = vec3(a0.zw, h.y);
        vec3 p2 = vec3(a1.xy, h.z);
        vec3 p3 = vec3(a1.zw, h.w);

        vec4 norm = taylorInvSqrt(vec4(dot(p0,p0), dot(p1,p1), dot(p2,p2), dot(p3,p3)));
        p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;

        vec4 m = max(0.6 - vec4(dot(x0,x0), dot(x1,x1), dot(x2,x2), dot(x3,x3)), 0.0);
        m = m * m;
        return 42.0 * dot(m * m, vec4(dot(p0,x0), dot(p1,x1), dot(p2,x2), dot(p3,x3)));
      }

      float cloudFbm(vec3 p) {
        const mat3 rot = mat3(
           0.80, -0.48,  0.36,
           0.48,  0.86,  0.16,
          -0.36,  0.14,  0.92
        );
        float sum = 0.0;
        float amp = 0.52;
        for (int i = 0; i < 4; i++) {
          sum += amp * (0.5 + 0.5 * snoise(p));
          p = (rot * p) * 2.07 + vec3(3.1, 1.7, 2.3);
          amp *= 0.5;
        }
        return sum;
      }

      vec3 hash33(vec3 p) {
        p = fract(p * vec3(0.1031, 0.1030, 0.0973));
        p += dot(p, p.yxz + 33.33);
        return fract((p.xxy + p.yxx) * p.zyx);
      }

      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y, -0.2, 1.0);

        vec3 col = mix(uHorizon, uMid, smoothstep(-0.02, 0.34, h));
        col = mix(col, uZenith, smoothstep(0.28, 0.92, h));

        float sunDot = max(dot(d, normalize(uSunDir)), 0.0);
        col += uSunCol * pow(sunDot, 12.0) * 0.48;
        col += uSunCol * smoothstep(0.9965, 0.9993, sunDot) * 1.45;

        // Round pinpoint jittered stars in 3D sphere cells
        if (uStars > 0.04 && h > 0.06) {
          vec3 sp = d * 78.0 + vec3(uSeedOffset * 0.13);
          vec3 cell = floor(sp);
          vec3 rnd = hash33(cell);
          vec3 center = 0.25 + 0.5 * rnd;
          float dist = length(fract(sp) - center);
          float show = step(0.84, rnd.x);
          float star = smoothstep(0.14, 0.02, dist) * show;
          float twinkle = 0.68 + 0.32 * sin(uTime * 2.4 + rnd.y * 45.0);
          col += vec3(0.93, 0.97, 1.0) * star * uStars * twinkle * smoothstep(0.06, 0.38, h);
        }

        // Smooth domain-warped 3D cumulus clouds (zero grid distortion anywhere on sphere)
        if (h > 0.0) {
          vec3 cp = vec3(d.x, d.y * 1.65, d.z) * uCloudScale + vec3(uTime * 0.012 + uSeedOffset * 0.21, uSeedOffset * 0.11, uTime * 0.008);
          float warp = cloudFbm(cp * 0.65);
          float n = cloudFbm(cp + vec3(warp * 0.65, warp * 0.25, -warp * 0.55));
          float thresh = 1.0 - uCloudDensity;
          float cloudMask = smoothstep(thresh - 0.08, thresh + 0.22, n) * smoothstep(0.0, 0.16, h);
          vec3 cCol = mix(uCloudShadow, uCloudLit, smoothstep(0.32, 0.84, n + sunDot * 0.32));
          col = mix(col, cCol, cloudMask * 0.86);
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const skyMesh = new THREE.Mesh(
    new THREE.SphereGeometry(360, 44, 30),
    skyMat
  );
  skyMesh.position.set(labCenter, 0, labCenter);
  root.add(skyMesh);

  // =========================================================================
  // 2. SKY-MATCHED SURFACE LIGHTING (lights flat bunker top, stairs, pier, boat)
  // =========================================================================
  const skyTopFill = pal.zenith.clone().lerp(pal.mid, 0.55);
  const skyHemi = new THREE.HemisphereLight(skyTopFill, pal.waterDeep, 1.55);
  skyHemi.position.set(labCenter, 60, labCenter);
  root.add(skyHemi);

  const sunTint = pal.sun.clone().lerp(new THREE.Color(0xffffff), 0.38);
  const sunLight = new THREE.DirectionalLight(sunTint, 1.85);
  sunLight.position.set(
    labCenter + pal.sunDir.x * 80,
    pal.sunDir.y * 80,
    labCenter + pal.sunDir.z * 80
  );
  sunLight.target.position.set(labCenter, HARBOR_TOP_DECK_Y, labCenter);
  root.add(sunLight);
  root.add(sunLight.target);

  // Weak GPUs drop the subtle horizon fill & stair glow — during the escape
  // sequence the harbor stacks ON TOP of the world's lights, and every extra
  // light is a per-fragment cost across all materials. Sun + sky fill remain.
  if (!getPerfProfile().lowEndGpu) {
    const horizonBounce = new THREE.DirectionalLight(pal.horizon, 0.55);
    horizonBounce.position.set(
      labCenter - pal.sunDir.x * 55,
      18,
      labCenter - pal.sunDir.z * 55
    );
    horizonBounce.target.position.set(labCenter, HARBOR_TOP_DECK_Y, labCenter);
    root.add(horizonBounce);
    root.add(horizonBounce.target);
  }

  // =========================================================================
  // 3. 360° REFLECTIVE OCEAN WATER SPREADING FORWARD & BEHIND THE LAB
  // =========================================================================
  const waterUniforms = {
    uTime: { value: 0 },
    uSkyReflect: { value: skyReflectTex },
    uHasTex: { value: skyReflectTex ? 1.0 : 0.0 },
    uWaterDeep: { value: pal.waterDeep },
    uHorizon: { value: pal.horizon },
    uSunCol: { value: pal.sun },
    uSunDir: { value: pal.sunDir },
    uLabMin: { value: new THREE.Vector2(0.35, 0.35) },
    uLabMax: { value: new THREE.Vector2(worldSize - 0.35, worldSize - 0.35) },
  };

  const waterMat = new THREE.ShaderMaterial({
    fog: false,
    uniforms: waterUniforms,
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform sampler2D uSkyReflect;
      uniform float uHasTex;
      uniform vec3 uWaterDeep;
      uniform vec3 uHorizon;
      uniform vec3 uSunCol;
      uniform vec3 uSunDir;
      uniform vec2 uLabMin;
      uniform vec2 uLabMax;
      varying vec3 vWorldPos;

      void main() {
        // Clip water cleanly outside the submersed lab footprint so no water enters indoor rooms/stairwell
        if (
          vWorldPos.x > uLabMin.x && vWorldPos.x < uLabMax.x &&
          vWorldPos.z > uLabMin.y && vWorldPos.z < uLabMax.y
        ) {
          discard;
        }

        vec2 p = vWorldPos.xz;
        float t = uTime;

        float nx = cos(p.x * 0.9 + t * 1.55) * 0.048 +
                   cos(p.x * 2.1 - p.y * 1.6 + t * 2.15) * 0.032 +
                   sin(p.y * 3.5 + t * 2.65) * 0.018;
        float nz = sin(p.y * 1.05 - t * 1.45) * 0.048 +
                   sin(p.y * 2.4 + p.x * 1.3 - t * 1.95) * 0.032 +
                   cos(p.x * 3.2 - t * 2.45) * 0.018;
        vec3 N = normalize(vec3(nx, 1.0, nz));
        vec3 V = normalize(cameraPosition - vWorldPos);

        vec3 R = reflect(-V, N);
        R.y = abs(R.y);

        vec3 reflCol = uHorizon;
        if (uHasTex > 0.5) {
          float u = atan(R.z, R.x) / 6.2831853 + 0.5;
          float v = 0.5 + asin(clamp(R.y, -1.0, 1.0)) / 3.1415926;
          reflCol = texture2D(uSkyReflect, vec2(u, clamp(v, 0.02, 0.98))).rgb;
        }

        float fresnel = 0.08 + 0.92 * pow(1.0 - max(dot(N, V), 0.0), 3.4);
        vec3 col = mix(uWaterDeep, reflCol, fresnel);

        float spec = pow(max(dot(R, normalize(uSunDir)), 0.0), 88.0);
        col += uSunCol * spec * 1.45;

        float distFade = smoothstep(85.0, 260.0, length(vWorldPos.xz - cameraPosition.xz));
        col = mix(col, uHorizon, distFade * 0.78);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const water = new THREE.Mesh(
    new THREE.PlaneGeometry(580, 580, 1, 1),
    waterMat
  );
  water.rotation.x = -Math.PI / 2;
  water.position.set(labCenter, HARBOR_WATER_Y, labCenter);
  root.add(water);

  // =========================================================================
  // 4. SINGLE FLAT CONCRETE TOP DECK + SEAWALL FOR THE SUBMERSED LEVEL
  // =========================================================================
  // Stylized concrete PBR (weathered slabs / seawall / treads / hatch)
  const concreteTex = createConcreteTextures('#46545f', 16);
  const seawallTex = createConcreteTextures('#33404a', 20);
  const treadTex = createConcreteTextures('#4c5a66', 1);
  const hatchTex = createConcreteTextures('#414f5a', 2);
  const deckConcreteMat = new THREE.MeshStandardMaterial({
    ...(concreteTex
      ? { map: concreteTex.map, bumpMap: concreteTex.bumpMap, bumpScale: 0.035, roughnessMap: concreteTex.roughnessMap }
      : {}),
    color: concreteTex ? 0xffffff : 0x3b4854,
    roughness: 0.85,
    metalness: 0.18,
  });
  const treadConcreteMat = new THREE.MeshStandardMaterial({
    ...(treadTex
      ? { map: treadTex.map, bumpMap: treadTex.bumpMap, bumpScale: 0.025, roughnessMap: treadTex.roughnessMap }
      : {}),
    color: treadTex ? 0xffffff : 0x3b4854,
    roughness: 0.85,
    metalness: 0.18,
  });
  const hatchConcreteMat = new THREE.MeshStandardMaterial({
    ...(hatchTex
      ? { map: hatchTex.map, bumpMap: hatchTex.bumpMap, bumpScale: 0.03, roughnessMap: hatchTex.roughnessMap }
      : {}),
    color: hatchTex ? 0xdfe6ea : 0x3b4854,
    roughness: 0.82,
    metalness: 0.2,
  });
  const seawallMat = new THREE.MeshStandardMaterial({
    ...(seawallTex
      ? { map: seawallTex.map, bumpMap: seawallTex.bumpMap, bumpScale: 0.04, roughnessMap: seawallTex.roughnessMap }
      : {}),
    color: seawallTex ? 0xffffff : 0x26313a,
    roughness: 0.9,
    metalness: 0.15,
  });
  const steelTrimMat = new THREE.MeshStandardMaterial({
    color: 0x52616e,
    roughness: 0.35,
    metalness: 0.82,
  });

  // Compute exact world-space hole bounds for the Escape Stairwell (harborLocal: lx in [-1.62..1.62], lz in [-5.75..-0.18])
  const sinR = Math.sin(exitFacingRotY);
  const cosR = Math.cos(exitFacingRotY);
  const localToWorldXZ = (lx: number, lz: number): Vec2 => ({
    x: exitPos.x + lx * cosR + lz * sinR,
    z: exitPos.z - lx * sinR + lz * cosR,
  });
  const corners = [
    localToWorldXZ(-1.62, -5.75),
    localToWorldXZ(1.62, -5.75),
    localToWorldXZ(-1.62, -0.18),
    localToWorldXZ(1.62, -0.18),
  ];
  const holeMinX = Math.max(0, Math.min(...corners.map((c) => c.x)));
  const holeMaxX = Math.min(worldSize, Math.max(...corners.map((c) => c.x)));
  const holeMinZ = Math.max(0, Math.min(...corners.map((c) => c.z)));
  const holeMaxZ = Math.min(worldSize, Math.max(...corners.map((c) => c.z)));

  // Thin deck slab: bottom face sits 16cm ABOVE the lab ceiling plane (3.9) so the
  // two surfaces can never z-fight when looking up the escape stairwell near the dock.
  const slabHeight = 0.19;
  const slabY = HARBOR_TOP_DECK_Y - slabHeight * 0.5;
  const addTopSlab = (x0: number, x1: number, z0: number, z1: number) => {
    const w = x1 - x0;
    const d = z1 - z0;
    if (w <= 0.05 || d <= 0.05) return;
    const slab = new THREE.Mesh(
      new THREE.BoxGeometry(w, slabHeight, d),
      deckConcreteMat
    );
    slab.position.set((x0 + x1) * 0.5, slabY, (z0 + z1) * 0.5);
    root.add(slab);
  };
  addTopSlab(0, holeMinX, 0, worldSize);
  addTopSlab(holeMaxX, worldSize, 0, worldSize);
  addTopSlab(holeMinX, holeMaxX, 0, holeMinZ);
  addTopSlab(holeMinX, holeMaxX, holeMaxZ, worldSize);

  // Outer Concrete Seawall Skirt surrounding all 4 sides of the submersed bunker (down into water)
  // Skirt top stops 2.5cm below the deck top face (was exactly coplanar -> z-fight at dock edge)
  const skirtTop = HARBOR_TOP_DECK_Y - 0.025;
  const wallH = skirtTop + 0.6;
  const wallY = skirtTop - wallH * 0.5;
  const skirtThickness = 0.55;
  const northSkirt = new THREE.Mesh(
    new THREE.BoxGeometry(worldSize + 0.6, wallH, skirtThickness),
    seawallMat
  );
  northSkirt.position.set(labCenter, wallY, 0.15);
  const southSkirt = northSkirt.clone();
  southSkirt.position.set(labCenter, wallY, worldSize - 0.15);

  const westSkirt = new THREE.Mesh(
    new THREE.BoxGeometry(skirtThickness, wallH, worldSize + 0.6),
    seawallMat
  );
  westSkirt.position.set(0.15, wallY, labCenter);
  const eastSkirt = westSkirt.clone();
  eastSkirt.position.set(worldSize - 0.15, wallY, labCenter);
  root.add(northSkirt, southSkirt, westSkirt, eastSkirt);

  // =========================================================================
  // 5. EXIT STAIRCASE -> CLOSABLE HATCH -> SURFACE PIER (ANCHORED AT EXIT)
  // =========================================================================
  const harborLocal = new THREE.Group();
  harborLocal.position.set(exitPos.x, 0, exitPos.z);
  harborLocal.rotation.y = exitFacingRotY;
  root.add(harborLocal);

  const stepGlowMat = new THREE.MeshBasicMaterial({ color: 0x39e5c6 });
  const woodTex = createWoodPlankTextures('#6b4f36');
  const woodMat = new THREE.MeshStandardMaterial({
    ...(woodTex
      ? { map: woodTex.map, bumpMap: woodTex.bumpMap, bumpScale: 0.03, roughnessMap: woodTex.roughnessMap }
      : {}),
    color: woodTex ? 0xffffff : 0x5c4433,
    roughness: 0.82,
  });
  const woodMatLight = new THREE.MeshStandardMaterial({
    ...(woodTex
      ? { map: woodTex.map, bumpMap: woodTex.bumpMap, bumpScale: 0.03, roughnessMap: woodTex.roughnessMap }
      : {}),
    color: woodTex ? 0xd8c4a8 : 0x8a6f52,
    roughness: 0.85,
  });
  const ironMat = new THREE.MeshStandardMaterial({
    color: 0x2b3640,
    metalness: 0.78,
    roughness: 0.38,
  });

  // 16 wide illuminated steps climbing straight from y = 0 (z = -0.35) up to HARBOR_TOP_DECK_Y (z = -5.65)
  const numSteps = 16;
  const zStart = -0.35;
  const zEnd = -5.65;
  const stepDepth = (zStart - zEnd) / numSteps;
  const stepRise = HARBOR_TOP_DECK_Y / numSteps;

  for (let i = 0; i < numSteps; i++) {
    const sy = (i + 0.5) * stepRise;
    const sz = zStart - (i + 0.5) * stepDepth;

    const tread = new THREE.Mesh(
      new THREE.BoxGeometry(2.85, stepRise + 0.08, stepDepth + 0.06),
      treadConcreteMat
    );
    tread.position.set(0, sy - 0.04, sz);
    harborLocal.add(tread);

    const nosing = new THREE.Mesh(
      new THREE.BoxGeometry(2.72, 0.028, 0.035),
      stepGlowMat
    );
    // Nosing strip sits 8mm PROUD of the tread top face (was ~coplanar -> z-fight on stairs)
    nosing.position.set(0, sy + stepRise * 0.5 + 0.008, sz + stepDepth * 0.48);
    harborLocal.add(nosing);
  }

  // Stairwell Concrete Side Retaining Walls & Handrails
  for (const sx of [-1.52, 1.52]) {
    const sideWall = new THREE.Mesh(
      new THREE.BoxGeometry(0.22, HARBOR_TOP_DECK_Y + 0.35, 5.75),
      seawallMat
    );
    sideWall.position.set(sx, (HARBOR_TOP_DECK_Y - 0.25) * 0.5, -2.95);
    harborLocal.add(sideWall);

    // Inclined brushed steel handrail along the stairs
    const railLen = Math.hypot(5.3, HARBOR_TOP_DECK_Y);
    const rail = new THREE.Mesh(
      new THREE.CylinderGeometry(0.035, 0.035, railLen, 8),
      steelTrimMat
    );
    rail.rotation.x = Math.PI / 2 + Math.atan2(HARBOR_TOP_DECK_Y, 5.3);
    rail.position.set(sx * 0.88, HARBOR_TOP_DECK_Y * 0.5 + 0.92, -3.0);
    harborLocal.add(rail);
    // Vertical baluster posts from tread slope up to the handrail
    for (const pz of [-1.1, -2.2, -3.3, -4.4]) {
      const baseY = ((-0.3 - pz) / 5.35) * HARBOR_TOP_DECK_Y;
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, 0.92, 8), steelTrimMat);
      post.position.set(sx * 0.88, baseY + 0.42, pz);
      harborLocal.add(post);
    }
  }

  if (!getPerfProfile().lowEndGpu) {
    const stairGlowLight = new THREE.PointLight(
      pal.horizon.clone().lerp(new THREE.Color(0x9be7ff), 0.35),
      2.2,
      13
    );
    stairGlowLight.position.set(0, 3.2, -3.1);
    harborLocal.add(stairGlowLight);
  }

  // Sliding Armored Stair Bulkhead Hatch Leaves (open until player reaches boat, then close flush!)
  const hatchWidth = holeMaxX - holeMinX + 0.2;
  const hatchLength = holeMaxZ - holeMinZ + 0.2;
  const hatchCenter = {
    x: (holeMinX + holeMaxX) * 0.5,
    z: (holeMinZ + holeMaxZ) * 0.5,
  };
  const hatchGroup = new THREE.Group();
  hatchGroup.position.set(hatchCenter.x, HARBOR_TOP_DECK_Y - 0.08, hatchCenter.z);
  hatchGroup.rotation.y = exitFacingRotY;

  const leftHatchLeaf = new THREE.Mesh(
    new THREE.BoxGeometry(hatchWidth * 0.5, 0.24, hatchLength),
    hatchConcreteMat
  );
  const rightHatchLeaf = new THREE.Mesh(
    new THREE.BoxGeometry(hatchWidth * 0.5, 0.24, hatchLength),
    hatchConcreteMat
  );
  const hatchHazardTex = hasCanvasBackend()
    ? createHazardStripeTexture('#d9a01b', '#14181c', 3)
    : null;
  const hazardStripeMat = new THREE.MeshStandardMaterial({
    ...(hatchHazardTex ? { map: hatchHazardTex } : {}),
    color: hatchHazardTex ? 0xffffff : 0xd9a01b,
    roughness: 0.55,
  });
  for (const leaf of [leftHatchLeaf, rightHatchLeaf]) {
    // Trim depth extended 3cm beyond the leaf so front/back faces are NOT coplanar
    const trim = new THREE.Mesh(
      new THREE.BoxGeometry(0.09, 0.25, hatchLength + 0.03),
      steelTrimMat
    );
    leaf.add(trim);
    const hazard = new THREE.Mesh(
      new THREE.BoxGeometry(hatchWidth * 0.48, 0.255, 0.14),
      hazardStripeMat
    );
    hazard.position.z = hatchLength * 0.46;
    leaf.add(hazard);
    // Stiffening ribs across the leaf top + a manual override hand-wheel
    for (const rz of [-0.3, 0, 0.3]) {
      const rib = new THREE.Mesh(new THREE.BoxGeometry(hatchWidth * 0.46, 0.035, 0.13), steelTrimMat);
      rib.position.set(0, 0.135, hatchLength * rz);
      leaf.add(rib);
    }
    const handWheel = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.022, 8, 20), steelTrimMat);
    handWheel.rotation.x = Math.PI / 2;
    handWheel.position.set(0, 0.17, 0);
    leaf.add(handWheel);
    const wheelPost = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.08, 10), steelTrimMat);
    wheelPost.position.y = 0.14;
    leaf.add(wheelPost);
  }
  const hatchOpenOffset = hatchWidth * 0.62;
  leftHatchLeaf.position.x = -hatchWidth * 0.25 - hatchOpenOffset;
  rightHatchLeaf.position.x = hatchWidth * 0.25 + hatchOpenOffset;
  leftHatchLeaf.visible = false;
  rightHatchLeaf.visible = false;
  hatchGroup.add(leftHatchLeaf, rightHatchLeaf);
  root.add(hatchGroup);

  // Surface Pier extending straight from top of stairs (z = -5.65 out to z = -11.95) at y = HARBOR_TOP_DECK_Y
  const pierY = HARBOR_TOP_DECK_Y;
  const pierBeams = new THREE.Mesh(
    new THREE.BoxGeometry(3.2, 0.28, 6.4),
    ironMat
  );
  pierBeams.position.set(0, pierY - 0.18, -8.8);
  harborLocal.add(pierBeams);

  const plankBoltGeo = new THREE.CylinderGeometry(0.014, 0.014, 0.012, 8);
  for (let i = 0; i < 14; i++) {
    const plank = new THREE.Mesh(
      new THREE.BoxGeometry(3.05, 0.12, 0.4),
      i % 3 === 1 ? woodMatLight : woodMat
    );
    plank.position.set(0, pierY - 0.02, -5.85 - i * 0.45);
    harborLocal.add(plank);
    // Hex bolt heads near both plank ends
    for (const bx of [-1.32, 1.32]) {
      const bolt = new THREE.Mesh(plankBoltGeo, ironMat);
      bolt.position.set(bx, pierY + 0.046, -5.85 - i * 0.45);
      harborLocal.add(bolt);
    }
  }

  // Pier Safety Guardrails & Warm Dock Lanterns
  const lanternMat = new THREE.MeshBasicMaterial({ color: 0xffd166 });
  for (const sx of [-1.46, 1.46]) {
    const topRail = new THREE.Mesh(
      new THREE.CylinderGeometry(0.032, 0.032, 6.2, 8),
      steelTrimMat
    );
    topRail.rotation.x = Math.PI / 2;
    topRail.position.set(sx, pierY + 0.92, -8.8);
    harborLocal.add(topRail);

    for (const lz of [-6.0, -8.8, -11.6]) {
      const piling = new THREE.Mesh(
        new THREE.CylinderGeometry(0.11, 0.13, 2.3, 8),
        woodMat
      );
      piling.position.set(sx, pierY - 0.25, lz);
      harborLocal.add(piling);

      const post = new THREE.Mesh(
        new THREE.CylinderGeometry(0.04, 0.04, 0.96, 8),
        steelTrimMat
      );
      post.position.set(sx, pierY + 0.48, lz);
      harborLocal.add(post);

      if (lz !== -8.8) {
        const lantern = new THREE.Mesh(
          new THREE.CylinderGeometry(0.11, 0.11, 0.22, 8),
          lanternMat
        );
        lantern.position.set(sx, pierY + 1.12, lz);
        harborLocal.add(lantern);
      }
    }
  }

  // Tire fenders hung along the pier faces + coiled mooring ropes at the end
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x14181c, roughness: 0.95 });
  const ropeMat = new THREE.MeshStandardMaterial({ color: 0x9a855e, roughness: 1 });
  for (const sx of [-1, 1]) {
    for (const tz of [-7.4, -9.9]) {
      const tire = new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.085, 10, 20), tireMat);
      tire.rotation.y = Math.PI / 2;
      tire.position.set(sx * 1.68, pierY - 0.42, tz);
      harborLocal.add(tire);
      const tireRope = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.5, 6), ropeMat);
      tireRope.position.set(sx * 1.64, pierY - 0.05, tz);
      harborLocal.add(tireRope);
    }
    for (let coil = 0; coil < 3; coil++) {
      const ropeCoil = new THREE.Mesh(new THREE.TorusGeometry(0.23 - coil * 0.02, 0.042, 8, 22), ropeMat);
      ropeCoil.rotation.x = Math.PI / 2;
      ropeCoil.position.set(sx * 1.02, pierY + 0.07 + coil * 0.075, -11.3);
      harborLocal.add(ropeCoil);
    }
  }

  // Top-deck harbor dressing beside the stairwell (outside the escape rails):
  // crate stack, rusty barrel + fuel can, floodlight pole, mooring bollards.
  const crateMatTop = woodMat;
  const makeHarborCrate = (x: number, y: number, z: number, s: number, rotY: number) => {
    const crate = new THREE.Group();
    crate.position.set(x, y, z);
    crate.rotation.y = rotY;
    const body = new THREE.Mesh(new THREE.BoxGeometry(s, s * 0.78, s * 0.85), crateMatTop);
    body.position.y = s * 0.39;
    crate.add(body);
    for (const bx of [-1, 1]) {
      for (const bz of [-1, 1]) {
        const batten = new THREE.Mesh(new THREE.BoxGeometry(s * 0.09, s * 0.8, s * 0.09), ironMat);
        batten.position.set(bx * s * 0.455, s * 0.39, bz * (s * 0.425 - s * 0.045));
        crate.add(batten);
      }
    }
    const lid = new THREE.Mesh(new THREE.BoxGeometry(s * 1.02, s * 0.09, s * 0.87), ironMat);
    lid.position.y = s * 0.82;
    crate.add(lid);
    harborLocal.add(crate);
  };
  makeHarborCrate(-2.4, HARBOR_TOP_DECK_Y, -6.5, 0.9, 0.2);
  makeHarborCrate(-2.35, HARBOR_TOP_DECK_Y + 0.74, -6.45, 0.68, -0.15);

  const barrelMat = new THREE.MeshStandardMaterial({ color: 0x7a4a2a, metalness: 0.45, roughness: 0.62 });
  const barrel = new THREE.Group();
  barrel.position.set(2.5, HARBOR_TOP_DECK_Y, -6.3);
  const barrelBody = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.92, 18), barrelMat);
  barrelBody.position.y = 0.46;
  barrel.add(barrelBody);
  for (const ry of [0.22, 0.7]) {
    const rib = new THREE.Mesh(new THREE.TorusGeometry(0.305, 0.016, 8, 22), ironMat);
    rib.rotation.x = Math.PI / 2;
    rib.position.y = ry;
    barrel.add(rib);
  }
  const barrelLid = new THREE.Mesh(new THREE.CylinderGeometry(0.29, 0.29, 0.03, 18), ironMat);
  barrelLid.position.y = 0.935;
  barrel.add(barrelLid);
  harborLocal.add(barrel);
  const fuelCan = new THREE.Mesh(
    new THREE.BoxGeometry(0.34, 0.44, 0.18),
    new THREE.MeshStandardMaterial({ color: 0xa83232, metalness: 0.3, roughness: 0.55 })
  );
  fuelCan.position.set(2.95, HARBOR_TOP_DECK_Y + 0.22, -6.75);
  fuelCan.rotation.y = 0.4;
  harborLocal.add(fuelCan);

  // Floodlight pole aimed across the pier head
  const floodPole = new THREE.Group();
  floodPole.position.set(2.75, HARBOR_TOP_DECK_Y, -8.4);
  const poleMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.06, 3.3, 12), ironMat);
  poleMesh.position.y = 1.65;
  floodPole.add(poleMesh);
  const poleBase = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 0.18, 14), deckConcreteMat);
  poleBase.position.y = 0.09;
  floodPole.add(poleBase);
  const floodHead = new THREE.Group();
  floodHead.position.y = 3.35;
  floodHead.rotation.y = -Math.PI / 2;
  floodHead.rotation.x = 0.22;
  const floodBody = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.24, 0.14), ironMat);
  floodHead.add(floodBody);
  const floodLens = new THREE.Mesh(
    new THREE.PlaneGeometry(0.44, 0.17),
    new THREE.MeshBasicMaterial({ color: 0xfff3d1 })
  );
  floodLens.position.z = 0.072;
  floodHead.add(floodLens);
  floodPole.add(floodHead);
  harborLocal.add(floodPole);

  // Mooring bollards flanking the top of the stairs
  for (const bx of [-2.05, 2.05]) {
    const bollard = new THREE.Group();
    bollard.position.set(bx, HARBOR_TOP_DECK_Y, -5.85);
    const postMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.1, 0.55, 14), ironMat);
    postMesh.position.y = 0.275;
    bollard.add(postMesh);
    const capMesh = new THREE.Mesh(new THREE.SphereGeometry(0.1, 14, 8), ironMat);
    capMesh.scale.y = 0.55;
    capMesh.position.y = 0.55;
    bollard.add(capMesh);
    const bandMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.096, 0.096, 0.09, 14, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xe8eef2 })
    );
    bandMesh.position.y = 0.42;
    bollard.add(bandMesh);
    harborLocal.add(bollard);
  }

  // Channel buoy bobbing past the pier head + distant rocky islets on the horizon
  const buoy = new THREE.Group();
  buoy.position.set(3.6, HARBOR_WATER_Y - 0.22, -17);
  const buoyBody = new THREE.Mesh(
    new THREE.CylinderGeometry(0.22, 0.34, 0.7, 12),
    new THREE.MeshStandardMaterial({ color: 0xc0392b, roughness: 0.55, metalness: 0.3 })
  );
  buoyBody.position.y = 0.3;
  buoy.add(buoyBody);
  const buoyTop = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.35, 12), ironMat);
  buoyTop.position.y = 0.82;
  buoy.add(buoyTop);
  const buoyLamp = new THREE.Mesh(
    new THREE.SphereGeometry(0.05, 10, 8),
    new THREE.MeshBasicMaterial({ color: 0xff4757 })
  );
  buoyLamp.position.y = 1.05;
  buoy.add(buoyLamp);
  harborLocal.add(buoy);

  const rockMat = new THREE.MeshStandardMaterial({ color: 0x3a464f, roughness: 0.95, flatShading: true });
  for (const [rx, rz, rs] of [
    [labCenter + 46, labCenter - 58, 9],
    [labCenter - 62, labCenter + 38, 12],
    [labCenter + 30, labCenter + 74, 7],
  ] as const) {
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(rs, 0), rockMat);
    rock.position.set(rx, HARBOR_WATER_Y - rs * 0.35, rz);
    rock.scale.set(1.4, 0.55, 1);
    rock.rotation.y = rx * 0.1;
    root.add(rock);
  }

  // =========================================================================
  // 6. ISOLATED HIGH-DETAIL ESCAPE BOAT (open stern right off end of pier!)
  // =========================================================================
  const boatBaseZ = -14.35;
  const boatBaseY = HARBOR_WATER_Y + 0.34;
  const boatModel = createRescueBoatModel(boatBaseY);
  const boatGroup = boatModel.group;
  boatGroup.position.set(0, boatBaseY, boatBaseZ);
  harborLocal.add(boatGroup);

  // World position of boat cockpit center (where player stands/boards)
  const cockpitLocalZ = boatBaseZ + boatModel.cockpitOffsetZ;
  const boatWorldPos: Vec2 = {
    x: exitPos.x + cockpitLocalZ * sinR,
    z: exitPos.z + cockpitLocalZ * cosR,
  };

  let sailDist = 0;
  let hatchCloseAmt = 0;

  const getBoatWaveY = (t: number) => boatBaseY + Math.sin(t * 1.7) * 0.065;

  const getElevationAt = (
    worldX: number,
    worldZ: number,
    nowMs: number
  ): number => {
    const dx = worldX - exitPos.x;
    const dz = worldZ - exitPos.z;
    // Transform into harborLocal (+Z inward, -Z outward)
    const lz = dx * sinR + dz * cosR;
    if (lz >= -0.3) return 0;
    if (lz > -5.65) {
      const tStair = Math.max(0, Math.min(1, (-0.3 - lz) / (5.65 - 0.3)));
      return tStair * HARBOR_TOP_DECK_Y;
    }
    if (lz >= -11.95) {
      return HARBOR_TOP_DECK_Y;
    }
    // Past pier end -> inside boat deck elevation
    const boatY = getBoatWaveY(nowMs * 0.001);
    return boatY + boatModel.localDeckY;
  };

  const getBoatCenterWorld = (playerIdx: number, nowMs: number) => {
    const latOffset = playerIdx === 0 ? -0.32 : 0.32;
    const curLocalZ = boatBaseZ - sailDist + boatModel.cockpitOffsetZ;
    const x = exitPos.x + latOffset * cosR + curLocalZ * sinR;
    const z = exitPos.z - latOffset * sinR + curLocalZ * cosR;
    const y = getBoatWaveY(nowMs * 0.001) + boatModel.localDeckY;
    return { x, y, z };
  };

  return {
    root,
    skyMesh,
    boatGroup,
    boatWorldPos,
    getElevationAt,
    getBoatCenterWorld,
    setVisible: (visible: boolean) => {
      root.visible = visible;
    },
    resetBoat: () => {
      sailDist = 0;
      hatchCloseAmt = 0;
      leftHatchLeaf.visible = false;
      rightHatchLeaf.visible = false;
      leftHatchLeaf.position.x = -hatchWidth * 0.25 - hatchOpenOffset;
      rightHatchLeaf.position.x = hatchWidth * 0.25 + hatchOpenOffset;
      boatModel.reset(boatBaseY, boatBaseZ);
    },
    update: (
      dt: number,
      nowMs: number,
      sailing: boolean,
      closeHatch = false
    ) => {
      const t = nowMs * 0.001;
      skyUniforms.uTime.value = t;
      waterUniforms.uTime.value = t;

      if (closeHatch) {
        leftHatchLeaf.visible = true;
        rightHatchLeaf.visible = true;
        hatchCloseAmt = Math.min(1, hatchCloseAmt + dt * 1.35);
        const offset = hatchOpenOffset * (1 - hatchCloseAmt);
        leftHatchLeaf.position.x = -hatchWidth * 0.25 - offset;
        rightHatchLeaf.position.x = hatchWidth * 0.25 + offset;
      }

      sailDist = boatModel.updateAnimation(
        dt,
        nowMs,
        boatBaseY,
        boatBaseZ,
        sailing,
        !closeHatch && !sailing
      );
    },
  };
}
