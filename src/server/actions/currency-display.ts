"use server";

import { createClient } from "@/lib/supabase/server";
import { requireOrganization } from "@/lib/current-org";
import type { DisplayCurrency } from "@/lib/currency-display";

const SUPPORTED_CURRENCIES = new Set<DisplayCurrency>(["MGA", "EUR", "USD"]);

function assertSupportedCurrency(currency: unknown): asserts currency is DisplayCurrency {
  if (typeof currency !== "string" || !SUPPORTED_CURRENCIES.has(currency as DisplayCurrency)) {
    throw new Error("Devise d’affichage non prise en charge.");
  }
}

/** Personal preference: available in personal space and organization workspaces. */
export async function setDisplayCurrencyAction(currency: DisplayCurrency) {
  assertSupportedCurrency(currency);
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) throw new Error("Authentification requise.");

  const { error } = await supabase.from("user_display_preferences").upsert({
    user_id: user.id,
    display_currency: currency,
    updated_at: new Date().toISOString(),
  }, { onConflict: "user_id" });

  if (error) throw new Error("Impossible d’enregistrer votre devise d’affichage.");
  return { scope: "user" as const, currency };
}

/** Organization default: restricted by the settings.manage permission in the RPC. */
export async function setOrganizationDisplayCurrencyAction(
  currency: DisplayCurrency | null,
) {
  if (currency !== null) assertSupportedCurrency(currency);
  const { supabase, organizationId } = await requireOrganization();
  const { error } = await supabase.rpc("set_organization_currency_display_preferences", {
    p_org: organizationId,
    p_display_currency: currency,
    p_module_settings: null,
  });

  if (error) throw new Error("Impossible d’enregistrer la devise de cette entreprise.");
  return { scope: "organization" as const, currency };
}
