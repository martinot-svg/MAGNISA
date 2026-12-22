"use server";

import { requireOrganization } from "@/lib/current-org";
import type { DisplayCurrency } from "@/lib/currency-display";

const SUPPORTED_CURRENCIES = new Set<DisplayCurrency>(["MGA", "EUR", "USD"]);

export async function setDisplayCurrencyAction(currency: DisplayCurrency) {
  if (!SUPPORTED_CURRENCIES.has(currency)) {
    throw new Error("Devise d’affichage non prise en charge.");
  }

  const { supabase, user, organizationId } = await requireOrganization();
  const { data: organizationPreference, error: preferenceError } = await supabase
    .from("organization_display_preferences")
    .select("display_currency")
    .eq("organization_id", organizationId)
    .maybeSingle();

  if (preferenceError) {
    throw new Error("Impossible de vérifier la préférence de devise de l’entreprise.");
  }

  if (organizationPreference?.display_currency) {
    const { error } = await supabase.rpc("set_organization_currency_display_preferences", {
      p_org: organizationId,
      p_display_currency: currency,
      p_module_settings: null,
    });
    if (error) throw new Error("Impossible d’enregistrer la devise de cette entreprise.");
    return { scope: "organization" as const, currency };
  }

  const { error } = await supabase.from("user_display_preferences").upsert({
    user_id: user.id,
    display_currency: currency,
    updated_at: new Date().toISOString(),
  }, { onConflict: "user_id" });
  if (error) throw new Error("Impossible d’enregistrer votre devise d’affichage.");
  return { scope: "user" as const, currency };
}
