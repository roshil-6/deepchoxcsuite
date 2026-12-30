import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { at, finish } from '@/render3d/finish';
import { patch } from '@/render3d/patch';
import { pbrParams, type PbrMaps } from '@/render3d/textures';

/** Parts of a large airport. Each piece faces +z, towards the runway. */
type Level = 0 | 1 | 2;
export const BAY_WIDTH = 96;
const paint = (g: THREE.BufferGeometry, hex: number, rough = 0.6, metal = 0.05) => finish(g, hex, rough, metal);
const box = (w: number, h: number, d: number, l: Level, r = 0.15) => (l ? new THREE.BoxGeometry(w, h, d) : new RoundedBoxGeometry(w, h, d, 1, r));

/** One gate's worth of terminal: the solid parts, and the windows that glow at night. */
export function terminal(l: Level): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const w = BAY_WIDTH;
  const seg = [18, 9, 4][l]!;
  parts.push(paint(box(w, 5, 40, l).translate(0, 2.5, 0), 0xcfd4dc, 0.7));
  // Roof: one long wave that hangs over the glass.
  const wave = new THREE.Shape();
  const line = (t: number) => 17 + Math.sin(t * Math.PI) * 6.5 - t * 1.5;
  wave.moveTo(-26, line(0));
  for (let i = 1; i <= seg; i++) wave.lineTo(-26 + (i / seg) * 54, line(i / seg));
  for (let i = seg; i >= 0; i--) wave.lineTo(-26 + (i / seg) * 54, line(i / seg) + 1.3);
  parts.push(paint(new THREE.ExtrudeGeometry(wave, { depth: w, bevelEnabled: false }).rotateY(-Math.PI / 2).translate(w / 2, 0, 0), 0xf2f4f7, 0.35, 0.2));
  if (l < 2) {
    for (let i = 0; i <= 12; i++) parts.push(paint(at(box(0.5, 15, 0.7, l), (i / 12 - 0.5) * w, 11.5, 20.5), 0xe8ebf0, 0.4, 0.2));
    for (const y of [9, 13]) parts.push(paint(at(box(w, 0.35, 0.5, l), 0, y, 20.4), 0xe8ebf0, 0.4, 0.2));
    for (let i = 0; i < 4; i++) parts.push(paint(at(box(5, 1.6, 4, l), -34 + i * 23, 22.5, -4 + (i % 2) * 5), 0xb4bac5, 0.7, 0.2));
  }
  // Covered walkway out to the parked aircraft, on a wheeled leg.
  const turn = -0.42;
  parts.push(paint(at(box(4, 3.6, 24, l), -19, 7.4, 31, 0.03), 0xe4e8ee, 0.45, 0.2), paint(at(box(4.5, 4.2, 17, l), -15.2, 7, 48.5, 0, -turn), 0xf0f2f5, 0.45, 0.2));
  parts.push(paint(new THREE.CylinderGeometry(3.6, 3.6, 4.6, [20, 10, 6][l]).translate(-19, 7.2, 42), 0xd3d8e0, 0.5, 0.2), paint(new THREE.CylinderGeometry(0.7, 0.7, 7, 8).translate(-19, 3.5, 42), 0x9aa1ad, 0.5, 0.4));
  parts.push(paint(at(box(5.4, 0.7, 5.4, l), -11.9, 9.2, 55.5, 0, -turn), 0xff4d2e, 0.4), paint(at(box(3.4, 5, 1, l), -13.6, 2.6, 52), 0x9aa1ad, 0.5, 0.4));
  return mergeGeometries(parts)!;
}
export function terminalGlass(l: Level): THREE.BufferGeometry {
  void l;
  return mergeGeometries([paint(new THREE.BoxGeometry(BAY_WIDTH, 13.5, 38).translate(0, 11.4, 0.6), 0x1c3346, 0.06, 0.55), paint(at(new THREE.BoxGeometry(4.12, 1.3, 20), -19, 7.9, 31, 0.03), 0x1c3346, 0.08, 0.5)])!;
}
/** Low service vehicles that gather round a parked aircraft: tug, fuel truck, baggage train. */
export function services(l: Level): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const wheels = (x: number, z: number, long: number, wide: number) => {
    if (l < 2) for (const a of [-1, 1]) for (const b of [-1, 1]) parts.push(paint(new THREE.CylinderGeometry(0.55, 0.55, 0.4, 12).rotateZ(Math.PI / 2).translate(x + a * wide, 0.55, z + b * long), 0x17181c, 0.9, 0));
  };
  parts.push(paint(at(box(2.8, 1.5, 8, l), 0, 1.1, 0), 0xf4c21c, 0.4), paint(at(box(2.4, 1.2, 2.4, l), 0, 2.3, -1.6), 0x1d2a36, 0.1, 0.3));
  wheels(0, 0, 2.6, 1.3);
  parts.push(paint(at(new THREE.CylinderGeometry(1.45, 1.45, 8, l ? 10 : 24), 27, 2.4, -14, Math.PI / 2), 0xe9ecf0, 0.25, 0.5), paint(at(box(2.7, 2.6, 2.4, l), 27, 1.9, -20), 0x2f66d0, 0.35));
  wheels(27, -16, 3.2, 1.2);
  for (let i = 0; i < 4; i++) { parts.push(paint(at(box(1.9, 1.7, 2.8, l), -24, 1.3, -8 + i * 3.8), [0x3d8c5a, 0x8d95a3, 0x3d8c5a, 0x8d95a3][i]!, 0.6)); wheels(-24, -8 + i * 3.8, 1, 0.8); }
  parts.push(paint(at(box(1.7, 1.6, 2.6, l), -24, 1.2, -12.4), 0xffffff, 0.4));
  return mergeGeometries(parts)!;
}
/** A container ship 210 m long. */
export function cargoShip(l: Level): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const outline = new THREE.Shape();
  outline.moveTo(-14, -100); outline.lineTo(14, -100); outline.lineTo(15.5, 55); outline.quadraticCurveTo(14, 92, 0, 110); outline.quadraticCurveTo(-14, 92, -15.5, 55);
  const hull = (from: number, to: number, hex: number) => parts.push(paint(new THREE.ExtrudeGeometry(outline, { depth: to - from, bevelEnabled: false, curveSegments: l ? 4 : 14 }).rotateX(-Math.PI / 2).scale(1, 1, -1).translate(0, from, 0), hex, 0.55, 0.1));
  hull(-4, 1.5, 0x8f2a20); hull(1.5, 13, 0x1d2c4d);
  // Mirroring turned the faces inside out, so turn them back.
  for (const g of parts) { const ix = g.index!; for (let i = 0; i < ix.count; i += 3) { const a = ix.getX(i); ix.setX(i, ix.getX(i + 1)); ix.setX(i + 1, a); } g.computeVertexNormals(); }
  const tones = [0xc8452f, 0x2f6db0, 0x3b8a5a, 0xd9a02e, 0x8d95a3, 0xe6e3da, 0x7a4b9c];
  let k = 0;
  for (let z = -52; z <= 82; z += 13.4) for (let x = -2; x <= 2; x++) {
    const high = 3 + ((k * 7) % 3) - (Math.abs(z) > 70 ? 1 : 0);
    for (let y = 0; y < (l === 2 ? 1 : high); y++) parts.push(paint(at(new THREE.BoxGeometry(l ? 5.4 : 5, l === 2 ? high * 2.8 : 2.6, 12.4), x * 5.5, 13 + (l === 2 ? high * 1.4 : 1.4 + y * 2.8), z), tones[k++ % tones.length]!, 0.65));
    if (l === 2) k++;
  }
  parts.push(paint(at(box(27, 24, 13, l), 0, 25, -74), 0xf4f5f7, 0.5), paint(at(box(31, 3, 9, l), 0, 36, -73), 0x16222e, 0.1, 0.3), paint(at(box(7, 13, 8, l), 0, 30, -90), 0xff4d2e, 0.5));
  return mergeGeometries(parts)!;
}
export function palmHouse(l: Level): THREE.BufferGeometry {
  const parts = [paint(at(box(11, 6.4, 9, l), 0, 3.2, 0), 0xffffff, 0.9, 0), paint(at(box(6, 3, 6, l), -1.6, 7.6, 0.6), 0xffffff, 0.9, 0)];
  if (l < 2) {
    parts.push(paint(at(box(11.4, 0.6, 9.4, l), 0, 6.5, 0), 0xe8d9ba, 0.9, 0), paint(at(box(6.4, 0.5, 6.4, l), -1.6, 9.2, 0.6), 0xe8d9ba, 0.9, 0));
    for (const y of [1.9, 4.6]) for (const x of [-3.6, 0, 3.6]) for (const s of [1, -1]) parts.push(paint(at(new THREE.BoxGeometry(1.3, 1.5, 0.1), x, y, s * 4.52), 0x22384e, 0.1, 0.2));
  }
  return mergeGeometries(parts)!;
}

/** Concrete with yellow guide lines. `lines`: 0 none, 1 along the middle, 2 also one line per stand. */
export function pavement(maps: PbrMaps, w: number, d: number, lines: 0 | 1 | 2, night: number, order: number): THREE.Mesh {
  const g = new THREE.PlaneGeometry(w, d, 2, 20).rotateX(-Math.PI / 2);
  const p = g.getAttribute('position');
  const uv = g.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) / 14, p.getZ(i) / 14);
  const m = patch(new THREE.MeshStandardMaterial({ ...pbrParams(maps), polygonOffset: true, polygonOffsetFactor: -2 - order, polygonOffsetUnits: -4 - order * 2 }), {
    key: 'pavement',
    uniforms: { box: { value: new THREE.Vector3(w / 2, d / 2, lines) }, night: { value: night }, bay: { value: BAY_WIDTH } },
    vertexHead: 'varying vec3 vSpot;', vertex: { begin_vertex: 'vSpot = position;' },
    fragmentHead: `varying vec3 vSpot; uniform vec3 box; uniform float night, bay; float flood;
float band(float v, float w) { float f = fwidth(v) + 1e-4; return 1.0 - smoothstep(w - f, w + f, abs(v)); }
float h1(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }`,
    fragment: {
      map_fragment: /* glsl */ `
vec2 slab = vSpot.xz / 7.5;
diffuseColor.rgb *= (0.62 + 0.14 * h1(floor(slab)) + 0.3 * texture2D(map, vMapUv * 0.21).g) * (1.0 - 0.3 * max(band(fract(slab.x) - 0.5, 0.006), band(fract(slab.y) - 0.5, 0.006)));
float yellow = 0.0;
if (box.z > 0.5 && box.z < 1.5) yellow = max(band(box.x > box.y ? vSpot.z : vSpot.x, 0.3), band(min(box.x, box.y) - 1.4 - abs(box.x > box.y ? vSpot.z : vSpot.x), 0.2));
if (box.z > 1.5) { float s = mod(vSpot.z + box.y, bay) - bay * 0.5;
  yellow = max(band(s, 0.25) * step(vSpot.x, box.x), band(vSpot.x + box.x - 22.0, 0.3));
  // Oil and rubber where aircraft stop.
  diffuseColor.rgb *= 1.0 - 0.3 * smoothstep(9.0, 0.0, abs(s)) * texture2D(map, vMapUv * 0.6).g; }
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9, 0.62, 0.05), yellow * 0.85);
flood = night * (box.z > 1.5 ? 0.5 + 0.7 * smoothstep(1.0, 0.0, abs(fract((vSpot.z + box.y) / bay) - 0.5) * 2.0) : 0.12);`,
      metalnessmap_fragment: 'metalnessFactor = 0.0;',
      lights_fragment_end: 'reflectedLight.directDiffuse += vec3(1.0, 0.9, 0.74) * flood * diffuseColor.rgb;',
    },
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.receiveShadow = true;
  mesh.renderOrder = order;
  return mesh;
}
