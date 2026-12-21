import React from "react";
import { Document, Image, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import { formatDocumentAmount } from "@/lib/format-document-amount";
import { parseDocumentTheme } from "@/lib/document-theme";

type PurchaseOrderPdfData = {
  company: string;
  currency: string;
  logoUrl?: string | null;
  theme?: unknown;
  supplier: { name: string; address?: string | null; email?: string | null; phone?: string | null };
  order: {
    number: string;
    status: string;
    order_date: string;
    expected_date?: string | null;
    notes?: string | null;
    subtotal: number;
    tax_total: number;
    total: number;
    lines: Array<{
      description: string;
      sku?: string | null;
      purchase_purpose: string;
      beneficiary_name?: string | null;
      quantity_ordered: number;
      quantity_received: number;
      unit: string;
      unit_price: number;
      discount_amount: number;
      additional_cost_amount: number;
      tax_rate: number;
      line_total: number;
    }>;
  };
};

const styles = StyleSheet.create({
  page: { padding: 36, fontSize: 8.5, color: "#172033" },
  header: { flexDirection: "row", justifyContent: "space-between", borderBottomWidth: 1, borderBottomColor: "#d9dee7", paddingBottom: 12 },
  title: { fontSize: 16, fontWeight: 700 },
  muted: { color: "#667085", marginTop: 3, lineHeight: 1.3 },
  section: { marginTop: 17 },
  sectionTitle: { fontSize: 9, fontWeight: 700, marginBottom: 6 },
  tableHeader: { flexDirection: "row", backgroundColor: "#f2f4f7", paddingVertical: 7, paddingHorizontal: 4, borderBottomWidth: 0.8, borderBottomColor: "#98a2b3" },
  line: { flexDirection: "row", paddingVertical: 7, paddingHorizontal: 4, borderBottomWidth: 0.5, borderBottomColor: "#e4e7ec" },
  description: { width: "35%", paddingRight: 5 },
  quantity: { width: "9%", textAlign: "right" },
  unitPrice: { width: "14%", textAlign: "right" },
  discount: { width: "10%", textAlign: "right" },
  tax: { width: "8%", textAlign: "right" },
  total: { width: "24%", textAlign: "right" },
  totalRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 5 },
  notice: { marginTop: 20, padding: 10, backgroundColor: "#f2f4f7", lineHeight: 1.4 },
  logo: { width: 90, height: 48, objectFit: "contain", marginBottom: 5 },
  footer: { position: "absolute", left: 36, right: 36, bottom: 16, color: "#667085", fontSize: 7, textAlign: "center" },
});

export function PurchaseOrderPdf({ data }: { data: PurchaseOrderPdfData }) {
  const theme = parseDocumentTheme(data.theme);
  const money = (value: number) => formatDocumentAmount(Number(value || 0), { currency: data.currency });
  const date = (value?: string | null) => value ? new Date(value + "T00:00:00").toLocaleDateString("fr-FR") : "Non renseignée";
  const statusLabels: Record<string, string> = {
    draft: "Brouillon", submitted: "Soumise au fournisseur", partially_received: "Partiellement reçue",
    received: "Reçue", cancelled: "Annulée",
  };
  const purposeLabels: Record<string, string> = {
    resale: "Revente / stock entreprise", company_use: "Usage interne", consumption: "Consommable",
    customer_mandate: "Achat sous mandat client",
  };
  return (
    <Document>
      <Page size="A4" style={[styles.page, { padding: theme.pageMargin, color: theme.textColor, backgroundColor: theme.backgroundColor, fontFamily: theme.fontFamily }]}>
        <View style={styles.header}>
          <View style={{ width: "56%" }}>
            {data.logoUrl ? <Image src={data.logoUrl} style={[styles.logo, { width: theme.logoWidth }]} /> : <Text style={{ fontSize: 15, fontWeight: 700, color: theme.headingColor }}>{data.company}</Text>}
            <Text style={styles.muted}>{data.company}</Text>
          </View>
          <View style={{ alignItems: "flex-end" }}>
            <Text style={[styles.title, { color: theme.primaryColor }]}>BON DE COMMANDE</Text>
            <Text style={styles.muted}>N° {data.order.number}</Text>
            <Text style={styles.muted}>Date : {date(data.order.order_date)}</Text>
            <Text style={styles.muted}>Livraison prévue : {date(data.order.expected_date)}</Text>
            <Text style={styles.muted}>Statut : {statusLabels[data.order.status] || data.order.status}</Text>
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
          <Text style={styles.sectionTitle}>DÉTAIL DES ARTICLES COMMANDÉS</Text>
          <View style={styles.tableHeader}>
            <Text style={styles.description}>Désignation</Text><Text style={styles.quantity}>Qté</Text>
            <Text style={styles.unitPrice}>PU HT</Text><Text style={styles.discount}>Remise</Text>
            <Text style={styles.tax}>Taxe</Text><Text style={styles.total}>Total TTC</Text>
          </View>
          {data.order.lines.map((line, index) => (
            <View key={index} style={styles.line} wrap={false}>
              <View style={styles.description}>
                <Text>{line.description}</Text>
                {line.sku ? <Text style={styles.muted}>Réf. {line.sku}</Text> : null}
                <Text style={styles.muted}>{purposeLabels[line.purchase_purpose] || line.purchase_purpose}{line.beneficiary_name ? " · Client : " + line.beneficiary_name : ""}</Text>
                {line.quantity_received > 0 ? <Text style={styles.muted}>Déjà réceptionné : {formatDocumentAmount(line.quantity_received)} {line.unit}</Text> : null}
              </View>
              <Text style={styles.quantity}>{formatDocumentAmount(line.quantity_ordered)} {line.unit}</Text>
              <Text style={styles.unitPrice}>{money(line.unit_price)}</Text>
              <Text style={styles.discount}>{money(line.discount_amount)}</Text>
              <Text style={styles.tax}>{formatDocumentAmount(line.tax_rate)}%</Text>
              <Text style={styles.total}>{money(line.line_total)}</Text>
            </View>
          ))}
        </View>
        <View style={[styles.section, { alignItems: "flex-end" }]}>
          <View style={{ width: "48%" }}>
            <View style={styles.totalRow}><Text>Sous-total HT</Text><Text>{money(data.order.subtotal)}</Text></View>
            <View style={styles.totalRow}><Text>Taxes</Text><Text>{money(data.order.tax_total)}</Text></View>
            <View style={[styles.totalRow, { borderTopWidth: 1, borderTopColor: theme.borderColor, paddingTop: 8 }]}>
              <Text style={{ fontSize: 11, fontWeight: 700, color: theme.primaryColor }}>TOTAL TTC</Text>
              <Text style={{ fontSize: 11, fontWeight: 700, color: theme.primaryColor }}>{money(data.order.total)}</Text>
            </View>
          </View>
        </View>
        {data.order.notes ? <View style={styles.section}><Text style={styles.sectionTitle}>NOTES ET CONDITIONS</Text><Text>{data.order.notes}</Text></View> : null}
        <View style={styles.notice}>
          <Text>Ce bon de commande formalise une commande fournisseur. Il ne constitue ni une facture, ni un justificatif de paiement, ni une preuve de réception des marchandises. Les quantités reçues sont constatées séparément dans les bons de réception MAGNISA.</Text>
        </View>
        {theme.showPageNumbers ? <Text fixed style={{ position: "absolute", right: theme.pageMargin, bottom: 12, fontSize: 8 }} render={({ pageNumber, totalPages }) => `${pageNumber} / ${totalPages}`} /> : null}
        <Text fixed style={styles.footer}>Document généré par MAGNISA — conserver les justificatifs originaux du fournisseur.</Text>
      </Page>
    </Document>
  );
}

export async function renderPurchaseOrderPdf(data: PurchaseOrderPdfData) {
  return renderToBuffer(<PurchaseOrderPdf data={data} />);
}
