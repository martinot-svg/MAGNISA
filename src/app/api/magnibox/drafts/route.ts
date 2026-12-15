import { NextRequest, NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { requireOrganization } from "@/lib/current-org";
import { assertPermission } from "@/lib/permissions";
import {
  buildMimeMessage,
  createGmailDraft,
  getGmailAccess,
  updateGmailDraft,
} from "@/lib/google/gmail";
import { matchCustomerByEmails, recordMailHistory } from "@/lib/magnibox/history";
import { parseComposeForm, recipientEmails, validateComposeReferences } from "@/lib/magnibox/compose";
import { MagniboxComposeBodyTooLargeError, readBoundedComposeForm } from "@/lib/magnibox/form-request";

export async function POST(request: NextRequest) {
  try {
    const ctx = await requireOrganization();
    await assertPermission(ctx, "email.send");
    const { organizationId, user, supabase } = ctx;
    const compose = await parseComposeForm(await readBoundedComposeForm(request));
    await validateComposeReferences(supabase, organizationId, compose);
    const { connection, accessToken } = await getGmailAccess(organizationId, user.id);

    const raw = buildMimeMessage({
      from: connection.email,
      to: compose.to,
      cc: compose.cc || undefined,
      bcc: compose.bcc || undefined,
      subject: compose.subject,
      body: compose.body,
      attachments: compose.attachments,
      inReplyTo: compose.inReplyTo,
      references: compose.references,
    });

    const requestDigest = createHash("sha256").update(JSON.stringify({
      version: 1,
      connectionId: connection.id,
      to: recipientEmails(compose.to),
      cc: recipientEmails(compose.cc),
      bcc: recipientEmails(compose.bcc),
      subject: compose.subject,
      body: compose.body,
      threadId: compose.threadId || null,
      inReplyTo: compose.inReplyTo || null,
      references: compose.references || null,
      draftId: compose.draftId || null,
      customerId: compose.customerId || null,
      quoteId: compose.quoteId || null,
      invoiceId: compose.invoiceId || null,
      projectId: compose.projectId || null,
      creditNoteId: compose.creditNoteId || null,
      paymentId: compose.paymentId || null,
      attachments: compose.attachments.map((file) => ({
        filename: file.filename,
        mimeType: file.mimeType,
        size: file.data.length,
        sha256: createHash("sha256").update(file.data).digest("hex"),
      })),
    })).digest("hex");

    const { data: reservationData, error: reservationError } = await supabase.rpc(
      "magnibox_reserve_gmail_draft",
      {
        p_org: organizationId,
        p_connection: connection.id,
        p_request_key: compose.requestId,
        p_request_digest: requestDigest,
      },
    );
    if (reservationError) throw new Error("Impossible de réserver le brouillon MAGNIBOX : " + reservationError.message);
    const reservation = Array.isArray(reservationData) ? reservationData[0] : reservationData;
    if (!reservation) throw new Error("Réservation de brouillon MAGNIBOX introuvable.");

    let draftId: string;
    let providerMessageId: string | null;
    let providerThreadId: string | null;
    if (reservation.is_new === true) {
      const draft = compose.draftId
        ? await updateGmailDraft(accessToken, compose.draftId, raw, compose.threadId)
        : await createGmailDraft(accessToken, raw, compose.threadId);
      draftId = draft.id;
      providerMessageId = draft.message?.id || null;
      providerThreadId = draft.message?.threadId || compose.threadId || null;

      const { error: completionError } = await supabase.rpc("magnibox_complete_gmail_draft", {
        p_org: organizationId,
        p_request_key: compose.requestId,
        p_request_digest: requestDigest,
        p_draft_id: draftId,
        p_provider_message_id: providerMessageId,
        p_provider_thread_id: providerThreadId,
      });
      if (completionError) {
        throw new Error("Gmail a accepté le brouillon, mais sa confirmation durable est en attente. Ne relance pas avec une nouvelle référence.");
      }
    } else if (reservation.status === "saved" && typeof reservation.draft_id === "string") {
      // A confirmed retry repairs email_history without creating or updating
      // another provider draft.
      draftId = reservation.draft_id;
      providerMessageId = typeof reservation.provider_message_id === "string"
        ? reservation.provider_message_id : null;
      providerThreadId = typeof reservation.provider_thread_id === "string"
        ? reservation.provider_thread_id : compose.threadId || null;
    } else {
      return NextResponse.json({
        error: "Cette demande de brouillon est déjà en cours ou son résultat Gmail est incertain. Aucun nouveau brouillon automatique n'a été créé.",
        state: "pending",
      }, { status: 409 });
    }

    const recipientList = [
      ...recipientEmails(compose.to),
      ...recipientEmails(compose.cc),
      ...recipientEmails(compose.bcc),
    ];
    const customer = compose.customerId
      ? { id: compose.customerId }
      : await matchCustomerByEmails(supabase, organizationId, recipientList);

    const historyMessageId = providerMessageId || `draft:${draftId}`;
    await recordMailHistory({
      organizationId,
      connectionId: connection.id,
      provider: "google",
      providerMessageId: historyMessageId,
      providerThreadId,
      direction: "draft",
      fromEmail: connection.email,
      toEmails: recipientEmails(compose.to),
      ccEmails: recipientEmails(compose.cc),
      subject: compose.subject,
      snippet: compose.body.slice(0, 240),
      customerId: customer?.id || null,
      quoteId: compose.quoteId || null,
      invoiceId: compose.invoiceId || null,
      projectId: compose.projectId || null,
      creditNoteId: compose.creditNoteId || null,
      paymentId: compose.paymentId || null,
      attachmentNames: compose.attachments.map((file) => file.filename),
      createdBy: user.id,
    });

    return NextResponse.json({
      ok: true,
      draftId,
      messageId: providerMessageId,
    });
  } catch (error) {
    console.error("MAGNIBOX draft failed", error);
    const message = error instanceof Error ? error.message : "Impossible d'enregistrer le brouillon.";
    const status = error instanceof MagniboxComposeBodyTooLargeError ? 413 : message.toLowerCase().includes("limite de débit gmail") ? 429 : message.includes("non autorisée") || message.includes("permission") ? 403 : message.includes("invalide") || message.includes("limite") || message.includes("destinataire") || message.includes("apparaît plusieurs fois") ? 400 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
