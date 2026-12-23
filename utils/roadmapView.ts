import type { ParsedUrlQuery } from 'querystring';
import type { Project } from '@/types';
import { getRichTextPlainText } from './richText';
import { scales, type TimelineScale, monthSpan, projectProgress } from './roadmapTimeline';

export const progressLabels = {
  all: 'Alle',
  'not-started': 'Noch nicht gestartet',
  active: 'In Arbeit',
  'almost-done': 'Fast fertig',
  completed: 'Abgeschlossen',
};

export const attributeLabels = {
  'with-team': 'Mit Team',
  'with-links': 'Mit Links',
  'with-owner': 'Mit Projektleitung',
  'with-milestone': 'Mit Meilenstein',
};

export const projectTypeLabels = { short: 'Kurzzeitprojekt', long: 'Langzeitprojekt' };
export const normalizePhase = (value?: string) =>
  (value || '').trim().toLowerCase().replace('einführung', 'einfuehrung');

export type ChoiceFilter = 'status' | 'phase' | 'ptype' | 'lead' | 'badges' | 'tags' | 'attrs';

export type RoadmapFilters = Record<ChoiceFilter, string[]> & {
  q: string;
  progress: keyof typeof progressLabels;
  start: number;
  end: number;
  running: boolean;
  // null includes every category, including any new ones added to this instance.
  cats: string[] | null;
};

export type RoadmapView = RoadmapFilters & {
  year: number;
  scale: TimelineScale;
  view: 'tiles' | 'timeline';
};

export const defaultFilters: RoadmapFilters = {
  q: '',
  status: [],
  phase: [],
  badges: [],
  tags: [],
  lead: [],
  attrs: [],
  ptype: [],
  progress: 'all',
  start: 1,
  end: 12,
  running: false,
  cats: null,
};

const scalar = (value?: string | string[]) => (Array.isArray(value) ? value[0] : value);
const list = (value?: string | string[]) =>
  (Array.isArray(value) ? value : (value || '').split(',')).filter(Boolean);
const month = (value: string | string[] | undefined, fallback: number) => {
  const n = Number(scalar(value));
  return Number.isInteger(n) && n >= 1 && n <= 12 ? n : fallback;
};
const lower = (s: string) => s.toLowerCase();

export function parseRoadmapView(query: ParsedUrlQuery, year: number): RoadmapView {
  const progress = scalar(query.progress);
  const scale = scalar(query.scale);
  const selectedYear = Number(scalar(query.year));
  const start = month(query.start, 1);
  return {
    q: scalar(query.q) || '',
    status: list(query.status).map(lower),
    ptype: list(query.ptype).map(lower),
    phase: list(query.phase).map(normalizePhase),
    attrs: list(query.attrs).map(lower),
    lead: list(query.lead),
    tags: list(query.tags),
    badges: list(query.badges),
    progress: Object.keys(progressLabels).includes(progress)
      ? (progress as RoadmapView['progress'])
      : 'all',
    start,
    end: Math.max(start, month(query.end, 12)),
    running: scalar(query.running) === '1',
    cats: query.cats === undefined ? null : list(query.cats),
    scale: Object.keys(scales).includes(scale) ? (scale as TimelineScale) : 'quarters',
    view: scalar(query.view) === 'tiles' ? 'tiles' : 'timeline',
    year:
      Number.isInteger(selectedYear) && selectedYear >= 1000 && selectedYear <= 9999
        ? selectedYear
        : year,
  };
}

export function roadmapViewQuery(view: RoadmapView, year: number): ParsedUrlQuery {
  const query: ParsedUrlQuery = {};
  if (view.q) query.q = view.q;
  for (const key of [
    'status',
    'ptype',
    'phase',
    'attrs',
    'lead',
    'tags',
    'badges',
    'cats',
  ] as const) {
    const values = view[key];
    // Repeated parameters preserve commas in names. A single parameter must
    // still be readable as the original comma-separated format.
    if (values?.length)
      query[key] = values.some((v) => v.includes(','))
        ? values.length === 1
          ? [...values, '']
          : values
        : values.join(',');
  }
  if (view.cats?.length === 0) query.cats = '';
  if (view.start !== 1) query.start = String(view.start);
  if (view.end !== 12) query.end = String(view.end);
  if (view.progress !== 'all') query.progress = view.progress;
  if (view.running) query.running = '1';
  if (view.view === 'tiles') query.view = 'tiles';
  if (view.scale !== 'quarters') query.scale = view.scale;
  if (view.year !== year) query.year = String(view.year);
  return query;
}

export function toggleChoice(values: string[], value: string) {
  return values.includes(value) ? values.filter((v) => v !== value) : [...values, value];
}

function progressBucket(value: number): RoadmapView['progress'] {
  if (!Number.isFinite(value) || value <= 0) return 'not-started';
  if (value >= 100) return 'completed';
  return value >= 75 ? 'almost-done' : 'active';
}

const containsAny = (available: string[] | undefined, selected: string[]) =>
  !selected.length ||
  (available || []).some((v) => selected.some((s) => s.toLowerCase() === v?.toLowerCase()));

export function matchesProject(project: Project, view: RoadmapView, now: number): boolean {
  if (view.status.length && !view.status.includes((project.status || '').toLowerCase()))
    return false;
  if (view.phase.length && !view.phase.includes(normalizePhase(project.projektphase))) return false;
  if (view.ptype.length && !view.ptype.includes((project.projectType || 'long').toLowerCase()))
    return false;
  if (view.lead.length && !view.lead.includes(project.projektleitung?.trim())) return false;
  if (view.progress !== 'all' && view.progress !== progressBucket(projectProgress(project) ?? 0))
    return false;
  if (!containsAny(project.badges, view.badges) || !containsAny(project.ProjectFields, view.tags))
    return false;

  if (view.attrs.length) {
    const attributes: Record<string, boolean> = {
      'with-team': Boolean(project.teamMembers?.length),
      'with-links': Boolean(project.links?.length),
      'with-owner': Boolean(project.projektleitung?.trim()),
      'with-milestone': Boolean(project.naechster_meilenstein?.trim()),
    };
    if (!view.attrs.every((a) => attributes[a] === true)) return false;
  }
  if (view.start !== 1 || view.end !== 12) {
    const span = monthSpan(project, view.year);
    if (span.end < view.start || span.start > view.end) return false;
  }
  if (view.running && !(Date.parse(project.startDate) <= now && now <= Date.parse(project.endDate)))
    return false;

  const query = view.q.trim().toLowerCase();
  return (
    !query ||
    [
      project.title,
      project.projektleitung,
      project.naechster_meilenstein,
      ...(project.badges || []),
      ...(project.ProjectFields || []),
      ...(project.teamMembers || []).map((m) => m.name),
      getRichTextPlainText(project.description),
    ].some((value) => value?.toLowerCase().includes(query))
  );
}
