import * as THREE from 'three';
import { carGeometries, CarModel, WHEEL } from '@/render3d/car';
import { createRain, ParticleCloud, SkidMarks } from '@/render3d/effects';
import { BEAMS, MIRROR, Pipeline, type Beam } from '@/render3d/pipeline';
import { finishMaterial } from '@/render3d/finish';
import { RoadGuide } from '@/render3d/guide';
import { createSky } from '@/render3d/sky';
import { disposeTree } from '@/render3d/stage';
import { createPbr, type Surface } from '@/render3d/textures';
import type { EngineVoice, NoiseVoice } from '@/sdk/audio';
import { ENGINE, LAP, STYLE } from './art/sound';
import { clamp, damp, lerp, Shake, smoothstep } from '@/sdk/math';
import { loadPhysics } from '@/sdk/physics';
import { QUALITY } from '@/sdk/quality';
import { formatScore } from '@/sdk/store';
import type { GameContext, GameInstance, MatchSetup } from '@/sdk/types';
import { BotDriver } from './ai';
import { assist } from './play/assist';
import { CAR, LAPS, ordinal } from './logic';
import { LOOKS } from './art/looks';
import { Race, type Car, type RaceEvent } from './play/race';
import { THEMES, type Theme } from './art/themes';
import { FRAMES, getCircuit, type Circuit } from './play/track';
import { buildWorld, type Maps, type World } from './art/world';

const BOTS = 5;
/** `?debug=auto` lets a bot drive the player's car, for performance runs. It never records a time. */
const AUTOPILOT = __TOOLS__ && new URLSearchParams(location.search).get('debug') === 'auto';
/** `&film` swaps the chase camera for a set of film shots, for recording the previews. */
const FILM = AUTOPILOT && new URLSearchParams(location.search).has('film');
const RACE_LAPS = AUTOPILOT ? Number(new URLSearchParams(location.search).get('laps')) || LAPS : LAPS;
const VIEWS = ['chase', 'close', 'bonnet'] as const;
const EFFECTS = [
  'Procedural scenery', 'Detail levels', 'PBR maps', 'Ambient occlusion', 'Cascaded shadows', 'Instancing', 'Emissive bloom',
  'Planar reflections', 'Volumetric light', 'Particles', 'Motion blur', 'Colour grading',
] as const;
type Effect = (typeof EFFECTS)[number];

interface Rig { heading: number; position: THREE.Vector3; view: number; shake: Shake; fov: number; jump: boolean }
interface Notice { text: string; until: number }

/** Speed to revs through six gears, for the dial and the engine note. */
export function engineState(speed: number): { gear: number; revs: number } {
  const tops = [17, 26, 36, 46, 57, 74];
  const v = Math.max(0, speed);
  const gear = Math.max(0, tops.findIndex((t) => v < t)) || (v >= 74 ? 5 : 0);
  return { gear: gear + 1, revs: clamp(0.18 + (v / tops[gear]!) * 0.8, 0, 1) };
}

export async function createScene(ctx: GameContext): Promise<GameInstance> {
  const R = await loadPhysics();
  const pipeline = new Pipeline(ctx.container, ctx.layout(), ctx.quality());
  const { scene, camera } = pipeline;
  const size = ctx.quality() === 'low' ? 256 : 512;
  const aniso = Math.min(8, pipeline.renderer.capabilities.getMaxAnisotropy());
  const surfaces: Surface[] = ['asphalt', 'grass', 'concrete', 'metal', 'bark', 'leaves'];
  const maps = Object.fromEntries(surfaces.map((s) => [s, createPbr(s, size, aniso)])) as Maps;

  const geometry = carGeometries();
  const detail = finishMaterial('car');
  const wheels = geometry.wheel.map((g) => {
    const m = new THREE.InstancedMesh(g, detail, LOOKS.length * 4);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.castShadow = m.receiveShadow = true;
    m.frustumCulled = false;
    m.layers.enable(MIRROR);
    scene.add(m);
    return m;
  });
  const models = LOOKS.map((l) => {
    const m = new CarModel(l, detail, geometry);
    scene.add(m.root);
    return m;
  });
  const spin = new Float32Array(LOOKS.length);

  const skids = new SkidMarks();
  scene.add(skids.mesh);
  const smoke = new ParticleCloud(pipeline, 900, false);
  const sparks = new ParticleCloud(pipeline, 260, true);
  const rig: Rig = { heading: 0, position: new THREE.Vector3(), view: 0, shake: new Shake(!ctx.reducedMotion), fov: 62, jump: true };

  const fx = Object.fromEntries(EFFECTS.map((e) => [e, true])) as Record<Effect, boolean>;
  fx['Motion blur'] = ctx.motionBlur() && !ctx.reducedMotion;
  pipeline.on.motionBlur = fx['Motion blur'];

  let setup!: MatchSetup;
  let track!: Circuit;
  let theme!: Theme;
  let world: World | null = null;
  let levelObjects: THREE.Object3D[] = [];
  let guide: RoadGuide | null = null;
  let rain: THREE.LineSegments<THREE.BufferGeometry, THREE.ShaderMaterial> | null = null;
  let spots: THREE.SpotLight[] = [];
  let race: Race | null = null;
  let steps = 0;
  let clock = 0;
  let closing = 0;
  let done = false;
  let cheer = 0.25;
  let notices: Notice[] = [];
  let voices: { own: EngineVoice; rival: EngineVoice; skid: NoiseVoice; crowd: NoiseVoice; wind: NoiseVoice; rain: NoiseVoice } | null = null;
  let map = { path: '', at: (_x: number, _z: number) => ({ x: 0, y: 0 }) };

  function clearLevel(): void {
    for (const o of levelObjects) { o.removeFromParent(); disposeLevel(o); }
    world?.textures.forEach((t) => t.dispose());
    if (rain) { rain.removeFromParent(); disposeTree(rain); rain = null; }
    levelObjects = [];
    spots = [];
    world = null;
  }
  /** Surface maps are shared between levels, so only geometry and materials go. */
  function disposeLevel(root: THREE.Object3D): void {
    root.traverse((o) => {
      if (o instanceof THREE.InstancedMesh) o.dispose();
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      for (const mat of m.material ? [m.material].flat() : []) mat.dispose();
    });
  }

  function loadLevel(id: string): void {
    clearLevel();
    track = getCircuit(id);
    theme = THEMES[track.def.id]!;
    const { time } = pipeline.shared;
    const sky = createSky(theme.sky, theme.mood.sun, time);
    const reflected = new THREE.Scene();
    reflected.add(createSky({ ...theme.sky, disc: 0 }, theme.mood.sun, time));
    pipeline.setMood(theme.mood, reflected);
    disposeTree(reflected);
    world = buildWorld(track, theme, maps, pipeline);
    scene.add(sky, world.root);
    guide = new RoadGuide(track, time);
    scene.add(guide.mesh);
    levelObjects = [sky, world.root, guide.mesh];
    if (theme.headlights > 0) {
      spots = [0, 1].map(() => {
        const s = new THREE.SpotLight(0xfff0d8, 130 * theme.headlights, 110, 0.5, 0.75, 1);
        s.layers.enable(MIRROR);
        scene.add(s, s.target);
        levelObjects.push(s, s.target);
        return s;
      });
    }
    if (theme.rain) rain = createRain(pipeline, Math.round(5200 * QUALITY[pipeline.quality].density), new THREE.Color(0.36, 0.42, 0.5));
    const xs = [...track.x];
    const zs = [...track.z];
    const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
    const k = 92 / Math.max(x1 - x0, z1 - z0);
    // Seen from above with x to the right, world z runs down the page.
    const point = (x: number, z: number) => ({ x: 50 + (x - (x0 + x1) / 2) * k, y: 50 + (z - (z0 + z1) / 2) * k });
    let path = '';
    for (let i = 0; i < FRAMES; i += 12) { const p = point(track.x[i]!, track.z[i]!); path += `${i ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`; }
    map = { path: `${path}Z`, at: point };
    for (const e of EFFECTS) apply(e, fx[e]);
  }

  function apply(name: Effect, on: boolean): void {
    const { on: p } = pipeline;
    switch (name) {
      case 'Procedural scenery': if (world) world.scenery.visible = on; break;
      case 'Detail levels': models.forEach((m) => m.finest(!on)); break;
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
    voices?.skid.stop();
    voices?.rival.stop();
    voices?.wind.stop();
    voices?.rain.stop();
    voices?.crowd.stop();
    voices = null;
  }

  const notice = (text: string, seconds: number) => { notices.push({ text, until: clock + seconds }); };

  function hud(): void {
    const c = race!.cars[0]!;
    const { progress } = c;
    const { time } = race!;
    const lap = clamp(progress.lap + 1, 1, RACE_LAPS);
    const best = progress.lapTimes.length ? Math.min(...progress.lapTimes) * 1000 : null;
    const e = engineState(c.forward);
    let banner: string | undefined;
    if (progress.finish !== null) banner = `${ordinal(c.place)} place`;
    else if (time < 0) banner = time > -3 ? String(Math.ceil(-time)) : 'Get ready';
    else if (c.wrongWay > 1) banner = 'Wrong way';
    else if (c.hold > 0) banner = 'Back on track';
    else if (!setup.tutorial && time < 1) banner = 'Go';
    else banner = notices.find((n) => n.until > clock && (n.text !== 'Final lap' || progress.lap === RACE_LAPS - 1))?.text;
    ctx.setHud({
      primary: setup.tutorial ? 'Practice' : ordinal(c.place),
      label: setup.tutorial ? 'No clock, no rivals' : `of ${race!.cars.length} · lap ${lap} of ${RACE_LAPS}`,
      rows: setup.tutorial ? [] : [
        { label: 'Time', value: formatScore(Math.round(Math.max(0, progress.finish ?? time) * 1000), 'time') },
        ...(best === null ? [] : [{ label: 'Best lap', value: formatScore(Math.round(best), 'time') }]),
        { label: 'Slipstream', value: c.draft > 0.1 ? `${Math.round(c.draft * 100)}%` : 'none' },
      ],
      gauge: { label: 'Damage', value: c.damage },
      dial: { value: e.revs, text: String(Math.round(Math.abs(c.forward) * 3.6)), unit: 'km/h', note: c.forward < -0.5 ? 'R' : String(e.gear) },
      map: { path: map.path, dots: race!.cars.map((o) => ({ ...map.at(o.x, o.z), colour: `#${LOOKS[o.id]!.paint.toString(16).padStart(6, '0')}`, me: o.human })) },
      ...(banner ? { banner } : {}),
    });
  }

  function react(e: RaceEvent): void {
    const c = race!.cars[e.car]!;
    const near = Math.hypot(race!.cars[0]!.x - e.x, race!.cars[0]!.z - e.z);
    switch (e.type) {
      case 'light':
        world!.lights(e.power);
        ctx.audio.light();
        break;
      case 'go':
        world!.lights(-1);
        ctx.audio.go();
        ctx.haptics.tap();
        cheer = 1;
        break;
      case 'hit': {
        const k = clamp((e.power - 1) / 12, 0.05, 1);
        if (near < 70) ctx.audio.hit(k * (1 - near / 80));
        if (c.human) { rig.shake.add(0.25 + k * 0.6); if (k > 0.2) ctx.haptics.hit(); }
        const y = track.at(c.s).y;
        const side = Math.sign(c.offset) || 1;
        const edge = Math.abs(c.offset) > track.wall - 3 ? 1.1 : 0.6;
        const h = c.heading;
        for (let i = 0; i < 6 + k * 34; i++) {
          const a = Math.random() * 6.28;
          const v = 2 + Math.random() * 9 * (0.4 + k);
          sparks.system.emit({
            x: c.x - Math.cos(h) * side * edge, y: y + 0.4 + Math.random() * 0.3, z: c.z + Math.sin(h) * side * edge,
            vx: Math.sin(h) * c.forward * 0.5 + Math.cos(a) * v, vy: 1 + Math.random() * 4, vz: Math.cos(h) * c.forward * 0.5 + Math.sin(a) * v,
            life: 0.25 + Math.random() * 0.6, size: 0.09, grow: 0.4, gravity: 9.8, drag: 0.6, r: 9, g: 4.2, b: 1.1,
          });
        }
        break;
      }
      case 'lap':
        if (!c.human) break;
        ctx.audio.cue(LAP);
        cheer = 0.8;
        if (e.power === RACE_LAPS - 1) notice('Final lap', 2.5);
        break;
      case 'finish': cheer = 1; break;
      case 'reset': if (c.human) { rig.jump = true; ctx.audio.ui(); } break;
    }
  }

  const left = new THREE.Vector3();
  const right = new THREE.Vector3();
  function trail(c: Car, dt: number): void {
    const speed = Math.hypot(c.forward, c.side);
    const y = track.at(c.s).y;
    const [sin, cos] = [Math.sin(c.heading), Math.cos(c.heading)];
    const density = QUALITY[pipeline.quality].density;
    const close = Math.hypot(race!.cars[0]!.x - c.x, race!.cars[0]!.z - c.z) < 90;
    const onRoad = c.surface !== 'grass';
    const dry = 1 - smoothstep(0.25, 0.6, c.wet);
    for (const side of [1, -1]) {
      // World position of a rear tyre's contact patch.
      const wx = c.x + cos * side * WHEEL.x - sin * CAR.rear;
      const wz = c.z - sin * side * WHEEL.x - cos * CAR.rear;
      const mark = onRoad && speed > 4 ? smoothstep(0.25, 0.7, c.scrub) * dry : 0;
      left.set(wx + cos * 0.12, y + 0.012, wz - sin * 0.12);
      right.set(wx - cos * 0.12, y + 0.012, wz + sin * 0.12);
      skids.add(`${c.id}${side}`, left, right, mark);
      if (!close) continue;
      const puff = (chance: number, colour: THREE.Color, o: { size: number; grow: number; life: number; up: number; a: number; gravity: number }) => {
        if (Math.random() > chance * density * dt * 60) return;
        smoke.system.emit({
          x: wx + (Math.random() - 0.5) * 0.3, y: y + 0.14, z: wz + (Math.random() - 0.5) * 0.3,
          vx: sin * c.forward * 0.28 + (Math.random() - 0.5) * 1.6, vy: o.up * (0.5 + Math.random()), vz: cos * c.forward * 0.28 + (Math.random() - 0.5) * 1.6,
          life: o.life * (0.6 + Math.random() * 0.7), size: o.size, grow: o.grow, drag: 1.7, gravity: o.gravity, r: colour.r, g: colour.g, b: colour.b, a: o.a,
        });
      };
      if (mark > 0.3) puff(mark * 0.6, theme.spray, { size: 0.5, grow: 5, life: 1.1, up: 0.9, a: 0.24, gravity: -0.3 });
      if (onRoad && c.wet > 0.3 && speed > 9) puff(Math.min(0.75, speed / 45) * smoothstep(0.3, 0.6, c.wet), theme.spray, { size: 0.45, grow: 5.5, life: 0.75, up: 1.7, a: 0.2, gravity: 2 });
      if (!onRoad && speed > 5) puff(Math.min(0.8, speed / 28), theme.dust, { size: 0.45, grow: 5, life: 0.95, up: 1.4, a: 0.3, gravity: 1.2 });
    }
  }

  function sound(dt: number): void {
    if (!voices || !race) return;
    const me = race.cars[0]!;
    const fast = Math.abs(me.forward);
    const grass = me.surface === 'grass';
    voices.own.set(race.time < 0 ? 0.35 + 0.12 * Math.sin(clock * 5) : engineState(fast).revs, me.controls.throttle);
    voices.skid.set(me.scrub * 0.17 * (1 - me.wet * 0.6) + (grass ? Math.min(0.07, fast * 0.003) : 0), grass ? 420 : 1500 + fast * 14);
    let gap = Infinity;
    let rival: Car | null = null;
    for (const c of race.cars.slice(1)) {
      const d = Math.hypot(me.x - c.x, me.z - c.z);
      if (d < gap) { gap = d; rival = c; }
    }
    if (rival) voices.rival.set(engineState(rival.forward).revs, clamp(1 - gap / 45, 0, 1) * 0.8);
    voices.wind.set(smoothstep(12, 62, fast) * 0.085, 500 + fast * 16);
    voices.rain.set(theme.rain ? 0.035 : 0, 3400);
    cheer = damp(cheer, 0.22, 0.35, dt);
    const lapped = ((me.s % track.length) + track.length) % track.length;
    // The stands are at the start line, so the roar swells on every pass.
    voices.crowd.set(cheer * 0.05 * smoothstep(260, 40, Math.min(lapped, track.length - lapped)), 750 + cheer * 500);
    world?.excite(cheer);
  }

  const film = { shot: -1, from: new THREE.Vector3(), side: 1 };
  /** Cuts between trackside, helicopter and close tracking shots every few seconds. */
  function shoot(c: Car, m: CarModel): void {
    const shot = Math.floor(clock / 3);
    const { x, y, z } = m.root.position;
    const h = m.root.rotation.y;
    if (shot !== film.shot) {
      film.shot = shot;
      film.side = shot % 2 ? 1 : -1;
      const p = track.at(c.s + 62 / track.step, film.side * (track.wall - 1.1));
      film.from.set(p.x, p.y + 1.3, p.z);
      pipeline.cut();
    }
    const on = (right: number, up: number, ahead: number) => new THREE.Vector3(x - Math.cos(h) * right + Math.sin(h) * ahead, y + up, z + Math.sin(h) * right + Math.cos(h) * ahead);
    const t = clock % 3;
    const s = film.side;
    const [from, to, fov] = ([
      [on(s * 1.6, 0.75, -5.6 + t * 0.3), on(0, 0.8, 6), 58],
      [film.from, on(0, 0.7, 0), 34],
      [on(s * 9, 13 - t, -17), on(0, 0, 9), 46],
      [on(s * 2.4, 0.85, 6.4 - t * 0.5), on(0, 0.7, 0), 52],
      [on(s * 3.6, 0.7, -1.2 + t * 0.8), on(0, 0.6, 0.6), 56],
      [on(0, 2.1, -6.6), on(0, 0.9, 6), 66],
    ] as const)[shot % 6]!;
    camera.position.copy(from);
    camera.up.set(0, 1, 0);
    camera.lookAt(to);
    camera.fov = fov;
    camera.updateProjectionMatrix();
  }

  const eye = new THREE.Vector3();
  const look = new THREE.Vector3();
  function follow(c: Car, m: CarModel, dt: number): void {
    const heading = m.root.rotation.y;
    const drift = c.forward > 5 ? Math.atan2(c.side, c.forward) : 0;
    const want = heading - drift * 0.45;
    const turn = Math.atan2(Math.sin(want - rig.heading), Math.cos(want - rig.heading));
    const jump = rig.jump;
    rig.heading += jump ? turn : turn * (1 - Math.exp(-7.5 * dt));
    const { x, y, z } = m.root.position;
    const mode = c.progress.finish !== null ? 'chase' : VIEWS[rig.view]!;
    const pace = clamp(Math.abs(c.forward) / 60, 0, 1);
    const shake = rig.shake.sample(dt);
    if (mode === 'bonnet') {
      eye.set(0, 1.02, 0.62).applyMatrix4(m.root.matrixWorld);
      look.set(0, 0.86, 14).applyMatrix4(m.root.matrixWorld);
    } else {
      const orbit = c.progress.finish !== null ? rig.heading + Math.sin(clock * 0.35) * 1.4 : rig.heading;
      const back = mode === 'close' ? 4.7 : 6.1 + pace * 0.8;
      const up = mode === 'close' ? 1.65 : 2.15;
      eye.set(x - Math.sin(orbit) * back, y + up, z - Math.cos(orbit) * back);
      const ground = track.at(track.locate(eye.x, eye.z, c.s).s).y;
      eye.y = Math.max(eye.y, ground + 1.1);
      look.set(x + Math.sin(rig.heading) * 4, y + 0.95, z + Math.cos(rig.heading) * 4);
    }
    if (jump) rig.position.copy(eye);
    else rig.position.set(eye.x, damp(rig.position.y, eye.y, mode === 'bonnet' ? 60 : 9, dt), eye.z);
    camera.position.copy(rig.position);
    camera.position.x += shake.x * 0.22;
    camera.position.y += shake.y * 0.16;
    camera.up.set(0, 1, 0);
    camera.lookAt(look);
    camera.rotateZ(shake.roll * 0.06 + (mode === 'bonnet' ? 0 : clamp(c.ay, -15, 15) * -0.0011));
    rig.fov = jump ? 60 : damp(rig.fov, 58 + pace * 15 * (ctx.reducedMotion ? 0.3 : 1), 4, dt);
    // Tall, narrow views keep enough of the road's width in sight.
    const least = 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(27)) / camera.aspect);
    const fov = clamp(Math.max(rig.fov, THREE.MathUtils.radToDeg(least)), 40, 86);
    if (FILM) { shoot(c, m); rig.jump = false; return; }
    if (Math.abs(camera.fov - fov) > 0.01) { camera.fov = fov; camera.updateProjectionMatrix(); }
    if (jump) pipeline.cut();
    rig.jump = false;
  }

  const wheelMatrix = new THREE.Matrix4();
  const part = new THREE.Matrix4();
  const euler = new THREE.Euler();
  const beams: Beam[] = Array.from({ length: BEAMS }, () => ({ position: new THREE.Vector3(), direction: new THREE.Vector3(), colour: new THREE.Color(0) }));

  function pose(alpha: number, dt: number): void {
    const counts = [0, 0, 0];
    models.forEach((m, i) => {
      const c = race!.cars[i];
      m.root.visible = Boolean(c);
      if (!c) return;
      const x = lerp(c.px, c.x, alpha);
      const z = lerp(c.pz, c.z, alpha);
      const turn = Math.atan2(Math.sin(c.heading - c.pHeading), Math.cos(c.heading - c.pHeading));
      const heading = c.pHeading + turn * alpha;
      const spot = track.locate(x, z, c.s);
      const ground = track.at(spot.s);
      const slope = Math.atan(track.slope(spot.s)) * Math.cos(heading - ground.heading);
      m.root.position.set(x, ground.y, z);
      m.root.rotation.set(-slope, heading, 0, 'YXZ');
      m.root.updateMatrixWorld();
      const rumble = c.surface === 'kerb' ? 0.008 : c.surface === 'grass' ? 0.016 : 0.002;
      const shiver = Math.sin(clock * 71 + i) * rumble * clamp(Math.abs(c.forward) / 20, 0, 1);
      m.body.position.y = damp(m.body.position.y, shiver - Math.abs(c.ax) * 0.0006, 30, dt);
      m.body.rotation.set(clamp(-c.ax, -14, 14) * 0.0028, 0, clamp(-c.ay, -16, 16) * 0.0027 + c.damage * 0.012);
      m.before.copy(m.now);
      m.now.copy(m.root.matrixWorld);
      if (rig.jump) m.before.copy(m.now);
      m.set(c.controls.brake > 0.05 || race!.time < 0 ? 1 : 0, theme.headlights, c.damage);
      spin[i]! += (c.forward * dt) / WHEEL.radius;
      const far = camera.position.distanceTo(m.root.position);
      const level = !fx['Detail levels'] || far < 13 ? 0 : far < 42 ? 1 : 2;
      for (const axle of [CAR.front, -CAR.rear]) for (const side of [1, -1]) {
        const steer = axle > 0 ? -c.wheelAngle : 0;
        euler.set(spin[i]! * side, steer + (side < 0 ? Math.PI : 0), 0, 'YXZ');
        part.makeRotationFromEuler(euler).setPosition(side * WHEEL.x, WHEEL.y, axle);
        wheelMatrix.multiplyMatrices(m.root.matrixWorld, part);
        wheels[level]!.setMatrixAt(counts[level]!++, wheelMatrix);
      }
    });
    wheels.forEach((w, l) => { w.count = counts[l]!; w.visible = w.count > 0; w.instanceMatrix.needsUpdate = true; });
  }

  function lightUp(): void {
    if (!theme.headlights) { beams.forEach((b) => b.colour.setScalar(0)); return; }
    const me = race!.cars[0]!;
    const byDistance = [...race!.cars].sort((a, b) => Math.hypot(me.x - a.x, me.z - a.z) - Math.hypot(me.x - b.x, me.z - b.z));
    beams.forEach((b, i) => {
      const c = byDistance[i];
      if (!c) { b.colour.setScalar(0); return; }
      const m = models[c.id]!;
      b.position.set(0, 0.62, 2.1).applyMatrix4(m.now);
      b.direction.set(0, -0.045, 1).transformDirection(m.now);
      b.colour.setRGB(1, 0.92, 0.78).multiplyScalar(2.4 * theme.headlights);
      const s = spots[i];
      if (s) {
        // The nearest rival's lamps must not bleach the back of the player's car.
        s.intensity = (c.human ? 75 : 30) * theme.headlights;
        s.position.copy(b.position);
        s.target.position.copy(b.position).addScaledVector(b.direction, 30);
      }
    });
  }

  const instance: GameInstance = {
    start(next) {
      const fresh = !world || next.level !== setup?.level;
      setup = next;
      if (fresh) loadLevel(next.level);
      race?.free();
      race = new Race(R, track, {
        bots: next.tutorial ? 0 : BOTS, difficulty: next.difficulty, seed: next.seed, practice: next.tutorial, laps: RACE_LAPS,
      });
      if (AUTOPILOT) race.cars[0]!.bot = new BotDriver(track, next.difficulty, ctx.random(next.seed));
      steps = closing = 0;
      done = false;
      cheer = 0.3;
      notices = [];
      skids.clear();
      smoke.system.clear();
      sparks.system.clear();
      rig.jump = true;
      world!.lights(next.tutorial ? -1 : 0);
      silence();
      ctx.audio.style = STYLE;
      voices = {
        own: ctx.audio.engine(ENGINE, 0.16),
        rival: ctx.audio.engine(ENGINE, 0.07, 1.13), skid: ctx.audio.noiseLoop(1.8), crowd: ctx.audio.noiseLoop(), wind: ctx.audio.noiseLoop(), rain: ctx.audio.noiseLoop(),
      };
      hud();
      // Compiles every shader behind the loading screen, not on the first lap.
      if (fresh) instance.render(0, 0);
    },
    update(dt) {
      if (!race || done) return;
      clock += dt;
      const i = ctx.input.player();
      const c = race.cars[0]!;
      const want = { steer: i.x, throttle: i.held('accel') ? 1 : 0, brake: i.held('brake') ? 1 : 0 };
      const input = { ...assist(track, c, want, { steer: ctx.assist('steer'), brake: ctx.assist('brake') }), reset: i.pressed('b') };
      if (i.pressed('c')) { rig.view = (rig.view + 1) % VIEWS.length; rig.jump = true; }
      if (setup.tutorial) {
        if (c.forward > 7) ctx.completeTutorialStep('go');
        if (Math.abs(i.x) > 0.3 && c.forward > 3) ctx.completeTutorialStep('steer');
        if (i.held('brake') && c.forward > 2) ctx.completeTutorialStep('brake');
      }
      // Finishing the tutorial restarts the match, so this step belongs to the new race.
      for (const e of race.step(dt, input)) react(e);
      for (const c of race.cars) trail(c, dt);
      sound(dt);
      if (steps++ % 4 === 0) hud();
      if (!race.over) return;
      // A moment on the finish line before the result covers it.
      closing += dt;
      if (closing < 1.4) return;
      done = true;
      silence();
      const { outcome, time } = race.over;
      ctx.finish({
        outcome, score: AUTOPILOT ? null : time,
        headline: outcome === 'draw' ? 'Dead heat' : outcome === 'win' ? 'You won the race' : time === null ? 'Out of time' : `You finished ${ordinal(race.cars[0]!.place)}`,
      });
    },
    render(alpha, frameDt) {
      if (!race || !world) return;
      const dt = Math.min(frameDt, 0.1);
      pose(alpha, dt);
      const me = race.cars[0]!;
      follow(me, models[0]!, dt);
      lightUp();
      smoke.update(dt);
      sparks.update(dt);
      camera.updateMatrixWorld();
      const density = 0.45 + 0.55 * QUALITY[pipeline.quality].density;
      if (fx.Instancing) world.lods.forEach((l) => l.update(camera, density, !fx['Detail levels']));
      if (guide) {
        guide.mesh.visible = !FILM && ctx.assist('line') && me.progress.finish === null;
        guide.aim(me.s, me.forward);
      }
      rain?.material.uniforms.velocity!.value.set(Math.sin(me.heading) * me.forward, 0, Math.cos(me.heading) * me.forward);
      pipeline.render(frameDt, models.filter((_, i) => race!.cars[i]), beams);
    },
    resize: (l) => pipeline.resize(l),
    setQuality: (t) => pipeline.setQuality(t),
    stats: () => pipeline.stats(),
    effects: () => fx,
    setEffect(name, on) { fx[name as Effect] = on; apply(name as Effect, on); },
    destroy() {
      silence();
      race?.free();
      race = null;
      clearLevel();
      models.forEach((m) => m.disposeExtras());
      for (const m of Object.values(maps)) { m.map.dispose(); m.normalMap.dispose(); m.orm.dispose(); }
      pipeline.destroy();
    },
  };
  return instance;
}
