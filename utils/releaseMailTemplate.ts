import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  formatReleaseDate,
  releaseGroups,
  roadmapFilm,
  type ReleaseDetails,
  type ReleaseGroup,
} from './releaseNotes';

const escape = (text: string) =>
  text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const symbols: Record<ReleaseGroup, string> = { added: '+', changed: '&#8599;', fixed: '&#10003;' };
const table = 'role="presentation" border="0" cellpadding="0" cellspacing="0"';
const font = "'Segoe UI',Helvetica,Arial,sans-serif";
const caption = 'Du erhältst diese E-Mail, weil du ein Konto für die Roadmap hast.';
const intro =
  'Schön, dass du die Roadmap nutzt! Hier findest du die wichtigsten Änderungen auf einen Blick.';

function inlineImage(filename: string, contentType: string) {
  return {
    filename,
    contentType,
    content: readFileSync(join(process.cwd(), 'public', 'release-mail', filename)),
    cid: filename + '@roadmap.jsd',
    contentDisposition: 'inline' as const,
  };
}

let images: ReturnType<typeof inlineImage>[] | undefined;
let filmImage: ReturnType<typeof inlineImage> | undefined;
export function releaseMailImages(withFilm = false) {
  images ??= [inlineImage('mark.png', 'image/png'), inlineImage('orbit.jpg', 'image/jpeg')];
  if (!withFilm) return images;
  filmImage ??= inlineImage(roadmapFilm.id + '.gif', 'image/gif');
  return [...images, filmImage];
}

function filmLink(updateLink: string) {
  const url = new URL(updateLink);
  url.searchParams.set('film', roadmapFilm.id);
  return url.href;
}

// Table layout and inline styles are intentional for desktop Outlook. Keep
// every heading and link readable when images or responsive rules are blocked.
export function renderReleaseMail(
  entry: ReleaseDetails,
  href: string,
  preview = false,
  givenName?: string | null
) {
  const greeting = givenName ? 'Hallo ' + givenName : 'Hallo';
  const [logo, orbit, film] = releaseMailImages(entry.mailFilm === roadmapFilm.id).map((image) =>
    preview
      ? 'data:' + image.contentType + ';base64,' + image.content.toString('base64')
      : 'cid:' + image.cid
  );
  const movieUrl = film && !preview ? filmLink(href) : '#';
  const movieLabel = 'Film ansehen · ' + roadmapFilm.duration;
  // The animated poster plays once and has a complete first frame for static clients.
  // Leave a separate text link available when inline images are disabled.
  const movie = film
    ? `
  <table ${table} width="100%" style="width:100%;table-layout:fixed">
    <tr><td style="padding:0 0 9px">
      <a href="${escape(movieUrl)}" style="display:block;text-decoration:none;${preview ? 'pointer-events:none;' : ''}">
        <img src="${film}" width="532" alt="Die neue Roadmap – Produktfilm öffnen" style="display:block;border:0;width:100%;max-width:532px;height:auto;border-radius:18px">
      </a>
    </td></tr>
    <tr><td align="left" style="padding:0 0 25px">
      <a class="ink" href="${escape(movieUrl)}" style="font-size:15px;line-height:22px;font-weight:600;color:#111111;text-decoration:underline;${preview ? 'pointer-events:none;' : ''}">${movieLabel} &nbsp; &#8599;</a>
    </td></tr>
  </table>`
    : '';
  const title = escape(entry.title);
  const version = entry.version ? 'Version ' + entry.version : '';
  const date = formatReleaseDate(entry.releasedOn);
  const groups = releaseGroups.filter((group) => entry[group.key].length);
  const subject = ('Roadmap' + (version ? ' · ' + version : '') + ' – ' + entry.title).replace(
    /[\u0000-\u001f\u007f]/g,
    ' '
  );
  const text = [
    'Roadmap · Kanton Basel-Stadt',
    [date, version].filter(Boolean).join(' · '),
    entry.title,
    greeting,
    intro,
    ...(film ? [roadmapFilm.title + ' – ' + movieLabel + '\n' + movieUrl] : []),
    ...groups.map(({ key, label }) => [label, ...entry[key].map((line) => '• ' + line)].join('\n')),
    'Update in der Roadmap öffnen\n' + href,
    'Herzliche Grüsse\nDein Roadmap-Team',
    caption,
  ].join('\n\n');
  const sections = groups
    .map(({ key, label }, index) => {
      const lines = entry[key]
        .map(
          (line) => `
      <tr>
        <td width="17" valign="top" class="muted" style="font-size:15px;line-height:23px;color:#6b6b6b;padding:6px 0 0">&#8226;</td>
        <td class="copy" style="font-size:15px;line-height:23px;color:#343434;padding:6px 0 0;overflow-wrap:anywhere;word-break:break-word">${escape(line)}</td>
      </tr>`
        )
        .join('');
      const last = index === groups.length - 1;
      return `<tr>
      <td valign="top" width="46" style="width:46px;padding:0">
        <table ${table} width="32"><tr><td align="center" width="32" height="32" bgcolor="#eeeeee" class="symbol" style="border-radius:50%;color:#111111;font:500 19px/32px 'Segoe UI Symbol',Arial,sans-serif">${symbols[key]}</td></tr></table>
      </td>
      <td valign="top" style="padding:3px 0 ${last ? '0' : '25px'};overflow-wrap:anywhere">
        <h2 class="ink" style="color:#111111;font-size:19px;line-height:25px;letter-spacing:-.4px;font-weight:600;margin:0">${label}</h2>
        <table ${table} width="100%" style="width:100%;table-layout:fixed">${lines}</table>
      </td>
    </tr>`;
    })
    .join('');
  const html = `<!doctype html>
<html lang="de-CH">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${title}</title>
<style>
:root {color-scheme:light dark;supported-color-schemes:light dark}
body,table,td,p,h1,h2,a {font-family:${font}}
table {border-spacing:0;mso-table-lspace:0pt;mso-table-rspace:0pt}
@media only screen and (max-width:540px) {
  .outside {padding:12px 8px!important}
  .pad {padding-left:20px!important;padding-right:20px!important}
  .hero {font-size:27px!important;line-height:31px!important;letter-spacing:-.8px!important}
  .orb {width:100px!important}
  .brand {font-size:17px!important}
  .date {font-size:12px!important}
  .copy {font-size:15px!important;line-height:22px!important}
}
@media only screen and (max-width:360px) {
  .orb {display:none!important;width:0!important;max-height:0!important}
}
@media (prefers-color-scheme:dark) {
  .page {background-color:#121212!important}
  .paper {background-color:#222222!important}
  .ink {color:#fafafa!important}
  .copy {color:#e2e2e2!important}
  .muted {color:#bdbdbd!important}
  .symbol {background-color:#3b3b3b!important;color:#ffffff!important}
  .action {background-color:#f5f5f5!important;color:#101010!important}
}
</style>
</head>
<body class="page" style="margin:0;padding:0;background-color:#ededed;font-family:${font};-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;mso-hide:all">${escape(entry[groups[0].key][0])}</div>
<table ${table} width="100%" bgcolor="#ededed" class="page"><tr><td align="center" class="outside" style="padding:28px 12px">
<!--[if mso]><table role="presentation" width="600" align="center"><tr><td><![endif]-->
<table ${table} width="100%" align="center" style="width:100%;max-width:600px;table-layout:fixed">
<tr><td bgcolor="#000000" class="pad" style="border-radius:26px 26px 0 0;padding:27px 34px 20px;background-color:#000000">
  <table ${table} width="100%"><tr>
    <td width="42"><img src="${logo}" alt="" width="36" height="36" style="border:0;display:block"></td>
    <td align="left" style="color:#ffffff"><span class="brand" style="font-size:20px;line-height:23px;letter-spacing:-.6px;font-weight:600">Roadmap</span><br><span style="font-size:11px;line-height:15px;color:#c6c6c6">Kanton Basel-Stadt</span></td>
    <td align="right" class="date" style="color:#e1e1e1;font-size:13px;line-height:18px">${date}</td>
  </tr></table>
  <table ${table} width="100%" style="table-layout:fixed;width:100%"><tr>
    <td align="left" valign="middle" style="padding:25px 10px 25px 0;overflow-wrap:anywhere;word-break:break-word">
      <p style="font-size:13px;line-height:20px;font-weight:500;color:#c6c6c6;margin:0 0 11px">Was ist neu?${version ? ' &nbsp;·&nbsp; ' + escape(version) : ''}</p>
      <h1 class="hero" style="font-size:35px;line-height:39px;font-weight:600;letter-spacing:-1.1px;color:#ffffff;margin:0">${title}</h1>
    </td>
    <td align="right" class="orb" width="182" valign="middle" style="width:182px"><img src="${orbit}" width="182" alt="" class="orb" style="border:0;display:block;width:182px;max-width:100%;height:auto"></td>
  </tr></table>
</td></tr>
<tr><td align="left" bgcolor="#ffffff" class="paper pad" style="padding:31px 34px 34px;border-radius:0 0 26px 26px;background-color:#ffffff">
  <p class="ink" style="font-size:18px;line-height:24px;color:#111111;font-weight:600;margin:0 0 6px;overflow-wrap:anywhere">${escape(greeting)}</p>
  <p class="copy" style="font-size:15px;line-height:23px;color:#343434;margin:0 0 26px">${intro}</p>
  ${movie}<table ${table} width="100%" style="table-layout:fixed;width:100%">${sections}</table>
  <table ${table} style="margin-top:28px"><tr><td bgcolor="#121212" class="action" style="border-radius:30px;mso-padding-alt:14px 22px">
    <a href="${escape(href)}" class="action" style="background-color:#121212;border-radius:30px;display:inline-block;font-size:15px;line-height:20px;font-weight:600;text-decoration:none;color:#ffffff;padding:14px 22px;${preview ? 'pointer-events:none;' : ''}">Update öffnen &nbsp; &#8599;</a>
  </td></tr></table>
  <p class="copy" style="font-size:15px;line-height:23px;color:#343434;margin:26px 0 0">Herzliche Grüsse<br><strong class="ink" style="font-weight:600;color:#111111">Dein Roadmap-Team</strong></p>
</td></tr>
<tr><td align="center" class="muted pad" style="padding:20px 25px 3px;color:#626262;font-size:12px;line-height:18px">JSDoIT Roadmap &nbsp;·&nbsp; Kanton Basel-Stadt<br>${caption}</td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table>
</body></html>`;
  return { subject, html, text };
}

export function releaseMessage(
  entry: ReleaseDetails,
  delivery: { href: string; from: string; recipient: string; givenName: string | null }
) {
  const { href, from, recipient, givenName } = delivery;
  return {
    from: { name: 'JSDoIT Roadmap', address: from },
    to: recipient,
    envelope: { from, to: [recipient] },
    ...renderReleaseMail(entry, href, false, givenName),
    attachments: releaseMailImages(entry.mailFilm === roadmapFilm.id).map((image) => ({
      ...image,
    })),
  };
}
