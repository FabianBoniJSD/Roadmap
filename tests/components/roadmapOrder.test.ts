import assert from 'node:assert/strict';
import test from 'node:test';
import { getSampleCategories, getSampleProjects } from '../../utils/sampleInstanceData';
import { UNCATEGORIZED_ID } from '../../utils/categoryUtils';
import { moveItem, projectGroups } from '../../utils/roadmapOrder';

test('ordering keeps projects hidden by a filter, including previously unlisted items', () => {
  const [category] = getSampleCategories();
  const items = getSampleProjects().map((p, index) => ({
    ...p,
    id: String(index),
    category: category.id,
  }));
  const [group] = projectGroups(items, [category], { [category.id]: ['1', '0', '4', '4'] });
  assert.deepEqual(
    group.projects.map((p) => p.id),
    ['1', '0', '4', '2', '3']
  );
  const next = moveItem(group.projects, '1', '4');
  assert.deepEqual(
    next.map((p) => p.id),
    ['0', '4', '1', '2', '3']
  );
  assert.equal(next.length, items.length);
  assert.equal(items[0].id, '0');
  assert.equal(group.projects[0].id, '1');
  assert.equal(moveItem(next, '4', '4'), next);
  assert.equal(moveItem(next, '4', 'unknown'), next);
});

test('project grouping resolves SharePoint category variants and keeps empty and unknown categories', () => {
  const [first, second] = getSampleCategories();
  const categories = [{ ...first, id: '42' }, second];
  const projects = getSampleProjects()
    .slice(0, 3)
    .map((p, index) => ({
      ...p,
      category: ['42.0', first.name.toUpperCase(), 'missing'][index],
    }));
  const groups = projectGroups(projects, categories, {});
  assert.deepEqual(
    groups.map((g) => g.category.id),
    ['42', second.id, UNCATEGORIZED_ID]
  );
  assert.deepEqual(
    groups.map((g) => g.projects.length),
    [2, 0, 1]
  );
  assert.deepEqual(
    projectGroups([], categories, {}).map((g) => g.category),
    categories
  );
});
