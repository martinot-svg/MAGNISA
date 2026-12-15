import { describe, expect, it } from "vitest";
import { assertPermission } from "./permissions";

function permissionContext(role: string, overrides: Record<string, boolean> = {}) {
  const calls: string[] = [];
  const supabase = {
    from(table: string) {
      return {
        select() { return this; },
        eq(_column: string, value: string) {
          calls.push(`${table}:${value}`);
          return this;
        },
        async maybeSingle() {
          const key = calls[calls.length - 1];
          if (key.startsWith("nexus_user_permissions:")) return { data: null, error: null };
          const allowed = overrides[key];
          return { data: allowed === undefined ? null : { allowed }, error: null };
        },
      };
    },
  };
  return { ctx: { supabase, organizationId: "org-a", role, user: { id: "user-a" } }, calls };
}

describe("MAGNIBOX email.send permission", () => {
  it.each(["owner", "admin", "director", "finance_manager", "accountant", "sales"])(
    "allows the existing business role %s by default",
    async (role) => {
      const { ctx } = permissionContext(role);
      await expect(assertPermission(ctx, "email.send")).resolves.toBeUndefined();
    },
  );

  it.each(["cashier", "hr", "auditor", "employee", "viewer"])(
    "denies the non-sending role %s by default",
    async (role) => {
      const { ctx } = permissionContext(role);
      await expect(assertPermission(ctx, "email.send")).rejects.toThrow("Action non autorisée");
    },
  );

  it("honors an explicit role-level denial", async () => {
    const { ctx } = permissionContext("sales", { "role_permissions:sales": false });
    await expect(assertPermission(ctx, "email.send")).rejects.toThrow("Action non autorisée");
  });
});
