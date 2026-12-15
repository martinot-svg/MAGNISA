export type ComposePayload = {
  to: string;
  cc: string;
  bcc: string;
  subject: string;
  body: string;
  threadId?: string;
  inReplyTo?: string;
  references?: string;
  draftId?: string;
  requestId: string;
  customerId?: string;
  quoteId?: string;
  invoiceId?: string;
  projectId?: string;
  creditNoteId?: string;
  paymentId?: string;
  attachments: Array<{ data: Buffer; filename: string; mimeType: string }>;
};

function validEmail(email: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export const MAGNIBOX_COMPOSE_MAX_RECIPIENTS = 20;
export const MAGNIBOX_COMPOSE_MAX_ATTACHMENTS = 5;

function addresses(value: string) {
  return value
    .split(/[;,]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

export function validateComposeLimits(
  to: string,
  cc: string,
  bcc: string,
  attachmentCount: number,
): void {
  const recipientLists = [addresses(to), addresses(cc), addresses(bcc)];
  const allRecipients = recipientLists.flat();
  if (allRecipients.length > MAGNIBOX_COMPOSE_MAX_RECIPIENTS
    || allRecipients.some((email) => email.length > 254)) {
    throw new Error("Le nombre ou la longueur des destinataires dépasse la limite MAGNIBOX.");
  }
  const normalized = allRecipients.map((email) => email.toLowerCase());
  if (new Set(normalized).size !== normalized.length) {
    throw new Error("Un destinataire apparaît plusieurs fois dans le message.");
  }
  if (!Number.isInteger(attachmentCount) || attachmentCount < 0
    || attachmentCount > MAGNIBOX_COMPOSE_MAX_ATTACHMENTS) {
    throw new Error("Le message dépasse la limite de 5 pièces jointes.");
  }
}

export async function parseComposeForm(form: FormData): Promise<ComposePayload> {
  const to = String(form.get("to") || "").trim();
  const cc = String(form.get("cc") || "").trim();
  const bcc = String(form.get("bcc") || "").trim();
  const subject = String(form.get("subject") || "").trim();
  const body = String(form.get("body") || "").trim();

  const optional = (key: string) => {
    const value = String(form.get(key) || "").trim();
    return value || undefined;
  };

  const attachmentEntries = form.getAll("attachments").filter(
    (entry): entry is File => entry instanceof File && entry.size > 0,
  );
  validateComposeLimits(to, cc, bcc, attachmentEntries.length);

  const allRecipients = [...addresses(to), ...addresses(cc), ...addresses(bcc)];
  if (!addresses(to).length || allRecipients.some((email) => !validEmail(email))) {
    throw new Error("Adresse e-mail destinataire invalide.");
  }
  const requestId = optional("requestId");
  if (!requestId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) {
    throw new Error("Référence de demande invalide.");
  }
  if (!subject || subject.length > 180) throw new Error("Objet e-mail invalide.");
  if (!body || body.length > 50_000) throw new Error("Message e-mail invalide.");

  const attachments: ComposePayload["attachments"] = [];
  let total = 0;
  for (const entry of attachmentEntries) {
    if (!(entry instanceof File) || entry.size === 0) continue;
    total += entry.size;
    if (entry.size > 12 * 1024 * 1024 || total > 20 * 1024 * 1024) {
      throw new Error("Les pièces jointes dépassent la limite Magnibox de 20 Mo.");
    }
    const filename = entry.name.replace(/[\r\n"\\/]+/g, "_").slice(0, 180) || "piece-jointe";
    attachments.push({
      data: Buffer.from(await entry.arrayBuffer()),
      filename,
      mimeType: entry.type || "application/octet-stream",
    });
  }

  return {
    to,
    cc,
    bcc,
    subject,
    body,
    threadId: optional("threadId"),
    inReplyTo: optional("inReplyTo"),
    references: optional("references"),
    draftId: optional("draftId"),
    requestId,
    customerId: optional("customerId"),
    quoteId: optional("quoteId"),
    invoiceId: optional("invoiceId"),
    projectId: optional("projectId"),
    creditNoteId: optional("creditNoteId"),
    paymentId: optional("paymentId"),
    attachments,
  };
}

export function recipientEmails(value: string) {
  return addresses(value).map((item) => item.toLowerCase());
}
/**
 * Validate every optional business link before contacting Gmail.
 * UUID foreign keys alone prove existence, not tenant ownership.
 */
export async function validateComposeReferences(
  supabase: any,
  organizationId: string,
  compose: ComposePayload,
): Promise<void> {
  const references = [
    { table: "customers", id: compose.customerId },
    { table: "quotes", id: compose.quoteId },
    { table: "invoices", id: compose.invoiceId },
    { table: "projects", id: compose.projectId },
    { table: "credit_notes", id: compose.creditNoteId },
    { table: "payments", id: compose.paymentId },
  ] as const;

  const valid = await Promise.all(references.map(async ({ table, id }) => {
    if (!id) return true;
    const { data, error } = await supabase
      .from(table)
      .select("id")
      .eq("organization_id", organizationId)
      .eq("id", id)
      .maybeSingle();
    return !error && !!data;
  }));

  if (valid.some((value) => !value)) {
    throw new Error("Une référence métier est invalide ou n'appartient pas à cette entreprise.");
  }
}
