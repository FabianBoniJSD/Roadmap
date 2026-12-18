import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ADMIN_SESSION_CHANGED_EVENT,
  getAdminSessionState,
  refreshSessionOnFocus,
} from '../../utils/auth';

test('missing sessions are cached and stale metadata cannot trigger a refresh loop', async () => {
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const originalFetch = globalThis.fetch;
  const events = new EventTarget();
  const values = new Map<string, string>();
  let requests = 0;
  let changeEvents = 0;
  const eventRefreshes: Array<Promise<unknown>> = [];

  const sessionStorage: Storage = {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: (key: string) => values.get(key) ?? null,
    key: (index: number) => Array.from(values.keys())[index] ?? null,
    removeItem: (key: string) => {
      values.delete(key);
    },
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
  };
  const windowMock = Object.assign(events, {
    location: { search: '' },
    sessionStorage,
  });

  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: windowMock,
  });
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: { cookie: '' },
  });
  globalThis.fetch = async () => {
    requests += 1;
    return new Response(
      JSON.stringify({ authenticated: false, isAdmin: false, error: 'No token provided' }),
      { status: 403, headers: { 'Content-Type': 'application/json' } }
    );
  };
  events.addEventListener(ADMIN_SESSION_CHANGED_EVENT, () => {
    changeEvents += 1;
    eventRefreshes.push(getAdminSessionState(true));
  });

  try {
    // A normal anonymous visit is cached without announcing a state change.
    assert.equal(await getAdminSessionState(), null);
    assert.equal(await getAdminSessionState(), null);
    assert.equal(requests, 1);
    assert.equal(changeEvents, 0);

    // If stale display metadata exists, it is removed and announced exactly once. The listener's
    // forced refresh reuses the request that emitted the event instead of starting a loop.
    sessionStorage.setItem('adminUsername', 'Stale User');
    assert.equal(await getAdminSessionState(true), null);
    await Promise.all(eventRefreshes);
    assert.equal(sessionStorage.getItem('adminUsername'), null);
    assert.equal(requests, 2);
    assert.equal(changeEvents, 1);
    assert.equal(await getAdminSessionState(), null);
    assert.equal(requests, 2);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
    else delete (globalThis as { window?: unknown }).window;
    if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument);
    else delete (globalThis as { document?: unknown }).document;
  }
});

test('refocusing the overview rechecks a logout during a pending session request', async (t) => {
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { location: { search: '' } },
  });
  t.after(() => {
    if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
    else delete (globalThis as { window?: unknown }).window;
  });

  let finish!: (response: Response) => void;
  const pending = new Promise<Response>((resolve) => {
    finish = resolve;
  });
  const requests = t.mock.method(
    globalThis,
    'fetch',
    async () => new Response(null, { status: 403 })
  );
  requests.mock.mockImplementationOnce(() => pending);
  const previous = getAdminSessionState(true);
  const focused = refreshSessionOnFocus();
  finish(Response.json({ authenticated: true, username: 'Old session' }));
  assert.equal((await previous)?.authenticated, true);
  assert.equal(await focused, null);
  assert.equal(requests.mock.callCount(), 2);
  assert.equal(await getAdminSessionState(), null);
});
