import type { Project } from '@/types';

export const scales = {
  quarters: 'Quartale',
  months: 'Monate',
  weeks: 'Wochen',
  years: 'Jahre',
};
export type TimelineScale = keyof typeof scales;

export const months = [
  'Jan',
  'Feb',
  'Mär',
  'Apr',
  'Mai',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Okt',
  'Nov',
  'Dez',
];

export const statusLabels: Record<Project['status'], string> = {
  planned: 'Geplant',
  'in-progress': 'In Umsetzung',
  paused: 'Pausiert',
  completed: 'Abgeschlossen',
  cancelled: 'Gestoppt',
};

export const phaseLabels: Record<string, string> = {
  initialisierung: 'Initialisierung',
  konzept: 'Konzept',
  realisierung: 'Realisierung',
  einfuehrung: 'Einführung',
  einführung: 'Einführung',
  abschluss: 'Abschluss',
};

export const projectProgress = ({ fortschritt }: Project) =>
  Number.isFinite(fortschritt) ? Math.max(0, Math.min(100, fortschritt)) : null;

// The date part of a SharePoint ISO value denotes the calendar day. In particular,
// 23:59:59Z on the last day of a quarter must not move a bar into the next one.
const dateFormatter = new Intl.DateTimeFormat('de-CH', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  timeZone: 'UTC',
});

export function formatProjectDate(iso?: string): string {
  const date = Date.parse(iso || '');
  return Number.isFinite(date) ? dateFormatter.format(date) : '—';
}

function quarterBoundary(quarter: string, year: number, end: boolean) {
  const index = ['Q1', 'Q2', 'Q3', 'Q4'].indexOf(quarter.toUpperCase());
  const month = index < 0 ? (end ? 12 : 0) : (index + Number(end)) * 3;
  return new Date(
    end ? Date.UTC(year, month, 0, 23, 59, 59) : Date.UTC(year, month, 1)
  ).toISOString();
}

// Keep quarter-only records visible in the timeline, filters and project preview.
export function projectsInYear(projects: Project[], year: number): Project[] {
  const first = Date.UTC(year, 0, 1);
  const next = Date.UTC(year + 1, 0, 1);
  return projects.flatMap((project) => {
    const startDate =
      project.startDate ||
      (project.startQuarter && quarterBoundary(project.startQuarter, year, false));
    const endQuarter = project.endQuarter || project.startQuarter;
    const endDate = project.endDate || (endQuarter && quarterBoundary(endQuarter, year, true));
    const start = Date.parse(startDate);
    const end = Date.parse(endDate);
    if (!(start <= end && start < next && end >= first)) return [];
    return [project.startDate && project.endDate ? project : { ...project, startDate, endDate }];
  });
}

const day = 86400000;
const week = 7 * day;
function firstIsoMonday(year: number) {
  const fourth = Date.UTC(year, 0, 4);
  return fourth - ((new Date(fourth).getUTCDay() + 6) % 7) * day;
}

export function timelineSlots(year: number, scale: TimelineScale) {
  if (scale === 'years') return Array.from({ length: 5 }, (_, i) => String(year - 2 + i));
  if (scale === 'quarters') return ['Q1', 'Q2', 'Q3', 'Q4'];
  if (scale === 'months') return months;
  const length = (firstIsoMonday(year + 1) - firstIsoMonday(year)) / week;
  return Array.from({ length }, (_, i) => String(i + 1));
}

function slotFor(date: Date, year: number, scale: TimelineScale) {
  const offset = date.getUTCFullYear() - year;
  if (scale === 'years') return offset + 2;
  if (scale === 'weeks') return Math.floor((date.getTime() - firstIsoMonday(year)) / week);
  const month = offset * 12 + date.getUTCMonth();
  return scale === 'months' ? month : Math.floor(month / 3);
}

export function currentSlot(year: number, scale: TimelineScale, count: number, now = new Date()) {
  if (scale !== 'years' && now.getFullYear() !== year) return -1;
  const today = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  const slot = slotFor(today, year, scale);
  return scale === 'years' ? slot : Math.min(count - 1, Math.max(0, slot));
}

export function timelinePosition(
  project: Project,
  year: number,
  scale: TimelineScale,
  count: number
) {
  const index = (value: string) =>
    Math.min(count - 1, Math.max(0, slotFor(new Date(value), year, scale)));
  const start = index(project.startDate);
  const end = index(project.endDate);
  return { left: (start / count) * 100, width: ((end - start + 1) / count) * 100 };
}

export function monthSpan(project: Project, year: number) {
  return {
    start: Math.max(1, 1 + slotFor(new Date(project.startDate), year, 'months')),
    end: Math.min(12, 1 + slotFor(new Date(project.endDate), year, 'months')),
  };
}

export function projectSummary(projects: Project[], year: number) {
  const monthly = months.map(() => 0);
  const statuses = new Map<string, number>();
  const people = new Set<string>();
  let total = 0;
  let measured = 0;
  for (const project of projects) {
    const progress = projectProgress(project);
    if (progress !== null) {
      measured++;
      total += progress;
    }
    const status = project.status || 'unknown';
    statuses.set(status, (statuses.get(status) ?? 0) + 1);
    const { start, end } = monthSpan(project, year);
    for (let index = start - 1; index < end; index++) monthly[index]++;
    const names = [
      project.projektleitung,
      ...(project.teamMembers ?? []).map((member) => member.name),
    ];
    for (const name of names) {
      if (name?.trim()) people.add(name.trim().toLowerCase());
    }
  }
  return {
    year,
    monthly,
    statuses,
    people: people.size,
    measured,
    count: projects.length,
    average: measured ? Math.round((total / measured) * 10) / 10 : null,
  };
}
