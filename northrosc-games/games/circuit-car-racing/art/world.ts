import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { buildingGeometry, facadeMaterial } from '@/render3d/city';
import { at, finish, finishMaterial } from '@/render3d/finish';
import { InstancedLod, type LodOptions, type Placement } from '@/render3d/instances';
import { boulder, crownMaterial, place, tree, trio, type Trio } from '@/render3d/nature';
import { patch } from '@/render3d/patch';
import { MIRROR, type Pipeline } from '@/render3d/pipeline';
import { MIRROR_GLSL, mirrorUniforms } from '@/render3d/sky';
import { pbrParams, type PbrMaps, type Surface } from '@/render3d/textures';
import { createTerrain, loopFinder } from '@/render3d/ground';
import { barrierGeometry, lampGeometry, lampMaterial } from '@/render3d/street';
import { board, crowdMaterial, personGeometry, SIGNS, signTexture, standGeometry } from '@/render3d/venue';
import { createWater } from '@/render3d/water';
import { lerp, smoothstep } from '@/sdk/math';
import { createNoise2, fbm } from '@/sdk/noise';
import { createRng } from '@/sdk/rng';
import type { Theme } from './themes';
import { FRAMES, KERB, type Circuit } from '../play/track';

export type Maps = Record<Surface, PbrMaps>;
/** One surface from wall to wall: tarmac, paint, kerbs, verge, rubber and standing water. */
function createRoad(track: Circuit, theme: Theme, maps: Maps, pipeline: Pipeline, mirrorOn: { value: number }): THREE.Mesh {
  const edge = track.wall + 7;
  const cols = [-edge, -track.wall - 2, -track.wall, -10, -8, -track.def.halfWidth, -4, -2, 0, 2, 4, track.def.halfWidth, 8, 10, track.wall, track.wall + 2, edge];
  const pos: number[] = [];
  const road: number[] = [];
  const index: number[] = [];
  const rows = FRAMES / 2;
  for (let i = 0; i <= rows; i++)
    cols.forEach((x, j) => {
      const p = track.at((i * 2) % FRAMES, x);
      pos.push(p.x, p.y - 0.75 * smoothstep(track.wall, edge, Math.abs(x)), p.z);
      road.push(x, i * 2 * track.step);
      if (i < rows && j < cols.length - 1) {
        const a = i * cols.length + j;
        const b = a + cols.length;
        index.push(a, a + 1, b, b, a + 1, b + 1);
      }
    });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  const repeat = Math.round(track.length / 5) / track.length;
  g.setAttribute('uv', new THREE.Float32BufferAttribute(road.map((v) => v * repeat), 2));
  g.setAttribute('road', new THREE.Float32BufferAttribute(road, 2));

  // Wetness, rubber and kerb positions come from the same functions the rules use.
  const W = 48;
  const data = new Uint8Array(FRAMES * W * 4);
  for (let i = 0; i < FRAMES; i++) {
    let bend = 0;
    for (let k = -10; k <= 10; k += 2) bend = Math.max(bend, Math.abs(track.bendAt(i + k)));
    for (let j = 0; j < W; j++) {
      const x = lerp(-track.wall, track.wall, (j + 0.5) / W);
      const rubber = Math.exp(-(((x - track.line[i]!) / 1.5) ** 2)) * (0.45 + 0.55 * smoothstep(60, 25, track.limit[i]!));
      data.set([track.wet(i, x) * 255, rubber * 255, smoothstep(0.006, 0.009, bend) * 255, 255], (i * W + j) * 4);
    }
  }
  const info = new THREE.DataTexture(data, W, FRAMES);
  info.wrapT = THREE.RepeatWrapping;
  info.minFilter = info.magFilter = THREE.LinearFilter;
  info.needsUpdate = true;
  const soft = maps[theme.ground];
  const m = patch(new THREE.MeshStandardMaterial(pbrParams(maps.asphalt)), {
    key: 'road',
    uniforms: {
      ...mirrorUniforms(pipeline, mirrorOn, theme.rain), tInfo: { value: info }, gMap: { value: soft.map }, gNormal: { value: soft.normalMap }, gOrm: { value: soft.orm },
      size: { value: new THREE.Vector4(track.def.halfWidth, track.wall, track.length, KERB) }, tint: { value: new THREE.Color(theme.tint) },
      lampColour: { value: theme.lamps ? theme.lamps.colour.clone().multiplyScalar(theme.lamps.power) : new THREE.Color(0) }, lampGap: { value: theme.lamps?.spacing ?? 40 },
    },
    vertexHead: 'attribute vec2 road; varying vec2 vRoad; varying vec3 vWorld;',
    vertex: { begin_vertex: 'vRoad = road; vWorld = (modelMatrix * vec4(position, 1.0)).xyz;' },
    fragmentHead: MIRROR_GLSL + /* glsl */ `
varying vec2 vRoad; varying vec3 vWorld;
uniform sampler2D tInfo, gMap, gNormal, gOrm; uniform vec4 size; uniform vec3 tint, lampColour; uniform float lampGap;
float verge, wetness; vec3 lampLight;
float band(float d, float w) { float f = fwidth(d) + 1e-4; return 1.0 - smoothstep(w - f, w + f, abs(d)); }`,
    fragment: {
      map_fragment: /* glsl */ `
float x = vRoad.x, ax = abs(x), along = vRoad.y;
vec4 info = texture2D(tInfo, vec2(x / size.y * 0.5 + 0.5, along / size.z));
float rough = texture2D(gOrm, vMapUv * 1.7).g;
float kerbed = smoothstep(0.4, 0.6, info.b);
verge = smoothstep(-0.12, 0.12, ax - size.x - size.w * kerbed + (rough - 0.8) * 0.8);
vec2 gUv = vMapUv * 1.31;
vec3 field = texture2D(gMap, gUv).rgb * tint * (0.72 + 0.56 * texture2D(gMap, vWorld.xz * 0.011).g);
// A second, larger sample hides the repeat.
diffuseColor.rgb *= 0.72 + 0.8 * texture2D(map, vMapUv * 0.137).g;
diffuseColor.rgb *= 1.0 - 0.52 * info.g;
float paint = band(ax - size.x + 0.22, 0.075);
float sLine = along > size.z * 0.5 ? along - size.z : along;
float check = step(0.0, sin(x * 5.2)) == step(0.0, sin(sLine * 5.2)) ? 1.0 : 0.12;
float startLine = band(sLine - 0.0, 0.62) * step(ax, size.x - 0.3);
float slot = -sLine - 4.4;
if (slot > -1.0 && slot < 43.0) {
  float n = floor((slot + 1.0) / 7.0), f = slot - n * 7.0, sx = mod(n, 2.0) < 0.5 ? -2.4 : 2.4;
  paint = max(paint, max(band(f, 0.07) * step(abs(x - sx), 1.35), band(abs(x - sx) - 1.3, 0.06) * step(0.0, f) * step(f, 1.0)));
}
float worn = 0.55 + 0.45 * smoothstep(0.2, 0.5, texture2D(map, vMapUv * 2.0).g);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.82), paint * worn);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(check * 0.85), startLine * worn);
float inKerb = smoothstep(-0.03, 0.03, ax - size.x) * smoothstep(0.03, -0.03, ax - size.x - size.w) * kerbed;
vec3 kerbTint = mix(vec3(0.8), vec3(0.68, 0.035, 0.05), smoothstep(-0.05, 0.05, sin(along * 2.6)));
diffuseColor.rgb = mix(diffuseColor.rgb, kerbTint * (0.7 + 0.3 * worn), inKerb);
diffuseColor.rgb = mix(diffuseColor.rgb, field, verge);
wetness = info.r * (1.0 - verge * 0.75) * smoothstep(size.y + 1.0, size.y - 1.0, ax);
diffuseColor.rgb *= 1.0 - 0.5 * wetness;
// Street lamps stand on alternating sides, so their pools of light are part of the surface.
float lamp = floor(along / lampGap), sideOf = mod(lamp, 2.0) < 0.5 ? 1.0 : -1.0;
vec2 toLamp = vec2(x - sideOf * (size.y - 3.4), along - (lamp + 0.5) * lampGap);
lampLight = lampColour / (1.0 + dot(toLamp, toLamp) * 0.035) * smoothstep(lampGap * 0.5, lampGap * 0.2, abs(toLamp.y));`,
      roughnessmap_fragment: 'roughnessFactor = mix(roughnessFactor, texture2D(gOrm, gUv).g, verge); roughnessFactor = mix(roughnessFactor, 0.12, wetness * 0.92); roughnessFactor = mix(roughnessFactor, 0.55, inKerb * 0.7);',
      metalnessmap_fragment: 'metalnessFactor = 0.0;',
      '=normal_fragment_maps': /* glsl */ `
vec3 mapN = mix(texture2D(normalMap, vNormalMapUv).xyz, texture2D(gNormal, gUv).xyz, verge) * 2.0 - 1.0;
vec2 ring = rainy > 0.5 ? ripples(vWorld.xz) * wetness : vec2(0.0);
mapN.xy = mapN.xy * normalScale * (1.0 - 0.94 * wetness) + ring * 0.1;
normal = normalize(tbn * mapN);`,
      lights_fragment_end: /* glsl */ `
reflectedLight.directDiffuse += lampLight * diffuseColor.rgb * 0.32;`,
      '=opaque_fragment': /* glsl */ `
float flatness = 1.0 - smoothstep(0.25, 1.0, abs(vWorld.y));
float facing = clamp(dot(normalize(cameraPosition - vWorld), vec3(0.0, 1.0, 0.0)), 0.0, 1.0);
float fresnel = 0.05 + 0.95 * pow(1.0 - facing, 4.0);
float mirrored = smoothstep(0.35, 0.8, wetness) * flatness * mirrorOn * fresnel * 0.9;
vec2 wobble = (texture2D(normalMap, vMapUv * 0.6).xy - 0.5) * 0.02 + ring * 0.012;
outgoingLight = mix(outgoingLight, mirrorAt(vWorld, wobble), mirrored);
#include <opaque_fragment>`,
    },
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.receiveShadow = true;
  mesh.userData.extra = [info];
  return mesh;
}

export interface Land { height(x: number, z: number): number; clearance(x: number, z: number): number; inside(x: number, z: number): boolean }

function survey(track: Circuit, theme: Theme): Land {
  const noise = createNoise2(track.def.seed + 100);
  const { nearest, inside } = loopFinder(track);
  return {
    inside,
    clearance: (x, z) => nearest(x, z).d - track.wall,
    height(x, z) {
      const { d, k } = nearest(x, z);
      const base = track.y[k]! - 0.3 - Math.abs(track.slope(k)) * 5;
      const r = Math.hypot(x, z);
      const n = fbm(noise, x * 0.006, z * 0.006, 4);
      let land: number;
      if (track.def.id === 'harbour') land = x > 60 && !inside(x, z) ? -5 : -0.3;
      else {
        const far = smoothstep(330, 900, r) * (34 + 74 * theme.hills * 0.5) * (0.55 + 0.9 * Math.abs(fbm(noise, x * 0.0021 + 9, z * 0.0021, 5)));
        land = 3 + n * 9 * theme.hills + far;
        if (track.def.id === 'lakeside' && inside(x, z)) land = lerp(1.2, -5, smoothstep(track.wall + 4, track.wall + 24, d + n * 12));
      }
      return lerp(base, land, smoothstep(track.wall + 7, track.wall + (track.def.id === 'harbour' ? 46 : 62), d));
    },
  };
}

function containerGeometry(level: 0 | 1 | 2): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [new RoundedBoxGeometry(2.4, 2.5, 6, 1, 0.04).translate(0, 1.25, 0)];
  if (level < 2) {
    const ribs = level ? 10 : 26;
    for (let i = 0; i < ribs; i++) for (const s of [1, -1]) parts.push(new RoundedBoxGeometry(0.06, 2.2, 3 / ribs, 1, 0.02).translate(s * 1.21, 1.25, lerp(-2.8, 2.8, i / (ribs - 1))));
    for (const x of [-0.8, -0.35, 0.35, 0.8]) parts.push(new THREE.CylinderGeometry(0.03, 0.03, 2.3, 8).translate(x, 1.25, 3.03));
  }
  return finish(mergeGeometries(parts.map((g) => { const q = new THREE.BufferGeometry().copy(g); if (!q.index) q.setIndex([...Array(q.getAttribute('position').count).keys()]); return q; }))!, 0xffffff, 0.55, 0.35);
}

function craneGeometry(level: 0 | 1 | 2): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const beam = (w: number, h: number, d: number, x: number, y: number, z: number, rz = 0) => parts.push(finish(at(new RoundedBoxGeometry(w, h, d, 1, 0.08), x, y, z, 0, 0, rz), 0xe8431f, 0.5, 0.4));
  for (const x of [-7, 7]) for (const z of [-6, 6]) beam(1, 34, 1, x, 17, z);
  for (const z of [-6, 6]) { beam(15, 1, 1, 0, 33, z); beam(15, 0.8, 0.8, 0, 13, z); if (level < 2) { beam(0.5, 22, 0.5, 0, 23, z, 0.62); beam(0.5, 22, 0.5, 0, 23, z, -0.62); } }
  beam(62, 1.4, 1.4, 12, 35, -2.4); beam(62, 1.4, 1.4, 12, 35, 2.4);
  if (level < 2) for (let i = 0; i < 14; i++) beam(0.4, 0.4, 5, -17 + i * 4.4, 35, 0);
  beam(1.2, 18, 1.2, -4, 43, 0);
  parts.push(finish(new RoundedBoxGeometry(5, 3.4, 4, 1, 0.2).translate(6, 32.4, 0), 0xf2f2f5, 0.4, 0.2));
  parts.push(finish(new THREE.SphereGeometry(0.5, 12, 8).translate(-4, 52.4, 0), 0xff1a1a, 9, 0));
  parts.push(finish(new THREE.SphereGeometry(0.45, 12, 8).translate(42.6, 36, 0), 0xff1a1a, 9, 0));
  return mergeGeometries(parts)!;
}

export interface World {
  root: THREE.Group;
  lods: InstancedLod[];
  /** Everything built by scatter and instancing, for the debug panel. */
  scenery: THREE.Group;
  mirrorOn: { value: number };
  /** Sets how many start lamps are lit, or -1 for green. */
  lights(n: number): void;
  excite(amount: number): void;
  textures: THREE.Texture[];
}

export function buildWorld(track: Circuit, theme: Theme, maps: Maps, pipeline: Pipeline): World {
  const root = new THREE.Group();
  const scenery = new THREE.Group();
  const mirrorOn = { value: 1 };
  const lods: InstancedLod[] = [];
  const rng = createRng(track.def.seed + 500);
  const land = survey(track, theme);
  const { time } = pipeline.shared;
  const night = track.def.id === 'harbour';
  const add = (places: Placement[], o: LodOptions) => {
    if (!places.length) return;
    const l = new InstancedLod(places, o);
    lods.push(l);
    scenery.add(l.group);
  };

  const road = createRoad(track, theme, maps, pipeline, mirrorOn);
  root.add(road, createTerrain((x, z) => land.height(x, z), maps[theme.ground], theme.tint, theme.ground === 'grass' ? 0x9a8a80 : 0x8f93a8), scenery);
  if (track.def.id !== 'ridge') root.add(createWater(pipeline, mirrorOn, { colour: theme.headlights ? 0x050914 : 0x12343a, rain: theme.rain, y: -0.55 }));

  // Walls: one block roughly every four metres on each side, stretched to close the gaps on bends.
  const walls: Placement[] = [];
  const blocks = Math.round(track.length / 4);
  for (const side of [-1, 1]) for (let i = 0; i < blocks; i++) {
    const a = track.at((i / blocks) * FRAMES, side * (track.wall + 0.2));
    const b = track.at(((i + 1) / blocks) * FRAMES, side * (track.wall + 0.2));
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const m = place((a.x + b.x) / 2, (a.y + b.y) / 2 - 0.02, (a.z + b.z) / 2, Math.atan2(b.x - a.x, b.z - a.z), 1, 1, len + 0.03);
    const corner = Math.abs(track.bendAt((i / blocks) * FRAMES)) > 0.009;
    walls.push({ matrix: m, colour: new THREE.Color(corner ? (i % 2 ? 0xe5484d : 0xffffff) : i % 6 === 0 ? 0x8b5cf6 : 0xd5d8e2) });
  }
  add(walls, { geometry: trio(barrierGeometry), material: new THREE.MeshStandardMaterial({ ...pbrParams(maps.concrete) }), near: 30, far: 90, reach: 420, mirror: true });

  // Tyre stacks on the outside of every braking zone.
  const tyres: Placement[] = [];
  for (let i = 0; i < FRAMES; i += 3) {
    const bend = track.bendAt(i);
    if (Math.abs(bend) < 0.0135) continue;
    const p = track.at(i, -Math.sign(bend) * (track.wall - 0.42));
    for (let h = 0; h < 3; h++) tyres.push({ matrix: place(p.x, p.y + 0.14 + h * 0.27, p.z, rng.range(0, 6)), colour: new THREE.Color(h === 1 && i % 2 ? 0xe9e9ee : 0x2c2c32) });
  }
  add(tyres, { geometry: trio((l) => finish(new THREE.TorusGeometry(0.29, 0.13, [12, 7, 4][l], [24, 12, 7][l]).rotateX(Math.PI / 2), 0xffffff, 0.85, 0)), material: finishMaterial('plain'), near: 25, far: 70, reach: 260, mirror: true });

  // Grandstands with a crowd, along the start straight.
  const stands: Placement[] = [];
  const people: Placement[] = [];
  const shirts = [0xf43f8e, 0x22d3ee, 0xfacc15, 0xa3e635, 0xffffff, 0x7c3aed, 0xfb923c];
  const standSpots: { x: number; z: number }[] = [];
  for (const [metres, side] of [[-34, 1], [-7, 1], [20, 1], [-20, -1], [7, -1], [47, 1]] as const) {
    const p = track.at(metres / track.step, side * (track.wall + 3.4));
    const turn = p.heading - (side * Math.PI) / 2;
    // The stand's front looks along its own -z, towards the road.
    if (land.clearance(p.x + Math.sin(turn) * 9, p.z + Math.cos(turn) * 9) < 4) continue;
    const m = place(p.x, p.y - 0.25, p.z, turn);
    standSpots.push(p);
    stands.push({ matrix: m });
    for (let row = 0; row < 9; row++) for (let seat = 0; seat < 34; seat++) {
      if (rng.next() < 0.2) continue;
      const seatM = place(-11.4 + seat * 0.69 + rng.range(-0.08, 0.08), 0.5 + row * 0.52, row * 0.92 + 0.05, Math.PI + rng.range(-0.3, 0.3), rng.range(0.92, 1.1));
      people.push({ matrix: m.clone().multiply(seatM), colour: new THREE.Color(rng.pick(shirts)).multiplyScalar(rng.range(0.6, 1)) });
    }
  }
  const excite = { value: 0.25 };
  const crowd = crowdMaterial(time, excite);
  add(stands, { geometry: trio(standGeometry), material: finishMaterial('plain'), near: 60, far: 150, mirror: true });
  add(people, { geometry: trio(personGeometry), material: crowd, near: 28, far: 70, reach: 230, castShadow: false });

  // Start gantry with its lamps.
  const gate = track.at(0.5 / track.step, 0);
  const gantry = new THREE.Group();
  gantry.position.set(gate.x, gate.y, gate.z);
  gantry.rotation.y = gate.heading;
  const w = track.wall + 0.6;
  const steel = (g: THREE.BufferGeometry, hex = 0x23203f) => finish(g, hex, 0.4, 0.55);
  const frame = new THREE.Mesh(mergeGeometries([
    ...[-w, w].map((x) => steel(new RoundedBoxGeometry(0.7, 7.4, 0.7, 2, 0.08).translate(x, 3.7, 0))),
    steel(new RoundedBoxGeometry(w * 2 + 1.4, 1.5, 0.8, 2, 0.1).translate(0, 7, 0)),
    steel(new RoundedBoxGeometry(4.6, 1, 0.34, 2, 0.1).translate(0, 5.72, -0.3), 0x0b0a14),
  ])!, finishMaterial('plain'));
  frame.castShadow = true;
  frame.layers.enable(MIRROR);
  const lamps = Array.from({ length: 5 }, (_, i) => {
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.3, 24, 16), new THREE.MeshStandardMaterial({ color: 0x1a0508, roughness: 0.3 }));
    lamp.scale.z = 0.4;
    lamp.position.set(1.68 - i * 0.84, 5.72, -0.48);
    lamp.layers.enable(MIRROR);
    return lamp;
  });
  const signs = signTexture();
  const glow = night ? 1.5 : theme.rain ? 0.45 : 0.12;
  const signMaterial = new THREE.MeshStandardMaterial({ map: signs, emissiveMap: signs, emissive: 0xffffff, emissiveIntensity: glow, roughness: 0.5 });
  const title = new THREE.Mesh(mergeGeometries([board(2, 11, 1.2).rotateY(Math.PI).translate(0, 7, -0.42), board(2, 11, 1.2).translate(0, 7, 0.42)])!, signMaterial);
  title.layers.enable(MIRROR);
  gantry.add(frame, title, ...lamps);
  root.add(gantry);

  // Advertising boards behind the wall on the outside of bends, facing oncoming cars.
  const boards: THREE.BufferGeometry[] = [];
  const backs: THREE.BufferGeometry[] = [];
  let since = 0;
  for (let i = 40; i < FRAMES - 40; i++) {
    const bend = track.bendAt(i);
    if (Math.abs(bend) < 0.008 || i - since < 13) continue;
    since = i;
    const p = track.at(i, -Math.sign(bend) * (track.wall + 1.7));
    const turn = p.heading + (Math.sign(bend) > 0 ? -1 : 1) * (Math.PI / 2);
    const m = new THREE.Matrix4().makeTranslation(p.x, p.y + 1.9, p.z).multiply(new THREE.Matrix4().makeRotationY(turn));
    boards.push(board(boards.length % SIGNS.length, 7, 0.95).translate(0, 0, 0.09).applyMatrix4(m));
    backs.push(finish(new RoundedBoxGeometry(7.16, 1.1, 0.14, 1, 0.04).applyMatrix4(m), 0x23203f, 0.5, 0.4));
    for (const x of [-2.8, 2.8]) backs.push(finish(new THREE.CylinderGeometry(0.06, 0.06, 2.6, 8).translate(x, -1.4, -0.06).applyMatrix4(m), 0x6b6f7c, 0.4, 0.8));
  }
  if (boards.length) {
    const face = new THREE.Mesh(mergeGeometries(boards)!, signMaterial);
    const back = new THREE.Mesh(mergeGeometries(backs)!, finishMaterial('plain'));
    back.castShadow = true;
    for (const q of [face, back]) { q.layers.enable(MIRROR); scenery.add(q); }
  }

  if (theme.lamps) {
    const { spacing, colour } = theme.lamps;
    const posts: Placement[] = [];
    for (let i = 0; i * spacing < track.length - spacing * 0.5; i++) {
      const side = i % 2 ? -1 : 1;
      const p = track.at(((i + 0.5) * spacing) / track.step, side * (track.wall + 1));
      // The arm runs along local +x. Local -x is the car's right.
      posts.push({ matrix: place(p.x, p.y, p.z, p.heading + (side > 0 ? 0 : Math.PI)) });
    }
    const m = lampMaterial(colour);
    add(posts, { geometry: trio(lampGeometry), material: m, near: 40, far: 110, reach: 420, mirror: true, castShadow: false });
  }

  const taken = (x: number, z: number, r: number) => standSpots.some((p) => Math.hypot(p.x - x, p.z - z) < r);
  if (night) {
    // City blocks on the landward side, port on the water side.
    const towers: Placement[] = [];
    for (let i = 0; i < 1500 && towers.length < 170; i++) {
      const x = rng.range(-520, 330);
      const z = rng.range(-460, 460);
      const gap = land.clearance(x, z);
      const inner = land.inside(x, z);
      if (gap < 17 || taken(x, z, 26) || (x > 45 && !inner) || (inner && rng.next() < 0.6)) continue;
      const w0 = rng.range(12, 22);
      if (gap < w0 * 0.75 || towers.some((t) => Math.hypot(t.matrix.elements[12]! - x, t.matrix.elements[14]! - z) < w0 + 9)) continue;
      const h = inner ? rng.range(6, 15) : rng.range(12, 34) + smoothstep(60, 260, gap) * rng.range(10, 70);
      towers.push({ matrix: place(x, land.height(x, z) - 0.6, z, rng.pick([0, 0.2, -0.35, 0.8]), w0, h, rng.range(12, 20)), colour: new THREE.Color().setHSL(rng.range(0.6, 0.8), 0.12, rng.range(0.3, 0.55)) });
    }
    const facade = facadeMaterial(maps.concrete);
    add(towers, { geometry: trio(buildingGeometry), material: facade, near: 70, far: 190, mirror: true });

    const boxes: Placement[] = [];
    const paint = [0xe4572e, 0x2e86ab, 0xf3a712, 0x3bb273, 0x7768ae, 0xd8dbe2];
    for (let i = 0; i < 900 && boxes.length < 210; i++) {
      const x = rng.range(20, 330);
      const z = rng.range(-300, 300);
      const gap = land.clearance(x, z);
      if (gap < 7 || gap > 34 || taken(x, z, 24) || land.height(x, z) < -0.7 || boxes.some((b) => Math.hypot(b.matrix.elements[12]! - x, b.matrix.elements[14]! - z) < 7)) continue;
      const turn = track.at(track.locate(x, z).s).heading;
      const high = rng.int(1, 4);
      for (let h = 0; h < high; h++) boxes.push({ matrix: place(x, land.height(x, z) + h * 2.52, z, turn + rng.range(-0.03, 0.03)), colour: new THREE.Color(rng.pick(paint)) });
    }
    add(boxes, { geometry: trio(containerGeometry), material: finishMaterial('plain'), near: 45, far: 110, mirror: true });

    const cranes: Placement[] = [];
    for (let i = 0; i < 400 && cranes.length < 5; i++) {
      const x = rng.range(90, 340);
      const z = rng.range(-260, 260);
      if (land.clearance(x, z) < 20 || land.clearance(x, z) > 46 || land.inside(x, z) || cranes.some((q) => Math.hypot(q.matrix.elements[12]! - x, q.matrix.elements[14]! - z) < 70)) continue;
      cranes.push({ matrix: place(x, land.height(x, z) - 0.5, z, rng.range(-0.3, 0.3)) });
    }
    const m = finishMaterial('crane');
    const base = m.onBeforeCompile;
    m.onBeforeCompile = (s, r) => {
      base(s, r);
      s.uniforms.clock = time;
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float clock;')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\nif (vFinish.x > 2.0) totalEmissiveRadiance += vec3(14.0, 0.3, 0.2) * step(0.45, fract(clock * 0.6));');
    };
    add(cranes, { geometry: trio(craneGeometry), material: m, near: 90, far: 220, mirror: true });
  } else {
    const kinds = track.def.id === 'ridge' ? (['pine'] as const) : (['broad', 'pine'] as const);
    for (const kind of kinds) {
      const spots: Placement[] = [];
      const want = kind === 'pine' && track.def.id === 'ridge' ? 1300 : kind === 'pine' ? 420 : 560;
      const grove = createNoise2(track.def.seed + (kind === 'pine' ? 300 : 200));
      for (let i = 0; i < want * 9 && spots.length < want; i++) {
        const a = rng.range(0, Math.PI * 2);
        const r = 60 + rng.next() ** 0.7 * 430;
        const x = Math.cos(a) * r * 1.15;
        const z = Math.sin(a) * r;
        const gap = land.clearance(x, z);
        if (gap < 5.5 || taken(x, z, 20) || grove(x * 0.014, z * 0.014) < (gap < 40 ? -0.25 : 0.02)) continue;
        const y = land.height(x, z);
        if (y < -0.35) continue;
        const size = rng.range(0.85, 1.5) * (kind === 'pine' ? 1.15 : 1.05);
        const hue = kind === 'pine' ? rng.range(0.3, 0.4) : rng.range(0.16, 0.29);
        spots.push({ matrix: place(x, y - 0.15, z, rng.range(0, 6.28), size, size * rng.range(0.9, 1.2)), colour: new THREE.Color().setHSL(hue, kind === 'pine' ? 0.32 : 0.5, kind === 'pine' ? rng.range(0.13, 0.2) : rng.range(0.24, 0.36)) });
      }
      const built = ([0, 1, 2] as const).map((l) => tree(l, kind, rng.fork(kind)));
      const crown = crownMaterial(maps.leaves, kind, time);
      add(spots, { geometry: built.map((t) => t.crown) as Trio, material: crown, near: 38, far: 105, mirror: true });
      add(spots.map((s) => ({ matrix: s.matrix })), { geometry: built.map((t) => t.trunk) as Trio, material: new THREE.MeshStandardMaterial({ ...pbrParams(maps.bark), metalness: 0 }), near: 38, far: 105, reach: 200 });
    }
    // Boulders on the banks.
    const rocks: Placement[] = [];
    for (let i = 0; i < 1600 && rocks.length < 200; i++) {
      const x = rng.range(-330, 330);
      const z = rng.range(-300, 300);
      const gap = land.clearance(x, z);
      if (gap < 4 || gap > 45 || taken(x, z, 18)) continue;
      const y = land.height(x, z);
      if (y < -1.4) continue;
      const s = rng.range(0.35, 1.4);
      rocks.push({ matrix: place(x, y - s * 0.15, z, rng.range(0, 6), s, s * rng.range(0.55, 0.95), s * rng.range(0.8, 1.3)), colour: new THREE.Color(0xffffff).multiplyScalar(rng.range(0.55, 0.95)) });
    }
    add(rocks, {
      geometry: trio(boulder),
      material: new THREE.MeshStandardMaterial({ ...pbrParams(maps.concrete), metalness: 0 }), near: 25, far: 70, reach: 240, mirror: true,
    });
  }

  return {
    root, lods, scenery, mirrorOn,
    textures: [...(road.userData.extra as THREE.Texture[]), signs],
    lights(n) {
      lamps.forEach((l, i) => {
        const m = l.material;
        m.emissive.set(n < 0 ? 0x18ff5a : 0xff1420);
        m.emissiveIntensity = n < 0 ? 7 : i < n ? 11 : 0;
      });
    },
    excite(k) { excite.value = k; },
  };
}
