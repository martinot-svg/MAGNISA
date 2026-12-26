import React from "react";
import { Document, Image, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import { amountInWords } from "@/lib/amount-in-words";
import { formatDocumentAmount } from "@/lib/format-document-amount";
import { parseDocumentTheme } from "@/lib/document-theme";
import { createReceiptVerificationQrDataUri } from "@/lib/receipt-verification";

export type PaymentReceiptData = {
  company: string; logoUrl?: string | null; address?: string | null; email?: string | null;
  phone?: string | null; taxId?: string | null; statId?: string | null; theme?: unknown;
  slogan?: string | null;
  receiptNumber: string; date: string; currency: string; amount: number; remaining: number;
  customerName: string; customerTaxId?: string | null; customerStatId?: string | null;
  customerIsBusiness?: boolean; remitter?: string | null; remitterCin?: string | null;
  invoiceNumber?: string | null; method: string; externalReference?: string | null;
  paymentDetails?: Record<string, string | null | undefined>;
  signatureUrl?: string | null; stampUrl?: string | null; verificationUrl?: string | null;
};

const mm = (value: number) => value * 72 / 25.4;
const styles = StyleSheet.create({
  page: { width: mm(100), height: mm(60), padding: mm(3), fontFamily: "Helvetica", color: "#172033", backgroundColor: "#ffffff" },
  header: { flexDirection: "row", minHeight: mm(13), paddingBottom: mm(1.1), borderBottomWidth: 0.7 },
  company: { width: "55%", paddingRight: mm(2), justifyContent: "center" },
  companyIdentity: { flexDirection: "row", alignItems: "center", marginBottom: mm(0.7) },
  logo: { width: mm(11), height: mm(8), objectFit: "contain", marginRight: mm(1.4) },
  companyName: { flexGrow: 1, fontSize: 8.5, fontWeight: 700, lineHeight: 1.1 },
  legal: { fontSize: 5.3, lineHeight: 1.08, marginTop: 0.5 },
  receipt: { width: "45%", paddingLeft: mm(1.7), justifyContent: "center", borderLeftWidth: 0.6, borderColor: "#d9dee7" },
  titleLine: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: mm(1) },
  title: { fontSize: 8.2, fontWeight: 700 },
  receiptNo: { fontSize: 6.4, fontWeight: 700, textAlign: "right" },
  smallLabel: { fontSize: 5.4, color: "#526581", marginBottom: 0.4 },
  smallValue: { fontSize: 6.6, fontWeight: 700, lineHeight: 1.1 },
  body: { paddingTop: mm(1.3), flexGrow: 1, paddingBottom: mm(10) },
  row: { flexDirection: "row", marginBottom: mm(0.8), alignItems: "flex-start" },
  label: { fontSize: 6.4, fontWeight: 700 },
  value: { fontSize: 7, color: "#172033", flexGrow: 1 },
  customer: { fontSize: 7.5, fontWeight: 700, flexGrow: 1 },
  legalCustomer: { fontSize: 5.5, color: "#526581", marginTop: 0.5 },
  amountBox: { borderWidth: 0.6, borderRadius: 2, paddingVertical: mm(1), paddingHorizontal: mm(1.4), marginTop: mm(0.5), marginBottom: mm(0.8) },
  amountLabel: { fontSize: 6.2, fontWeight: 700, marginBottom: mm(0.7) },
  amountWords: { fontSize: 7, fontWeight: 700, lineHeight: 1.1 },
  balance: { fontSize: 8, fontWeight: 700 },
  bottom: { position: "absolute", left: mm(3), right: mm(3), bottom: mm(2.5), flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", borderTopWidth: 0.5, borderTopColor: "#d9dee7", paddingTop: mm(0.8), minHeight: mm(8) },
  qrBlock: { width: "16%", alignItems: "flex-start", justifyContent: "center" },
  qr: { width: mm(13), height: mm(13) },
  qrHint: { fontSize: 4.2, color: "#526581", textAlign: "center", width: mm(13), marginTop: 0.2 },
  slogan: { width: "29%", fontSize: 5.8 },
  sign: { width: "52%", alignItems: "center", position: "relative" },
  signLabel: { fontSize: 6.1, fontWeight: 700, textAlign: "center" },
  signature: { width: mm(15), height: mm(4), objectFit: "contain", marginTop: 0.3 },
  stamp: { position: "absolute", right: 0, top: mm(1), width: mm(7), height: mm(7), objectFit: "contain" },
  signLine: { width: "68%", borderBottomWidth: 0.5, borderBottomColor: "#526581", marginTop: mm(2.3) },
  signHint: { fontSize: 5.2, color: "#526581", marginTop: 0.4 },
});

const methodLabels: Record<string, string> = {
  cash: "Espèces", bank_transfer: "Virement bancaire", mobile_money: "Mobile Money",
  cheque: "Chèque", card: "Carte bancaire", other: "Autre",
};
const money = (value: number, currency: string) => formatDocumentAmount(value, { currency: currency === "MGA" ? "Ar" : currency, decimals: currency === "MGA" ? 0 : 2 });

const detailLabels: Record<string, string> = { mobile_operator: "Opérateur", mobile_sender: "Expéditeur", mobile_destination: "Destinataire", client_bank_account: "Compte client", company_bank_account: "Compte entreprise", bank_reference: "Réf. bancaire", cheque_number: "N° chèque", cheque_bank: "Banque", card_reference: "Réf. carte", card_last4: "Carte ••••", other_payment_details: "Précisions" };

export function getPaymentReceiptDetailLines(
  paymentDetails: PaymentReceiptData["paymentDetails"],
  externalReference?: string | null,
): string[] {
  const lines = Object.entries(paymentDetails || {})
    .filter(([key, value]) => Boolean(detailLabels[key] && value))
    .map(([key, value]) => detailLabels[key] + " : " + String(value).trim());
  const reference = externalReference?.trim();
  if (reference) lines.push("Référence opération : " + reference);
  return lines;
}

function PaymentReceipt({ data }: { data: PaymentReceiptData }) {
  const theme = parseDocumentTheme(data.theme);
  const business = Boolean(data.customerIsBusiness || data.customerTaxId || data.customerStatId);
  const partial = Number(data.remaining) > 0;
  const detailLines = getPaymentReceiptDetailLines(data.paymentDetails, data.externalReference);
  return <Document>
    <Page wrap={false} size={[mm(100), mm(60)]} style={[styles.page, { fontFamily: theme.fontFamily, color: "#172033", backgroundColor: "#ffffff" }]}>
      <View style={[styles.header, { borderBottomColor: theme.primaryColor }]}>
        <View style={styles.company}>
          <View style={styles.companyIdentity}>
            {data.logoUrl ? <Image src={data.logoUrl} style={styles.logo} /> : null}
            <Text style={[styles.companyName, { color: theme.primaryColor }]}>{data.company}</Text>
          </View>
          {data.taxId && <Text style={styles.legal}>NIF : {data.taxId}</Text>}
          {data.statId && <Text style={styles.legal}>STAT : {data.statId}</Text>}
          {data.address && <Text style={styles.legal}>{data.address}</Text>}
          {data.email && <Text style={styles.legal}>{data.email}</Text>}
          {data.phone && <Text style={styles.legal}>Tél. : {data.phone}</Text>}
        </View>
        <View style={styles.receipt}>
          <View style={styles.titleLine}>
            <Text style={[styles.title, { color: theme.primaryColor }]}>REÇU DE PAIEMENT</Text>
            <Text style={styles.receiptNo}>N° {data.receiptNumber}</Text>
          </View>
          <Text style={styles.smallLabel}>REMETTANT – NOM ET PRÉNOMS</Text>
          <Text style={styles.smallValue}>{data.remitter?.trim() || "—"}</Text>
          {data.remitterCin?.trim() ? <>
            <Text style={[styles.smallLabel, { marginTop: mm(0.7) }]}>CIN / N° CARTE NATIONALE D’IDENTITÉ</Text>
            <Text style={styles.smallValue}>{data.remitterCin.trim()}</Text>
          </> : null}
          <Text style={[styles.smallLabel, { marginTop: mm(0.7) }]}>DATE D’ÉMISSION</Text>
          <Text style={styles.smallValue}>{data.date}</Text>
        </View>
      </View>
      <View style={styles.body}>
        <View style={styles.row}>
          <Text style={[styles.label, { color: theme.primaryColor }]}>{business ? "PAYEUR : " : "REÇU DE : "}</Text>
          <View style={{ flexGrow: 1 }}>
            <Text style={styles.customer}>{data.customerName}</Text>
            {business && (data.customerTaxId || data.customerStatId) && <Text style={styles.legalCustomer}>{[data.customerTaxId ? `NIF : ${data.customerTaxId}` : null, data.customerStatId ? `STAT : ${data.customerStatId}` : null].filter(Boolean).join(" · ")}</Text>}
          </View>
        </View>
        <View style={styles.row}>
          <Text style={[styles.label, { color: theme.primaryColor }]}>FACTURE : </Text>
          <Text style={styles.value}>{data.invoiceNumber || "Paiement client"}</Text>
        </View>
        <View style={styles.row}>
          <Text style={[styles.label, { color: theme.primaryColor }]}>MODE DE PAIEMENT : </Text>
          <Text style={styles.value}>{methodLabels[data.method] || data.method}</Text>
        </View>
        {detailLines.length > 0 && <View style={styles.row}><Text style={styles.value}>{detailLines.join(" · ")}</Text></View>}
        <View style={[styles.amountBox, { borderColor: theme.primaryColor, backgroundColor: "#ffffff" }]}>
          <Text style={[styles.amountLabel, { color: theme.primaryColor }]}>SOMME VERSÉE EN TOUTES LETTRES</Text>
          <Text style={styles.amountWords}>{amountInWords(data.amount, data.currency)}</Text>
        </View>
        <View style={styles.row}>
          <Text style={[styles.label, { color: theme.primaryColor }]}>{partial ? "PAIEMENT PARTIEL" : "PAIEMENT INTÉGRAL"}</Text>
        </View>
        {partial && <View style={styles.row}>
          <Text style={[styles.label, { color: theme.primaryColor }]}>SOLDE RESTANT DÛ : </Text>
          <Text style={styles.balance}>{money(data.remaining, data.currency)}</Text>
        </View>}
      </View>
      <View style={styles.bottom}>
        {data.verificationUrl ? <View style={styles.qrBlock}><Image src={createReceiptVerificationQrDataUri(data.verificationUrl)} style={styles.qr} /><Text style={styles.qrHint}>Vérifier le reçu</Text></View> : null}
        <Text style={[styles.slogan, { color: theme.primaryColor, width: data.verificationUrl ? "29%" : "46%" }]}>{data.slogan?.trim() || ""}</Text>
        <View style={styles.sign}>
          <Text style={styles.signLabel}>LE RESPONSABLE DE L’ENCAISSEMENT</Text>
          {data.signatureUrl ? <Image src={data.signatureUrl} style={styles.signature} /> : <View style={styles.signLine} />}
          <Text style={styles.signHint}>Nom, signature et cachet</Text>
          {data.stampUrl && <Image src={data.stampUrl} style={styles.stamp} />}
        </View>
      </View>
    </Page>
  </Document>;
}

export async function renderPaymentReceiptPdf(data: PaymentReceiptData): Promise<Buffer> {
  return renderToBuffer(<PaymentReceipt data={data} />);
}
