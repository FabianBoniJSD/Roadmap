export const releaseGroups = [
  { key: 'added', label: 'Neu' },
  { key: 'changed', label: 'Verbessert' },
  { key: 'fixed', label: 'Behoben' },
] as const;

export type ReleaseGroup = (typeof releaseGroups)[number]['key'];
// Versioned in the original delivery snapshot. Never accept a URL from the editor.
export const roadmapFilm = {
  id: 'roadmap-2026',
  title: 'Die neue Roadmap',
  duration: '1 Min.',
} as const;

export type ReleaseDetails = {
  title: string;
  version: string | null;
  // Calendar date of the rollout, independent of the editorial publication time.
  releasedOn: string | null;
  mailFilm?: typeof roadmapFilm.id;
} & Record<ReleaseGroup, string[]>;

export type ReleaseEntry = ReleaseDetails & { id: number; publishedAt: string | null };
export type ReleaseMailSummary = {
  total: number;
  sent: number;
  pending: number;
  retryAt: string | null;
  failed: number;
  uncertain: number;
  cancelled: number;
};
export type ReleaseMailPreview = {
  enabled: boolean;
  from: string | null;
  count: number;
  unresolved: number;
  subject: string;
  html: string;
};
export type EditorialEntry = ReleaseEntry & {
  revision: number;
  firstPublishedAt: string | null;
  mail: ReleaseMailSummary | null;
};
export type ReleaseSummary = { readerKey: string; latest: string | null };
export type ReleaseFeed = ReleaseSummary & { items: ReleaseEntry[]; canManage: boolean };

export const releaseLimits = { title: 120, version: 32, group: 10, line: 320 } as const;

export const swissToday = (now = new Date()) =>
  new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Zurich',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);

export function formatReleaseDate(date: string) {
  return new Intl.DateTimeFormat('de-CH', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(date + 'T00:00:00Z'));
}

function isCalendarDate(value: string) {
  if (!/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

type ValidationResult = { data: ReleaseDetails } | { error: string };

export function validateRelease(
  input: unknown,
  publish: boolean,
  today = swissToday()
): ValidationResult {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { error: 'Die Angaben zum Update fehlen.' };
  }
  const value = input as Record<string, unknown>;
  const title = typeof value.title === 'string' ? value.title.trim() : '';
  if (!title || title.length > releaseLimits.title || /[\r\n]/.test(title)) {
    return { error: 'Gib einen Titel mit höchstens 120 Zeichen ein.' };
  }
  const version = typeof value.version === 'string' ? value.version.trim() : '';
  if (
    (value.version != null && typeof value.version !== 'string') ||
    version.length > releaseLimits.version ||
    /[\r\n]/.test(version)
  ) {
    return { error: 'Die Versionsangabe darf höchstens 32 Zeichen enthalten.' };
  }
  const releasedOn = value.releasedOn === '' ? null : (value.releasedOn ?? null);
  if (releasedOn !== null && (typeof releasedOn !== 'string' || !isCalendarDate(releasedOn))) {
    return { error: 'Gib ein gültiges Datum für das Update ein.' };
  }
  if (publish && (!releasedOn || String(releasedOn) > today)) {
    return { error: 'Wähle vor der Veröffentlichung das heutige oder ein früheres Update-Datum.' };
  }
  const data: ReleaseDetails = {
    title,
    version: version || null,
    releasedOn: typeof releasedOn === 'string' ? releasedOn : null,
    added: [],
    changed: [],
    fixed: [],
  };
  if (value.mailFilm !== undefined && value.mailFilm !== roadmapFilm.id) {
    return { error: 'Wähle den verfügbaren Roadmap-Film aus.' };
  }
  if (publish && value.mailFilm === roadmapFilm.id) data.mailFilm = roadmapFilm.id;
  for (const { key, label } of releaseGroups) {
    const lines = value[key];
    if (!Array.isArray(lines) || lines.length > releaseLimits.group) {
      return { error: `Unter «${label}» sind bis zu 10 Änderungen möglich.` };
    }
    for (const line of lines) {
      if (
        typeof line !== 'string' ||
        line.trim().length > releaseLimits.line ||
        /[\r\n]/.test(line)
      ) {
        return { error: `Jede Zeile unter «${label}» darf bis zu 320 Zeichen enthalten.` };
      }
      if (line.trim()) data[key].push(line.trim());
    }
  }
  if (publish && !releaseGroups.some(({ key }) => data[key].length)) {
    return { error: 'Beschreibe mindestens eine Änderung, bevor du das Update veröffentlichst.' };
  }
  return { data };
}

export function matchesRelease(entry: ReleaseDetails, query: string) {
  const fields = [
    entry.title,
    entry.version || '',
    entry.releasedOn?.slice(0, 4) || '',
    ...releaseGroups.flatMap(({ key }) => entry[key]),
  ];
  const text = fields.join(' ').toLocaleLowerCase('de-CH');
  return query
    .trim()
    .toLocaleLowerCase('de-CH')
    .split(/\s+/)
    .every((term) => text.includes(term));
}
