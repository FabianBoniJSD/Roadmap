import assert from 'node:assert/strict';
import test from 'node:test';
import { buildAttachmentDownloadUrl } from '../../utils/attachmentUrls';
import { clientDataService as service } from '../../utils/clientDataService';
import { getInternalSharePointBaseUrl } from '../../utils/internalApiBaseUrl';

test('project links round-trip SharePoint URL fields and legacy text, rejecting unsafe targets', async (t) => {
  const url = 'https://example.org/Plan%20A?year=2026&view=all#top';
  const link = { id: '7', projectId: '42', title: 'Plan', url };
  const field = { __metadata: { type: 'SP.FieldUrlValue' }, Url: url, Description: link.title };
  const writes: unknown[] = [];
  let type = 'URL';
  t.mock.method(service, 'resolveListTitle', async () => 'Roadmap Project Links');
  t.mock.method(service, 'getListFieldTypes', async () => ({ Url: type }));
  const previousBase = process.env.INTERNAL_API_BASE_URL;
  process.env.INTERNAL_API_BASE_URL = 'http://localhost:3000';
  const previousSecret = process.env.INTERNAL_API_SECRET;
  process.env.INTERNAL_API_SECRET = 'test-only-internal-signature-key-123';
  t.after(() => {
    if (previousBase === undefined) delete process.env.INTERNAL_API_BASE_URL;
    else process.env.INTERNAL_API_BASE_URL = previousBase;
    if (previousSecret === undefined) delete process.env.INTERNAL_API_SECRET;
    else process.env.INTERNAL_API_SECRET = previousSecret;
  });
  t.mock.method(globalThis, 'fetch', async (path: string, init: RequestInit) => {
    if (path.endsWith('/_api/contextinfo')) {
      return Response.json({ FormDigestValue: 'digest', FormDigestTimeoutSeconds: 60 });
    }
    if (path.includes('ListItemEntityTypeFullName')) {
      return Response.json({ ListItemEntityTypeFullName: 'SP.Data.LinksListItem' });
    }
    if (init.method === 'POST') {
      const body = JSON.parse(String(init.body));
      writes.push(body.Url);
      return Response.json({ d: { ...body, Id: 7 } });
    }
    const items = [field, url, { Url: 'javascript:alert(1)' }].map((Url, index) => ({
      Id: 7 + index,
      Title: link.title,
      ProjectId: '42',
      Url,
    }));
    return Response.json(path.includes('$top=') ? { d: { results: items } } : { value: items });
  });
  const expected = [link, { ...link, id: '8' }];
  assert.deepEqual(await service.getProjectLinks('42'), expected);
  assert.deepEqual(await service['fetchAllProjectLinks'](), expected);
  assert.deepEqual(await service.createProjectLink(link), link);
  await service.updateProjectLink(link);
  type = 'Text';
  assert.deepEqual(await service.createProjectLink(link), link);
  await service.updateProjectLink(link);
  assert.deepEqual(writes, [field, field, url, url]);
});

test('large attachments use one scan-ready request with the configured base path and instance', async (t) => {
  const previous = process.env.NEXT_PUBLIC_BASE_PATH_DEV;
  const deployment = process.env.NEXT_PUBLIC_DEPLOYMENT_ENV;
  process.env.NEXT_PUBLIC_DEPLOYMENT_ENV = 'dev';
  process.env.NEXT_PUBLIC_BASE_PATH_DEV = '/roadmap/';
  const internal = process.env.INTERNAL_API_BASE_URL;
  t.after(() => {
    if (internal === undefined) delete process.env.INTERNAL_API_BASE_URL;
    else process.env.INTERNAL_API_BASE_URL = internal;
  });
  process.env.INTERNAL_API_BASE_URL = 'http://localhost:3000';
  assert.equal(getInternalSharePointBaseUrl(), 'http://localhost:3000/roadmap/api/sharepoint');
  process.env.INTERNAL_API_BASE_URL += '/roadmap';
  assert.equal(getInternalSharePointBaseUrl(), 'http://localhost:3000/roadmap/api/sharepoint');
  const file = new File([new Uint8Array(600 * 1024)], 'Plan März + 1.pdf');
  const requests: { method: string; url: URL; body?: unknown }[] = [];
  const origin = 'https://example.org';
  class Upload {
    upload = {};
    onload!: () => void;
    status = 200;
    responseText = JSON.stringify({ ok: true });
    open(method: string, path: string) {
      requests.push({ method, url: new URL(path, origin) });
    }
    setRequestHeader() {}
    send(body: File) {
      requests[requests.length - 1].body = body;
      this.onload();
    }
  }
  Object.assign(globalThis, {
    window: { location: { origin, search: '?roadmapInstance=finance' } },
    XMLHttpRequest: Upload,
  });
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'window');
    Reflect.deleteProperty(globalThis, 'XMLHttpRequest');
    if (previous === undefined) delete process.env.NEXT_PUBLIC_BASE_PATH_DEV;
    else process.env.NEXT_PUBLIC_BASE_PATH_DEV = previous;
    if (deployment === undefined) delete process.env.NEXT_PUBLIC_DEPLOYMENT_ENV;
    else process.env.NEXT_PUBLIC_DEPLOYMENT_ENV = deployment;
  });
  t.mock.method(globalThis, 'fetch', async (path: string, init: RequestInit) => {
    requests.push({ method: init.method || 'GET', url: new URL(path, origin), body: init.body });
    return Response.json([]);
  });
  const oversized = await service.uploadAttachment('42', file, { maxBytes: file.size - 1 });
  assert.equal(oversized.ok, false);
  const aborted = await service.uploadAttachment('42', file, { signal: AbortSignal.abort() });
  assert.equal(aborted.aborted, true);
  assert.equal(requests.length, 0);
  assert.deepEqual(await service.uploadAttachment('42', file), { ok: true });
  await service.listAttachments('42');
  assert.equal(await service.deleteAttachment('42', file.name), true);
  assert.deepEqual(
    requests.map((r) => r.method),
    ['POST', 'GET', 'DELETE']
  );
  for (const { url } of requests) {
    assert.equal(url.pathname, '/roadmap/api/attachments/42');
    assert.deepEqual(url.searchParams.getAll('roadmapInstance'), ['finance']);
    assert.equal(url.searchParams.has('chunked'), false);
  }
  assert.equal(requests[0].body, file);
  assert.equal(requests[0].url.searchParams.get('name'), file.name);
  assert.equal(requests[0].url.searchParams.get('totalSize'), String(file.size));
  assert.equal(requests[2].url.searchParams.get('documentId'), file.name);
  const download = new URL(buildAttachmentDownloadUrl('42', file.name), origin);
  assert.equal(download.pathname, '/roadmap/api/attachments/42/download');
  assert.equal(download.searchParams.get('documentId'), file.name);
  assert.equal(download.searchParams.get('roadmapInstance'), 'finance');
  process.env.NEXT_PUBLIC_BASE_PATH_DEV = '';
  window.location.search = '';
  assert.equal(
    buildAttachmentDownloadUrl('42', 'abc'),
    '/api/attachments/42/download?documentId=abc'
  );
});
