export const SP_PHOTO_PRIORITY = 3;

// Only compare the username, never the display name, domain or claims provider.
export function photoAccountPriority(account?: string | null) {
  const user = account?.split(/[|\\]/).pop()?.split('@', 1)[0].trim().toLowerCase();
  if (!user || user.startsWith('ajd')) return 0;
  if (user.startsWith('sp')) return SP_PHOTO_PRIORITY;
  if (user.startsWith('u')) return 1;
  return 2;
}

// Keep SharePoint order when several accounts have equal priority. A search
// can include different people, so compare only within each matching group.
export function preferredPhotoAccounts<T>(
  rows: readonly T[],
  login: (row: T) => string | null | undefined,
  group?: (row: T) => string
): T[] {
  const best = new Map<string, number>();
  const ranked = rows.map((row) => {
    const key = group?.(row) ?? '';
    const priority = photoAccountPriority(login(row));
    if (priority > (best.get(key) ?? 0)) best.set(key, priority);
    return { row, key, priority };
  });
  return ranked
    .filter(({ key, priority }) => priority > 0 && priority === best.get(key))
    .map(({ row }) => row);
}
