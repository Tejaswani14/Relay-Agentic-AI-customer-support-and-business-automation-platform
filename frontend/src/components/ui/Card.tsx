import type { ReactNode } from "react";
import { cn } from "./cn";
import { StatusBadge, type BadgeTone } from "./Badge";

export interface CardProps {
  children: ReactNode;
  className?: string;
}

export function Card({ children, className }: CardProps) {
  return (
    <section
      className={cn(
        "rounded-[var(--radius-panel)] border border-[var(--line)] bg-[var(--panel)] shadow-[var(--shadow-panel)]",
        className
      )}
    >
      {children}
    </section>
  );
}

export interface CardHeaderProps {
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}

export function CardHeader({ title, description, action, className }: CardHeaderProps) {
  return (
    <div
      className={cn(
        "flex flex-col gap-2 border-b border-[var(--line)] px-4 py-4 sm:flex-row sm:items-center sm:justify-between",
        className
      )}
    >
      <div>
        <h2 className="text-[20px] leading-[28px] font-semibold text-[var(--ink)]">{title}</h2>
        {description && (
          <p className="mt-0.5 text-[14px] leading-[20px] text-[var(--muted)]">{description}</p>
        )}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function CardBody({ children, className }: CardProps) {
  return <div className={cn("p-4", className)}>{children}</div>;
}

export interface KpiCardProps {
  label: string;
  value: string | null;
  denominatorLabel?: string;
  badgeText?: string;
  badgeTone?: BadgeTone;
  footnote?: string;
  className?: string;
}

export function KpiGrid({ children, className }: CardProps) {
  return (
    <div className={cn("@container w-full", className)}>
      <div className="grid grid-cols-1 gap-4 @[440px]:grid-cols-2 @[920px]:grid-cols-4">
        {children}
      </div>
    </div>
  );
}

export function KpiCard({
  label,
  value,
  denominatorLabel,
  badgeText,
  badgeTone = "neutral",
  footnote,
  className,
}: KpiCardProps) {
  return (
    <Card className={cn("min-w-0 p-4", className)}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="min-w-0 text-[14px] leading-[20px] font-medium text-[var(--muted)]">
          {label}
        </p>
        {badgeText && <StatusBadge tone={badgeTone}>{badgeText}</StatusBadge>}
      </div>
      <div className="mt-2 flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <p className="text-[28px] leading-[36px] font-semibold tracking-tight text-[var(--ink)] tabular-nums">
          {value ?? "No data"}
        </p>
        {denominatorLabel && (
          <span className="text-[13px] leading-[18px] text-[var(--muted)]">{denominatorLabel}</span>
        )}
      </div>
      {footnote && (
        <p className="mt-2 text-[13px] leading-[18px] text-[var(--muted)]">{footnote}</p>
      )}
    </Card>
  );
}
