"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireOrganization } from "@/lib/current-org";
import { assertPermission } from "@/lib/permissions";

export async function ensureCustomerPaymentReceiptAction(formData: FormData) {
  const ctx = await requireOrganization();
  await assertPermission(ctx, "payments.record");
  const parsed = z.object({
    payment_id: z.string().uuid(),
    remitter_name: z.string().trim().min(1).max(120),
  }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) throw new Error("Sélectionne un paiement et renseigne le remettant.");
  const { data, error } = await ctx.supabase.rpc("ensure_customer_payment_receipt_v1", {
    p_org: ctx.organizationId,
    p_payment: parsed.data.payment_id,
    p_remitter: parsed.data.remitter_name,
  });
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Le reçu officiel n’a pas pu être confirmé.");
  revalidatePath("/recus");
  redirect("/recus?creation=confirmee");
}


export async function updateCustomerPaymentReceiptAction(formData: FormData) {
  const ctx = await requireOrganization();
  await assertPermission(ctx, "payments.record");
  const parsed = z.object({
    receipt_id: z.string().uuid(),
    remitter_name: z.string().trim().min(1).max(120),
  }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) throw new Error("Sélectionne un reçu et renseigne le remettant.");
  const { data, error } = await ctx.supabase.rpc("update_customer_payment_receipt_remitter_v1", {
    p_org: ctx.organizationId,
    p_receipt: parsed.data.receipt_id,
    p_remitter: parsed.data.remitter_name,
  });
  if (error) throw new Error(error.message);
  if (!data) throw new Error("La modification du reçu n’a pas pu être confirmée.");
  revalidatePath("/recus");
  redirect("/recus?creation=confirmee");
}
