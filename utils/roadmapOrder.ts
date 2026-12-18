import type { Category, Project, ProjectOrderByCategory } from '@/types';
import { findCategoryByAnyValue, UNCATEGORIZED_ID } from './categoryUtils';

const uncategorized: Category = {
  id: UNCATEGORIZED_ID,
  name: 'Ohne Kategorie',
  icon: 'FiLayers',
  color: '#808080',
};

export type ProjectGroup = { category: Category; projects: Project[] };

export function moveItem<T extends { id: string }>(
  items: T[],
  sourceId: string,
  targetId: string
): T[] {
  const from = items.findIndex((item) => item.id === sourceId);
  const to = items.findIndex((item) => item.id === targetId);
  if (from < 0 || to < 0 || from === to) return items;
  const result = items.slice();
  const [item] = result.splice(from, 1);
  result.splice(to, 0, item);
  return result;
}

// Build the full order once, before the year and filters are applied. Moving
// projects must retain hidden records in the saved sequence.
export function projectGroups(
  projects: Project[],
  categories: Category[],
  order: ProjectOrderByCategory
): ProjectGroup[] {
  const byCategory = new Map<string, Project[]>();
  for (const project of projects) {
    const id = findCategoryByAnyValue(project.category, categories)?.id ?? UNCATEGORIZED_ID;
    const group = byCategory.get(id);
    if (group) group.push(project);
    else byCategory.set(id, [project]);
  }
  const options = byCategory.has(UNCATEGORIZED_ID) ? [...categories, uncategorized] : categories;
  return options.map((category) => {
    const entries = byCategory.get(category.id) || [];
    const ids = order[category.id];
    if (Array.isArray(ids) && ids.length && entries.length > 1) {
      const position = new Map<string, number>();
      ids.forEach((id, index) => {
        if (!position.has(id)) position.set(id, index);
      });
      // Stable sort leaves unlisted items in their original order.
      entries.sort(
        (a, b) => (position.get(a.id) ?? ids.length) - (position.get(b.id) ?? ids.length)
      );
    }
    return { category, projects: entries };
  });
}
