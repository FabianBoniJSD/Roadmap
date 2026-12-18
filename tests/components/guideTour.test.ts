import assert from 'node:assert/strict';
import test from 'node:test';
import { findTopics, topics } from '../../components/help/topics';
import {
  checkAnswers,
  initialAnswers,
  lessons,
  portal,
  tourPosition,
  tourProjects,
  tourYear,
} from '../../utils/guideTour';

const now = Date.UTC(tourYear, 5, 15);

test('the first exercise has one correct project and uses duration, not percentage complete', () => {
  const matches = tourProjects.filter((p) => tourPosition(p).width === 100);
  assert.equal(matches.length, 1);
  assert.equal(matches[0].id, 'sample-modern-workplace');
  const completed = tourProjects.find((p) => p.fortschritt === 100)!;
  assert.equal(
    checkAnswers({ ...initialAnswers(), projectId: completed.id }, now).correct.timeline,
    false
  );
});

test('both the search and suggested filter find the portal and a different single result does not count', () => {
  const answers = initialAnswers();
  const evaluate = (patch: Partial<typeof answers.filters>) =>
    checkAnswers({ ...answers, filters: { ...answers.filters, ...patch } }, now);
  for (const patch of [{ q: ' PORTAL ' }, { status: ['planned'] }, { cats: [portal.category] }]) {
    const { results, correct } = evaluate(patch);
    assert.deepEqual(
      results.map((p) => p.id),
      [portal.id]
    );
    assert.equal(correct.search, true);
  }
  assert.equal(evaluate({ q: 'Sven' }).correct.search, false);
  assert.equal(evaluate({ cats: [], q: 'Portal' }).results.length, 0);
  assert.equal(evaluate({ q: 'Portal', running: true }).correct.search, true);
  assert.equal(evaluate({ q: 'Portal', start: 11, end: 12 }).correct.search, false);
});

test('progress is calculated from the four answers in any order and a restart clears it', () => {
  const answers = initialAnswers();
  assert.equal(checkAnswers(answers, now).solved, 0);
  answers.tiles = true;
  answers.lead = portal.teamMembers[0].name;
  assert.equal(checkAnswers(answers, now).solved, 1);
  answers.lead = portal.projektleitung;
  answers.filters = { ...answers.filters, q: 'Portal' };
  answers.projectId = 'sample-modern-workplace';
  assert.equal(checkAnswers(answers, now).solved, lessons.length);
  assert.equal(checkAnswers(initialAnswers(), now).solved, 0);
});

test('guide search accepts mixed case, multiple terms and Swiss keyboard variants', () => {
  assert.deepEqual(findTopics('  ZEITSTRAHL   Filter  '), [topics.find]);
  assert.deepEqual(findTopics('Haeufige FRAGEN'), [topics.faq]);
  assert.deepEqual(findTopics('NichtsMitDiesemNamen'), []);
  assert.ok(findTopics('zugriff').includes(topics.roles));
  assert.equal(findTopics(' ').length, Object.keys(topics).length);
});
