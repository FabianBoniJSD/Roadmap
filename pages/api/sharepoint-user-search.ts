import type { NextApiRequest, NextApiResponse } from 'next';
import { requireUserSession } from '@/utils/apiAuth';
import { clientDataService } from '@/utils/clientDataService';
import { projectDirectoryOptions } from '@/utils/projectPhotos';
import { getInstanceConfigFromRequest } from '@/utils/instanceConfig';
import { isAdminSessionAllowedForInstance } from '@/utils/instanceAccessServer';
import type { RoadmapInstanceConfig } from '@/types/roadmapInstance';

type SharePointUserOption = {
  key: string;
  value: string;
  label: string;
  email: string | null;
  loginName: string | null;
  displayName: string;
};

const normalizeLoginName = (value: string | null | undefined): string | null => {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const withoutClaims = trimmed.includes('|') ? trimmed.split('|').pop() || trimmed : trimmed;
  return withoutClaims.trim().toLowerCase() || null;
};

const pickStoredValue = (input: {
  email?: string | null;
  loginName?: string | null;
  displayName: string;
}) => {
  const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
  if (email) return email;
  const loginName = normalizeLoginName(input.loginName);
  if (loginName) return loginName;
  return input.displayName.trim().toLowerCase();
};

const mapToOption = (entry: {
  name: string;
  email?: string;
  userIdentifier?: string;
}): SharePointUserOption | null => {
  const displayName = typeof entry.name === 'string' && entry.name.trim() ? entry.name.trim() : '';
  const email = typeof entry.email === 'string' && entry.email.trim() ? entry.email.trim() : null;
  const loginName =
    typeof entry.userIdentifier === 'string' && entry.userIdentifier.trim()
      ? entry.userIdentifier.trim()
      : null;
  const label = displayName || email || loginName || '';
  if (!label) return null;
  const value = pickStoredValue({ email, loginName, displayName: label });
  return {
    key: value,
    value,
    label,
    email,
    loginName,
    displayName: displayName || label,
  };
};

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', ['GET']);
    return res.status(405).json({ error: `Method ${req.method} Not Allowed` });
  }

  const query = typeof req.query.query === 'string' ? req.query.query.trim() : '';
  if (query.length < 2) {
    return res.status(200).json({ users: [] });
  }

  let session;
  try {
    session = await requireUserSession(req);
  } catch {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  let instance: RoadmapInstanceConfig | null = null;
  try {
    instance = await getInstanceConfigFromRequest(req);
  } catch {
    console.error('[sharepoint-user-search] failed to resolve instance');
    return res.status(500).json({ error: 'Failed to resolve roadmap instance' });
  }

  if (!instance) {
    return res.status(404).json({ error: 'No roadmap instance configured for this request' });
  }

  const requestHeaders = {
    authorization:
      typeof req.headers.authorization === 'string' ? req.headers.authorization : undefined,
    cookie: typeof req.headers.cookie === 'string' ? req.headers.cookie : undefined,
  };

  if (
    !(await isAdminSessionAllowedForInstance({
      session,
      instance,
      requestHeaders,
    }))
  ) {
    return res.status(403).json({ error: 'Forbidden' });
  }

  try {
    res.setHeader('X-SharePoint-People-Picker-Context', 'global');
    const users = await clientDataService.withInstance(instance.slug, () =>
      clientDataService.searchUsers(query)
    );

    const forProject = req.query.purpose === 'project';
    const options = new Map<string, SharePointUserOption>();
    for (const entry of forProject ? projectDirectoryOptions(users) : users) {
      const option = mapToOption(entry);
      // A shared email can occur on two equally ranked logins. Keep the first
      // for projects without changing the existing access-management picker.
      if (!option || (forProject && options.has(option.key))) continue;
      options.set(option.key, option);
    }
    return res.status(200).json({ users: Array.from(options.values()).slice(0, 20) });
  } catch (error) {
    console.error('[sharepoint-user-search] failed to search users', {
      instance: instance.slug,
      error: error instanceof Error ? error.message : String(error),
    });
    return res.status(500).json({ error: 'Failed to search users' });
  }
}
