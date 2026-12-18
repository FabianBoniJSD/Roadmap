type Row = Record<string, unknown>;

export class CategoryInUseError extends Error {
  constructor(
    readonly projects: number,
    readonly children: number
  ) {
    super('Die Kategorie wird noch verwendet.');
  }
}

function references(value: unknown, id: string, name: string): boolean {
  if (value == null || value === '') return false;
  if (Array.isArray(value)) return value.some((item) => references(item, id, name));
  if (typeof value === 'object') {
    const lookup = value as Row;
    const key = [
      'results',
      'Id',
      'ID',
      'LookupId',
      'lookupId',
      'Value',
      'LookupValue',
      'Title',
    ].find((key) => key in lookup);
    if (!key) throw new Error('Unknown category lookup');
    return references(lookup[key], id, name);
  }
  if (typeof value !== 'string' && typeof value !== 'number') throw new Error('Invalid category');
  const text = String(value).trim();
  return (
    text.toLowerCase() === name || (/^\d+(?:\.0+)?$/.test(text) && String(Number(text)) === id)
  );
}

export function assertCategoryUnused(
  id: string,
  categories: Row[],
  parentField: string | undefined,
  projects: Row[],
  categoryFields: string[]
) {
  const category = categories.find((row) => String(row.Id) === id);
  if (!category || typeof category.Title !== 'string' || !categoryFields.length) {
    throw new Error('Category data unavailable');
  }
  const name = category.Title.trim().toLowerCase();
  function count(rows: Row[], fields: string[]) {
    return rows.filter((row) => {
      if (!row.Id || fields.some((field) => !(field in row))) {
        throw new Error('Incomplete category references');
      }
      return fields.some((field) => references(row[field], id, name));
    }).length;
  }
  const used = count(projects, categoryFields);
  const children = parentField ? count(categories, [parentField]) : 0;
  if (used || children) throw new CategoryInUseError(used, children);
}
