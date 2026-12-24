import { NextResponse } from "next/server";
import { requireOrganization } from "@/lib/current-org";
import { hasPermission } from "@/lib/permissions";

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
    return NextResponse.json({ error: "Partage invalide." }, { status: 400 });
  }
  const ctx = await requireOrganization();
  if (!(await hasPermission(ctx, "treasury.view"))) {
    return NextResponse.json({ error: "Accès interdit." }, { status: 403 });
  }
  const { data, error } = await ctx.supabase.rpc("revoke_customer_payment_receipt_share_v1", {
    p_org: ctx.organizationId,
    p_share: id,
  });
  if (error || data !== true) return NextResponse.json({ error: "Impossible de révoquer ce lien." }, { status: 404 });
  return NextResponse.json({ revoked: true }, { headers: { "Cache-Control": "no-store" } });
}
