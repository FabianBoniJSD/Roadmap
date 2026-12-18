import assert from 'node:assert/strict';
import test from 'node:test';
import { parse, stringify } from 'node:querystring';
import { getSampleProjects } from '../../utils/sampleInstanceData';
import { matchesProject, parseRoadmapView, roadmapViewQuery } from '../../utils/roadmapView';

const roundTrip = (view: ReturnType<typeof parseRoadmapView>) =>
  parseRoadmapView(parse(stringify(roadmapViewQuery(view, 2026))), 2026);

test('shared filter URLs preserve category, scale, year, search and comma-containing labels', () => {
  const view = parseRoadmapView(
    {
      q: 'Rollout',
      view: 'tiles',
      status: 'planned,in-progress',
      cats: 'a,b',
      phase: 'Einführung',
      lead: ['Muster, Lea', 'Beispiel, Tom'],
      tags: ['Anderes, Test', 'Adoption'],
      badges: 'Pilot',
      attrs: 'with-owner,with-team',
      progress: 'active',
      running: '1',
      start: '3',
      end: '7',
      year: '2025',
      scale: 'months',
      ptype: 'long',
    },
    2026
  );
  assert.equal(view.phase[0], 'einfuehrung');
  assert.deepEqual(view.status, ['planned', 'in-progress']);
  assert.deepEqual(roundTrip(view), view);
  const one = { ...view, lead: ['Muster, Lea'], tags: ['Tag, mit Komma'] };
  assert.deepEqual(roundTrip(one), one);
});

test('an empty category selection differs from all categories and invalid options fall back', () => {
  const all = parseRoadmapView({}, 2026);
  assert.equal(all.cats, null);
  assert.deepEqual(roadmapViewQuery(all, 2026), {});
  const none = parseRoadmapView({ cats: '' }, 2026);
  assert.deepEqual(none.cats, []);
  assert.deepEqual(roundTrip(none), none);
  const bad = parseRoadmapView(
    { scale: 'constructor', progress: 'toString', view: 'x', year: 'NaN', start: '13', end: '-2' },
    2026
  );
  assert.deepEqual(bad, all);
  assert.equal(parseRoadmapView({ start: '5', end: '3' }, 2026).end, 5);
});

test('search, period and attribute filters combine without changing the underlying project', () => {
  const project = {
    ...getSampleProjects()[0],
    description: '<p>Ein <strong>neuer</strong> Arbeitsplatz</p>',
    startDate: '2026-03-01T00:00:00Z',
    endDate: '2026-04-30T23:59:59Z',
  };
  const filters = parseRoadmapView(
    {
      q: 'mara beispiel',
      lead: 'Nora Beispiel',
      status: 'in-progress',
      progress: 'active',
      tags: 'm365',
      running: '1',
      attrs: 'with-team,with-owner,with-links,with-milestone',
    },
    2026
  );
  const now = Date.UTC(2026, 3, 15);
  assert.equal(matchesProject(project, filters, now), true);
  assert.equal(matchesProject(project, filters, Date.UTC(2026, 4, 1)), false);
  assert.equal(matchesProject(project, { ...filters, q: 'neuer' }, now), true);
  assert.equal(matchesProject(project, { ...filters, q: '<strong>' }, now), false);
  assert.equal(matchesProject(project, { ...filters, end: 2 }, now), false);
  assert.equal(matchesProject(project, { ...filters, start: 4 }, now), true);
  assert.equal(matchesProject(project, { ...filters, start: 5 }, now), false);
  assert.equal(matchesProject({ ...project, links: [] }, filters, now), false);
});
