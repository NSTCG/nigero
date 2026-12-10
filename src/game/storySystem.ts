import * as THREE from 'three';
import { createRng } from '../procgen/labGenerator';

/**
 * NIGERO // STORY MODE
 * ---------------------------------------------------------------------------
 * Backstory: Earth is 100% infected by Specimens — bio-mechanical parasites
 * grown from Project Lazarus's "cure" retrovirus. The last hope is a pair:
 * YOU and YOUR PARTNER — a couple sealed in cryo pods as the final immune
 * subjects. You wake with your memories ERASED on purpose. The facility is
 * full of memory triggers: TVs streaming fragmented voice logs & project
 * test recordings, lab props, and the pods themselves. Recover the fragments,
 * remember why you're here, and carry the cure out.
 */

export type FragmentKind = 'LOG' | 'TEST' | 'PROJECT' | 'MEMORY';

export interface StoryFragment {
  id: string;
  kind: FragmentKind;
  title: string;
  lines: string[];
}

/** Shuffled across the level's TVs — "bits and pieces", never all at once. */
export const STORY_FRAGMENTS: StoryFragment[] = [
  {
    id: 'log-001',
    kind: 'LOG',
    title: 'DAY 1 — THE FALL',
    lines: [
      'The spores fell like grey ash over every city on Earth.',
      'Eleven days later the crops failed. Twenty, the oceans.',
      'Command sealed us in Sector-7 and started counting subjects.',
    ],
  },
  {
    id: 'test-014',
    kind: 'TEST',
    title: 'MOTILITY TRIAL 014',
    lines: [
      'Specimen motility at ninety-four percent.',
      'It does not simply infect. It MIMICS. It wears the host nervous system like a suit.',
      'Recommendation: do not engage. Observe. Record.',
    ],
  },
  {
    id: 'proj-pairing',
    kind: 'PROJECT',
    title: 'PROJECT LAZARUS — PAIRING',
    lines: [
      'Single immune subjects reject the rewrite. Only a PAIR can synthesize the counteragent.',
      'Two subjects. One bond. Neural sync maintained through cryo.',
      'We need a couple. We need them asleep. We need them to forget.',
    ],
  },
  {
    id: 'mem-agree',
    kind: 'MEMORY',
    title: 'MEMORY FRAGMENT — THE AGREEMENT',
    lines: [
      'You volunteered together. Nobody asked. You both reached for the glass anyway.',
      '"Whatever we lose in the freeze — we find it again out there."',
      'That was your voice. That is your hand in the frost.',
    ],
  },
  {
    id: 'log-014',
    kind: 'LOG',
    title: 'PURGE PROTOCOL 08:00',
    lines: [
      'Containment breach triggers sector incineration.',
      'T-minus eight minutes from awakening. No extensions. No appeals.',
      'The automated voice will lie to you. It always does. Trust the logs.',
    ],
  },
  {
    id: 'test-031',
    kind: 'TEST',
    title: 'SERUM X-9 FIELD NOTE',
    lines: [
      'Serum X-9 failed. The Specimens adapt faster than we can synthesize.',
      'The answer was never in the serum. We kept looking in the wrong tank.',
      'Burn the X-9 notes. Someone will read them who should not.',
    ],
  },
  {
    id: 'proj-lasttwo',
    kind: 'PROJECT',
    title: 'THE LAST TWO',
    lines: [
      'Surface surveys: planet one hundred percent infected. No clean zone remains.',
      'Pod crew is the final attempt. Subject A and Subject B — the paired immune pair.',
      'If the pods open, humanity is already running out of tries.',
    ],
  },
  {
    id: 'mem-names',
    kind: 'MEMORY',
    title: 'MEMORY FRAGMENT — YOUR NAMES',
    lines: [
      'Cryo scrubbed the name tags. It could not scrub the rings.',
      'Look at your left hand. You were married before the freeze.',
      'Nobody in this facility knows that. Only the TVs remember.',
    ],
  },
  {
    id: 'log-022',
    kind: 'LOG',
    title: 'SPECIMEN ORIGIN — CLASSIFIED',
    lines: [
      'The Specimen began as a cure. Lazarus retrovirus, meant to rewrite plague cells.',
      'It worked. Too well. It rewrote the planet instead of the patient.',
      'What walks these halls is our own medicine, given a body.',
    ],
  },
  {
    id: 'test-047',
    kind: 'TEST',
    title: 'COUPLED NEURAL LINK 047',
    lines: [
      'Paired brainwaves stay synchronized through cryo. Confirmed again.',
      'Specimens react to the pair as a single signal. They hunt one, they hunt both.',
      'Stay close. It is terrifying. It is also the science.',
    ],
  },
  {
    id: 'proj-cure',
    kind: 'PROJECT',
    title: 'CURE VECTOR — FINAL',
    lines: [
      'The counteragent is not synthesized. It is GROWN — in the pair, rewritten by the pods.',
      'Two samples of paired blood, mixed outside the atmosphere, seed the clean zones.',
      'The cure has a heartbeat. Yours. Theirs. Get it to the boat.',
    ],
  },
  {
    id: 'mem-promise',
    kind: 'MEMORY',
    title: 'MEMORY FRAGMENT — THE PROMISE',
    lines: [
      'You promised at the airlock: whoever wakes first finds a way out.',
      'Whoever falls, the other does not stop. That was the whole contract.',
      'You already kept it once. In the freeze. You will keep it again.',
    ],
  },
  {
    id: 'log-031',
    kind: 'LOG',
    title: 'FINAL ARCHIVE ENTRY',
    lines: [
      'If you are reading this, the memory wipe worked as designed.',
      'Do not trust the automated voice. Trust the TVs. They were ours.',
      'Every fragment you recover is a piece of you coming home.',
    ],
  },
  {
    id: 'test-052',
    kind: 'TEST',
    title: 'AWAKENING ORDER 052',
    lines: [
      'Staggered awakening protocol: Subject A rises, Subject B follows within minutes.',
      'Both must reach the airlock. Dual biometric auth. No exceptions.',
      'Good luck, you two. You will need more than luck.',
    ],
  },
];

export const FINAL_REVELATION =
  'MEMORY COMPLETE — The cure was never in the serum. It is in the two of you. Now get to the boat.';

/** Awakening beats shown while the pod doors open (memory-loss framing). */
export const INTRO_BEATS: string[] = [
  'The pods open. Cold. Silent. An alarm you do not remember sounding.',
  "Your partner's pod is open too. Neither of you remembers why you are here.",
  'Earth below is lost — every surface wrapped in Specimens. You are the last immune pair.',
  'The facility remembers what you cannot. Find the logs. Remember. Escape. Carry the cure out.',
];

/** Deterministically shuffle fragments for a level seed. */
export function pickLevelFragments(seed: number, count: number): StoryFragment[] {
  const rng = createRng((seed ^ 0x5f3759df) >>> 0);
  const pool = [...STORY_FRAGMENTS];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, Math.max(1, Math.min(count, pool.length)));
}

/**
 * Diegetic story cinematic plane — attached to the active camera, used in
 * EVERY mode (PC / mobile / VR) so the memory-loss framing reads identically.
 * Typewriter beats over a dark glass panel with accent rule + vignette.
 */
export class StoryCinematic {
  public readonly mesh: THREE.Mesh;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly texture: THREE.CanvasTexture;

  private beats: string[] = [];
  private beatIdx = 0;
  private beatTimer = 0;
  private charCount = 0;
  private active = false;
  private fade = 0;
  private accent = '#39e5c6';
  private onDone: (() => void) | null = null;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 1024;
    this.canvas.height = 256;
    this.ctx = this.canvas.getContext('2d')!;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    // Crisp + flat: no mip blur, unaffected by room brightness
    this.texture.generateMipmaps = false;
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.magFilter = THREE.LinearFilter;

    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1.7, 0.42),
      new THREE.MeshBasicMaterial({
        map: this.texture,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
      })
    );
    this.mesh.renderOrder = 9999;
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
  }

  public start(beats: string[], accent: string, onDone: (() => void) | null): void {
    this.beats = beats;
    this.beatIdx = 0;
    this.beatTimer = 0;
    this.charCount = 0;
    this.active = true;
    this.fade = 0;
    this.accent = accent;
    this.onDone = onDone;
    this.mesh.visible = true;
  }

  public skip(): void {
    if (!this.active) return;
    this.finish();
  }

  public get isActive(): boolean {
    return this.active;
  }

  private finish(): void {
    this.active = false;
    this.mesh.visible = false;
    const cb = this.onDone;
    this.onDone = null;
    cb?.();
  }

  public update(dt: number): void {
    if (!this.active) return;
    this.fade = Math.min(1, this.fade + dt * 3);
    this.beatTimer += dt;

    const beat = this.beats[this.beatIdx] ?? '';
    // ~34 chars/sec typewriter
    this.charCount = Math.min(beat.length, Math.floor(this.beatTimer * 34));

    const beatDur = 1.4 + beat.length * 0.032;
    if (this.beatTimer >= beatDur) {
      this.beatIdx++;
      this.beatTimer = 0;
      this.charCount = 0;
      if (this.beatIdx >= this.beats.length) {
        this.finish();
        return;
      }
    }

    this.draw(beat.slice(0, this.charCount), this.beatIdx, this.beats.length);
    this.texture.needsUpdate = true;
  }

  private draw(text: string, idx: number, total: number): void {
    const { ctx, canvas } = this;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.globalAlpha = this.fade;

    // Dark glass panel
    ctx.fillStyle = 'rgba(5, 10, 16, 0.88)';
    ctx.fillRect(16, 16, canvas.width - 32, canvas.height - 32);
    ctx.strokeStyle = 'rgba(255,255,255,0.10)';
    ctx.lineWidth = 2;
    ctx.strokeRect(16, 16, canvas.width - 32, canvas.height - 32);

    // Accent rule + tag
    ctx.fillStyle = this.accent;
    ctx.fillRect(40, 44, 46, 5);
    ctx.font = 'bold 20px monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      `MEMORY SYNC // FRAGMENT ${idx + 1}/${total}`,
      100,
      48
    );

    // Beat text (wrapped)
    ctx.fillStyle = '#eef6f8';
    ctx.font = '600 30px monospace';
    const words = text.split(' ');
    let line = '';
    let y = 110;
    for (const w of words) {
      const test = line ? `${line} ${w}` : w;
      if (ctx.measureText(test).width > canvas.width - 96 && line) {
        ctx.fillText(line, 44, y);
        line = w;
        y += 42;
      } else {
        line = test;
      }
    }
    if (line) ctx.fillText(line, 44, y);

    // Cursor blink
    if (Math.floor(performance.now() / 400) % 2 === 0) {
      ctx.fillStyle = this.accent;
      ctx.fillRect(44 + ctx.measureText(line).width + 6, y - 14, 14, 28);
    }

    // Scanlines
    ctx.fillStyle = 'rgba(255,255,255,0.025)';
    for (let sy = 16; sy < canvas.height - 16; sy += 5) {
      ctx.fillRect(16, sy, canvas.width - 32, 1);
    }
    ctx.globalAlpha = 1;
  }
}