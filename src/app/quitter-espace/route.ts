import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { PERSONAL_BUDGET_ACCESS_COOKIE } from "@/lib/auth/personal-budget-access";

export async function GET(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (user) {
    const admin = createAdminClient();
    const { error } = await (admin as any).from("personal_budget_access_grants").delete().eq("user_id", user.id);
    if (error) {
      return NextResponse.json({ error: "Impossible de révoquer les autorisations de l’espace personnel." }, { status: 503 });
    }
  }

  const response = NextResponse.redirect(new URL("/espace-personnel", request.url));
  response.cookies.delete("magnisa_active_org");
  response.cookies.delete(PERSONAL_BUDGET_ACCESS_COOKIE);
  return response;
}
