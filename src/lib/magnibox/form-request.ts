export const MAGNIBOX_COMPOSE_MAX_REQUEST_BYTES = 24 * 1024 * 1024;

export class MagniboxComposeBodyTooLargeError extends Error {
  constructor() {
    super("Le formulaire MAGNIBOX dépasse la limite de 24 Mo.");
    this.name = "MagniboxComposeBodyTooLargeError";
  }
}

/**
 * Read multipart input with a hard streamed byte ceiling before parsing or
 * allocating uploaded File objects. Content-Length is only an early hint;
 * the stream counter remains authoritative for chunked requests.
 */
export async function readBoundedComposeForm(request: Request): Promise<FormData> {
  const declared = request.headers.get("content-length");
  if (declared && /^\d+$/.test(declared)) {
    const size = Number(declared);
    if (Number.isSafeInteger(size) && size > MAGNIBOX_COMPOSE_MAX_REQUEST_BYTES) {
      throw new MagniboxComposeBodyTooLargeError();
    }
  }

  if (!request.body) throw new Error("Corps de formulaire manquant.");
  const reader = request.body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > MAGNIBOX_COMPOSE_MAX_REQUEST_BYTES) {
        await reader.cancel().catch((): void => undefined);
        throw new MagniboxComposeBodyTooLargeError();
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }

  const headers = new Headers(request.headers);
  headers.delete("content-length");
  const boundedRequest = new Request(request.url, {
    method: "POST",
    headers,
    body: Buffer.concat(chunks, total),
  });
  try {
    return await boundedRequest.formData();
  } catch {
    throw new Error("Formulaire multipart invalide.");
  }
}
