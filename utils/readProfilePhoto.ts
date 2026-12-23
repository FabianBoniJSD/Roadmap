import { createHash } from 'node:crypto';
import { clientDataService as service } from './clientDataService';
import { directoryPhotoUrl, photoTargets, profileImageType } from './sharePointPhotos';
import { getInternalSharePointBaseUrl } from './internalApiBaseUrl';

type PhotoTarget = { path: string | null; accountName: string; upn?: string };
type Failure =
  | 'not-found'
  | 'no-unique-account'
  | 'access-denied'
  | 'unavailable'
  | 'not-an-image'
  | 'microsoft-sign-in'
  | 'microsoft-denied'
  | 'microsoft-unavailable';
type ImageResult = { bytes: Buffer; type: string };
export type PhotoResult =
  | { image: ImageResult; source: 'sharepoint' | 'directory' | 'microsoft-365'; reason?: never }
  | { image: null; reason: Failure; source?: never };

// This farm's built-in SharePoint silhouettes are served as successful PNGs.
// Match their exact bytes, never reject a real photo based on its dimensions.
const defaultPictures = new Map([
  [1500, '+jF/Glz4MsW/elNEMi3/rAnqwqA7QxLoIbgnyHN5n+A='],
  [2438, 'gs+HAaC50U5I6zQUaR2ioC3j5J9pwc/m3s3W7alveMU='],
]);

export function isSharePointSilhouette(bytes: Uint8Array) {
  const expected = defaultPictures.get(bytes.length);
  return Boolean(expected && createHash('sha256').update(bytes).digest('base64') === expected);
}

// Call only inside the authorised request's withInstance / withRequestHeaders context.
// Both hosts are chosen by the internal proxy, never by a browser or a PictureUrl.
export async function readProfilePhoto(
  person: string,
  legacy: PhotoTarget,
  size: string,
  directoryConfigured: boolean,
  graph?: (upn?: string) => Promise<PhotoResult | null>,
  subject: 'project' | 'self' = 'project'
): Promise<PhotoResult> {
  let reason: Failure = 'not-found';
  const target = person ? await service.resolvePhotoTarget(person, false, subject) : legacy;
  if (!target) return { image: null, reason: 'no-unique-account' };
  let upn = target.upn;
  let silhouette = false;

  async function read(source: PhotoTarget, directory: boolean) {
    const candidates = photoTargets(source.path, source.accountName, size);
    for (const candidate of candidates) {
      const location = getInternalSharePointBaseUrl() + candidate;
      const response = await service
        .sharePointFetch(directory ? directoryPhotoUrl(location) : location, {
          headers: { Accept: 'image/*' },
          redirect: 'error',
        })
        .catch(() => null);
      if (!response?.ok) {
        if (response?.status === 403 || response?.status === 401) reason = 'access-denied';
        else if (!response || response.status >= 500) reason = 'unavailable';
        await response?.body?.cancel().catch(() => undefined);
        continue;
      }
      const body = await response.arrayBuffer().catch(() => null);
      if (!body) {
        reason = 'unavailable';
        continue;
      }
      const pixels = new Uint8Array(body);
      const type = profileImageType(pixels);
      if (type) {
        if (!isSharePointSilhouette(pixels)) return { bytes: Buffer.from(body), type };
        silhouette = true;
        continue;
      }
      reason = 'not-an-image';
    }
    return null;
  }

  let image = await read(target, false);
  if (image) return { image, source: 'sharepoint' };
  if (person && directoryConfigured && target.accountName) {
    // Keep the verified account, even when the site and directory have different
    // profile permissions. Never guess a second person with a similar name.
    const source = await service.resolvePhotoTarget(target.accountName, true, subject);
    if (source) {
      upn ||= source.upn;
      image = await read({ ...source, path: source.path || target.path }, true);
      if (image) return { image, source: 'directory' };
    }
  }
  if (graph && person) {
    const result = await graph(upn);
    if (result) return result;
  }
  return { image: null, reason: silhouette ? 'not-found' : reason };
}
