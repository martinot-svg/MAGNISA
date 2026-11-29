import { NexusBadge, nexusLevelForRole, NEXUS_LEVELS } from "@/lib/nexus";

export function NexusMemberIdentity({
  role,
  jobTitle,
}: {
  role: string;
  jobTitle?: string | null;
}) {
  const level = nexusLevelForRole(role);
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 9 }}>
      <NexusBadge role={role} size={32} />
      <span style={{ display: "grid", gap: 2 }}>
        <strong style={{ fontSize: 12, letterSpacing: ".04em" }}>{NEXUS_LEVELS[level].label}</strong>
        <span style={{ fontSize: 12, opacity: .76 }}>{jobTitle || role}</span>
      </span>
    </span>
  );
}
