import type { ReactNode } from "react";
import { AlertCircle, CheckCircle2, Clock, Inbox, Info, RefreshCw } from "lucide-react";
import { cn } from "./cn";

export interface SpinnerProps {
  size?: "sm" | "md" | "lg";
  label?: string;
  className?: string;
}

export function Spinner({ size = "md", label = "Loading", className }: SpinnerProps) {
  const sizeClass =
    size === "sm" ? "h-4 w-4 border-2" : size === "lg" ? "h-7 w-7 border-[3px]" : "h-5 w-5 border-2";

  return (
    <span
      role="status"
      aria-label={label}
      className={cn("inline-flex items-center justify-center", className)}
    >
      <span
        aria-hidden="true"
        className={cn(
          "inline-block animate-spin rounded-full border-current border-t-transparent",
          sizeClass
        )}
      />
    </span>
  );
}

export interface SkeletonProps {
  className?: string;
}

export function Skeleton({ className }: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={cn("animate-pulse rounded-md bg-[var(--line)]/80", className)}
    />
  );
}

export function SkeletonCard() {
  return (
    <div
      aria-busy="true"
      aria-label="Loading content"
      className="rounded-[var(--radius-panel)] border border-[var(--line)] bg-[var(--panel)] p-4 shadow-[var(--shadow-panel)]"
    >
      <Skeleton className="h-4 w-1/3" />
      <Skeleton className="mt-3 h-7 w-1/2" />
      <Skeleton className="mt-3 h-3 w-2/3" />
    </div>
  );
}

export type NoticeTone = "info" | "success" | "waiting" | "error";

const NOTICE_STYLES: Record<NoticeTone, { wrapper: string; icon: typeof Info }> = {
  info: {
    wrapper: "border-[var(--line)] bg-[var(--panel)] text-[var(--ink)]",
    icon: Info,
  },
  success: {
    wrapper: "border-[var(--success-border)] bg-[var(--success-bg)] text-[var(--success-ink)]",
    icon: CheckCircle2,
  },
  waiting: {
    wrapper: "border-[var(--waiting-border)] bg-[var(--waiting-bg)] text-[var(--waiting-ink)]",
    icon: Clock,
  },
  error: {
    wrapper: "border-[var(--error-border)] bg-[var(--error-bg)] text-[var(--error-ink)]",
    icon: AlertCircle,
  },
};

export interface NoticeProps {
  tone?: NoticeTone;
  title?: string;
  children: ReactNode;
  action?: ReactNode;
  className?: string;
}

export function Notice({ tone = "info", title, children, action, className }: NoticeProps) {
  const { wrapper, icon: Icon } = NOTICE_STYLES[tone];
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={cn(
        "flex flex-col gap-3 rounded-[var(--radius-panel)] border p-4 sm:flex-row sm:items-start sm:justify-between",
        wrapper,
        className
      )}
    >
      <div className="flex items-start gap-3">
        <Icon size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
        <div className="text-[14px] leading-[20px]">
          {title && <p className="font-semibold">{title}</p>}
          <div className={cn(title && "mt-0.5")}>{children}</div>
        </div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export interface EmptyStateProps {
  icon?: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
  className?: string;
}

export function EmptyState({ icon, title, description, action, className }: EmptyStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center rounded-[var(--radius-panel)] border border-dashed border-[var(--line)] bg-[var(--panel)] px-6 py-10 text-center",
        className
      )}
    >
      <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-[var(--canvas)] text-[var(--muted)]">
        {icon ?? <Inbox size={20} aria-hidden="true" />}
      </div>
      <h3 className="text-[16px] leading-[24px] font-semibold text-[var(--ink)]">{title}</h3>
      <p className="mt-1 max-w-md text-[14px] leading-[20px] text-[var(--muted)]">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export interface ErrorStateProps {
  title?: string;
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
  className?: string;
}

export function ErrorState({
  title = "Unable to load this section",
  message,
  onRetry,
  retryLabel = "Retry",
  className,
}: ErrorStateProps) {
  return (
    <div
      role="alert"
      className={cn(
        "rounded-[var(--radius-panel)] border border-[var(--error-border)] bg-[var(--error-bg)] p-4 text-[var(--error-ink)]",
        className
      )}
    >
      <div className="flex items-start gap-3">
        <AlertCircle size={20} className="mt-0.5 shrink-0" aria-hidden="true" />
        <div className="flex-1">
          <h3 className="text-[16px] leading-[24px] font-semibold">{title}</h3>
          <p className="mt-1 text-[14px] leading-[20px]">{message}</p>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="mt-3 inline-flex min-h-[44px] items-center gap-2 rounded-[var(--radius-control)] border border-[var(--error-ink)]/30 bg-[var(--panel)] px-4 text-[14px] leading-[20px] font-semibold text-[var(--error-ink)] transition-colors hover:bg-[var(--error-bg)]"
            >
              <RefreshCw size={15} aria-hidden="true" />
              {retryLabel}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
