import React from "react";
import { Document, Page, Text, View, Image, StyleSheet, renderToBuffer } from "@react-pdf/renderer";
import { formatDocumentAmount } from "@/lib/format-document-amount";
import { parseDocumentTheme } from "@/lib/document-theme";

type SupplierInvoicePdfData = {
  company: string;
  currency: string;
  logoUrl?: string | null;
  theme?: unknown;
  supplier: { name: string; email?: string | null; phone?: string | null; address?: string | null };
  invoice: {
    supplier_number: string;
    invoice_date: string;
    due_date?: string | null;
    status: string;
    subtotal: number;
    tax_total: number;
    total: number;
    paid_amount: number;
    balance_due: number;
    tax_treatment?: string | null;
    tax_document_reference?: string | null;
    expense_account_code?: string | null;
    reconciliation_scope?: string | null;
    notes?: string | null;
  };
};

const styles = StyleSheet.create({
  page: { padding: 38, fontSize: 9, color: "#172033" },
  header: { flexDirection: "row", justifyContent: "space-between", borderBottomWidth: 1, borderBottomColor: "#d9dee7", paddingBottom: 12 },
  title: { fontSize: 17, fontWeight: 700 },
  muted: { color: "#667085", marginTop: 3, lineHeight: 1.3 },
  section: { marginTop: 18 },
  sectionTitle: { fontSize: 10, fontWeight: 700, marginBottom: 7 },
  row: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 7, borderBottomWidth: 0.5, borderBottomColor: "#e4e7ec" },
  label: { color: "#667085" },
  total: { fontSize: 12, fontWeight: 700, marginTop: 9 },
  notice: { marginTop: 24, padding: 10, backgroundColor: "#f2f4f7", lineHeight: 1.4 },
  logo: { width: 90, height: 48, objectFit: "contain", marginBottom: 5 },
  footer: { position: "absolute", left: 38, right: 38, bottom: 18, color: "#667085", fontSize: 7, textAlign: "center" },
});

export function SupplierInvoiceRecordPdf({ data }: { data: SupplierInvoicePdfData }) {
  const theme = parseDocumentTheme(data.theme);
  const fmt = (value: number) => formatDocumentAmount(Number(value || 0), { currency: data.currency });
  const date = (value?: string | null) => value ? new Date(value + "T00:00:00").toLocaleDateString("fr-FR") : "Non renseignée";
  const invoice = data.invoice;
  const status = invoice.status === "validated" ? "Validée" : invoice.status === "partially_paid" ? "Partiellement réglée" : invoice.status === "paid" ? "Réglée" : invoice.status === "cancelled" ? "Annulée" : invoice.status;
  const taxTreatment = invoice.tax_treatment === "recoverable" ? "TVA déclarée déductible" : invoice.tax_treatment === "nonrecoverable" ? "TVA non déductible" : "Sans TVA / non applicable";
  return (
    <Document>
      <Page size="A4" style={[styles.page, { padding: theme.pageMargin, color: theme.textColor, backgroundColor: theme.backgroundColor, fontFamily: theme.fontFamily }]}>
        <View style={styles.header}>
          <View style={{ width: "62%" }}>
            {data.logoUrl ? <Image src={data.logoUrl} style={[styles.logo, { width: theme.logoWidth }]} /> : <Text style={{ fontSize: 15, fontWeight: 700, color: theme.headingColor }}>{data.company}</Text>}
            <Text style={styles.muted}>{data.company}</Text>
          </View>
          <View style={{ alignItems: "flex-end" }}>
            <Text style={[styles.title, { color: theme.primaryColor }]}>FICHE DE FACTURE FOURNISSEUR</Text>
            <Text style={styles.muted}>Référence : {invoice.supplier_number}</Text>
            <Text style={styles.muted}>Date : {date(invoice.invoice_date)}</Text>
            <Text style={styles.muted}>Échéance : {date(invoice.due_date)}</Text>
            <Text style={styles.muted}>Statut : {status}</Text>
          </View>
        </View>
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>FOURNISSEUR</Text>
          <Text>{data.supplier.name}</Text>
          {data.supplier.address ? <Text style={styles.muted}>{data.supplier.address}</Text> : null}
          {data.supplier.email ? <Text style={styles.muted}>{data.supplier.email}</Text> : null}
          {data.supplier.phone ? <Text style={styles.muted}>{data.supplier.phone}</Text> : null}
        </View>
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>RÉCAPITULATIF FINANCIER</Text>
          <View style={styles.row}><Text style={styles.label}>Sous-total HT</Text><Text>{fmt(invoice.subtotal)}</Text></View>
          <View style={styles.row}><Text style={styles.label}>TVA</Text><Text>{fmt(invoice.tax_total)}</Text></View>
          <View style={styles.row}><Text style={styles.total}>Total TTC enregistré</Text><Text style={styles.total}>{fmt(invoice.total)}</Text></View>
          <View style={styles.row}><Text style={styles.label}>Montant réglé</Text><Text>{fmt(invoice.paid_amount)}</Text></View>
          <View style={styles.row}><Text style={styles.label}>Solde restant dû</Text><Text>{fmt(invoice.balance_due)}</Text></View>
        </View>
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>TRAITEMENT COMPTABLE ET FISCAL</Text>
          <Text>Traitement de TVA : {taxTreatment}</Text>
          <Text style={styles.muted}>Référence justificatif TVA : {invoice.tax_document_reference || "Non renseignée"}</Text>
          <Text style={styles.muted}>Compte de charge PCG : {invoice.expense_account_code || "Non renseigné"}</Text>
          <Text style={styles.muted}>Nature : {invoice.reconciliation_scope === "goods_procurement" ? "Achat de biens / marchandises" : "Prestation / autre facture"}</Text>
        </View>
        {invoice.notes ? <View style={styles.section}><Text style={styles.sectionTitle}>NOTES</Text><Text>{invoice.notes}</Text></View> : null}
        <View style={styles.notice}>
          <Text>Document de suivi interne généré par MAGNISA à partir des données enregistrées. Il ne remplace pas la facture originale émise par le fournisseur et ne constitue pas une nouvelle facture commerciale.</Text>
        </View>
        {theme.showPageNumbers ? <Text fixed style={{ position: "absolute", right: theme.pageMargin, bottom: 12, fontSize: 8 }} render={({ pageNumber, totalPages }) => `${pageNumber} / ${totalPages}`} /> : null}
        <Text fixed style={styles.footer}>Document interne — conserver la facture originale et ses justificatifs dans les archives comptables.</Text>
      </Page>
    </Document>
  );
}

export async function renderSupplierInvoiceRecordPdf(data: SupplierInvoicePdfData) {
  return renderToBuffer(<SupplierInvoiceRecordPdf data={data} />);
}
