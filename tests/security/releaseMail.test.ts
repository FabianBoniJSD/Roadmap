import assert from 'node:assert/strict';
import test from 'node:test';
import type { NextApiRequest, NextApiResponse } from 'next';
import { createTransport } from 'nodemailer';
import preview from '../../pages/api/admin/release-mail-preview';
import { releaseMailConfig, releaseAddress } from '../../utils/releaseMailConfig';
import {
  accountFromSession,
  personalName,
  resolveReleaseRecipients,
} from '../../utils/releaseRecipients';
import {
  renderReleaseMail,
  releaseMailImages,
  releaseMessage,
} from '../../utils/releaseMailTemplate';
import { deliveryFailure } from '../../utils/releaseMailTransport';
import { roadmapFilm, validateRelease, type ReleaseDetails } from '../../utils/releaseNotes';

const release = {
  title: 'Änderungen <b>im Überblick</b>',
  version: '2.4',
  releasedOn: '2026-12-23',
  added: ['Ein Projekt als PDF speichern', '<img src=x onerror="alert(1)">'],
  changed: [],
  fixed: ['Fortschritt bei Abschluss korrigiert'],
};
const url = 'https://roadmap.example.invalid/app/release-notes?update=7';

test('a verified Microsoft mailbox takes precedence over UPN, account ID and access aliases', () => {
  const person = accountFromSession({
    source: 'entra',
    username: 'User@Example.invalid',
    entra: {
      mail: 'Mailbox@Example.invalid',
      id: 'GUID',
      tenantId: 'TENANT',
      givenName: '  Zoë ',
      upn: 'USER@example.invalid',
      onPremisesDomainName: 'CORP',
      onPremisesSamAccountName: 'person',
    },
  });
  assert.ok(person);
  assert.equal(person.userKey, 'tenant:guid');
  assert.equal(accountFromSession({ username: 'local@example.invalid', source: 'local' }), null);
  const { recipients, unresolved } = resolveReleaseRecipients(
    [person],
    [
      'tenant:guid',
      'corp\\person',
      'user@example.invalid',
      'Mailbox@example.invalid',
      'Other@example.invalid',
      'other@EXAMPLE.invalid',
      'blocked@example.invalid',
      'unknown-id',
      'UNKNOWN-ID',
    ],
    ['blocked@example.invalid']
  );
  assert.deepEqual(recipients, [
    { recipient: 'mailbox@example.invalid', givenName: 'Zoë' },
    { recipient: 'other@example.invalid', givenName: null },
  ]);
  assert.equal(unresolved, 1);
  assert.deepEqual(
    resolveReleaseRecipients([person], ['mailbox@example.invalid'], ['USER@example.invalid'])
      .recipients,
    []
  );
});

test('a shared address receives only one neutral greeting, and names are never inferred from email', () => {
  const a = accountFromSession({
    source: 'entra',
    entra: { upn: 'shared@example.invalid', givenName: 'Anna' },
  });
  const b = { ...a, userKey: 'second', givenName: 'Mira' };
  assert.deepEqual(resolveReleaseRecipients([a, b], []).recipients, [
    { recipient: 'shared@example.invalid', givenName: null },
  ]);
  assert.equal(personalName('Ana-María'), 'Ana-María');
  assert.equal(personalName('anna@example.invalid'), null);
  assert.equal(personalName('Luca\nBcc: x'), null);
  assert.equal(personalName('<script>'), null);
  assert.equal(
    accountFromSession({ source: 'entra', username: 'anna@example.invalid', entra: {} }).givenName,
    null
  );
});

test('each address is a single mailbox without display names, guest identifiers or injected headers', () => {
  for (const invalid of [
    'a@example.invalid,b@example.invalid',
    'a@example.invalid\r\nBcc: b@example.invalid',
    'Name <user@example.invalid>',
    'u#EXT#@tenant.onmicrosoft.com',
    'a@b@d.test',
    'user..name@example.invalid',
    '@example.invalid',
    'domain\\user',
    'a@-example.invalid',
    'one@example.invalid;second@example.invalid',
    'someone@example.invalid\n',
  ])
    assert.equal(releaseAddress(invalid), null);
  assert.equal(releaseAddress(' User+filter@EXAMPLE.invalid '), 'user+filter@example.invalid');
});

test('relay and release links use trusted deployment settings and stay off by default on localhost', () => {
  const env = {
    NODE_ENV: 'production',
    APP_ORIGIN: 'https://roadmap.example.invalid,https://second.invalid',
    NEXT_PUBLIC_BASE_PATH_PROD: '/app/',
  };
  assert.deepEqual(releaseMailConfig(env), {
    host: 'mail.bs.ch',
    port: 25,
    from: 'no-reply-roadmap@jsd.bs.ch',
    url: url.split('?')[0],
  });
  assert.equal(releaseMailConfig({ ...env, RELEASE_MAIL_ENABLED: 'false' }), null);
  assert.equal(releaseMailConfig({ ...env, NODE_ENV: 'development' }), null);
  assert.equal(releaseMailConfig({ ...env, APP_ORIGIN: 'http://localhost:3000' }), null);
  assert.equal(releaseMailConfig({ ...env, APP_ORIGIN: 'javascript:alert(1)' }), null);
  assert.equal(releaseMailConfig({ ...env, RELEASE_SMTP_PORT: '0' }), null);
  assert.equal(
    releaseMailConfig({ ...env, RELEASE_MAIL_FROM: 'sender@example.invalid\r\nCc: x' }),
    null
  );
});

test('each message has a friendly personal greeting, safe content, text fallback and embedded graphics', () => {
  const { subject, html, text } = renderReleaseMail(release, url, false, 'Zoë');
  assert.match(subject, /Roadmap · Version 2\.4/);
  for (const body of [html, text]) {
    assert.ok(body.includes(url));
    assert.match(body, /Hallo Zoë/);
    assert.match(body, /Schön, dass du die Roadmap nutzt!/);
    assert.match(body, /Dein Roadmap-Team/);
    assert.match(body, /23\. Dezember 2026/);
    assert.match(body, /Behoben/);
    assert.doesNotMatch(body, /Verbessert/);
  }
  assert.ok(html.includes('&lt;b&gt;im Überblick&lt;/b&gt;'));
  assert.ok(html.includes('&lt;img src=x'));
  assert.doesNotMatch(html, /<img src=x|src="https?:|data:image/i);
  for (const image of releaseMailImages()) {
    assert.ok(html.includes('src="cid:' + image.cid + '"'));
    assert.equal(image.contentDisposition, 'inline');
    assert.ok(image.content.byteLength > 0);
  }
  const sample = renderReleaseMail({ ...release, version: null }, '#', true);
  assert.match(sample.text, /Hallo\n\nSchön/);
  assert.doesNotMatch(sample.text, /Version/);
  assert.match(sample.html, /data:image\/jpeg;base64,/);
  assert.doesNotMatch(sample.html, /src="cid:/);
  assert.doesNotMatch(
    renderReleaseMail({ ...release, title: 'Name\r\nBcc: extra' }, url).subject,
    /[\r\n]/
  );
});

test('the generated MIME message contains only the individual recipient and two inline images', async () => {
  // The stream transport only serialises the message and makes no network connections.
  const transport = createTransport({ streamTransport: true, buffer: true });
  const recipient = 'person@example.invalid';
  const from = releaseMailConfig({
    NODE_ENV: 'production',
    APP_ORIGIN: 'https://roadmap.example.invalid',
  }).from;
  const message = releaseMessage(release, { href: url, from, recipient, givenName: 'Anna' });
  const result = await transport.sendMail(message);
  assert.deepEqual(result.envelope, { from, to: [recipient] });
  const mime = result.message.toString();
  assert.match(mime, /^From: JSDoIT Roadmap <no-reply-roadmap@jsd\.bs\.ch>/im);
  assert.match(mime, /^To: person@example\.invalid/im);
  assert.doesNotMatch(mime, /^(?:Bcc|Cc):/im);
  assert.match(mime, /Content-Type: text\/plain/i);
  assert.match(mime, /Content-Type: text\/html/i);
  assert.match(mime, /Hallo Anna/);
  assert.equal(mime.match(/Content-Disposition: inline/gi)?.length, 2);
  for (const image of releaseMailImages())
    assert.ok(mime.includes('Content-ID: <' + image.cid + '>'));
});

test('the film is opt-in at publication and a retry reproduces the immutable mail selection', () => {
  const enabled = {
    ...release,
    mailFilm: roadmapFilm.id,
    videoUrl: 'https://example.invalid/fake',
  };
  const snapshot = validateRelease(enabled, true, '2026-12-24');
  assert.ok('data' in snapshot);
  assert.deepEqual(snapshot.data, { ...release, mailFilm: roadmapFilm.id });
  assert.deepEqual(validateRelease(enabled, false), { data: release });
  for (const mailFilm of [
    true,
    'https://example.invalid/other.mp4',
    '../upload',
    { id: roadmapFilm.id },
  ]) {
    assert.ok('error' in validateRelease({ ...release, mailFilm }, true, '2026-12-24'));
  }
  const retry = validateRelease(JSON.parse(JSON.stringify(snapshot.data)), true, '9999-12-31');
  assert.deepEqual(retry, snapshot);
  const sample = renderReleaseMail(snapshot.data, '#', true, 'Anna');
  assert.match(sample.html, /data:image\/gif;base64,R0lGOD/);
  assert.doesNotMatch(sample.html, /src="cid:|https?:\/\/|<video|<script|<iframe/i);
  for (const body of [sample.text, sample.html]) assert.match(body, /Film ansehen/);
  const ordinary = renderReleaseMail(release, url);
  assert.doesNotMatch(ordinary.html + ordinary.text, /Film ansehen|roadmap-2026|image\/gif/);
});

test('the preview is inline and the full film opens on the trusted release page, retaining its base path and update', async () => {
  const entry: ReleaseDetails = { ...release, mailFilm: roadmapFilm.id };
  const delivery = {
    href: url,
    from: 'no-reply-roadmap@jsd.bs.ch',
    recipient: 'person@example.invalid',
    givenName: 'Anna',
  };
  const message = releaseMessage(entry, delivery);
  const film = url + '&film=' + roadmapFilm.id;
  assert.ok(message.text.includes(film));
  assert.equal(message.html.split(film.replace('&', '&amp;')).length - 1, 2);
  assert.ok(message.html.includes('href="' + url + '"'));
  assert.match(message.html, /src="cid:roadmap-2026\.gif@roadmap\.jsd"/);
  assert.doesNotMatch(message.html, /<script|<iframe|<video|src="https?:|data:image/i);
  assert.equal(message.attachments.length, 3);
  const image = message.attachments[2];
  assert.equal(image.contentType, 'image/gif');
  assert.equal(image.contentDisposition, 'inline');
  assert.equal(image.content.subarray(0, 6).toString(), 'GIF89a');
  assert.ok(image.content.byteLength < 300 * 1024);
  const transport = createTransport({ streamTransport: true, buffer: true });
  const result = await transport.sendMail(message);
  const mime = result.message.toString();
  assert.match(mime, /Content-ID: <roadmap-2026\.gif@roadmap\.jsd>/i);
  assert.match(mime, /Content-Type: image\/gif/);
  assert.doesNotMatch(mime, /Content-Type: video|Content-Disposition: attachment/i);
  assert.equal(releaseMessage(release, delivery).attachments.length, 2);
});

test('a lost SMTP acknowledgement does not cause duplicate delivery', () => {
  assert.equal(deliveryFailure({ responseCode: 451, command: 'DATA' }), 'temporary');
  assert.equal(deliveryFailure({ code: 'ECONNREFUSED' }), 'temporary');
  assert.equal(deliveryFailure({ responseCode: 550, command: 'RCPT TO' }), 'failed');
  assert.equal(deliveryFailure({ command: 'DATA', code: 'ETIMEDOUT' }), 'uncertain');
  assert.equal(deliveryFailure({ code: 'ECONNECTION' }), 'uncertain');
});

test('guest requests cannot obtain the release email preview or account counts', async () => {
  const headers = new Map<string, string>();
  const res = {
    statusCode: 0,
    setHeader(key: string, value: string) {
      headers.set(key, value);
    },
    status(n: number) {
      this.statusCode = n;
      return this;
    },
    json() {},
  };
  await preview(
    { method: 'POST', headers: {}, query: {}, body: { entry: release } } as NextApiRequest,
    res as unknown as NextApiResponse
  );
  assert.equal(res.statusCode, 401);
  assert.equal(headers.get('Cache-Control'), 'private, no-store');
});
