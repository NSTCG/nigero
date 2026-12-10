import * as THREE from 'three';
import { createCircleSpriteTexture } from '../game/textures';

/**
 * NIGERO // UI HUB — "THE OBSERVATION DECK"
 * ---------------------------------------------------------------------------
 * A dark star-field environment inside a sky sphere where the unified 3D
 * spatial UI lives. Menus, pause, end cards & tutorial all render HERE —
 * "somewhere else in the sky sphere" — with a dark heading plate above the
 * panel. The game blinks you in/out of this space on start & finish.
 */

export class HubEnvironment {
  public readonly group = new THREE.Group();

  private readonly skyMesh: THREE.Mesh;
  private readonly skyUniforms: Record<string, { value: unknown }>;
  private readonly starField: THREE.Points;
  private readonly ringMats: THREE.MeshBasicMaterial[] = [];
  private readonly particles: THREE.Points;
  private readonly particleVel: Float32Array;
  private accent = new THREE.Color(0x39e5c6);

  constructor() {
    // ---- Deep-space sky sphere (dark gradient + nebula + pinpoint stars) ----
    this.skyUniforms = {
      uTime: { value: 0 },
      uAccent: { value: this.accent },
      uZenith: { value: new THREE.Color(0x04060d) },
      uMid: { value: new THREE.Color(0x090e1c) },
      uHorizon: { value: new THREE.Color(0x05080f) },
    };

    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: this.skyUniforms,
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uAccent;
        uniform vec3 uZenith;
        uniform vec3 uMid;
        uniform vec3 uHorizon;
        varying vec3 vDir;

        vec3 hash33(vec3 p) {
          p = fract(p * 0.1031);
          p += dot(p, p.yxz + 33.33);
          return fract((p.xxy + p.yxx) * p.zyx);
        }

        float noise3(vec3 p) {
          vec3 i = floor(p);
          vec3 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          float n000 = hash33(i).x;
          float n100 = hash33(i + vec3(1,0,0)).x;
          float n010 = hash33(i + vec3(0,1,0)).x;
          float n110 = hash33(i + vec3(1,1,0)).x;
          float n001 = hash33(i + vec3(0,0,1)).x;
          float n101 = hash33(i + vec3(1,0,1)).x;
          float n011 = hash33(i + vec3(0,1,1)).x;
          float n111 = hash33(i + vec3(1,1,1)).x;
          float nx00 = mix(n000, n100, f.x);
          float nx10 = mix(n010, n110, f.x);
          float nx01 = mix(n001, n101, f.x);
          float nx11 = mix(n011, n111, f.x);
          float nxy0 = mix(nx00, nx10, f.y);
          float nxy1 = mix(nx01, nx11, f.y);
          return mix(nxy0, nxy1, f.z);
        }

        float fbm(vec3 p) {
          float s = 0.0;
          float a = 0.55;
          for (int i = 0; i < 3; i++) {
            s += a * noise3(p);
            p = p * 2.13 + vec3(1.7, 9.2, 4.1);
            a *= 0.5;
          }
          return s;
        }

        void main() {
          vec3 d = normalize(vDir);
          float h = clamp(d.y, -0.4, 1.0);

          vec3 col = mix(uHorizon, uMid, smoothstep(-0.15, 0.3, h));
          col = mix(col, uZenith, smoothstep(0.25, 0.95, h));

          // Faint accent nebula band hugging the horizon
          float neb = fbm(d * 3.2 + vec3(uTime * 0.006, 0.0, uTime * 0.004));
          float band = smoothstep(0.45, 0.0, abs(h - 0.08)) * neb;
          col += uAccent * band * 0.16;

          // Upper nebula wisps
          float wisps = fbm(d * 5.0 + vec3(0.0, uTime * 0.005, 2.0));
          col += uAccent * smoothstep(0.62, 0.95, wisps) * smoothstep(0.1, 0.6, h) * 0.05;

          // Pinpoint stars (3D hash cells, twinkling)
          vec3 sp = d * 90.0;
          vec3 cell = floor(sp);
          vec3 rnd = hash33(cell);
          vec3 center = 0.25 + 0.5 * rnd;
          float dist = length(fract(sp) - center);
          float show = step(0.88, rnd.x);
          float star = smoothstep(0.10, 0.015, dist) * show;
          float twinkle = 0.6 + 0.4 * sin(uTime * 1.8 + rnd.y * 60.0);
          col += vec3(0.9, 0.95, 1.0) * star * twinkle * smoothstep(-0.05, 0.25, h);

          // Below-horizon: deep void with faint accent floor glow
          col += uAccent * smoothstep(-0.05, -0.4, h) * 0.05;

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    this.skyMesh = new THREE.Mesh(new THREE.SphereGeometry(58, 40, 26), skyMat);
    this.group.add(this.skyMesh);

    // ---- Parallax star sprites for depth ----
    const starCount = 420;
    const pos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const r = 34 + Math.random() * 18;
      pos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      pos[i * 3 + 1] = Math.abs(r * Math.cos(phi)) * 0.85 + 1.5;
      pos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.starField = new THREE.Points(
      starGeo,
      new THREE.PointsMaterial({
        color: 0xcfe6ef,
        size: 0.14,
        transparent: true,
        opacity: 0.75,
        sizeAttenuation: true,
        depthWrite: false,
        map: createCircleSpriteTexture(),
      })
    );
    this.group.add(this.starField);

    // ---- Dark reflective deck floor with radial grid ----
    const floorCanvas = document.createElement('canvas');
    floorCanvas.width = 512;
    floorCanvas.height = 512;
    const fctx = floorCanvas.getContext('2d')!;
    fctx.fillStyle = '#04070c';
    fctx.fillRect(0, 0, 512, 512);
    fctx.strokeStyle = 'rgba(120, 170, 185, 0.16)';
    fctx.lineWidth = 1.5;
    for (let r = 30; r < 260; r += 28) {
      fctx.beginPath();
      fctx.arc(256, 256, r, 0, Math.PI * 2);
      fctx.stroke();
    }
    for (let a = 0; a < 24; a++) {
      const ang = (a / 24) * Math.PI * 2;
      fctx.beginPath();
      fctx.moveTo(256 + Math.cos(ang) * 30, 256 + Math.sin(ang) * 30);
      fctx.lineTo(256 + Math.cos(ang) * 256, 256 + Math.sin(ang) * 256);
      fctx.stroke();
    }
    const floorTex = new THREE.CanvasTexture(floorCanvas);
    floorTex.colorSpace = THREE.SRGBColorSpace;

    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(16, 56),
      new THREE.MeshStandardMaterial({
        map: floorTex,
        color: 0x0a1219,
        metalness: 0.72,
        roughness: 0.34,
      })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0.005;
    this.group.add(floor);

    // Accent deck rings (additive glow)
    for (const [rIn, rOut, op] of [
      [2.5, 2.56, 0.5],
      [5.4, 5.44, 0.28],
      [9.2, 9.26, 0.16],
    ] as const) {
      const mat = new THREE.MeshBasicMaterial({
        color: this.accent,
        transparent: true,
        opacity: op,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(rIn, rOut, 72),
        mat
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.02;
      this.group.add(ring);
      this.ringMats.push(mat);
    }

    // ---- Floating dust motes ----
    const dustCount = 260;
    const dustPos = new Float32Array(dustCount * 3);
    this.particleVel = new Float32Array(dustCount);
    for (let i = 0; i < dustCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * 12;
      dustPos[i * 3] = Math.cos(a) * r;
      dustPos[i * 3 + 1] = Math.random() * 6;
      dustPos[i * 3 + 2] = Math.sin(a) * r;
      this.particleVel[i] = 0.06 + Math.random() * 0.16;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
    this.particles = new THREE.Points(
      dustGeo,
      new THREE.PointsMaterial({
        color: 0x9fd8cf,
        size: 0.035,
        transparent: true,
        opacity: 0.4,
        depthWrite: false,
        // Round dust motes instead of square point quads
        map: createCircleSpriteTexture(),
      })
    );
    this.group.add(this.particles);

    this.group.visible = false;
  }

  public setAccent(hex: number): void {
    this.accent.setHex(hex);
    (this.skyUniforms.uAccent.value as THREE.Color).copy(this.accent);
    for (const m of this.ringMats) m.color.copy(this.accent);
  }

  public setVisible(v: boolean): void {
    this.group.visible = v;
  }

  public update(dt: number, nowMs: number, playerX: number, playerZ: number): void {
    if (!this.group.visible) return;
    this.group.position.set(playerX, 0, playerZ);
    this.skyUniforms.uTime.value = nowMs * 0.001;
    this.starField.rotation.y += dt * 0.004;

    // Gentle ring pulse
    const pulse = 0.75 + Math.sin(nowMs * 0.0012) * 0.25;
    this.ringMats[0].opacity = 0.42 * pulse + 0.12;

    // Drifting motes
    const attr = this.particles.geometry.getAttribute(
      'position'
    ) as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    for (let i = 0; i < this.particleVel.length; i++) {
      arr[i * 3 + 1] += this.particleVel[i] * dt;
      if (arr[i * 3 + 1] > 6.5) arr[i * 3 + 1] = 0.1;
    }
    attr.needsUpdate = true;
  }
}

/**
 * Dark heading plate floating above the UI panel — big letterspaced title
 * with accent underline ("good darks heading").
 */
export class UiHeadingPlate {
  public readonly mesh: THREE.Mesh;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly texture: THREE.CanvasTexture;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 1024;
    this.canvas.height = 220;
    this.ctx = this.canvas.getContext('2d')!;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;

    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(2.6, 0.56),
      new THREE.MeshBasicMaterial({
        map: this.texture,
        transparent: true,
        depthWrite: false,
        depthTest: false,
        // Flat UI: room brightness / tone-mapping never dims the text
        toneMapped: false,
      })
    );
    this.texture.generateMipmaps = false;
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
    this.mesh.renderOrder = 4995;
    this.mesh.visible = false;
    this.draw('NIGERO', 'BIO-LAB ESCAPE // THE LAST TWO SUBJECTS', '#39e5c6');
  }

  public draw(title: string, sub: string, accent: string): void {
    const { ctx, canvas } = this;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // Dark plate with soft top-light
    const grad = ctx.createLinearGradient(0, 0, 0, canvas.height);
    grad.addColorStop(0, 'rgba(10, 16, 26, 0.92)');
    grad.addColorStop(1, 'rgba(5, 8, 14, 0.88)');
    ctx.fillStyle = grad;
    ctx.fillRect(24, 18, canvas.width - 48, canvas.height - 36);

    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 2;
    ctx.strokeRect(24, 18, canvas.width - 48, canvas.height - 36);

    // Corner brackets
    ctx.strokeStyle = accent;
    ctx.lineWidth = 4;
    const b = 30;
    for (const [cx, cy, dx, dy] of [
      [24, 18, 1, 1],
      [canvas.width - 24, 18, -1, 1],
      [24, canvas.height - 18, 1, -1],
      [canvas.width - 24, canvas.height - 18, -1, -1],
    ] as const) {
      ctx.beginPath();
      ctx.moveTo(cx + dx * b, cy);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx, cy + dy * b);
      ctx.stroke();
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // Title with letterspacing
    ctx.fillStyle = '#f2f8fa';
    ctx.font = '900 74px "Segoe UI", system-ui, sans-serif';
    const spaced = title.split('').join('\u200a\u200a');
    ctx.fillText(spaced, canvas.width / 2, 88);

    // Accent underline
    ctx.fillStyle = accent;
    ctx.fillRect(canvas.width / 2 - 150, 132, 300, 5);

    ctx.fillStyle = '#8fa8b2';
    ctx.font = '600 24px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(sub, canvas.width / 2, 168);

    this.texture.needsUpdate = true;
  }

  public setVisible(v: boolean): void {
    this.mesh.visible = v;
  }
}