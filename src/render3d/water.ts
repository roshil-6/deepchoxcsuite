import * as THREE from 'three';
import { patch } from './patch';
import type { Pipeline } from './pipeline';
import { MIRROR_GLSL, mirrorUniforms } from './sky';

/** A sheet of water with waves, rain rings and a planar reflection of everything on the mirror layer. */
export function createWater(pipeline: Pipeline, mirrorOn: { value: number }, o: { colour: number; rain: boolean; y: number; shape?: THREE.BufferGeometry }): THREE.Mesh {
  const m = patch(new THREE.MeshStandardMaterial({ color: o.colour, roughness: 0.09, metalness: 0 }), {
    key: 'water',
    uniforms: mirrorUniforms(pipeline, mirrorOn, o.rain),
    vertexHead: 'varying vec3 vWorld;',
    vertex: { begin_vertex: 'vWorld = (modelMatrix * vec4(position, 1.0)).xyz;' },
    fragmentHead: MIRROR_GLSL + /* glsl */ `
varying vec3 vWorld;
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1, 0)), f.x), mix(hash21(i + vec2(0, 1)), hash21(i + vec2(1, 1)), f.x), f.y); }
float waves(vec2 p) { float t = clock; return vn(p * 0.35 + t * 0.5) * 0.5 + vn(p * 0.9 - t * vec2(0.6, 0.3)) * 0.3 + vn(p * 2.3 + t * vec2(0.4, -0.9)) * 0.16; }
vec2 tiltW;`,
    fragment: {
      normal_fragment_maps: /* glsl */ `
float e = 0.12, w0 = waves(vWorld.xz);
float calm = 1.0 / (1.0 + length(cameraPosition - vWorld) * 0.012);
tiltW = vec2(w0 - waves(vWorld.xz + vec2(e, 0.0)), w0 - waves(vWorld.xz + vec2(0.0, e))) / e * 0.13 * calm + ripples(vWorld.xz) * 0.1 * rainy;
normal = normalize((viewMatrix * vec4(normalize(vec3(tiltW.x, 1.0, tiltW.y)), 0.0)).xyz);`,
      '=opaque_fragment': /* glsl */ `
float facing = clamp(dot(normalize(cameraPosition - vWorld), normalize(vec3(tiltW.x, 1.0, tiltW.y))), 0.0, 1.0);
float fresnel = 0.03 + 0.97 * pow(1.0 - facing, 4.5);
outgoingLight = mix(outgoingLight, mirrorAt(vWorld, tiltW * vec2(0.1, 0.16) * (0.3 + 0.7 * calm)), fresnel * mirrorOn);
#include <opaque_fragment>`,
    },
  });
  const mesh = new THREE.Mesh((o.shape ?? new THREE.CircleGeometry(1100, 64)).rotateX(-Math.PI / 2), m);
  mesh.position.y = o.y;
  mesh.receiveShadow = true;
  return mesh;
}
