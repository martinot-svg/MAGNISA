import React from "react";
import { Document, Image, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import { formatDocumentAmount } from "@/lib/format-document-amount";
import { parseDocumentTheme } from "@/lib/document-theme";

type GoodsReceiptPdfData = {
  company: string;
  currency: string;
  logoUrl?: string | null;
  theme?: unknown;
  supplier: { name: string; address?: string | null; email?: string | null; phone?: string | null };
  orderNumber: string;
  receipt: {
    receipt_number: string;
    status: string;
    received_at: string;
    supplier_delivery_reference?: string | null;
    notes?: string | null;
    lines: Array<{
      description: string;
      sku?: string | null;
      quantity_received: number;
      unit: string;
      unit_cost: number;
      location?: string | null;
    }>;
  };
};

const styles = StyleSheet.create({
  page: { padding: 38, fontSize: 9, color: "#172033" },
  header: { flexDirection: "row", justifyContent: "space-between", borderBottomWidth: 1, borderBottomColor: "#d9dee7", paddingBottom: 12 },
  title: { fontSize: 17, fontWeight: 700 },
  muted: { color: "#667085", marginTop: 3, lineHeight: 1.3 },
  section: { marginTop: 18 },
  sectionTitle: { fontSize: 10, fontWeight: 700, marginBottom: 7 },
  tableHeader: { flexDirection: "row", backgroundColor: "#eef2f7", paddingVertical: 7, paddingHorizontal: 5 },
  line: { flexDirection: "row", paddingVertical: 8, paddingHorizontal: 5, borderBottomWidth: 0.5, borderBottomColor: "#e4e7ec" },
  description: { width: "42%", paddingRight: 5 },
  quantity: { width: "18%", textAlign: "right" },
  unitCost: { width: "18%", textAlign: "right" },
  total: { width: "22%", textAlign: "right" },
  totalRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 6 },
  notice: { marginTop: 22, padding: 10, backgroundColor: "#f2f4f7", lineHeight: 1.4 },
  logo: { width: 90, height: 48, objectFit: "contain", marginBottom: 5 },
  footer: { position: "absolute", left: 38, right: 38, bottom: 18, color: "#667085", fontSize: 7, textAlign: "center" },
});

export function GoodsReceiptPdf({ data }: { data: GoodsReceiptPdfData }) {
  const theme = parseDocumentTheme(data.theme);
  const fmt = (value: number) => formatDocumentAmount(Number(value || 0), { currency: data.currency });
  const date = (value: string) => new Date(value).toLocaleString("fr-FR");
  const total = data.receipt.lines.reduce((sum, line) => sum + Number(line.quantity_received || 0) * Number(line.unit_cost || 0), 0);
  return (
    <Document>
      <Page size="A4" style={[styles.page, { padding: theme.pageMargin, color: theme.textColor, backgroundColor: theme.backgroundColor, fontFamily: theme.fontFamily }]}>
        <View style={styles.header}>
          <View style={{ width: "58%" }}>
            {data.logoUrl ? <Image src={data.logoUrl} style={[styles.logo, { width: theme.logoWidth }]} /> : <Text style={{ fontSize: 15, fontWeight: 700, color: theme.headingColor }}>{data.company}</Text>}
            <Text style={styles.muted}>{data.company}</Text>
          </View>
          <View style={{ alignItems: "flex-end" }}>
            <Text style={[styles.title, { color: theme.primaryColor }]}>BON DE RÉCEPTION</Text>
            <Text style={styles.muted}>N° {data.receipt.receipt_number}</Text>
            <Text style={styles.muted}>Commande : {data.orderNumber}</Text>
            <Text style={styles.muted}>Réception : {date(data.receipt.received_at)}</Text>
            <Text style={styles.muted}>Statut : {data.receipt.status === "posted" ? "Validée" : "Brouillon"}</Text>
          </View>
        </View>
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>FOURNISSEUR</Text>
          <Text>{data.supplier.name}</Text>
          {data.supplier.address ? <Text style={styles.muted}>{data.supplier.address}</Text> : null}
          {data.supplier.email ? <Text style={styles.muted}>{data.supplier.email}</Text> : null}
          {data.supplier.phone ? <Text style={styles.muted}>{data.supplier.phone}</Text> : null}
          <Text style={styles.muted}>Référence du bon de livraison fournisseur : {data.receipt.supplier_delivery_reference || "Non renseignée"}</Text>
        </View>
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>ARTICLES EFFECTIVEMENT RÉCEPTIONNÉS</Text>
          <View style={[styles.tableHeader, { backgroundColor: theme.tableHeaderColor }]} fixed>
            <Text style={styles.description}>Désignation</Text><Text style={styles.quantity}>Quantité reçue</Text>
            <Text style={styles.unitCost}>Coût unitaire</Text><Text style={styles.total}>Valeur reçue</Text>
          </View>
          {data.receipt.lines.map((line, index) => (
            <View key={index} style={styles.line} wrap={false}>
              <View style={styles.description}>
                <Text>{line.description}</Text>
                {line.sku ? <Text style={styles.muted}>Réf. {line.sku}</Text> : null}
                {line.location ? <Text style={styles.muted}>Emplacement : {line.location}</Text> : null}
              </View>
              <Text style={styles.quantity}>{formatDocumentAmount(line.quantity_received)} {line.unit}</Text>
              <Text style={styles.unitCost}>{fmt(line.unit_cost)}</Text>
              <Text style={styles.total}>{fmt(Number(line.quantity_received) * Number(line.unit_cost))}</Text>
            </View>
          ))}
        </View>
        <View style={[styles.section, { alignItems: "flex-end" }]}>
          <View style={{ width: "42%" }}>
            <View style={[styles.totalRow, { borderTopWidth: 1, borderTopColor: theme.borderColor, paddingTop: 8 }]}>
              <Text style={{ fontSize: 11, fontWeight: 700, color: theme.primaryColor }}>VALEUR INDICATIVE REÇUE</Text>
              <Text style={{ fontSize: 11, fontWeight: 700, color: theme.primaryColor }}>{fmt(total)}</Text>
            </View>
          </View>
        </View>
        {data.receipt.notes ? <View style={styles.section}><Text style={styles.sectionTitle}>OBSERVATIONS</Text><Text>{data.receipt.notes}</Text></View> : null}
        <View style={styles.notice}>
          <Text>Ce document constate les quantités réceptionnées et validées dans MAGNISA. Il ne remplace pas le bon de livraison original du fournisseur, ne constitue pas une facture et ne vaut pas preuve de paiement. La valeur indiquée est informative et ne remplace pas le rapprochement de la facture fournisseur.</Text>
        </View>
        {theme.showPageNumbers ? <Text fixed style={{ position: "absolute", right: theme.pageMargin, bottom: 12, fontSize: 8 }} render={({ pageNumber, totalPages }) => `${pageNumber} / ${totalPages}`} /> : null}
        <Text fixed style={styles.footer}>Document généré par MAGNISA — mouvements de stock validés et non modifiables.</Text>
      </Page>
    </Document>
  );
}

export async function renderGoodsReceiptPdf(data: GoodsReceiptPdfData) {
  return renderToBuffer(<GoodsReceiptPdf data={data} />);
}
