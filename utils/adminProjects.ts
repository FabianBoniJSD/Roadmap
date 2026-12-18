import { INSTANCE_QUERY_PARAM } from '@/utils/instanceConfig';
import type { Category, Project } from '@/types';
import { findCategoryByAnyValue, UNCATEGORIZED_ID } from '@/utils/categoryUtils';

export const adminTabs = ['projects', 'categories', 'rights', 'settings'] as const;
export type AdminTab = (typeof adminTabs)[number];
export function adminTab(value: unknown): AdminTab {
  return adminTabs.find((tab) => tab === value) || 'projects';
}

export function adminHome(query: Record<string, string | string[] | undefined>, tab: AdminTab) {
  const instance = query[INSTANCE_QUERY_PARAM];
  return {
    pathname: '/admin',
    query: { tab, ...(instance ? { [INSTANCE_QUERY_PARAM]: instance } : {}) },
  };
}

export const projectStatus: Record<Project['status'], string> = {
  completed: 'Abgeschlossen',
  'in-progress': 'In Umsetzung',
  planned: 'Geplant',
  paused: 'Pausiert',
  cancelled: 'Gestoppt',
};

export type ProjectFilters = {
  search: string;
  category: string;
  status: string;
  scope: 'all' | 'due' | 'mirrors';
  sort: 'default' | 'name' | 'end';
};

export const allProjects: ProjectFilters = {
  search: '',
  category: '',
  status: '',
  scope: 'all',
  sort: 'default',
};

const dayFormat = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Zurich',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

export function projectDay(value: string | Date) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? dayFormat.format(date) : '';
}

export function dateLabel(isoDay: string) {
  return isoDay ? isoDay.split('-').reverse().join('.') : '';
}

export function projectRows(
  projects: Project[],
  categories: Category[],
  today = projectDay(new Date())
) {
  return projects.map((project) => {
    const mirror = Boolean(project.isReadOnlyMirror);
    const category = mirror ? undefined : findCategoryByAnyValue(project.category, categories);
    const categoryName =
      category?.name ||
      project.categoryLabel ||
      project.mirrorSourceInstanceName ||
      (mirror ? 'Gespiegelt' : 'Ohne Kategorie');
    const categoryId = mirror ? '' : category?.id || UNCATEGORIZED_ID;
    const start = projectDay(project.startDate);
    const end = projectDay(project.endDate);
    const due = Boolean(
      !mirror &&
      end &&
      end < today &&
      project.status !== 'completed' &&
      project.status !== 'cancelled'
    );
    const period = [
      dateLabel(start) || project.startQuarter || '–',
      dateLabel(end) || project.endQuarter || '–',
    ];
    return { project, category, categoryId, categoryName, start, end, period, due, mirror };
  });
}

export function filterProjects(rows: ReturnType<typeof projectRows>, filters: ProjectFilters) {
  const words = filters.search.trim().toLocaleLowerCase('de-CH').split(/\s+/);
  const matches = rows.filter(({ project, categoryId, categoryName }) => {
    if (filters.category && categoryId !== filters.category) return false;
    if (filters.status && project.status !== filters.status) return false;
    const searchable = [project.title, project.projektleitung, categoryName]
      .join(' ')
      .toLocaleLowerCase('de-CH');
    return words.every((word) => searchable.includes(word));
  });
  const result = matches.filter((row) =>
    filters.scope === 'due' ? row.due : filters.scope === 'mirrors' ? row.mirror : true
  );
  if (filters.sort === 'name') {
    result.sort((a, b) =>
      (a.project.title || '').localeCompare(b.project.title || '', 'de-CH', { numeric: true })
    );
  } else if (filters.sort === 'end') {
    result.sort((a, b) => (a.end || '9999-12-31').localeCompare(b.end || '9999-12-31'));
  }
  return {
    result,
    counts: {
      all: matches.length,
      due: matches.filter((row) => row.due).length,
      mirrors: matches.filter((row) => row.mirror).length,
    },
  };
}

export function categoryUsage(
  rows: ReturnType<typeof projectRows>,
  categories: Category[],
  id: string
) {
  return {
    projects: rows.filter((row) => !row.mirror && row.categoryId === id).length,
    children: categories.filter((category) => category.parentId === id).length,
  };
}
