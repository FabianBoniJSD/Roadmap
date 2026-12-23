import assert from 'node:assert/strict';
import test from 'node:test';
import { clientDataService as service } from '../../utils/clientDataService';
import { preferredPhotoAccounts } from '../../utils/photoAccounts';
import { findPhotoAccount, type PhotoProfile } from '../../utils/photoDirectory';
import {
  personPhotoUrl,
  projectDirectoryOptions,
  projectPeople,
  teamPhotoAccount,
  withProjectPhotos,
} from '../../utils/projectPhotos';
import { getSampleProjects } from '../../utils/sampleInstanceData';

const name = 'Eva Beispiel';
const email = 'eva.beispiel@example.org';
const row = (userIdentifier: string, label = name) => ({
  name: label,
  userIdentifier,
  email,
  role: 'Team',
});
const ajd = row('i:0#.w|ORG\\AjD77');
const u = row('SPDOMAIN\\U77');
const regular = row('ORG\\eva77');
const sp = row('i:0#.w|ORG\\sP77', 'Beispiel, Eva');

test('photo preferences use the username, independent of claims, domain and case', () => {
  const best = (...logins: string[]) => preferredPhotoAccounts(logins, (login) => login);
  assert.deepEqual(best('AjD22', 'ajd@example.org', 'i:05.t|tenant|AJD22@sp.example.org'), []);
  assert.deepEqual(best('u@example.org', 'ua', 'ORG\\u22'), ['u@example.org', 'ua', 'ORG\\u22']);
  assert.deepEqual(best('sp\\u22', 'eva@sp.org', 'i:0#.f|membership|SP22@example.org'), [
    'i:0#.f|membership|SP22@example.org',
  ]);
  assert.deepEqual(best('ORG\\u22', 'ORG\\xajd', 'ORG\\xsp'), ['ORG\\xajd', 'ORG\\xsp']);
});

test('name lookup, project picker and team agree on sp, regular, then u, and never ajd', async () => {
  const cases: [(typeof sp)[], typeof sp | null][] = [
    [[ajd], null],
    [[ajd, u], u],
    [[u], u],
    [[ajd, u, regular], regular],
    [[ajd, u, regular, sp], sp],
    [[u, sp], sp],
    [[regular, sp], sp],
  ];
  for (const [group, winner] of cases) {
    for (const entries of [group, [...group].reverse()]) {
      const unrelated = row('ORG\\sp100', 'Eva Beispielmann');
      const lookup = await findPhotoAccount(
        name,
        async () => [unrelated, ...entries],
        async () => assert.fail('Other accounts must not be queried for a photo')
      );
      assert.deepEqual(lookup, winner ? { account: winner.userIdentifier, email } : null);
      assert.deepEqual(
        projectDirectoryOptions([unrelated, ...entries]),
        winner ? [unrelated, winner] : [unrelated]
      );
      assert.equal(teamPhotoAccount(name, entries), winner?.userIdentifier ?? null);
    }
  }
});

test('equal priorities keep picker order per person, including when no photo exists', async () => {
  const first = { ...sp, email: '' };
  const second = row('ORG\\sp55');
  const other = row('ORG\\u66', 'Lea Beispiel');
  const rows = [first, other, regular, ajd, second];
  assert.deepEqual(projectDirectoryOptions(rows), [first, other, second]);
  assert.equal(teamPhotoAccount(name, [sp, second]), sp.userIdentifier);
  assert.equal(teamPhotoAccount(name, [second, sp]), second.userIdentifier);
  assert.deepEqual(
    await findPhotoAccount(
      name,
      async () => rows,
      async () => null
    ),
    { account: first.userIdentifier, email: undefined }
  );
});

test('a work address does not replace a short username for ranking', async () => {
  const admin = { ...row('AjD999'), email: 'sp999@example.org' };
  const preferred = { ...row('SP999'), email: 'eva@example.org' };
  const entries = [admin, row('u999'), preferred];
  assert.deepEqual(projectDirectoryOptions(entries), [preferred]);
  assert.equal(teamPhotoAccount(name, entries), preferred.email);
  assert.equal(
    await findPhotoAccount(
      name,
      async () => [admin],
      async () => null
    ),
    null
  );
});

test('a middle-name match still needs corroboration before the preferred login is used', async () => {
  const seen: string[] = [];
  const rows = [ajd, u, sp].map((entry) => ({ ...entry, name: 'Eva Ida Beispiel' }));
  const target = await findPhotoAccount(
    name,
    async () => rows,
    async (accountName) => {
      seen.push(accountName);
      return { accountName, path: null, hidden: false, workEmail: email };
    }
  );
  assert.equal(target?.account, sp.userIdentifier);
  assert.deepEqual(seen, [sp.userIdentifier]);
});

test('a legacy ajd assignment can use a team match or retry the name without changing the project', () => {
  const project = {
    ...getSampleProjects()[0],
    projektleitung: name,
    projektleitungIdentifier: ajd.userIdentifier,
    teamMembers: [u, sp],
  };
  const shown = withProjectPhotos(project, 'alpha');
  assert.equal(shown.projektleitungIdentifier, ajd.userIdentifier);
  assert.equal(shown.projektleitungImageUrl, personPhotoUrl('alpha', name, sp.userIdentifier));
  assert.equal(projectPeople([shown])[0].userIdentifier, sp.userIdentifier);
  assert.deepEqual(
    shown.teamMembers.map((person) => person.userIdentifier),
    [u.userIdentifier, sp.userIdentifier]
  );
  assert.equal(personPhotoUrl('alpha', name, ajd.userIdentifier), personPhotoUrl('alpha', name));
  assert.equal(personPhotoUrl('alpha', ajd.userIdentifier), null);
});

const profileApi = service as unknown as {
  resolveSiteUserLoginNameByEmail(address: string): Promise<string | null>;
  readPhotoProfile(login: string): Promise<PhotoProfile | null>;
};

test('project email matches rank site and directory logins together while self keeps its own login', async (t) => {
  let site = ajd.userIdentifier;
  let rows = [u, sp];
  const seen: string[] = [];
  t.mock.method(profileApi, 'resolveSiteUserLoginNameByEmail', async () => site);
  t.mock.method(profileApi, 'readPhotoProfile', async (login: string) => {
    seen.push(login);
    return null;
  });
  const search = t.mock.method(service, 'searchUsers', async () => [
    { ...sp, email: 'someone.else@example.org' },
    ...rows,
  ]);
  assert.deepEqual(await service.resolvePhotoTarget(email), {
    accountName: sp.userIdentifier,
    path: null,
    upn: email,
  });
  assert.deepEqual(seen, [sp.userIdentifier]);
  rows = [ajd, u];
  assert.equal((await service.resolvePhotoTarget(email))?.accountName, u.userIdentifier);
  rows = [ajd];
  assert.equal(await service.resolvePhotoTarget(email), null);
  assert.equal(await service.resolvePhotoTarget(ajd.userIdentifier), null);
  assert.equal((await service.resolvePhotoTarget(email, false, 'self'))?.accountName, site);
  site = sp.userIdentifier;
  assert.equal((await service.resolvePhotoTarget(email))?.accountName, sp.userIdentifier);
  assert.equal(search.mock.callCount(), 3);
});

test('an email that resolves only to ajd cannot bypass the project rule via the photo handler', async (t) => {
  t.mock.method(profileApi, 'resolveSiteUserLoginNameByEmail', async () => null);
  t.mock.method(service, 'searchUsers', async () => []);
  t.mock.method(profileApi, 'readPhotoProfile', async () => ({
    accountName: ajd.userIdentifier,
    hidden: false,
    path: '/photo.jpg',
  }));
  assert.equal(await service.resolvePhotoTarget(email), null);
});
