import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { PERSONAL_BUDGET_ACCESS_COOKIE } from "@/lib/auth/personal-budget-access";

export async function GET(request: Request) {
  const cookieStore = await cookies();
  cookieStore.delete("magnisa_active_org");
  cookieStore.delete(PERSONAL_BUDGET_ACCESS_COOKIE);
  return NextResponse.redirect(new URL("/espace-personnel", request.url));
}
