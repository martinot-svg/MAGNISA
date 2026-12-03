import { describe, expect, it, vi } from "vitest";
import { resolveOrganizationLogoUrl } from "./organization-logo";

function storageMock(resultByPath: Record<string, string | null>) {
  const requested: string[] = [];
  const supabase = {
    storage: {
      from: vi.fn(() => ({
        createSignedUrl: vi.fn(async (path: string) => {
          requested.push(path);
          const signedUrl = resultByPath[path];
          return signedUrl
            ? { data: { signedUrl }, error: null }
            : { data: null, error: new Error("object unavailable") };
        }),
      })),
    },
  };
  return { supabase, requested };
}

describe("resolveOrganizationLogoUrl", () => {
  it("selects the inverse logo for a dark document background", async () => {
    const { supabase, requested } = storageMock({
      "brand/logo-inverse.png": "https://signed.example/inverse",
      "brand/logo.png": "https://signed.example/regular",
    });
    const result = await resolveOrganizationLogoUrl(supabase, {
      logo_storage_path: "brand/logo.png",
      logo_inverse_storage_path: "brand/logo-inverse.png",
      document_theme: { backgroundColor: "#101820" },
    });
    expect(result).toBe("https://signed.example/inverse");
    expect(requested).toEqual(["brand/logo-inverse.png"]);
  });

  it("selects the regular logo for a light document background", async () => {
    const { supabase, requested } = storageMock({
      "brand/logo-inverse.png": "https://signed.example/inverse",
      "brand/logo.png": "https://signed.example/regular",
    });
    const result = await resolveOrganizationLogoUrl(supabase, {
      logo_storage_path: "brand/logo.png",
      logo_inverse_storage_path: "brand/logo-inverse.png",
      document_theme: { backgroundColor: "#FFFFFF" },
    });
    expect(result).toBe("https://signed.example/regular");
    expect(requested).toEqual(["brand/logo.png"]);
  });

  it("falls back to the regular logo when the inverse asset is unavailable", async () => {
    const { supabase, requested } = storageMock({
      "brand/logo.png": "https://signed.example/regular",
    });
    const result = await resolveOrganizationLogoUrl(supabase, {
      logo_storage_path: "brand/logo.png",
      logo_inverse_storage_path: "brand/logo-inverse.png",
      document_theme: { backgroundColor: "#101820" },
    });
    expect(result).toBe("https://signed.example/regular");
    expect(requested).toEqual(["brand/logo-inverse.png", "brand/logo.png"]);
  });

  it("keeps external legacy logo URLs usable", async () => {
    const { supabase, requested } = storageMock({});
    const result = await resolveOrganizationLogoUrl(supabase, {
      logo_url: "https://cdn.example/company-logo.png",
    });
    expect(result).toBe("https://cdn.example/company-logo.png");
    expect(requested).toEqual([]);
  });
});
