import { DisplayAmount } from "@/components/currency-display-context";
import { FormDialog } from "@/components/form-dialog";
import { ProgressiveModuleBoundary } from "@/components/progressive-module-boundary";
import Link from "next/link";
import { requireOrganization } from "@/lib/current-org";
import { requirePermission, hasPermission } from "@/lib/permissions";
import { EmptyState } from "@/components/empty-state";
import { money } from "@/lib/money";
import { setRecurringServiceStatusAction } from "@/server/actions/commercial";

const frequencyLabel: Record<string, string> = {
  daily: "Quotidienne",
  weekly: "Hebdomadaire",
  monthly: "Mensuelle",
  quarterly: "Trimestrielle",
  semiannual: "Semestrielle",
  annual: "Annuelle",
  custom: "Personnalisée",
};
const statusLabel: Record<string, string> = {
  active: "Active",
  suspended: "Suspendue",
  cancelled: "Résiliée",
  ended: "Terminée",
};

async function RecurringServicesWorkspace() {
  const ctx = await requireOrganization();
  await requirePermission(ctx, "sales.view");
  const canManage = await hasPermission(ctx, "orders.manage");
  const { supabase, organizationId } = ctx;
  const [{ data: contractsData, error: contractsError }, { data: org }] = await Promise.all([
    supabase
      .from("recurring_service_contracts")
      .select(
        "id,order_id,customer_id,description,quantity,unit,unit_price,tax_rate,frequency,custom_interval_days,billing_timing,start_date,end_date,billing_day,next_billing_date,status,suspension_reason,cancellation_reason,customers(name),orders(number),services(name)"
      )
      .eq("organization_id", organizationId)
      .order("created_at", { ascending: false }),
    supabase
      .from("organizations")
      .select("currency")
      .eq("id", organizationId)
      .single(),
  ]);
  if (contractsError) {
    throw new Error("Impossible de charger les prestations récurrentes : " + contractsError.message);
  }
  const contracts = contractsData ?? [];
  const currency = org?.currency || "MGA";
  const activeCount = contracts.filter((c: any) => c.status === "active").length;
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Indian/Antananarivo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  const dueCount = contracts.filter(
    (c: any) => c.status === "active" && c.next_billing_date <= today
  ).length;

  return (
    <>
      <div className="pageHead">
        <div>
          <p className="eyebrow">Ventes</p>
          <h1>Prestations récurrentes</h1>
          <p>
            Contrats de services périodiques et préparation des factures en
            brouillon.
          </p>
        </div>
        <Link className="button" href="/commandes">
          Voir les commandes
        </Link>
      </div>
      <div className="grid3 section">
        <div className="card">
          <div className="muted">Prestations actives</div>
          <div className="metric">{activeCount}</div>
        </div>
        <div className="card">
          <div className="muted">Échéances à préparer</div>
          <div className="metric">{dueCount}</div>
        </div>
        <div className="card">
          <div className="muted">Mode de facturation</div>
          <div className="metric" style={{ fontSize: 20 }}>
            Brouillon à valider
          </div>
        </div>
      </div>
      {!contracts.length ? (
        <EmptyState
          title="Aucune prestation récurrente"
          description="Ouvre Commandes et configure une récurrence depuis une commande confirmée."
        />
      ) : (
        <div className="tableWrap section">
          <table>
            <thead>
              <tr>
                <th>Prestation / client</th>
                <th>Commande</th>
                <th>Fréquence</th>
                <th>Facturation</th>
                <th>Période</th>
                <th>Prochaine échéance</th>
                <th>Statut</th>
                <th className="right">Montant par période</th>
                {canManage && <th>Actions</th>}
              </tr>
            </thead>
            <tbody>
              {contracts.map((c: any) => (
                <tr key={c.id}>
                  <td>
                    <strong>{c.description || c.services?.name}</strong>
                    <br />
                    <span className="muted">
                      {c.customers?.name || "Client"}
                    </span>
                  </td>
                  <td>
                    <Link href="/commandes">
                      {c.orders?.number || "Commande"}
                    </Link>
                  </td>
                  <td>
                    {c.frequency === "custom"
                      ? `Tous les ${c.custom_interval_days} jours`
                      : frequencyLabel[c.frequency] || c.frequency}
                  </td>
                  <td>
                    {c.billing_timing === "arrears"
                      ? "Après prestation"
                      : "D'avance"}
                  </td>
                  <td>
                    {c.start_date} au {c.end_date || "sans date de fin"}
                  </td>
                  <td>{c.status === "active" ? c.next_billing_date : "-"}</td>
                  <td>
                    <span className="badge">
                      {statusLabel[c.status] || c.status}
                    </span>
                    {c.suspension_reason && c.status === "suspended" && (
                      <p className="muted">{c.suspension_reason}</p>
                    )}
                    {c.cancellation_reason && (
                      <p className="muted">{c.cancellation_reason}</p>
                    )}
                  </td>
                  <td className="right">
                    {<DisplayAmount amount={Number(c.quantity) *
                        Number(c.unit_price) *
                        (1 + Number(c.tax_rate) / 100)} sourceCurrency={currency} />}
                  </td>
                  {canManage && (
                    <td>
                      <div className="actions">
                        {c.status === "active" && (
                          <FormDialog title="Modifier le statut de la prestation récurrente" buttonLabel="Ouvrir les actions"><form action={setRecurringServiceStatusAction}>
                            <input
                              type="hidden"
                              name="contract_id"
                              value={c.id}
                            />
                            <input
                              type="hidden"
                              name="status"
                              value="suspended"
                            />
                            <input
                              name="reason"
                              placeholder="Motif de suspension"
                              minLength={3}
                              required
                            />
                            <button className="button">Suspendre</button>
                          </form></FormDialog>
                        )}
                        {c.status === "suspended" && (
                          <FormDialog title="Modifier le statut de la prestation récurrente" buttonLabel="Ouvrir les actions"><form action={setRecurringServiceStatusAction}>
                            <input
                              type="hidden"
                              name="contract_id"
                              value={c.id}
                            />
                            <input
                              type="hidden"
                              name="status"
                              value="active"
                            />
                            <button className="button">Reprendre</button>
                          </form></FormDialog>
                        )}
                        {["active", "suspended"].includes(c.status) && (
                          <FormDialog title="Modifier le statut de la prestation récurrente" buttonLabel="Ouvrir les actions"><form action={setRecurringServiceStatusAction}>
                            <input
                              type="hidden"
                              name="contract_id"
                              value={c.id}
                            />
                            <input
                              type="hidden"
                              name="status"
                              value="cancelled"
                            />
                            <input
                              name="reason"
                              placeholder="Motif de résiliation"
                              minLength={3}
                              required
                            />
                            <button className="button">Résilier</button>
                          </form></FormDialog>
                        )}
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="card section">
        <h2>Comment fonctionne la facturation</h2>
        <p>
          À l'ouverture du module Factures, MAGNISA prépare les échéances
          arrivées à date en brouillons. Ces brouillons restent modifiables et
          ne sont pas émis automatiquement.
        </p>
        <p className="muted">
          Chaque facture garde la commande d'origine, la période de service et
          une trace d'audit. Une échéance ne peut pas générer deux factures
          actives.
        </p>
        <Link className="button primary" href="/factures?filtre=draft">
          Voir les factures en brouillon
        </Link>
      </div>
    </>
  );
}

export default function RecurringServicesPage(props: any) { return <ProgressiveModuleBoundary title="Prestations Recurrentes" description="Chargement progressif de l’espace Prestations Recurrentes."><RecurringServicesWorkspace {...props} /></ProgressiveModuleBoundary>; }
