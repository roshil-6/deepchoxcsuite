import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildingGeometry, facadeMaterial, towerGeometry } from '@/render3d/city';
import { at, finish, finishMaterial } from '@/render3d/finish';
import { InstancedLod, type LodOptions, type Placement } from '@/render3d/instances';
import { place, tree, trio, type Trio } from '@/render3d/nature';
import { patch } from '@/render3d/patch';
import type { Pipeline } from '@/render3d/pipeline';
import { pbrParams, type PbrMaps, type Surface } from '@/render3d/textures';
import { clamp, lerp, smoothstep } from '@/sdk/math';
import { createRng } from '@/sdk/rng';
import { parkedGeometry } from '../art/aircraft';
import { parkedJet, type JetId } from '../art/airliner';
import { BAY_WIDTH, cargoShip, palmHouse, pavement, services, terminal, terminalGlass } from '../art/airport';
import type { Obstacle } from './flight';
import { woods } from '../art/landscape';
import { GLIDE, type Mission, type Ring, type Runway } from './missions';
import { getPlane } from './planes';
import { buildSights, sightObstacles } from '../art/sights';
import type { Theme } from '../art/themes';
import { planTown } from '../art/town';

export type Maps = Record<Extract<Surface, 'asphalt' | 'grass' | 'concrete' | 'bark' | 'leaves'>, PbrMaps>;
type Level = 0 | 1 | 2;
const paint = (g: THREE.BufferGeometry, hex: number, rough = 0.6, metal = 0.05) => finish(g, hex, rough, metal);
const box = (w: number, h: number, d: number, l: Level, r = 0.05) => new RoundedBoxGeometry(w, h, d, l ? 1 : 2, r);

function hangar(l: Level): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const seg = [36, 18, 8][l]!;
  const arch = new THREE.Shape();
  arch.moveTo(-11, 0); arch.lineTo(-11, 3.4);
  for (let i = 0; i <= seg; i++) { const a = Math.PI - (i / seg) * Math.PI; arch.lineTo(Math.cos(a) * 11, 3.4 + Math.sin(a) * 5); }
  arch.lineTo(11, 0);
  parts.push(paint(new THREE.ExtrudeGeometry(arch, { depth: 24, bevelEnabled: false }).translate(0, 0, -12), 0xe4e7ee, 0.45, 0.35));
  parts.push(paint(at(box(19, 6.6, 0.24, l), 0, 3.3, 12.1), 0x1f2a5a, 0.5, 0.3));
  if (l < 2) {
    for (let i = 0; i < 7; i++) parts.push(paint(at(box(0.18, 6.5, 0.12, l), -8.4 + i * 2.8, 3.3, 12.26), 0x32407c, 0.5, 0.3));
    for (let i = 0; i < 5; i++) parts.push(paint(at(new THREE.TorusGeometry(5.03, 0.14, 6, seg, Math.PI), 0, 3.4, -10 + i * 5).applyMatrix4(new THREE.Matrix4().makeScale(2.19, 1, 1)), 0xc7ccd8, 0.4, 0.5));
    parts.push(paint(at(box(12, 1, 0.1, l), 0, 7.1, 12.1), 0xff4d2e, 0.4));
  }
  return mergeGeometries(parts)!;
}
function tower(l: Level): THREE.BufferGeometry {
  const seg = [32, 16, 8][l]!;
  const parts = [
    paint(new THREE.CylinderGeometry(2.1, 2.7, 17, seg).translate(0, 8.5, 0), 0xf0f1f5, 0.6),
    paint(new THREE.CylinderGeometry(4.3, 3.2, 1.6, seg).translate(0, 17.6, 0), 0xdfe2ea, 0.5),
    paint(new THREE.CylinderGeometry(4.7, 3.9, 3, seg).translate(0, 19.9, 0), 0x0e2233, 0.06, 0.4),
    paint(new THREE.CylinderGeometry(5, 5, 0.6, seg).translate(0, 21.7, 0), 0xff4d2e, 0.4),
    paint(new THREE.CylinderGeometry(0.07, 0.1, 6, 8).translate(0.8, 25, 0), 0xc3c7d2, 0.3, 0.8),
    paint(new THREE.SphereGeometry(0.3, 12, 8).translate(0.8, 28.1, 0), 0xff1a1a, 9, 0),
  ];
  if (l < 2) for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; parts.push(paint(at(box(0.12, 3, 0.12, 2), Math.cos(a) * 4.34, 19.9, Math.sin(a) * 4.34), 0xf4f5f8, 0.4)); }
  parts.push(paint(at(box(11, 5, 8, l, 0.2), 6.5, 2.5, 0), 0xd9dde6, 0.6));
  return mergeGeometries(parts)!;
}
function house(l: Level): THREE.BufferGeometry {
  const gable = new THREE.Shape();
  gable.moveTo(-3.6, 0); gable.lineTo(-3.6, 3.2); gable.lineTo(0, 5.4); gable.lineTo(3.6, 3.2); gable.lineTo(3.6, 0);
  const parts = [paint(new THREE.ExtrudeGeometry(gable, { depth: 9, bevelEnabled: false }).translate(0, 0, -4.5), 0xffffff, 0.85, 0)];
  for (const s of [1, -1]) parts.push(paint(at(box(4.9, 0.24, 9.9, l), s * 1.95, 4.32, 0, 0, 0, -s * 0.548), 0xa8452f, 0.8, 0));
  if (l < 2) {
    parts.push(paint(at(box(0.7, 1.7, 0.7, l), 1.5, 5.4, 2), 0x8d6a5a, 0.9, 0));
    for (const s of [1, -1]) for (const z of [-2.8, 0, 2.8]) parts.push(paint(at(box(0.08, 1.2, 1.1, l), s * 3.62, 1.8, z), 0x22384e, 0.1, 0.2));
    parts.push(paint(at(box(1.1, 2.1, 0.1, l), 0, 1.05, 4.54), 0x5a3a28, 0.7, 0));
  }
  return mergeGeometries(parts)!;
}
function sailboat(l: Level): THREE.BufferGeometry {
  const hull = new THREE.SphereGeometry(1, [28, 14, 8][l], [16, 8, 5][l], 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).scale(1.5, 1.3, 4.6).translate(0, 0.75, 0);
  const sail = (w: number, h: number, z: number) => {
    const g = new THREE.PlaneGeometry(1, 1, l ? 2 : 10, l ? 3 : 14);
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) { const [u, v] = [p.getX(i) + 0.5, p.getY(i) + 0.5]; const k = u * (1 - v); p.setXYZ(i, Math.sin(k * Math.PI) * 0.55, 1.6 + v * h, z - k * w); }
    g.computeVertexNormals();
    return paint(g, 0xffffff, 0.8, 0);
  };
  return mergeGeometries([
    paint(hull, 0xf7f7f7, 0.25), paint(new THREE.CircleGeometry(1, 24).rotateX(-Math.PI / 2).scale(1.45, 1, 4.5).translate(0, 0.77, 0), 0xb98a5a, 0.6, 0),
    paint(new THREE.CylinderGeometry(0.06, 0.09, 11.5, 8).translate(0, 6.4, 0.6), 0xe6e8ee, 0.3, 0.7), paint(at(box(1.4, 0.7, 2.4, l, 0.2), 0, 1.1, -0.9), 0xffffff, 0.3), sail(3.7, 9.6, 0.5), sail(-2.9, 7.8, 0.7),
  ])!;
}

/** Tarmac strip with painted markings, rubber and pools of lamp light. */
function strip(r: Runway, maps: Maps, theme: Theme): THREE.Mesh {
  const g = new THREE.PlaneGeometry(r.halfWidth * 2 + 6, r.length + 40, 4, 40).rotateX(-Math.PI / 2);
  const uv = g.getAttribute('uv');
  const p = g.getAttribute('position');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) / 6, p.getZ(i) / 6);
  const m = patch(new THREE.MeshStandardMaterial({ ...pbrParams(maps.asphalt), polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }), {
    key: 'runway',
    uniforms: { size: { value: new THREE.Vector2(r.halfWidth, r.length) }, aim: { value: r.aim }, wide: { value: r.halfWidth / 15 }, night: { value: theme.night }, wet: { value: theme.rain ? 1 : 0 } },
    vertexHead: 'varying vec3 vSpot;', vertex: { begin_vertex: 'vSpot = position;' },
    fragmentHead: `varying vec3 vSpot; uniform vec2 size; uniform float night, wet, aim, wide; float lampLight;
float band(float d, float w) { float f = fwidth(d) + 1e-4; return 1.0 - smoothstep(w - f, w + f, abs(d)); }
float h1(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }`,
    fragment: {
      map_fragment: /* glsl */ `
float x = -vSpot.x, along = vSpot.z + size.y * 0.5, ax = abs(x), e = min(along, size.y - along);
diffuseColor.rgb *= 0.65 + 0.6 * texture2D(map, vMapUv * 0.13).g;
// Paving slabs, each a slightly different grey.
diffuseColor.rgb *= 0.88 + 0.2 * h1(floor(vec2(x / 7.5, along / 22.0)));
float rubber = exp(-pow((ax - 1.6 * wide) / (1.5 * wide), 2.0)) * smoothstep(aim - 90.0 * wide, aim - 20.0, e) * smoothstep(aim + 270.0 * wide, aim + 70.0, e);
diffuseColor.rgb *= 1.0 - 0.55 * rubber * (0.6 + 0.4 * texture2D(map, vec2(vMapUv.x * 2.0, vMapUv.y * 0.1)).g);
float mark = band(ax - size.x + 0.9, 0.45);
mark = max(mark, band(x, 0.45) * step(70.0, e) * step(fract(along / 50.0), 0.6));
mark = max(mark, step(6.0, e) * step(e, 36.0) * step(ax, size.x - 2.0) * step(1.2, ax) * step(fract((ax - 1.2) / 3.0), 0.55));
mark = max(mark, band(e - aim, 22.0 * wide) * band(ax - 6.2 * wide, 2.0 * wide));
mark = max(mark, band(e - aim - 110.0 * wide, 11.0 * wide) * band(ax - 5.4 * wide, 1.2 * wide));
mark *= step(0.0, e);
float worn = 0.6 + 0.4 * smoothstep(0.15, 0.45, texture2D(map, vMapUv * 1.7).g);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.88), mark * worn);
diffuseColor.rgb *= 1.0 - 0.35 * wet;
vec2 toLamp = vec2(size.x + 1.0 - ax, (fract(along / 45.0) - 0.5) * 45.0);
lampLight = night * 5.0 / (1.0 + dot(toLamp, toLamp) * 0.05);`,
      roughnessmap_fragment: 'roughnessFactor = mix(roughnessFactor, 0.16, wet * 0.75);',
      metalnessmap_fragment: 'metalnessFactor = 0.0;',
      lights_fragment_end: 'reflectedLight.directDiffuse += vec3(1.0, 0.86, 0.66) * lampLight * diffuseColor.rgb * 0.32;',
    },
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.receiveShadow = true;
  mesh.renderOrder = 1;
  return mesh;
}

export interface Places {
  root: THREE.Group;
  scenery: THREE.Group;
  lods: InstancedLod[];
  obstacles: Obstacle[];
  update(time: number, plane: THREE.Vector3, wind: THREE.Vector3): void;
}

export function buildPlaces(mission: Mission, theme: Theme, maps: Maps, pipeline: Pipeline): Places {
  const root = new THREE.Group();
  const scenery = new THREE.Group();
  root.add(scenery);
  const lods: InstancedLod[] = [];
  const obstacles: Obstacle[] = [];
  const rng = createRng(mission.def.seed + 500);
  const { time } = pipeline.shared;
  const add = (places: Placement[], o: LodOptions) => {
    if (!places.length) return;
    const l = new InstancedLod(places, o);
    lods.push(l);
    scenery.add(l.group);
  };
  const plain = finishMaterial('plain');
  const block = (x: number, z: number, r: number, h: number) => obstacles.push({ x, z, y: mission.height(x, z), r, h });
  const spot = (r: Runway, along: number, offset: number) => {
    const d = along - r.length / 2;
    return { x: r.x + Math.sin(r.heading) * d - Math.cos(r.heading) * offset, z: r.z + Math.cos(r.heading) * d + Math.sin(r.heading) * offset };
  };

  const hangars: Placement[] = [];
  const towers: Placement[] = [];
  const parked: Placement[] = [];
  const lamps: Placement[] = [];
  const socks: THREE.Object3D[] = [];
  const slope: { mesh: THREE.MeshStandardMaterial; limit: number }[] = [];
  const guide = { along: mission.to.aim, r: mission.to };
  const { jets } = mission.def;
  const k = mission.scale;
  const gates: Placement[] = [];
  const stands: Record<JetId, Placement[]> = { a380: [], b777: [], b747: [] };
  const crews: Placement[] = [];
  for (const r of mission.strips) {
    const mesh = strip(r, maps, theme);
    mesh.position.set(r.x, r.y + 0.04, r.z);
    mesh.rotation.y = r.heading;
    root.add(mesh);
    // Apron and taxiway on the right-hand side.
    const apron = (along: number, offset: number, w: number, d: number) => {
      const g = new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2);
      const p = g.getAttribute('position');
      const uv = g.getAttribute('uv');
      for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) / 9, p.getZ(i) / 9);
      const q = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ ...pbrParams(maps.concrete), metalness: 0, color: 0xb9bcc6, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -5 }));
      const at0 = spot(r, along, offset);
      q.position.set(at0.x, r.y + 0.03, at0.z);
      q.rotation.y = r.heading;
      q.receiveShadow = true;
      root.add(q);
    };
    if (jets) {
      // A big airport: parallel taxiway with links, a wide apron, gates with aircraft, hangars and a tall tower.
      const flat = (along: number, offset: number, w: number, d: number, lines: 0 | 1 | 2, order: number) => {
        const q = pavement(maps.concrete, w, d, lines, theme.night, order);
        const o = spot(r, along, offset);
        q.position.set(o.x, r.y + 0.02 + order * 0.01, o.z);
        q.rotation.y = r.heading;
        root.add(q);
      };
      flat(r.length / 2, 190, 34, r.length - 40, 1, 0);
      for (const a of [60, 800, 1500, 2200, r.length - 60]) flat(a, 102, 148, 32, 1, 0);
      const count = 9;
      const middle = 1400;
      flat(middle, 318, 226, count * BAY_WIDTH, 2, 0);
      flat(2330, 330, 250, 520, 0, 0);
      const kinds: JetId[] = ['b777', 'a380', 'b747', 'b777', 'a380', 'b777', 'b747', 'a380', 'b777'];
      for (let i = 0; i < count; i++) {
        const along = middle + (i - (count - 1) / 2) * BAY_WIDTH;
        const g = spot(r, along, 470);
        gates.push({ matrix: place(g.x, r.y, g.z, r.heading + Math.PI / 2) });
        for (const e of [-32, 0, 32]) { const b = spot(r, along + e, 470); block(b.x, b.z, 26, 25); }
        // One stand stays empty, so it looks like a working airport.
        if (i === 3) continue;
        const kind = kinds[i]!;
        const { stance, hull } = getPlane(kind);
        const nose = Math.max(...hull.map((q) => q[2]));
        const s = spot(r, along, 442 - nose);
        stands[kind].push({ matrix: place(s.x, r.y + stance, s.z, r.heading - Math.PI / 2) });
        block(s.x, s.z, 30, 19);
        const c = spot(r, along - 20, 400);
        crews.push({ matrix: place(c.x, r.y, c.z, r.heading + Math.PI / 2 + rng.range(-0.2, 0.2)) });
      }
      for (let i = 0; i < 4; i++) {
        const p = spot(r, 2130 + i * 130, 500);
        hangars.push({ matrix: place(p.x, r.y - 0.1, p.z, r.heading + Math.PI / 2, 4.4, 3.7, 3.4), colour: new THREE.Color([0xffffff, 0xdfe8ff, 0xffe9d8, 0xffffff][i]) });
        block(p.x, p.z, 50, 32);
      }
      const t = spot(r, 830, 470);
      towers.push({ matrix: place(t.x, r.y - 0.1, t.z, r.heading, 2.7) });
      block(t.x, t.z, 14, 76);
    } else {
      const mid = r.length * 0.42;
      apron(mid, 62, 46, 170);
      apron(mid - 60, 28, 26, 12);
      apron(mid + 60, 28, 26, 12);
      for (let i = 0; i < 4; i++) {
        const p = spot(r, mid - 66 + i * 34, 98);
        // Doors look back at the runway.
        hangars.push({ matrix: place(p.x, r.y - 0.1, p.z, r.heading + Math.PI / 2) , colour: new THREE.Color([0xffffff, 0xdfe8ff, 0xffe9d8, 0xffffff][i]) });
        block(p.x, p.z, 12, 8.6);
      }
      const t = spot(r, mid + 84, 92);
      towers.push({ matrix: place(t.x, r.y - 0.1, t.z, r.heading) });
      block(t.x, t.z, 5, 24);
      for (let i = 0; i < 6; i++) {
        const p = spot(r, mid - 62 + i * 21, 66 + rng.range(-3, 3));
        parked.push({ matrix: place(p.x, r.y + 1.02, p.z, r.heading + Math.PI / 2 + rng.range(-0.25, 0.25)), colour: new THREE.Color(rng.pick([0xffffff, 0xbfe3ff, 0xffe2a8, 0xffc9c0])) });
        block(p.x, p.z, 4.6, 2.6);
      }
    }
    const every = jets ? 60 : 45;
    for (let a = 0; a <= r.length; a += every) for (const s of [1, -1]) {
      const p = spot(r, a, s * (r.halfWidth + 1.4));
      const end = a < 5 ? 0x18ff62 : a > r.length - 20 ? 0xff2020 : 0xffe2b0;
      lamps.push({ matrix: place(p.x, r.y, p.z, 0, jets ? 1.5 : 1), colour: new THREE.Color(end) });
    }
    for (let i = -5; i <= 5; i++) for (const [a, hex] of [[-4, 0x18ff62], [r.length + 4, 0xff2020]] as const) { const p = spot(r, a, (i * r.halfWidth) / 5.4); lamps.push({ matrix: place(p.x, r.y, p.z, 0, jets ? 1.5 : 1), colour: new THREE.Color(hex) }); }
    if (jets) for (let a = 20; a < r.length; a += 60) for (const s of [172, 208]) { const p = spot(r, a, s); lamps.push({ matrix: place(p.x, r.y, p.z, 0, 0.9), colour: new THREE.Color(0x2a55ff) }); }
    const w = spot(r, r.aim + 40, -(r.halfWidth + 19));
    const sock = new THREE.Group();
    const pole = new THREE.Mesh(paint(new THREE.CylinderGeometry(0.07, 0.1, 7, 12).translate(0, 3.5, 0), 0xe8eaf0, 0.4, 0.6), plain);
    const cloth = new THREE.CylinderGeometry(0.5, 0.24, 3.6, 20, 12, true).rotateX(-Math.PI / 2).translate(0, 0, 1.8);
    const stripes = finish(cloth, 0xffffff, 0.8, 0);
    const c = stripes.getAttribute('color');
    for (let i = 0; i < c.count; i++) { const k = Math.floor(stripes.getAttribute('position').getZ(i) / 0.72) % 2; c.setXYZ(i, 1, k ? 0.93 : 0.16, k ? 0.9 : 0.05); }
    const fabric = finishMaterial('sock');
    fabric.side = THREE.DoubleSide;
    const flag = new THREE.Mesh(stripes, fabric);
    flag.position.y = 6.8;
    sock.add(pole, flag);
    sock.position.set(w.x, r.y, w.z);
    sock.scale.setScalar(jets ? 1.8 : 1);
    flag.castShadow = pole.castShadow = true;
    root.add(sock);
    socks.push(flag);
  }
  // Four lamps by the touchdown point: too high shows white, too low shows red.
  for (let i = 0; i < 4; i++) {
    const p = spot(guide.r, guide.along, -(guide.r.halfWidth + 7 * k + i * 4 * k));
    const m = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0xffffff, emissiveIntensity: 10 });
    const l = new THREE.Mesh(new RoundedBoxGeometry(1.8, 0.7, 0.8, 2, 0.1), m);
    l.position.set(p.x, guide.r.y + 0.6, p.z);
    l.rotation.y = guide.r.heading;
    l.scale.setScalar(jets ? 2 : 1);
    root.add(l);
    slope.push({ mesh: m, limit: GLIDE + (1.5 - i) * -0.011 });
  }
  if (theme.night > 0.5) for (let i = 1; i <= (jets ? 30 : 14); i++) for (const o of i === (jets ? 10 : 7) || i === 20 ? [-9, -6, -3, 0, 3, 6, 9] : [-1.6, 0, 1.6]) {
    const p = spot(mission.to, -i * 30, o * k);
    lamps.push({ matrix: place(p.x, Math.max(mission.height(p.x, p.z), 0) + 2.2, p.z, 0, 1.4 * k), colour: new THREE.Color(0xffffff) });
  }
  const town = jets ? planTown(mission) : [];
  // Street lamps at the corners of the blocks draw the street grid at night.
  if (jets && theme.night > 0.5) for (const t of town) for (const s of [1, -1]) {
    const reach = (t.tall > 60 ? 37 : 30) * s;
    const [x, z] = [t.x + Math.cos(t.turn) * reach, t.z - Math.sin(t.turn) * reach];
    lamps.push({ matrix: place(x, mission.height(x, z) + 7, z, 0, 2.2), colour: new THREE.Color(0xffa850) });
  }
  add(hangars, { geometry: trio(hangar), material: plain, near: 130, far: 420, mirror: true });
  add(towers, { geometry: trio(tower), material: plain, near: 130, far: 420, mirror: true });
  add(parked, { geometry: trio(parkedGeometry), material: plain, near: 40, far: 130, reach: 1500 });
  if (jets) {
    add(gates, { geometry: trio(terminal), material: plain, near: 350, far: 1400, mirror: true });
    const lit = finishMaterial('terminal');
    lit.emissive.set(0xffc684);
    lit.emissiveIntensity = theme.night * 0.55;
    add(gates, { geometry: trio(terminalGlass), material: lit, near: 350, far: 1400, mirror: true });
    add(crews, { geometry: trio(services), material: plain, near: 160, far: 600, reach: 2600 });
    const dusk = { value: theme.night };
    for (const [kind, spots] of Object.entries(stands) as [JetId, Placement[]][]) {
      const jet = parkedJet(kind, getPlane(kind).stance);
      add(spots, { geometry: trio(jet.shell), material: jet.paint(dusk), near: 170, far: 700, mirror: true });
      add(spots, { geometry: trio(jet.rest), material: plain, near: 170, far: 700 });
    }
  }
  const bulbs = new THREE.MeshStandardMaterial({ color: 0x000000 });
  const glowing = patch(bulbs, {
    key: 'bulb', uniforms: { strength: { value: 2.2 + theme.night * 11 } }, fragmentHead: 'uniform float strength;',
    vertex: {
      // Lamps never shrink below about a pixel, so the runway can be seen from far away.
      begin_vertex: 'float gap = length((modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz); transformed *= max(1.0, gap * 0.0042); transformed.y += 0.25;',
    },
    fragment: { emissivemap_fragment: '#ifdef USE_COLOR\ntotalEmissiveRadiance += vColor.rgb * strength;\n#endif' },
  });
  add(lamps, { geometry: trio((l) => new THREE.SphereGeometry(0.17, [14, 8, 5][l], [10, 6, 4][l])), material: glowing, near: 60, far: 200, reach: 5000 * k, castShadow: false, receiveShadow: false, mirror: true });

  // Woodland.
  const wood = woods(mission, theme);
  const { trees } = theme;
  for (const kind of trees.kinds) {
    const spots: Placement[] = [];
    const want = Math.round(trees.count / trees.kinds.length);
    for (let i = 0; i < want * 26 && spots.length < want; i++) {
      // Most trees stand where the route can see them.
      const by = mission.route[rng.int(0, mission.route.length - 1)]!;
      const far = rng.next() ** 1.6 * 1900 * k;
      const a = rng.range(0, Math.PI * 2);
      const x = by.x + Math.cos(a) * far;
      const z = by.z + Math.sin(a) * far;
      if (wood(x, z) < rng.range(0.15, 0.85)) continue;
      const y = mission.height(x, z);
      const size = rng.range(1.15, 2) * (kind === 'pine' ? 1.25 : 1.1);
      spots.push({ matrix: place(x, y - 0.4, z, rng.range(0, 6.28), size, size * rng.range(0.9, 1.25)), colour: new THREE.Color().setHSL(rng.range(...trees.hue), kind === 'pine' ? 0.32 : 0.46, rng.range(...trees.light) * (kind === 'pine' ? 0.72 : 1)) });
      obstacles.push({ x, z, y, r: 1.5 * size, h: (kind === 'pine' ? 8.5 : 6.5) * size });
    }
    const built = ([0, 1, 2] as const).map((l) => tree(l, kind, rng.fork(kind)));
    const crown = patch(new THREE.MeshStandardMaterial({ ...pbrParams(maps.leaves), metalness: 0, vertexColors: true, side: kind === 'broad' ? THREE.FrontSide : THREE.DoubleSide }), {
      key: `crown-${kind}`, uniforms: { clock: time }, vertexHead: 'uniform float clock;',
      vertex: { begin_vertex: 'float gust = clock * 1.4 + instanceMatrix[3].x * 0.07 + instanceMatrix[3].z * 0.05; transformed.xz += vec2(sin(gust), cos(gust * 0.8)) * 0.014 * max(0.0, position.y - 1.5);' },
    });
    add(spots, { geometry: built.map((t) => t.crown) as Trio, material: crown, near: 60, far: 190, reach: 2600 * k });
    add(spots.map((s) => ({ matrix: s.matrix })), { geometry: built.map((t) => t.trunk) as Trio, material: new THREE.MeshStandardMaterial({ ...pbrParams(maps.bark), metalness: 0 }), near: 60, far: 160, reach: 380 });
  }

  // Villages by day, a lit city by night.
  if (jets) {
    const shapes = { plain: buildingGeometry, steps: (l: Level) => towerGeometry('steps', l), round: (l: Level) => towerGeometry('round', l) };
    const walls = facadeMaterial(maps.concrete, theme.night > 0.5 ? { glow: 2.4 } : { glow: theme.night * 1.6, glass: 1 });
    const cloth = () => (theme.night > 0.5 ? new THREE.Color().setHSL(rng.range(0.55, 0.75), 0.12, rng.range(0.28, 0.5)) : new THREE.Color(rng.pick(theme.farms === 0 ? [0xf3dfc0, 0xe6caa0, 0xf5ead8, 0xd9b98f] : [0xe9e6e0, 0xcfd6de, 0xd9c8b4, 0xf2efe9])));
    for (const [kind, shape] of Object.entries(shapes)) add(town.filter((t) => t.kind === kind).map((t) => ({ matrix: place(t.x, t.y - 2, t.z, t.turn, t.wide, t.tall + 2, t.deep), colour: cloth() })), { geometry: trio(shape), material: walls, near: 420, far: 1300, mirror: true });
    for (const t of town) block(t.x, t.z, Math.max(t.wide, t.deep) * 0.6, t.tall);
    // Houses round the airports and the edge of the city.
    const homes: Placement[] = [];
    const taken = new Set<string>();
    const { city } = mission.def;
    const desert = theme.farms === 0 && !theme.snow;
    for (let i = 0; i < 9000 && homes.length < 620; i++) {
      const r = rng.pick(mission.strips);
      const round = city && i % 2;
      const a = rng.range(0, 6.28);
      const far = city ? city.r * rng.range(0.95, 1.45) : 0;
      const p = round ? { x: city.x + Math.cos(a) * far, z: city.z + Math.sin(a) * far } : spot(r, rng.range(-200, r.length + 200), -rng.range(260, 1050));
      const h = mission.height(p.x, p.z);
      const cell = `${Math.round(p.x / 27)},${Math.round(p.z / 27)}`;
      if (h < 5 || mission.slope(p.x, p.z) > 0.22 || taken.has(cell) || (round && mission.strips.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 2100)) || town.some((t) => Math.hypot(t.x - p.x, t.z - p.z) < 40)) continue;
      taken.add(cell);
      const size = rng.range(1, 1.5);
      homes.push({ matrix: place(Math.round(p.x / 27) * 27, mission.height(Math.round(p.x / 27) * 27, Math.round(p.z / 27) * 27) - 0.6, Math.round(p.z / 27) * 27, rng.pick([0, Math.PI / 2]), size), colour: new THREE.Color(rng.pick(desert ? [0xf6e6cb, 0xeed8b4, 0xffffff] : [0xffffff, 0xffe8c9, 0xffd2c4, 0xdcecff, 0xc9523f])) });
      block(Math.round(p.x / 27) * 27, Math.round(p.z / 27) * 27, 6 * size, 6 * size);
    }
    add(homes, { geometry: trio(desert ? palmHouse : house), material: plain, near: 110, far: 420, reach: 7000 });
  } else if (theme.night > 0.5) {
    const blocks: Placement[] = [];
    const { to } = mission;
    for (let i = 0; i < 9000 && blocks.length < 760; i++) {
      const p = spot(to, rng.range(-1500, 3000), rng.range(-2600, 2600));
      const { along, offset } = { along: (p.x - to.x) * Math.sin(to.heading) + (p.z - to.z) * Math.cos(to.heading) + to.length / 2, offset: Math.abs(-(p.x - to.x) * Math.cos(to.heading) + (p.z - to.z) * Math.sin(to.heading)) };
      const h = mission.height(p.x, p.z);
      if (h < 3 || h > 90 || mission.slope(p.x, p.z) > 0.16) continue;
      // Nothing tall close to the runway or under the approach.
      const room = Math.max(offset - 170, along - to.length - 520);
      if (room < 0) continue;
      const wide = rng.range(16, 32);
      if (blocks.some((b) => Math.hypot(b.matrix.elements[12]! - p.x, b.matrix.elements[14]! - p.z) < wide + 14)) continue;
      const centre = Math.exp(-(((Math.abs(offset) - 950) / 520) ** 2)) * smoothstep(3000, 900, Math.abs(along - 700));
      const tall = Math.min(10 + room * 0.16, rng.range(12, 34) + centre * rng.range(20, 170));
      blocks.push({ matrix: place(p.x, h - 1.5, p.z, to.heading + rng.pick([0, 0, 0.3]), wide, tall, rng.range(16, 30)), colour: new THREE.Color().setHSL(rng.range(0.58, 0.75), 0.12, rng.range(0.28, 0.5)) });
      block(p.x, p.z, wide * 0.6, tall);
    }
    add(blocks, { geometry: trio(buildingGeometry), material: facadeMaterial(maps.concrete), near: 160, far: 520, mirror: true });
  } else {
    const homes: Placement[] = [];
    for (const r of mission.strips) for (let i = 0; i < 1500 && homes.length < (r === mission.to ? 90 : 180); i++) {
      const p = spot(r, rng.range(-250, r.length + 250), -rng.range(170, 520));
      const h = mission.height(p.x, p.z);
      if (h < 5 || mission.slope(p.x, p.z) > 0.2 || homes.some((b) => Math.hypot(b.matrix.elements[12]! - p.x, b.matrix.elements[14]! - p.z) < 19)) continue;
      const size = rng.range(0.9, 1.35);
      homes.push({ matrix: place(p.x, h - 0.5, p.z, r.heading + rng.pick([0, Math.PI / 2, 0.25]), size), colour: new THREE.Color(rng.pick([0xffffff, 0xffe8c9, 0xffd2c4, 0xdcecff, 0xfff4d6])) });
      block(p.x, p.z, 5 * size, 5.6 * size);
    }
    add(homes, { geometry: trio(house), material: plain, near: 90, far: 300, reach: 4000 });
  }
  const boats: Placement[] = [];
  for (let i = 0; i < 4000 && boats.length < (theme.night > 0.5 ? 8 : 26); i++) {
    const by = mission.route[rng.int(0, mission.route.length - 1)]!;
    const [x, z] = [by.x + rng.range(-900, 900) * k, by.z + rng.range(-900, 900) * k];
    if (mission.height(x, z) > (jets ? -12 : -5)) continue;
    boats.push({ matrix: place(x, 0, z, rng.range(0, 6.28), rng.range(1, 1.7)) });
  }
  add(boats, { geometry: trio(sailboat), material: Object.assign(finishMaterial('boat'), { side: THREE.DoubleSide }), near: 90, far: 300, mirror: true });

  const cargo: Placement[] = [];
  for (let i = 0; jets && i < 3000 && cargo.length < 9; i++) {
    const by = mission.route[rng.int(0, mission.route.length - 1)]!;
    const [x, z] = [by.x + rng.range(-2600, 2600), by.z + rng.range(-2600, 2600)];
    // Only where the whole ship floats, clear of the others and of landmarks.
    if ([[0, 0], [130, 0], [-130, 0], [0, 130], [0, -130]].some(([a, b]) => mission.height(x + a!, z + b!) > -16)) continue;
    if (cargo.some((c) => Math.hypot(c.matrix.elements[12]! - x, c.matrix.elements[14]! - z) < 700) || sightObstacles(mission).some((o) => Math.hypot(o.x - x, o.z - z) < 260)) continue;
    cargo.push({ matrix: place(x, 0, z, rng.range(0, 6.28), rng.range(0.85, 1.15)) });
    block(x, z, 40, 40);
  }
  add(cargo, { geometry: trio(cargoShip), material: plain, near: 350, far: 1300, mirror: true });
  const sights = buildSights(mission, theme.night);
  scenery.add(sights.root);
  obstacles.push(...sightObstacles(mission));

  return {
    root, scenery, lods, obstacles,
    update(now, plane, wind) {
      const speed = wind.length();
      socks.forEach((s, i) => { s.rotation.set(lerp(1.25, 0.08, clamp(speed / 7, 0, 1)) + Math.sin(now * 5 + i) * 0.06, Math.atan2(wind.x, wind.z) + Math.sin(now * 2.3 + i) * 0.12, 0, 'YXZ'); });
      sights.update(now, wind);
      const p = spot(guide.r, guide.along, 0);
      const angle = Math.atan2(plane.y - guide.r.y, Math.hypot(plane.x - p.x, plane.z - p.z));
      for (const s of slope) s.mesh.emissive.setHex(angle > s.limit ? 0xfff2dd : 0xff1408);
    },
  };
}

/** The rings to fly through, and the arrows that lead from one to the next. */
export class Signs {
  readonly root = new THREE.Group();
  private readonly rings: { mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>; ring: Ring; flash: number }[];
  private readonly arrows: THREE.InstancedMesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly matrix = new THREE.Matrix4();
  constructor(private readonly mission: Mission, radius: number) {
    const torus = new THREE.TorusGeometry(radius, 1.5 * mission.scale, 20, 110);
    this.rings = mission.rings.map((ring) => {
      const mesh = new THREE.Mesh(torus, new THREE.ShaderMaterial({
        transparent: true, toneMapped: false, uniforms: { tone: { value: new THREE.Color() }, clock: { value: 0 }, fade: { value: 1 } },
        vertexShader: 'varying vec3 n; varying vec3 v; varying float a; void main() { a = atan(position.y, position.x); vec4 p = modelViewMatrix * vec4(position, 1.0); n = normalize(normalMatrix * normal); v = normalize(-p.xyz); gl_Position = projectionMatrix * p; }',
        fragmentShader: `varying vec3 n; varying vec3 v; varying float a; uniform vec3 tone; uniform float clock, fade;
void main() { float run = smoothstep(0.35, 0.5, abs(fract(a * 12.0 / 6.28318 - clock * 0.8) - 0.5) * 2.0 * 0.5 + 0.25);
  float rim = pow(1.0 - abs(dot(n, v)), 1.5);
  gl_FragColor = vec4(tone * (0.55 + 0.9 * run + 1.2 * rim), fade); }`,
      }));
      mesh.position.set(ring.x, ring.y, ring.z);
      mesh.rotation.set(-ring.climb, ring.heading, 0, 'YXZ');
      this.root.add(mesh);
      return { mesh, ring, flash: 0 };
    });
    const shape = new THREE.Shape();
    shape.moveTo(0, 3.4); shape.lineTo(5, -2.2); shape.lineTo(5, -4.4); shape.lineTo(0, 0.9); shape.lineTo(-5, -4.4); shape.lineTo(-5, -2.2);
    const g = new THREE.ExtrudeGeometry(shape, { depth: 0.3, bevelEnabled: true, bevelSize: 0.12, bevelThickness: 0.12, bevelSegments: 2 }).rotateX(Math.PI / 2);
    this.arrows = new THREE.InstancedMesh(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, toneMapped: false, uniforms: { clock: { value: 0 }, far: { value: mission.scale } },
      vertexShader: 'varying float z; varying float k; void main() { vec4 p = modelViewMatrix * instanceMatrix * vec4(position, 1.0); z = -p.z; k = float(gl_InstanceID); gl_Position = projectionMatrix * p; }',
      fragmentShader: 'varying float z; varying float k; uniform float clock, far; void main() { float run = 0.45 + 0.55 * smoothstep(0.5, 1.0, sin(clock * 5.0 - k * 0.9)); gl_FragColor = vec4(vec3(0.1, 1.5, 1.7) * run, 0.62 * smoothstep(35.0, 110.0, z / far) * smoothstep(1050.0, 700.0, z / far)); }',
    }), 18);
    this.arrows.frustumCulled = false;
    this.root.add(this.arrows);
  }
  hit(i: number, ok: boolean): void { const r = this.rings[i]; if (r) r.flash = ok ? 1 : -1; }
  update(dt: number, clock: number, next: number, along: number, path: boolean): void {
    this.rings.forEach((r, i) => {
      const u = r.mesh.material.uniforms;
      if (r.flash) r.flash = r.flash > 0 ? Math.max(0.001, r.flash - dt * 1.6) : Math.min(-0.001, r.flash + dt * 1.6);
      r.mesh.visible = i >= next || Math.abs(r.flash) > 0.01;
      const tone = r.flash > 0 ? [0.5, 3, 0.35] : r.flash < 0 ? [3, 0.15, 0.1] : i === next ? [2.6, 1.35, 0.12] : [0.16, 0.55, 0.75];
      (u.tone!.value as THREE.Color).setRGB(tone[0]!, tone[1]!, tone[2]!);
      u.clock!.value = clock;
      u.fade!.value = r.flash ? Math.abs(r.flash) : i === next ? 1 : 0.65;
      r.mesh.scale.setScalar(r.flash > 0 ? 1 + (1 - r.flash) * 0.35 : 1);
    });
    this.arrows.visible = path;
    this.arrows.material.uniforms.clock!.value = clock;
    if (!path) return;
    const { route, spacing, scale } = this.mission;
    const every = 55 * scale;
    const first = Math.ceil((along * spacing + 40) / every);
    for (let k = 0; k < this.arrows.count; k++) {
      const s = ((first + k) * every) / spacing;
      const i = Math.floor(s);
      const a = route[Math.min(route.length - 2, i)]!;
      const b = route[Math.min(route.length - 1, i + 1)]!;
      const t = clamp(s - i, 0, 1);
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.atan2(b.y - a.y, Math.hypot(b.x - a.x, b.z - a.z)) - 0.62, Math.atan2(b.x - a.x, b.z - a.z), 0, 'YXZ'));
      const end = i >= route.length - 6;
      this.matrix.compose(new THREE.Vector3(lerp(a.x, b.x, t), lerp(a.y, b.y, t) - (scale > 1 ? 9 : 3), lerp(a.z, b.z, t)), q, new THREE.Vector3().setScalar(end ? 0 : 0.8 * scale));
      this.arrows.setMatrixAt(k, this.matrix);
    }
    this.arrows.instanceMatrix.needsUpdate = true;
  }
}
