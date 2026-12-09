export interface PlayerInputState {
  moveForward: number;
  moveRight: number;
  lookDeltaYaw: number;
  lookDeltaPitch: number;
  interactHeld: boolean;
  interactJustPressed: boolean;
  reviveHeld: boolean;
  watchJustPressed: boolean;
}

export class InputManager {
  private keys = new Set<string>();
  private justPressedKeys = new Set<string>();
  private mouseDeltaX = 0;
  private mouseDeltaY = 0;
  private isDraggingLook = false;
  private lastDragX = 0;
  private lastDragY = 0;

  // Touch state for Mobile
  public touchMoveForward = 0;
  public touchMoveRight = 0;
  public touchLookDeltaX = 0;
  public touchLookDeltaY = 0;
  public touchRightStickX = 0;
  public touchRightStickY = 0;
  public rightStickTurnMode: 'smooth' | 'snap' | 'off' = 'snap';
  private rightStickSnapReady = true;
  private prevGamepadInteract = false;
  private prevGamepadWatch = false;
  public touchInteractHeld = false;
  public touchInteractJustPressed = false;
  public touchReviveHeld = false;
  public touchWatchJustPressed = false;
  public allowPointerLock = false;
  public allowGameplayLook = false;
  public onTouchTapCheck:
    | ((clientX: number, clientY: number) => 'tap' | 'hold-interact' | 'hold-revive' | null)
    | null = null;

  private pointerLockTarget: HTMLElement | null = null;
  private onPauseCallback: (() => void) | null = null;

  constructor(canvas: HTMLElement, onPause: () => void) {
    this.pointerLockTarget = canvas;
    this.onPauseCallback = onPause;

    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('mousemove', this.handleMouseMove);
    canvas.addEventListener('mousedown', this.handleMouseDown);
    window.addEventListener('mouseup', this.handleMouseUp);

    this.setupMobileControls();
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    // Don't hijack typing inside Team Name input
    const active = document.activeElement;
    if (
      active &&
      (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')
    ) {
      return;
    }

    if (e.code === 'Escape') {
      this.onPauseCallback?.();
      return;
    }

    if (!this.keys.has(e.code)) {
      this.justPressedKeys.add(e.code);
    }
    this.keys.add(e.code);

    if (e.code === 'Tab' || e.code === 'ArrowUp' || e.code === 'ArrowDown') {
      e.preventDefault();
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private handleMouseDown = (e: MouseEvent): void => {
    const target = e.target as HTMLElement | null;
    const isCanvasOrZone =
      target === this.pointerLockTarget ||
      target?.id === 'touch-joystick-zone' ||
      target?.id === 'touch-right-joystick-zone';
    if (!isCanvasOrZone) return;
    if (!this.allowGameplayLook) return;

    this.isDraggingLook = true;
    this.lastDragX = e.clientX;
    this.lastDragY = e.clientY;

    if (
      this.allowPointerLock &&
      document.pointerLockElement !== this.pointerLockTarget
    ) {
      try {
        const res = this.pointerLockTarget?.requestPointerLock?.() as unknown as
          | Promise<void>
          | undefined;
        res?.catch?.(() => {
          // Fallback drag look remains active
        });
      } catch {
        // Fallback drag look remains active
      }
    }
  };

  private handleMouseUp = (): void => {
    this.isDraggingLook = false;
  };

  private handleMouseMove = (e: MouseEvent): void => {
    if (document.pointerLockElement === this.pointerLockTarget) {
      this.mouseDeltaX += e.movementX;
      this.mouseDeltaY += e.movementY;
    } else if (this.isDraggingLook) {
      this.mouseDeltaX += e.clientX - this.lastDragX;
      this.mouseDeltaY += e.clientY - this.lastDragY;
      this.lastDragX = e.clientX;
      this.lastDragY = e.clientY;
    }
  };

  private setupMobileControls(): void {
    const joyZone = document.getElementById('touch-joystick-zone');
    const leftBase = document.getElementById('left-joystick-base');
    const knob = document.getElementById('joystick-knob');
    const rightJoyZone = document.getElementById('touch-right-joystick-zone');
    const rightBase = document.getElementById('right-joystick-base');
    const rightKnob = document.getElementById('right-joystick-knob');
    const btnInteract = document.getElementById('touch-btn-interact');
    const btnRevive = document.getElementById('touch-btn-revive');
    const btnWatch = document.getElementById('touch-btn-watch');

    // Helper: free-floating joystick across an entire half of the screen
    const bindFloatingStick = (
      zone: HTMLElement,
      base: HTMLElement,
      stickKnob: HTMLElement,
      isRight: boolean
    ) => {
      let touchId: number | null = null;
      let heldMode: 'stick' | 'tap' | 'hold-interact' | 'hold-revive' = 'stick';
      let centerX = 0;
      let centerY = 0;
      let prevX = 0;
      let prevY = 0;
      const maxRadius = 46;
      const followRadius = 70;

      const placeBase = (clientX: number, clientY: number) => {
        const rect = zone.getBoundingClientRect();
        const pad = 59;
        const lx = Math.max(pad, Math.min(rect.width - pad, clientX - rect.left));
        const ly = Math.max(pad, Math.min(rect.height - pad, clientY - rect.top));
        base.style.left = `${lx}px`;
        base.style.top = `${ly}px`;
        base.style.right = 'auto';
        base.style.bottom = 'auto';
        base.style.transform = 'translate(-50%, -50%)';
        centerX = rect.left + lx;
        centerY = rect.top + ly;
      };

      const resetBaseHome = () => {
        base.classList.remove('active');
        base.style.top = 'auto';
        base.style.bottom = '84px';
        if (isRight) {
          base.style.left = 'auto';
          base.style.right = '88px';
          base.style.transform = 'translate(50%, 50%)';
        } else {
          base.style.left = '88px';
          base.style.right = 'auto';
          base.style.transform = 'translate(-50%, 50%)';
        }
        stickKnob.style.transform = 'translate(-50%, -50%)';
      };

      const applyDeflection = (clientX: number, clientY: number) => {
        let dx = clientX - centerX;
        let dy = clientY - centerY;
        const dist = Math.hypot(dx, dy);

        // Free-moving follow: if thumb drags far, glide base along with thumb inside zone
        if (dist > followRadius && dist > 1e-3) {
          const pull = dist - followRadius;
          const nx = dx / dist;
          const ny = dy / dist;
          placeBase(centerX + nx * pull, centerY + ny * pull);
          dx = clientX - centerX;
          dy = clientY - centerY;
        }

        const clamped = Math.min(Math.hypot(dx, dy), maxRadius);
        const angle = Math.atan2(dy, dx);
        const kx = Math.cos(angle) * clamped;
        const ky = Math.sin(angle) * clamped;
        stickKnob.style.transform = `translate(calc(-50% + ${kx}px), calc(-50% + ${ky}px))`;

        if (isRight) {
          this.touchRightStickX = kx / maxRadius;
          this.touchRightStickY = ky / maxRadius;
        } else {
          this.touchMoveRight = kx / maxRadius;
          this.touchMoveForward = -ky / maxRadius;
        }
      };

      zone.addEventListener(
        'touchstart',
        (e) => {
          e.preventDefault();
          e.stopPropagation();
          if (touchId !== null) return;
          const t = e.changedTouches[0];
          if (!t) return;
          touchId = t.identifier;

          const directHit = this.onTouchTapCheck?.(t.clientX, t.clientY) ?? null;
          if (directHit === 'tap') {
            heldMode = 'tap';
            this.touchInteractJustPressed = true;
            return;
          }
          if (directHit === 'hold-interact') {
            heldMode = 'hold-interact';
            this.touchInteractHeld = true;
            this.touchInteractJustPressed = true;
            return;
          }
          if (directHit === 'hold-revive') {
            heldMode = 'hold-revive';
            this.touchReviveHeld = true;
            return;
          }

          heldMode = 'stick';
          prevX = t.clientX;
          prevY = t.clientY;
          base.classList.add('active');
          placeBase(t.clientX, t.clientY);
          applyDeflection(t.clientX, t.clientY);
        },
        { passive: false }
      );

      zone.addEventListener(
        'touchmove',
        (e) => {
          e.preventDefault();
          e.stopPropagation();
          if (heldMode !== 'stick') return;
          for (let i = 0; i < e.changedTouches.length; i++) {
            const t = e.changedTouches[i];
            if (t.identifier !== touchId) continue;
            if (isRight && this.rightStickTurnMode === 'off') {
              this.touchLookDeltaX += (t.clientX - prevX) * 1.65;
              this.touchLookDeltaY += (t.clientY - prevY) * 1.3;
            }
            prevX = t.clientX;
            prevY = t.clientY;
            applyDeflection(t.clientX, t.clientY);
          }
        },
        { passive: false }
      );

      const handleEnd = (e: TouchEvent) => {
        for (let i = 0; i < e.changedTouches.length; i++) {
          if (e.changedTouches[i].identifier === touchId) {
            touchId = null;
            if (heldMode === 'hold-interact') {
              this.touchInteractHeld = false;
            } else if (heldMode === 'hold-revive') {
              this.touchReviveHeld = false;
            } else if (heldMode === 'stick') {
              if (isRight) {
                this.touchRightStickX = 0;
                this.touchRightStickY = 0;
              } else {
                this.touchMoveForward = 0;
                this.touchMoveRight = 0;
              }
              resetBaseHome();
            }
            heldMode = 'stick';
            break;
          }
        }
      };
      zone.addEventListener('touchend', handleEnd);
      zone.addEventListener('touchcancel', handleEnd);
    };

    if (joyZone && leftBase && knob) {
      bindFloatingStick(joyZone, leftBase, knob, false);
    }
    if (rightJoyZone && rightBase && rightKnob) {
      bindFloatingStick(rightJoyZone, rightBase, rightKnob, true);
    }

    if (btnInteract) {
      const startInteract = (e: Event) => {
        e.preventDefault();
        e.stopPropagation();
        this.touchInteractHeld = true;
        this.touchInteractJustPressed = true;
      };
      const endInteract = (e: Event) => {
        e.stopPropagation();
        this.touchInteractHeld = false;
      };
      btnInteract.addEventListener('touchstart', startInteract, { passive: false });
      btnInteract.addEventListener('touchend', endInteract);
      btnInteract.addEventListener('touchcancel', endInteract);
      btnInteract.addEventListener('mousedown', startInteract);
      btnInteract.addEventListener('mouseup', endInteract);
    }

    if (btnRevive) {
      const startRevive = (e: Event) => {
        e.preventDefault();
        e.stopPropagation();
        this.touchReviveHeld = true;
      };
      const endRevive = (e: Event) => {
        e.stopPropagation();
        this.touchReviveHeld = false;
      };
      btnRevive.addEventListener('touchstart', startRevive, { passive: false });
      btnRevive.addEventListener('touchend', endRevive);
      btnRevive.addEventListener('touchcancel', endRevive);
      btnRevive.addEventListener('mousedown', startRevive);
      btnRevive.addEventListener('mouseup', endRevive);
    }

    if (btnWatch) {
      const triggerWatch = (e: Event) => {
        e.preventDefault();
        e.stopPropagation();
        this.touchWatchJustPressed = true;
      };
      btnWatch.addEventListener('touchstart', triggerWatch, { passive: false });
      btnWatch.addEventListener('click', triggerWatch);
    }
  }

  public releasePointerLock(): void {
    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }
    this.keys.clear();
    this.justPressedKeys.clear();
  }

  public pollPlayer1(dt: number, isSplitScreen: boolean): PlayerInputState {
    let fwd = 0;
    let right = 0;
    if (this.keys.has('KeyW')) fwd += 1;
    if (this.keys.has('KeyS')) fwd -= 1;
    if (this.keys.has('KeyD')) right += 1;
    if (this.keys.has('KeyA')) right -= 1;

    // In single-device modes (not split-screen), Arrow keys also work for P1!
    if (!isSplitScreen) {
      if (this.keys.has('ArrowUp')) fwd += 1;
      if (this.keys.has('ArrowDown')) fwd -= 1;
      if (this.keys.has('ArrowRight')) right += 1;
      if (this.keys.has('ArrowLeft')) right -= 1;
    }

    fwd += this.touchMoveForward;
    right += this.touchMoveRight;

    const sens = 0.0024;
    const yawDelta = -(this.mouseDeltaX + this.touchLookDeltaX) * sens;
    const pitchDelta = -(this.mouseDeltaY + this.touchLookDeltaY) * sens;
    this.mouseDeltaX = 0;
    this.mouseDeltaY = 0;
    this.touchLookDeltaX = 0;
    this.touchLookDeltaY = 0;

    // Standard Gamepad (left stick move, right stick rotate) + Mobile Right Joystick Turn
    let gpTurnYaw = 0;
    let gpTurnPitch = 0;
    let gpInteractHeld = false;
    let gpInteractJust = false;
    let gpWatchJust = false;

    const gamepads = navigator.getGamepads ? navigator.getGamepads() : [];
    const gp = gamepads?.[0];
    if (gp) {
      const lx = gp.axes[0] ?? 0;
      const ly = gp.axes[1] ?? 0;
      if (Math.abs(lx) > 0.16) right += lx;
      if (Math.abs(ly) > 0.16) fwd -= ly;

      const rx = gp.axes[2] ?? 0;
      const ry = gp.axes[3] ?? 0;
      if (this.rightStickTurnMode === 'smooth') {
        if (Math.abs(rx) > 0.16) gpTurnYaw -= rx * 2.4 * dt;
        if (Math.abs(ry) > 0.18) gpTurnPitch -= ry * 1.5 * dt;
      } else if (this.rightStickTurnMode === 'snap') {
        if (Math.abs(rx) > 0.62 && this.rightStickSnapReady) {
          gpTurnYaw -= Math.sign(rx) * (Math.PI / 4);
          this.rightStickSnapReady = false;
        } else if (Math.abs(rx) < 0.32) {
          this.rightStickSnapReady = true;
        }
      }

      const trig = gp.buttons[0]?.pressed || gp.buttons[7]?.pressed || false;
      gpInteractHeld = trig;
      gpInteractJust = trig && !this.prevGamepadInteract;
      this.prevGamepadInteract = trig;

      const watchBtn = gp.buttons[3]?.pressed || gp.buttons[2]?.pressed || false;
      gpWatchJust = watchBtn && !this.prevGamepadWatch;
      this.prevGamepadWatch = watchBtn;
    }

    // Mobile right free-floating joystick turn (respects Turn Settings: snap / smooth / off)
    if (this.rightStickTurnMode === 'smooth') {
      if (Math.abs(this.touchRightStickX) > 0.12) {
        gpTurnYaw -= this.touchRightStickX * 2.55 * dt;
      }
      if (Math.abs(this.touchRightStickY) > 0.14) {
        gpTurnPitch -= this.touchRightStickY * 1.6 * dt;
      }
    } else if (this.rightStickTurnMode === 'snap') {
      if (Math.abs(this.touchRightStickX) > 0.52 && this.rightStickSnapReady) {
        gpTurnYaw -= Math.sign(this.touchRightStickX) * (Math.PI / 4);
        this.rightStickSnapReady = false;
      } else if (Math.abs(this.touchRightStickX) < 0.25) {
        this.rightStickSnapReady = true;
      }
      if (Math.abs(this.touchRightStickY) > 0.16) {
        gpTurnPitch -= this.touchRightStickY * 1.45 * dt;
      }
    }

    // Optional keyboard look fallback (use J/L if desired)
    let kbYaw = 0;
    if (!isSplitScreen) {
      if (this.keys.has('KeyJ')) kbYaw += 2.0 * dt;
      if (this.keys.has('KeyL')) kbYaw -= 2.0 * dt;
    }

    const interactHeld =
      this.keys.has('KeyE') ||
      this.keys.has('Space') ||
      this.touchInteractHeld ||
      gpInteractHeld;
    const interactJustPressed =
      this.justPressedKeys.has('KeyE') ||
      this.justPressedKeys.has('Space') ||
      this.touchInteractJustPressed ||
      gpInteractJust;
    const reviveHeld =
      this.keys.has('KeyR') || this.touchReviveHeld || gpInteractHeld;
    const watchJustPressed =
      this.justPressedKeys.has('KeyQ') ||
      this.justPressedKeys.has('Tab') ||
      this.touchWatchJustPressed ||
      gpWatchJust;

    this.touchInteractJustPressed = false;
    this.touchWatchJustPressed = false;

    return {
      moveForward: Math.max(-1, Math.min(1, fwd)),
      moveRight: Math.max(-1, Math.min(1, right)),
      lookDeltaYaw: yawDelta + kbYaw + gpTurnYaw,
      lookDeltaPitch: pitchDelta + gpTurnPitch,
      interactHeld,
      interactJustPressed,
      reviveHeld,
      watchJustPressed,
    };
  }

  public pollPlayer2(dt: number): PlayerInputState {
    let fwd = 0;
    let right = 0;
    if (this.keys.has('ArrowUp')) fwd += 1;
    if (this.keys.has('ArrowDown')) fwd -= 1;
    if (this.keys.has('ArrowRight')) right += 1;
    if (this.keys.has('ArrowLeft')) right -= 1;

    let yawDelta = 0;
    if (this.keys.has('Comma')) yawDelta += 2.2 * dt;
    if (this.keys.has('Period')) yawDelta -= 2.2 * dt;

    return {
      moveForward: fwd,
      moveRight: right,
      lookDeltaYaw: yawDelta,
      lookDeltaPitch: 0,
      interactHeld: this.keys.has('Enter') || this.keys.has('Numpad0'),
      interactJustPressed:
        this.justPressedKeys.has('Enter') || this.justPressedKeys.has('Numpad0'),
      reviveHeld: this.keys.has('Slash') || this.keys.has('ShiftRight'),
      watchJustPressed: this.justPressedKeys.has('KeyM'),
    };
  }

  public endFrame(): void {
    this.justPressedKeys.clear();
  }
}
