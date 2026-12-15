import {canDocumentAction} from "@/lib/document-permissions";
import { NextRequest, NextResponse } from "next/server";
import { requireOrganization } from "@/lib/current-org";
import { assertPermission } from "@/lib/permissions";
import { renderPdf } from "@/lib/pdf/document";
import { buildMimeMessage, getGmailAccess, sendGmailRaw } from "@/lib/google/gmail";
import { recordMailHistory } from "@/lib/magnibox/history";
import { resolveOrganizationLogoUrl } from "@/lib/storage/organization-logo";

function validEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ type: string; id: string }> },
) {
  try {
    const { type, id } = await params;
    if (!["quote", "invoice"].includes(type)) {
      return NextResponse.json({ error: "Type de document invalide." }, { status: 400 });
    }

    const ctx = await requireOrganization();
    await assertPermission(ctx, type === "quote" ? "sales.view" : "billing.view");
    await assertPermission(ctx, "email.send");
    if(!(await canDocumentAction(ctx,"documents.export",type as "quote"|"invoice")))return NextResponse.json({error:"Export non autorisé."},{status:403});
    const { supabase, organizationId, user } = ctx;

    const payload = (await request.json().catch((): null => null)) as
      { to?: string; subject?: string; body?: string } | null;

    const to = String(payload?.to || "").trim().toLowerCase();
    const subject = String(payload?.subject || "").trim();
    const body = String(payload?.body || "").trim();

    if (!validEmail(to)) {
      return NextResponse.json({ error: "Adresse e-mail destinataire invalide." }, { status: 400 });
    }
    if (!subject || subject.length > 180) {
      return NextResponse.json({ error: "Objet e-mail invalide." }, { status: 400 });
    }
    if (!body || body.length > 20_000) {
      return NextResponse.json({ error: "Message e-mail invalide." }, { status: 400 });
    }

    const isQuote = type === "quote";
    const table = isQuote ? "quotes" : "invoices";
    const lineTable = isQuote ? "quote_lines" : "invoice_lines";
    const fk = isQuote ? "quote_id" : "invoice_id";

    const [{ data: doc }, { data: lines }, { data: org }, { data: settings }, { data: template }, { data: snapshot }] =
      await Promise.all([
        supabase
          .from(table)
          .select("*,customers(name,email)")
          .eq("organization_id", organizationId)
          .eq("id", id)
          .maybeSingle(),
        supabase
          .from(lineTable)
          .select("*")
          .eq("organization_id", organizationId)
          .eq(fk, id)
          .order("sort_order"),
        supabase
          .from("organizations")
          .select("name,currency")
          .eq("id", organizationId)
          .single(),
        supabase
          .from("company_settings_member_view")
          .select("*")
          .eq("organization_id", organizationId)
          .maybeSingle(),
        supabase
          .from("document_templates")
          .select("configuration")
          .eq("organization_id", organizationId)
          .eq("document_type", type)
          .eq("is_default", true)
          .limit(1)
          .maybeSingle(),
        supabase
          .from("document_appearance_snapshots")
          .select("appearance")
          .eq("organization_id", organizationId)
          .eq("document_type", type)
          .eq("document_id", id)
          .maybeSingle(),
      ]);

    if (!doc) {
      return NextResponse.json({ error: "Document introuvable." }, { status: 404 });
    }

    const captured = snapshot?.appearance as { company?: Record<string, any>; template?: Record<string, any> } | undefined;
    const isFinalized = String(doc.status || "").toLowerCase() !== "draft";
    const appearance = isFinalized ? captured : undefined;
    const visual = appearance?.company || settings;
    // Keep emailed PDFs visually consistent with downloaded PDFs, including legacy snapshots.
    const logoUrl = await resolveOrganizationLogoUrl(supabase, visual || {}, settings || {});
    const pdfBuffer = await renderPdf({
      type: isQuote ? "DEVIS" : "FACTURE",
      number: doc.number,
      company: visual?.trade_name || visual?.legal_name || org?.name || "Entreprise",
      slogan: visual?.slogan,
      companyAddress: visual?.address,
      logoUrl,
      taxId: visual?.tax_id,
      statId: visual?.stat_id,
      registryId: visual?.registry_id,
      bankDetails: visual?.bank_details,
      customer: doc.customers?.name || "Client",
      issueDate: doc.issue_date,
      dueDate: isQuote ? doc.valid_until : doc.due_date,
      lines: (lines || []).map((line: any) => ({
        description: line.description,
        quantity: Number(line.quantity),
        unitPrice: Number(line.unit_price),
        discountPct: Number(line.discount_pct),
        taxRate: Number(line.tax_rate),
        total: Number(line.line_total),
      })),
      subtotal: Number(doc.subtotal),
      discountTotal: Number(doc.discount_total || 0),
      taxTotal: Number(doc.tax_total),
      total: Number(doc.total),
      paidAmount: isQuote ? undefined : Number(doc.paid_amount || 0),
      balanceDue: isQuote ? undefined : Number(doc.balance_due || 0),
      currency: org?.currency || "MGA",
      paymentTerms: visual?.payment_terms,
      legalMentions: visual?.legal_mentions,
      theme: visual?.document_theme || undefined,
      template: appearance ? appearance.template : template?.configuration || undefined,
    });

    const { connection, accessToken } = await getGmailAccess(organizationId, user.id);
    const raw = buildMimeMessage({
      from: connection.email,
      to,
      subject,
      body,
      pdf: Buffer.from(pdfBuffer),
      filename: `${doc.number}.pdf`,
    });

    const sent = await sendGmailRaw(accessToken, raw);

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
      quoteId: isQuote ? doc.id : doc.quote_id || null,
      invoiceId: isQuote ? null : doc.id,
      attachmentNames: [`${doc.number}.pdf`],
      createdBy: user.id,
    });

    return NextResponse.json({
      ok: true,
      messageId: sent.id,
      from: connection.email,
    });
  } catch (error) {
    console.error("Document Gmail send failed", error);
    const message = error instanceof Error ? error.message : "Envoi impossible.";
    const status = message.includes("non autorisée") || message.includes("permission") ? 403 : message.includes("Aucun compte Gmail") || message.includes("connexion Gmail") ? 409 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
