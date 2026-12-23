import assert from 'node:assert/strict';
import test from 'node:test';
import { getSampleProjects } from '../../utils/sampleInstanceData';
import {
  explicitAccount,
  firstTeamPhotoAccount,
  normalizeTeamMembers,
  normalizePersonName,
  projectPeople,
  withProjectPhotos,
} from '../../utils/projectPhotos';
import {
  isProfilePictureFile,
  profileImageType,
  sharePointPicturePath,
} from '../../utils/sharePointPhotos';
import { clientDataService as service } from '../../utils/clientDataService';

test('resolve known identifiers without assuming the company mail domain or shortening a name', () => {
  assert.equal(explicitAccount('Mia Müller <mia@example.org>'), 'mia@example.org');
  assert.equal(explicitAccount('i:0#.w|ORG\\mmu'), 'i:0#.w|ORG\\mmu');
  assert.equal(explicitAccount('ORG\\mmu'), 'ORG\\mmu');
  assert.equal(explicitAccount('Mia Julia Müller'), null);
  assert.equal(normalizePersonName(' Müller,  Mia  Julia '), 'Mia Julia Müller');
  const user = { name: 'Müller, Mia Julia', userIdentifier: 'ORG\\mmu' };
  const other = { name: 'Mia Julia Müller', userIdentifier: 'ORG\\mmu2' };
  assert.equal(firstTeamPhotoAccount('Mia Julia Müller', [user, user]), user.userIdentifier);
  assert.equal(firstTeamPhotoAccount('Mia Julia Müller', [other, user]), other.userIdentifier);
  assert.equal(
    firstTeamPhotoAccount('Mia Julia Müller', [{ name: user.name }, user, other]),
    user.userIdentifier
  );
  assert.equal(firstTeamPhotoAccount('Mia Müller', [user]), null);
  assert.equal(
    firstTeamPhotoAccount('JULIA O’NEIL', [{ name: 'Julia O’Neil', email: 'jul@example.org' }]),
    'jul@example.org'
  );
});

test('real profile URLs stay local, honour a stored login and target the viewing instance', () => {
  const original = getSampleProjects()[0];
  const project = withProjectPhotos(
    {
      ...original,
      projektleitung: 'Mia Müller',
      teamMembers: [
        { name: 'Taylor Example', role: 'Team', userIdentifier: 'i:0#.w|ORG\\test' },
        { name: 'No Email', role: 'Team' },
      ],
    },
    'beta'
  );
  const lead = new URL(project.projektleitungImageUrl!, 'https://example.org');
  assert.equal(lead.origin, 'https://example.org');
  assert.ok(lead.pathname.endsWith('/api/user-photo'));
  assert.equal(lead.searchParams.get('roadmapInstance'), 'beta');
  assert.equal(lead.searchParams.get('person'), 'Mia Müller');
  assert.equal(
    new URL(project.teamMembers![0].imageUrl!, lead).searchParams.get('person'),
    'i:0#.w|ORG\\test'
  );
  assert.equal(
    new URL(project.teamMembers![1].imageUrl!, lead).searchParams.get('person'),
    'No Email'
  );
  assert.equal(
    withProjectPhotos({ ...original, projektleitung: '' }, 'beta').projektleitungImageUrl,
    null
  );
});

test('every team member gets an independent lookup even when only the lead has a photo URL', () => {
  const [project] = getSampleProjects();
  const people = projectPeople([
    {
      ...project,
      photoInstanceSlug: 'beta',
      projektleitung: 'Mia Müller',
      projektleitungImageUrl: '/api/user-photo?person=Mia&roadmapInstance=beta',
      teamMembers: [
        { name: 'Jan Muster', role: 'Team', userIdentifier: 'ORG\\jan' },
        { name: 'Nora Beispiel', role: 'Team', userIdentifier: 'nora@example.org' },
        { name: 'Anna Demo', role: 'Team' },
        { name: 'TBD', role: 'Team' },
      ],
    },
  ]);
  const lookups = people.map((person) => {
    if (!person.imageUrl) return null;
    const url = new URL(person.imageUrl, 'https://example.org');
    assert.equal(url.searchParams.get('roadmapInstance'), 'beta');
    return url.searchParams.get('person');
  });
  assert.deepEqual(lookups, ['Mia', 'ORG\\jan', 'nora@example.org', 'Anna Demo', null]);
});

test('a lead listed on a team counts once and namesakes keep separate portraits', () => {
  const project = withProjectPhotos(
    {
      ...getSampleProjects()[0],
      projektleitung: 'Kim Bauer',
      teamMembers: [
        { name: 'Bauer, Kim', role: 'Leitung', userIdentifier: 'kb@example.org' },
        { name: 'Kim Bauer', role: 'Team', userIdentifier: 'kb2@example.org' },
        { name: 'Kim Bauer', role: 'Team', userIdentifier: 'KB2@example.org' },
      ],
    },
    'alpha'
  );
  const people = projectPeople([project, project]);
  assert.equal(project.projektleitungImageUrl, project.teamMembers[0].imageUrl);
  assert.equal(project.projektleitungIdentifier, undefined);
  assert.equal(people[0].isLead, true);
  assert.deepEqual(
    people.map((person) => person.userIdentifier),
    ['kb@example.org', 'kb2@example.org']
  );
  assert.notEqual(people[0].imageUrl, people[1].imageUrl);
  const selected = withProjectPhotos(
    {
      ...project,
      projektleitungImageUrl: null,
      projektleitungIdentifier: 'kb2@example.org',
    },
    'alpha'
  );
  assert.equal(selected.projektleitungImageUrl, selected.teamMembers[1].imageUrl);
  assert.equal(projectPeople([selected])[0].userIdentifier, 'kb2@example.org');
});

test('SharePoint library files work at the root and below a site and never forward arbitrary URLs', () => {
  const file = '/User%20Photos/Profile%20Pictures/test_MThumb.jpg';
  assert.equal(sharePointPicturePath('https://profiles.example.org' + file + '?v=12'), file);
  assert.equal(sharePointPicturePath('/sites/people' + file), '/sites/people' + file);
  assert.equal(
    sharePointPicturePath(
      '/sites/a/_layouts/15/userphoto.aspx?AccountName=i%3A0%23.w%7CORG%5Ctest&Size=M&x=1'
    ),
    '/_layouts/15/userphoto.aspx?size=M&accountname=i%3A0%23.w%7CORG%5Ctest'
  );
  assert.equal(sharePointPicturePath('https://example.org/log-in'), null);
  for (const bad of [
    '/_api/web',
    '/User Photos/Profile Pictures/../file.jpg',
    '/User Photos/Profile Pictures/file%2fother.jpg',
    '//host' + file,
    file + '.html',
    file + '?site=x',
  ]) {
    assert.equal(isProfilePictureFile(bad), false);
  }
  assert.equal(profileImageType(new TextEncoder().encode('<html>Sign in</html>')), null);
  assert.equal(
    profileImageType(Uint8Array.from([255, 216, 255, 224, 0, 16, 74, 70, 73, 70, 0, 1])),
    'image/jpeg'
  );
});

test('SharePoint profile lookup uses an exact login and falls back to the photo handler if the profile service is restricted', async (t) => {
  const previous = { ...process.env };
  process.env.INTERNAL_API_BASE_URL = 'http://localhost:3000';
  process.env.INTERNAL_API_SECRET = 'internal-testing-only-123456789abcdef';
  t.after(() => {
    for (const key of ['INTERNAL_API_BASE_URL', 'INTERNAL_API_SECRET']) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  });
  const login = 'i:0#.w|ORG\\sro';
  const user = { name: 'Sam Robin', userIdentifier: login, role: 'Member' };
  let list = [user];
  t.mock.method(service, 'searchUsers', async () => list);
  const requests: URL[] = [];
  let success = true;
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    requests.push(new URL(url));
    return success
      ? Response.json({
          d: {
            AccountName: login,
            UserProfileProperties: {
              results: [
                {
                  Key: 'PictureURL',
                  Value: 'https://profiles.example.org/User Photos/Profile Pictures/robin.jpg',
                },
              ],
            },
          },
        })
      : new Response(null, { status: 403 });
  });
  await service.withInstance('alpha', async () => {
    const result = await service.resolvePhotoTarget('Robin, Sam');
    assert.deepEqual(result, {
      accountName: login,
      path: '/User%20Photos/Profile%20Pictures/robin.jpg',
    });
    assert.equal(requests[0].searchParams.get('roadmapInstance'), 'alpha');
    assert.equal(requests[0].searchParams.get('@v'), "'" + login + "'");
    success = false;
    assert.deepEqual(await service.resolvePhotoTarget(login), { accountName: login, path: null });
    list = [user, { ...user, userIdentifier: 'i:0#.w|ORG\\sro2' }];
    assert.deepEqual(await service.resolvePhotoTarget('Sam Robin'), {
      accountName: login,
      path: null,
    });
    assert.equal(requests.length, 3);
    assert.equal(requests.at(-1).searchParams.get('@v'), "'" + login + "'");
    list = [];
    assert.equal(await service.resolvePhotoTarget('Sam Robin'), null);
    assert.equal(requests.length, 3);
  });
});

test('team editor preserves only genuine identifiers and ignores image URLs supplied by the client', () => {
  const input = [
    {
      name: ' Test Name ',
      role: ' QA ',
      userIdentifier: 'sample@example.org',
      imageUrl: 'https://example.org/xx',
    },
    { name: 'Second Test', userIdentifier: 'second test' },
    { name: 'Team Lead', userIdentifier: 'ORG\\lead' },
    { name: '', userIdentifier: 'unknown' },
  ];
  const members = normalizeTeamMembers(input);
  assert.deepEqual(members, [
    { name: 'Test Name', role: 'QA', userIdentifier: 'sample@example.org' },
    { name: 'Second Test', role: 'Teammitglied' },
    { name: 'Team Lead', role: 'Teammitglied', userIdentifier: 'ORG\\lead' },
  ]);
  const project = withProjectPhotos(
    { ...getSampleProjects()[0], projektleitung: 'Lead, Team', teamMembers: members },
    'team'
  );
  assert.equal(project.projektleitungImageUrl, project.teamMembers![2].imageUrl);
});

test('directory identifiers round-trip when provisioned and stay optional on older lists', async (t) => {
  const previous = { ...process.env };
  process.env.INTERNAL_API_BASE_URL = 'http://localhost:3000';
  process.env.INTERNAL_API_SECRET = 'internal-testing-only-123456789abcdef';
  t.after(() => {
    for (const key of ['INTERNAL_API_BASE_URL', 'INTERNAL_API_SECRET']) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  });
  const data = {
    name: 'Taylor Test',
    role: 'QA',
    userIdentifier: 'tt@example.org',
    projectId: '123',
  };
  let enabled = true;
  t.mock.method(service, 'resolveListTitle', async () => 'Roadmap Team Members');
  t.mock.method(service, 'getListFieldTypes', async () =>
    enabled ? { UserIdentifier: 'Text' } : {}
  );
  t.mock.method(
    service as unknown as { getRequestDigest: () => Promise<string> },
    'getRequestDigest',
    async () => 'digest'
  );
  t.mock.method(
    service as unknown as { getListMetadata: () => Promise<string> },
    'getListMetadata',
    async () => 'members'
  );
  const writes: Record<string, unknown>[] = [];
  const selects: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    if (init.method === 'POST') {
      writes.push(JSON.parse(String(init.body)));
      return Response.json({ d: { Id: 5 } });
    }
    selects.push(new URL(url).searchParams.get('$select') || '');
    return Response.json({
      value: [
        {
          Id: 5,
          Title: data.name,
          Role: data.role,
          ProjectId: data.projectId,
          UserIdentifier: data.userIdentifier,
        },
      ],
    });
  });
  for (const available of [true, false]) {
    enabled = available;
    const created = await service.createTeamMember(data);
    assert.equal(created.userIdentifier, available ? data.userIdentifier : undefined);
    const [member] = await service.getTeamMembersForProject(data.projectId);
    assert.deepEqual(member, created);
  }
  assert.equal(writes[0].UserIdentifier, data.userIdentifier);
  assert.ok(!('UserIdentifier' in writes[1]));
  assert.ok(selects[0].includes('UserIdentifier'));
  assert.ok(!selects[1].includes('UserIdentifier'));
});
