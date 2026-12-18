import { SHAREPOINT_LIST_DEFINITIONS } from '../../utils/sharePointLists';
import test from 'node:test';
import assert from 'node:assert/strict';
import { getSampleProjects } from '../../utils/sampleInstanceData';
import {
  allProjects,
  projectRows,
  filterProjects,
  projectDay,
  categoryUsage,
  adminHome,
} from '../../utils/adminProjects';
import { calendarFields, projectIssues } from '../../utils/projectForm';
import { instanceCounts, instanceStatus } from '../../utils/instanceStatus';
import { assertCategoryUnused, CategoryInUseError } from '../../utils/categoryUsage';
import { clientDataService as service } from '../../utils/clientDataService';
import type { RoadmapInstanceHealth } from '../../types/roadmapInstance';

const categories = [
  { id: '2', name: 'Büro', color: '#fff', icon: 'FiUsers' },
  { id: '3', name: 'IT', color: '#eee', icon: 'FiUsers', parentId: '2' },
];
test('list filters combine name, lead, category and status. Closed and mirrored projects do not need a deadline review', () => {
  const project = {
    ...getSampleProjects()[0],
    title: 'Test 10',
    projektleitung: 'Livia Test',
    status: 'in-progress' as const,
    category: '2.0',
    startDate: '2025-11-02',
    endDate: '2026-02-20',
  };
  const rows = projectRows(
    [
      project,
      { ...project, status: 'cancelled' },
      { ...project, status: 'completed' },
      { ...project, isReadOnlyMirror: true, categoryLabel: 'IT extern' },
      { ...project, title: 'Test 3', category: 'Büro', endDate: '2026-02-21' },
      { ...project, title: 'Test 1', category: '3', endDate: '', endQuarter: 'Q1 2027' },
    ],
    categories,
    '2026-02-21'
  );
  assert.deepEqual(rows[0].period, ['02.11.2025', '20.02.2026']);
  assert.equal(rows[5].period[1], 'Q1 2027');
  assert.deepEqual(filterProjects(rows, allProjects).counts, { all: 6, due: 1, mirrors: 1 });
  assert.deepEqual(filterProjects(rows, { ...allProjects, scope: 'due' }).result, [rows[0]]);
  const filtered = filterProjects(rows, {
    ...allProjects,
    search: ' LIVIA   bÜR ',
    category: '2',
    status: 'in-progress',
    sort: 'name',
  });
  assert.deepEqual(
    filtered.result.map((r) => r.project.title),
    ['Test 3', 'Test 10']
  );
  assert.deepEqual(filtered.counts, { all: 2, mirrors: 0, due: 1 });
  assert.equal(filterProjects(rows, { ...allProjects, sort: 'end' }).result.at(-1), rows[5]);
  assert.deepEqual(categoryUsage(rows, categories, '2'), { projects: 4, children: 1 });
  assert.deepEqual(adminHome({ roadmapInstance: 'team', id: '9' }, 'categories'), {
    pathname: '/admin',
    query: { roadmapInstance: 'team', tab: 'categories' },
  });
});

test('project dates retain the selected day in Switzerland across winter and summer time', () => {
  assert.equal(projectDay('2026-06-30T22:00:00Z'), '2026-07-01');
  assert.equal(projectDay('2026-12-31T23:00:00Z'), '2027-01-01');
  assert.equal(projectDay('bad'), '');
  for (const [date, quarter] of [
    ['2026-07-01', 'Q3 2026'],
    ['2026-12-31', 'Q4 2026'],
  ]) {
    const fields = calendarFields(date);
    assert.equal(fields.quarter, quarter);
    assert.equal(projectDay(fields.date), date);
  }
});

test('the uncategorized placeholder is not a selected category. Short and long projects ask for the right fields', () => {
  const input = {
    title: 'Titel',
    description: 'Text',
    category: '2',
    progress: '0',
    startDate: '2026-07-01',
    endDate: '2026-07-01',
    isShortTerm: true,
    projektleitung: '',
    bisher: '',
    zukunft: '',
    geplantUmsetzung: '',
    budget: '',
  };
  assert.deepEqual(projectIssues(input, categories), {});
  assert.deepEqual(Object.keys(projectIssues({ ...input, isShortTerm: false }, categories)), [
    'projektleitung',
    'budget',
    'bisher',
    'zukunft',
    'geplantUmsetzung',
  ]);
  const invalid = projectIssues(
    {
      ...input,
      description: '<p><br/></p>',
      category: '__uncategorized__',
      progress: '101',
      endDate: '2026-06-30',
      budget: '7.5',
    },
    categories
  );
  for (const key of ['category', 'description', 'fortschritt', 'endDate', 'budget'])
    assert.ok(invalid[key], key);
});

test('health counters cover every instance including unknown checks and ignore only dismissed schema deviations', () => {
  const ready: RoadmapInstanceHealth = {
    permissions: { status: 'ok' },
    lists: {
      missing: [],
      created: [],
      ensured: SHAREPOINT_LIST_DEFINITIONS.map((def) => def.title),
      fieldsCreated: {},
      errors: {},
    },
  };
  assert.equal(
    instanceStatus({ ...ready, lists: { ...ready.lists, ensured: ['Roadmap Projects'] } }).status,
    'review'
  );
  const missing = { ...ready, lists: { ...ready.lists, missing: ['Roadmap Team Members'] } };
  const diff = { Projects: { missing: ['Budget'], unexpected: [], typeMismatches: [] } };
  const ignored = { ...ready, lists: { ...ready.lists, schemaMismatchesIgnored: diff } };
  assert.deepEqual(
    instanceCounts([{ health: ready }, { health: missing }, { health: ignored }, {}]),
    { all: 4, ready: 2, review: 1, unknown: 1 }
  );
  assert.match(instanceStatus(missing).reason, /Team Members/);
  assert.equal(instanceStatus({ ...ready, permissions: { status: 'unknown' } }).status, 'unknown');
  for (const health of [
    { ...ready, permissions: { status: 'insufficient' as const } },
    { ...ready, compatibility: { status: 'error' as const } },
    { ...ready, lists: { ...ready.lists, schemaMismatches: diff } },
    { ...ready, lists: { ...ready.lists, errors: { List: 'failed' } } },
  ])
    assert.equal(instanceStatus(health).status, 'review');
});

test('categories with children or assignments cannot be deleted, including lookup and regional number forms', () => {
  const rows = [
    { Id: 2, Title: 'Büro', ParentId: null },
    { Id: 3, Title: 'IT', ParentId: 2 },
  ];
  const projects = [
    2,
    '2.0',
    ' büRO ',
    { LookupId: 2 },
    { results: [3, 2] },
    { Title: 'Büro' },
  ].map((Category, i) => ({ Id: i + 1, Category }));
  assert.throws(
    () => assertCategoryUnused('2', rows, 'ParentId', projects, ['Category']),
    (e) => e instanceof CategoryInUseError && e.projects === 6 && e.children === 1
  );
  assert.throws(
    () => assertCategoryUnused('2', rows, undefined, [{ Id: 4 }], ['Category']),
    /Incomplete/
  );
  assert.throws(
    () =>
      assertCategoryUnused(
        '2',
        rows,
        undefined,
        [{ Id: 4, Category: { Unknown: '2' } }],
        ['Category']
      ),
    /Unknown/
  );
  assert.doesNotThrow(() =>
    assertCategoryUnused('3', rows, 'ParentId', [{ Id: 4, Category: null }], ['Category'])
  );
});

test('the SharePoint delete checks all pages and refuses to write on incomplete reads', async (t) => {
  const previous = { ...process.env };
  process.env.INTERNAL_API_BASE_URL = 'http://127.0.0.1:3000';
  process.env.INTERNAL_API_SECRET = 'only-used-for-this-local-unit-test-1234';
  t.after(() => {
    for (const key of ['INTERNAL_API_BASE_URL', 'INTERNAL_API_SECRET']) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  });
  t.mock.method(console, 'error', () => {});
  t.mock.method(service, 'resolveListTitle', async (title: string) =>
    /categor/i.test(title) ? 'Categories' : 'Projects'
  );
  t.mock.method(
    service,
    'getListFieldNames',
    async (list: string) =>
      new Set(list === 'Projects' ? ['Bereich'] : ['Title', 'ParentCategoryId'])
  );
  t.mock.method(service, 'getListFieldTypes', async () => ({ Bereich: 'Lookup' }));
  t.mock.method(
    service as unknown as { getRequestDigest: () => Promise<string> },
    'getRequestDigest',
    async () => 'local-test'
  );
  let outcome = 'used',
    writes = 0,
    pages = 0;
  t.mock.method(globalThis, 'fetch', async (raw: string, opts: RequestInit) => {
    const url = new URL(raw);
    assert.equal(url.origin, 'http://127.0.0.1:3000');
    if (opts.method === 'POST') {
      assert.equal(new Headers(opts.headers).get('X-HTTP-Method'), 'DELETE');
      writes++;
      return new Response(null, { status: 204 });
    }
    if (url.pathname.includes('Categories'))
      return Response.json({ value: [{ Id: 2, Title: 'Büro', ParentCategoryId: null }] });
    if (url.searchParams.has('more')) {
      pages++;
      if (outcome === 'failure') return new Response(null, { status: 503 });
      if (outcome === 'unknown') return Response.json({ unexpected: [] });
      return Response.json({
        d: { results: [{ Id: 8, BereichId: outcome === 'used' ? 2 : null }] },
      });
    }
    assert.equal(url.searchParams.get('$select'), 'Id,BereichId');
    return Response.json({
      value: [{ Id: 1, BereichId: 3 }],
      '@odata.nextLink':
        "https://remote.invalid/site/_api/web/lists/getByTitle('Projects')/items?more=1",
    });
  });
  await assert.rejects(() => service.deleteCategory('2'), CategoryInUseError);
  for (outcome of ['failure', 'unknown']) await assert.rejects(() => service.deleteCategory('2'));
  assert.equal(writes, 0);
  outcome = 'free';
  await service.deleteCategory('2');
  assert.equal(pages, 4);
  assert.equal(writes, 1);
});
