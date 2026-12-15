import { describe, expect, it } from "vitest";
import {
  MagniboxComposeBodyTooLargeError,
  MAGNIBOX_COMPOSE_MAX_REQUEST_BYTES,
  readBoundedComposeForm,
} from "./form-request";

describe("readBoundedComposeForm", () => {
  it("rejects an oversized declared Content-Length before reading the body", async () => {
    const request = {
      headers: new Headers({ "content-length": String(MAGNIBOX_COMPOSE_MAX_REQUEST_BYTES + 1) }),
      body: null,
    } as unknown as Request;
    await expect(readBoundedComposeForm(request)).rejects.toBeInstanceOf(MagniboxComposeBodyTooLargeError);
  });

  it("enforces the streamed ceiling when Content-Length is absent", async () => {
    const bytes = new Uint8Array(MAGNIBOX_COMPOSE_MAX_REQUEST_BYTES + 1);
    const request = {
      headers: new Headers({ "content-type": "multipart/form-data; boundary=test" }),
      body: new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(bytes);
          controller.close();
        },
      }),
      url: "https://magnisa.test/api/magnibox/send",
    } as unknown as Request;
    await expect(readBoundedComposeForm(request)).rejects.toBeInstanceOf(MagniboxComposeBodyTooLargeError);
  });

  it("parses a valid bounded multipart form", async () => {
    const form = new FormData();
    form.set("to", "client@example.com");
    form.set("subject", "Document");
    form.set("body", "Bonjour");
    const source = new Request("https://magnisa.test/api/magnibox/send", {
      method: "POST",
      body: form,
    });
    const parsed = await readBoundedComposeForm(source);
    expect(parsed.get("to")).toBe("client@example.com");
    expect(parsed.get("subject")).toBe("Document");
  });
  it("returns a controlled validation error for malformed multipart payloads", async () => {
    const request = new Request("https://magnisa.test/api/magnibox/send", {
      method: "POST",
      headers: { "content-type": "multipart/form-data; boundary=missing" },
      body: "not-a-multipart-body",
    });
    await expect(readBoundedComposeForm(request)).rejects.toThrow("Formulaire multipart invalide");
  });

});
