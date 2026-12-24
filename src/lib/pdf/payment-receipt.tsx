import React from "react";
import { Document, Image, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import { amountInWords } from "@/lib/amount-in-words";
import { formatDocumentAmount } from "@/lib/format-document-amount";
import { parseDocumentTheme } from "@/lib/document-theme";

export type PaymentReceiptData = {
  company: string; logoUrl?: string | null; address?: string | null; email?: string | null;
  phone?: string | null; taxId?: string | null; statId?: string | null; theme?: unknown;
  receiptNumber: string; date: string; currency: string; amount: number; remaining: number;
  customerName: string; customerTaxId?: string | null; customerStatId?: string | null;
  customerIsBusiness?: boolean; remitter?: string | null; invoiceNumber?: string | null;
  method: string; externalReference?: string | null; paymentDetails?: Record<string, string | null | undefined>; signatureUrl?: string | null; stampUrl?: string | null;
};

const mm = (value: number) => value * 72 / 25.4;
const styles = StyleSheet.create({
  page: { width: mm(100), height: mm(60), padding: mm(1.8), fontFamily: "Helvetica", color: "#172033", backgroundColor: "#ffffff" },
  top: { flexDirection: "row", minHeight: mm(15), borderBottomWidth: 0.8, paddingBottom: mm(0.8), borderBottomColor: "#245cce" },
  company: { width: "36%", paddingRight: mm(1.5) },
  titleBlock: { width: "39%", alignItems: "center", justifyContent: "center", borderLeftWidth: 0.7, borderRightWidth: 0.7, borderColor: "#d9dee7", paddingHorizontal: mm(1) },
  remitter: { width: "25%", paddingLeft: mm(1.5), justifyContent: "center" },
  logo: { width: mm(17), height: mm(5.5), objectFit: "contain", marginBottom: mm(0.5) },
  companyName: { fontSize: 9, fontWeight: 700, color: "#123d7a", marginBottom: mm(0.5) },
  legal: { fontSize: 5.6, lineHeight: 1.05, marginTop: 0.4 },
  title: { fontSize: 11.5, fontWeight: 700, color: "#123d7a", textAlign: "center" },
  receiptNo: { fontSize: 7.5, fontWeight: 700, marginTop: mm(1), textAlign: "center" },
  smallLabel: { fontSize: 6.3, color: "#526581", marginBottom: 0.7 },
  smallValue: { fontSize: 7.2, fontWeight: 700, lineHeight: 1.15 },
  handLabel: { fontSize: 5.4, color: "#526581", marginTop: mm(0.45) },
  handLine: { height: mm(2.2), borderBottomWidth: 0.5, borderBottomColor: "#526581", marginBottom: mm(0.25) },
  body: { paddingTop: mm(0.8), flexGrow: 1, paddingBottom: mm(9) },
  row: { flexDirection: "row", marginBottom: mm(0.55), alignItems: "flex-start" },
  label: { fontSize: 7, fontWeight: 700, color: "#123d7a" },
  value: { fontSize: 7.5, color: "#172033", flexGrow: 1 },
  customer: { fontSize: 8, fontWeight: 700, flexGrow: 1 },
  legalCustomer: { fontSize: 6, color: "#526581", marginTop: 0.6 },
  amountBox: { backgroundColor: "#edf4ff", borderWidth: 0.8, borderColor: "#245cce", borderRadius: 3, paddingVertical: mm(0.65), paddingHorizontal: mm(1.5), marginTop: mm(0.3), marginBottom: mm(1) },
  amountWords: { fontSize: 7.2, fontWeight: 700, lineHeight: 1.08 },
  amountNumber: { fontSize: 9.5, fontWeight: 700, color: "#123d7a" },
  bottom: { position: "absolute", left: mm(1.8), right: mm(1.8), bottom: mm(1.8), flexDirection: "row", justifyContent: "space-between", borderTopWidth: 0.6, borderTopColor: "#d9dee7", paddingTop: mm(0.7), minHeight: mm(7) },
  thanks: { width: "48%", fontSize: 6.5, color: "#123d7a" },
  sign: { width: "50%", alignItems: "center", position: "relative" },
  signLabel: { fontSize: 6.7, fontWeight: 700, textAlign: "center" },
  signature: { width: mm(15), height: mm(5), objectFit: "contain", marginTop: 0.5 },
  stamp: { position: "absolute", right: 0, top: mm(1), width: mm(8), height: mm(8), objectFit: "contain" },
  signLine: { width: "70%", borderBottomWidth: 0.5, borderBottomColor: "#526581", marginTop: mm(2) },
  signHint: { fontSize: 5.8, color: "#526581", marginTop: 0.5 },
});

const methodLabels: Record<string, string> = {
  cash: "Espèces", bank_transfer: "Virement bancaire", mobile_money: "Mobile Money",
  cheque: "Chèque", card: "Carte bancaire", other: "Autre",
};
const money = (value: number, currency: string) => formatDocumentAmount(value, { currency: currency === "MGA" ? "Ar" : currency, decimals: currency === "MGA" ? 0 : 2 });

function PaymentReceipt({ data }: { data: PaymentReceiptData }) {
  const theme = parseDocumentTheme(data.theme);
  const business = Boolean(data.customerIsBusiness || data.customerTaxId || data.customerStatId);
  const detailLabels: Record<string, string> = { mobile_operator: "Opérateur", mobile_sender: "Expéditeur", mobile_destination: "Destinataire", client_bank_account: "Compte client", company_bank_account: "Compte entreprise", bank_reference: "Réf. bancaire", cheque_number: "N° chèque", cheque_bank: "Banque", card_reference: "Réf. carte", card_last4: "Carte ••••", other_payment_details: "Précisions" };
  const detailLines = Object.entries(data.paymentDetails || {}).filter(([key, value]) => Boolean(detailLabels[key] && value)).map(([key, value]) => detailLabels[key] + " : " + String(value));
  return <Document>
    <Page wrap={false} size={[mm(100), mm(60)]} style={[styles.page, { fontFamily: theme.fontFamily, color: theme.textColor, backgroundColor: theme.backgroundColor }]}>
      <View style={[styles.top, { borderBottomColor: theme.primaryColor }]}>
        <View style={styles.company}>
          {data.logoUrl ? <Image src={data.logoUrl} style={styles.logo} /> : <Text style={[styles.companyName, { color: theme.primaryColor }]}>{data.company}</Text>}
          {data.taxId && <Text style={styles.legal}>NIF : {data.taxId}</Text>}
          {data.statId && <Text style={styles.legal}>STAT : {data.statId}</Text>}
          {data.address && <Text style={styles.legal}>{data.address}</Text>}
          {data.email && <Text style={styles.legal}>{data.email}</Text>}
          {data.phone && <Text style={styles.legal}>Tél. : {data.phone}</Text>}
        </View>
        <View style={styles.titleBlock}>
          <Text style={[styles.title, { color: theme.primaryColor }]}>REÇU DE PAIEMENT</Text>
          <Text style={styles.receiptNo}>N° {data.receiptNumber}</Text>
        </View>
        <View style={styles.remitter}>
          <Text style={styles.handLabel}>REMETTANT (NOM ET PRÉNOMS)</Text>
          <Text style={styles.smallValue}>{data.remitter?.trim() || "—"}</Text>
          {data.paymentDetails?.remitter_cin?.trim() ? <>
            <Text style={styles.handLabel}>CIN / N° CARTE D’IDENTITÉ</Text>
            <Text style={styles.smallValue}>{data.paymentDetails.remitter_cin.trim()}</Text>
            <Text style={styles.handLabel}>DATE DE DÉLIVRANCE</Text>
            <View style={styles.handLine} />
          </> : null}
          <Text style={styles.handLabel}>DATE DU PAIEMENT</Text>
          <Text style={styles.smallValue}>{data.date}</Text>
        </View>
      </View>
      <View style={styles.body}>
        <View style={styles.row}>
          <Text style={styles.label}>{business ? "PAYEUR : " : "REÇU DE : "}</Text>
          <View style={{ flexGrow: 1 }}>
            <Text style={styles.customer}>{data.customerName}</Text>
            {business && (data.customerTaxId || data.customerStatId) && <Text style={styles.legalCustomer}>{[data.customerTaxId ? `NIF : ${data.customerTaxId}` : null, data.customerStatId ? `STAT : ${data.customerStatId}` : null].filter(Boolean).join(" · ")}</Text>}
          </View>
        </View>
        <View style={styles.row}>
          <Text style={styles.label}>RÉFÉRENCE : </Text>
          <Text style={styles.value}>{data.invoiceNumber ? `Facture ${data.invoiceNumber}` : "Paiement client"}{data.externalReference ? ` · ${data.externalReference}` : ""}</Text>
        </View>
        <View style={styles.row}>
          <Text style={styles.label}>RÈGLEMENT : </Text>
          <Text style={styles.value}>{methodLabels[data.method] || data.method}</Text>
        </View>
        {detailLines.length > 0 && <View style={styles.row}><Text style={styles.value}>{detailLines.join(" · ")}</Text></View>}
        <View style={styles.amountBox}>
          <Text style={[styles.label, { color: theme.primaryColor }]}>SOMME VERSÉE</Text>
          <Text style={styles.amountWords}>{amountInWords(data.amount, data.currency)} ({money(data.amount, data.currency)})</Text>
        </View>
        {data.remaining > 0 && <View style={styles.row}>
          <Text style={styles.label}>MONTANT RESTANT DÛ : </Text>
          <Text style={[styles.amountNumber, { color: theme.primaryColor }]}>{money(data.remaining, data.currency)}</Text>
        </View>}
      </View>
      <View style={styles.bottom}>
        <Text style={styles.thanks}>Merci pour votre confiance !</Text>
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
