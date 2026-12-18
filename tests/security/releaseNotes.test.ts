import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import type { NextApiRequest, NextApiResponse } from 'next';
import readReleases from '../../pages/api/release-notes';
import manageReleases from '../../pages/api/admin/release-notes';
import { validateRelease } from '../../utils/releaseNotes';

function request(method: string, url: string) {
  return { method, url, headers: {}, query: {} } as NextApiRequest;
}

function response() {
  const headers = new Map<string, string>();
  const res = {
    statusCode: 0,
    setHeader: (key: string, value: string) => headers.set(key, value),
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json() {},
  };
  return { res: res as unknown as NextApiResponse, headers };
}

test('guests cannot read releases, including the indicator, or open the editor API', async () => {
  for (const latest of [false, true]) {
    const req = request('GET', '/api/release-notes');
    if (latest) req.query.latest = '1';
    const { res, headers } = response();
    await readReleases(req, res);
    assert.equal(res.statusCode, 401);
    assert.equal(headers.get('Cache-Control'), 'private, no-store');
  }
  for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']) {
    const req = request(method, '/api/admin/release-notes');
    const { res, headers } = response();
    await manageReleases(req, res);
    assert.equal(res.statusCode, 401);
    assert.equal(headers.get('Cache-Control'), 'private, no-store');
  }
});

test('the reader API exposes no mutations or drafts, the editor requires global access', async () => {
  const { res } = response();
  await readReleases(request('POST', '/api/release-notes'), res);
  assert.equal(res.statusCode, 405);
  const reader = readFileSync('pages/api/release-notes.ts', 'utf8');
  assert.match(reader, /publishedAt: \{ not: null \}, releasedOn: \{ not: null \}/);
  const editor = readFileSync('pages/api/admin/release-notes.ts', 'utf8');
  assert.match(editor, /await requireSuperAdminAccess\(req\)/);
  assert.match(editor, /delete\(\{ where: \{ id, revision, publishedAt: null \}/);
  assert.doesNotMatch(editor, /requireAdminSession/);
});

test('publication flags and admin fields from untrusted input cannot enter release data', () => {
  const body = {
    title: 'Test',
    version: null,
    releasedOn: null,
    added: [],
    changed: [],
    fixed: [],
  };
  const result = validateRelease(
    {
      ...body,
      canManage: true,
      instanceSlug: 'ignored',
      publishedAt: '2026-01-01',
      revision: 5,
    },
    false
  );
  assert.deepEqual(result, { data: body });
  assert.ok('error' in validateRelease(body, true));
});

test('new development databases use the same unpublished drafts as the Prisma migration', () => {
  const path = 'prisma/migrations/20261218160000_add_release_notes/migration.sql';
  const sql = readFileSync(path, 'utf8');
  assert.match(sql, /CHECK \([\s\S]*"publishedAt" IS NULL/);
  const columns = sql.match(/INSERT INTO "ReleaseNote" \((.*?)\) VALUES/)?.[1];
  assert.ok(columns);
  assert.doesNotMatch(columns, /publishedAt|releasedOn/);
  assert.ok(readFileSync('docker/postgres/Dockerfile', 'utf8').includes(path));
});
