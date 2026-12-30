/** Registers the service worker and hands it files that loaded before it took control. */
export function registerOffline(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  const share = () => {
    const urls = performance.getEntriesByType('resource').map((e) => e.name).filter((u) => u.startsWith(location.origin));
    navigator.serviceWorker.controller?.postMessage({ type: 'cache', urls });
  };
  navigator.serviceWorker.addEventListener('controllerchange', share);
  navigator.serviceWorker.register('/sw.js').catch((e: unknown) => console.warn('Offline play unavailable', e));
}
