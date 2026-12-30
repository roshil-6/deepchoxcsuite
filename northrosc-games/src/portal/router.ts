import { flushSync } from 'preact/compat';
import { useEffect, useState } from 'preact/hooks';

export interface Route { path: string; query: URLSearchParams }
const read = (): Route => ({ path: location.pathname.replace(/\/+$/, '') || '/', query: new URLSearchParams(location.search) });
const listeners = new Set<(r: Route) => void>();
const emit = () => { const r = read(); listeners.forEach((fn) => fn(r)); };

const COVER = 'game-cover';

/** `cover` is the tile artwork that should grow into the next page's artwork. */
export function navigate(to: string, opts: { replace?: boolean; cover?: HTMLElement | null } = {}): void {
  if (to === location.pathname + location.search) return;
  const samePage = new URL(to, location.href).pathname === location.pathname;
  const go = () => {
    history[opts.replace ? 'replaceState' : 'pushState'](null, '', to);
    flushSync(emit);
    if (!samePage) {
      scrollTo(0, 0);
      // Screen readers and keyboards land on the new page, not on a removed link.
      document.querySelector<HTMLElement>('main h1')?.focus({ preventScroll: true });
    }
  };
  const still = document.documentElement.dataset.motion === 'reduced';
  if (samePage || still || !document.startViewTransition) return go();
  const { cover } = opts;
  if (cover) cover.style.viewTransitionName = COVER;
  const t = document.startViewTransition(() => {
    if (cover) cover.style.viewTransitionName = '';
    go();
  });
  // A second click skips the first transition, which rejects these harmlessly.
  t.ready.catch(() => {});
  t.finished.catch(() => {});
}

export function useRoute(): Route {
  const [route, set] = useState(read);
  useEffect(() => {
    listeners.add(set);
    addEventListener('popstate', emit);
    const click = (e: MouseEvent) => {
      const a = (e.target as Element).closest?.('a');
      if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || a.target || a.origin !== location.origin) return;
      e.preventDefault();
      navigate(a.pathname + a.search, { cover: a.querySelector<HTMLElement>('[data-cover]') });
    };
    document.addEventListener('click', click);
    return () => {
      listeners.delete(set);
      removeEventListener('popstate', emit);
      document.removeEventListener('click', click);
    };
  }, []);
  return route;
}
