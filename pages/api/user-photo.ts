import type { NextApiRequest, NextApiResponse } from 'next';
import { requireUserSession } from '@/utils/apiAuth';
import { isReadSessionAllowedForInstance } from '@/utils/instanceAccessServer';
import { getInstanceConfigFromRequest } from '@/utils/instanceConfig';
import { clientDataService } from '@/utils/clientDataService';
import type { RoadmapInstanceConfig } from '@/types/roadmapInstance';
import { getInternalSharePointBaseUrl } from '@/utils/internalApiBaseUrl';
import {
  photoHandlerPath,
  profileImageType,
  sharePointPicturePath,
} from '@/utils/sharePointPhotos';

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

  const person = typeof req.query.person === 'string' ? req.query.person.trim() : '';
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
  try {
    const image = await clientDataService.withRequestHeaders(requestHeaders, () =>
      clientDataService.withInstance(slug, async () => {
        const target = person
          ? await clientDataService.resolvePhotoTarget(person)
          : { path, accountName: account };
        if (!target) return null;
        const candidates = new Set([
          target.path,
          target.accountName ? photoHandlerPath(target.accountName, size) : null,
        ]);

        for (const candidate of candidates) {
          if (!candidate) continue;
          const response = await clientDataService
            .sharePointFetch(getInternalSharePointBaseUrl() + candidate, {
              headers: { Accept: 'image/*' },
              redirect: 'error',
            })
            .catch(() => null);
          if (!response?.ok) {
            await response?.body?.cancel();
            continue;
          }
          const body = await response.arrayBuffer();
          const type = profileImageType(new Uint8Array(body));
          if (type) return { bytes: Buffer.from(body), type };
        }
        return null;
      })
    );
    if (!image) return res.status(404).end();
    res.setHeader('Content-Type', image.type);
    res.setHeader('Cache-Control', 'private, max-age=300');
    return res.status(200).send(image.bytes);
  } catch {
    console.error('[user-photo] failed to resolve SharePoint photo');
    return res.status(502).end();
  }
}
