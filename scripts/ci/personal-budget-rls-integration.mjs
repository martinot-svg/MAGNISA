import { createClient } from "@supabase/supabase-js";
import { randomBytes, randomUUID } from "node:crypto";
import { seedAdultMajorityFixture, stageAdultMajorityFixture } from "./majority-fixtures.mjs";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !anon || !service) throw new Error("Personal budget RLS integration requires isolated Supabase credentials.");

const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
async function makeUser(label) {
  const email = `personal-budget-${label}-${randomUUID()}@magnisa.test`;
  const password = `Budget-${randomBytes(20).toString("hex")}!a8`;
  await stageAdultMajorityFixture(admin, email);
  const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (created.error || !created.data.user) throw created.error || new Error("Could not create personal budget fixture.");
  await seedAdultMajorityFixture(admin, created.data.user.id);
  const client = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const signed = await client.auth.signInWithPassword({ email, password });
  if (signed.error) throw signed.error;
  const claims = JSON.parse(Buffer.from(signed.data.session.access_token.split(".")[1], "base64url").toString("utf8"));
  if (label === "owner") {
    if (!claims.session_id) throw new Error("Supabase access token has no session_id claim.");
    const grant = await admin.from("personal_budget_access_grants").insert({
      user_id: created.data.user.id,
      session_id: claims.session_id,
      expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    });
    if (grant.error) throw grant.error;
  }
  return { id: created.data.user.id, client, sessionId: claims.session_id };
}

const owner = await makeUser("owner");
const other = await makeUser("other");
const accountResult = await owner.client.from("personal_budget_accounts").insert({
  user_id: owner.id, name: "Compte privé de recette", currency: "MGA", opening_balance: 1000,
}).select("id").single();
if (accountResult.error || !accountResult.data) throw accountResult.error || new Error("Owner account insert failed.");
const accountId = accountResult.data.id;

const categoryResult = await owner.client.from("personal_budget_categories").insert({
  user_id: owner.id, name: "Recette revenu", kind: "income",
}).select("id").single();
if (categoryResult.error || !categoryResult.data) throw categoryResult.error || new Error("Owner category insert failed.");

const transaction = await owner.client.from("personal_budget_transactions").insert({
  user_id: owner.id, account_id: accountId, category_id: categoryResult.data.id,
  kind: "income", amount: 500, currency: "MGA", description: "Revenu de test",
}).select("id").single();
if (transaction.error || !transaction.data) throw transaction.error || new Error("Owner transaction insert failed.");

const mismatchedKind = await owner.client.from("personal_budget_transactions").insert({
  user_id: owner.id, account_id: accountId, category_id: categoryResult.data.id,
  kind: "expense", amount: 25, currency: "MGA", description: "Invalid category kind",
});
if (!mismatchedKind.error) throw new Error("Database accepted a category whose kind does not match the transaction.");

const mismatchedCurrency = await owner.client.from("personal_budget_transactions").insert({
  user_id: owner.id, account_id: accountId, kind: "expense",
  amount: 25, currency: "EUR", description: "Invalid account currency",
});
if (!mismatchedCurrency.error) throw new Error("Database accepted a transaction in a different account currency.");

const goal = await owner.client.from("personal_budget_goals").insert({
  user_id: owner.id, title: "Objectif privé", target_amount: 2000, current_amount: 500, currency: "MGA",
}).select("id").single();
if (goal.error || !goal.data) throw goal.error || new Error("Owner goal insert failed.");

const hiddenAccounts = await other.client.from("personal_budget_accounts").select("id").eq("id", accountId);
if (hiddenAccounts.error || hiddenAccounts.data.length !== 0) throw new Error("Second user can read another user's personal budget account.");
const hiddenCategories = await other.client.from("personal_budget_categories").select("id").eq("user_id", owner.id);
if (hiddenCategories.error || hiddenCategories.data.length !== 0) throw new Error("Second user can read another user's personal budget categories.");
const hiddenTransactions = await other.client.from("personal_budget_transactions").select("id").eq("user_id", owner.id);
if (hiddenTransactions.error || hiddenTransactions.data.length !== 0) throw new Error("Second user can read another user's personal budget transactions.");
const hiddenGoals = await other.client.from("personal_budget_goals").select("id").eq("user_id", owner.id);
if (hiddenGoals.error || hiddenGoals.data.length !== 0) throw new Error("Second user can read another user's personal budget goals.");
const hiddenBalances = await other.client.from("personal_budget_account_balances").select("account_id").eq("account_id", accountId);
if (hiddenBalances.error || hiddenBalances.data.length !== 0) throw new Error("Second user can read another user's personal budget balance view.");
const hiddenReports = await other.client.from("personal_budget_monthly_reports").select("month").eq("user_id", owner.id);
if (hiddenReports.error || hiddenReports.data.length !== 0) throw new Error("Second user can read another user's personal budget report view.");

const noGrantInsert = await other.client.from("personal_budget_accounts").insert({
  user_id: other.id, name: "No password grant", currency: "MGA", opening_balance: 0,
});
if (!noGrantInsert.error) throw new Error("Authenticated user without a session-scoped password grant can write personal budget data.");

const otherGrant = await admin.from("personal_budget_access_grants").insert({
  user_id: other.id,
  session_id: other.sessionId,
  expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
});
if (otherGrant.error) throw otherGrant.error;
const stillHiddenAfterGrant = await other.client.from("personal_budget_accounts").select("id").eq("id", accountId);
if (stillHiddenAfterGrant.error || stillHiddenAfterGrant.data.length !== 0) {
  throw new Error("A valid personal budget grant must not bypass owner-only RLS.");
}
const otherOwnAccount = await other.client.from("personal_budget_accounts").insert({
  user_id: other.id, name: "Compte personnel distinct", currency: "MGA", opening_balance: 50,
}).select("id").single();
if (otherOwnAccount.error || !otherOwnAccount.data) throw otherOwnAccount.error || new Error("Second user cannot access their own budget after password grant.");

const forgedInsert = await other.client.from("personal_budget_accounts").insert({
  user_id: owner.id, name: "Tentative de falsification", currency: "MGA", opening_balance: 0,
});
if (!forgedInsert.error) throw new Error("RLS accepted an account insert forged for another user.");

const ownerBalances = await owner.client.from("personal_budget_account_balances").select("current_balance").eq("account_id", accountId).single();
if (ownerBalances.error || Number(ownerBalances.data.current_balance) !== 1500) throw ownerBalances.error || new Error("Personal balance aggregation is incorrect.");

const createdOrg = await owner.client.rpc("create_organization", {
  p_name: "Invitation history RLS " + randomUUID().slice(0, 8), p_currency: "MGA",
});
if (createdOrg.error || typeof createdOrg.data !== "string") throw createdOrg.error || new Error("Could not create invitation-history fixture organization.");
const invite = await admin.from("organization_members").insert({
  organization_id: createdOrg.data, user_id: other.id, role: "employee", status: "invited",
});
if (invite.error) throw invite.error;
const recipientHistory = await other.client.from("organization_invitation_history")
  .select("id,status").eq("organization_id", createdOrg.data);
if (recipientHistory.error || recipientHistory.data.length !== 1 || recipientHistory.data[0].status !== "invited") {
  throw recipientHistory.error || new Error("Invitation recipient cannot read their invitation history.");
}
const ownerHistory = await owner.client.from("organization_invitation_history")
  .select("id").eq("organization_id", createdOrg.data);
if (ownerHistory.error || ownerHistory.data.length !== 0) throw new Error("Invitation history leaked to the inviting organization owner.");

const declined = await admin.from("organization_members").update({ status: "declined" })
  .eq("organization_id", createdOrg.data).eq("user_id", other.id).eq("status", "invited");
if (declined.error) throw declined.error;
const updatedHistory = await other.client.from("organization_invitation_history")
  .select("status,responded_at").eq("organization_id", createdOrg.data).single();
if (updatedHistory.error || updatedHistory.data.status !== "declined" || !updatedHistory.data.responded_at) {
  throw updatedHistory.error || new Error("Invitation refusal was not appended to the personal history.");
}

const reinvited = await admin.from("organization_members").update({ status: "invited" })
  .eq("organization_id", createdOrg.data).eq("user_id", other.id).eq("status", "declined");
if (reinvited.error) throw reinvited.error;
const removed = await admin.from("organization_members").delete()
  .eq("organization_id", createdOrg.data).eq("user_id", other.id).eq("status", "invited");
if (removed.error) throw removed.error;
const fullHistory = await other.client.from("organization_invitation_history")
  .select("status,responded_at").eq("organization_id", createdOrg.data).order("invited_at");
if (fullHistory.error || fullHistory.data.length !== 2 ||
    fullHistory.data[0].status !== "declined" ||
    fullHistory.data[1].status !== "revoked" ||
    !fullHistory.data[1].responded_at) {
  throw fullHistory.error || new Error("Invitation deletion was not retained as a revoked history event.");
}

const revokeOwnerGrant = await admin.from("personal_budget_access_grants").delete().eq("user_id", owner.id);
if (revokeOwnerGrant.error) throw revokeOwnerGrant.error;
const lockedAfterRevoke = await owner.client.from("personal_budget_accounts").select("id").eq("id", accountId);
if (lockedAfterRevoke.error || lockedAfterRevoke.data.length !== 0) {
  throw new Error("Revoking the password grant must immediately block direct Supabase budget access.");
}

console.log("PASS session-scoped password grants, two-user personal budget RLS isolation, account balances and invitation history lifecycle.");
