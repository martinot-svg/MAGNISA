"use client";

import { useState } from "react";

export function ReceiptShareButton({ receiptId }: { receiptId: string }) {
  const [loading, setLoading] = useState(false);
  const [shareId, setShareId] = useState("");
  const [shareUrl, setShareUrl] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function createShare() {
    setLoading(true); setError(""); setNotice(""); setShareUrl(""); setShareId("");
    try {
      const response = await fetch(`/api/receipts/${receiptId}/share`, { method: "POST" });
      const payload = await response.json();
      if (!response.ok || !payload.url || !payload.id) throw new Error(payload.error || "Impossible de créer le lien.");
      setShareId(payload.id); setShareUrl(payload.url);
      try { await navigator.clipboard.writeText(payload.url); setNotice("Lien copié · valable 7 jours"); }
      catch { setNotice("Lien créé · copiez-le depuis le champ ci-dessous · valable 7 jours"); }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Une erreur est survenue.");
    } finally { setLoading(false); }
  }

  async function revokeShare() {
    if (!shareId) return;
    setLoading(true); setError(""); setNotice("");
    try {
      const response = await fetch(`/api/receipts/shares/${shareId}/revoke`, { method: "POST" });
      const payload = await response.json();
      if (!response.ok || payload.revoked !== true) throw new Error(payload.error || "Impossible de révoquer le lien.");
      setShareId(""); setShareUrl(""); setNotice("Lien révoqué.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Une erreur est survenue.");
    } finally { setLoading(false); }
  }

  return (
    <div className="receiptShare">
      <button className="button" type="button" onClick={createShare} disabled={loading}>
        {loading ? "Traitement…" : "Lien public"}
      </button>
      {shareUrl && <input aria-label="Lien public du reçu" readOnly value={shareUrl} onFocus={(event) => event.currentTarget.select()} />}
      {shareId && <button className="button" type="button" onClick={revokeShare} disabled={loading}>Révoquer</button>}
      {notice && <span role="status">{notice}</span>}
      {error && <span role="alert">{error}</span>}
    </div>
  );
}
