import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { SoundEngine } from './audio/soundEngine';
import { AiPartnerController } from './game/aiPartner';
import {
  addCabinOccupant,
  dist2D,
  getCabinExitWorldPos,
  getCabinSlotWorldPos,
  hasCabinSpace,
  hasLineOfSight,
  removeCabinOccupant,
} from './game/collision';
import { buildEscapeHarbor, EscapeHarbor } from './game/escapeHarbor';
import { InputManager, PlayerInputState } from './game/inputManager';
import {
  clearLeaderboard,
  formatClockSec,
  loadLeaderboard,
  recordTeamEscape,
} from './game/leaderboard';
import { PlayerAvatar } from './game/playerController';
import { detectPerfProfile, getPerfProfile } from './game/quality';
import { SpecimenController } from './game/specimen';
import {
  INTRO_BEATS,
  FINAL_REVELATION,
  StoryCinematic,
} from './game/storySystem';
import {
  getThemeById,
  cycleThemeId,
  loadInitialThemeId,
  saveThemeId,
  LocationTheme,
} from './game/themes';
import { buildTvNetwork, TvNetwork } from './game/tvSystem';
import { buildLabWorld, LightVisual, WorldVisuals } from './game/worldBuilder';
import { WristWatchRenderer } from './game/characters';
import { NetMessage, PeerRoomManager } from './net/peerRoom';
import { generateLabLayout } from './procgen/labGenerator';
import {
  CONSTANT_DIFFICULTY,
  GameMode,
  GamePhase,
  LabLayout,
  Vec2,
} from './types';
import {
  HubEnvironment,
  UiHeadingPlate,
} from './xr/hubEnvironment';
import {
  BrightnessPreset,
  SpatialUiState,
  TurnMode,
  VrHandsController,
  VrSpatialUi,
} from './xr/vrHandsAndUi';

class LabEscapeGame {
  private canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private sound = new SoundEngine();
  private input: InputManager;
  private watchRenderer = new WristWatchRenderer();
  private aiPartner = new AiPartnerController();
  private peerRoom = new PeerRoomManager();
  private vrHands = new VrHandsController();
  private vrUi = new VrSpatialUi();

  private phase: GamePhase = 'menu';
  private mode: GameMode = 'coop-ai';
  private teamName = 'ALPHA';
  private editingField: 'team' | 'room' | null = null;
  private peerInputCode = '';
  private peerStatus = 'Host a room to generate a 5-letter code & invite link.';

  private currentLevel = 1;
  private currentSeed = 1;
  private levelsCleared = 0;
  private totalRunTimeMs = 0;
  private lastLevelMs = 0;
  private lastGoTitle = 'SUBJECTS TERMINATED';
  private lastGoReason = 'The failed experiment eliminated your squad.';
  private levelElapsedSec = 0;
  private levelTimeRemaining = CONSTANT_DIFFICULTY.levelDurationSec;
  private wakeTimer = 0;
  private watchTimer = 0;

  private vrUiNeedsReposition = true;
  private vrLastRayOrigin: THREE.Vector3 | null = null;
  private vrLastRayDir: THREE.Vector3 | null = null;
  private turnMode: TurnMode = 'snap';
  private brightness: BrightnessPreset = this.loadInitialBrightness();
  private mobileUi = false;
  private mobileUserOverridden = false;

  // ---- LOCATION THEME (procedural scene re-skin; gameplay unchanged) ----
  private themeId: string = loadInitialThemeId();
  private theme: LocationTheme = getThemeById(loadInitialThemeId());

  // ---- STORY MODE: memory-trigger TV network + awakening cinematic ----
  private tvNetwork: TvNetwork | null = null;
  private storyCinematic = new StoryCinematic();
  private lastMemoryCount = -1;
  private memoryTotal = 7;

  // ---- SKY-SPHERE UI HUB + BLINK TRANSITIONS ----
  private hub = new HubEnvironment();
  private headingPlate = new UiHeadingPlate();
  private pendingBlink: (() => void) | null = null;

  private layout!: LabLayout;
  private world!: WorldVisuals;
  private harbor!: EscapeHarbor;
  private monster!: SpecimenController;
  private players: PlayerAvatar[] = [];
  private localPlayerIndex = 0;

  private hasKey = false;
  private exitDiscovered = false;
  private authProgress = 0;
  private reviveProgress: [number, number] = [0, 0];
  private boardedBoat = false;
  private boatSailTimer = 0;
  private doorCloseProgress = 0;
  /** Per-cabin ground rings (white → green in enter range, hidden inside) */
  private cabinRings = new Map<string, THREE.Mesh>();

  private toastTimer = 0;
  private cameraShake = 0;
  private lastClockTime = performance.now();
  private netSendTimer = 0;

  // ---- ADAPTIVE RENDER RESOLUTION (mobile smoothness guard) ----
  /** Multiplier applied on top of the pixel-ratio cap; lowered when frames run long. */
  private renderScale = 1;
  /** Exponential moving average of raw frame times (ms). */
  private frameTimeEma = 16.7;
  private lastAdaptAt = 0;

  // Persistent scene-mood instances — tick() mutates these in place instead
  // of allocating a Color/FogExp2 every frame (GC churn on weak phones).
  private bgColorTheme = new THREE.Color();
  private bgColorBlack = new THREE.Color(0x000000);
  private fogInst: THREE.FogExp2 | null = null;
  private tubeColorCache = new THREE.Color();

  // ---- OPTIONAL PERF OVERLAY (?perf=1) ----
  private perfOverlay: HTMLDivElement | null = null;
  private perfFrames = 0;
  private perfLastSample = 0;
  private guestRevivingMate = false;
  private xrSupported = false;
  private inXr = false;
  private readonly sceneTapRaycaster = new THREE.Raycaster();
  private mobileTappedTargetId: string | null = null;

  private fadeOpacity = 0;
  private fadeTarget = 0;
  private fadeHoldTimer = 0;
  private pendingEscapeReveal = false;

  // Minimal Diegetic HUD refs (no HTML modals!)
  private ui = {
    hud: document.getElementById('hud')!,
    hudTeam: document.getElementById('hud-team-name')!,
    hudLevel: document.getElementById('hud-level')!,
    hudTimer: document.getElementById('hud-timer')!,
    hudTimerBox: document.getElementById('hud-timer-box')!,
    objKey: document.getElementById('obj-key')!,
    objKeyText: document.getElementById('obj-key-text')!,
    objExit: document.getElementById('obj-exit')!,
    objExitText: document.getElementById('obj-exit-text')!,
    objMemory: document.getElementById('obj-memory')!,
    objMemoryText: document.getElementById('obj-memory-text')!,
    objMonsterEnraged: document.getElementById('obj-monster-enraged')!,
    terrorVignette: document.getElementById('terror-vignette')!,
    toast: document.getElementById('hud-toast')!,
    splitDivider: document.getElementById('split-divider')!,
    p1Hud: document.getElementById('p1-hud')!,
    p2Hud: document.getElementById('p2-hud')!,
    crosshairP1: document.getElementById('crosshair-p1')!,
    crosshairP2: document.getElementById('crosshair-p2')!,
    mobileControls: document.getElementById('mobile-controls')!,
    touchRightStickZone: document.getElementById('touch-right-joystick-zone')!,
    touchReviveBtn: document.getElementById('touch-btn-revive')!,
  };

  constructor() {
    // Quality profile must exist before renderer/scene/texture construction:
    // it decides MSAA, pixel-ratio cap, anisotropy, texture & particle scale.
    detectPerfProfile();
    this.initPerfOverlay();
    this.canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      // MSAA off on phones: it multiplies bandwidth on tiled mobile GPUs and
      // is the single biggest "looking around stutters" contributor.
      antialias: getPerfProfile().antialias,
      stencil: false,
      powerPreference: 'high-performance',
    });
    this.applyPixelRatio();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.xr.enabled = true;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = this.getBrightnessConfig().exposure;

    // Image-based lighting: a PMREM room environment gives every PBR surface
    // (brushed steel, glass, boat gelcoat) believable reflections at a low
    // intensity that lifts metals without washing out the moody themes.
    try {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      this.scene.environmentIntensity = 0.22;
      pmrem.dispose();
    } catch {
      // Environment reflections are a quality bonus, never a hard dependency
    }

    this.scene.background = new THREE.Color(this.theme.backgroundColor);
    this.scene.fog = new THREE.FogExp2(
      this.theme.fogColor,
      this.getBrightnessConfig().fogDensity
    );

    this.input = new InputManager(this.canvas, () => {
      if (this.editingField !== null) {
        this.editingField = null;
        return;
      }
      if (
        this.phase === 'playing' ||
        this.phase === 'waking' ||
        this.phase === 'escaping'
      ) {
        this.pauseGame();
      } else if (this.phase === 'paused') {
        this.resumeGame();
      }
    });
    this.input.allowPointerLock = false;
    this.setTurnMode('snap');

    this.setupPeerCallbacks();
    this.bindHudAndSpatialEvents();
    this.checkInviteUrl();
    this.detectMobileAndVr();
    // Mobile default: smooth stick turning (desktop keeps snap default)
    if (this.mobileUi) this.setTurnMode('smooth');

    // Build atmospheric Cryo Lab behind the unified 3D Spatial Lobby
    this.buildSceneEntities(1);
    this.phase = 'menu';
    this.vrUi.group.visible = true;
    this.vrUiNeedsReposition = true;

    // Lightweight E2E inspection/automation hooks for headless browser tests
    (window as unknown as Record<string, unknown>).__labUiAction = (
      id: string
    ) => this.handleVrUiButtonClick(id);
    (window as unknown as Record<string, unknown>).__getGameState = () => {
      const lp = this.players[this.localPlayerIndex];
      let uiNdc = null;
      if (lp && this.vrUi.group.visible) {
        const p = this.vrUi.group.position.clone().project(lp.camera);
        uiNdc = { x: Number(p.x.toFixed(4)), y: Number(p.y.toFixed(4)) };
      }
      return {
        phase: this.phase,
        mode: this.mode,
        teamName: this.teamName,
        peerRole: this.peerRoom.role,
        peerConnected: this.peerRoom.connected,
        peerRoomCode: this.peerRoom.roomCode,
        peerInputCode: this.peerInputCode,
        peerStatus: this.peerStatus,
        level: this.currentLevel,
        exitDiscovered: this.exitDiscovered,
        cameraAspect: lp ? Number(lp.camera.aspect.toFixed(3)) : 0,
        playerX: lp ? Number(lp.x.toFixed(3)) : 0,
        playerZ: lp ? Number(lp.z.toFixed(3)) : 0,
        playerYaw: lp ? Number(lp.yaw.toFixed(3)) : 0,
        mobileUi: this.mobileUi,
        brightness: this.brightness,
        uiNdc,
      };
    };
    (window as unknown as Record<string, unknown>).__triggerGameOverTest = () =>
      this.triggerGameOver('TEST TERMINATED', 'E2E center check');
    (window as unknown as Record<string, unknown>).__setPeerInputCode = (
      code: string
    ) => {
      this.peerInputCode = code.toUpperCase();
    };
    (window as unknown as Record<string, unknown>).__uiDebug = () => {
      const lp = this.players[this.localPlayerIndex];
      return {
        phase: this.phase,
        portrait: this.vrUi.isPortrait,
        groupVisible: this.vrUi.group.visible,
        groupPos: this.vrUi.group.position
          .toArray()
          .map((n) => Number(n.toFixed(3))),
        camPos: lp
          ? lp.camera.position.toArray().map((n) => Number(n.toFixed(3)))
          : null,
        camFov: lp ? lp.camera.fov : 0,
        camAspect: lp ? Number(lp.camera.aspect.toFixed(3)) : 0,
        winW: window.innerWidth,
        winH: window.innerHeight,
        ui: this.vrUi.debugButtonInfo(),
      };
    };

    window.addEventListener('resize', this.handleResize);
    const unlockOnce = () => {
      this.sound.unlock();
      this.sound.updateMusicState(
        this.phase,
        this.monster?.state ?? 'PATROL',
        performance.now()
      );
    };
    window.addEventListener('pointerdown', unlockOnce, { passive: true });
    window.addEventListener('keydown', unlockOnce, { passive: true });
    this.renderer.setAnimationLoop(this.tick);
  }

  private isUiPhase(): boolean {
    return (
      this.phase === 'menu' ||
      this.phase === 'paused' ||
      this.phase === 'level-complete' ||
      this.phase === 'game-over'
    );
  }

  private checkInviteUrl(): void {
    const params = new URLSearchParams(window.location.search);
    const roomParam = params.get('room');
    if (roomParam) {
      this.selectMode('coop-peer');
      this.peerInputCode = roomParam.trim().toUpperCase().slice(0, 8);
      this.peerStatus = `Invite for Room ${this.peerInputCode}. Click JOIN ROOM.`;
    }
  }

  private setupPeerCallbacks(): void {
    this.peerRoom.setCallbacks(
      (msg) => this.handleNetMessage(msg),
      (status) => {
        this.peerStatus = status;
      },
      (code) => {
        if (!this.peerInputCode) {
          this.peerInputCode = code;
        }
      }
    );
  }

  private selectMode(newMode: GameMode): void {
    this.mode = newMode;
    this.updateCameraAspects();
    this.applyBrightnessSetting();
  }

  private detectMobileAndVr(): void {
    const hasFineMouse =
      window.matchMedia?.('(hover: hover) and (pointer: fine)')?.matches ?? false;
    const isCoarsePointer =
      window.matchMedia?.('(pointer: coarse)')?.matches ||
      window.matchMedia?.('(any-pointer: coarse) and (hover: none)')?.matches ||
      false;
    const isIpadOs =
      /Macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1;
    const isMobileUa =
      /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(
        navigator.userAgent
      );
    this.mobileUi =
      isMobileUa || isIpadOs || (isCoarsePointer && !hasFineMouse);
    this.applyPixelRatio();

    // Wire direct tap-on-3D-object raycasting (shelves, bio-key, lockers, downed mate, exit pads)
    this.input.onTouchTapCheck = (clientX, clientY) =>
      this.handleMobileSceneTapCheck(clientX, clientY);

    // Auto-enable Mobile Controls dynamically on first screen touch on touch-primary devices
    window.addEventListener(
      'touchstart',
      () => {
        if (
          !this.mobileUserOverridden &&
          !this.inXr &&
          !this.mobileUi &&
          !hasFineMouse
        ) {
          this.mobileUi = true;
          this.input.allowPointerLock = false;
          this.setTurnMode('smooth');
          this.syncMobileVisibility();
        }
      },
      { passive: true }
    );

    if ('xr' in navigator && navigator.xr) {
      navigator.xr
        .isSessionSupported('immersive-vr')
        .then((supported) => {
          this.xrSupported = supported;
        })
        .catch(() => {
          this.xrSupported = false;
        });
    } else {
      this.xrSupported = false;
    }
  }

  private bindHudAndSpatialEvents(): void {
    document.getElementById('btn-pause')!.addEventListener('click', () => {
      if (
        this.phase === 'playing' ||
        this.phase === 'waking' ||
        this.phase === 'escaping'
      ) {
        this.pauseGame();
      }
    });

    document
      .getElementById('btn-watch-toggle')!
      .addEventListener('click', () => {
        const localP = this.players[this.localPlayerIndex];
        if (localP) {
          localP.watchRaised = !localP.watchRaised;
        }
      });

    const fsBtn = document.getElementById('btn-fullscreen');
    const syncFsLabel = () => {
      if (!fsBtn) return;
      const doc = document as Document & { webkitFullscreenElement?: Element | null };
      const inFs = Boolean(document.fullscreenElement || doc.webkitFullscreenElement);
      fsBtn.textContent = inFs ? '✕ EXIT FS' : '⛶ FULL';
    };
    fsBtn?.addEventListener('click', () => {
      this.toggleFullscreenLandscape();
    });
    document.addEventListener('fullscreenchange', () => {
      syncFsLabel();
      this.handleResize();
    });
    document.addEventListener('webkitfullscreenchange', () => {
      syncFsLabel();
      this.handleResize();
    });

    // Non-VR PC Mouse & Mobile Tap raycast into the unified 3D Spatial UI
    // Uses 'click' (and pointerup fallback) so Android Chrome grants full User Activation for requestFullscreen + landscape lock!
    this.canvas.addEventListener('pointermove', (e) => {
      if (this.inXr || !this.isUiPhase()) {
        this.canvas.style.cursor = 'default';
        return;
      }
      const localP = this.players[this.localPlayerIndex];
      if (!localP) return;
      const ndcX = (e.clientX / window.innerWidth) * 2 - 1;
      const ndcY = -(e.clientY / window.innerHeight) * 2 + 1;
      const hit = this.vrUi.updatePointerRaycast(ndcX, ndcY, localP.camera);
      this.canvas.style.cursor = hit.hoveredButtonId ? 'pointer' : 'default';
    });

    this.canvas.addEventListener('click', (e) => {
      if (this.inXr || !this.isUiPhase()) return;
      this.sound.unlock();
      const localP = this.players[this.localPlayerIndex];
      if (!localP) return;
      const ndcX = (e.clientX / window.innerWidth) * 2 - 1;
      const ndcY = -(e.clientY / window.innerHeight) * 2 + 1;
      const hit = this.vrUi.updatePointerRaycast(ndcX, ndcY, localP.camera);
      if (hit.hoveredButtonId) {
        this.handleVrUiButtonClick(hit.hoveredButtonId);
      } else {
        this.editingField = null;
      }
    });

    // Physical keyboard typing directly into active 3D UI text fields
    window.addEventListener('keydown', (e) => {
      if (this.inXr || !this.isUiPhase() || this.editingField === null) return;

      if (e.key === 'Escape' || e.key === 'Enter') {
        e.preventDefault();
        this.editingField = null;
        return;
      }
      if (e.key === 'Backspace') {
        e.preventDefault();
        if (this.editingField === 'team') {
          this.teamName = this.teamName.slice(0, -1);
        } else {
          this.peerInputCode = this.peerInputCode.slice(0, -1);
        }
        return;
      }
      if (/^[a-zA-Z0-9\- ]$/.test(e.key)) {
        e.preventDefault();
        if (this.editingField === 'team') {
          if (this.teamName.length < 16) {
            this.teamName += e.key.toUpperCase();
          }
        } else {
          const ch = e.key.toUpperCase();
          if (ch !== ' ' && this.peerInputCode.length < 8) {
            this.peerInputCode += ch;
          }
        }
      }
    });
  }

  private setTurnMode(mode: TurnMode): void {
    this.turnMode = mode;
    this.vrHands.turnMode = mode;
    this.input.rightStickTurnMode = mode;
    const cap = document.getElementById('right-pad-caption');
    if (cap) {
      cap.textContent =
        mode === 'snap' ? 'SNAP TURN' : mode === 'smooth' ? 'SMOOTH TURN' : 'LOOK';
    }
    this.syncMobileVisibility();
  }

  private cycleTurnMode(): void {
    const order: TurnMode[] = ['snap', 'smooth', 'off'];
    const next = order[(order.indexOf(this.turnMode) + 1) % order.length];
    this.setTurnMode(next);
  }

  private loadInitialBrightness(): BrightnessPreset {
    try {
      const saved = window.localStorage.getItem('lazarus_brightness');
      if (
        saved === 'horror' ||
        saved === 'medium' ||
        saved === 'bright' ||
        saved === 'ultra' ||
        saved === 'blaze' ||
        saved === 'solar'
      ) {
        return saved;
      }
    } catch {
      // ignore storage errors
    }
    return 'horror';
  }

  private getBrightnessConfig(): {
    exposure: number;
    ambientColor: number;
    ambientIntensity: number;
    fogDensity: number;
    flashMul: number;
  } {
    switch (this.brightness) {
      case 'medium':
        return {
          exposure: 1.32,
          ambientColor: 0x3b5c70,
          ambientIntensity: 0.92,
          fogDensity: 0.042,
          flashMul: 1.3,
        };
      case 'bright':
        return {
          exposure: 1.68,
          ambientColor: 0x628ba3,
          ambientIntensity: 1.42,
          fogDensity: 0.025,
          flashMul: 1.65,
        };
      case 'ultra':
        return {
          exposure: 2.08,
          ambientColor: 0x94bfd4,
          ambientIntensity: 2.05,
          fogDensity: 0.012,
          flashMul: 2.0,
        };
      case 'blaze':
        return {
          exposure: 2.62,
          ambientColor: 0xb4d8e8,
          ambientIntensity: 2.55,
          fogDensity: 0.008,
          flashMul: 2.35,
        };
      case 'solar':
        return {
          exposure: 3.25,
          ambientColor: 0xd2e9f4,
          ambientIntensity: 3.15,
          fogDensity: 0.004,
          flashMul: 2.8,
        };
      case 'horror':
      default:
        return {
          exposure: 1.0,
          ambientColor: 0x213644,
          ambientIntensity: 0.58,
          fogDensity: 0.062,
          flashMul: 1.0,
        };
    }
  }

  private cycleBrightness(): void {
    const order: BrightnessPreset[] = [
      'horror',
      'medium',
      'bright',
      'ultra',
      'blaze',
      'solar',
    ];
    this.brightness =
      order[(order.indexOf(this.brightness) + 1) % order.length];
    try {
      window.localStorage.setItem('lazarus_brightness', this.brightness);
    } catch {
      // ignore storage errors
    }
    this.applyBrightnessSetting();
    this.showToast(`Brightness: ${this.brightness.toUpperCase()}`, 1.4);
  }

  /**
   * Render-buffer resolution. Phones used to render at up to 2.5x DPR, which
   * quadruples fragment load on tiled mobile GPUs — the main cause of lag
   * while looking around. The profile now caps DPR (1.25x on weak GPUs,
   * 1.6x on flagships) and the adaptive-resolution controller scales it
   * further down whenever measured frame times run long.
   */
  private applyPixelRatio(): void {
    const dpr = window.devicePixelRatio || 1;
    const cap = this.inXr ? 1.0 : getPerfProfile().pixelRatioCap;
    this.renderer.setPixelRatio(Math.min(dpr, cap) * this.renderScale);
  }

  /**
   * Adaptive resolution: sample raw frame times, keep an EMA, and nudge the
   * render scale down (hold smoothness) or back up (recover sharpness) every
   * ~1.5s. Disabled in XR (compositor owns the framebuffer) and during the
   * first seconds after load while shaders warm up.
   */
  private adaptResolution(rawFrameMs: number, nowMs: number): void {
    if (
      !getPerfProfile().adaptiveResolution ||
      this.inXr ||
      nowMs < 5000
    ) {
      return;
    }
    this.frameTimeEma += (rawFrameMs - this.frameTimeEma) * 0.05;
    if (nowMs - this.lastAdaptAt < 1500) return;
    this.lastAdaptAt = nowMs;
    let next = this.renderScale;
    if (this.frameTimeEma > 23) {
      // Sustained below ~43fps — shed pixels.
      next = Math.max(0.6, this.renderScale - 0.15);
    } else if (this.frameTimeEma < 14.5 && this.renderScale < 1) {
      // Comfortable headroom (>~69fps) — win resolution back.
      next = Math.min(1, this.renderScale + 0.1);
    }
    if (next !== this.renderScale) {
      this.renderScale = next;
      this.applyPixelRatio();
    }
  }

  /** Persistent FogExp2 instance reused across frames (no per-frame alloc). */
  private getSceneFog(): THREE.FogExp2 {
    if (!this.fogInst) {
      this.fogInst = new THREE.FogExp2(
        this.theme.fogColor,
        this.getBrightnessConfig().fogDensity
      );
    }
    return this.fogInst;
  }

  /** Tiny FPS/draw-call overlay for on-device tuning (?perf=1 in the URL). */
  private initPerfOverlay(): void {
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('perf') !== '1') return;
      const el = document.createElement('div');
      el.style.cssText =
        'position:fixed;top:8px;left:8px;z-index:99999;padding:6px 10px;' +
        'font:12px/1.5 monospace;color:#7CFC00;background:rgba(0,0,0,0.65);' +
        'border:1px solid #2e5e2e;border-radius:6px;pointer-events:none;' +
        'white-space:pre;';
      document.body.appendChild(el);
      this.perfOverlay = el;
      this.perfLastSample = performance.now();
    } catch {
      // Overlay is a debugging aid; never a hard dependency.
    }
  }

  private updatePerfOverlay(nowMs: number): void {
    if (!this.perfOverlay) return;
    this.perfFrames++;
    if (nowMs - this.perfLastSample < 500) return;
    const fps = (this.perfFrames * 1000) / (nowMs - this.perfLastSample);
    this.perfFrames = 0;
    this.perfLastSample = nowMs;
    const info = this.renderer.info.render;
    this.perfOverlay.textContent =
      `FPS ${fps.toFixed(1)}\n` +
      `calls ${info.calls}  tris ${(info.triangles / 1000).toFixed(1)}k\n` +
      `scale ${this.renderScale.toFixed(2)}  dpr ${this.renderer.getPixelRatio().toFixed(2)}`;
  }

  private applyBrightnessSetting(): void {
    const cfg = this.getBrightnessConfig();
    // MOBILE BOOST: phone screens read darker than monitors — lift exposure &
    // ambient on touch devices so every preset (even ULTRA) stays readable.
    const mobileMul = this.mobileUi ? 1.22 : 1.0;
    this.renderer.toneMappingExposure = cfg.exposure * mobileMul;
    if (this.world?.ambientLight) {
      // Ambient tint follows the active LOCATION theme
      this.world.ambientLight.color.setHex(this.theme.ambientColor);
      this.world.ambientLight.intensity =
        cfg.ambientIntensity * (this.mobileUi ? 1.12 : 1.0);
    }
    if (
      this.scene.fog instanceof THREE.FogExp2 &&
      this.phase !== 'escaping' &&
      !(this.inXr && this.isUiPhase())
    ) {
      this.scene.fog.density = cfg.fogDensity;
    }
  }

  private async enterWebXrSession(): Promise<void> {
    if (!this.xrSupported || !navigator.xr) {
      this.showToast('WebXR VR not detected on this device.', 3.0);
      return;
    }
    try {
      const session = await navigator.xr.requestSession('immersive-vr', {
        optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking'],
      });
      this.inXr = true;
      this.renderer.setPixelRatio(1.0);
      await this.renderer.xr.setSession(session);
      this.ui.hud.classList.add('hidden');
      this.syncMobileVisibility();

      // Attach VR hands & UI inside active scene
      const localP = this.players[this.localPlayerIndex];
      if (localP) {
        this.vrHands.attachToRig(
          this.renderer.xr,
          localP.rig,
          localP.wristWatchGroup
        );
      }
      this.vrHands.turnMode = this.turnMode;
      this.scene.add(this.vrUi.group);
      this.scene.add(this.vrUi.hudPromptMesh);
      this.vrUi.group.visible = this.isUiPhase();
      this.vrUiNeedsReposition = true;

      session.addEventListener('end', () => {
        this.inXr = false;
        this.applyPixelRatio();
        this.vrHands.detach();
        const curP = this.players[this.localPlayerIndex];
        if (curP) {
          curP.wristWatchGroup.scale.set(1, 1, 1);
          curP.fpLeftHand.watchMount.add(curP.wristWatchGroup);
        }
        this.vrUi.hudPromptMesh.visible = false;
        this.ui.hud.classList.toggle('hidden', this.isUiPhase());
        this.vrUi.group.visible = this.isUiPhase();
        this.vrUiNeedsReposition = true;
        this.updateCameraAspects();
        this.syncMobileVisibility();
      });
    } catch {
      this.inXr = false;
      this.showToast('Could not start WebXR session.', 3.0);
    }
  }

  private requestMobileLandscapeFullscreen(): void {
    const docEl = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    };
    const lockLandscape = () => {
      const orient = screen.orientation as ScreenOrientation & {
        lock?: (orientation: string) => Promise<void>;
      };
      orient?.lock?.('landscape')?.catch?.(() => {});
    };
    try {
      const req =
        docEl.requestFullscreen?.({ navigationUI: 'hide' } as FullscreenOptions) ??
        docEl.webkitRequestFullscreen?.();
      if (req && typeof (req as Promise<void>).then === 'function') {
        (req as Promise<void>).then(lockLandscape).catch(lockLandscape);
      } else {
        lockLandscape();
      }
    } catch {
      lockLandscape();
    }
  }

  private toggleFullscreenLandscape(): void {
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void> | void;
    };
    const inFs = Boolean(document.fullscreenElement || doc.webkitFullscreenElement);
    if (inFs) {
      try {
        (screen.orientation as ScreenOrientation & { unlock?: () => void })?.unlock?.();
        const ex = document.exitFullscreen?.() ?? doc.webkitExitFullscreen?.();
        if (ex && typeof (ex as Promise<void>).catch === 'function') {
          (ex as Promise<void>).catch(() => {});
        }
      } catch {
        // Ignore
      }
    } else {
      this.requestMobileLandscapeFullscreen();
    }
  }

  private tryStartNewRun(withVr: boolean): void {
    this.sound.unlock();
    const cleanName = (this.teamName.trim() || 'ALPHA').slice(0, 16);
    this.teamName = cleanName;
    this.editingField = null;

    if (withVr) {
      void this.enterWebXrSession();
      return;
    }

    if (this.mobileUi) {
      this.requestMobileLandscapeFullscreen();
    }

    if (this.mode === 'coop-peer') {
      if (this.peerRoom.role === 'none') {
        this.peerStatus = 'Click HOST ROOM or JOIN ROOM first!';
        return;
      }
      if (this.peerRoom.role === 'guest') {
        this.peerStatus = 'Connected! Waiting for Host to launch match...';
        return;
      }
      // Host with no client connected yet: the game must NOT start solo
      if (!this.peerRoom.connected) {
        this.peerStatus = 'Waiting for Player 2 to connect before starting...';
        return;
      }
    }

    this.currentLevel = 1;
    this.levelsCleared = 0;
    this.totalRunTimeMs = 0;
    // BLINK from the sky-sphere hub into the awakening sector
    this.startBlink(() => {
      this.launchAuthoritativeLevel(1);
    });
  }

  private launchAuthoritativeLevel(level: number): void {
    // Online co-op can only be launched by a connected host — a guest (or a
    // host whose client never connected / disconnected) must never start
    // the game on their own.
    if (this.mode === 'coop-peer') {
      if (this.peerRoom.role !== 'host') return;
      if (!this.peerRoom.connected) {
        this.peerStatus = 'Waiting for Player 2 to connect before starting...';
        return;
      }
    }
    const seed = ((Date.now() ^ (level * 0x9e3779b1)) >>> 0) || 1;
    if (this.mode === 'coop-peer' && this.peerRoom.role === 'host') {
      this.peerRoom.send({
        type: 'start-level',
        level,
        seed,
        teamName: this.teamName,
      });
    }
    this.startLevel(level, seed, 0);
  }

  private returnToMenuForTeamEntry(): void {
    this.sound.stopAmbientDrone();
    this.sound.stopRelaxingEscapeMusic();
    this.tvNetwork?.disposeSpeech();
    this.storyCinematic.skip();
    this.input.releasePointerLock();
    this.input.allowPointerLock = false;
    this.input.allowGameplayLook = false;
    this.ui.hud.classList.add('hidden');
    this.ui.terrorVignette.style.opacity = '0';
    this.editingField = null;
    this.vrUi.setScreen('main');

    // BLINK back to the sky-sphere hub UI
    this.startBlink(() => {
      this.phase = 'menu';
      this.vrUi.group.visible = true;
      this.vrUiNeedsReposition = true;
      this.syncMobileVisibility();
    });

    if (this.mode === 'coop-peer' && this.peerRoom.role === 'host') {
      this.peerRoom.send({ type: 'return-menu' });
    }
  }

  private stopGameToMenu(): void {
    if (this.mode === 'coop-peer') {
      this.peerRoom.disconnect();
    }
    this.returnToMenuForTeamEntry();
  }

  private pauseGame(): void {
    if (
      this.phase !== 'playing' &&
      this.phase !== 'waking' &&
      this.phase !== 'escaping'
    ) {
      return;
    }
    this.phase = 'paused';
    this.editingField = null;
    this.input.allowPointerLock = false;
    this.input.allowGameplayLook = false;
    this.input.releasePointerLock();
    this.vrUi.group.visible = true;
    this.vrUiNeedsReposition = true;
    this.ui.hud.classList.add('hidden');
    this.syncMobileVisibility();
  }

  private resumeGame(): void {
    this.vrUi.group.visible = false;
    this.editingField = null;
    this.input.allowGameplayLook = !this.inXr;
    this.input.allowPointerLock = !this.mobileUi && !this.inXr;
    this.ui.hud.classList.toggle('hidden', this.inXr);
    this.phase = this.boardedBoat || this.harbor?.root.visible ? 'escaping' : 'playing';
    this.syncMobileVisibility();
  }

  private buildSceneEntities(level: number, seed?: number, localIdx = 0): void {
    this.localPlayerIndex = localIdx;
    while (this.scene.children.length > 0) {
      this.scene.remove(this.scene.children[0]);
    }

    this.scene.background = new THREE.Color(this.theme.backgroundColor);
    this.scene.fog = new THREE.FogExp2(
      this.theme.fogColor,
      this.getBrightnessConfig().fogDensity
    );

    this.layout = generateLabLayout(
      level,
      seed,
      this.theme.roomLabels,
      this.theme.podRoomLabel
    );
    const isSolo = this.mode === 'solo';
    this.world = buildLabWorld(this.layout, isSolo, this.theme);
    this.scene.add(this.world.root);

    // ---- STORY MODE: memory-trigger TV network mounted inside the world ----
    this.tvNetwork = buildTvNetwork(
      this.layout,
      this.theme,
      this.layout.seed,
      this.memoryTotal,
      {
        staticBlip: (volume) => this.sound.playTvStatic(volume),
        memoryChime: () => this.sound.playMemoryChime(),
      }
    );
    this.world.root.add(this.tvNetwork.group);
    this.lastMemoryCount = -1;

    this.harbor = buildEscapeHarbor(
      this.layout.exitPosition,
      this.layout.exitFacingRotY,
      this.layout.seed,
      this.layout.gridSize * this.layout.cellSize
    );
    this.harbor.setVisible(false);
    this.scene.add(this.harbor.root);

    this.monster = new SpecimenController(this.layout, CONSTANT_DIFFICULTY);
    this.sound.bindSpecimenAudio(this.monster.audio);
    this.scene.add(this.monster.group);
    this.scene.add(this.monster.fovMesh);

    this.players = [];
    const p1 = new PlayerAvatar(
      0,
      this.layout.podPositions[0].x,
      this.layout.podPositions[0].z + 0.85,
      this.watchRenderer.texture,
      localIdx !== 0
    );
    p1.yaw = Math.PI;
    p1.watchRaised = false;
    this.scene.add(p1.rig);
    this.scene.add(p1.bodyGroup);
    this.players.push(p1);

    if (!isSolo) {
      const isSplit = this.mode === 'coop-split';
      const p2 = new PlayerAvatar(
        1,
        this.layout.podPositions[1].x,
        this.layout.podPositions[1].z + 0.85,
        this.watchRenderer.texture,
        localIdx !== 1 && !isSplit
      );
      p2.yaw = Math.PI;
      p2.watchRaised = false;
      if (isSplit) {
        p1.setOwnBodyVisible(true);
        p2.setOwnBodyVisible(true);
      }
      this.scene.add(p2.rig);
      this.scene.add(p2.bodyGroup);
      this.players.push(p2);
    }

    // ---- SKY-SPHERE UI HUB objects (persist across level rebuilds) ----
    this.scene.add(this.hub.group);
    this.scene.add(this.headingPlate.mesh);
    this.scene.add(this.storyCinematic.mesh);
    this.headingPlate.draw(
      'NIGERO',
      `${this.theme.name} // ${this.theme.tagline}`,
      `#${this.theme.cryoGlow.toString(16).padStart(6, '0')}`
    );
    this.hub.setAccent(this.theme.cryoGlow);

    // Unified 3D Spatial UI lives in the scene for BOTH WebXR & Non-VR
    this.scene.add(this.vrUi.group);
    this.scene.add(this.vrUi.hudPromptMesh);

    const localPlayer = this.players[this.localPlayerIndex];
    if (this.inXr && localPlayer) {
      this.vrHands.attachToRig(
        this.renderer.xr,
        localPlayer.rig,
        localPlayer.wristWatchGroup
      );
    }
    this.updateCameraAspects();
    this.applyBrightnessSetting();
  }

  private startLevel(level: number, seed?: number, localIdx = 0): void {
    this.sound.stopRelaxingEscapeMusic();
    this.vrUi.group.visible = false;
    this.vrUi.setScreen('main');
    this.editingField = null;
    this.input.allowGameplayLook = !this.inXr;
    this.input.allowPointerLock = !this.mobileUi && !this.inXr;
    this.ui.hud.classList.toggle('hidden', this.inXr);
    this.currentSeed = seed ?? 1;
    this.buildSceneEntities(level, seed, localIdx);

    this.hasKey = false;
    this.exitDiscovered = false;
    this.authProgress = 0;
    this.reviveProgress = [0, 0];
    this.boardedBoat = false;
    this.boatSailTimer = 0;
    this.doorCloseProgress = 0;
    this.pendingEscapeReveal = false;
    this.levelElapsedSec = 0;
    this.levelTimeRemaining = CONSTANT_DIFFICULTY.levelDurationSec;
    this.wakeTimer = 1.9;
    this.phase = 'waking';
    this.syncMobileVisibility();

    // Start level behind smooth black dimming curtain so model/pods fade in cleanly
    this.fadeOpacity = 1.0;
    this.fadeTarget = 0.0;
    this.fadeHoldTimer = 0.35;
    for (const p of this.players) {
      p.setFadeOpacity(1.0);
    }

    this.setupHudLayout();
    this.sound.unlock();
    this.sound.resetMusicEncounterState();
    this.sound.startAmbientDrone();
    this.sound.playPodWake();

    // STORY MODE: awakening beats play as memory flashes; the objective
    // briefing waits until the cinematic finishes (or is skipped).
    const accent = `#${this.theme.cryoGlow.toString(16).padStart(6, '0')}`;
    this.storyCinematic.start(INTRO_BEATS, accent, () => {
      this.showToast(
        `SECTOR ${String(level).padStart(2, '0')} — FIND THE BIO-KEY & ESCAPE BEFORE 08:00`,
        4.0
      );
    });
  }

  private setupHudLayout(): void {
    const isSplit = this.mode === 'coop-split' && !this.inXr;
    this.ui.hudTeam.textContent = this.teamName;
    this.ui.hudLevel.textContent = String(this.currentLevel).padStart(2, '0');
    this.ui.objKey.classList.remove('done');
    this.ui.objKeyText.textContent = 'SEARCH SHELVES FOR BIO-KEY';
    this.ui.objExit.classList.remove('done');
    this.ui.objExitText.textContent = 'EXIT DOOR: UNDISCOVERED';
    this.ui.objMemory.classList.remove('done');
    this.ui.objMemoryText.textContent = `MEMORY FRAGMENTS: 0/${this.memoryTotal}`;
    this.ui.objMonsterEnraged.classList.add('hidden');
    this.ui.terrorVignette.style.opacity = '0';

    this.ui.splitDivider.classList.toggle('hidden', !isSplit);
    this.ui.p2Hud.classList.toggle('hidden', !isSplit);
    this.ui.crosshairP1.classList.toggle('split-left', isSplit);
    this.ui.crosshairP2.classList.toggle('hidden', !isSplit);
    this.ui.crosshairP2.classList.toggle('split-right', isSplit);

    this.ui.p1Hud.classList.toggle('split-half', isSplit);

    const p1Badge = document.getElementById('p1-badge')!;
    if (isSplit) {
      p1Badge.textContent = 'P1 (WASD)';
      document.getElementById('p2-badge')!.textContent = 'P2 (ARROWS)';
    } else if (this.mode === 'coop-peer') {
      p1Badge.textContent =
        this.localPlayerIndex === 0 ? 'P1 (HOST)' : 'P2 (ONLINE)';
    } else {
      p1Badge.textContent = this.mode === 'solo' ? 'SOLO' : 'P1 + AI';
    }
  }

  private syncMobileVisibility(): void {
    const playing =
      !this.inXr &&
      this.mobileUi &&
      (this.phase === 'playing' ||
        this.phase === 'waking' ||
        this.phase === 'escaping') &&
      this.mode !== 'coop-split';
    this.ui.mobileControls.classList.toggle('hidden', !playing);
    document.body.classList.toggle('mobile-ui-active', playing);
    this.ui.touchRightStickZone.classList.toggle('hidden', !playing);
  }

  /** Drives the memory-trigger TV network + keeps the HUD fragment counter in sync. */
  private updateTvNetwork(dt: number, nowMs: number): void {
    if (!this.tvNetwork) return;
    const localP = this.players[this.localPlayerIndex];
    if (!localP) return;
    this.tvNetwork.update(dt, nowMs, { x: localP.x, z: localP.z });

    const count = this.tvNetwork.collectedCount;
    if (count !== this.lastMemoryCount) {
      const first = this.lastMemoryCount < 0;
      this.lastMemoryCount = count;
      this.ui.objMemoryText.textContent = `MEMORY FRAGMENTS: ${count}/${this.memoryTotal}`;
      if (count > 0) {
        this.ui.objMemory.classList.add('done');
      }
      if (!first) {
        if (count >= this.memoryTotal) {
          this.broadcastToast(FINAL_REVELATION, 6.0);
        } else {
          this.broadcastToast(
            `MEMORY FRAGMENT RECOVERED — ${count}/${this.memoryTotal}. The facility remembers you.`,
            3.2
          );
        }
      }
    }
  }

  /** Blink (quick black-out) then run a spatial swap — hub <-> sector transitions. */
  private startBlink(action: () => void): void {
    this.pendingBlink = action;
    this.fadeTarget = 1.0;
    this.fadeHoldTimer = 0;
  }

  /**
   * LOCATION SETTING: cycles the facility sector. Gameplay & layout logic are
   * untouched — the entire scene re-skins procedurally (textures, shaders,
   * lighting, room meanings, prop families) and the sector re-renders.
   */
  private applyLocationChange(): void {
    this.themeId = cycleThemeId(this.themeId);
    saveThemeId(this.themeId);
    this.theme = getThemeById(this.themeId);
    this.sound.playLocationShift();

    const wasMidRun = this.phase !== 'menu';
    const level = this.currentLevel;
    const seed = this.currentSeed;
    const localIdx = this.localPlayerIndex;

    this.startBlink(() => {
      if (wasMidRun) {
        // Re-render the active sector with the new theme (fresh sector state)
        this.startLevel(level, seed, localIdx);
      } else {
        this.buildSceneEntities(1, undefined, localIdx);
        this.vrUiNeedsReposition = true;
        this.vrUi.render(this.phase, this.buildSpatialUiState());
      }
      this.applyBrightnessSetting();
      this.showToast(
        `LOCATION SHIFTED — ${this.theme.name} // ${this.theme.tagline}`,
        3.4
      );
    });
  }

  private showToast(msg: string, duration = 3.2): void {
    this.ui.toast.textContent = msg;
    this.ui.toast.classList.remove('hidden');
    this.toastTimer = duration;
  }

  private updateCameraAspects(): void {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    const isSplit =
      this.mode === 'coop-split' && !this.inXr && !this.isUiPhase();
    const aspect = isSplit ? w / 2 / h : w / h;
    // Portrait phones get a wider vertical FOV so FP hands & UI stay framed
    const fov = aspect < 0.7 ? 88 : aspect < 1.1 ? 80 : 72;
    for (const p of this.players) {
      p.camera.aspect = aspect;
      p.camera.fov = fov;
      p.camera.updateProjectionMatrix();
    }
  }

  private handleResize = (): void => {
    this.applyPixelRatio();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.updateCameraAspects();
    if (this.isUiPhase()) {
      this.vrUiNeedsReposition = true;
    }
  };

  private getExitPadPositions(): [Vec2, Vec2] {
    const rot = this.layout.exitFacingRotY;
    const toWorld = (lx: number, lz: number): Vec2 => ({
      x: this.layout.exitPosition.x + lx * Math.cos(rot) + lz * Math.sin(rot),
      z: this.layout.exitPosition.z - lx * Math.sin(rot) + lz * Math.cos(rot),
    });
    if (this.mode === 'solo') {
      const centerPad = toWorld(-0.9, 1.0);
      return [centerPad, centerPad];
    }
    return [toWorld(-1.3, 1.0), toWorld(1.3, 1.0)];
  }

  private startEscapeFadeTransition(): void {
    if (this.phase === 'escaping') return;
    this.phase = 'escaping';
    this.pendingEscapeReveal = true;
    this.fadeTarget = 1.0;
    this.fadeHoldTimer = 0;
  }

  private beginEscapeHarborSequence(): void {
    this.phase = 'escaping';
    this.boardedBoat = false;
    this.boatSailTimer = 0;
    this.doorCloseProgress = 0;

    this.world.openExitDoorway();
    this.harbor.setVisible(true);
    this.harbor.resetBoat();

    // Clear coastal view with no sky-clipping fog
    this.scene.fog = new THREE.FogExp2(0x0b1c2a, 0.0022);

    this.monster.state = 'COOLDOWN';
    this.monster.screamTimer = 0;

    this.sound.stopAmbientDrone();
    this.sound.startRelaxingEscapeMusic();
    this.ui.terrorVignette.style.opacity = '0';

    this.broadcastToast(
      'EXIT AIRLOCK OPEN! CLIMB THE STAIRS TO THE BOAT!',
      5.0
    );
  }

  private handleNetMessage(msg: NetMessage): void {
    if (msg.type === 'start-level') {
      this.sound.unlock();
      this.mode = 'coop-peer';
      this.teamName = msg.teamName;
      this.currentLevel = msg.level;
      this.startLevel(msg.level, msg.seed, 1);
      return;
    }

    if (msg.type === 'return-menu') {
      this.returnToMenuForTeamEntry();
      return;
    }

    if (msg.type === 'toast') {
      this.showToast(msg.msg, msg.duration ?? 2.5);
      return;
    }

    if (msg.type === 'sound') {
      if (msg.event === 'detect') {
        this.sound.notifySpecimenFound(performance.now());
        this.monster?.audio.playScream(msg.prox ?? 0.85, this.monster?.enraged);
        this.cameraShake = Math.max(this.cameraShake, 0.42);
      } else if (msg.event === 'hit') {
        this.monster?.audio.playAttackHit();
        this.cameraShake = 0.85;
      } else if (msg.event === 'revive') {
        this.sound.playReviveSuccess();
      } else if (msg.event === 'key') {
        this.sound.playKeyPickupAndLevelUp();
      } else if (msg.event === 'exit') {
        this.sound.playExitDiscovered();
      } else if (msg.event === 'shelf') {
        this.sound.playShelfOpen(false);
      } else if (msg.event === 'victory') {
        this.sound.playVictory();
      }
      return;
    }

    if (msg.type === 'level-complete') {
      this.teamName = msg.teamName;
      this.currentLevel = msg.level;
      this.levelsCleared = msg.levelsCleared;
      this.totalRunTimeMs = msg.totalRunTimeMs;
      this.showLevelCompleteModal(msg.levelMs);
      return;
    }

    if (msg.type === 'game-over') {
      this.showGameOverModal(msg.title, msg.reason);
      return;
    }

    // Host receiving Guest (P2) input/position
    if (this.peerRoom.role === 'host' && this.players[1]) {
      const p2 = this.players[1];
      if (msg.type === 'guest-state') {
        if (p2.hidingSpotId === null && p2.alive && !p2.downed && !this.boardedBoat) {
          p2.setRemoteTargetPose(msg.x, msg.z, msg.yaw, msg.pitch, msg.lHand, msg.rHand);
        } else if (p2.hidingSpotId !== null) {
          p2.setRemoteTargetPose(p2.x, p2.z, msg.yaw, msg.pitch, msg.lHand, msg.rHand);
        }
        p2.scanningExit = msg.scanningExit;
        for (const c of msg.discoveredCells) p2.discoveredCells.add(c);
        this.guestRevivingMate = msg.revivingMate;
      } else if (msg.type === 'guest-interact') {
        this.handlePlayerContextInteract(p2);
      }
      return;
    }

    // Guest receiving Host authoritative snapshot
    if (this.peerRoom.role === 'guest' && msg.type === 'snapshot') {
      if (!this.layout || this.players.length < 2) return;
      this.levelTimeRemaining = msg.levelTimeRemaining;
      this.levelElapsedSec = msg.levelElapsedSec;

      if (msg.hasKey && !this.hasKey) {
        this.hasKey = true;
        this.ui.objKey.classList.add('done');
        this.ui.objKeyText.textContent = 'BIO-KEY ACQUIRED — REACH EXIT AIRLOCK!';
        this.ui.objMonsterEnraged.classList.remove('hidden');
      }

      if (msg.exitDiscovered && !this.exitDiscovered) {
        this.exitDiscovered = true;
        this.ui.objExit.classList.add('done');
        this.ui.objExitText.textContent = 'EXIT DOOR LOCATED — CHECK WRIST WATCH';
      }

      this.authProgress = msg.authProgress;
      if (msg.escaping && this.phase !== 'escaping') {
        this.startEscapeFadeTransition();
      }
      if (msg.boardedBoat && !this.boardedBoat) {
        this.boardedBoat = true;
        this.world.closeExitDoorway();
      }

      if (!this.boardedBoat) {
        const doorSlide = this.phase === 'escaping' ? 1.35 : this.authProgress * 0.9;
        this.world.exitLeftDoor.position.x = -0.69 - doorSlide;
        this.world.exitRightDoor.position.x = 0.69 + doorSlide;
      }

      // Smooth 6DoF Semi-Body sync for P1 remote avatar
      const p1 = this.players[0];
      p1.setRemoteTargetPose(
        msg.p1.x,
        msg.p1.z,
        msg.p1.yaw,
        msg.p1.pitch,
        msg.p1.lHand,
        msg.p1.rHand
      );
      p1.alive = msg.p1.alive;
      p1.downed = msg.p1.downed;
      p1.bleedTimer = msg.p1.bleedTimer;
      p1.hidingSpotId = msg.p1.hidingSpotId;
      p1.scanningExit = msg.p1.scanningExit;
      for (const c of msg.p1.discoveredCells) p1.discoveredCells.add(c);

      // Sync P2 authoritative status
      const p2 = this.players[1];
      p2.alive = msg.p2State.alive;
      p2.downed = msg.p2State.downed;
      p2.bleedTimer = msg.p2State.bleedTimer;
      p2.invulnTimer = msg.p2State.invulnTimer;
      if (msg.p2State.hidingSpotId !== p2.hidingSpotId) {
        p2.hidingSpotId = msg.p2State.hidingSpotId;
        if (p2.hidingSpotId !== null) {
          const spot = this.layout.hidingSpots.find(
            (h) => h.id === p2.hidingSpotId
          );
          if (spot) {
            const slot = getCabinSlotWorldPos(spot, p2.index);
            p2.x = slot.x;
            p2.z = slot.z;
            p2.yaw = spot.rotY + Math.PI;
          }
        } else {
          const spot = this.layout.hidingSpots.find(
            (h) => dist2D(p2.x, p2.z, h.x, h.z) < 1.3
          );
          if (spot) {
            const out = getCabinExitWorldPos(spot, p2.index);
            p2.x = out.x;
            p2.z = out.z;
          }
        }
      }

      for (const sRemote of msg.shelves) {
        const s = this.layout.shelves.find((x) => x.id === sRemote.id);
        if (s) {
          s.opened = sRemote.opened;
          s.keyTaken = sRemote.keyTaken;
          const vis = this.world.shelves.get(s.id);
          if (vis && s.opened) {
            (vis.statusLight.material as THREE.MeshBasicMaterial).color.setHex(
              s.hasKey ? 0xffd166 : 0x576574
            );
          }
        }
      }
      for (const hRemote of msg.hidingSpots) {
        const h = this.layout.hidingSpots.find((x) => x.id === hRemote.id);
        if (h) h.occupants = [...hRemote.occupants];
      }

      this.monster.syncRemoteState(0.05, msg.monster);
    }
  }

  private buildSpatialUiState(): SpatialUiState {
    return {
      teamName: this.teamName,
      mode: this.mode,
      turnMode: this.turnMode,
      brightness: this.brightness,
      mobileUi: this.mobileUi,
      xrSupported: this.xrSupported,
      inXr: this.inXr,
      editingField: this.editingField,
      peerRole: this.peerRoom.role,
      peerRoomCode: this.peerRoom.roomCode,
      peerInputCode: this.peerInputCode,
      peerStatus: this.peerStatus,
      peerConnected: this.peerRoom.connected,
      level: this.currentLevel,
      levelsCleared: this.levelsCleared,
      lastLevelMs: this.lastLevelMs,
      totalRunMs: this.totalRunTimeMs,
      goTitle: this.lastGoTitle,
      goReason: this.lastGoReason,
      leaderboard: loadLeaderboard(),
      locationName: this.theme.name,
      locationTagline: this.theme.tagline,
      memoryCount: this.tvNetwork?.collectedCount ?? 0,
      memoryTotal: this.memoryTotal,
    };
  }

  private tick = (nowMs: number): void => {
    const rawFrameMs = Math.min(
      250,
      Math.max(0.5, nowMs - this.lastClockTime)
    );
    const dt = Math.min(0.05, Math.max(0.001, rawFrameMs / 1000));
    this.lastClockTime = nowMs;
    this.adaptResolution(rawFrameMs, nowMs);

    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) {
        this.ui.toast.classList.add('hidden');
      }
    }

    // Update seamless 3D black dimming curtain & post-door reveal transition
    if (this.fadeHoldTimer > 0) {
      this.fadeHoldTimer = Math.max(0, this.fadeHoldTimer - dt);
    } else if (this.fadeOpacity !== this.fadeTarget) {
      const rate = this.fadeTarget > this.fadeOpacity ? 3.4 : 1.5;
      if (this.fadeTarget > this.fadeOpacity) {
        this.fadeOpacity = Math.min(this.fadeTarget, this.fadeOpacity + dt * rate);
      } else {
        this.fadeOpacity = Math.max(this.fadeTarget, this.fadeOpacity - dt * rate);
      }
    }
    // BLINK TRANSITION: at full black, swap space (hub <-> sector) then fade in
    if (this.pendingBlink && this.fadeOpacity >= 0.99) {
      const action = this.pendingBlink;
      this.pendingBlink = null;
      action();
      this.fadeHoldTimer = 0.06;
      this.fadeTarget = 0.0;
    }
    if (this.pendingEscapeReveal && this.fadeOpacity >= 0.99) {
      this.beginEscapeHarborSequence();
      this.pendingEscapeReveal = false;
      this.fadeHoldTimer = 0.25;
      this.fadeTarget = 0.0;
    }
    for (const p of this.players) {
      p.setFadeOpacity(this.fadeOpacity);
    }

    // ---- STORY CINEMATIC: memory-loss awakening beats (all modes) ----
    if (this.storyCinematic.isActive) {
      this.storyCinematic.update(dt);
      const cineP = this.players[this.localPlayerIndex];
      if (cineP) {
        cineP.camera.updateWorldMatrix(true, false);
        const camPos = new THREE.Vector3().setFromMatrixPosition(
          cineP.camera.matrixWorld
        );
        const fwd = new THREE.Vector3(0, 0, -1)
          .applyQuaternion(cineP.camera.getWorldQuaternion(new THREE.Quaternion()))
          .normalize();
        this.storyCinematic.mesh.position
          .copy(camPos)
          .addScaledVector(fwd, 1.5);
        this.storyCinematic.mesh.position.y -= 0.42;
        this.storyCinematic.mesh.lookAt(camPos);
      }
    }

    let vrSnap: ReturnType<VrHandsController['poll']> | null = null;
    if (this.inXr) {
      vrSnap = this.vrHands.poll(this.renderer.xr, dt);
      this.vrLastRayOrigin = vrSnap.rayOrigin;
      this.vrLastRayDir = vrSnap.rayDirection;

      if (vrSnap.pauseJustPressed) {
        if (
          this.phase === 'playing' ||
          this.phase === 'waking' ||
          this.phase === 'escaping'
        ) {
          this.pauseGame();
        } else if (this.phase === 'paused') {
          this.resumeGame();
        }
      }
    }

    if (this.isUiPhase()) {
      const localP = this.players[this.localPlayerIndex];

      // ---- RESPONSIVE UI: adapt the spatial UI grid to the live screen ----
      this.vrUi.setViewportAspect(
        window.innerWidth / Math.max(1, window.innerHeight)
      );

      // ---- SKY-SPHERE HUB: the world dissolves into the star-field deck ----
      this.hub.setVisible(true);
      this.headingPlate.setVisible(true);
      if (this.world) this.world.root.visible = false;
      if (this.monster) {
        this.monster.group.visible = false;
        this.monster.fovMesh.visible = false;
      }
      if (this.harbor) this.harbor.root.visible = false;
      this.scene.background = this.bgColorBlack;
      this.scene.fog = null;

      if (localP) {
        if (vrSnap) {
          localP.yaw += vrSnap.turnDeltaYaw;
        }
        localP.updateVisuals(dt, this.layout, this.inXr, false);
        if (!this.inXr) {
          localP.fpLeftHand.root.visible = false;
          localP.fpRightHand.root.visible = false;
        }
        if (this.vrUiNeedsReposition) {
          // Level the view on menu / end screens so the hub frames cleanly
          // (pause keeps the player's current aim).
          if (this.phase !== 'paused') {
            localP.pitch = 0;
            // updateVisuals above already applied the OLD pitch to the
            // camera; refresh it now or the panel anchors along the stale
            // death-cam direction and floats high once the view levels.
            if (!this.inXr) {
              localP.camera.rotation.set(0, localP.yaw, 0);
              localP.camera.updateMatrixWorld(true);
            }
          }
          // Anchor the UI exactly in the current view + heading plate above it
          this.vrUi.anchorInHub(localP.camera);
          this.headingPlate.mesh.position
            .copy(this.vrUi.group.position)
            .add(
              new THREE.Vector3(0, this.vrUi.headingOffsetY, 0).applyQuaternion(
                this.vrUi.group.quaternion
              )
            );
          this.headingPlate.mesh.quaternion.copy(this.vrUi.group.quaternion);
          this.headingPlate.mesh.scale.setScalar(
            this.vrUi.isPortrait ? 0.74 : 1
          );
          this.vrUiNeedsReposition = false;
        }
        this.hub.update(dt, nowMs, localP.x, localP.z);
      }

      this.vrUi.group.visible = true;
      this.vrUi.hudPromptMesh.visible = false;
      if (this.inXr) this.vrHands.setWatchVisible(false);

      this.vrUi.render(this.phase, this.buildSpatialUiState());
      this.vrUi.update(dt);

      if (this.inXr && vrSnap) {
        const hit = this.vrUi.updateRaycast(vrSnap.rayOrigin, vrSnap.rayDirection);
        this.vrHands.updateLaserFeedback(hit.hitDistance);
        if (vrSnap.interactJustPressed && hit.hoveredButtonId) {
          this.handleVrUiButtonClick(hit.hoveredButtonId);
        }
      }
    } else if (this.phase === 'waking') {
      this.hub.setVisible(false);
      this.headingPlate.setVisible(false);
      if (this.world) this.world.root.visible = true;
      if (this.monster) {
        this.monster.group.visible = true;
        this.monster.fovMesh.visible = true;
      }
      this.scene.background = this.bgColorTheme.setHex(
        this.theme.backgroundColor
      );
      const wakeFog = this.getSceneFog();
      wakeFog.color.setHex(this.theme.fogColor);
      wakeFog.density = this.getBrightnessConfig().fogDensity;
      this.scene.fog = wakeFog;

      this.vrUi.group.visible = false;
      this.vrUi.hudPromptMesh.visible = false;
      if (this.inXr) this.vrHands.setWatchVisible(true);

      this.wakeTimer -= dt;
      const openAmt = 1 - Math.max(0, this.wakeTimer / 1.9);
      for (const door of this.world.cryoPodDoors) {
        door.position.y = 1.48 + openAmt * 1.4;
        door.rotation.y = openAmt * 0.9;
      }
      // Players can move/look from the very first frame — no frozen wake-up
      this.updateWakingMovement(dt, vrSnap);
      for (const p of this.players) {
        p.updateVisuals(dt, this.layout, this.inXr, false);
      }
      this.world.animateProps(dt, nowMs);
      this.updateLightsAndAtmosphere(nowMs);
      this.updateTvNetwork(dt, nowMs);
      if (this.wakeTimer <= 0) {
        this.phase = 'playing';
      }
    } else if (this.phase === 'playing' || this.phase === 'escaping') {
      this.hub.setVisible(false);
      this.headingPlate.setVisible(false);
      if (this.world) this.world.root.visible = true;
      if (this.monster) {
        this.monster.group.visible = true;
        this.monster.fovMesh.visible = true;
      }
      if (this.phase === 'playing') {
        this.scene.background = this.bgColorTheme.setHex(
          this.theme.backgroundColor
        );
        const playFog = this.getSceneFog();
        playFog.color.setHex(this.theme.fogColor);
        playFog.density = this.getBrightnessConfig().fogDensity;
        this.scene.fog = playFog;
      }
      this.vrUi.group.visible = false;
      if (this.inXr) {
        this.vrHands.setWatchVisible(true);
        this.vrHands.updateLaserFeedback(null);
      }
      this.world.animateProps(dt, nowMs);
      this.updateTvNetwork(dt, nowMs);

      if (this.phase === 'escaping' && !this.pendingEscapeReveal) {
        this.harbor.root.visible = true;
        const localP = this.players[this.localPlayerIndex];
        if (localP) {
          this.harbor.skyMesh.position.set(localP.x, 0, localP.z);
        }
        this.harbor.update(dt, nowMs, this.boardedBoat, this.boardedBoat);
      }

      if (this.mode === 'coop-peer' && this.peerRoom.role === 'guest') {
        this.updateGuestGameplay(dt, nowMs, vrSnap);
      } else {
        this.updateGameplay(dt, nowMs, vrSnap);
      }
    }

    this.sound.updateMusicState(
      this.phase,
      this.monster?.state ?? 'PATROL',
      nowMs
    );
    this.updateCabinRings();
    this.renderFrame();
    this.updatePerfOverlay(nowMs);
    this.input.endFrame();
  };

  private handleVrUiButtonClick(btnId: string): void {
    this.sound.unlock();
    const localP = this.players[this.localPlayerIndex];
    localP?.triggerRightHandAction();

    if (btnId === 'ui-edit-team') {
      this.editingField = this.editingField === 'team' ? null : 'team';
      return;
    }
    if (btnId === 'ui-edit-room') {
      this.editingField = this.editingField === 'room' ? null : 'room';
      return;
    }
    if (btnId.startsWith('kbd-')) {
      const key = btnId.slice(4);
      if (key === 'DONE') {
        this.editingField = null;
      } else if (key === 'BACK') {
        if (this.editingField === 'team') {
          this.teamName = this.teamName.slice(0, -1);
        } else if (this.editingField === 'room') {
          this.peerInputCode = this.peerInputCode.slice(0, -1);
        }
      } else if (key === 'SPACE') {
        if (this.editingField === 'team' && this.teamName.length < 16) {
          this.teamName += ' ';
        }
      } else {
        if (this.editingField === 'team' && this.teamName.length < 16) {
          this.teamName += key;
        } else if (
          this.editingField === 'room' &&
          key !== '-' &&
          this.peerInputCode.length < 8
        ) {
          this.peerInputCode += key;
        }
      }
      return;
    }

    if (btnId === 'ui-mode-coop-ai') {
      this.selectMode('coop-ai');
    } else if (btnId === 'ui-mode-coop-peer') {
      this.selectMode('coop-peer');
    } else if (btnId === 'ui-mode-coop-split') {
      this.selectMode('coop-split');
    } else if (btnId === 'ui-mode-solo') {
      this.selectMode('solo');
    } else if (btnId === 'ui-peer-host') {
      this.selectMode('coop-peer');
      const code = this.peerRoom.createRoom(this.teamName || 'ALPHA');
      this.peerInputCode = code;
      this.editingField = null;
    } else if (btnId === 'ui-peer-join') {
      this.selectMode('coop-peer');
      this.editingField = null;
      this.peerRoom.joinRoom(
        this.peerInputCode || this.peerRoom.roomCode,
        this.teamName || 'PLAYER 2'
      );
    } else if (btnId === 'ui-peer-copy') {
      const code = this.peerRoom.roomCode || this.peerInputCode;
      if (code) {
        const url = `${window.location.origin}${window.location.pathname}?room=${code}`;
        navigator.clipboard?.writeText(url).catch(() => {});
        this.peerStatus = `Copied invite link for Room ${code}!`;
        this.showToast(`Copied invite URL for Room ${code}`, 2.5);
      }
    } else if (btnId === 'vr-cycle-turn') {
      this.cycleTurnMode();
    } else if (btnId === 'ui-cycle-brightness') {
      this.cycleBrightness();
    } else if (btnId === 'ui-cycle-location') {
      this.applyLocationChange();
    } else if (btnId === 'ui-tutorial') {
      this.vrUi.setScreen('tutorial');
      this.vrUiNeedsReposition = true;
      this.vrUi.render(this.phase, this.buildSpatialUiState());
    } else if (btnId === 'ui-tutorial-back') {
      this.vrUi.setScreen('main');
      this.vrUiNeedsReposition = true;
      this.vrUi.render(this.phase, this.buildSpatialUiState());
    } else if (btnId === 'ui-toggle-mobile') {
      this.mobileUserOverridden = true;
      this.mobileUi = !this.mobileUi;
      this.syncMobileVisibility();
    } else if (btnId === 'ui-enter-vr') {
      this.tryStartNewRun(true);
    } else if (btnId === 'ui-clear-lb') {
      clearLeaderboard();
    } else if (btnId === 'vr-start') {
      this.tryStartNewRun(false);
    } else if (btnId === 'vr-resume') {
      this.resumeGame();
    } else if (btnId === 'vr-next-level') {
      this.currentLevel += 1;
      this.launchAuthoritativeLevel(this.currentLevel);
    } else if (btnId === 'vr-restart-level') {
      this.launchAuthoritativeLevel(this.currentLevel);
    } else if (btnId === 'vr-restart-game') {
      this.returnToMenuForTeamEntry();
    } else if (btnId === 'vr-stop-game') {
      this.stopGameToMenu();
    }
  }

  private pollXrInput(
    vrSnap: ReturnType<VrHandsController['poll']> | null
  ): Partial<PlayerInputState> | null {
    if (!this.inXr || !vrSnap) return null;
    return {
      moveForward: vrSnap.moveForward,
      moveRight: vrSnap.moveRight,
      lookDeltaYaw: vrSnap.turnDeltaYaw,
      interactHeld: vrSnap.interactHeld,
      interactJustPressed: vrSnap.interactJustPressed,
      reviveHeld: vrSnap.interactHeld,
    };
  }

  /**
   * Movement + look during the awakening phase, so players are never frozen
   * at spawn: local players poll input immediately (the monster/timer still
   * wait for 'playing'). Guests only move locally — host stays authoritative
   * for interactions, so guest-interact is not sent during waking.
   */
  private updateWakingMovement(
    dt: number,
    vrSnap: ReturnType<VrHandsController['poll']> | null
  ): void {
    const xrIn = this.pollXrInput(vrSnap);
    const mergeXr = (input: ReturnType<InputManager['pollPlayer1']>) => {
      if (!xrIn) return input;
      input.moveForward = xrIn.moveForward ?? input.moveForward;
      input.moveRight = xrIn.moveRight ?? input.moveRight;
      input.lookDeltaYaw = xrIn.lookDeltaYaw ?? input.lookDeltaYaw;
      input.lookDeltaPitch = xrIn.lookDeltaPitch ?? input.lookDeltaPitch;
      return input;
    };

    if (this.mode === 'coop-peer' && this.peerRoom.role === 'guest') {
      const p2 = this.players[1];
      if (!p2 || !p2.alive || p2.downed) return;
      const input = mergeXr(this.input.pollPlayer1(dt, false));
      if (input.interactJustPressed && this.storyCinematic.isActive) {
        this.storyCinematic.skip();
      }
      if (input.watchJustPressed) p2.watchRaised = !p2.watchRaised;
      p2.yaw += input.lookDeltaYaw;
      p2.pitch = Math.max(-1.2, Math.min(1.2, p2.pitch + input.lookDeltaPitch));
      if (p2.hidingSpotId === null) {
        p2.move(
          input.moveForward,
          input.moveRight,
          CONSTANT_DIFFICULTY.playerWalkSpeed,
          dt,
          this.layout,
          this.inXr
        );
      }
      return;
    }

    const isSplit = this.mode === 'coop-split' && !this.inXr;
    const p1 = this.players[0];
    if (p1) {
      const in1 = mergeXr(this.input.pollPlayer1(dt, isSplit));
      if (xrIn) {
        in1.interactJustPressed = xrIn.interactJustPressed ?? in1.interactJustPressed;
        in1.interactHeld = xrIn.interactHeld ?? in1.interactHeld;
        in1.reviveHeld = xrIn.reviveHeld ?? in1.reviveHeld;
      }
      this.applyPlayerInput(p1, in1, dt);
    }
    if (isSplit && this.players[1]) {
      const in2 = this.input.pollPlayer2(dt);
      this.applyPlayerInput(this.players[1], in2, dt);
    }
  }

  private updateEscapeMotion(dt: number, nowMs: number): void {
    if (this.pendingEscapeReveal) return;
    if (!this.boardedBoat) {
      // Hold airlock blast doors wide open while ascending stairs
      this.world.exitLeftDoor.position.x +=
        (-2.05 - this.world.exitLeftDoor.position.x) * Math.min(1, dt * 6);
      this.world.exitRightDoor.position.x +=
        (2.05 - this.world.exitRightDoor.position.x) * Math.min(1, dt * 6);

      // AI Partner climbs stairs & walks down pier toward boat cockpit
      if (this.mode === 'coop-ai' && this.players[1]) {
        const p2 = this.players[1];
        if (p2.alive && !p2.downed) {
          const dx = this.harbor.boatWorldPos.x - p2.x;
          const dz = this.harbor.boatWorldPos.z - p2.z;
          const d = Math.hypot(dx, dz);
          if (d > 0.65) {
            const spd = CONSTANT_DIFFICULTY.playerWalkSpeed * 1.1;
            p2.x += (dx / d) * spd * dt;
            p2.z += (dz / d) * spd * dt;
            p2.yaw = Math.atan2(-dx, -dz);
          }
        }
      }

      // Smoothly lift all escaping players up the staircase -> flat top deck -> pier -> boat cockpit
      for (const p of this.players) {
        const targetY = this.harbor.getElevationAt(p.x, p.z, nowMs);
        p.baseY += (targetY - p.baseY) * Math.min(1, dt * 16);
      }

      // Boat departs ONLY once EVERY living player has actually entered the
      // cockpit radius — one player aboard is never enough (dead players are
      // excluded so a survivor can still escape alone). In online co-op the
      // host detects this and broadcasts boardedBoat to the guest, which
      // stops both levels' timers together.
      const isHostAuthority =
        this.mode !== 'coop-peer' || this.peerRoom.role === 'host';
      const everyoneAboard =
        this.players.length > 0 &&
        this.players.every(
          (p) =>
            !p.alive ||
            dist2D(
              p.x,
              p.z,
              this.harbor.boatWorldPos.x,
              this.harbor.boatWorldPos.z
            ) < 2.35
        );
      if (everyoneAboard && isHostAuthority) {
        this.boardedBoat = true;
        this.world.closeExitDoorway();
        this.broadcastToast('SEALING STAIR HATCH — SETTING SAIL!', 3.2);
      }
    } else {
      // Close blast doors & hatch flush with the flat top of the submersed bunker
      this.doorCloseProgress = Math.min(1, this.doorCloseProgress + dt * 1.25);
      this.world.exitLeftDoor.position.x = -2.05 + this.doorCloseProgress * 1.35;
      this.world.exitRightDoor.position.x = 2.05 - this.doorCloseProgress * 1.35;

      // Seat every escaping player squarely inside the boat cockpit center as it bobs & sails!
      for (const p of this.players) {
        const seatPos = this.harbor.getBoatCenterWorld(p.index, nowMs);
        p.x += (seatPos.x - p.x) * Math.min(1, dt * 10);
        p.z += (seatPos.z - p.z) * Math.min(1, dt * 10);
        p.baseY = seatPos.y;
      }

      // End the level (and both timers) soon after boarding/sailing off —
      // the guest ends via the host's level-complete broadcast.
      this.boatSailTimer += dt;
      if (
        this.boatSailTimer >= 2.2 &&
        !(this.mode === 'coop-peer' && this.peerRoom.role === 'guest')
      ) {
        this.completeLevel();
      }
    }
  }

  private updateGuestGameplay(
    dt: number,
    nowMs: number,
    vrSnap: ReturnType<VrHandsController['poll']> | null
  ): void {
    this.ui.hudTimer.textContent = formatClockSec(this.levelTimeRemaining);
    this.ui.hudTimerBox.classList.toggle('urgent', this.levelTimeRemaining < 60);

    const p2 = this.players[1];
    if (!p2) return;

    const in2 = this.input.pollPlayer1(dt, false);
    const xrIn = this.pollXrInput(vrSnap);
    if (xrIn) {
      in2.moveForward = xrIn.moveForward ?? in2.moveForward;
      in2.moveRight = xrIn.moveRight ?? in2.moveRight;
      in2.lookDeltaYaw = xrIn.lookDeltaYaw ?? in2.lookDeltaYaw;
      in2.interactHeld = xrIn.interactHeld ?? in2.interactHeld;
      in2.interactJustPressed =
        xrIn.interactJustPressed ?? in2.interactJustPressed;
      in2.reviveHeld = xrIn.reviveHeld ?? in2.reviveHeld;
    }

    if (in2.interactJustPressed) {
      if (this.storyCinematic.isActive) {
        this.storyCinematic.skip();
      } else {
        p2.triggerRightHandAction();
      }
    }
    if (in2.watchJustPressed) p2.watchRaised = !p2.watchRaised;

    if (this.phase === 'escaping') {
      this.updateEscapeMotion(dt, nowMs);
    }

    if (p2.alive && !p2.downed && !this.boardedBoat) {
      p2.yaw += in2.lookDeltaYaw;
      p2.pitch = Math.max(-1.2, Math.min(1.2, p2.pitch + in2.lookDeltaPitch));
      if (p2.hidingSpotId === null) {
        p2.move(
          in2.moveForward,
          in2.moveRight,
          CONSTANT_DIFFICULTY.playerWalkSpeed,
          dt,
          this.layout,
          this.inXr
        );
      }
      const pads = this.getExitPadPositions();
      const nearPad =
        dist2D(p2.x, p2.z, pads[0].x, pads[0].z) < 1.85 ||
        dist2D(p2.x, p2.z, pads[1].x, pads[1].z) < 1.85;
      p2.scanningExit =
        this.phase === 'playing' && this.hasKey && nearPad && in2.interactHeld;

      if (in2.interactJustPressed && this.phase === 'playing') {
        this.peerRoom.send({ type: 'guest-interact' });
      }
    }

    for (const s of this.layout.shelves) {
      if (s.opened && s.openProgress < 1) {
        s.openProgress = Math.min(1, s.openProgress + dt * 3.5);
        const vis = this.world.shelves.get(s.id);
        if (vis) {
          vis.leftDoor.rotation.y = -s.openProgress * 1.9;
          vis.rightDoor.rotation.y = s.openProgress * 1.9;
        }
      }
      const vis = this.world.shelves.get(s.id);
      if (vis?.keyMesh) {
        vis.keyMesh.visible = s.opened && !s.keyTaken;
        vis.keyMesh.rotation.y += dt * 2.2;
      }
    }
    for (const h of this.layout.hidingSpots) {
      const vis = this.world.hidingSpots.get(h.id);
      if (vis) {
        // Cabin door: slightly ajar while occupied (view out), ALMOST CLOSED
        // when empty so the leaf never sticks into the corridor or clips the
        // exiting player.
        const targetAngle = h.occupants.length > 0 ? -0.14 : -0.06;
        vis.doorPivot.rotation.y +=
          (targetAngle - vis.doorPivot.rotation.y) * Math.min(1, dt * 8);
      }
    }

    this.cameraShake = Math.max(0, this.cameraShake - dt * 1.45);
    for (const p of this.players) {
      p.updateVisuals(
        dt,
        this.layout,
        this.inXr,
        p.index === 1 ? in2.interactHeld : false
      );
    }
    if (!this.inXr && this.cameraShake > 0.01 && p2.alive && !p2.downed) {
      const mag = this.cameraShake * 0.045;
      p2.camera.position.x += (Math.random() - 0.5) * mag;
      p2.camera.position.y += (Math.random() - 0.5) * mag;
    }

    this.renderThrottledWatch(dt, 1);

    this.updateLightsAndAtmosphere(nowMs);
    this.updatePlayerHudPanels();

    this.netSendTimer += dt;
    if (this.netSendTimer >= this.peerRoom.getSendIntervalSec()) {
      this.netSendTimer = 0;
      const p1 = this.players[0];
      const revivingMate =
        Boolean(p1?.downed && dist2D(p2.x, p2.z, p1.x, p1.z) < 2.35) &&
        (in2.reviveHeld || in2.interactHeld);
      const pose6 = this.inXr
        ? this.vrHands.getLocal6DofSnapshot(this.renderer.xr, p2.rig, p2.camera)
        : p2.getLocal6DofNetPose();
      this.peerRoom.send({
        type: 'guest-state',
        x: p2.x,
        z: p2.z,
        yaw: p2.yaw,
        pitch: pose6.pitch,
        lHand: pose6.lHand,
        rHand: pose6.rHand,
        scanningExit: p2.scanningExit,
        watchRaised: p2.watchRaised,
        discoveredCells: Array.from(p2.discoveredCells),
        revivingMate,
      });
    }
  }

  private renderThrottledWatch(dt: number, localIdx: number): void {
    this.watchTimer += dt;
    // Full-maze canvas radar redraw + texture upload — phones halve the rate.
    const interval = 0.066 * getPerfProfile().tvRedrawScale;
    if (this.watchTimer >= interval) {
      this.watchTimer = 0;
      const snaps = this.players.map((p) => p.snapshot());
      const localP = this.players[localIdx];
      if (this.inXr && localP && snaps[localIdx]) {
        const camDir = new THREE.Vector3();
        localP.camera.getWorldDirection(camDir);
        snaps[localIdx].yaw = Math.atan2(-camDir.x, -camDir.z);
      }
      this.watchRenderer.render(
        this.layout,
        snaps,
        this.exitDiscovered,
        this.hasKey,
        null,
        localIdx
      );
    }
  }

  private updateGameplay(
    dt: number,
    nowMs: number,
    vrSnap: ReturnType<VrHandsController['poll']> | null
  ): void {
    if (this.phase === 'playing') {
      this.levelElapsedSec += dt;
      this.levelTimeRemaining -= dt;
      this.ui.hudTimer.textContent = formatClockSec(this.levelTimeRemaining);
      this.ui.hudTimerBox.classList.toggle('urgent', this.levelTimeRemaining < 60);

      if (this.levelTimeRemaining <= 0) {
        this.triggerGameOver(
          '8:00 CONTAINMENT PURGE EXPIRED',
          'Facility incineration activated before your squad escaped.'
        );
        return;
      }
    }

    const isSplit = this.mode === 'coop-split' && !this.inXr;
    const xrIn = this.pollXrInput(vrSnap);

    const p1 = this.players[0];
    const in1 = this.input.pollPlayer1(dt, isSplit);
    if (xrIn) {
      in1.moveForward = xrIn.moveForward ?? in1.moveForward;
      in1.moveRight = xrIn.moveRight ?? in1.moveRight;
      in1.lookDeltaYaw = xrIn.lookDeltaYaw ?? in1.lookDeltaYaw;
      in1.interactHeld = xrIn.interactHeld ?? in1.interactHeld;
      in1.interactJustPressed =
        xrIn.interactJustPressed ?? in1.interactJustPressed;
      in1.reviveHeld = xrIn.reviveHeld ?? in1.reviveHeld;
    }
    if (!this.boardedBoat) {
      this.applyPlayerInput(p1, in1, dt);
    }

    let p2InteractHeld = false;
    if (this.players.length > 1) {
      const p2 = this.players[1];
      if (isSplit && !this.boardedBoat) {
        const in2 = this.input.pollPlayer2(dt);
        p2InteractHeld = in2.interactHeld;
        this.applyPlayerInput(p2, in2, dt);
      } else if (this.mode === 'coop-ai' && this.phase === 'playing') {
        const pads = this.getExitPadPositions();
        const aiReviving = this.aiPartner.update(
          dt,
          p2,
          p1,
          this.monster,
          this.layout,
          this.hasKey,
          this.exitDiscovered,
          pads[1]
        );
        if (aiReviving && p1.alive && p1.downed) {
          this.reviveProgress[1] += dt / CONSTANT_DIFFICULTY.reviveDurationSec;
          if (this.reviveProgress[1] >= 1) {
            p1.downed = false;
            p1.bleedTimer = CONSTANT_DIFFICULTY.bleedoutDurationSec;
            p1.invulnTimer = 2.5;
            this.reviveProgress[1] = 0;
            this.sound.playReviveSuccess();
            this.broadcastToast('P1 REVIVED BY AI PARTNER!', 2.2);
          }
        } else {
          this.reviveProgress[1] = 0;
        }
      } else if (this.mode === 'coop-peer' && this.phase === 'playing') {
        if (
          this.guestRevivingMate &&
          p1.alive &&
          p1.downed &&
          dist2D(p2.x, p2.z, p1.x, p1.z) < 2.35
        ) {
          this.reviveProgress[1] += dt / CONSTANT_DIFFICULTY.reviveDurationSec;
          if (this.reviveProgress[1] >= 1) {
            p1.downed = false;
            p1.bleedTimer = CONSTANT_DIFFICULTY.bleedoutDurationSec;
            p1.invulnTimer = 2.0;
            this.reviveProgress[1] = 0;
            this.sound.playReviveSuccess();
            this.peerRoom.send({ type: 'sound', event: 'revive' });
            this.broadcastToast('P1 REVIVED BY P2!', 2.2);
          }
        } else {
          this.reviveProgress[1] = 0;
        }
      }
    }

    if (this.phase === 'escaping') {
      this.updateEscapeMotion(dt, nowMs);
    }

    if (this.phase === 'playing') {
      for (const p of this.players) {
        if (p.downed) {
          p.bleedTimer -= dt;
          if (p.bleedTimer <= 0) {
            p.alive = false;
          }
        }
      }

      const anyStanding = this.players.some((p) => p.alive && !p.downed);
      if (!anyStanding) {
        this.triggerGameOver(
          'SUBJECTS TERMINATED',
          this.players.length > 1
            ? 'Both squad members went down with no one left to revive.'
            : 'The failed human experiment caught you.'
        );
        return;
      }
    }

    for (const s of this.layout.shelves) {
      if (s.opened && s.openProgress < 1) {
        s.openProgress = Math.min(1, s.openProgress + dt * 3.5);
        const vis = this.world.shelves.get(s.id);
        if (vis) {
          vis.leftDoor.rotation.y = -s.openProgress * 1.9;
          vis.rightDoor.rotation.y = s.openProgress * 1.9;
        }
      }
      const vis = this.world.shelves.get(s.id);
      if (vis?.keyMesh) {
        vis.keyMesh.visible = s.opened && !s.keyTaken;
        vis.keyMesh.rotation.y += dt * 2.2;
      }
    }

    for (const h of this.layout.hidingSpots) {
      const vis = this.world.hidingSpots.get(h.id);
      if (vis) {
        // Cabin door: slightly ajar while occupied (view out), ALMOST CLOSED
        // when empty so the leaf never sticks into the corridor or clips the
        // exiting player.
        const targetAngle = h.occupants.length > 0 ? -0.14 : -0.06;
        vis.doorPivot.rotation.y +=
          (targetAngle - vis.doorPivot.rotation.y) * Math.min(1, dt * 8);
      }
    }

    if (!this.exitDiscovered) {
      for (const p of this.players) {
        if (!p.alive || p.downed) continue;
        const dExit = dist2D(
          p.x,
          p.z,
          this.layout.exitPosition.x,
          this.layout.exitPosition.z
        );
        if (
          dExit < 10.5 &&
          hasLineOfSight(
            p.x,
            p.z,
            this.layout.exitPosition.x,
            this.layout.exitPosition.z,
            this.layout.colliders
          )
        ) {
          this.exitDiscovered = true;
          this.ui.objExit.classList.add('done');
          this.ui.objExitText.textContent =
            'EXIT DOOR LOCATED — CHECK WRIST WATCH';
          this.sound.playExitDiscovered();
          this.peerRoom.send({ type: 'sound', event: 'exit' });
          this.broadcastToast(
            'EXIT AIRLOCK DISCOVERED! MARKED ON BIO-WATCH!',
            3.2
          );
          break;
        }
      }
    }

    if (this.phase === 'playing') {
      this.updateExitAuthentication(dt);

      this.monster.update(
        dt,
        this.players.map((p) => p.snapshot()),
        {
          onDetect: (_playerIndex, distToPlayer) => {
            this.sound.notifySpecimenFound(performance.now());
            const prox = Math.max(
              0.2,
              1 - distToPlayer / CONSTANT_DIFFICULTY.monsterNearFlickerRange
            );
            this.monster.audio.playScream(prox, this.monster.enraged);
            this.peerRoom.send({ type: 'sound', event: 'detect', prox });
            this.cameraShake = Math.max(this.cameraShake, 0.45);
          },
          onChaseScream: (distToPlayer) => {
            const prox = Math.max(
              0.25,
              1 - distToPlayer / CONSTANT_DIFFICULTY.monsterNearFlickerRange
            );
            this.monster.audio.playScream(prox, this.monster.enraged);
            this.peerRoom.send({ type: 'sound', event: 'detect', prox });
            this.cameraShake = Math.max(this.cameraShake, 0.25);
          },
          onAttack: (playerIndex) => {
            const hitP = this.players[playerIndex];
            if (!hitP || !hitP.alive || hitP.downed || hitP.invulnTimer > 0) {
              return;
            }
            hitP.downed = true;
            hitP.bleedTimer = CONSTANT_DIFFICULTY.bleedoutDurationSec;
            hitP.scanningExit = false;
            this.cameraShake = 0.85;
            this.monster.audio.playAttackHit();
            this.peerRoom.send({ type: 'sound', event: 'hit' });

            if (this.players.length > 1) {
              this.broadcastToast(
                `P${hitP.index + 1} INJURED! PARTNER CAN REVIVE FOR 25s!`,
                3.5
              );
            } else {
              hitP.alive = false;
            }
          },
        }
      );
    }

    this.cameraShake = Math.max(0, this.cameraShake - dt * 1.45);
    for (const p of this.players) {
      const held = p.index === 0 ? in1.interactHeld : p2InteractHeld;
      p.updateVisuals(dt, this.layout, this.inXr, held);
    }

    const localP = this.players[this.localPlayerIndex];
    if (!this.inXr && localP && this.cameraShake > 0.01 && localP.alive && !localP.downed) {
      const mag = this.cameraShake * 0.045;
      localP.camera.position.x += (Math.random() - 0.5) * mag;
      localP.camera.position.y += (Math.random() - 0.5) * mag;
    }

    this.renderThrottledWatch(dt, this.localPlayerIndex);

    if (this.phase === 'playing') {
      this.updateLightsAndAtmosphere(nowMs);
    }
    this.updatePlayerHudPanels();

    if (this.mode === 'coop-peer' && this.peerRoom.role === 'host') {
      this.netSendTimer += dt;
      if (this.netSendTimer >= this.peerRoom.getSendIntervalSec()) {
        this.netSendTimer = 0;
        const p2 = this.players[1];
        const p1Pose = this.inXr
          ? this.vrHands.getLocal6DofSnapshot(
              this.renderer.xr,
              p1.rig,
              p1.camera
            )
          : p1.getLocal6DofNetPose();
        this.peerRoom.send({
          type: 'snapshot',
          t: Date.now(),
          levelTimeRemaining: this.levelTimeRemaining,
          levelElapsedSec: this.levelElapsedSec,
          hasKey: this.hasKey,
          exitDiscovered: this.exitDiscovered,
          authProgress: this.authProgress,
          escaping: this.phase === 'escaping',
          boardedBoat: this.boardedBoat,
          monster: {
            x: this.monster.x,
            z: this.monster.z,
            yaw: this.monster.yaw,
            state: this.monster.state,
            enraged: this.monster.enraged,
            screamTimer: this.monster.screamTimer,
          },
          p1: {
            x: p1.x,
            z: p1.z,
            yaw: p1.yaw,
            pitch: p1Pose.pitch,
            lHand: p1Pose.lHand,
            rHand: p1Pose.rHand,
            alive: p1.alive,
            downed: p1.downed,
            bleedTimer: p1.bleedTimer,
            hidingSpotId: p1.hidingSpotId,
            scanningExit: p1.scanningExit,
            discoveredCells: Array.from(p1.discoveredCells),
          },
          p2State: {
            alive: p2?.alive ?? true,
            downed: p2?.downed ?? false,
            bleedTimer: p2?.bleedTimer ?? 0,
            hidingSpotId: p2?.hidingSpotId ?? null,
            invulnTimer: p2?.invulnTimer ?? 0,
          },
          shelves: this.layout.shelves.map((s) => ({
            id: s.id,
            opened: s.opened,
            keyTaken: s.keyTaken,
          })),
          hidingSpots: this.layout.hidingSpots.map((h) => ({
            id: h.id,
            occupants: [...h.occupants],
          })),
        });
      }
    }
  }

  private broadcastToast(msg: string, duration = 3.0): void {
    this.showToast(msg, duration);
    if (this.mode === 'coop-peer' && this.peerRoom.role === 'host') {
      this.peerRoom.send({ type: 'toast', msg, duration });
    }
  }

  private applyPlayerInput(
    p: PlayerAvatar,
    input: PlayerInputState,
    dt: number
  ): void {
    // Any interact press during the awakening cinematic skips ahead
    if (this.storyCinematic.isActive && input.interactJustPressed) {
      this.storyCinematic.skip();
      return;
    }
    if (input.watchJustPressed) {
      p.watchRaised = !p.watchRaised;
    }
    if (input.interactJustPressed) {
      p.triggerRightHandAction();
    }

    if (!p.alive || p.downed) {
      p.scanningExit = false;
      return;
    }

    p.yaw += input.lookDeltaYaw;
    p.pitch = Math.max(-1.2, Math.min(1.2, p.pitch + input.lookDeltaPitch));

    if (p.hidingSpotId !== null) {
      if (input.interactJustPressed) {
        this.exitHidingSpot(p);
      }
      return;
    }

    p.move(
      input.moveForward,
      input.moveRight,
      CONSTANT_DIFFICULTY.playerWalkSpeed,
      dt,
      this.layout,
      this.inXr
    );

    if (this.phase === 'escaping') {
      p.scanningExit = false;
      return;
    }

    const teammate = this.players.find((other) => other.index !== p.index);
    if (teammate && teammate.alive && teammate.downed) {
      const dMate = dist2D(p.x, p.z, teammate.x, teammate.z);
      if (dMate < 2.35 && (input.reviveHeld || input.interactHeld)) {
        this.reviveProgress[p.index] +=
          dt / CONSTANT_DIFFICULTY.reviveDurationSec;
        if (this.reviveProgress[p.index] >= 1) {
          teammate.downed = false;
          teammate.bleedTimer = CONSTANT_DIFFICULTY.bleedoutDurationSec;
          teammate.invulnTimer = 2.0;
          this.reviveProgress[p.index] = 0;
          this.sound.playReviveSuccess();
          this.peerRoom.send({ type: 'sound', event: 'revive' });
          this.broadcastToast(`P${teammate.index + 1} REVIVED!`, 2.2);
        }
        return;
      } else {
        this.reviveProgress[p.index] = 0;
      }
    } else {
      this.reviveProgress[p.index] = 0;
    }

    if (input.interactJustPressed) {
      this.handlePlayerContextInteract(p);
      return;
    }

    const pads = this.getExitPadPositions();
    const myPad = pads[p.index] ?? pads[0];
    const otherPad = pads[p.index === 0 ? 1 : 0] ?? pads[0];
    const nearPad =
      dist2D(p.x, p.z, myPad.x, myPad.z) < 1.85 ||
      dist2D(p.x, p.z, otherPad.x, otherPad.z) < 1.85;
    p.scanningExit = this.hasKey && nearPad && input.interactHeld;
  }

  private exitHidingSpot(p: PlayerAvatar): void {
    const spot = this.layout.hidingSpots.find((h) => h.id === p.hidingSpotId);
    if (spot) {
      removeCabinOccupant(spot, p.index);
      const out = getCabinExitWorldPos(spot, p.index);
      p.x = out.x;
      p.z = out.z;
    }
    p.hidingSpotId = null;
    p.cancelMovement();
    if (p.index === this.localPlayerIndex) {
      this.sound.playHideToggle(false);
    }
  }

  private handleMobileSceneTapCheck(
    clientX: number,
    clientY: number
  ): 'tap' | 'hold-interact' | 'hold-revive' | null {
    if (
      this.inXr ||
      (this.phase !== 'playing' && this.phase !== 'escaping') ||
      !this.world ||
      !this.layout
    ) {
      return null;
    }
    const localP = this.players[this.localPlayerIndex];
    if (!localP || !localP.alive || localP.downed) return null;

    const ndcX = (clientX / window.innerWidth) * 2 - 1;
    const ndcY = -(clientY / window.innerHeight) * 2 + 1;

    if (localP.hidingSpotId !== null) {
      return Math.abs(ndcX) < 0.45 && Math.abs(ndcY) < 0.5 ? 'tap' : null;
    }

    localP.camera.updateWorldMatrix(true, false);
    this.sceneTapRaycaster.setFromCamera(
      new THREE.Vector2(ndcX, ndcY),
      localP.camera
    );

    const mate = this.players.find((o) => o.index !== localP.index);
    if (
      mate &&
      mate.alive &&
      mate.downed &&
      dist2D(localP.x, localP.z, mate.x, mate.z) < 2.85
    ) {
      const hits = this.sceneTapRaycaster.intersectObject(mate.bodyGroup, true);
      if (hits.length > 0 && hits[0].distance < 4.2) {
        return 'hold-revive';
      }
    }

    if (
      this.hasKey &&
      dist2D(
        localP.x,
        localP.z,
        this.layout.exitPosition.x,
        this.layout.exitPosition.z
      ) < 3.4
    ) {
      const exitObjs: THREE.Object3D[] = [
        this.world.scannerPads[0],
        this.world.scannerPads[1],
        this.world.exitLeftDoor,
        this.world.exitRightDoor,
      ];
      const hits = this.sceneTapRaycaster.intersectObjects(exitObjs, true);
      if (hits.length > 0 && hits[0].distance < 4.5) {
        return 'hold-interact';
      }
    }

    for (const s of this.layout.shelves) {
      if (s.opened && (!s.hasKey || s.keyTaken)) continue;
      if (dist2D(localP.x, localP.z, s.x, s.z) > 3.25) continue;
      const vis = this.world.shelves.get(s.id);
      if (!vis) continue;
      const hits = this.sceneTapRaycaster.intersectObject(vis.group, true);
      if (hits.length > 0 && hits[0].distance < 4.2) {
        this.mobileTappedTargetId = s.id;
        return 'tap';
      }
    }

    for (const h of this.layout.hidingSpots) {
      if (!hasCabinSpace(h, localP.index)) continue;
      if (dist2D(localP.x, localP.z, h.x, h.z) > 3.25) continue;
      const vis = this.world.hidingSpots.get(h.id);
      if (!vis) continue;
      const hits = this.sceneTapRaycaster.intersectObject(vis.group, true);
      if (hits.length > 0 && hits[0].distance < 4.2) {
        this.mobileTappedTargetId = h.id;
        return 'tap';
      }
    }

    return null;
  }

  /**
   * Radial ground ring around every safe cabin (no z-fighting: raised flat
   * ring with depth-write off, rendered after the floor). White normally,
   * green while a local player is inside the click-to-enter radius, and
   * hidden entirely while a local player is inside that cabin so the view
   * out stays clear.
   */
  private updateCabinRings(): void {
    if (!this.layout || !this.world || this.players.length === 0) return;
    const RING_R = 2.8;
    const localPlayers =
      this.mode === 'coop-split'
        ? this.players
        : [this.players[this.localPlayerIndex]].filter(Boolean);
    const reachFor = () => (this.inXr ? 2.75 : this.mobileUi ? 3.25 : 2.25);
    const inGameplay =
      this.phase === 'playing' || this.phase === 'waking';

    for (const h of this.layout.hidingSpots) {
      let ring = this.cabinRings.get(h.id);
      if (!ring) {
        const mat = new THREE.MeshBasicMaterial({
          color: 0xffffff,
          transparent: true,
          opacity: 0.9,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        ring = new THREE.Mesh(
          new THREE.RingGeometry(RING_R - 0.11, RING_R, 56),
          mat
        );
        ring.rotation.x = -Math.PI / 2;
        ring.renderOrder = 3;
        this.cabinRings.set(h.id, ring);
      }
      // Scene rebuilds (new level/theme) clear the scene — re-attach if lost
      if (ring.parent !== this.scene) this.scene.add(ring);
      ring.position.set(h.x, 0.03, h.z);

      const insideThisCabin = localPlayers.some(
        (p) => p.hidingSpotId === h.id
      );
      const inEnterRange = localPlayers.some(
        (p) =>
          p.alive &&
          !p.downed &&
          p.hidingSpotId === null &&
          hasCabinSpace(h, p.index) &&
          dist2D(p.x, p.z, h.x, h.z) < reachFor()
      );
      ring.visible = inGameplay && !insideThisCabin;
      (ring.material as THREE.MeshBasicMaterial).color.setHex(
        inEnterRange ? 0x2ed573 : 0xffffff
      );
    }
  }

  private handlePlayerContextInteract(p: PlayerAvatar): void {
    if (!p.alive || p.downed) return;
    if (p.hidingSpotId !== null) {
      this.exitHidingSpot(p);
      return;
    }

    // STORY MODE: archive TVs are memory triggers — interact replays/recovers
    if (this.tvNetwork && this.phase === 'playing') {
      const tv = this.tvNetwork.nearestTv({ x: p.x, z: p.z }, 3.0);
      if (tv) {
        const newly = this.tvNetwork.interact(tv);
        this.sound.playTvStatic(0.55);
        if (!newly) {
          this.showToast('REPLAYING VOICE LOG...', 1.6);
        }
        return;
      }
    }

    const tappedId =
      p.index === this.localPlayerIndex ? this.mobileTappedTargetId : null;
    if (p.index === this.localPlayerIndex) {
      this.mobileTappedTargetId = null;
    }

    const interactDist = this.inXr || this.mobileUi ? 2.85 : 2.25;
    const isRayPointingAt = (tx: number, tz: number, maxRange = 3.8): boolean => {
      if (!this.inXr || !this.vrLastRayOrigin || !this.vrLastRayDir) return false;
      const dx = tx - this.vrLastRayOrigin.x;
      const dy = 1.2 - this.vrLastRayOrigin.y;
      const dz = tz - this.vrLastRayOrigin.z;
      const d = Math.hypot(dx, dy, dz);
      if (d > maxRange || d < 0.05) return false;
      const dot =
        (dx * this.vrLastRayDir.x +
          dy * this.vrLastRayDir.y +
          dz * this.vrLastRayDir.z) /
        d;
      return dot > 0.86;
    };

    const nearShelf =
      (tappedId
        ? this.layout.shelves.find(
            (s) =>
              s.id === tappedId &&
              dist2D(p.x, p.z, s.x, s.z) < 3.4 &&
              (!s.opened || (s.hasKey && !s.keyTaken))
          )
        : undefined) ??
      this.layout.shelves.find(
        (s) =>
          (dist2D(p.x, p.z, s.x, s.z) < interactDist || isRayPointingAt(s.x, s.z)) &&
          (!s.opened || (s.hasKey && !s.keyTaken))
      );
    if (nearShelf) {
      if (!nearShelf.opened) {
        nearShelf.opened = true;
        this.sound.playShelfOpen(nearShelf.hasKey);
        this.peerRoom.send({ type: 'sound', event: 'shelf' });
        const vis = this.world.shelves.get(nearShelf.id);
        if (vis) {
          (vis.statusLight.material as THREE.MeshBasicMaterial).color.setHex(
            nearShelf.hasKey ? 0xffd166 : 0x576574
          );
        }
        if (nearShelf.hasKey) {
          this.broadcastToast(
            'BIO-KEY SPOTTED IN SHELF! PRESS INTERACT AGAIN TO GRAB!'
          );
        } else {
          this.broadcastToast('SHELF EMPTY — KEEP SEARCHING!', 1.5);
        }
      } else if (nearShelf.hasKey && !nearShelf.keyTaken) {
        nearShelf.keyTaken = true;
        this.collectBioKey();
      }
      return;
    }

    const nearHide =
      (tappedId
        ? this.layout.hidingSpots.find(
            (h) =>
              h.id === tappedId &&
              hasCabinSpace(h, p.index) &&
              dist2D(p.x, p.z, h.x, h.z) < 3.4
          )
        : undefined) ??
      this.layout.hidingSpots.find(
        (h) =>
          hasCabinSpace(h, p.index) &&
          (dist2D(p.x, p.z, h.x, h.z) < interactDist || isRayPointingAt(h.x, h.z))
      );
    if (nearHide) {
      addCabinOccupant(nearHide, p.index);
      p.hidingSpotId = nearHide.id;
      const slot = getCabinSlotWorldPos(nearHide, p.index);
      p.x = slot.x;
      p.z = slot.z;
      p.yaw = nearHide.rotY + Math.PI;
      p.scanningExit = false;
      if (p.index === this.localPlayerIndex) {
        this.sound.playHideToggle(true);
      }
    }
  }

  private collectBioKey(): void {
    if (this.hasKey) return;
    this.hasKey = true;
    this.sound.playKeyPickupAndLevelUp();
    this.peerRoom.send({ type: 'sound', event: 'key' });
    this.monster.setEnraged(true);

    this.ui.objKey.classList.add('done');
    this.ui.objKeyText.textContent = 'BIO-KEY ACQUIRED — REACH EXIT AIRLOCK!';
    this.ui.objMonsterEnraged.classList.remove('hidden');
    this.broadcastToast(
      'BIO-KEY ACQUIRED! MONSTER LEVELED UP — CHASE SPEED INCREASED!',
      3.5
    );
  }

  private updateExitAuthentication(dt: number): void {
    const pads = this.getExitPadPositions();
    const padMats = this.world.scannerPads.map(
      (m) => m.material as THREE.MeshStandardMaterial
    );

    if (!this.hasKey) {
      padMats.forEach((mat) => {
        mat.color.setHex(0xff4757);
        mat.emissive.setHex(0xff4757);
      });
      this.authProgress = 0;
      return;
    }

    const p1Ready = this.players[0]?.scanningExit ?? false;
    const p2Ready =
      this.mode === 'solo' ? true : (this.players[1]?.scanningExit ?? false);

    padMats[0].color.setHex(p1Ready ? 0x2ed573 : 0xffa502);
    padMats[0].emissive.setHex(p1Ready ? 0x2ed573 : 0xffa502);
    if (this.mode !== 'solo') {
      padMats[1].color.setHex(p2Ready ? 0x2ed573 : 0xffa502);
      padMats[1].emissive.setHex(p2Ready ? 0x2ed573 : 0xffa502);
    }

    const allNearExit =
      this.mode === 'solo'
        ? p1Ready
        : p1Ready &&
          p2Ready &&
          dist2D(this.players[0].x, this.players[0].z, pads[0].x, pads[0].z) <
            2.2 &&
          dist2D(this.players[1].x, this.players[1].z, pads[1].x, pads[1].z) <
            2.2;

    if (allNearExit) {
      this.authProgress += dt / CONSTANT_DIFFICULTY.authDurationSec;
      this.sound.playScanTick(this.authProgress);
      this.world.exitLeftDoor.position.x = -0.69 - this.authProgress * 0.9;
      this.world.exitRightDoor.position.x = 0.69 + this.authProgress * 0.9;
      if (this.authProgress >= 1) {
        this.startEscapeFadeTransition();
      }
    } else {
      this.authProgress = Math.max(0, this.authProgress - dt * 0.8);
      this.world.exitLeftDoor.position.x = -0.69 - this.authProgress * 0.9;
      this.world.exitRightDoor.position.x = 0.69 + this.authProgress * 0.9;
    }
  }

  private updateLightsAndAtmosphere(nowMs: number): void {
    const nearRange = CONSTANT_DIFFICULTY.monsterNearFlickerRange;
    const localP = this.players[this.localPlayerIndex];
    const refX = localP?.x ?? 9;
    const refZ = localP?.z ?? 9;
    const tubeCol = this.tubeColorCache.setHex(this.theme.lightTubeColor);

    const scored: { lf: LightVisual; flicker: number; distP: number }[] = [];

    for (const lf of this.world.lights) {
      const dMonster = dist2D(lf.x, lf.z, this.monster.x, this.monster.z);
      let flicker = 1;
      if (dMonster < nearRange && this.phase === 'playing') {
        const prox = 1 - dMonster / nearRange;
        const blinkFreq = 12 + prox * 26;
        flicker =
          Math.sin(nowMs * 0.001 * blinkFreq + lf.x) > -0.25 + prox * 0.35
            ? 1
            : 0.08;
      }

      if (this.monster.enraged && this.phase === 'playing') {
        lf.tubeMat.color.setRGB(1.0 * flicker, 0.48 * flicker, 0.48 * flicker);
      } else {
        lf.tubeMat.color.setRGB(
          tubeCol.r * flicker,
          tubeCol.g * flicker,
          tubeCol.b * flicker
        );
      }

      scored.push({
        lf,
        flicker,
        distP: dist2D(lf.x, lf.z, refX, refZ),
      });
    }

    scored.sort((a, b) => a.distP - b.distP);
    for (let i = 0; i < this.world.lightPool.length; i++) {
      const pl = this.world.lightPool[i];
      const item = scored[i];
      if (!item) {
        pl.intensity = 0;
        continue;
      }
      pl.position.set(item.lf.x, 3.54, item.lf.z);
      pl.intensity = item.lf.baseIntensity * item.flicker;
      pl.color.setHex(
        this.monster.enraged && this.phase === 'playing'
          ? item.flicker < 0.5
            ? 0xff4d4d
            : 0xffa69e
          : 0x9be7ff
      );
    }

    if (this.phase === 'playing') {
      this.sound.maybePlayAmbientHorror(nowMs);
    }
    if (localP) {
      if (this.phase === 'playing') {
        const dP = dist2D(localP.x, localP.z, this.monster.x, this.monster.z);
        const prox01 = Math.max(0, Math.min(1, 1 - dP / nearRange));
        this.sound.playHeartbeat(nowMs, prox01);
        this.monster.audio.playBreath(nowMs, prox01, this.monster.enraged);
        this.sound.playLightFlickerZap(nowMs, prox01);
        this.monster.audio.playFootstep(nowMs, prox01, this.monster.enraged);

        const chaseBoost = this.monster.state === 'CHASE' ? 0.42 : 0;
        const screamBoost = this.monster.screamTimer > 0 ? 0.35 : 0;
        const vigOpacity = Math.min(
          0.95,
          prox01 * 0.65 + chaseBoost + screamBoost
        );
        this.ui.terrorVignette.style.opacity = vigOpacity.toFixed(2);

        const flashMul = this.getBrightnessConfig().flashMul;
        if (prox01 > 0.35 && Math.random() < prox01 * 0.25) {
          localP.flashlight.intensity = 0.4 * flashMul;
        } else {
          localP.flashlight.intensity = 2.4 * flashMul;
        }
      } else {
        this.ui.terrorVignette.style.opacity = '0';
        localP.flashlight.intensity =
          (this.phase === 'escaping' ? 1.2 : 2.2) *
          this.getBrightnessConfig().flashMul;
      }
    }
  }

  private updatePlayerHudPanels(): void {
    const updateOne = (playerIdx: number, hudPrefix: 'p1' | 'p2') => {
      const p = this.players[playerIdx];
      if (!p) return;

      const statusEl = document.getElementById(`${hudPrefix}-status`)!;
      const promptEl = document.getElementById(`${hudPrefix}-prompt`)!;
      const progWrap = document.getElementById(`${hudPrefix}-progress-wrap`)!;
      const progLabel = document.getElementById(`${hudPrefix}-progress-label`)!;
      const progFill = document.getElementById(`${hudPrefix}-progress-fill`)!;
      const hideVig = document.getElementById(`${hudPrefix}-hiding-vignette`)!;
      const downOverlay = document.getElementById(`${hudPrefix}-downed-overlay`)!;
      const bleedEl = document.getElementById(`${hudPrefix}-bleed-timer`)!;

      downOverlay.classList.toggle('hidden', !p.downed);
      if (p.downed) {
        bleedEl.textContent = `WAITING FOR REVIVE: ${Math.max(0, Math.ceil(p.bleedTimer))}s`;
      }
      hideVig.classList.toggle('hidden', p.hidingSpotId === null);

      statusEl.className = p.downed
        ? 'status-down'
        : p.hidingSpotId
          ? 'status-hidden'
          : 'status-ok';
      statusEl.textContent = p.downed
        ? 'DOWNED'
        : p.hidingSpotId
          ? 'HIDDEN'
          : 'ALIVE';

      let prompt = '';
      let promptColor = '';
      let showReviveTouch = false;
      const mate = this.players.find((o) => o.index !== p.index);
      const actKey = this.inXr ? 'TRIGGER' : hudPrefix === 'p1' ? 'E' : 'ENTER';
      const revKey = this.inXr ? 'TRIGGER' : hudPrefix === 'p1' ? 'R' : '/';
      const reach = this.inXr ? 2.75 : 2.25;

      if (this.phase === 'escaping') {
        if (this.boardedBoat) {
          prompt = 'STAIR HATCH SEALED — DEPARTING TO OPEN SEA...';
        } else {
          const bp = this.harbor?.boatWorldPos;
          const aboardNow = (pl: PlayerAvatar) =>
            !pl.alive ||
            (bp !== undefined && dist2D(pl.x, pl.z, bp.x, bp.z) < 2.35);
          const waitingForPartner =
            aboardNow(p) && !this.players.every(aboardNow);
          prompt = waitingForPartner
            ? 'ON THE BOAT — WAITING FOR PARTNER TO BOARD...'
            : 'CLIMB STAIRS TO TOP DECK & BOARD THE BOAT';
        }
      } else if (p.hidingSpotId !== null) {
        if (this.inXr) prompt = '[TRIGGER] EXIT LOCKER';
      } else if (!p.downed) {
        if (
          mate &&
          mate.alive &&
          mate.downed &&
          dist2D(p.x, p.z, mate.x, mate.z) < 2.45
        ) {
          prompt = `HOLD [${revKey}] TO REVIVE P${mate.index + 1}`;
          showReviveTouch = true;
        } else {
          const nearShelf = this.layout.shelves.find(
            (s) =>
              dist2D(p.x, p.z, s.x, s.z) < reach &&
              (!s.opened || (s.hasKey && !s.keyTaken))
          );
          if (nearShelf) {
            prompt = !nearShelf.opened
              ? `[${actKey}] OPEN LAB SHELF`
              : `[${actKey}] PICK UP BIO-KEY!`;
          } else {
            const nearHide = this.layout.hidingSpots.find(
              (h) => hasCabinSpace(h, p.index) && dist2D(p.x, p.z, h.x, h.z) < reach
            );
            if (nearHide) {
              prompt = `[${actKey}] CLICK TO ENTER`;
              promptColor = '#2ed573';
            } else if (
              this.layout.hidingSpots.some(
                (h) =>
                  hasCabinSpace(h, p.index) &&
                  dist2D(p.x, p.z, h.x, h.z) < reach * 2.6
              )
            ) {
              prompt = 'SAFE CABIN — NO PRESSURE SIGNAL FOUND';
              promptColor = '#ff4757';
            } else if (
              dist2D(
                p.x,
                p.z,
                this.layout.exitPosition.x,
                this.layout.exitPosition.z
              ) < 2.8
            ) {
              if (!this.hasKey) {
                prompt = 'EXIT LOCKED — FIND BIO-KEY FIRST';
              } else if (this.mode === 'solo') {
                prompt = `HOLD [${actKey}] HAND AUTHENTICATION`;
              } else {
                prompt = `HOLD [${actKey}] DUAL HAND AUTH (BOTH PLAYERS REQUIRED)`;
              }
            }
          }
        }
      }

      if (playerIdx === this.localPlayerIndex) {
        this.ui.touchReviveBtn.classList.toggle('hidden', !showReviveTouch);
        if (this.inXr) {
          this.vrUi.updateHudPrompt(prompt, p.camera);
        }
      }

      promptEl.textContent = prompt;
      promptEl.style.color = promptColor;
      promptEl.classList.toggle('hidden', !prompt);

      const mateRevivingMe = mate ? this.reviveProgress[mate.index] ?? 0 : 0;
      if (p.downed && mateRevivingMe > 0.01) {
        progWrap.classList.remove('hidden');
        progLabel.textContent =
          this.mode === 'coop-ai'
            ? 'AI PARTNER REVIVING YOU...'
            : 'PARTNER REVIVING YOU...';
        progFill.style.width = `${Math.min(100, mateRevivingMe * 100)}%`;
      } else if (this.reviveProgress[playerIdx] > 0.01) {
        progWrap.classList.remove('hidden');
        progLabel.textContent = 'REVIVING PARTNER...';
        progFill.style.width = `${Math.min(100, this.reviveProgress[playerIdx] * 100)}%`;
      } else if (p.scanningExit) {
        progWrap.classList.remove('hidden');
        progLabel.textContent =
          this.mode === 'solo' ||
          (this.players[0]?.scanningExit && this.players[1]?.scanningExit)
            ? 'BIOMETRIC AUTHENTICATING...'
            : 'HOLDING PAD — WAITING FOR PARTNER HAND...';
        progFill.style.width = `${Math.min(100, Math.max(12, this.authProgress * 100))}%`;
      } else {
        progWrap.classList.add('hidden');
      }
    };

    if (this.mode === 'coop-split') {
      updateOne(0, 'p1');
      if (this.players.length > 1) updateOne(1, 'p2');
    } else {
      updateOne(this.localPlayerIndex, 'p1');
    }
  }

  private completeLevel(): void {
    const levelMs = Math.round(this.levelElapsedSec * 1000);
    this.levelsCleared += 1;
    this.totalRunTimeMs += levelMs;

    if (this.mode === 'coop-peer' && this.peerRoom.role === 'host') {
      this.peerRoom.send({
        type: 'level-complete',
        level: this.currentLevel,
        levelMs,
        totalRunTimeMs: this.totalRunTimeMs,
        levelsCleared: this.levelsCleared,
        teamName: this.teamName,
      });
    }

    this.sound.playVictory();
    this.showLevelCompleteModal(levelMs);
  }

  private showLevelCompleteModal(levelMs: number): void {
    this.lastLevelMs = levelMs;
    this.input.allowGameplayLook = false;
    this.input.allowPointerLock = false;
    this.input.releasePointerLock();
    this.sound.stopAmbientDrone();
    this.ui.hud.classList.add('hidden');
    this.ui.terrorVignette.style.opacity = '0';

    // BLINK from the escape back to the sky-sphere hub end card
    this.startBlink(() => {
      this.phase = 'level-complete';
      this.vrUi.group.visible = true;
      this.vrUiNeedsReposition = true;
      this.syncMobileVisibility();
    });

    recordTeamEscape(
      this.teamName,
      levelMs,
      this.totalRunTimeMs,
      this.levelsCleared,
      this.mode
    );
  }

  private triggerGameOver(title: string, reason: string): void {
    if (this.mode === 'coop-peer' && this.peerRoom.role === 'host') {
      this.peerRoom.send({ type: 'game-over', title, reason });
    }
    this.showGameOverModal(title, reason);
  }

  private showGameOverModal(title: string, reason: string): void {
    this.lastGoTitle = title;
    this.lastGoReason = reason;
    this.input.allowGameplayLook = false;
    this.input.allowPointerLock = false;
    this.input.releasePointerLock();
    this.sound.stopAmbientDrone();
    this.sound.stopRelaxingEscapeMusic();
    this.ui.hud.classList.add('hidden');
    this.ui.terrorVignette.style.opacity = '0';

    // BLINK back to the sky-sphere hub game-over card
    this.startBlink(() => {
      this.phase = 'game-over';
      this.vrUi.group.visible = true;
      this.vrUiNeedsReposition = true;
      this.updateCameraAspects();
      this.syncMobileVisibility();
    });
  }

  private renderFrame(): void {
    if (!this.world || this.players.length === 0) {
      this.renderer.setScissorTest(false);
      this.renderer.render(this.scene, new THREE.PerspectiveCamera());
      return;
    }

    const w = window.innerWidth;
    const h = window.innerHeight;
    const isSplit =
      this.mode === 'coop-split' &&
      this.players.length > 1 &&
      !this.inXr &&
      !this.isUiPhase();

    if (this.inXr) {
      this.renderer.setScissorTest(false);
      this.renderer.render(this.scene, this.players[this.localPlayerIndex].camera);
      return;
    }

    if (isSplit) {
      this.renderer.setScissorTest(true);
      const halfW = Math.floor(w / 2);

      this.renderer.setViewport(0, 0, halfW, h);
      this.renderer.setScissor(0, 0, halfW, h);
      this.renderer.render(this.scene, this.players[0].camera);

      this.renderer.setViewport(halfW, 0, w - halfW, h);
      this.renderer.setScissor(halfW, 0, w - halfW, h);
      this.renderer.render(this.scene, this.players[1].camera);
    } else {
      this.renderer.setScissorTest(false);
      this.renderer.setViewport(0, 0, w, h);
      this.renderer.render(
        this.scene,
        this.players[this.localPlayerIndex].camera
      );
    }
  }
}

new LabEscapeGame();
