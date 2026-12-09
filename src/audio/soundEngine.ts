import type { SpecimenAudio } from '../game/specimen';

export type MusicCue =
  | 'none'
  | 'intro'
  | 'walking'
  | 'found_specimen'
  | 'chasing'
  | 'died'
  | 'going_out';

const MUSIC_CONFIG: Record<
  Exclude<MusicCue, 'none'>,
  { url: string; loop: boolean; volume: number; fadeSec: number }
> = {
  intro: { url: './music/intro.mp3', loop: true, volume: 0.44, fadeSec: 0.9 },
  walking: {
    url: './music/walking.mp3',
    loop: true,
    volume: 0.36,
    fadeSec: 0.85,
  },
  found_specimen: {
    url: './music/chasing.mp3?v=4',
    loop: true,
    volume: 0.56,
    fadeSec: 0.03,
  },
  chasing: {
    url: './music/chasing.mp3?v=4',
    loop: true,
    volume: 0.54,
    fadeSec: 0.03,
  },
  died: { url: './music/died.mp3', loop: false, volume: 0.52, fadeSec: 0.55 },
  going_out: {
    url: './music/going_out.mp3?v=4',
    loop: true,
    volume: 0.5,
    fadeSec: 1.0,
  },
};

/**
 * Lab & Player Procedural Web Audio + YuE2 Dynamic Soundtrack Engine.
 * (All Specimen-specific sounds live inside src/game/specimen.ts via SpecimenAudio.)
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private reverbSend: GainNode | null = null;
  private distortionCurve: Float32Array<ArrayBuffer> | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private specimenAudio: SpecimenAudio | null = null;

  private musicBuffers = new Map<Exclude<MusicCue, 'none'>, AudioBuffer>();
  private musicLoading = new Map<
    Exclude<MusicCue, 'none'>,
    Promise<AudioBuffer | null>
  >();
  private desiredCue: MusicCue = 'none';
  private activeCue: MusicCue = 'none';
  private activeMusicSrc: AudioBufferSourceNode | null = null;
  private activeMusicGain: GainNode | null = null;
  private musicToken = 0;
  private foundSpecimenUntilMs = 0;
  private lastFoundStingMs = -99999;
  private chaseHoldUntilMs = 0;
  private pausedDuck = false;

  private droneOsc1: OscillatorNode | null = null;
  private droneOsc2: OscillatorNode | null = null;
  private droneGain: GainNode | null = null;
  private escapeMusicTimer: number | null = null;
  private escapeSurfSrc: AudioBufferSourceNode | null = null;
  private escapeSurfGain: GainNode | null = null;

  private lastHeartbeat = 0;
  private lastFlicker = 0;
  private lastAmbientStinger = 0;
  private muted = false;

  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      this.syncSpecimenAudioBinding();
      if (this.desiredCue !== 'none' && this.activeCue !== this.desiredCue) {
        this.setMusicCue(this.desiredCue);
      }
      return;
    }
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.44;

    const compressor = this.ctx.createDynamicsCompressor();
    compressor.threshold.value = -10;
    compressor.ratio.value = 8;
    this.master.connect(compressor);
    compressor.connect(this.ctx.destination);

    this.musicBus = this.ctx.createGain();
    this.musicBus.gain.value = this.pausedDuck ? 0.36 : 1.0;
    this.musicBus.connect(this.master);

    const delay = this.ctx.createDelay(1.0);
    delay.delayTime.value = 0.24;
    const feedback = this.ctx.createGain();
    feedback.gain.value = 0.38;
    const echoFilter = this.ctx.createBiquadFilter();
    echoFilter.type = 'lowpass';
    echoFilter.frequency.value = 1800;

    this.reverbSend = this.ctx.createGain();
    this.reverbSend.gain.value = 0.45;
    this.reverbSend.connect(delay);
    delay.connect(echoFilter);
    echoFilter.connect(feedback);
    feedback.connect(delay);
    echoFilter.connect(this.master);

    this.distortionCurve = this.makeDistortionCurve(65);
    this.noiseBuffer = this.makeNoiseBuffer(2.0);
    this.syncSpecimenAudioBinding();
    this.preloadAllMusic();
    if (this.desiredCue !== 'none') {
      this.setMusicCue(this.desiredCue);
    }
  }

  private preloadAllMusic(): void {
    (Object.keys(MUSIC_CONFIG) as Exclude<MusicCue, 'none'>[]).forEach((cue) => {
      void this.loadMusicBuffer(cue);
    });
  }

  private loadMusicBuffer(
    cue: Exclude<MusicCue, 'none'>
  ): Promise<AudioBuffer | null> {
    const cached = this.musicBuffers.get(cue);
    if (cached) return Promise.resolve(cached);
    const pending = this.musicLoading.get(cue);
    if (pending) return pending;
    if (typeof fetch !== 'function' || !this.ctx) {
      return Promise.resolve(null);
    }

    const p = fetch(MUSIC_CONFIG[cue].url)
      .then((res) => (res.ok ? res.arrayBuffer() : null))
      .then((buf) => (buf && this.ctx ? this.ctx.decodeAudioData(buf) : null))
      .then((decoded) => {
        if (decoded) this.musicBuffers.set(cue, decoded);
        return decoded;
      })
      .catch(() => null);
    this.musicLoading.set(cue, p);
    return p;
  }

  public get currentDesiredCue(): MusicCue {
    return this.desiredCue;
  }

  public setMusicCue(cue: MusicCue): void {
    this.desiredCue = cue;
    if (!this.ctx || !this.musicBus) return;
    if (cue === this.activeCue && this.activeMusicSrc !== null) return;

    if (cue === 'none') {
      this.musicToken += 1;
      this.fadeOutActiveMusic(0.5);
      this.activeCue = 'none';
      return;
    }

    // Cues wired to the same backing audio stay seamlessly locked without restarting.
    if (
      this.activeMusicSrc !== null &&
      this.activeCue !== 'none' &&
      MUSIC_CONFIG[cue].url === MUSIC_CONFIG[this.activeCue].url
    ) {
      this.activeCue = cue;
      return;
    }

    const myToken = ++this.musicToken;
    void this.loadMusicBuffer(cue).then((buf) => {
      if (
        !buf ||
        myToken !== this.musicToken ||
        this.desiredCue !== cue ||
        !this.ctx ||
        !this.musicBus
      ) {
        return;
      }
      const cfg = MUSIC_CONFIG[cue];
      this.fadeOutActiveMusic(cfg.fadeSec);

      const now = this.ctx.currentTime;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(cfg.volume, now + cfg.fadeSec);

      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      if (cfg.loop) {
        src.loop = true;
        // Skip tiny MP3 encoder frame padding at boundaries for click-free seamless looping
        src.loopStart = 0.025;
        src.loopEnd = Math.max(0.4, buf.duration - 0.025);
      } else {
        src.onended = () => {
          if (this.activeMusicSrc === src) {
            this.activeMusicSrc = null;
            this.activeMusicGain = null;
            this.activeCue = 'none';
          }
        };
      }

      src.connect(g);
      g.connect(this.musicBus);
      src.start(now, cfg.loop ? 0.025 : 0);

      this.activeMusicSrc = src;
      this.activeMusicGain = g;
      this.activeCue = cue;
    });
  }

  private fadeOutActiveMusic(fadeSec: number): void {
    if (!this.ctx || !this.activeMusicSrc || !this.activeMusicGain) return;
    const oldSrc = this.activeMusicSrc;
    const oldGain = this.activeMusicGain;
    this.activeMusicSrc = null;
    this.activeMusicGain = null;
    const now = this.ctx.currentTime;
    try {
      oldGain.gain.cancelScheduledValues(now);
      oldGain.gain.setValueAtTime(Math.max(0.001, oldGain.gain.value), now);
      oldGain.gain.linearRampToValueAtTime(0.0001, now + fadeSec);
      oldSrc.stop(now + fadeSec + 0.05);
    } catch {
      // Ignore already stopped source
    }
  }

  public setPausedDuck(paused: boolean): void {
    this.pausedDuck = paused;
    if (this.musicBus && this.ctx) {
      this.musicBus.gain.setTargetAtTime(
        paused ? 0.36 : 1.0,
        this.ctx.currentTime,
        0.12
      );
    }
  }

  public notifySpecimenFound(nowMs: number): void {
    if (nowMs - this.lastFoundStingMs > 9000) {
      this.lastFoundStingMs = nowMs;
      this.foundSpecimenUntilMs = nowMs + 3900;
      this.chaseHoldUntilMs = Math.max(this.chaseHoldUntilMs, nowMs + 5200);
      this.setMusicCue('found_specimen');
    }
  }

  public resetMusicEncounterState(): void {
    this.foundSpecimenUntilMs = 0;
    this.chaseHoldUntilMs = 0;
    this.lastFoundStingMs = -99999;
  }

  public updateMusicState(
    phase: string,
    monsterState: string,
    nowMs: number
  ): void {
    if (phase === 'menu' || phase === 'waking') {
      this.setPausedDuck(false);
      this.setMusicCue('intro');
    } else if (phase === 'paused') {
      this.setPausedDuck(true);
    } else if (phase === 'escaping' || phase === 'level-complete') {
      this.setPausedDuck(false);
      this.setMusicCue('going_out');
    } else if (phase === 'game-over') {
      this.setPausedDuck(false);
      this.setMusicCue('died');
    } else if (phase === 'playing') {
      this.setPausedDuck(false);
      if (monsterState === 'CHASE') {
        this.chaseHoldUntilMs = Math.max(this.chaseHoldUntilMs, nowMs + 1600);
      }
      if (nowMs < this.foundSpecimenUntilMs) {
        this.setMusicCue('found_specimen');
      } else if (monsterState === 'CHASE' || nowMs < this.chaseHoldUntilMs) {
        this.setMusicCue('chasing');
      } else {
        this.setMusicCue('walking');
      }
    }
  }

  public bindSpecimenAudio(sa: SpecimenAudio): void {
    this.specimenAudio = sa;
    sa.setMuted(this.muted);
    this.syncSpecimenAudioBinding();
  }

  private syncSpecimenAudioBinding(): void {
    if (
      this.specimenAudio &&
      this.ctx &&
      this.master &&
      this.distortionCurve &&
      this.noiseBuffer
    ) {
      this.specimenAudio.bindAudioContext(
        this.ctx,
        this.master,
        this.reverbSend,
        this.distortionCurve,
        this.noiseBuffer
      );
    }
  }

  private makeDistortionCurve(amount: number): Float32Array<ArrayBuffer> {
    const n = 1024;
    const curve = new Float32Array(new ArrayBuffer(n * 4));
    for (let i = 0; i < n; i++) {
      const x = (i * 2) / n - 1;
      curve[i] =
        ((3 + amount) * x * 20 * (Math.PI / 180)) /
        (Math.PI + amount * Math.abs(x));
    }
    return curve;
  }

  private makeNoiseBuffer(seconds: number): AudioBuffer {
    const ctx = this.ctx!;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buf;
  }

  setMuted(m: boolean): void {
    this.muted = m;
    this.specimenAudio?.setMuted(m);
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(m ? 0 : 0.42, this.ctx.currentTime, 0.05);
    }
  }

  startAmbientDrone(): void {
    // Sub-level rumble kept ultra-gentle so YuE2 exploration backing track sits clear
    if (!this.ctx || !this.master || this.droneOsc1) return;
    const now = this.ctx.currentTime;
    this.droneGain = this.ctx.createGain();
    this.droneGain.gain.setValueAtTime(0.001, now);
    this.droneGain.gain.linearRampToValueAtTime(0.022, now + 2.0);

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 95;

    this.droneOsc1 = this.ctx.createOscillator();
    this.droneOsc1.type = 'sine';
    this.droneOsc1.frequency.value = 36.71; // D1 tonic root

    this.droneOsc2 = this.ctx.createOscillator();
    this.droneOsc2.type = 'triangle';
    this.droneOsc2.frequency.value = 73.42; // D2 octave root

    this.droneOsc1.connect(lp);
    this.droneOsc2.connect(lp);
    lp.connect(this.droneGain);
    this.droneGain.connect(this.master);

    this.droneOsc1.start();
    this.droneOsc2.start();
  }

  stopAmbientDrone(): void {
    if (!this.ctx || !this.droneOsc1) return;
    try {
      this.droneOsc1.stop();
      this.droneOsc2?.stop();
    } catch {
      // Ignore
    }
    this.droneOsc1.disconnect();
    this.droneOsc2?.disconnect();
    this.droneGain?.disconnect();
    this.droneOsc1 = null;
    this.droneOsc2 = null;
    this.droneGain = null;
  }

  /**
   * Cold ocean surf blended underneath the eerie, melancholic 'going_out' cue
   * when the Exit Airlock opens onto the night sea and the waiting boat.
   */
  startRelaxingEscapeMusic(): void {
    this.stopAmbientDrone();
    this.stopRelaxingEscapeMusic();
    this.setMusicCue('going_out');
    if (!this.ctx || !this.master || this.muted) return;

    // Quiet filtered surf under the melancholic ending cue
    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      src.loop = true;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 380;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, this.ctx.currentTime);
      g.gain.linearRampToValueAtTime(0.032, this.ctx.currentTime + 1.8);
      src.connect(lp);
      lp.connect(g);
      g.connect(this.master);
      src.start();
      this.escapeSurfSrc = src;
      this.escapeSurfGain = g;
    }
  }

  stopRelaxingEscapeMusic(): void {
    if (this.escapeMusicTimer !== null) {
      clearInterval(this.escapeMusicTimer);
      this.escapeMusicTimer = null;
    }
    if (this.escapeSurfSrc) {
      try {
        this.escapeSurfSrc.stop();
      } catch {
        // Ignore
      }
      this.escapeSurfSrc.disconnect();
      this.escapeSurfGain?.disconnect();
      this.escapeSurfSrc = null;
      this.escapeSurfGain = null;
    }
  }

  private playTone(
    freq: number,
    endFreq: number,
    duration: number,
    type: OscillatorType,
    volume = 0.25,
    echo = false
  ): void {
    if (!this.ctx || !this.master || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(this.master);
    if (echo && this.reverbSend) gain.connect(this.reverbSend);
    osc.start(now);
    osc.stop(now + duration);
  }

  private playNoiseBurst(
    duration: number,
    filterType: BiquadFilterType,
    freqStart: number,
    freqEnd: number,
    q: number,
    volume: number,
    echo = false
  ): void {
    if (!this.ctx || !this.master || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(freqStart, now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + duration);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    if (echo && this.reverbSend) gain.connect(this.reverbSend);
    src.start(now);
    src.stop(now + duration);
  }

  // Concert D scale-synced SFX (locks harmonically with D modal soundtrack)
  playPodWake(): void {
    this.playNoiseBurst(1.1, 'bandpass', 1760, 440, 1.8, 0.22, true);
    this.playTone(146.83, 587.33, 0.9, 'sawtooth', 0.14, true); // D3 -> D5
    setTimeout(() => this.playTone(587.33, 293.66, 0.45, 'sine', 0.14), 250); // D5 -> D4
  }

  playShelfOpen(hasKey: boolean): void {
    this.playNoiseBurst(0.18, 'bandpass', 740, 293.66, 2.5, 0.18);
    this.playTone(146.83, 73.42, 0.24, 'triangle', 0.2); // D3 -> D2
    if (hasKey) {
      setTimeout(() => this.playTone(587.33, 880.0, 0.28, 'sine', 0.24, true), 140); // D5 -> A5
    }
  }

  playKeyPickupAndLevelUp(): void {
    this.playTone(587.33, 1174.66, 0.25, 'sine', 0.25, true); // D5 -> D6
    setTimeout(() => {
      this.playTone(440.0, 220.0, 0.55, 'sawtooth', 0.28, true); // A4 -> A3
      this.specimenAudio?.playScream(1.0, true);
    }, 200);
  }

  playHideToggle(entering: boolean): void {
    this.playNoiseBurst(0.14, 'lowpass', 880, 293.66, 1.5, 0.16);
    this.playTone(entering ? 220.0 : 146.83, entering ? 110.0 : 293.66, 0.16, 'square', 0.12); // A3/D3
  }

  playReviveSuccess(): void {
    this.playTone(293.66, 587.33, 0.32, 'triangle', 0.24, true); // D4 -> D5
    setTimeout(() => this.playTone(440.0, 880.0, 0.25, 'sine', 0.22, true), 180); // A4 -> A5
  }

  playExitDiscovered(): void {
    this.playTone(440.0, 587.33, 0.18, 'sine', 0.2, true); // A4 -> D5
    setTimeout(() => this.playTone(587.33, 880.0, 0.22, 'sine', 0.2, true), 140); // D5 -> A5
  }

  playScanTick(progress: number): void {
    // Steps cleanly up D Mixolydian scale (D4 E4 F#4 A4 B4 D5 F#5 A5)
    const dScale = [293.66, 329.63, 369.99, 440.0, 493.88, 587.33, 739.99, 880.0];
    const idx = Math.min(dScale.length - 1, Math.floor(progress * dScale.length));
    const f = dScale[idx];
    this.playTone(f, f * 1.015, 0.06, 'sine', 0.09);
  }

  playVictory(): void {
    // Hollow D minor resolution (D4 - F4 - A4 - D5) for the eerie 'going out' theme
    [293.66, 349.23, 440.0, 587.33].forEach((f, idx) => {
      setTimeout(() => this.playTone(f, f * 1.004, 0.85, 'triangle', 0.16, true), idx * 240);
    });
  }

  playHeartbeat(nowMs: number, proximity01: number): void {
    if (proximity01 <= 0.08) return;
    const interval = 920 - proximity01 * 560;
    if (nowMs - this.lastHeartbeat < interval) return;
    this.lastHeartbeat = nowMs;
    const vol = 0.1 + proximity01 * 0.32;
    this.playTone(73.42, 36.71, 0.15, 'sine', vol); // D2 -> D1
    setTimeout(() => this.playTone(55.0, 36.71, 0.13, 'sine', vol * 0.78), 135); // A1 -> D1
  }

  playLightFlickerZap(nowMs: number, intensity01: number): void {
    if (intensity01 <= 0.25) return;
    if (nowMs - this.lastFlicker < 380 + Math.random() * 520) return;
    this.lastFlicker = nowMs;
    this.playNoiseBurst(0.06, 'highpass', 2349, 1174.66, 2.0, 0.09 * intensity01);
    this.playTone(146.83 + (Math.random() > 0.5 ? 73.42 : 0), 73.42, 0.06, 'sawtooth', 0.06 * intensity01);
  }

  maybePlayAmbientHorror(nowMs: number): void {
    if (nowMs - this.lastAmbientStinger < 9500 + Math.random() * 9000) return;
    this.lastAmbientStinger = nowMs;
    const roll = Math.random();
    if (roll < 0.4) {
      // D4 -> A3 spectral fifth drop
      this.playTone(293.66, 220.0, 1.1, 'triangle', 0.08, true);
    } else if (roll < 0.75) {
      this.playNoiseBurst(1.4, 'bandpass', 587.33, 293.66, 4.5, 0.09, true);
    } else {
      // D Phrygian minor-2nd tension shimmer (D5 + Eb5)
      this.playTone(587.33, 554.37, 1.3, 'sawtooth', 0.032, true);
      this.playTone(622.25, 587.33, 1.3, 'sawtooth', 0.028, true);
    }
  }

  // ---- STORY MODE SFX: TV voice logs, memory recovery, location shifts ----

  /** CRT static burst when an archive TV powers on / advances a fragment. */
  playTvStatic(volume = 0.4): void {
    this.playNoiseBurst(0.1, 'bandpass', 1400, 320, 1.4, 0.16 * volume);
    this.playTone(932.33, 659.25, 0.07, 'square', 0.05 * volume);
  }

  /** Warm ascending chime when a memory fragment is fully recovered. */
  playMemoryChime(): void {
    this.playTone(587.33, 587.33, 0.16, 'sine', 0.18, true); // D5
    setTimeout(() => this.playTone(880.0, 880.0, 0.2, 'sine', 0.18, true), 130); // A5
    setTimeout(() => this.playTone(1174.66, 1174.66, 0.3, 'sine', 0.16, true), 260); // D6
  }

  /** Deep whoosh + rising shimmer when the facility LOCATION re-renders. */
  playLocationShift(): void {
    this.playNoiseBurst(0.55, 'lowpass', 900, 110, 0.9, 0.22, true);
    this.playTone(146.83, 293.66, 0.6, 'sawtooth', 0.08, true); // D3 -> D4
    setTimeout(() => this.playTone(440.0, 587.33, 0.4, 'triangle', 0.1, true), 220);
  }
}
