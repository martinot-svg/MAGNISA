import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const source = readFileSync(resolve(process.cwd(), "src/lib/current-org.ts"), "utf8");

describe("request-scoped authorization context cache", () => {
  it("memoizes authenticated user and organization resolution with React cache", () => {
    expect(source).toContain('import { cache } from "react"');
    expect(source).toContain("export const requireUser = cache(async function requireUser()");
    expect(source).toContain("export const requireOrganization = cache(async function requireOrganization()");
  });

  it("keeps organization membership and active-organization selection in the cached resolver", () => {
    expect(source).toContain('.from("organization_members")');
    expect(source).toContain('cookieStore.get("magnisa_active_org")');
    expect(source).toContain("selectedMembership");
  });

  it("does not introduce cross-request or shared tenant-data caching", () => {
    expect(source).not.toContain("unstable_cache");
    expect(source).not.toContain("revalidateTag");
    expect(source).toContain('await supabase.auth.getUser()');
    expect(source).toContain('supabase.rpc("has_magnisa_signup_age_check")');
  });
});
