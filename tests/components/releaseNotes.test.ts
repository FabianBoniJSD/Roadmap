import assert from 'node:assert/strict';
import test from 'node:test';
import {
  formatReleaseDate,
  matchesRelease,
  swissToday,
  validateRelease,
} from '../../utils/releaseNotes';
import { lastVisit, markVisited } from '../../components/useNewRelease';

const date = '2026-12-18';
const entry = {
  title: 'Die neue Übersicht',
  version: '2.1.1',
  releasedOn: date,
  added: ['Kategorien im Zeitstrahl'],
  changed: ['Die Kacheln zeigen den Projektnamen.'],
  fixed: [],
};

test('a draft can be incomplete but a published release needs a date and a change', () => {
  const draft = { ...entry, version: ' ', releasedOn: '', added: [], changed: [] };
  const result = validateRelease(draft, false, date);
  assert.deepEqual(result, { data: { ...draft, version: null, releasedOn: null } });
  assert.ok('error' in validateRelease(draft, true, date));
  assert.ok('error' in validateRelease({ ...draft, releasedOn: date, fixed: [' '] }, true, date));
  assert.ok('error' in validateRelease({ ...entry, releasedOn: null }, true, date));
  assert.ok('error' in validateRelease({ ...entry, title: '   ' }, false, date));
});

test('the day of the update is a Swiss calendar day, independent of publication and server timezone', () => {
  assert.equal(swissToday(new Date('2026-12-17T23:30:00Z')), date);
  assert.equal(swissToday(new Date('2026-07-23T22:01:00Z')), '2026-07-24');
  assert.equal(formatReleaseDate(date), '18. Dezember 2026');
  assert.ok('data' in validateRelease(entry, true, date));
  assert.ok('data' in validateRelease({ ...entry, releasedOn: '2024-02-29' }, true, date));
  const planned = { ...entry, releasedOn: '2026-12-19' };
  assert.ok('data' in validateRelease(planned, false, date));
  assert.ok('error' in validateRelease(planned, true, date));
  for (const releasedOn of ['2026-02-29', '2026-04-31', '2026-00-01', date + 'T00:00:00Z', 0, []]) {
    assert.ok('error' in validateRelease({ ...entry, releasedOn }, false, date));
  }
});

test('release text is bounded, trimmed and cannot set editorial state', () => {
  const result = validateRelease(
    {
      ...entry,
      title: ' ' + entry.title + ' ',
      publishedAt: '2020',
      revision: 9,
      id: 1,
      added: [' Kategorien im Zeitstrahl ', ''],
    },
    true,
    date
  );
  assert.deepEqual(result, { data: entry });
  for (const invalid of [
    { title: 'x'.repeat(121) },
    { version: 'x'.repeat(33) },
    { version: 1 },
    { added: [4] },
    { changed: ['text\nnew'] },
    { fixed: Array(11).fill('fix') },
    { added: ['x'.repeat(321)] },
    { fixed: {} },
    { added: undefined },
  ]) {
    assert.ok('error' in validateRelease({ ...entry, ...invalid }, false, date));
  }
});

test('search matches title, changes, version and year together', () => {
  assert.ok(matchesRelease(entry, 'zeitSTRAHL 2.1  Übersicht  2026'));
  assert.ok(matchesRelease(entry, 'Kacheln Übersicht'));
  assert.ok(matchesRelease(entry, ''));
  assert.equal(matchesRelease(entry, 'Übersicht 2025'), false);
});

test('reading updates only advances the current account, even without local storage', () => {
  const latest = '2026-12-18T12:00:00.000Z';
  markVisited({ readerKey: 'reader-a', latest });
  markVisited({ readerKey: 'reader-a', latest: '2026-12-01T12:00:00.000Z' });
  markVisited({ readerKey: 'reader-b', latest: null });
  assert.equal(lastVisit('reader-a'), latest);
  assert.equal(lastVisit('reader-b'), '');
});
