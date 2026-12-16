import assert from 'node:assert/strict';
import test from 'node:test';
import { acceptAttachmentPart } from '../../utils/attachmentParts';
import { uploadAttachmentBytes } from '../../utils/attachmentUpload';

const meta = {
  sessionId: 'test-session',
  instanceSlug: 'finance',
  projectId: '42',
  name: 'Protokoll März.docx',
  totalSize: 100 * 1024,
  offset: '0',
  uploadId: undefined,
};
const bytes = Uint8Array.from({ length: meta.totalSize }, (_, i) => i % 251);
bytes.set([0x50, 0x4b]);

test('a 100 KiB Word upload recovers from proxy 413 and assembles exactly one complete file', async (t) => {
  const requests: number[] = [];
  const completed: Uint8Array[] = [];
  let limit = 48 * 1024;
  let apiError = false;
  class Upload {
    url!: URL;
    upload = {};
    onload!: () => void;
    onerror!: () => void;
    status = 200;
    responseText = '';
    open(_method: string, url: string) {
      this.url = new URL(url);
    }
    setRequestHeader() {}
    async send(body: Blob) {
      requests.push(body.size);
      const query = this.url.searchParams;
      if (apiError || body.size > limit) {
        this.status = 413;
        this.responseText = apiError ? '{"error":"File is too large"}' : '<html>413</html>';
      } else {
        try {
          const result = acceptAttachmentPart(
            {
              ...meta,
              uploadId: query.get('uploadId') ?? undefined,
              offset: query.get('offset'),
              instanceSlug: query.get('roadmapInstance')!,
            },
            new Uint8Array(await body.arrayBuffer())
          );
          if ('binary' in result) {
            completed.push(result.binary);
            this.responseText = '{"ok":true}';
          } else {
            this.status = 202;
            this.responseText = JSON.stringify(result);
          }
        } catch {
          return this.onerror();
        }
      }
      this.onload();
    }
  }
  Object.assign(globalThis, { XMLHttpRequest: Upload });
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'XMLHttpRequest');
  });
  const url = 'https://example.test/api/attachments/42?roadmapInstance=finance';
  const file = new File([bytes], meta.name);
  await uploadAttachmentBytes(url, file);
  assert.deepEqual(
    requests.map((size) => size / 1024),
    [100, 32, 32, 32, 4]
  );
  assert.deepEqual(completed, [bytes]);
  limit = 8192;
  requests.length = 0;
  await uploadAttachmentBytes(url, file);
  assert.deepEqual(requests.slice(0, 3), [meta.totalSize, 32768, 8192]);
  assert.deepEqual(completed, [bytes, bytes]);
  limit = 0;
  requests.length = 0;
  await assert.rejects(uploadAttachmentBytes(url, file), /413/);
  assert.equal(requests.length, 3);
  apiError = true;
  requests.length = 0;
  await assert.rejects(uploadAttachmentBytes(url, file), /File is too large/);
  assert.equal(requests.length, 1);
  assert.equal(completed.length, 2);
});

test('parts cannot cross sessions, instances or documents, skip bytes, or replay completion', () => {
  const first = acceptAttachmentPart(meta, bytes.slice(0, 32768));
  assert.ok('uploadId' in first);
  const next = { ...meta, offset: '32768', uploadId: first.uploadId };
  const tail = bytes.slice(32768);
  for (const change of [
    { sessionId: 'other' },
    { instanceSlug: 'other' },
    { projectId: '43' },
    { name: 'other.docx' },
    { totalSize: meta.totalSize + 1 },
    { offset: '0' },
    { offset: '32769' },
    { offset: 'NaN' },
  ]) {
    assert.throws(() => acceptAttachmentPart({ ...next, ...change }, tail));
  }
  assert.deepEqual(acceptAttachmentPart(next, tail), { binary: bytes });
  assert.throws(() => acceptAttachmentPart(next, tail));
});
