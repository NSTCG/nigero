/**
 * NIGERO // LOCATION THEME SYSTEM
 * ---------------------------------------------------------------------------
 * "Nothing changes, but the ENTIRE SCENE changes" — gameplay, layout & rules
 * stay identical; every facility location re-skins the world with procedural
 * texture / shader / lighting variations. Walls look different, room labels
 * change, and shelf props MEAN different things per site (bio samples vs ice
 * cores vs hadal specimens vs magma cultures vs void alloys...).
 */

export type PropFlavor = 'bio' | 'ice' | 'abyss' | 'ember' | 'void';

export interface ThemePalette {
  /** dominant wall / surface base */
  base: string;
  /** secondary panel tone */
  secondary: string;
  /** seam / grout / recess lines */
  seam: string;
  /** accent glow lines, vents, rivets highlight */
  accent: string;
  /** rust / organic stain tint */
  stain: string;
  /** hazard stripe color */
  hazard: string;
}

export interface LocationTheme {
  id: string;
  name: string;
  tagline: string;
  /** 8 themed room labels — props & signage read differently per site */
  roomLabels: string[];
  signSub: string;
  podRoomLabel: string;
  exitSignSub: string;
  propFlavor: PropFlavor;
  /** three.js numeric colors */
  fogColor: number;
  backgroundColor: number;
  ambientColor: number;
  ambientIntensity: number;
  lightTubeColor: number;
  specimenTint: number;
  tankLiquid: number;
  tankEmissive: number;
  cryoGlow: number;
  metalTint: number;
  wallPalette: ThemePalette;
  floorPalette: ThemePalette;
  ceilingPalette: ThemePalette;
  /** wall surface pattern variant (procedural shader/texture variation) */
  wallPattern: 'panel' | 'strata' | 'hex' | 'circuit' | 'riveted';
  floorPattern: 'tile' | 'plate' | 'fracture';
}

export const LOCATION_THEMES: LocationTheme[] = [
  {
    id: 'biolab',
    name: 'SECTOR-7 // BIO-LAB',
    tagline: 'PROJECT LAZARUS ORIGIN SITE',
    roomLabels: [
      'SPECIMEN BAY',
      'BIO-ARCHIVE',
      'QUARANTINE',
      'GENOME LAB',
      'CHEM VAULT',
      'STASIS ANNEX',
      'NEURO WARD',
      'AUTOPSY ROOM',
    ],
    signSub: 'CONTAINMENT ZONE',
    podRoomLabel: 'CRYO POD BAY',
    exitSignSub: 'DUAL BIO-AUTH REQUIRED',
    propFlavor: 'bio',
    fogColor: 0x04070b,
    backgroundColor: 0x030609,
    ambientColor: 0x213644,
    ambientIntensity: 0.58,
    lightTubeColor: 0xbef2ff,
    specimenTint: 0x7c3e44,
    tankLiquid: 0x1ee69a,
    tankEmissive: 0x0b7a52,
    cryoGlow: 0x39e5c6,
    metalTint: 0x4a5c6a,
    wallPattern: 'panel',
    floorPattern: 'tile',
    wallPalette: {
      base: '#28343e',
      secondary: '#1c262e',
      seam: '#0e1419',
      accent: '#39e5c6',
      stain: '#541c10',
      hazard: '#b9831a',
    },
    floorPalette: {
      base: '#18222a',
      secondary: '#10181f',
      seam: '#090e12',
      accent: '#334654',
      stain: '#411612',
      hazard: '#b9831a',
    },
    ceilingPalette: {
      base: '#0f161c',
      secondary: '#0b1014',
      seam: '#060a0d',
      accent: '#2a3844',
      stain: '#101820',
      hazard: '#b9831a',
    },
  },
  {
    id: 'glacier',
    name: 'VAULT-9 // GLACIER ARRAY',
    tagline: 'PERMAFROST SAMPLE RECOVERY SITE',
    roomLabels: [
      'ICE CORE BAY',
      'FROST ARCHIVE',
      'WHITE QUARANTINE',
      'CRYO GENOMICS',
      'PERMAFROST VAULT',
      'GLACIER ANNEX',
      'SUBZERO WARD',
      'FREEZE AUTOPSY',
    ],
    signSub: 'SUB-ZERO CONTAINMENT',
    podRoomLabel: 'FROST POD BAY',
    exitSignSub: 'THERMAL SEAL DUAL AUTH',
    propFlavor: 'ice',
    fogColor: 0x060a10,
    backgroundColor: 0x04070d,
    ambientColor: 0x2c4258,
    ambientIntensity: 0.62,
    lightTubeColor: 0xd8f2ff,
    specimenTint: 0x5d7a8c,
    tankLiquid: 0x7fd4ff,
    tankEmissive: 0x1d5f86,
    cryoGlow: 0x8fd8ff,
    metalTint: 0x5d7284,
    wallPattern: 'strata',
    floorPattern: 'plate',
    wallPalette: {
      base: '#31404e',
      secondary: '#22303c',
      seam: '#101820',
      accent: '#8fd8ff',
      stain: '#27404f',
      hazard: '#9fb4c2',
    },
    floorPalette: {
      base: '#1c2731',
      secondary: '#141d26',
      seam: '#0a1016',
      accent: '#41576a',
      stain: '#2c4356',
      hazard: '#9fb4c2',
    },
    ceilingPalette: {
      base: '#121a22',
      secondary: '#0d141b',
      seam: '#070c11',
      accent: '#31414f',
      stain: '#131c25',
      hazard: '#9fb4c2',
    },
  },
  {
    id: 'abyss',
    name: 'TRENCH-3 // ABYSSAL SITE',
    tagline: 'HADAL ZONE PRESSURE LABORATORY',
    roomLabels: [
      'HADAL SPECIMENS',
      'SONAR ARCHIVE',
      'PRESSURE QUARANTINE',
      'BIOLUMEN LAB',
      'TRENCH VAULT',
      'DIVE ANNEX',
      'DEPTH WARD',
      'PRESSURE AUTOPSY',
    ],
    signSub: 'PRESSURE-SEALED ZONE',
    podRoomLabel: 'DIVE POD BAY',
    exitSignSub: 'PRESSURE EQUALIZE DUAL AUTH',
    propFlavor: 'abyss',
    fogColor: 0x03080c,
    backgroundColor: 0x020508,
    ambientColor: 0x1c3a4a,
    ambientIntensity: 0.55,
    lightTubeColor: 0x9ff2e0,
    specimenTint: 0x3e6a5e,
    tankLiquid: 0x27e0b8,
    tankEmissive: 0x0a5f4c,
    cryoGlow: 0x2ee6c0,
    metalTint: 0x3f5a63,
    wallPattern: 'riveted',
    floorPattern: 'fracture',
    wallPalette: {
      base: '#1e3038',
      secondary: '#152229',
      seam: '#080f13',
      accent: '#2ee6c0',
      stain: '#0e3a30',
      hazard: '#c2a13a',
    },
    floorPalette: {
      base: '#131f26',
      secondary: '#0d161c',
      seam: '#060b0e',
      accent: '#28444c',
      stain: '#0c2e26',
      hazard: '#c2a13a',
    },
    ceilingPalette: {
      base: '#0b1418',
      secondary: '#081013',
      seam: '#04080a',
      accent: '#1e343a',
      stain: '#0a161a',
      hazard: '#c2a13a',
    },
  },
  {
    id: 'ember',
    name: 'CORE-12 // EMBER FORGE',
    tagline: 'MAGMA-TAPPED THERMAL RESEARCH SITE',
    roomLabels: [
      'MAGMA CULTURES',
      'ASH ARCHIVE',
      'SCORCH QUARANTINE',
      'THERMAL GENOME',
      'CORE VAULT',
      'FORGE ANNEX',
      'BURN WARD',
      'CINDER AUTOPSY',
    ],
    signSub: 'THERMAL CONTAINMENT',
    podRoomLabel: 'FORGE POD BAY',
    exitSignSub: 'HEAT SHIELD DUAL AUTH',
    propFlavor: 'ember',
    fogColor: 0x0c0503,
    backgroundColor: 0x090302,
    ambientColor: 0x4a2c22,
    ambientIntensity: 0.6,
    lightTubeColor: 0xffd9a8,
    specimenTint: 0x8c4a32,
    tankLiquid: 0xff8a3d,
    tankEmissive: 0x8a3208,
    cryoGlow: 0xffa54d,
    metalTint: 0x6a4a3e,
    wallPattern: 'strata',
    floorPattern: 'fracture',
    wallPalette: {
      base: '#3a2a24',
      secondary: '#28191a',
      seam: '#140b09',
      accent: '#ff8a3d',
      stain: '#5e1c08',
      hazard: '#d4931b',
    },
    floorPalette: {
      base: '#241a16',
      secondary: '#180f0d',
      seam: '#0c0706',
      accent: '#4a332a',
      stain: '#3d1206',
      hazard: '#d4931b',
    },
    ceilingPalette: {
      base: '#160e0c',
      secondary: '#100a08',
      seam: '#080504',
      accent: '#2e1f1a',
      stain: '#1a0e0a',
      hazard: '#d4931b',
    },
  },
  {
    id: 'void',
    name: 'HALO-0 // ORBITAL RING',
    tagline: 'ZERO-G SPECIMEN ORBITAL PLATFORM',
    roomLabels: [
      'VOID SPECIMENS',
      'TELEMETRY ARCHIVE',
      'AIRLOCK QUARANTINE',
      'GRAV GENOME',
      'ALLOY VAULT',
      'ORBIT ANNEX',
      'SIGNAL WARD',
      'DECOMPRESSION AUTOPSY',
    ],
    signSub: 'VACUUM-RATED ZONE',
    podRoomLabel: 'ORBITAL POD BAY',
    exitSignSub: 'AIRLOCK CYCLE DUAL AUTH',
    propFlavor: 'void',
    fogColor: 0x070510,
    backgroundColor: 0x05030c,
    ambientColor: 0x33294f,
    ambientIntensity: 0.6,
    lightTubeColor: 0xd9c8ff,
    specimenTint: 0x5e4a7c,
    tankLiquid: 0xa78bfa,
    tankEmissive: 0x4c2f8a,
    cryoGlow: 0xb39dff,
    metalTint: 0x54496a,
    wallPattern: 'circuit',
    floorPattern: 'plate',
    wallPalette: {
      base: '#2b2440',
      secondary: '#1d1830',
      seam: '#0d0a18',
      accent: '#b39dff',
      stain: '#2a1440',
      hazard: '#8f7bd8',
    },
    floorPalette: {
      base: '#1b1728',
      secondary: '#120f1c',
      seam: '#080610',
      accent: '#332a4d',
      stain: '#221038',
      hazard: '#8f7bd8',
    },
    ceilingPalette: {
      base: '#100d1a',
      secondary: '#0b0913',
      seam: '#050409',
      accent: '#221c33',
      stain: '#120c1e',
      hazard: '#8f7bd8',
    },
  },
];

export const DEFAULT_THEME_ID = 'biolab';

export function getThemeById(id: string): LocationTheme {
  return LOCATION_THEMES.find((t) => t.id === id) ?? LOCATION_THEMES[0];
}

export function cycleThemeId(currentId: string): string {
  const idx = LOCATION_THEMES.findIndex((t) => t.id === currentId);
  const next = (idx + 1) % LOCATION_THEMES.length;
  return LOCATION_THEMES[next].id;
}

export function loadInitialThemeId(): string {
  try {
    const saved = window.localStorage.getItem('nigero_location');
    if (saved && LOCATION_THEMES.some((t) => t.id === saved)) return saved;
  } catch {
    // storage unavailable
  }
  return DEFAULT_THEME_ID;
}

export function saveThemeId(id: string): void {
  try {
    window.localStorage.setItem('nigero_location', id);
  } catch {
    // storage unavailable
  }
}

/** Human-readable sample names per flavor — shelf props "mean" different things. */
export const FLAVOR_SAMPLE_NAMES: Record<PropFlavor, string[]> = {
  bio: ['SPECIMEN-Δ7', 'HOST TISSUE', 'SERUM X-9', 'VECTOR SAMPLE', 'ORGAN CULTURE'],
  ice: ['ICE CORE 7', 'PERMAFROST', 'FROST SERUM', 'GLACIER CULTURE', 'SUBZERO TISSUE'],
  abyss: ['HADAL SAMPLE', 'BIOLUMEN STRAIN', 'TRENCH CORAL', 'PRESSURE CULTURE', 'ABYSSAL TISSUE'],
  ember: ['MAGMA CULTURE', 'THERMOPHILE X-2', 'ASH SERUM', 'CORE SAMPLE', 'CINDER TISSUE'],
  void: ['VOID ALLOY', 'ZERO-G CULTURE', 'SIGNAL SERUM', 'ORBITAL SAMPLE', 'VACUUM TISSUE'],
};
