import { describe, expect, it, vi } from 'vitest';
import { BOT_PROFILES, DelayedView } from '@/sdk/bot';
import { InputHub, TouchRouter } from '@/sdk/input';
import { clearOf, computeLayout, controlRegions, type Rect } from '@/sdk/layout';
import { FixedLoop } from '@/sdk/loop';
import { damp, deadzone, Shake } from '@/sdk/math';
import { createNoise2, fbm } from '@/sdk/noise';
import { ParticleSystem } from '@/sdk/particles';
import { loadPhysics } from '@/sdk/physics';
import { Pool } from '@/sdk/pool';
import { QualityGovernor } from '@/sdk/quality';
import { createRng } from '@/sdk/rng';
import { Session } from '@/sdk/session';
import { emptySave, formatScore, parseSave, rankScores, SAVE_KEY, Store, type ScoreEntry, openStage } from '@/sdk/store';
import type { ControlScheme } from '@/sdk/types';

describe('fixed loop', () => {
  it('runs the same number of steps at 30, 60 and 144 Hz', () => {
    for (const hz of [30, 60, 144]) {
      let n = 0;
      const loop = new FixedLoop(() => n++);
      for (let i = 0; i < hz * 2; i++) loop.advance(1 / hz);
      expect(Math.abs(n - 120)).toBeLessThanOrEqual(1);
    }
  });
  it('drops the backlog after a stall', () => {
    const step = vi.fn();
    const loop = new FixedLoop(step);
    loop.advance(10);
    expect(step).toHaveBeenCalledTimes(5);
    loop.advance(1 / 60);
    expect(step).toHaveBeenCalledTimes(6);
  });
});

describe('seeded randomness', () => {
  it('repeats for a seed and differs between seeds', () => {
    const take = (s: number) => { const r = createRng(s); return [r.next(), r.next(), r.int(1, 6)]; };
    expect(take(7)).toEqual(take(7));
    expect(take(7)).not.toEqual(take(8));
  });
  it('keeps values in range and shuffles without loss', () => {
    const r = createRng(1);
    const seen = new Set(Array.from({ length: 500 }, () => r.int(1, 6)));
    expect([...seen].sort()).toEqual([1, 2, 3, 4, 5, 6]);
    expect(r.shuffle([1, 2, 3, 4, 5]).sort()).toEqual([1, 2, 3, 4, 5]);
    expect(() => r.pick([])).toThrow();
  });
  it('makes continuous, repeatable, bounded noise', () => {
    const n = createNoise2(4);
    expect(createNoise2(4)(1.3, 2.7)).toBe(n(1.3, 2.7));
    for (let i = 0; i < 2000; i++) {
      const v = fbm(n, i * 0.173, i * -0.091);
      expect(Math.abs(v)).toBeLessThanOrEqual(1.1);
      expect(Math.abs(fbm(n, i * 0.173 + 1e-4, i * -0.091) - v)).toBeLessThan(0.01);
    }
  });
});

const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const inside = (a: Rect, b: Rect) => a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h;

describe('layout and touch controls', () => {
  const scheme: ControlScheme = { stick: 'x', buttons: [{ id: 'accel', label: 'Go' }, { id: 'brake', label: 'Brake' }, { id: 'a', label: 'Boost' }] };
  const sizes = [[360, 640], [390, 844], [740, 360], [1440, 900], [3840, 2160], [5120, 1440], [320, 1200]] as const;
  it('keeps every control inside the stage, never overlapping', () => {
    for (const [w, h] of sizes) for (const stick of ['x', 'dual'] as const) {
      const { stage } = computeLayout(w, h);
      const regions = controlRegions(stage, { ...scheme, stick });
      regions.forEach((r, i) => {
        expect(inside(r, stage), `${w}x${h} ${r.id}`).toBe(true);
        expect(Math.min(r.w, r.h)).toBeGreaterThanOrEqual(48);
        regions.slice(i + 1).forEach((o) => expect(overlaps(r, o), `${w}x${h} ${stick} ${r.id}/${o.id}`).toBe(false));
      });
    }
  });
  it('fills the screen, with bezels only on extreme shapes', () => {
    expect(computeLayout(390, 844)).toMatchObject({ bezel: 'none', stage: { x: 0, y: 0, w: 390, h: 844 } });
    expect(computeLayout(5120, 1440).bezel).toBe('sides');
    expect(computeLayout(320, 1200).bezel).toBe('ends');
  });
  it('keeps each finger on the control it landed on', () => {
    const regions = controlRegions(computeLayout(390, 844).stage, scheme);
    const router = new TouchRouter();
    router.setRegions(regions);
    const at = (id: string) => { const r = regions.find((q) => q.id === id)!; return [r.x + r.w / 2, r.y + r.h / 2] as const; };
    router.down(1, ...at('stick'));
    router.down(2, ...at('accel'));
    // The steering thumb slides right across the Go button.
    router.move(1, ...at('accel'));
    expect(router.stick('stick').x).toBe(1);
    router.up(2);
    expect(router.held('accel')).toBe(false);
    router.up(1);
    expect(router.stick('stick').x).toBe(0);
  });
});

describe('keyboard', () => {
  it('takes letters and arrows alike', () => {
    const hub = new InputHub();
    hub.configure({ stick: 'x', buttons: [] });
    hub.keyDown('KeyD'); hub.keyDown('ArrowUp');
    expect([hub.player().x, hub.player().held('accel')]).toEqual([1, true]);
    hub.release();
    hub.keyDown('ArrowRight'); hub.keyDown('KeyW');
    expect([hub.player().x, hub.player().held('accel')]).toEqual([1, true]);
  });
  it('reports a press once and releases everything when disabled', () => {
    const hub = new InputHub();
    hub.configure({ stick: 'x', buttons: [] });
    hub.keyDown('Space');
    hub.poll(['a']); hub.poll(['a']);
    const p = hub.player();
    expect([p.pressed('a'), p.pressed('a'), p.held('a')]).toEqual([true, false, true]);
    // A new match keeps what is still held, without a fresh press.
    hub.settle(); hub.poll(['a']);
    expect([p.pressed('a'), p.held('a')]).toEqual([false, true]);
    hub.setEnabled(false);
    expect(hub.player().held('a')).toBe(false);
    expect(hub.keyDown('Space')).toBe(false);
  });
  it('gives a pilot two separate sticks', () => {
    const hub = new InputHub();
    hub.configure({ stick: 'dual', buttons: [] });
    hub.keyDown('KeyW'); hub.keyDown('ArrowLeft');
    expect(hub.player()).toMatchObject({ x: 0, y: 1, x2: -1, y2: 0 });
  });
});

describe('session', () => {
  const run = (...e: Parameters<Session['send']>[0][]) => { const s = new Session(); return [e.map((x) => s.send(x)), s.state] as const; };
  it('plays, pauses, resumes, finishes and rematches', () => {
    expect(run('loaded', 'pause', 'resume', 'finish', 'rematch')).toEqual([[true, true, true, true, true], 'playing']);
  });
  it('returns to the tutorial after a pause', () => expect(run('loadedWithTutorial', 'pause', 'resume')[1]).toBe('tutorial'));
  it('ignores events that make no sense', () => {
    expect(run('loaded', 'finish', 'finish', 'pause')).toEqual([[true, true, false, false], 'result']);
    expect(run('resume')).toEqual([[false], 'loading']);
  });
});

describe('saves and scores', () => {
  const kv = (raw: string | null = null) => { let v = raw; return { getItem: () => v, setItem: (_: string, x: string) => { v = x; }, read: () => v }; };
  const entry = (value: number, at = value, level = 'a'): ScoreEntry => ({ name: 'P', value, at, level, difficulty: null });
  it('survives corrupt and partial data without losing valid fields', () => {
    expect(parseSave('{oops')).toEqual(emptySave());
    const d = parseSave(JSON.stringify({ favourites: ['x'], recent: 'bad', settings: { volume: 0.2 } }));
    expect(d.favourites).toEqual(['x']);
    expect(d.recent).toEqual([]);
    expect(d.settings).toEqual({ ...emptySave().settings, volume: 0.2 });
  });
  it('carries a name and helmet over from saves that held two players, and loses nothing', () => {
    const old = { version: 1, names: ['Asha', 'Ravi'], avatars: [3, 5], scores: { g: [entry(900)] }, setups: { g: { players: 2, difficulty: 'hard', level: 'a' } } };
    const disk = kv(JSON.stringify(old));
    const s = new Store(disk);
    expect(s.get()).toMatchObject({ name: 'Asha', avatar: 3, scores: old.scores });
    s.update(() => ({ name: 'Asha K' }));
    expect(JSON.parse(disk.read()!)).toMatchObject({ names: ['Asha', 'Ravi'], name: 'Asha K' });
    expect(new Store(disk).get().name).toBe('Asha K');
    expect(parseSave(JSON.stringify({ names: ['Player 1', 'Player 2'] })).name).toBe('Player');
    expect(parseSave(JSON.stringify({ name: 7, avatar: 'x' }))).toEqual(emptySave());
  });
  it('keeps playing when storage throws', () => {
    const s = new Store({ getItem: () => { throw new Error('no'); }, setItem: () => { throw new Error('full'); } });
    s.toggleFavourite('a');
    expect(s.get().favourites).toEqual(['a']);
  });
  it('persists across sessions', () => {
    const disk = kv();
    new Store(disk).recordPlay('a', 5);
    expect(new Store(disk).get().recent).toEqual([{ slug: 'a', at: 5 }]);
    expect(SAVE_KEY).toBe('slipway.save');
  });
  it('ranks by time or points, caps each level and flags bests', () => {
    const s = new Store(null);
    expect(s.addScore('g', entry(900), 'time')).toBe(true);
    expect(s.addScore('g', entry(950), 'time')).toBe(false);
    expect(s.addScore('g', entry(100, 1, 'b'), 'time')).toBe(true);
    expect(s.addScore('g', entry(NaN), 'time')).toBe(false);
    for (let i = 0; i < 20; i++) s.addScore('g', entry(800 - i), 'time');
    expect(s.get().scores.g!.filter((e) => e.level === 'a')).toHaveLength(10);
    expect(s.get().scores.g!.filter((e) => e.level === 'b')).toHaveLength(1);
    expect(rankScores([entry(1), entry(3), entry(2)], 'points').map((e) => e.value)).toEqual([3, 2, 1]);
  });
  it('formats times without rounding to 60 seconds', () => {
    expect(formatScore(59999.6, 'time')).toBe('1:00.000');
    expect(formatScore(83045, 'time')).toBe('1:23.045');
  });
});

describe('stages', () => {
  const level = { id: 'hill', name: 'Hill', stages: 5 };
  it('open one at a time, never close again, and survive a reload', () => {
    const kv = new Map<string, string>();
    const io = { getItem: (k: string) => kv.get(k) ?? null, setItem: (k: string, v: string) => void kv.set(k, v) };
    const s = new Store(io);
    expect(openStage(s.get(), 'g', level)).toBe(1);
    s.unlockStage('g', 'hill', 3);
    s.unlockStage('g', 'hill', 2);
    expect(openStage(new Store(io).get(), 'g', level)).toBe(3);
  });
  it('stay within the level, whatever the save says', () => {
    const at = (v: unknown) => openStage(parseSave(JSON.stringify({ stages: { 'g/hill': v } })), 'g', level);
    expect([at(99), at(-4), at('x'), at(null), at(2.7)]).toEqual([5, 1, 1, 1, 2]);
    expect(openStage(parseSave(null), 'g', { id: 'flat', name: 'Flat' })).toBe(1);
  });
});

describe('effects and helpers', () => {
  it('ages, moves and removes particles, and refuses overflow', () => {
    const p = new ParticleSystem(2);
    const base = { x: 0, y: 0, z: 0, vx: 1, vy: 0, vz: 0, size: 1, r: 1, g: 1, b: 1 };
    expect([p.emit({ ...base, life: 0.1 }), p.emit({ ...base, x: 5, life: 1, gravity: 10 }), p.emit({ ...base, life: 1 })]).toEqual([true, true, false]);
    p.update(0.2);
    expect(p.count).toBe(1);
    expect(p.position[0]).toBeCloseTo(5.2);
    expect(p.position[1]).toBeLessThan(0);
  });
  it('caps and reuses pooled objects', () => {
    const pool = new Pool(() => ({}), 1);
    const a = pool.acquire()!;
    expect(pool.acquire()).toBeUndefined();
    pool.release(a); pool.release(a);
    expect(pool.acquire()).toBe(a);
    expect(pool.acquire()).toBeUndefined();
  });
  it('damps the same regardless of frame rate', () => {
    let a = 0;
    for (let i = 0; i < 10; i++) a = damp(a, 1, 5, 0.01);
    expect(a).toBeCloseTo(damp(0, 1, 5, 0.1));
    expect(deadzone(0.1)).toBe(0);
    expect(deadzone(-1)).toBeCloseTo(-1);
  });
  it('does not shake with reduced motion', () => {
    const s = new Shake(false);
    s.add(1);
    expect(Math.abs(s.sample(0.1).x)).toBe(0);
  });
  it('shows bots only old information, with better judgement at higher levels', () => {
    const v = new DelayedView<number>(0.2);
    expect(v.observe(0, 1)).toBeUndefined();
    v.observe(0.1, 2);
    expect(v.observe(0.2, 3)).toBe(1);
    expect(v.observe(0.35, 4)).toBe(2);
    const { easy, medium, hard } = BOT_PROFILES;
    expect(easy.reaction > medium.reaction && medium.reaction > hard.reaction).toBe(true);
    expect(easy.error > medium.error && medium.error > hard.error).toBe(true);
  });
  it('lowers quality when slow and does not bounce back', () => {
    const g = new QualityGovernor('high');
    const run = (fps: number, s: number) => { for (let i = 0; i < fps * s; i++) g.sample(1 / fps); };
    run(60, 5); expect(g.tier).toBe('high');
    run(30, 2.5); expect(g.tier).toBe('medium');
    run(60, 40); expect(g.tier).toBe('medium');
    g.sample(3); expect(g.tier).toBe('medium');
  });
  it('steps Rapier identically twice', async () => {
    const R = await loadPhysics();
    const drop = () => {
      const w = new R.World({ x: 0, y: -9.81, z: 0 });
      w.createCollider(R.ColliderDesc.cuboid(5, 0.5, 5).setTranslation(0, -0.5, 0));
      const b = w.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(0, 3, 0));
      w.createCollider(R.ColliderDesc.ball(0.5), b);
      for (let i = 0; i < 240; i++) w.step();
      const y = b.translation().y;
      w.free();
      return y;
    };
    expect(drop()).toBe(drop());
    expect(drop()).toBeCloseTo(0.5, 1);
  });
});

describe('buttons on a phone on its side', () => {
  const scheme = { stick: 'x' as const, buttons: ['accel', 'brake', 'a', 'c', 'b'].map((id) => ({ id, label: id })) };
  it('keeps them apart, off the vehicle in the middle, with Go largest and the rare ones small', () => {
    for (const [w, h] of [[568, 320], [667, 331], [844, 340], [844, 390], [932, 430]] as const) {
      const r = controlRegions(computeLayout(w, h).stage, scheme);
      const at = (id: string) => r.find((c) => c.id === id)!;
      r.forEach((a, i) => r.slice(i + 1).forEach((b) => expect(overlaps(a, b), `${w}x${h} ${a.id}/${b.id}`).toBe(false)));
      for (const id of ['brake', 'a', 'c', 'b']) expect(at(id).w).toBeLessThan(at('accel').w);
      for (const b of r.filter((c) => c.kind === 'button')) { expect(b.x).toBeGreaterThan(w * 0.54); expect(b.w).toBeGreaterThanOrEqual(48); }
    }
  });
  it('moves in from a notch and the home bar', () => {
    const l = computeLayout(844, 390);
    const r = controlRegions(clearOf(l, { left: 47, right: 47, bottom: 21 }), scheme);
    for (const c of r) { expect(c.x).toBeGreaterThan(47); expect(c.x + c.w).toBeLessThan(844 - 47); expect(c.y + c.h).toBeLessThan(390 - 21); }
  });
});
