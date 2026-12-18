import type { NextApiRequest, NextApiResponse } from 'next';
import { requireUserSession } from '@/utils/apiAuth';
import { isReadSessionAllowedForInstance } from '@/utils/instanceAccessServer';
import { getInstanceConfigFromRequest } from '@/utils/instanceConfig';
import { clientDataService } from '@/utils/clientDataService';
import type { RoadmapInstanceConfig } from '@/types/roadmapInstance';
import { directoryAccount } from '@/utils/projectPhotos';
import { sharePointPicturePath } from '@/utils/sharePointPhotos';
import { readProfilePhoto } from '@/utils/readProfilePhoto';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Vary', 'Cookie, Authorization');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  let session: Awaited<ReturnType<typeof requireUserSession>>;
  try {
    session = await requireUserSession(req);
  } catch {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  let instance: RoadmapInstanceConfig | null = null;
  try {
    instance = await getInstanceConfigFromRequest(req);
  } catch {
    res.setHeader('X-Roadmap-Photo-Status', 'lookup-failed');
    console.error('[user-photo] failed to resolve instance');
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
    !(await isReadSessionAllowedForInstance({
      session,
      instance,
      requestHeaders,
    }))
  ) {
    return res.status(403).json({ error: 'Forbidden' });
  }

  const self = req.query.self === '1';
  const person = self
    ? directoryAccount(session.entra?.upn, session.entra?.mail, session.username) || ''
    : typeof req.query.person === 'string'
      ? req.query.person.trim()
      : '';
  if (self && !person) {
    res.setHeader('X-Roadmap-Photo-Status', 'no-unique-account');
    return res.status(404).end();
  }
  const account = typeof req.query.accountname === 'string' ? req.query.accountname.trim() : '';
  const rawPath = typeof req.query.path === 'string' ? req.query.path : '';
  const path = sharePointPicturePath(rawPath);
  const size =
    typeof req.query.size === 'string' && /^[sml]$/i.test(req.query.size)
      ? req.query.size.toUpperCase()
      : 'L';
  if ((!path && !account && !person) || person.length > 255 || account.length > 512) {
    return res.status(400).json({ error: 'Invalid photo request' });
  }

  const slug = instance.slug;
  const directoryConfigured = Boolean(
    process.env.SP_PEOPLE_PICKER_SITE_URL?.trim() ||
    process.env.SP_PEOPLE_PICKER_INSTANCE_SLUG?.trim()
  );
  try {
    const { image, reason } = await clientDataService.withRequestHeaders(requestHeaders, () =>
      clientDataService.withInstance(slug, () =>
        readProfilePhoto(person, { path, accountName: account }, size, directoryConfigured)
      )
    );
    if (!image) {
      res.setHeader('X-Roadmap-Photo-Status', reason);
      return res.status(reason === 'unavailable' ? 502 : 404).end();
    }
    res.setHeader('Content-Type', image.type);
    res.setHeader('Cache-Control', 'private, max-age=300');
    return res.status(200).send(image.bytes);
  } catch {
    res.setHeader('X-Roadmap-Photo-Status', 'lookup-failed');
    console.error('[user-photo] failed to resolve SharePoint photo');
    return res.status(502).end();
  }
}
