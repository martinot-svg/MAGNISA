"use client";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { AnimatePresence, MotionConfig, motion, useReducedMotion } from "motion/react";
import { Bell, Briefcase, Calculator, ChevronLeft, ChevronRight, FileText, FolderKanban, Gauge, Menu, MessagesSquare, Package, PanelLeftClose, PanelLeftOpen, Orbit, Scale, Settings2, ShoppingCart, Users, WalletCards, X, Search, Home, Plus, UserRound, ChevronDown, type LucideIcon } from "lucide-react";
import { BrandMark } from "@/components/brand-mark";
import { ThemeToggle } from "@/components/theme-toggle";
import { motionTiming, motionVariants } from "@/lib/motion-config";
import { confirmUnsavedChangesBeforeNavigation } from "@/components/form-validity-guard";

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

const CATEGORY_SUBTITLES: Record<string, string> = {
  "Vue générale": "Votre activité et vos indicateurs essentiels en un seul regard.",
  "Gestion commerciale": "Pilotez vos prospects, clients, ventes et engagements commerciaux.",
  "Finance & trésorerie": "Suivez vos flux financiers, paiements et positions de trésorerie.",
  "Comptabilité & fiscalité": "Organisez vos écritures, obligations et états comptables.",
  "Gestion sociale": "Centralisez le suivi social et les obligations associées.",
  "Ressources humaines & paie": "Gérez vos équipes, leurs dossiers et les opérations de paie.",
  "Achats & approvisionnements": "Suivez vos fournisseurs, commandes et approvisionnements.",
  "Gestion des stocks & articles": "Maîtrisez vos articles, niveaux de stock et mouvements.",
  "Projets & activités": "Organisez vos projets, ressources et activités opérationnelles.",
  "Documents & identité": "Retrouvez vos documents, modèles et paramètres d’identité.",
  "Communication & collaboration": "Retrouvez vos échanges, notifications et outils collaboratifs.",
  "Administration & paramètres": "Configurez votre espace et gérez ses accès.",
};

function activeModuleSubtitle(pathname: string, links: WorkspaceLink[]) {
  const root = links.filter(link => pathContains(pathname, link.href)).sort((a, b) => b.href.length - a.href.length)[0];
  return root ? CATEGORY_SUBTITLES[root.group] ?? "Retrouvez les outils et informations de ce module." : CATEGORY_SUBTITLES["Vue générale"];
}
type NavNode = WorkspaceLink | WorkspaceSubLink;
function hasChildren(node: NavNode): node is NavNode & { children: WorkspaceSubLink[] } {
  return Boolean(node.children?.length);
}

/**
 * Prépare uniquement les destinations terminales déjà autorisées par le serveur.
 * La limite évite de déclencher une rafale de préchargements sur les grandes catégories.
 */
export function collectCategoryPrefetchHrefs(nodes: NavNode[], limit = 8): string[] {
  const hrefs: string[] = [];
  const seen = new Set<string>();
  const visit = (items: NavNode[]) => {
    for (const node of items) {
      if (hrefs.length >= limit) return;
      if (hasChildren(node)) visit(node.children);
      else if (!seen.has(node.href)) {
        seen.add(node.href);
        hrefs.push(node.href);
      }
    }
  };
  visit(nodes);
  return hrefs;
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
export function AppWorkspace({ links, categories, notifications, notificationCount = 0, profileName, profileEmail, profileUsername, signOut, leaveSpace, children }: {
  links: WorkspaceLink[];
  categories: string[];
  notifications: ReactNode;
  notificationCount?: number;
  profileName: string;
  profileEmail: string;
  profileUsername?: string;
  signOut: ReactNode;
  leaveSpace: ReactNode;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const currentModuleTitle = useMemo(() => activeModuleLabel(pathname, links), [pathname, links]);
  const currentModuleSubtitle = useMemo(() => activeModuleSubtitle(pathname, links), [pathname, links]);
  const router = useRouter();
  const reducedMotion = useReducedMotion();
  const [collapsed, setCollapsed] = useState(false);
  const [narrow, setNarrow] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [open, setOpen] = useState(false);
  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  const [selectedPath, setSelectedPath] = useState<WorkspaceSubLink[]>([]);
  const [search, setSearch] = useState("");
  const [quickSearch, setQuickSearch] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [barCompact, setBarCompact] = useState(false);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const profileMenuRef = useRef<HTMLDivElement>(null);
  const profileButtonRef = useRef<HTMLButtonElement>(null);
  const quickSearchInput = useRef<HTMLInputElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const navigation = useRef<HTMLDivElement>(null);
  const cascadeCloseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const media = window.matchMedia("(max-width: 1023px)");
    const refresh = () => { setNarrow(media.matches); if (!media.matches) setOpen(false); else { setActiveCategory(null); setSelectedPath([]); } };
    refresh();
    setCollapsed(window.localStorage.getItem("magnisa-navigation-reduced") === "true");
    setHydrated(true);
    media.addEventListener("change", refresh);
    return () => media.removeEventListener("change", refresh);
  }, []);
  useEffect(() => {
    if (hydrated) window.localStorage.setItem("magnisa-navigation-reduced", String(collapsed));
  }, [collapsed, hydrated]);
  useEffect(() => { setOpen(false); setActiveCategory(null); setSelectedPath([]); setSearchOpen(false); setCreateOpen(false); setProfileOpen(false); }, [pathname]);
  useEffect(() => {
    if (narrow || !activeCategory) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Node && !target.parentElement?.closest(".mg-sidebar, .mg-cascade-desktop")) {
        setActiveCategory(null);
        setSelectedPath([]);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") { setActiveCategory(null); setSelectedPath([]); }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [activeCategory, narrow]);
  useEffect(() => {
    if (!profileOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !profileMenuRef.current?.contains(event.target)) setProfileOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") { setProfileOpen(false); profileButtonRef.current?.focus(); }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => { document.removeEventListener("pointerdown", onPointerDown); document.removeEventListener("keydown", onKeyDown); };
  }, [profileOpen]);
  useEffect(() => {
    if (!narrow) return;
    let previousY = window.scrollY;
    let frame = 0;
    const onScroll = () => {
      if (frame) cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const currentY = window.scrollY;
        if (currentY > previousY + 5 && currentY > 96) setBarCompact(true);
        else if (currentY < previousY - 5) setBarCompact(false);
        previousY = currentY;
        frame = 0;
      });
    };
    const viewport = window.visualViewport;
    const refreshKeyboard = () => {
      const viewportReduced = Boolean(viewport && window.innerHeight - viewport.height > 140);
      const focusedField = document.activeElement instanceof HTMLElement && Boolean(document.activeElement.closest("input,textarea,select,[contenteditable=true]"));
      setKeyboardOpen(viewportReduced || focusedField);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    viewport?.addEventListener("resize", refreshKeyboard);
    document.addEventListener("focusin", refreshKeyboard);
    document.addEventListener("focusout", refreshKeyboard);
    refreshKeyboard();
    return () => {
      window.removeEventListener("scroll", onScroll);
      viewport?.removeEventListener("resize", refreshKeyboard);
      document.removeEventListener("focusin", refreshKeyboard);
      document.removeEventListener("focusout", refreshKeyboard);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [narrow]);
  useEffect(() => {
    if (!searchOpen) return;
    quickSearchInput.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") { setSearchOpen(false); setQuickSearch(""); return; }
      if (event.key === "Tab") {
        const panel = document.querySelector<HTMLElement>(".mg-quick-search-panel");
        const nodes = panel ? Array.from(panel.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),a[href]')) : [];
        if (!nodes.length) return;
        const first = nodes[0], last = nodes[nodes.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [searchOpen]);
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
  const prefetchedCategories = useRef(new Set<string>());
  const cancelCascadeClose = () => {
    if (cascadeCloseTimer.current) clearTimeout(cascadeCloseTimer.current);
    cascadeCloseTimer.current = null;
  };
  const scheduleCascadeClose = () => {
    cancelCascadeClose();
    cascadeCloseTimer.current = setTimeout(() => {
      setActiveCategory(null);
      setSelectedPath([]);
      cascadeCloseTimer.current = null;
    }, 180);
  };
  const activateCategory = (category: string) => {
    cancelCascadeClose();
    prefetchCategory(category);
    setActiveCategory(category);
    setSelectedPath([]);
    setSearch("");
  };
  const prefetchCategory = (category: string) => {
    if (prefetchedCategories.current.has(category)) return;
    prefetchedCategories.current.add(category);
    for (const href of collectCategoryPrefetchHrefs(categoryLinks.get(category) ?? [])) {
      router.prefetch(href);
    }
  };
  const currentItems: NavNode[] = selectedPath.length
    ? (selectedPath[selectedPath.length - 1].children ?? [])
    : (categoryLinks.get(activeCategory ?? "") ?? []);
  const currentTitle = selectedPath.length ? selectedPath[selectedPath.length - 1].label : activeCategory;
  const filteredItems = currentItems.filter(item => item.label.toLocaleLowerCase().includes(search.toLocaleLowerCase()));
  const currentRootModule = useMemo(() => links.filter(link => pathContains(pathname, link.href)).sort((a, b) => b.href.length - a.href.length)[0], [links, pathname]);
  const collectCreateActions = (nodes: WorkspaceSubLink[] = []): WorkspaceSubLink[] => nodes.flatMap(node => [
    ...(node.key.includes("create") ? [node] : []),
    ...collectCreateActions(node.children ?? []),
  ]);
  const createActions = collectCreateActions(currentRootModule?.children ?? []);
  const quickSearchItems = useMemo(() => {
    const flatten = (nodes: Array<WorkspaceLink | WorkspaceSubLink>): Array<{ key: string; label: string; href: string; group: string }> =>
      nodes.flatMap(node => [
        { key: node.key, label: node.label, href: node.href, group: "group" in node ? node.group : currentRootModule?.label ?? "Module" },
        ...flatten(node.children ?? []),
      ]);
    const term = quickSearch.trim().toLocaleLowerCase();
    return flatten(links).filter(item => term && (item.label.toLocaleLowerCase().includes(term) || item.href.toLocaleLowerCase().includes(term))).slice(0, 12);
  }, [links, quickSearch, currentRootModule?.label]);
  useEffect(() => {
    if (!createOpen) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setCreateOpen(false); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [createOpen]);
  const openQuickSearch = () => { setCreateOpen(false); setSearchOpen(true); };
  const openCreateMenu = () => { setSearchOpen(false); setCreateOpen(value => !value); };
  const selectNode = (node: NavNode, depth = selectedPath.length) => {
    if (hasChildren(node)) setSelectedPath(path => [...path.slice(0, depth), node]);
    else { if (!confirmUnsavedChangesBeforeNavigation()) return; setOpen(false); router.push(node.href); }
  };
  const goBack = () => {
    if (selectedPath.length) setSelectedPath(path => path.slice(0, -1));
    else setActiveCategory(null);
    setSearch("");
  };
  const renderNode = (node: NavNode, depth = selectedPath.length) => {
    const expandable = hasChildren(node);
    const active = pathContains(pathname, node.href);
    return (
      <button key={node.key} type="button" className={"mg-nav-card" + (active ? " is-active" : "")} data-nav-href={node.href}
        onMouseEnter={() => {
          if (narrow) return;
          cancelCascadeClose();
          if (expandable) setSelectedPath(path => [...path.slice(0, depth), node]);
          else router.prefetch(node.href);
        }}
        onFocus={() => {
          if (expandable) setSelectedPath(path => [...path.slice(0, depth), node]);
          else router.prefetch(node.href);
        }}
        onClick={() => selectNode(node, depth)} aria-current={active ? "page" : undefined}
        aria-haspopup={expandable ? "true" : undefined}>
        <span className="mg-nav-card-label">{node.label}</span>
        {expandable ? <ChevronRight size={17} aria-hidden="true" /> : <span className="mg-nav-card-open">Ouvrir</span>}
      </button>
    );
  };
  const renderCategory = (category: string) => {
    const CategoryIcon = CATEGORY_ICONS[category] ?? FolderKanban;
    return (
      <button key={category} type="button" className={"mg-category-card" + (activeCategory === category ? " is-active" : "")}
        aria-label={category} title={category} aria-expanded={activeCategory === category}
        onMouseEnter={() => { if (!narrow) activateCategory(category); }}
        onFocus={() => activateCategory(category)}
        onClick={() => activateCategory(category)}>
        <span className="mg-category-icon"><CategoryIcon size={19} strokeWidth={1.9} aria-hidden="true" /></span>
        <span className="mg-category-label">{category}</span>
      </button>
    );
  };
  const desktopPanel = (title: string, items: NavNode[], level: number) => (
    <section className="mg-cascade-panel" key={title + level} aria-label={title}>
      <div className="mg-cascade-heading"><span>{title}</span></div>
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
        <aside className="mg-sidebar" id="mg-nav" aria-label="Navigation des modules" inert={!open && (narrow || !hydrated)} onMouseLeave={() => { if (!narrow) scheduleCascadeClose(); }}>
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

        </aside>
        <main className="mg-main" id="contenu-principal">
          <header className="mg-topbar">
            <div className="mg-topbar-left">
              <button type="button" className="mg-icon-button mg-menu-trigger" ref={menuButton} aria-label="Ouvrir le menu des catégories"
                aria-controls={narrow ? "mg-mobile-nav" : "mg-nav"} aria-expanded={open} onClick={() => setOpen(true)}><Menu size={21} /></button>
              <div className="mg-topbar-title mg-topbar-title-module" aria-label={currentModuleTitle}>
                <h1>{currentModuleTitle}</h1>
                <span className="mg-topbar-subtitle">{currentModuleSubtitle}</span>
              </div>
            </div>
            <div className="mg-topbar-right">
              <ThemeToggle />
              {notifications}
              <div className="mg-profile-menu" ref={profileMenuRef}>
                <button type="button" ref={profileButtonRef} className="mg-profile-trigger" aria-label="Ouvrir le menu du profil" aria-haspopup="dialog" aria-expanded={profileOpen} onClick={() => setProfileOpen(value => !value)}>
                  <span className="mg-profile-avatar" aria-hidden="true">{profileName.trim().split(/\s+/).filter(Boolean).slice(0,2).map(part => part[0]?.toLocaleUpperCase()).join("") || "M"}</span>
                  <span className="mg-profile-trigger-copy"><strong>{profileName}</strong><small>{profileUsername ? "@" + profileUsername : profileEmail}</small></span>
                  <ChevronDown size={16} aria-hidden="true" />
                </button>
                {profileOpen ? (
                  <section className="mg-profile-dropdown" role="dialog" aria-label="Menu du profil">
                    <div className="mg-profile-summary">
                      <span className="mg-profile-avatar mg-profile-avatar-large" aria-hidden="true">{profileName.trim().split(/\s+/).filter(Boolean).slice(0,2).map(part => part[0]?.toLocaleUpperCase()).join("") || "M"}</span>
                      <span><strong>{profileName}</strong><small>{profileEmail}</small>{profileUsername ? <small>@{profileUsername}</small> : null}</span>
                    </div>
                    <div className="mg-profile-dropdown-links">
                      <Link href="/mon-profil" onClick={() => setProfileOpen(false)}><UserRound size={17}/>Mon profil</Link>
                      <Link href="/parametres" onClick={() => setProfileOpen(false)}><Settings2 size={17}/>Paramètres</Link>
                    </div>
                    <div className="mg-profile-dropdown-actions">{leaveSpace}{signOut}</div>
                  </section>
                ) : null}
              </div>
            </div>
          </header>
          <div className="mg-cascade-shell">
            {!narrow ? (
              <div className="mg-cascade-desktop" aria-label="Navigation hiérarchique"
                onMouseEnter={cancelCascadeClose} onMouseLeave={scheduleCascadeClose}>
                <section className="mg-cascade-panel mg-cascade-categories" aria-label="Catégories">
                  <div className="mg-cascade-heading"><span>Catégories</span></div>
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
            initial={reducedMotion ? false : { y: "-100%" }}
            animate={{ y: 0 }}
            exit={reducedMotion ? undefined : { y: "-100%" }}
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

        {narrow && !open ? (
          <>
            {searchOpen ? (
              <div className="mg-quick-search-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) { setSearchOpen(false); setQuickSearch(""); } }}>
                <section className="mg-quick-search-panel" role="dialog" aria-modal="true" aria-label="Recherche dans la navigation MAGNISA">
                  <div className="mg-quick-search-heading"><strong>Recherche MAGNISA</strong><button type="button" className="mg-icon-button" aria-label="Fermer la recherche" onClick={() => { setSearchOpen(false); setQuickSearch(""); }}><X size={19}/></button></div>
                  <label className="mg-quick-search-field"><Search size={18}/><input ref={quickSearchInput} value={quickSearch} onChange={event => setQuickSearch(event.target.value)} placeholder="Rechercher un module ou une page" aria-label="Rechercher un module ou une page" /></label>
                  <div className="mg-quick-search-results">
                    {quickSearch ? quickSearchItems.map(item => <button type="button" key={item.key} onClick={() => { if (!confirmUnsavedChangesBeforeNavigation()) return; setSearchOpen(false); setQuickSearch(""); router.push(item.href); }}><span><strong>{item.label}</strong><small>{item.group}</small></span><ChevronRight size={17}/></button>) : <p>Saisis un nom de module ou de page accessible.</p>}
                    {quickSearch && quickSearchItems.length === 0 ? <p>Aucun résultat accessible.</p> : null}
                  </div>
                </section>
              </div>
            ) : null}
            {createOpen ? (
              <div className="mg-create-menu" role="dialog" aria-label={`Créer dans ${currentRootModule?.label ?? currentModuleTitle}`}>
                <div className="mg-create-menu-heading">Créer · {currentRootModule?.label ?? currentModuleTitle}</div>
                {createActions.length ? createActions.map(action => <button type="button" key={action.key} onClick={() => { if (!confirmUnsavedChangesBeforeNavigation()) return; setCreateOpen(false); router.push(action.href); }}><Plus size={17}/><span>{action.label}</span></button>) : <p>Aucune action de création rapide n’est disponible pour ce module avec tes autorisations actuelles.</p>}
              </div>
            ) : null}
            {!keyboardOpen ? (
              <nav className={"mg-mobile-floating-nav" + (barCompact ? " is-compact" : "")} aria-label="Navigation rapide">
                <Link href="/dashboard" className={pathContains(pathname, "/dashboard") ? "is-active" : ""} aria-current={pathContains(pathname, "/dashboard") ? "page" : undefined}><Home size={21} fill="currentColor"/><span>Accueil</span></Link>
                <button type="button" onClick={openQuickSearch} aria-expanded={searchOpen}><Search size={21}/><span>Recherche</span></button>
                <button type="button" className="mg-mobile-create" onClick={openCreateMenu} aria-expanded={createOpen} aria-label="Créer dans le module actuel"><span><Plus size={27} strokeWidth={2.4}/></span><small>Créer</small></button>
                <Link href="/notifications" className={pathContains(pathname, "/notifications") ? "is-active" : ""} aria-current={pathContains(pathname, "/notifications") ? "page" : undefined}><span className="mg-mobile-alert-icon"><Bell size={21} fill="currentColor"/>{notificationCount > 0 ? <i>{notificationCount > 99 ? "99+" : notificationCount}</i> : null}</span><span>Alertes</span></Link>
                <Link href="/mon-profil" className={pathContains(pathname, "/mon-profil") ? "is-active" : ""} aria-current={pathContains(pathname, "/mon-profil") ? "page" : undefined}><UserRound size={21} fill="currentColor"/><span>Profil</span></Link>
              </nav>
            ) : null}
          </>
        ) : null}
      </div>
    </MotionConfig>
  );
}
