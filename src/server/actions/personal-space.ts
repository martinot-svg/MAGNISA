"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/current-org";
import { createAdminClient } from "@/lib/supabase/admin";
import { isAtLeast18, isValidBirthDate } from "@/lib/auth/majority";

export async function respondToOrganizationInvitation(formData: FormData) {
  const organizationId = String(formData.get("organization_id") || "").trim();
  const response = String(formData.get("accept") || "");
  if (!organizationId || !["true", "false"].includes(response)) throw new Error("Invitation invalide.");
  const accept = response === "true";
  const { supabase, user } = await requireUser();
  if (accept) {
    const birthDate = String(formData.get("birth_date") || "");
    const majorityConfirmed = String(formData.get("majority_confirmed") || "") === "true";
    if (!isValidBirthDate(birthDate) || !isAtLeast18(birthDate) || !majorityConfirmed) {
      throw new Error("Pour accepter une invitation, tu dois avoir au moins 18 ans et confirmer ta majorité.");
    }
    const admin = createAdminClient();
    const { error: ageError } = await admin.rpc("register_magnisa_signup_age", { p_user: user.id, p_birth_date: birthDate, p_majority_confirmed: true });
    if (ageError) throw new Error("Impossible d'enregistrer la vérification de majorité. L'invitation reste en attente.");
  }
  const { error } = await (supabase as any).rpc("respond_to_organization_invitation", { p_organization_id: organizationId, p_accept: accept });
  if (error) throw new Error(error.message || "Impossible de répondre à l'invitation.");
  revalidatePath("/espace-personnel");
  revalidatePath("/espace-personnel/invitations");
  revalidatePath("/choisir-organisation");
  if (accept) redirect("/espace-personnel/entreprises");
}
