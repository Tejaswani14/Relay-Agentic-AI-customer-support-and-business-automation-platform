import { useId } from "react";
import * as CheckboxPrimitive from "@radix-ui/react-checkbox";
import * as RadioGroupPrimitive from "@radix-ui/react-radio-group";
import { Check } from "lucide-react";
import { cn } from "./cn";

export interface CheckboxProps {
  id?: string;
  label: string;
  description?: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  className?: string;
}

export function Checkbox({
  id: providedId,
  label,
  description,
  checked,
  onCheckedChange,
  disabled,
  className,
}: CheckboxProps) {
  const generatedId = useId();
  const id = providedId ?? generatedId;

  return (
    <div className={cn("flex min-h-[44px] items-start gap-3 py-1.5", className)}>
      <CheckboxPrimitive.Root
        id={id}
        checked={checked}
        disabled={disabled}
        onCheckedChange={(value) => onCheckedChange(value === true)}
        className={cn(
          "mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-[6px] border transition-colors",
          "border-[var(--field)] bg-[var(--panel)] data-[state=checked]:border-[var(--action)] data-[state=checked]:bg-[var(--action)] data-[state=checked]:text-white",
          "disabled:cursor-not-allowed disabled:border-[var(--line)] disabled:bg-[var(--disabled-bg)]"
        )}
      >
        <CheckboxPrimitive.Indicator className="flex items-center justify-center text-current">
          <Check size={14} strokeWidth={2.75} aria-hidden="true" />
        </CheckboxPrimitive.Indicator>
      </CheckboxPrimitive.Root>
      <div className="flex flex-col">
        <label
          htmlFor={id}
          className={cn(
            "text-[14px] leading-[20px] font-medium text-[var(--ink)]",
            disabled ? "cursor-not-allowed text-[var(--disabled-ink)]" : "cursor-pointer"
          )}
        >
          {label}
        </label>
        {description && (
          <p className="text-[13px] leading-[18px] text-[var(--muted)]">{description}</p>
        )}
      </div>
    </div>
  );
}

export interface RadioOption {
  value: string;
  label: string;
  description?: string;
  disabled?: boolean;
}

export interface RadioGroupProps {
  label: string;
  value: string;
  onValueChange: (value: string) => void;
  options: RadioOption[];
  orientation?: "vertical" | "horizontal";
  disabled?: boolean;
  className?: string;
}

export function RadioGroup({
  label,
  value,
  onValueChange,
  options,
  orientation = "vertical",
  disabled,
  className,
}: RadioGroupProps) {
  const groupId = useId();

  return (
    <fieldset className={cn("border-0 p-0 m-0", className)}>
      <legend className="mb-2 text-[14px] leading-[20px] font-medium text-[var(--ink)]">
        {label}
      </legend>
      <RadioGroupPrimitive.Root
        value={value}
        onValueChange={onValueChange}
        disabled={disabled}
        aria-label={label}
        className={cn(
          "flex gap-2",
          orientation === "vertical" ? "flex-col" : "flex-row flex-wrap"
        )}
      >
        {options.map((option) => {
          const itemId = `${groupId}-${option.value}`;
          const isSelected = value === option.value;
          return (
            <label
              key={option.value}
              htmlFor={itemId}
              className={cn(
                "flex min-h-[44px] cursor-pointer items-start gap-3 rounded-[var(--radius-control)] border px-3 py-2.5 transition-colors",
                isSelected
                  ? "border-[var(--action)] bg-[var(--tint)]/45"
                  : "border-[var(--line)] bg-[var(--panel)] hover:border-[var(--field)]",
                (disabled || option.disabled) && "cursor-not-allowed opacity-60"
              )}
            >
              <RadioGroupPrimitive.Item
                id={itemId}
                value={option.value}
                disabled={disabled || option.disabled}
                className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-[var(--field)] bg-[var(--panel)] data-[state=checked]:border-[var(--action)]"
              >
                <RadioGroupPrimitive.Indicator className="h-2.5 w-2.5 rounded-full bg-[var(--action)]" />
              </RadioGroupPrimitive.Item>
              <div className="flex flex-col">
                <span className="text-[14px] leading-[20px] font-medium text-[var(--ink)]">
                  {option.label}
                </span>
                {option.description && (
                  <span className="text-[13px] leading-[18px] text-[var(--muted)]">
                    {option.description}
                  </span>
                )}
              </div>
            </label>
          );
        })}
      </RadioGroupPrimitive.Root>
    </fieldset>
  );
}
