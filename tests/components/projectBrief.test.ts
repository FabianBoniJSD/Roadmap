import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, PDFDict, PDFHexString, PDFName, PageSizes } from 'pdf-lib';
import { briefText, projectBrief } from '../../utils/projectBrief';
import { buildProjectPdf } from '../../utils/projectBriefPdf';
import { getSampleCategories, getSampleProjects } from '../../utils/sampleInstanceData';

const project = {
  ...getSampleProjects()[2],
  id: '314',
  title: 'Qualität / Ergänzung: «Zürich»?',
  fortschritt: 0,
  budget: '0',
  description: '<p>Änderungen &amp; Neuigkeiten</p><ul><li>Erstens</li><li>Zweitens</li></ul>',
  projektleitungIdentifier: 'private-login@example.org',
  links: [
    { id: '1', title: 'Details', url: 'https://example.org/info(1)' },
    { id: '2', title: 'Invalid', url: 'javascript:alert(1)' },
    { id: '3', title: 'Secret', url: 'https://user:password@example.org/' },
  ],
};
const input = {
  project,
  category: getSampleCategories()[2],
  now: new Date('2026-12-22T23:31:00Z'),
  projectUrl: 'https://example.org/project/314?roadmapInstance=demo',
  attachments: [
    { title: 'Ziele.pdf', url: 'https://example.org/api/attachments/314/download?documentId=3' },
  ],
};

test('the brief contains readable Swiss dates, roles, plain text, real zero amounts and safe links', () => {
  const brief = projectBrief(input);
  assert.equal(brief.progress, 100);
  assert.equal(brief.fileName, 'Projektsteckbrief-Qualität-Ergänzung-Zürich-2026-12-23.pdf');
  assert.equal(brief.date, '23.12.2026');
  assert.equal(brief.category, input.category.name);
  assert.equal(brief.sections[0].lines[0].text, 'Änderungen & Neuigkeiten\n• Erstens\n• Zweitens');
  assert.equal(briefText('<p>2 &lt; 3</p><script>alert(1)</script>'), '2 < 3');
  assert.match(JSON.stringify(brief.details), /0 CHF/);
  assert.match(JSON.stringify(brief.details), /Eva Demo/);
  assert.doesNotMatch(JSON.stringify(brief), /private-login|Invalid|Secret|javascript|password/);
  const preview = projectBrief({ ...input, preview: true, project: getSampleProjects()[0] });
  assert.equal(preview.projectUrl, null);
  assert.doesNotMatch(JSON.stringify(preview), /example\.invalid|Ziele\.pdf/);
  assert.match(JSON.stringify(preview), /Pilotkonzept/);
  const mirrored = projectBrief({
    ...input,
    project: { ...project, isReadOnlyMirror: true, mirrorSourceInstanceName: 'Digitalisierung' },
  });
  assert.doesNotMatch(JSON.stringify(mirrored), /Ziele\.pdf/);
  assert.match(JSON.stringify(mirrored), /Digitalisierung/);
});

test('a real A4 PDF embeds the local typeface and clickable references without changing the project', async () => {
  const font = (style: string) =>
    Uint8Array.from(readFileSync('public/fonts/inter-' + style + '.woff'));
  const files: [Uint8Array, Uint8Array] = [font('regular'), font('semibold')];
  // The short loca table of a PDF subset stores half-offsets. Unaligned source
  // glyphs in a replacement WOFF can yield invisible letters despite valid text extraction.
  for (const file of files) {
    const face = fontkit.create(file) as unknown as { loca: { offsets: number[] } };
    assert.ok(face.loca.offsets.every((value) => value % 2 === 0));
  }
  const { bytes } = await buildProjectPdf(input, files);
  const doc = await PDFDocument.load(bytes);
  assert.equal(doc.getPageCount(), 1);
  const page = doc.getPage(0);
  assert.deepEqual(page.getSize(), { width: PageSizes.A4[0], height: PageSizes.A4[1] });
  assert.equal(doc.getTitle(), 'Projektsteckbrief · ' + project.title);
  const urls = page.node
    .Annots()
    .asArray()
    .map((ref) => {
      const action = doc.context.lookup(ref, PDFDict).lookup(PDFName.of('A'), PDFDict);
      return action.lookup(PDFName.of('URI'), PDFHexString).decodeText();
    });
  assert.deepEqual(urls, [project.links[0].url, input.attachments[0].url, input.projectUrl]);
  assert.equal(project.fortschritt, 0);
});

test('long descriptions, single words and teams flow onto continuation pages without losing late links', async () => {
  const { bytes } = await buildProjectPdf({
    ...input,
    projectUrl: undefined,
    project: {
      ...project,
      description: 'Langer Abschnitt. '.repeat(330) + 'x'.repeat(1600),
      teamMembers: Array.from({ length: 60 }, (_, i) => ({
        name: 'Mitarbeiter ' + i,
        role: 'Teammitglied',
      })),
    },
  });
  const doc = await PDFDocument.load(bytes);
  assert.ok(doc.getPageCount() > 1);
  assert.equal(
    doc.getPages().reduce((total, page) => total + (page.node.Annots()?.size() || 0), 0),
    2
  );
});
