import { DisplayAmount } from "@/components/currency-display-context";
import { FormDialog } from "@/components/form-dialog";
import { ProgressiveModuleBoundary } from "@/components/progressive-module-boundary";
import { requirePermission } from "@/lib/permissions";
import { getEmailTemplate, renderEmailTemplate } from "@/lib/magnibox/templates";
import { notFound, redirect } from "next/navigation";
import { requireOrganization } from "@/lib/current-org";
import { money } from "@/lib/money";
import { acceptQuote, addQuoteLine, duplicateQuoteAction } from "@/server/actions/core";
import { cancelQuoteAction, quoteToOrderAction } from "@/server/actions/commercial";
import { DocumentActions } from "@/components/document-actions";
import { canDocumentAction } from "@/lib/document-permissions";

async function QuoteDetailWorkspace({params}:{params:Promise<{id:string}>}) {
 const {id}=await params;const ctx=await requireOrganization();await requirePermission(ctx,"sales.view");const canPrint=await canDocumentAction(ctx,"documents.print","quote");const {supabase,organizationId}=ctx;
 const [{data:q},{data:lines=[]},{data:org},{data:services=[]},{data:settings},{data:template}]=await Promise.all([
  supabase.from("quotes").select("*,customers(name,email)").eq("organization_id",organizationId).eq("id",id).maybeSingle(),
  supabase.from("quote_lines").select("*").eq("organization_id",organizationId).eq("quote_id",id).order("sort_order"),
  supabase.from("organizations").select("currency").eq("id",organizationId).single(),
  supabase.from("services").select("id,name").eq("organization_id",organizationId).eq("is_active",true).order("name"),
  supabase.from("company_settings").select("amount_display_mode").eq("organization_id",organizationId).maybeSingle(),
  supabase.from("document_templates").select("configuration").eq("organization_id",organizationId).eq("document_type","quote").eq("is_default",true).limit(1).maybeSingle()
 ]);
 if(!q)notFound();const amountDisplayMode=(q.commercial_pricing_snapshot as any)?.amount_display_mode??(q.status==="draft"?settings?.amount_display_mode:undefined)??(template?.configuration as any)?.amountDisplayMode??"both";const lineRows=lines??[];const serviceRows=services??[];const mailTemplate=await getEmailTemplate(supabase,organizationId,"quote_send");const mailData={client:q.customers?.name||"Client",numero:q.number};const mailSubject=renderEmailTemplate(mailTemplate.subject,mailData);const mailBody=renderEmailTemplate(mailTemplate.body,mailData);
 const accept=async()=>{"use server";await acceptQuote(id)};

 const duplicate=async()=>{"use server";const newId=await duplicateQuoteAction(id);redirect(`/devis/${newId}`)};
 const cancellable=["draft","sent","negotiating"].includes(q.status);
 const canAccept=["sent","negotiating"].includes(q.status);
 return <><div className="pageHead"><div><h1>{q.number}</h1><p>{q.customers?.name} · <span className="badge">{q.status}</span></p></div><DocumentActions pdfUrl={`/api/documents/quote/${id}/pdf`} documentType="quote" documentId={id} email={q.customers?.email} subject={mailSubject} body={mailBody} canPrint={canPrint}/></div>
 <div className="tableWrap"><table><thead><tr><th>Prestation</th><th className="right">Qté</th><th className="right">PU</th><th className="right">Remise</th><th className="right">Taxe</th><th className="right">Total</th></tr></thead><tbody>{lineRows.map((l:any)=><tr key={l.id}><td>{l.description}</td><td className="right">{l.quantity}</td><td className="right">{<DisplayAmount amount={l.unit_price} sourceCurrency={org?.currency||"MGA"} />}</td><td className="right">{l.discount_pct}%</td><td className="right">{l.tax_rate}%</td><td className="right">{<DisplayAmount amount={l.line_total} sourceCurrency={org?.currency||"MGA"} />}</td></tr>)}</tbody></table></div>
 <div className="grid2 section"><div className="card"><h2>Totaux</h2>{amountDisplayMode!=="ttc"&&<div className="row" style={{justifyContent:"space-between"}}><span>Total HT</span><strong>{<DisplayAmount amount={q.subtotal} sourceCurrency={org?.currency||"MGA"} />}</strong></div>}{amountDisplayMode==="both"&&<div className="row" style={{justifyContent:"space-between"}}><span>Taxes</span><strong>{<DisplayAmount amount={q.tax_total} sourceCurrency={org?.currency||"MGA"} />}</strong></div>}{amountDisplayMode!=="ht"&&<div className="row" style={{justifyContent:"space-between"}}><span>Total TTC</span><strong className="metric">{<DisplayAmount amount={q.total} sourceCurrency={org?.currency||"MGA"} />}</strong></div>}<div className="actions">{canAccept&&<FormDialog title="Accepter le devis" buttonLabel="Accepter le devis"><form action={accept}><button className="button">Accepter le devis</button></form></FormDialog>}{q.status==="accepted"&&<FormDialog title="Convertir le devis en commande" buttonLabel="Créer la commande"><form action={quoteToOrderAction}><input type="hidden" name="quote_id" value={id}/><button className="button primary">Créer la commande</button></form></FormDialog>}<FormDialog title="Dupliquer le devis" buttonLabel="Dupliquer le devis"><form action={duplicate}><button className="button">Dupliquer</button></form></FormDialog></div>{cancellable&&<FormDialog title="Annuler le devis" buttonLabel="Annuler le devis"><form action={cancelQuoteAction} className="form" style={{marginTop:16}}><input type="hidden" name="quote_id" value={id}/><div className="field"><label>Motif d'annulation</label><input name="reason" minLength={3} required/></div><button className="button">Annuler le devis</button></form></FormDialog>}</div>
 {cancellable&&<div className="card"><h2>Ajouter une prestation</h2><FormDialog title="Ajouter une ligne au devis" buttonLabel="Ajouter la ligne"><form action={addQuoteLine} className="form"><input type="hidden" name="quote_id" value={id}/><div className="field"><label>Prestation</label><select name="service_id" required><option value="">Sélectionner</option>{serviceRows.map((s:any)=><option key={s.id} value={s.id}>{s.name}</option>)}</select></div><div className="grid2"><div className="field"><label>Quantité</label><input name="quantity" type="number" min="0.01" step="0.01" defaultValue="1" required/></div><div className="field"><label>Remise (%)</label><input name="discount_pct" type="number" min="0" max="100" step="0.01" defaultValue="0" required/></div></div><button className="button primary">Ajouter</button></form></FormDialog></div>}</div></>;
}


export default function QuoteDetailPage(props: any) { return <ProgressiveModuleBoundary title="Devis" description="Chargement progressif de cette vue."><QuoteDetailWorkspace {...props} /></ProgressiveModuleBoundary>; }
