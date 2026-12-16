import { useId } from "react";
import * as SelectPrimitive from "@radix-ui/react-select";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "./cn";
import { FieldWrapper } from "./Input";

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectProps {
  id?: string;
  label: string;
  value: string;
  onValueChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  hint?: string;
  error?: string;
  disabled?: boolean;
  required?: boolean;
  className?: string;
}

export function Select({
  id: providedId,
  label,
  value,
  onValueChange,
  options,
  placeholder = "Select an option",
  hint,
  error,
  disabled,
  required,
  className,
}: SelectProps) {
  const generatedId = useId();
  const id = providedId ?? generatedId;

  return (
    <FieldWrapper id={id} label={label} hint={hint} error={error} required={required} className={className}>
      <SelectPrimitive.Root value={value} onValueChange={onValueChange} disabled={disabled}>
        <SelectPrimitive.Trigger
          id={id}
          aria-label={label}
          aria-invalid={error ? true : undefined}
          className={cn(
            "inline-flex min-h-[44px] w-full items-center justify-between gap-2 rounded-[var(--radius-control)] border bg-[var(--panel)] px-3 text-left text-[16px] leading-[24px] text-[var(--ink)] transition-colors",
            "disabled:cursor-not-allowed disabled:bg-[var(--disabled-bg)] disabled:text-[var(--disabled-ink)]",
            error ? "border-[var(--error-ink)]" : "border-[var(--field)]"
          )}
        >
          <SelectPrimitive.Value placeholder={placeholder} />
          <SelectPrimitive.Icon asChild>
            <ChevronDown size={18} className="shrink-0 text-[var(--muted)]" aria-hidden="true" />
          </SelectPrimitive.Icon>
        </SelectPrimitive.Trigger>
        <SelectPrimitive.Portal>
          <SelectPrimitive.Content
            position="popper"
            sideOffset={6}
            className="z-50 max-h-64 min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-[var(--radius-panel)] border border-[var(--line)] bg-[var(--panel)] p-1 shadow-[var(--shadow-overlay)]"
          >
            <SelectPrimitive.Viewport>
              {options.map((option) => (
                <SelectPrimitive.Item
                  key={option.value}
                  value={option.value}
                  disabled={option.disabled}
                  className={cn(
                    "relative flex min-h-[40px] cursor-pointer items-center justify-between rounded-[8px] px-3 py-2 text-[14px] leading-[20px] text-[var(--ink)] outline-none select-none",
                    "data-[highlighted]:bg-[var(--tint)] data-[highlighted]:text-[var(--pressed)]",
                    "data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50"
                  )}
                >
                  <SelectPrimitive.ItemText>{option.label}</SelectPrimitive.ItemText>
                  <SelectPrimitive.ItemIndicator className="ml-2 inline-flex items-center text-[var(--action)]">
                    <Check size={16} aria-hidden="true" />
                  </SelectPrimitive.ItemIndicator>
                </SelectPrimitive.Item>
              ))}
            </SelectPrimitive.Viewport>
          </SelectPrimitive.Content>
        </SelectPrimitive.Portal>
      </SelectPrimitive.Root>
    </FieldWrapper>
  );
}
