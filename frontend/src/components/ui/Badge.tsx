import type { ReactNode } from "react";
import { AlertCircle, CheckCircle2, Clock, CircleDot, Sparkles } from "lucide-react";
import { cn } from "./cn";

export type BadgeTone = "success" | "waiting" | "error" | "neutral" | "brand";

const TONE_MAP: Record<BadgeTone, { classes: string; defaultIcon: ReactNode }> = {
  success: {
    classes: "bg-[var(--success-bg)] text-[var(--success-ink)] border-[var(--success-border)]",
    defaultIcon: <CheckCircle2 size={14} aria-hidden="true" />,
  },
  waiting: {
    classes: "bg-[var(--waiting-bg)] text-[var(--waiting-ink)] border-[var(--waiting-border)]",
    defaultIcon: <Clock size={14} aria-hidden="true" />,
  },
  error: {
    classes: "bg-[var(--error-bg)] text-[var(--error-ink)] border-[var(--error-border)]",
    defaultIcon: <AlertCircle size={14} aria-hidden="true" />,
  },
  neutral: {
    classes: "bg-[var(--disabled-bg)] text-[var(--disabled-ink)] border-[var(--line)]",
    defaultIcon: <CircleDot size={14} aria-hidden="true" />,
  },
  brand: {
    classes: "bg-[var(--tint)] text-[var(--pressed)] border-[#99F6E4]",
    defaultIcon: <Sparkles size={14} aria-hidden="true" />,
  },
};

export interface StatusBadgeProps {
  tone?: BadgeTone;
  icon?: ReactNode;
  children: ReactNode;
  className?: string;
}

export function StatusBadge({ tone = "neutral", icon, children, className }: StatusBadgeProps) {
  const config = TONE_MAP[tone];
  return (
    <span
      className={cn(
        "inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[13px] leading-[18px] font-semibold whitespace-normal break-words",
        config.classes,
        className
      )}
    >
      {icon ?? config.defaultIcon}
      <span>{children}</span>
    </span>
  );
}
