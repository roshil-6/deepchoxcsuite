import { useEffect, useState } from 'preact/hooks';
import { Store, type SaveData } from '@/sdk/store';

let kv: Storage | null = null;
try { kv = localStorage; } catch { /* blocked by the browser */ }
export const store = new Store(kv);

export function useSave(): SaveData {
  const [data, set] = useState(store.get);
  useEffect(() => {
    const sync = () => set(store.get());
    sync();
    return store.subscribe(sync);
  }, []);
  return data;
}

const system = matchMedia('(prefers-reduced-motion: reduce)');
export const isReduced = (): boolean => {
  const m = store.get().settings.motion;
  return m === 'system' ? system.matches : m === 'reduced';
};
/** Mirrors the motion setting onto <html>, where both CSS and the router read it. */
export function syncMotion(): void {
  const apply = () => { document.documentElement.dataset.motion = isReduced() ? 'reduced' : 'full'; };
  apply();
  store.subscribe(apply);
  system.addEventListener('change', apply);
}
