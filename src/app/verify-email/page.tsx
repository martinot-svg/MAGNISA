import { Suspense } from "react";
import { BrandMark } from "@/components/brand-mark";
import VerifyEmailClient from "./verify-email-client";

export default function VerifyEmailPage() {
  return (
    <Suspense
      fallback={
        <main className="auth authPremium">
          <BrandMark />
          <p className="muted">Chargement de la vérification…</p>
        </main>
      }
    >
      <VerifyEmailClient />
    </Suspense>
  );
}
