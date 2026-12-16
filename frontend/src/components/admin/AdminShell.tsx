import { lazy, Suspense, type ReactNode } from "react";
import { BarChart3, BookOpen, LogOut, UserCircle2 } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { AppShell } from "../../layouts/AppShell";
import { useSupportApp } from "../../services/ServiceContext";
import { Button, NavItem, StatusBadge, type BadgeTone } from "../ui";

const DevToolsMenu = import.meta.env.DEV
  ? lazy(() => import("../dev/DevToolsMenu").then((m) => ({ default: m.DevToolsMenu })))
  : null;

export interface AdminShellProps {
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

export function AdminShell({
  title = "Relay Admin",
  compactTitle = "Admin",
  subtitle = "ShopNest Knowledge & AI Analytics",
  modeLabel = "Admin Console",
  modeTone = "brand",
  headerActions,
  contextPanel,
  contextTitle = "Document Preview",
  contextOpen,
  onContextOpenChange,
  children,
}: AdminShellProps) {
  const { adminService, session, signOut } = useSupportApp();
  const navigate = useNavigate();
  const location = useLocation();

  const handleSignOut = async () => {
    await signOut();
    navigate("/login", { replace: true });
  };

  const sidebar = (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className="flex flex-1 flex-col gap-1 overflow-y-auto">
        <p className="px-2 pb-1.5 text-[12px] leading-[16px] font-semibold uppercase tracking-wide text-[var(--muted)]">
          Administration
        </p>
        <nav aria-label="Admin navigation" className="flex flex-col gap-1">
          <NavItem
            label="Knowledge Base"
            icon={<BookOpen size={16} />}
            active={location.pathname.startsWith("/knowledge")}
            onClick={() => navigate("/knowledge")}
          />
          <NavItem
            label="AI Reports"
            icon={<BarChart3 size={16} />}
            active={location.pathname.startsWith("/reports")}
            onClick={() => navigate("/reports")}
          />
        </nav>
      </div>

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

          {adminService.isPrototypeMode ? (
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
      sidebarTitle="Admin Console"
      contextPanel={contextPanel}
      contextTitle={contextTitle}
      contextOpen={contextOpen}
      onContextOpenChange={onContextOpenChange}
    >
      {children}
    </AppShell>
  );
}
