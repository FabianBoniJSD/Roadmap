import { directoryAccount } from './projectPhotos';

export const PROJECT_SAVE_NOTICE_PARAM = 'projectSave';
export const PROJECT_SAVE_PUBLISHED_PARAM = 'projectPublished';
export const PROJECT_SAVE_ACCOUNTS_PARAM = 'projectAccounts';

export type ProjectSaveAction = 'created' | 'updated';

export interface ProjectSaveNotice {
  action: ProjectSaveAction;
  publishedCount: number;
  accountsUnconfirmed?: boolean;
}

type QueryValue = string | string[] | undefined;

const firstQueryValue = (value: QueryValue): string | undefined =>
  Array.isArray(value) ? value[0] : value;

export const countUniqueMirrorTargets = (
  targetSlugs: unknown,
  currentInstanceSlug?: string | null
): number => {
  if (!Array.isArray(targetSlugs)) return 0;

  const currentSlug = currentInstanceSlug?.trim().toLowerCase() || '';
  const uniqueTargets = new Set<string>();

  targetSlugs.forEach((value) => {
    if (typeof value !== 'string') return;
    const normalizedSlug = value.trim().toLowerCase();
    if (!normalizedSlug || normalizedSlug === currentSlug) return;
    uniqueTargets.add(normalizedSlug);
  });

  return uniqueTargets.size;
};

type ProjectAccounts = {
  projektleitungIdentifier?: string;
  teamMembers?: { userIdentifier?: string }[];
};

// Older lists can accept the project without supporting its account fields.
// Compare the server's hydrated project, without putting logins in the navigation URL.
export function hasUnconfirmedAccounts(
  submitted: ProjectAccounts,
  stored?: ProjectAccounts | null
) {
  const key = (identifier: unknown) => directoryAccount(identifier)?.toLowerCase();
  if (
    submitted.projektleitungIdentifier !== undefined &&
    key(submitted.projektleitungIdentifier) !== key(stored?.projektleitungIdentifier)
  )
    return true;
  const actual = new Set(
    Array.isArray(stored?.teamMembers)
      ? stored.teamMembers.map((member) => key(member?.userIdentifier))
      : []
  );
  return Boolean(
    submitted.teamMembers?.some((member) => {
      const expected = key(member.userIdentifier);
      return expected && !actual.has(expected);
    })
  );
}

export const buildProjectSaveNoticeQuery = (
  query: Record<string, QueryValue>,
  notice: ProjectSaveNotice
): Record<string, QueryValue> => ({
  ...query,
  [PROJECT_SAVE_NOTICE_PARAM]: notice.action,
  ...(notice.accountsUnconfirmed ? { [PROJECT_SAVE_ACCOUNTS_PARAM]: 'unconfirmed' } : {}),
  [PROJECT_SAVE_PUBLISHED_PARAM]: String(Math.max(0, Math.floor(notice.publishedCount))),
});

export const parseProjectSaveNotice = (
  query: Record<string, QueryValue>
): ProjectSaveNotice | null => {
  const action = firstQueryValue(query[PROJECT_SAVE_NOTICE_PARAM]);
  const published = firstQueryValue(query[PROJECT_SAVE_PUBLISHED_PARAM]);

  if (action !== 'created' && action !== 'updated') return null;
  if (!published || !/^\d{1,6}$/.test(published)) return null;

  const publishedCount = Number(published);
  if (!Number.isSafeInteger(publishedCount)) return null;

  const unconfirmed = firstQueryValue(query[PROJECT_SAVE_ACCOUNTS_PARAM]) === 'unconfirmed';
  return { action, publishedCount, ...(unconfirmed ? { accountsUnconfirmed: true } : {}) };
};

export const getProjectSaveNoticeMessage = ({
  action,
  publishedCount,
}: ProjectSaveNotice): string => {
  const baseMessage = action === 'created' ? 'Projekt erstellt' : 'Projekt aktualisiert';
  if (publishedCount === 0) return `${baseMessage}.`;

  return `${baseMessage} und in ${publishedCount} ${
    publishedCount === 1 ? 'Roadmap' : 'Roadmaps'
  } veröffentlicht.`;
};
