import {canDocumentAction} from "@/lib/document-permissions";

import {hasPermission} from "@/lib/permissions";

import {NextResponse} from "next/server";

import {requireOrganization} from "@/lib/current-org";

import {renderPdf} from "@/lib/pdf/document";

import {loadCommercialDocument} from "@/lib/documents/load-commercial-document";

import {buildCommercialPdfData} from "@/lib/documents/commercial-pdf";

import {pdfHttpResponse} from "@/lib/pdf/http-response";

type DocumentType = "quote" | "invoice";

export async function GET(

  request: Request,

  { params }: { params: Promise<{ type: string; id: string }> },

) {

  const { type, id } = await params;

  if (type !== "quote" && type !== "invoice") {

    return new NextResponse("Type de document invalide.", { status: 400 });

  }

  const ctx = await requireOrganization();

  const { supabase, organizationId } = ctx;

  const documentType = type as DocumentType;

  const printRequested = new URL(request.url).searchParams.get("print") === "1";

  const documentActionAllowed = await canDocumentAction(

    ctx,

    printRequested ? "documents.print" : "documents.export",

    documentType,

  );

  const allowed =

    documentActionAllowed &&

    (await hasPermission(ctx, type === "quote" ? "sales.view" : "billing.view"));

  if (!allowed) return new NextResponse("Accès interdit.", { status: 403 });

  let stage: "loading" | "rendering" = "loading";

  try {

    const loaded = await loadCommercialDocument(supabase, organizationId, documentType, id);

    if (!loaded) return new NextResponse("Document introuvable.", { status: 404 });

    stage = "rendering";

    const { data, filename } = await buildCommercialPdfData(supabase, loaded, documentType);

    const buffer = await renderPdf(data);

    const download =

      !printRequested && new URL(request.url).searchParams.get("download") === "1";

    return pdfHttpResponse(buffer, filename, download ? "attachment" : "inline");

  } catch (error) {

    console.error("Commercial document PDF generation failed", error);

    return new NextResponse(

      stage === "loading"

        ? "Impossible de charger toutes les données nécessaires au document."

        : "Impossible de générer le document PDF. Vérifiez le modèle documentaire.",

      { status: 500, headers: { "Cache-Control": "private, no-store" } },

    );

  }

}