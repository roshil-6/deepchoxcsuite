import * as THREE from 'three';
import { createRain, ParticleCloud } from '@/render3d/effects';
import { Pipeline, type Beam } from '@/render3d/pipeline';
import { createSky } from '@/render3d/sky';
import { disposeTree } from '@/render3d/stage';
import { createPbr, type Surface } from '@/render3d/textures';
import type { EngineVoice, NoiseVoice } from '@/sdk/audio';
import { clamp, damp, Shake, smoothstep } from '@/sdk/math';
import { QUALITY } from '@/sdk/quality';
import { createRng } from '@/sdk/rng';
import type { GameContext, GameInstance, HudState, MatchSetup } from '@/sdk/types';
import { Pilot } from './ai';
import { AircraftModel, Cockpit, type PlaneModel } from './art/aircraft';
import { Airliner, type JetId } from './art/airliner';
import { approach, type Help, type Stick } from './play/assist';
import { Flight, type FlightEvent, type FlightSetup } from './play/flight';
import { FlightDeck } from './art/flightdeck';
import { Clouds, Landscape } from './art/landscape';
import { directions, FUEL_SECONDS, landingGrade, stallSpeed } from './logic';
import { getMission, type Mission } from './play/missions';
import { getPlane, type PlaneId, type PlaneSpec } from './play/planes';
import { buildPlaces, Signs, type Maps, type Places } from './play/places';
import { THEMES, type Theme } from './art/themes';

const query = new URLSearchParams(location.search);
/** `?debug=auto` lets the autopilot fly, for performance runs and films. It never records a score. */
const AUTOPILOT = __TOOLS__ && query.get('debug') === 'auto';
const FILM = AUTOPILOT && query.has('film');
/** Seconds the autopilot flies before the first picture. */
const SKIP = AUTOPILOT ? Number(query.get('skip')) || 0 : 0;
/** Height above ground where scenery stops throwing shadows. */
const SHADOW_HEIGHT = 150;
const VIEWS = ['chase', 'cockpit', 'wing'] as const;
/** Where the cameras stand for each plane, in its own space. */
interface Sight {
  /** The pilot's eye. */
  seat: THREE.Vector3;
  /** Chase view: metres behind and above, then the point ahead it looks at. */
  back: number; up: number; ahead: number; over: number;
  /** Wing view: eye and target. */
  wing: [THREE.Vector3, THREE.Vector3];
  /** Half size of the space it fills, how much bigger than the light plane it is, and the top of its speed dial in km/h. */
  box: THREE.Vector3; size: number; dial: number;
}
const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const SIGHTS: Record<PlaneId, Sight> = {
  light: { seat: v3(0, 0.62, -0.2), back: 12.5, up: 3.4, ahead: 9, over: 1.1, wing: [v3(-5.4, 1.5, -5.6), v3(-0.4, 0.4, 9)], box: v3(5.6, 1.6, 4.6), size: 1, dial: 320 },
  a380: { seat: v3(0.55, 1.05, 30.6), back: 92, up: 19, ahead: 60, over: 17, wing: [v3(-6.5, 5.2, -21), v3(-19, -1.5, 14)], box: v3(41, 12.6, 40), size: 7, dial: 700 },
  b777: { seat: v3(0.52, 1.25, 29.6), back: 84, up: 16, ahead: 55, over: 15, wing: [v3(-5.6, 4.6, -21), v3(-15.5, -1.5, 16)], box: v3(34, 9.6, 41), size: 6.4, dial: 700 },
  b747: { seat: v3(0.52, 3.55, 22.6), back: 84, up: 17, ahead: 55, over: 15.5, wing: [v3(-6, 5.4, -21), v3(-17, -1.5, 14)], box: v3(33.5, 10, 40), size: 6.4, dial: 700 },
};
const EFFECTS = [
  'Procedural scenery', 'Detail levels', 'PBR maps', 'Ambient occlusion', 'Cascaded shadows', 'Instancing', 'Emissive bloom',
  'Planar reflections', 'Volumetric light', 'Particles', 'Motion blur', 'Colour grading',
] as const;
type Effect = (typeof EFFECTS)[number];
interface Level { sky: THREE.Mesh; theme: Theme; mission: Mission; land: Landscape; clouds: Clouds; places: Places; mirrorOn: { value: number }; rain: ReturnType<typeof createRain> | null }

const metres = (d: number) => (d >= 1000 ? `${(d / 1000).toFixed(1)} km` : `${Math.round(d / 10) * 10} m`);
const minutes = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export async function createScene(ctx: GameContext): Promise<GameInstance> {
  const pipeline = new Pipeline(ctx.container, ctx.layout(), ctx.quality(), { fov: 58, near: 0.8, far: 16_000, box: SIGHTS.light.box });
  const { scene } = pipeline;
  const { camera } = pipeline;
  const size = ctx.quality() === 'low' ? 256 : 512;
  const aniso = Math.min(8, pipeline.renderer.capabilities.getMaxAnisotropy());
  const surfaces: Surface[] = ['asphalt', 'grass', 'concrete', 'bark', 'leaves'];
  const maps = Object.fromEntries(surfaces.map((s) => [s, createPbr(s, size, aniso)])) as Maps;

  let spec: PlaneSpec = getPlane('light');
  let sight = SIGHTS.light;
  let model: PlaneModel = new AircraftModel();
  let cockpit: Cockpit | FlightDeck = new Cockpit();
  const lamp = new THREE.SpotLight(0xfff0d8, 0, 260, 0.42, 0.7, 1);
  scene.add(model.root, cockpit.root, lamp, lamp.target);
  const smoke = new ParticleCloud(pipeline, 900, false);
  const sparks = new ParticleCloud(pipeline, 500, true);
  const shake = new Shake(!ctx.reducedMotion);

  const fx = Object.fromEntries(EFFECTS.map((e) => [e, true])) as Record<Effect, boolean>;
  fx['Motion blur'] = ctx.motionBlur() && !ctx.reducedMotion;

  let setup!: MatchSetup;
  let level: Level | null = null;
  let signs: Signs | null = null;
  let flight: Flight | null = null;
  let pilot: Pilot | null = null;
  let steps = 0;
  let frames = 0;
  let clock = 0;
  let closing = 0;
  let done = false;
  let view = 0;
  let jump = true;
  let horn = 0;
  let flash = 0;
  let nextFlash = 9;
  let along = 0;
  let wrecked = false;
  let grounding: boolean | null = null;
  let notice = { text: '', until: 0 };
  const lever = { throttle: 0, flaps: 0 };
  let last: Stick = { x: 0, y: 0, yaw: 0, throttle: 0, brake: 0, flaps: 0 };
  let voices: { engine: EngineVoice; roar: NoiseVoice; whine: NoiseVoice; wind: NoiseVoice; wheels: NoiseVoice; rain: NoiseVoice } | null = null;
  let map = { path: '', at: (_x: number, _z: number) => ({ x: 0, y: 0 }) };

  function clearLevel(): void {
    if (!level) return;
    for (const root of [level.sky, level.land.root, level.places.root]) {
      root.removeFromParent();
      // Surface maps are shared between levels, so only geometry and materials go.
      root.traverse((o) => {
        if (o instanceof THREE.InstancedMesh) o.dispose();
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
        for (const mat of m.material ? [m.material].flat() : []) mat.dispose();
      });
    }
    level.land.dispose();
    level.clouds.dispose();
    if (level.rain) { level.rain.removeFromParent(); disposeTree(level.rain); }
    level = null;
  }
  /** Swaps in the plane the player picked. */
  function choosePlane(id: string): void {
    const next = getPlane(id);
    if (next === spec) return;
    spec = next;
    sight = SIGHTS[spec.id];
    for (const old of [model.root, cockpit.root]) { old.removeFromParent(); disposeTree(old); }
    model = spec.jet ? new Airliner(spec.id as JetId, spec.stance) : new AircraftModel();
    cockpit = spec.jet ? new FlightDeck(spec.id !== 'a380') : new Cockpit();
    scene.add(model.root, cockpit.root);
    model.finest(!fx['Detail levels']);
    pipeline.adapt({ near: spec.jet ? 1 : 0.8, far: spec.jet ? 30_000 : 16_000, box: sight.box, shadows: spec.jet ? 2.6 : 1, contact: spec.jet ? 3 : 1 });
  }
  function clearSigns(): void {
    if (!signs) return;
    signs.root.removeFromParent();
    disposeTree(signs.root);
    signs = null;
  }

  function loadLevel(id: string): void {
    clearLevel();
    const mission = getMission(id);
    const theme = THEMES[mission.def.id]!;
    const { time } = pipeline.shared;
    const sky = createSky(theme.sky, theme.mood.sun, time);
    const reflected = new THREE.Scene();
    reflected.add(createSky({ ...theme.sky, disc: 0 }, theme.mood.sun, time));
    pipeline.setMood(theme.mood, reflected);
    disposeTree(reflected);
    const { density } = QUALITY[pipeline.quality];
    // Every tree can be hit, so a lighter tier plants fewer instead of hiding some.
    const planted = { ...theme, trees: { ...theme.trees, count: theme.trees.count * (0.4 + 0.6 * density) } };
    const mirrorOn = { value: 1 };
    const land = new Landscape(mission, theme, { grass: maps.grass, rock: maps.asphalt }, pipeline, mirrorOn);
    const places = buildPlaces(mission, planted, maps, pipeline);
    const clouds = new Clouds(pipeline, mission, theme, createRng(mission.def.seed + 5).next, density);
    const rain = theme.rain ? createRain(pipeline, Math.round(4200 * density), new THREE.Color(0.3, 0.36, 0.46)) : theme.snow ? createRain(pipeline, Math.round(4800 * density), new THREE.Color(0.75, 0.8, 0.9), 2.2) : null;
    scene.add(sky, land.root, places.root);
    grounding = null;
    level = { sky, theme, mission, land, clouds, places, mirrorOn, rain };

    const xs = mission.route.map((p) => p.x);
    const zs = mission.route.map((p) => p.z);
    const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
    const k = 88 / Math.max(x1 - x0, z1 - z0);
    const point = (x: number, z: number) => ({ x: clamp(50 + (x - (x0 + x1) / 2) * k, 1, 99), y: clamp(50 + (z - (z0 + z1) / 2) * k, 1, 99) });
    let path = '';
    mission.route.forEach((p, i) => { if (i % 4 === 0) { const q = point(p.x, p.z); path += `${i ? 'L' : 'M'}${q.x.toFixed(1)} ${q.y.toFixed(1)}`; } });
    map = { path, at: point };
    for (const e of EFFECTS) apply(e, fx[e]);
  }

  function apply(name: Effect, on: boolean): void {
    const { on: p } = pipeline;
    switch (name) {
      case 'Procedural scenery': if (level) level.places.scenery.visible = on; break;
      case 'Detail levels': model.finest(!on); if (level) level.land.finest = !on; break;
      case 'PBR maps':
        for (const root of level ? [level.land.root, level.places.root] : []) root.traverse((o) => {
          for (const m of (o as THREE.Mesh).material ? [(o as THREE.Mesh).material].flat() : [])
            if (m instanceof THREE.MeshStandardMaterial) { m.normalScale.setScalar(on ? 1 : 0); m.aoMapIntensity = on ? 1 : 0; }
        });
        break;
      case 'Ambient occlusion': p.ao = on; break;
      case 'Cascaded shadows': p.shadows = on; break;
      case 'Instancing': level?.places.lods.forEach((l) => { l.group.visible = on; }); break;
      case 'Emissive bloom': p.bloom = on; break;
      case 'Planar reflections': p.mirror = on; if (level) level.mirrorOn.value = on ? 1 : 0; break;
      case 'Volumetric light': p.fog = on; break;
      case 'Particles': p.particles = on; break;
      case 'Motion blur': p.motionBlur = on; break;
      case 'Colour grading': p.grade = on; break;
    }
  }

  function silence(): void {
    if (voices) for (const v of Object.values(voices)) v.stop();
    voices = null;
  }
  const say = (text: string, seconds: number) => { notice = { text, until: clock + seconds }; };

  function takeOff(): void {
    const o: FlightSetup = { difficulty: setup.difficulty, seed: setup.seed, practice: setup.tutorial, plane: spec.id };
    flight = new Flight(level!.mission, o, level!.places.obstacles);
    pilot = AUTOPILOT ? new Pilot(level!.mission) : null;
    lever.throttle = flight.plane.engine;
    lever.flaps = spec.jet && level!.mission.from ? 0.5 : 0;
    along = 0;
    wrecked = false;
    jump = true;
    clearSigns();
    signs = new Signs(level!.mission, flight.ringRadius);
    signs.root.visible = !setup.tutorial;
    scene.add(signs.root);
  }

  const seen = new THREE.Vector3();
  const local = new THREE.Vector3();
  function pointer(): HudState['pointer'] {
    const f = flight!;
    if (setup.tutorial || f.over || (f.grounded && f.flown)) return undefined;
    const { mission } = level!;
    const r = mission.rings[f.ring];
    const { to } = mission;
    if (r) seen.set(r.x, r.y, r.z);
    else seen.set(to.x - Math.sin(to.heading) * (to.length / 2 - to.aim), to.y + 2, to.z - Math.cos(to.heading) * (to.length / 2 - to.aim));
    const text = `${r ? '' : 'Runway '}${metres(seen.distanceTo(f.plane.pos))}`;
    local.copy(seen).applyMatrix4(camera.matrixWorldInverse);
    const e = camera.projectionMatrix.elements;
    const depth = Math.max(0.1, Math.abs(local.z));
    let x = (local.x * e[0]!) / depth;
    let y = (local.y * e[5]!) / depth;
    const edge = local.z > 0 || Math.abs(x) > 0.86 || Math.abs(y) > 0.72;
    if (edge) { const k = 1 / Math.max(Math.abs(x) / 0.86, Math.abs(y) / 0.72, 1e-3); x *= k; y *= k; }
    return { x: 50 + x * 50, y: 50 - y * 50, angle: Math.atan2(x, y), edge, text };
  }

  /** The next ring, or the runway after the last one. */
  function goal(): { heading: number; distance: number } {
    const { pos } = flight!.plane;
    const to = level!.mission.rings[flight!.ring] ?? level!.mission.to;
    return { heading: Math.PI - Math.atan2(to.x - pos.x, to.z - pos.z), distance: Math.hypot(to.x - pos.x, to.z - pos.z) };
  }

  function banner(): string | undefined {
    const f = flight!;
    const { mission } = level!;
    const { over, plane: p } = f;
    if (over) return over.type === 'landed' ? landingGrade(over.landing.total) : over.type === 'splash' ? 'Splashdown' : over.type === 'crash' ? 'Crashed' : over.type === 'lost' ? 'Flight lost' : 'Off the runway';
    if (setup.tutorial) return undefined;
    if (f.outside > 0) return `Turn back, ${Math.ceil(20 - f.outside)}`;
    if (f.air.stall > 0.25 && !f.grounded) return 'Stall. Nose down';
    const height = p.pos.y - Math.max(0, mission.height(p.pos.x, p.pos.z));
    // A heavy plane needs more warning.
    const alarm = spec.jet ? 8 : 4;
    const ahead = p.pos.y + p.vel.y * alarm - Math.max(0, mission.height(p.pos.x + p.vel.x * alarm, p.pos.z + p.vel.z * alarm));
    const final = approach(p, mission.to, f.view.heading);
    if (!f.grounded && !final.ready && f.flown && height > spec.stance * 3 && ahead < 0) return 'Pull up';
    if (notice.until > clock) return notice.text;
    if (f.grounded && f.touch) return 'Hold Slow to brake';
    if (!f.flown && f.grounded && f.time > 1 && f.air.airspeed < 2 && lever.throttle < 0.1) return 'Hold Power to take off';
    if (!f.flown && f.grounded && f.air.airspeed > spec.liftoff) return ctx.assist('climb') ? 'Push up to lift off' : 'Pull down to lift off';
    if (f.fuel === 0 && !f.grounded) return 'No fuel. Glide';
    return undefined;
  }

  function hud(): void {
    const f = flight!;
    const { mission } = level!;
    const { plane: p } = f;
    const height = Math.max(0, p.pos.y - spec.stance);
    const text = banner();
    const ring = Math.min(f.ring + 1, mission.rings.length);
    const mark = pointer();
    const inside = VIEWS[view] === 'cockpit' && !f.over;
    const next = mission.rings[f.ring];
    const heading = Math.round((THREE.MathUtils.radToDeg(Math.PI - f.view.heading) + 720) % 360);
    ctx.setHud({
      primary: setup.tutorial ? 'Practice' : String(f.score),
      label: setup.tutorial ? 'No score, no fuel limit' : next ? `points · ring ${ring} of ${mission.rings.length}` : 'points · land on the runway',
      rows: [
        ...(inside ? [{ label: 'Speed', value: `${Math.round(f.air.airspeed * 3.6)} km/h` }] : []),
        { label: 'Height', value: `${Math.round(height)} m` },
        { label: 'Climb', value: `${p.vel.y >= 0.05 ? '+' : ''}${p.vel.y.toFixed(1).replace('-0.0', '0.0')} m/s` },
        { label: 'Heading', value: `${String(heading).padStart(3, '0')}°` },
        { label: 'Flaps', value: ['up', 'half', 'full'][Math.round(f.plane.flaps * 2)]! },
        ...(spec.jet ? [{ label: 'Wheels', value: f.gear > 0.99 ? 'down' : f.gear < 0.01 ? 'up' : 'moving' }] : []),
        ...(setup.tutorial ? [] : [{ label: 'Fuel', value: minutes(FUEL_SECONDS * f.fuel) }]),
      ],
      gauge: { label: 'Power', value: f.controls.throttle },
      // The cockpit has its own dials.
      ...(inside ? {} : { dial: { value: clamp((f.air.airspeed * 3.6) / sight.dial, 0, 1), text: String(Math.round(f.air.airspeed * 3.6)), unit: 'km/h', note: f.air.stall > 0.05 ? 'Stall' : f.grounded ? 'Ground' : 'Air' } }),
      map: {
        path: map.path,
        dots: [
          ...(setup.tutorial || !next ? [] : [{ ...map.at(next.x, next.z), colour: '#fbbf24', me: false }]),
          { ...map.at(mission.to.x, mission.to.z), colour: '#ffffff', me: false },
          { ...map.at(p.pos.x, p.pos.z), colour: '#ff4d2e', me: true },
        ],
      },
      ...(text ? { banner: text } : {}),
      ...(mark && !text ? { pointer: mark } : {}),
    });
  }

  const rand = (a: number, b: number) => a + Math.random() * (b - a);
  function burst(e: FlightEvent, n: number, water: boolean): void {
    const { vel } = flight!.plane;
    for (let i = 0; i < n; i++) {
      const a = rand(0, 6.28);
      const v = rand(2, water ? 9 : 14);
      const up = rand(water ? 5 : 2, water ? 17 : 15);
      if (!water && i % 2) sparks.system.emit({ x: e.x, y: e.y, z: e.z, vx: vel.x * 0.25 + Math.cos(a) * v, vy: up, vz: vel.z * 0.25 + Math.sin(a) * v, life: rand(0.4, 1.4), size: rand(0.4, 2.6), grow: 0.5, gravity: 7, drag: 0.8, r: 9, g: rand(2, 5), b: 0.7 });
      const c = water ? 0.85 : rand(0.03, 0.12);
      smoke.system.emit({ x: e.x + rand(-1, 1), y: Math.max(0.4, e.y), z: e.z + rand(-1, 1), vx: vel.x * 0.2 + Math.cos(a) * v * 0.7, vy: up * (water ? 1 : 0.6), vz: vel.z * 0.2 + Math.sin(a) * v * 0.7, life: rand(1.2, water ? 2.2 : 3.6), size: rand(0.8, 2), grow: water ? 3 : 5, gravity: water ? 9.8 : -0.8, drag: water ? 0.3 : 1.2, r: c, g: c, b: c * (water ? 1.08 : 1), a: 0.6 });
    }
  }

  function react(e: FlightEvent): void {
    const f = flight!;
    const { audio } = ctx;
    switch (e.type) {
      case 'ring': {
        signs!.hit(f.ring - 1, true);
        const perfect = e.value >= Math.round(500 / level!.mission.rings.length);
        say(perfect ? `Centre, +${e.value}` : `Ring, +${e.value}`, 1.1);
        [660, 880, ...(perfect ? [1320] : [])].forEach((h, i) => audio.tone({ from: h, duration: 0.22, delay: i * 0.07, gain: 0.16 }));
        ctx.haptics.tap();
        const { fwd, up, right } = directions(f.plane.q);
        for (let i = 0; i < 60; i++) {
          const a = (i / 60) * 6.28;
          const [c, s] = [Math.cos(a), Math.sin(a)];
          sparks.system.emit({ x: e.x + right.x * c * 7 + up.x * s * 7, y: e.y + up.y * s * 7, z: e.z + right.z * c * 7 + up.z * s * 7, vx: f.plane.vel.x * 0.95 + fwd.x * 6 + right.x * c * 9, vy: f.plane.vel.y + up.y * s * 9, vz: f.plane.vel.z * 0.95 + fwd.z * 6 + right.z * c * 9, life: rand(0.4, 0.9), size: 0.4, grow: 0.2, drag: 0.4, r: 5, g: 3.4, b: 0.5 });
        }
        break;
      }
      case 'miss':
        signs!.hit(f.ring - 1, false);
        say('Ring missed', 1.4);
        audio.tone({ from: 240, to: 150, duration: 0.3, type: 'sawtooth', gain: 0.1 });
        break;
      case 'touch': {
        const k = clamp(e.value / 5, 0.05, 1);
        audio.hit(k * 0.7);
        audio.burst(2600, 0.22, 0.16);
        shake.add(0.15 + k * 0.6);
        ctx.haptics.hit();
        const { right, fwd } = directions(f.plane.q);
        if (f.air.airspeed > 15) for (const { x: wx, z: wz } of spec.contacts.filter((q) => q.brakes)) for (let i = 0; i < 12; i++)
          smoke.system.emit({ x: e.x - right.x * wx + fwd.x * wz, y: e.y - spec.stance + 0.1, z: e.z - right.z * wx + fwd.z * wz, vx: f.plane.vel.x * rand(0.1, 0.5), vy: rand(0.4, 1.8), vz: f.plane.vel.z * rand(0.1, 0.5), life: rand(0.6, 1.5), size: 0.5 * Math.sqrt(sight.size), grow: 5 * Math.sqrt(sight.size), gravity: -0.3, drag: 2, r: 0.62, g: 0.63, b: 0.66, a: 0.35 });
        // Landing help has already cut the power, so the lever should agree.
        if (f.flown && ctx.assist('landing')) lever.throttle = 0;
        break;
      }
      case 'liftoff': audio.tone({ from: 520, to: 780, duration: 0.25, gain: 0.1 }); say('Airborne', 1.6); break;
      case 'fuel': audio.lose(); say('Out of fuel', 3); break;
      case 'stopped': audio.tone({ from: 784, duration: 0.3, gain: 0.12 }); break;
      case 'crash':
      case 'splash':
        audio.hit(1);
        audio.burst(e.type === 'splash' ? 1500 : 500, 1.3, 0.55);
        shake.add(1);
        ctx.haptics.hit();
        burst(e, e.type === 'splash' ? 130 : 170, e.type === 'splash');
        wrecked = true;
        if (setup.tutorial) { say('Again', 1.5); takeOff(); }
        break;
    }
  }

  function trails(dt: number): void {
    const f = flight!;
    const { plane: p, air } = f;
    const load = air.lift / (spec.mass * 9.81);
    const { right, up, fwd } = directions(p.q);
    // Damp air condenses off the wing tips in a hard turn. Big wings leave trails sooner.
    const strength = spec.jet ? smoothstep(1.06, 1.25, load) : smoothstep(1.35, 2.2, load);
    const [tx, ty, tz] = spec.hull[3]!;
    const big = Math.sqrt(sight.size);
    if (strength > 0.05 && !f.grounded) for (const s of [1, -1]) if (Math.random() < dt * 60) smoke.system.emit({
      x: p.pos.x + right.x * tx * s + up.x * ty + fwd.x * (tz - 1), y: p.pos.y + right.y * tx * s + up.y * ty + fwd.y * (tz - 1), z: p.pos.z + right.z * tx * s + up.z * ty + fwd.z * (tz - 1),
      vx: 0, vy: -0.3, vz: 0, life: 1.1 * big, size: 0.22 * big, grow: 3.4 * (spec.jet ? 0.6 : 1), r: 0.8, g: 0.85, b: 0.92, a: 0.3 * Math.min(1, strength),
    });
    // Dust and spray off rough ground.
    if (f.grounded && !level!.mission.stripAt(p.pos.x, p.pos.z) && p.vel.length() > 5 && Math.random() < dt * 30)
      smoke.system.emit({ x: p.pos.x, y: p.pos.y - spec.stance + 0.1, z: p.pos.z, vx: p.vel.x * 0.3, vy: 1.4, vz: p.vel.z * 0.3, life: 1.1, size: 0.6 * big, grow: 4 * big, drag: 1.5, r: 0.42, g: 0.35, b: 0.24, a: 0.35 });
  }

  function sound(dt: number): void {
    const f = flight!;
    const { plane: p, air } = f;
    const inside = VIEWS[view] === 'cockpit' ? 0.7 : 1;
    const power = wrecked ? 0 : (0.2 + p.engine * 0.8) * inside;
    if (spec.jet) {
      // A jet is mostly roar: low noise that grows with thrust, under a thin turbine whine.
      voices?.engine.set(0.3 + p.engine * 0.7, power * 0.6);
      voices?.roar.set(power * 0.32, 130 + p.engine * 300);
      voices?.whine.set(power * 0.045, 1900 + p.engine * 2100);
    } else voices?.engine.set(0.12 + p.engine * 0.5 + clamp(air.airspeed / 80, 0, 1) * 0.16, power);
    voices?.wind.set(smoothstep(15, 75, air.airspeed) * 0.08 + p.flaps * 0.02 * smoothstep(20, 40, air.airspeed), 380 + air.airspeed * 14);
    voices?.wheels.set(f.grounded ? smoothstep(1, 35, p.vel.length()) * 0.1 : 0, 180 + p.vel.length() * 5);
    voices?.rain.set(level!.theme.rain ? 0.03 : 0, 3200);
    horn -= dt;
    if (!f.grounded && horn <= 0 && (air.stall > 0.05 || air.alpha > spec.stallAngle - 0.035)) { horn = 0.22; ctx.audio.tone({ from: 1180, duration: 0.16, type: 'square', gain: 0.05 }); }
    if (level!.theme.rain && (nextFlash -= dt) < 0) {
      nextFlash = rand(11, 24);
      flash = 1;
      ctx.audio.burst(170, 2.6, 0.3);
    }
    flash = Math.max(0, flash - dt * 2.4);
  }

  const film = { shot: -1, from: new THREE.Vector3(), side: 1 };
  const SHOT = 3.4;
  /** Cuts between wing, fly-by, helicopter and nose shots. */
  function shoot(): void {
    const { position: c, quaternion: q } = model.root;
    const z = sight.size;
    const shot = Math.floor(clock / SHOT);
    const t = clock % SHOT;
    const f = flight!;
    if (shot !== film.shot) {
      film.shot = shot;
      film.side = shot % 2 ? 1 : -1;
      const { right } = directions(q);
      film.from.copy(c).addScaledVector(f.plane.vel, 1.9).addScaledVector(right, film.side * (spec.jet ? 75 : 17));
      film.from.y = Math.max(film.from.y - 3, level!.mission.height(film.from.x, film.from.z) + 2.5, 2.5);
      pipeline.cut();
    }
    const s = film.side;
    const on = (r: number, u: number, a: number) => new THREE.Vector3(-r, u, a).multiplyScalar(z).applyQuaternion(q).add(c);
    const [from, to, fov] = ([
      [on(s * 7.5, 2.4, -11 + t * 0.6), on(0, 0.4, 5), 48],
      [film.from, on(0, 0, 0), 32],
      [on(s * 6.2, 1.1, 5.5 - t * 0.7), on(0, 0, -0.4), 50],
      [on(0, 4.2, -15), on(0, 1, 12), 55],
      [on(s * 15, 6 - t, 8), on(0, 0, 0), 38],
      [on(s * 4.4, 1.3, -4.6), on(s * 1.2, 0.5, 6), 62],
    ] as const)[shot % 6]!;
    camera.position.copy(from);
    camera.up.set(0, 1, 0);
    camera.lookAt(to);
    camera.fov = fov;
    camera.updateProjectionMatrix();
  }

  const heading = new THREE.Vector3(0, 0, 1);
  const lean = new THREE.Vector3(0, 1, 0);
  const eye = new THREE.Vector3();
  const look = new THREE.Vector3();
  const half = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
  function follow(dt: number): void {
    const f = flight!;
    const { position: c, quaternion: q } = model.root;
    const { fwd, up } = directions(q);
    const over = f.over !== null;
    const mode = over ? 'chase' : VIEWS[view]!;
    if (FILM) { shoot(); jump = false; return; }
    const pace = clamp(f.air.airspeed / (spec.jet ? 130 : 75), 0, 1);
    const k = jump ? 1 : 1 - Math.exp((spec.jet ? -1.8 : -3.4) * dt);
    heading.lerp(fwd, k).normalize();
    lean.lerp(look.set(0, 1, 0).lerp(up, up.y > 0 ? 0.42 : 0), k).normalize();
    const tremble = shake.sample(dt);
    // Tall, narrow views step back so the wings stay in the picture.
    const tall = Math.max(1, 1.05 / camera.aspect);
    let fov = 56 + pace * 9 * (ctx.reducedMotion ? 0.3 : 1);
    if (mode === 'cockpit') {
      camera.position.copy(sight.seat).applyQuaternion(q).add(c);
      camera.quaternion.copy(q).multiply(half);
      camera.rotateX(-0.15);
      fov = 62;
    } else if (mode === 'wing') {
      camera.position.copy(eye.copy(sight.wing[0]).applyQuaternion(q).add(c));
      camera.up.copy(up);
      camera.lookAt(look.copy(sight.wing[1]).applyQuaternion(q).add(c));
    } else {
      if (over) heading.applyAxisAngle(new THREE.Vector3(0, 1, 0), dt * 0.35);
      const back = (over ? sight.back * 1.36 : sight.back * (1 + pace * 0.128)) * (0.55 + 0.45 * tall);
      eye.copy(c).addScaledVector(heading, -back).addScaledVector(lean, sight.up);
      eye.y = Math.max(eye.y, level!.mission.height(eye.x, eye.z) + 1.6, 1.4);
      camera.position.copy(eye);
      camera.up.copy(lean);
      camera.lookAt(look.copy(c).addScaledVector(heading, sight.ahead).addScaledVector(lean, sight.over));
    }
    const shaky = mode === 'cockpit' ? 1 : Math.sqrt(sight.size);
    camera.position.x += tremble.x * 0.25 * shaky;
    camera.position.y += tremble.y * 0.2 * shaky;
    camera.rotateZ(tremble.roll * 0.06);
    const least = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(24)) / camera.aspect));
    fov = clamp(Math.max(fov, least), 40, 80);
    camera.fov = jump ? fov : damp(camera.fov, fov, 5, dt);
    camera.updateProjectionMatrix();
    if (jump) pipeline.cut();
    jump = false;
  }

  function read(dt: number): Stick {
    const i = ctx.input.player();
    if (i.held('accel')) lever.throttle = Math.min(1, lever.throttle + dt * 0.75);
    if (i.held('brake')) lever.throttle = Math.max(0, lever.throttle - dt * 0.9);
    if (i.pressed('a')) { lever.flaps = lever.flaps >= 1 ? 0 : lever.flaps + 0.5; ctx.audio.tone({ from: 150, to: 190, duration: 0.35, type: 'sawtooth', gain: 0.04 }); }
    return { x: i.x, y: ctx.assist('climb') ? i.y : -i.y, yaw: i.x2, throttle: lever.throttle, brake: i.held('brake') ? 1 : 0, flaps: lever.flaps };
  }

  const beams: Beam[] = [0, 1].map(() => ({ position: new THREE.Vector3(), direction: new THREE.Vector3(), colour: new THREE.Color(0) }));
  const step = (dt: number) => {
    const f = flight!;
    last = pilot ? pilot.fly(f.plane, f.air.airspeed, f.grounded, f.touch !== null) : read(dt);
    const help: Help = pilot ? { steady: true, landing: true } : { steady: ctx.assist('steady'), landing: ctx.assist('landing') && !setup.tutorial };
    return f.step(dt, last, help);
  };

  const instance: GameInstance = {
    start(next) {
      const fresh = !level || next.level !== setup?.level;
      setup = next;
      choosePlane(next.vehicle);
      if (fresh) loadLevel(next.level);
      takeOff();
      for (let t = 0; t < SKIP && !flight!.over; t += 1 / 60) step(1 / 60);
      steps = closing = 0;
      done = false;
      notice = { text: '', until: 0 };
      smoke.system.clear();
      sparks.system.clear();
      silence();
      voices = { engine: ctx.audio.engine(spec.jet ? 120 : 31, spec.jet ? 0.014 : 0.085), roar: ctx.audio.noiseLoop(), whine: ctx.audio.noiseLoop(), wind: ctx.audio.noiseLoop(), wheels: ctx.audio.noiseLoop(), rain: ctx.audio.noiseLoop() };
      hud();
      if (fresh) { level!.land.update(flight!.plane.pos, true); instance.render(0, 0); }
    },
    update(dt) {
      if (!flight || !level || done) return;
      clock += dt;
      if (ctx.input.player().pressed('c')) { view = (view + 1) % VIEWS.length; jump = true; }
      const events = step(dt);
      const f = flight;
      if (setup.tutorial) {
        if (lever.throttle > 0.9 && f.air.airspeed > 12) ctx.completeTutorialStep('power');
        if (!f.grounded && last.y > 0.3) ctx.completeTutorialStep('lift');
        if (!f.grounded && Math.abs(last.x) > 0.3 && Math.abs(f.view.bank) > 0.2) ctx.completeTutorialStep('bank');
      }
      // Finishing the tutorial starts a new flight, so these belong to the old one.
      if (f !== flight) return;
      for (const e of events) react(e);
      trails(dt);
      sound(dt);
      const { route } = level.mission;
      const near = (i: number) => route[i]!.distanceToSquared(flight!.plane.pos);
      while (along < route.length - 1 && near(along + 1) <= near(along)) along++;
      if (wrecked && flight.over?.type === 'crash' && Math.random() < dt * 30) {
        const { x, y, z } = flight.plane.pos;
        smoke.system.emit({ x: x + rand(-1, 1), y, z: z + rand(-1, 1), vx: rand(-1, 1), vy: rand(3, 6), vz: rand(-1, 1), life: 3, size: 1.4, grow: 5, gravity: -0.6, drag: 0.5, r: 0.05, g: 0.05, b: 0.055, a: 0.6 });
      }
      if (steps++ % 4 === 0 || events.length) hud();
      const { over } = flight;
      if (!over) return;
      closing += dt;
      if (closing < (over.type === 'crash' || over.type === 'splash' ? 2.4 : 1.6)) return;
      done = true;
      silence();
      const rings = flight.results.filter(Boolean).length;
      const flown = { label: 'Rings', value: `${rings} of ${flight.results.length}, ${flight.score} points` };
      if (over.type !== 'landed') {
        const headline = { crash: 'You crashed', splash: 'You hit the water', away: 'You stopped away from the runway', lost: 'You left the flight area' }[over.type];
        ctx.finish({ outcome: 'lose', headline, score: null, details: [flown] });
        return;
      }
      const { parts, total } = over.landing;
      ctx.finish({
        outcome: 'win', headline: landingGrade(total), score: AUTOPILOT ? null : over.total,
        details: [
          flown, { label: 'Touchdown', value: `${parts.touch} of 200` }, { label: 'Centre line', value: `${parts.centre} of 100` }, { label: 'White blocks', value: `${parts.spot} of 100` },
          { label: 'Straight', value: `${parts.straight} of 50` }, { label: 'No bounce', value: `${parts.bounce} of 50` },
          ...(over.total - over.rings < total ? [{ label: 'With landing help', value: 'landing counts half' }] : []),
        ],
      });
    },
    render(alpha, frameDt) {
      if (!flight || !level) return;
      const dt = Math.min(frameDt, 0.1);
      const { plane: p, before, view: now } = flight;
      const { theme, mission, places, land, clouds, rain } = level;
      const cut = jump;
      model.root.position.lerpVectors(before.pos, p.pos, flight.over ? 1 : alpha);
      model.root.quaternion.slerpQuaternions(before.q, p.q, flight.over ? 1 : alpha);
      model.root.visible = !(wrecked && flight.over);
      const mode = flight.over || FILM ? 'chase' : VIEWS[view];
      const inside = mode === 'cockpit';
      const c = flight.controls;
      model.pose({ pitch: c.pitch, roll: c.roll, yaw: c.yaw, flaps: p.flaps, spoilers: p.spoilers, gear: flight.gear, engine: p.engine, time: clock, night: theme.night, dt, cockpit: inside });
      if (cut) model.cut();
      follow(dt);
      cockpit.root.visible = inside;
      if (inside) {
        cockpit.root.position.copy(sight.seat).applyQuaternion(model.root.quaternion).add(model.root.position);
        cockpit.root.quaternion.copy(model.root.quaternion);
        cockpit.update(cut ? 1 : dt, {
          speed: flight.air.airspeed * 3.6, height: Math.max(0, p.pos.y - spec.stance), climb: p.vel.y, pitch: now.pitch, bank: now.bank, heading: Math.PI - now.heading,
          engine: p.engine, stickX: last.x, stickY: last.y, stall: flight.air.stall,
          flaps: p.flaps, gear: flight.gear, slowest: stallSpeed(p.flaps, 1, p.pos.y, spec) * 3.6, goal: goal(),
        });
      }
      const close = theme.night * smoothstep(160, 40, (p.pos.y - mission.height(p.pos.x, p.pos.z)) / (spec.jet ? 1.6 : 1)) * (wrecked ? 0 : 1);
      const front = spec.jet ? 10 : 2.6;
      lamp.intensity = 900 * close * (spec.jet ? 2.4 : 1);
      lamp.distance = spec.jet ? 480 : 260;
      lamp.position.set(0, spec.jet ? -2.4 : -0.3, front).applyMatrix4(model.root.matrixWorld);
      lamp.target.position.set(0, spec.jet ? -17 : -4.5, front + (spec.jet ? 130 : 37.4)).applyMatrix4(model.root.matrixWorld);
      beams.forEach((b, i) => {
        const [bx, by, bz] = spec.jet ? [4.6, -1.9, 9] : [3.2, -0.06, 1];
        b.position.set(i ? bx! : -bx!, by!, bz!).applyMatrix4(model.root.matrixWorld);
        b.direction.set(0, -0.09, 1).transformDirection(model.root.matrixWorld);
        b.colour.setRGB(1, 0.93, 0.8).multiplyScalar(1.6 * theme.night * (spec.jet ? flight!.gear * 1.6 : 1));
      });
      pipeline.sun.intensity = theme.mood.sunIntensity * (1 + (ctx.reducedMotion ? 0 : flash * flash * 5));
      smoke.update(dt);
      sparks.update(dt);
      camera.updateMatrixWorld();
      land.update(camera.position, cut);
      // A third of the instanced sets is sorted each frame. They move slowly from the air.
      if (fx.Instancing) places.lods.forEach((l, i) => { if (cut || i % 3 === frames % 3) l.update(camera, 1, !fx['Detail levels']); });
      // From high up, no shadow on the ground is inside the cascades.
      const low = camera.position.y - Math.max(0, mission.height(camera.position.x, camera.position.z)) < SHADOW_HEIGHT * (spec.jet ? 2.4 : 1);
      if (low !== grounding) { grounding = low; land.shade(low); for (const l of places.lods) for (const m of l.levels) m.castShadow = low && l.shaded; }
      if (cut || frames % 12 === 0) clouds.update(camera.position);
      frames++;
      places.update(clock, p.pos, flight.wind);
      signs?.update(dt, clock, flight.ring, along, ctx.assist('path') && !FILM && !flight.over && flight.ring < mission.rings.length);
      rain?.material.uniforms.velocity!.value.copy(p.vel);
      pipeline.render(frameDt, [model], beams);
    },
    resize: (l) => pipeline.resize(l),
    setQuality: (t) => pipeline.setQuality(t),
    stats: () => pipeline.stats(),
    effects: () => fx,
    setEffect(name, on) { fx[name as Effect] = on; apply(name as Effect, on); },
    destroy() {
      silence();
      flight = null;
      clearSigns();
      clearLevel();
      for (const m of Object.values(maps)) { m.map.dispose(); m.normalMap.dispose(); m.orm.dispose(); }
      pipeline.destroy();
    },
  };
  return instance;
}
