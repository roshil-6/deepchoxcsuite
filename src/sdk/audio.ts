import { clamp } from './math';

export interface ToneOptions {
  from: number;
  to?: number;
  duration?: number;
  type?: OscillatorType;
  gain?: number;
  delay?: number;
}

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

  tone({ from, to = from, duration = 0.15, type = 'triangle', gain = 0.25, delay = 0 }: ToneOptions): void {
    if (!this.ctx || !this.out) return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(from, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + duration);
    osc.connect(this.envelope(t, duration, gain));
    osc.start(t);
    osc.stop(t + duration + 0.02);
  }
  burst(cutoff: number, duration = 0.2, gain = 0.3): void {
    if (!this.ctx || !this.out || !this.noise) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const f = this.ctx.createBiquadFilter();
    f.frequency.value = cutoff;
    src.connect(f).connect(this.envelope(t, duration, gain));
    src.start(t, Math.random() * 0.5);
    src.stop(t + duration + 0.02);
  }

  ui(): void { this.tone({ from: 520, to: 700, duration: 0.07, gain: 0.12 }); }
  hit(strength = 0.5): void {
    this.burst(400 + strength * 900, 0.12 + strength * 0.2, 0.2 + strength * 0.4);
    this.tone({ from: 130, to: 45, duration: 0.18, type: 'sine', gain: 0.3 * strength });
  }
  win(): void { [523, 659, 784, 1047].forEach((f, i) => this.tone({ from: f, duration: 0.24, delay: i * 0.1 })); }
  lose(): void { [392, 330, 262].forEach((f, i) => this.tone({ from: f, duration: 0.3, delay: i * 0.15 })); }

  engine(baseHz = 42, gain = 0.09): EngineVoice {
    if (!this.ctx || !this.out) return { set() {}, stop() {} };
    const ctx = this.ctx;
    const filter = ctx.createBiquadFilter();
    const amp = ctx.createGain();
    amp.gain.value = 0;
    filter.connect(amp).connect(this.out);
    const oscs = ([[1, 'sawtooth'], [2.01, 'square'], [0.5, 'triangle']] as const).map(([ratio, type]) => {
      const o = ctx.createOscillator();
      o.type = type;
      o.connect(filter);
      o.start();
      return { o, ratio };
    });
    const set = (rpm: number, load: number) => {
      const t = ctx.currentTime;
      const r = clamp(rpm, 0, 1);
      for (const { o, ratio } of oscs) o.frequency.setTargetAtTime(baseHz * (1 + r * 4) * ratio, t, 0.04);
      filter.frequency.setTargetAtTime(260 + r * 1400 + load * 1300, t, 0.05);
      amp.gain.setTargetAtTime(gain * (0.45 + 0.55 * load), t, 0.05);
    };
    set(0, 0);
    return {
      set,
      stop() {
        for (const { o } of oscs) o.stop();
        amp.disconnect();
      },
    };
  }

  noiseLoop(): NoiseVoice {
    if (!this.ctx || !this.out || !this.noise) return { set() {}, stop() {} };
    const { ctx } = this;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 0.8;
    const amp = ctx.createGain();
    amp.gain.value = 0;
    src.connect(filter).connect(amp).connect(this.out);
    src.start(0, Math.random());
    return {
      set(gain, cutoff) {
        amp.gain.setTargetAtTime(gain, ctx.currentTime, 0.05);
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
