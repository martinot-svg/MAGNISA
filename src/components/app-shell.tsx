import { FormDialog } from "@/components/form-dialog";
import { signOut } from "@/server/actions/auth";
import { returnToPersonalSpaceAction } from "@/server/actions/organization";
import { requireOrganization } from "@/lib/current-org";
import { FEATURE_CATALOG, type FeatureKey } from "@/lib/features";
import { getEffectivePermissions, type Permission } from "@/lib/permissions";
import { NotificationBell } from "@/components/notification-bell";
import { AppWorkspace, type WorkspaceLink } from "@/components/app-workspace";

const featurePermission: Partial<Record<FeatureKey, Permission>> = {
  prospects: "sales.view",
  clients: "billing.view",
  services: "sales.view",
  resource_reservations: "orders.manage",
  projects: "sales.view",
  quotes: "sales.view",
  orders: "sales.view",
  recurring_services: "sales.view",
  invoices: "billing.view",
  receipts: "treasury.view",
  payments: "treasury.view",
  expenses: "treasury.view",
  treasury: "treasury.view",
  debts: "finance.view",
  partner_accounts: "finance.view",
  loans: "finance.view",
  payroll: "payroll.view",
  tax_social: "finance.view",
  budget: "finance.view",
  smart_analysis: "finance.view",
  suppliers: "suppliers.view",
  inventory: "inventory.view",
  stock_operations: "inventory.view",
  procurement: "inventory.view",
  customer_mandates: "suppliers.view",
  accounting: "accounting.view",
  immobilisations: "accounting.view",
  financial_statements: "accounting.view",
  reports: "reports.view",
  document_templates: "settings.manage",
  audit: "audit.view",
  users: "users.manage",
  settings: "settings.manage",
};

type AppSubmodule = { key: string; label: string; href: string; children?: AppSubmodule[] };

export async function AppShell({ children }: { children: React.ReactNode }) {
  const ctx = await requireOrganization();
  const { supabase, organizationId, user } = ctx;

  const [{ data: rowsData, error: featuresError }, permissions, { count: unreadCount = 0 }, { data: profileData }, { data: userCurrencyData }, { data: orgCurrencyData }, { data: currencyRateRows }] =
    await Promise.all([
      supabase
        .from("organization_features")
        .select("feature_key,enabled")
        .eq("organization_id", organizationId),
      getEffectivePermissions(ctx),
      supabase
        .from("notifications")
        .select("id", { count: "exact", head: true })
        .eq("organization_id", organizationId)
        .eq("recipient_user_id", user.id)
        .is("read_at", null)
        .is("archived_at", null),
      supabase
        .from("profiles")
        .select("full_name,username,email")
        .eq("id", user.id)
        .maybeSingle(),
      supabase.from("user_display_preferences").select("display_currency").eq("user_id", user.id).maybeSingle(),
      supabase.from("organization_display_preferences").select("display_currency").eq("organization_id", organizationId).maybeSingle(),
      supabase.from("currency_exchange_rates")
        .select("base_currency,quote_currency,rate,rate_date,checked_at,source_code,source_label,source_url")
        .eq("source_code", "BFM_REFERENCE")
        .order("rate_date", { ascending: false })
        .order("checked_at", { ascending: false })
        .limit(10),
    ]);
  const profileName = profileData?.full_name?.trim() || String(user.user_metadata?.full_name ?? "").trim() || "Mon compte";
  const profileEmail = profileData?.email || user.email || "";
  const profileUsername = profileData?.username || undefined;
  const supportedCurrencies = new Set(["MGA", "EUR", "USD"]);
  const savedCurrency = userCurrencyData?.display_currency ?? orgCurrencyData?.display_currency ?? "MGA";
  const displayCurrency = supportedCurrencies.has(savedCurrency) ? savedCurrency as "MGA" | "EUR" | "USD" : "MGA";
  const currencyRates = (currencyRateRows ?? []) as import("@/lib/currency-display").OfficialCurrencyRate[];
  const currencyToday = new Intl.DateTimeFormat("en-CA", { timeZone: "Indian/Antananarivo" }).format(new Date());

  if (featuresError) {
    throw new Error("Impossible de charger les fonctionnalités de l’organisation : " + featuresError.message);
  }

  // Supabase may return null for an empty SELECT result. The default in
  // destructuring only handles undefined, so normalize null explicitly.
  const rows = rowsData ?? [];
  const enabled = new Map(rows.map((row) => [row.feature_key, row.enabled]));
  const visible = FEATURE_CATALOG.filter((feature) => {
    const featureEnabled =
      feature.required ||
      enabled.get(feature.key) !== false;

    if (!featureEnabled) return false;

    if (feature.key === "prospects") {
      return permissions.has("sales.view") || permissions.has("commissions.contribute");
    }
    if (feature.key === "commissions") {
      return permissions.has("commissions.view_own") ||
        permissions.has("commissions.view_team") ||
        permissions.has("commissions.policy.manage");
    }
    const requiredPermission = featurePermission[feature.key];
    return !requiredPermission || permissions.has(requiredPermission);
  });

  // Navigation fonctionnelle centralisée : seules les routes réellement présentes
  // sont exposées. Les autorisations restent évaluées côté serveur.
  const submodules: Partial<Record<FeatureKey, AppSubmodule[]>> = {
    orbit: [
      { key: "orbit-planner", label: "Planner", href: "/orbit/planner" },
      { key: "orbit-time", label: "Gestion du temps", href: "/orbit/time" },
      { key: "orbit-actions", label: "Tâches et actions", href: "/orbit/action", children: [
        { key: "orbit-action-tasks", label: "Tâches", href: "/orbit/action/taches" },
      ] },
      { key: "magnibox", label: "MAGNIBOX", href: "/orbit/magnibox", children: [
        { key: "magnibox-messages", label: "Messagerie", href: "/orbit/magnibox/messagerie" },
        { key: "magnibox-inboxes", label: "Boîtes & collaborateurs", href: "/orbit/magnibox/boites" },
        { key: "magnibox-mail", label: "Courrier professionnel", href: "/orbit/magnibox/courrier" },
        { key: "magnibox-agenda", label: "Agenda", href: "/orbit/magnibox/agenda" },
        { key: "magnibox-internal", label: "Espace interne", href: "/orbit/magnibox/interne" },
        { key: "magnibox-domains", label: "Domaines professionnels", href: "/orbit/magnibox/domaines" },
        { key: "magnibox-free-domains", label: "Domaines gratuits", href: "/orbit/magnibox/domaines-gratuits" },
        { key: "magnibox-extensions", label: "Extensions de domaines", href: "/orbit/magnibox/extensions" },
        { key: "magnibox-admin", label: "Administration", href: "/orbit/magnibox/administration" },
        { key: "magnibox-config", label: "Configuration technique", href: "/orbit/magnibox/configuration" },
      ] },
    ],
    prospects: [
      { key: "prospect-settings", label: "Types d'intervention", href: "/prospects/settings" },
    ],
    quotes: [
      { key: "quote-list", label: "Devis", href: "/devis" },
    ],
    invoices: [
      { key: "invoice-list", label: "Factures", href: "/factures" },
    ],
    payroll: [
      { key: "payroll-settings", label: "Paramètres de paie", href: "/paie/parametres" },
      { key: "payroll-watch", label: "Veille réglementaire", href: "/paie/veille-reglementaire" },
    ],
    tax_social: [
      { key: "social-calendar", label: "Calendrier social", href: "/fiscalite-social/calendrier" },
      { key: "fiscal-calendar", label: "Calendrier fiscal", href: "/fiscalite/calendrier" },
    ],
    accounting: [
      { key: "fiscal-years", label: "Exercices comptables", href: "/exercices-comptables" },
      { key: "inventory-counts", label: "Inventaires", href: "/inventaires" },
    ],
    document_templates: [
      { key: "document-models", label: "Modèles de documents", href: "/modeles-documents" },
      { key: "document-history", label: "Historique des modèles", href: "/modeles-documents/historique" },
      { key: "document-identity", label: "Identité visuelle & documents", href: "/identite-documents" },
    ],
  };
  const submodulePermission: Record<string, Permission> = {
    "magnibox-domains": "users.manage",
    "magnibox-free-domains": "users.manage",
    "magnibox-extensions": "users.manage",
    "magnibox-admin": "users.manage",
    "magnibox-config": "users.manage",
    "quote-create": "quotes.create",
    "invoice-create": "invoices.create",
    "prospect-settings": "commissions.policy.manage",
    "document-identity": "settings.manage",
  };
  const filterVisibleSubmodules = (items: AppSubmodule[]): AppSubmodule[] =>
    items.flatMap(item => {
      if (submodulePermission[item.key] && !permissions.has(submodulePermission[item.key])) {
        return [];
      }
      const children = item.children ? filterVisibleSubmodules(item.children) : undefined;
      return [{
        ...item,
        ...(children?.length ? { children } : { children: undefined }),
      }];
    });

  const links: WorkspaceLink[] = visible.map(feature => ({
    key: feature.key,
    label: feature.label,
    href: feature.href,
    group: feature.group,
    children: submodules[feature.key]
      ? filterVisibleSubmodules(submodules[feature.key] ?? [])
      : undefined,
  }));

  links.push({
    key: "notifications",
    label: "Notifications",
    href: "/notifications",
    group: "Communication & collaboration",
    children: permissions.has("settings.manage")
      ? [{ key: "notification-settings", label: "Paramètres des notifications", href: "/notifications/parametres", children: [
          { key: "notification-contracts", label: "Rappels de fin de contrats", href: "/notifications/parametres/contrats" },
        ] }]
      : undefined,
  });
  links.push({ key: "profile", label: "Mon profil", href: "/mon-profil", group: "Administration & paramètres" });
  const groupOrder = [
    "Vue générale",
    "Gestion commerciale",
    "Finance & trésorerie",
    "Comptabilité & fiscalité",
    "Gestion sociale",
    "Ressources humaines & paie",
    "Achats & approvisionnements",
    "Gestion des stocks & articles",
    "Projets & activités",
    "Documents & identité",
    "Communication & collaboration",
    "Administration & paramètres",
  ];
  links.sort((a, b) => groupOrder.indexOf(a.group) - groupOrder.indexOf(b.group));
  return (
    <AppWorkspace
      links={links}
      categories={groupOrder}
      notificationCount={unreadCount ?? 0}
      profileName={profileName}
      profileEmail={profileEmail}
      profileUsername={profileUsername}
      displayCurrency={displayCurrency}
      currencyRates={currencyRates}
      currencyToday={currencyToday}
      notifications={<NotificationBell
        userId={user.id} organizationId={organizationId} initialUnread={unreadCount ?? 0}
      />}
      leaveSpace={<form action={returnToPersonalSpaceAction}><button className="mg-topbar-link" type="submit">Quitter cet espace</button></form>}
      signOut={
        <div className="mg-session-actions">
          <FormDialog title="Quitter l'organisation" buttonLabel="Quitter cet espace" buttonClassName="button ghost">
            <form action={returnToPersonalSpaceAction}>
              <p>Tu quittes l'espace de travail de cette entreprise, mais ta session MAGNISA reste ouverte.</p>
              <button className="button ghost" type="submit">Retour au compte personnel</button>
            </form>
          </FormDialog>
          <FormDialog title="Quitter MAGNISA" buttonLabel="Quitter MAGNISA" buttonClassName="button ghost">
            <form action={signOut}>
              <p>Cette action ferme complètement ta session MAGNISA. Tu devras te reconnecter pour accéder à ton compte.</p>
              <button className="button ghost" type="submit">Confirmer la déconnexion complète</button>
            </form>
          </FormDialog>
        </div>
      }
    >{children}</AppWorkspace>
  );
}
