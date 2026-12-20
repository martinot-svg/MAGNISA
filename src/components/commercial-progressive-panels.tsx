import Link from "next/link";
import { EmptyState } from "@/components/empty-state";
import { FormDialog } from "@/components/form-dialog";
import { InvoiceTracker } from "@/components/invoice-tracker";
import { InvoiceBuilder } from "@/components/invoice-builder";
import { QuoteBuilder } from "@/components/quote-builder";
import { money } from "@/lib/money";
import { createInvoiceDraft, createQuoteDraft } from "@/server/actions/commercial";
import type { requireOrganization } from "@/lib/current-org";

type OrganizationContext = Awaited<ReturnType<typeof requireOrganization>>;

const quoteStatusLabels: Record<string, string> = {
  draft: "Brouillon",
  sent: "Envoyé",
  accepted: "Accepté",
  rejected: "Refusé",
  declined: "Refusé",
  cancelled: "Annulé",
  expired: "Expiré",
  converted: "Converti en commande",
};
function quoteStatusLabel(status: unknown) {
  const value = String(status || "").trim();
  return quoteStatusLabels[value.toLowerCase()] ?? (value || "Non renseigné");
}

export function CommercialPanelSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <section className="section card" aria-busy="true" aria-label="Chargement de cette zone">
      <p role="status" className="muted">Chargement des données…</p>
      <div className="module-loading-table" aria-hidden="true">
        {Array.from({ length: rows }, (_, index) => (
          <div className="module-loading-table-row" key={index}>
            <span className="mg-skeleton" style={{ width: "22%", height: 12 }} />
            <span className="mg-skeleton" style={{ width: "34%", height: 12 }} />
            <span className="mg-skeleton" style={{ width: "16%", height: 12 }} />
            <span className="mg-skeleton" style={{ width: "12%", height: 12 }} />
          </div>
        ))}
      </div>
    </section>
  );
}

export function CommercialWorkspaceSkeleton({ title }: { title: string }) {
  return (
    <section className="module-loading" aria-busy="true" aria-labelledby="commercial-loading-title">
      <p role="status" className="module-loading-status">Préparation du module…</p>
      <header className="pageHead">
        <div>
          <p className="eyebrow">Espace commercial</p>
          <h1 id="commercial-loading-title">{title}</h1>
          <p>Préparation des données et des outils de travail…</p>
        </div>
      </header>
      <div className="module-loading-metrics" aria-hidden="true">
        {Array.from({ length: 3 }, (_, index) => (
          <section className="card module-loading-card" key={index}>
            <span className="mg-skeleton" style={{ width: "48%", height: 12 }} />
            <span className="mg-skeleton" style={{ width: "62%", height: 28 }} />
          </section>
        ))}
      </div>
      <CommercialPanelSkeleton rows={5} />
    </section>
  );
}

export async function InvoiceListPanel({
  ctx,
  searchParams,
}: {
  ctx: OrganizationContext;
  searchParams: Promise<{ filtre?: string }>;
}) {
  const { supabase, organizationId } = ctx;
  const [{ data: invoiceData }, { data: org }, query] = await Promise.all([
    supabase
      .from("invoices")
      .select("id,number,status,issue_date,due_date,subtotal,total,paid_amount,balance_due,customers(name)")
      .eq("organization_id", organizationId)
      .order("created_at", { ascending: false }),
    supabase.from("organizations").select("currency").eq("id", organizationId).single(),
    searchParams,
  ]);
  const rows = (invoiceData ?? []).map((invoice: any) => ({
    id: String(invoice.id),
    number: String(invoice.number || ""),
    status: String(invoice.status || ""),
    issue_date: invoice.issue_date || null,
    due_date: invoice.due_date || null,
    subtotal: Number(invoice.subtotal || 0),
    total: Number(invoice.total || 0),
    paid_amount: Number(invoice.paid_amount || 0),
    balance_due: Number(invoice.balance_due || 0),
    customer: String(invoice.customers?.name || ""),
  }));
  const [{ data: pricingRows, error: pricingError }] = await Promise.all([
    supabase.rpc("get_commercial_pricing_settings", { p_org: organizationId }),
  ]);
  const pricing = Array.isArray(pricingRows) ? pricingRows[0] : pricingRows;
  const amountDisplayMode = !pricingError && (pricing?.amount_display_mode === "ht" || pricing?.amount_display_mode === "ttc" || pricing?.amount_display_mode === "both") ? pricing.amount_display_mode : "both";
  const initialView =
    query.filtre === "draft" ? "draft" :
    query.filtre === "overdue" ? "overdue" :
    query.filtre === "unpaid" ? "unpaid" : "all";
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Indian/Antananarivo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

  return !rows.length
    ? <EmptyState title="Aucune facture" description="Transforme un devis accepté ou crée une facture directe." />
    : <InvoiceTracker invoices={rows} currency={org?.currency || "MGA"} today={today} initialView={initialView} amountDisplayMode={amountDisplayMode} />;
}

export async function InvoiceComposerPanel({ ctx }: { ctx: OrganizationContext }) {
  const { supabase, organizationId } = ctx;
  const [{ data: customerData }, { data: serviceData }, { data: settings }, { data: pricingRows, error: pricingError }] = await Promise.all([
    supabase.from("customers").select("id,name").eq("organization_id", organizationId).eq("is_active", true).order("name"),
    supabase.from("services").select("id,name,unit_price,tax_rate").eq("organization_id", organizationId).eq("is_active", true).order("name"),
    supabase.from("company_settings_member_view").select("default_payment_days").eq("organization_id", organizationId).maybeSingle(),
    supabase.rpc("get_commercial_pricing_settings", { p_org: organizationId }),
  ]);
  const pricing = Array.isArray(pricingRows) ? pricingRows[0] : pricingRows;
  const priceEntryMode = !pricingError && (pricing?.price_entry_mode === "ht" || pricing?.price_entry_mode === "ttc") ? pricing.price_entry_mode : null;
  const amountDisplayMode = !pricingError && (pricing?.amount_display_mode === "ht" || pricing?.amount_display_mode === "ttc" || pricing?.amount_display_mode === "both") ? pricing.amount_display_mode : "both";
  const dueDate = new Date(Date.now() + Number(settings?.default_payment_days || 30) * 86400000)
    .toISOString().slice(0, 10);

  return (
    <FormDialog title="Nouvelle facture" buttonLabel="+ Nouveau" buttonClassName="button primary commercial-create-trigger">
      <InvoiceBuilder
        services={serviceData ?? []}
        customers={customerData ?? []}
        initialLines={[]}
        dueDate={dueDate}
        priceEntryMode={priceEntryMode}
        amountDisplayMode={amountDisplayMode}
        action={createInvoiceDraft}
      />
    </FormDialog>
  );
}

export async function QuoteListPanel({ ctx }: { ctx: OrganizationContext }) {
  const { supabase, organizationId } = ctx;
  const [{ data }, { data: org }, { data: pricingRows, error: pricingError }] = await Promise.all([
    supabase.from("quotes")
      .select("id,number,status,issue_date,valid_until,subtotal,total,customers(name)")
      .eq("organization_id", organizationId)
      .order("created_at", { ascending: false }),
    supabase.from("organizations").select("currency").eq("id", organizationId).single(),
    supabase.rpc("get_commercial_pricing_settings", { p_org: organizationId }),
  ]);
  const pricing = Array.isArray(pricingRows) ? pricingRows[0] : pricingRows;
  const amountDisplayMode = !pricingError && (pricing?.amount_display_mode === "ht" || pricing?.amount_display_mode === "ttc" || pricing?.amount_display_mode === "both") ? pricing.amount_display_mode : "both";
  const rows = data ?? [];

  if (!rows.length) {
    return <EmptyState title="Aucun devis" description="Crée un devis à partir d'un client et de plusieurs prestations." />;
  }

  return (
    <div className="tableWrap">
      <table>
        <thead><tr><th>Numéro</th><th>Client</th><th>Statut</th><th>Date</th><th>Validité</th>{amountDisplayMode !== "ttc" && <th className="right">Total HT</th>}{amountDisplayMode !== "ht" && <th className="right">Total TTC</th>}<th /></tr></thead>
        <tbody>
          {rows.map((quote: any) => (
            <tr key={quote.id}>
              <td>{quote.number}</td>
              <td>{quote.customers?.name}</td>
              <td><span className="badge">{quoteStatusLabel(quote.status)}</span></td>
              <td>{quote.issue_date}</td>
              <td>{quote.valid_until}</td>
              {amountDisplayMode !== "ttc" && <td className="right">{money(quote.subtotal, org?.currency || "MGA")}</td>}{amountDisplayMode !== "ht" && <td className="right">{money(quote.total, org?.currency || "MGA")}</td>}
              <td><Link href={`/devis/${quote.id}`}>Ouvrir</Link></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export async function QuoteComposerPanel({ ctx }: { ctx: OrganizationContext }) {
  const { supabase, organizationId } = ctx;
  const [{ data: customers }, { data: services }, { data: pricingRows, error: pricingError }] = await Promise.all([
    supabase.from("customers").select("id,name").eq("organization_id", organizationId).eq("is_active", true).order("name"),
    supabase.from("services").select("id,name,unit_price,tax_rate,unit").eq("organization_id", organizationId).eq("is_active", true).order("name"),
    supabase.rpc("get_commercial_pricing_settings", { p_org: organizationId }),
  ]);
  const pricing = Array.isArray(pricingRows) ? pricingRows[0] : pricingRows;
  const priceEntryMode = !pricingError && (pricing?.price_entry_mode === "ht" || pricing?.price_entry_mode === "ttc") ? pricing.price_entry_mode : null;
  const amountDisplayMode = !pricingError && (pricing?.amount_display_mode === "ht" || pricing?.amount_display_mode === "ttc" || pricing?.amount_display_mode === "both") ? pricing.amount_display_mode : "both";
  const validUntil = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);

  return (
    <FormDialog title="Nouveau devis" buttonLabel="+ Nouveau" buttonClassName="button primary commercial-create-trigger">
      <QuoteBuilder services={services ?? []} customers={customers ?? []} validUntil={validUntil} priceEntryMode={priceEntryMode} amountDisplayMode={amountDisplayMode} action={createQuoteDraft} />
    </FormDialog>
  );
}
