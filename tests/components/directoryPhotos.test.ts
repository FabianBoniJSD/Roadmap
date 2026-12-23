import test from 'node:test';
import assert from 'node:assert/strict';
import { clientDataService as service } from '../../utils/clientDataService';
import { addDirectoryMember } from '../../utils/projectForm';
import { directoryAccount, projectPeople, withProjectPhotos } from '../../utils/projectPhotos';
import { isDirectoryPhotoRead, photoTargets } from '../../utils/sharePointPhotos';
import { readProfilePhoto } from '../../utils/readProfilePhoto';
import { getSampleProjects } from '../../utils/sampleInstanceData';

const login = 'i:0#.w|ORG\\mw';
const email = 'mia.weis@example.org';
const name = 'Mia Weis';
const file = '/User%20Photos/Profile%20Pictures/mw_MThumb.jpg';
const user = { displayName: name, label: name, email, value: email, loginName: login };
const empty = { accountName: '', path: null };
const jpg = Uint8Array.from([255, 216, 255, 224, 0, 16, 74, 70, 73, 70, 0, 1]);

test('a directory selection preserves the network login, existing roles and distinct namesakes', () => {
  assert.equal(directoryAccount(login, email), login);
  assert.equal(directoryAccount('i:05.t|tenant|mia@org.test', email), 'i:05.t|tenant|mia@org.test');
  assert.equal(directoryAccount('Mia', email), email);
  assert.equal(directoryAccount('https://example.org/photo.jpg'), undefined);
  assert.equal(directoryAccount('x'.repeat(256) + '@org.test'), undefined);
  const old = { name, role: 'Fachexperte', userIdentifier: email.toUpperCase(), id: '3' };
  const team = addDirectoryMember([old], user, '1', '4');
  assert.deepEqual(team, [{ ...old, userIdentifier: login }]);
  const second = addDirectoryMember(
    team,
    { ...user, loginName: 'ORG\\mw2', email: 'other@example.org', value: 'other@example.org' },
    '1',
    '5'
  );
  assert.equal(second.length, 2);
  const project = withProjectPhotos(
    {
      ...getSampleProjects()[0],
      projektleitung: name,
      projektleitungIdentifier: login,
      teamMembers: second,
    },
    'demo'
  );
  assert.equal(project.projektleitungImageUrl, project.teamMembers?.[0].imageUrl);
  assert.equal(projectPeople([project]).length, 2);
  assert.equal(projectPeople([{ ...project, teamMembers: second.slice(1) }]).length, 2);
  assert.equal(
    new URL(project.projektleitungImageUrl!, 'https://example.org').searchParams.get('person'),
    login
  );
});

test('directory routing is limited to trusted reads and handler candidates keep the selected identity', () => {
  for (const path of [
    file,
    '/_layouts/15/userphoto.aspx',
    '/_api/SP.UserProfiles.PeopleManager/GetPropertiesFor(accountName=@v)',
  ]) {
    assert.equal(isDirectoryPhotoRead(path, 'GET', true), true);
    assert.equal(isDirectoryPhotoRead(path, 'GET', false), false);
    assert.equal(isDirectoryPhotoRead(path, 'POST', true), false);
  }
  for (const path of [
    '/_api/web',
    '/_layouts/15/userphoto.aspx/other',
    '/site/' + file,
    '//example.org/path',
  ]) {
    assert.equal(isDirectoryPhotoRead(path, 'GET', true), false);
  }
  const targets = [...photoTargets(null, login, 'M')].map((path) =>
    new URL(path, 'https://example.org').searchParams.get('accountname')
  );
  assert.deepEqual(targets, [login, 'ORG\\mw']);
});

test('the active site, configured directory and diagnostic failures use the real signed request path', async (t) => {
  const previous = { ...process.env };
  process.env.INTERNAL_API_BASE_URL = 'http://127.0.0.1:3000';
  process.env.INTERNAL_API_SECRET = 'only-used-by-the-profile-photo-unit-test';
  t.after(() => {
    for (const key of ['INTERNAL_API_BASE_URL', 'INTERNAL_API_SECRET']) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  });
  const requests: URL[] = [];
  let mode = 'central';
  let propertyFormat = 'array';
  let lookups = 0;
  t.mock.method(service, 'searchUsers', async (query: string) => {
    lookups++;
    assert.ok([name, email].includes(query));
    const entry = { name, email, userIdentifier: login, role: 'Teammitglied' };
    return mode === 'ambiguous' ? [entry, { ...entry, userIdentifier: 'ORG\\mw2' }] : [entry];
  });
  t.mock.method(globalThis, 'fetch', async (raw: string, options: RequestInit) => {
    const url = new URL(raw);
    requests.push(url);
    assert.equal(url.origin, 'http://127.0.0.1:3000');
    assert.equal(url.searchParams.get('roadmapInstance'), 'it');
    assert.ok(new Headers(options.headers).get('x-roadmap-internal-signature'));
    const central = url.searchParams.get('sharePointDirectory') === 'global';
    if (url.pathname.includes('/siteusers/')) return new Response(null, { status: 404 });
    if (
      url.pathname.includes('/PeopleManager') ||
      url.pathname.includes('UserProfiles.PeopleManager')
    ) {
      assert.equal(url.searchParams.get('@v'), "'" + login + "'");
      if (central || mode === 'restricted') return new Response(null, { status: 403 });
      const entries = [{ Key: 'PictureURL', Value: 'https://other.invalid' + file + '?version=2' }];
      return Response.json({
        AccountName: login,
        UserProfileProperties: propertyFormat === 'array' ? entries : { value: entries },
      });
    }
    assert.equal(options.redirect, 'error');
    if (mode === 'unavailable') throw Error('test outage');
    if (mode === 'html') return new Response('<html>Login</html>');
    if (mode === 'forbidden') return new Response(null, { status: 403 });
    if (mode === 'restricted' && url.searchParams.get('accountname') === 'ORG\\mw')
      return new Response(jpg);
    if (url.pathname.endsWith(file) && (central || mode === 'local')) return new Response(jpg);
    return new Response(null, { status: 404 });
  });
  await service.withInstance('it', async () => {
    const read = async (person: string, allowDirectory = true) => {
      requests.length = 0;
      lookups = 0;
      return readProfilePhoto(person, empty, 'M', allowDirectory);
    };
    assert.equal((await read(name)).image?.type, 'image/jpeg');
    assert.equal(lookups, 1);
    assert.equal(requests.at(-1)?.searchParams.get('sharePointDirectory'), 'global');
    assert.ok(requests.at(-1)?.pathname.endsWith(file));
    assert.equal((await read(login, false)).reason, 'not-found');
    assert.equal(lookups, 0);
    assert.equal(
      requests.some((url) => url.searchParams.has('sharePointDirectory')),
      false
    );
    mode = 'local';
    propertyFormat = 'value';
    assert.equal((await read(email)).image?.type, 'image/jpeg');
    assert.equal(lookups, 1);
    assert.equal(
      requests.some((url) => url.searchParams.has('sharePointDirectory')),
      false
    );
    mode = 'ambiguous';
    for (const person of [name, email]) {
      const result = await read(person);
      assert.equal(result.source, 'directory');
      assert.equal(result.image?.type, 'image/jpeg');
      assert.equal(lookups, 1);
      const profiles = requests.filter((url) => url.searchParams.has('@v'));
      assert.ok(profiles.length > 0);
      assert.ok(profiles.every((url) => url.searchParams.get('@v') === "'" + login + "'"));
      assert.ok(requests.every((url) => !url.searchParams.get('accountname')?.includes('mw2')));
    }
    mode = 'restricted';
    assert.equal((await read(login)).image?.type, 'image/jpeg');
    assert.equal(requests.at(-1)?.searchParams.get('accountname'), 'ORG\\mw');
    for (const [kind, reason] of [
      ['html', 'not-an-image'],
      ['forbidden', 'access-denied'],
      ['unavailable', 'unavailable'],
    ]) {
      mode = kind;
      assert.deepEqual(await read(login), { image: null, reason });
    }
    mode = 'central';
    requests.length = 0;
    assert.equal(
      (await readProfilePhoto('', { path: file, accountName: '' }, 'L', true)).image,
      null
    );
    assert.equal(requests.length, 1);
  });
});

test('a transient column discovery failure is retried and team portraits include later list pages', async (t) => {
  const previous = { ...process.env };
  process.env.INTERNAL_API_BASE_URL = 'http://127.0.0.1:3000';
  process.env.INTERNAL_API_SECRET = 'only-used-by-the-profile-photo-unit-test';
  t.after(() => {
    for (const key of ['INTERNAL_API_BASE_URL', 'INTERNAL_API_SECRET']) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  });
  const slug = 'profile-list-pages';
  const list = 'Roadmap Team Members';
  t.mock.method(service, 'resolveListTitle', async () => list);
  let schemas = 0;
  const requests: URL[] = [];
  const first = {
    Id: 1,
    ProjectId: '24',
    Title: name,
    UserIdentifier: login,
    Role: 'Teammitglied',
  };
  const second = { ...first, Id: 2, Title: 'Ada Test', UserIdentifier: 'ORG\\ada' };
  t.mock.method(globalThis, 'fetch', async (raw: string) => {
    const url = new URL(raw);
    requests.push(url);
    if (url.pathname.endsWith('/fields')) {
      schemas++;
      if (schemas <= 2) return new Response(null, { status: 503 });
      return Response.json({ value: [{ InternalName: 'UserIdentifier', TypeAsString: 'Text' }] });
    }
    if (url.searchParams.get('$skiptoken')) return Response.json({ d: { results: [second] } });
    return Response.json({
      value: [first],
      '@odata.nextLink':
        "https://tenant.invalid/web/_api/web/lists/getByTitle('Roadmap%20Team%20Members')/items?$skiptoken=2",
    });
  });
  await service.withInstance(slug, async () => {
    service.invalidateListSchemaCache(list);
    assert.deepEqual(await service.getListFieldTypes(list), {});
    const members = await service.getTeamMembersForProject('24');
    assert.equal(schemas, 3);
    assert.deepEqual(
      members.map((person) => person.userIdentifier),
      [login, second.UserIdentifier]
    );
    const firstPage = requests.find((request) => request.pathname.endsWith('/items'));
    assert.equal(firstPage?.searchParams.get('$filter'), "ProjectId eq '24'");
    assert.ok(firstPage?.searchParams.get('$select')?.includes('UserIdentifier'));
    assert.ok(
      requests.every(
        (r) =>
          r.origin === 'http://127.0.0.1:3000' && r.searchParams.get('roadmapInstance') === slug
      )
    );
    service.invalidateListSchemaCache(list);
  });
});
