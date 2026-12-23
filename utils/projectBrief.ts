import type { Category, Project } from '@/types';
import { projectPeople } from './projectPhotos';
import { sanitizeRichTextHtml } from './richText';
import { formatProjectDate, projectProgress, statusLabels } from './roadmapTimeline';
import { normalizePhase } from './roadmapView';
import { normalizeAllowedExternalUrl } from './safeUrl';

export type BriefInput = {
  project: Project;
  category?: Pick<Category, 'name' | 'color'>;
  preview?: boolean;
  projectUrl?: string;
  attachments?: Array<{ title: string; url: string }>;
  now?: Date;
};

export type BriefLine = { text: string; url?: string };
export type BriefSection = { title: string; lines: BriefLine[] };

// Preserve the editor's paragraphs and lists without putting HTML into the PDF.
export function briefText(value: string) {
  return sanitizeRichTextHtml(value)
    .replace(/<li>/gi, '• ')
    .replace(/<br\s*\/?>|<\/(?:p|li|h[23]|blockquote|ol|ul)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;|\u00a0/g, ' ')
    .replace(/&amp;/g, '&')
    .split('\n')
    .map((s) => s.trim().replace(/[ \t]+/g, ' '))
    .filter(Boolean)
    .join('\n');
}

function budgetLabel(raw: string) {
  const value = String(raw ?? '').trim();
  if (!value) return '—';
  if (/^\d+$/.test(value)) return new Intl.NumberFormat('de-CH').format(BigInt(value)) + ' CHF';
  return /\bCHF\b/i.test(value) ? value : value + ' CHF';
}

function fileLines(entries: BriefInput['attachments'] = []): BriefLine[] {
  return entries.flatMap((entry) => {
    const url = normalizeAllowedExternalUrl(entry.url);
    return url ? [{ text: entry.title?.trim() || url, url }] : [];
  });
}

export function projectBrief({
  project,
  category,
  preview,
  projectUrl,
  attachments,
  now = new Date(),
}: BriefInput) {
  const title = project.title?.trim() || 'Unbenanntes Projekt';
  const date = new Intl.DateTimeFormat('de-CH', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: 'Europe/Zurich',
  }).format(now);
  const fileTitle =
    title
      .normalize('NFC')
      .replace(/[^\p{L}\p{N}_-]+/gu, '-')
      .slice(0, 85)
      .replace(/^-+|-+$/g, '') || 'Projekt';
  const sections: BriefSection[] = [];
  const details: BriefSection[] = [];
  const add = (column: BriefSection[], title: string, text?: string) => {
    if (text?.trim()) column.push({ title, lines: [{ text: text.trim() }] });
  };
  add(sections, 'Beschreibung', briefText(project.description) || 'Keine Beschreibung hinterlegt.');
  add(sections, 'Nächster Meilenstein', project.naechster_meilenstein);
  add(sections, 'Bisher erreicht', briefText(project.bisher));
  add(sections, 'Nächste Schritte', briefText(project.zukunft));
  add(sections, 'Geplante Umsetzung', project.geplante_umsetzung);
  // The fictional documents in the public demo have intentionally invalid destinations.
  const links = preview
    ? (project.links ?? [])
        .filter((link) => link.title?.trim())
        .map((link) => ({ text: link.title.trim() }))
    : fileLines(project.links);
  if (links.length) sections.push({ title: 'Referenzen', lines: links });
  const documents = preview || project.isReadOnlyMirror ? [] : fileLines(attachments);
  if (documents.length) sections.push({ title: 'Anhänge', lines: documents });

  const people = projectPeople([project]);
  const leads = people.filter((person) => person.isLead).map(({ name }) => name);
  add(details, 'Projektleitung', leads.join('\n') || project.projektleitung?.trim() || '—');
  add(details, 'Budget', budgetLabel(project.budget));
  const team = people
    .filter((person) => !person.isLead)
    .map(({ name, role }) => ({
      text: role && role !== 'Teammitglied' ? name + ' · ' + role : name,
    }));
  if (team.length) details.push({ title: 'Team', lines: team });
  add(details, 'Projektfelder', project.ProjectFields?.join(', '));
  add(details, 'Badges', project.badges?.join(', '));
  if (project.isReadOnlyMirror) {
    add(
      details,
      'Quell-Roadmap',
      project.mirrorSourceInstanceName || project.mirrorSourceInstanceSlug
    );
  }
  const rawCategory = String(project.category || '').trim();
  const label =
    category?.name ||
    project.categoryLabel ||
    (rawCategory && !/^(?:\d+(?:\.0+)?|__uncategorized__)$/.test(rawCategory) ? rawCategory : '');
  const boundary = (iso: string, quarter: string) => {
    const date = formatProjectDate(iso);
    if (date !== '—') return date;
    return /^Q[1-4](?:\s+\d{4})?$/i.test(quarter?.trim()) ? quarter.trim().toUpperCase() : '—';
  };
  const start = boundary(project.startDate, project.startQuarter);
  const end = boundary(project.endDate, project.endQuarter);
  return {
    title,
    date,
    sections,
    details,
    fileName: 'Projektsteckbrief-' + fileTitle + '-' + date.split('.').reverse().join('-') + '.pdf',
    preview: Boolean(preview),
    projectUrl: preview ? null : normalizeAllowedExternalUrl(projectUrl),
    category: label || 'Ohne Kategorie',
    color: category?.color,
    type: project.projectType === 'short' ? 'Kurzzeitprojekt' : 'Langzeitprojekt',
    status: statusLabels[project.status] || 'Ohne Status',
    progress: projectProgress(project),
    period: start === end ? start : start + ' – ' + end,
    phase: normalizePhase(project.projektphase),
  };
}
