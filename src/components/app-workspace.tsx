"use client";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { AnimatePresence, MotionConfig, motion, useReducedMotion } from "motion/react";
import { Bell, BarChart3, Briefcase, Calculator, CircleDollarSign, ChevronLeft, ChevronRight, FileText, FolderKanban, Gauge, LayoutDashboard, Menu, MessagesSquare, Package, PanelLeftClose, PanelLeftOpen, Orbit, Scale, Settings2, ShoppingCart, Users, Wallet, WalletCards, X, Search, type LucideIcon } from "lucide-react";
import { BrandMark } from "@/components/brand-mark";
import { ThemeToggle } from "@/components/theme-toggle";
import { motionTiming, motionVariants } from "@/lib/motion-config";

export type WorkspaceSubLink = { key: string; label: string; href: string; children?: WorkspaceSubLink[] };
export type WorkspaceLink = { key: string; label: string; href: string; group: string; children?: WorkspaceSubLink[] };

/** Iconographie officielle des catégories : un symbole métier stable sur PC et mobile. */
const CATEGORY_ICONS: Record<string, LucideIcon> = {
  "Vue générale": Gauge,
  "Gestion commerciale": Briefcase,
  "Finance & trésorerie": WalletCards,
  "Comptabilité & fiscalité": Calculator,
  "Gestion sociale": Scale,
  "Ressources humaines & paie": Users,
  "Achats & approvisionnements": ShoppingCart,
  "Gestion des stocks & articles": Package,
  "Projets & activités": FolderKanban,
  "Documents & identité": FileText,
  "Communication & collaboration": MessagesSquare,
  "Administration & paramètres": Settings2,
};

function iconFor(key: string) {
  if (key === "dashboard") return LayoutDashboard;
  if (key === "orbit" || key === "magnibox") return Orbit;
  if (["clients","prospects","users","payroll","commissions","profile"].includes(key)) return Users;
  if (["invoices","quotes","reports","financial_statements","document_templates"].includes(key)) return FileText;
  if (["suppliers","orders","procurement","customer_mandates"].includes(key)) return ShoppingCart;
  if (["inventory","stock_operations","services"].includes(key)) return Package;
  if (["treasury","payments","debts","loans","partner_accounts"].includes(key)) return Wallet;
  if (["accounting","immobilisations","expenses","tax_social","fiscal_years"].includes(key)) return CircleDollarSign;
  if (["settings","audit"].includes(key)) return Settings2;
  if (key === "notifications") return Bell;
  return BarChart3;
}
type NavNode = WorkspaceLink | WorkspaceSubLink;
function hasChildren(node: NavNode): node is NavNode & { children: WorkspaceSubLink[] } {
  return Boolean(node.children?.length);
}
function pathContains(pathname: string, href: string) {
  return pathname === href || (href !== "/dashboard" && pathname.startsWith(href + "/"));
}

/** Retourne le libellé du lien le plus spécifique correspondant à la route active. */
function activeModuleLabel(pathname: string, links: WorkspaceLink[]) {
  const matches: Array<{ label: string; length: number }> = [];
  const visit = (nodes: Array<WorkspaceLink | WorkspaceSubLink>) => {
    for (const node of nodes) {
      if (pathContains(pathname, node.href)) matches.push({ label: node.label, length: node.href.length });
      if (node.children?.length) visit(node.children);
    }
  };
  visit(links);
  matches.sort((a, b) => b.length - a.length);
  return matches[0]?.label ?? "Vue générale";
}

/** Navigation hiérarchique : données et autorisations fournies par le serveur. */
export function AppWorkspace({ links, categories, notifications, signOut, leaveSpace, children }: {
  links: WorkspaceLink[];
  categories: string[];
  notifications: ReactNode;
  signOut: ReactNode;
  leaveSpace: ReactNode;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const currentModuleTitle = useMemo(() => activeModuleLabel(pathname, links), [pathname, links]);
  const router = useRouter();
  const reducedMotion = useReducedMotion();
  const [collapsed, setCollapsed] = useState(false);
  const [narrow, setNarrow] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [open, setOpen] = useState(false);
  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  const [selectedPath, setSelectedPath] = useState<WorkspaceSubLink[]>([]);
  const [search, setSearch] = useState("");
  const menuButton = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const navigation = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const media = window.matchMedia("(max-width: 1023px)");
    const refresh = () => { setNarrow(media.matches); if (!media.matches) setOpen(false); else { setActiveCategory(null); setSelectedPath([]); } };
    refresh();
    setHydrated(true);
    media.addEventListener("change", refresh);
    return () => media.removeEventListener("change", refresh);
  }, []);
  useEffect(() => { setOpen(false); setActiveCategory(null); setSelectedPath([]); }, [pathname]);
  useEffect(() => {
    if (!narrow || !open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeButton.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        if (selectedPath.length) setSelectedPath(current => current.slice(0, -1));
        else if (activeCategory) setActiveCategory(null);
        else { setOpen(false); menuButton.current?.focus(); }
      }
      if (event.key === "Tab" && navigation.current) {
        const nodes = Array.from(navigation.current.querySelectorAll<HTMLElement>('a[href],button:not(:disabled),input:not(:disabled)'));
        if (!nodes.length) return;
        const first = nodes[0], last = nodes[nodes.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => { document.body.style.overflow = previousOverflow; document.removeEventListener("keydown", onKey); };
  }, [narrow, open, activeCategory, selectedPath.length]);

  const categoryLinks = useMemo(() => {
    const grouped = new Map<string, WorkspaceLink[]>();
    for (const category of categories) grouped.set(category, links.filter(link => link.group === category));
    return grouped;
  }, [categories, links]);
  const currentItems: NavNode[] = selectedPath.length
    ? (selectedPath[selectedPath.length - 1].children ?? [])
    : (categoryLinks.get(activeCategory ?? "") ?? []);
  const currentTitle = selectedPath.length ? selectedPath[selectedPath.length - 1].label : activeCategory;
  const filteredItems = currentItems.filter(item => item.label.toLocaleLowerCase().includes(search.toLocaleLowerCase()));
  const selectNode = (node: NavNode, depth = selectedPath.length) => {
    if (hasChildren(node)) setSelectedPath(path => [...path.slice(0, depth), node]);
    else { setOpen(false); router.push(node.href); }
  };
  const goBack = () => {
    if (selectedPath.length) setSelectedPath(path => path.slice(0, -1));
    else setActiveCategory(null);
    setSearch("");
  };
  const renderNode = (node: NavNode, depth = selectedPath.length) => {
    const Icon = iconFor(node.key);
    const expandable = hasChildren(node);
    const active = pathContains(pathname, node.href);
    return (
      <button key={node.key} type="button" className={"mg-nav-card" + (active ? " is-active" : "")} data-nav-href={node.href}
        onClick={() => selectNode(node, depth)} aria-current={active ? "page" : undefined}
        aria-haspopup={expandable ? "true" : undefined}>
        <span className="mg-nav-card-icon"><Icon size={19} aria-hidden="true" /></span>
        <span className="mg-nav-card-label">{node.label}</span>
        {expandable ? <ChevronRight size={17} aria-hidden="true" /> : <span className="mg-nav-card-open">Ouvrir</span>}
      </button>
    );
  };
  const renderCategory = (category: string) => {
    const count = categoryLinks.get(category)?.length ?? 0;
    const CategoryIcon = CATEGORY_ICONS[category] ?? FolderKanban;
    return (
      <button key={category} type="button" className={"mg-category-card" + (activeCategory === category ? " is-active" : "")}
        onClick={() => { setActiveCategory(category); setSelectedPath([]); setSearch(""); }}>
        <span className="mg-category-icon"><CategoryIcon size={19} strokeWidth={1.9} aria-hidden="true" /></span>
        <span className="mg-category-label">{category}</span>
        <span className="mg-category-count">{count}</span>
        <ChevronRight size={17} aria-hidden="true" />
      </button>
    );
  };
  const desktopPanel = (title: string, items: NavNode[], level: number) => (
    <section className="mg-cascade-panel" key={title + level} aria-label={title}>
      <div className="mg-cascade-heading"><span>{title}</span><small>{items.length} élément{items.length > 1 ? "s" : ""}</small></div>
      <div className="mg-cascade-list">{items.map(item => renderNode(item, level - 1))}</div>
    </section>
  );

  return (
    <MotionConfig reducedMotion="user">
      <div data-mg-hydrated={hydrated ? "true" : "false"} className={"appShell mg-app" + (collapsed ? " mg-collapsed" : "") + (open ? " mg-drawer-open" : "")}>
        <AnimatePresence>
          {narrow && open ? <motion.button key="backdrop" className="mg-backdrop" type="button" aria-label="Fermer la navigation"
            onClick={() => { setOpen(false); menuButton.current?.focus(); }} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            transition={{ duration: reducedMotion ? 0 : motionTiming.fast.duration }} /> : null}
        </AnimatePresence>
        <aside className="mg-sidebar" id="mg-nav" aria-label="Navigation des modules" inert={!open && (narrow || !hydrated)}>
          <div className="mg-brand-row">
            <BrandMark href="/dashboard" compact />
            <button type="button" className="mg-icon-button mg-collapse-trigger" aria-label={collapsed ? "Développer la navigation" : "Réduire la navigation"}
              title={collapsed ? "Développer la navigation" : "Réduire la navigation"} aria-expanded={!collapsed} onClick={() => setCollapsed(v => !v)}>
              {collapsed ? <PanelLeftOpen size={19} /> : <PanelLeftClose size={19} />}
            </button>
            <button type="button" className="mg-icon-button mg-drawer-close" aria-label="Fermer le menu"
              onClick={() => { setOpen(false); menuButton.current?.focus(); }}><X size={20} /></button>
          </div>
          <div className="mg-sidebar-caption">CATÉGORIES MAGNISA</div>
          <nav className="mg-category-list" aria-label="Catégories MAGNISA">
            {categories.map(renderCategory)}
          </nav>
          <div className="mg-sidebar-footer">{leaveSpace}{signOut}</div>
        </aside>
        <main className="mg-main" id="contenu-principal">
          <header className="mg-topbar">
            <div className="mg-topbar-left">
              <button type="button" className="mg-icon-button mg-menu-trigger" ref={menuButton} aria-label="Ouvrir le menu des catégories"
                aria-controls={narrow ? "mg-mobile-nav" : "mg-nav"} aria-expanded={open} onClick={() => setOpen(true)}><Menu size={21} /></button>
              <span className="mg-topbar-brand"><BrandMark href="/dashboard" compact /></span>
              <div className="mg-topbar-title mg-topbar-title-module" aria-label={currentModuleTitle}><strong>{currentModuleTitle}</strong></div>
            </div>
            <div className="mg-topbar-right"><ThemeToggle />{notifications}</div>
          </header>
          <div className="mg-cascade-shell">
            {!narrow ? (
              <div className="mg-cascade-desktop" aria-label="Navigation hiérarchique">
                <section className="mg-cascade-panel mg-cascade-categories" aria-label="Catégories">
                  <div className="mg-cascade-heading"><span>Catégories</span><small>{categories.length}</small></div>
                  <div className="mg-cascade-list">{categories.map(renderCategory)}</div>
                </section>
                {activeCategory ? desktopPanel(activeCategory, categoryLinks.get(activeCategory) ?? [], 1) : null}
                {selectedPath.map((node, index) => desktopPanel(node.label, node.children ?? [], index + 2))}
              </div>
            ) : null}
          </div>
          <AnimatePresence initial={false}>
            <motion.div key={pathname} className="mg-content"
              initial={reducedMotion ? false : motionVariants.fade.initial} animate={motionVariants.fade.animate}
              exit={reducedMotion ? undefined : motionVariants.fade.exit}
              transition={reducedMotion ? motionTiming.none : motionTiming.fast}>{children}</motion.div>
          </AnimatePresence>
        </main>

        <AnimatePresence>
          {narrow && open ? (
          <motion.div key="mobile-nav" id="mg-mobile-nav" className="mg-mobile-nav" ref={navigation}
            role="dialog" aria-modal="true" aria-label="Navigation MAGNISA"
            initial={reducedMotion ? false : { x: "-100%" }}
            animate={{ x: 0 }}
            exit={reducedMotion ? undefined : { x: "-100%" }}
            transition={reducedMotion ? motionTiming.none : motionTiming.fast}>
            <div className="mg-mobile-nav-header">
              <BrandMark href="/dashboard" compact />
              <button type="button" className="mg-icon-button" ref={closeButton} aria-label="Fermer la navigation"
                onClick={() => { setOpen(false); menuButton.current?.focus(); }}><X size={20}/></button>
            </div>
            {activeCategory || selectedPath.length ? (
              <button type="button" className="mg-mobile-back" onClick={goBack}><ChevronLeft size={18}/><span>{selectedPath.length ? (selectedPath.length > 1 ? selectedPath[selectedPath.length - 2].label : activeCategory) : "Toutes les catégories"}</span></button>
            ) : null}
            <div className="mg-mobile-nav-title">{currentTitle ?? "Catégories MAGNISA"}</div>
            <label className="mg-mobile-search"><Search size={17}/><input aria-label="Rechercher un module"
              value={search} onChange={event => setSearch(event.target.value)} placeholder="Rechercher..." /></label>
            <div className="mg-mobile-nav-list">
              {!activeCategory ? categories.filter(item => item.toLocaleLowerCase().includes(search.toLocaleLowerCase())).map(renderCategory)
                : filteredItems.map(item => renderNode(item))}
              {activeCategory && filteredItems.length === 0 ? <p className="mg-nav-empty">Aucun élément accessible dans cette catégorie.</p> : null}
            </div>
            <div className="mg-mobile-nav-footer">{leaveSpace}{signOut}</div>
          </motion.div>
          ) : null}
        </AnimatePresence>
      </div>
    </MotionConfig>
  );
}
