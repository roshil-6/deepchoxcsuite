import type * as RapierNs from '@dimforge/rapier3d-compat';

export type Rapier = typeof RapierNs;
let ready: Promise<Rapier> | null = null;

/** Rapier is a large WebAssembly module, so it downloads only when a game asks for it. */
export function loadPhysics(): Promise<Rapier> {
  ready ??= import('@dimforge/rapier3d-compat')
    .then(async (mod) => {
      await mod.init();
      return mod;
    })
    .catch((error: unknown) => {
      ready = null; // allow a retry after a network failure
      throw error;
    });
  return ready;
}
