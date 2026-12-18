import { useEffect, useMemo, useState } from 'react';
import type { Category, Project, ProjectOrderByCategory } from '@/types';
import { buildInstanceAwareUrl } from '@/utils/auth';
import { INSTANCE_QUERY_PARAM } from '@/utils/instanceConfig';
import { matchesProject, type RoadmapView } from '@/utils/roadmapView';
import { projectsInYear } from '@/utils/roadmapTimeline';
import { moveItem, projectGroups } from '@/utils/roadmapOrder';
import { UNCATEGORIZED_ID } from '@/utils/categoryUtils';

interface Options {
  initialProjects: Project[];
  initialCategories: Category[];
  initialProjectOrderByCategory: ProjectOrderByCategory;
  view: RoadmapView;
  isAdmin: boolean;
  instanceSlug: string;
}

export type SortItem =
  { kind: 'category'; id: string } | { kind: 'project'; id: string; categoryId: string };

export default function useRoadmapProjects({
  initialProjects,
  initialCategories,
  initialProjectOrderByCategory,
  view,
  isAdmin,
  instanceSlug,
}: Options) {
  const [categories, setCategories] = useState(initialCategories);
  const [order, setOrder] = useState(initialProjectOrderByCategory);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => setCategories(initialCategories), [initialCategories]);
  useEffect(() => setOrder(initialProjectOrderByCategory), [initialProjectOrderByCategory]);

  const fullGroups = useMemo(
    () => projectGroups(initialProjects, categories, order),
    [initialProjects, categories, order]
  );
  const availableCategories = useMemo(
    () => fullGroups.map((group) => group.category),
    [fullGroups]
  );
  const yearGroups = useMemo(
    () =>
      fullGroups.map(({ category, projects }) => ({
        category,
        projects: projectsInYear(projects, view.year),
      })),
    [fullGroups, view.year]
  );
  const displayedProjects = useMemo(
    () => yearGroups.flatMap((group) => group.projects),
    [yearGroups]
  );
  const groups = useMemo(() => {
    const now = Date.now();
    const active = view.cats && new Set(view.cats);
    return yearGroups.flatMap(({ category, projects }) => {
      if (active && !active.has(category.id)) return [];
      const visible = projects.filter((project) => matchesProject(project, view, now));
      return visible.length ? [{ category, projects: visible }] : [];
    });
  }, [view, yearGroups]);
  const orderedProjects = useMemo(() => groups.flatMap((group) => group.projects), [groups]);
  const canSortCategories =
    isAdmin && groups.filter((g) => g.category.id !== UNCATEGORIZED_ID).length > 1;
  const canReorder =
    canSortCategories || (isAdmin && groups.some((group) => group.projects.length > 1));

  async function move(source: SortItem, targetId: string) {
    if (!isAdmin || saving || source.id === targetId) return;
    let endpoint: string;
    let body:
      { orderedCategoryIds: string[] } | { categoryId: string; orderedProjectIds: string[] };
    let restore: () => void;
    if (source.kind === 'category') {
      if (!canSortCategories) return;
      const next = moveItem(categories, source.id, targetId);
      if (next === categories) return;
      endpoint = '/api/categories/reorder';
      body = { orderedCategoryIds: next.map((category) => category.id) };
      restore = () => setCategories(categories);
      setCategories(next);
    } else {
      const { categoryId } = source;
      const group = fullGroups.find((g) => g.category.id === categoryId);
      if (!group) return;
      const next = moveItem(group.projects, source.id, targetId);
      if (next === group.projects) return;
      const orderedProjectIds = next.map((project) => project.id);
      endpoint = '/api/projects/reorder';
      body = { categoryId, orderedProjectIds };
      restore = () => setOrder(order);
      setOrder({ ...order, [categoryId]: orderedProjectIds });
    }

    setError(null);
    setSaving(true);
    try {
      const url = instanceSlug
        ? endpoint + '?' + INSTANCE_QUERY_PARAM + '=' + encodeURIComponent(instanceSlug)
        : endpoint;
      const response = await fetch(buildInstanceAwareUrl(url), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!response.ok) throw new Error('HTTP ' + response.status);
    } catch {
      restore();
      setError(
        'Die Reihenfolge konnte nicht gespeichert werden. Die vorherige Reihenfolge wurde wiederhergestellt.'
      );
    } finally {
      setSaving(false);
    }
  }

  return {
    categories,
    availableCategories,
    groups,
    displayedProjects,
    orderedProjects,
    canSortCategories,
    canReorder,
    move,
    saving,
    error,
  };
}
