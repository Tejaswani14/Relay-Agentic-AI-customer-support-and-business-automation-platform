import type { ReactNode } from "react";
import { ArrowLeft, ChevronRight } from "lucide-react";
import { cn } from "./cn";

export interface NavItemProps {
  label: string;
  icon?: ReactNode;
  active?: boolean;
  badge?: string | number;
  onClick?: () => void;
  href?: string;
  className?: string;
}

export function NavItem({
  label,
  icon,
  active = false,
  badge,
  onClick,
  href,
  className,
}: NavItemProps) {
  const classes = cn(
    "flex min-h-[44px] w-full items-center justify-between gap-2.5 rounded-[var(--radius-control)] px-3 py-2 text-left text-[14px] leading-[20px] font-medium transition-colors",
    active
      ? "bg-[var(--tint)] text-[var(--pressed)] font-semibold"
      : "text-[var(--ink)] hover:bg-[var(--canvas)]",
    className
  );

  const content = (
    <>
      <span className="flex items-center gap-2.5 min-w-0">
        {icon && <span className="shrink-0" aria-hidden="true">{icon}</span>}
        <span className="truncate">{label}</span>
      </span>
      {badge !== undefined && (
        <span
          className={cn(
            "shrink-0 rounded-full px-2 py-0.5 text-[12px] leading-[16px] font-semibold tabular-nums",
            active
              ? "bg-[var(--panel)] text-[var(--pressed)]"
              : "bg-[var(--canvas)] text-[var(--muted)]"
          )}
        >
          {badge}
        </span>
      )}
    </>
  );

  if (href) {
    return (
      <a href={href} aria-current={active ? "page" : undefined} className={classes}>
        {content}
      </a>
    );
  }

  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      className={classes}
    >
      {content}
    </button>
  );
}

export interface TabOption {
  id: string;
  label: string;
  count?: number;
}

export interface TabsProps {
  label: string;
  tabs: TabOption[];
  activeId: string;
  onChange: (id: string) => void;
  className?: string;
}

export function Tabs({ label, tabs, activeId, onChange, className }: TabsProps) {
  return (
    <div
      role="tablist"
      aria-label={label}
      className={cn(
        "inline-flex flex-wrap items-center gap-1 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--canvas)] p-1",
        className
      )}
    >
      {tabs.map((tab) => {
        const selected = tab.id === activeId;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={selected}
            onClick={() => onChange(tab.id)}
            className={cn(
              "inline-flex min-h-[36px] items-center gap-1.5 rounded-[8px] px-3 py-1.5 text-[14px] leading-[20px] font-medium transition-colors",
              selected
                ? "bg-[var(--panel)] text-[var(--pressed)] shadow-xs font-semibold"
                : "text-[var(--muted)] hover:text-[var(--ink)]"
            )}
          >
            <span>{tab.label}</span>
            {tab.count !== undefined && (
              <span className="rounded-full bg-[var(--canvas)] px-1.5 py-0.5 text-[12px] leading-[14px] text-[var(--muted)] tabular-nums">
                {tab.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export interface BreadcrumbItem {
  label: string;
  onClick?: () => void;
}

export function Breadcrumbs({ items }: { items: BreadcrumbItem[] }) {
  return (
    <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1 text-[13px] leading-[18px]">
      {items.map((item, idx) => {
        const isLast = idx === items.length - 1;
        return (
          <span key={item.label} className="inline-flex items-center gap-1">
            {idx > 0 && <ChevronRight size={14} className="text-[var(--muted)]" aria-hidden="true" />}
            {item.onClick && !isLast ? (
              <button
                type="button"
                onClick={item.onClick}
                className="font-medium text-[var(--muted)] hover:text-[var(--ink)] underline-offset-2 hover:underline"
              >
                {item.label}
              </button>
            ) : (
              <span
                aria-current={isLast ? "page" : undefined}
                className={cn(isLast ? "font-semibold text-[var(--ink)]" : "text-[var(--muted)]")}
              >
                {item.label}
              </span>
            )}
          </span>
        );
      })}
    </nav>
  );
}

export function BackButton({ label = "Back", onClick }: { label?: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex min-h-[44px] items-center gap-2 rounded-[var(--radius-control)] px-3 text-[14px] leading-[20px] font-medium text-[var(--ink)] hover:bg-[var(--line)]/60"
    >
      <ArrowLeft size={16} aria-hidden="true" />
      <span>{label}</span>
    </button>
  );
}
