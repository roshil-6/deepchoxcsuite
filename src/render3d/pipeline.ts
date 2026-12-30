import * as THREE from 'three';
import { SunLight } from 'three/addons/lights/SunLight.js';
import type { Layout } from '@/sdk/layout';
import { createRng } from '@/sdk/rng';
import type { QualityTier } from '@/sdk/quality';
import type { RenderStats } from '@/sdk/types';
import { createLut, type Grade } from './lut';
import { APPLY_AO, BLOOM_DOWN, BLOOM_UP, FINISH, FXAA, GTAO, MOTION, QUAD, VOLUMETRIC } from './shaders';
import { disposeTree, environmentFrom } from './stage';

/** Objects on this layer are drawn in the mirror pass. Lights must be on it too. */
export const MIRROR = 1;
export const BOXES = 6;
export const BEAMS = 4;

/** What each quality tier spends. No tier turns anything off. */
interface Budget {
  /** Most device pixels per CSS pixel, and most pixels drawn per frame. */
  ratio: number; pixels: number;
  shadow: number; shadowReach: number; mirror: number; ao: number; fog: number;
  slices: number; aoSteps: number; fogSteps: number; taps: number; blooms: number;
}
const BUDGET: Record<QualityTier, Budget> = {
  low: { ratio: 1, pixels: 0.62e6, shadow: 1024, shadowReach: 95, mirror: 0.3, ao: 0.34, fog: 0.2, slices: 1, aoSteps: 3, fogSteps: 7, taps: 4, blooms: 4 },
  medium: { ratio: 1.5, pixels: 1.25e6, shadow: 1536, shadowReach: 120, mirror: 0.4, ao: 0.5, fog: 0.25, slices: 2, aoSteps: 3, fogSteps: 11, taps: 6, blooms: 5 },
  high: { ratio: 2, pixels: 2.4e6, shadow: 2048, shadowReach: 150, mirror: 0.5, ao: 0.5, fog: 0.34, slices: 2, aoSteps: 5, fogSteps: 18, taps: 9, blooms: 6 },
};

export interface Mood {
  /** Direction towards the sun or moon. */
  sun: THREE.Vector3;
  sunColour: THREE.Color;
  sunIntensity: number;
  /** Colour of light scattered by the fog, and how much sun it catches. */
  fogColour: THREE.Color;
  shafts: number;
  density: number;
  falloff: number;
  exposure: number;
  bloom: number;
  grade: Grade;
  environment: number;
}
export interface MovingBox { now: THREE.Matrix4; before: THREE.Matrix4 }
export interface Beam { position: THREE.Vector3; direction: THREE.Vector3; colour: THREE.Color }

export interface View { fov?: number; near?: number; far?: number; /** Half size of the box each moving object fills, standing on its origin. */ box?: THREE.Vector3 }

const target = (w: number, h: number, type: THREE.TextureDataType = THREE.HalfFloatType, depth = false) => {
  const t = new THREE.WebGLRenderTarget(Math.max(1, w), Math.max(1, h), { type, depthBuffer: depth, generateMipmaps: false });
  t.texture.minFilter = t.texture.magFilter = THREE.LinearFilter;
  return t;
};
type Uniforms = Record<string, THREE.IUniform>;
const pass = (fragmentShader: string, uniforms: Uniforms, defines: Record<string, number> = {}, blending: THREE.Blending = THREE.NoBlending) =>
  new THREE.ShaderMaterial({ vertexShader: QUAD, fragmentShader, uniforms, defines, blending, depthTest: false, depthWrite: false, toneMapped: false });
const matrices = (n: number) => Array.from({ length: n }, () => new THREE.Matrix4());
const vectors = (n: number) => Array.from({ length: n }, () => new THREE.Vector3());

/** Small tileable 3D noise for fog and smoke. */
function noiseVolume(size = 32): THREE.Data3DTexture {
  const rng = createRng(7);
  const layers = [4, 8, 16].map((n) => ({ n, v: Float32Array.from({ length: n ** 3 }, () => rng.next()) }));
  const data = new Uint8Array(size ** 3);
  const smooth = (t: number) => t * t * (3 - 2 * t);
  let i = 0;
  for (let z = 0; z < size; z++) for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let sum = 0;
    layers.forEach(({ n, v }, o) => {
      const at = (a: number, b: number, c: number) => v[(a % n) + (b % n) * n + (c % n) * n * n]!;
      const [fx, fy, fz] = [x, y, z].map((q) => (q / size) * n) as [number, number, number];
      const [ix, iy, iz] = [Math.floor(fx), Math.floor(fy), Math.floor(fz)];
      const [u, w, s] = [smooth(fx - ix), smooth(fy - iy), smooth(fz - iz)];
      const mix = (a: number, b: number, t: number) => a + (b - a) * t;
      const plane = (c: number) => mix(mix(at(ix, iy, c), at(ix + 1, iy, c), u), mix(at(ix, iy + 1, c), at(ix + 1, iy + 1, c), u), w);
      sum += mix(plane(iz), plane(iz + 1), s) * [0.55, 0.3, 0.15][o]!;
    });
    data[i++] = sum * 255;
  }
  const t = new THREE.Data3DTexture(data, size, size, size);
  t.format = THREE.RedFormat;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}

/**
 * Draws one finished image:
 * mirror, scene and shadows, AO, particles, fog, motion blur, bloom, ACES, colour table, anti-aliasing.
 */
export class Pipeline {
  readonly canvas = document.createElement('canvas');
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  /** Particles and rain. Drawn after AO, tested against scene depth in their own shaders. */
  readonly fx = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly sun = new SunLight(0xffffff, 1);
  /** Uniform objects that game materials can share. */
  readonly shared = {
    time: { value: 0 },
    mirror: { value: null as THREE.Texture | null },
    mirrorMatrix: { value: new THREE.Matrix4() },
    depth: { value: null as THREE.Texture | null },
    resolution: { value: new THREE.Vector2(1, 1) },
    nearFar: { value: new THREE.Vector2(0.3, 1500) },
    noise: { value: noiseVolume() },
  };
  readonly on = { ao: true, shadows: true, bloom: true, mirror: true, fog: true, particles: true, motionBlur: true, grade: true };
  private budget: Budget;
  private mood: Mood | null = null;
  private environment: THREE.WebGLRenderTarget | null = null;
  private last: RenderStats = { drawCalls: 0, triangles: 0 };
  private readonly quad: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly mirrorCamera = new THREE.PerspectiveCamera();
  private readonly before = new THREE.Matrix4();
  private fresh = true;
  private stretch = 1;
  private size = new THREE.Vector2();
  private readonly rt = {
    scene: target(1, 1, THREE.HalfFloatType, true), work: target(1, 1), blur: target(1, 1), out: target(1, 1, THREE.UnsignedByteType),
    ao: target(1, 1, THREE.UnsignedByteType), fog: target(1, 1), mirror: target(1, 1, THREE.HalfFloatType, true),
  };
  private bloomMaps: THREE.WebGLRenderTarget[] = [];
  private readonly mats;

  constructor(container: HTMLElement, private layout: Layout, private tier: QualityTier, { fov = 62, near = 0.3, far = 1500, box = new THREE.Vector3(1.15, 0.85, 2.45) }: View = {}) {
    container.append(this.canvas);
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: false, alpha: false, stencil: false, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.info.autoReset = false;
    this.renderer.autoClear = false;
    this.budget = BUDGET[tier];
    this.shared.nearFar.value.set(near, far);
    this.camera = new THREE.PerspectiveCamera(fov, 1, near, far);
    this.mirrorCamera.layers.set(MIRROR);
    this.sun.layers.enable(MIRROR);
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.06;
    this.sun.shadow.radius = 2.2;
    this.sun.castShadow = true;
    this.scene.add(this.sun);

    const depthTexture = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
    this.rt.scene.depthTexture = depthTexture;
    this.shared.depth.value = depthTexture;
    this.shared.mirror.value = this.rt.mirror.texture;
    const { rt } = this;
    const tDepth = { value: depthTexture };
    const invProj = { value: new THREE.Matrix4() };
    const texel = { value: new THREE.Vector2() };
    const aoTexel = { value: new THREE.Vector2() };
    const fogTexel = { value: new THREE.Vector2() };
    this.mats = {
      ao: pass(GTAO, { tDepth, invProj, texel: aoTexel, projScale: { value: 1 }, radius: { value: 1.6 } }, { SLICES: 2, STEPS: 4 }),
      applyAo: pass(APPLY_AO, { tDepth, invProj, tColour: { value: rt.scene.texture }, tAo: { value: rt.ao.texture }, aoTexel, strength: { value: 1 } }),
      fog: pass(VOLUMETRIC, {
        tDepth, invProj, invView: { value: new THREE.Matrix4() }, tNoise: this.shared.noise, tShadow: { value: null },
        shadowMatrix: { value: matrices(2) }, cascade: { value: [new THREE.Vector4(), new THREE.Vector4()] }, shadowOn: { value: 1 },
        sunDir: { value: new THREE.Vector3() }, sunColour: { value: new THREE.Color() }, fogColour: { value: new THREE.Color() },
        density: { value: 0 }, falloff: { value: 0.1 }, baseY: { value: 0 }, time: this.shared.time, wind: { value: new THREE.Vector3(0.012, 0.002, 0.009) },
        beamPos: { value: vectors(BEAMS) }, beamDir: { value: vectors(BEAMS) }, beamColour: { value: Array.from({ length: BEAMS }, () => new THREE.Color(0)) },
      }, { STEPS: 12, BEAMS }),
      motion: pass(MOTION, {
        tDepth, invProj, texel, fogTexel, tColour: { value: rt.work.texture }, tFog: { value: rt.fog.texture },
        invViewProj: { value: new THREE.Matrix4() }, prevViewProj: { value: new THREE.Matrix4() },
        boxInverse: { value: matrices(BOXES) }, boxPrev: { value: matrices(BOXES) }, boxHalf: { value: box },
        shutter: { value: 0 }, fogOn: { value: 1 },
      }, { TAPS: 6, BOXES }),
      down: pass(BLOOM_DOWN, { tColour: { value: null }, texel: { value: new THREE.Vector2() }, threshold: { value: 0 } }),
      up: pass(BLOOM_UP, { tColour: { value: null }, texel: { value: new THREE.Vector2() }, gain: { value: 1 } }, {}, THREE.AdditiveBlending),
      finish: pass(FINISH, { tColour: { value: rt.blur.texture }, tBloom: { value: null }, tLut: { value: null }, bloom: { value: 0 }, exposure: { value: 1 }, grade: { value: 1 } }),
      fxaa: pass(FXAA, { tColour: { value: rt.out.texture }, texel }),
    };
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mats.finish);
    this.quad.frustumCulled = false;
    this.setQuality(tier);
  }

  setMood(mood: Mood, sky: THREE.Scene): void {
    this.mood = mood;
    this.sun.position.copy(mood.sun);
    this.sun.color.copy(mood.sunColour);
    this.sun.intensity = mood.sunIntensity;
    this.environment?.dispose();
    this.environment = environmentFrom(this.renderer, sky);
    this.scene.environment = this.environment.texture;
    this.scene.environmentIntensity = mood.environment;
    const f = this.mats.finish.uniforms;
    (f.tLut!.value as THREE.Texture | null)?.dispose();
    f.tLut!.value = createLut(mood.grade);
    f.exposure!.value = mood.exposure;
    const v = this.mats.fog.uniforms;
    v.sunDir!.value.copy(mood.sun).normalize();
    v.sunColour!.value.copy(mood.sunColour).multiplyScalar(mood.shafts);
    v.fogColour!.value.copy(mood.fogColour);
    v.density!.value = mood.density;
    v.falloff!.value = mood.falloff;
    this.cut();
  }

  /** Fits the picture to the size of its subject: a car, a small plane or an airliner. */
  adapt({ near, far, box, shadows = 1, contact = 1 }: { near: number; far: number; box: THREE.Vector3; /** Multiplies how far shadows reach. */ shadows?: number; /** Multiplies the size of the creases that ambient occlusion darkens. */ contact?: number }): void {
    this.camera.near = near;
    this.camera.far = far;
    this.camera.updateProjectionMatrix();
    this.shared.nearFar.value.set(near, far);
    (this.mats.motion.uniforms.boxHalf!.value as THREE.Vector3).copy(box);
    this.mats.ao.uniforms.radius!.value = 1.6 * contact;
    this.stretch = shadows;
    this.sun.shadow.camera.far = this.budget.shadowReach * shadows;
    this.sun.shadow.normalBias = 0.06 * shadows;
    this.cut();
  }

  /** Call after a camera jump, so one frame is not smeared across it. */
  cut(): void { this.fresh = true; }

  setQuality(tier: QualityTier): void {
    this.tier = tier;
    const b = (this.budget = BUDGET[tier]);
    const define = (m: THREE.ShaderMaterial, d: Record<string, number>) => { Object.assign(m.defines, d); m.needsUpdate = true; };
    define(this.mats.ao, { SLICES: b.slices, STEPS: b.aoSteps });
    define(this.mats.fog, { STEPS: b.fogSteps });
    define(this.mats.motion, { TAPS: b.taps });
    this.sun.shadow.camera.far = b.shadowReach * this.stretch;
    if (this.sun.shadow.mapSize.x !== b.shadow) {
      this.sun.shadow.mapSize.set(b.shadow, b.shadow);
      this.sun.shadow.map?.depthTexture?.dispose();
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
    this.resize(this.layout);
  }
  get quality(): QualityTier { return this.tier; }

  resize(layout: Layout): void {
    this.layout = layout;
    const { stage } = layout;
    const b = this.budget;
    const ratio = Math.min(devicePixelRatio, b.ratio, Math.sqrt(b.pixels / (stage.w * stage.h)));
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(stage.w, stage.h, false);
    const w = Math.max(2, Math.round(stage.w * ratio));
    const h = Math.max(2, Math.round(stage.h * ratio));
    this.camera.aspect = stage.w / stage.h;
    this.camera.updateProjectionMatrix();
    if (this.size.x === w && this.size.y === h && this.bloomMaps.length === b.blooms) return;
    this.size.set(w, h);
    const { rt } = this;
    for (const t of [rt.scene, rt.work, rt.blur, rt.out]) t.setSize(w, h);
    const scaled = (k: number) => [Math.max(2, Math.round(w * k)), Math.max(2, Math.round(h * k))] as const;
    rt.ao.setSize(...scaled(b.ao));
    rt.fog.setSize(...scaled(b.fog));
    rt.mirror.setSize(...scaled(b.mirror));
    this.bloomMaps.forEach((t) => t.dispose());
    this.bloomMaps = Array.from({ length: b.blooms }, (_, i) => target(w >> (i + 1), h >> (i + 1)));
    this.shared.resolution.value.set(w, h);
    this.mats.fxaa.uniforms.texel!.value.set(1 / w, 1 / h);
    this.mats.ao.uniforms.texel!.value.set(1 / rt.ao.width, 1 / rt.ao.height);
    this.mats.motion.uniforms.fogTexel!.value.set(1 / rt.fog.width, 1 / rt.fog.height);
    this.cut();
  }

  render(frameDt: number, moving: readonly MovingBox[], beams: readonly Beam[]): void {
    const { renderer: r, layout: { stage }, mats, on } = this;
    r.info.reset();
    this.shared.time.value = (this.shared.time.value + frameDt) % 3600;
    if (this.sun.castShadow !== on.shadows) this.sun.castShadow = on.shadows;
    const m = mats.motion.uniforms;
    for (let i = 0; i < BOXES; i++) {
      const b = moving[i];
      if (b) { m.boxInverse!.value[i].copy(b.now).invert(); m.boxPrev!.value[i].copy(b.before); }
      else m.boxInverse!.value[i].makeTranslation(0, 1e6, 0);
    }
    const f = mats.fog.uniforms;
    for (let i = 0; i < BEAMS; i++) {
      const b = beams[i];
      if (b) { f.beamPos!.value[i].copy(b.position); f.beamDir!.value[i].copy(b.direction); f.beamColour!.value[i].copy(b.colour); }
      else f.beamColour!.value[i].setScalar(0);
    }
    this.camera.updateMatrixWorld();
    this.drawScene(this.camera, frameDt);
    r.setRenderTarget(null);
    r.setViewport(0, 0, stage.w, stage.h);
    this.draw(mats.fxaa);
    this.last = { drawCalls: r.info.render.calls, triangles: r.info.render.triangles };
  }

  stats(): RenderStats { return this.last; }

  destroy(): void {
    disposeTree(this.scene);
    disposeTree(this.fx);
    for (const t of [...Object.values(this.rt), ...this.bloomMaps]) { t.depthTexture?.dispose(); t.dispose(); }
    for (const m of Object.values(this.mats)) m.dispose();
    this.quad.geometry.dispose();
    this.shared.noise.value.dispose();
    (this.mats.finish.uniforms.tLut!.value as THREE.Texture | null)?.dispose();
    this.environment?.dispose();
    this.sun.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.canvas.remove();
  }

  private draw(material: THREE.ShaderMaterial): void {
    this.quad.material = material;
    this.renderer.render(this.quad, this.flat);
  }
  private to(t: THREE.WebGLRenderTarget, material: THREE.ShaderMaterial): void {
    this.renderer.setRenderTarget(t);
    this.draw(material);
  }

  private drawScene(camera: THREE.PerspectiveCamera, frameDt: number): void {
    const { renderer: r, mats, rt, on, mood } = this;
    if (!mood) return;
    // 1. Mirror image of the world above the water line.
    if (on.mirror) this.drawMirror(camera);
    else { r.setRenderTarget(rt.mirror); r.setClearColor(0x000000, 0); r.clear(); }
    // 2. Scene with cascaded shadows, in linear light.
    r.setRenderTarget(rt.scene);
    r.clear();
    r.render(this.scene, camera);
    // 3. Ambient occlusion.
    mats.ao.uniforms.invProj!.value.copy(camera.projectionMatrixInverse);
    mats.ao.uniforms.projScale!.value = (rt.ao.height * camera.projectionMatrix.elements[5]!) / 2;
    mats.applyAo.uniforms.strength!.value = on.ao ? 1 : 0;
    if (on.ao) this.to(rt.ao, mats.ao);
    this.to(rt.work, mats.applyAo);
    if (on.particles) r.render(this.fx, camera);
    // 4. Fog, shafts and beams.
    if (on.fog) {
      const f = mats.fog.uniforms;
      const shadow = this.sun.shadow as unknown as { map: THREE.WebGLRenderTarget | null; _cascadeData: THREE.Vector4[]; getMatrix(i: number): THREE.Matrix4 };
      f.invView!.value.copy(camera.matrixWorld);
      f.tShadow!.value = shadow.map?.depthTexture ?? null;
      f.shadowOn!.value = on.shadows && shadow.map ? 1 : 0;
      for (let i = 0; i < 2; i++) { f.shadowMatrix!.value[i].copy(shadow.getMatrix(i)); f.cascade!.value[i].copy(shadow._cascadeData[i]!); }
      this.to(rt.fog, mats.fog);
    }
    // 5. Motion blur from real motion since the last frame.
    const m = mats.motion.uniforms;
    const vp = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    m.invViewProj!.value.copy(vp).invert();
    m.prevViewProj!.value.copy(this.before);
    // The shutter stays open for half of a 60 Hz frame, whatever the frame rate is.
    m.shutter!.value = on.motionBlur && !this.fresh && frameDt > 0 ? Math.min(1.2, (0.55 / 60) / frameDt) : 0;
    m.fogOn!.value = on.fog ? 1 : 0;
    this.to(rt.blur, mats.motion);
    if (frameDt > 0 || this.fresh) this.before.copy(vp);
    this.fresh = false;
    // 6. Bloom.
    if (on.bloom) this.drawBloom();
    // 7. ACES and the colour table. Anti-aliasing happens on the way to the screen.
    const e = mats.finish.uniforms;
    e.tBloom!.value = this.bloomMaps[0]!.texture;
    e.bloom!.value = on.bloom ? mood.bloom : 0;
    e.grade!.value = on.grade ? 1 : 0;
    this.to(rt.out, mats.finish);
  }

  private drawBloom(): void {
    const { down, up } = this.mats;
    const maps = this.bloomMaps;
    let from: THREE.WebGLRenderTarget = this.rt.blur;
    maps.forEach((to, i) => {
      down.uniforms.tColour!.value = from.texture;
      down.uniforms.texel!.value.set(1 / from.width, 1 / from.height);
      down.uniforms.threshold!.value = i === 0 ? 1.15 : 0;
      this.to(to, down);
      from = to;
    });
    for (let i = maps.length - 1; i > 0; i--) {
      up.uniforms.tColour!.value = maps[i]!.texture;
      up.uniforms.texel!.value.set(0.5 / maps[i]!.width, 0.5 / maps[i]!.height);
      up.uniforms.gain!.value = 0.85;
      this.to(maps[i - 1]!, up);
    }
  }

  /** Mirrors the camera in the plane y = 0 and clips everything below it. */
  private drawMirror(camera: THREE.PerspectiveCamera): void {
    const { renderer: r } = this;
    const c = this.mirrorCamera;
    const eye = camera.getWorldPosition(new THREE.Vector3());
    const look = camera.getWorldDirection(new THREE.Vector3());
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
    c.position.set(eye.x, -eye.y, eye.z);
    c.up.set(up.x, -up.y, up.z);
    c.lookAt(eye.x + look.x, -(eye.y + look.y), eye.z + look.z);
    c.near = camera.near;
    c.far = camera.far;
    c.projectionMatrix.copy(camera.projectionMatrix);
    c.updateMatrixWorld();
    this.shared.mirrorMatrix.value
      .set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(c.projectionMatrix)
      .multiply(c.matrixWorldInverse);
    // Oblique near plane, after Lengyel, so nothing under the surface leaks into the image.
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0).applyMatrix4(c.matrixWorldInverse);
    const clip = new THREE.Vector4(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const e = c.projectionMatrix.elements;
    const q = new THREE.Vector4((Math.sign(clip.x) + e[8]!) / e[0]!, (Math.sign(clip.y) + e[9]!) / e[5]!, -1, (1 + e[10]!) / e[14]!);
    clip.multiplyScalar(2 / clip.dot(q));
    e[2] = clip.x; e[6] = clip.y; e[10] = clip.z + 1 - 0.003; e[14] = clip.w;
    c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
    r.shadowMap.autoUpdate = false;
    r.setRenderTarget(this.rt.mirror);
    r.setClearColor(0x000000, 1);
    r.clear();
    r.render(this.scene, c);
    r.shadowMap.autoUpdate = true;
  }
}
