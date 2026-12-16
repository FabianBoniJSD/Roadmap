import { randomUUID } from 'node:crypto';
import {
  AttachmentValidationError,
  MAX_ATTACHMENT_CHUNK_BYTES,
  validateInitialFileContent,
  validateUploadId,
} from './attachmentDocuments';

// Production runs one Next.js process. Nothing is written to disk or SharePoint
// until the API has validated and scanned the complete document.
const idleMs = 2 * 60_000;
const maxBufferedBytes = 100 * 1024 * 1024;
const pending = new Map<
  string,
  {
    scope: string;
    parts: Uint8Array[];
    received: number;
    timer: NodeJS.Timeout;
  }
>();

export function acceptAttachmentPart(
  meta: {
    sessionId: unknown;
    instanceSlug: string;
    projectId: string;
    name: string;
    totalSize: number;
    uploadId: unknown;
    offset: unknown;
  },
  bytes: Uint8Array
): { uploadId: string; nextOffset: number } | { binary: Uint8Array } {
  const { sessionId, instanceSlug, projectId, name, totalSize } = meta;
  if (typeof sessionId !== 'string' || !sessionId) {
    throw new AttachmentValidationError('Invalid session', 401);
  }
  const scope = JSON.stringify([sessionId, instanceSlug, projectId, name, totalSize]);
  const offset =
    typeof meta.offset === 'string' && /^\d+$/.test(meta.offset) ? Number(meta.offset) : NaN;
  const nextOffset = offset + bytes.length;
  if (
    !Number.isSafeInteger(offset) ||
    !bytes.length ||
    bytes.length > MAX_ATTACHMENT_CHUNK_BYTES ||
    nextOffset > totalSize ||
    (nextOffset < totalSize && bytes.length < 8192)
  ) {
    throw new AttachmentValidationError('Invalid upload part');
  }

  const first = meta.uploadId === undefined;
  const uploadId = first ? randomUUID() : validateUploadId(meta.uploadId);
  const state = pending.get(uploadId);
  if (first ? offset !== 0 : !state || state.scope !== scope || state.received !== offset) {
    throw new AttachmentValidationError('Upload unterbrochen. Bitte erneut versuchen.', 409);
  }
  if (first) validateInitialFileContent(name, bytes);
  if (nextOffset === totalSize) {
    if (!state) return { binary: bytes };
    clearTimeout(state.timer);
    pending.delete(uploadId);
    const binary = new Uint8Array(totalSize);
    let position = 0;
    for (const part of state.parts) {
      binary.set(part, position);
      position += part.length;
    }
    binary.set(bytes, position);
    return { binary };
  }

  let buffered = bytes.length;
  for (const upload of pending.values()) buffered += upload.received;
  if ((first && pending.size >= 32) || buffered > maxBufferedBytes) {
    throw new AttachmentValidationError(
      'Zu viele laufende Uploads. Bitte später erneut versuchen.',
      429
    );
  }
  if (state) clearTimeout(state.timer);
  const parts = state?.parts ?? [];
  parts.push(bytes);
  const timer = setTimeout(() => pending.delete(uploadId), idleMs);
  timer.unref();
  pending.set(uploadId, { scope, parts, received: nextOffset, timer });
  return { uploadId, nextOffset };
}
