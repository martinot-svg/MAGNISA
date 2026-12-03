import { NextResponse } from "next/server";
import { PERSONAL_BUDGET_ACCESS_COOKIE } from "@/lib/auth/personal-budget-access";

export async function GET(request: Request) {
  const response = NextResponse.redirect(new URL("/espace-personnel", request.url));
  response.cookies.delete("magnisa_active_org");
  response.cookies.delete(PERSONAL_BUDGET_ACCESS_COOKIE);
  return response;
}
