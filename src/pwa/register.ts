/** Registers the service worker and reports when a newer build is ready. Production only (main.tsx). */

/** Ask for a new build at most this often while the app stays open. */
export const UPDATE_CHECK_MS = 30 * 60_000;

export interface AppUpdates {
  /** Calls `onReady` once a newer build is installed and waiting. Returns the unsubscribe. */
  subscribe(onReady: () => void): () => void;
  /** Switches to the waiting build and reloads this page. */
  apply(): void;
}

interface Env {
  serviceWorker: ServiceWorkerContainer | undefined;
  document: Pick<Document, 'visibilityState' | 'addEventListener'>;
  reload: () => void;
  now: () => number;
}

const browserEnv = (): Env => ({
  serviceWorker: 'serviceWorker' in navigator ? navigator.serviceWorker : undefined,
  document,
  reload: () => window.location.reload(),
  now: () => Date.now(),
});

export function registerServiceWorker(env: Env = browserEnv()): AppUpdates {
  const listeners = new Set<() => void>();
  let waiting: ServiceWorker | null = null;
  let applying = false;
  const sw = env.serviceWorker;

  const ready = (worker: ServiceWorker) => {
    waiting = worker;
    listeners.forEach((l) => l());
  };

  /** The very first install is not an update: it has no older build (no controller) to replace. */
  const watch = (worker: ServiceWorker | null) => {
    if (worker === null) return;
    worker.addEventListener('statechange', () => {
      if (worker.state === 'installed' && sw?.controller) ready(worker);
    });
  };

  if (sw !== undefined) {
    sw.addEventListener('controllerchange', () => {
      // Only the page that asked reloads; another open tab keeps what it is showing.
      if (applying) env.reload();
    });
    sw.register('/sw.js').then(
      (registration) => {
        if (registration.waiting !== null && sw.controller) ready(registration.waiting);
        watch(registration.installing);
        registration.addEventListener('updatefound', () => watch(registration.installing));
        let checkedAt = env.now();
        env.document.addEventListener('visibilitychange', () => {
          if (env.document.visibilityState !== 'visible' || env.now() - checkedAt < UPDATE_CHECK_MS) return;
          checkedAt = env.now();
          registration.update().catch(() => {}); // offline: the next return to the app asks again
        });
      },
      () => {}, // blocked (private mode) or unsupported: the app works as a plain page
    );
  }

  return {
    subscribe(onReady) {
      listeners.add(onReady);
      if (waiting !== null) onReady();
      return () => listeners.delete(onReady);
    },
    apply() {
      applying = true;
      // A worker that is no longer waiting (another tab switched already) sends no controllerchange here.
      if (waiting === null || waiting.state !== 'installed') env.reload();
      else waiting.postMessage('activate-update');
    },
  };
}
