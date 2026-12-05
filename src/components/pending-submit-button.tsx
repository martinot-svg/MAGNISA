"use client";

import type { CSSProperties, ReactNode } from "react";
import { useFormStatus } from "react-dom";

export function PendingSubmitButton({
  children,
  pendingLabel = "Traitement en cours…",
  className = "button primary",
  disabled = false,
  style,
}: {
  children: ReactNode;
  pendingLabel?: string;
  className?: string;
  disabled?: boolean;
  style?: CSSProperties;
}) {
  const { pending } = useFormStatus();

  return (
    <button
      type="submit"
      className={className}
      disabled={disabled || pending}
      aria-busy={pending}
      style={style}
    >
      {pending ? pendingLabel : children}
    </button>
  );
}
