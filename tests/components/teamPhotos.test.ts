import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { prefixBasePath } from '../../utils/nextBasePath';
import { personPhotoUrl } from '../../utils/projectPhotos';
import { loadTeamPhotos, type TeamPhoto } from '../../utils/teamPhotos';

const url = (id: number) => personPhotoUrl('team', 'Person ' + id)!;
const image = () =>
  new Response(Uint8Array.of(255, 216, 255), { headers: { 'content-type': 'image/jpeg' } });
const absent = (reason: string) =>
  new Response(null, {
    status: 204,
    headers: { 'X-Roadmap-Photo-Status': reason },
  });

test('project and photo URLs keep a reverse proxy subdirectory exactly once', async (t) => {
  const original = { ...process.env };
  t.after(() => {
    for (const key of ['NEXT_PUBLIC_DEPLOYMENT_ENV', 'NEXT_PUBLIC_BASE_PATH_PROD']) {
      if (original[key] === undefined) delete process.env[key];
      else process.env[key] = original[key];
    }
  });
  process.env.NEXT_PUBLIC_DEPLOYMENT_ENV = 'production';
  process.env.NEXT_PUBLIC_BASE_PATH_PROD = '/portfolio/';
  const target = prefixBasePath('/project/18?roadmapInstance=team');
  assert.equal(target, '/portfolio/project/18?roadmapInstance=team');
  assert.equal(prefixBasePath(target), target);
  const requested: string[] = [];
  t.mock.method(globalThis, 'fetch', async (path: string) => {
    requested.push(path);
    return absent('microsoft-sign-in');
  });
  const results: TeamPhoto[] = [];
  const loader = loadTeamPhotos([url(1), '/api/user-photo?person=outside'], (_, photo) =>
    results.push(photo)
  );
  await setImmediate();
  assert.deepEqual(requested, ['/portfolio/api/user-photo?person=Person+1&roadmapInstance=team']);
  assert.deepEqual(results, [{ status: 'missing' }]);
  loader.dispose();
});

test('a failed first photo never hides later members and retry only reloads transient failures', async (t) => {
  const requested: string[] = [];
  const results = new Map<string, TeamPhoto>();
  const responses = [
    absent('microsoft-unavailable'),
    image(),
    absent('not-found'),
    absent('no-unique-account'),
    image(),
  ];
  t.mock.method(globalThis, 'fetch', async (path: string, options: RequestInit) => {
    requested.push(path);
    assert.equal(options.credentials, 'same-origin');
    assert.equal(options.redirect, 'error');
    return responses.shift();
  });
  const revoked = t.mock.method(URL, 'revokeObjectURL');
  const urls = [url(0), url(1), url(2), url(3)];
  const loader = loadTeamPhotos(
    [...urls, url(1), null, undefined, 'https://example.org/api/user-photo?person=1', '/api/other'],
    (path, photo) => results.set(path, photo)
  );
  await setImmediate();
  assert.deepEqual(requested, urls);
  assert.deepEqual(
    urls.map((path) => results.get(path)?.status),
    ['retry', 'ready', 'missing', 'missing']
  );
  const previous = results.get(url(1))?.src;
  assert.ok(previous?.startsWith('blob:'));
  loader.retry();
  loader.retry();
  assert.equal(results.get(url(0))?.status, 'loading');
  await setImmediate();
  assert.deepEqual(requested, [...urls, url(0)]);
  assert.equal(results.get(url(0))?.status, 'ready');
  assert.equal(results.get(url(1))?.src, previous);
  assert.equal(revoked.mock.callCount(), 0);
  loader.dispose();
  assert.deepEqual(
    revoked.mock.calls.map((call) => call.arguments[0]),
    [previous, results.get(url(0))?.src]
  );
});

test('expired photo access leaves initials and only temporary failures can be retried', async (t) => {
  const results = new Map<string, TeamPhoto>();
  const responses = [
    absent('microsoft-sign-in'),
    absent('microsoft-denied'),
    new Response(null, { status: 401 }),
    new Response(null, { status: 403 }),
    new Response(null, { status: 502 }),
    new Response('<html>'),
  ];
  t.mock.method(globalThis, 'fetch', async () => {
    const response = responses.shift();
    if (!response) throw Error('offline');
    return response;
  });
  const urls = Array.from({ length: 7 }, (_, index) => url(index));
  const loader = loadTeamPhotos(urls, (path, photo) => results.set(path, photo));
  await setImmediate();
  assert.deepEqual(
    urls.map((path) => results.get(path)?.status),
    ['missing', 'denied', 'missing', 'missing', 'retry', 'missing', 'retry']
  );
  results.clear();
  loader.retry();
  await setImmediate();
  assert.deepEqual([...results.keys()], [url(4), url(6)]);
  loader.dispose();
});

test('leaving the project cancels queued and in-flight lookups and ignores late responses', async (t) => {
  const signals: AbortSignal[] = [];
  const pending: Array<(response: Response) => void> = [];
  t.mock.method(globalThis, 'fetch', (_: string, { signal }: RequestInit) => {
    signals.push(signal!);
    return new Promise<Response>((resolve) => pending.push(resolve));
  });
  const onChange = t.mock.fn();
  const create = t.mock.method(URL, 'createObjectURL');
  const loader = loadTeamPhotos(
    Array.from({ length: 12 }, (_, index) => url(index)),
    onChange
  );
  assert.equal(pending.length, 4);
  loader.dispose();
  for (const finish of pending) finish(image());
  await setImmediate();
  assert.equal(signals.length, 4);
  assert.ok(signals.every((signal) => signal.aborted));
  assert.equal(onChange.mock.callCount(), 0);
  assert.equal(create.mock.callCount(), 0);
});
