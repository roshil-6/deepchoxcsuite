import { useEffect, useState } from 'preact/hooks';

interface InstallEvent extends Event { prompt(): Promise<unknown> }
let waiting: InstallEvent | null = null;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((f) => f());
// Browsers offer this once, early, so it is caught before any page is drawn.
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); waiting = e as InstallEvent; tell(); });
addEventListener('appinstalled', () => { waiting = null; tell(); });

/** Shown only while the browser can really install the site. */
export function InstallButton() {
  const [, redraw] = useState(0);
  useEffect(() => { const f = () => redraw((n) => n + 1); listeners.add(f); return () => { listeners.delete(f); }; }, []);
  if (!waiting) return null;
  return <button class="btn" onClick={() => { const e = waiting; waiting = null; tell(); void e?.prompt(); }}>Install as an app</button>;
}
