"use client";

import { useMemo, useState } from "react";
import Link from "next/link";

type QuoteRow = {
  id: string;
  number: string;
  status: string;
  issue_date: string | null;
  valid_until: string | null;
  subtotal: number;
  total: number;
  customers?: { name?: string | null }[] | null;
};

const labels: Record<string, string> = {
  draft: "Brouillon",
  sent: "Envoyé",
  accepted: "Accepté",
  rejected: "Refusé",
  declined: "Refusé",
  cancelled: "Annulé",
  expired: "Expiré",
  converted: "Converti en commande",
};

export function QuoteTracker({ quotes, currency, amountDisplayMode }: {
  quotes: QuoteRow[];
  currency: string;
  amountDisplayMode: "ht" | "ttc" | "both";
}) {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [min, setMin] = useState("");
  const [max, setMax] = useState("");
  const [sort, setSort] = useState("date-desc");
  const fmt = (value: number) => new Intl.NumberFormat("fr-FR", { style: "currency", currency }).format(value);
  const visible = useMemo(() => quotes.filter((quote) => {
    const needle = search.trim().toLocaleLowerCase("fr");
    const date = quote.issue_date || "";
    const amount = Number(quote.total || 0);
    return (!needle || [quote.number, quote.customers?.[0]?.name || ""].some((value) => value.toLocaleLowerCase("fr").includes(needle)))
      && (status === "all" || quote.status === status)
      && (!from || date >= from)
      && (!to || date <= to)
      && (min === "" || amount >= Number(min))
      && (max === "" || amount <= Number(max));
  }).sort((a, b) => {
    if (sort === "date-asc") return String(a.issue_date || "").localeCompare(String(b.issue_date || ""));
    if (sort === "amount-desc") return Number(b.total || 0) - Number(a.total || 0);
    if (sort === "amount-asc") return Number(a.total || 0) - Number(b.total || 0);
    return String(b.issue_date || "").localeCompare(String(a.issue_date || ""));
  }), [quotes, search, status, from, to, min, max, sort]);
  return <section className="card invoice-tracker-panel quote-tracker">
    <div className="invoice-tracker-controls">
      <label className="invoice-tracker-search"><span className="sr-only">Rechercher un devis ou un client</span><input type="search" placeholder="Rechercher un devis ou un client" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
      <label className="field"><span>Statut</span><select value={status} onChange={(event) => setStatus(event.target.value)}><option value="all">Tous les statuts</option>{Object.entries(labels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      <label className="field"><span>Du</span><input type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label>
      <label className="field"><span>Au</span><input type="date" value={to} onChange={(event) => setTo(event.target.value)} /></label>
      <label className="field"><span>Montant min. ({currency})</span><input type="number" min="0" value={min} onChange={(event) => setMin(event.target.value)} /></label>
      <label className="field"><span>Montant max. ({currency})</span><input type="number" min="0" value={max} onChange={(event) => setMax(event.target.value)} /></label>
      <label className="field"><span>Trier par</span><select value={sort} onChange={(event) => setSort(event.target.value)}><option value="date-desc">Date : récent</option><option value="date-asc">Date : ancien</option><option value="amount-desc">Montant : décroissant</option><option value="amount-asc">Montant : croissant</option></select></label>
    </div>
    <div className="tableWrap"><table><thead><tr><th>Numéro</th><th>Client</th><th>Statut</th><th>Date</th><th>Validité</th>{amountDisplayMode !== "ttc" && <th className="right">Total HT</th>}{amountDisplayMode !== "ht" && <th className="right">Total TTC</th>}<th>Action</th></tr></thead><tbody>
      {visible.map((quote) => <tr key={quote.id}><td><strong>{quote.number}</strong></td><td>{quote.customers?.[0]?.name || "Client non renseigné"}</td><td><span className="badge">{labels[quote.status] || quote.status || "Non renseigné"}</span></td><td>{quote.issue_date || "—"}</td><td>{quote.valid_until || "—"}</td>{amountDisplayMode !== "ttc" && <td className="right">{fmt(Number(quote.subtotal || 0))}</td>}{amountDisplayMode !== "ht" && <td className="right">{fmt(Number(quote.total || 0))}</td>}<td><Link href={`/devis/${quote.id}`}>Ouvrir</Link></td></tr>)}
      {!visible.length && <tr><td colSpan={amountDisplayMode === "both" ? 8 : 7}>Aucun devis ne correspond aux critères sélectionnés.</td></tr>}
    </tbody></table></div>
    <p className="muted">{visible.length} devis affiché(s) sur {quotes.length}.</p>
  </section>;
}
