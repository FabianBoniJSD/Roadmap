import test from 'node:test';
import assert from 'node:assert/strict';
import {
  chooseOverviewInstance,
  showOverviewSample,
  OVERVIEW_SAMPLE_SETTING,
} from '../../utils/overview';
import { activityWindow, isRecentActivity } from '../../utils/recentActivity';
import { clientDataService as service } from '../../utils/clientDataService';

const first = { slug: 'dienst', displayName: 'Dienst', sample: false };
const second = { slug: 'projekte', displayName: 'Projekte', sample: false };
const demo = { slug: 'schulung', displayName: 'Schulung', sample: true };
const allowed = [demo, first, second];

test('overview uses only readable roadmaps, preferring an explicit choice over the last selection', () => {
  assert.equal(chooseOverviewInstance(allowed, ' PROJEKTE ', first.slug), second);
  assert.equal(chooseOverviewInstance(allowed, 'unknown', second.slug), second);
  assert.equal(chooseOverviewInstance(allowed, undefined, 'revoked'), first);
  assert.equal(chooseOverviewInstance([], second.slug, first.slug), null);
});

test('sample instances are never an implicit fallback for signed-in visitors', () => {
  assert.equal(chooseOverviewInstance(allowed), first);
  assert.equal(chooseOverviewInstance([demo]), null);
  assert.equal(chooseOverviewInstance([demo], 'revoked'), null);
  assert.equal(chooseOverviewInstance(allowed, demo.slug), demo);
});

test('overview preview requires the explicit admin setting', () => {
  assert.equal(showOverviewSample({ value: 'true' }), true);
  for (const value of ['', 'false', '1', 'yes', 'enabled'])
    assert.equal(showOverviewSample({ value }), false);
  assert.equal(showOverviewSample(null), false);
});

test('the overview rechecks the switch when a different server worker wrote it', async (t) => {
  const api = service as unknown as {
    fetchFromSharePoint: () => Promise<unknown[]>;
    getListMetadata: () => Promise<string>;
    getRequestDigest: () => Promise<string>;
    spFetch: () => Promise<Response>;
  };
  t.mock.method(service, 'resolveListTitle', async () => 'Roadmap Settings');
  t.mock.method(api, 'getRequestDigest', async () => 'test');
  t.mock.method(api, 'getListMetadata', async () => 'test');
  // No network or environment configuration is needed for this test.
  t.mock.method(service as unknown as { getWebUrl: () => string }, 'getWebUrl', () => '/test');
  let value = 'false';
  t.mock.method(api, 'fetchFromSharePoint', async () => [
    { Id: 9, Title: OVERVIEW_SAMPLE_SETTING, Value: value },
  ]);
  const created = [{ Id: 9 }, { d: { Id: 9 } }];
  t.mock.method(api, 'spFetch', async () => Response.json(created.shift()));
  await service.withInstance('overview-test', async () => {
    const read = (forceRefresh = false) =>
      service.getSettingByKey(OVERVIEW_SAMPLE_SETTING, { forceRefresh });
    assert.equal(showOverviewSample(await read()), false);
    value = 'true';
    assert.equal(showOverviewSample(await read(true)), true);
    assert.equal(showOverviewSample(await read()), true);
    value = 'false';
    assert.equal(showOverviewSample(await read(true)), false);
    for (let i = 0; i < 2; i++) {
      const saved = await service.createSetting({ key: OVERVIEW_SAMPLE_SETTING, value: 'true' });
      assert.equal(saved.id, '9');
    }
  });
});

test('activity window is identical for the database and display, including both boundaries', () => {
  const now = Date.parse('2026-03-30T10:30:00Z');
  const firstDay = Date.parse('2026-03-23T10:30:00Z');
  assert.deepEqual(activityWindow(now), { gte: new Date(firstDay), lte: new Date(now) });
  assert.equal(isRecentActivity(new Date(now).toISOString(), now), true);
  assert.equal(isRecentActivity(new Date(firstDay).toISOString(), now), true);
  for (const time of [firstDay - 1, now + 1, now - 100 * 86400000]) {
    assert.equal(isRecentActivity(new Date(time).toISOString(), now), false);
  }
  assert.equal(isRecentActivity('not a date', now), false);
});
