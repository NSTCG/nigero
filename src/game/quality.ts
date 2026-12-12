/**
 * Central render-quality profile.
 *
 * Detected once at startup (before the WebGLRenderer and any scene/texture
 * construction) from device capabilities, then read by every subsystem that
 * owns a quality knob.
 *
 * SHARPNESS-FIRST POLICY: phones always render at native device resolution —
 * the pixel-ratio cap never scales DPI down (blurriness is unacceptable).
 * Performance instead comes from shader & fillrate costs that are invisible
 * on screen: MSAA off, cheap anisotropic filtering, fewer dynamic lights on
 * weak GPUs, no IBL on weak GPUs, fewer particles & canvas redraws.
 * Desktops keep the full AAA settings.
 */

export interface PerfProfile {
  /** Touch-primary device (phone/tablet UA or coarse pointer without mouse). */
  mobile: boolean;
  /** Known-weak GPU class (Mali-G5x, old Adreno, PowerVR, legacy Apple). */
  lowEndGpu: boolean;
  /**
   * Cap applied to devicePixelRatio. Set to 3 on mobile so every real phone
   * renders NATIVE (no device reports above 3) while pathological webview
   * DPR values stay bounded. Desktop caps at 2 as before.
   */
  pixelRatioCap: number;
  /** MSAA is bandwidth-heavy on tiled mobile GPUs: phones render without it. */
  antialias: boolean;
  /** Anisotropic filtering taps (grazing-angle texture sharpness). */
  anisotropy: number;
  /** Multiplier on decorative particle counts (dust, spores). */
  particleScale: number;
  /** Multiplier on canvas-screen (TV/watch) redraw intervals. */
  tvRedrawScale: number;
}

const profile: PerfProfile = {
  mobile: false,
  lowEndGpu: false,
  pixelRatioCap: 2,
  antialias: true,
  anisotropy: 16,
  particleScale: 1,
  tvRedrawScale: 1,
};

let detected = false;

function safeMatchMedia(query: string): boolean {
  try {
    return window.matchMedia?.(query)?.matches ?? false;
  } catch {
    return false;
  }
}

/**
 * Best-effort GPU name via a throwaway WebGL context. Used only to tell
 * flagships from weak GPUs; failure simply keeps the generic mobile profile.
 */
function detectGpuRenderer(): string {
  try {
    if (typeof document === 'undefined') return '';
    const c = document.createElement('canvas');
    const gl = (c.getContext('webgl2') ||
      c.getContext('webgl')) as WebGLRenderingContext | null;
    if (!gl) return '';
    const ext = gl.getExtension('WEBGL_debug_renderer_info') as {
      UNMASKED_RENDERER_WEBGL: number;
    } | null;
    const name = ext
      ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) ?? '')
      : String(gl.getParameter(gl.RENDERER) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return name;
  } catch {
    return '';
  }
}

const WEAK_GPU_RE =
  /Mali-(G52|G51|G31|T[0-9]{3})|Adreno (3[0-9]{2}|4[0-9]{2}|5[0-9]{2}|6[0-9]{2})|PowerVR|Apple A[0-9]([^0-9]|$)/i;

/** Run once before renderer/scene construction; idempotent. */
export function detectPerfProfile(): PerfProfile {
  if (detected) return profile;
  detected = true;
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    // Node/test environment: keep desktop defaults, touch no browser APIs.
    return profile;
  }

  const hasFineMouse = safeMatchMedia('(hover: hover) and (pointer: fine)');
  const coarsePointer =
    safeMatchMedia('(pointer: coarse)') ||
    safeMatchMedia('(any-pointer: coarse) and (hover: none)');
  const isMobileUa =
    /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(
      navigator.userAgent
    );
  const isIpadOs =
    /Macintosh/i.test(navigator.userAgent) &&
    (navigator.maxTouchPoints ?? 0) > 1;
  const mobile =
    isMobileUa || isIpadOs || (coarsePointer && !hasFineMouse);

  const gpu = detectGpuRenderer();
  const lowEndGpu = WEAK_GPU_RE.test(gpu);

  profile.mobile = mobile;
  profile.lowEndGpu = lowEndGpu;

  if (mobile) {
    // NATIVE resolution — never blur the image to buy frames.
    profile.pixelRatioCap = 3;
    // MSAA multiplies bandwidth on tiled GPUs; at native DPR edges stay clean.
    profile.antialias = false;
    // 8 taps keep grazing angles crisp at half the sampling cost of 16.
    profile.anisotropy = 8;
    // Transparent point sprites cost overdraw — phones get half the count.
    profile.particleScale = 0.5;
    // Canvas texture uploads are costly — phones redraw at half rate.
    profile.tvRedrawScale = 2;
  }
  return profile;
}

/** Lazy accessor — safe to call from any module at any time. */
export function getPerfProfile(): PerfProfile {
  if (!detected) detectPerfProfile();
  return profile;
}