import { clientDataService as service } from './clientDataService';
import { directoryPhotoUrl, photoTargets, profileImageType } from './sharePointPhotos';
import { getInternalSharePointBaseUrl } from './internalApiBaseUrl';

type PhotoTarget = { path: string | null; accountName: string };
type Failure = 'not-found' | 'no-unique-account' | 'access-denied' | 'unavailable' | 'not-an-image';
type ImageResult = { bytes: Buffer; type: string };

// Call only inside the authorised request's withInstance / withRequestHeaders context.
// Both hosts are chosen by the internal proxy, never by a browser or a PictureUrl.
export async function readProfilePhoto(
  person: string,
  legacy: PhotoTarget,
  size: string,
  directoryConfigured: boolean
): Promise<{ image: ImageResult | null; reason: Failure }> {
  let reason: Failure = 'not-found';
  const target = person ? await service.resolvePhotoTarget(person) : legacy;
  if (!target) return { image: null, reason: 'no-unique-account' };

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
      const type = profileImageType(new Uint8Array(body));
      if (type) return { bytes: Buffer.from(body), type };
      reason = 'not-an-image';
    }
    return null;
  }

  let image = await read(target, false);
  if (!image && person && directoryConfigured && target.accountName) {
    // Keep the verified account, even when the site and directory have different
    // profile permissions. Never guess a second person with a similar name.
    const source = await service.resolvePhotoTarget(target.accountName, true);
    if (source) image = await read({ ...source, path: source.path || target.path }, true);
  }
  return { image, reason };
}
