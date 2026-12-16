/**
 * Procedural audio: every sound effect and the music are synthesised with WebAudio at runtime
 * (no audio files). Created lazily on the first user gesture, as browsers require.
 */

export type MusicMood = 'menu' | 'fight' | 'shop' | 'off';

interface Voice {
  osc?: OscillatorNode;
  src?: AudioBufferSourceNode;
}

const A_MINOR = [0, 2, 3, 5, 7, 8, 10]; // natural minor intervals
const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfx!: GainNode;
  private music!: GainNode;
  private musicFilter!: BiquadFilterNode;
  private noise!: AudioBuffer;
  private muteReasons = new Set<string>();
  private musicVol = 0.55;
  private sfxVol = 0.8;
  private mood: MusicMood = 'off';
  private nextNoteTime = 0;
  private step = 0;
  private bar = 0;
  private timer: number | null = null;
  private lastPlayed = new Map<string, number>();
  /** Listener X (world) for stereo panning. */
  listenerX = 0;
  listenerZ = 0;
  /** Count of sound effects actually started (QA). */
  played = 0;

  get muted(): boolean {
    return this.muteReasons.size > 0;
  }

  get state(): string {
    return this.ctx?.state ?? 'locked';
  }

  /** Call from a user-gesture handler. Safe to call repeatedly. */
  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    this.ctx = ctx;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 4;
    this.master = ctx.createGain();
    this.master.connect(comp).connect(ctx.destination);
    this.sfx = ctx.createGain();
    this.sfx.connect(this.master);
    this.musicFilter = ctx.createBiquadFilter();
    this.musicFilter.type = 'lowpass';
    this.musicFilter.frequency.value = 18000;
    this.music = ctx.createGain();
    this.music.connect(this.musicFilter).connect(this.master);
    // 1 s of white noise, reused by every noisy sound.
    this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.applyVolumes();
    this.timer = window.setInterval(() => this.schedule(), 50);
  }

  get unlocked(): boolean {
    return this.ctx !== null;
  }

  setVolumes(music: number, sfx: number): void {
    this.musicVol = music;
    this.sfxVol = sfx;
    this.applyVolumes();
  }

  /** Mute for a named reason (ad, hidden tab, platform setting); unmuted when no reasons remain. */
  setMuted(reason: string, muted: boolean): void {
    if (muted) this.muteReasons.add(reason);
    else this.muteReasons.delete(reason);
    this.applyVolumes();
  }

  private applyVolumes(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const on = this.muteReasons.size === 0 ? 1 : 0;
    this.master.gain.setTargetAtTime(on, t, 0.05);
    this.music.gain.setTargetAtTime(this.musicVol * 0.5, t, 0.1);
    this.sfx.gain.setTargetAtTime(this.sfxVol, t, 0.05);
  }

  setMood(m: MusicMood): void {
    if (m === this.mood) return;
    this.mood = m;
    this.bar = 0;
  }

  /** Muffle the music during slow-motion highlights (0 = normal, 1 = full effect). */
  setSlowmo(k: number): void {
    if (!this.ctx) return;
    this.musicFilter.frequency.setTargetAtTime(18000 - 17400 * k, this.ctx.currentTime, 0.06);
  }

  // ------------------------------------------------------------- primitives

  private now(): number {
    return this.ctx!.currentTime;
  }

  /** Throttle identical sounds so mass events don't clip (min gap seconds). */
  private gate(key: string, gap: number): boolean {
    const t = this.now();
    if ((this.lastPlayed.get(key) ?? -1) + gap > t) return false;
    this.lastPlayed.set(key, t);
    return true;
  }

  private out(pan: number, bus: GainNode = this.sfx): AudioNode {
    const p = this.ctx!.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    p.connect(bus);
    return p;
  }

  private env(g: GainNode, t: number, a: number, peak: number, d: number): void {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  }

  private tone(type: OscillatorType, f0: number, f1: number, t: number, dur: number, vol: number, dest: AudioNode, attack = 0.005): Voice {
    const c = this.ctx!;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    const g = c.createGain();
    this.env(g, t, attack, vol, dur);
    o.connect(g).connect(dest);
    o.start(t);
    o.stop(t + attack + dur + 0.05);
    return { osc: o };
  }

  private noiseBurst(t: number, dur: number, vol: number, dest: AudioNode, filter: BiquadFilterType, f0: number, f1: number, q = 1, attack = 0.003): void {
    const c = this.ctx!;
    const s = c.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    const f = c.createBiquadFilter();
    f.type = filter;
    f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = c.createGain();
    this.env(g, t, attack, vol, dur);
    s.connect(f).connect(g).connect(dest);
    s.start(t, Math.random() * 0.5);
    s.stop(t + attack + dur + 0.05);
  }

  /** Stereo pan + distance attenuation from world position. */
  private spatial(x: number, z: number): { pan: number; vol: number } {
    const dx = x - this.listenerX;
    const dz = z - this.listenerZ;
    const d = Math.hypot(dx, dz);
    return { pan: dx / 22, vol: Math.max(0.25, 1 - d / 45) };
  }

  // ------------------------------------------------------------- sfx

  play(name: SfxName, x = this.listenerX, z = this.listenerZ, intensity = 1): void {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const fn = SFX[name];
    if (!fn) return;
    const gap = name === 'hit' || name === 'explode' ? 0.03 : 0.015;
    if (!this.gate(name, gap)) return;
    const { pan, vol } = this.spatial(x, z);
    this.played++;
    fn(this, this.now(), this.out(pan), vol * intensity);
  }

  /** Used by the SFX table. */
  _tone = (...a: Parameters<AudioEngine['tone']>) => this.tone(...a);
  _noise = (...a: Parameters<AudioEngine['noiseBurst']>) => this.noiseBurst(...a);

  // ------------------------------------------------------------- music

  private schedule(): void {
    const c = this.ctx;
    if (!c || c.state !== 'running' || this.mood === 'off') {
      if (c) this.nextNoteTime = c.currentTime + 0.1;
      return;
    }
    const bpm = this.mood === 'fight' ? 112 : 84;
    const sixteenth = 60 / bpm / 4;
    if (this.nextNoteTime < c.currentTime - 0.2) this.nextNoteTime = c.currentTime + 0.05;
    while (this.nextNoteTime < c.currentTime + 0.15) {
      this.musicStep(this.nextNoteTime, sixteenth);
      this.nextNoteTime += sixteenth;
      this.step = (this.step + 1) % 16;
      if (this.step === 0) this.bar++;
    }
  }

  /** Dark minor ostinato: drone bass, plucked arpeggio, taiko-like drums when fighting. */
  private musicStep(t: number, s16: number): void {
    const bus = this.music;
    const st = this.step;
    // Chord roots cycle i – VI – VII – v (A minor): A, F, G, E.
    const roots = [57, 53, 55, 52];
    const root = roots[this.bar % 4]!;
    const fight = this.mood === 'fight';

    if (st === 0) {
      // Bass drone for the bar.
      this.tone('sawtooth', midi(root - 24), midi(root - 24), t, s16 * 15, fight ? 0.16 : 0.11, this.lowpass(bus, 260), 0.04);
      this.tone('sine', midi(root - 12), midi(root - 12), t, s16 * 15, 0.12, bus, 0.08);
    }
    // Arpeggio: 8th notes (fight) or quarter notes (menu/shop).
    const every = fight ? 2 : 4;
    if (st % every === 0) {
      const pattern = [0, 2, 4, 7, 4, 2, 4, 9];
      const idx = (st / every + this.bar * 2) % pattern.length;
      const deg = pattern[idx]!;
      const oct = Math.floor(deg / 7);
      const note = root + A_MINOR[deg % 7]! + oct * 12;
      this.tone('triangle', midi(note), midi(note), t, s16 * (fight ? 2.2 : 3.6), fight ? 0.07 : 0.06, this.lowpass(bus, 2400), 0.004);
      if (!fight && st === 8) this.tone('sine', midi(note + 12), midi(note + 12), t, s16 * 6, 0.03, bus, 0.02);
    }
    if (fight) {
      // Taiko kick on 1, 7, 9(, 15 every other bar), snare/clack on 5 and 13.
      if (st === 0 || st === 6 || st === 8 || (st === 14 && this.bar % 2 === 1)) {
        this.tone('sine', 120, 42, t, 0.32, 0.5, bus, 0.002);
        this.noiseBurst(t, 0.05, 0.08, bus, 'lowpass', 900, 300);
      }
      if (st === 4 || st === 12) this.noiseBurst(t, 0.12, 0.12, bus, 'bandpass', 1800, 900, 0.9);
      if (st % 2 === 1) this.noiseBurst(t, 0.03, 0.025, bus, 'highpass', 7000, 7000);
    }
  }

  /** Lowpass filter feeding dest (also used by the SFX table). */
  lowpass(dest: AudioNode, f: number): AudioNode {
    const n = this.ctx!.createBiquadFilter();
    n.type = 'lowpass';
    n.frequency.value = f;
    n.connect(dest);
    return n;
  }

  dispose(): void {
    if (this.timer !== null) clearInterval(this.timer);
    void this.ctx?.close();
  }
}

type SfxFn = (a: AudioEngine, t: number, out: AudioNode, vol: number) => void;

const SFX = {
  fireball: (a, t, o, v) => {
    a._noise(t, 0.28, 0.35 * v, o, 'bandpass', 600, 2400, 1.2, 0.01);
    a._tone('sine', 180, 70, t, 0.18, 0.25 * v, o);
  },
  hook: (a, t, o, v) => {
    for (let i = 0; i < 5; i++) a._noise(t + i * 0.035, 0.03, 0.18 * v, o, 'bandpass', 3800 + i * 300, 3000, 6);
    a._tone('square', 900, 400, t, 0.12, 0.05 * v, o);
  },
  hookHit: (a, t, o, v) => {
    a._tone('triangle', 1400, 700, t, 0.15, 0.15 * v, o);
    a._noise(t, 0.12, 0.25 * v, o, 'bandpass', 2600, 1200, 4);
  },
  blink: (a, t, o, v) => {
    a._tone('sine', 300, 1800, t, 0.22, 0.18 * v, o, 0.01);
    a._tone('triangle', 1200, 2600, t + 0.05, 0.25, 0.06 * v, o, 0.02);
  },
  homing: (a, t, o, v) => {
    a._tone('square', 520, 780, t, 0.25, 0.06 * v, o, 0.02);
    a._tone('sine', 1040, 1560, t, 0.3, 0.08 * v, o, 0.02);
  },
  charge: (a, t, o, v) => {
    a._noise(t, 0.4, 0.4 * v, o, 'bandpass', 300, 3000, 0.8, 0.03);
    a._tone('sawtooth', 90, 180, t, 0.3, 0.08 * v, o);
  },
  wall: (a, t, o, v) => {
    for (const f of [660, 990, 1320]) a._tone('triangle', f, f * 1.01, t, 0.6, 0.06 * v, o, 0.01);
    a._noise(t, 0.2, 0.08 * v, o, 'highpass', 5000, 3000);
  },
  reflect: (a, t, o, v) => {
    a._tone('triangle', 1800, 2400, t, 0.15, 0.12 * v, o);
    a._tone('sine', 3600, 3600, t, 0.2, 0.05 * v, o);
  },
  hit: (a, t, o, v) => {
    a._noise(t, 0.12, 0.45 * v, o, 'lowpass', 3000, 400, 1);
    a._tone('sine', 160, 50, t, 0.16, 0.45 * v, o);
  },
  slam: (a, t, o, v) => {
    a._tone('sine', 110, 40, t, 0.2, 0.4 * v, o);
    a._noise(t, 0.08, 0.25 * v, o, 'lowpass', 1500, 300);
  },
  explode: (a, t, o, v) => {
    a._noise(t, 0.35, 0.3 * v, o, 'lowpass', 2200, 200, 0.7);
    a._tone('sine', 90, 35, t, 0.3, 0.3 * v, o);
  },
  blocked: (a, t, o, v) => {
    a._tone('square', 300, 200, t, 0.08, 0.1 * v, o);
    a._noise(t, 0.06, 0.2 * v, o, 'bandpass', 2000, 1500, 3);
  },
  lava: (a, t, o, v) => {
    a._noise(t, 0.5, 0.35 * v, o, 'lowpass', 900, 150, 1, 0.02);
    for (let i = 0; i < 4; i++) a._tone('sine', 220 + i * 60, 90, t + i * 0.07, 0.08, 0.12 * v, o);
  },
  death: (a, t, o, v) => {
    a._noise(t, 0.9, 0.5 * v, o, 'lowpass', 1600, 80, 0.8, 0.02);
    a._tone('sawtooth', 220, 40, t, 0.8, 0.12 * v, o);
    a._noise(t + 0.05, 0.6, 0.12 * v, o, 'highpass', 6000, 2500);
  },
  ringWarn: (a, t, o, v) => {
    a._tone('sawtooth', 55, 50, t, 1.4, 0.2 * v, a.lowpass(o, 400), 0.2);
    a._noise(t, 1.2, 0.15 * v, o, 'lowpass', 300, 120, 1, 0.3);
  },
  collapse: (a, t, o, v) => {
    a._noise(t, 1.6, 0.6 * v, o, 'lowpass', 900, 60, 0.7, 0.01);
    a._tone('sine', 70, 28, t, 1.4, 0.5 * v, o);
    for (let i = 0; i < 5; i++) a._noise(t + 0.1 + i * 0.13, 0.06, 0.2 * v, o, 'bandpass', 1200 + i * 200, 600, 2);
  },
  meteorFall: (a, t, o, v) => {
    a._tone('sine', 2400, 300, t, 1.3, 0.12 * v, o, 0.05);
    a._noise(t + 0.4, 0.9, 0.12 * v, o, 'bandpass', 3000, 600, 1.5, 0.3);
  },
  meteorImpact: (a, t, o, v) => {
    a._noise(t, 1.0, 0.7 * v, o, 'lowpass', 2600, 90, 0.7, 0.005);
    a._tone('sine', 85, 30, t, 0.9, 0.6 * v, o);
    a._noise(t, 0.12, 0.3 * v, o, 'highpass', 4000, 2000);
  },
  gust: (a, t, o, v) => {
    a._noise(t, 2.2, 0.16 * v, o, 'bandpass', 500, 1400, 0.7, 0.6);
  },
  rumble: (a, t, o, v) => {
    a._noise(t, 1.1, 0.35 * v, o, 'lowpass', 220, 60, 1, 0.05);
    a._tone('sine', 48, 36, t, 1.0, 0.3 * v, o, 0.05);
  },
  rune: (a, t, o, v) => {
    [72, 76, 79, 84].forEach((n, i) => a._tone('triangle', midi(n), midi(n), t + i * 0.06, 0.35, 0.1 * v, o));
  },
  runeSpawn: (a, t, o, v) => {
    a._tone('sine', midi(84), midi(96), t, 0.5, 0.05 * v, o, 0.05);
  },
  roundStart: (a, t, o, v) => {
    a._tone('sine', 98, 96, t, 2.2, 0.35 * v, o, 0.005);
    a._tone('triangle', 196, 194, t, 1.6, 0.12 * v, o);
    a._noise(t, 0.4, 0.15 * v, o, 'bandpass', 500, 300, 2);
  },
  countdown: (a, t, o, v) => {
    a._tone('triangle', 660, 660, t, 0.12, 0.12 * v, o);
  },
  highlight: (a, t, o, v) => {
    a._tone('sine', 70, 30, t, 1.4, 0.5 * v, o, 0.01);
    a._noise(t, 0.8, 0.25 * v, o, 'lowpass', 4000, 200, 0.7);
    a._tone('sawtooth', 440, 110, t, 0.9, 0.05 * v, o);
  },
  victory: (a, t, o, v) => {
    [60, 64, 67, 72, 76, 79].forEach((n, i) => a._tone('triangle', midi(n), midi(n), t + i * 0.09, 0.9, 0.11 * v, o));
    a._tone('sine', midi(48), midi(48), t, 1.6, 0.2 * v, o);
  },
  defeat: (a, t, o, v) => {
    [64, 60, 57, 52].forEach((n, i) => a._tone('triangle', midi(n), midi(n), t + i * 0.16, 0.7, 0.1 * v, o));
  },
  click: (a, t, o, v) => {
    a._tone('triangle', 900, 1200, t, 0.05, 0.08 * v, o);
  },
  buy: (a, t, o, v) => {
    [76, 83, 88].forEach((n, i) => a._tone('triangle', midi(n), midi(n), t + i * 0.05, 0.25, 0.09 * v, o));
    a._noise(t, 0.12, 0.05 * v, o, 'highpass', 8000, 6000);
  },
  deny: (a, t, o, v) => {
    a._tone('square', 220, 180, t, 0.15, 0.06 * v, o);
  },
} satisfies Record<string, SfxFn>;

export type SfxName = keyof typeof SFX;

export const audio = new AudioEngine();
