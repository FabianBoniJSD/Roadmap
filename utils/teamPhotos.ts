import { prefixBasePath } from './nextBasePath';

type PhotoStatus = 'sign-in' | 'denied' | 'retry' | 'missing';
export type TeamPhoto =
  { status: 'ready'; src: string } | { status: PhotoStatus | 'loading'; src?: never };

// An <img> cannot distinguish an absent picture from an expired Microsoft
// grant. Read the response once and use that same image for the portrait.
async function readPhoto(url: string, signal: AbortSignal): Promise<Blob | PhotoStatus> {
  const response = await fetch(url, {
    headers: { Accept: 'image/*' },
    credentials: 'same-origin',
    redirect: 'error',
    signal,
  });
  const status = response.headers.get('X-Roadmap-Photo-Status');
  if (status === 'microsoft-sign-in' || response.status === 401) return 'sign-in';
  if (status === 'microsoft-denied') return 'denied';
  if (status === 'microsoft-unavailable' || response.status === 429 || response.status >= 500)
    return 'retry';
  if (response.status === 200 && response.headers.get('content-type')?.startsWith('image/')) {
    const blob = await response.blob();
    if (blob.size) return blob;
  }
  return 'missing';
}

// Each project view owns its requests and object URLs. Keep the number of
// concurrent directory lookups bounded, even for large teams and retries.
export function loadTeamPhotos(
  urls: (string | null | undefined)[],
  onChange: (url: string, photo: TeamPhoto) => void
) {
  const endpoint = prefixBasePath('/api/user-photo') + '?';
  const queue = Array.from(
    new Set(urls.filter((url): url is string => !!url?.startsWith(endpoint)))
  );
  const controller = new AbortController();
  const { signal } = controller;
  const allocated: string[] = [];
  const failed = new Set<string>();
  let active = 0;

  async function load(url: string) {
    const result = await readPhoto(url, signal).catch(() => 'retry' as const);
    if (signal.aborted) return;
    if (typeof result === 'string') {
      if (result === 'retry') failed.add(url);
      onChange(url, { status: result });
    } else {
      const src = URL.createObjectURL(result);
      allocated.push(src);
      onChange(url, { status: 'ready', src });
    }
  }

  function run() {
    while (active < 4 && queue.length && !signal.aborted) {
      active++;
      void load(queue.shift()!).finally(() => {
        active--;
        run();
      });
    }
  }
  run();

  return {
    retry() {
      if (signal.aborted) return;
      for (const url of failed) {
        onChange(url, { status: 'loading' });
        queue.push(url);
      }
      failed.clear();
      run();
    },
    dispose() {
      controller.abort();
      allocated.forEach((src) => URL.revokeObjectURL(src));
    },
  };
}
