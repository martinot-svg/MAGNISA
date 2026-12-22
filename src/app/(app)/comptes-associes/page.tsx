import { DisplayAmount } from "@/components/currency-display-context";
import { requirePermission } from "@/lib/permissions";
import { ProgressiveModuleBoundary } from "@/components/progressive-module-boundary";
import { revalidatePath } from "next/cache";
import { requireOrganization } from "@/lib/current-org";
import { money } from "@/lib/money";
import { EmptyState } from "@/components/empty-state";
import { FormDialog } from "@/components/form-dialog";

async function createPartner(fd: FormData) {
  "use server";
  const ctx = await requireOrganization();
  await requirePermission(ctx, "finance.view");
  const { supabase, organizationId } = ctx;

  const partner_name = String(fd.get("partner_name") || "").trim();
  if (partner_name.length < 2 || partner_name.length > 160)
    throw new Error("Nom invalide.");

  const reference = String(fd.get("reference") || "").trim();
  const { error } = await supabase.from("partner_accounts").insert({
    organization_id: organizationId,
    partner_name,
    reference: reference || null,
  });
  if (error) throw new Error(error.message);

  revalidatePath("/comptes-associes");
  revalidatePath("/dettes");
}

async function addMovement(fd: FormData) {
  "use server";
  const ctx = await requireOrganization();
  await requirePermission(ctx, "finance.view");
  const { supabase, organizationId, user } = ctx;

  const amount = Number(fd.get("amount") || 0);
  if (!Number.isFinite(amount) || amount <= 0)
    throw new Error("Le montant doit être un nombre strictement positif.");

  const partner_account_id = String(fd.get("partner_account_id") || "");
  const movement_date = String(fd.get("movement_date") || "");
  const direction = String(fd.get("direction") || "");
  const kind = String(fd.get("kind") || "").trim();

  if (!partner_account_id) throw new Error("Compte associé obligatoire.");
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(movement_date) ||
    Number.isNaN(Date.parse(movement_date))
  )
    throw new Error("Date de mouvement invalide.");
  if (!["company_owes_partner", "partner_owes_company"].includes(direction))
    throw new Error("Sens de mouvement invalide.");
  if (kind.length < 2 || kind.length > 100)
    throw new Error(
      "La nature du mouvement doit contenir entre 2 et 100 caractères."
    );

  const { data: account, error: accountError } = await supabase
    .from("partner_accounts")
    .select("id")
    .eq("id", partner_account_id)
    .eq("organization_id", organizationId)
    .maybeSingle();
  if (accountError) throw new Error(accountError.message);
  if (!account)
    throw new Error(
      "Ce compte associé n'appartient pas à l'organisation active."
    );

  const reference = String(fd.get("reference") || "").trim();
  const notes = String(fd.get("notes") || "").trim();

  const { error } = await supabase.from("partner_account_movements").insert({
    organization_id: organizationId,
    partner_account_id,
    movement_date,
    direction,
    amount,
    kind,
    reference: reference || null,
    notes: notes || null,
    created_by: user.id,
  });
  if (error) throw new Error(error.message);

  revalidatePath("/comptes-associes");
  revalidatePath("/dettes");
}

async function PartnerAccountsWorkspace() {
  const ctx = await requireOrganization();
  await requirePermission(ctx, "finance.view");
  const { supabase, organizationId } = ctx;

  const [
    { data: org },
    { data: accounts = [] },
    { data: moves = [] },
  ] = await Promise.all([
    supabase
      .from("organizations")
      .select("currency")
      .eq("id", organizationId)
      .single(),
    supabase
      .from("partner_accounts")
      .select("*")
      .eq("organization_id", organizationId)
      .order("partner_name"),
    supabase
      .from("partner_account_movements")
      .select("*,partner_accounts(partner_name)")
      .eq("organization_id", organizationId)
      .order("movement_date", { ascending: false }),
  ]);

  const c = org?.currency || "MGA";
  const accountRows = accounts ?? [];
  const moveRows = moves ?? [];
  const balances = new Map<string, number>();
  for (const m of moveRows as any[]) {
    balances.set(
      m.partner_account_id,
      (balances.get(m.partner_account_id) || 0) +
        (m.direction === "company_owes_partner"
          ? Number(m.amount)
          : -Number(m.amount))
    );
  }

  return (
    <>
      <div className="pageHead">
        <div>
          <p className="eyebrow">Finance</p>
          <h1>Comptes associés</h1>
          <p>
            Suit séparément les avances, remboursements et sommes dues entre
            l'entreprise et chaque associé.
          </p>
        </div>
        <div className="actions">
          <FormDialog title="Nouvel associé" buttonLabel="+ Nouvel associé">
            <form action={createPartner} className="form">
              <div className="field">
                <label>Nom</label>
                <input name="partner_name" required />
              </div>
              <div className="field">
                <label>Référence interne</label>
                <input name="reference" />
              </div>
              <button className="button primary">Créer le compte</button>
            </form>
          </FormDialog>
          {accountRows.length > 0 && (
            <FormDialog
              title="Nouveau mouvement"
              buttonLabel="+ Nouveau mouvement"
            >
              <form action={addMovement} className="form">
                <div className="field">
                  <label>Associé</label>
                  <select name="partner_account_id">
                    {accountRows.map((a: any) => (
                      <option key={a.id} value={a.id}>
                        {a.partner_name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid2">
                  <div className="field">
                    <label>Sens</label>
                    <select name="direction">
                      <option value="company_owes_partner">
                        L'entreprise doit à l'associé
                      </option>
                      <option value="partner_owes_company">
                        L'associé doit à l'entreprise
                      </option>
                    </select>
                  </div>
                  <div className="field">
                    <label>Montant</label>
                    <input
                      name="amount"
                      type="number"
                      min="0.01"
                      step="0.01"
                      required
                    />
                  </div>
                  <div className="field">
                    <label>Date</label>
                    <input name="movement_date" type="date" required />
                  </div>
                  <div className="field">
                    <label>Nature</label>
                    <input
                      name="kind"
                      placeholder="Avance, remboursement…"
                      required
                    />
                  </div>
                </div>
                <div className="field">
                  <label>Référence</label>
                  <input name="reference" />
                </div>
                <div className="field">
                  <label>Notes</label>
                  <textarea name="notes" />
                </div>
                <button className="button primary">Enregistrer</button>
              </form>
            </FormDialog>
          )}
        </div>
      </div>

      <div className="section">
        <h2>Positions par associé</h2>
        {accountRows.length === 0 ? (
          <EmptyState
            title="Aucun compte associé"
            description="Les mouvements entre l'entreprise et les associés seront suivis individuellement."
          />
        ) : (
          <div className="tableWrap">
            <table>
              <thead>
                <tr>
                  <th>Associé</th>
                  <th>Référence</th>
                  <th>Position</th>
                  <th className="right">Solde</th>
                </tr>
              </thead>
              <tbody>
                {accountRows.map((a: any) => {
                  const b = balances.get(a.id) || 0;
                  return (
                    <tr key={a.id}>
                      <td>{a.partner_name}</td>
                      <td>{a.reference || "-"}</td>
                      <td>
                        {b > 0
                          ? "Dû par l'entreprise"
                          : b < 0
                            ? "Dû par l'associé"
                            : "Soldé"}
                      </td>
                      <td className="right">{<DisplayAmount amount={Math.abs(b)} sourceCurrency={c} />}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}

export default function PartnerAccountsPage(props: any) { return <ProgressiveModuleBoundary title="Comptes Associes" description="Chargement progressif de l’espace Comptes Associes."><PartnerAccountsWorkspace {...props} /></ProgressiveModuleBoundary>; }
