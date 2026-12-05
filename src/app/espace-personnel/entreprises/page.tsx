import Link from "next/link";
import { requireUser } from "@/lib/current-org";
import { selectOrganizationAction } from "@/server/actions/organization";
import { PersonalSpaceDetail } from "@/components/personal-space-detail";
import { PendingSubmitButton } from "@/components/pending-submit-button";

export default async function PersonalCompaniesPage() {
  const { supabase, user } = await requireUser();
  const { data: memberships, error } = await supabase.from("organization_members").select("organization_id,role,status,created_at")
    .eq("user_id", user.id).eq("status", "active").order("created_at", { ascending: true });
  if (error) throw new Error("Impossible de charger tes entreprises.");
  const ids = (memberships || []).map(item => item.organization_id);
  const [organizationsResult, brandingResult] = await Promise.all([
    ids.length ? supabase.from("organizations").select("id,name,currency").in("id", ids) : Promise.resolve({ data: [], error: null }),
    ids.length ? (supabase as any).from("company_settings_member_view").select("organization_id,trade_name,logo_url,logo_storage_path").in("organization_id", ids) : Promise.resolve({ data: [], error: null }),
  ]);
  if (organizationsResult.error || brandingResult.error) throw new Error("Impossible de charger les informations des entreprises.");
  const organizations = new Map((organizationsResult.data || []).map(item => [item.id, item]));
  type CompanyBranding = { organization_id: string; trade_name: string | null; logo_url: string | null; logo_storage_path: string | null };
  const brandingRows = (brandingResult.data || []) as CompanyBranding[];
  const branding = new Map<string, CompanyBranding>(brandingRows.map(item => [item.organization_id, item]));
  const cards = await Promise.all((memberships || []).map(async membership => {
    const company = organizations.get(membership.organization_id), visual = branding.get(membership.organization_id);
    let logoUrl = visual?.logo_url || null;
    if (visual?.logo_storage_path) {
      const { data } = await supabase.storage.from("organization-branding").createSignedUrl(visual.logo_storage_path, 3600);
      logoUrl = data?.signedUrl || logoUrl;
    }
    if (logoUrl && !/^https:\/\//i.test(logoUrl)) logoUrl = null;
    return { id: membership.organization_id, name: company?.name || "Entreprise", tradeName: visual?.trade_name || null, logoUrl,
      currency: company?.currency || "MGA", role: membership.role };
  }));
  return <PersonalSpaceDetail title="Mes entreprises" description="Entreprises auxquelles ton compte dispose d'un accès actif.">
    <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}><Link href="/creer-entreprise" className="button primary">+ Créer une entreprise</Link><Link href="/choisir-organisation" className="button">Organisations et accès</Link></div>
    {!cards.length ? <section className="card section"><p><strong>Aucune entreprise pour le moment.</strong></p><p className="muted">Tu peux créer ton premier espace professionnel ou consulter tes invitations.</p><Link href="/espace-personnel/invitations" className="button">Consulter mes invitations</Link></section> :
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,280px),1fr))", gap: 12, marginTop: 16 }}>
        {cards.map(company => <article key={company.id} className="card section">
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            {company.logoUrl ? <img src={company.logoUrl} alt={"Logo " + company.name} style={{ width: 44, height: 44, borderRadius: 12, objectFit: "contain", background: "var(--surface-muted)", padding: 4 }} /> :
              <div aria-hidden="true" style={{ width: 44, height: 44, borderRadius: 12, display: "grid", placeItems: "center", fontWeight: 700, background: "var(--surface-muted)" }}>{company.name.slice(0, 2).toUpperCase()}</div>}
            <div><h2>{company.name}</h2>{company.tradeName ? <small className="muted">{company.tradeName} · </small> : null}<small className="muted">{company.currency}</small></div>
          </div>
          <p><span className="badge">{company.role === "owner" ? "Accès propriétaire" : "Accès membre"}</span> <span className="badge">Rôle : {company.role}</span></p>
          <form action={selectOrganizationAction}><input type="hidden" name="organization_id" value={company.id} />
            <label>Mot de passe MAGNISA<input name="password" type="password" autoComplete="current-password" required /></label>
            <PendingSubmitButton className="button primary" pendingLabel="Ouverture en cours…" style={{ width: "100%" }}>Ouvrir cette entreprise</PendingSubmitButton>
          </form>
        </article>)}
      </div>}
  </PersonalSpaceDetail>;
}
