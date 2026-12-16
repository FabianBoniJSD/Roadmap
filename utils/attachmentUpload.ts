type Options = { signal?: AbortSignal; onProgress?: (percent: number) => void };
type Result = { retrySmaller: true } | { uploadId?: string };

function sendPart(url: string, body: Blob, offset: number, total: number, opts: Options) {
  return new Promise<Result>((resolve, reject) => {
    const { signal } = opts;
    const aborted = () => reject(new DOMException('Aborted', 'AbortError'));
    if (signal?.aborted) return aborted();
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url, true);
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        opts.onProgress?.(Math.min(99, Math.floor(((offset + event.loaded) / total) * 100)));
      }
    };
    const onAbort = () => xhr.abort();
    signal?.addEventListener('abort', onAbort, { once: true });
    xhr.onloadend = () => signal?.removeEventListener('abort', onAbort);
    xhr.onabort = aborted;
    xhr.onerror = () => reject(new Error('Netzwerkfehler beim Upload'));
    xhr.onload = () => {
      let payload;
      try {
        payload = JSON.parse(xhr.responseText);
      } catch {
        // A reverse proxy may reject a request before it reaches the JSON API.
      }
      if (xhr.status === 413 && typeof payload?.error !== 'string') {
        return resolve({ retrySmaller: true });
      }
      const end = offset + body.size;
      if (
        xhr.status === 202 &&
        end < total &&
        payload?.nextOffset === end &&
        typeof payload.uploadId === 'string' &&
        payload.uploadId
      ) {
        return resolve({ uploadId: payload.uploadId });
      }
      if (xhr.status === 200 && end === total && payload?.ok === true) return resolve({});
      const error =
        typeof payload?.error === 'string'
          ? payload.error
          : `Upload fehlgeschlagen (${xhr.status})`;
      reject(new Error(error));
    };
    xhr.send(body);
  });
}

export async function uploadAttachmentBytes(url: string, file: File, opts: Options = {}) {
  let partSize = 1024 * 1024;
  let offset = 0;
  let uploadId: string | undefined;
  while (offset < file.size) {
    const body = file.size <= partSize ? file : file.slice(offset, offset + partSize);
    let target = url;
    if (body.size !== file.size) target += `&offset=${offset}`;
    if (uploadId) target += `&uploadId=${encodeURIComponent(uploadId)}`;
    const result = await sendPart(target, body, offset, file.size, opts);
    if ('retrySmaller' in result) {
      // Retry only the rejected bytes. Never retry a rejection from the storage API.
      if (body.size <= 8192) {
        throw new Error(
          'Der Server lehnt selbst kleine Uploads ab (413). Bitte die Administration kontaktieren.'
        );
      }
      partSize = body.size > 32768 ? 32768 : 8192;
      opts.onProgress?.(Math.floor((offset / file.size) * 100));
      continue;
    }
    uploadId = result.uploadId;
    offset += body.size;
  }
  opts.onProgress?.(100);
}
