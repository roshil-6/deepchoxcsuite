import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { buildingGeometry, facadeMaterial } from '@/render3d/city';
import { at, finish, finishMaterial } from '@/render3d/finish';
import { InstancedLod, type LodOptions, type Placement } from '@/render3d/instances';
import { boulder, crownMaterial, place, tree, trio, type Trio } from '@/render3d/nature';
import { patch } from '@/render3d/patch';
import { MIRROR, type Pipeline } from '@/render3d/pipeline';
import { pbrParams, type PbrMaps, type Surface } from '@/render3d/textures';
import { board, crowdMaterial, fanGeometry, personGeometry, SIGNS, signTexture, standGeometry } from '@/render3d/venue';
import { createWater } from '@/render3d/water';
import { clamp, lerp, smoothstep } from '@/sdk/math';
import { createNoise2, fbm } from '@/sdk/noise';
import { createRng } from '@/sdk/rng';
import type { Theme } from './themes';
import { HALF, WATER, type Track } from '../play/track';
import { obstacles } from '../play/trail';

export type Maps = Record<Exclude<Surface, 'asphalt' | 'metal'>, PbrMaps>;
type Level = 0 | 1 | 2;
export type Land = (x: number, z: number) => number;
const EDGE = 14;

/** Height of the ground anywhere. Matches the riders' course exactly between the track edges. */
export function survey(track: Track): Land {
  const { look, seed } = track.def;
  const noise = createNoise2(seed);
  return (x, z) => {
    const a = Math.abs(z);
    // Water gaps carry on as a winding creek on both sides.
    const wx = x + Math.sin(z * 0.07) * 7 * smoothstep(7, 30, a);
    const h = track.soil(a < 7 ? x : wx);
    if (a <= HALF) return h;
    const base = track.land(wx);
    const bump = fbm(noise, x * 0.05, z * 0.05, 3) * 0.5 + 0.5;
    let y = base + 0.05 + bump * 0.5 * smoothstep(HALF + 1, 12, a);
    if (z < 0) {
      if (look === 'arena') y = lerp(y, base + 0.35, smoothstep(6, 9, a));
      else {
        y += smoothstep(7, 11, a) * 0.8;
        if (look === 'pinewater') {
          const shore = 34 + fbm(noise, x * 0.012, 4, 3) * 16;
          const far = 128 + fbm(noise, x * 0.008, 9, 3) * 40;
          y = lerp(y, -3, smoothstep(shore - 9, shore + 7, a) * (1 - smoothstep(far - 14, far + 20, a)));
          y += smoothstep(far, far + 260, a) * (46 + 62 * Math.abs(fbm(noise, x * 0.0032, z * 0.0032, 5)) * 1.8);
        } else if (look === 'foothills' || look === 'snow') {
          // Rolling meadows, then peaks.
          y += smoothstep(12, 60, a) * bump * 7 + smoothstep(90, 380, a) * (30 + 150 * Math.abs(fbm(noise, x * 0.0034, z * 0.0034, 5)) * (look === 'snow' ? 1.6 : 1));
        } else {
          y += smoothstep(26, 90, a) * (2 + bump * 5);
          // Flat-topped rock towers with stepped sides.
          const m = fbm(noise, x * 0.0055 + 3, z * 0.0062, 4);
          const cliff = smoothstep(0.02, 0.09, m) * 26 + smoothstep(0.13, 0.19, m) * 30 + smoothstep(0.26, 0.31, m) * 22;
          y += cliff * smoothstep(66, 105, a) * (1 + smoothstep(200, 600, a) * 0.8);
        }
      }
    } else if (look !== 'arena') y -= smoothstep(8, 40, a) * 1.1 * Math.min(1, Math.max(0, y - 0.1));
    y = lerp(h, y, smoothstep(HALF, HALF + 3.2, a));
    const creek = smoothstep(-0.3, -0.95, h) * (look === 'arena' ? 1 - smoothstep(6, 9, a) : 1 - smoothstep(60, 80, a));
    return lerp(y, Math.min(y, h), creek);
  };
}

/** Dirt where people ride, and the land's own cover beside it. Darker and shinier near water. */
function groundMaterial(theme: Theme, maps: Maps): THREE.MeshStandardMaterial {
  const cover = maps[theme.cover === 'snow' ? 'dirt' : theme.cover];
  return patch(new THREE.MeshStandardMaterial({ ...pbrParams(maps.dirt), vertexColors: true, metalness: 0 }), {
    key: 'mx-ground',
    uniforms: { cMap: { value: cover.map }, cNormal: { value: cover.normalMap }, cOrm: { value: cover.orm }, dirt: { value: new THREE.Color(theme.dirt) }, snow: { value: theme.cover === 'snow' ? 1 : 0 }, bands: { value: theme.cover === 'dirt' && !theme.night ? 1 : 0 } },
    vertexHead: 'attribute float ridden; varying float vRidden; varying vec3 vWorld;',
    vertex: { begin_vertex: 'vRidden = ridden; vWorld = (modelMatrix * vec4(position, 1.0)).xyz;' },
    fragmentHead: 'uniform sampler2D cMap, cNormal, cOrm; uniform vec3 dirt; uniform float bands, snow; varying float vRidden; varying vec3 vWorld; float ride, damp;',
    fragment: {
      map_fragment: /* glsl */ `
float clump = texture2D(map, vMapUv * 0.31).g;
ride = smoothstep(0.35, 0.65, vRidden + (clump - 0.55) * 0.9);
vec3 cover = texture2D(cMap, vMapUv * 0.8).rgb * (0.7 + 0.6 * texture2D(cMap, vMapUv * 0.09).g) * vColor.rgb;
// Snow is smooth and bright, a little hollowed by the wind. Rock keeps its grain.
float drift = texture2D(cMap, vMapUv * vec2(0.05, 0.13)).g;
cover = mix(cover, vColor.rgb * (0.78 + 0.22 * drift), snow);
// Layers of stone show on cliffs.
float layer = texture2D(map, vec2(vWorld.x * 0.004 + vWorld.z * 0.004, vWorld.y * 0.035)).g;
cover *= mix(1.0, 0.6 + 0.8 * layer, bands * smoothstep(5.0, 16.0, vWorld.y));
// Tyre ruts run along the course, wandering a little.
float wander = texture2D(map, vec2(vWorld.x * 0.006, 0.3)).g * 1.4;
float rut = texture2D(map, vec2(vWorld.x * 0.021, (vWorld.z + wander) * 0.42)).g;
vec3 soil = diffuseColor.rgb / max(vColor.rgb, vec3(0.001)) * dirt * 1.25;
soil *= 0.62 + 0.62 * smoothstep(0.35, 0.8, rut);
soil *= 0.8 + 0.4 * texture2D(map, vMapUv * 0.07).g;
diffuseColor.rgb = mix(cover, soil, ride);
damp = smoothstep(0.12, -0.16, vWorld.y + (clump - 0.55) * 0.3);
diffuseColor.rgb *= 1.0 - 0.55 * damp;`,
      roughnessmap_fragment: 'roughnessFactor = mix(texture2D(cOrm, vMapUv * 0.8).g, roughnessFactor, ride); roughnessFactor = mix(max(roughnessFactor, 0.9), 0.55, damp * 0.8);',
      metalnessmap_fragment: 'metalnessFactor = 0.0;',
      '=normal_fragment_maps': /* glsl */ `
vec3 mapN = mix(texture2D(cNormal, vMapUv * 0.8).xyz, texture2D(normalMap, vNormalMapUv).xyz, ride) * 2.0 - 1.0;
mapN.xy *= normalScale * mix(1.0, 0.3, snow * (1.0 - ride));
normal = normalize(tbn * mapN);`,
    },
  });
}

function groundMesh(land: Land, xs: number[], zs: number[], theme: Theme, material: THREE.Material, sink: number): THREE.Mesh {
  const pos: number[] = [];
  const uv: number[] = [];
  const colour: number[] = [];
  const ridden: number[] = [];
  const normal: number[] = [];
  const index: number[] = [];
  const cover = new THREE.Color(theme.land);
  const rock = new THREE.Color(theme.rock);
  const e = 0.2;
  const n = new THREE.Vector3();
  zs.forEach((z, j) => xs.forEach((x, i) => {
    const y = land(x, z);
    const reach = Math.abs(z) > 20 ? 1.5 : e;
    n.set(land(x - reach, z) - land(x + reach, z), reach * 2, land(x, z - reach) - land(x, z + reach)).normalize();
    const c = cover.clone().lerp(rock, smoothstep(0.88, 0.7, n.y) * (Math.abs(z) > 9 ? 1 : 0));
    pos.push(x, y - (sink && Math.abs(z) < EDGE - 0.1 ? sink : 0), z);
    normal.push(n.x, n.y, n.z);
    uv.push(x / 3.2, z / 3.2);
    colour.push(c.r, c.g, c.b);
    ridden.push(1 - smoothstep(HALF - 0.2, HALF + 1.8, Math.abs(z)));
    if (i < xs.length - 1 && j < zs.length - 1) {
      const a = j * xs.length + i;
      index.push(a, a + 1, a + xs.length, a + 1, a + xs.length + 1, a + xs.length);
    }
  }));
  const g = new THREE.BufferGeometry();
  for (const [name, data, size] of [['position', pos, 3], ['normal', normal, 3], ['uv', uv, 2], ['color', colour, 3], ['ridden', ridden, 1]] as const) g.setAttribute(name, new THREE.Float32BufferAttribute(data, size));
  // Rows run towards the viewer (rising z), so this order faces up.
  for (let i = 0; i < index.length; i += 3) [index[i + 1], index[i + 2]] = [index[i + 2]!, index[i + 1]!];
  g.setIndex(index);
  const mesh = new THREE.Mesh(g, material);
  mesh.receiveShadow = true;
  mesh.castShadow = !sink;
  if (sink) mesh.layers.enable(MIRROR); // the course itself lies too low to be mirrored
  return mesh;
}

const seg = (level: Level) => [16, 8, 5][level]!;
function baleGeometry(level: Level): THREE.BufferGeometry {
  const parts = [finish(new RoundedBoxGeometry(1.1, 0.5, 0.55, [4, 2, 1][level]!, 0.07).translate(0, 0.25, 0), 0xd9b45c, 0.95, 0)];
  for (const x of [-0.28, 0.28]) parts.push(finish(new RoundedBoxGeometry(0.03, 0.52, 0.57, 1, 0.01).translate(x, 0.25, 0), 0x8a5a24, 0.9, 0));
  if (level === 0) for (let i = 0; i < 46; i++) {
    const a = i * 2.399;
    parts.push(finish(at(new THREE.CylinderGeometry(0.004, 0.004, 0.12, 4), Math.sin(a) * 0.5, 0.5 + Math.sin(i) * 0.012, Math.cos(a * 1.7) * 0.24, 1.2, a), 0xe8cf8a, 0.95, 0));
  }
  return mergeGeometries(parts)!;
}
const tyreStack = (level: Level) => mergeGeometries([0, 1, 2].map((h) => finish(new THREE.TorusGeometry(0.29, 0.13, [12, 7, 4][level], [24, 12, 7][level]).rotateX(Math.PI / 2).translate(0, 0.14 + h * 0.26, 0), h === 1 ? 0xffffff : 0x26262b, 0.85, 0)))!;
const postGeometry = (level: Level) => mergeGeometries([
  finish(new THREE.CylinderGeometry(0.03, 0.035, 1.15, seg(level)).translate(0, 0.57, 0), 0xffffff, 0.6, 0),
  finish(new THREE.SphereGeometry(0.045, seg(level), 6).translate(0, 1.16, 0), 0xf43f8e, 0.5, 0),
])!;
/** A tall curved flag on a pole. The cloth takes the instance colour. */
function flagGeometry(level: Level): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(0.02, 0.9); s.lineTo(0.62, 1.05); s.quadraticCurveTo(0.8, 2.6, 0.42, 3.5); s.quadraticCurveTo(0.24, 3.85, 0.02, 3.7);
  const cloth = new THREE.ExtrudeGeometry(s, { depth: 0.012, bevelEnabled: false, curveSegments: [14, 6, 3][level] });
  return mergeGeometries([finish(cloth, 0xffffff, 0.75, 0), finish(new THREE.CylinderGeometry(0.022, 0.035, 3.8, seg(level)).translate(0, 1.9, 0), 0xc9ccd6, 0.35, 0.8)])!;
}
function cactusGeometry(level: Level): THREE.BufferGeometry {
  const rib = (r: number, h: number) => {
    const n = [40, 16, 8][level]!;
    const g = new THREE.CapsuleGeometry(r, h, [8, 4, 2][level]!, n, [6, 2, 1][level]);
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) { const k = 1 + Math.cos(Math.atan2(p.getZ(i), p.getX(i)) * 10) * (level === 2 ? 0 : 0.09); p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); }
    g.computeVertexNormals();
    return finish(g, 0x4f7a43, 0.8, 0);
  };
  const parts = [rib(0.26, 3).translate(0, 1.75, 0)];
  for (const [s, y, l] of [[1, 1.7, 1], [-1, 2.2, 0.8]] as const) {
    parts.push(rib(0.16, 0.5).rotateZ(Math.PI / 2).translate(s * 0.4, y, 0), rib(0.16, l).translate(s * 0.72, y + l / 2 + 0.05, 0));
  }
  return mergeGeometries(parts)!;
}
/** Lattice mast with a bank of lamps aimed down at the track. */
function mastGeometry(level: Level): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const bar = (a: THREE.Vector3, b: THREE.Vector3, r: number) => {
    const g = new THREE.CylinderGeometry(r, r, a.distanceTo(b), [8, 5, 3][level]);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize())).translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    parts.push(finish(g, 0x6a6e7c, 0.4, 0.8));
  };
  const corner = (i: number, y: number) => { const w = lerp(0.95, 0.45, y / 20); return new THREE.Vector3(i % 3 ? w : -w, y, i > 1 ? w : -w); };
  for (let i = 0; i < 4; i++) bar(corner(i, 0), corner(i, 20), 0.09);
  if (level < 2) for (let k = 0; k < (level ? 5 : 10); k++) for (let i = 0; i < 4; i++) { const s = level ? 4 : 2; bar(corner(i, k * s), corner((i + 1) % 4, (k + 1) * s), 0.035); }
  parts.push(finish(at(new RoundedBoxGeometry(6.4, 3, 0.3, 1, 0.08), 0, 21, 0.4, 0.5), 0x2b2d3a, 0.5, 0.6));
  for (let y = 0; y < 3; y++) for (let x = 0; x < 6; x++) parts.push(finish(at(new THREE.SphereGeometry(0.4, [14, 8, 5][level], [8, 5, 3][level]).scale(1, 1, 0.35), -2.6 + x * 1.04, 21 + (y - 1) * 0.92 * Math.cos(0.5) - 0.09, 0.62 + (y - 1) * 0.92 * Math.sin(0.5), 0.5), 0xffffff, 9, 0));
  return mergeGeometries(parts)!;
}

/** START and FINISH, one row each. */
function gateSigns(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 512;
  const g = c.getContext('2d')!;
  ([['START', '#7C3AED'], ['FINISH', '#F43F8E']] as const).forEach(([text, back], i) => {
    g.fillStyle = back;
    g.fillRect(0, i * 256, 1024, 256);
    for (let x = 0; x < 32; x++) for (let y = 0; y < 2; y++) for (const top of [0, 1]) {
      g.fillStyle = (x + y) % 2 ? '#fff' : '#111';
      g.fillRect(x * 32, i * 256 + (top ? y * 20 : 216 + y * 20), 32, 20);
    }
    g.fillStyle = '#fff';
    g.font = '800 150px "Bricolage Grotesque Variable", system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, 512, i * 256 + 134);
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export interface World {
  root: THREE.Group;
  scenery: THREE.Group;
  lods: InstancedLod[];
  land: Land;
  mirrorOn: { value: number };
  /** Lamps lit before the start, or -1 for go. */
  lights(n: number): void;
  /** 0 standing to 1 flat on the ground. */
  gate(open: number): void;
  excite(amount: number): void;
  /** Floodlights, for light beams through the haze. */
  masts: THREE.Vector3[];
  textures: THREE.Texture[];
}

export function buildWorld(track: Track, theme: Theme, maps: Maps, pipeline: Pipeline): World {
  const root = new THREE.Group();
  const scenery = new THREE.Group();
  const lods: InstancedLod[] = [];
  const mirrorOn = { value: 1 };
  const land = survey(track);
  const rng = createRng(track.def.seed + 900);
  const { time } = pipeline.shared;
  const { look } = track.def;
  const { length, lips } = track;
  /** Summit Trail is wild country: no fences, crowds or sponsors. */
  const trail = track.def.stage !== undefined;
  const extent = Math.max(1, length / 760);
  const add = (places: Placement[], o: LodOptions) => {
    if (!places.length) return;
    const l = new InstancedLod(places, o);
    lods.push(l);
    scenery.add(l.group);
  };

  const ground = groundMaterial(theme, maps);
  const near = [-14, -11.5, -9.5, -8, -7, -6, -5.2, -4.4, -3.3, -2.2, -1.1, 0, 1.1, 2.2, 3.3, 4.4, 5.2, 6, 7, 8, 9.5, 11.5, 14];
  for (let x = -56; x < length + 80; x += 24) root.add(groundMesh(land, Array.from({ length: 97 }, (_, i) => x + i * 0.25), near, theme, ground, 0));
  const wide: number[] = [];
  for (let x = -420; x <= length + 420; x += x < -80 || x > length + 100 ? 9 : trail ? 4 : 3) wide.push(x);
  // The verge nearest the viewer is finer, so no gap opens where it meets the course.
  const front: number[] = [];
  for (let x = -420; x <= length + 420; x += x < -80 || x > length + 100 ? 9 : 1) front.push(x);
  const deep = Array.from({ length: 78 }, (_, i) => (i ? -EDGE - ((i - 1) / 76) ** 2.1 * 800 : -EDGE + 0.8)).reverse();
  root.add(groundMesh(land, wide, deep, theme, ground, 0.4), groundMesh(land, front, [13.2, 14, 16, 19, 23, 28, 34, 42, 52, 66], theme, ground, 0.4));
  const sheet = new THREE.PlaneGeometry(length + 840, 860).rotateX(-Math.PI / 2).translate(length / 2, 0, -364);
  root.add(scenery, createWater(pipeline, mirrorOn, { colour: theme.water, rain: false, y: WATER, shape: sheet }));

  const dry = (x: number, z: number) => land(x, z) > WATER + 0.2;
  const spot = (x: number, z: number, turn = 0, s = 1) => place(x, land(x, z) - 0.02, z, turn, s);

  // Fence posts and tape behind the course.
  const posts: Placement[] = [];
  const tape: number[] = [];
  const tapeIndex: number[] = [];
  const tapeColour: number[] = [];
  const FENCE = -6.6;
  for (let x = -20; x < length + 30 && !trail; x += 3) {
    if (!dry(x, FENCE)) continue;
    posts.push({ matrix: spot(x, FENCE), colour: new THREE.Color(0xf4f4f8) });
    if (!dry(x + 3, FENCE) || !dry(x + 1.5, FENCE)) continue;
    for (const h of [0.55, 1.0]) for (let k = 0; k < 6; k++) {
      const at0 = (q: number) => { const wx = x + q * 3; return [wx, lerp(land(x, FENCE), land(x + 3, FENCE), q) + h - Math.sin(q * Math.PI) * 0.05] as const; };
      const [a, b] = [at0(k / 6), at0((k + 1) / 6)];
      const i = tape.length / 3;
      tape.push(a[0], a[1], FENCE, b[0], b[1], FENCE, a[0], a[1] + 0.09, FENCE, b[0], b[1] + 0.09, FENCE);
      const c = new THREE.Color(k % 2 ? 0xffffff : look === 'pinewater' ? 0xe11d48 : 0x5b2be0);
      for (let q = 0; q < 4; q++) tapeColour.push(c.r, c.g, c.b);
      tapeIndex.push(i, i + 1, i + 2, i + 2, i + 1, i + 3);
    }
  }
  const tapeGeometry = new THREE.BufferGeometry();
  tapeGeometry.setAttribute('position', new THREE.Float32BufferAttribute(tape, 3));
  tapeGeometry.setAttribute('color', new THREE.Float32BufferAttribute(tapeColour, 3));
  tapeGeometry.setIndex(tapeIndex);
  tapeGeometry.computeVertexNormals();
  if (tape.length) scenery.add(new THREE.Mesh(tapeGeometry, new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.55 })));
  add(posts, { geometry: trio(postGeometry), material: finishMaterial('plain'), near: 12, far: 28, reach: 130 });

  // Bales and tyres line both edges, and only a few bales on the near side, where they must not hide a rider.
  const bales: Placement[] = [];
  const tyres: Placement[] = [];
  const guard = (x: number, z: number) => {
    if (!dry(x, z)) return;
    if (z > 0 || rng.next() < 0.55) bales.push({ matrix: spot(x, z, rng.range(-0.25, 0.25), rng.range(0.92, 1.05)), colour: new THREE.Color().setScalar(rng.range(0.75, 1)) });
    else tyres.push({ matrix: spot(x, z, rng.range(0, 6)), colour: new THREE.Color(rng.pick([0xf43f8e, 0xffffff, 0xfacc15])) });
  };
  if (!trail) for (const l of lips) for (let x = l.x - 9; x < l.x + 34; x += 1.5) { guard(x, -5.7); }
  if (!trail) for (let x = 24; x < length; x += rng.range(7, 16)) guard(x, rng.next() < 0.6 ? -5.7 : 7.9);
  add(bales, { geometry: trio(baleGeometry), material: finishMaterial('plain'), near: 11, far: 26, reach: 140, mirror: true });
  add(tyres, { geometry: trio(tyreStack), material: finishMaterial('plain'), near: 11, far: 26, reach: 140, mirror: true });

  const flags: Placement[] = [];
  const cloth = [0xf43f8e, 0x22d3ee, 0xfacc15, 0xa3e635, 0x7c3aed];
  lips.forEach((l, i) => { for (const [k, dx] of [-1.5, 0.2].entries()) flags.push({ matrix: spot(l.x + dx, -6 - k * 0.3), colour: new THREE.Color(cloth[(i + k) % cloth.length]) }); });
  for (const x of [-9, -5, 9, 13, length - 8, length - 4, length + 6, length + 10]) flags.push({ matrix: spot(x, -7.2), colour: new THREE.Color(rng.pick(cloth)) });
  const flag = finishMaterial('flag');
  const flagShell = flag.onBeforeCompile;
  flag.onBeforeCompile = (s, r) => {
    flagShell(s, r);
    s.uniforms.clock = time;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float clock;')
      .replace('vFinish = finish;', 'vFinish = finish; transformed.z += sin(clock * 5.0 + position.x * 5.0 + position.y * 1.7 + instanceMatrix[3].x) * position.x * 0.22;');
  };
  add(flags, { geometry: trio(flagGeometry), material: flag, near: 24, far: 55, reach: 180, mirror: true });

  // The crowd: standing at the jumps, or seated in the arena.
  const people: Placement[] = [];
  const shirts = [0xf43f8e, 0x22d3ee, 0xfacc15, 0xa3e635, 0xffffff, 0x7c3aed, 0xfb923c];
  const shirt = () => new THREE.Color(rng.pick(shirts)).multiplyScalar(rng.range(0.55, 1));
  if (look === 'arena') {
    const stands: Placement[] = [];
    for (let x = -22; x < length + 40; x += 25.5) {
      const m = place(x, land(x, -11) - 0.1, -11.5, Math.PI);
      stands.push({ matrix: m });
      for (let row = 0; row < 9; row++) for (let seat = 0; seat < 34; seat++) {
        if (rng.next() < 0.14) continue;
        people.push({ matrix: m.clone().multiply(place(-11.4 + seat * 0.69 + rng.range(-0.08, 0.08), 0.5 + row * 0.52, row * 0.92 + 0.05, rng.range(-0.3, 0.3), rng.range(0.92, 1.1))), colour: shirt() });
      }
    }
    add(stands, { geometry: trio(standGeometry), material: finishMaterial('plain'), near: 45, far: 110, mirror: true });
  } else if (!trail) {
    const groups = [...lips.map((l) => ({ x: l.x + 8, w: 17 })), { x: 2, w: 16 }, { x: length, w: 20 }];
    for (const { x, w } of groups) for (let i = 0; i < 80; i++) {
      const px = x + rng.range(-1, 1) * w;
      const pz = -7.8 - rng.next() ** 1.5 * 5;
      if (dry(px, pz)) people.push({ matrix: spot(px, pz, rng.range(-0.5, 0.5), rng.range(0.9, 1.08)), colour: shirt() });
    }
  }
  const excite = { value: 0.25 };
  add(people, { geometry: trio(look === 'arena' ? personGeometry : fanGeometry), material: crowdMaterial(time, excite), near: 11, far: 27, reach: 110, castShadow: look !== 'arena' });

  // Sponsor boards on the fence.
  const signs = signTexture();
  const boards: THREE.BufferGeometry[] = [];
  const backs: THREE.BufferGeometry[] = [];
  for (let x = 20, k = 0; x < length - 20 && !trail; x += rng.range(13, 26), k++) {
    if (!dry(x - 3, FENCE) || !dry(x + 3, FENCE)) continue;
    const slope = Math.atan((land(x + 2.6, FENCE) - land(x - 2.6, FENCE)) / 5.2);
    const m = new THREE.Matrix4().makeTranslation(x, land(x, FENCE) + 0.62, FENCE + 0.12).multiply(new THREE.Matrix4().makeRotationZ(slope));
    boards.push(board(k % SIGNS.length, 5.2, 0.72).translate(0, 0, 0.045).applyMatrix4(m));
    backs.push(finish(new RoundedBoxGeometry(5.3, 0.82, 0.07, 2, 0.025).applyMatrix4(m), 0x23203f, 0.5, 0.4));
  }
  const glow = theme.night ? 0.9 : 0.1;
  if (boards.length) {
    const face = new THREE.Mesh(mergeGeometries(boards)!, new THREE.MeshStandardMaterial({ map: signs, emissiveMap: signs, emissive: 0xffffff, emissiveIntensity: glow, roughness: 0.5 }));
    const back = new THREE.Mesh(mergeGeometries(backs)!, finishMaterial('plain'));
    back.castShadow = true;
    for (const q of [face, back]) { q.layers.enable(MIRROR); scenery.add(q); }
  }
  if (trail) root.add(obstacles(track, theme));

  // Start and finish: a truss over the track and a big board facing the viewer.
  const titles = gateSigns();
  const titleMaterial = new THREE.MeshStandardMaterial({ map: titles, emissiveMap: titles, emissive: 0xffffff, emissiveIntensity: theme.night ? 1.1 : 0.15, roughness: 0.5 });
  const steel: THREE.BufferGeometry[] = [];
  const faces: THREE.BufferGeometry[] = [];
  [-0.4, length].forEach((x, row) => {
    const y = track.height(x);
    // One mast on the far side carries the beam, so nothing stands between the viewer and the riders.
    steel.push(finish(new RoundedBoxGeometry(0.5, 6.4, 0.5, 2, 0.08).translate(x, y + 3.2, -7), 0x23203f, 0.4, 0.55));
    steel.push(finish(new RoundedBoxGeometry(0.4, 0.4, 11.6, 2, 0.08).translate(x, y + 6.1, -1.4), 0x23203f, 0.4, 0.55));
    steel.push(finish(at(new RoundedBoxGeometry(0.2, 0.2, 4.4, 1, 0.05), x, y + 4.9, -5.2, 0.62 * -1), 0x23203f, 0.4, 0.55));
    steel.push(finish(new RoundedBoxGeometry(7.3, 1.95, 0.2, 2, 0.06).translate(x, y + 4.3, -6.6), 0x16142c, 0.5, 0.4));
    const g = new THREE.PlaneGeometry(7, 1.75).translate(x, y + 4.3, -6.48);
    const uv = g.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - (row + 1 - uv.getY(i)) / 2);
    faces.push(g);
  });
  // Black and white squares across the finish line, laid on the dirt.
  const line: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 2; i++) for (let k = 0; k < 16; k++) line.push(finish(new THREE.PlaneGeometry(0.55, 0.55).rotateX(-Math.PI / 2).translate(length + i * 0.55, track.height(length) + 0.012, -4.1 + k * 0.55), (i + k) % 2 ? 0xf2f2f2 : 0x101014, 0.8, 0));
  const frame = new THREE.Mesh(mergeGeometries([...steel, ...line])!, finishMaterial('plain'));
  frame.castShadow = frame.receiveShadow = true;
  const title = new THREE.Mesh(mergeGeometries(faces)!, titleMaterial);
  for (const q of [frame, title]) { q.layers.enable(MIRROR); root.add(q); }

  // Start lamps beside the board, facing the viewer, and the gate that drops.
  const lampBox = new THREE.Mesh(finish(new RoundedBoxGeometry(0.75, 2.2, 0.3, 2, 0.1).translate(5, 4.2, -6.5), 0x0b0a14, 0.5, 0.4), finishMaterial('plain'));
  const lamps = [0, 1, 2].map((i) => {
    const l = new THREE.Mesh(new THREE.SphereGeometry(0.26, 24, 16), new THREE.MeshStandardMaterial({ color: 0x1a0508, roughness: 0.3 }));
    l.scale.z = 0.5;
    l.position.set(5, 4.86 - i * 0.66, -6.32);
    return l;
  });
  const gates = new THREE.Mesh(mergeGeometries(Array.from({ length: 9 }, (_, i) => [
    finish(new RoundedBoxGeometry(0.05, 0.05, 0.86, 1, 0.015).translate(0, 0.52, -3.68 + i * 0.92), 0xfacc15, 0.4, 0.5),
    ...[-0.38, 0, 0.38].map((z) => finish(new RoundedBoxGeometry(0.045, 0.52, 0.045, 1, 0.012).translate(0, 0.26, -3.68 + i * 0.92 + z), 0xfacc15, 0.4, 0.5)),
  ]).flat())!, finishMaterial('plain'));
  gates.position.set(-0.35, track.height(0) + 0.03, 0);
  gates.castShadow = true;
  root.add(lampBox, ...lamps, gates);

  const masts: THREE.Vector3[] = [];
  if (theme.night) {
    const spots: Placement[] = [];
    for (let x = 10; x < length + 30; x += 52) { spots.push({ matrix: place(x, land(x, -23) - 0.3, -23.5) }); masts.push(new THREE.Vector3(x, land(x, -23) + 21, -22.5)); }
    const m = finishMaterial('mast');
    const shell = m.onBeforeCompile;
    m.onBeforeCompile = (s, r) => {
      shell(s, r);
      s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\nif (vFinish.x > 2.0) totalEmissiveRadiance += vec3(8.5, 9.0, 10.0);');
    };
    add(spots, { geometry: trio(mastGeometry), material: m, near: 40, far: 100, reach: 420, mirror: true, castShadow: false });
    const towers: Placement[] = [];
    for (let i = 0; i < 900 && towers.length < 190; i++) {
      const x = rng.range(-300, length + 300);
      const z = -rng.range(58, 420);
      const w = rng.range(14, 26);
      if (towers.some((t) => Math.hypot(t.matrix.elements[12]! - x, t.matrix.elements[14]! - z) < w + 8)) continue;
      towers.push({ matrix: place(x, -0.5, z, rng.pick([0, 0.2, -0.35, 0.6]), w, rng.range(14, 40) + smoothstep(70, 260, -z) * rng.range(10, 80), rng.range(14, 24)), colour: new THREE.Color().setHSL(rng.range(0.6, 0.8), 0.12, rng.range(0.3, 0.55)) });
    }
    add(towers, { geometry: trio(buildingGeometry), material: facadeMaterial(maps.concrete), near: 70, far: 170, mirror: true, castShadow: false });
  } else {
    const mesa = look === 'mesa' || look === 'canyon';
    const plain = new THREE.MeshStandardMaterial({ ...pbrParams(mesa ? maps.dirt : maps.concrete), metalness: 0 });
    const rocks: Placement[] = [];
    for (let i = 0; i < 2400 * extent && rocks.length < 420 * extent; i++) {
      const x = rng.range(-60, length + 60);
      const z = rng.next() < 0.22 ? rng.range(8.5, 26) : -rng.range(13, 95);
      const y = land(x, z);
      if (y < WATER - 0.7) continue;
      const s = rng.range(0.25, 1) ** 1.6 * (z > 0 ? 0.55 : 1 + smoothstep(20, 80, -z) * 2.4);
      rocks.push({ matrix: place(x, y - s * 0.2, z, rng.range(0, 6), s, s * rng.range(0.55, 1), s * rng.range(0.8, 1.3)), colour: new THREE.Color(mesa ? theme.rock : look === 'snow' ? 0xdfe8f6 : 0xffffff).multiplyScalar(rng.range(0.6, 1)) });
    }
    add(rocks, { geometry: trio(boulder), material: plain, near: 12, far: 32, reach: 200, mirror: true });
    if (mesa) {
      const cacti: Placement[] = [];
      for (let i = 0; i < 900 * extent && cacti.length < 190 * extent; i++) {
        const x = rng.range(-60, length + 60);
        const z = -rng.range(15, 90);
        if (dry(x, z)) cacti.push({ matrix: spot(x, z, rng.range(0, 6), rng.range(0.7, 1.35)), colour: new THREE.Color().setScalar(rng.range(0.7, 1.05)) });
      }
      add(cacti, { geometry: trio(cactusGeometry), material: finishMaterial('plain'), near: 14, far: 38, reach: 220, mirror: true });
    } else for (const kind of ['pine', 'broad'] as const) {
      const spots: Placement[] = [];
      const want = Math.round((kind === 'pine' ? 1000 : look === 'snow' ? 0 : 260) * extent);
      if (!want) continue;
      const grove = createNoise2(track.def.seed + (kind === 'pine' ? 300 : 200));
      for (let i = 0; i < want * 9 && spots.length < want; i++) {
        const x = rng.range(-150, length + 150);
        const z = -(rng.next() < 0.42 ? rng.range(15, 34) : trail ? rng.range(34, 210) : rng.range(120, 330));
        if (!dry(x, z) || land(x, z) < 0.25 || grove(x * 0.02, z * 0.02) < (z > -40 ? -0.12 : -0.3)) continue;
        const size = rng.range(0.85, 1.5) * (kind === 'pine' ? 1.1 : 0.95);
        spots.push({ matrix: place(x, land(x, z) - 0.15, z, rng.range(0, 6.28), size, size * rng.range(0.9, 1.25)), colour: look === 'snow' ? new THREE.Color().setHSL(0.55, 0.16, rng.range(0.4, 0.78)) : new THREE.Color().setHSL(kind === 'pine' ? rng.range(0.28, 0.38) : rng.range(0.13, 0.27), kind === 'pine' ? 0.36 : 0.52, kind === 'pine' ? rng.range(0.15, 0.23) : rng.range(0.26, 0.38)) });
      }
      const built = ([0, 1, 2] as const).map((l) => tree(l, kind, rng.fork(kind)));
      add(spots, { geometry: built.map((t) => t.crown) as Trio, material: crownMaterial(maps.leaves, kind, time), near: 24, far: 60, mirror: true });
      add(spots.map((s) => ({ matrix: s.matrix })), { geometry: built.map((t) => t.trunk) as Trio, material: new THREE.MeshStandardMaterial({ ...pbrParams(maps.bark), metalness: 0 }), near: 24, far: 60, reach: 170 });
    }
  }

  return {
    root, scenery, lods, land, mirrorOn, masts, textures: [signs, titles],
    lights(n) {
      lamps.forEach((l, i) => {
        const m = l.material as THREE.MeshStandardMaterial;
        m.emissive.set(n < 0 ? 0x18ff5a : 0xff1420);
        m.emissiveIntensity = n < 0 ? 7 : i < n ? 11 : 0;
      });
    },
    gate(open) { gates.rotation.z = -clamp(open, 0, 1) * 1.54; },
    excite(k) { excite.value = k; },
  };
}
