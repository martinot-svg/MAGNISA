import { NextResponse } from "next/server";
import { requireOrganization } from "@/lib/current-org";
import { requirePermission } from "@/lib/permissions";
import { loadFiscalStatements } from "@/lib/accounting/fiscal-statements";

import { buildXlsxWorkbook, type XlsxSheet } from "@/lib/xlsx-workbook";
import { buildFiscalExportIdentity } from "@/lib/accounting/fiscal-export-identity";

type XlsxCell = string | number;
const str=(v:any):XlsxCell=>String(v??"");
const num=(v:any):XlsxCell=>Number.isFinite(Number(v))?Number(v):0;
const row=(cells:XlsxCell[])=>cells;
const sheet=(name:string,rows:XlsxCell[][]):XlsxSheet=>({name,rows});
function accountRows(title:string,items:any[]){
 return [row([str(title)]),row([str("Compte"),str("Intitulé"),str("Débit N"),str("Crédit N"),str("Solde N"),str("Solde N-1")]),
 ...items.map(x=>row([str(x.code),str(x.label),num(x.debit),num(x.credit),num(x.balance),num(x.comparativeBalance)])),
 row([str("Total"),str(""),num(items.reduce((s,x)=>s+x.debit,0)),num(items.reduce((s,x)=>s+x.credit,0)),num(items.reduce((s,x)=>s+x.balance,0)),num(items.reduce((s,x)=>s+x.comparativeBalance,0))])];
}
export async function GET(_:Request,{params}:{params:Promise<{id:string}>}){
 const {id}=await params;const ctx=await requireOrganization();
 await requirePermission(ctx,"accounting.view");await requirePermission(ctx,"reports.export");
 const s=await loadFiscalStatements(ctx,id);
 const generatedAt=new Date().toISOString();
 const identity=buildFiscalExportIdentity(s.organization,s.currency,generatedAt);
 const bilan=[
  row([str("BILAN • "+(s.organization?.trade_name||s.organization?.legal_name||s.organization?.name||"Entreprise"))]),
  row([str("Exercice"),str(s.year.label),str("Période"),str(s.year.period_start+" au "+s.year.period_end)]),
  row([str("Adresse"),str(identity.address)]),
  row([str("Pays déclaré"),str(identity.country),str("Localité déclarée"),str(identity.locality)]),
  row([str("Forme juridique déclarée"),str(identity.legalForm)]),
  row([str("Activité principale déclarée"),str(identity.primaryActivity)]),
  row([str("Secteur d’activité"),str(identity.sector)]),
  row([str("NIF"),str(identity.taxId),str("STAT"),str(identity.statId),str("RCS"),str(identity.registryId)]),
  row([str("Régime fiscal déclaré"),str(identity.incomeTaxRegime),str("TVA déclarée"),str(identity.vatStatus)]),
  row([str("Profil fiscal confirmé"),str(identity.fiscalProfileConfirmed),str("Source"),str(identity.fiscalProfileSource)]),
  row([str("Devise"),str(identity.currency)]),
  row([str("Généré le (UTC)"),str(identity.generatedAt)]),
  row([str("Statut de validation"),str(s.controls.ready?"Contrôles techniques prêts — revue professionnelle requise":"PROJET / NON VALIDÉ")]),
  row([str("ACTIF")]),
  row([str("Inventaire physique"),str(s.inventoryValuation.count_available?"Approuvé le "+s.inventoryValuation.count_date+" • "+s.inventoryValuation.valuation_method:"Absent / non approuvé")]),
  row([str("Écart inventaire brut / grand livre"),num(s.inventoryValuation.gross_ledger_gap)]),
  row([str("Écart dépréciations inventaire / grand livre"),num(s.inventoryValuation.impairment_ledger_gap)]),
  row([str("ACTIF NON COURANT • VALEUR BRUTE"),num(s.assetPresentation.totals.nonCurrentGross)]),
  ...s.assetPresentation.nonCurrent.map(x=>row([str(x.label),str(x.accounts.map(a=>a.code+" "+a.label).join("; ")),str(x.accounts.map(a=>a.sourceEntries?.map(e=>e.reference||e.entryId).join(", ")||a.label).join("; ")),num(x.amount)])),
  row([str("AMORTISSEMENTS ET DÉPRÉCIATIONS NON COURANTS"),num(s.assetPresentation.totals.nonCurrentContra)]),
  row([str("ACTIF NON COURANT • VALEUR NETTE"),num(s.assetPresentation.totals.nonCurrentNet)]),
  row([str("ACTIF COURANT • VALEUR BRUTE"),num(s.assetPresentation.totals.currentGross)]),
  ...s.assetPresentation.current.map(x=>row([str(x.label),str(x.accounts.map(a=>a.code).join(", ")),str(x.accounts.map(a=>a.sourceEntries?.map(e=>e.reference||e.entryId).join(", ")||a.label).join("; ")),num(x.amount)])),
  row([str("DÉPRÉCIATIONS DES ACTIFS COURANTS"),num(s.assetPresentation.totals.currentContra)]),
  row([str("ACTIF COURANT • VALEUR NETTE"),num(s.assetPresentation.totals.currentNet)]),
  ...s.assetPresentation.maturityPending.map(x=>row([str("ÉCHÉANCE À VENTILER • "+x.label),str(x.accounts.map(a=>a.code).join(", ")),str(x.accounts.map(a=>a.sourceEntries?.map(e=>e.reference||e.entryId).join(", ")||a.label).join("; ")),num(x.amount)])),
  ...s.assetPresentation.reviewRequired.map(x=>row([str("À JUSTIFIER • "+x.label),str(x.accounts.map(a=>a.code).join(", ")),str(x.accounts.map(a=>a.sourceEntries?.map(e=>e.reference||e.entryId).join(", ")||a.label).join("; ")),num(x.amount)])),
  ...s.assetPresentation.unmapped.map(x=>row([str("NON MAPPÉ • "+x.label),str(x.accounts.map(a=>a.code).join(", ")),str(x.accounts.map(a=>a.sourceEntries?.map(e=>e.reference||e.entryId).join(", ")||a.label).join("; ")),num(x.amount)])),
  ...accountRows("Détail des comptes d'actif",s.assets),
  row([str("RAPPROCHEMENT BANQUES / MOBILE MONEY / CAISSE")]),
  ...s.cashReconciliation.accounts.map((a:any)=>row([str(a.name),str(a.type),str(a.pcg_account_code||"À mapper"),num(a.current_balance),num(a.movements_total),num(a.as_of_balance),num(a.movement_gap)])),
  ...s.cashReconciliation.comparisons.map((a:any)=>row([str("PCG "+a.pcg_account_code),num(a.financial_balance),num(a.ledger_balance),num(a.difference)])),
  row([str("Écart comptes financiers / mouvements"),num(s.cashReconciliation.account_movement_gap)]),
  row([str("Écart auxiliaire trésorerie / grand livre"),num(s.cashReconciliation.gl_reconciliation_gap)]),
  row([str("Comptes financiers sans mapping PCG"),num(s.cashReconciliation.unknown_account_count)]),
  ...s.assetPresentation.blockingIssues.map(issue=>row([str("BLOCAGE ACTIF"),str(issue)])),
  row([str("VENTILATION REGLEMENTAIRE DU PASSIF PCG 2005")]),
  ...s.passifPresentation.equity.map(x=>row([str("CAPITAUX PROPRES • "+x.label),str(x.accounts.map(a=>a.code).join(", ")),str(x.accounts.map(a=>a.sourceEntries?.map(e=>e.reference||e.entryId).join(", ")||a.label).join("; ")),num(x.amount)])),
  ...s.passifPresentation.nonCurrentLiabilities.map(x=>row([str("PASSIFS NON COURANTS • "+x.label),str(x.accounts.map(a=>a.code).join(", ")),str(x.accounts.map(a=>a.sourceEntries?.map(e=>e.reference||e.entryId).join(", ")||a.label).join("; ")),num(x.amount)])),
  ...s.passifPresentation.currentLiabilities.map(x=>row([str("PASSIFS COURANTS • "+x.label),str(x.accounts.map(a=>a.code).join(", ")),str(x.accounts.map(a=>a.sourceEntries?.map(e=>e.reference||e.entryId).join(", ")||a.label).join("; ")),num(x.amount)])),
  ...s.passifPresentation.maturityPending.map(x=>row([str("ECHEANCE A VENTILER • "+x.label),str(x.accounts.map(a=>a.code).join(", ")),str(x.accounts.map(a=>a.sourceEntries?.map(e=>e.reference||e.entryId).join(", ")||a.label).join("; ")),num(x.amount)])),
  ...s.passifPresentation.reviewRequired.map(x=>row([str("A JUSTIFIER • "+x.label),str(x.accounts.map(a=>a.code).join(", ")),str(x.accounts.map(a=>a.sourceEntries?.map(e=>e.reference||e.entryId).join(", ")||a.label).join("; ")),num(x.amount)])),
  ...s.passifPresentation.unmapped.map(x=>row([str("NON MAPPE PASSIF • "+x.label),str(x.accounts.map(a=>a.code).join(", ")),str(x.accounts.map(a=>a.sourceEntries?.map(e=>e.reference||e.entryId).join(", ")||a.label).join("; ")),num(x.amount)])),
  ...s.passifPresentation.blockingIssues.map(issue=>row([str("BLOCAGE PASSIF"),str(issue)])),
  row([str("TOTAL CAPITAUX PROPRES ET PASSIFS PCG"),num(s.passifPresentation.totals.passif)]),
  row([str("CAPITAUX PROPRES")]),...accountRows("Capitaux propres",s.equity),
  row([str("PASSIF")]),...accountRows("Passifs",s.liabilities),
  row([str("Total actif"),num(s.totals.assets),str("Total capitaux propres et passifs"),num(s.totals.equity+s.totals.liabilities)]),
  row([str("Écart de bilan"),num(s.totals.balanceDifference)]),
 ];
 const result=[
  row([str("COMPTE DE RÉSULTAT"),str(s.year.label)]),
  ...accountRows("Produits",s.income),...accountRows("Charges",s.expenses),
  row([str("SYNTHÈSE PCG 2005")]),
  ...s.incomeStatementPresentation.rows.map(x=>row([str(x.label),num(x.amount)])),
  row([str("Résultat opérationnel"),num(s.incomeStatementPresentation.totals.operatingResult)]),
  row([str("Résultat financier"),num(s.incomeStatementPresentation.totals.financialResult)]),
  row([str("Résultat avant impôt"),num(s.incomeStatementPresentation.totals.resultBeforeTax)]),
  row([str("Impôts sur les résultats"),num(s.incomeStatementPresentation.totals.incomeTax)]),
  row([str("Résultat net PCG"),num(s.incomeStatementPresentation.totals.netResult)]),
  row([str("Résultat de l'exercice"),num(s.profit)]),
 ];
 const equity=[row([str("VARIATION DES CAPITAUX PROPRES")]),row([str("Compte"),str("Intitulé"),str("Solde ouverture"),str("Augmentations"),str("Diminutions"),str("Solde clôture")]),
 ...s.equityChanges.map(x=>row([str(x.code),str(x.label),num(x.opening),num(x.increase),num(x.decrease),num(x.closing)]))];
 const cash=[row([str("TABLEAU DES FLUX DE TRÉSORERIE")]),row([str("Rubrique"),str("Montant")]),
 ...s.cashFlows.map(x=>row([str(x.label),num(x.amount)])),
 row([str("Trésorerie d'ouverture"),num(s.openingCash)]),row([str("Trésorerie de clôture"),num(s.closingCash)]),row([str("Écart de rapprochement"),num(s.controls.cashFlowReconciliationDifference)])];
 const notes=[row([str("ANNEXE AUX ÉTATS FINANCIERS")]),...s.notes.map((x,i)=>row([str("Note "+(i+1)),str(x)]))];
 const controls=[row([str("CONTRÔLES")]),row([str("Exercice clôturé"),str(s.controls.isClosed?"Oui":"Non")]),
 row([str("Comptes non imputés"),num(s.controls.unmapped)]),row([str("Écritures déséquilibrées"),num(s.controls.unbalancedEntries)]),row([str("Écritures de trésorerie non classées"),num(s.controls.unclassifiedCashFlowEntries)]),row([str("Écart de rapprochement de trésorerie"),num(s.controls.cashFlowReconciliationDifference)]),
 row([str("Bilan prêt à être validé"),str(s.controls.balanceSheetReady?"Oui":"Non")]),
 row([str("Bilan équilibré"),str(Math.abs(s.totals.balanceDifference)<0.01?"Oui":"Non")]),
 row([str("Annexe renseignée"),str(s.controls.notesReady?"Oui":"Non")]),
 row([str("Ventilation PCG de l’actif"),str(s.controls.assetPresentationReady?"Validée":"À compléter")]),
 row([str("Ventilation PCG du passif"),str(s.controls.passifPresentationReady?"Validée":"À compléter")]),
 row([str("Présentation PCG du compte de résultat"),str(s.controls.incomeStatementPresentationReady?"Validée":"À compléter")]),
 row([str("Rapprochement trésorerie"),str(s.controls.cashReconciliationReady?"Validé":"À compléter")]),
 row([str("Inventaire physique à la clôture"),str(s.controls.inventoryCountReady?"Validé":"À compléter")]),row([str("Rapprochement flux opérationnel / résultat avant impôt"),str(s.controls.operatingCashFlowReconciliationReady?"Validé":"À construire")]),row([str("Présentation PCG complète"),str(s.controls.pcgPresentationReady?"Validée":"À compléter")]),
 row([str("Prêt à être arrêté"),str(s.controls.ready?"Oui":"Non")]),
 row([str("Statut"),str(s.controls.ready?"Contrôles techniques prêts — revue professionnelle requise":"PROJET / NON VALIDÉ")])];
 const workbook=buildXlsxWorkbook([
  sheet("Bilan",bilan),
  sheet("Compte résultat",result),
  sheet("Capitaux propres",equity),
  sheet("Flux trésorerie",cash),
  sheet("Annexe",notes),
  sheet("Contrôles",controls),
 ]);
 const filename="magnisa-etats-financiers-"+String(s.year.label).replace(/[^a-z0-9-_]/gi,"-")+".xlsx";
 return new NextResponse(Buffer.from(workbook),{headers:{
  "Content-Type":"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "Content-Disposition":'attachment; filename="'+filename+'"',
 }});
}
