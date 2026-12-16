import { useEffect, useState, type ReactNode } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Menu, PanelLeft, PanelRight, ShieldCheck, X } from "lucide-react";
import { cn } from "../components/ui/cn";
import { Button, IconButton } from "../components/ui/Button";
import { StatusBadge, type BadgeTone } from "../components/ui/Badge";
import { useOptionalToastHost } from "../components/ui/Toast";

export interface AppShellProps {
  title: string;
  compactTitle?: string;
  subtitle?: string;
  modeLabel?: string;
  modeTone?: BadgeTone;
  headerActions?: ReactNode;
  sidebar?: ReactNode;
  sidebarTitle?: string;
  sidebarWidth?: "220" | "240" | "320";
  desktopNavCollapsed?: boolean;
  onDesktopNavCollapsedChange?: (collapsed: boolean) => void;
  navToggleLabel?: string;
  contextPanel?: ReactNode;
  contextTitle?: string;
  contextOpen?: boolean;
  onContextOpenChange?: (open: boolean) => void;
  desktopContextCollapsed?: boolean;
  onDesktopContextCollapsedChange?: (collapsed: boolean) => void;
  fullHeightDesktop?: boolean;
  banner?: ReactNode;
  children: ReactNode;
}

export function AppShell({
  title,
  compactTitle,
  subtitle,
  modeLabel = "Guided support",
  modeTone = "brand",
  headerActions,
  sidebar,
  sidebarTitle = "Navigation",
  sidebarWidth = "240",
  desktopNavCollapsed,
  onDesktopNavCollapsedChange,
  navToggleLabel = "Views",
  contextPanel,
  contextTitle = "Context details",
  contextOpen: controlledContextOpen,
  onContextOpenChange,
  desktopContextCollapsed,
  onDesktopContextCollapsedChange,
  fullHeightDesktop = false,
  banner,
  children,
}: AppShellProps) {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [uncontrolledContextOpen, setUncontrolledContextOpen] = useState(false);
  const contextOpen = controlledContextOpen ?? uncontrolledContextOpen;
  const setContextOpen = onContextOpenChange ?? setUncontrolledContextOpen;
  const setToastHost = useOptionalToastHost();
  const [toastEl, setToastEl] = useState<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!setToastHost) return;
    setToastHost(toastEl);
    return () => setToastHost(null);
  }, [setToastHost, toastEl]);

  const isNavCollapsible = Boolean(sidebar && onDesktopNavCollapsedChange);
  const showDesktopSidebar = Boolean(sidebar && !desktopNavCollapsed);
  const isContextCollapsible = Boolean(contextPanel && onDesktopContextCollapsedChange);
  const showDesktopContext = Boolean(contextPanel && !desktopContextCollapsed);

  return (
    <div
      className={cn(
        "min-h-screen bg-[var(--canvas)] text-[var(--ink)] flex flex-col",
        fullHeightDesktop && "lg:h-screen lg:overflow-hidden"
      )}
    >
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-[var(--radius-control)] focus:bg-[var(--panel)] focus:px-4 focus:py-2 focus:text-[14px] focus:font-semibold focus:text-[var(--ink)] focus:shadow-[var(--shadow-overlay)]"
      >
        Skip to main content
      </a>

      <header className="sticky top-0 z-30 border-b border-[var(--line)] bg-[var(--panel)]">
        <div className="mx-auto flex min-h-[64px] max-w-[1440px] items-center justify-between gap-2 px-4 sm:gap-3">
          <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
            {sidebar && (
              <div className="shrink-0 lg:hidden">
                <IconButton
                  label="Open navigation menu"
                  icon={<Menu size={20} />}
                  onClick={() => setMobileNavOpen(true)}
                />
              </div>
            )}
            {isNavCollapsible && (
              <div className="hidden shrink-0 lg:block">
                <Button
                  variant={desktopNavCollapsed ? "secondary" : "quiet"}
                  leftIcon={<PanelLeft size={16} />}
                  aria-expanded={!desktopNavCollapsed}
                  onClick={() => onDesktopNavCollapsedChange?.(!desktopNavCollapsed)}
                >
                  {navToggleLabel}
                </Button>
              </div>
            )}
            <div className="flex min-w-0 flex-1 items-center gap-2.5 overflow-hidden">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-[var(--action)] text-white">
                <ShieldCheck size={18} aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 min-w-0">
                  {compactTitle ? (
                    <>
                      <span className="truncate text-[16px] leading-[22px] font-semibold text-[var(--ink)] sm:hidden">
                        {compactTitle}
                      </span>
                      <span className="hidden truncate text-[16px] leading-[22px] font-semibold text-[var(--ink)] sm:inline">
                        {title}
                      </span>
                    </>
                  ) : (
                    <span className="truncate text-[16px] leading-[22px] font-semibold text-[var(--ink)]">
                      {title}
                    </span>
                  )}
                  <span className="hidden md:inline-flex shrink-0">
                    <StatusBadge tone={modeTone}>{modeLabel}</StatusBadge>
                  </span>
                </div>
                {subtitle && (
                  <p className="hidden sm:block truncate text-[13px] leading-[18px] text-[var(--muted)]">
                    {subtitle}
                  </p>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {headerActions}
            {isContextCollapsible && (
              <div className="hidden xl:block">
                <Button
                  variant={desktopContextCollapsed ? "secondary" : "quiet"}
                  leftIcon={<PanelRight size={16} />}
                  aria-expanded={!desktopContextCollapsed}
                  onClick={() => onDesktopContextCollapsedChange?.(!desktopContextCollapsed)}
                >
                  {desktopContextCollapsed ? "Show details" : "Hide details"}
                </Button>
              </div>
            )}
            {contextPanel && (
              <div className="xl:hidden">
                <IconButton
                  label={`Open ${contextTitle.toLowerCase()}`}
                  variant="secondary"
                  icon={<PanelRight size={18} />}
                  onClick={() => setContextOpen(true)}
                />
              </div>
            )}
          </div>
        </div>
      </header>

      <div ref={setToastEl} className="shrink-0" />

      {banner && (
        <div className="shrink-0 border-b border-[var(--line)] bg-[var(--panel)]">
          <div className="mx-auto max-w-[1440px] px-4 py-2">{banner}</div>
        </div>
      )}

      <div
        className={cn(
          "mx-auto flex w-full max-w-[1440px] flex-1 gap-4 px-4 py-4 sm:py-5 xl:gap-5",
          fullHeightDesktop && "lg:min-h-0 lg:overflow-hidden"
        )}
      >
        {showDesktopSidebar && (
          <aside
            aria-label={sidebarTitle}
            className={cn(
              "hidden shrink-0 lg:block",
              sidebarWidth === "320"
                ? "w-[320px]"
                : sidebarWidth === "220"
                  ? "w-[220px]"
                  : "w-[240px]",
              fullHeightDesktop && "lg:flex lg:min-h-0 lg:flex-col"
            )}
          >
            <div
              className={cn(
                "flex flex-col overflow-hidden rounded-[var(--radius-panel)] border border-[var(--line)] bg-[var(--panel)] p-3 shadow-[var(--shadow-panel)]",
                fullHeightDesktop
                  ? "flex-1 min-h-0"
                  : "sticky top-[88px] max-h-[calc(100vh-112px)]"
              )}
            >
              {sidebar}
            </div>
          </aside>
        )}

        <main
          id="main-content"
          tabIndex={-1}
          className={cn(
            "min-w-0 flex-1 focus:outline-none",
            fullHeightDesktop && "lg:flex lg:min-h-0 lg:flex-col lg:overflow-hidden"
          )}
        >
          {children}
        </main>

        {showDesktopContext && (
          <aside
            aria-label={contextTitle}
            className={cn(
              "hidden w-[280px] shrink-0 xl:block 2xl:w-[300px]",
              fullHeightDesktop && "xl:flex xl:min-h-0 xl:flex-col"
            )}
          >
            <div
              className={cn(
                "rounded-[var(--radius-panel)] border border-[var(--line)] bg-[var(--panel)] p-4 shadow-[var(--shadow-panel)]",
                fullHeightDesktop
                  ? "flex-1 min-h-0 overflow-y-auto"
                  : "sticky top-[88px] max-h-[calc(100vh-112px)] overflow-y-auto"
              )}
            >
              {contextPanel}
            </div>
          </aside>
        )}
      </div>

      {/* Mobile / Tablet Navigation Drawer */}
      {sidebar && (
        <DialogPrimitive.Root open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
          <DialogPrimitive.Portal>
            <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-[var(--ink)]/40 lg:hidden" />
            <DialogPrimitive.Content
              aria-describedby={undefined}
              className="fixed inset-y-0 left-0 z-50 flex w-[min(86vw,300px)] flex-col border-r border-[var(--line)] bg-[var(--panel)] p-4 shadow-[var(--shadow-overlay)] lg:hidden focus:outline-none"
            >
              <div className="mb-3 flex shrink-0 items-center justify-between border-b border-[var(--line)] pb-3">
                <DialogPrimitive.Title className="text-[16px] leading-[24px] font-semibold text-[var(--ink)]">
                  {sidebarTitle}
                </DialogPrimitive.Title>
                <DialogPrimitive.Close asChild>
                  <IconButton label="Close navigation menu" icon={<X size={18} />} />
                </DialogPrimitive.Close>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto">{sidebar}</div>
            </DialogPrimitive.Content>
          </DialogPrimitive.Portal>
        </DialogPrimitive.Root>
      )}

      {/* Tablet / Mobile Context Drawer */}
      {contextPanel && (
        <DialogPrimitive.Root open={contextOpen} onOpenChange={setContextOpen}>
          <DialogPrimitive.Portal>
            <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-[var(--ink)]/40 xl:hidden" />
            <DialogPrimitive.Content
              aria-describedby={undefined}
              className="fixed inset-y-0 right-0 z-50 flex w-[min(90vw,340px)] flex-col border-l border-[var(--line)] bg-[var(--panel)] p-4 shadow-[var(--shadow-overlay)] xl:hidden focus:outline-none"
            >
              <div className="mb-3 flex shrink-0 items-center justify-between border-b border-[var(--line)] pb-3">
                <DialogPrimitive.Title className="text-[16px] leading-[24px] font-semibold text-[var(--ink)]">
                  {contextTitle}
                </DialogPrimitive.Title>
                <DialogPrimitive.Close asChild>
                  <IconButton label={`Close ${contextTitle.toLowerCase()}`} icon={<X size={18} />} />
                </DialogPrimitive.Close>
              </div>
              <div className="flex-1 min-h-0 overflow-y-auto pr-1">{contextPanel}</div>
            </DialogPrimitive.Content>
          </DialogPrimitive.Portal>
        </DialogPrimitive.Root>
      )}
    </div>
  );
}
