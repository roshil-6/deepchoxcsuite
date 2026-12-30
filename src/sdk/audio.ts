import { engineLoop, type EngineSound } from './engines';
import { clamp } from './math';

export interface ToneOptions {
  from: number;
  to?: number;
  duration?: number;
  type?: OscillatorType;
  gain?: number;
  delay?: number;
  /** Takes the edge off square and sawtooth notes. */
  cutoff?: number;
}
/** Notes that sound together or in turn. */
export type Cue = readonly ToneOptions[];
/** The same note settings over several pitches, `step` seconds apart. */
export const notes = (pitches: readonly number[], step: number, o: Omit<ToneOptions, 'from' | 'to' | 'delay'> = {}): Cue =>
  pitches.map((from, i) => ({ ...o, from, delay: i * step }));

/** The sounds every game needs, in that game's own voice. */
export interface SoundStyle {
  light: Cue;
  go: Cue;
  win: Cue;
  lose: Cue;
  ui: Cue;
  /** What a knock is made of: brightness of the crunch, and the note of the thud under it. */
  hit: { crunch: number; thud: number };
}
const PLAIN: SoundStyle = {
  light: [{ from: 440, duration: 0.18, type: 'square', gain: 0.1 }],
  go: [{ from: 880, duration: 0.5, type: 'square', gain: 0.13 }],
  win: notes([523, 659, 784, 1047], 0.1, { duration: 0.24 }),
  lose: notes([392, 330, 262], 0.15, { duration: 0.3 }),
  ui: [{ from: 520, to: 700, duration: 0.07, gain: 0.12 }],
  hit: { crunch: 900, thud: 130 },
};

export interface EngineVoice {
  /** rpm 0..1, load 0..1 */
  set(rpm: number, load: number): void;
  stop(): void;
}

/** Looping filtered noise: tyre squeal, wind, rain. */
export interface NoiseVoice {
  set(gain: number, cutoff: number): void;
  stop(): void;
}

/** Everything is synthesised, so there are no audio files to download or license. */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  /** Each game sets its own as it loads. */
  style: SoundStyle = PLAIN;
  constructor(private readonly volume: () => number) {}

  /** Must run inside a user gesture. */
  unlock(): void {
    if (!this.ctx) {
      if (typeof AudioContext === 'undefined') return;
      this.ctx = new AudioContext();
      const limiter = this.ctx.createDynamicsCompressor();
      this.out = this.ctx.createGain();
      this.out.connect(limiter).connect(this.ctx.destination);
      const n = this.ctx.sampleRate;
      this.noise = this.ctx.createBuffer(1, n, n);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    }
    this.refresh();
    this.resume();
  }
  refresh(): void {
    if (this.ctx && this.out) this.out.gain.setTargetAtTime(this.volume(), this.ctx.currentTime, 0.02);
  }
  // Quitting can close the context while a suspend or resume is still pending, which rejects it.
  suspend(): void { this.ctx?.suspend().catch(() => {}); }
  resume(): void { this.ctx?.resume().catch(() => {}); }
  close(): void {
    void this.ctx?.close();
    this.ctx = this.out = this.noise = null;
  }

  tone({ from, to = from, duration = 0.15, type = 'triangle', gain = 0.25, delay = 0, cutoff }: ToneOptions): void {
    if (!this.ctx || !this.out) return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(from, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + duration);
    let last: AudioNode = osc;
    if (cutoff) {
      const f = this.ctx.createBiquadFilter();
      f.frequency.value = cutoff;
      last = osc.connect(f);
    }
    last.connect(this.envelope(t, duration, gain));
    osc.start(t);
    osc.stop(t + duration + 0.02);
  }
  cue(c: Cue): void { for (const n of c) this.tone(n); }
  burst(cutoff: number, duration = 0.2, gain = 0.3, type: BiquadFilterType = 'lowpass'): void {
    if (!this.ctx || !this.out || !this.noise) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = cutoff;
    src.connect(f).connect(this.envelope(t, duration, gain));
    src.start(t, Math.random() * 0.5);
    src.stop(t + duration + 0.02);
  }

  light(): void { this.cue(this.style.light); }
  go(): void { this.cue(this.style.go); }
  ui(): void { this.cue(this.style.ui); }
  hit(strength = 0.5): void {
    const { crunch, thud } = this.style.hit;
    this.burst(crunch * (0.45 + strength), 0.12 + strength * 0.2, 0.2 + strength * 0.4);
    this.tone({ from: thud, to: thud * 0.35, duration: 0.18, type: 'sine', gain: 0.3 * strength });
  }
  win(): void { this.cue(this.style.win); }
  lose(): void { this.cue(this.style.lose); }

  /** `pitch` moves the whole engine, so a rival never sits on the player's note. */
  engine(sound: EngineSound, gain = 0.09, pitch = 1): EngineVoice {
    if (!this.ctx || !this.out) return { set() {}, stop() {} };
    const ctx = this.ctx;
    const { wave, hz } = engineLoop(sound, ctx.sampleRate);
    const buffer = ctx.createBuffer(1, wave.length, ctx.sampleRate);
    buffer.copyToChannel(wave, 0);
    const drive = ctx.createWaveShaper();
    drive.curve = Float32Array.from({ length: 257 }, (_, i) => Math.tanh((i / 128 - 1) * sound.drive) / Math.tanh(sound.drive));
    const filter = ctx.createBiquadFilter();
    const amp = ctx.createGain();
    amp.gain.value = 0;
    let last: AudioNode = drive;
    for (const b of sound.body) {
      const f = ctx.createBiquadFilter();
      f.type = 'peaking';
      f.frequency.value = b.hz;
      f.gain.value = b.db;
      f.Q.value = b.q;
      last = last.connect(f);
    }
    last.connect(filter).connect(amp).connect(this.out);
    const sources = (sound.beat ? [1, 1 + sound.beat] : [1]).map((detune, i) => {
      const s = ctx.createBufferSource();
      s.buffer = buffer;
      s.loop = true;
      s.connect(drive);
      s.start(0, i * 0.13);
      return { s, detune };
    });
    const turbo = sound.turbo ? ctx.createOscillator() : null;
    const whistle = ctx.createGain();
    whistle.gain.value = 0;
    if (turbo) { turbo.type = 'sine'; turbo.connect(whistle).connect(this.out); turbo.start(); }
    let boost = 0;
    let before = ctx.currentTime;
    const [idle, flat] = sound.cycle;
    const set = (rpm: number, load: number) => {
      const t = ctx.currentTime;
      const r = clamp(rpm, 0, 1);
      for (const { s, detune } of sources) s.playbackRate.setTargetAtTime(((idle + (flat - idle) * r) * pitch * detune) / hz, t, 0.04);
      filter.frequency.setTargetAtTime(sound.open[0] + r * sound.open[1] + load * sound.open[2], t, 0.05);
      amp.gain.setTargetAtTime(gain * (sound.coast + (1 - sound.coast) * load), t, 0.05);
      if (!turbo) return;
      const dt = Math.min(0.1, t - before);
      before = t;
      if (load < 0.2 && boost > 0.42) {
        this.burst(2600, 0.34, gain * 1.6 * boost, 'bandpass');
        boost *= 0.25;
      }
      boost += (load * r - boost) * Math.min(1, dt * 1.7);
      turbo.frequency.setTargetAtTime(1500 + boost * 4300, t, 0.05);
      whistle.gain.setTargetAtTime(gain * 0.16 * boost * boost, t, 0.06);
    };
    set(0, 0);
    return {
      set,
      stop() {
        for (const { s } of sources) s.stop();
        turbo?.stop();
        amp.disconnect();
        whistle.disconnect();
      },
    };
  }

  /** A higher `q` narrows the hiss until it sings, like a sliding tyre. */
  noiseLoop(q = 0.8): NoiseVoice {
    if (!this.ctx || !this.out || !this.noise) return { set() {}, stop() {} };
    const { ctx } = this;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = q;
    const level = Math.sqrt(q / 0.8);
    const amp = ctx.createGain();
    amp.gain.value = 0;
    src.connect(filter).connect(amp).connect(this.out);
    src.start(0, Math.random());
    return {
      set(gain, cutoff) {
        amp.gain.setTargetAtTime(gain * level, ctx.currentTime, 0.05);
        filter.frequency.setTargetAtTime(cutoff, ctx.currentTime, 0.05);
      },
      stop() { src.stop(); amp.disconnect(); },
    };
  }

  private envelope(t: number, duration: number, gain: number): GainNode {
    const g = this.ctx!.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    g.connect(this.out!);
    return g;
  }
}
