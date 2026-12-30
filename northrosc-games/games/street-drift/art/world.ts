import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { buildingGeometry, facadeMaterial } from '@/render3d/city';
import { at, finish, finishMaterial } from '@/render3d/finish';
import { createTerrain, loopFinder } from '@/render3d/ground';
import { InstancedLod, type LodOptions, type Placement } from '@/render3d/instances';
import { boulder, crownMaterial, place, tree, trio, type Trio } from '@/render3d/nature';
import { patch } from '@/render3d/patch';
import { MIRROR, type Pipeline } from '@/render3d/pipeline';
import { MIRROR_GLSL, mirrorUniforms } from '@/render3d/sky';
import { barrierGeometry, lampGeometry, lampMaterial } from '@/render3d/street';
import { pbrParams, type PbrMaps } from '@/render3d/textures';
import { crowdMaterial, fanGeometry } from '@/render3d/venue';
import { createWater } from '@/render3d/water';
import { loopDelta } from '@/sdk/circuit';
import { lerp, smoothstep } from '@/sdk/math';
import { createNoise2, fbm } from '@/sdk/noise';
import { createRng } from '@/sdk/rng';
import type { Theme } from './themes';
import { FRAMES, ZONE, type Course } from '../play/track';

type Level = 0 | 1 | 2;
export type Maps = Record<'asphalt' | 'concrete' | 'grass' | 'bark' | 'leaves', PbrMaps>;

/** Height of the pavement. The cars ride up onto it with the same function. */
export const lift = (course: Course, offset: number) => 0.09 * smoothstep(course.def.halfWidth, course.def.halfWidth + 0.35, Math.abs(offset));

/** Road, markings, clip zones, kerb and pavement in one surface, wet where the rules say it is wet. */
function createStreet(course: Course, theme: Theme, maps: Maps, pipeline: Pipeline, mirrorOn: { value: number }): THREE.Mesh {
  const w = course.def.halfWidth;
  const edge = course.wall + 2.7;
  const half = [2, 4, w - 1, w - 0.02, w + 0.04, w + 0.35, w + 1.2, course.wall, course.wall + 1.6, edge];
  const cols = [...half.map((x) => -x).reverse(), 0, ...half];
  const pos: number[] = [];
  const road: number[] = [];
  const index: number[] = [];
  const rows = FRAMES / 2;
  for (let i = 0; i <= rows; i++) cols.forEach((x, j) => {
    const p = course.at((i * 2) % FRAMES, x);
    const kerb = Math.abs(x) > w ? 0.09 : 0;
    pos.push(p.x, p.y + kerb - 0.7 * smoothstep(course.wall + 1.5, edge, Math.abs(x)), p.z);
    road.push(x, i * 2 * course.step);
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
  const repeat = Math.round(course.length / 5) / course.length;
  g.setAttribute('uv', new THREE.Float32BufferAttribute(road.map((v) => v * repeat), 2));
  g.setAttribute('road', new THREE.Float32BufferAttribute(road, 2));

  const W = 48;
  const data = new Uint8Array(FRAMES * W * 4);
  for (let i = 0; i < FRAMES; i++) {
    const zone = (side: number) => Math.max(0, ...course.zones.filter((z) => z.side === side).map((z) => (Math.abs(loopDelta(z.s, i, FRAMES)) * course.step < ZONE.half ? 1 : 0)));
    const [l, r] = [zone(-1) * 255, zone(1) * 255];
    const tight = smoothstep(0.012, 0.035, Math.abs(course.bend[i]!));
    for (let j = 0; j < W; j++) {
      const x = lerp(-course.wall, course.wall, (j + 0.5) / W);
      const worn = Math.exp(-(((x - course.line[i]!) / 2.6) ** 2)) * (0.25 + 0.75 * tight);
      data.set([course.wet(i, x) * 255, worn * 255, l, r], (i * W + j) * 4);
    }
  }
  const info = new THREE.DataTexture(data, W, FRAMES);
  info.wrapT = THREE.RepeatWrapping;
  info.minFilter = info.magFilter = THREE.LinearFilter;
  info.needsUpdate = true;
  const m = patch(new THREE.MeshStandardMaterial(pbrParams(maps.asphalt)), {
    key: 'street',
    uniforms: {
      ...mirrorUniforms(pipeline, mirrorOn, false), tInfo: { value: info }, gMap: { value: maps.concrete.map }, gNormal: { value: maps.concrete.normalMap }, gOrm: { value: maps.concrete.orm },
      size: { value: new THREE.Vector3(w, course.wall, course.length) }, tint: { value: new THREE.Color(theme.tint) },
      lampColour: { value: theme.lamps.colour.clone().multiplyScalar(theme.lamps.power) }, lampGap: { value: theme.lamps.spacing },
    },
    vertexHead: 'attribute vec2 road; varying vec2 vRoad; varying vec3 vWorld;',
    vertex: { begin_vertex: 'vRoad = road; vWorld = (modelMatrix * vec4(position, 1.0)).xyz;' },
    fragmentHead: MIRROR_GLSL + /* glsl */ `
varying vec2 vRoad; varying vec3 vWorld;
uniform sampler2D tInfo, gMap, gNormal, gOrm; uniform vec3 size, tint, lampColour; uniform float lampGap;
float walk, wetness, clipGlow; vec3 lampLight, clipTint;
float band(float d, float w) { float f = fwidth(d) + 1e-4; return 1.0 - smoothstep(w - f, w + f, abs(d)); }`,
    fragment: {
      map_fragment: /* glsl */ `
float x = vRoad.x, ax = abs(x), along = vRoad.y;
vec4 info = texture2D(tInfo, vec2(x / size.y * 0.5 + 0.5, along / size.z));
walk = smoothstep(-0.02, 0.02, ax - size.x);
vec2 gUv = vMapUv * 1.31;
diffuseColor.rgb *= 0.6 + 0.8 * texture2D(map, vMapUv * 0.137).g;
diffuseColor.rgb *= 1.0 - 0.62 * info.g;
float worn = 0.5 + 0.5 * smoothstep(0.2, 0.5, texture2D(map, vMapUv * 2.0).g);
float dash = step(fract(along / 8.0), 0.5);
float paint = max(band(ax - size.x + 0.35, 0.07), band(x, 0.07) * dash);
float sLine = along > size.z * 0.5 ? along - size.z : along;
float check = step(0.0, sin(x * 5.2)) == step(0.0, sin(sLine * 5.2)) ? 1.0 : 0.1;
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.78), paint * worn);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(check * 0.85), band(sLine, 0.62) * step(ax, size.x - 0.4) * worn);
// Clip zones: bright slanted bars on the inside of a corner.
float zone = (x < 0.0 ? info.b : info.a) * step(size.x - ${ZONE.wide.toFixed(1)}, ax) * (1.0 - walk);
float bars = smoothstep(0.42, 0.46, abs(fract((along + ax * 0.9) / 1.7) - 0.5) * 2.0);
float rim = band(ax - size.x + ${(ZONE.wide - 0.08).toFixed(2)}, 0.08);
clipTint = mix(vec3(1.0, 0.1, 0.42), vec3(0.05, 0.8, 1.0), 0.5 + 0.5 * sin(along * 0.5));
clipGlow = zone * max(bars * 0.62, rim);
diffuseColor.rgb = mix(diffuseColor.rgb, clipTint * 0.8, clipGlow * worn);
// Kerb stones and paving slabs.
vec2 slab = vec2(ax - size.x, along) / vec2(0.62, 0.9);
slab.y += 0.5 * mod(floor(slab.x), 2.0);
vec2 joint = abs(fract(slab) - 0.5);
float gap = smoothstep(0.47, 0.492, max(joint.x, joint.y));
vec3 paving = texture2D(gMap, gUv).rgb * tint * (0.7 + 0.3 * hash21(floor(slab))) * (1.0 - 0.55 * gap);
float kerbStone = step(ax, size.x + 0.3);
paving = mix(paving, vec3(0.55) * (0.6 + 0.4 * texture2D(gMap, gUv).g) * (1.0 - 0.6 * band(fract(along / 1.2) - 0.5, 0.012)), kerbStone);
diffuseColor.rgb = mix(diffuseColor.rgb, paving, walk);
wetness = info.r * (1.0 - walk * 0.7) * smoothstep(size.y + 1.0, size.y - 1.0, ax);
diffuseColor.rgb *= 1.0 - 0.5 * wetness;
float lamp = floor(along / lampGap), sideOf = mod(lamp, 2.0) < 0.5 ? 1.0 : -1.0;
vec2 toLamp = vec2(x - sideOf * (size.y - 2.6), along - (lamp + 0.5) * lampGap);
lampLight = lampColour / (1.0 + dot(toLamp, toLamp) * 0.035) * smoothstep(lampGap * 0.5, lampGap * 0.2, abs(toLamp.y));`,
      roughnessmap_fragment: 'roughnessFactor = mix(roughnessFactor, texture2D(gOrm, gUv).g, walk); roughnessFactor = mix(roughnessFactor, 0.13, wetness * 0.92);',
      metalnessmap_fragment: 'metalnessFactor = 0.0;',
      '=normal_fragment_maps': /* glsl */ `
vec3 mapN = mix(texture2D(normalMap, vNormalMapUv).xyz, texture2D(gNormal, gUv).xyz, walk) * 2.0 - 1.0;
mapN.xy = mapN.xy * normalScale * (1.0 - 0.92 * wetness);
normal = normalize(tbn * mapN);`,
      emissivemap_fragment: 'totalEmissiveRadiance += clipTint * clipGlow * (0.55 + 0.3 * sin(clock * 3.0));',
      lights_fragment_end: 'reflectedLight.directDiffuse += lampLight * diffuseColor.rgb * 0.32;',
      '=opaque_fragment': /* glsl */ `
float flatness = 1.0 - smoothstep(0.25, 1.0, abs(vWorld.y));
float facing = clamp(dot(normalize(cameraPosition - vWorld), vec3(0.0, 1.0, 0.0)), 0.0, 1.0);
float fresnel = 0.06 + 0.94 * pow(1.0 - facing, 3.6);
float mirrored = smoothstep(0.12, 0.8, wetness) * flatness * mirrorOn * fresnel * 0.92;
vec2 wobble = (texture2D(normalMap, vMapUv * 0.6).xy - 0.5) * 0.03;
outgoingLight = mix(outgoingLight, mirrorAt(vWorld, wobble), mirrored);
#include <opaque_fragment>`,
    },
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.receiveShadow = true;
  mesh.userData.extra = [info];
  return mesh;
}

/* ---- Pieces, each with three levels of detail ---- */

const box = (w: number, h: number, d: number, level: Level, r = 0.03) => new RoundedBoxGeometry(w, h, d, level === 0 ? 2 : 1, Math.min(r, w / 2.1, h / 2.1, d / 2.1));

/** One metre of steel crash barrier along z, on posts. */
function railGeometry(level: Level): THREE.BufferGeometry {
  const s = new THREE.Shape();
  const wave = [[0, 0.42], [0.09, 0.47], [0.09, 0.54], [0.02, 0.58], [0.02, 0.62], [0.09, 0.66], [0.09, 0.73], [0, 0.78]] as const;
  wave.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y)));
  [...wave].reverse().forEach(([x, y]) => s.lineTo(x - 0.03, y));
  const parts = [finish(new THREE.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false }).translate(-0.05, 0, -0.5), 0xffffff, 0.38, 0.75)];
  parts.push(finish(box(0.1, 0.8, 0.03, level).translate(0, 0.36, 0), 0x7c8088, 0.5, 0.7));
  return mergeGeometries(parts)!;
}
/** One metre of stone balustrade along z. */
function balustradeGeometry(level: Level): THREE.BufferGeometry {
  const seg = [14, 8, 5][level]!;
  const parts: THREE.BufferGeometry[] = [box(0.34, 0.18, 1, level, 0.02).translate(0, 0.09, 0), box(0.36, 0.13, 1, level, 0.03).translate(0, 0.9, 0)];
  const profile = [[0.07, 0], [0.1, 0.05], [0.05, 0.13], [0.1, 0.32], [0.06, 0.52], [0.09, 0.6], [0.08, 0.66]].map(([r, y]) => new THREE.Vector2(r, y));
  for (let i = 0; i < 5; i++) parts.push(new THREE.LatheGeometry(level ? profile.filter((_, k) => k % 2 === 0) : new THREE.SplineCurve(profile).getPoints(14), seg).scale(1, 1, 0.25).translate(0, 0.18, -0.4 + i * 0.2));
  return mergeGeometries(parts.map((p) => finish(p, 0xffffff, 0.8, 0)))!;
}
/** An 8 m shop front: frame, lit window, door and awning. The window takes the instance colour. */
function shopGeometry(level: Level): THREE.BufferGeometry {
  const dark = (g: THREE.BufferGeometry) => finish(g, 0x15131f, 0.5, 0.4);
  const parts = [
    dark(box(8, 0.35, 0.5, level).translate(0, 3.35, 0)), dark(box(8, 0.5, 0.4, level).translate(0, 0.25, 0)),
    finish(new THREE.PlaneGeometry(5, 2.6).rotateY(Math.PI).translate(-1.1, 1.8, -0.12), 0xffffff, 9, 0),
    finish(new THREE.PlaneGeometry(1.3, 2.6).rotateY(Math.PI).translate(2.7, 1.8, -0.12), 0xffffff, 9, 0),
  ];
  for (const x of [-3.9, -1.1, 1.7, 3.5, 3.9]) parts.push(dark(box(0.16, 3, 0.36, level).translate(x, 1.7, -0.06)));
  if (level < 2) {
    parts.push(finish(at(box(7.6, 0.08, 1.5, level), 0, 3.1, -0.85, -0.3), 0x5a2a6a, 0.8, 0));
    // Things on display, seen against the light.
    for (let i = 0; i < 6; i++) parts.push(dark(box(0.4 + (i % 3) * 0.16, 0.5 + ((i * 7) % 5) * 0.14, 0.1, level).translate(-3.2 + i * 0.85, 0.9, -0.2)));
  }
  return mergeGeometries(parts)!;
}
function vendingGeometry(level: Level): THREE.BufferGeometry {
  const parts = [finish(box(1, 1.9, 0.75, level, 0.05).translate(0, 0.95, 0), 0xdfe3ee, 0.35, 0.2), finish(new THREE.PlaneGeometry(0.72, 1.05).rotateY(Math.PI).translate(-0.06, 1.25, -0.385), 0xffffff, 9, 0)];
  if (level < 2) for (let r = 0; r < 3; r++) for (let i = 0; i < 5; i++) parts.push(finish(new THREE.CylinderGeometry(0.045, 0.045, 0.2, [12, 7, 5][level]).translate(-0.33 + i * 0.135, 0.92 + r * 0.33, -0.4), [0xe11d48, 0x22d3ee, 0xfacc15, 0x16a34a, 0x7c3aed][(i + r) % 5]!, 0.3, 0.3));
  return mergeGeometries(parts)!;
}
/** A tall feather flag that marks a clip zone from far away. The cloth takes the instance colour. */
function flagGeometry(level: Level): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(0, 1.1); s.lineTo(0, 4); s.quadraticCurveTo(0.1, 4.5, 0.55, 4.45); s.quadraticCurveTo(0.95, 4.2, 0.85, 3.4); s.lineTo(0.62, 1.1);
  const cloth = new THREE.ShapeGeometry(s, [16, 8, 3][level]!);
  const back = cloth.clone().rotateY(Math.PI).scale(-1, 1, 1);
  const index = back.getIndex()!;
  for (let i = 0; i < index.count; i += 3) { const a = index.getX(i); index.setX(i, index.getX(i + 2)); index.setX(i + 2, a); }
  back.getAttribute('normal').needsUpdate = true;
  return mergeGeometries([
    finish(cloth.translate(0, 0, 0.01), 0xffffff, 9, 0), finish(back.translate(0, 0, -0.01), 0xffffff, 9, 0),
    // White arrows pointing down at the road.
    ...[1.7, 2.4, 3.1].flatMap((y) => [1, -1].map((k) => finish(at(box(0.36, 0.1, 0.06, level, 0.01), 0.36 + k * 0.13, y, 0, 0, 0, k * 0.7), 0xf6f6fb, 0.6, 0))),
    finish(new THREE.CylinderGeometry(0.025, 0.035, 4.3, [14, 8, 5][level]).translate(0, 2.15, 0), 0x2a2836, 0.4, 0.6), finish(new THREE.CylinderGeometry(0.22, 0.26, 0.12, [20, 10, 6][level]).translate(0, 0.06, 0), 0x2a2836, 0.7, 0.2),
  ])!;
}
/** Unit house: scale it. Roof tiles, chimney and eaves keep their own colour. */
function houseGeometry(level: Level): THREE.BufferGeometry {
  const roof = new THREE.BufferGeometry();
  const [a, b] = [0.54, 0.53];
  const p = [[-a, 1, b], [a, 1, b], [a, 1.26, 0], [-a, 1.26, 0], [a, 1, -b], [-a, 1, -b]];
  const faces = [[0, 1, 2], [0, 2, 3], [4, 5, 3], [4, 3, 2], [1, 4, 2], [5, 0, 3], [0, 5, 4], [0, 4, 1]];
  roof.setAttribute('position', new THREE.Float32BufferAttribute(faces.flatMap((f) => f.flatMap((i) => p[i]!)), 3));
  roof.computeVertexNormals();
  const parts = [finish(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), 0xffffff, 0.85, 0), finish(roof, 0xb0512f, 0.7, 0)];
  if (level < 2) {
    parts.push(finish(new RoundedBoxGeometry(1.06, 0.03, 1.05, 1, 0.01).translate(0, 0.99, 0), 0xe9ddc8, 0.75, 0), finish(new RoundedBoxGeometry(1.02, 0.02, 1.02, 1, 0.008).translate(0, 0.36, 0), 0xe9ddc8, 0.75, 0));
    parts.push(finish(new RoundedBoxGeometry(0.07, 0.24, 0.07, 1, 0.01).translate(0.28, 1.22, 0.14), 0x9a5a44, 0.8, 0));
  }
  if (level === 0) for (let i = 0; i < 9; i++) for (const s of [1, -1]) parts.push(finish(at(new THREE.CylinderGeometry(0.007, 0.007, 0.59, 6), -0.48 + i * 0.12, 1.135, s * 0.265, s * -1.115), 0x8e3f24, 0.7, 0));
  return mergeGeometries(parts)!;
}
/** Coloured plaster with shuttered windows. Some are lit at dusk. */
function houseMaterial(): THREE.MeshStandardMaterial {
  const m = finishMaterial('house');
  const base = m.onBeforeCompile;
  m.onBeforeCompile = (s, r) => {
    base(s, r);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vBox, vSize, vFace; varying float vId, vWall;')
      .replace('#include <color_vertex>', '#include <color_vertex>\nvWall = step(0.99, color.r) * step(0.99, color.b); if (vWall < 0.5) vColor.rgb = color.rgb;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSize = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz)); vBox = position * vSize; vFace = normal; vId = fract(instanceMatrix[3].x * 0.137 + instanceMatrix[3].z * 0.071);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vBox, vSize, vFace; varying float vId, vWall; float pane; vec3 lit; float hh(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }')
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
vec2 q = vec2(abs(vFace.x) > 0.5 ? vBox.z : vBox.x, vBox.y);
vec2 cell = vec2(2.3, 3.1), id = floor(q / cell + vec2(0.5, 0.0)), f = fract(q / cell + vec2(0.5, 0.0));
vec2 aa = fwidth(q / cell) + 0.001;
float sideWall = vWall * step(abs(vFace.y), 0.5) * step(vBox.y, vSize.y - 0.5);
vec2 inP = smoothstep(vec2(0.32, 0.26) - aa, vec2(0.32, 0.26) + aa, f) * smoothstep(vec2(0.68, 0.8) + aa, vec2(0.68, 0.8) - aa, f);
vec2 inS = smoothstep(vec2(0.12, 0.24) - aa, vec2(0.12, 0.24) + aa, f) * smoothstep(vec2(0.88, 0.82) + aa, vec2(0.88, 0.82) - aa, f);
pane = inP.x * inP.y * sideWall;
float shutter = inS.x * inS.y * sideWall * (1.0 - pane);
diffuseColor.rgb *= 0.86 + 0.14 * hh(floor(q * 3.0) + vId);
diffuseColor.rgb *= 0.78 + 0.22 * smoothstep(0.0, 2.5, vBox.y);
vec3 wood = mix(vec3(0.05, 0.2, 0.2), vec3(0.07, 0.13, 0.28), step(0.5, vId));
diffuseColor.rgb = mix(diffuseColor.rgb, wood * (0.7 + 0.5 * step(0.4, fract(q.y * 9.0))), shutter);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.03, 0.04, 0.06), pane);
lit = vec3(1.0, 0.62, 0.28) * step(0.7, hh(id + floor(vId * 91.0))) * pane * 0.9;`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.1, pane);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += lit;');
  };
  return m;
}
function boatGeometry(level: Level): THREE.BufferGeometry {
  const n = [28, 14, 8][level]!;
  const hull = new THREE.SphereGeometry(1, n, Math.round(n / 2), 0, Math.PI * 2, Math.PI / 2, Math.PI / 2);
  const p = hull.getAttribute('position');
  for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) * 0.85, p.getY(i) * 0.6 + 0.35 + (p.getZ(i) ** 4) * 0.35, p.getZ(i) * 2.9);
  hull.computeVertexNormals();
  const parts = [finish(hull, 0xffffff, 0.45, 0.05), finish(new THREE.CircleGeometry(1, n).rotateX(-Math.PI / 2).scale(0.8, 1, 2.6).translate(0, 0.28, 0), 0x6a4630, 0.75, 0)];
  if (level < 2) for (const z of [-1.2, 0, 1.2]) parts.push(finish(box(1.4, 0.07, 0.3, level).translate(0, 0.5, z), 0xa87850, 0.7, 0));
  return mergeGeometries(parts)!;
}
/** A bell tower with an arcade and a domed church beside it, on its own island. */
function towerGeometry(): THREE.BufferGeometry {
  const stone = (g: THREE.BufferGeometry, hex = 0xe8cdb0) => finish(g, hex, 0.8, 0);
  const parts = [
    stone(new THREE.CylinderGeometry(27, 28, 3.2, 48).translate(0, -1, 0), 0xb8a48e), stone(new RoundedBoxGeometry(7, 38, 7, 2, 0.2).translate(-9, 19, 0), 0xc9744e),
    stone(new RoundedBoxGeometry(8, 0.8, 8, 2, 0.2).translate(-9, 38, 0)), stone(new THREE.ConeGeometry(5.2, 9, 4).rotateY(Math.PI / 4).translate(-9, 51, 0), 0x4f8a78), stone(new RoundedBoxGeometry(7.6, 0.8, 7.6, 2, 0.2).translate(-9, 46.2, 0)),
    stone(new RoundedBoxGeometry(17, 13, 22, 2, 0.2).translate(6, 6.5, 0)), stone(new THREE.CylinderGeometry(6.6, 6.6, 5, 40).translate(6, 15, 0)),
    stone(new THREE.SphereGeometry(7, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 1.15, 1).translate(6, 17.4, 0), 0x4f8a78), stone(new THREE.CylinderGeometry(1, 1.2, 3, 20).translate(6, 26.6, 0)),
    stone(new THREE.SphereGeometry(1.2, 20, 12).translate(6, 28.4, 0), 0x4f8a78),
  ];
  for (let i = 0; i < 4; i++) for (const k of [-1, 1]) parts.push(stone(new THREE.CylinderGeometry(0.4, 0.4, 7.4, 14).translate(-9 + (i % 2 ? k * 2.9 : i < 2 ? 2.9 : -2.9), 42.2, i % 2 ? (i < 2 ? 2.9 : -2.9) : k * 2.9)));
  for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; parts.push(stone(new THREE.CylinderGeometry(0.28, 0.28, 4.4, 10).translate(6 + Math.cos(a) * 6.8, 15, Math.sin(a) * 6.8), 0xf4e6d2)); }
  for (const z of [-7.5, -2.5, 2.5, 7.5]) for (const s of [1, -1]) parts.push(finish(new RoundedBoxGeometry(0.3, 5, 2, 1, 0.1).translate(6 + s * 8.5, 7, z), 0x2a2030, 0.3, 0.2));
  return mergeGeometries(parts)!;
}
/** Two timber posts and a double beam across the road. */
function gateGeometry(w: number): THREE.BufferGeometry {
  const red = (g: THREE.BufferGeometry) => finish(g, 0xc4351c, 0.55, 0.05);
  const parts = [red(box(w * 2 + 3, 0.5, 0.6, 0).translate(0, 7.3, 0)), finish(box(w * 2 + 3.6, 0.28, 0.9, 0).translate(0, 7.7, 0), 0x1c1a22, 0.6, 0.1), red(box(w * 2 + 1, 0.4, 0.4, 0).translate(0, 5.9, 0)), red(box(0.5, 1, 0.3, 0).translate(0, 6.6, 0))];
  for (const s of [1, -1]) parts.push(red(new THREE.CylinderGeometry(0.3, 0.38, 7.2, 28).translate(s * w, 3.6, 0)), finish(new THREE.CylinderGeometry(0.46, 0.5, 0.8, 28).translate(s * w, 0.4, 0), 0x1c1a22, 0.7, 0));
  return mergeGeometries(parts)!;
}
function lanternGeometry(level: Level): THREE.BufferGeometry {
  const n = [20, 10, 6][level]!;
  return mergeGeometries([finish(new THREE.SphereGeometry(0.26, n, Math.round(n * 0.7)).scale(1, 1.2, 1), 0xffffff, 9, 0), finish(new THREE.CylinderGeometry(0.12, 0.12, 0.05, n).translate(0, 0.31, 0), 0x18161f, 0.5, 0.2), finish(new THREE.CylinderGeometry(0.12, 0.12, 0.05, n).translate(0, -0.31, 0), 0x18161f, 0.5, 0.2)])!;
}
/** A lit room behind the glass: ceiling lamps, a back wall with shelves of goods, a darker floor. */
const SHOP = /* glsl */ `
vec2 q = vPart.xy;
float shade = 0.2 + 0.5 * smoothstep(0.5, 3.0, q.y);
vec2 shelf = vec2(q.x * 3.4, q.y * 1.9);
vec2 id = floor(shelf);
float n = fract(sin(dot(id + floor(vColor.r * 37.0), vec2(12.9, 78.2))) * 43758.5);
vec2 f = fract(shelf);
float goods = step(0.16, f.x) * step(f.x, 0.5 + 0.4 * n) * step(0.1, f.y) * step(f.y, 0.35 + 0.5 * n) * step(q.y, 2.5) * step(0.25, n);
shade *= 1.0 - 0.6 * goods;
shade *= 1.0 - 0.7 * step(f.y, 0.07) * step(q.y, 2.6);
shade += 1.3 * smoothstep(0.1, 0.0, abs(q.y - 2.82)) * step(0.3, fract(q.x * 0.6));`;
/** Parts finished rougher than 2 shine in the instance colour. Everything else keeps its own. */
function glowMaterial(power: number, inside = 'float shade = 1.0;'): THREE.MeshStandardMaterial {
  const m = finishMaterial('glow');
  const base = m.onBeforeCompile;
  m.onBeforeCompile = (s, r) => {
    base(s, r);
    s.uniforms.glowPower = { value: power };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vPart;')
      .replace('#include <color_vertex>', '#include <color_vertex>\nvPart = position; if (finish.x < 2.0) vColor.rgb = color.rgb;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float glowPower; varying vec3 vPart;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\nif (vFinish.x > 2.0) {\n${inside}\ntotalEmissiveRadiance += vColor.rgb * glowPower * shade;\n}`);

  };
  m.customProgramCacheKey = () => `glow-${inside.length}`;
  return m;
}

const NEON: [string, string, string][] = [
  ['NOODLES', '#ff3b6b', '#190512'], ['HOTEL', '#35e0ff', '#04121a'], ['ARCADE', '#ffd23b', '#1a1203'], ['KARAOKE', '#ff5be0', '#170316'],
  ['RECORDS', '#8dff4a', '#0a1604'], ['CAFE 24H', '#ff8a3b', '#1a0b03'], ['TAILOR', '#b48bff', '#0d0620'], ['NORTHROSC', '#ffffff', '#c01458'],
];
/** Upright signs side by side in one picture, one column each. */
function neonTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128 * NEON.length;
  c.height = 768;
  const g = c.getContext('2d')!;
  NEON.forEach(([text, ink, back], i) => {
    g.save();
    g.translate(i * 128, 0);
    g.fillStyle = back;
    g.fillRect(0, 0, 128, 768);
    g.strokeStyle = ink;
    g.lineWidth = 7;
    g.strokeRect(11, 11, 106, 746);
    g.fillStyle = ink;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const step = 690 / text.length;
    g.font = `800 ${Math.min(92, step * 1.02)}px "Bricolage Grotesque Variable", system-ui, sans-serif`;
    [...text].forEach((ch, k) => g.fillText(ch, 64, 42 + step * (k + 0.5)));
    g.restore();
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export interface World {
  root: THREE.Group;
  lods: InstancedLod[];
  /** Everything scattered or repeated, for the debug panel. */
  scenery: THREE.Group;
  mirrorOn: { value: number };
  excite(amount: number): void;
  textures: THREE.Texture[];
}

export function buildWorld(course: Course, theme: Theme, maps: Maps, pipeline: Pipeline): World {
  const { id } = course.def;
  const root = new THREE.Group();
  const scenery = new THREE.Group();
  const mirrorOn = { value: 1 };
  const lods: InstancedLod[] = [];
  const rng = createRng(course.def.seed + 500);
  const { time } = pipeline.shared;
  const { nearest, inside } = loopFinder(course);
  const clearance = (x: number, z: number) => nearest(x, z).d - course.wall;
  const add = (places: Placement[], o: LodOptions) => {
    if (!places.length) return;
    const l = new InstancedLod(places, o);
    lods.push(l);
    scenery.add(l.group);
  };
  const solid = (g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D = scenery) => {
    const mesh = new THREE.Mesh(g, m);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.layers.enable(MIRROR);
    parent.add(mesh);
    return mesh;
  };

  const noise = createNoise2(course.def.seed + 100);
  const height = (x: number, z: number) => {
    const { d, k } = nearest(x, z);
    const base = course.y[k]! - 0.3 - Math.abs(course.slope(k)) * 5;
    const gap = d - course.wall;
    if (id === 'neon') return base;
    if (id === 'lagoon') return inside(x, z) ? lerp(base, -4, smoothstep(1.9, 3.6, gap)) : base;
    const n = fbm(noise, x * 0.008, z * 0.008, 4);
    const far = smoothstep(180, 620, Math.hypot(x, z)) * 120 * (0.5 + 0.9 * Math.abs(fbm(noise, x * 0.0024 + 9, z * 0.0024, 5)));
    return lerp(base, (inside(x, z) ? 4 : 11) + n * 16 + far, smoothstep(4, 48, gap));
  };
  const street = createStreet(course, theme, maps, pipeline, mirrorOn);
  root.add(street, createTerrain(height, maps[theme.ground], theme.tint, theme.stone), scenery);
  if (theme.water !== null) root.add(createWater(pipeline, mirrorOn, { colour: theme.water, rain: false, y: -0.6 }));

  // The wall both sides of the street, in a different build for each place.
  const walls: Placement[] = [];
  const blocks = Math.round(course.length / 2.5);
  for (const side of [-1, 1]) for (let i = 0; i < blocks; i++) {
    const a = course.at((i / blocks) * FRAMES, side * (course.wall + 0.18));
    const b = course.at(((i + 1) / blocks) * FRAMES, side * (course.wall + 0.18));
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const tight = Math.abs(course.bendAt((i / blocks) * FRAMES)) > 0.017;
    const colour = id === 'neon' ? (tight ? (i % 2 ? 0xf4246f : 0xf4f4f8) : 0x8a8ca6) : id === 'maple' ? 0xe6e8ee : 0xe8d8c4;
    // Local +x faces the road. The shear follows the hill and keeps the posts upright.
    const turn = Math.atan2(b.x - a.x, b.z - a.z) + (side > 0 ? 0 : Math.PI);
    const shear = new THREE.Matrix4();
    shear.elements[9] = side * (b.y - a.y);
    walls.push({ matrix: place((a.x + b.x) / 2, (a.y + b.y) / 2 + 0.06, (a.z + b.z) / 2, turn, 1, 1, len + 0.02).multiply(shear), colour: new THREE.Color(colour) });
  }
  const wallShape = id === 'neon' ? barrierGeometry : id === 'maple' ? railGeometry : balustradeGeometry;
  add(walls, { geometry: trio(wallShape), material: id === 'neon' ? new THREE.MeshStandardMaterial({ ...pbrParams(maps.concrete) }) : finishMaterial('plain'), near: 18, far: 55, reach: 330, mirror: true });

  // Flags at both ends of every clip zone, spectators across the road facing it.
  const flags: Placement[] = [];
  const fans: Placement[] = [];
  const shirts = [0xf43f8e, 0x22d3ee, 0xfacc15, 0xa3e635, 0xf4f4f8, 0x7c3aed, 0xfb923c];
  for (const z of course.zones) {
    for (const k of [-1, 1]) {
      const p = course.at(z.s + (k * ZONE.half) / course.step, z.side * (course.wall + 0.55));
      flags.push({ matrix: place(p.x, p.y, p.z, p.heading + (z.side > 0 ? Math.PI : 0)), colour: new THREE.Color(k > 0 ? 0x18c4f8 : 0xf4246f) });
    }
    for (let i = 0; i < 46; i++) {
      const p = course.at(z.s + rng.range(-17, 17) / course.step, -z.side * (course.wall + rng.range(0.75, 1.9)));
      fans.push({ matrix: place(p.x, height(p.x, p.z) + 0.22, p.z, p.heading + (z.side * Math.PI) / 2 + rng.range(-0.4, 0.4), rng.range(0.9, 1.08)), colour: new THREE.Color(rng.pick(shirts)).multiplyScalar(rng.range(0.6, 1)) });
    }
  }
  const excite = { value: 0.25 };
  add(flags, { geometry: trio(flagGeometry), material: glowMaterial(id === 'neon' ? 1.1 : 0.12), near: 20, far: 60, reach: 220, mirror: true });
  add(fans, { geometry: trio(fanGeometry), material: crowdMaterial(time, excite), near: 16, far: 40, reach: 170 });

  // Street lamps.
  const { spacing, colour } = theme.lamps;
  const posts: Placement[] = [];
  for (let i = 0; i * spacing < course.length - spacing * 0.5; i++) {
    const side = i % 2 ? -1 : 1;
    const p = course.at(((i + 0.5) * spacing) / course.step, side * (course.wall + 0.75));
    posts.push({ matrix: place(p.x, p.y, p.z, p.heading + (side > 0 ? 0 : Math.PI)) });
  }
  add(posts, { geometry: trio(lampGeometry), material: lampMaterial(colour), near: 30, far: 90, reach: 360, mirror: true, castShadow: false });

  // Start banner across the road.
  const textures = [...(street.userData.extra as THREE.Texture[])];
  const steel = finishMaterial('plain');
  const span = course.wall + 0.7;
  const start = new THREE.Group();
  const s0 = course.at(1);
  start.position.set(s0.x, s0.y, s0.z);
  start.rotation.y = s0.heading;
  const tube = (g: THREE.BufferGeometry) => finish(g, 0x23203f, 0.35, 0.7);
  solid(mergeGeometries([...[-span, span].map((x) => tube(new THREE.CylinderGeometry(0.16, 0.2, 7, 20).translate(x, 3.5, 0))), tube(new THREE.CylinderGeometry(0.1, 0.1, span * 2, 16).rotateZ(Math.PI / 2).translate(0, 6.8, 0)), tube(new THREE.CylinderGeometry(0.1, 0.1, span * 2, 16).rotateZ(Math.PI / 2).translate(0, 5.6, 0))])!, steel, start);
  const canvas = document.createElement('canvas');
  canvas.width = 1024; canvas.height = 96;
  const pen = canvas.getContext('2d')!;
  pen.fillStyle = '#14122e'; pen.fillRect(0, 0, 1024, 96);
  for (let i = 0; i < 64; i++) { pen.fillStyle = i % 2 ? '#f43f8e' : '#22d3ee'; pen.fillRect(i * 16, 0, 16, 7); pen.fillRect(i * 16, 89, 16, 7); }
  pen.fillStyle = '#ffffff'; pen.font = '800 62px "Bricolage Grotesque Variable", system-ui, sans-serif'; pen.textAlign = 'center'; pen.textBaseline = 'middle';
  pen.fillText('NORTHROSC STREET DRIFT', 512, 51, 960);
  const banner = new THREE.CanvasTexture(canvas);
  banner.colorSpace = THREE.SRGBColorSpace;
  textures.push(banner);
  const cloth = new THREE.MeshStandardMaterial({ map: banner, emissiveMap: banner, emissive: 0xffffff, emissiveIntensity: Math.max(0.12, theme.signs * 0.5), roughness: 0.7 });
  solid(mergeGeometries([new THREE.PlaneGeometry(13, 1.2).rotateY(Math.PI).translate(0, 6.2, -0.13), new THREE.PlaneGeometry(13, 1.2).translate(0, 6.2, 0.13)])!, cloth, start);
  root.add(start);

  // Buildings shoulder to shoulder along the street.
  const taken: { x: number; z: number; r: number }[] = [];
  const fits = (x: number, z: number, turn: number, w: number, d: number, gap: number) => {
    const r = Math.min(w, d) * 0.5;
    if (taken.some((t) => Math.hypot(t.x - x, t.z - z) < t.r + r)) return false;
    for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1], [0, -1]] as const) {
      const cx = x + (Math.cos(turn) * a * w + Math.sin(turn) * b * d) / 2;
      const cz = z + (-Math.sin(turn) * a * w + Math.cos(turn) * b * d) / 2;
      if (clearance(cx, cz) < gap) return false;
    }
    taken.push({ x, z, r: Math.max(w, d) * 0.5 });
    return true;
  };
  /** Walks along one side. `make` gets each spot, with local -z facing the road. */
  const row = (side: number, size: () => { w: number; d: number }, gap: number, make: (x: number, z: number, turn: number, w: number, d: number) => void) => {
    let along = 6;
    while (along < course.length - 6) {
      const { w, d } = size();
      const p = course.at((along + w / 2) / course.step, side * (course.wall + gap + d / 2));
      const turn = p.heading - (side * Math.PI) / 2;
      const ok = fits(p.x, p.z, turn, w, d, gap - 0.9);
      if (ok) make(p.x, p.z, turn, w, d);
      along += ok ? w + 0.4 : 3;
    }
  };

  if (id === 'neon') {
    const towers: Placement[] = [];
    const shops: Placement[] = [];
    const vending: Placement[] = [];
    const signs: THREE.BufferGeometry[] = [];
    const backs: THREE.BufferGeometry[] = [];
    const lights = [0xffd9a0, 0xff9ad0, 0x9ae8ff, 0xfff0c8, 0xffb070];
    for (const side of [1, -1]) row(side, () => ({ w: rng.range(9, 17), d: rng.range(10, 16) }), 2.6, (x, z, turn, w, d) => {
      const h = rng.range(9, 30);
      towers.push({ matrix: place(x, height(x, z) - 0.2, z, turn, w, h, d), colour: new THREE.Color().setHSL(rng.range(0.6, 0.92), 0.16, rng.range(0.24, 0.46)) });
      const front = place(x, height(x, z) + 0.2, z, turn).multiply(place(0, 0, -d / 2 - 0.32));
      const wide = Math.min(1.5, (w - 0.6) / 8);
      shops.push({ matrix: front.clone().multiply(new THREE.Matrix4().makeScale(wide, 1, 1)), colour: new THREE.Color(rng.pick(lights)).multiplyScalar(rng.range(0.5, 1)) });
      const spot = front.clone().multiply(place(rng.range(-w / 2 + 1, w / 2 - 1), 0, -1.1, rng.range(-0.05, 0.05)));
      const free = fans.every((f) => Math.hypot(f.matrix.elements[12]! - spot.elements[12]!, f.matrix.elements[14]! - spot.elements[14]!) > 1.2);
      if (free && rng.next() < 0.6) vending.push({ matrix: spot, colour: new THREE.Color(0xbfe6ff) });
      // Signs stand out from the wall, so they are read along the street.
      const n = rng.int(1, 2);
      for (let i = 0; i < n; i++) {
        const col = rng.int(0, NEON.length - 1);
        const tall = rng.range(4, Math.min(8, h - 5));
        const m = front.clone().multiply(place((i ? 1 : -1) * (w / 2 - 1), 4.4 + tall / 2, -0.85));
        for (const face of [1, -1]) {
          const g = new THREE.PlaneGeometry(1.25, tall);
          const uv = g.getAttribute('uv');
          for (let v = 0; v < uv.count; v++) uv.setX(v, (col + uv.getX(v)) / NEON.length);
          signs.push(g.rotateY((face * Math.PI) / 2).translate(face * 0.11, 0, 0).applyMatrix4(m));
        }
        backs.push(finish(new RoundedBoxGeometry(0.2, tall + 0.16, 1.4, 1, 0.05).applyMatrix4(m), 0x121019, 0.5, 0.4));
      }
    });
    // Taller blocks behind the first row.
    for (let i = 0; i < 1600 && towers.length < 260; i++) {
      const x = rng.range(-420, 420);
      const z = rng.range(-400, 400);
      const gap = clearance(x, z);
      const w = rng.range(14, 24);
      if (gap < 24 || (inside(x, z) && gap < 28) || !fits(x, z, 0, w, w, 20)) continue;
      towers.push({ matrix: place(x, -0.5, z, rng.pick([0, 0.2, 0.7]), w, rng.range(24, 50) + smoothstep(40, 200, gap) * rng.range(10, 80), w), colour: new THREE.Color().setHSL(rng.range(0.6, 0.85), 0.14, rng.range(0.24, 0.45)) });
    }
    add(towers, { geometry: trio(buildingGeometry), material: facadeMaterial(maps.concrete), near: 45, far: 150, mirror: true });
    add(shops, { geometry: trio(shopGeometry), material: glowMaterial(1.7, SHOP), near: 32, far: 90, reach: 260, mirror: true });
    add(vending, { geometry: trio(vendingGeometry), material: glowMaterial(2.4), near: 24, far: 60, reach: 180, mirror: true });
    const picture = neonTexture();
    textures.push(picture);
    solid(mergeGeometries(signs)!, new THREE.MeshStandardMaterial({ map: picture, emissiveMap: picture, emissive: 0xffffff, emissiveIntensity: theme.signs, roughness: 0.4 })).castShadow = false;
    solid(mergeGeometries(backs)!, steel);
  }

  if (id === 'lagoon') {
    const houses: Placement[] = [];
    const plaster = [0xe8a06a, 0xf0c890, 0xd8705a, 0xf2ddb8, 0xe6b8a0, 0xb8cbb8, 0xd9988a];
    const put = (x: number, z: number, turn: number, w: number, d: number) => houses.push({ matrix: place(x, height(x, z) - 0.2, z, turn, w, rng.pick([6.6, 9.6, 9.6, 12.7]), d), colour: new THREE.Color(rng.pick(plaster)).multiplyScalar(rng.range(0.8, 1)) });
    // The outside of the loop is town. The inside is open water.
    const outer = inside(course.at(0, course.wall + 8).x, course.at(0, course.wall + 8).z) ? -1 : 1;
    row(outer, () => ({ w: rng.range(8, 14), d: rng.range(8, 12) }), 3.2, put);
    for (let i = 0; i < 2600 && houses.length < 330; i++) {
      const a = rng.range(0, Math.PI * 2);
      const r = rng.range(90, 330);
      const [x, z] = [Math.cos(a) * r * 1.2, Math.sin(a) * r];
      const gap = clearance(x, z);
      const w = rng.range(9, 15);
      if (inside(x, z) || gap < 17 || !fits(x, z, 0, w, 11, 14)) continue;
      put(x, z, rng.range(-0.3, 0.3) + (rng.next() < 0.5 ? Math.PI / 2 : 0), w, 11);
    }
    add(houses, { geometry: trio(houseGeometry), material: houseMaterial(), near: 34, far: 110, mirror: true });
    // Boats and mooring poles in the lagoon.
    const boats: Placement[] = [];
    const poles: Placement[] = [];
    const paint = [0xf4f0e6, 0x2a6f97, 0xc8402e, 0x2f8f6a, 0xe8b040];
    for (let i = 0; i < 900 && boats.length < 46; i++) {
      const p = course.at(rng.range(0, FRAMES), -outer * (course.wall + rng.range(10.5, 24)));
      if (!inside(p.x, p.z) || clearance(p.x, p.z) < 10 || boats.some((b) => Math.hypot(b.matrix.elements[12]! - p.x, b.matrix.elements[14]! - p.z) < 6)) continue;
      boats.push({ matrix: place(p.x, -0.62, p.z, p.heading + rng.range(-0.4, 0.4), rng.range(0.9, 1.35)), colour: new THREE.Color(rng.pick(paint)) });
      poles.push({ matrix: place(p.x + Math.sin(p.heading) * 4.4, -2, p.z + Math.cos(p.heading) * 4.4), colour: new THREE.Color(0xffffff) });
    }
    add(boats, { geometry: trio(boatGeometry), material: boatMaterial(), near: 30, far: 80, reach: 260, mirror: true });
    add(poles, { geometry: trio((l) => mergeGeometries([finish(new THREE.CylinderGeometry(0.1, 0.12, 4.6, [14, 8, 5][l]).translate(0, 2.3, 0), 0x3a5f8a, 0.7, 0), finish(new THREE.SphereGeometry(0.15, [14, 8, 5][l], [10, 6, 4][l]).translate(0, 4.7, 0), 0xe8b040, 0.4, 0.3)])!), material: finishMaterial('plain'), near: 30, far: 80, reach: 220, mirror: true });
    // The island stands where the water is widest.
    let best = { x: 0, z: 0, gap: 0 };
    for (let x = -160; x <= 160; x += 8) for (let z = -140; z <= 140; z += 8) if (inside(x, z)) { const gap = clearance(x, z); if (gap > best.gap) best = { x, z, gap }; }
    if (best.gap > 34) solid(towerGeometry().translate(best.x, 0, best.z), steel);
  }

  if (id === 'maple') {
    for (const [kind, want] of [['broad', 1250], ['pine', 420]] as const) {
      const spots: Placement[] = [];
      const grove = createNoise2(course.def.seed + (kind === 'pine' ? 300 : 200));
      for (let i = 0; i < want * 9 && spots.length < want; i++) {
        const a = rng.range(0, Math.PI * 2);
        const r = 30 + rng.next() ** 0.75 * 380;
        const [x, z] = [Math.cos(a) * r * 1.15, Math.sin(a) * r];
        const gap = clearance(x, z);
        if (gap < 3.4 || grove(x * 0.016, z * 0.016) < (gap < 30 ? -0.35 : -0.05) || (kind === 'pine' && gap < 14)) continue;
        const size = rng.range(0.75, 1.3) * (kind === 'pine' ? 1.35 : 1);
        const c = kind === 'pine' ? new THREE.Color().setHSL(rng.range(0.3, 0.4), 0.3, rng.range(0.12, 0.2)) : new THREE.Color().setHSL(rng.pick([rng.range(0.0, 0.03), rng.range(0.04, 0.08), rng.range(0.09, 0.12)]), 0.82, rng.range(0.32, 0.46));
        spots.push({ matrix: place(x, height(x, z) - 0.15, z, rng.range(0, 6.28), size, size * rng.range(0.9, 1.2)), colour: c });
      }
      const built = ([0, 1, 2] as const).map((l) => tree(l, kind, rng.fork(kind)));
      add(spots, { geometry: built.map((t) => t.crown) as Trio, material: crownMaterial(maps.leaves, kind, time), near: 28, far: 80, mirror: true });
      add(spots.map((s) => ({ matrix: s.matrix })), { geometry: built.map((t) => t.trunk) as Trio, material: new THREE.MeshStandardMaterial({ ...pbrParams(maps.bark), metalness: 0 }), near: 28, far: 80, reach: 180 });
    }
    const rocks: Placement[] = [];
    for (let i = 0; i < 1800 && rocks.length < 260; i++) {
      const p = course.at(rng.range(0, FRAMES), rng.pick([-1, 1]) * (course.wall + rng.range(2.4, 26)));
      if (clearance(p.x, p.z) < 2) continue;
      const s = rng.range(0.3, 1.3);
      rocks.push({ matrix: place(p.x, height(p.x, p.z) - s * 0.15, p.z, rng.range(0, 6), s, s * rng.range(0.55, 0.95), s * rng.range(0.8, 1.3)), colour: new THREE.Color(0xffffff).multiplyScalar(rng.range(0.5, 0.85)) });
    }
    add(rocks, { geometry: trio(boulder), material: new THREE.MeshStandardMaterial({ ...pbrParams(maps.concrete), metalness: 0 }), near: 20, far: 60, reach: 200, mirror: true });
    const gates = [0.22, 0.45, 0.7, 0.88].map((k) => { const p = course.at(k * FRAMES); return gateGeometry(course.wall + 0.9).applyMatrix4(place(p.x, p.y, p.z, p.heading)); });
    solid(mergeGeometries(gates)!, steel);
  }

  // Strings of lanterns over the street.
  {
    const lanterns: Placement[] = [];
    const cords: THREE.BufferGeometry[] = [];
    const tones = id === 'neon' ? [0xff4a30, 0xff8a3a] : id === 'maple' ? [0xffb060] : [0xffd890, 0xffa870, 0xfff0c0];
    for (let k = 0; k < Math.floor(course.length / 52); k++) {
      const s = ((k + 0.72) * 52) / course.step;
      const [a, b] = [course.at(s, -(course.wall + 0.8)), course.at(s, course.wall + 0.8)];
      const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(a.x, a.y + 7.6, a.z), new THREE.Vector3((a.x + b.x) / 2, a.y + 5.4, (a.z + b.z) / 2), new THREE.Vector3(b.x, b.y + 7.6, b.z));
      cords.push(finish(new THREE.TubeGeometry(curve, 24, 0.02, 5), 0x14121c, 0.8, 0));
      for (const p of [a, b]) cords.push(finish(new THREE.CylinderGeometry(0.06, 0.09, 7.7, 12).translate(p.x, p.y + 3.85, p.z), 0x2a2836, 0.6, 0.3));
      for (let i = 1; i < 10; i++) { const p = curve.getPoint(i / 10); lanterns.push({ matrix: place(p.x, p.y - 0.4, p.z), colour: new THREE.Color(rng.pick(tones)) }); }
    }
    solid(mergeGeometries(cords)!, steel);
    add(lanterns, { geometry: trio(lanternGeometry), material: glowMaterial(id === 'neon' ? 3 : 1.3), near: 16, far: 50, reach: 260, mirror: true, castShadow: false });
  }

  return { root, lods, scenery, mirrorOn, textures, excite(k) { excite.value = k; } };
}

/** Painted hulls take the instance colour, timber does not. */
function boatMaterial(): THREE.MeshStandardMaterial {
  const m = finishMaterial('boat');
  const base = m.onBeforeCompile;
  m.onBeforeCompile = (s, r) => {
    base(s, r);
    s.vertexShader = s.vertexShader.replace('#include <color_vertex>', '#include <color_vertex>\nif (color.b < 0.99) vColor.rgb = color.rgb;');
  };
  return m;
}
