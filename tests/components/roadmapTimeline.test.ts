import assert from 'node:assert/strict';
import test from 'node:test';
import type { Project } from '../../types';
import { getSampleProjects } from '../../utils/sampleInstanceData';
import {
  currentSlot,
  formatProjectDate,
  monthSpan,
  projectProgress,
  projectsInYear,
  projectSummary,
  timelinePosition,
  timelineSlots,
} from '../../utils/roadmapTimeline';

const record = (fields: Partial<Project>): Project => ({
  ...getSampleProjects()[0],
  startDate: '2026-01-15T00:00:00Z',
  endDate: '2026-06-30T23:59:59Z',
  ...fields,
});

test('dates at a SharePoint quarter boundary stay in the same month and quarter', () => {
  const project = record({});
  assert.equal(formatProjectDate(project.endDate), '30.06.2026');
  assert.equal(formatProjectDate('invalid'), '—');
  assert.deepEqual(monthSpan(project, 2026), { start: 1, end: 6 });
  assert.deepEqual(timelinePosition(project, 2026, 'quarters', 4), { left: 0, width: 50 });
  assert.deepEqual(timelinePosition(project, 2026, 'months', 12), { left: 0, width: 50 });
  assert.deepEqual(projectsInYear([record({ endDate: '2026-12-31T23:59:59Z' })], 2027), []);
});

test('the plan includes overlapping years and clips both ends to the visible axis', () => {
  const spanning = record({ startDate: '2024-09-02', endDate: '2027-06-15' });
  const invalid = record({ startDate: '2026-07-20' });
  const projects = projectsInYear([spanning, invalid, record({ endDate: 'not a date' })], 2026);
  assert.deepEqual(projects, [spanning]);
  assert.deepEqual(timelinePosition(spanning, 2026, 'quarters', 4), { left: 0, width: 100 });
  assert.deepEqual(timelinePosition(spanning, 2026, 'years', 5), { left: 0, width: 80 });
  assert.deepEqual(monthSpan(spanning, 2026), { start: 1, end: 12 });
});

test('quarter-only projects get calendar boundaries without mutating the source', () => {
  const p = record({ startDate: '', endDate: '', startQuarter: 'Q2', endQuarter: '' });
  const [resolved] = projectsInYear([p], 2026);
  assert.equal(p.startDate, '');
  assert.equal(resolved.startDate, '2026-04-01T00:00:00.000Z');
  assert.equal(resolved.endDate, '2026-06-30T23:59:59.000Z');
  assert.deepEqual(timelinePosition(resolved, 2026, 'quarters', 4), { left: 25, width: 25 });
  assert.deepEqual(projectsInYear([{ ...p, startQuarter: '' }], 2026), []);
});

test('52 and 53 week years keep days in adjacent ISO years at the edge', () => {
  assert.equal(timelineSlots(2025, 'weeks').length, 52);
  assert.equal(timelineSlots(2026, 'weeks').length, 53);
  assert.deepEqual(timelineSlots(2026, 'years'), ['2024', '2025', '2026', '2027', '2028']);
  const start = record({ startDate: '2021-01-01', endDate: '2021-01-02' });
  const end = record({ startDate: '2025-12-31', endDate: '2025-12-31' });
  assert.deepEqual(timelinePosition(start, 2021, 'weeks', 52), { left: 0, width: 100 / 52 });
  const last = timelinePosition(end, 2025, 'weeks', 52);
  assert.ok(Math.abs(last.left + last.width - 100) < 1e-8);
  assert.equal(currentSlot(2026, 'quarters', 4, new Date(2026, 3, 1)), 1);
  assert.equal(currentSlot(2026, 'weeks', 53, new Date(2026, 11, 31)), 52);
  assert.equal(currentSlot(2027, 'months', 12, new Date(2026, 11, 31)), -1);
  assert.equal(currentSlot(2025, 'years', 5, new Date(2026, 11, 31)), 3);
});

test('the summary is calculated from visible projects and counts each team member once', () => {
  const projects = getSampleProjects();
  const year = new Date(projects[0].startDate).getUTCFullYear();
  const summary = projectSummary(projects, year);
  assert.equal(summary.average, 58.4);
  assert.equal(summary.people, 12);
  assert.deepEqual(summary.monthly, [2, 2, 2, 3, 4, 4, 4, 4, 4, 3, 3, 2]);
  assert.equal(summary.statuses.get('in-progress'), 2);
  const partial = projectSummary([record({ fortschritt: 60 }), record({ fortschritt: NaN })], 2026);
  assert.equal(partial.people, 3);
  assert.equal(partial.average, 60);
  assert.equal(partial.measured, 1);
  assert.equal(projectSummary([], 2026).average, null);
  assert.equal(projectProgress(record({ fortschritt: 102 })), 100);
  assert.equal(projectProgress(record({ fortschritt: -2 })), 0);
});
