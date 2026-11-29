import {
  Crown,
  Eye,
  Medal,
  Settings2,
  Shield,
} from "lucide-react";

export type NexusLevel =
  | "SOVEREIGN"
  | "GOVERNOR"
  | "COMMANDER"
  | "OPERATOR"
  | "OBSERVER";

export const NEXUS_LEVELS: Record<NexusLevel, {
  label: string;
  color: string;
  description: string;
  roles: string[];
}> = {
  SOVEREIGN: {
    label: "SOVEREIGN",
    color: "#C99A24",
    description: "Propriété de l'organisation",
    roles: ["owner"],
  },
  GOVERNOR: {
    label: "GOVERNOR",
    color: "#2474D2",
    description: "Administration générale",
    roles: ["admin"],
  },
  COMMANDER: {
    label: "COMMANDER",
    color: "#8052C7",
    description: "Direction et supervision",
    roles: ["director", "finance_manager"],
  },
  OPERATOR: {
    label: "OPERATOR",
    color: "#249B62",
    description: "Exécution opérationnelle",
    roles: ["accountant", "sales", "cashier", "hr", "employee"],
  },
  OBSERVER: {
    label: "OBSERVER",
    color: "#737B87",
    description: "Consultation et audit",
    roles: ["auditor", "viewer"],
  },
};

export const TECHNICAL_ROLE_LABELS: Record<string, string> = {
  owner: "Propriétaire",
  admin: "Administrateur",
  director: "Directeur",
  finance_manager: "Responsable financier",
  accountant: "Comptable",
  sales: "Commercial",
  cashier: "Caissier",
  hr: "Ressources humaines",
  auditor: "Auditeur",
  employee: "Employé",
  viewer: "Consultation seule",
};

export function nexusLevelForRole(role: string): NexusLevel {
  return (Object.entries(NEXUS_LEVELS).find(([, value]) =>
    value.roles.includes(role),
  )?.[0] ?? "OBSERVER") as NexusLevel;
}

export function NexusBadge({ role, size = 34 }: { role: string; size?: number }) {
  const level = nexusLevelForRole(role);
  const meta = NEXUS_LEVELS[level];
  const iconSize = Math.max(15, Math.round(size * 0.48));
  const Icon = {
    SOVEREIGN: Crown,
    GOVERNOR: Shield,
    COMMANDER: Medal,
    OPERATOR: Settings2,
    OBSERVER: Eye,
  }[level];

  return (
    <span
      title={`${meta.label} · ${meta.description}`}
      aria-label={`Niveau NEXUS ${meta.label}`}
      style={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        width: size,
        height: size,
        minWidth: size,
        borderRadius: "50%",
        background: meta.color,
        color: "#fff",
        verticalAlign: "middle",
      }}
    >
      <Icon size={iconSize} strokeWidth={2.2} aria-hidden="true" />
    </span>
  );
}
