import { NextRequest, NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { requireOrganization } from "@/lib/current-org";
import { assertPermission } from "@/lib/permissions";
import {
  buildMimeMessage,
  getGmailAccess,
  sendGmailDraft,
  sendGmailRaw,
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
    const form = await readBoundedComposeForm(request);
    const compose = await parseComposeForm(form);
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
      "magnibox_reserve_gmail_send",
      {
        p_org: organizationId,
        p_connection: connection.id,
        p_request_key: compose.requestId,
        p_request_digest: requestDigest,
      },
    );
    if (reservationError) throw new Error("Impossible de réserver l'envoi MAGNIBOX : " + reservationError.message);
    const reservation = Array.isArray(reservationData) ? reservationData[0] : reservationData;
    if (!reservation) throw new Error("Réservation d'envoi MAGNIBOX introuvable.");

    let sent: { id: string; threadId: string };
    if (reservation.is_new === true) {
      if (compose.draftId) {
        await updateGmailDraft(accessToken, compose.draftId, raw, compose.threadId);
        const draftSent = await sendGmailDraft(accessToken, compose.draftId);
        sent = { id: draftSent.id, threadId: draftSent.threadId };
      } else {
        sent = await sendGmailRaw(accessToken, raw, compose.threadId);
      }

      const { error: completionError } = await supabase.rpc("magnibox_complete_gmail_send", {
        p_org: organizationId,
        p_request_key: compose.requestId,
        p_request_digest: requestDigest,
        p_provider_message_id: sent.id,
        p_provider_thread_id: sent.threadId,
      });
      if (completionError) {
        throw new Error("Gmail a accepté le message, mais la confirmation durable est en attente. Ne relance pas avec une nouvelle référence.");
      }
    } else if (reservation.status === "sent"
      && typeof reservation.provider_message_id === "string"
      && typeof reservation.provider_thread_id === "string") {
      // Provider success was recorded before history projection. A retry repairs
      // email_history without submitting the same message to Gmail again.
      sent = {
        id: reservation.provider_message_id,
        threadId: reservation.provider_thread_id,
      };
    } else {
      return NextResponse.json({
        error: "Cette demande est déjà en cours ou son résultat Gmail est incertain. Aucun nouvel envoi automatique n'a été effectué.",
        state: "pending",
      }, { status: 409 });
    }

    const allRecipientEmails = [
      ...recipientEmails(compose.to),
      ...recipientEmails(compose.cc),
      ...recipientEmails(compose.bcc),
    ];
    const matchedCustomer = compose.customerId
      ? { id: compose.customerId }
      : await matchCustomerByEmails(supabase, organizationId, allRecipientEmails);

    await recordMailHistory({
      organizationId,
      connectionId: connection.id,
      provider: "google",
      providerMessageId: sent.id,
      providerThreadId: sent.threadId,
      direction: "outgoing",
      fromEmail: connection.email,
      toEmails: recipientEmails(compose.to),
      ccEmails: recipientEmails(compose.cc),
      subject: compose.subject,
      snippet: compose.body.slice(0, 240),
      occurredAt: new Date().toISOString(),
      customerId: matchedCustomer?.id || null,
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
      messageId: sent.id,
      threadId: sent.threadId,
      from: connection.email,
    });
  } catch (error) {
    console.error("MAGNIBOX send failed", error);
    const message = error instanceof Error ? error.message : "Envoi impossible.";
    const status = error instanceof MagniboxComposeBodyTooLargeError ? 413 : message.toLowerCase().includes("limite de débit gmail") ? 429 : message.includes("non autorisée") || message.includes("permission") ? 403 : message.includes("autre message") || message.includes("associée") ? 409 : message.includes("invalide") || message.includes("limite") || message.includes("destinataire") || message.includes("apparaît plusieurs fois") ? 400 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
