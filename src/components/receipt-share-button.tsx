"use client";

import { useState } from "react";

export function ReceiptShareButton({ receiptId }: { receiptId: string }) {
  const [loading, setLoading] = useState(false);
  const [shareUrl, setShareUrl] = useState("");
  const [error, setError] = useState("");

  async function createShare() {
    setLoading(true);
    setError("");
    setShareUrl("");
    try {
      const response = await fetch(`/api/receipts/${receiptId}/share`, { method: "POST" });
      const payload = await response.json();
      if (!response.ok || !payload.url) throw new Error(payload.error || "Impossible de créer le lien.");
      setShareUrl(payload.url);
      try { await navigator.clipboard.writeText(payload.url); } catch { /* URL remains selectable below. */ }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Une erreur est survenue.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="receiptShare">
      <button className="button" type="button" onClick={createShare} disabled={loading}>
        {loading ? "Création…" : "Lien public"}
      </button>
      {shareUrl && <input aria-label="Lien public du reçu" readOnly value={shareUrl} onFocus={(event) => event.currentTarget.select()} />}
      {error && <span role="alert">{error}</span>}
    </div>
  );
}
