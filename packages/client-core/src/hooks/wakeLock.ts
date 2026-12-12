import { useEffect } from 'react';

interface ScreenWakeLock {
  request(type: 'screen'): Promise<{ release(): Promise<void> }>;
}

type VisibilityDocument = Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'>;

/**
 * Holds a screen wake lock while the page is visible. The browser drops the lock whenever the page is hidden, so it is
 * requested again on every return to visible. A missing API or a refused request (low battery, unsupported browser)
 * just leaves the screen to sleep as usual. Returns the function that stops it.
 */
export function keepScreenAwake({
  wakeLock,
  doc,
}: {
  wakeLock: ScreenWakeLock | undefined;
  doc: VisibilityDocument;
}): () => void {
  if (!wakeLock) return () => {};
  let sentinel: { release(): Promise<void> } | null = null;
  let stopped = false;

  const request = () => {
    if (doc.visibilityState !== 'visible') return;
    wakeLock
      .request('screen')
      .then((next) => {
        if (stopped) {
          next.release().catch(() => {});
          return;
        }
        sentinel?.release().catch(() => {});
        sentinel = next;
      })
      .catch(() => {});
  };

  doc.addEventListener('visibilitychange', request);
  request();
  return () => {
    stopped = true;
    doc.removeEventListener('visibilitychange', request);
    sentinel?.release().catch(() => {});
    sentinel = null;
  };
}

/** Keeps the screen awake while `enabled` is true, for example while a game is in progress. */
export function useWakeLock(enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return;
    return keepScreenAwake({ wakeLock: navigator.wakeLock, doc: document });
  }, [enabled]);
}
