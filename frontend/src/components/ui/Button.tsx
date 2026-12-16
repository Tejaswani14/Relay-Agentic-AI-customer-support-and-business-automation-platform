import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import { cn } from "./cn";
import { Spinner } from "./FeedbackStates";
import { Tooltip } from "./Tooltip";

export type ButtonVariant =
  | "primary"
  | "secondary"
  | "quiet"
  | "destructive"
  | "destructiveFilled";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  loading?: boolean;
  loadingLabel?: string;
  leftIcon?: ReactNode;
  rightIcon?: ReactNode;
  fullWidth?: boolean;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    "bg-[var(--action)] text-white border border-transparent hover:bg-[var(--hover)] active:bg-[var(--pressed)]",
  secondary:
    "bg-[var(--panel)] text-[var(--ink)] border border-[var(--field)] hover:bg-[var(--canvas)] active:bg-[var(--line)]/60",
  quiet:
    "bg-transparent text-[var(--ink)] border border-transparent hover:bg-[var(--line)]/60 active:bg-[var(--line)]",
  destructive:
    "bg-[var(--panel)] text-[var(--error-ink)] border border-[var(--error-border)] hover:bg-[var(--error-bg)] active:bg-[var(--error-border)]/50",
  destructiveFilled:
    "bg-[var(--error-ink)] text-white border border-transparent hover:bg-[#991B1B] active:bg-[#7F1D1D]",
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = "primary",
    loading = false,
    loadingLabel,
    leftIcon,
    rightIcon,
    fullWidth = false,
    disabled,
    className,
    children,
    type = "button",
    ...props
  },
  ref
) {
  const isDisabled = Boolean(disabled || loading);

  return (
    <button
      ref={ref}
      type={type}
      disabled={isDisabled}
      aria-busy={loading || undefined}
      className={cn(
        "inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[var(--radius-control)] px-4 py-2 text-[14px] leading-[20px] font-semibold transition-colors",
        "disabled:cursor-not-allowed disabled:border-[var(--line)] disabled:bg-[var(--disabled-bg)] disabled:text-[var(--disabled-ink)]",
        VARIANT_CLASSES[variant],
        fullWidth && "w-full",
        className
      )}
      {...props}
    >
      {loading ? (
        <>
          <Spinner size="sm" label={loadingLabel ?? "Working"} />
          <span>{loadingLabel ?? children}</span>
        </>
      ) : (
        <>
          {leftIcon && <span className="inline-flex shrink-0" aria-hidden="true">{leftIcon}</span>}
          <span>{children}</span>
          {rightIcon && <span className="inline-flex shrink-0" aria-hidden="true">{rightIcon}</span>}
        </>
      )}
    </button>
  );
});

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  icon: ReactNode;
  variant?: "secondary" | "quiet" | "primary";
  tooltip?: string;
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { label, icon, variant = "quiet", tooltip, className, type = "button", disabled, ...props },
  ref
) {
  const button = (
    <button
      ref={ref}
      type={type}
      aria-label={label}
      disabled={disabled}
      className={cn(
        "inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-[var(--radius-control)] transition-colors",
        "disabled:cursor-not-allowed disabled:bg-[var(--disabled-bg)] disabled:text-[var(--disabled-ink)]",
        variant === "primary" &&
          "bg-[var(--action)] text-white hover:bg-[var(--hover)] active:bg-[var(--pressed)]",
        variant === "secondary" &&
          "border border-[var(--field)] bg-[var(--panel)] text-[var(--ink)] hover:bg-[var(--canvas)]",
        variant === "quiet" &&
          "bg-transparent text-[var(--muted)] hover:bg-[var(--line)]/60 hover:text-[var(--ink)]",
        className
      )}
      {...props}
    >
      <span aria-hidden="true" className="inline-flex items-center justify-center">
        {icon}
      </span>
    </button>
  );

  if (tooltip && !disabled) {
    return <Tooltip content={tooltip}>{button}</Tooltip>;
  }
  return button;
});
