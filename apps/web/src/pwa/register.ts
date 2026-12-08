/**
The service worker registration, and the browser's install prompt.
*/

/**
The prompt Chromium offers once the client is installable.

The event is Chromium's own and is not in the DOM lib, so the part the app
uses is declared here.
*/
export interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

/**
Whether a change of controlling worker should reload the page.

Only a page that already had a controller reloads: on a first install the
worker's activation claims the page (`clients.claim()`), and reloading then
would bounce the reader for no reason. `alreadyRefreshed` makes it once-only,
so a worker that changes control again cannot loop the page.
*/
export function shouldReloadOnControllerChange(hadController: boolean, alreadyRefreshed: boolean): boolean {
  return hadController && !alreadyRefreshed;
}

/**
Registers the app's service worker.

Only in a production build: a worker in the dev server would serve a stale
shell over Vite's own modules and break hot reloading.

The worker is registered at the origin's root, so it controls the whole
site — which is why it is careful about what it answers (see `apps/web/sw/`).
*/
export function registerServiceWorker(): void {
  if (!('serviceWorker' in navigator) || !import.meta.env.PROD) return;

  const start = (): void => {
    const hadController = Boolean(navigator.serviceWorker.controller);
    let refreshed = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!shouldReloadOnControllerChange(hadController, refreshed)) return;
      refreshed = true;
      location.reload();
    });
    void navigator.serviceWorker
      .register('/sw.js', { scope: '/', type: 'classic' })
      .then((registration) => {
        // `update()` bypasses the HTTP cache for the worker script, so a new
        // build is discovered now rather than when the cached `/sw.js`
        // happens to expire. The worker still waits for the last old client
        // (no `skipWaiting`); if its activation takes control of this page,
        // the `controllerchange` reload above lands it on the new build.
        const checkForUpdate = (): void => {
          void registration.update().catch(() => {});
        };
        checkForUpdate();
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') checkForUpdate();
        });
      })
      .catch(() => {
        // A failed registration costs the offline shell and nothing else: the
        // app works online, and the browser tries again on the next load.
      });
  };

  if (document.readyState === 'complete') {
    start();
  } else {
    window.addEventListener('load', start, { once: true });
  }
}
