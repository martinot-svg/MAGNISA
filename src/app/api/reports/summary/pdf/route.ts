import {Report} from "@/lib/pdf/report";
import {canDocumentAction} from "@/lib/document-permissions";
import {NextResponse} from "next/server";
import {renderToBuffer} from "@react-pdf/renderer";
import {requireOrganization} from "@/lib/current-org";
import {hasPermission} from "@/lib/permissions";
import {resolveOrganizationLogoUrl} from "@/lib/storage/organization-logo";
import {pdfHttpResponse} from "@/lib/pdf/http-response";

export async function GET(request: Request) {
  const ctx = await requireOrganization();
  const search = new URL(request.url).searchParams;
  const printRequested = search.get("print") === "1";
  const downloadRequested = !printRequested && search.get("download") === "1";
  const documentPermission = printRequested ? "documents.print" : "documents.export";
  if (!(await hasPermission(ctx, "reports.export")) || !(await canDocumentAction(ctx, documentPermission, "report"))) {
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

  return pdfHttpResponse(buffer, "rapport-magnisa", downloadRequested ? "attachment" : "inline");
}
