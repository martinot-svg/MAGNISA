import { requirePermission } from "@/lib/permissions";
import { ProgressiveModuleBoundary } from "@/components/progressive-module-boundary";
import { requireOrganization } from "@/lib/current-org";
import { QuoteBuilder } from "@/components/quote-builder";
import { createQuoteDraft } from "@/server/actions/commercial";
import { FormDialog } from "@/components/form-dialog";
async function NewQuoteWorkspace({searchParams}:{searchParams:Promise<{customer_id?:string}>}) {
 const params=await searchParams;
 const ctx=await requireOrganization();await requirePermission(ctx,"sales.view");const {supabase,organizationId}=ctx;
 const [{data:customers=[]},{data:services=[]},{data:pricingRows,error:pricingError}]=await Promise.all([
  supabase.from("customers").select("id,name").eq("organization_id",organizationId).eq("is_active",true).order("name"),
  supabase.from("services").select("id,name,unit_price,tax_rate,unit").eq("organization_id",organizationId).eq("is_active",true).order("name"),
  supabase.rpc("get_commercial_pricing_settings",{p_org:organizationId})
 ]);
 const pricing=Array.isArray(pricingRows)?pricingRows[0]:pricingRows;
 const priceEntryMode=!pricingError&&(pricing?.price_entry_mode==="ht"||pricing?.price_entry_mode==="ttc")?pricing.price_entry_mode:null;
 const customerRows=customers??[];const serviceRows=services??[];
 const selectedCustomerId=customerRows.some((customer:any)=>customer.id===params.customer_id)?params.customer_id||"":"";
 const validUntil=new Date(Date.now()+30*86400000).toISOString().slice(0,10);
 return <><div className="pageHead"><div><h1>Nouveau devis</h1><p>Ajoute plusieurs prestations, ajuste les prix et vérifie les totaux avant la création.</p></div></div><FormDialog title="Créer un devis" buttonLabel="Ouvrir le formulaire de devis"><QuoteBuilder services={serviceRows} customers={customerRows} initialCustomerId={selectedCustomerId} validUntil={validUntil} priceEntryMode={priceEntryMode} action={createQuoteDraft}/></FormDialog></>;
}


export default function NewQuotePage(props: any) { return <ProgressiveModuleBoundary title="Devis Nouveau" description="Chargement progressif de cette vue."><NewQuoteWorkspace {...props} /></ProgressiveModuleBoundary>; }
