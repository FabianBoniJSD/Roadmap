import { directoryMail } from './photoDirectory';
import { profileImageType } from './sharePointPhotos';

// Next API routes may be separate bundles in the same Node process. Keep only
// the existing delegated Graph grant, scoped to the validated login session.
// No refresh tokens, persistent storage, browser tokens or app-wide permissions.
type Grant = { token: string; until: number; timer: NodeJS.Timeout };
const runtime = globalThis as typeof globalThis & { roadmapPhotoGrants?: Map<string, Grant> };
const grants = (runtime.roadmapPhotoGrants ??= new Map<string, Grant>());
const maxImageBytes = 1_000_000;

export function forgetPhotoGrant(sessionId: string) {
  const previous = grants.get(sessionId);
  if (previous) clearTimeout(previous.timer);
  grants.delete(sessionId);
}

export function rememberPhotoGrant(sessionId: string, token: string, expiresIn: number) {
  forgetPhotoGrant(sessionId);
  if (!sessionId || !token || !Number.isFinite(expiresIn) || expiresIn <= 30) return;
  if (grants.size >= 1000) forgetPhotoGrant(grants.keys().next().value);
  const ttl = Math.min(expiresIn - 30, 7200) * 1000;
  const timer = setTimeout(() => forgetPhotoGrant(sessionId), ttl);
  timer.unref();
  grants.set(sessionId, { token, timer, until: Date.now() + ttl });
}

// Graph may send a chunked response without Content-Length. Bound that case too.
async function imageBody(response: Response) {
  const reader = response.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > maxImageBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const bytes = Buffer.concat(chunks, length);
  const type = profileImageType(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  return type ? { type, bytes } : null;
}

export async function readGraphPhoto(sessionId: string, self: boolean, principal?: string) {
  const grant = grants.get(sessionId);
  if (!grant || grant.until <= Date.now()) return null;
  const upn = directoryMail(principal);
  if (!self && !upn) return null;
  const resource = self ? 'me' : 'users/' + encodeURIComponent(upn);
  try {
    const base = 'https://graph.microsoft.com/v1.0/' + resource;
    const options: RequestInit = {
      headers: { Authorization: 'Bearer ' + grant.token, Accept: 'image/*' },
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(4500),
    };
    let response = await fetch(base + '/photos/96x96/$value', options);
    // Some Entra profiles have only an original and no sized Microsoft 365 thumbnail.
    if (response.status === 404 && grants.get(sessionId) === grant) {
      await response.body?.cancel();
      response = await fetch(base + '/photo/$value', options);
    }
    if (!response.ok || Number(response.headers.get('content-length')) > maxImageBytes) {
      if (response.status === 401 && grants.get(sessionId) === grant) forgetPhotoGrant(sessionId);
      await response.body?.cancel();
      return null;
    }
    const image = await imageBody(response);
    return grants.get(sessionId) === grant && grant.until > Date.now() ? image : null;
  } catch {
    // A missing or expired Microsoft 365 photo must never break the roadmap.
    return null;
  }
}
