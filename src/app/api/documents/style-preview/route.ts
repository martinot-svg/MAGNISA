import React from "react";
import {NextResponse} from "next/server";
import {Document,Page,Text,View,Image,renderToBuffer} from "@react-pdf/renderer";
import {requireOrganization} from "@/lib/current-org";
import {requirePermission} from "@/lib/permissions";
import {canDocumentAction} from "@/lib/document-permissions";
import {readDocumentThemeForm} from "@/lib/document-theme";
import {resolveOrganizationLogoUrl} from "@/lib/storage/organization-logo";

export async function POST(request:Request) {
  // Keep authentication and permission redirects outside the rendering catch:
  // Next.js redirect() uses a control-flow exception and must not become HTTP 400.
  const ctx = await requireOrganization();
  await requirePermission(ctx, "settings.manage");
  if (!(await canDocumentAction(ctx, "documents.preview", "report"))) {
    return new NextResponse("Accès interdit.", { status: 403 });
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return new NextResponse("Données de prévisualisation invalides.", { status: 400 });
  }

  try {
    const theme = readDocumentThemeForm(form);
    const [
      { data: org, error: orgError },
      { data: settings, error: settingsError },
    ] = await Promise.all([
      ctx.supabase.from("organizations").select("name")
        .eq("id", ctx.organizationId).single(),
      ctx.supabase.from("company_settings_member_view")
        .select("trade_name,legal_name,logo_url,logo_storage_path,logo_inverse_storage_path,address,phone,email,website,tax_id,stat_id,registry_id")
        .eq("organization_id", ctx.organizationId).maybeSingle(),
    ]);
    if (orgError || settingsError) {
      return new NextResponse("Impossible de charger l'identité de l'entreprise pour le PDF.", {
        status: 500,
        headers: { "Cache-Control": "private, no-store" },
      });
    }

    const company = settings?.trade_name || settings?.legal_name || org?.name || "Entreprise non renseignée";
    const logoUrl = await resolveOrganizationLogoUrl(ctx.supabase, settings || {});
    const h = React.createElement;
    type PdfTextStyle = React.ComponentProps<typeof Page>["style"];
    const PdfText = Text as React.ComponentType<{ style?: PdfTextStyle; children?: React.ReactNode }>;
    const text = (value: string, style?: PdfTextStyle) => h(PdfText, { style }, value);
    const pdf = await renderToBuffer(h(Document, null,
      h(Page, {
        size: "A4",
        style: {
          padding: theme.pageMargin,
          fontFamily: theme.fontFamily,
          fontSize: 11,
          color: theme.textColor,
          backgroundColor: theme.backgroundColor,
        },
      },
        ...(logoUrl ? [h(Image, {
          src: logoUrl,
          style: {
            width: theme.logoWidth,
            height: 42,
            objectFit: "contain",
            alignSelf: theme.logoPosition === "center" ? "center" : theme.logoPosition === "right" ? "flex-end" : "flex-start",
            marginBottom: 5,
          },
        })] : []),
        ...(!logoUrl ? [text(company, { fontSize: 10, fontWeight: 700, color: theme.headingColor, marginBottom: 3 })] : []),
        ...(settings?.address ? [text(settings.address, { fontSize: 7.2, lineHeight: 1.2, textAlign: "justify", marginBottom: 2 })] : []),
        ...([settings?.phone, settings?.email, settings?.website].filter(Boolean).length
          ? [text([settings?.phone, settings?.email, settings?.website].filter(Boolean).join(" | "), { fontSize: 7.2, lineHeight: 1.2, textAlign: "justify", marginBottom: 3 })]
          : []),
        ...([settings?.tax_id, settings?.stat_id, settings?.registry_id].filter(Boolean).length
          ? [text([
              settings?.tax_id ? `NIF : ${settings.tax_id}` : "",
              settings?.stat_id ? `STAT : ${settings.stat_id}` : "",
              settings?.registry_id ? `RCS : ${settings.registry_id}` : "",
            ].filter(Boolean).join(" | "), { fontSize: 7.2, lineHeight: 1.2, textAlign: "justify", marginBottom: 5 })]
          : []),
        h(View, { style: { height: 3, backgroundColor: theme.primaryColor, marginBottom: 20 } }),
        text("APERÇU DE STYLE - SANS DONNÉES MÉTIER", { fontSize: 18, fontWeight: 700, color: theme.headingColor }),
        text("Ce document est un aperçu des réglages non enregistrés. Il ne constitue ni une facture, ni un bulletin, ni un justificatif.", { marginTop: 12, marginBottom: 22 }),
        h(View, { style: { backgroundColor: theme.tableHeaderColor, borderColor: theme.borderColor, borderWidth: 1, padding: 12 } },
          text("EN-TÊTE DE TABLEAU")),
        h(View, { style: { borderBottomColor: theme.borderColor, borderBottomWidth: 1, padding: 12 } },
          text("Aucune ligne métier chargée")),
        text("Police : " + theme.fontFamily + " - Style : " + theme.style, { marginTop: 22, color: theme.secondaryColor }),
        ...(theme.showPageNumbers ? [h(Text, {
          fixed: true,
          style: { position: "absolute", bottom: 16, right: theme.pageMargin, fontSize: 9 },
          render: ({ pageNumber, totalPages }: { pageNumber: number; totalPages: number }) => pageNumber + " / " + totalPages,
        })] : []),
      ),
    ));

    return new NextResponse(pdf as BodyInit, {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": 'inline; filename="apercu-style-magnisa.pdf"',
        "Content-Length": String(pdf.byteLength),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return new NextResponse("La génération de l'aperçu PDF a échoué. Vérifiez les réglages et réessayez.", {
      status: 500,
      headers: { "Cache-Control": "private, no-store" },
    });
  }
}
