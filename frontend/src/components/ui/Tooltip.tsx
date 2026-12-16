import type { ReactNode } from "react";
import * as TooltipPrimitive from "@radix-ui/react-tooltip";
import type { LucideIcon } from "lucide-react";
import { cn } from "./cn";

export function TooltipProvider({ children }: { children: ReactNode }) {
  return (
    <TooltipPrimitive.Provider delayDuration={250} skipDelayDuration={150}>
      {children}
    </TooltipPrimitive.Provider>
  );
}

export interface TooltipProps {
  content: ReactNode;
  children: ReactNode;
  side?: "top" | "right" | "bottom" | "left";
}

export function Tooltip({ content, children, side = "top" }: TooltipProps) {
  return (
    <TooltipPrimitive.Root>
      <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content
          side={side}
          sideOffset={6}
          className={cn(
            "z-50 max-w-xs rounded-lg bg-[var(--ink)] px-2.5 py-1.5 text-[13px] leading-[18px] font-medium text-white shadow-[var(--shadow-overlay)]",
            "select-none"
          )}
        >
          {content}
          <TooltipPrimitive.Arrow className="fill-[var(--ink)]" />
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  );
}

export interface AccessibleIconProps {
  icon: LucideIcon;
  label?: string;
  className?: string;
  size?: number;
}

/**
 * Renders a Lucide icon with explicit accessible semantics:
 * provide `label` for meaningful standalone icons, or omit for decorative icons.
 */
export function AccessibleIcon({
  icon: Icon,
  label,
  className,
  size = 18,
}: AccessibleIconProps) {
  if (label) {
    return (
      <span role="img" aria-label={label} className="inline-flex items-center justify-center">
        <Icon size={size} className={className} aria-hidden="true" />
      </span>
    );
  }
  return <Icon size={size} className={className} aria-hidden="true" />;
}
