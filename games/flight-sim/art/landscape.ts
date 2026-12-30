import * as THREE from 'three';
import { patch } from '@/render3d/patch';
import { MIRROR, type Pipeline } from '@/render3d/pipeline';
import { MIRROR_GLSL, mirrorUniforms } from '@/render3d/sky';
import { pbrParams, type PbrMaps } from '@/render3d/textures';
import { clamp, smoothstep } from '@/sdk/math';
import { createNoise2, fbm } from '@/sdk/noise';
import { CELLS, type Mission } from '../play/missions';
import type { Theme } from './themes';

const CHUNKS = 16;
const SPAN = CELLS / CHUNKS;
const ROW = CELLS + 1;
/** Map cells per mesh cell, and how near the camera each step is used. */
const STRIDES = [1, 2, 4, 8] as const;
const REACH = [820, 2300, 5200, Infinity] as const;

/** How wooded each place is, 0..1. The trees and the ground colour both read this. */
export function woods(mission: Mission, theme: Theme): (x: number, z: number) => number {
  const n = createNoise2(mission.def.seed + 60);
  return (x, z) => {
    const h = mission.height(x, z);
    if (h < 4 || h > theme.trees.top) return 0;
    let k = smoothstep(-0.12, 0.16, fbm(n, x * 0.0021, z * 0.0021, 3)) * smoothstep(0.75, 0.45, mission.slope(x, z)) * smoothstep(4, 14, h) * smoothstep(theme.trees.top, theme.trees.top * 0.75, h);
    for (const r of mission.strips) {
      const dx = x - r.x;
      const dz = z - r.z;
      const along = Math.abs(dx * Math.sin(r.heading) + dz * Math.cos(r.heading));
      const across = Math.abs(-dx * Math.cos(r.heading) + dz * Math.sin(r.heading));
      // Clear ground beside the runway and under the approach.
      const reach = r.length / 2 + (r.flat > 100 ? 2200 : 700);
      if (across < r.flat + 55 && along < reach) k *= smoothstep(r.flat, r.flat + 55, across + Math.max(0, along - reach + 350) * (r.flat / 375));
    }
    return k;
  };
}

export class Landscape {
  readonly root = new THREE.Group();
  readonly textures: THREE.Texture[] = [];
  private readonly chunks: { x: number; z: number; low: number; high: number; built: (THREE.Mesh | null)[]; mirror: THREE.Mesh; i: number; j: number; shown: number }[] = [];
  private readonly index: THREE.BufferAttribute[];
  private readonly material: THREE.MeshStandardMaterial;
  finest = false;
  private shaded = true;

  /** Coarser maps keep each level of detail for longer. */
  private readonly grain: number;

  constructor(private readonly mission: Mission, theme: Theme, maps: { grass: PbrMaps; rock: PbrMaps }, pipeline: Pipeline, mirrorOn: { value: number }) {
    const { size: SIZE, cell: CELL } = mission;
    this.grain = CELL / 12.5;
    this.index = STRIDES.map((s) => this.weave(SPAN / s));
    const cover = this.coverMap(theme);
    const depth = new Uint16Array(mission.map.length);
    for (let i = 0; i < depth.length; i++) depth[i] = THREE.DataUtils.toHalfFloat(mission.map[i]!);
    const heights = new THREE.DataTexture(depth, ROW, ROW, THREE.RedFormat, THREE.HalfFloatType);
    heights.minFilter = heights.magFilter = THREE.LinearFilter;
    heights.needsUpdate = true;
    this.textures.push(cover, heights);
    const col = (hex: number) => ({ value: new THREE.Color(hex) });
    this.material = patch(new THREE.MeshStandardMaterial({ ...pbrParams(maps.grass), metalness: 0 }), {
      key: `landscape-${SIZE}`,
      uniforms: {
        tCover: { value: cover }, tRock: { value: maps.rock.map }, tRockN: { value: maps.rock.normalMap }, clock: pipeline.shared.time,
        low: col(theme.land.low), high: col(theme.land.high), rock: col(theme.land.rock), sand: col(theme.land.sand), snowLine: { value: theme.land.snowLine },
        shade: { value: theme.night > 0.5 ? 0.15 : 0.42 }, dry: { value: theme.farms === 0 && !theme.snow ? 1 : 0 },
      },
      vertexHead: 'varying vec3 vWorld; varying vec3 vUp;',
      vertex: { begin_vertex: 'vWorld = position; vUp = normal;' },
      fragmentHead: /* glsl */ `
varying vec3 vWorld; varying vec3 vUp;
uniform sampler2D tCover, tRock, tRockN; uniform vec3 low, high, rock, sand; uniform float snowLine, clock, shade, dry;
float stony, snowy;
float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
float fb(vec2 p) { return vn(p) * 0.5 + vn(p * 2.1 + 7.0) * 0.25 + vn(p * 4.3 + 3.0) * 0.125 + vn(p * 8.7) * 0.0625; }`,
      fragment: {
        map_fragment: /* glsl */ `
vec3 up = normalize(vUp);
float dist = length(cameraPosition - vWorld);
float near = smoothstep(420.0, 60.0, dist);
vec4 cover = texture2D(tCover, vWorld.xz / ${SIZE.toFixed(1)} + 0.5);
float broad = fb(vWorld.xz * 0.006), fine = fb(vWorld.xz * 0.045);
float detail = texture2D(map, vMapUv).g;
float mid = texture2D(map, vMapUv * 0.17).g;
vec3 meadow = mix(low, high, clamp(broad * 1.5 - 0.1 + vWorld.y * 0.0012, 0.0, 1.0));
meadow *= mix(1.0, 0.45 + 1.15 * detail, near) * (0.5 + 1.0 * mid) * (0.62 + 0.8 * fine);
// Dry patches and darker hollows break up the green.
meadow = mix(meadow, meadow * vec3(1.45, 1.16, 0.74), smoothstep(0.42, 0.72, vn(vWorld.xz * 0.0125) * 0.6 + broad * 0.5));
meadow *= 0.8 + 0.4 * vn(vWorld.xz * 0.02 + 40.0);
// Desert: wind-combed sand, paler on the crests, with gravel in the hollows.
float comb = sin(dot(vWorld.xz, vec2(0.16, 0.09)) + broad * 22.0 + vn(vWorld.xz * 0.03) * 6.0) * 0.5 + 0.5;
vec3 dune = mix(low, sand, smoothstep(0.3, 0.75, broad + 0.35 * vn(vWorld.xz * 0.004))) * (0.8 + 0.22 * mid) * (0.92 + 0.12 * comb * smoothstep(2200.0, 200.0, dist)) * mix(1.0, 0.86 + 0.28 * detail, near);
dune = mix(dune, high * 0.85, smoothstep(0.6, 0.8, vn(vWorld.xz * 0.0024 + 9.0)) * 0.5);
meadow = mix(meadow, dune, dry);
// Woods read as dark, lumpy ground once single trees are too small to draw.
float lumps = vn(vWorld.xz * 0.11) * 0.6 + vn(vWorld.xz * 0.27) * 0.4;
meadow = mix(meadow, high * vec3(0.3, 0.42, 0.26) * (0.35 + 1.1 * lumps), cover.r * 0.86 * (1.0 - 0.6 * dry));
// Farmland: fields of slightly different colours near the towns.
vec2 field = floor(vec2(vWorld.x * 0.8 + vWorld.z * 0.6, vWorld.z * 0.8 - vWorld.x * 0.6) / vec2(95.0, 62.0));
vec2 inField = abs(fract(vec2(vWorld.x * 0.8 + vWorld.z * 0.6, vWorld.z * 0.8 - vWorld.x * 0.6) / vec2(95.0, 62.0)) - 0.5);
float crop = h21(field);
vec3 farm = mix(low * 1.15, mix(vec3(0.72, 0.6, 0.27), vec3(0.32, 0.4, 0.14), step(0.5, crop)), 0.6) * (0.75 + 0.5 * crop) * (0.75 + 0.5 * mid);
farm *= 0.6 + 0.4 * smoothstep(0.5, 0.47, max(inField.x, inField.y));
meadow = mix(meadow, farm, cover.g);
float steep = 1.0 - up.y;
stony = smoothstep(0.16, 0.32, steep + (fine - 0.45) * 0.16 + (broad - 0.45) * 0.1);
vec2 wall = abs(up.x) > abs(up.z) ? vWorld.zy : vWorld.xy;
vec3 cliff = rock * (0.45 + 0.9 * texture2D(tRock, wall / 26.0).g) * (0.6 + 0.75 * texture2D(tRock, wall / 143.0).r);
// Tilted layers in the stone.
float layer = vWorld.y * 0.045 + broad * 11.0 + fine * 2.2 + dot(vWorld.xz, vec2(0.0021, -0.0016));
cliff *= 0.86 + 0.2 * vn(vec2(layer, broad * 6.0)) + 0.1 * vn(vec2(layer * 3.7, fine * 9.0));
vec3 ground = mix(meadow, cliff, stony);
float beach = smoothstep(5.2, 2.6, vWorld.y + (fine - 0.4) * 4.0) * (1.0 - stony);
ground = mix(ground, sand * (0.8 + 0.3 * detail) * mix(0.62, 1.0, smoothstep(0.1, 1.4, vWorld.y)), beach);
snowy = smoothstep(-70.0, 90.0, vWorld.y - snowLine + (broad - 0.45) * 330.0 + up.y * 90.0 - 60.0) * smoothstep(0.52, 0.3, steep + (fine - 0.4) * 0.2);
ground = mix(ground, vec3(0.86, 0.9, 0.98) * (0.86 + 0.2 * detail), snowy);
// Shadows of drifting clouds.
float cloud = smoothstep(0.5, 0.66, vn(vWorld.xz * 0.00125 + clock * 0.006) * 0.65 + vn(vWorld.xz * 0.0037 + clock * 0.009) * 0.35);
diffuseColor.rgb = ground * (1.0 - shade * cloud);`,
        roughnessmap_fragment: 'roughnessFactor = mix(0.94, 0.8, stony); roughnessFactor = mix(roughnessFactor, 0.55, snowy);',
        metalnessmap_fragment: 'metalnessFactor = 0.0;',
        '=normal_fragment_maps': /* glsl */ `
vec3 mapN = texture2D(normalMap, vNormalMapUv).xyz * 2.0 - 1.0;
vec3 rockN = texture2D(tRockN, wall / 26.0).xyz * 2.0 - 1.0;
mapN = mix(mapN * vec3(near, near, 1.0), rockN * vec3(1.6, 1.6, 1.0), stony * smoothstep(2600.0, 300.0, dist));
mapN.xy *= normalScale * (1.0 - 0.7 * snowy);
normal = normalize(tbn * mapN);`,
      },
    });
    for (let j = 0; j < CHUNKS; j++) for (let i = 0; i < CHUNKS; i++) {
      let low = Infinity;
      let high = -Infinity;
      for (let b = 0; b <= SPAN; b += 4) for (let a = 0; a <= SPAN; a += 4) {
        const h = mission.map[(j * SPAN + b) * ROW + i * SPAN + a]!;
        low = Math.min(low, h);
        high = Math.max(high, h);
      }
      // Open sea floor is hidden by the water.
      if (high < -8) continue;
      const mirror = this.mesh(i, j, 2);
      mirror.layers.set(MIRROR);
      mirror.castShadow = false;
      this.root.add(mirror);
      this.chunks.push({ i, j, x: (i + 0.5) * SPAN * CELL - SIZE / 2, z: (j + 0.5) * SPAN * CELL - SIZE / 2, low, high, built: [null, null, null, null], mirror, shown: -1 });
    }
    this.root.add(this.sea(theme, pipeline, mirrorOn, heights));
  }

  private weave(n: number): THREE.BufferAttribute {
    const out: number[] = [];
    const at = (a: number, b: number) => b * (n + 1) + a;
    for (let b = 0; b < n; b++) for (let a = 0; a < n; a++) {
      // Alternating diagonals avoid long parallel creases.
      const [p, q, r, s] = [at(a, b), at(a + 1, b), at(a, b + 1), at(a + 1, b + 1)];
      if ((a + b) % 2) out.push(p, r, q, q, r, s);
      else out.push(p, r, s, p, s, q);
    }
    // Skirts hang from all four edges and hide gaps between detail levels.
    const base = (n + 1) ** 2;
    const edge = [
      Array.from({ length: n + 1 }, (_, k) => at(n - k, 0)), Array.from({ length: n + 1 }, (_, k) => at(k, n)),
      Array.from({ length: n + 1 }, (_, k) => at(0, k)), Array.from({ length: n + 1 }, (_, k) => at(n, n - k)),
    ];
    edge.forEach((line, e) => { for (let k = 0; k < n; k++) { const s = base + e * (n + 1) + k; out.push(line[k]!, s, line[k + 1]!, line[k + 1]!, s, s + 1); } });
    return new THREE.BufferAttribute(new Uint16Array(out), 1);
  }

  private mesh(ci: number, cj: number, level: number): THREE.Mesh {
    const stride = STRIDES[level]!;
    const n = SPAN / stride;
    const { map, size: SIZE, cell: CELL } = this.mission;
    const count = (n + 1) ** 2 + 4 * (n + 1);
    const pos = new Float32Array(count * 3);
    const nor = new Float32Array(count * 3);
    const uv = new Float32Array(count * 2);
    const read = (i: number, j: number) => map[clamp(j, 0, CELLS) * ROW + clamp(i, 0, CELLS)]!;
    const put = (k: number, i: number, j: number, drop: number) => {
      const x = i * CELL - SIZE / 2;
      const z = j * CELL - SIZE / 2;
      pos[k * 3] = x; pos[k * 3 + 1] = read(i, j) - drop; pos[k * 3 + 2] = z;
      const nx = (read(i - 1, j) - read(i + 1, j)) / (2 * CELL);
      const nz = (read(i, j - 1) - read(i, j + 1)) / (2 * CELL);
      const l = 1 / Math.hypot(nx, 1, nz);
      nor[k * 3] = nx * l; nor[k * 3 + 1] = l; nor[k * 3 + 2] = nz * l;
      uv[k * 2] = x / 9; uv[k * 2 + 1] = z / 9;
    };
    const [i0, j0] = [ci * SPAN, cj * SPAN];
    let k = 0;
    for (let b = 0; b <= n; b++) for (let a = 0; a <= n; a++) put(k++, i0 + a * stride, j0 + b * stride, 0);
    const drop = 10 * stride * this.grain;
    for (let a = 0; a <= n; a++) put(k++, i0 + (n - a) * stride, j0, drop);
    for (let a = 0; a <= n; a++) put(k++, i0 + a * stride, j0 + SPAN, drop);
    for (let b = 0; b <= n; b++) put(k++, i0, j0 + b * stride, drop);
    for (let b = 0; b <= n; b++) put(k++, i0 + SPAN, j0 + (n - b) * stride, drop);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(this.index[level]!);
    const m = new THREE.Mesh(g, this.material);
    m.receiveShadow = true;
    // Only close hills can throw a shadow the cascades reach.
    m.castShadow = level === 0 && this.shaded;
    return m;
  }

  shade(on: boolean): void {
    this.shaded = on;
    for (const c of this.chunks) if (c.built[0]) c.built[0].castShadow = on;
  }

  /** Shows the right detail for each block, building at most two new meshes a frame. */
  update(eye: THREE.Vector3, everything = false): void {
    const { grain } = this;
    const width = SPAN * this.mission.cell;
    let budget = everything ? Infinity : 2;
    for (const c of this.chunks) {
      const half = width / 2;
      const d = Math.hypot(Math.max(0, Math.abs(eye.x - c.x) - half), Math.max(0, Math.abs(eye.z - c.z) - half), Math.max(0, eye.y - c.high));
      let want = this.finest ? 0 : REACH.findIndex((r) => d < r * grain);
      if (this.finest && d > 5200 * grain) want = 1;
      if (want === c.shown) continue;
      if (!c.built[want]) {
        if (budget <= 0 && c.shown >= 0) continue;
        budget--;
        this.root.add((c.built[want] = this.mesh(c.i, c.j, want)));
      }
      c.built.forEach((m, l) => { if (m) m.visible = l === want; });
      c.shown = want;
      // Fine meshes are large. Those left far behind are freed again.
      if (want >= 2 && c.built[0]) { c.built[0].removeFromParent(); c.built[0].geometry.dispose(); c.built[0] = null; }
    }
  }

  private coverMap(theme: Theme): THREE.DataTexture {
    const n = 512;
    const SIZE = this.mission.size;
    const data = new Uint8Array(n * n * 4);
    const wood = woods(this.mission, theme);
    const farm = createNoise2(this.mission.def.seed + 90);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = ((i + 0.5) / n - 0.5) * SIZE;
      const z = ((j + 0.5) / n - 0.5) * SIZE;
      const h = this.mission.height(x, z);
      if (h < 0) continue;
      const w = wood(x, z);
      const flat = smoothstep(0.16, 0.06, this.mission.slope(x, z)) * smoothstep(5, 11, h) * (theme.farms ?? 1) * smoothstep(theme.land.snowLine * 0.75, theme.land.snowLine * 0.6, h);
      let f = smoothstep(0.0, 0.16, fbm(farm, x * 0.0013, z * 0.0013, 2)) * flat * (1 - w) * (theme.night > 0.5 ? 0.3 : 1);
      for (const r of this.mission.strips) f *= smoothstep(0, 120, Math.hypot(Math.max(0, Math.abs((x - r.x) * Math.sin(r.heading) + (z - r.z) * Math.cos(r.heading)) - r.length / 2), Math.max(0, Math.abs(-(x - r.x) * Math.cos(r.heading) + (z - r.z) * Math.sin(r.heading)) - r.flat - 35)));
      data.set([w * 255, f * 255, 0, 255], (j * n + i) * 4);
    }
    const t = new THREE.DataTexture(data, n, n);
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = true;
    t.needsUpdate = true;
    return t;
  }

  /** Open water: depth colour, moving swell, foam on the beaches, and the mirror pass. */
  private sea(theme: Theme, pipeline: Pipeline, mirrorOn: { value: number }, heights: THREE.Texture): THREE.Mesh {
    const SIZE = this.mission.size;
    const m = patch(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.12, metalness: 0 }), {
      key: `sea-${SIZE}`,
      uniforms: { ...mirrorUniforms(pipeline, mirrorOn, theme.rain), tHeight: { value: heights }, deep: { value: new THREE.Color(theme.sea.deep) }, shallow: { value: new THREE.Color(theme.sea.shallow) } },
      vertexHead: 'varying vec3 vWorld;',
      vertex: { begin_vertex: 'vWorld = (modelMatrix * vec4(position, 1.0)).xyz;' },
      fragmentHead: MIRROR_GLSL + /* glsl */ `
varying vec3 vWorld; uniform sampler2D tHeight; uniform vec3 deep, shallow; vec2 swell; float foam;
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1, 0)), f.x), mix(hash21(i + vec2(0, 1)), hash21(i + vec2(1, 1)), f.x), f.y); }
float waves(vec2 p, float far) { float t = clock;
  return vn(p * 0.021 + t * vec2(0.12, 0.07)) * 2.6 + vn(p * 0.06 - t * vec2(0.17, 0.11)) * 1.3 + (vn(p * 0.19 + t * vec2(0.3, -0.24)) * 0.5 + vn(p * 0.6 - t * vec2(0.4, 0.5)) * 0.17) * far; }`,
      fragment: {
        map_fragment: /* glsl */ `
float bed = texture2D(tHeight, vWorld.xz / ${SIZE.toFixed(1)} + 0.5).r;
if (max(abs(vWorld.x), abs(vWorld.z)) > ${(SIZE / 2).toFixed(1)}) bed = -40.0;
float depth = max(0.0, -bed);
float away = length(cameraPosition - vWorld);
vec3 tone = mix(shallow, deep, 1.0 - exp(-depth * 0.13));
tone = mix(tone, deep * 1.25, vn(vWorld.xz * 0.0023) * 0.35);
float wash = sin(depth * 1.5 - clock * 0.8 + vn(vWorld.xz * 0.04) * 5.0) * 0.5 + 0.5;
foam = smoothstep(2.4, 0.2, depth) * (0.25 + 0.75 * wash) * smoothstep(0.3, 0.6, vn(vWorld.xz * 0.35 + clock * 0.2) * 0.6 + vn(vWorld.xz * 1.1) * 0.4 + 0.12);
// A few breaking crests further out.
foam += smoothstep(0.79, 0.9, vn(vWorld.xz * vec2(0.05, 0.13) + clock * vec2(0.2, 0.1))) * smoothstep(0.5, 0.85, vn(vWorld.xz * 0.9)) * 0.28 * smoothstep(2400.0, 300.0, away);
diffuseColor.rgb = mix(tone * 0.6, vec3(0.86), clamp(foam, 0.0, 1.0));`,
        roughnessmap_fragment: 'roughnessFactor = mix(mix(0.13, 0.34, smoothstep(200.0, 5000.0, away)), 0.9, clamp(foam, 0.0, 1.0));',
        normal_fragment_maps: /* glsl */ `
float e = mix(0.5, 6.0, smoothstep(50.0, 1500.0, away)), far = smoothstep(1500.0, 120.0, away), w0 = waves(vWorld.xz, far);
swell = vec2(w0 - waves(vWorld.xz + vec2(e, 0.0), far), w0 - waves(vWorld.xz + vec2(0.0, e), far)) / e * 0.42 / (1.0 + away * 0.00035) + ripples(vWorld.xz) * 0.08 * rainy * smoothstep(60.0, 10.0, away);
normal = normalize((viewMatrix * vec4(normalize(vec3(swell.x, 1.0, swell.y)), 0.0)).xyz);`,
        '=opaque_fragment': /* glsl */ `
vec3 seen = normalize(cameraPosition - vWorld);
float facing = clamp(dot(seen, normalize(vec3(swell.x, 1.0, swell.y))), 0.0, 1.0);
float fresnel = (0.02 + 0.8 * pow(1.0 - facing, 5.0)) * (1.0 - clamp(foam, 0.0, 1.0));
outgoingLight = mix(outgoingLight, mirrorAt(vWorld, swell * vec2(0.09, 0.16)), fresnel * mirrorOn);
#include <opaque_fragment>`,
      },
    });
    const mesh = new THREE.Mesh(new THREE.CircleGeometry(SIZE * 1.17, 96).rotateX(-Math.PI / 2), m);
    mesh.receiveShadow = true;
    return mesh;
  }

  dispose(): void {
    this.chunks.forEach((c) => c.built.forEach((m) => m?.geometry.dispose()));
    this.textures.forEach((t) => t.dispose());
  }
}

/** Banks of soft puffs, sorted back to front and lit from the sun's side. */
export class Clouds {
  readonly mesh: THREE.InstancedMesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private readonly puffs: { x: number; y: number; z: number; size: number; seed: number; light: number }[] = [];
  private readonly order: number[];
  private readonly far: Float32Array;
  private readonly data: Float32Array;
  constructor(pipeline: Pipeline, mission: Mission, theme: Theme, random: () => number, density: number) {
    const { clouds: c, mood } = theme;
    const sun = mood.sun.clone().normalize();
    const range = (a: number, b: number) => a + (b - a) * random();
    // Wide maps spread the same clouds further, and make them larger.
    const wideMap = mission.size / 12_800;
    for (let i = 0; i < c.count; i++) {
      const near = mission.route[Math.floor(random() * mission.route.length)]!;
      const x = i % 3 ? near.x + range(-2800, 2800) * wideMap : range(-7500, 7500) * wideMap;
      const z = i % 3 ? near.z + range(-2800, 2800) * wideMap : range(-7500, 7500) * wideMap;
      // Stay above the hills below.
      const y = Math.max(range(c.low, c.high), mission.height(x, z) + 160);
      const wide = range(150, 420) * c.size;
      const puffs = Math.round(range(16, 30) * (0.45 + 0.55 * density));
      for (let k = 0; k < puffs; k++) {
        const a = random() * Math.PI * 2;
        const r = Math.sqrt(random());
        const lift = (1 - r) * random();
        const [px, py, pz] = [Math.cos(a) * r * wide, lift * wide * 0.42, Math.sin(a) * r * wide * 0.7];
        const facing = (px * sun.x + py * 1.6 * sun.y + pz * sun.z) / wide;
        this.puffs.push({ x: x + px, y: y + py, z: z + pz, size: wide * range(0.34, 0.62) * (1.1 - 0.5 * r), seed: random(), light: clamp(0.5 + facing * 0.8 + lift * 0.4, 0, 1) });
      }
    }
    const n = this.puffs.length;
    this.order = this.puffs.map((_, i) => i);
    this.far = new Float32Array(n);
    this.data = new Float32Array(n * 2);
    const g = new THREE.PlaneGeometry(2, 2);
    g.setAttribute('look', new THREE.InstancedBufferAttribute(this.data, 2).setUsage(THREE.DynamicDrawUsage));
    const horizon = new THREE.Color(theme.sky.horizon);
    this.mesh = new THREE.InstancedMesh(g, new THREE.ShaderMaterial({
      transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
      uniforms: {
        tDepth: pipeline.shared.depth, resolution: pipeline.shared.resolution, nearFar: pipeline.shared.nearFar, tNoise: pipeline.shared.noise, time: pipeline.shared.time,
        lit: { value: c.lit }, dark: { value: c.dark }, haze: { value: horizon }, span: { value: wideMap }, alpha: { value: c.alpha }, sun: { value: sun },
      },
      vertexShader: /* glsl */ `
attribute vec2 look; varying vec2 q; varying float vZ; varying vec2 vLook; varying vec2 vSun; uniform vec3 sun;
void main() {
  vec3 centre = instanceMatrix[3].xyz; float size = length(instanceMatrix[0].xyz);
  vec4 v = viewMatrix * vec4(centre, 1.0);
  v.xy += position.xy * size * vec2(1.0, 0.78);
  q = position.xy; vZ = -v.z; vLook = look; vSun = normalize((viewMatrix * vec4(sun, 0.0)).xy + 1e-4);
  gl_Position = projectionMatrix * v;
}`,
      fragmentShader: /* glsl */ `
uniform sampler2D tDepth; uniform highp sampler3D tNoise; uniform vec2 resolution, nearFar; uniform vec3 lit, dark, haze; uniform float alpha, time, span;
varying vec2 q; varying float vZ; varying vec2 vLook; varying vec2 vSun;
void main() {
  float r = length(q);
  if (r > 1.0) discard;
  float d = texture2D(tDepth, gl_FragCoord.xy / resolution).r;
  float scene = nearFar.x * nearFar.y / (nearFar.y - d * (nearFar.y - nearFar.x));
  float soft = clamp((scene - vZ) / 60.0, 0.0, 1.0);
  if (soft <= 0.0) discard;
  vec3 p = vec3(q * 0.42 + vLook.x * 7.0, vLook.x * 3.0 + time * 0.004);
  float n = textureLod(tNoise, p, 0.0).r * 0.6 + textureLod(tNoise, p * 2.7, 0.0).r * 0.28 + textureLod(tNoise, p * 6.1, 0.0).r * 0.12;
  float a = smoothstep(1.0, 0.25, r + (0.52 - n) * 1.5) * soft * alpha * smoothstep(15.0, 150.0, vZ);
  if (a < 0.004) discard;
  float shade = clamp(vLook.y + dot(q, vSun) * 0.3 + (n - 0.5) * 0.9, 0.0, 1.0);
  vec3 c = mix(dark, lit, shade * shade * (3.0 - 2.0 * shade));
  gl_FragColor = vec4(mix(c, haze, smoothstep(2500.0, 9500.0, vZ / span) * 0.75), a * smoothstep(11500.0, 8000.0, vZ / span));
}`,
    }), n);
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.renderOrder = -1;
    pipeline.fx.add(this.mesh);
  }
  update(eye: THREE.Vector3): void {
    const { puffs, far, order, data } = this;
    puffs.forEach((p, i) => { far[i] = (p.x - eye.x) ** 2 + (p.y - eye.y) ** 2 + (p.z - eye.z) ** 2; });
    order.sort((a, b) => far[b]! - far[a]!);
    const m = this.mesh.instanceMatrix.array as Float32Array;
    order.forEach((id, k) => {
      const p = puffs[id]!;
      m[k * 16] = m[k * 16 + 5] = m[k * 16 + 10] = p.size;
      m[k * 16 + 12] = p.x; m[k * 16 + 13] = p.y; m[k * 16 + 14] = p.z; m[k * 16 + 15] = 1;
      data[k * 2] = p.seed; data[k * 2 + 1] = p.light;
    });
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.geometry.getAttribute('look').needsUpdate = true;
  }
  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.mesh.dispose();
  }
}
