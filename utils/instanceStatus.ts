import { SHAREPOINT_LIST_DEFINITIONS } from '@/utils/sharePointLists';
import type { RoadmapInstanceHealth } from '@/types/roadmapInstance';

export type SharePointListStatus = 'created' | 'ensured' | 'missing' | 'error' | 'unknown';
export const resolveListStatus = (
  health: RoadmapInstanceHealth | undefined,
  def: (typeof SHAREPOINT_LIST_DEFINITIONS)[number]
): SharePointListStatus => {
  if (!health?.lists) return 'unknown';
  const { missing = [], created = [], ensured = [] } = health.lists;
  const identifiers = [def.title, def.key, ...(def.aliases ?? [])].map((value) =>
    value.toLowerCase()
  );
  const matches = (value: string) => identifiers.includes(value.toLowerCase());
  if (missing.some(matches)) return 'missing';
  const relatedError = Object.keys(health.lists.errors ?? {}).some((key) => {
    const normalized = key.toLowerCase().replace(/^(action|overview|schema):/, '');
    return identifiers.some(
      (identifier) => normalized === identifier || normalized.startsWith(`${identifier}.`)
    );
  });
  const relatedSchemaMismatch = Object.keys(health.lists.schemaMismatches ?? {}).some(matches);
  if (relatedError || relatedSchemaMismatch) return 'error';
  if (created.some(matches)) return 'created';
  if (ensured.some(matches)) return 'ensured';
  return 'unknown';
};

export const statusLabels = {
  ready: 'Bereit',
  review: 'Prüfen',
  unknown: 'Noch nicht geprüft',
} as const;
export type InstanceStatus = keyof typeof statusLabels;

// The server separates ignored schema differences into schemaMismatchesIgnored.
// Only outstanding differences should put the instance back into the review queue.
export function instanceStatus(health?: RoadmapInstanceHealth): {
  status: InstanceStatus;
  reason: string;
} {
  const lists = health?.lists;
  const review = (reason: string) => ({ status: 'review' as const, reason });
  if (health?.permissions?.status === 'error')
    return review('Verbindung oder Berechtigungsprüfung fehlgeschlagen');
  if (health?.permissions?.status === 'insufficient') return review('Berechtigungen fehlen');
  if (lists?.missing?.length)
    return review(
      lists.missing.length === 1
        ? 'Liste «' + lists.missing[0] + '» fehlt'
        : lists.missing.length + ' Listen fehlen'
    );
  if (Object.keys(lists?.errors || {}).length) return review('Fehler bei der Listenprüfung');
  if (
    Object.keys(lists?.schemaMismatches || {}).length ||
    Object.values(lists?.overwriteRequired || {}).some((fields) => fields.length > 0)
  )
    return review('Spalten weichen vom erwarteten Aufbau ab');
  if (
    health?.compatibility?.status === 'error' ||
    health?.compatibility?.status === 'insufficient' ||
    health?.compatibility?.errors?.length
  )
    return review('SharePoint-Kompatibilität prüfen');
  if (
    health?.permissions?.status !== 'ok' ||
    !lists ||
    (!lists.ensured?.length && !lists.created?.length)
  ) {
    return { status: 'unknown', reason: '' };
  }
  if (SHAREPOINT_LIST_DEFINITIONS.some((def) => resolveListStatus(health, def) === 'unknown')) {
    return review('Prüfung der Listen unvollständig');
  }
  return { status: 'ready', reason: '' };
}

export function instanceCounts(instances: { health?: RoadmapInstanceHealth }[]) {
  const totals = { all: instances.length, ready: 0, review: 0, unknown: 0 };
  for (const instance of instances) totals[instanceStatus(instance.health).status]++;
  return totals;
}
