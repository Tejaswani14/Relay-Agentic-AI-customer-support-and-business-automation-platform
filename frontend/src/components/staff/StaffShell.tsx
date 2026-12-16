import { lazy, Suspense, useState, type ReactNode } from "react";
import {
  CheckCircle2,
  Clock,
  Inbox,
  Layers,
  LogOut,
  UserCheck,
  UserCircle2,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import { AppShell } from "../../layouts/AppShell";
import { useSupportApp } from "../../services/ServiceContext";
import type { SupportQueue } from "../../services/supportService";
import { Button, NavItem, StatusBadge } from "../ui";
import { cn } from "../ui/cn";

const DevToolsMenu = import.meta.env.DEV
  ? lazy(() => import("../dev/DevToolsMenu").then((m) => ({ default: m.DevToolsMenu })))
  : null;

export type DeskViewFilter =
  | "ALL"
  | "MINE"
  | "UNASSIGNED"
  | "OPEN"
  | "IN_PROGRESS"
  | "RESOLVED";

export interface StaffCounts {
  all: number;
  mine: number;
  unassigned: number;
  open: number;
  inProgress: number;
  resolved: number;
}

export interface StaffShellProps {
  activeView: DeskViewFilter;
  onSelectView: (view: DeskViewFilter) => void;
  activeQueue: "ALL" | SupportQueue;
  onSelectQueue: (queue: "ALL" | SupportQueue) => void;
  counts: StaffCounts;
  headerActions?: ReactNode;
  contextPanel?: ReactNode;
  contextTitle?: string;
  contextOpen?: boolean;
  onContextOpenChange?: (open: boolean) => void;
  children: ReactNode;
}

const DEPARTMENTS: Array<"ALL" | SupportQueue> = [
  "ALL",
  "Shipping",
  "Returns",
  "Billing",
  "General",
];

export function StaffShell({
  activeView,
  onSelectView,
  activeQueue,
  onSelectQueue,
  counts,
  headerActions,
  contextPanel,
  contextTitle = "Customer & Order Details",
  contextOpen,
  onContextOpenChange,
  children,
}: StaffShellProps) {
  const { staffService, session, signOut } = useSupportApp();
  const navigate = useNavigate();
  const [desktopNavCollapsed, setDesktopNavCollapsed] = useState<boolean>(() =>
    typeof window !== "undefined" ? window.innerWidth < 1400 : true
  );
  const [desktopContextCollapsed, setDesktopContextCollapsed] = useState(false);

  const handleSignOut = async () => {
    await signOut();
    navigate("/login", { replace: true });
  };

  const sidebar = (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className="min-h-0 flex-1 overflow-y-auto pr-1">
        <p className="px-2 pb-1.5 text-[12px] leading-[16px] font-semibold uppercase tracking-wide text-[var(--muted)]">
          Support Inbox
        </p>
        <nav aria-label="Support inbox views" className="flex flex-col gap-1">
          <NavItem
            label="All tickets"
            icon={<Inbox size={16} />}
            badge={counts.all}
            active={activeView === "ALL"}
            onClick={() => onSelectView("ALL")}
          />
          <NavItem
            label="My tickets"
            icon={<UserCheck size={16} />}
            badge={counts.mine}
            active={activeView === "MINE"}
            onClick={() => onSelectView("MINE")}
          />
          <NavItem
            label="Unassigned"
            icon={<Layers size={16} />}
            badge={counts.unassigned}
            active={activeView === "UNASSIGNED"}
            onClick={() => onSelectView("UNASSIGNED")}
          />
          <NavItem
            label="Open"
            icon={<Clock size={16} />}
            badge={counts.open}
            active={activeView === "OPEN"}
            onClick={() => onSelectView("OPEN")}
          />
          <NavItem
            label="In Progress"
            icon={<Clock size={16} />}
            badge={counts.inProgress}
            active={activeView === "IN_PROGRESS"}
            onClick={() => onSelectView("IN_PROGRESS")}
          />
          <NavItem
            label="Resolved"
            icon={<CheckCircle2 size={16} />}
            badge={counts.resolved}
            active={activeView === "RESOLVED"}
            onClick={() => onSelectView("RESOLVED")}
          />
        </nav>

        <div className="mt-4 border-t border-[var(--line)] pt-3">
          <p className="px-2 pb-2 text-[12px] leading-[16px] font-semibold uppercase tracking-wide text-[var(--muted)]">
            Departments
          </p>
          <div className="flex flex-col gap-1">
            {DEPARTMENTS.map((dept) => {
              const selected = activeQueue === dept;
              return (
                <button
                  key={dept}
                  type="button"
                  onClick={() => onSelectQueue(dept)}
                  aria-pressed={selected}
                  className={cn(
                    "flex min-h-[38px] items-center justify-between rounded-[var(--radius-control)] px-3 py-1.5 text-left text-[13px] leading-[18px] font-medium transition-colors",
                    selected
                      ? "bg-[var(--tint)] text-[var(--pressed)] font-semibold"
                      : "text-[var(--ink)] hover:bg-[var(--canvas)]"
                  )}
                >
                  <span>{dept === "ALL" ? "All departments" : dept}</span>
                </button>
              );
            })}
          </div>
        </div>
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

          {staffService.isPrototypeMode ? (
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
      title="Relay Support Desk"
      compactTitle="Desk"
      subtitle="ShopNest Representative Workspace"
      modeLabel="Human Support"
      modeTone="brand"
      sidebarWidth="220"
      desktopNavCollapsed={desktopNavCollapsed}
      onDesktopNavCollapsedChange={setDesktopNavCollapsed}
      navToggleLabel={desktopNavCollapsed ? "Queues" : "Hide queues"}
      desktopContextCollapsed={desktopContextCollapsed}
      onDesktopContextCollapsedChange={setDesktopContextCollapsed}
      fullHeightDesktop
      headerActions={
        <div className="flex items-center gap-1.5 sm:gap-2">
          {headerActions}
          {session && desktopNavCollapsed && (
            <div className="hidden lg:flex lg:items-center lg:gap-1.5">
              {staffService.isPrototypeMode && import.meta.env.DEV && DevToolsMenu && (
                <Suspense fallback={null}>
                  <DevToolsMenu />
                </Suspense>
              )}
              <Button
                variant="quiet"
                leftIcon={<LogOut size={15} />}
                onClick={() => void handleSignOut()}
              >
                Sign out
              </Button>
            </div>
          )}
        </div>
      }
      sidebar={sidebar}
      sidebarTitle="Support Desk"
      contextPanel={contextPanel}
      contextTitle={contextTitle}
      contextOpen={contextOpen}
      onContextOpenChange={onContextOpenChange}
    >
      {children}
    </AppShell>
  );
}
