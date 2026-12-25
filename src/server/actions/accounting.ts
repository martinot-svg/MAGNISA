"use server";

import { revalidatePath } from "next/cache";
import { requireOrganization } from "@/lib/current-org";
import { assertPermission } from "@/lib/permissions";
import { assertExpenseNature, assertFeeBearer, customerPaymentInputSchema, expenseInputSchema, supplierPaymentInputSchema } from "@/server/accounting-validation";

export async function updateCustomerPaymentRemitterFromPayments(formData: FormData) {
 const ctx=await requireOrganization();
 await assertPermission(ctx,"payments.record");
 const paymentId=String(formData.get("payment_id")||"").trim();
 const remitter=String(formData.get("remitter_name")||"").trim();
 const remitterCin=String(formData.get("remitter_cin")||"").trim();
 if(remitterCin.length>40) throw new Error("Le numéro CIN ne peut pas dépasser 40 caractères.");
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(paymentId)) throw new Error("Paiement invalide.");
 if(!remitter||remitter.length>120) throw new Error("Le nom du remettant est obligatoire (120 caractères maximum).");
 const {data:receipt,error:receiptError}=await ctx.supabase.from("customer_payment_receipts").select("id").eq("organization_id",ctx.organizationId).eq("payment_id",paymentId).maybeSingle();
 if(receiptError) throw new Error(receiptError.message);
 if(!receipt) throw new Error("Aucun reçu officiel n’est associé à ce paiement.");
 const {data,error}=await ctx.supabase.rpc("update_customer_payment_receipt_identity_v1",{p_org:ctx.organizationId,p_receipt:receipt.id,p_remitter:remitter,p_remitter_cin:remitterCin||null});
 if(error) throw new Error(error.message);
 if(!data) throw new Error("La correction du remettant n’a pas pu être confirmée.");
 for(const path of ["/paiements","/recus"]) revalidatePath(path);
}
export async function createExpenseV2(formData: FormData) {
 const ctx=await requireOrganization(); await assertPermission(ctx,"expenses.record"); const p=expenseInputSchema.safeParse(Object.fromEntries(formData)); if(!p.success)throw new Error("Vérifie les informations de la dépense."); assertFeeBearer(p.data.fee_bearer,p.data.fee_amount,p.data.fee_company_amount,p.data.fee_client_amount); assertExpenseNature(p.data.expense_nature,p.data.useful_life_months);
 const {error}=await ctx.supabase.rpc("lot1_record_expense_v2_idempotent",{p_org:ctx.organizationId,p_description:p.data.description,p_amount:p.data.amount,p_date:p.data.expense_date,p_account:p.data.financial_account_id,p_category:p.data.category,p_request_key:p.data.idempotency_key,p_expense_nature:p.data.expense_nature,p_supplier_id:p.data.supplier_id||null,p_document_reference:p.data.document_reference||null,p_useful_life_months:p.data.useful_life_months||null,p_fee_amount:p.data.fee_amount,p_fee_company_amount:p.data.fee_company_amount,p_fee_client_amount:p.data.fee_client_amount,p_fee_bearer:p.data.fee_bearer}); if(error)throw new Error(error.message); for(const path of ["/depenses","/comptabilite","/tresorerie","/immobilisations","/dashboard"])revalidatePath(path);
}
export async function paySupplierV2(formData: FormData) {
 const ctx=await requireOrganization(); await assertPermission(ctx,"suppliers.manage"); const p=supplierPaymentInputSchema.safeParse(Object.fromEntries(formData)); if(!p.success)throw new Error("Vérifie les informations du règlement fournisseur."); assertFeeBearer(p.data.fee_bearer,p.data.fee_amount,p.data.fee_company_amount,p.data.fee_client_amount);
 const {error}=await ctx.supabase.rpc("lot2_record_supplier_payment_v2_idempotent",{p_org:ctx.organizationId,p_supplier_invoice:p.data.supplier_invoice_id,p_request_key:p.data.idempotency_key,p_account:p.data.financial_account_id,p_amount:p.data.amount,p_method:p.data.method,p_date:p.data.payment_date,p_reference:p.data.reference||null,p_fee_amount:p.data.fee_amount,p_fee_company_amount:p.data.fee_company_amount,p_fee_client_amount:p.data.fee_client_amount,p_fee_bearer:p.data.fee_bearer}); if(error)throw new Error(error.message); for(const path of ["/fournisseurs","/dettes","/tresorerie","/comptabilite","/dashboard"])revalidatePath(path);
}
export async function recordCustomerPaymentV2(formData: FormData) {
 const ctx=await requireOrganization(); await assertPermission(ctx,"payments.record"); const p=customerPaymentInputSchema.safeParse(Object.fromEntries(formData)); if(!p.success)throw new Error("Paiement invalide.");
 const isMobile=p.data.method==="mobile_money"; const operator=p.data.mobile_operator; const option=p.data.mobile_money_fee_option; const fee=(option==="client_reimbursed"||option==="company_pays")?Number(p.data.mobile_money_fee_amount||0):0;
 if(isMobile){if(!operator||!option)throw new Error("Sélectionne l’opérateur et la prise en charge des frais Mobile Money.");if((option==="client_reimbursed"||option==="company_pays")&&(!Number.isInteger(fee)||fee<=0))throw new Error("Indique le montant entier des frais réellement constatés sur le justificatif.");}
 if(!isMobile&&(operator||option||p.data.mobile_money_fee_amount))throw new Error("Les informations Mobile Money ne sont valables qu’avec le mode Mobile Money.");
 if(isMobile){
  const {data:wallet,error:walletError}=await ctx.supabase.from("financial_accounts").select("id,name,type,is_active,details,mvola_account_category").eq("organization_id",ctx.organizationId).eq("id",p.data.financial_account_id).maybeSingle(); if(walletError)throw new Error(walletError.message); if(!wallet||!wallet.is_active||wallet.type!=="mobile_money")throw new Error("Sélectionne un compte Mobile Money actif.");
  const category=wallet.mvola_account_category||(wallet.details&&typeof wallet.details==="object"?(wallet.details as Record<string,unknown>).account_type:null); if(!["personal","business","merchant"].includes(String(category??"")))throw new Error("La catégorie du compte Mobile Money doit être renseignée avant l’enregistrement.");
  const selected=wallet.name.trim().toLowerCase(); const matches=operator==="mvola"?selected.includes("mvola"):operator==="orange_money"?selected.includes("orange"):selected.includes("airtel"); if(!matches)throw new Error("Le compte sélectionné ne correspond pas à l’opérateur Mobile Money choisi.");
 }
 const remitter=String(formData.get("remitter_name")||"").trim(); if(!remitter||remitter.length>120)throw new Error("Le nom du remettant est obligatoire (120 caractères maximum).");
 const remitterCin=String(formData.get("remitter_cin")||"").trim(); if(remitterCin.length>40)throw new Error("Le numéro CIN ne peut pas dépasser 40 caractères.");
 const bankClientAccount=String(formData.get("client_bank_account")||"").trim();
 const bankReference=String(formData.get("bank_reference")||"").trim();
 const mobileSender=String(formData.get("mobile_sender")||"").trim();
 const mobileDestination=String(formData.get("mobile_destination")||"").trim();
 let companyBankAccountLabel="";
 if(p.data.method==="bank_transfer"){
  if(!bankClientAccount||!bankReference)throw new Error("Le compte bancaire du client et la référence bancaire sont obligatoires.");
  const {data:companyAccount,error:companyAccountError}=await ctx.supabase.from("financial_accounts").select("id,name,type,is_active,details").eq("organization_id",ctx.organizationId).eq("id",p.data.financial_account_id).maybeSingle();
  if(companyAccountError||!companyAccount||!companyAccount.is_active||companyAccount.type!=="bank")throw new Error("Le compte bancaire de l’entreprise est invalide.");
  const details=companyAccount.details&&typeof companyAccount.details==="object"?companyAccount.details as Record<string,unknown>:{};
  companyBankAccountLabel=[companyAccount.name,details.bank,details.account_number].filter(Boolean).join(" · ");
 }
 if(p.data.method==="mobile_money"&&(!mobileSender||!mobileDestination))throw new Error("Les numéros de l’expéditeur et du destinataire Mobile Money sont obligatoires.");
 const paymentDetails:Record<string,string> = p.data.method==="mobile_money"
   ? { mobile_operator:operator || "", mobile_sender:mobileSender, mobile_destination:mobileDestination }
   : p.data.method==="bank_transfer"
     ? { client_bank_account:bankClientAccount, company_bank_account_id:p.data.financial_account_id, company_bank_account:companyBankAccountLabel, bank_reference:bankReference }
     : p.data.method==="cheque"
       ? { cheque_number:String(formData.get("cheque_number")||"").trim(), cheque_bank:String(formData.get("cheque_bank")||"").trim() }
       : p.data.method==="card"
         ? { card_reference:String(formData.get("card_reference")||"").trim(), card_last4:String(formData.get("card_last4")||"").trim() }
         : { other_payment_details:String(formData.get("other_payment_details")||"").trim() };
 paymentDetails.remitter_cin=remitterCin;
 const paymentReference=p.data.method==="bank_transfer"?bankReference:(p.data.reference||null);
 const {data:receiptResult,error}=await ctx.supabase.rpc("record_customer_payment_with_receipt_v1",{p_org:ctx.organizationId,p_invoice:p.data.invoice_id,p_account:p.data.financial_account_id,p_amount:p.data.amount,p_paid_at:p.data.paid_at,p_method:p.data.method,p_reference:paymentReference,p_request_key:p.data.idempotency_key,p_mobile_operator:operator||null,p_fee_amount:fee,p_fee_bearer:option==="company_pays"?"company":option==="client_reimbursed"?"client_reimbursed":option==="client_direct"?"client_direct":"none",p_remitter:remitter,p_payment_details:paymentDetails}); if(error)throw new Error(error.message);
 if(!receiptResult)throw new Error("Le paiement a été enregistré sans confirmation du reçu officiel.");
 for(const path of ["/factures","/paiements","/recus","/tresorerie","/comptabilite","/dashboard"])revalidatePath(path);
}

export async function registerCustomerPaymentRefund(formData: FormData) {
 const ctx=await requireOrganization();
 await assertPermission(ctx,"payments.record");
 const paymentId=String(formData.get("payment_id")||"").trim();
 const amountText=String(formData.get("amount")||"").trim();
 const amount=Number(amountText);
 const method=String(formData.get("refund_method")||"");
 const reference=String(formData.get("refund_reference")||"").trim();
 const reason=String(formData.get("reason")||"").trim();
 const requestKey=String(formData.get("request_key")||"").trim();
 const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
 if(!uuid.test(paymentId)||!uuid.test(requestKey)||!/^\\d+(?:\\.\\d{1,2})?$/.test(amountText)||!Number.isFinite(amount)||amount<=0
   ||!["bank_transfer","cash","mobile_money","cheque","card","other"].includes(method)
   ||!reference||reference.length>120||reason.length<3||reason.length>500) {
  throw new Error("Vérifie le montant, le mode, la référence et le motif du remboursement.");
 }
 const {data,error}=await ctx.supabase.rpc("register_customer_payment_refund_v1",{
  p_org:ctx.organizationId,p_payment_id:paymentId,p_amount:amountText,p_refund_method:method,
  p_refund_reference:reference,p_reason:reason,p_request_key:requestKey
 });
 if(error)throw new Error("Enregistrement de la demande impossible : "+error.message);
 for(const path of ["/paiements","/factures","/tresorerie"])revalidatePath(path);
 return data;
}

export async function executeCustomerPaymentRefund(formData: FormData) {
 const ctx=await requireOrganization();
 await assertPermission(ctx,"treasury.transfer");
 const refundId=String(formData.get("refund_id")||"").trim();
 const accountId=String(formData.get("financial_account_id")||"").trim();
 const refundDate=String(formData.get("refund_date")||"").trim();
 const proof=String(formData.get("proof_reference")||"").trim();
 const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
 if(!uuid.test(refundId)||!uuid.test(accountId)||!/^\d{4}-\d{2}-\d{2}$/.test(refundDate)||!proof||proof.length>240)
  throw new Error("Compte, date et référence du justificatif obligatoires pour exécuter le remboursement.");
 const {data,error}=await ctx.supabase.rpc("execute_customer_payment_refund_v1",{
  p_org:ctx.organizationId,p_refund_id:refundId,p_financial_account_id:accountId,
  p_refund_date:refundDate,p_proof_reference:proof
 });
 if(error)throw new Error("Exécution du remboursement impossible : "+error.message);
 for(const path of ["/paiements","/factures","/tresorerie","/comptabilite","/dashboard"])revalidatePath(path);
 return data;
}

export async function cancelCustomerPaymentRefund(formData: FormData) {
 const ctx=await requireOrganization();
 await assertPermission(ctx,"payments.record");
 const refundId=String(formData.get("refund_id")||"").trim();
 const reason=String(formData.get("reason")||"").trim();
 const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
 if(!uuid.test(refundId)||reason.length<3||reason.length>500)
  throw new Error("Motif d'annulation invalide.");
 const {data,error}=await ctx.supabase.rpc("cancel_customer_payment_refund_v1",{
  p_org:ctx.organizationId,p_refund_id:refundId,p_reason:reason
 });
 if(error)throw new Error("Annulation de la demande impossible : "+error.message);
 revalidatePath("/paiements");
 return data;
}

export async function failCustomerPaymentRefund(formData: FormData) {
 const ctx=await requireOrganization();
 await assertPermission(ctx,"treasury.transfer");
 const refundId=String(formData.get("refund_id")||"").trim();
 const reason=String(formData.get("failure_reason")||"").trim();
 const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
 if(!uuid.test(refundId)||reason.length<3||reason.length>500)
  throw new Error("Le motif de l'échec du remboursement est obligatoire.");
 const {data,error}=await ctx.supabase.rpc("fail_customer_payment_refund_v1",{
  p_org:ctx.organizationId,p_refund_id:refundId,p_failure_reason:reason
 });
 if(error)throw new Error("Impossible d'enregistrer l'échec : "+error.message);
 revalidatePath("/paiements");
 return data;
}
