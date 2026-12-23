import assert from 'node:assert/strict';
import test from 'node:test';
import { clientDataService as service } from '../../utils/clientDataService';
import { projectState, projectProgress } from '../../utils/projectProgress';
import { createRoadmapExcelRows } from '../../utils/roadmapExcelExport';
import { projectSummary } from '../../utils/roadmapTimeline';
import { matchesProject, parseRoadmapView } from '../../utils/roadmapView';
import { getSampleProjects } from '../../utils/sampleInstanceData';

const project = { ...getSampleProjects()[2], fortschritt: 0, links: [] };

test('completed overrides stale SharePoint percentages in lists, metrics, filters and Excel', () => {
  for (const status of ['completed', 'Completed', ' Abgeschlossen ']) {
    assert.deepEqual(projectState(status, '3'), { status: 'completed', fortschritt: 100 });
  }
  assert.equal(projectProgress(project), 100);
  assert.equal(projectProgress({ status: 'completed', fortschritt: NaN }), 100);
  assert.equal(projectProgress({ ...project, status: 'in-progress' }), 0);
  assert.equal(projectProgress({ status: 'cancelled', fortschritt: 28 }), 28);
  assert.equal(projectSummary([project], 2026).average, 100);
  assert.equal(createRoadmapExcelRows([project], [])[0][6], 100);
  const matches = (progress: string) =>
    matchesProject(project, parseRoadmapView({ progress }, 2026), Date.now());
  assert.equal(matches('completed'), true);
  assert.equal(matches('not-started'), false);
});

test('create, status-only update and partial edits persist 100 until the project is reopened', async (t) => {
  const saved = { ...process.env };
  process.env.INTERNAL_API_BASE_URL = 'http://127.0.0.1:3000';
  process.env.INTERNAL_API_SECRET = 'only-for-the-project-progress-tests';
  t.after(() => {
    for (const key of ['INTERNAL_API_BASE_URL', 'INTERNAL_API_SECRET']) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  });
  let existing = { ...project, status: 'in-progress' as typeof project.status };
  t.mock.method(service, 'getProjectById', async () => existing);
  t.mock.method(service, 'resolveListTitle', async () => 'Roadmap Projects');
  t.mock.method(service, 'getListFieldNames', async () => new Set());
  t.mock.method(service, 'getListFieldTypes', async () => ({}));
  const internals = service as unknown as {
    getRequestDigest(): Promise<string>;
    getListMetadata(): Promise<string>;
  };
  t.mock.method(internals, 'getRequestDigest', async () => 'digest');
  t.mock.method(internals, 'getListMetadata', async () => 'projects');
  const writes: number[] = [];
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    if (init.method === 'POST') writes.push(JSON.parse(String(init.body)).Fortschritt);
    return Response.json({ Id: 31, Category: '7' });
  });
  await service.withInstance('progress', async () => {
    assert.equal((await service.createProject(project)).fortschritt, 100);
    assert.equal((await service.updateProject('31', { status: 'completed' })).fortschritt, 100);
    existing = project;
    assert.equal((await service.updateProject('31', { fortschritt: 5 })).fortschritt, 100);
    assert.equal(
      (await service.updateProject('31', { status: 'paused', fortschritt: 42 })).fortschritt,
      42
    );
  });
  assert.deepEqual(writes, [100, 100, 100, 42]);
  assert.equal(project.fortschritt, 0);
});
