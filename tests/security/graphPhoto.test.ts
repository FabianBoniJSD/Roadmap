import assert from 'node:assert/strict';
import test from 'node:test';
import { forgetPhotoGrant, readGraphPhoto, rememberPhotoGrant } from '../../utils/graphPhoto';
import { readProfilePhoto } from '../../utils/readProfilePhoto';
import { clientDataService as service } from '../../utils/clientDataService';

const jpeg = Uint8Array.of(255, 216, 255, 224, 0, 16, 74, 70, 73, 70, 0, 1);
const upn = 'mia.mueller@example.org';
const session = 'test-session';
const token = 'synthetic-token';
const signIn = { image: null, reason: 'microsoft-sign-in' };
const unavailable = { image: null, reason: 'microsoft-unavailable' };

test('photo access is tied to the login, has a fixed Graph destination and never follows a redirect', async (t) => {
  t.after(() => forgetPhotoGrant(session));
  const calls: { url: string; options: RequestInit }[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    calls.push({ url, options });
    return new Response(jpeg);
  });
  for (const expires of [0, 30, NaN]) {
    rememberPhotoGrant(session, token, expires);
    assert.deepEqual(await readGraphPhoto(session, true), signIn);
  }
  rememberPhotoGrant(session, token, 1800);
  assert.deepEqual(await readGraphPhoto('other-session', true), signIn);
  for (const input of [
    undefined,
    'Mia Müller',
    'org\\user',
    'https://bad.example/a@b',
    '../me@evil.test',
    'x@a.com?foo',
  ]) {
    assert.equal(await readGraphPhoto(session, false, input), null);
  }
  assert.equal(calls.length, 0);
  assert.equal(
    (await readGraphPhoto(session, false, upn.toUpperCase()))?.image?.type,
    'image/jpeg'
  );
  assert.equal(
    (await readGraphPhoto(session, true, 'unrelated@example.org'))?.image?.type,
    'image/jpeg'
  );
  forgetPhotoGrant(session);
  assert.deepEqual(await readGraphPhoto(session, true), signIn);
  assert.deepEqual(
    calls.map(({ url }) => url),
    [
      'https://graph.microsoft.com/v1.0/users/mia.mueller%40example.org/photos/96x96/$value',
      'https://graph.microsoft.com/v1.0/me/photos/96x96/$value',
    ]
  );
  for (const { options } of calls) {
    assert.equal(options.redirect, 'error');
    assert.equal(options.cache, 'no-store');
    assert.ok(options.signal);
    const headers = new Headers(options.headers);
    assert.equal(headers.get('authorization'), 'Bearer ' + token);
    assert.equal(headers.get('cookie'), null);
  }
});

test('a missing thumbnail may use the original but an invalid grant, oversized body or HTML never returns an image', async (t) => {
  rememberPhotoGrant(session, token, 1800);
  t.after(() => forgetPhotoGrant(session));
  let result = () => new Response(null, { status: 404 });
  const urls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    urls.push(url);
    if (url.endsWith('/photo/$value')) return new Response(jpeg);
    return result();
  });
  const read = () => readGraphPhoto(session, true);
  assert.equal((await read())?.image?.type, 'image/jpeg');
  assert.equal(urls.length, 2);
  result = () => new Response('<html>login</html>', { headers: { 'Content-Type': 'image/png' } });
  assert.deepEqual(await read(), unavailable);
  result = () => new Response(jpeg, { headers: { 'Content-Length': '2000000' } });
  assert.deepEqual(await read(), unavailable);
  result = () =>
    new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(jpeg);
          controller.enqueue(new Uint8Array(1_000_000));
          controller.close();
        },
      })
    );
  assert.deepEqual(await read(), unavailable);
  for (const [status, expected] of [
    [403, { image: null, reason: 'microsoft-denied' }],
    [429, unavailable],
    [401, signIn],
  ] as const) {
    result = () => new Response(null, { status });
    assert.deepEqual(await read(), expected);
  }
  assert.deepEqual(await read(), signIn);
  assert.equal(urls.length, 8);
});

test('an old session can recover multiple distinct photos without confusing a missing photo with a missing grant', async (t) => {
  t.after(() => forgetPhotoGrant(session));
  const others = ['missing@example.org', 'second@example.org', 'third@example.org'];
  const read = (person: string) => readGraphPhoto(session, false, person);
  const requests: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    const person = decodeURIComponent(new URL(url).pathname.split('/')[3]);
    requests.push(person);
    const index = others.indexOf(person);
    assert.ok(index >= 0);
    if (index === 0) return new Response(null, { status: 404 });
    return new Response(Uint8Array.of(...jpeg, index));
  });
  assert.equal(await read(''), null);
  assert.deepEqual(await Promise.all(others.map(read)), [signIn, signIn, signIn]);
  assert.equal(requests.length, 0);
  rememberPhotoGrant(session, token, 1800);
  const [first, second, third] = await Promise.all(others.map(read));
  assert.deepEqual(first, { image: null, reason: 'not-found' });
  assert.deepEqual(second.image?.bytes, Buffer.from([...jpeg, 1]));
  assert.deepEqual(third.image?.bytes, Buffer.from([...jpeg, 2]));
  assert.deepEqual(requests.sort(), [others[0], ...others]);
  forgetPhotoGrant(session);
  assert.deepEqual(await read(others[1]), signIn);
});

test('logout while Graph is responding discards the image', async (t) => {
  rememberPhotoGrant(session, token, 1800);
  t.after(() => forgetPhotoGrant(session));
  t.mock.method(globalThis, 'fetch', async () => {
    forgetPhotoGrant(session);
    return new Response(jpeg);
  });
  assert.deepEqual(await readGraphPhoto(session, false, upn), signIn);
});

test('the directory must establish an identity before Graph can be used, and SharePoint takes precedence', async (t) => {
  const base = process.env.INTERNAL_API_BASE_URL;
  process.env.INTERNAL_API_BASE_URL = 'http://127.0.0.1:3000';
  t.after(() => {
    if (base === undefined) delete process.env.INTERNAL_API_BASE_URL;
    else process.env.INTERNAL_API_BASE_URL = base;
  });
  const mail = { accountName: 'ORG\\mia', path: null, upn };
  let target: typeof mail | null = null;
  let local = false;
  t.mock.method(service, 'resolvePhotoTarget', async () => target);
  t.mock.method(service, 'sharePointFetch', async () =>
    local ? new Response(jpeg) : new Response(null, { status: 404 })
  );
  const seen: string[] = [];
  const graph = async (principal?: string) => {
    seen.push(principal);
    return {
      image: { bytes: Buffer.from(jpeg), type: 'image/jpeg' },
      source: 'microsoft-365' as const,
    };
  };
  const read = (name = 'Mia Müller') => readProfilePhoto(name, mail, 'M', true, graph);
  assert.equal((await read()).reason, 'no-unique-account');
  target = mail;
  local = true;
  assert.equal((await read()).source, 'sharepoint');
  local = false;
  assert.equal((await read('')).image, null);
  assert.deepEqual(seen, []);
  assert.equal((await read()).source, 'microsoft-365');
  assert.deepEqual(seen, [upn]);
});
