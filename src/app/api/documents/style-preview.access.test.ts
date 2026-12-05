import { beforeEach, describe, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({
  authError: null as Error | null,
  permissionError: null as Error | null,
  allowed: false,
  queries: 0,
}));

vi.mock("@/lib/current-org", () => ({
  requireOrganization: async () => {
    if (fixture.authError) throw fixture.authError;
    return {
      organizationId: "org-a",
      role: "accountant",
      user: { id: "member-a" },
      supabase: {
        from: () => {
          fixture.queries += 1;
          throw new Error("No document query expected in access tests");
        },
      },
    };
  },
}));

vi.mock("@/lib/permissions", () => ({
  requirePermission: async () => {
    if (fixture.permissionError) throw fixture.permissionError;
  },
}));

vi.mock("@/lib/document-permissions", () => ({
  canDocumentAction: async () => fixture.allowed,
}));

import { POST } from "./style-preview/route";

describe("Protection de la prévisualisation PDF", () => {
  beforeEach(() => {
    fixture.authError = null;
    fixture.permissionError = null;
    fixture.allowed = false;
    fixture.queries = 0;
  });

  it("préserve la redirection d'authentification au lieu de la convertir en HTTP 400", async () => {
    const redirect = Object.assign(new Error("NEXT_REDIRECT"), {
      digest: "NEXT_REDIRECT;307;/login;replace",
    });
    fixture.authError = redirect;
    await expect(POST(new Request("https://magnisa.test", { method: "POST" }))).rejects.toBe(redirect);
    expect(fixture.queries).toBe(0);
  });

  it("préserve la redirection de permission au lieu de la convertir en HTTP 400", async () => {
    const redirect = Object.assign(new Error("NEXT_REDIRECT"), {
      digest: "NEXT_REDIRECT;307;/dashboard?access=denied;replace",
    });
    fixture.permissionError = redirect;
    await expect(POST(new Request("https://magnisa.test", { method: "POST" }))).rejects.toBe(redirect);
    expect(fixture.queries).toBe(0);
  });

  it("refuse la prévisualisation documentaire sans permission explicite", async () => {
    const response = await POST(new Request("https://magnisa.test", { method: "POST" }));
    expect(response.status).toBe(403);
    expect(fixture.queries).toBe(0);
  });
});
