import type { PDFDocument, PDFFont, PDFPage } from 'pdf-lib';
import { prefixBasePath } from './nextBasePath';
import { projectBrief, type BriefInput, type BriefSection } from './projectBrief';
import { phaseLabels } from './roadmapTimeline';

const margin = 42;
const phases = ['initialisierung', 'konzept', 'realisierung', 'einfuehrung', 'abschluss'];

function accentColor(hex?: string): [number, number, number] {
  if (!/^#(?:[a-f\d]{3}|[a-f\d]{6})$/i.test(hex || '')) return [0.08, 0.08, 0.09];
  const value = hex.length === 4 ? hex.slice(1).replace(/./g, '$&$&') : hex.slice(1);
  const channel = (i: number) => parseInt(value.slice(i, i + 2), 16) / 255;
  return [channel(0), channel(2), channel(4)];
}

type FontFiles = [Uint8Array, Uint8Array];

async function fonts(doc: PDFDocument, files?: FontFiles) {
  if (files) {
    const { default: fontkit } = await import('@pdf-lib/fontkit');
    doc.registerFontkit(fontkit);
    const options = { subset: true, features: { liga: false, clig: false } };
    const [regular, bold] = await Promise.all(files.map((file) => doc.embedFont(file, options)));
    return { regular, bold };
  }
  const { StandardFonts } = await import('pdf-lib');
  return {
    regular: await doc.embedFont(StandardFonts.Helvetica),
    bold: await doc.embedFont(StandardFonts.HelveticaBold),
  };
}

// Use text and vector geometry. The printout remains searchable at any zoom
// and does not depend on screen width, dark mode or a screenshot of the page.
export async function buildProjectPdf(input: BriefInput, files?: FontFiles) {
  const { PDFDocument, PDFHexString, PageSizes, rgb } = await import('pdf-lib');
  const [width, height] = PageSizes.A4;
  const contentWidth = width - 2 * margin;
  const bodyBottom = height - 74;
  const ink = rgb(0.08, 0.08, 0.09);
  const text = rgb(0.19, 0.19, 0.21);
  const muted = rgb(0.36, 0.36, 0.38);
  const rule = rgb(0.84, 0.84, 0.85);
  const brief = projectBrief(input);
  const doc = await PDFDocument.create();
  doc.setTitle('Projektsteckbrief · ' + brief.title, { showInWindowTitleBar: true });
  doc.setAuthor('JSDoIT Roadmap');
  doc.setLanguage('de-CH');
  const { regular, bold } = await fonts(doc, files);
  const glyphs = new Set(regular.getCharacterSet());
  const accent = rgb(...accentColor(brief.color));
  let page: PDFPage;

  function clean(value: string) {
    return Array.from(value.normalize('NFC').replace(/[\u0000-\u001f\u007f]/g, ' '), (char) =>
      glyphs.has(char.codePointAt(0)) ? char : '?'
    ).join('');
  }
  function line(x: number, top: number, length: number, color = rule, thickness = 0.75) {
    page.drawRectangle({ x, y: height - top - thickness, width: length, height: thickness, color });
  }
  function write(
    value: string,
    x: number,
    baseline: number,
    size: number,
    font = regular,
    color = ink,
    url?: string
  ) {
    const label = clean(value);
    const y = height - baseline;
    page.drawText(label, { x, y, font, size, color });
    if (!url) return;
    const length = font.widthOfTextAtSize(label, size);
    line(x, baseline + 2, length, muted, 0.5);
    // Only normalized project links enter this method. Hex strings keep PDF
    // delimiters in a URL (e.g. parentheses in a filename) literal.
    const uri = PDFHexString.of(
      Array.from(new TextEncoder().encode(url), (byte) => byte.toString(16).padStart(2, '0')).join(
        ''
      )
    );
    const link = doc.context.obj({
      Type: 'Annot',
      Subtype: 'Link',
      Rect: [x, y - 3, x + length, y + size],
      Border: [0, 0, 0],
      A: { Type: 'Action', S: 'URI', URI: uri },
    });
    page.node.addAnnot(doc.context.register(link));
  }
  function right(value: string, baseline: number, size: number, font = regular, color = muted) {
    write(
      value,
      width - margin - font.widthOfTextAtSize(clean(value), size),
      baseline,
      size,
      font,
      color
    );
  }
  const measurements = new Map<string, number>();
  function wrap(value: string, max: number, font: PDFFont, size: number) {
    const lines: string[] = [];
    const measure = (word: string) => {
      const key = font.name + size + ':' + word;
      if (!measurements.has(key)) measurements.set(key, font.widthOfTextAtSize(word, size));
      return measurements.get(key);
    };
    const space = measure(' ');
    for (const paragraph of value.split(/\r?\n/)) {
      let current = '';
      let used = 0;
      for (const word of clean(paragraph).split(/\s+/).filter(Boolean)) {
        const length = measure(word);
        if (current && used + space + length > max) {
          lines.push(current);
          current = '';
          used = 0;
        }
        if (length <= max) {
          used += (current ? space : 0) + length;
          current += (current ? ' ' : '') + word;
          continue;
        }
        // Long document names and URLs may have no word boundaries at all.
        for (const char of word) {
          const part = measure(char);
          if (used + part > max) {
            lines.push(current);
            current = '';
            used = 0;
          }
          current += char;
          used += part;
        }
      }
      if (current) lines.push(current);
    }
    return lines;
  }
  function startPage() {
    page = doc.addPage(PageSizes.A4);
    // The three timeline bars and dot from RoadmapMark, drawn at print resolution.
    for (const [x, y, length] of [
      [1, 8, 25],
      [10, 19, 27],
      [1, 30, 22],
      [29, 8, 8],
    ]) {
      const left = margin + x / 2;
      const mid = height - 31 - y / 2;
      page.drawRectangle({
        x: left + 2,
        y: mid - 2,
        width: (length - 8) / 2,
        height: 4,
        color: ink,
      });
      for (const end of [left + 2, left + length / 2 - 2])
        page.drawCircle({ x: end, y: mid, size: 2, color: ink });
    }
    write('JSDoIT Roadmap', margin + 26, 44, 11, bold);
    right(brief.preview ? 'Projektsteckbrief · Beispieldaten' : 'Projektsteckbrief', 44, 10);
    line(margin, 64, contentWidth, ink, 1);
  }

  startPage();
  page.drawCircle({ x: margin + 4, y: height - 86, size: 4, color: accent });
  const category = wrap(brief.category + '   /   ' + brief.type, contentWidth - 15, regular, 10);
  const title = wrap(brief.title, contentWidth, bold, 25);
  let top = 90;
  for (const row of category.slice(0, 2)) {
    write(row, margin + 14, top, 10, regular, muted);
    top += 14;
  }
  if (category.length > 2)
    brief.details.unshift({ title: 'Kategorie', lines: [{ text: brief.category }] });
  if (title.length > 3) {
    brief.sections.unshift({ title: 'Vollständiger Projekttitel', lines: [{ text: brief.title }] });
    const clipped = Array.from(title[2]);
    while (clipped.length && bold.widthOfTextAtSize(clipped.join('') + '…', 25) > contentWidth) {
      clipped.pop();
    }
    title[2] = clipped.join('').trimEnd() + '…';
  }
  for (const row of title.slice(0, 3)) {
    write(row, margin, top + 18, 25, bold);
    top += 30;
  }

  top += 11;
  page.drawRectangle({
    x: margin,
    y: height - top - 61,
    width: contentWidth,
    height: 61,
    color: rgb(0.953, 0.953, 0.957),
  });
  const progressX = margin + 360;
  const progressWidth = contentWidth - 376;
  const percent = brief.progress === null ? '—' : Number(brief.progress.toFixed(2)) + ' %';
  for (const [x, label, value] of [
    [margin + 16, 'Status', brief.status],
    [margin + 161, 'Zeitraum', brief.period],
    [progressX, 'Fortschritt', percent],
  ] as const) {
    write(label, x, top + 21, 9.5, regular, muted);
    write(value, x, top + 42, 11.5, bold);
  }
  const inset = Math.max(50, bold.widthOfTextAtSize(percent, 11.5) + 9);
  line(progressX + inset, top + 36, progressWidth - inset, rule, 4);
  if (brief.progress)
    line(progressX + inset, top + 36, ((progressWidth - inset) * brief.progress) / 100, accent, 4);
  top += 61;
  if (phases.includes(brief.phase)) {
    const step = (contentWidth + 6) / phases.length;
    phases.forEach((phase, index) => {
      const active = phase === brief.phase;
      const x = margin + step * index;
      line(x, top + 18, step - 6, active ? ink : rule, active ? 3 : 1);
      write(phaseLabels[phase], x, top + 36, 9.5, active ? bold : regular, active ? ink : muted);
    });
    top += 38;
  }

  // Both columns share the first page. Carry only the unprinted content onto
  // subsequent pages, using their entire width for longer text.
  function column(sections: BriefSection[], x: number, start: number, span: number) {
    let y = start;
    const size = 10.5;
    const pitch = 15.5;
    for (const [index, section] of sections.entries()) {
      const paragraphs = section.lines.flatMap(({ text, url }) =>
        text
          .split(/\r?\n/)
          .map((part) => ({ text: clean(part).trim().replace(/\s+/g, ' '), url }))
          .filter((part) => part.text)
      );
      if (!paragraphs.length) continue;
      const first = wrap(paragraphs[0].text, span, regular, size);
      // Do not leave a heading at the bottom by itself or split a short paragraph.
      if (y + 19 + Math.min(first.length, 3) * pitch > bodyBottom) return sections.slice(index);
      write(section.title, x, y + 11, 12, bold);
      y += 19;
      for (const [n, paragraph] of paragraphs.entries()) {
        if (n > 0) y += 4;
        const rows = n === 0 ? first : wrap(paragraph.text, span, regular, size);
        let remaining = paragraph.text;
        for (const row of rows) {
          // Keep short entries (e.g. a name and role) together. Reflow the
          // original text on the next page rather than freezing narrow lines.
          const keep = remaining === paragraph.text && rows.length <= 3 ? rows.length : 1;
          if (y + pitch * keep > bodyBottom) {
            const rest = [{ text: remaining, url: paragraph.url }, ...paragraphs.slice(n + 1)];
            return [{ title: section.title, lines: rest }, ...sections.slice(index + 1)];
          }
          write(row, x, y + 11, size, regular, text, paragraph.url);
          y += pitch;
          remaining = remaining.slice(row.length).trimStart();
        }
      }
      y += 18;
    }
    return [];
  }
  const main = 306;
  const gap = 32;
  const left = column(brief.sections, margin, top + 26, main);
  const side = column(brief.details, margin + main + gap, top + 26, contentWidth - main - gap);
  let overflow = [...left, ...side];
  while (overflow.length) {
    startPage();
    const heading = wrap(brief.title, contentWidth - 20, bold, 15);
    write(heading[0] + (heading.length > 1 ? '…' : ''), margin, 96, 15, bold);
    overflow = column(overflow, margin, 122, contentWidth);
  }

  doc.getPages().forEach((sheet, index, pages) => {
    page = sheet;
    line(margin, height - 55, contentWidth);
    write('Stand ' + brief.date, margin, height - 34, 9, regular, muted);
    if (brief.projectUrl)
      write(
        'Projekt in der Roadmap öffnen',
        margin + 177,
        height - 34,
        9,
        regular,
        text,
        brief.projectUrl
      );
    right('Seite ' + (index + 1) + ' von ' + pages.length, height - 34, 9);
  });
  return { bytes: await doc.save(), fileName: brief.fileName };
}

async function loadFont(style: 'regular' | 'semibold') {
  const response = await fetch(prefixBasePath('/fonts/inter-' + style + '.woff?v=2'), {
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error('Font unavailable');
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (String.fromCharCode(...bytes.subarray(0, 4)) !== 'wOFF')
    throw new Error('Invalid font response');
  return bytes;
}

export async function downloadProjectPdf(input: BriefInput) {
  const files = await Promise.all([loadFont('regular'), loadFont('semibold')]).catch(
    () => undefined
  );
  const { bytes, fileName } = await buildProjectPdf(input, files);
  const url = URL.createObjectURL(
    new Blob([Uint8Array.from(bytes).buffer], { type: 'application/pdf' })
  );
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  try {
    anchor.click();
  } finally {
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
}
