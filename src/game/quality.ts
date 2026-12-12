/**
 * Central render-quality profile.
 *
 * Detected once at startup (before the WebGLRenderer and any scene/texture
 * construction) from device capabilities, then read by every subsystem that
 * owns a quality knob. Low-end phones (e.g. Vivo Y20G / Helio G85 /
 * Mali-G52 MC2) get a automatically lighter pipeline: lower render-buffer
 * cap, no MSAA, cheap anisotropy, half-size textures, fewer particles and
 * slower canvas-screen redraws. Desktops keep the full AAA settings.
 */

export interface PerfProfile {
  /** Touch-primary device (phone/tablet UA or coarse pointer without mouse). */
  mobile: boolean;
  /** Known-weak GPU class (Mali-G5x, old Adreno, PowerVR, legacy Apple). */
  lowEndGpu: boolean;
  /** Cap applied to devicePixelRatio — fragment cost scales with its square. */
  pixelRatioCap: number;
  /** MSAA is bandwidth-heavy on tiled mobile GPUs: phones render without it. */
  antialias: boolean;
  /** Anisotropic filtering taps (grazing-angle texture sharpness). */
  anisotropy: number;
  /** Multiplier on base canvas-texture resolution (1 = full res). */
  textureScale: number;
  /** Multiplier on decorative particle counts (dust, spores). */
  particleScale: number;
  /** Multiplier on canvas-screen (TV) redraw intervals — uploads are costly. */
  tvRedrawScale: number;
  /** Dynamically scale the render buffer to hold a smooth frame rate. */
  adaptiveResolution: boolean;
}

const profile: PerfProfile = {
  mobile: false,
  lowEndGpu: false,
  pixelRatioCap: 2,
  antialias: true,
  anisotropy: 16,
  textureScale: 1,
  particleScale: 1,
  tvRedrawScale: 1,
  adaptiveResolution: false,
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
    // Tiled mobile GPUs choke on PBR scenes above ~1.5x DPR. Weak GPUs
    // (Mali-G52 class) start even lower; adaptive resolution recovers the
    // rest automatically if the device can still hold a smooth frame rate.
    profile.pixelRatioCap = lowEndGpu ? 1.25 : 1.6;
    profile.antialias = false;
    profile.anisotropy = 4;
    profile.textureScale = 0.5;
    profile.particleScale = 0.5;
    profile.tvRedrawScale = 2;
    profile.adaptiveResolution = true;
  }
  return profile;
}

/** Lazy accessor — safe to call from any module at any time. */
export function getPerfProfile(): PerfProfile {
  if (!detected) detectPerfProfile();
  return profile;
}