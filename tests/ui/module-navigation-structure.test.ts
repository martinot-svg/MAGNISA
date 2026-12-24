import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { FEATURE_CATALOG } from "../../src/lib/features";

const read = (path: string) => readFileSync(path, "utf8");

describe("MAGNISA categorized module navigation", () => {
  it("audits the complete catalogue and verifies every module landing route", () => {
    const categories = new Set(FEATURE_CATALOG.map(feature => feature.group));
    const keys = FEATURE_CATALOG.map(feature => feature.key);
    expect(categories.size).toBe(12);
    expect(FEATURE_CATALOG).toHaveLength(36);
    expect(new Set(keys).size).toBe(keys.length);
    for (const feature of FEATURE_CATALOG) {
      expect(
        existsSync(`src/app/(app)${feature.href}/page.tsx`),
        `Route absente pour ${feature.label}: ${feature.href}`,
      ).toBe(true);
    }
  });

  it("defines the agreed functional categories", () => {
    const catalog = read("src/lib/features.ts");
    for (const category of [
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
    ]) {
      expect(catalog).toContain(`group:"${category}"`);
    }
    expect(catalog).toContain('key:"orbit",label:"ORBIT",href:"/orbit",required:true,group:"Communication & collaboration"');
    expect(catalog).not.toContain('key:"magnibox"');
    expect(read("src/components/app-shell.tsx")).toContain('key: "magnibox"');
    expect(read("src/components/app-shell.tsx")).not.toContain('label: "Inbox"');
  });


  it("assigns a dedicated semantic Lucide icon to every navigation category", () => {
    const workspace = read("src/components/app-workspace.tsx");
    const categoryIcons = [
      '"Vue générale": Gauge',
      '"Gestion commerciale": Briefcase',
      '"Finance & trésorerie": WalletCards',
      '"Comptabilité & fiscalité": Calculator',
      '"Gestion sociale": Scale',
      '"Ressources humaines & paie": Users',
      '"Achats & approvisionnements": ShoppingCart',
      '"Gestion des stocks & articles": Package',
      '"Projets & activités": FolderKanban',
      '"Documents & identité": FileText',
      '"Communication & collaboration": MessagesSquare',
      '"Administration & paramètres": Settings2',
    ];
    for (const mapping of categoryIcons) expect(workspace).toContain(mapping);
    expect(workspace).toContain('const CategoryIcon = CATEGORY_ICONS[category]');
    expect(workspace).toContain('<CategoryIcon size={19}');
    expect(workspace).not.toContain('<Folder size={19}');
  });

  it("keeps real nested routes attached to their parent modules", () => {
    const shell = read("src/components/app-shell.tsx");
    const routes = shell + read("src/lib/features.ts");
    expect(shell).not.toContain('href: "/administration-identites"');
    expect(shell).not.toContain('href: "/administration-magnibox"');
    expect(shell).not.toContain('href: "/orbit/inbox"');
    for (const route of [
      "/devis",
      "/factures",
      "/recus",
      "/paie/parametres",
      "/paie/veille-reglementaire",
      "/fiscalite-social/calendrier",
      "/fiscalite/calendrier",
      "/exercices-comptables",
      "/inventaires",
      "/mouvements-stock",
      "/modeles-documents/historique",
      "/orbit/magnibox/messagerie",
      "/orbit/magnibox/boites",
      "/orbit/magnibox/courrier",
      "/orbit/magnibox/agenda",
      "/orbit/magnibox/administration",
      "/orbit/planner",
      "/orbit/time",
      "/orbit/action",
      "/orbit/action/taches",
      "/orbit/magnibox/interne",
      "/orbit/magnibox/domaines",
      "/orbit/magnibox/domaines-gratuits",
      "/orbit/magnibox/extensions",
      "/orbit/magnibox/configuration",
      "/prospects/settings",
      "/identite-documents",
      "/notifications/parametres",
      "/notifications/parametres/contrats",
    ]) {
      expect(routes).toContain(route);
      expect(existsSync(`src/app/(app)${route}/page.tsx`)).toBe(true);
    }
  });

  it("exposes secondary pages under their functional parent without weakening access gates", () => {
    const shell = read("src/components/app-shell.tsx");
    for (const item of [
      'key: "magnibox-internal", label: "Espace interne"',
      'key: "magnibox-domains", label: "Domaines professionnels"',
      'key: "magnibox-free-domains", label: "Domaines gratuits"',
      'key: "magnibox-extensions", label: "Extensions de domaines"',
      'key: "magnibox-config", label: "Configuration technique"',
      'key: "prospect-settings", label: "Types d\'intervention"',
      'key: "document-identity", label: "Identité visuelle & documents"',
      'key: "notification-contracts", label: "Rappels de fin de contrats"',
    ]) expect(shell).toContain(item);
    for (const permission of [
      '"magnibox-domains": "users.manage"',
      '"magnibox-free-domains": "users.manage"',
      '"magnibox-extensions": "users.manage"',
      '"magnibox-admin": "users.manage"',
      '"magnibox-config": "users.manage"',
      '"prospect-settings": "commissions.policy.manage"',
      '"document-identity": "settings.manage"',
    ]) expect(shell).toContain(permission);
  });

  it("requires inventory permissions before showing stock-related modules", () => {
    const appShell = read("src/components/app-shell.tsx");
    for (const mapping of [
      'inventory: "inventory.view"',
      'stock_operations: "inventory.view"',
      'procurement: "inventory.view"',
    ]) {
      expect(appShell).toContain(mapping);
    }
    expect(appShell).toContain('accounting: [');
    expect(appShell).toContain('{ key: "inventory-counts", label: "Inventaires", href: "/inventaires" }');
    expect(appShell).not.toContain('"inventory-counts": "accounting.view"');
    expect(appShell).toContain('"magnibox-admin": "users.manage"');
    expect(appShell).toContain('children: permissions.has("settings.manage")');
    expect(appShell).toContain("filterVisibleSubmodules(item.children)");
  });

  it("renders nested routes without bypassing server-side feature permissions", () => {
    const appShell = read("src/components/app-shell.tsx");
    const workspace = read("src/components/app-workspace.tsx");
    expect(appShell).toContain("FEATURE_CATALOG.filter");
    expect(appShell).toContain("getEffectivePermissions");
    expect(appShell).toContain("const filterVisibleSubmodules = (items: AppSubmodule[]): AppSubmodule[]");
    expect(appShell).toContain("filterVisibleSubmodules(item.children)");
    expect(appShell).toContain("filterVisibleSubmodules(submodules[feature.key] ?? [])");
    expect(workspace).toContain("mg-cascade-desktop");
    expect(workspace).toContain("mg-mobile-nav");
    expect(appShell).toContain("categories={groupOrder}");
    expect(appShell).not.toContain('"Compte personnel"');
    expect(workspace).toContain("selectedPath");
    expect(workspace).toContain("aria-current");
  });
  it("styles visible nested navigation and preserves the agreed hierarchy", () => {
    const styles1 = read("src/app/magnisa-neumorphism.css");
    const shell = read("src/components/app-shell.tsx");
    const workspace = read("src/components/app-workspace.tsx");
    expect(workspace).toContain("mg-category-card");
    expect(workspace).toContain("CATEGORY_SUBTITLES");
    expect(workspace).toContain("mg-topbar-subtitle");
    expect(workspace).toContain("onMouseEnter={() => { if (!narrow) activateCategory(category); }}");
    expect(workspace).not.toContain("mg-category-count");
    expect(workspace).not.toContain("mg-nav-card-icon");
    expect(styles1).toContain(".mg-app.mg-collapsed .mg-category-label{display:none}");
    expect(styles1).not.toContain(".mg-app .mg-content>.pageHead h1{display:none}");
    expect(styles1).toContain("@media(min-width:641px) and (max-width:1023px)");
    expect(styles1).toContain(".mg-app .mg-profile-trigger-copy,.mg-app .mg-profile-trigger>svg{display:none}");
    expect(workspace).toContain("mg-cascade-panel");
    expect(workspace).not.toContain('mode="wait"');
    expect(styles1).toContain(".mg-nav-subitems");
    expect(styles1).toContain(".mg-nav-sublink");
    expect(styles1).toContain(".mg-nav-nested");
    expect(workspace).toContain('id="mg-mobile-nav"');
    expect(workspace).toContain('initial={reducedMotion ? false : { y: "-100%" }}');
    expect(workspace).toContain('aria-controls={narrow ? "mg-mobile-nav" : "mg-nav"}');
    expect(workspace).toContain('aria-label="Rechercher un module"');
    expect(styles1).toContain("width:100%");
    expect(styles1).toContain("env(safe-area-inset-top)");
    expect(shell).toContain('key: "magnibox", label: "MAGNIBOX"');
  });

  it("converts an accepted quote through the permission-checked server action", () => {
    const detail = read("src/app/(app)/devis/[id]/page.tsx");
    const actions = read("src/server/actions/commercial.ts");
    expect(detail).toContain('import { cancelQuoteAction, quoteToOrderAction } from "@/server/actions/commercial"');
    expect(detail).toContain('<form action={quoteToOrderAction}>');
    expect(detail).toContain('name="quote_id" value={id}');
    expect(detail).not.toContain('rpc("convert_quote_to_order"');
    expect(actions).toContain('assertPermission(ctx, "orders.manage")');
    expect(actions).toContain('rpc("convert_quote_to_order"');
  });

  it("offers both inline PDF preview and a real attachment download", () => {
    const actions = read("src/components/document-actions.tsx");
    const route = read("src/app/api/documents/[type]/[id]/pdf/route.ts");
    expect(actions).toContain("Aperçu PDF");
    expect(actions).toContain("Télécharger PDF");
    expect(actions).toContain("download=1");
    expect(actions).toContain('pdfUrl.includes("?") ? "&" : "?"');
    expect(route).toContain('new URL(request.url).searchParams.get("download") === "1"');
    expect(route).toContain('download ? "attachment" : "inline"');
    expect(route).toContain('import {pdfHttpResponse} from "@/lib/pdf/http-response"');
    expect(route).toContain("pdfHttpResponse(buffer");
    const pdfResponse = read("src/lib/pdf/http-response.ts");
    expect(pdfResponse).toContain('"Content-Type": "application/pdf"');
    expect(pdfResponse).toContain('"Content-Disposition": `${disposition}; filename="${safeFilename}"`');
    expect(pdfResponse).toContain('"Content-Length": String(value.byteLength)');
    expect(pdfResponse).toContain('"Cache-Control": "private, no-store"');
    expect(pdfResponse).toContain('"X-Content-Type-Options": "nosniff"');
  });


  it("keeps commercial detail HT/TTC mode aligned with finalized PDF snapshots and legacy templates", () => {
    const quote = read("src/app/(app)/devis/[id]/page.tsx");
    const invoice = read("src/app/(app)/factures/[id]/page.tsx");
    const loader = read("src/lib/documents/load-commercial-document.ts");
    for (const detail of [quote, invoice]) {
      expect(detail).toContain("commercial_pricing_snapshot");
      expect(detail).toContain('.from("document_templates")');
      expect(detail).toContain('amountDisplayMode');
      expect(detail).toContain('configuration as any)?.amountDisplayMode');
    }
    expect(loader).toContain("const effectiveAmountDisplayMode");
    expect(loader).toContain("isDraft && !pricingResult.error");
  });

  it("separates leaving an organization from signing out of MAGNISA", () => {
    const organization = read("src/server/actions/organization.ts");
    const shell = read("src/components/app-shell.tsx");
    expect(organization).toContain('cookieStore.delete("magnisa_active_org")');
    expect(organization).toContain('redirect("/espace-personnel")');
    expect(shell).toContain("returnToPersonalSpaceAction");
    expect(shell).toContain("Quitter l'organisation");
    expect(shell).toContain("Quitter MAGNISA");
  });


  it("implements the agreed intelligent five-position mobile floating navigation", () => {
    const workspace = read("src/components/app-workspace.tsx");
    const styles2 = read("src/app/magnisa-neumorphism.css");
    const shell = read("src/components/app-shell.tsx");
    for (const label of ["Accueil", "Recherche", "Créer", "Notifications", "Profil"]) {
      expect(workspace).toContain(label);
    }
    expect(workspace).toContain('aria-label="Navigation rapide"');
    expect(workspace).toContain('aria-label="Créer dans le module actuel"');
    expect(workspace).toContain("collectCreateActions(currentRootModule?.children ?? [])");
    expect(workspace).toContain("quickSearchItems");
    expect(workspace).toContain("setKeyboardOpen(viewportReduced || focusedField)");
    expect(workspace).toContain("setBarCompact(true)");
    expect(workspace).toContain("setBarCompact(false)");
    expect(workspace).toContain('notificationCount > 99 ? "99+" : notificationCount');
    expect(shell).toContain('"quote-create": "quotes.create"');
    expect(shell).toContain('"invoice-create": "invoices.create"');
    expect(shell).toContain('key: "quote-list", label: "Devis", href: "/devis"');
    expect(shell).toContain('key: "invoice-list", label: "Factures", href: "/factures"');
    expect(read("src/lib/features.ts")).toContain('key:"receipts",label:"Reçus",href:"/recus"');
    expect(shell).toContain('receipts: "treasury.view"');
    expect(shell).not.toContain('key: "quote-create", label: "Nouveau devis"');
    expect(shell).not.toContain('key: "invoice-create", label: "Nouvelle facture"');
    const quotesPage = read("src/app/(app)/devis/page.tsx");
    const invoicesPage = read("src/app/(app)/factures/page.tsx");
    const commercialPanels = read("src/components/commercial-progressive-panels.tsx");
    expect(quotesPage).toContain("<QuoteListPanel ctx={ctx} />");
    expect(invoicesPage).toContain("<InvoiceListPanel ctx={ctx} searchParams={searchParams} />");
    expect(commercialPanels).toContain('buttonLabel="+ Nouveau" buttonClassName="button primary commercial-create-trigger"');
    expect(styles2).toContain(".mg-app .commercial-create-trigger");
    expect(styles2).toContain("grid-template-columns:repeat(5,minmax(0,1fr))");
    expect(styles2).toContain("env(safe-area-inset-bottom");
    expect(styles2).toContain(".mg-mobile-floating-nav.is-compact");
    expect(styles2).toContain(".mg-mobile-create");
    expect(styles2).toContain("@media(prefers-reduced-motion:reduce)");
  });


  it("provides a verified account identity and keeps profile access in the mobile bottom navigation", () => {
    const workspace = read("src/components/app-workspace.tsx");
    const shell = read("src/components/app-shell.tsx");
    expect(shell).toContain('.from("profiles")');
    expect(shell).toContain('.select("full_name,username,email")');
    expect(shell).toContain("profileName={profileName}");
    expect(shell).toContain("profileEmail={profileEmail}");
    expect(workspace).toContain('aria-label="Navigation rapide"');
    expect(workspace).toContain('href="/mon-profil"');
    expect(workspace).toContain("<span>Profil</span>");
    expect(workspace).not.toContain('aria-label="Ouvrir le menu du profil"');
    expect(workspace).not.toContain('role="dialog" aria-label="Menu du profil"');
  });

  it("preserves contextual page headings and constrains the tablet header", () => {
    const workspace = read("src/components/app-workspace.tsx");
    const styles4 = read("src/app/magnisa-neumorphism.css");
    expect(workspace).toContain("<h1>{currentModuleTitle}</h1>");
    expect(styles4).not.toMatch(/\\.mg-app\\s+\\.mg-content>\\.pageHead h1\\s*\\{\\s*display\\s*:\\s*none\\s*;?\\s*\\}/);
    expect(styles4).toContain(".mg-app:has(.mg-content>.pageHead h1) .mg-topbar-title-module h1{display:none}");
    expect(styles4).toContain("@media(min-width:641px) and (max-width:1023px)");
    expect(styles4).toContain(".mg-app .mg-profile-trigger-copy,.mg-app .mg-profile-trigger>svg{display:none}");
  });


  it("marks a quote sent only after Gmail accepts delivery and blocks draft acceptance", () => {
    const route = read("src/app/api/documents/[type]/[id]/email/route.ts");
    const detail = read("src/app/(app)/devis/[id]/page.tsx");
    const actions = read("src/components/document-actions.tsx");
    const migration = read("supabase/migrations/20261221090000_quote_send_acceptance_state_guard.sql");

    expect(route).toContain('rpc("mark_quote_sent"');
    expect(route.indexOf("sendGmailRaw(accessToken, raw)")).toBeLessThan(route.indexOf('rpc("mark_quote_sent"'));
    expect(route).toContain("providerMessageId: sent.id");
    expect(detail).toContain('const canAccept=["sent","negotiating"].includes(q.status)');
    expect(detail).toContain('{canAccept&&<FormDialog title="Accepter le devis"');
    expect(actions).toContain('if (documentType === "quote") router.refresh()');
    expect(migration).toContain("CREATE OR REPLACE FUNCTION public.mark_quote_sent");
    expect(migration).toContain("IF v_status NOT IN ('sent', 'negotiating')");
    expect(migration).toContain("Un devis doit être envoyé avant son acceptation");
    expect(migration).toContain("quote.sent");
  });


  it("connects official receipts to CRM customer profiles without duplicating payments", () => {
    const client = read("src/app/(app)/clients/[id]/page.tsx");
    expect(client).toContain('hasPermission(ctx, "treasury.view")');
    expect(client).toContain('canDocumentAction(ctx, "documents.export", "customer_payment")');
    expect(client).toContain('customer_payment_receipts(id,receipt_number)');
    expect(client).toContain('<h2>Paiements et reçus</h2>');
    expect(client).toContain('href={`/api/payments/${payment.id}/receipt/pdf`}');
    expect(client).toContain('eq("customer_id", id)');
    expect(client).not.toContain('ensureCustomerPaymentReceiptAction');
    expect(client).not.toContain('record_customer_payment_with_receipt_v1');
  });

  it("renders private and shared payment receipts from the immutable issuance balance", () => {
    const privatePdf = read("src/app/api/payments/[id]/receipt/pdf/route.ts");
    const sharedPdf = read("src/app/api/receipts/share/[token]/pdf/route.ts");
    for (const route of [privatePdf, sharedPdf]) {
      expect(route).toContain("remaining_balance_at_issue");
      expect(route).toContain("remaining: Math.max(0, Number(");
      expect(route).not.toContain("invoice?.balance_due");
      expect(route).not.toContain("invoices(number,balance_due");
    }
  });

});
