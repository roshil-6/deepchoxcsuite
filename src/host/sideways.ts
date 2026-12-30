import { useEffect, useState } from 'preact/hooks';

/** A phone or tablet held upright. Games are only playable sideways there; a mouse and keyboard may use any window. */
const UPRIGHT = '(pointer: coarse) and (orientation: portrait)';
const COARSE = '(pointer: coarse)';
type Lockable = ScreenOrientation & { lock?: (to: 'landscape') => Promise<void> };
const orientation = () => screen.orientation as Lockable | undefined;

export const isUpright = () => matchMedia(UPRIGHT).matches;

export function useUpright(): boolean {
  const [upright, set] = useState(isUpright);
  useEffect(() => {
    const q = matchMedia(UPRIGHT);
    const change = () => set(q.matches);
    change();
    q.addEventListener('change', change);
    return () => q.removeEventListener('change', change);
  }, []);
  return upright;
}

/** Whether the browser can turn the screen for the player. iPhones cannot, so there the player turns the phone. */
export const canTurn = () => !!document.fullscreenEnabled && typeof orientation()?.lock === 'function';

/** Full screen and sideways. Needs a recent tap. Browsers that refuse either one simply carry on. */
export async function goSideways(el: HTMLElement): Promise<void> {
  if (!matchMedia(COARSE).matches) return;
  try { if (!document.fullscreenElement) await el.requestFullscreen({ navigationUI: 'hide' }); } catch { /* not offered here */ }
  try { await orientation()?.lock?.('landscape'); } catch { /* not offered here */ }
}
export function letGo(): void {
  try { orientation()?.unlock(); } catch { /* was never locked */ }
}
