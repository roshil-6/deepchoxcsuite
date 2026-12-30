import { AudioEngine } from '@/sdk/audio';
import { Haptics } from '@/sdk/haptics';
import { InputHub } from '@/sdk/input';
import { clearOf, computeLayout, controlRegions, type ControlRegion, type Layout } from '@/sdk/layout';
import { FixedLoop } from '@/sdk/loop';
import { guessTier, QualityGovernor, type QualityTier } from '@/sdk/quality';
import { createRng } from '@/sdk/rng';
import { Session } from '@/sdk/session';
import { assistOn, scoringOf, type Store } from '@/sdk/store';
import type { GameInstance, GameManifest, GameModule, HudState, MatchResult, MatchSetup } from '@/sdk/types';

export interface HostOptions {
  root: HTMLElement;
  stage: HTMLElement;
  surface: HTMLElement;
  manifest: GameManifest;
  load: () => Promise<GameModule>;
  setup: MatchSetup;
  store: Store;
  reducedMotion: boolean;
  onChange: () => void;
}

export function initialTier(store: Store): QualityTier {
  const q = store.get().settings.quality;
  if (q !== 'auto') return q;
  const memory = (navigator as { deviceMemory?: number }).deviceMemory ?? 8;
  return guessTier(matchMedia('(pointer: coarse)').matches, navigator.hardwareConcurrency || 8, memory);
}

/** Runs one game from loading to exit. The Preact overlay only reads from it. */
export class MatchController {
  readonly session = new Session();
  readonly input = new InputHub();
  readonly audio: AudioEngine;
  layout: Layout;
  regions: ControlRegion[] = [];
  hud: HudState | null = null;
  tutorialStep = 0;
  result: MatchResult | null = null;
  newBest = false;
  stats = { fps: 0, drawCalls: 0, triangles: 0, tier: 'high' as QualityTier };

  private instance: GameInstance | null = null;
  private readonly loop: FixedLoop;
  private readonly governor: QualityGovernor;
  private readonly cleanup: (() => void)[] = [];
  private setup: MatchSetup;
  private raf = 0;
  private last = 0;
  private alpha = 0;
  private dirty = false;
  private dead = false;
  /** The phone is upright: the game waits, whatever screen it is on. */
  private held = false;
  private frames = 0;
  private window = 0;

  constructor(private readonly o: HostOptions) {
    this.setup = o.setup;
    this.audio = new AudioEngine(() => o.store.get().settings.volume);
    this.governor = new QualityGovernor(initialTier(o.store));
    this.stats.tier = this.governor.tier;
    this.layout = this.measure();
    const buttons = o.manifest.controls.buttons.map((b) => b.id);
    this.loop = new FixedLoop((dt) => {
      if (!this.active) return;
      this.input.poll(buttons);
      this.instance!.update(dt);
    });
  }

  async init(): Promise<void> {
    const { o } = this;
    this.audio.unlock();
    this.input.configure(o.manifest.controls);
    this.relayout();
    this.cleanup.push(this.input.attach(o.surface));
    const observer = new ResizeObserver(() => this.relayout());
    observer.observe(o.root);
    const hide = () => { if (document.hidden) this.pause(); };
    document.addEventListener('visibilitychange', hide);
    this.cleanup.push(() => observer.disconnect(), () => document.removeEventListener('visibilitychange', hide));
    try {
      const mod = await o.load();
      if (this.dead) return;
      const slug = o.manifest.slug;
      const instance = await mod.create({
        container: o.stage,
        input: this.input,
        audio: this.audio,
        haptics: new Haptics(() => o.store.get().settings.haptics),
        reducedMotion: o.reducedMotion,
        motionBlur: () => o.store.get().settings.motionBlur,
        assist: (id) => assistOn(o.store.get(), o.manifest, id),
        quality: () => this.governor.tier,
        layout: () => this.layout,
        random: createRng,
        setHud: (hud) => { this.hud = hud; this.dirty = true; },
        completeTutorialStep: (id) => this.completeStep(id),
        finish: (r) => this.finish(r),
        save: {
          get: (fallback) => (o.store.get().saves[slug] as typeof fallback | undefined) ?? fallback,
          set: (value) => o.store.update((d) => ({ saves: { ...d.saves, [slug]: value } })),
        },
      });
      // Exit may have been pressed while the game was still loading.
      if (this.dead) return instance.destroy();
      this.instance = instance;
      instance.resize(this.layout);
      instance.start(this.setup);
      o.store.recordPlay(slug);
      this.session.send(this.setup.tutorial && o.manifest.tutorial.length ? 'loadedWithTutorial' : 'loaded');
      this.last = performance.now();
      this.raf = requestAnimationFrame(this.frame);
      if (this.held) this.audio.suspend();
      o.onChange();
    } catch (error) {
      console.error(`Could not start ${o.manifest.slug}`, error);
      if (this.dead) return;
      this.session.send('fail');
      o.onChange();
    }
  }

  private readonly frame = (now: number) => {
    // A frame's timestamp can be older than the end of a long load. Time never runs backwards.
    const dt = Math.max(0, now - this.last) / 1000;
    this.last = now;
    try {
      if (this.active) this.alpha = this.loop.advance(Math.min(dt, 0.25));
      this.instance!.render(this.alpha, this.active ? dt : 0);
    } catch (error) {
      console.error('The game stopped', error);
      this.session.send('fail');
      this.o.onChange();
      return;
    }
    if (this.active) this.showTouches();
    if (this.active && this.o.store.get().settings.quality === 'auto') {
      const tier = this.governor.sample(dt);
      if (tier) { this.instance!.setQuality?.(tier); this.stats.tier = tier; this.relayout(); }
    }
    this.frames++;
    this.window += dt;
    if (this.window >= 0.5) {
      this.stats = { ...this.stats, fps: Math.round(this.frames / this.window), ...this.instance!.stats?.() };
      this.frames = this.window = 0;
      this.dirty = true;
    }
    if (this.dirty) { this.dirty = false; this.o.onChange(); }
    this.raf = requestAnimationFrame(this.frame);
  };

  private get active(): boolean { return this.session.running && !this.held; }

  /** Turning a phone upright pauses the match. One that had not begun starts when the phone is turned back. */
  hold(on: boolean): void {
    if (on === this.held) return;
    this.held = on;
    if (on) { this.pause(); return; }
    if (this.session.running) this.audio.resume();
  }
  /** Buttons light up and the circle follows the thumb, straight on the elements so no redraw is needed. */
  private showTouches(): void {
    for (const el of this.o.root.querySelectorAll<HTMLElement>('[data-control]')) {
      const id = el.dataset.control!;
      el.classList.toggle('held', this.input.touch.held(id));
      const knob = el.querySelector<HTMLElement>('i');
      if (!knob) continue;
      const { x, y } = this.input.touch.stick(id);
      knob.style.translate = `${Math.round(x * 78)}% ${Math.round(-y * 78)}%`;
    }
  }

  pause(): void {
    if (!this.session.send('pause')) return;
    this.input.setEnabled(false);
    this.instance?.pause?.();
    this.audio.suspend();
    this.o.onChange();
  }
  resume(): void {
    if (!this.session.send('resume')) return;
    this.input.setEnabled(true);
    this.instance?.resume?.();
    this.audio.resume();
    this.o.onChange();
  }
  rematch(): void {
    if (!this.session.send('rematch')) return;
    this.begin({ ...this.setup, seed: (this.setup.seed * 31 + 7) >>> 0, tutorial: false });
  }
  /** The stage that a win has just opened, or null. */
  get next(): number | null {
    const level = this.o.manifest.levels.find((l) => l.id === this.setup.level);
    return this.result?.outcome === 'win' && this.setup.stage < (level?.stages ?? 1) ? this.setup.stage + 1 : null;
  }
  get scoring(): 'points' | 'time' { return scoringOf(this.o.manifest, this.setup.level); }
  nextStage(): void {
    const stage = this.next;
    if (stage && this.session.send('rematch')) this.begin({ ...this.setup, stage, tutorial: false });
  }
  skipTutorial(): void {
    if (!this.session.send('tutorialDone')) return;
    const slug = this.o.manifest.slug;
    this.o.store.update((d) => ({ tutorials: [...new Set([...d.tutorials, slug])] }));
    this.begin({ ...this.setup, tutorial: false });
  }

  effects(): Record<string, boolean> { return this.instance?.effects?.() ?? {}; }
  setEffect(name: string, on: boolean): void { this.instance?.setEffect?.(name, on); this.o.onChange(); }

  destroy(): void {
    this.dead = true;
    cancelAnimationFrame(this.raf);
    this.cleanup.forEach((fn) => fn());
    this.instance?.destroy();
    this.instance = null;
    this.audio.close();
  }

  private begin(setup: MatchSetup): void {
    this.setup = setup;
    this.result = null;
    this.newBest = false;
    this.loop.reset();
    this.input.settle();
    this.input.setEnabled(true);
    this.audio.resume();
    this.instance!.start(setup);
    if (this.held) this.audio.suspend();
    this.o.onChange();
  }

  private completeStep(id: string): void {
    const steps = this.o.manifest.tutorial;
    if (this.session.state !== 'tutorial' || steps[this.tutorialStep]?.id !== id) return;
    this.audio.ui();
    this.tutorialStep++;
    if (this.tutorialStep >= steps.length) this.skipTutorial();
    else this.dirty = true;
  }

  private finish(result: MatchResult): void {
    if (!this.session.send('finish')) return;
    this.input.setEnabled(false);
    this.result = result;
    const { manifest, store } = this.o;
    if (result.score !== null) {
      const entry = {
        name: store.get().name, value: result.score, level: this.setup.level, at: Date.now(),
        difficulty: manifest.bots && !manifest.levels.find((l) => l.id === this.setup.level)?.stages ? this.setup.difficulty : null,
      };
      if (store.addScore(manifest.slug, entry, this.scoring)) this.newBest = true;
      if (this.next) store.unlockStage(manifest.slug, this.setup.level, this.next);
    }
    if (result.outcome === 'lose') this.audio.lose();
    else this.audio.win();
    this.o.onChange();
  }

  private measure(): Layout {
    return computeLayout(this.o.root.clientWidth, this.o.root.clientHeight);
  }
  private relayout(): void {
    this.layout = this.measure();
    // The host's padding is the notch and home bar, which thumbs and eyes should not have to reach under.
    const p = getComputedStyle(this.o.root);
    const edge = { left: parseFloat(p.paddingLeft) || 0, right: parseFloat(p.paddingRight) || 0, bottom: parseFloat(p.paddingBottom) || 0 };
    this.regions = controlRegions(clearOf(this.layout, edge), this.o.manifest.controls);
    this.input.touch.setRegions(this.regions);
    this.instance?.resize(this.layout);
    this.o.onChange();
  }
}
