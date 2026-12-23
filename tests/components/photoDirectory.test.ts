import assert from 'node:assert/strict';
import test from 'node:test';
import { findPhotoAccount, type PhotoProfile } from '../../utils/photoDirectory';
import { projectPeople, withProjectPhotos } from '../../utils/projectPhotos';
import { projectBrief } from '../../utils/projectBrief';
import { getSampleProjects } from '../../utils/sampleInstanceData';

const primary = {
  name: 'Müller, Mia',
  userIdentifier: 'ORG\\mia',
  email: 'mia.mueller@example.org',
};
const duplicate = { ...primary, userIdentifier: 'ORG\\old', email: 'old@example.org' };
const extra = { ...primary, userIdentifier: 'ORG\\extra', email: '' };
const account = { account: primary.userIdentifier, email: primary.email };
const profile = (id: string): PhotoProfile => ({
  accountName: id,
  path: null,
  hidden: false,
  workEmail: id === primary.userIdentifier ? primary.email : duplicate.email,
});
const noProfile = async () => null;

test('an unambiguous work account survives secondary logins, stale accounts and picker ordering', async () => {
  const resolve = (entries: (typeof primary)[], hidden = false) =>
    findPhotoAccount(
      'Mia Müller',
      async () => entries,
      async (id) =>
        id === duplicate.userIdentifier
          ? { ...profile(id), hidden, workEmail: hidden ? duplicate.email : undefined }
          : profile(id)
    );
  assert.deepEqual(await resolve([extra, primary, duplicate]), account);
  assert.deepEqual(await resolve([duplicate, extra, primary], true), account);
  assert.deepEqual(await resolve([primary, primary, extra]), account);
  assert.deepEqual(
    await findPhotoAccount('Mia Müller', async () => [primary, extra], noProfile),
    account
  );
});

test('unresolved namesakes use the first matching account in picker order, regardless of who has a photo', async () => {
  const people = async () => [duplicate, primary];
  for (const other of [null, { ...profile(duplicate.userIdentifier), path: '/photo.png' }]) {
    assert.deepEqual(
      await findPhotoAccount('Mia Müller', people, async (id) =>
        id === primary.userIdentifier ? profile(id) : other
      ),
      { account: duplicate.userIdentifier, email: duplicate.email }
    );
  }
  assert.deepEqual(
    await findPhotoAccount(
      'Mia Müller',
      async () => [primary, duplicate],
      async (id) =>
        id === primary.userIdentifier ? profile(id) : { ...profile(id), path: '/photo.png' }
    ),
    account
  );
  assert.deepEqual(
    await findPhotoAccount(
      'Mia Müller',
      async () => [primary, { ...duplicate, email: primary.email }],
      noProfile
    ),
    account
  );
  assert.deepEqual(
    await findPhotoAccount(
      'Mia Müller',
      async () => [extra, primary, duplicate],
      async (id) => profile(id)
    ),
    { account: extra.userIdentifier, email: undefined }
  );
});

test('a full result page can use the first exact account while unrelated or invalid entries cannot provide a photo', async () => {
  const unrelated = { ...duplicate, name: 'Mia Müller-Graf' };
  const invalid = { name: primary.name, userIdentifier: 'unknown' };
  assert.deepEqual(
    await findPhotoAccount(
      'Mia Müller',
      async () => [unrelated, invalid, primary, ...Array(17).fill(duplicate)],
      noProfile
    ),
    account
  );
  assert.equal(await findPhotoAccount('Mia Müller', async () => [invalid], noProfile), null);
  assert.equal(await findPhotoAccount('Mia Müller', async () => [unrelated], noProfile), null);
  assert.equal(await findPhotoAccount('Mia Müller', async () => [], noProfile), null);
});

test('a surname-first retry and missing middle name require corroboration from the directory', async () => {
  const queries: string[] = [];
  const search = async (q: string) => {
    queries.push(q);
    return q.includes(',') ? [{ ...primary, name: 'Mia Carla Müller' }] : [];
  };
  assert.deepEqual(
    await findPhotoAccount('Mia Müller', search, async (id) => profile(id)),
    account
  );
  assert.deepEqual(queries, ['Mia Müller', 'Müller, Mia']);
  assert.equal(await findPhotoAccount('Lia Müller', search, async (id) => profile(id)), null);
  assert.equal(
    await findPhotoAccount('Mia Müller', search, async (id) => ({
      ...profile(id),
      workEmail: duplicate.email,
    })),
    null
  );
  assert.equal(
    await findPhotoAccount('Mia Müller', search, async (id) => ({ ...profile(id), hidden: true })),
    null
  );
});

test('an inexact search skips unrelated names and stops at the first corroborated work account', async () => {
  const seen: string[] = [];
  const match = await findPhotoAccount(
    'Mia Müller',
    async () => [
      { ...duplicate, name: 'Mia Müller-Graf' },
      { ...primary, name: 'Mia Carla Müller' },
      { ...primary, name: 'Mia Lena Müller', userIdentifier: 'ORG\\another' },
    ],
    async (id) => {
      seen.push(id);
      return profile(id);
    }
  );
  assert.deepEqual(match, account);
  assert.deepEqual(seen, [primary.userIdentifier]);
});

test('legacy free text is split without sharing a photo or changing editable fields and placeholders stay local', async () => {
  const project = withProjectPhotos(
    {
      ...getSampleProjects()[0],
      projektleitung: 'Mia Müller; Lou Graf',
      projektleitungIdentifier: 'ORG\\wrong',
      teamMembers: [
        { ...primary, role: 'Teammitglied' },
        { name: 'Elif Müller; Jan Beispiel', role: 'Projektleitung' },
        { name: 'TBD', role: 'Teammitglied' },
      ],
    },
    'west'
  );
  const people = projectPeople([project]);
  assert.equal(project.projektleitung, 'Mia Müller; Lou Graf');
  assert.equal(project.teamMembers[1].name, 'Elif Müller; Jan Beispiel');
  assert.deepEqual(
    people.map((person) => person.name),
    ['Mia Müller', 'Lou Graf', 'Elif Müller', 'Jan Beispiel', 'TBD']
  );
  assert.equal(people.filter((p) => p.isLead).length, 2);
  assert.deepEqual(
    people.slice(0, 4).map(({ imageUrl }) => {
      const url = new URL(imageUrl, 'https://example.org');
      assert.equal(url.searchParams.get('roadmapInstance'), 'west');
      return url.searchParams.get('person');
    }),
    [primary.userIdentifier, 'Lou Graf', 'Elif Müller', 'Jan Beispiel']
  );
  assert.equal(people.at(-1).imageUrl, null);
  const details = projectBrief({ project }).details;
  assert.equal(details[0].lines[0].text, 'Mia Müller\nLou Graf');
  assert.match(JSON.stringify(details), /Elif Müller · Projektleitung/);
  for (const name of ['TBD', 'T. B. D.', 'Test', 'offen', 'Mia Müller; Lou Graf']) {
    assert.equal(
      await findPhotoAccount(name, async () => assert.fail('unexpected picker lookup'), noProfile),
      null
    );
  }
});
