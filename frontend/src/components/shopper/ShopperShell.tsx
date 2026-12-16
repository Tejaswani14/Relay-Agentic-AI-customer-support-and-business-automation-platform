import { lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  LogOut,
  MessageSquare,
  MessageSquarePlus,
  Ticket,
  UserCircle2,
} from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { AppShell } from "../../layouts/AppShell";
import { useSupportApp } from "../../services/ServiceContext";
import type { ConversationSummary } from "../../services/supportService";
import { formatIstDateOnly } from "../../utils/formatters";
import { Button, NavItem, StatusBadge, type BadgeTone } from "../ui";

const DevToolsMenu = import.meta.env.DEV
  ? lazy(() => import("../dev/DevToolsMenu").then((m) => ({ default: m.DevToolsMenu })))
  : null;

export interface ShopperShellProps {
  title?: string;
  compactTitle?: string;
  subtitle?: string;
  modeLabel?: string;
  modeTone?: BadgeTone;
  headerActions?: ReactNode;
  contextPanel?: ReactNode;
  contextTitle?: string;
  contextOpen?: boolean;
  onContextOpenChange?: (open: boolean) => void;
  children: ReactNode;
}

export function ShopperShell({
  title = "Relay Support",
  compactTitle = "Relay",
  subtitle = "ShopNest Customer Care",
  modeLabel = "Support Assistant",
  modeTone = "brand",
  headerActions,
  contextPanel,
  contextTitle = "Policy & Order Details",
  contextOpen,
  onContextOpenChange,
  children,
}: ShopperShellProps) {
  const { service, session, signOut } = useSupportApp();
  const navigate = useNavigate();
  const location = useLocation();

  const [extraConversations, setExtraConversations] = useState<ConversationSummary[]>([]);
  const [extraNextCursor, setExtraNextCursor] = useState<string | null>(null);
  const [hasLoadedMore, setHasLoadedMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);

  const {
    data: firstPage,
    isLoading: conversationsLoading,
    isError: conversationsError,
    refetch: refetchConversations,
  } = useQuery({
    queryKey: ["conversations", session?.actor_id],
    queryFn: async () => {
      if (service.listConversationsPage) {
        return service.listConversationsPage();
      }
      const items = await service.listConversations();
      return { items, next_cursor: null };
    },
    enabled: Boolean(session),
  });

  useEffect(() => {
    setExtraConversations([]);
    setExtraNextCursor(null);
    setHasLoadedMore(false);
    setLoadMoreError(null);
  }, [session?.actor_id, firstPage]);

  const conversations = [...(firstPage?.items ?? []), ...extraConversations];
  const nextCursor = hasLoadedMore ? extraNextCursor : (firstPage?.next_cursor ?? null);

  const { data: tickets = [] } = useQuery({
    queryKey: ["tickets", session?.actor_id],
    queryFn: () => service.listTickets(),
    enabled: Boolean(session && service.isPrototypeMode),
  });

  const handleLoadMore = async () => {
    if (!nextCursor || !service.listConversationsPage || loadingMore) return;
    setLoadingMore(true);
    setLoadMoreError(null);
    try {
      const page = await service.listConversationsPage(nextCursor);
      setExtraConversations((prev) => {
        const seen = new Set([
          ...(firstPage?.items ?? []).map((c) => c.id),
          ...prev.map((c) => c.id),
        ]);
        return [...prev, ...page.items.filter((c) => !seen.has(c.id))];
      });
      setExtraNextCursor(page.next_cursor);
      setHasLoadedMore(true);
    } catch (err) {
      setLoadMoreError(
        err instanceof Error ? err.message : "Could not load older conversations."
      );
    } finally {
      setLoadingMore(false);
    }
  };

  const openTicketCount = tickets.filter((t) => t.status !== "RESOLVED").length;

  const handleNewConversation = () => {
    navigate("/help");
  };

  const handleSignOut = async () => {
    await signOut();
    navigate("/login", { replace: true });
  };

  const sidebar = (
    <div className="flex h-full min-h-0 flex-col gap-3">
      {/* Pinned top controls */}
      <div className="flex shrink-0 flex-col gap-3">
        <Button
          variant="primary"
          fullWidth
          leftIcon={<MessageSquarePlus size={16} />}
          onClick={handleNewConversation}
        >
          New conversation
        </Button>

        <nav aria-label="Customer navigation" className="flex flex-col gap-1">
          <NavItem
            label="Support home"
            icon={<MessageSquare size={16} />}
            active={location.pathname === "/help"}
            onClick={() => navigate("/help")}
          />
          <NavItem
            label="My Tickets"
            icon={<Ticket size={16} />}
            badge={openTicketCount > 0 ? openTicketCount : undefined}
            active={location.pathname.startsWith("/tickets")}
            onClick={() => navigate("/tickets")}
          />
        </nav>
      </div>

      {/* Independently scrollable history */}
      <div className="min-h-0 flex-1 overflow-y-auto border-t border-[var(--line)] pt-3 pr-1">
        <p className="px-2 pb-1.5 text-[12px] leading-[16px] font-semibold uppercase tracking-wide text-[var(--muted)]">
          Recent conversations
        </p>
        {conversationsLoading ? (
          <p className="px-2 py-1 text-[13px] leading-[18px] text-[var(--muted)]">
            Loading conversations…
          </p>
        ) : conversationsError ? (
          <div className="px-2 py-1 text-[13px] leading-[18px] text-[var(--error-ink)]">
            <p>Unable to load conversation history.</p>
            <Button
              variant="quiet"
              className="mt-1 px-2 text-[12px]"
              onClick={() => void refetchConversations()}
            >
              Retry
            </Button>
          </div>
        ) : conversations.length === 0 ? (
          <p className="px-2 py-1 text-[13px] leading-[18px] text-[var(--muted)]">
            No conversations yet.
          </p>
        ) : (
          <div className="flex flex-col gap-1">
            {conversations.map((conv) => {
              const active = location.pathname === `/help/${conv.id}`;
              return (
                <button
                  key={conv.id}
                  type="button"
                  onClick={() => navigate(`/help/${conv.id}`)}
                  aria-current={active ? "page" : undefined}
                  className={
                    active
                      ? "flex flex-col rounded-[var(--radius-control)] bg-[var(--tint)] px-3 py-2 text-left text-[var(--pressed)]"
                      : "flex flex-col rounded-[var(--radius-control)] px-3 py-2 text-left text-[var(--ink)] hover:bg-[var(--canvas)]"
                  }
                >
                  <span className="truncate text-[14px] leading-[20px] font-medium">
                    {conv.title}
                  </span>
                  {conv.last_message_preview && (
                    <span className="mt-0.5 truncate text-[12px] leading-[16px] text-[var(--muted)]">
                      {conv.last_message_preview}
                    </span>
                  )}
                  <span className="mt-0.5 truncate text-[12px] leading-[16px] text-[var(--muted)]">
                    {conv.verified_order_id ? `${conv.verified_order_id} · ` : ""}
                    {formatIstDateOnly(conv.updated_at)}
                  </span>
                </button>
              );
            })}
            {loadMoreError && (
              <p className="px-2 pt-1 text-[12px] text-[var(--error-ink)]">{loadMoreError}</p>
            )}
            {nextCursor && (
              <Button
                variant="quiet"
                fullWidth
                loading={loadingMore}
                loadingLabel="Loading…"
                onClick={() => void handleLoadMore()}
              >
                Load more
              </Button>
            )}
          </div>
        )}
      </div>

      {/* Pinned bottom profile & sign out */}
      {session && (
        <div className="shrink-0 border-t border-[var(--line)] pt-3">
          <div className="flex items-center gap-2.5 px-2">
            <UserCircle2 size={22} className="shrink-0 text-[var(--muted)]" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[14px] leading-[20px] font-semibold text-[var(--ink)]">
                {session.display_name}
              </p>
              <p className="truncate text-[12px] leading-[16px] text-[var(--muted)]">
                {session.email}
              </p>
            </div>
          </div>

          <Button
            variant="quiet"
            fullWidth
            leftIcon={<LogOut size={15} />}
            className="mt-2 justify-start text-[var(--muted)]"
            onClick={() => void handleSignOut()}
          >
            Sign out
          </Button>

          {service.isPrototypeMode ? (
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 px-2">
              <StatusBadge tone="neutral">Prototype</StatusBadge>
              {import.meta.env.DEV && DevToolsMenu && (
                <Suspense fallback={null}>
                  <DevToolsMenu />
                </Suspense>
              )}
            </div>
          ) : (
            import.meta.env.DEV && (
              <div className="mt-2 flex items-center px-2">
                <StatusBadge tone="brand">Live API</StatusBadge>
              </div>
            )
          )}
        </div>
      )}
    </div>
  );

  return (
    <AppShell
      title={title}
      compactTitle={compactTitle}
      subtitle={subtitle}
      modeLabel={modeLabel}
      modeTone={modeTone}
      headerActions={headerActions}
      sidebar={sidebar}
      sidebarTitle="ShopNest Help"
      contextPanel={contextPanel}
      contextTitle={contextTitle}
      contextOpen={contextOpen}
      onContextOpenChange={onContextOpenChange}
    >
      {children}
    </AppShell>
  );
}
