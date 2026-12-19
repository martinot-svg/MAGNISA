import { FormDialog } from "@/components/form-dialog";
import { ProgressiveModuleBoundary } from "@/components/progressive-module-boundary";
import {assertDocumentAction} from "@/lib/document-permissions";
import Link from "next/link";
import {requirePermission} from "@/lib/permissions";
import {revalidatePath} from "next/cache";
import {requireOrganization} from "@/lib/current-org";
import {resolveOrganizationLogoUrl} from "@/lib/storage/organization-logo";

async function saveTemplate(fd:FormData){
 "use server";
 const {supabase,organizationId,role}=await requireOrganization();
 if(!["owner","admin"].includes(role))throw new Error("Accès administrateur requis.");
 const document_type=String(fd.get("document_type"));
 if(!["quote","invoice","payslip","report"].includes(document_type))throw new Error("Type de document invalide.");
 await assertDocumentAction({supabase,organizationId,role},"templates.edit_shared",document_type as "quote"|"invoice"|"payslip"|"report");
 const color=String(fd.get("primary_color")||"#0156F5"),secondary=String(fd.get("secondary_color")||"#9021F8"),family=String(fd.get("font_family")||"Helvetica");
 if(!/^#[0-9a-fA-F]{6}$/.test(color)||!/^#[0-9a-fA-F]{6}$/.test(secondary)||!["Helvetica","Times-Roman","Courier"].includes(family))throw new Error("Style PDF invalide.");
 const {data:existingTemplate,error:existingTemplateError}=await supabase.from("document_templates").select("configuration").eq("organization_id",organizationId).eq("document_type",document_type).eq("name","Défaut").maybeSingle();
 if(existingTemplateError)throw new Error(existingTemplateError.message);
 const legacyMode=(existingTemplate?.configuration as any)?.amountDisplayMode;
 const configuration={
  primaryColor:color,secondaryColor:secondary,fontFamily:family,
  headerText:String(fd.get("header_text")||""),footerText:String(fd.get("footer_text")||""),
  amountWordsPrefix:document_type==="invoice"?"Arrêtée à la somme de :":document_type==="payslip"?"Arrêté à la somme de :":String(fd.get("amount_words_prefix")||""),
  showTaxId:fd.get("show_tax_id")==="on",showStatId:fd.get("show_stat_id")==="on",
  showRegistryId:fd.get("show_registry_id")==="on",showBankDetails:fd.get("show_bank_details")==="on",
  showSlogan:fd.get("show_slogan")==="on",showLogo:fd.get("show_logo")==="on",
  showAmountInWords:["invoice","payslip"].includes(document_type)||fd.get("show_amount_words")==="on",showTaxColumn:fd.get("show_tax_column")==="on",
  ...(["quote","invoice"].includes(document_type)&&(["ht","ttc","both","none"].some(mode=>mode===legacyMode))?{amountDisplayMode:legacyMode}:{}),
  selectedPresetId:String(fd.get("selected_preset_id")||"")||undefined
 };
 const {error}=await supabase.from("document_templates").upsert({organization_id:organizationId,document_type,name:"Défaut",is_default:true,configuration},{onConflict:"organization_id,document_type,name"});
 if(error)throw new Error(error.message);
 revalidatePath("/modeles-documents");revalidatePath("/bibliotheque-documents");
}
async function TemplatesWorkspace() {
 const ctx=await requireOrganization();await requirePermission(ctx,"settings.manage");
 const {supabase,organizationId}=ctx;
 const [{data=[]},{data:settings},{data:pricingRows,error:pricingError}]=await Promise.all([
  supabase.from("document_templates").select("*").eq("organization_id",organizationId).eq("is_default",true),
  supabase.from("company_settings_member_view").select("*").eq("organization_id",organizationId).maybeSingle(),
  supabase.rpc("get_commercial_pricing_settings",{p_org:organizationId})
 ]);
 const pricing=Array.isArray(pricingRows)?pricingRows[0]:pricingRows;
 const companyDisplayMode=!pricingError&&(pricing?.amount_display_mode==="ht"||pricing?.amount_display_mode==="ttc"||pricing?.amount_display_mode==="both")?pricing.amount_display_mode:null;
 const logoUrl=await resolveOrganizationLogoUrl(supabase,settings||{});
 const map=new Map((data ?? []).map((x:any)=>[x.document_type,x]));
 return <><div className="pageHead"><div><p className="eyebrow">Documents</p><h1>Modèles de documents</h1><Link href="/modeles-documents/historique" className="button">Historique et versions</Link><p>Modèles pour devis, factures, bulletins et rapports. Le mode d’affichage HT/TTC est centralisé au niveau de l’entreprise.</p></div></div>
 <div className="grid2">{(["quote","invoice","payslip","report"] as const).map(type=>{
  const cfg=(map.get(type) as any)?.configuration||{},commercial=type==="quote"||type==="invoice";
  const title=type==="quote"?"Devis":type==="invoice"?"Facture":type==="payslip"?"Bulletin de paie":"Rapport de gestion";
  const defaultPrefix=type==="quote"?"Arrêté le présent devis à la somme de :":type==="invoice"?"Arrêtée à la somme de :":type==="payslip"?"Arrêté à la somme de :":"";
  const mode=companyDisplayMode||cfg.amountDisplayMode||"both";
  return <div className="card" key={type}><h2>{title}</h2><FormDialog title="Enregistrer un modèle documentaire" buttonLabel="Enregistrer le modèle"><form action={saveTemplate} className="form">
   <input type="hidden" name="document_type" value={type}/><input type="hidden" name="selected_preset_id" value={cfg.selectedPresetId||""}/>
   <div className="grid2"><div className="field"><label>Couleur principale</label><input name="primary_color" type="color" defaultValue={cfg.primaryColor||settings?.primary_color||"#0156F5"}/></div><div className="field"><label>Couleur secondaire</label><input name="secondary_color" type="color" defaultValue={cfg.secondaryColor||settings?.secondary_color||"#9021F8"}/></div></div>
   <div className="field"><label>Police PDF</label><select name="font_family" defaultValue={cfg.fontFamily||"Helvetica"}><option>Helvetica</option><option>Times-Roman</option><option>Courier</option></select></div>
   {commercial&&<div className="field"><label>Affichage des montants</label><p className="muted">{mode==="both"?"HT et TTC":mode==="ht"?"HT uniquement":mode==="ttc"?"TTC uniquement":"Masquage historique"} — réglage défini au niveau de l’entreprise.</p><Link href="/parametres">Modifier le mode HT/TTC dans les paramètres</Link></div>}
   <div className="field"><label>Texte d'en-tête</label><input name="header_text" defaultValue={cfg.headerText||""}/></div>
   {type==="quote"&&<div className="field"><label>Formulation du montant en lettres</label><input name="amount_words_prefix" defaultValue={cfg.amountWordsPrefix||defaultPrefix}/></div>}{(type==="invoice"||type==="payslip")&&<p className="muted">Mention du montant en lettres obligatoire : {defaultPrefix} [montant et unité monétaire en gras].</p>}
   <div className="field"><label>Pied de page</label><textarea name="footer_text" defaultValue={cfg.footerText||""}/></div>
   {[["show_logo","Afficher le logo",cfg.showLogo!==false],["show_slogan","Afficher le slogan",cfg.showSlogan!==false],["show_tax_id","Afficher le NIF",cfg.showTaxId!==false],["show_stat_id","Afficher le STAT",cfg.showStatId!==false],["show_registry_id","Afficher le RCS",cfg.showRegistryId!==false],["show_bank_details","Afficher les coordonnées bancaires",cfg.showBankDetails!==false],["show_amount_words","Afficher le montant en lettres",cfg.showAmountInWords!==false],["show_tax_column","Afficher la colonne taxe",cfg.showTaxColumn!==false]].filter(([name]:any)=>name!=="show_amount_words"||!["invoice","payslip"].includes(type)).map(([name,label,checked]:any)=><label key={name} style={{display:"flex",gap:9,alignItems:"center"}}><input style={{width:"auto"}} type="checkbox" name={name} defaultChecked={checked}/>{label}</label>)}
   <button className="button primary">Enregistrer le modèle</button>
  </form></FormDialog>
  <div className="documentPreview" style={{marginTop:20,"--preview-color":cfg.primaryColor||settings?.primary_color||"#0156F5"} as any}><div className="paper"><div className="paperHeader"><div className="paperBrand">{logoUrl?<img src={logoUrl} alt="Logo de l’entreprise" style={{display:"block",width:120,height:48,objectFit:"contain",objectPosition:"left center",marginBottom:4}}/>:<strong>{settings?.trade_name||settings?.legal_name||"Votre entreprise"}</strong>}<small>{settings?.slogan||"Votre slogan"}</small><small>{settings?.address||"Adresse de l'entreprise"}</small></div><div style={{textAlign:"right"}}><strong>{title.toUpperCase()}</strong><div style={{fontSize:8,marginTop:4}}>Aperçu du modèle</div></div></div>
  <div className="paperTable"><div><strong>Prestation</strong><strong>Qté</strong>{mode!=="none"&&<strong>{mode==="ht"?"Montant HT":mode==="ttc"?"Montant TTC":"HT / TTC"}</strong>}</div><div><span>Exemple de ligne</span><span>1</span>{mode!=="none"&&<span>{mode==="ht"?"100 000 Ar HT":mode==="ttc"?"120 000 Ar TTC":"100 000 / 120 000 Ar"}</span>}</div></div>
  {mode!=="none"&&<div className="paperTotals">{(mode==="ht"||mode==="both")&&<span>Total HT : 100 000 Ar</span>}{mode==="both"&&<span>TVA : 20 000 Ar</span>}{(mode==="ttc"||mode==="both")&&<strong>Total TTC : 120 000 Ar</strong>}</div>}
  <div className="paperFooter">{cfg.footerText||settings?.legal_mentions||"Mentions et informations de votre entreprise"}</div></div></div></div>;
 })}</div></>;
}


export default function TemplatesPage(props: any) { return <ProgressiveModuleBoundary title="Modeles Documents" description="Chargement progressif de l’espace Modeles Documents."><TemplatesWorkspace {...props} /></ProgressiveModuleBoundary>; }
