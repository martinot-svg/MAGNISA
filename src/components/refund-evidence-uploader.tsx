"use client";

import { useState } from "react";

export function RefundEvidenceUploader({ refundId }: { refundId: string }) {
  const [file, setFile] = useState<File | null>(null);
  const [reason, setReason] = useState("Justificatif de décaissement du remboursement");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function upload() {
    if (!file || reason.trim().length < 3) {
      setMessage("Sélectionne un fichier et renseigne un motif.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const body = new FormData();
      body.set("file", file);
      body.set("reason", reason.trim());
      const response = await fetch(`/api/refunds/${refundId}/evidence`, { method: "POST", body });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Archivage du justificatif impossible.");
      setMessage(`Justificatif archivé — version ${result.version}, SHA-256 ${result.sha256.slice(0, 12)}…`);
      setFile(null);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Archivage du justificatif impossible.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="field" aria-label="Archivage du justificatif de remboursement">
      <strong>Justificatif obligatoire</strong>
      <p className="muted">PDF, JPEG ou PNG réel, 10 Mo maximum. Le fichier sera conservé dans l’archive privée avant le décaissement.</p>
      <input type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
        onChange={(event) => setFile(event.target.files?.[0] || null)} disabled={busy} />
      <label htmlFor={`refund-evidence-reason-${refundId}`}>Motif de conservation</label>
      <input id={`refund-evidence-reason-${refundId}`} value={reason}
        onChange={(event) => setReason(event.target.value)} maxLength={500} disabled={busy} />
      <button type="button" className="button" onClick={upload} disabled={busy || !file}>
        {busy ? "Archivage…" : "Archiver le justificatif"}
      </button>
      {message && <p className="muted" role="status">{message}</p>}
    </section>
  );
}
