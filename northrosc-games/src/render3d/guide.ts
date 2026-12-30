import * as THREE from 'three';
import { FRAMES, type Loop } from '@/sdk/circuit';

/**
 * Arrows painted on the road ahead: green is flat out, amber is lift, red is brake.
 * `share` is how much of the ideal line to use. `slide` marks places, 0..1, where the arrows turn pink.
 */
export class RoadGuide {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  constructor(private readonly track: Loop, time: { value: number }, share = 1, slide: (s: number) => number = () => 0) {
    const pos: number[] = [];
    const data: number[] = [];
    const index: number[] = [];
    const rows = FRAMES / 2;
    for (let i = 0; i <= rows; i++) {
      const s = (i * 2) % FRAMES;
      for (const side of [-1, 1]) {
        const p = track.at(s, track.line[s]! * share + side * 0.55);
        pos.push(p.x, p.y + 0.02, p.z);
        data.push(i * 2 * track.step, track.limit[s]!, side, slide(s));
      }
      if (i < rows) { const a = i * 2; index.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('data', new THREE.Float32BufferAttribute(data, 4));
    g.setIndex(index);
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
      uniforms: { me: { value: 0 }, speed: { value: 0 }, lap: { value: track.length }, time },
      vertexShader: 'attribute vec4 data; varying vec4 vData; void main() { vData = data; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
varying vec4 vData; uniform float me, speed, lap;
void main() {
  float ahead = mod(vData.x - me + lap, lap);
  float fade = smoothstep(3.0, 9.0, ahead) * smoothstep(125.0, 60.0, ahead);
  // Arrow heads every three metres.
  float w = fract((vData.x - abs(vData.z) * -0.8) / 3.0);
  float arrow = smoothstep(0.0, 0.08, w) * smoothstep(0.56, 0.48, w) * smoothstep(1.0, 0.86, abs(vData.z));
  float over = speed - vData.y * 0.97;
  vec3 c = mix(vec3(0.05, 0.9, 0.3), vec3(1.0, 0.62, 0.02), smoothstep(-5.0, 0.0, over));
  c = mix(c, vec3(1.0, 0.08, 0.5), vData.w);
  c = mix(c, vec3(1.0, 0.04, 0.06), smoothstep(0.0, 5.0, over));
  gl_FragColor = vec4(c, arrow * fade * 0.72);
}`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
  }
  /** Where the player is, and how fast. */
  aim(s: number, speed: number): void {
    const u = this.mesh.material.uniforms;
    u.me!.value = s * this.track.step;
    u.speed!.value = speed;
  }
}
