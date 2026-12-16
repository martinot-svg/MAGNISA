"use client";

import { formatDateTimeDisplay } from "@/lib/date-format";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Bell, ExternalLink } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { ensureRealtimeAuth } from "@/lib/notifications/realtime-auth";
import { confirmUnsavedChangesBeforeNavigation } from "@/components/form-validity-guard";

type NotificationRow = {
  id: string;
  title: string;
  body: string;
  priority: "info" | "attention" | "urgent" | "critical";
  category: string;
  action_url: string | null;
  read_at: string | null;
  created_at: string;
};

const priorityColor: Record<string, string> = {
  info: "var(--mg-status-info-fg)",
  attention: "var(--mg-status-warning-fg)",
  urgent: "var(--mg-status-warning-solid)",
  critical: "var(--mg-status-danger-fg)",
};

export function NotificationBell({ userId, organizationId, initialUnread = 0 }: {
  userId: string;
  organizationId: string;
  initialUnread?: number;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationRow[]>([]);
  const [unread, setUnread] = useState(initialUnread);
  const [refreshing, setRefreshing] = useState(false);
  const [markAllPending, setMarkAllPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingIds, setPendingIds] = useState<Set<string>>(() => new Set());

  async function refresh() {
    setRefreshing(true);
    try {
      const supabase = supabaseBrowser();
      const { data } = await supabase
        .from("notifications")
        .select("id,title,body,priority,category,action_url,read_at,created_at")
        .eq("organization_id", organizationId)
        .eq("recipient_user_id", userId)
        .is("archived_at", null)
        .order("created_at", { ascending: false })
        .limit(8);
      if (data === null) throw new Error("Impossible de charger les notifications.");

      setItems(data as NotificationRow[]);
      const { count, error: countError } = await supabase
        .from("notifications")
        .select("id", { count: "exact", head: true })
        .eq("organization_id", organizationId)
        .eq("recipient_user_id", userId)
        .is("archived_at", null)
        .is("read_at", null);
      if (countError) throw countError;
      setUnread(count ?? 0);
      setError(null);
    } catch {
      setError("Impossible de charger les notifications. Réessaie.");
    } finally {
      setRefreshing(false);
    }
  }

  useEffect(() => {
    const supabase = supabaseBrowser();
    let active = true;
    let channel: ReturnType<typeof supabase.channel> | null = null;
    let didRefresh = false;

    const refreshOnce = () => {
      if (didRefresh || !active) return;
      didRefresh = true;
      void refresh();
    };

    const subscribe = () => {
      if (!active || channel) return;
      channel = supabase
        .channel(`notifications-${organizationId}-${userId}`)
        .on("postgres_changes", {
          event: "*",
          schema: "public",
          table: "notifications",
          filter: `recipient_user_id=eq.${userId}`,
        }, () => void refresh())
        .subscribe();
    };

    const start = async () => {
      const authenticated = await ensureRealtimeAuth(supabase);
      if (!active || !authenticated) return;
      subscribe();
      refreshOnce();
    };
    void start();

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.access_token) {
        supabase.realtime.setAuth(session.access_token);
        subscribe();
        queueMicrotask(refreshOnce);
      } else {
        didRefresh = false;
        if (channel) {
          const current = channel;
          channel = null;
          void supabase.removeChannel(current);
        }
      }
    });

    return () => {
      active = false;
      subscription.unsubscribe();
      if (channel) void supabase.removeChannel(channel);
    };
  }, [organizationId, userId]);

  async function markRead(id: string) {
    setPendingIds((current) => new Set(current).add(id));
    try {
      const supabase = supabaseBrowser();
      const { error: updateError } = await supabase.from("notifications").update({ read_at: new Date().toISOString() })
        .eq("id", id).eq("recipient_user_id", userId);
      if (updateError) throw updateError;
      await refresh();
    } catch {
      setError("Impossible de marquer cette notification comme lue. Réessaie.");
    } finally {
      setPendingIds((current) => { const next = new Set(current); next.delete(id); return next; });
    }
  }

  async function openNotification(item: NotificationRow) {
    if (!confirmUnsavedChangesBeforeNavigation()) return;
    if (!item.read_at) await markRead(item.id);
    setOpen(false);
    if (item.action_url?.startsWith("/")) router.push(item.action_url);
    else router.push("/notifications");
  }

  async function markAllRead() {
    setMarkAllPending(true);
    try {
      const supabase = supabaseBrowser();
      const { error: updateError } = await supabase.from("notifications")
        .update({ read_at: new Date().toISOString() })
        .eq("organization_id", organizationId)
        .eq("recipient_user_id", userId)
        .is("read_at", null)
        .is("archived_at", null);
      if (updateError) throw updateError;
      await refresh();
    } catch {
      setError("Impossible de marquer toutes les notifications comme lues. Réessaie.");
    } finally {
      setMarkAllPending(false);
    }
  }

  return (
    <div style={{ position: "relative" }}>
      <button type="button" aria-label="Ouvrir les notifications" aria-expanded={open}
        onClick={() => { setOpen((v) => !v); if (!open) void refresh().catch(() => setError("Impossible de charger les notifications. Réessaie.")); }}
        style={{ position: "relative", width: 42, height: 42, border: "1px solid var(--mg-border-default)", borderRadius: 12, background: "var(--mg-bg-surface)", color: "inherit", display: "grid", placeItems: "center", cursor: "pointer" }}>
        <Bell size={19} />
        {unread > 0 && <span style={{ position: "absolute", top: -5, right: -5, minWidth: 18, height: 18, padding: "0 4px", borderRadius: 20, background: "var(--mg-status-danger-solid)", color: "var(--mg-action-primary-text)", fontSize: 10, fontWeight: 700, display: "grid", placeItems: "center" }}>{unread > 99 ? "99+" : unread}</span>}
      </button>
      {open && <div role="dialog" aria-label="Notifications récentes" style={{ position: "absolute", zIndex: 80, right: 0, top: 50, width: "min(380px, calc(100vw - 28px))", background: "var(--mg-bg-surface)", border: "1px solid var(--mg-border-default)", borderRadius: 16, boxShadow: "var(--mg-shadow-popover)", overflow: "hidden", color: "var(--mg-text-primary)" }}>
        <div style={{ padding: "14px 16px", display: "flex", alignItems: "center", justifyContent: "space-between", borderBottom: "1px solid var(--mg-border-default)" }}>
          <strong style={{ fontSize: 14 }}>Notifications {unread > 0 ? `(${unread})` : ""}</strong>
          <button type="button" disabled={markAllPending || unread === 0} aria-busy={markAllPending} onClick={() => void markAllRead()} style={{ border: 0, background: "transparent", color: "var(--mg-action-primary-bg)", fontSize: 12, cursor: markAllPending ? "wait" : "pointer" }}>{markAllPending ? "Mise à jour…" : "Tout lire"}</button>
        </div>
        {error && <p role="alert" className="error" style={{ margin: 0, padding: "8px 16px" }}>{error}</p>}
        {refreshing && <p role="status" aria-live="polite" style={{ margin: 0, padding: "7px 16px", color: "var(--mg-text-secondary)", fontSize: 11 }}>Actualisation des notifications…</p>}
        <div style={{ maxHeight: 390, overflowY: "auto" }}>
          {items.length === 0 ? <div style={{ padding: 28, textAlign: "center", color: "var(--mg-text-secondary)", fontSize: 13 }}>Aucune notification pour le moment.</div> :
            items.map((item) => <button type="button" key={item.id} disabled={pendingIds.has(item.id)} aria-busy={pendingIds.has(item.id)} onClick={() => void openNotification(item)} style={{ display: "block", width: "100%", textAlign: "left", padding: "13px 16px", border: 0, borderBottom: "1px solid var(--mg-border-default)", background: item.read_at ? "transparent" : "var(--mg-nav-item-active-bg)", cursor: pendingIds.has(item.id) ? "wait" : "pointer", opacity: pendingIds.has(item.id) ? .65 : 1, color: "inherit" }}>
              <span style={{ display: "flex", alignItems: "center", gap: 7 }}>
                {!item.read_at && <span style={{ width: 7, height: 7, borderRadius: 20, background: "var(--mg-action-primary-bg)" }} />}
                <strong style={{ fontSize: 13, flex: 1 }}>{pendingIds.has(item.id) ? "Ouverture en cours…" : item.title}</strong>
                <span style={{ width: 7, height: 7, borderRadius: 20, background: priorityColor[item.priority] }} />
              </span>
              <span style={{ display: "block", fontSize: 12, color: "var(--mg-text-secondary)", lineHeight: 1.45, marginTop: 5 }}>{item.body}</span>
              <span style={{ display: "block", fontSize: 10, color: "var(--mg-text-muted)", marginTop: 6 }}>{formatDateTimeDisplay(item.created_at)}</span>
            </button>)}
        </div>
        <Link href="/notifications" onClick={() => setOpen(false)} style={{ padding: 13, display: "flex", justifyContent: "center", gap: 7, color: "var(--mg-action-primary-bg)", textDecoration: "none", fontSize: 12, fontWeight: 650 }}>
          Voir toutes les notifications <ExternalLink size={13} />
        </Link>
      </div>}
    </div>
  );
}
