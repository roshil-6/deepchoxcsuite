import type * as THREE from 'three';

export interface Patch {
  /** Name for the program cache. Same key must mean same shader text. */
  key: string;
  uniforms?: Record<string, THREE.IUniform>;
  vertexHead?: string;
  fragmentHead?: string;
  /** Code placed straight after a named chunk, or instead of it with `=name`. */
  vertex?: Record<string, string>;
  fragment?: Record<string, string>;
}
const splice = (src: string, head: string, edits: Record<string, string>) => {
  let out = src.replace('#include <common>', `#include <common>\n${head}`);
  for (const [name, code] of Object.entries(edits)) {
    const swap = name.startsWith('=');
    const chunk = `#include <${swap ? name.slice(1) : name}>`;
    if (!out.includes(chunk)) throw new Error(`Shader chunk not found: ${chunk}`);
    out = out.replace(chunk, swap ? code : `${chunk}\n${code}`);
  }
  return out;
};

/** Adds code to a built-in material while keeping its lighting, shadows and environment. */
export function patch<T extends THREE.Material>(material: T, p: Patch): T {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, p.uniforms);
    shader.vertexShader = splice(shader.vertexShader, p.vertexHead ?? '', p.vertex ?? {});
    shader.fragmentShader = splice(shader.fragmentShader, p.fragmentHead ?? '', p.fragment ?? {});
  };
  material.customProgramCacheKey = () => p.key;
  return material;
}
