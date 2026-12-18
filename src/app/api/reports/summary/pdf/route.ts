import {Report} from "@/lib/pdf/report";
import {canDocumentAction} from "@/lib/document-permissions";
import {NextResponse} from "next/server";
import {renderToBuffer} from "@react-pdf/renderer";
import {requireOrganization} from "@/lib/current-org";
import {hasPermission} from "@/lib/permissions";
import {resolveOrganizationLogoUrl} from "@/lib/storage/organization-logo";

export async function GET() {
  const ctx = await requireOrganization();
  if (!(await hasPermission(ctx, "reports.export")) || !(await canDocumentAction(ctx, "documents.export", "report"))) {
    return new NextResponse("Accès interdit", { status: 403 });
  }

  const {supabase, organizationId} = ctx;
  const [metricsResult, organizationResult, settingsResult, templateResult] = await Promise.all([
    supabase.rpc("dashboard_metrics", {p_org: organizationId}),
    supabase.from("organizations").select("name,currency").eq("id", organizationId).single(),
    supabase.from("company_settings_member_view")
      .select("trade_name,legal_name,slogan,address,phone,email,website,tax_id,stat_id,registry_id,bank_details,legal_mentions,document_theme,logo_url,logo_storage_path,logo_inverse_storage_path")
      .eq("organization_id", organizationId).maybeSingle(),
    supabase.from("document_templates").select("configuration")
      .eq("organization_id", organizationId).eq("document_type", "report")
      .eq("is_default", true).limit(1).maybeSingle(),
  ]);

  if (metricsResult.error || organizationResult.error || settingsResult.error || templateResult.error) {
    console.error("Report PDF data loading failed", {
      metrics: metricsResult.error?.message,
      organization: organizationResult.error?.message,
      settings: settingsResult.error?.message,
      template: templateResult.error?.message,
    });
    return new NextResponse("Impossible de charger toutes les données nécessaires au rapport PDF.", {
      status: 500,
      headers: {"Cache-Control": "private, no-store"},
    });
  }
  if (!organizationResult.data) {
    return new NextResponse("Organisation introuvable.", {status: 404});
  }

  const settings = settingsResult.data;
  const logoUrl = await resolveOrganizationLogoUrl(supabase, settings || {});
  let buffer: Buffer;
  try {
    buffer = await renderToBuffer(
      Report({
        company: settings?.trade_name || settings?.legal_name || organizationResult.data.name || "Entreprise",
        currency: organizationResult.data.currency || "MGA",
        m: metricsResult.data || {},
        themeInput: settings?.document_theme,
        template: templateResult.data?.configuration,
        logoUrl,
        companyDetails: settings || undefined,
      }),
    );
  } catch (error) {
    console.error("Report PDF rendering failed", error);
    return new NextResponse("La génération du rapport PDF a échoué.", {
      status: 500,
      headers: {"Cache-Control": "private, no-store"},
    });
  }

  if (!Buffer.isBuffer(buffer) || buffer.byteLength === 0) {
    return new NextResponse("Le moteur documentaire a produit un PDF vide ou invalide.", {
      status: 500,
      headers: {"Cache-Control": "private, no-store"},
    });
  }

  return new NextResponse(buffer as BodyInit, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": 'inline; filename="rapport-magnisa.pdf"',
      "Content-Length": String(buffer.byteLength),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
