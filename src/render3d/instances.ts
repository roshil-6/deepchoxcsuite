import * as THREE from 'three';
import { MIRROR } from './pipeline';

export interface Placement { matrix: THREE.Matrix4; colour?: THREE.Color }
export interface LodOptions {
  /** Three levels, finest first. */
  geometry: [THREE.BufferGeometry, THREE.BufferGeometry, THREE.BufferGeometry];
  material: THREE.Material | THREE.Material[];
  /** Distances where the second and third level take over. */
  near: number;
  far: number;
  /** Nothing is drawn past this. */
  reach?: number;
  castShadow?: boolean;
  receiveShadow?: boolean;
  /** Also draw the simplest level in the mirror pass. */
  mirror?: boolean;
}
const SHADOW_REACH = 45;

/** Many copies of one object, sorted each frame into three detail levels with one draw call each. */
export class InstancedLod {
  readonly group = new THREE.Group();
  readonly levels: THREE.InstancedMesh[];
  private readonly mirror: THREE.InstancedMesh | null = null;
  private readonly x: Float32Array;
  private readonly matrices: Float32Array;
  private readonly colours: Float32Array | null;
  private readonly count: number;
  /** Whether these objects throw shadows at all. */
  readonly shaded: boolean;

  constructor(places: readonly Placement[], private readonly o: LodOptions) {
    this.count = places.length;
    this.shaded = o.castShadow ?? true;
    this.x = new Float32Array(this.count * 3);
    this.matrices = new Float32Array(this.count * 16);
    this.colours = places.some((p) => p.colour) ? new Float32Array(this.count * 3).fill(1) : null;
    places.forEach((p, i) => {
      p.matrix.toArray(this.matrices, i * 16);
      this.x.set([p.matrix.elements[12]!, p.matrix.elements[13]!, p.matrix.elements[14]!], i * 3);
      if (this.colours) p.colour?.toArray(this.colours, i * 3);
    });
    const make = (g: THREE.BufferGeometry) => {
      const m = new THREE.InstancedMesh(g, o.material, Math.max(1, this.count));
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      if (this.colours) {
        m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, this.count) * 3), 3);
        m.instanceColor.setUsage(THREE.DynamicDrawUsage);
      }
      m.frustumCulled = false; // sorted by hand below
      m.count = 0;
      m.castShadow = o.castShadow ?? true;
      m.receiveShadow = o.receiveShadow ?? true;
      this.group.add(m);
      return m;
    };
    this.levels = o.geometry.map(make);
    if (o.mirror) {
      this.mirror = make(o.geometry[2]);
      this.mirror.layers.set(MIRROR);
      this.mirror.castShadow = false;
    }
  }

  /** Sorts every copy into a detail level for this camera, and leaves out what it cannot see. */
  update(camera: THREE.PerspectiveCamera, density: number, forceFinest: boolean): void {
    const all = [...this.levels, ...(this.mirror ? [this.mirror] : [])];
    const n = all.map(() => 0);
    const { near, far, reach = Infinity } = this.o;
    const p = camera.position;
    const d = camera.getWorldDirection(new THREE.Vector3());
    const put = (level: number, i: number) => {
      const m = all[level]!;
      const k = n[level]!++;
      const a = m.instanceMatrix.array as Float32Array;
      for (let e = 0; e < 16; e++) a[k * 16 + e] = this.matrices[i * 16 + e]!;
      if (this.colours) for (let e = 0; e < 3; e++) (m.instanceColor!.array as Float32Array)[k * 3 + e] = this.colours[i * 3 + e]!;
    };
    for (let i = 0; i < this.count; i++) {
      // Lower tiers skip evenly spread copies, so no area is left bare.
      if (((i * 0.618034) % 1) > density) continue;
      const dx = this.x[i * 3]! - p.x;
      const dy = this.x[i * 3 + 1]! - p.y;
      const dz = this.x[i * 3 + 2]! - p.z;
      const dist = Math.hypot(dx, dy, dz);
      // Things behind the camera still matter when they can throw a shadow into view.
      if (dist > SHADOW_REACH && dx * d.x + dy * d.y + dz * d.z < dist * 0.35) continue;
      if (dist > reach) continue;
      put(forceFinest || dist < near ? 0 : dist < far ? 1 : 2, i);
      if (this.mirror && dist < 260) put(3, i);
    }
    all.forEach((m, level) => {
      m.count = n[level]!;
      m.visible = m.count > 0;
      m.instanceMatrix.clearUpdateRanges();
      m.instanceMatrix.addUpdateRange(0, m.count * 16);
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) { m.instanceColor.clearUpdateRanges(); m.instanceColor.addUpdateRange(0, m.count * 3); m.instanceColor.needsUpdate = true; }
    });
  }
}
