import * as THREE from 'three';
import type { HandPoseNet } from '../net/peerRoom';
import { CONSTANT_DIFFICULTY, LabLayout, PlayerSnapshot } from '../types';
import { resolveCircleCollisions, worldToCell } from './collision';
import {
  animateHandFingers,
  CHARACTER_DOWNED_LEFT_HAND_POS,
  CHARACTER_DOWNED_LEFT_HAND_QUAT,
  CHARACTER_DOWNED_RIGHT_HAND_POS,
  CHARACTER_DOWNED_RIGHT_HAND_QUAT,
  createCameraFadeCurtain,
  createCharacterAvatar,
  createFirstPersonCharacterHands,
  RealisticHandRig,
} from './characters';

function lerpAngleShortest(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

export class PlayerAvatar {
  public readonly index: number;
  public readonly rig = new THREE.Group(); // Used for XR & position
  public readonly camera: THREE.PerspectiveCamera;
  public readonly bodyGroup = new THREE.Group();
  public readonly wristWatchGroup: THREE.Group;
  public readonly flashlight: THREE.SpotLight;

  // First-person PC/Mobile bottom-vision hands
  public readonly fpLeftHand: RealisticHandRig;
  public readonly fpRightHand: RealisticHandRig;

  // Detached 6DoF Semi-Body Third-Person / Networked Partner Avatar (characters.ts)
  private readonly avatarTorsoGroup: THREE.Group;
  private readonly avatarHeadGroup: THREE.Group;
  private readonly avatarLeftHand: RealisticHandRig;
  private readonly avatarRightHand: RealisticHandRig;
  private readonly avatarWatchGroup: THREE.Group;

  // Fullscreen / Dual-Eye 3D Fade Curtain mounted inside camera
  private readonly fadeMat: THREE.MeshBasicMaterial;
  private readonly fadeMesh: THREE.Mesh;

  public x: number;
  public z: number;
  public baseY = 0;
  public yaw = 0;
  public pitch = 0;

  // Velocity-continuity state: movement eases into/away from target speed
  // (frame-rate independent exponential) instead of snapping — smoother
  // starts/stops and steadier wall sliding.
  private velX = 0;
  private velZ = 0;

  // Reused per-frame temporaries (updateVisuals) — zero GC churn.
  private tmpVec3 = new THREE.Vector3();
  private tmpVec3b = new THREE.Vector3();
  private tmpQuat = new THREE.Quaternion();
  private lastCellKey = '';

  // Smooth interpolation targets & current rendered pose for Partner / Split-screen
  private renderX: number;
  private renderZ: number;
  private renderBaseY = 0;
  private renderYaw = 0;
  private renderPitch = 0;
  private hasRemoteHands = false;
  private remoteLPos = new THREE.Vector3(-0.24, 1.15, -0.32);
  private remoteLQuat = new THREE.Quaternion();
  private remoteLTrig = 0.1;
  private remoteRPos = new THREE.Vector3(0.24, 1.15, -0.32);
  private remoteRQuat = new THREE.Quaternion();
  private remoteRTrig = 0.1;

  public alive = true;
  public downed = false;
  // Smooth 0..1 collapse blend so a downed body falls flat instead of snapping
  private downedBlend = 0;
  public bleedTimer = CONSTANT_DIFFICULTY.bleedoutDurationSec;
  public hidingSpotId: string | null = null;
  public emergencyStimUsed = false;
  public scanningExit = false;
  public watchRaised = false;
  public invulnTimer = 0;
  public discoveredCells = new Set<string>();

  // Animation states for PC/Mobile hands
  private fpWalkPhase = 0;
  private fpMoveSpeed01 = 0;
  private fpTriggerAnim = 0;
  private fpWatchLerp = 0;
  private fpInteractHeld = false;

  private sosRing: THREE.Mesh;
  private isRemoteOrAi: boolean;

  constructor(
    index: number,
    spawnX: number,
    spawnZ: number,
    watchTexture: THREE.Texture,
    isRemoteOrAi = false
  ) {
    this.index = index;
    this.x = spawnX;
    this.z = spawnZ;
    this.renderX = spawnX;
    this.renderZ = spawnZ;
    this.isRemoteOrAi = isRemoteOrAi;

    const initAspect =
      typeof window !== 'undefined'
        ? window.innerWidth / Math.max(1, window.innerHeight)
        : 16 / 9;
    this.camera = new THREE.PerspectiveCamera(72, initAspect, 0.06, 950);
    this.camera.position.set(0, 1.62, 0);
    this.camera.rotation.order = 'YXZ';

    this.rig.position.set(spawnX, 0, spawnZ);
    this.rig.add(this.camera);

    // Dual-eye / Desktop 3D Black Dimming Curtain inside camera (characters.ts)
    const fade = createCameraFadeCurtain();
    this.fadeMat = fade.material;
    this.fadeMesh = fade.mesh;
    this.camera.add(this.fadeMesh);

    // Headlamp / Flashlight attached to camera
    this.flashlight = new THREE.SpotLight(
      0xdff9ff,
      2.5,
      22,
      Math.PI / 5,
      0.5,
      1.4
    );
    this.flashlight.position.set(0, 0, 0);
    this.flashlight.target.position.set(0, 0, -5);
    this.camera.add(this.flashlight);
    this.camera.add(this.flashlight.target);

    // First-person character hands + luxury bio-watch (generated in characters.ts)
    const fpRig = createFirstPersonCharacterHands(watchTexture);
    this.wristWatchGroup = fpRig.wristWatchGroup;
    this.fpLeftHand = fpRig.leftHand;
    this.fpRightHand = fpRig.rightHand;

    if (!this.isRemoteOrAi) {
      this.camera.add(this.fpLeftHand.root);
      this.camera.add(this.fpRightHand.root);
    } else {
      this.fpLeftHand.root.visible = false;
      this.fpRightHand.root.visible = false;
    }

    // =====================================================================
    // DETACHED 6DoF SEMI-BODY VR AVATAR (generated in characters.ts)
    // =====================================================================
    const avatar = createCharacterAvatar(index, watchTexture);
    this.avatarTorsoGroup = avatar.torsoGroup;
    this.avatarHeadGroup = avatar.headGroup;
    this.avatarLeftHand = avatar.leftHand;
    this.avatarRightHand = avatar.rightHand;
    this.avatarWatchGroup = avatar.avatarWatchGroup;
    this.sosRing = avatar.sosRing;
    this.bodyGroup.add(this.avatarTorsoGroup);
    this.bodyGroup.add(this.avatarHeadGroup);
    this.bodyGroup.add(
      this.avatarLeftHand.root,
      this.avatarRightHand.root
    );
    this.bodyGroup.add(this.sosRing);
    this.setOwnBodyVisible(this.isRemoteOrAi);
    this.bodyGroup.position.set(spawnX, 0, spawnZ);
  }

  public setFadeOpacity(opacity: number): void {
    const clamped = Math.max(0, Math.min(1, opacity));
    this.fadeMat.opacity = clamped;
    this.fadeMesh.visible = clamped > 0.004;
  }

  public setOwnBodyVisible(visible: boolean): void {
    this.avatarTorsoGroup.visible = visible;
    this.avatarHeadGroup.visible = visible;
    this.avatarLeftHand.root.visible = visible;
    this.avatarRightHand.root.visible = visible;
  }

  public triggerRightHandAction(): void {
    this.fpTriggerAnim = 1.0;
  }

  /** Receives smooth target state for networked or split/AI avatar interpolation. */
  public setRemoteTargetPose(
    x: number,
    z: number,
    yaw: number,
    pitch?: number,
    lHand?: HandPoseNet,
    rHand?: HandPoseNet
  ): void {
    this.x = x;
    this.z = z;
    this.yaw = yaw;
    if (pitch !== undefined) this.pitch = pitch;

    if (lHand) {
      this.hasRemoteHands = true;
      this.remoteLPos.set(lHand[0], lHand[1], lHand[2]);
      this.remoteLQuat.set(lHand[3], lHand[4], lHand[5], lHand[6]);
      this.remoteLTrig = lHand[7];
    }
    if (rHand) {
      this.hasRemoteHands = true;
      this.remoteRPos.set(rHand[0], rHand[1], rHand[2]);
      this.remoteRQuat.set(rHand[3], rHand[4], rHand[5], rHand[6]);
      this.remoteRTrig = rHand[7];
    }
  }

  /** Packs local PC/Mobile 6DoF hand & pitch poses relative to bodyGroup for PeerJS broadcast. */
  public getLocal6DofNetPose(): {
    pitch: number;
    lHand: HandPoseNet;
    rHand: HandPoseNet;
  } {
    const eyeY = this.downed ? 0.48 : this.hidingSpotId ? 1.42 : 1.62;
    const packFromFp = (
      handRoot: THREE.Group,
      trig: number
    ): HandPoseNet => {
      const lp = handRoot.position.clone();
      const lq = handRoot.quaternion.clone();
      // Transform from camera-local into body-local (rotate by pitch, offset by eyeY)
      const qPitch = new THREE.Quaternion().setFromEuler(
        new THREE.Euler(this.pitch, 0, 0, 'YXZ')
      );
      lp.applyQuaternion(qPitch);
      lp.y += eyeY;
      lq.premultiply(qPitch);
      return [
        Number(lp.x.toFixed(3)),
        Number(lp.y.toFixed(3)),
        Number(lp.z.toFixed(3)),
        Number(lq.x.toFixed(3)),
        Number(lq.y.toFixed(3)),
        Number(lq.z.toFixed(3)),
        Number(lq.w.toFixed(3)),
        Number(trig.toFixed(2)),
      ];
    };

    const rTrig = Math.max(
      this.fpTriggerAnim,
      this.fpInteractHeld || this.scanningExit ? 0.85 : 0.1
    );
    return {
      pitch: Number(this.pitch.toFixed(3)),
      lHand: packFromFp(this.fpLeftHand.root, this.watchRaised ? 0.25 : 0.1),
      rHand: packFromFp(this.fpRightHand.root, rTrig),
    };
  }

  /** Kills residual movement velocity (teleports: hiding-spot exits, etc.). */
  public cancelMovement(): void {
    this.velX = 0;
    this.velZ = 0;
  }

  public move(
    moveForward: number,
    moveRight: number,
    speed: number,
    dt: number,
    layout: LabLayout,
    inXr = false
  ): void {
    if (!this.alive || this.downed || this.hidingSpotId !== null) {
      this.fpMoveSpeed01 = 0;
      this.velX = 0;
      this.velZ = 0;
      return;
    }
    const hasInput =
      !(Math.abs(moveForward) < 0.01 && Math.abs(moveRight) < 0.01);

    if (!hasInput) {
      // Ease to a stop instead of hard-freezing (smooth stick release).
      this.fpMoveSpeed01 = 0;
      const decK = 1 - Math.exp(-dt / 0.045);
      this.velX -= this.velX * decK;
      this.velZ -= this.velZ * decK;
      if (
        Math.abs(this.velX) < 0.01 &&
        Math.abs(this.velZ) < 0.01
      ) {
        this.velX = 0;
        this.velZ = 0;
        return;
      }
      const coast = resolveCircleCollisions(
        this.x + this.velX * dt,
        this.z + this.velZ * dt,
        0.38,
        layout.colliders
      );
      this.x = coast.x;
      this.z = coast.z;
      return;
    }

    const len = Math.sqrt(moveForward * moveForward + moveRight * moveRight);
    const nf = len > 1 ? moveForward / len : moveForward;
    const nr = len > 1 ? moveRight / len : moveRight;
    this.fpMoveSpeed01 = Math.min(1, len);

    let fwdX = -Math.sin(this.yaw);
    let fwdZ = -Math.cos(this.yaw);
    if (inXr) {
      const wd = this.tmpVec3;
      this.camera.getWorldDirection(wd);
      wd.y = 0;
      if (wd.lengthSq() > 1e-4) {
        wd.normalize();
        fwdX = wd.x;
        fwdZ = wd.z;
      }
    }
    const rightX = -fwdZ;
    const rightZ = fwdX;

    const targetVx = (fwdX * nf + rightX * nr) * speed;
    const targetVz = (fwdZ * nf + rightZ * nr) * speed;

    // Exponential approach to target velocity — identical feel at 30/60/90fps.
    const accK = 1 - Math.exp(-dt / 0.06);
    this.velX += (targetVx - this.velX) * accK;
    this.velZ += (targetVz - this.velZ) * accK;

    const next = resolveCircleCollisions(
      this.x + this.velX * dt,
      this.z + this.velZ * dt,
      0.38,
      layout.colliders
    );
    this.x = next.x;
    this.z = next.z;
  }

  public updateVisuals(
    dt: number,
    layout: LabLayout,
    inXr: boolean,
    interactHeld = false
  ): void {
    this.invulnTimer = Math.max(0, this.invulnTimer - dt);
    this.fpTriggerAnim = Math.max(0, this.fpTriggerAnim - dt * 3.2);
    this.fpInteractHeld = interactHeld;

    const cell = worldToCell(this.x, this.z, layout);
    // Cache the cell key: avoids a string allocation + Set churn every frame;
    // neighborhood discovery only re-runs when the player actually changes cell.
    const cellKey = `${cell.cx},${cell.cz}`;
    if (cellKey !== this.lastCellKey) {
      this.lastCellKey = cellKey;
      this.discoveredCells.add(cellKey);
      for (const [dx, dz] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const nx = cell.cx + dx;
        const nz = cell.cz + dz;
        if (
          nx >= 0 &&
          nz >= 0 &&
          nx < layout.gridSize &&
          nz < layout.gridSize &&
          layout.cells[nz][nx] !== 'wall'
        ) {
          this.discoveredCells.add(`${nx},${nz}`);
        }
      }
    }

    const eyeHeight = this.downed ? 0.48 : this.hidingSpotId ? 1.42 : 1.62;
    this.rig.position.set(this.x, this.baseY, this.z);

    if (!inXr) {
      this.camera.position.set(0, eyeHeight, 0);
      this.camera.rotation.set(this.pitch, this.yaw, 0);

      // Animate natural FPS first-person bottom-vision PC/Mobile hands
      if (!this.isRemoteOrAi) {
        const showHands = this.alive && !this.downed;
        this.fpLeftHand.root.visible = showHands;
        this.fpRightHand.root.visible = showHands;
        this.wristWatchGroup.visible = showHands;

        this.fpWalkPhase += dt * (2.2 + this.fpMoveSpeed01 * 7.2);
        const swayX =
          Math.sin(this.fpWalkPhase) * 0.012 * (0.2 + this.fpMoveSpeed01);
        const swayY =
          Math.abs(Math.cos(this.fpWalkPhase)) *
          0.01 *
          (0.2 + this.fpMoveSpeed01);

        this.fpWatchLerp +=
          ((this.watchRaised ? 1 : 0) - this.fpWatchLerp) *
          Math.min(1, dt * 10);

        // PORTRAIT-SAFE HAND FRAMING: narrow phone aspect ratios pull the
        // hands inward & closer so they stay inside the horizontal frustum
        // (was: hands completely off-screen on iPhone portrait).
        const aspectK = THREE.MathUtils.clamp(
          (this.camera.aspect - 0.5) / 1.1,
          0,
          1
        );
        const handSpreadX = THREE.MathUtils.lerp(0.115, 0.23, aspectK);
        const handBaseY = THREE.MathUtils.lerp(-0.3, -0.23, aspectK);
        const handBaseZ = THREE.MathUtils.lerp(-0.29, -0.34, aspectK);

        // Left hand points naturally inward-forward at lower-left, sweeping up squarely toward eye when checking Watch
        this.fpLeftHand.root.position.set(
          THREE.MathUtils.lerp(-handSpreadX, -0.1, this.fpWatchLerp) + swayX,
          THREE.MathUtils.lerp(handBaseY, -0.095, this.fpWatchLerp) - swayY,
          THREE.MathUtils.lerp(handBaseZ, -0.27, this.fpWatchLerp)
        );
        this.fpLeftHand.root.rotation.set(
          THREE.MathUtils.lerp(0.18, 0.68, this.fpWatchLerp),
          THREE.MathUtils.lerp(-0.24, -0.68, this.fpWatchLerp),
          THREE.MathUtils.lerp(-0.16, -0.18, this.fpWatchLerp)
        );
        // Align non-VR OLED watch dial so 12 o'clock on the circular radar ALWAYS points along Camera Forward!
        const watchScreen = this.wristWatchGroup.userData.screen as
          | THREE.Mesh
          | undefined;
        if (watchScreen) {
          watchScreen.rotation.set(-Math.PI / 2, 0, 0);
          // Ancestor-only matrix refresh: the previous camera.updateMatrixWorld(true)
          // force-traversed the whole camera subtree (hands, fingers, curtain)
          // every frame — wasted CPU on weak phones.
          this.wristWatchGroup.updateWorldMatrix(true, false);
          // Camera forward (-Z) blended slightly up (+Y) as wrist rises so screen 12 o'clock matches camera forward
          const camRefDir = this.tmpVec3.set(
            0,
            THREE.MathUtils.lerp(0.08, 0.72, this.fpWatchLerp),
            THREE.MathUtils.lerp(-1.0, -0.69, this.fpWatchLerp)
          ).normalize();
          const watchInv = this.tmpQuat;
          this.wristWatchGroup.getWorldQuaternion(watchInv).invert();
          const localDir = this.tmpVec3b
            .copy(camRefDir)
            .applyQuaternion(watchInv);
          const localAngle = Math.atan2(localDir.x, -localDir.z);
          watchScreen.rotation.z = -localAngle;
        }
        animateHandFingers(this.fpLeftHand, 0.12, 0.32);

        // Right hand points naturally inward-forward at lower-right & reaches forward on interact/scan
        const reach = this.scanningExit
          ? 0.68
          : Math.max(this.fpTriggerAnim, interactHeld ? 0.52 : 0);
        this.fpRightHand.root.position.set(
          handSpreadX + 0.01 - swayX - reach * 0.06,
          handBaseY - 0.01 - swayY + reach * 0.05,
          handBaseZ - 0.01 - reach * 0.11
        );
        this.fpRightHand.root.rotation.set(
          0.16 + reach * 0.18,
          0.24 + reach * 0.08,
          0.14
        );
        animateHandFingers(
          this.fpRightHand,
          Math.max(this.fpTriggerAnim, interactHeld ? 0.85 : 0.08),
          this.scanningExit ? 0.2 : interactHeld ? 0.65 : 0.16
        );
      }
    } else {
      this.fpLeftHand.root.visible = false;
      this.fpRightHand.root.visible = false;
      this.rig.rotation.y = this.yaw;
      if (this.downed) this.wristWatchGroup.visible = false;
    }

    // Smooth partner/remote body interpolation (frame-rate-independent damping)
    const smoothK = this.isRemoteOrAi ? 1 - Math.exp(-15 * dt) : 1;
    const dxMove = this.x - this.renderX;
    const dzMove = this.z - this.renderZ;
    const speedEst = Math.hypot(dxMove, dzMove) / Math.max(0.001, dt);
    this.renderX += dxMove * smoothK;
    this.renderZ += dzMove * smoothK;
    this.renderBaseY += (this.baseY - this.renderBaseY) * smoothK;
    this.renderYaw = lerpAngleShortest(this.renderYaw, this.yaw, smoothK);
    this.renderPitch += (this.pitch - this.renderPitch) * smoothK;

    this.bodyGroup.position.set(this.renderX, this.renderBaseY, this.renderZ);
    this.bodyGroup.rotation.y = this.renderYaw;

    // Head moves up & down with pitch; torso pitches subtly with movement.
    // When downed the whole body smoothly collapses into a flat lying pose:
    // torso face-down on the floor, head at the neck end, hands flat beside it.
    this.downedBlend +=
      ((this.downed ? 1 : 0) - this.downedBlend) * Math.min(1, dt * 5.5);
    const downB = THREE.MathUtils.clamp(this.downedBlend, 0, 1);
    const bob =
      Math.sin(performance.now() * 0.007) * Math.min(0.035, speedEst * 0.01);

    if (downB > 0.002) {
      // --- Lying flat: torso rotated face-down onto the floor, head forward ---
      this.avatarTorsoGroup.rotation.set(
        THREE.MathUtils.lerp(
          -Math.min(0.08, speedEst * 0.018),
          -Math.PI / 2 + 0.05,
          downB
        ),
        0,
        0.06 * downB
      );
      this.avatarTorsoGroup.position.set(
        0,
        THREE.MathUtils.lerp(bob, 0.15, downB),
        0
      );
      this.avatarHeadGroup.position.set(
        0.05 * downB,
        THREE.MathUtils.lerp(1.57 + bob, 0.19, downB),
        THREE.MathUtils.lerp(0, -1.62, downB)
      );
      this.avatarHeadGroup.rotation.set(
        THREE.MathUtils.lerp(
          THREE.MathUtils.clamp(this.renderPitch, -1.25, 1.25),
          -Math.PI / 2 + 0.24,
          downB
        ),
        0.4 * downB,
        0
      );
      this.sosRing.visible = true;
      const pulse = 0.85 + 0.2 * Math.sin(performance.now() * 0.008);
      this.sosRing.scale.set(pulse, pulse, 1);

      // Hands drop to the floor and lie flat, fingers relaxed & slightly splayed
      const hK = Math.min(1, dt * 9);
      this.avatarLeftHand.root.position.lerp(CHARACTER_DOWNED_LEFT_HAND_POS, hK);
      this.avatarLeftHand.root.quaternion.slerp(CHARACTER_DOWNED_LEFT_HAND_QUAT, hK);
      this.avatarRightHand.root.position.lerp(CHARACTER_DOWNED_RIGHT_HAND_POS, hK);
      this.avatarRightHand.root.quaternion.slerp(CHARACTER_DOWNED_RIGHT_HAND_QUAT, hK);
      animateHandFingers(this.avatarLeftHand, 0.05, 0.06);
      animateHandFingers(this.avatarRightHand, 0.05, 0.06);
      this.avatarWatchGroup.visible = false;
    } else {
      this.avatarTorsoGroup.rotation.set(
        -Math.min(0.08, speedEst * 0.018),
        0,
        0
      );
      this.avatarTorsoGroup.position.set(0, bob, 0);
      this.avatarHeadGroup.position.set(0, 1.57 + bob, 0);
      this.avatarHeadGroup.rotation.set(
        THREE.MathUtils.clamp(this.renderPitch, -1.25, 1.25),
        0,
        0
      );
      this.sosRing.visible = false;
      this.avatarWatchGroup.visible = true;

      // Update 6DoF detached hands smoothly
      const hK = Math.min(1, dt * 16);
      if (this.hasRemoteHands) {
        this.avatarLeftHand.root.position.lerp(this.remoteLPos, hK);
        this.avatarLeftHand.root.quaternion.slerp(this.remoteLQuat, hK);
        this.avatarRightHand.root.position.lerp(this.remoteRPos, hK);
        this.avatarRightHand.root.quaternion.slerp(this.remoteRQuat, hK);
        animateHandFingers(this.avatarLeftHand, this.remoteLTrig, this.remoteLTrig * 0.5);
        animateHandFingers(this.avatarRightHand, this.remoteRTrig, this.remoteRTrig * 0.5);
      } else {
        // Synthesize organic 6DoF semi-body gestures for AI Partner & Split-Screen preview
        const swing = Math.sin(performance.now() * 0.0065) * Math.min(0.12, speedEst * 0.03);
        const reachAmt = this.scanningExit ? 0.18 : 0;
        this.avatarLeftHand.root.position.set(-0.26, 1.15 + bob - swing * 0.35, -0.32 + swing);
        this.avatarLeftHand.root.rotation.set(
          this.renderPitch * 0.35 + 0.15,
          -0.25,
          -0.14
        );
        this.avatarRightHand.root.position.set(
          0.26 - reachAmt * 0.08,
          1.15 + bob + swing * 0.35 + reachAmt * 0.16,
          -0.32 - swing - reachAmt
        );
        this.avatarRightHand.root.rotation.set(
          this.renderPitch * 0.45 + 0.15 + reachAmt,
          0.22,
          0.14
        );
        animateHandFingers(this.avatarLeftHand, 0.15, 0.25);
        animateHandFingers(
          this.avatarRightHand,
          this.scanningExit ? 0.85 : 0.15,
          this.scanningExit ? 0.2 : 0.25
        );
      }
    }

    this.bodyGroup.visible = true;
  }

  public snapshot(): PlayerSnapshot {
    return {
      index: this.index,
      x: this.x,
      z: this.z,
      yaw: this.yaw,
      alive: this.alive,
      downed: this.downed,
      bleedTimer: this.bleedTimer,
      hidingSpotId: this.hidingSpotId,
      emergencyStimUsed: this.emergencyStimUsed,
      scanningExit: this.scanningExit,
      watchRaised: this.watchRaised,
      discoveredCells: this.discoveredCells,
    };
  }
}
