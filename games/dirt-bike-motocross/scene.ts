import * as THREE from 'three';
import { ParticleCloud, SkidMarks } from '@/render3d/effects';
import { BEAMS, Pipeline, type Beam } from '@/render3d/pipeline';
import { createSky } from '@/render3d/sky';
import { disposeTree } from '@/render3d/stage';
import { createPbr, type Surface } from '@/render3d/textures';
import type { EngineVoice, NoiseVoice } from '@/sdk/audio';
import { clamp, damp, lerp, Shake, smoothstep } from '@/sdk/math';
import { QUALITY } from '@/sdk/quality';
import { formatScore } from '@/sdk/store';
import type { GameContext, GameInstance, MatchSetup } from '@/sdk/types';
import { assist, BotRider } from './ai';
import { LandingMarker } from './play/aim';
import { bikeShapes, Fleet } from './play/bike';
import { Climb } from './play/climb';
import { BIKE, engine, IDLE, LANES, laneOf, ordinal, point, RIDE, type Controls } from './logic';
import { LOOKS } from './art/looks';
import { Race, type RaceEvent, type Rider } from './play/race';
import { THEMES, type Theme } from './art/themes';
import { STAGES } from './play/stages';
import { getTrack, WATER, type Track } from './play/track';
import { Pickups } from './play/trail';
import { buildWorld, type Maps, type World } from './art/world';

const QUERY = new URLSearchParams(location.search);
/** `?debug=auto` lets a bot ride for the player, for performance runs. It never records a time. */
const AUTOPILOT = __TOOLS__ && QUERY.get('debug') === 'auto';
const FILM = AUTOPILOT && QUERY.has('film');
/** `&skip=20` starts the autopilot 20 seconds into the race. */
const SKIP = AUTOPILOT ? Number(QUERY.get('skip')) || 0 : 0;
const VIEWS = ['side', 'close', 'chase'] as const;
const EFFECTS = [
  'Procedural scenery', 'Detail levels', 'PBR maps', 'Ambient occlusion', 'Cascaded shadows', 'Instancing', 'Emissive bloom',
  'Planar reflections', 'Volumetric light', 'Particles', 'Motion blur', 'Colour grading',
] as const;
type Effect = (typeof EFFECTS)[number];

interface Rig { x: number; y: number; pace: number; view: number; shake: Shake; jump: boolean }
interface Notice { text: string; until: number }

export async function createScene(ctx: GameContext): Promise<GameInstance> {
  const pipeline = new Pipeline(ctx.container, ctx.layout(), ctx.quality(), { fov: 40, far: 1300, box: new THREE.Vector3(0.45, 1, 1.15) });
  const { scene, camera } = pipeline;
  const size = ctx.quality() === 'low' ? 256 : 512;
  const aniso = Math.min(8, pipeline.renderer.capabilities.getMaxAnisotropy());
  const surfaces: Exclude<Surface, 'asphalt' | 'metal'>[] = ['dirt', 'grass', 'concrete', 'bark', 'leaves'];
  const maps = Object.fromEntries(surfaces.map((s) => [s, createPbr(s, size, aniso)])) as Maps;
  const fleet = new Fleet(bikeShapes(), LANES);
  scene.add(fleet.group);
  const marker = new LandingMarker();
  scene.add(marker.mesh);
  const ruts = new SkidMarks(2400);
  scene.add(ruts.mesh);
  const dust = new ParticleCloud(pipeline, 1100, false);
  const glow = new ParticleCloud(pipeline, 320, true);
  const rig: Rig = { x: 0, y: 0, pace: 0, view: 0, shake: new Shake(!ctx.reducedMotion), jump: true };

  const fx = Object.fromEntries(EFFECTS.map((e) => [e, true])) as Record<Effect, boolean>;
  fx['Motion blur'] = ctx.motionBlur() && !ctx.reducedMotion;
  pipeline.on.motionBlur = fx['Motion blur'];

  let setup!: MatchSetup;
  let track!: Track;
  let theme!: Theme;
  let world: World | null = null;
  let sky: THREE.Object3D | null = null;
  let race: Race | null = null;
  /** The same ride as `race`, on Summit Trail. */
  let climb: Climb | null = null;
  let pickups: Pickups | null = null;
  let steps = 0;
  let clock = 0;
  let closing = 0;
  let gate = 0;
  let done = false;
  let cheer = 0.25;
  let notice: Notice = { text: '', until: 0 };
  let map = { path: '', at: (_x: number, _y: number) => ({ x: 0, y: 0 }) };
  let voices: { own: EngineVoice; rival: EngineVoice; scrape: NoiseVoice; wind: NoiseVoice; crowd: NoiseVoice } | null = null;
  const beams: Beam[] = Array.from({ length: BEAMS }, () => ({ position: new THREE.Vector3(), direction: new THREE.Vector3(0, -1, 0), colour: new THREE.Color(0) }));

  /** Surface maps are shared between levels, so only geometry and materials go. */
  function clearLevel(): void {
    for (const root of [sky, world?.root]) {
      root?.removeFromParent();
      root?.traverse((o) => {
        if (o instanceof THREE.InstancedMesh) o.dispose();
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
        for (const mat of m.material ? [m.material].flat() : []) mat.dispose();
      });
    }
    world?.textures.forEach((t) => t.dispose());
    world = sky = null;
    pickups?.dispose();
    pickups = null;
  }

  function loadLevel(id: string, stage: number): void {
    clearLevel();
    track = getTrack(id, stage);
    theme = THEMES[track.def.look]!;
    const { time } = pipeline.shared;
    const reflected = new THREE.Scene();
    reflected.add(createSky({ ...theme.sky, disc: 0 }, theme.mood.sun, time));
    pipeline.setMood(theme.mood, reflected);
    disposeTree(reflected);
    sky = createSky(theme.sky, theme.mood.sun, time);
    world = buildWorld(track, theme, maps, pipeline);
    scene.add(sky, world.root);
    const tall = Math.min(4, 62 / (track.high - track.low));
    const foot = track.def.stage ? 72 : 56;
    const at = (x: number, y: number) => ({ x: 3 + (clamp(x, 0, track.length) / track.length) * 94, y: foot - y * tall });
    let path = '';
    for (let x = 0; x <= track.length; x += 4) { const p = at(x, track.height(x)); path += `${x ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`; }
    map = { path, at };
    for (const e of EFFECTS) apply(e, fx[e]);
  }

  function apply(name: Effect, on: boolean): void {
    const { on: p } = pipeline;
    switch (name) {
      case 'Procedural scenery': if (world) world.scenery.visible = on; break;
      case 'Detail levels': break; // read each frame
      case 'PBR maps':
        world?.root.traverse((o) => {
          for (const m of (o as THREE.Mesh).material ? [(o as THREE.Mesh).material].flat() : [])
            if (m instanceof THREE.MeshStandardMaterial) { m.normalScale.setScalar(on ? 1 : 0); m.aoMapIntensity = on ? 1 : 0; }
        });
        break;
      case 'Ambient occlusion': p.ao = on; break;
      case 'Cascaded shadows': p.shadows = on; break;
      case 'Instancing': world?.lods.forEach((l) => { l.group.visible = on; }); break;
      case 'Emissive bloom': p.bloom = on; break;
      case 'Planar reflections': p.mirror = on; if (world) world.mirrorOn.value = on ? 1 : 0; break;
      case 'Volumetric light': p.fog = on; break;
      case 'Particles': p.particles = on; break;
      case 'Motion blur': p.motionBlur = on; break;
      case 'Colour grading': p.grade = on; break;
    }
  }

  function silence(): void {
    voices?.own.stop();
    for (const v of [voices?.rival, voices?.scrape, voices?.wind, voices?.crowd]) v?.stop();
    voices = null;
  }
  const tell = (text: string, seconds: number) => { notice = { text, until: clock + seconds }; };

  function hud(): void {
    const r = race!.riders[0]!;
    const { time } = race!;
    const e = engine(r.vx);
    let banner: string | undefined;
    if (r.finish !== null) banner = `${ordinal(r.place)} place`;
    else if (time < 0) banner = time > -3 ? String(Math.ceil(-time)) : 'Get ready';
    else if (!setup.tutorial && time < 0.9) banner = 'Go';
    else if (notice.until > clock) banner = notice.text;
    if (climb && !setup.tutorial) {
      if (r.finish !== null) banner = 'At the top';
      else if (climb.fuel === 0) banner = 'Out of fuel';
      else if (climb.fuel < 0.2 && notice.until <= clock && time > 1) banner = 'Low fuel';
      ctx.setHud({
        primary: `Stage ${setup.stage}`,
        label: `${Math.round(clamp(r.x / track.length, 0, 1) * 100)}% of ${track.length} m`,
        rows: [
          { label: 'Coins', value: String(climb.coins) },
          { label: 'Boost', value: `${Math.round(r.boost * 100)}%` },
          { label: 'Climbed', value: `${Math.max(0, Math.round(r.y - RIDE))} m` },
        ],
        gauge: { label: 'Fuel', value: climb.fuel },
        dial: { value: e.revs, text: String(Math.round(Math.max(0, r.vx) * 3.6)), unit: 'km/h', note: r.air > 0.12 ? 'Air' : String(e.gear) },
        map: { path: map.path, dots: [{ ...map.at(r.x, r.y - RIDE), colour: `#${LOOKS[0]!.paint.toString(16).padStart(6, '0')}`, me: true }] },
        ...(banner ? { banner } : {}),
      });
      return;
    }
    ctx.setHud({
      primary: setup.tutorial ? 'Practice' : ordinal(r.place),
      label: setup.tutorial ? 'No clock, no rivals' : `of ${race!.riders.length} · ${Math.round(clamp(r.x / track.length, 0, 1) * 100)}% done`,
      rows: [
        ...(setup.tutorial ? [] : [{ label: 'Time', value: formatScore(Math.round(Math.max(0, r.finish ?? time) * 1000), 'time') }]),
        { label: 'Clean landings', value: String(r.clean) },
        ...(r.flips ? [{ label: 'Flips', value: String(r.flips) }] : []),
      ],
      gauge: { label: 'Boost', value: r.boost },
      dial: { value: e.revs, text: String(Math.round(Math.max(0, r.vx) * 3.6)), unit: 'km/h', note: r.air > 0.12 ? 'Air' : String(e.gear) },
      map: { path: map.path, dots: race!.riders.map((o) => ({ ...map.at(o.x, o.y - RIDE), colour: `#${LOOKS[o.id]!.paint.toString(16).padStart(6, '0')}`, me: o.human })) },
      ...(banner ? { banner } : {}),
    });
  }

  const puff = (x: number, y: number, z: number, n: number, colour: THREE.Color, o: { vx?: number; vy?: number; spread?: number; size?: number; grow?: number; life?: number; a?: number; gravity?: number; drag?: number }) => {
    const { vx = 0, vy = 1, spread = 1, size: s = 0.3, grow = 4, life = 0.9, a = 0.3, gravity = 0.4, drag = 1.6 } = o;
    for (let i = 0; i < n; i++) dust.system.emit({
      x: x + (Math.random() - 0.5) * 0.4, y: y + Math.random() * 0.12, z: z + (Math.random() - 0.5) * 0.4,
      vx: vx + (Math.random() - 0.5) * 2 * spread, vy: vy * (0.4 + Math.random() * 0.9), vz: (Math.random() - 0.5) * 2 * spread,
      life: life * (0.6 + Math.random() * 0.7), size: s * (0.7 + Math.random() * 0.6), grow, drag, gravity, r: colour.r, g: colour.g, b: colour.b, a,
    });
  };

  function react(e: RaceEvent): void {
    const r = race!.riders[e.rider]!;
    const z = laneOf(r.id);
    const near = Math.abs(race!.riders[0]!.x - r.x);
    const loud = clamp(1 - near / 40, 0, 1);
    const ground = track.height(r.x);
    switch (e.type) {
      case 'light':
        world!.lights(e.lit);
        ctx.audio.tone({ from: 440, duration: 0.18, type: 'square', gain: 0.1 });
        break;
      case 'go':
        world!.lights(-1);
        ctx.audio.tone({ from: 880, duration: 0.5, type: 'square', gain: 0.13 });
        ctx.audio.burst(700, 0.18, 0.3);
        ctx.haptics.tap();
        cheer = 1;
        break;
      case 'launch': if (r.human) cheer = Math.max(cheer, 0.55); break;
      case 'land': {
        const k = clamp(e.impact / 14, 0.08, 1);
        puff(r.x, ground, z, Math.round(6 + k * 26), theme.dust, { vx: r.vx * 0.35, spread: 1 + k * 2.2, vy: 1.2 + k * 1.6, size: 0.4, a: 0.34, life: 1.1 });
        puff(r.x, ground, z, Math.round(k * 22), theme.clod, { vx: r.vx * 0.3, vy: 3.4, spread: 2.4, size: 0.07, grow: 1, gravity: 9.8, a: 0.95, drag: 0.2, life: 0.8 });
        if (loud > 0) ctx.audio.hit(k * 0.6 * loud);
        if (!r.human) break;
        rig.shake.add(k * 0.5);
        if (k > 0.45) ctx.haptics.hit(); else ctx.haptics.tap();
        const flip = e.flips > 1 ? `${e.flips} flips` : 'Flip';
        if (e.grade === 'rough') tell('Rough landing', 1);
        else if (e.flips) { tell(`${flip} landed`, 1.6); cheer = 1; }
        else if (e.grade === 'clean' && r.airTime > 0) tell('Clean', 0.8);
        if (e.grade !== 'rough' && (e.flips || e.grade === 'clean')) ctx.audio.tone({ from: 620, to: e.flips ? 1240 : 900, duration: 0.14, gain: 0.12 });
        if (e.grade === 'clean') ctx.completeTutorialStep('land');
        break;
      }
      case 'crash':
        if (e.splash) puff(r.x, WATER, z, 70, theme.spray, { vy: 6.5, spread: 3, size: 0.16, grow: 2.4, gravity: 9.8, a: 0.6, life: 1, drag: 0.4 });
        else {
          puff(r.x, ground, z, 40, theme.dust, { vx: r.vx * 0.5, vy: 2.4, spread: 3, size: 0.5, grow: 5, a: 0.4, life: 1.4 });
          puff(r.x, ground, z, 26, theme.clod, { vx: r.vx * 0.4, vy: 4.5, spread: 3.4, size: 0.08, grow: 1, gravity: 9.8, a: 1, drag: 0.2 });
        }
        if (loud > 0) ctx.audio.hit(loud);
        if (r.human) { tell(e.splash ? 'Splash' : 'Crash', 1.5); rig.shake.add(0.9); ctx.haptics.hit(); }
        break;
      case 'restart': if (r.human) { rig.jump = true; tell('Back on', 0.8); ctx.audio.ui(); } break;
      case 'pickup':
        if (e.item.kind === 'fuel') {
          tell('Fuel', 0.9);
          [440, 660].forEach((from, i) => ctx.audio.tone({ from, duration: 0.14, delay: i * 0.07, gain: 0.15 }));
          ctx.haptics.tap();
        } else ctx.audio.tone({ from: 1180, to: 1560, duration: 0.09, gain: 0.07 });
        for (let i = 0; i < (e.item.kind === 'fuel' ? 22 : 8); i++) glow.system.emit({
          x: e.item.x, y: e.item.y, z, vx: r.vx * 0.5 + (Math.random() - 0.5) * 5, vy: (Math.random() - 0.2) * 4, vz: (Math.random() - 0.5) * 3, life: 0.2 + Math.random() * 0.35, size: 0.09, grow: 0.3, gravity: 3,
          ...(e.item.kind === 'fuel' ? { r: 8, g: 1.4, b: 1.2 } : { r: 8, g: 5, b: 0.8 }),
        });
        break;
      case 'empty': ctx.audio.tone({ from: 220, to: 70, duration: 0.7, type: 'sawtooth', gain: 0.1 }); break;
      case 'finish': cheer = 1; if (r.human) ctx.audio.tone({ from: 660, to: 1320, duration: 0.3, gain: 0.15 }); break;
    }
  }

  const left = new THREE.Vector3();
  const right = new THREE.Vector3();
  function trail(r: Rider, dt: number): void {
    const density = QUALITY[pipeline.quality].density;
    const seen = Math.abs(race!.riders[0]!.x - r.x) < 32;
    const z = laneOf(r.id);
    const speed = Math.abs(r.vx);
    for (const [w, ax] of [[r.rear, BIKE.rear], [r.front, BIKE.front]] as const) {
      const p = point(r, ax, -0.5);
      const h = track.height(p.x);
      const wet = h < WATER;
      left.set(p.x, h + 0.015, z - 0.055);
      right.set(p.x, h + 0.015, z + 0.055);
      ruts.add(`${r.id}${ax}`, left, right, w.touching && !wet && r.down <= 0 ? 0.35 + w.slip * 0.5 : 0);
      if (!seen || !w.touching) continue;
      const chance = (rate: number) => Math.random() < rate * density * dt * 60;
      if (wet) {
        if (speed > 3 && chance(0.95)) puff(p.x, WATER, z, 3, theme.spray, { vx: r.vx * 0.55, vy: 1 + speed * 0.16, spread: 1.4, size: 0.12, grow: 2.6, gravity: 9.8, a: 0.42, life: 0.7, drag: 0.5 });
        continue;
      }
      if (ax > 0) continue;
      const work = r.controls.throttle * smoothstep(0, 6, speed + 3) + w.slip;
      if (chance(Math.min(0.9, 0.12 + speed * 0.018 + w.slip * 0.4))) puff(p.x - 0.1, h + 0.1, z, 1, theme.dust, { vx: r.vx * 0.22, vy: 1, spread: 0.8, size: 0.34, grow: 5, a: 0.24, life: 1.05 });
      // Clods thrown up by the driven wheel.
      if (chance(Math.min(0.95, work * 0.75))) puff(p.x - 0.18, h + 0.08, z, 1 + Math.round(r.controls.throttle), theme.clod, { vx: r.vx * 0.45 - 3.2, vy: 3.2, spread: 0.9, size: 0.055, grow: 1, gravity: 9.8, a: 1, drag: 0.15, life: 0.75 });
    }
    if (r.boosting && seen) {
      const p = point(r, -0.82, 0.27);
      for (let i = 0; i < 2; i++) glow.system.emit({ x: p.x, y: p.y, z: z - 0.15, vx: r.vx - 6 - Math.random() * 4, vy: r.vy + (Math.random() - 0.5), vz: (Math.random() - 0.5) * 0.8, life: 0.09 + Math.random() * 0.12, size: 0.3, grow: 0.2, r: 3, g: 5 + Math.random() * 3, b: 11 });
    }
  }

  function sound(dt: number): void {
    if (!voices || !race) return;
    const me = race.riders[0]!;
    const waiting = race.time < 0;
    // The engine screams when the rear wheel leaves the ground.
    const revs = waiting ? 0.4 + 0.2 * Math.sin(clock * 7) : me.down > 0 ? 0.15 : Math.min(1, engine(me.vx).revs + (me.air > 0.1 ? 0.18 : 0) + me.rear.slip * 0.1);
    voices.own.set(revs, me.down > 0 ? 0 : waiting ? 0.5 : me.controls.throttle * (me.boosting ? 1.4 : 1));
    const rolling = me.air === 0 && me.down <= 0;
    const scrape = rolling ? Math.max(0, Math.min(0.06, Math.abs(me.vx) * 0.0026) + me.controls.brake * Math.min(0.05, me.vx * 0.004)) : 0;
    const fast = Math.max(0, me.vx);
    const rival = race.riders.slice(1).reduce<{ gap: number; r: Rider | null }>((best, r) => {
      const gap = Math.abs(me.x - r.x);
      return gap < best.gap ? { gap, r } : best;
    }, { gap: Infinity, r: null });
    if (rival.r) voices.rival.set(engine(rival.r.vx).revs, clamp(1 - rival.gap / 30, 0, 1) * 0.8);
    voices.scrape.set(scrape, 380 + fast * 22);
    voices.wind.set(smoothstep(8, 28, fast) * 0.06, 500 + fast * 26);
    cheer = damp(cheer, 0.22, 0.5, dt);
    voices.crowd.set(climb ? 0 : cheer * (track.def.id === 'arena' ? 0.075 : 0.04), 900 + cheer * 500);
    world?.excite(cheer);
  }

  const eye = new THREE.Vector3();
  const look = new THREE.Vector3();
  const film = { shot: -1, x: 0, y: 0 };
  /** Cuts between tracking and trackside shots every three seconds. */
  function shoot(r: Rider): void {
    const shot = Math.floor(clock / 3);
    const { x } = r;
    const z = laneOf(r.id);
    const y = track.land(x) * 0.6 + r.y * 0.4;
    if (shot !== film.shot) {
      film.shot = shot;
      // A fixed camera waits just past the next jump.
      const lip = track.lips.find((l) => l.x > x + 12);
      film.x = lip && lip.x < x + 60 ? lip.x + 7 : x + 34;
      film.y = track.land(film.x);
      pipeline.cut();
    }
    const t = clock % 3;
    type P3 = [number, number, number];
    const shots: [P3, P3, number][] = [
      [[x - 1.5, y + 1.7, z + 10.5], [x + 2.6, y + 0.8, 0], 40],
      [[film.x, film.y + 0.75, 5.4], [x, r.y + 0.3, z], 46],
      [[x + 4.6 - t * 0.4, r.y + 0.5, z + 3.4], [x - 0.6, r.y + 0.1, z - 0.4], 50],
      [[x - 6.4, r.y + 1.7, z + 2.4], [x + 6, r.y - 0.1, z - 0.6], 56],
      [[x + 0.6, y + 2.6, z + 15], [x + 3.5, y + 1.1, 0], 38],
      [[x - 0.4 + t * 0.5, r.y + 0.1, z + 3.7], [x + 0.2, r.y + 0.15, z], 46],
    ];
    const [from, to, fov] = shots[shot % 6]!;
    camera.position.set(...from);
    camera.position.y = Math.max(camera.position.y, world!.land(from[0], from[2]) + 0.5);
    camera.lookAt(look.set(...to));
    camera.fov = fov;
    camera.updateProjectionMatrix();
  }

  function follow(r: Rider, x: number, y: number, dt: number): void {
    if (FILM) { shoot(r); rig.jump = false; return; }
    const z = laneOf(0);
    const mode = VIEWS[rig.view]!;
    const pace = clamp(r.vx / 28, 0, 1);
    // A thrown rider is followed for a moment, a restarted one is cut to.
    const tx = r.down > 0 ? lerp(x, fleet.hips(r.id).x, 0.4) : x;
    // Height follows the lie of the land, plus part of the jump, so the horizon stays calm.
    const ty = track.land(x) * 0.5 + (y - RIDE) * 0.5;
    if (rig.jump) { rig.x = tx; rig.y = ty; rig.pace = pace; }
    rig.x = damp(rig.x, tx, 22, dt);
    rig.y = damp(rig.y, ty, 5, dt);
    rig.pace = damp(rig.pace, pace, 1.6, dt);
    const shake = rig.shake.sample(dt);
    let fov = 40;
    if (mode === 'chase') {
      fov = 60;
      eye.set(rig.x - 6.6, rig.y + 2.7, z + 3.1);
      look.set(rig.x + 7, rig.y + 0.9, z - 0.8);
    } else {
      // Far enough back to see the next few metres of track, whatever the shape of the screen.
      const wide = camera.aspect > 1;
      fov = wide ? 40 : 48;
      const half = (mode === 'close' ? 0.62 : 1) * ((wide ? 8.8 : 5.3) + rig.pace * (wide ? 2.4 : 1));
      const tan = Math.tan(THREE.MathUtils.degToRad(fov / 2));
      const back = clamp(half / (tan * camera.aspect), 6, 27);
      const ahead = half * (0.36 + 0.14 * rig.pace);
      eye.set(rig.x + ahead - back * 0.16, rig.y + 1.15 + back * 0.05, z + back);
      look.set(rig.x + ahead, rig.y + 1.2 + half * (wide ? 0.13 : 0.1), z - 1);
    }
    eye.y = Math.max(eye.y, world!.land(eye.x, eye.z) + 1.1);
    camera.position.set(eye.x + shake.x * 0.2, eye.y + shake.y * 0.2, eye.z);
    camera.up.set(0, 1, 0);
    camera.lookAt(look);
    camera.rotateZ(shake.roll * 0.05);
    if (Math.abs(camera.fov - fov) > 0.01) { camera.fov = fov; camera.updateProjectionMatrix(); }
    if (rig.jump) pipeline.cut();
    rig.jump = false;
  }

  function pose(alpha: number, dt: number, jump: boolean): { x: number; y: number }[] {
    fleet.begin();
    const at = race!.riders.map((r) => {
      const p = { x: lerp(r.px, r.x, alpha), y: lerp(r.py, r.y, alpha), angle: lerp(r.pAngle, r.angle, alpha), z: laneOf(r.id) };
      const far = Math.hypot(camera.position.x - p.x, camera.position.y - p.y, camera.position.z - p.z);
      const narrow = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * far; // half the height of the view at the bike
      // Bikes out of view cost nothing, but their pose is still kept.
      const level = narrow < (r.human ? 7.5 : 2.4) ? 0 : narrow < 13 ? 1 : 2;
      fleet.put(r.id, r, p, track, !fx['Detail levels'] ? 0 : Math.min(2, level + (pipeline.quality === 'low' ? 1 : 0)) as 0 | 1 | 2, dt, jump);
      return p;
    });
    fleet.end();
    return at;
  }

  function lightUp(): void {
    const { x } = camera.position;
    const near = [...world!.masts].sort((a, b) => Math.abs(a.x - x) - Math.abs(b.x - x));
    beams.forEach((b, i) => {
      const m = near[i];
      if (!m) { b.colour.setScalar(0); return; }
      b.position.copy(m);
      b.direction.set(0, -0.68, 0.73).normalize();
      b.colour.setRGB(0.85, 0.92, 1).multiplyScalar(5);
    });
  }

  const instance: GameInstance = {
    start(next) {
      const fresh = !world || next.level !== setup?.level || next.stage !== setup.stage;
      setup = next;
      if (fresh) loadLevel(next.level, next.stage);
      climb = next.level === 'trail' ? new Climb(track, { difficulty: 'hard', seed: next.seed, practice: next.tutorial }) : null;
      pickups?.dispose();
      pickups = climb && new Pickups(climb.items, laneOf(0));
      if (pickups) scene.add(pickups.group);
      race = climb ?? new Race(track, { bots: next.tutorial ? 0 : LANES - 1, difficulty: next.difficulty, seed: next.seed, practice: next.tutorial });
      if (AUTOPILOT) race.riders[0]!.bot = new BotRider(track, climb ? 'hard' : next.difficulty, ctx.random(next.seed));
      for (let i = 0; i < SKIP * 60; i++) race.step(1 / 60, IDLE);
      steps = closing = 0;
      gate = race.time >= 0 ? 1 : 0;
      done = false;
      cheer = 0.35;
      notice = { text: '', until: 0 };
      ruts.clear();
      dust.system.clear();
      glow.system.clear();
      fleet.reset();
      rig.jump = true;
      world!.lights(race.time >= 0 ? -1 : 0);
      silence();
      voices = {
        own: ctx.audio.engine(58, 0.075),
        rival: ctx.audio.engine(71, 0.032), scrape: ctx.audio.noiseLoop(), wind: ctx.audio.noiseLoop(), crowd: ctx.audio.noiseLoop(),
      };
      hud();
      // Compiles every shader behind the loading screen, not on the first jump.
      if (fresh) instance.render(0, 0);
    },
    update(dt) {
      if (!race || done) return;
      clock += dt;
      const i = ctx.input.player();
      const r = race.riders[0]!;
      const want: Controls = { lean: i.x, throttle: i.held('accel') ? 1 : 0, brake: i.held('brake') ? 1 : 0, boost: i.held('a') };
      const input = assist(r, track, want, ctx.assist('balance'));
      if (i.pressed('c')) { rig.view = (rig.view + 1) % VIEWS.length; rig.jump = true; }
      if (setup.tutorial) {
        if (r.vx > 6) ctx.completeTutorialStep('go');
        if (r.air > 0.15 && Math.abs(i.x) > 0.3) ctx.completeTutorialStep('lean');
        if (r.boosting) ctx.completeTutorialStep('boost');
        // Nobody is left without fuel for the last step.
        r.boost = Math.max(r.boost, 0.5);
      }
      // Finishing the tutorial restarts the match, so this step belongs to the new race.
      for (const e of race.step(dt, input)) react(e);
      if (race.time >= 0) gate = Math.min(1, gate + dt * 6);
      world!.gate(gate * gate);
      for (const r of race.riders) trail(r, dt);
      sound(dt);
      if (steps++ % 4 === 0) hud();
      if (!race.over) return;
      // A moment past the line before the result covers it.
      closing += dt;
      if (closing < 1.5) return;
      done = true;
      silence();
      const { outcome, time } = race.over;
      const me = race.riders[0]!;
      if (climb) {
        const won = outcome === 'win';
        const far = `${Math.round(clamp(me.x / track.length, 0, 1) * 100)}%`;
        ctx.finish({
          outcome, score: AUTOPILOT || !won ? null : climb.points,
          headline: !won ? 'Out of fuel' : setup.stage === STAGES ? 'You reached the summit' : `Stage ${setup.stage} cleared`,
          details: [
            won ? { label: 'Time', value: formatScore(time!, 'time') } : { label: 'Got to', value: far }, { label: 'Coins', value: `${climb.coins} of ${climb.items.filter((i) => i.kind === 'coin').length}` },
            { label: 'Fuel left', value: `${Math.round(climb.fuel * 100)}%` }, { label: 'Clean landings', value: String(me.clean) }, { label: 'Flips landed', value: String(me.flips) }, { label: 'Crashes', value: String(me.crashes) },
          ],
        });
        return;
      }
      ctx.finish({
        outcome, score: AUTOPILOT ? null : time,
        headline: outcome === 'draw' ? 'Dead heat' : outcome === 'win' ? 'You won the race' : time === null ? 'Out of time' : `You finished ${ordinal(me.place)}`,
        details: [
          { label: 'Clean landings', value: String(me.clean) }, { label: 'Flips landed', value: String(me.flips) },
          { label: 'Time in the air', value: `${me.airTime.toFixed(1)} s` }, { label: 'Crashes', value: String(me.crashes) },
        ],
      });
    },
    render(alpha, frameDt) {
      if (!race || !world) return;
      const dt = Math.min(frameDt, 0.1);
      const me = race.riders[0]!;
      const [at] = pose(alpha, dt, rig.jump);
      follow(me, at!.x, at!.y, dt);
      lightUp();
      dust.update(dt);
      glow.update(dt);
      camera.updateMatrixWorld();
      pickups?.update(me.x, clock);
      if (fx.Instancing) world.lods.forEach((l) => l.update(camera, 0.45 + 0.55 * QUALITY[pipeline.quality].density, !fx['Detail levels']));
      if (FILM || !ctx.assist('aim')) marker.mesh.visible = false;
      else marker.aim(me, track, laneOf(0));
      pipeline.render(frameDt, fleet.boxes.slice(0, race.riders.length), beams);
    },
    resize: (l) => pipeline.resize(l),
    setQuality: (t) => pipeline.setQuality(t),
    stats: () => pipeline.stats(),
    effects: () => fx,
    setEffect(name, on) { fx[name as Effect] = on; apply(name as Effect, on); },
    destroy() {
      silence();
      race = null;
      clearLevel();
      for (const m of Object.values(maps)) { m.map.dispose(); m.normalMap.dispose(); m.orm.dispose(); }
      pipeline.destroy();
    },
  };
  return instance;
}
