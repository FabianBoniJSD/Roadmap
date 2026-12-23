import assert from 'node:assert/strict';
import test from 'node:test';
import type { NextApiRequest, NextApiResponse } from 'next';
import project from '../../pages/api/projects/[id]';

async function request(method: string, cookie?: string) {
  const req: Partial<NextApiRequest> = {
    method,
    headers: { cookie },
    query: { id: 'sample-data-platform' },
  };
  const headers = new Map<string, unknown>();
  const result = {
    statusCode: 200,
    body: undefined as unknown,
    setHeader(name: string, value: unknown) {
      headers.set(name, value);
    },
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(body: unknown) {
      this.body = body;
    },
    end() {},
  };
  await project(req as NextApiRequest, result as unknown as NextApiResponse);
  return { ...result, headers };
}

test('project data requires an active session, including when the project id exists in the demo', async () => {
  for (const cookie of [undefined, 'roadmap-admin-token=invalid']) {
    const res = await request('GET', cookie);
    assert.equal(res.statusCode, 401);
    assert.deepEqual(res.body, { error: 'Unauthorized' });
    assert.equal(res.headers.get('Cache-Control'), 'private, no-store');
  }
});

test('the project endpoint still advertises its supported methods before session validation', async () => {
  const res = await request('OPTIONS');
  assert.equal(res.statusCode, 405);
  assert.deepEqual(res.headers.get('Allow'), ['GET', 'PUT', 'DELETE']);
});
