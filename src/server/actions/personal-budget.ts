"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/current-org";
import { createAdminClient } from "@/lib/supabase/admin";
import { createPersonalBudgetAccessToken, getSessionIdFromAccessToken, PERSONAL_BUDGET_ACCESS_COOKIE, verifyPersonalBudgetAccessToken } from "@/lib/auth/personal-budget-access";

export async function unlockPersonalBudgetAction(formData: FormData) {
  const { supabase, user } = await requireUser();
  const password = String(formData.get("password") ?? "");
  if (!password || !user.email) throw new Error("Saisis le mot de passe de ton compte MAGNISA.");
  const verified = await supabase.auth.signInWithPassword({ email: user.email, password });
  if (verified.error) throw new Error("Mot de passe incorrect. Le budget personnel reste verrouillé.");
  const sessionId = getSessionIdFromAccessToken(verified.data.session?.access_token);
  if (!sessionId) throw new Error("Impossible de sécuriser la session du budget personnel.");
  const admin = createAdminClient();
  const { error: revokeError } = await (admin as any).from("personal_budget_access_grants").delete().eq("user_id", user.id);
  if (revokeError) throw new Error("Impossible de réinitialiser l’autorisation du budget personnel.");
  const { error: grantError } = await (admin as any).from("personal_budget_access_grants").insert({
    user_id: user.id,
    session_id: sessionId,
    expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
  });
  if (grantError) throw new Error("Impossible d’autoriser l’accès sécurisé au budget personnel.");
  const cookieStore = await cookies();
  cookieStore.delete("magnisa_active_org");
  cookieStore.set(PERSONAL_BUDGET_ACCESS_COOKIE, createPersonalBudgetAccessToken(user.id), {
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax",
    path: "/", maxAge: 60 * 60,
  });
  redirect("/budget-personnel");
}

async function requireUnlockedBudget() {
  const context = await requireUser();
  const cookieStore = await cookies();
  const token = cookieStore.get(PERSONAL_BUDGET_ACCESS_COOKIE)?.value;
  if (!verifyPersonalBudgetAccessToken(context.user.id, token)) {
    throw new Error("Confirme à nouveau ton identité pour utiliser le budget personnel.");
  }
  return context;
}

function textValue(formData: FormData, key: string, max: number) {
  return String(formData.get(key) ?? "").trim().slice(0, max);
}
function moneyValue(formData: FormData, key: string) {
  const value = Number(String(formData.get(key) ?? "").replace(",", "."));
  if (!Number.isFinite(value) || value <= 0 || value > 9999999999999999) {
    throw new Error("Montant invalide.");
  }
  return value;
}
function isoDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));
}

export async function createPersonalBudgetAccount(formData: FormData) {
  const { supabase, user } = await requireUnlockedBudget();
  const name = textValue(formData, "name", 100);
  const currency = textValue(formData, "currency", 3).toUpperCase();
  const openingBalance = Number(String(formData.get("opening_balance") ?? "0").replace(",", "."));
  if (name.length < 2 || !/^[A-Z]{3}$/.test(currency) || !Number.isFinite(openingBalance) || Math.abs(openingBalance) > 9999999999999999) {
    throw new Error("Informations du compte invalides.");
  }
  const { error } = await (supabase as any).from("personal_budget_accounts").insert({
    user_id: user.id, name, currency, opening_balance: openingBalance,
  });
  if (error) throw new Error("Impossible de créer le compte personnel.");
  revalidatePath("/budget-personnel");
  revalidatePath("/espace-personnel");
}

export async function createPersonalBudgetCategory(formData: FormData) {
  const { supabase, user } = await requireUnlockedBudget();
  const name = textValue(formData, "name", 80);
  const kind = textValue(formData, "kind", 10);
  if (name.length < 2 || !["income", "expense", "both"].includes(kind)) throw new Error("Catégorie invalide.");
  const { error } = await (supabase as any).from("personal_budget_categories").insert({
    user_id: user.id, name, kind,
  });
  if (error) throw new Error("Impossible d'enregistrer cette catégorie.");
  revalidatePath("/budget-personnel");
}

export async function createPersonalBudgetTransaction(formData: FormData) {
  const { supabase, user } = await requireUnlockedBudget();
  const accountId = textValue(formData, "account_id", 36);
  const categoryId = textValue(formData, "category_id", 36) || null;
  const kind = textValue(formData, "kind", 10);
  const description = textValue(formData, "description", 240);
  const transactionDate = textValue(formData, "transaction_date", 10);
  const notes = textValue(formData, "notes", 2000) || null;
  const amount = moneyValue(formData, "amount");
  if (!/^[0-9a-f-]{36}$/i.test(accountId) || (categoryId && !/^[0-9a-f-]{36}$/i.test(categoryId)) ||
      !["income", "expense"].includes(kind) || description.length < 2 || !isoDate(transactionDate)) {
    throw new Error("Transaction invalide.");
  }
  const [{ data: account, error: accountError }, categoryResult] = await Promise.all([
    (supabase as any).from("personal_budget_accounts").select("id,currency").eq("id", accountId).eq("user_id", user.id).eq("is_active", true).maybeSingle(),
    categoryId
      ? (supabase as any).from("personal_budget_categories").select("id,kind").eq("id", categoryId).eq("user_id", user.id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);
  if (accountError || !account) throw new Error("Compte personnel indisponible.");
  if (categoryId && (categoryResult.error || !categoryResult.data ||
      (categoryResult.data.kind !== "both" && categoryResult.data.kind !== kind))) {
    throw new Error("La catégorie ne correspond pas au type de transaction.");
  }
  const { error } = await (supabase as any).from("personal_budget_transactions").insert({
    user_id: user.id, account_id: accountId, category_id: categoryId, kind, amount,
    currency: account.currency, transaction_date: transactionDate, description, notes,
  });
  if (error) throw new Error("Impossible d'enregistrer cette opération.");
  revalidatePath("/budget-personnel");
}

export async function createPersonalBudgetGoal(formData: FormData) {
  const { supabase, user } = await requireUnlockedBudget();
  const title = textValue(formData, "title", 120);
  const currency = textValue(formData, "currency", 3).toUpperCase();
  const targetDate = textValue(formData, "target_date", 10) || null;
  const targetAmount = moneyValue(formData, "target_amount");
  if (title.length < 2 || !/^[A-Z]{3}$/.test(currency) || (targetDate && !isoDate(targetDate))) {
    throw new Error("Objectif d'épargne invalide.");
  }
  const { error } = await (supabase as any).from("personal_budget_goals").insert({
    user_id: user.id, title, currency, target_amount: targetAmount, target_date: targetDate,
  });
  if (error) throw new Error("Impossible de créer cet objectif.");
  revalidatePath("/budget-personnel");
}

export async function updatePersonalBudgetGoal(formData: FormData) {
  const { supabase, user } = await requireUnlockedBudget();
  const goalId = textValue(formData, "goal_id", 36);
  const currentAmount = Number(String(formData.get("current_amount") ?? "").replace(",", "."));
  if (!/^[0-9a-f-]{36}$/i.test(goalId) || !Number.isFinite(currentAmount) || currentAmount < 0) {
    throw new Error("Progression invalide.");
  }
  const { data: goal, error: readError } = await (supabase as any)
    .from("personal_budget_goals").select("id,target_amount").eq("id", goalId).eq("user_id", user.id).maybeSingle();
  if (readError || !goal || currentAmount > Number(goal.target_amount)) throw new Error("Objectif indisponible ou montant supérieur à la cible.");
  const { error } = await (supabase as any).from("personal_budget_goals")
    .update({ current_amount: currentAmount, status: currentAmount === Number(goal.target_amount) ? "completed" : "active" })
    .eq("id", goalId).eq("user_id", user.id);
  if (error) throw new Error("Impossible de mettre à jour cet objectif.");
  revalidatePath("/budget-personnel");
}
