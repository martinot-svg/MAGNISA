import {canDocumentAction} from "@/lib/document-permissions";
import { NextRequest, NextResponse } from "next/server";
import { requireOrganization } from "@/lib/current-org";
import { assertPermission } from "@/lib/permissions";
import { renderPdf } from "@/lib/pdf/document";
import { buildMimeMessage, getGmailAccess, sendGmailRaw } from "@/lib/google/gmail";
import { recordMailHistory } from "@/lib/magnibox/history";
import {loadCommercialDocument} from "@/lib/documents/load-commercial-document";
import {buildCommercialPdfData} from "@/lib/documents/commercial-pdf";
import {isValidEmailAddress} from "@/lib/email-validation";
import {isValidPdfBuffer, sanitizePdfFilename} from "@/lib/pdf/http-response";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ type: string; id: string }> },
) {
  try {
    const { type, id } = await params;
    if (type !== "quote" && type !== "invoice") {
      return NextResponse.json({ error: "Type de document invalide." }, { status: 400 });
    }

    const ctx = await requireOrganization();
    await assertPermission(ctx, type === "quote" ? "sales.view" : "billing.view");
    await assertPermission(ctx, "email.send");
    if (!(await canDocumentAction(ctx, "documents.export", type))) {
      return NextResponse.json({ error: "Export non autorisé." }, { status: 403 });
    }
    const { supabase, organizationId, user } = ctx;

    const payload = (await request.json().catch((): null => null)) as
      { to?: string; subject?: string; body?: string } | null;
    const to = String(payload?.to || "").trim().toLowerCase();
    const subject = String(payload?.subject || "").trim();
    const body = String(payload?.body || "").trim();

    if (!isValidEmailAddress(to)) {
      return NextResponse.json({ error: "Adresse e-mail destinataire invalide." }, { status: 400 });
    }
    if (!subject || subject.length > 180) {
      return NextResponse.json({ error: "Objet e-mail invalide." }, { status: 400 });
    }
    if (!body || body.length > 20_000) {
      return NextResponse.json({ error: "Message e-mail invalide." }, { status: 400 });
    }

    const loaded = await loadCommercialDocument(supabase, organizationId, type, id);
    if (!loaded) {
      return NextResponse.json({ error: "Document introuvable." }, { status: 404 });
    }

    // Normalize this single organization-scoped load once. The attachment now
    // consumes the exact PdfData contract used by preview, download and print.
    const { data, filename: documentFilename } = await buildCommercialPdfData(supabase, loaded, type);
    const pdfBuffer = await renderPdf(data);
    if (!isValidPdfBuffer(pdfBuffer)) {
      throw new Error("Le PDF généré est vide ou invalide.");
    }

    const { connection, accessToken } = await getGmailAccess(organizationId, user.id);
    const filename = sanitizePdfFilename(documentFilename);
    const raw = buildMimeMessage({
      from: connection.email,
      to,
      subject,
      body,
      pdf: Buffer.from(pdfBuffer),
      filename,
    });
    const sent = await sendGmailRaw(accessToken, raw);

    // The database transition follows confirmed provider acceptance, never a UI click.
    if (type === "quote") {
      const { error: stateError } = await supabase.rpc("mark_quote_sent", {
        p_org: organizationId,
        p_quote: id,
      });
      if (stateError) {
        console.error("Quote was accepted by Gmail but its sent state could not be persisted", {
          quoteId: id,
          providerMessageId: sent.id,
          error: stateError.message,
        });
        return NextResponse.json(
          { error: "E-mail envoyé, mais le statut du devis n'a pas pu être actualisé. Vérifiez le devis avant tout nouvel envoi." },
          { status: 409 },
        );
      }
    }

    const doc = loaded.doc;
    await recordMailHistory({
      organizationId,
      connectionId: connection.id,
      provider: "google",
      providerMessageId: sent.id,
      providerThreadId: sent.threadId,
      direction: "outgoing",
      fromEmail: connection.email,
      toEmails: [to],
      subject,
      snippet: body.slice(0, 240),
      occurredAt: new Date().toISOString(),
      customerId: doc.customer_id || null,
      quoteId: type === "quote" ? doc.id : doc.quote_id || null,
      invoiceId: type === "invoice" ? doc.id : null,
      attachmentNames: [filename],
      createdBy: user.id,
    });

    return NextResponse.json({ ok: true, messageId: sent.id, from: connection.email });
  } catch (error) {
    console.error("Document Gmail send failed", error);
    const message = error instanceof Error ? error.message : "Envoi impossible.";
    const status = message.includes("non autorisée") || message.includes("permission") ? 403 : message.includes("Aucun compte Gmail") || message.includes("connexion Gmail") ? 409 : 500;
    return NextResponse.json({ error: status === 500 ? "Envoi impossible. Vérifiez les données du document et la connexion Gmail." : message }, { status });
  }
}
