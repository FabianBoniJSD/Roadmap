import { useEffect, useState } from 'react';
import { prefixBasePath } from '@/utils/nextBasePath';
import type { ReleaseSummary } from '@/utils/releaseNotes';

export const RELEASES_CHANGED = 'roadmap-releases-changed';
const memory = new Map<string, string>();
const storageKey = (readerKey: string) => 'roadmap.release.seen:' + prefixBasePath('/') + readerKey;

export function lastVisit(readerKey: string) {
  const key = storageKey(readerKey);
  try {
    return localStorage.getItem(key) || memory.get(key) || '';
  } catch {
    return memory.get(key) || '';
  }
}

export function markVisited({ readerKey, latest }: ReleaseSummary) {
  if (!latest || !readerKey || latest <= lastVisit(readerKey)) return;
  const key = storageKey(readerKey);
  memory.set(key, latest);
  try {
    localStorage.setItem(key, latest);
  } catch {
    // With storage disabled, keep the marker in this tab until the next reload.
  }
}

export function useNewRelease(enabled: boolean) {
  const [unread, setUnread] = useState(false);
  useEffect(() => {
    setUnread(false);
    if (!enabled) return;
    let controller: AbortController | undefined;
    let summary: ReleaseSummary | undefined;
    let lastFetch = 0;
    const sync = () => {
      setUnread(Boolean(summary?.latest && summary.latest > lastVisit(summary.readerKey)));
    };
    const refresh = async () => {
      if (document.visibilityState === 'hidden') return;
      controller?.abort();
      const request = new AbortController();
      controller = request;
      lastFetch = Date.now();
      try {
        const response = await fetch(prefixBasePath('/api/release-notes?latest=1'), {
          signal: request.signal,
          credentials: 'same-origin',
        });
        const data = response.ok ? await response.json() : null;
        if (request.signal.aborted) return;
        summary = data;
        sync();
      } catch {
        // A missing indicator must never prevent access to the roadmap.
      }
    };
    const check = () => {
      if (Date.now() - lastFetch > 60_000) void refresh();
    };
    void refresh();
    const timer = window.setInterval(check, 5 * 60_000);
    window.addEventListener('storage', sync);
    window.addEventListener(RELEASES_CHANGED, refresh);
    document.addEventListener('visibilitychange', check);
    return () => {
      controller?.abort();
      window.clearInterval(timer);
      window.removeEventListener('storage', sync);
      window.removeEventListener(RELEASES_CHANGED, refresh);
      document.removeEventListener('visibilitychange', check);
    };
  }, [enabled]);
  return enabled && unread;
}
