import { DisplayAmount } from "@/components/currency-display-context";
import Link from "next/link";
import { Suspense } from "react";
import { ProgressiveModuleBoundary } from "@/components/progressive-module-boundary";
import { requireOrganization } from "@/lib/current-org";
import { requirePermission, hasPermission } from "@/lib/permissions";
import { EmptyState } from "@/components/empty-state";
import { FormDialog } from "@/components/form-dialog";
import { money } from "@/lib/money";
import {
  createCatalogItem,
  setCatalogItemActive,
  createStockLocation,
  setStockLocationActive,
  setCatalogItemInternalExpenseAccountAction,
} from "@/server/actions/catalog";

const KIND_LABELS: Record<string,string> = {
  merchandise: "Marchandise",
  equipment: "Équipement",
  consumable: "Consommable",
  raw_material: "Matière / composant",
  other: "Autre article",
};

async function ArticlesWorkspace({
  searchParams,
}: {
  searchParams: Promise<{ archive?: string }>;
}) {
  const params = await searchParams;
  const archived = params.archive === "1";
  const ctx = await requireOrganization();
  await requirePermission(ctx, "inventory.view");
  const canManage = await hasPermission(ctx, "inventory.manage");
  const { supabase, organizationId } = ctx;

  const [{ data: items = [] }, { data: locations = [] }, { data: org }, {data:expenseAccounts=[]}] = await Promise.all([
    supabase.from("catalog_items").select("*").eq("organization_id", organizationId)
      .eq("is_active", !archived).order("name"),
    supabase.from("stock_locations").select("id,code,name,location_kind,is_active")
      .eq("organization_id", organizationId).order("name"),
    supabase.from("organizations").select("currency").eq("id", organizationId).single(),
    supabase.from("pcg2005_accounts").select("code,label").eq("kind","expense").order("code"),
  ]);

  const currency = org?.currency || "MGA";
  const itemRows = items ?? [];
  const locationRows = locations ?? [];
  const expenseAccountRows = expenseAccounts ?? [];
  return (
    <>
      <div className="pageHead">
        <div>
          <h1>Articles & stocks</h1>
          <p>Catalogue des biens physiques et quantités issues des mouvements de stock validés.</p>
        </div>
        <div className="actions">
          <Link className="button" href={archived ? "/articles" : "/articles?archive=1"}>
            {archived ? "Voir les articles actifs" : "Voir les articles archivés"}
          </Link>
          {canManage && !archived && (
            <FormDialog title="Nouvel article" buttonLabel="+ Nouvel article">
              <form action={createCatalogItem} className="form">
                <div className="grid2">
                  <div className="field"><label>SKU / Référence interne</label><input name="sku" required maxLength={60}/></div>
                  <div className="field"><label>Nom de l'article</label><input name="name" required minLength={2}/></div>
                </div>
                <div className="field"><label>Description</label><textarea name="description" rows={2}/></div>
                <div className="grid2">
                  <div className="field"><label>Nature</label><select name="item_kind" defaultValue="merchandise"><option value="merchandise">Marchandise</option><option value="equipment">Équipement</option><option value="consumable">Consommable</option><option value="raw_material">Matière / composant</option><option value="other">Autre article</option></select></div>
                  <div className="field"><label>Unité de base</label><input name="base_unit" defaultValue="unité" required/></div>
                </div>
                <div className="field"><label>Suivi du stock</label><select name="tracking_mode" defaultValue="quantity"><option value="quantity">Quantité</option><option value="none">Sans suivi de quantité</option><option value="serial" disabled>Numéro de série (à venir)</option></select></div>
                <div className="grid2">
                  <div className="field"><label>Prix d'achat indicatif</label><input name="default_purchase_price" type="number" min="0" step="0.01" defaultValue="0" required/></div>
                  <div className="field"><label>Prix de vente indicatif</label><input name="default_sale_price" type="number" min="0" step="0.01" defaultValue="0" required/></div>
                </div>
                <div className="field"><label>Taux de taxe indicatif (%)</label><input name="default_tax_rate" type="number" min="0" max="100" step="0.01" defaultValue="0" required/></div>
                <div className="field"><label>Compte de charge pour usage interne / consommation</label><select name="internal_expense_account_code" defaultValue=""><option value="">À définir avant un achat interne</option>{(expenseAccountRows as any[]).map((a:any)=><option key={a.code} value={a.code}>{a.code} · {a.label}</option>)}</select><p className="muted">Ce compte sera utilisé lors de la consommation ou de la sortie interne et doit correspondre au compte de la facture fournisseur rapprochée.</p></div>
                <button className="button primary" type="submit">Créer l'article</button>
              </form>
            </FormDialog>
          )}
          {canManage && !archived && (
            <FormDialog title="Nouvel emplacement" buttonLabel="+ Emplacement">
              <form action={createStockLocation} className="form">
                <div className="field"><label>Code</label><input name="code" required maxLength={40}/></div>
                <div className="field"><label>Nom</label><input name="name" required minLength={2}/></div>
                <div className="field"><label>Type</label><select name="location_kind" defaultValue="warehouse"><option value="warehouse">Entrepôt</option><option value="store">Magasin / point de vente</option><option value="transit">En transit</option><option value="virtual">Emplacement virtuel</option></select></div>
                <button className="button primary" type="submit">Créer l'emplacement</button>
              </form>
            </FormDialog>
          )}
        </div>
      </div>

      <section className="section">
        <div className="pageHead"><div><h2>Catalogue des articles</h2><p>{itemRows.length} article(s) {archived ? "archivé(s)" : "actif(s)"}</p></div></div>
        {!itemRows.length ? (
          <EmptyState title={archived ? "Aucun article archivé" : "Aucun article"} description="Les articles physiques seront enregistrés ici, indépendamment du catalogue des prestations."/>
        ) : (
          <div className="tableWrap"><table>
            <thead><tr><th>Référence</th><th>Article</th><th>Nature</th><th>Suivi</th><th className="right">Prix d'achat indicatif</th><th className="right">Prix de vente indicatif</th><th>Compte charge interne</th>{canManage && <th>Action</th>}</tr></thead>
            <tbody>{itemRows.map((item:any) => (
              <tr key={item.id}>
                <td><code>{item.sku}</code></td>
                <td><strong>{item.name}</strong>{item.description ? <div className="muted">{item.description}</div> : null}</td>
                <td>{KIND_LABELS[item.item_kind] || item.item_kind}</td>
                <td>{item.tracking_mode === "quantity" ? "Quantité" : item.tracking_mode === "serial" ? "Série (à activer)" : "Non suivi"}</td>
                
                <td className="right">{<DisplayAmount amount={Number(item.default_purchase_price)} sourceCurrency={currency} />}</td>
                <td className="right">{<DisplayAmount amount={Number(item.default_sale_price)} sourceCurrency={currency} />}</td><td>{item.item_kind==="equipment"?"Immobilisation":item.internal_expense_account_code||"Non défini"}{canManage&&item.item_kind!=="equipment"&&<FormDialog title="Compte de charge interne de l'article" buttonLabel="Enregistrer"><form action={setCatalogItemInternalExpenseAccountAction} className="actions"><input type="hidden" name="id" value={item.id}/><select name="internal_expense_account_code" defaultValue={item.internal_expense_account_code||""} required><option value="" disabled>Choisir</option>{(expenseAccounts as any[]).map((a:any)=><option key={a.code} value={a.code}>{a.code}</option>)}</select><button className="button small">Enregistrer</button></form></FormDialog>}</td>
                {canManage && <td><FormDialog title="Archiver ou réactiver l'article" buttonLabel={archived ? "Réactiver" : "Archiver"}><form action={setCatalogItemActive}><input type="hidden" name="id" value={item.id}/><input type="hidden" name="is_active" value={archived ? "true" : "false"}/><button className="button small" type="submit">{archived ? "Réactiver" : "Archiver"}</button></form></FormDialog></td>}
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </section>

      <Suspense fallback={<section className="section card" aria-busy="true"><p className="muted" role="status">Chargement des comptages de stock…</p><div className="mg-skeleton" style={{height:120}} /></section>}>
        <StockCountPanel supabase={supabase} organizationId={organizationId} items={itemRows} locations={locationRows} />
      </Suspense>

      <section className="section">
        <div className="pageHead"><div><h2>Emplacements de stock</h2><p>Les mouvements futurs seront rattachés à un emplacement précis.</p></div></div>
        {!locationRows.length ? <EmptyState title="Aucun emplacement" description="Crée un entrepôt ou un point de stockage avant d'enregistrer une réception suivie en quantité."/> : (
          <div className="tableWrap"><table><thead><tr><th>Code</th><th>Nom</th><th>Type</th><th>Statut</th>{canManage && <th>Action</th>}</tr></thead><tbody>
            {locationRows.map((location:any)=><tr key={location.id}><td><code>{location.code}</code></td><td>{location.name}</td><td>{location.location_kind}</td><td>{location.is_active ? "Actif" : "Archivé"}</td>{canManage && <td><FormDialog title="Archiver ou réactiver l'emplacement" buttonLabel={location.is_active ? "Archiver" : "Réactiver"}><form action={setStockLocationActive}><input type="hidden" name="id" value={location.id}/><input type="hidden" name="is_active" value={location.is_active ? "false" : "true"}/><button className="button small" type="submit">{location.is_active ? "Archiver" : "Réactiver"}</button></form></FormDialog></td>}</tr>)}
          </tbody></table></div>
        )}
      </section>
    </>
  );
}



async function StockCountPanel({ supabase, organizationId, items, locations }: {
  supabase: any;
  organizationId: string;
  items: any[];
  locations: any[];
}) {
  const { data, error } = await supabase.from("stock_on_hand")
    .select("item_id,stock_location_id,quantity_on_hand")
    .eq("organization_id", organizationId);
  if (error) throw new Error("Impossible de charger les comptages de stock.");
  const itemById = new Map(items.map((item) => [item.id, item]));
  const locationById = new Map(locations.map((location) => [location.id, location]));
  const rows = data ?? [];
  return (
    <section className="section">
      <div className="pageHead"><div><h2>Comptages de stock</h2><p>Lecture indépendante du catalogue : quantités physiques par article et emplacement.</p></div></div>
      {!rows.length ? <EmptyState title="Aucun comptage disponible" description="Les quantités apparaîtront après les premières réceptions ou opérations de stock validées." /> : (
        <div className="tableWrap"><table>
          <thead><tr><th>Article</th><th>Emplacement</th><th className="right">Quantité physique</th></tr></thead>
          <tbody>{rows.map((row: any) => {
            const item = itemById.get(row.item_id);
            const location = locationById.get(row.stock_location_id);
            return <tr key={row.item_id + ":" + row.stock_location_id}>
              <td>{item?.sku ? <code>{item.sku}</code> : null} {item?.name || row.item_id}</td>
              <td>{location ? location.code + " · " + location.name : row.stock_location_id}</td>
              <td className="right">{Number(row.quantity_on_hand).toLocaleString("fr-FR")} {item?.base_unit || ""}</td>
            </tr>;
          })}</tbody>
        </table></div>
      )}
    </section>
  );
}

export default function ArticlesPage(props: any) {
  return <ProgressiveModuleBoundary title="Articles" description="Catalogue des articles et emplacements."><ArticlesWorkspace {...props} /></ProgressiveModuleBoundary>;
}
