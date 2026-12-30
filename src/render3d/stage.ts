import * as THREE from 'three';
import type { Layout } from '@/sdk/layout';
import { QUALITY, type QualityTier } from '@/sdk/quality';
import type { RenderStats } from '@/sdk/types';

/** Frees GPU memory for everything under `root`. */
export function disposeTree(root: THREE.Object3D): void {
  root.traverse((o) => {
    if (o instanceof THREE.InstancedMesh) o.dispose();
    const m = o as THREE.Mesh;
    m.geometry?.dispose();
    for (const mat of m.material ? [m.material].flat() : []) {
      for (const v of Object.values(mat)) if (v instanceof THREE.Texture) v.dispose();
      mat.dispose();
    }
  });
}

export function createRenderer(canvas: HTMLCanvasElement, tier: QualityTier): THREE.WebGLRenderer {
  const r = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  r.outputColorSpace = THREE.SRGBColorSpace;
  r.toneMapping = THREE.ACESFilmicToneMapping;
  r.shadowMap.enabled = true;
  r.shadowMap.type = THREE.PCFShadowMap;
  r.setPixelRatio(Math.min(devicePixelRatio, QUALITY[tier].pixelRatio));
  // Post passes render several times per frame, so count them together.
  r.info.autoReset = false;
  return r;
}

/** HDR lighting environment made from a scene (usually the game's own sky). */
export function environmentFrom(renderer: THREE.WebGLRenderer, scene: THREE.Scene): THREE.WebGLRenderTarget {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const target = pmrem.fromScene(scene, 0.03);
  pmrem.dispose();
  return target;
}

/** Owns the canvas and draws one camera. */
export class Stage3D {
  readonly canvas = document.createElement('canvas');
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  private environment: THREE.WebGLRenderTarget | null = null;
  private last: RenderStats = { drawCalls: 0, triangles: 0 };

  constructor(container: HTMLElement, layout: Layout, tier: QualityTier, fov = 60) {
    container.append(this.canvas);
    this.renderer = createRenderer(this.canvas, tier);
    this.camera = new THREE.PerspectiveCamera(fov, 1, 0.1, 2000);
    this.resize(layout);
  }

  light(environment: THREE.Scene): void {
    this.environment?.dispose();
    this.environment = environmentFrom(this.renderer, environment);
    this.scene.environment = this.environment.texture;
  }

  resize({ stage }: Layout): void {
    this.renderer.setSize(stage.w, stage.h);
    this.camera.aspect = stage.w / stage.h;
    this.camera.updateProjectionMatrix();
  }

  setQuality(tier: QualityTier): void {
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, QUALITY[tier].pixelRatio));
  }

  render(): void {
    this.renderer.info.reset();
    this.renderer.render(this.scene, this.camera);
    this.last = { drawCalls: this.renderer.info.render.calls, triangles: this.renderer.info.render.triangles };
  }

  stats(): RenderStats { return this.last; }

  destroy(): void {
    disposeTree(this.scene);
    this.environment?.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.canvas.remove();
  }
}
