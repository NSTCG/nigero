import * as THREE from 'three';
import {
  animateHandFingers,
  createRealisticHandRig,
  RealisticHandRig,
} from '../game/characters';
import { formatTimeMs } from '../game/leaderboard';
import { HandPoseNet } from '../net/peerRoom';
import { GameMode, GamePhase, LeaderboardEntry } from '../types';

export type TurnMode = 'smooth' | 'snap' | 'off';

export interface VrActionButton {
  id: string;
  label: string;
  x: number; // design-grid units
  y: number;
  w: number;
  h: number;
  variant?: 'primary' | 'secondary' | 'danger' | 'active' | 'ghost';
}

export interface VrInputSnapshot {
  moveForward: number;
  moveRight: number;
  turnDeltaYaw: number;
  interactHeld: boolean;
  interactJustPressed: boolean;
  pauseJustPressed: boolean;
  rayOrigin: THREE.Vector3 | null;
  rayDirection: THREE.Vector3 | null;
}

/**
 * Manages WebXR Left/Right realistic multi-jointed 3D hands,
 * realistic trigger/grip finger curl animations, Left-Wrist Luxury Bio-Watch,
 * and clean edge-triggered XR input.
 */
export class VrHandsController {
  private leftCtrl: THREE.Group | null = null;
  private rightCtrl: THREE.Group | null = null;
  private leftHand: RealisticHandRig;
  private rightHand: RealisticHandRig;
  private watchGroup: THREE.Group | null = null;

  private prevTrigger = false;
  private prevPauseBtn = false;
  private snapReady = true;
  private leftTrig = 0;
  private leftGrip = 0;
  private rightTrig = 0;
  private rightGrip = 0;
  private bound = false;
  public turnMode: TurnMode = 'snap';

  private readonly tmpMat = new THREE.Matrix4();
  private readonly tmpOrigin = new THREE.Vector3();
  private readonly tmpDir = new THREE.Vector3();

  constructor() {
    this.leftHand = createRealisticHandRig(true);
    this.rightHand = createRealisticHandRig(false);
    this.rightHand.laserLine.visible = true;
  }

  public attachToRig(
    xr: THREE.WebXRManager,
    rig: THREE.Group,
    wristWatchGroup: THREE.Group
  ): void {
    this.watchGroup = wristWatchGroup;

    wristWatchGroup.position.set(0, 0, 0);
    wristWatchGroup.rotation.set(0, 0, 0);
    wristWatchGroup.scale.set(0.95, 0.95, 0.95);
    wristWatchGroup.visible = true;
    this.leftHand.watchMount.add(wristWatchGroup);

    const c0 = xr.getController(0);
    const c1 = xr.getController(1);
    rig.add(c0);
    rig.add(c1);

    if (!this.bound) {
      this.bound = true;
      const handleConnect = (ctrl: THREE.Group, evt: { data?: XRInputSource }) => {
        const hand = evt.data?.handedness;
        if (hand === 'left') {
          this.leftCtrl = ctrl;
          ctrl.add(this.leftHand.root);
        } else if (hand === 'right') {
          this.rightCtrl = ctrl;
          ctrl.add(this.rightHand.root);
        }
      };
      c0.addEventListener('connected', (e) =>
        handleConnect(c0, e as unknown as { data?: XRInputSource })
      );
      c1.addEventListener('connected', (e) =>
        handleConnect(c1, e as unknown as { data?: XRInputSource })
      );
    }

    if (!this.leftCtrl && !this.rightCtrl) {
      this.leftCtrl = c0;
      this.rightCtrl = c1;
      c0.add(this.leftHand.root);
      c1.add(this.rightHand.root);
    } else {
      if (this.leftCtrl) this.leftCtrl.add(this.leftHand.root);
      if (this.rightCtrl) this.rightCtrl.add(this.rightHand.root);
    }
  }

  public setWatchVisible(visible: boolean): void {
    if (this.watchGroup) {
      this.watchGroup.visible = visible;
    }
  }

  public detach(): void {
    this.leftHand.root.removeFromParent();
    this.rightHand.root.removeFromParent();
    this.leftCtrl = null;
    this.rightCtrl = null;
  }

  public updateLaserFeedback(hitDistance: number | null): void {
    const pos = this.rightHand.laserLine.geometry.getAttribute(
      'position'
    ) as THREE.BufferAttribute;
    const len = hitDistance !== null ? -Math.min(4.5, hitDistance) : -3.5;
    pos.setXYZ(1, 0, 0, len);
    pos.needsUpdate = true;

    if (hitDistance !== null) {
      this.rightHand.laserDot.visible = true;
      this.rightHand.laserDot.position.set(0, 0, len);
    } else {
      this.rightHand.laserDot.visible = false;
    }
  }

  public poll(xr: THREE.WebXRManager, dt: number): VrInputSnapshot {
    const session = xr.getSession();
    let fwd = 0;
    let right = 0;
    let turnDeltaYaw = 0;
    let triggerPressed = false;
    let pauseBtnPressed = false;
    let lTrigTarget = 0;
    let lGripTarget = 0;
    let rTrigTarget = 0;
    let rGripTarget = 0;

    if (session) {
      for (const src of session.inputSources) {
        const gp = src.gamepad;
        if (!gp) continue;

        const pickAxis = (primary?: number, secondary?: number) => {
          const a = primary ?? 0;
          const b = secondary ?? 0;
          return Math.abs(a) >= Math.abs(b) ? a : b;
        };
        const axX = pickAxis(gp.axes[2], gp.axes[0]);
        const axY = pickAxis(gp.axes[3], gp.axes[1]);

        const trigVal = gp.buttons[0]?.value ?? (gp.buttons[0]?.pressed ? 1 : 0);
        const gripVal = gp.buttons[1]?.value ?? (gp.buttons[1]?.pressed ? 1 : 0);
        const trig = gp.buttons[0]?.pressed ?? false;
        const grip = gp.buttons[1]?.pressed ?? false;
        const btnA = gp.buttons[4]?.pressed ?? false;
        const btnB = gp.buttons[5]?.pressed ?? false;

        if (src.handedness === 'left') {
          if (Math.abs(axX) > 0.14) right += axX;
          if (Math.abs(axY) > 0.14) fwd -= axY;
          lTrigTarget = trigVal;
          lGripTarget = gripVal;
          if (btnB) pauseBtnPressed = true;
        } else {
          if (this.turnMode === 'smooth') {
            if (Math.abs(axX) > 0.16) turnDeltaYaw -= axX * 2.45 * dt;
          } else if (this.turnMode === 'snap') {
            if (Math.abs(axX) > 0.55 && this.snapReady) {
              turnDeltaYaw -= Math.sign(axX) * (Math.PI / 4);
              this.snapReady = false;
            } else if (Math.abs(axX) < 0.28) {
              this.snapReady = true;
            }
          }
          rTrigTarget = Math.max(trigVal, btnA ? 1 : 0);
          rGripTarget = gripVal;
          if (btnB) pauseBtnPressed = true;
        }

        if (trig || grip || btnA) {
          triggerPressed = true;
        }
      }
    }

    // Smooth realistic analog trigger + grip finger animations!
    const k = Math.min(1, dt * 18);
    this.leftTrig += (lTrigTarget - this.leftTrig) * k;
    this.leftGrip += (lGripTarget - this.leftGrip) * k;
    this.rightTrig += (rTrigTarget - this.rightTrig) * k;
    this.rightGrip += (rGripTarget - this.rightGrip) * k;

    animateHandFingers(this.leftHand, this.leftTrig, this.leftGrip);
    animateHandFingers(this.rightHand, this.rightTrig, this.rightGrip);

    const interactJustPressed = triggerPressed && !this.prevTrigger;
    this.prevTrigger = triggerPressed;

    const pauseJustPressed = pauseBtnPressed && !this.prevPauseBtn;
    this.prevPauseBtn = pauseBtnPressed;

    let rayOrigin: THREE.Vector3 | null = null;
    let rayDirection: THREE.Vector3 | null = null;
    const pointerCtrl = this.rightCtrl ?? this.leftCtrl;
    if (pointerCtrl) {
      pointerCtrl.updateWorldMatrix(true, false);
      this.tmpMat.identity().extractRotation(pointerCtrl.matrixWorld);
      this.tmpOrigin.setFromMatrixPosition(pointerCtrl.matrixWorld);
      this.tmpDir.set(0, 0, -1).applyMatrix4(this.tmpMat).normalize();
      rayOrigin = this.tmpOrigin.clone();
      rayDirection = this.tmpDir.clone();
    }

    return {
      moveForward: Math.max(-1, Math.min(1, fwd)),
      moveRight: Math.max(-1, Math.min(1, right)),
      turnDeltaYaw,
      interactHeld: triggerPressed,
      interactJustPressed,
      pauseJustPressed,
      rayOrigin,
      rayDirection,
    };
  }

  /** Extracts 6DoF local controller & HMD pitch poses relative to rig for networked avatar sync. */
  public getLocal6DofSnapshot(
    xr: THREE.WebXRManager,
    rig: THREE.Group,
    camera: THREE.Camera
  ): { pitch: number; lHand?: HandPoseNet; rHand?: HandPoseNet } {
    const xrCam = xr.isPresenting ? xr.getCamera() : camera;
    const qCam = new THREE.Quaternion();
    const qRig = rig.quaternion;
    xrCam.getWorldQuaternion(qCam);
    const qLocal = qRig.clone().invert().multiply(qCam);
    const eul = new THREE.Euler().setFromQuaternion(qLocal, 'YXZ');

    const packCtrl = (
      ctrl: THREE.Group | null,
      trig: number
    ): HandPoseNet | undefined => {
      if (!ctrl) return undefined;
      return [
        Number(ctrl.position.x.toFixed(3)),
        Number(ctrl.position.y.toFixed(3)),
        Number(ctrl.position.z.toFixed(3)),
        Number(ctrl.quaternion.x.toFixed(3)),
        Number(ctrl.quaternion.y.toFixed(3)),
        Number(ctrl.quaternion.z.toFixed(3)),
        Number(ctrl.quaternion.w.toFixed(3)),
        Number(trig.toFixed(2)),
      ];
    };

    return {
      pitch: Number(eul.x.toFixed(3)),
      lHand: packCtrl(this.leftCtrl, Math.max(this.leftTrig, this.leftGrip)),
      rHand: packCtrl(this.rightCtrl, Math.max(this.rightTrig, this.rightGrip)),
    };
  }
}

// ============================================================================
// UNIFIED 3D SPATIAL UI — RESPONSIVE, TRUE-3D BUTTONS THAT POP ON SELECTION
// ---------------------------------------------------------------------------
// Renders inside the sky-sphere hub for BOTH WebXR and non-VR PC/Mobile.
// RESPONSIVE: the design grid adapts to the viewer's screen aspect —
//   • landscape (aspect >= 0.85): 1024x640 wide two-column layout
//   • portrait  (aspect <  0.85): 720x1240 tall single-column layout
// Every text draw is measure-fitted (shrink-then-ellipsize) so NOTHING
// overflows its button/card/canvas bounds at any screen size.
// Screens: Lobby / Pause / Level Complete / Game Over / Tutorial / Keyboard.
// ============================================================================

export type SpatialPhase = GamePhase | 'escaping';
export type BrightnessPreset =
  | 'horror'
  | 'medium'
  | 'bright'
  | 'ultra'
  | 'blaze'
  | 'solar';

export interface SpatialUiState {
  teamName: string;
  mode: GameMode;
  turnMode: TurnMode;
  brightness: BrightnessPreset;
  mobileUi: boolean;
  xrSupported: boolean;
  inXr: boolean;
  editingField: 'team' | 'room' | null;
  peerRole: 'none' | 'host' | 'guest';
  peerRoomCode: string;
  peerInputCode: string;
  peerStatus: string;
  peerConnected: boolean;
  level: number;
  levelsCleared: number;
  lastLevelMs: number;
  totalRunMs: number;
  goTitle: string;
  goReason: string;
  leaderboard: LeaderboardEntry[];
  locationName: string;
  locationTagline: string;
  memoryCount: number;
  memoryTotal: number;
}

const KEY_ROWS = [
  ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
  ['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P'],
  ['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L', '-'],
  ['Z', 'X', 'C', 'V', 'B', 'N', 'M', 'SPACE', 'BACK', 'DONE'],
];

// ---- Responsive design grids ------------------------------------------------
interface DesignGrid {
  designW: number;
  designH: number;
  worldW: number;
}
const LANDSCAPE_GRID: DesignGrid = { designW: 1024, designH: 640, worldW: 2.5 };
// Portrait grid uses a NARROWER design width so fonts occupy a larger share of
// the panel — on a phone (~260-350 CSS px of panel) 16-26px design text maps
// to readable 12-18px instead of 6px.
const PORTRAIT_GRID: DesignGrid = { designW: 480, designH: 880, worldW: 1.9 };
const PORTRAIT_ASPECT_THRESHOLD = 0.85;

/** Backing panel supersampling factor for crisp text on high-DPI screens. */
const BACKING_SS = 2;

const UI_FONT = '"Segoe UI", system-ui, -apple-system, sans-serif';
const MONO_FONT = 'ui-monospace, "Cascadia Mono", Consolas, monospace';

/** Sharp UI texture: no mip blur, flat filtering (text stays crisp). */
function sharpTex(tex: THREE.CanvasTexture): THREE.CanvasTexture {
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

// ---- Measure-based text fitting (never overflow) ----------------------------
function fitFontSize(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  startPx: number,
  weight: string,
  family: string,
  minPx: number
): number {
  let px = startPx;
  while (px > minPx) {
    ctx.font = `${weight} ${px}px ${family}`;
    if (ctx.measureText(text).width <= maxWidth) break;
    px -= 1;
  }
  return px;
}

function truncateToWidth(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > maxWidth) {
    t = t.slice(0, -1);
  }
  return `${t}…`;
}

/** Draws text guaranteed to fit maxWidth (shrink font, then ellipsize). */
function drawFittedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  startPx: number,
  color: string,
  opts: {
    weight?: string;
    family?: string;
    align?: CanvasTextAlign;
    minPx?: number;
  } = {}
): void {
  const {
    weight = '700',
    family = UI_FONT,
    align = 'left',
    minPx = Math.max(9, startPx * 0.5),
  } = opts;
  const px = fitFontSize(ctx, text, maxWidth, startPx, weight, family, minPx);
  ctx.font = `${weight} ${px}px ${family}`;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(truncateToWidth(ctx, text, maxWidth), x, y);
}

/** Word-wraps text to maxWidth; hard-splits single words that still overflow. */
function wrapTextToWidth(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  font: string
): string[] {
  ctx.font = font;
  const safeWords: string[] = [];
  for (const w of text.split(' ')) {
    if (ctx.measureText(w).width > maxWidth) {
      let piece = '';
      for (const ch of w) {
        if (piece && ctx.measureText(piece + ch).width > maxWidth) {
          safeWords.push(piece);
          piece = ch;
        } else {
          piece += ch;
        }
      }
      if (piece) safeWords.push(piece);
    } else {
      safeWords.push(w);
    }
  }
  const lines: string[] = [];
  let line = '';
  for (const w of safeWords) {
    const test = line ? `${line} ${w}` : w;
    if (line && ctx.measureText(test).width > maxWidth) {
      lines.push(line);
      line = w;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.arcTo(x + w, y, x + w, y + rr, rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.arcTo(x + w, y + h, x + w - rr, y + h, rr);
  ctx.lineTo(x + rr, y + h);
  ctx.arcTo(x, y + h, x, y + h - rr, rr);
  ctx.lineTo(x, y + rr);
  ctx.arcTo(x, y, x + rr, y, rr);
  ctx.closePath();
}

/**
 * Live-animated 6DoF controller demonstration for the VR tutorial card.
 * Cycles through input-profile actions: move stick, snap-turn stick,
 * trigger pull (with laser), and menu button press.
 */
export class VrControllerDemo {
  public readonly group = new THREE.Group();
  private readonly ctrl = new THREE.Group();
  private readonly stick = new THREE.Group();
  private readonly trigger: THREE.Mesh;
  private readonly btnB: THREE.Mesh;
  private readonly btnA: THREE.Mesh;
  private readonly ringMat: THREE.MeshStandardMaterial;
  private readonly laser: THREE.Line;
  private readonly laserDot: THREE.Mesh;
  private readonly captionCanvas: HTMLCanvasElement;
  private readonly captionCtx: CanvasRenderingContext2D;
  private readonly captionTex: THREE.CanvasTexture;
  private captionText = '';
  private t = 0;

  private static readonly PHASES = [
    { caption: 'LEFT STICK — WALK & STRAFE', dur: 3.4 },
    { caption: 'RIGHT STICK — SNAP / SMOOTH TURN', dur: 3.4 },
    { caption: 'TRIGGER — INTERACT, GRAB & SELECT', dur: 3.4 },
    { caption: 'B / Y BUTTON — OPEN MENU & PAUSE', dur: 3.4 },
  ];

  constructor() {
    const plastic = new THREE.MeshStandardMaterial({
      color: 0x2a3138,
      metalness: 0.25,
      roughness: 0.55,
      // Slight self-illumination: the hub is unlit, keep the demo readable
      emissive: 0x2a3138,
      emissiveIntensity: 0.6,
    });
    const plasticLight = new THREE.MeshStandardMaterial({
      color: 0x3d464f,
      metalness: 0.3,
      roughness: 0.45,
      emissive: 0x3d464f,
      emissiveIntensity: 0.6,
    });
    this.ringMat = new THREE.MeshStandardMaterial({
      color: 0x1a2128,
      metalness: 0.4,
      roughness: 0.4,
      emissive: 0x39e5c6,
      emissiveIntensity: 0.55,
    });

    // Grip (capsule)
    const grip = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.026, 0.085, 6, 14),
      plastic
    );
    grip.rotation.x = 0.42;
    grip.position.set(0, -0.055, 0.012);
    this.ctrl.add(grip);

    // Head
    const head = new THREE.Mesh(
      new THREE.BoxGeometry(0.085, 0.03, 0.062),
      plasticLight
    );
    head.position.set(0, 0.012, -0.012);
    this.ctrl.add(head);

    // Tracking ring
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.056, 0.0075, 10, 30),
      this.ringMat
    );
    ring.position.set(0, 0.005, -0.01);
    ring.rotation.x = 1.25;
    this.ctrl.add(ring);

    // Thumbstick
    const stickBase = new THREE.Mesh(
      new THREE.CylinderGeometry(0.014, 0.016, 0.008, 14),
      plastic
    );
    stickBase.position.set(-0.022, 0.03, -0.012);
    this.ctrl.add(stickBase);
    const stickShaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.005, 0.006, 0.016, 10),
      plasticLight
    );
    stickShaft.position.y = 0.008;
    this.stick.add(stickShaft);
    const stickCap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.011, 0.01, 0.006, 14),
      new THREE.MeshStandardMaterial({
        color: 0x11161a,
        metalness: 0.2,
        roughness: 0.7,
      })
    );
    stickCap.position.y = 0.018;
    this.stick.add(stickCap);
    this.stick.position.set(-0.022, 0.034, -0.012);
    this.ctrl.add(this.stick);

    // Trigger (front underside)
    this.trigger = new THREE.Mesh(
      new THREE.BoxGeometry(0.02, 0.026, 0.01),
      plasticLight
    );
    this.trigger.position.set(0.024, -0.004, -0.042);
    this.ctrl.add(this.trigger);

    // A / B buttons
    const btnMat = new THREE.MeshStandardMaterial({
      color: 0x39e5c6,
      emissive: 0x1a8f7a,
      emissiveIntensity: 0.7,
      roughness: 0.35,
    });
    this.btnA = new THREE.Mesh(
      new THREE.CylinderGeometry(0.007, 0.007, 0.006, 12),
      btnMat
    );
    this.btnA.position.set(0.014, 0.03, 0.006);
    this.ctrl.add(this.btnA);
    this.btnB = new THREE.Mesh(
      new THREE.CylinderGeometry(0.007, 0.007, 0.006, 12),
      btnMat.clone()
    );
    this.btnB.position.set(0.034, 0.03, -0.006);
    this.ctrl.add(this.btnB);

    // Laser pointer for trigger demo
    const laserGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 0, -0.5),
    ]);
    this.laser = new THREE.Line(
      laserGeo,
      new THREE.LineBasicMaterial({
        color: 0x39e5c6,
        transparent: true,
        opacity: 0.85,
      })
    );
    this.laser.position.set(0.024, -0.004, -0.05);
    this.laser.visible = false;
    this.ctrl.add(this.laser);
    this.laserDot = new THREE.Mesh(
      new THREE.SphereGeometry(0.008, 10, 8),
      new THREE.MeshBasicMaterial({ color: 0x7ffbe8 })
    );
    this.laserDot.position.set(0.024, -0.004, -0.55);
    this.laserDot.visible = false;
    this.ctrl.add(this.laserDot);

    this.group.add(this.ctrl);

    // Caption plate under the controller
    this.captionCanvas = document.createElement('canvas');
    this.captionCanvas.width = 512;
    this.captionCanvas.height = 88;
    this.captionCtx = this.captionCanvas.getContext('2d')!;
    this.captionTex = sharpTex(new THREE.CanvasTexture(this.captionCanvas));
    this.captionTex.colorSpace = THREE.SRGBColorSpace;
    const caption = new THREE.Mesh(
      new THREE.PlaneGeometry(0.62, 0.107),
      new THREE.MeshBasicMaterial({
        map: this.captionTex,
        transparent: true,
        depthWrite: false,
        depthTest: false,
        toneMapped: false,
      })
    );
    caption.position.set(0, -0.19, 0.02);
    this.group.add(caption);

    this.group.scale.setScalar(1.55);

    // The demo floats beside / in front of the on-top UI panel: render it in
    // the overlay pass (after the panel) with back-to-front transparent
    // sorting so it is never hidden by panel geometry.
    this.group.traverse((o) => {
      o.renderOrder = 5030;
      const m = (o as THREE.Mesh).material as
        | THREE.Material
        | THREE.Material[]
        | undefined;
      if (!m) return;
      const list = Array.isArray(m) ? m : [m];
      for (const mat of list) {
        mat.transparent = true;
        mat.depthTest = false;
        mat.depthWrite = false;
        // FLAT UI: room brightness never tints the demo
        mat.toneMapped = false;
        mat.needsUpdate = true;
      }
    });
  }

  private drawCaption(text: string): void {
    if (text === this.captionText) return;
    this.captionText = text;
    const { captionCtx: ctx, captionCanvas: c } = this;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.fillStyle = 'rgba(6, 12, 18, 0.9)';
    roundRectPath(ctx, 4, 4, c.width - 8, c.height - 8, 14);
    ctx.fill();
    ctx.strokeStyle = 'rgba(57, 229, 198, 0.55)';
    ctx.lineWidth = 3;
    ctx.stroke();
    drawFittedText(ctx, text, c.width / 2, c.height / 2 + 1, c.width - 36, 26, '#d9f4ee', {
      weight: '700',
      family: UI_FONT,
      align: 'center',
      minPx: 14,
    });
    this.captionTex.needsUpdate = true;
  }

  public update(dt: number): void {
    this.t += dt;
    const total = VrControllerDemo.PHASES.reduce((s, p) => s + p.dur, 0);
    let tt = this.t % total;
    let phaseIdx = 0;
    let pt = 0;
    for (const p of VrControllerDemo.PHASES) {
      if (tt <= p.dur) {
        pt = tt / p.dur;
        break;
      }
      tt -= p.dur;
      phaseIdx++;
    }
    const phase = VrControllerDemo.PHASES[phaseIdx];
    this.drawCaption(phase.caption);

    // Idle bob
    this.ctrl.position.y = Math.sin(this.t * 1.6) * 0.008;
    this.ctrl.rotation.set(0, 0, 0);
    this.stick.rotation.set(0, 0, 0);
    this.trigger.rotation.x = 0;
    this.btnA.position.y = 0.03;
    this.btnB.position.y = 0.03;
    this.laser.visible = false;
    this.laserDot.visible = false;
    this.ringMat.emissiveIntensity = 0.45 + Math.sin(this.t * 2.2) * 0.15;

    const ease = (x: number) => x * x * (3 - 2 * x);

    if (phaseIdx === 0) {
      // Move stick: circular walk demo + forward/back sway
      this.stick.rotation.x = Math.sin(this.t * 3) * 0.4;
      this.stick.rotation.z = Math.cos(this.t * 3) * 0.4;
      this.ctrl.position.z = Math.sin(this.t * 1.5) * 0.02;
    } else if (phaseIdx === 1) {
      // Snap turn: yaw snap with stick tilt
      const snap = Math.sin(ease(pt) * Math.PI * 2) * 0.45;
      this.ctrl.rotation.y = snap;
      this.stick.rotation.z = Math.sign(snap) * 0.5;
    } else if (phaseIdx === 2) {
      // Trigger pull + laser fire
      const press = Math.max(0, Math.sin(ease(pt) * Math.PI));
      this.trigger.rotation.x = press * 0.7;
      this.laser.visible = press > 0.55;
      this.laserDot.visible = press > 0.55;
      this.laserDot.scale.setScalar(1 + press * 0.8);
    } else {
      // B button press + ring pulse
      const press = Math.max(0, Math.sin(ease(pt) * Math.PI));
      this.btnB.position.y = 0.03 - press * 0.004;
      this.ringMat.emissiveIntensity = 0.45 + press * 1.4;
    }
  }

  public setVisible(v: boolean): void {
    this.group.visible = v;
  }
}

interface UiButtonMesh {
  def: VrActionButton;
  mesh: THREE.Mesh;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  texture: THREE.CanvasTexture;
  baseZ: number;
  pop: number;
  targetPop: number;
  hoverDrawn: boolean;
}

export class VrSpatialUi {
  public readonly group = new THREE.Group();
  private readonly panelMesh: THREE.Mesh;
  private readonly depthPlate: THREE.Mesh;
  private readonly backingCanvas: HTMLCanvasElement;
  private readonly backingCtx: CanvasRenderingContext2D;
  private readonly backingTex: THREE.CanvasTexture;
  private readonly raycaster = new THREE.Raycaster();

  // ---- Responsive grid state ----
  private designW = LANDSCAPE_GRID.designW;
  private designH = LANDSCAPE_GRID.designH;
  private uiScale = LANDSCAPE_GRID.worldW / LANDSCAPE_GRID.designW;
  private worldW = LANDSCAPE_GRID.worldW;
  private worldH =
    LANDSCAPE_GRID.designH * (LANDSCAPE_GRID.worldW / LANDSCAPE_GRID.designW);
  public isPortrait = false;
  /** World-space offset of the hub heading plate above the panel center. */
  public headingOffsetY = 1.28;

  private buttons: VrActionButton[] = [];
  private buttonMeshes: UiButtonMesh[] = [];
  public hoveredId: string | null = null;
  private lastLayoutKey = '';

  /** Current sub-screen of the spatial UI ('main' follows the game phase). */
  public screen: 'main' | 'tutorial' = 'main';

  public readonly demo = new VrControllerDemo();

  public readonly hudPromptMesh: THREE.Mesh;
  private readonly promptCanvas: HTMLCanvasElement;
  private readonly promptCtx: CanvasRenderingContext2D;
  private readonly promptTex: THREE.CanvasTexture;
  private lastPromptText = '';

  constructor() {
    this.backingCanvas = document.createElement('canvas');
    this.backingCanvas.width = this.designW * BACKING_SS;
    this.backingCanvas.height = this.designH * BACKING_SS;
    this.backingCtx = this.backingCanvas.getContext('2d')!;
    this.backingTex = sharpTex(new THREE.CanvasTexture(this.backingCanvas));
    this.backingTex.colorSpace = THREE.SRGBColorSpace;

    this.panelMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(this.worldW, this.worldH),
      new THREE.MeshBasicMaterial({
        map: this.backingTex,
        transparent: true,
        side: THREE.DoubleSide,
        // Hub UI is a menu overlay: always drawn ON TOP of the hub world
        // (depth interaction with the star-field stack caused clipped UI).
        depthTest: false,
        depthWrite: false,
        // FLAT UI: tone mapping / room exposure must never dim the text
        toneMapped: false,
      })
    );
    this.panelMesh.frustumCulled = false;
    this.panelMesh.renderOrder = 5000;
    this.group.add(this.panelMesh);

    // Soft depth plate behind the panel for a layered "glass slab" look
    this.depthPlate = new THREE.Mesh(
      new THREE.PlaneGeometry(this.worldW + 0.14, this.worldH + 0.14),
      new THREE.MeshBasicMaterial({
        color: 0x040a10,
        transparent: true,
        opacity: 0.55,
        side: THREE.DoubleSide,
        depthWrite: false,
        depthTest: false,
        toneMapped: false,
      })
    );
    this.depthPlate.position.z = -0.03;
    this.depthPlate.renderOrder = 4990;
    this.group.add(this.depthPlate);

    // Tutorial controller demo anchored beside (landscape) / below (portrait)
    this.demo.group.position.set(this.worldW / 2 + 0.62, 0.1, 0.28);
    this.demo.group.visible = false;
    this.group.add(this.demo.group);

    this.group.visible = false;

    this.promptCanvas = document.createElement('canvas');
    this.promptCanvas.width = 560;
    this.promptCanvas.height = 92;
    this.promptCtx = this.promptCanvas.getContext('2d')!;
    this.promptTex = sharpTex(new THREE.CanvasTexture(this.promptCanvas));
    this.promptTex.colorSpace = THREE.SRGBColorSpace;

    this.hudPromptMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1.05, 0.17),
      new THREE.MeshBasicMaterial({
        map: this.promptTex,
        transparent: true,
        depthWrite: false,
        depthTest: false,
        toneMapped: false,
      })
    );
    this.hudPromptMesh.renderOrder = 6000;
    this.hudPromptMesh.visible = false;
  }

  // ------------------------------------------------------------------
  // RESPONSIVE MODE SWITCHING
  // ------------------------------------------------------------------

  /**
   * Called with the viewer's screen aspect (non-VR: window aspect; VR: the
   * reference camera aspect, which covers phone-in-VR / Cardboard too).
   * Switches between the landscape & portrait design grids and reflows.
   */
  public setViewportAspect(aspect: number): void {
    const wantPortrait = aspect < PORTRAIT_ASPECT_THRESHOLD;
    if (wantPortrait === this.isPortrait) return;

    this.isPortrait = wantPortrait;
    const grid = wantPortrait ? PORTRAIT_GRID : LANDSCAPE_GRID;
    this.designW = grid.designW;
    this.designH = grid.designH;
    this.uiScale = grid.worldW / grid.designW;
    this.worldW = grid.worldW;
    this.worldH = grid.designH * this.uiScale;
    this.headingOffsetY = this.worldH / 2 + (wantPortrait ? 0.42 : 0.5);

    // Refit canvas + geometry to the new grid
    this.backingCanvas.width = this.designW * BACKING_SS;
    this.backingCanvas.height = this.designH * BACKING_SS;
    this.panelMesh.geometry.dispose();
    this.panelMesh.geometry = new THREE.PlaneGeometry(this.worldW, this.worldH);
    this.depthPlate.geometry.dispose();
    this.depthPlate.geometry = new THREE.PlaneGeometry(
      this.worldW + 0.14,
      this.worldH + 0.14
    );

    this.lastLayoutKey = '';
  }

  public setScreen(screen: 'main' | 'tutorial'): void {
    this.screen = screen;
    this.lastLayoutKey = '';
  }

  /** Debug/automation hook: button layout ground truth. */
  public debugButtonInfo(): {
    count: number;
    ids: string[];
    backingW: number;
    backingH: number;
    worldW: number;
    worldH: number;
    firstYs: number[];
    lastYs: number[];
  } {
    return {
      count: this.buttonMeshes.length,
      ids: this.buttons.map((b) => b.id),
      backingW: this.backingCanvas.width,
      backingH: this.backingCanvas.height,
      worldW: Number(this.worldW.toFixed(3)),
      worldH: Number(this.worldH.toFixed(3)),
      firstYs: this.buttons.slice(0, 4).map((b) => b.y),
      lastYs: this.buttons.slice(-4).map((b) => b.y),
    };
  }


  public setAlwaysOnTop(onTop: boolean): void {
    const mat = this.panelMesh.material as THREE.MeshBasicMaterial;
    if (mat.depthTest === !onTop && mat.depthWrite === !onTop) return;
    mat.depthTest = !onTop;
    mat.depthWrite = !onTop;
    mat.needsUpdate = true;
    this.panelMesh.renderOrder = onTop ? 5000 : 10;
  }

  /**
   * Anchor the whole UI rig exactly where the viewer is LOOKING — the panel
   * is placed along the camera's full 3D view direction (pitch included) and
   * billboarded back at the camera, so it can NEVER drift above/below the
   * view (e.g. the death screen with a low or tilted camera). Distance is
   * solved from FOV & aspect so it fits ANY screen: desktop, tablet, phone
   * portrait or landscape.
   */
  public anchorInHub(camera: THREE.PerspectiveCamera): void {
    camera.updateWorldMatrix(true, false);
    const camPos = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld);
    const fwd = new THREE.Vector3(0, 0, -1)
      .applyQuaternion(camera.getWorldQuaternion(new THREE.Quaternion()))
      .normalize();
    if (fwd.lengthSq() < 0.01) fwd.set(0, 0, -1);

    const halfV = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const halfH = Math.max(0.12, halfV * Math.max(0.2, camera.aspect));
    // Portrait panels fill more of the narrow view (bigger readable text)
    const padX = this.isPortrait ? 0.1 : 0.25;
    const padY = this.isPortrait ? 0.5 : 0.95;
    const distW = (this.worldW / 2 + padX) / halfH;
    const distH = (this.worldH / 2 + padY) / halfV;
    const dist = Math.max(2.0, distW, distH) * 1.18;

    // Full view-direction placement: panel is centered in the current view no
    // matter the camera height/pitch (fixes death-screen UI floating away).
    this.group.position.copy(camPos).addScaledVector(fwd, dist);
    // Never let a steep downward view bury the panel under the hub deck
    this.group.position.y = Math.max(0.35, this.group.position.y);
    this.group.lookAt(camPos);

    // Demo placement: beside the panel in landscape; floating in the panel's
    // reserved empty bottom band in portrait (overlay pass, never clipped).
    if (this.isPortrait) {
      this.demo.group.position.set(0, -this.worldH / 2 + 0.28, 0.5);
      this.demo.group.scale.setScalar(1.0);
    } else {
      this.demo.group.position.set(this.worldW / 2 + 0.62, 0.1, 0.28);
      this.demo.group.scale.setScalar(1.55);
    }
  }

  public positionInFrontOfCamera(
    camera: THREE.Camera,
    dist = 1.9,
    alignToView = false
  ): void {
    camera.updateWorldMatrix(true, false);
    const camPos = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld);
    const quat = camera.getWorldQuaternion(new THREE.Quaternion());

    if (alignToView) {
      const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(quat).normalize();
      this.group.position.copy(camPos).addScaledVector(fwd, dist);
      this.group.quaternion.copy(quat);
      return;
    }

    const fwd = new THREE.Vector3(0, 0, -1)
      .applyQuaternion(quat)
      .setY(0)
      .normalize();
    if (fwd.lengthSq() < 0.01) fwd.set(0, 0, -1);

    this.group.position.copy(camPos).addScaledVector(fwd, dist);
    this.group.position.y = Math.max(1.15, camPos.y - 0.04);
    this.group.lookAt(camPos.x, this.group.position.y, camPos.z);
  }

  public updateHudPrompt(text: string, camera: THREE.Camera): void {
    if (!text) {
      this.hudPromptMesh.visible = false;
      return;
    }
    this.hudPromptMesh.visible = true;

    camera.updateWorldMatrix(true, false);
    const camPos = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld);
    const quat = camera.getWorldQuaternion(new THREE.Quaternion());
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(quat).normalize();
    this.hudPromptMesh.position.copy(camPos).addScaledVector(fwd, 1.3);
    this.hudPromptMesh.position.y -= 0.25;
    this.hudPromptMesh.lookAt(camPos);

    if (text === this.lastPromptText) return;
    this.lastPromptText = text;
    const { promptCtx: ctx, promptCanvas: c } = this;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.fillStyle = 'rgba(7, 15, 22, 0.9)';
    roundRectPath(ctx, 6, 6, c.width - 12, c.height - 12, 16);
    ctx.fill();
    ctx.strokeStyle = '#39e5c6';
    ctx.lineWidth = 3;
    ctx.stroke();
    drawFittedText(ctx, text, c.width / 2, c.height / 2, c.width - 40, 24, '#ffffff', {
      weight: '700',
      family: MONO_FONT,
      align: 'center',
      minPx: 12,
    });
    this.promptTex.needsUpdate = true;
  }

  public update(dt: number): void {
    // Pop-forward animation for hovered / selected buttons
    for (const bm of this.buttonMeshes) {
      bm.targetPop = bm.def.id === this.hoveredId ? 1 : 0;
      bm.pop += (bm.targetPop - bm.pop) * Math.min(1, dt * 13);
      bm.mesh.position.z = bm.baseZ + bm.pop * 0.085;
      const s = 1 + bm.pop * 0.05;
      bm.mesh.scale.set(s, s, 1);
      if (bm.pop > 0.02 && !bm.hoverDrawn) {
        this.drawButtonFace(bm, true);
        bm.hoverDrawn = true;
      } else if (bm.pop <= 0.02 && bm.hoverDrawn) {
        this.drawButtonFace(bm, false);
        bm.hoverDrawn = false;
      }
    }
    if (this.demo.group.visible) this.demo.update(dt);
  }

  public updateRaycast(
    rayOrigin: THREE.Vector3 | null,
    rayDir: THREE.Vector3 | null
  ): { hitDistance: number | null; hoveredButtonId: string | null } {
    if (!this.group.visible || !rayOrigin || !rayDir) {
      this.hoveredId = null;
      return { hitDistance: null, hoveredButtonId: null };
    }
    this.raycaster.set(rayOrigin, rayDir);
    return this.resolveRayHit();
  }

  public updatePointerRaycast(
    ndcX: number,
    ndcY: number,
    camera: THREE.Camera
  ): { hitDistance: number | null; hoveredButtonId: string | null } {
    if (!this.group.visible) {
      this.hoveredId = null;
      return { hitDistance: null, hoveredButtonId: null };
    }
    this.raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), camera);
    return this.resolveRayHit();
  }

  private resolveRayHit(): {
    hitDistance: number | null;
    hoveredButtonId: string | null;
  } {
    const meshes = this.buttonMeshes.map((b) => b.mesh);
    const hits = this.raycaster.intersectObjects(meshes, false);
    let hitDistance: number | null = null;
    let found: string | null = null;

    if (hits.length > 0) {
      hitDistance = hits[0].distance;
      const hitMesh = hits[0].object;
      for (const bm of this.buttonMeshes) {
        if (bm.mesh === hitMesh) {
          found = bm.def.id;
          break;
        }
      }
    } else {
      // Fallback: panel hit keeps the VR laser length feedback working
      const panelHits = this.raycaster.intersectObject(this.panelMesh, false);
      if (panelHits.length > 0) hitDistance = panelHits[0].distance;
    }

    this.hoveredId = found;
    return { hitDistance, hoveredButtonId: found };
  }

  // ------------------------------------------------------------------
  // BACKING PANEL (drawn per screen, dynamic grid size)
  // ------------------------------------------------------------------

  private drawBacking(
    title: string | null,
    sub: string,
    accent: string,
    footer: string
  ): void {
    const ctx = this.backingCtx;
    const W = this.designW;
    const H = this.designH;
    // Draw in design-space coords; canvas is supersampled BACKING_SS×
    ctx.setTransform(BACKING_SS, 0, 0, BACKING_SS, 0, 0);
    ctx.clearRect(0, 0, W, H);

    // Glass gradient body
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, 'rgba(10, 17, 26, 0.94)');
    grad.addColorStop(0.5, 'rgba(7, 12, 19, 0.94)');
    grad.addColorStop(1, 'rgba(5, 9, 14, 0.94)');
    ctx.fillStyle = grad;
    roundRectPath(ctx, 6, 6, W - 12, H - 12, 26);
    ctx.fill();

    // Hairline border + accent top rule
    ctx.strokeStyle = 'rgba(255,255,255,0.10)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = accent;
    ctx.globalAlpha = 0.85;
    ctx.fillRect(40, 10, W - 80, 3);
    ctx.globalAlpha = 1;

    // Corner ticks
    ctx.strokeStyle = accent;
    ctx.lineWidth = 3;
    ctx.globalAlpha = 0.7;
    const t = 26;
    for (const [cx, cy, dx, dy] of [
      [22, 22, 1, 1],
      [W - 22, 22, -1, 1],
      [22, H - 22, 1, -1],
      [W - 22, H - 22, -1, -1],
    ] as const) {
      ctx.beginPath();
      ctx.moveTo(cx + dx * t, cy);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx, cy + dy * t);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    if (title) {
      const titleY = this.isPortrait ? 58 : 62;
      const subY = this.isPortrait ? 94 : 100;
      drawFittedText(ctx, title, W / 2, titleY, W - 90, this.isPortrait ? 36 : 42, '#f0f7f9', {
        weight: '800',
        align: 'center',
        minPx: 18,
      });
      if (sub) {
        drawFittedText(ctx, sub, W / 2, subY, W - 90, this.isPortrait ? 17 : 19, '#8ba3ad', {
          weight: '600',
          align: 'center',
          minPx: 11,
        });
      }
      ctx.fillStyle = accent;
      ctx.globalAlpha = 0.8;
      ctx.fillRect(W / 2 - 90, subY + 18, 180, 3);
      ctx.globalAlpha = 1;
    }

    // Subtle dot grid texture
    ctx.fillStyle = 'rgba(255,255,255,0.022)';
    for (let y = 24; y < H - 24; y += 26) {
      for (let x = 24; x < W - 24; x += 26) {
        ctx.fillRect(x, y, 2, 2);
      }
    }

    if (footer) {
      drawFittedText(
        ctx,
        footer,
        W / 2,
        H - (this.isPortrait ? 24 : 22),
        W - 80,
        this.isPortrait ? 15 : 16,
        '#68808b',
        { weight: '600', align: 'center', minPx: 10 }
      );
    }

    this.backingTex.needsUpdate = true;
  }

  // ------------------------------------------------------------------
  // BUTTON FACES (measure-fitted labels — never overflow)
  // ------------------------------------------------------------------

  private makeButtonMesh(def: VrActionButton): UiButtonMesh {
    const pxPerUnit = 2;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(8, Math.round(def.w * pxPerUnit));
    canvas.height = Math.max(8, Math.round(def.h * pxPerUnit));
    const ctx = canvas.getContext('2d')!;
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    sharpTex(texture);

    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(def.w * this.uiScale, def.h * this.uiScale),
      new THREE.MeshBasicMaterial({
        map: texture,
        transparent: true,
        depthWrite: false,
        depthTest: false,
        // FLAT UI: unaffected by room brightness / tone mapping
        toneMapped: false,
      })
    );
    mesh.position.set(
      (def.x + def.w / 2 - this.designW / 2) * this.uiScale,
      (this.designH / 2 - (def.y + def.h / 2)) * this.uiScale,
      0.015
    );
    mesh.renderOrder = 5010;

    const bm: UiButtonMesh = {
      def,
      mesh,
      canvas,
      ctx,
      texture,
      baseZ: 0.015,
      pop: 0,
      targetPop: 0,
      hoverDrawn: false,
    };
    this.drawButtonFace(bm, false);
    return bm;
  }

  private drawButtonFace(bm: UiButtonMesh, hovered: boolean): void {
    const { ctx, canvas, def } = bm;
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    const variant = def.variant ?? 'secondary';
    let g: CanvasGradient;
    if (variant === 'primary') {
      g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, hovered ? '#3af0cd' : '#1fc4a6');
      g.addColorStop(1, hovered ? '#17b899' : '#0e8f78');
    } else if (variant === 'danger') {
      g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, hovered ? '#ff5e6c' : '#a02833');
      g.addColorStop(1, hovered ? '#d63a49' : '#6e1d26');
    } else if (variant === 'active') {
      g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, hovered ? '#2a7d92' : '#1f6274');
      g.addColorStop(1, hovered ? '#1d5a6b' : '#154654');
    } else if (variant === 'ghost') {
      g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(
        0,
        hovered ? 'rgba(30, 48, 60, 0.7)' : 'rgba(18, 30, 40, 0.55)'
      );
      g.addColorStop(
        1,
        hovered ? 'rgba(22, 36, 46, 0.7)' : 'rgba(12, 22, 30, 0.55)'
      );
    } else {
      g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, hovered ? '#26455c' : '#182a38');
      g.addColorStop(1, hovered ? '#1b3547' : '#101d28');
    }

    ctx.fillStyle = g;
    roundRectPath(ctx, 3, 3, w - 6, h - 6, Math.min(18, h * 0.28));
    ctx.fill();

    ctx.strokeStyle = hovered
      ? '#ffffff'
      : variant === 'active'
        ? '#39e5c6'
        : variant === 'primary'
          ? 'rgba(255,255,255,0.35)'
          : 'rgba(120, 190, 185, 0.4)';
    ctx.lineWidth = hovered ? 5 : 3;
    if (hovered) {
      ctx.shadowColor = '#39e5c6';
      ctx.shadowBlur = 18;
    }
    ctx.stroke();
    ctx.shadowBlur = 0;

    // Label: measure-fit inside the button face (shrink, then ellipsize)
    const maxW = w - 26;
    const startPx = Math.min(h * 0.44, 40);
    const px = fitFontSize(ctx, def.label, maxW, startPx, '700', UI_FONT, 15);
    ctx.font = `700 ${px}px ${UI_FONT}`;
    ctx.fillStyle =
      variant === 'primary' ? '#03130f' : hovered ? '#ffffff' : '#dcebee';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(truncateToWidth(ctx, def.label, maxW), w / 2, h / 2 + 1);

    bm.texture.needsUpdate = true;
  }

  private rebuildButtons(): void {
    for (const bm of this.buttonMeshes) {
      bm.mesh.removeFromParent();
      bm.mesh.geometry.dispose();
      bm.texture.dispose();
      (bm.mesh.material as THREE.Material).dispose();
    }
    this.buttonMeshes = [];
    for (const def of this.buttons) {
      const bm = this.makeButtonMesh(def);
      this.group.add(bm.mesh);
      this.buttonMeshes.push(bm);
    }
  }

  // ------------------------------------------------------------------
  // SCREENS
  // ------------------------------------------------------------------

  public render(phase: SpatialPhase, state: SpatialUiState): void {
    const show =
      phase === 'menu' ||
      phase === 'paused' ||
      phase === 'level-complete' ||
      phase === 'game-over';
    this.group.visible = show;
    if (!show) {
      this.demo.setVisible(false);
      return;
    }

    const showTutorial = this.screen === 'tutorial' && phase === 'menu';
    this.demo.setVisible(showTutorial);

    // Layout key (WITHOUT hover) — full rebuild only when content changes
    const layoutKey = `${this.isPortrait}|${phase}|${showTutorial}|${state.teamName}|${state.mode}|${state.turnMode}|${state.brightness}|${state.mobileUi}|${state.xrSupported}|${state.inXr}|${state.editingField}|${state.peerRole}|${state.peerRoomCode}|${state.peerInputCode}|${state.peerStatus}|${state.peerConnected}|${state.level}|${state.goTitle}|${state.leaderboard.length}|${state.locationName}|${state.memoryCount}`;
    if (layoutKey !== this.lastLayoutKey) {
      this.lastLayoutKey = layoutKey;
      this.buttons = [];

      if (showTutorial) {
        this.renderTutorial(state);
      } else if (phase === 'menu') {
        if (state.editingField !== null) {
          this.renderKeyboardOverlay(state);
        } else {
          this.renderLobby(state);
        }
      } else if (phase === 'paused') {
        this.renderPause(state);
      } else if (phase === 'level-complete') {
        this.renderLevelComplete(state);
      } else if (phase === 'game-over') {
        this.renderGameOver(state);
      }

      this.rebuildButtons();
    }

    // Cheap hover-face refresh: only redraw buttons whose hover state flipped
    for (const bm of this.buttonMeshes) {
      const hovered = bm.def.id === this.hoveredId;
      if (hovered !== bm.hoverDrawn) {
        this.drawButtonFace(bm, hovered);
        bm.hoverDrawn = hovered;
      }
    }
  }

  // ---- LOBBY ----

  private renderLobby(state: SpatialUiState): void {
    if (this.isPortrait) {
      this.renderLobbyPortrait(state);
      return;
    }
    this.drawBacking(
      null,
      '',
      '#39e5c6',
      state.inXr
        ? 'POINT RIGHT CONTROLLER — PULL TRIGGER TO SELECT'
        : 'CLICK / TAP TO SELECT — HOVER TO POP FORWARD'
    );

    const ctx = this.backingCtx;
    // Brand row
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#f0f7f9';
    ctx.font = `800 30px ${UI_FONT}`;
    ctx.fillText('NIGERO', 44, 52);
    ctx.fillStyle = '#39e5c6';
    ctx.fillRect(44, 74, 118, 3);
    drawFittedText(
      ctx,
      `${state.locationName} // ${state.locationTagline}`,
      180,
      56,
      790,
      17,
      '#8ba3ad',
      { weight: '600', minPx: 11 }
    );

    // Team name box + edit
    ctx.fillStyle = 'rgba(14, 26, 36, 0.75)';
    roundRectPath(ctx, 40, 110, 500, 54, 12);
    ctx.fill();
    ctx.strokeStyle = state.teamName ? 'rgba(57,229,198,0.5)' : '#ff4757';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#8ea6b3';
    ctx.font = `bold 15px ${UI_FONT}`;
    ctx.textAlign = 'left';
    ctx.fillText('SUBJECT PAIR', 58, 130);
    drawFittedText(ctx, state.teamName || 'ENTER NAME...', 190, 138, 330, 24, '#ffffff', {
      weight: '800',
      minPx: 13,
    });

    this.buttons.push({
      id: 'ui-edit-team',
      label: 'EDIT',
      x: 430,
      y: 118,
      w: 96,
      h: 38,
      variant: 'secondary',
    });

    const modes: { id: GameMode; label: string }[] = [
      { id: 'coop-ai', label: '2P — AI PARTNER' },
      { id: 'coop-peer', label: '2P — ONLINE ROOM' },
      { id: 'coop-split', label: '2P — SPLIT SCREEN' },
      { id: 'solo', label: '1P — SOLO' },
    ];
    modes.forEach((m, i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const bx = 40 + col * 258;
      const by = 180 + row * 56;
      const disabled = state.inXr && m.id === 'coop-split';
      this.buttons.push({
        id: disabled ? 'ui-noop' : `ui-mode-${m.id}`,
        label: disabled ? `${m.label} (PC ONLY)` : m.label,
        x: bx,
        y: by,
        w: 246,
        h: 46,
        variant: state.mode === m.id ? 'active' : 'secondary',
      });
    });

    if (state.mode === 'coop-peer') {
      ctx.fillStyle = 'rgba(10, 22, 32, 0.85)';
      roundRectPath(ctx, 40, 300, 500, 168, 14);
      ctx.fill();
      ctx.strokeStyle = 'rgba(57, 229, 198, 0.35)';
      ctx.lineWidth = 2;
      ctx.stroke();

      this.buttons.push(
        { id: 'ui-peer-host', label: 'CREATE ROOM', x: 56, y: 314, w: 150, h: 44, variant: 'secondary' },
        { id: 'ui-edit-room', label: `CODE ${state.peerInputCode || '____'}`, x: 216, y: 314, w: 170, h: 44, variant: 'secondary' },
        { id: 'ui-peer-join', label: 'JOIN', x: 396, y: 314, w: 128, h: 44, variant: 'primary' }
      );

      if (state.peerRoomCode && state.peerRole === 'host') {
        drawFittedText(ctx, `HOST CODE: ${state.peerRoomCode}`, 58, 392, 240, 20, '#39e5c6', {
          weight: '800',
          family: MONO_FONT,
          minPx: 13,
        });
        this.buttons.push({
          id: 'ui-peer-copy',
          label: 'COPY INVITE LINK',
          x: 300,
          y: 372,
          w: 224,
          h: 40,
          variant: 'secondary',
        });
      }

      drawFittedText(
        ctx,
        (state.peerStatus || 'Create a Room or enter a Code to join.').slice(0, 64),
        58,
        440,
        466,
        15,
        state.peerConnected ? '#2ed573' : '#ffa502',
        { weight: '700', minPx: 10 }
      );
    } else {
      const turnTxt =
        state.turnMode === 'snap'
          ? 'TURN: SNAP 45°'
          : state.turnMode === 'smooth'
            ? 'TURN: SMOOTH'
            : 'TURN: OFF';
      this.buttons.push(
        { id: 'vr-cycle-turn', label: turnTxt, x: 40, y: 302, w: 160, h: 48, variant: 'secondary' },
        { id: 'ui-toggle-mobile', label: `TOUCH PAD: ${state.mobileUi ? 'ON' : 'OFF'}`, x: 210, y: 302, w: 160, h: 48, variant: state.mobileUi ? 'active' : 'secondary' },
        { id: 'ui-cycle-brightness', label: `LIGHT: ${state.brightness.toUpperCase()}`, x: 380, y: 302, w: 160, h: 48, variant: state.brightness === 'horror' ? 'secondary' : 'active' }
      );
      this.buttons.push({
        id: 'ui-cycle-location',
        label: `LOCATION: ${state.locationName}`,
        x: 40,
        y: 362,
        w: 330,
        h: 48,
        variant: 'secondary',
      });
      if (!state.inXr) {
        this.buttons.push({
          id: 'ui-enter-vr',
          label: state.xrSupported ? 'ENTER WEBXR VR' : 'WEBXR VR',
          x: 380,
          y: 362,
          w: 160,
          h: 48,
          variant: 'secondary',
        });
      }
    }

    // Right column: leaderboard
    ctx.fillStyle = 'rgba(11, 22, 31, 0.8)';
    roundRectPath(ctx, 566, 110, 418, 250, 14);
    ctx.fill();
    ctx.strokeStyle = 'rgba(57, 229, 198, 0.28)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = '#39e5c6';
    ctx.font = `bold 18px ${UI_FONT}`;
    ctx.textAlign = 'left';
    ctx.fillText('FASTEST ESCAPES', 586, 140);
    this.buttons.push({
      id: 'ui-clear-lb',
      label: 'CLEAR',
      x: 900,
      y: 122,
      w: 68,
      h: 32,
      variant: 'danger',
    });

    const top = state.leaderboard.slice(0, 5);
    if (top.length === 0) {
      ctx.fillStyle = '#8ea6b3';
      ctx.font = `16px ${UI_FONT}`;
      ctx.fillText('No escapes yet. Be the first pair out.', 586, 190);
    } else {
      top.forEach((e, idx) => {
        const nm = e.teamName.slice(0, 12).padEnd(13, ' ');
        drawFittedText(
          ctx,
          `${idx + 1}. ${nm} ${formatTimeMs(e.bestLevelTimeMs)} (${e.levelsCleared})`,
          586,
          178 + idx * 36,
          380,
          17,
          idx === 0 ? '#ffd166' : '#e6f2f5',
          { weight: '700', family: MONO_FONT, minPx: 11 }
        );
      });
    }

    // Memory fragments card
    ctx.fillStyle = 'rgba(11, 22, 31, 0.8)';
    roundRectPath(ctx, 566, 374, 418, 94, 14);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 209, 102, 0.3)';
    ctx.stroke();
    drawFittedText(ctx, 'MEMORY FRAGMENTS RECOVERED', 586, 402, 300, 17, '#ffd166', {
      weight: '800',
      minPx: 11,
    });
    ctx.fillStyle = '#e6f2f5';
    ctx.font = `bold 26px ${MONO_FONT}`;
    ctx.textAlign = 'left';
    ctx.fillText(`${state.memoryCount} / ${state.memoryTotal || 7}`, 586, 440);
    drawFittedText(ctx, 'Find the archive TVs in-sector', 968, 440, 260, 14, '#8ea6b3', {
      weight: '400',
      align: 'right',
      minPx: 10,
    });

    // Bottom row: tutorial + start
    this.buttons.push({
      id: 'ui-tutorial',
      label: 'HOW TO PLAY',
      x: 40,
      y: 496,
      w: 240,
      h: 88,
      variant: 'ghost',
    });

    const startLabel =
      state.mode === 'coop-peer'
        ? state.peerConnected && state.peerRole === 'host'
          ? 'START ONLINE MATCH'
          : state.peerRole === 'guest' && state.peerConnected
            ? 'WAITING FOR HOST...'
            : 'CONNECT ROOM FIRST'
        : 'INITIATE AWAKENING';

    this.buttons.push({
      id: 'vr-start',
      label: startLabel,
      x: 296,
      y: 496,
      w: 688,
      h: 88,
      variant: 'primary',
    });
  }

  private renderLobbyPortrait(state: SpatialUiState): void {
    this.drawBacking(
      null,
      '',
      '#39e5c6',
      state.inXr
        ? 'POINT RIGHT CONTROLLER — PULL TRIGGER TO SELECT'
        : 'TAP TO SELECT — BUTTONS POP FORWARD'
    );

    const ctx = this.backingCtx;
    const M = 22; // margin (480-wide grid)
    const CW = 436; // content width
    const COL = 212; // half-column width

    // Brand block
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#f0f7f9';
    ctx.font = `800 27px ${UI_FONT}`;
    ctx.fillText('NIGERO', M, 42);
    ctx.fillStyle = '#39e5c6';
    ctx.fillRect(M, 60, 96, 3);
    drawFittedText(
      ctx,
      `${state.locationName} // ${state.locationTagline}`,
      M,
      80,
      CW,
      13,
      '#8ba3ad',
      { weight: '600', minPx: 9 }
    );

    // Team row
    ctx.fillStyle = 'rgba(14, 26, 36, 0.75)';
    roundRectPath(ctx, M, 96, 300, 44, 10);
    ctx.fill();
    ctx.strokeStyle = state.teamName ? 'rgba(57,229,198,0.5)' : '#ff4757';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#8ea6b3';
    ctx.font = `bold 11px ${UI_FONT}`;
    ctx.fillText('SUBJECT PAIR', M + 12, 112);
    drawFittedText(ctx, state.teamName || 'ENTER NAME...', M + 92, 119, 190, 17, '#ffffff', {
      weight: '800',
      minPx: 10,
    });
    this.buttons.push({
      id: 'ui-edit-team',
      label: 'EDIT',
      x: M + 312,
      y: 99,
      w: 124,
      h: 38,
      variant: 'secondary',
    });

    // Modes 2x2
    const modes: { id: GameMode; label: string }[] = [
      { id: 'coop-ai', label: '2P — AI PARTNER' },
      { id: 'coop-peer', label: '2P — ONLINE ROOM' },
      { id: 'coop-split', label: '2P — SPLIT SCREEN' },
      { id: 'solo', label: '1P — SOLO' },
    ];
    modes.forEach((m, i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const disabled = state.inXr && m.id === 'coop-split';
      this.buttons.push({
        id: disabled ? 'ui-noop' : `ui-mode-${m.id}`,
        label: disabled ? `${m.label} (PC)` : m.label,
        x: M + col * (COL + 12),
        y: 152 + row * 54,
        w: COL,
        h: 46,
        variant: state.mode === m.id ? 'active' : 'secondary',
      });
    });

    if (state.mode === 'coop-peer') {
      ctx.fillStyle = 'rgba(10, 22, 32, 0.85)';
      roundRectPath(ctx, M, 268, CW, 152, 12);
      ctx.fill();
      ctx.strokeStyle = 'rgba(57, 229, 198, 0.35)';
      ctx.lineWidth = 2;
      ctx.stroke();

      this.buttons.push(
        { id: 'ui-peer-host', label: 'CREATE ROOM', x: M + 12, y: 280, w: 128, h: 42, variant: 'secondary' },
        { id: 'ui-edit-room', label: `CODE ${state.peerInputCode || '____'}`, x: M + 150, y: 280, w: 128, h: 42, variant: 'secondary' },
        { id: 'ui-peer-join', label: 'JOIN', x: M + 288, y: 280, w: 136, h: 42, variant: 'primary' }
      );

      if (state.peerRoomCode && state.peerRole === 'host') {
        drawFittedText(ctx, `HOST CODE: ${state.peerRoomCode}`, M + 12, 348, 220, 15, '#39e5c6', {
          weight: '800',
          family: MONO_FONT,
          minPx: 10,
        });
        this.buttons.push({
          id: 'ui-peer-copy',
          label: 'COPY INVITE LINK',
          x: M + 240,
          y: 332,
          w: 184,
          h: 36,
          variant: 'secondary',
        });
      }

      drawFittedText(
        ctx,
        (state.peerStatus || 'Create a Room or enter a Code to join.').slice(0, 52),
        M + 12,
        396,
        CW - 24,
        12,
        state.peerConnected ? '#2ed573' : '#ffa502',
        { weight: '700', minPx: 9 }
      );
    } else {
      const turnTxt =
        state.turnMode === 'snap'
          ? 'TURN: SNAP 45°'
          : state.turnMode === 'smooth'
            ? 'TURN: SMOOTH'
            : 'TURN: OFF';
      this.buttons.push(
        { id: 'vr-cycle-turn', label: turnTxt, x: M, y: 268, w: COL, h: 46, variant: 'secondary' },
        { id: 'ui-toggle-mobile', label: `TOUCH PAD: ${state.mobileUi ? 'ON' : 'OFF'}`, x: M + COL + 12, y: 268, w: COL, h: 46, variant: state.mobileUi ? 'active' : 'secondary' },
        { id: 'ui-cycle-brightness', label: `LIGHT: ${state.brightness.toUpperCase()}`, x: M, y: 322, w: COL, h: 46, variant: state.brightness === 'horror' ? 'secondary' : 'active' }
      );
      if (!state.inXr) {
        this.buttons.push({
          id: 'ui-enter-vr',
          label: state.xrSupported ? 'ENTER WEBXR VR' : 'WEBXR VR',
          x: M + COL + 12,
          y: 322,
          w: COL,
          h: 46,
          variant: 'secondary',
        });
      }
      this.buttons.push({
        id: 'ui-cycle-location',
        label: `LOCATION: ${state.locationName}`,
        x: M,
        y: 376,
        w: CW,
        h: 46,
        variant: 'secondary',
      });
    }

    // Memories card
    const memY = state.mode === 'coop-peer' ? 432 : 434;
    ctx.fillStyle = 'rgba(11, 22, 31, 0.8)';
    roundRectPath(ctx, M, memY, CW, 76, 12);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 209, 102, 0.3)';
    ctx.lineWidth = 2;
    ctx.stroke();
    drawFittedText(ctx, 'MEMORY FRAGMENTS RECOVERED', M + 14, memY + 22, 300, 13, '#ffd166', {
      weight: '800',
      minPx: 9,
    });
    ctx.fillStyle = '#e6f2f5';
    ctx.font = `bold 20px ${MONO_FONT}`;
    ctx.textAlign = 'left';
    ctx.fillText(`${state.memoryCount} / ${state.memoryTotal || 7}`, M + 14, memY + 52);
    drawFittedText(ctx, 'Find the archive TVs in-sector', M + CW - 14, memY + 52, 200, 11, '#8ea6b3', {
      weight: '400',
      align: 'right',
      minPx: 8,
    });

    // Leaderboard card
    const lbY = memY + 88;
    ctx.fillStyle = 'rgba(11, 22, 31, 0.8)';
    roundRectPath(ctx, M, lbY, CW, 196, 12);
    ctx.fill();
    ctx.strokeStyle = 'rgba(57, 229, 198, 0.28)';
    ctx.stroke();
    ctx.fillStyle = '#39e5c6';
    ctx.font = `bold 15px ${UI_FONT}`;
    ctx.textAlign = 'left';
    ctx.fillText('FASTEST ESCAPES', M + 14, lbY + 22);
    this.buttons.push({
      id: 'ui-clear-lb',
      label: 'CLEAR',
      x: M + CW - 78,
      y: lbY + 10,
      w: 64,
      h: 26,
      variant: 'danger',
    });

    const top = state.leaderboard.slice(0, 4);
    if (top.length === 0) {
      ctx.fillStyle = '#8ea6b3';
      ctx.font = `12px ${UI_FONT}`;
      ctx.fillText('No escapes yet. Be the first pair out.', M + 14, lbY + 56);
    } else {
      top.forEach((e, idx) => {
        const nm = e.teamName.slice(0, 12).padEnd(13, ' ');
        drawFittedText(
          ctx,
          `${idx + 1}. ${nm} ${formatTimeMs(e.bestLevelTimeMs)} (${e.levelsCleared})`,
          M + 14,
          lbY + 54 + idx * 34,
          CW - 28,
          14,
          idx === 0 ? '#ffd166' : '#e6f2f5',
          { weight: '700', family: MONO_FONT, minPx: 9 }
        );
      });
    }

    // Bottom: tutorial + start
    this.buttons.push({
      id: 'ui-tutorial',
      label: 'HOW TO PLAY',
      x: M,
      y: 716,
      w: CW,
      h: 50,
      variant: 'ghost',
    });

    const startLabel =
      state.mode === 'coop-peer'
        ? state.peerConnected && state.peerRole === 'host'
          ? 'START ONLINE MATCH'
          : state.peerRole === 'guest' && state.peerConnected
            ? 'WAITING FOR HOST...'
            : 'CONNECT ROOM FIRST'
        : 'INITIATE AWAKENING';

    this.buttons.push({
      id: 'vr-start',
      label: startLabel,
      x: M,
      y: 778,
      w: CW,
      h: 62,
      variant: 'primary',
    });
  }

  // ---- KEYBOARD (generic row solver — fits any grid width) ----

  private layoutKeyboardRows(): void {
    const pad = this.isPortrait ? 22 : 44;
    const availW = this.designW - pad * 2;
    const gap = this.isPortrait ? 5 : 8;
    const keyH = this.isPortrait ? 52 : 70;
    const rowGap = this.isPortrait ? 10 : 16;
    const startY = this.isPortrait ? 158 : 224;

    const isSpecial = (k: string) => k === 'SPACE' || k === 'BACK' || k === 'DONE';
    const specialW = (k: string): number => {
      if (this.isPortrait) return k === 'SPACE' ? 74 : 64;
      return 112;
    };

    KEY_ROWS.forEach((row, rIdx) => {
      const specials = row.filter(isSpecial);
      const nLetters = row.length - specials.length;
      const specialsTotal = specials.reduce((s, k) => s + specialW(k), 0);
      const gaps = gap * (row.length - 1);
      let letterW = (availW - specialsTotal - gaps) / Math.max(1, nLetters);
      if (letterW < 34) letterW = 34;
      let total = letterW * nLetters + specialsTotal + gaps;
      if (total > availW) {
        letterW = (availW - specialsTotal - gaps) / Math.max(1, nLetters);
        total = letterW * nLetters + specialsTotal + gaps;
      }
      let x = pad + Math.max(0, (availW - total) / 2);
      const y = startY + rIdx * (keyH + rowGap);
      for (const key of row) {
        const w = isSpecial(key) ? specialW(key) : letterW;
        this.buttons.push({
          id: `kbd-${key}`,
          label: key,
          x,
          y,
          w,
          h: keyH,
          variant:
            key === 'DONE' ? 'primary' : key === 'BACK' ? 'danger' : 'secondary',
        });
        x += w + gap;
      }
    });
  }

  private renderKeyboardOverlay(state: SpatialUiState): void {
    const isTeam = state.editingField === 'team';
    const current = isTeam ? state.teamName : state.peerInputCode;
    this.drawBacking(
      isTeam ? 'ENTER SUBJECT NAME' : 'ENTER ROOM CODE',
      'TYPE ON KEYBOARD OR TAP THE 3D KEYS',
      '#39e5c6',
      'ESC / DONE TO CONFIRM'
    );

    const ctx = this.backingCtx;
    const boxX = this.isPortrait ? 22 : 160;
    const boxW = this.isPortrait ? 436 : 704;
    const boxY = this.isPortrait ? 92 : 132;
    ctx.fillStyle = 'rgba(12, 24, 34, 0.96)';
    roundRectPath(ctx, boxX, boxY, boxW, 48, 10);
    ctx.fill();
    ctx.strokeStyle = '#39e5c6';
    ctx.lineWidth = 3;
    ctx.stroke();
    drawFittedText(ctx, `${current || ''}_`, this.designW / 2, boxY + 25, boxW - 30, 24, '#ffffff', {
      weight: '800',
      family: MONO_FONT,
      align: 'center',
      minPx: 12,
    });

    this.layoutKeyboardRows();
  }

  // ---- PAUSE ----

  private renderPause(state: SpatialUiState): void {
    this.drawBacking(
      'STASIS PAUSE',
      `SECTOR ${String(state.level).padStart(2, '0')} // SUBJECT PAIR ${state.teamName}`,
      '#39e5c6',
      'ESC OR B BUTTON TO RESUME'
    );
    const turnLabel =
      state.turnMode === 'snap'
        ? 'TURN: SNAP 45°'
        : state.turnMode === 'smooth'
          ? 'TURN: SMOOTH'
          : 'TURN: OFF';

    if (this.isPortrait) {
      const M = 22;
      const CW = 436;
      const COL = 212;
      this.buttons.push(
        { id: 'vr-resume', label: 'RESUME ESCAPE', x: M, y: 128, w: CW, h: 58, variant: 'primary' },
        { id: 'vr-cycle-turn', label: turnLabel, x: M, y: 200, w: COL, h: 48, variant: 'secondary' },
        { id: 'ui-cycle-brightness', label: `LIGHT: ${state.brightness.toUpperCase()}`, x: M + COL + 12, y: 200, w: COL, h: 48, variant: state.brightness === 'horror' ? 'secondary' : 'active' },
        { id: 'ui-cycle-location', label: `LOCATION: ${state.locationName}`, x: M, y: 260, w: CW, h: 48, variant: 'secondary' },
        { id: 'vr-restart-level', label: 'RESTART SECTOR', x: M, y: 320, w: COL, h: 48, variant: 'secondary' },
        { id: 'vr-restart-game', label: 'RESTART RUN', x: M + COL + 12, y: 320, w: COL, h: 48, variant: 'secondary' },
        { id: 'vr-stop-game', label: 'ABANDON RUN — RETURN TO HUB', x: M, y: 380, w: CW, h: 52, variant: 'danger' }
      );
      return;
    }

    this.buttons.push(
      { id: 'vr-resume', label: 'RESUME ESCAPE', x: 212, y: 148, w: 600, h: 72, variant: 'primary' },
      { id: 'vr-cycle-turn', label: turnLabel, x: 212, y: 238, w: 294, h: 64, variant: 'secondary' },
      { id: 'ui-cycle-brightness', label: `LIGHT: ${state.brightness.toUpperCase()}`, x: 518, y: 238, w: 294, h: 64, variant: state.brightness === 'horror' ? 'secondary' : 'active' },
      { id: 'ui-cycle-location', label: `LOCATION: ${state.locationName}`, x: 212, y: 318, w: 600, h: 64, variant: 'secondary' },
      { id: 'vr-restart-level', label: 'RESTART CURRENT SECTOR', x: 212, y: 398, w: 294, h: 64, variant: 'secondary' },
      { id: 'vr-restart-game', label: 'RESTART RUN', x: 518, y: 398, w: 294, h: 64, variant: 'secondary' },
      { id: 'vr-stop-game', label: 'ABANDON RUN — RETURN TO HUB', x: 212, y: 478, w: 600, h: 64, variant: 'danger' }
    );
  }

  // ---- LEVEL COMPLETE ----

  private renderLevelComplete(state: SpatialUiState): void {
    this.drawBacking(
      'NEXT CHAPTER AWAITS',
      `SECTOR ${String(state.level).padStart(2, '0')} ESCAPED BY BOAT // PAIR ${state.teamName}`,
      '#2ed573',
      'THE CURE IS SAFE — FOR NOW'
    );
    const ctx = this.backingCtx;
    ctx.textBaseline = 'middle';

    const statsTxt = `SECTOR TIME ${formatTimeMs(state.lastLevelMs)}   |   RUN TOTAL ${formatTimeMs(state.totalRunMs)}   |   SECTORS CLEARED ${state.levelsCleared}`;
    const flavor1 = 'The blast doors sealed behind you. The boat drifts into calmer water —';
    const flavor2 = 'two immune heartbeats carrying the only cure left on Earth.';

    if (this.isPortrait) {
      drawFittedText(ctx, statsTxt, 240, 140, 436, 15, '#e6f2f5', {
        weight: '800',
        family: MONO_FONT,
        align: 'center',
        minPx: 10,
      });
      drawFittedText(ctx, flavor1, 240, 174, 436, 12, '#9db4c0', {
        weight: '400',
        align: 'center',
        minPx: 9,
      });
      drawFittedText(ctx, flavor2, 240, 196, 436, 12, '#9db4c0', {
        weight: '400',
        align: 'center',
        minPx: 9,
      });
      this.buttons.push(
        { id: 'vr-next-level', label: 'CONTINUE TO NEXT SECTOR', x: 22, y: 228, w: 436, h: 58, variant: 'primary' },
        { id: 'vr-restart-level', label: 'REPLAY THIS SECTOR', x: 22, y: 298, w: 436, h: 48, variant: 'secondary' },
        { id: 'vr-stop-game', label: 'FINISH RUN — RETURN TO HUB', x: 22, y: 358, w: 436, h: 48, variant: 'secondary' }
      );
      return;
    }

    drawFittedText(ctx, statsTxt, 512, 180, 944, 22, '#e6f2f5', {
      weight: '800',
      family: MONO_FONT,
      align: 'center',
      minPx: 13,
    });
    drawFittedText(ctx, flavor1, 512, 226, 944, 19, '#9db4c0', {
      weight: '400',
      align: 'center',
      minPx: 11,
    });
    drawFittedText(ctx, flavor2, 512, 254, 944, 19, '#9db4c0', {
      weight: '400',
      align: 'center',
      minPx: 11,
    });

    this.buttons.push(
      { id: 'vr-next-level', label: 'CONTINUE TO NEXT SECTOR', x: 162, y: 292, w: 700, h: 84, variant: 'primary' },
      { id: 'vr-restart-level', label: 'REPLAY THIS SECTOR', x: 162, y: 396, w: 700, h: 70, variant: 'secondary' },
      { id: 'vr-stop-game', label: 'FINISH RUN — RETURN TO HUB', x: 162, y: 484, w: 700, h: 70, variant: 'secondary' }
    );
  }

  // ---- GAME OVER ----

  /**
   * Dedicated leaderboard card — its own fitted, clearly-boxed space.
   * The fill MUST contrast with the panel glass behind it and the border
   * must read at a glance, otherwise the entries look smeared across the
   * background instead of sitting inside a box.
   */
  private drawLeaderboardCard(
    entries: LeaderboardEntry[],
    x: number,
    y: number,
    w: number,
    h: number,
    maxEntries: number
  ): void {
    const ctx = this.backingCtx;
    // Solid distinct box (panel glass is near-black; this is visibly lighter teal-slate)
    ctx.fillStyle = 'rgba(16, 36, 48, 0.98)';
    roundRectPath(ctx, x, y, w, h, 14);
    ctx.fill();
    ctx.strokeStyle = 'rgba(57, 229, 198, 0.7)';
    ctx.lineWidth = 3;
    ctx.stroke();
    // Inner hairline frame so the box reads even at small sizes
    ctx.strokeStyle = 'rgba(57, 229, 198, 0.22)';
    ctx.lineWidth = 1.5;
    roundRectPath(ctx, x + 6, y + 6, w - 12, h - 12, 10);
    ctx.stroke();
    drawFittedText(
      ctx,
      'ESCAPE RECORDS',
      x + 18,
      y + 26,
      w - 36,
      17,
      '#39e5c6',
      { weight: '800', minPx: 11 }
    );
    // Header rule separating title from entries
    ctx.strokeStyle = 'rgba(57, 229, 198, 0.45)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x + 16, y + 42);
    ctx.lineTo(x + w - 16, y + 42);
    ctx.stroke();
    const top = entries.slice(0, maxEntries);
    if (top.length === 0) {
      drawFittedText(
        ctx,
        'No escapes recorded yet.',
        x + 18,
        y + 60,
        w - 36,
        15,
        '#8ea6b3',
        { weight: '400', family: UI_FONT, minPx: 10 }
      );
      return;
    }
    top.forEach((e, idx) => {
      const rowY = y + 58 + idx * 34;
      // Alternating row bands inside the box
      if (idx % 2 === 1) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
        roundRectPath(ctx, x + 10, rowY - 14, w - 20, 29, 8);
        ctx.fill();
      }
      const nm = e.teamName.slice(0, 14).padEnd(15, ' ');
      drawFittedText(
        ctx,
        `${idx + 1}. ${nm} ${formatTimeMs(e.bestLevelTimeMs)} (${e.levelsCleared})`,
        x + 18,
        rowY,
        w - 36,
        16,
        idx === 0 ? '#ffd166' : '#e6f2f5',
        { weight: '700', family: MONO_FONT, minPx: 10 }
      );
      // Row separator (except after the last shown entry)
      if (idx < top.length - 1) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x + 14, rowY + 17);
        ctx.lineTo(x + w - 14, rowY + 17);
        ctx.stroke();
      }
    });
  }

  private renderGameOver(state: SpatialUiState): void {
    this.drawBacking(
      state.goTitle,
      '',
      '#ff4757',
      'THE SECTOR FORGETS. THE NEXT PAIR WILL REMEMBER.'
    );
    const ctx = this.backingCtx;
    ctx.textBaseline = 'middle';

    // Reason wraps to fit (never overflows the panel)
    const reasonLines = wrapTextToWidth(
      ctx,
      state.goReason,
      this.isPortrait ? 620 : 900,
      `400 ${this.isPortrait ? 17 : 19}px ${UI_FONT}`
    ).slice(0, 2);
    const statsTxt = `REACHED SECTOR ${String(state.level).padStart(2, '0')}   |   SECTORS CLEARED ${state.levelsCleared}`;

    if (this.isPortrait) {
      const reasonY = 122;
      reasonLines.forEach((ln, i) => {
        drawFittedText(ctx, ln, 240, reasonY + i * 24, 436, 13, '#c9d8dd', {
          weight: '400',
          align: 'center',
          minPx: 9,
        });
      });
      const statsY = reasonY + reasonLines.length * 24 + 24;
      drawFittedText(ctx, statsTxt, 240, statsY, 436, 15, '#e6f2f5', {
        weight: '800',
        family: MONO_FONT,
        align: 'center',
        minPx: 10,
      });
      // Leaderboard gets its OWN card space (not a stretched background)
      const cardY = statsY + 22;
      this.drawLeaderboardCard(state.leaderboard, 22, cardY, 436, 172, 3);
      const by = cardY + 186;
      this.buttons.push(
        { id: 'vr-restart-game', label: 'RETRY — NEW SUBJECT PAIR', x: 22, y: by, w: 436, h: 58, variant: 'primary' },
        { id: 'vr-restart-level', label: 'RESTART SAME SECTOR', x: 22, y: by + 70, w: 436, h: 48, variant: 'secondary' },
        { id: 'vr-stop-game', label: 'RETURN TO HUB', x: 22, y: by + 130, w: 436, h: 48, variant: 'danger' }
      );
      return;
    }

    reasonLines.forEach((ln, i) => {
      drawFittedText(ctx, ln, 512, 164 + i * 28, 900, 19, '#c9d8dd', {
        weight: '400',
        align: 'center',
        minPx: 12,
      });
    });
    const statsY = 164 + reasonLines.length * 28 + 26;
    drawFittedText(ctx, statsTxt, 512, statsY, 944, 22, '#e6f2f5', {
      weight: '800',
      family: MONO_FONT,
      align: 'center',
      minPx: 13,
    });

    // Left column: actions. Right column: dedicated leaderboard card.
    this.buttons.push(
      { id: 'vr-restart-game', label: 'RETRY — NEW SUBJECT PAIR', x: 40, y: 268, w: 430, h: 74, variant: 'primary' },
      { id: 'vr-restart-level', label: 'RESTART SAME SECTOR', x: 40, y: 352, w: 430, h: 64, variant: 'secondary' },
      { id: 'vr-stop-game', label: 'RETURN TO HUB', x: 40, y: 426, w: 430, h: 64, variant: 'danger' }
    );
    this.drawLeaderboardCard(state.leaderboard, 500, 258, 484, 262, 5);
  }

  // ---- TUTORIAL ----

  private renderTutorial(state: SpatialUiState): void {
    const ctx = this.backingCtx;
    ctx.textBaseline = 'middle';

    const cards = [
      {
        title: 'VR — WEBXR',
        accent: '#39e5c6',
        lines: [
          'LEFT STICK — WALK / STRAFE',
          'RIGHT STICK — SNAP / SMOOTH TURN',
          'TRIGGER — INTERACT, GRAB, SELECT',
          'GRIP — HOLD TO CLIMB / SCAN',
          'B / Y BUTTON — MENU & PAUSE',
          'LEFT WRIST — BIO-WATCH RADAR',
        ],
      },
      {
        title: 'PC — KEYBOARD',
        accent: '#54a0ff',
        lines: [
          'W A S D — MOVE',
          'MOUSE — LOOK (CLICK TO LOCK)',
          'E — INTERACT / OPEN SHELF',
          'R (HOLD) — REVIVE PARTNER',
          'Q / TAB — RAISE BIO-WATCH',
          'ESC — PAUSE MENU',
        ],
      },
      {
        title: 'MOBILE — TOUCH',
        accent: '#ffd166',
        lines: [
          'LEFT HALF — FREE MOVE STICK',
          'RIGHT HALF — DRAG TO TURN',
          'INTERACT — TAP: OPEN / GRAB',
          'REVIVE — HOLD NEAR PARTNER',
          'WATCH — BIO-WATCH RADAR',
          'FULL — LANDSCAPE (OPTIONAL)',
        ],
      },
    ];

    const drawCard = (
      card: (typeof cards)[number],
      cx: number,
      cy: number,
      cw: number,
      ch: number,
      linePx: number
    ) => {
      ctx.fillStyle = 'rgba(10, 20, 30, 0.82)';
      roundRectPath(ctx, cx, cy, cw, ch, 14);
      ctx.fill();
      ctx.strokeStyle = `${card.accent}66`;
      ctx.lineWidth = 2;
      ctx.stroke();

      drawFittedText(ctx, card.title, cx + 18, cy + 26, cw - 36, 20, card.accent, {
        weight: '800',
        minPx: 13,
      });
      ctx.fillStyle = card.accent;
      ctx.globalAlpha = 0.6;
      ctx.fillRect(cx + 18, cy + 40, 60, 3);
      ctx.globalAlpha = 1;

      // Row spacing adapts to card height so lines never overflow the card
      const step = (ch - 64) / 6;
      card.lines.forEach((ln, li) => {
        drawFittedText(ctx, ln, cx + 18, cy + 56 + li * step, cw - 36, linePx, '#cfe0e6', {
          weight: '400',
          family: MONO_FONT,
          minPx: 9,
        });
      });
    };

    if (this.isPortrait) {
      this.drawBacking(
        'TRAINING DECK',
        'CONTROLS BY DEVICE — LIVE CONTROLLER DEMO FLOATS BELOW',
        '#54a0ff',
        ''
      );
      // Compact cards leave the bottom band clear for the floating 3D demo
      cards.forEach((card, i) => {
        drawCard(card, 22, 96 + i * 166, 436, 158, 12.5);
      });
      drawFittedText(
        ctx,
        state.inXr
          ? 'WATCH THE LIVE 6DOF CONTROLLER DEMO CYCLE THROUGH EVERY VR INPUT'
          : 'THE LIVE 3D CONTROLLER DEMO CYCLES THROUGH EVERY VR INPUT',
        240,
        618,
        436,
        12,
        '#8ba3ad',
        { weight: '600', align: 'center', minPx: 9 }
      );
      drawFittedText(
        ctx,
        'IN-SECTOR: FIND THE BIO-KEY → DUAL-AUTH THE EXIT AIRLOCK → CLIMB TO THE BOAT BEFORE 08:00',
        240,
        646,
        436,
        11.5,
        '#dcebee',
        { weight: '600', align: 'center', minPx: 8 }
      );
      this.buttons.push({
        id: 'ui-tutorial-back',
        label: '← BACK TO LOBBY',
        x: 22,
        y: 676,
        w: 436,
        h: 54,
        variant: 'primary',
      });
      return;
    }

    this.drawBacking(
      'TRAINING DECK',
      'CONTROLS BY DEVICE — THE VR CARD SHOWS A LIVE CONTROLLER DEMO',
      '#54a0ff',
      'SELECT BACK WHEN READY, SUBJECT PAIR'
    );

    const cardW = 300;
    const cardH = 240;
    const gap = 16;
    cards.forEach((card, i) => {
      drawCard(card, 40 + i * (cardW + gap), 136, cardW, cardH, 14.5);
    });

    drawFittedText(
      ctx,
      state.inXr
        ? 'THE LIVE CONTROLLER DEMO IS FLOATING BESIDE THIS PANEL — WATCH IT CYCLE THROUGH EVERY INPUT'
        : 'A LIVE 3D CONTROLLER DEMO FLOATS BESIDE THIS PANEL CYCLING THROUGH EVERY VR INPUT',
      512,
      412,
      944,
      16,
      '#8ba3ad',
      { weight: '600', align: 'center', minPx: 10 }
    );

    drawFittedText(
      ctx,
      'IN-SECTOR: FIND THE BIO-KEY ON SHELVES → DUAL-AUTH THE EXIT AIRLOCK → CLIMB TO THE BOAT BEFORE 08:00',
      512,
      466,
      900,
      17,
      '#dcebee',
      { weight: '600', align: 'center', minPx: 10 }
    );

    this.buttons.push({
      id: 'ui-tutorial-back',
      label: '← BACK TO LOBBY',
      x: 362,
      y: 520,
      w: 300,
      h: 72,
      variant: 'primary',
    });
  }
}