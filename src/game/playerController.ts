import * as THREE from 'three';
import type { HandPoseNet } from '../net/peerRoom';
import { CONSTANT_DIFFICULTY, LabLayout, PlayerSnapshot } from '../types';
import { resolveCircleCollisions, worldToCell } from './collision';
import {
  animateHandFingers,
  createLoftedSurface,
  createLuxuryBioWatchMesh,
  createRealisticHandRig,
  RealisticHandRig,
} from './handsAndWatch';

function lerpAngleShortest(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

// Prone "lying flat on the ground" targets for a downed partner avatar.
// Hands rest palm-down on the floor beside the torso, fingers relaxed & splayed.
const DOWN_L_HAND_POS = new THREE.Vector3(-0.38, 0.05, -0.62);
const DOWN_R_HAND_POS = new THREE.Vector3(0.38, 0.05, -0.62);
const DOWN_L_HAND_QUAT = new THREE.Quaternion().setFromEuler(
  new THREE.Euler(-0.1, 0.3, -0.16)
);
const DOWN_R_HAND_QUAT = new THREE.Quaternion().setFromEuler(
  new THREE.Euler(-0.1, -0.3, 0.16)
);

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

  // Detached 6DoF Semi-Body Third-Person / Networked Partner Avatar
  private readonly avatarTorsoGroup = new THREE.Group();
  private readonly avatarHeadGroup = new THREE.Group();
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

    // Dual-eye / Desktop 3D Black Dimming Curtain inside camera
    this.fadeMat = new THREE.MeshBasicMaterial({
      color: 0x000000,
      transparent: true,
      opacity: 0,
      side: THREE.BackSide,
      depthTest: false,
      depthWrite: false,
      fog: false,
    });
    this.fadeMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.16, 12, 8),
      this.fadeMat
    );
    this.fadeMesh.renderOrder = 9999;
    this.fadeMesh.frustumCulled = false;
    this.fadeMesh.visible = false;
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

    // Luxury 3D Bio-Watch Model (mounted on left forearm/wrist)
    this.wristWatchGroup = createLuxuryBioWatchMesh(watchTexture);

    // Realistic First-Person Left & Right Hands in bottom vision for PC/Mobile
    this.fpLeftHand = createRealisticHandRig(true);
    this.fpLeftHand.root.position.set(-0.23, -0.23, -0.34);
    this.fpLeftHand.root.rotation.set(0.18, -0.24, -0.16);
    this.wristWatchGroup.position.set(0, 0, 0);
    this.wristWatchGroup.rotation.set(0, 0, 0);
    this.fpLeftHand.watchMount.add(this.wristWatchGroup);

    this.fpRightHand = createRealisticHandRig(false);
    this.fpRightHand.root.position.set(0.24, -0.24, -0.35);
    this.fpRightHand.root.rotation.set(0.16, 0.24, 0.14);

    if (!this.isRemoteOrAi) {
      this.camera.add(this.fpLeftHand.root);
      this.camera.add(this.fpRightHand.root);
    } else {
      this.fpLeftHand.root.visible = false;
      this.fpRightHand.root.visible = false;
    }

    // =====================================================================
    // DETACHED 6DoF SEMI-BODY VR AVATAR (Sculpted Head + Armor Torso + 6DoF Hands)
    // =====================================================================
    const suitColor = index === 0 ? 0x2ec4b6 : 0x3b82f6;
    const suitMat = new THREE.MeshStandardMaterial({
      color: 0x1a242c,
      roughness: 0.62,
      metalness: 0.28,
    });
    const plateMat = new THREE.MeshStandardMaterial({
      color: 0x344350,
      roughness: 0.32,
      metalness: 0.74,
    });
    const darkTrimMat = new THREE.MeshStandardMaterial({
      color: 0x10171d,
      roughness: 0.45,
      metalness: 0.55,
    });
    const visorGlassMat = new THREE.MeshStandardMaterial({
      color: 0x123244,
      emissive: suitColor,
      emissiveIntensity: 0.55,
      roughness: 0.14,
      metalness: 0.82,
    });
    const visorGlowMat = new THREE.MeshStandardMaterial({
      color: 0xaaf7ff,
      emissive: suitColor,
      emissiveIntensity: 1.15,
      roughness: 0.2,
    });

    // 1) Sleek Blended Semi-Body Tactical Bust (smooth torso-to-shoulder-to-neck silhouette)
    const torsoLoft = createLoftedSurface(
      [
        { z: 1.54, cx: 0, cy: 0.0, rx: 0.068, ry: 0.068 },
        { z: 1.44, cx: 0, cy: 0.002, rx: 0.078, ry: 0.076 },
        { z: 1.38, cx: 0, cy: 0.008, rx: 0.165, ry: 0.112 },
        { z: 1.30, cx: 0, cy: 0.014, rx: 0.238, ry: 0.144, archY: 0.012 },
        { z: 1.15, cx: 0, cy: 0.01, rx: 0.205, ry: 0.132, archY: 0.01 },
        { z: 0.98, cx: 0, cy: 0.002, rx: 0.162, ry: 0.112 },
        { z: 0.85, cx: 0, cy: 0.0, rx: 0.125, ry: 0.09 },
        { z: 0.78, cx: 0, cy: 0.0, rx: 0.004, ry: 0.004 },
      ],
      28
    );
    torsoLoft.rotateX(-Math.PI / 2);
    const torsoShell = new THREE.Mesh(torsoLoft, suitMat);
    this.avatarTorsoGroup.add(torsoShell);

    // Subtle contoured chest armor collar & luminous telemetry core
    const chestPlate = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.115, 0.14, 8, 16),
      plateMat
    );
    chestPlate.rotation.z = Math.PI / 2;
    chestPlate.scale.set(1.0, 0.96, 0.55);
    chestPlate.position.set(0, 1.24, -0.095);
    this.avatarTorsoGroup.add(chestPlate);

    const sternumCore = new THREE.Mesh(
      new THREE.CylinderGeometry(0.028, 0.028, 0.022, 16),
      visorGlowMat
    );
    sternumCore.rotation.x = Math.PI / 2;
    sternumCore.position.set(0, 1.24, -0.155);
    this.avatarTorsoGroup.add(sternumCore);

    const collarRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.088, 0.014, 10, 26),
      visorGlowMat
    );
    collarRing.rotation.x = Math.PI / 2 + 0.14;
    collarRing.position.set(0, 1.41, -0.006);
    this.avatarTorsoGroup.add(collarRing);

    const dorsalSpine = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.045, 0.22, 6, 12),
      plateMat
    );
    dorsalSpine.scale.set(1.2, 1.0, 0.55);
    dorsalSpine.position.set(0, 1.18, 0.135);
    const dorsalStrip = new THREE.Mesh(
      new THREE.BoxGeometry(0.018, 0.18, 0.016),
      visorGlowMat
    );
    dorsalStrip.position.set(0, 1.18, 0.16);
    this.avatarTorsoGroup.add(dorsalSpine, dorsalStrip);
    this.bodyGroup.add(this.avatarTorsoGroup);

    // 2) Elegant Seamless Head / Helmet Silhouette (clean front visor, outward normals, full up/down pitch)
    this.avatarHeadGroup.position.set(0, 1.56, 0);
    const headLoft = createLoftedSurface(
      [
        { z: 0.165, cx: 0, cy: 0.008, rx: 0.004, ry: 0.004 },
        { z: 0.148, cx: 0, cy: 0.008, rx: 0.082, ry: 0.092 },
        { z: 0.105, cx: 0, cy: 0.012, rx: 0.114, ry: 0.13, archY: 0.01 },
        { z: 0.035, cx: 0, cy: 0.01, rx: 0.118, ry: 0.136, archY: 0.012 },
        { z: -0.035, cx: 0, cy: 0.006, rx: 0.108, ry: 0.125, archY: 0.01 },
        { z: -0.095, cx: 0, cy: 0.014, rx: 0.082, ry: 0.096 },
        { z: -0.138, cx: 0, cy: 0.012, rx: 0.056, ry: 0.062 },
        { z: -0.15, cx: 0, cy: 0.006, rx: 0.004, ry: 0.004 },
      ],
      28
    );
    headLoft.rotateX(-Math.PI / 2);
    const cranium = new THREE.Mesh(headLoft, plateMat);
    this.avatarHeadGroup.add(cranium);

    // Clean sleek wrap-around panoramic visor on the -Z face + subtle glowing eye band
    const visorGlass = new THREE.Mesh(
      new THREE.CylinderGeometry(0.119, 0.11, 0.072, 24, 1, false, -0.92, 1.84),
      visorGlassMat
    );
    visorGlass.rotation.y = Math.PI;
    visorGlass.position.set(0, 0.015, -0.025);
    this.avatarHeadGroup.add(visorGlass);

    const visorRim = new THREE.Mesh(
      new THREE.TorusGeometry(0.114, 0.008, 8, 24, Math.PI * 0.96),
      darkTrimMat
    );
    visorRim.rotation.x = Math.PI / 2;
    visorRim.rotation.z = Math.PI * 0.02;
    visorRim.position.set(0, 0.052, -0.025);
    this.avatarHeadGroup.add(visorRim);

    const eyeGlowStrip = new THREE.Mesh(
      new THREE.CylinderGeometry(0.121, 0.119, 0.014, 22, 1, false, -0.72, 1.44),
      visorGlowMat
    );
    eyeGlowStrip.rotation.y = Math.PI;
    eyeGlowStrip.position.set(0, 0.018, -0.026);
    this.avatarHeadGroup.add(eyeGlowStrip);
    this.bodyGroup.add(this.avatarHeadGroup);

    // Same realistic sculpted 3D Hands + Left-Wrist Bio-Watch for 6DoF partner!
    this.avatarLeftHand = createRealisticHandRig(true);
    this.avatarWatchGroup = createLuxuryBioWatchMesh(watchTexture);
    this.avatarLeftHand.watchMount.add(this.avatarWatchGroup);
    this.avatarLeftHand.root.position.set(-0.24, 1.18, -0.32);

    this.avatarRightHand = createRealisticHandRig(false);
    this.avatarRightHand.root.position.set(0.24, 1.18, -0.32);

    this.bodyGroup.add(
      this.avatarLeftHand.root,
      this.avatarRightHand.root
    );

    // SOS Beacon Ring when downed
    this.sosRing = new THREE.Mesh(
      new THREE.RingGeometry(0.55, 0.75, 24),
      new THREE.MeshBasicMaterial({
        color: 0xff4757,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
      })
    );
    this.sosRing.rotation.x = -Math.PI / 2;
    this.sosRing.position.y = 0.06;
    this.sosRing.visible = false;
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
      return;
    }
    if (Math.abs(moveForward) < 0.01 && Math.abs(moveRight) < 0.01) {
      this.fpMoveSpeed01 = 0;
      return;
    }

    const len = Math.hypot(moveForward, moveRight);
    const nf = len > 1 ? moveForward / len : moveForward;
    const nr = len > 1 ? moveRight / len : moveRight;
    this.fpMoveSpeed01 = Math.min(1, len);

    let fwdX = -Math.sin(this.yaw);
    let fwdZ = -Math.cos(this.yaw);
    if (inXr) {
      const wd = new THREE.Vector3();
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

    const vx = (fwdX * nf + rightX * nr) * speed;
    const vz = (fwdZ * nf + rightZ * nr) * speed;

    const next = resolveCircleCollisions(
      this.x + vx * dt,
      this.z + vz * dt,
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
    this.discoveredCells.add(`${cell.cx},${cell.cz}`);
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
          this.camera.updateMatrixWorld(true);
          // Camera forward (-Z) blended slightly up (+Y) as wrist rises so screen 12 o'clock matches camera forward
          const camRefDir = new THREE.Vector3(
            0,
            THREE.MathUtils.lerp(0.08, 0.72, this.fpWatchLerp),
            THREE.MathUtils.lerp(-1.0, -0.69, this.fpWatchLerp)
          ).normalize();
          const watchInv = new THREE.Quaternion();
          this.wristWatchGroup.getWorldQuaternion(watchInv).invert();
          const localDir = camRefDir.clone().applyQuaternion(watchInv);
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
      this.avatarLeftHand.root.position.lerp(DOWN_L_HAND_POS, hK);
      this.avatarLeftHand.root.quaternion.slerp(DOWN_L_HAND_QUAT, hK);
      this.avatarRightHand.root.position.lerp(DOWN_R_HAND_POS, hK);
      this.avatarRightHand.root.quaternion.slerp(DOWN_R_HAND_QUAT, hK);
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
