import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { patch } from './patch';
import { pbrParams, type PbrMaps } from './textures';

/** Unit tower: scale it with the instance matrix. */
export function buildingGeometry(level: 0 | 1 | 2): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0)];
  if (level < 2) {
    parts.push(new RoundedBoxGeometry(1.03, 0.025, 1.03, 1, 0.01).translate(0, 1.005, 0), new RoundedBoxGeometry(1.04, 0.05, 1.04, 1, 0.01).translate(0, 0.03, 0));
    parts.push(new RoundedBoxGeometry(0.4, 0.07, 0.3, 1, 0.01).translate(0.15, 1.05, -0.1));
  }
  if (level === 0) {
    for (let i = 0; i < 5; i++) for (const s of [1, -1]) parts.push(new THREE.BoxGeometry(0.022, 1, 0.03).translate(s * 0.51, 0.5, -0.4 + i * 0.2), new THREE.BoxGeometry(0.03, 1, 0.022).translate(-0.4 + i * 0.2, 0.5, s * 0.51));
    parts.push(new THREE.CylinderGeometry(0.008, 0.012, 0.22, 8).translate(-0.25, 1.12, 0.2), new THREE.CylinderGeometry(0.06, 0.06, 0.07, 16).translate(-0.2, 1.05, -0.25));
  }
  return mergeGeometries(parts.map((g) => { const q = g.index ? g : new THREE.BufferGeometry().copy(g).setIndex([...Array(g.getAttribute('position').count).keys()]); return q; }))!;
}

/** Taller shapes on the same unit box: a tower that steps back, and an eight-sided one. */
export function towerGeometry(kind: 'steps' | 'round', level: 0 | 1 | 2): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const tier = (w: number, from: number, to: number) => {
    if (kind === 'steps') parts.push(new THREE.BoxGeometry(w, to - from, w).translate(0, (from + to) / 2, 0));
    else parts.push(new THREE.CylinderGeometry(w * 0.54, w * 0.54, to - from, 8, 1).toNonIndexed().rotateY(Math.PI / 8).translate(0, (from + to) / 2, 0));
    if (level < 2) parts.push(new THREE.BoxGeometry(w * 0.76, 0.012, w * 0.76).translate(0, to + 0.006, 0));
  };
  if (kind === 'steps') { tier(1, 0, 0.56); tier(0.78, 0.56, 0.82); tier(0.52, 0.82, 0.97); } else { tier(0.94, 0, 0.88); tier(0.7, 0.88, 0.97); }
  parts.push(new THREE.CylinderGeometry(0.006, 0.018, 0.16, 6).translate(0, 1.04, 0));
  const whole = mergeGeometries(parts.map((g) => (g.index ? g : new THREE.BufferGeometry().copy(g).setIndex([...Array(g.getAttribute('position').count).keys()]))))!;
  whole.computeVertexNormals();
  return whole;
}

/** Lit windows and rooftop neon, sized by each tower's own scale. `glow` dims them, `glass` swaps concrete for daylight glazing. */
export function facadeMaterial(concrete: PbrMaps, { glow = 1, glass = 0 } = {}): THREE.MeshStandardMaterial {
return patch(new THREE.MeshStandardMaterial(pbrParams(concrete)), {
  key: 'facade', uniforms: { glow: { value: glow }, glazed: { value: glass } },
  vertexHead: 'varying vec3 vBox; varying vec3 vSize; varying vec3 vFace; varying float vId;',
  vertex: { begin_vertex: 'vSize = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz)); vBox = position * vSize; vFace = normal; vId = fract(instanceMatrix[3].x * 0.137 + instanceMatrix[3].z * 0.071);' },
  fragmentHead: 'uniform float glow, glazed; varying vec3 vBox; varying vec3 vSize; varying vec3 vFace; varying float vId; float pane; vec3 paneLight; float h2(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }',
  fragment: {
    map_fragment: /* glsl */ `
vec2 q = vec2(abs(vFace.x) > 0.5 ? vBox.z : vBox.x, vBox.y);
vec2 cellSize = vec2(2.1, 3.1), id = floor(q / cellSize), f = fract(q / cellSize);
vec2 aa = fwidth(q / cellSize) + 0.001;
vec2 inPane = smoothstep(vec2(0.14, 0.24) - aa, vec2(0.14, 0.24) + aa, f) * smoothstep(vec2(0.86, 0.82) + aa, vec2(0.86, 0.82) - aa, f);
pane = inPane.x * inPane.y * step(abs(vFace.y), 0.5) * step(vBox.y, vSize.y - 1.4) * step(1.6, vBox.y);
float roll = h2(id + floor(vId * 97.0) + vFace.xz * 3.0);
vec3 warm = mix(vec3(1.0, 0.66, 0.32), vec3(0.62, 0.8, 1.0), step(0.72, h2(id.yy + vId * 31.0)));
paneLight = warm * step(0.62, roll) * (0.35 + 1.5 * h2(id * 1.7 + vId)) * (0.6 + 0.4 * f.y);
// A neon edge on some rooftops.
float edge = step(0.55, vId) * smoothstep(0.5, 0.2, abs(vBox.y - vSize.y + 0.8)) * step(abs(vFace.y), 0.5);
paneLight = mix(paneLight * pane, mix(vec3(1.0, 0.08, 0.42), vec3(0.05, 0.75, 1.0), step(0.78, vId)) * 5.0, edge);
// By day most towers wear a curtain wall: wide panes with thin frames, tinted per tower.
float wall = glazed * step(0.3, vId) * step(abs(vFace.y), 0.5);
vec2 thin = smoothstep(vec2(0.04, 0.05) - aa, vec2(0.04, 0.05) + aa, f) * smoothstep(vec2(0.96, 0.82) + aa, vec2(0.96, 0.82) - aa, f);
pane = mix(pane, thin.x * thin.y, wall);
paneLight *= glow;
vec3 tint = mix(vec3(0.02, 0.025, 0.04), mix(vec3(0.05, 0.12, 0.2), vec3(0.07, 0.17, 0.17), step(0.65, vId)) * (0.8 + 0.4 * roll), glazed);
diffuseColor.rgb = mix(diffuseColor.rgb * mix(vec3(1.0), vec3(1.15, 1.13, 1.1), glazed), tint, pane);`,
    roughnessmap_fragment: 'roughnessFactor = mix(roughnessFactor, 0.08, pane);',
    metalnessmap_fragment: 'metalnessFactor = 0.55 * pane * glazed;',
    emissivemap_fragment: 'totalEmissiveRadiance += paneLight;',
  },
});
}
