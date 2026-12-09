import * as THREE from 'three';
import {
  animateHandFingers,
  createRealisticHandRig,
  RealisticHandRig,
} from '../game/handsAndWatch';
import { formatTimeMs } from '../game/leaderboard';
import { HandPoseNet } from '../net/peerRoom';
import { GameMode, GamePhase, LeaderboardEntry } from '../types';

export type TurnMode = 'smooth' | 'snap' | 'off';

export interface VrActionButton {
  id: string;
  label: string;
  x: number; // 0..1024
  y: number; // 0..640
  w: number;
  h: number;
  variant?: 'primary' | 'secondary' | 'danger' | 'active';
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
// UNIFIED 3D SPATIAL UI (Used in BOTH WebXR AND Non-VR PC/Mobile!)
// Includes Main Lobby, 2P Online Room Multiplayer, 3D On-Screen Keyboard,
// Pause Menu, Game Over, and "NEXT CHAPTER AWAITS" End Card!
// ============================================================================

export type SpatialPhase = GamePhase | 'escaping';
export type BrightnessPreset = 'horror' | 'medium' | 'bright' | 'ultra';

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
}

const KEY_ROWS = [
  ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
  ['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P'],
  ['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L', '-'],
  ['Z', 'X', 'C', 'V', 'B', 'N', 'M', 'SPACE', 'BACK', 'DONE'],
];

export class VrSpatialUi {
  public readonly group = new THREE.Group();
  private readonly panelMesh: THREE.Mesh;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly texture: THREE.CanvasTexture;
  private readonly raycaster = new THREE.Raycaster();

  private buttons: VrActionButton[] = [];
  public hoveredId: string | null = null;
  private lastDrawKey = '';

  public readonly hudPromptMesh: THREE.Mesh;
  private readonly promptCanvas: HTMLCanvasElement;
  private readonly promptCtx: CanvasRenderingContext2D;
  private readonly promptTex: THREE.CanvasTexture;
  private lastPromptText = '';

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 1024;
    this.canvas.height = 640;
    this.ctx = this.canvas.getContext('2d')!;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;

    this.panelMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(2.3, 1.44),
      new THREE.MeshBasicMaterial({
        map: this.texture,
        transparent: true,
        side: THREE.DoubleSide,
      })
    );
    this.panelMesh.frustumCulled = false;
    this.group.add(this.panelMesh);
    this.group.visible = false;

    this.promptCanvas = document.createElement('canvas');
    this.promptCanvas.width = 560;
    this.promptCanvas.height = 92;
    this.promptCtx = this.promptCanvas.getContext('2d')!;
    this.promptTex = new THREE.CanvasTexture(this.promptCanvas);
    this.promptTex.colorSpace = THREE.SRGBColorSpace;

    this.hudPromptMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1.05, 0.17),
      new THREE.MeshBasicMaterial({
        map: this.promptTex,
        transparent: true,
        depthWrite: false,
      })
    );
    this.hudPromptMesh.visible = false;
  }

  public setAlwaysOnTop(onTop: boolean): void {
    const mat = this.panelMesh.material as THREE.MeshBasicMaterial;
    if (mat.depthTest === !onTop && mat.depthWrite === !onTop) return;
    mat.depthTest = !onTop;
    mat.depthWrite = !onTop;
    mat.needsUpdate = true;
    this.panelMesh.renderOrder = onTop ? 5000 : 10;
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
    ctx.fillRect(8, 8, c.width - 16, c.height - 16);
    ctx.strokeStyle = '#39e5c6';
    ctx.lineWidth = 4;
    ctx.strokeRect(8, 8, c.width - 16, c.height - 16);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 24px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, c.width / 2, c.height / 2);
    this.promptTex.needsUpdate = true;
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
    const hits = this.raycaster.intersectObject(this.panelMesh, false);
    if (hits.length === 0 || !hits[0].uv) {
      this.hoveredId = null;
      return { hitDistance: null, hoveredButtonId: null };
    }
    const uv = hits[0].uv;
    const px = uv.x * 1024;
    const py = (1 - uv.y) * 640;

    let found: string | null = null;
    for (const b of this.buttons) {
      if (px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h) {
        found = b.id;
        break;
      }
    }
    this.hoveredId = found;
    return { hitDistance: hits[0].distance, hoveredButtonId: found };
  }

  public render(phase: SpatialPhase, state: SpatialUiState): void {
    const show =
      phase === 'menu' ||
      phase === 'paused' ||
      phase === 'level-complete' ||
      phase === 'game-over';
    this.group.visible = show;
    if (!show) return;

    const drawKey = `${phase}|${state.teamName}|${state.mode}|${state.turnMode}|${state.brightness}|${state.mobileUi}|${state.xrSupported}|${state.inXr}|${state.editingField}|${state.peerRole}|${state.peerRoomCode}|${state.peerInputCode}|${state.peerStatus}|${state.peerConnected}|${state.level}|${state.goTitle}|${this.hoveredId}|${state.leaderboard.length}`;
    if (drawKey === this.lastDrawKey) return;
    this.lastDrawKey = drawKey;

    const { ctx, canvas } = this;
    ctx.fillStyle = 'rgba(6, 12, 18, 0.96)';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle =
      phase === 'game-over'
        ? '#ff4757'
        : phase === 'level-complete'
          ? '#2ed573'
          : '#39e5c6';
    ctx.lineWidth = 6;
    ctx.strokeRect(8, 8, canvas.width - 16, canvas.height - 16);

    this.buttons = [];

    if (phase === 'menu') {
      if (state.editingField !== null) {
        this.renderKeyboardOverlay(state);
      } else {
        this.renderLobby(state);
      }
    } else if (phase === 'paused') {
      this.drawHeader(
        'STASIS PAUSE',
        `SECTOR ${String(state.level).padStart(2, '0')} // SQUAD ${state.teamName}`
      );
      const turnLabel =
        state.turnMode === 'snap'
          ? 'TURN: SNAP 45°'
          : state.turnMode === 'smooth'
            ? 'TURN: SMOOTH'
            : 'TURN: OFF';
      const brightLabel = `BRIGHTNESS: ${state.brightness.toUpperCase()}`;
      this.buttons.push(
        { id: 'vr-resume', label: 'RESUME ESCAPE', x: 212, y: 152, w: 600, h: 72, variant: 'primary' },
        { id: 'vr-cycle-turn', label: turnLabel, x: 212, y: 242, w: 294, h: 68, variant: 'secondary' },
        { id: 'ui-cycle-brightness', label: brightLabel, x: 518, y: 242, w: 294, h: 68, variant: state.brightness === 'horror' ? 'secondary' : 'active' },
        { id: 'vr-restart-level', label: 'RESTART CURRENT LEVEL', x: 212, y: 328, w: 600, h: 68, variant: 'secondary' },
        { id: 'vr-restart-game', label: 'RESTART GAME (TEAM SELECT)', x: 212, y: 414, w: 600, h: 68, variant: 'secondary' },
        { id: 'vr-stop-game', label: 'STOP GAME', x: 212, y: 500, w: 600, h: 68, variant: 'danger' }
      );
    } else if (phase === 'level-complete') {
      this.drawHeader(
        'NEXT CHAPTER AWAITS',
        `SECTOR ${String(state.level).padStart(2, '0')} ESCAPED BY BOAT // SQUAD ${state.teamName}`,
        '#2ed573'
      );
      this.drawLabel(
        512,
        196,
        `LEVEL TIME: ${formatTimeMs(state.lastLevelMs)}   |   TOTAL RUN: ${formatTimeMs(state.totalRunMs)}   |   CHAPTERS: ${state.levelsCleared}`,
        true
      );
      ctx.fillStyle = '#9db4c0';
      ctx.font = '20px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(
        'The blast doors sealed behind you. Your boat drifts into calmer waters.',
        512,
        240
      );
      this.buttons.push(
        { id: 'vr-next-level', label: 'CONTINUE TO NEXT CHAPTER', x: 162, y: 285, w: 700, h: 86, variant: 'primary' },
        { id: 'vr-restart-level', label: 'REPLAY THIS CHAPTER', x: 162, y: 392, w: 700, h: 74, variant: 'secondary' },
        { id: 'vr-stop-game', label: 'FINISH RUN & VIEW LEADERBOARD', x: 162, y: 486, w: 700, h: 74, variant: 'secondary' }
      );
    } else if (phase === 'game-over') {
      this.drawHeader(state.goTitle, state.goReason, '#ff4757');
      this.drawLabel(
        512,
        200,
        `REACHED SECTOR ${String(state.level).padStart(2, '0')}   |   CHAPTERS CLEARED: ${state.levelsCleared}`,
        true
      );
      this.buttons.push(
        { id: 'vr-restart-game', label: 'RETRY (ENTER NEW TEAM NAME)', x: 162, y: 268, w: 700, h: 84, variant: 'primary' },
        { id: 'vr-restart-level', label: 'RESTART SAME LEVEL', x: 162, y: 376, w: 700, h: 74, variant: 'secondary' },
        { id: 'vr-stop-game', label: 'STOP GAME (MAIN LOBBY)', x: 162, y: 474, w: 700, h: 74, variant: 'danger' }
      );
    }

    for (const b of this.buttons) {
      this.drawButton(b, b.id === this.hoveredId);
    }
    this.texture.needsUpdate = true;
  }

  private renderLobby(state: SpatialUiState): void {
    const { ctx } = this;
    this.drawHeader(
      'PROJECT LAZARUS // BIO-LAB ESCAPE',
      state.inXr
        ? 'POINT RIGHT HAND & PULL TRIGGER TO SELECT'
        : 'CLICK / TAP OPTIONS BELOW TO LAUNCH'
    );

    // Left column (x: 40..570)
    // Team Name box + Edit button
    ctx.fillStyle = 'rgba(14, 26, 36, 0.9)';
    ctx.fillRect(40, 128, 365, 50);
    ctx.strokeStyle = state.teamName ? '#39e5c6' : '#ff4757';
    ctx.lineWidth = 2;
    ctx.strokeRect(40, 128, 365, 50);
    ctx.fillStyle = '#8ea6b3';
    ctx.font = 'bold 14px monospace';
    ctx.textAlign = 'left';
    ctx.fillText('TEAM:', 52, 158);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 21px monospace';
    ctx.fillText(state.teamName || 'ENTER NAME...', 108, 159);

    this.buttons.push({
      id: 'ui-edit-team',
      label: 'EDIT NAME',
      x: 416,
      y: 128,
      w: 154,
      h: 50,
      variant: 'secondary',
    });

    // 4 Play Mode buttons
    const modes: { id: GameMode; label: string }[] = [
      { id: 'coop-ai', label: '2P AI PARTNER' },
      { id: 'coop-peer', label: '2P ONLINE ROOM' },
      { id: 'coop-split', label: '2P SPLIT' },
      { id: 'solo', label: '1P SOLO' },
    ];
    modes.forEach((m, i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const bx = 40 + col * 268;
      const by = 192 + row * 54;
      const disabled = state.inXr && m.id === 'coop-split';
      this.buttons.push({
        id: disabled ? 'ui-noop' : `ui-mode-${m.id}`,
        label: disabled ? `${m.label} (PC)` : m.label,
        x: bx,
        y: by,
        w: 258,
        h: 46,
        variant: state.mode === m.id ? 'active' : 'secondary',
      });
    });

    // Online Room Multiplayer panel OR Options
    if (state.mode === 'coop-peer') {
      ctx.fillStyle = 'rgba(10, 22, 32, 0.95)';
      ctx.fillRect(40, 308, 530, 174);
      ctx.strokeStyle = 'rgba(57, 229, 198, 0.45)';
      ctx.lineWidth = 2;
      ctx.strokeRect(40, 308, 530, 174);

      this.buttons.push(
        { id: 'ui-peer-host', label: 'CREATE ROOM', x: 54, y: 320, w: 168, h: 46, variant: 'secondary' },
        { id: 'ui-edit-room', label: `CODE: ${state.peerInputCode || '____'}`, x: 232, y: 320, w: 184, h: 46, variant: 'secondary' },
        { id: 'ui-peer-join', label: 'JOIN ROOM', x: 426, y: 320, w: 132, h: 46, variant: 'primary' }
      );

      if (state.peerRoomCode && state.peerRole === 'host') {
        ctx.fillStyle = '#39e5c6';
        ctx.font = 'bold 20px monospace';
        ctx.textAlign = 'left';
        ctx.fillText(`HOST CODE: ${state.peerRoomCode}`, 56, 398);
        this.buttons.push({
          id: 'ui-peer-copy',
          label: 'COPY INVITE LINK',
          x: 320,
          y: 374,
          w: 238,
          h: 40,
          variant: 'secondary',
        });
      }

      ctx.fillStyle = state.peerConnected ? '#2ed573' : '#ffa502';
      ctx.font = 'bold 15px monospace';
      ctx.textAlign = 'left';
      const statusTxt = (state.peerStatus || 'Create a Room or enter a Code to join.').slice(0, 56);
      ctx.fillText(statusTxt, 54, 444);
    } else {
      const turnTxt =
        state.turnMode === 'snap'
          ? 'RIGHT STICK: SNAP 45°'
          : state.turnMode === 'smooth'
            ? 'RIGHT STICK: SMOOTH'
            : 'RIGHT STICK: OFF';
      this.buttons.push(
        { id: 'vr-cycle-turn', label: turnTxt, x: 40, y: 314, w: 260, h: 52, variant: 'secondary' },
        {
          id: 'ui-toggle-mobile',
          label: `MOBILE PAD: ${state.mobileUi ? 'ON' : 'OFF'}`,
          x: 310,
          y: 314,
          w: 260,
          h: 52,
          variant: state.mobileUi ? 'active' : 'secondary',
        }
      );

      const brightTxt = `BRIGHTNESS: ${state.brightness.toUpperCase()}`;
      this.buttons.push({
        id: 'ui-cycle-brightness',
        label: brightTxt,
        x: 40,
        y: 382,
        w: state.inXr ? 530 : 260,
        h: 54,
        variant: state.brightness === 'horror' ? 'secondary' : 'active',
      });
      if (!state.inXr) {
        this.buttons.push({
          id: 'ui-enter-vr',
          label: state.xrSupported ? 'ENTER WEBXR VR' : 'WEBXR VR',
          x: 310,
          y: 382,
          w: 260,
          h: 54,
          variant: 'secondary',
        });
      }
    }

    // Right column (x: 590..984): Leaderboard
    ctx.fillStyle = 'rgba(11, 22, 31, 0.92)';
    ctx.fillRect(590, 128, 394, 354);
    ctx.strokeStyle = 'rgba(57, 229, 198, 0.35)';
    ctx.lineWidth = 2;
    ctx.strokeRect(590, 128, 394, 354);

    ctx.fillStyle = '#39e5c6';
    ctx.font = 'bold 19px monospace';
    ctx.textAlign = 'left';
    ctx.fillText('FASTEST ESCAPE LEADERBOARD', 606, 158);
    this.buttons.push({
      id: 'ui-clear-lb',
      label: 'CLEAR',
      x: 904,
      y: 136,
      w: 70,
      h: 32,
      variant: 'danger',
    });

    const top = state.leaderboard.slice(0, 7);
    if (top.length === 0) {
      ctx.fillStyle = '#8ea6b3';
      ctx.font = '16px monospace';
      ctx.fillText('No escapes yet. Escape to set a time!', 606, 220);
    } else {
      top.forEach((e, idx) => {
        ctx.fillStyle = idx === 0 ? '#ffd166' : '#e6f2f5';
        ctx.font = 'bold 17px monospace';
        const nm = e.teamName.slice(0, 12).padEnd(13, ' ');
        ctx.fillText(
          `${idx + 1}. ${nm} ${formatTimeMs(e.bestLevelTimeMs)} (${e.levelsCleared})`,
          606,
          198 + idx * 38
        );
      });
    }

    // Start CTA button
    const startLabel =
      state.mode === 'coop-peer'
        ? state.peerConnected && state.peerRole === 'host'
          ? 'START ONLINE MATCH (HOST)'
          : state.peerRole === 'guest' && state.peerConnected
            ? 'WAITING FOR HOST...'
            : 'CONNECT ROOM FIRST'
        : 'INITIATE AWAKENING (START)';

    this.buttons.push({
      id: 'vr-start',
      label: startLabel,
      x: 40,
      y: 504,
      w: 944,
      h: 92,
      variant: 'primary',
    });
  }

  private renderKeyboardOverlay(state: SpatialUiState): void {
    const { ctx } = this;
    const isTeam = state.editingField === 'team';
    const current = isTeam ? state.teamName : state.peerInputCode;
    this.drawHeader(
      isTeam ? 'ENTER TEAM NAME' : 'ENTER 5-CHAR ROOM CODE',
      'TYPE ON KEYBOARD OR CLICK/TRIGGER KEYS BELOW'
    );

    ctx.fillStyle = 'rgba(12, 24, 34, 0.96)';
    ctx.fillRect(160, 136, 704, 64);
    ctx.strokeStyle = '#39e5c6';
    ctx.lineWidth = 3;
    ctx.strokeRect(160, 136, 704, 64);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 34px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`${current || ''}_`, 512, 178);

    KEY_ROWS.forEach((row, rIdx) => {
      const y = 230 + rIdx * 88;
      const startX = 62;
      let curX = startX;
      row.forEach((key) => {
        const w = key === 'SPACE' || key === 'BACK' || key === 'DONE' ? 112 : 82;
        this.buttons.push({
          id: `kbd-${key}`,
          label: key,
          x: curX,
          y,
          w,
          h: 72,
          variant: key === 'DONE' ? 'primary' : key === 'BACK' ? 'danger' : 'secondary',
        });
        curX += w + 8;
      });
    });
  }

  private drawHeader(title: string, sub: string, color = '#39e5c6'): void {
    const { ctx } = this;
    ctx.textAlign = 'center';
    ctx.fillStyle = color;
    ctx.font = 'bold 36px monospace';
    ctx.fillText(title, 512, 62);
    ctx.fillStyle = '#9db4c0';
    ctx.font = 'bold 18px monospace';
    ctx.fillText(sub, 512, 98);
  }

  private drawLabel(x: number, y: number, text: string, center = false): void {
    const { ctx } = this;
    ctx.textAlign = center ? 'center' : 'left';
    ctx.fillStyle = '#e6f2f5';
    ctx.font = 'bold 21px monospace';
    ctx.fillText(text, x, y);
  }

  private drawButton(b: VrActionButton, hovered: boolean): void {
    const { ctx } = this;
    const bg =
      b.variant === 'primary'
        ? hovered
          ? '#32e6c5'
          : '#21a68e'
        : b.variant === 'active'
          ? hovered
            ? '#2a6f82'
            : '#1c5363'
          : b.variant === 'danger'
            ? hovered
              ? '#ff5e6c'
              : '#8a232d'
            : hovered
              ? '#244154'
              : '#142430';

    ctx.fillStyle = bg;
    ctx.fillRect(b.x, b.y, b.w, b.h);
    ctx.strokeStyle =
      hovered ? '#ffffff' : b.variant === 'active' ? '#39e5c6' : 'rgba(57,229,198,0.55)';
    ctx.lineWidth = hovered ? 4.5 : 2;
    ctx.strokeRect(b.x, b.y, b.w, b.h);

    ctx.fillStyle = b.variant === 'primary' ? '#041411' : '#ffffff';
    ctx.font = `bold ${b.h >= 80 ? 26 : b.w < 120 ? 18 : 20}px monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(b.label, b.x + b.w / 2, b.y + b.h / 2);
  }
}
