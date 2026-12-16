import {
  forwardRef,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type InputHTMLAttributes,
  type ReactNode,
  type TextareaHTMLAttributes,
} from "react";
import { Eye, EyeOff, Search, X } from "lucide-react";
import { cn } from "./cn";

interface FieldWrapperProps {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  required?: boolean;
  children: ReactNode;
  className?: string;
}

export function FieldWrapper({
  id,
  label,
  hint,
  error,
  required,
  children,
  className,
}: FieldWrapperProps) {
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;

  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <label
        htmlFor={id}
        className="text-[14px] leading-[20px] font-medium text-[var(--ink)]"
      >
        {label}
        {required && (
          <span className="ml-1 text-[var(--error-ink)]" aria-hidden="true">
            *
          </span>
        )}
      </label>
      {children}
      {hint && !error && (
        <p id={hintId} className="text-[13px] leading-[18px] text-[var(--muted)]">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} role="alert" className="text-[13px] leading-[18px] font-medium text-[var(--error-ink)]">
          {error}
        </p>
      )}
    </div>
  );
}

const INPUT_BASE =
  "w-full rounded-[var(--radius-control)] border bg-[var(--panel)] px-3 text-[16px] leading-[24px] text-[var(--ink)] placeholder:text-[var(--muted)]/80 transition-colors disabled:cursor-not-allowed disabled:bg-[var(--disabled-bg)] disabled:text-[var(--disabled-ink)]";

export interface TextInputProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  hint?: string;
  error?: string;
}

export const TextInput = forwardRef<HTMLInputElement, TextInputProps>(function TextInput(
  { id: providedId, label, hint, error, required, className, ...props },
  ref
) {
  const generatedId = useId();
  const id = providedId ?? generatedId;
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;

  return (
    <FieldWrapper id={id} label={label} hint={hint} error={error} required={required}>
      <input
        ref={ref}
        id={id}
        required={required}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={cn(
          INPUT_BASE,
          "min-h-[44px]",
          error ? "border-[var(--error-ink)]" : "border-[var(--field)]",
          className
        )}
        {...props}
      />
    </FieldWrapper>
  );
});

export interface PasswordInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "type"> {
  label: string;
  hint?: string;
  error?: string;
}

export const PasswordInput = forwardRef<HTMLInputElement, PasswordInputProps>(
  function PasswordInput(
    { id: providedId, label, hint, error, required, className, disabled, ...props },
    ref
  ) {
    const generatedId = useId();
    const id = providedId ?? generatedId;
    const [visible, setVisible] = useState(false);
    const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;

    return (
      <FieldWrapper id={id} label={label} hint={hint} error={error} required={required}>
        <div className="relative flex items-center">
          <input
            ref={ref}
            id={id}
            type={visible ? "text" : "password"}
            required={required}
            disabled={disabled}
            aria-invalid={error ? true : undefined}
            aria-describedby={describedBy}
            className={cn(
              INPUT_BASE,
              "min-h-[44px] pr-12",
              error ? "border-[var(--error-ink)]" : "border-[var(--field)]",
              className
            )}
            {...props}
          />
          <button
            type="button"
            disabled={disabled}
            onClick={() => setVisible((prev) => !prev)}
            aria-label={visible ? "Hide password" : "Show password"}
            aria-pressed={visible}
            className="absolute right-0.5 inline-flex h-[40px] w-[40px] items-center justify-center rounded-[8px] text-[var(--muted)] hover:bg-[var(--canvas)] hover:text-[var(--ink)] disabled:pointer-events-none"
          >
            {visible ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
          </button>
        </div>
      </FieldWrapper>
    );
  }
);

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label: string;
  hint?: string;
  error?: string;
  autoExpand?: boolean;
  maxHeightPx?: number;
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  {
    id: providedId,
    label,
    hint,
    error,
    required,
    className,
    rows = 2,
    autoExpand = true,
    maxHeightPx = 220,
    value,
    defaultValue,
    onChange,
    ...props
  },
  forwardedRef
) {
  const generatedId = useId();
  const id = providedId ?? generatedId;
  const innerRef = useRef<HTMLTextAreaElement | null>(null);
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;

  const setRefs = useCallback(
    (node: HTMLTextAreaElement | null) => {
      innerRef.current = node;
      if (typeof forwardedRef === "function") {
        forwardedRef(node);
      } else if (forwardedRef) {
        forwardedRef.current = node;
      }
    },
    [forwardedRef]
  );

  const syncHeight = useCallback(() => {
    const el = innerRef.current;
    if (!el || !autoExpand) return;
    el.style.height = "auto";
    const nextHeight = Math.min(el.scrollHeight, maxHeightPx);
    el.style.height = `${Math.max(nextHeight, 72)}px`;
    el.style.overflowY = el.scrollHeight > maxHeightPx ? "auto" : "hidden";
  }, [autoExpand, maxHeightPx]);

  useEffect(() => {
    syncHeight();
  }, [syncHeight, value, defaultValue]);

  return (
    <FieldWrapper id={id} label={label} hint={hint} error={error} required={required}>
      <textarea
        ref={setRefs}
        id={id}
        rows={rows}
        value={value}
        defaultValue={defaultValue}
        required={required}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        onChange={(event) => {
          onChange?.(event);
          syncHeight();
        }}
        className={cn(
          INPUT_BASE,
          "min-h-[72px] resize-none py-2.5",
          error ? "border-[var(--error-ink)]" : "border-[var(--field)]",
          className
        )}
        {...props}
      />
    </FieldWrapper>
  );
});

export interface SearchFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "onChange"> {
  label: string;
  value: string;
  onChange: (value: string) => void;
  hint?: string;
}

export const SearchField = forwardRef<HTMLInputElement, SearchFieldProps>(function SearchField(
  { id: providedId, label, value, onChange, hint, placeholder = "Search…", className, disabled, ...props },
  ref
) {
  const generatedId = useId();
  const id = providedId ?? generatedId;

  return (
    <FieldWrapper id={id} label={label} hint={hint}>
      <div className="relative flex items-center">
        <Search
          size={17}
          className="pointer-events-none absolute left-3 text-[var(--muted)]"
          aria-hidden="true"
        />
        <input
          ref={ref}
          id={id}
          type="search"
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className={cn(
            INPUT_BASE,
            "min-h-[44px] pl-9 pr-11 [&::-webkit-search-cancel-button]:hidden",
            "border-[var(--field)]",
            className
          )}
          {...props}
        />
        {value.length > 0 && !disabled && (
          <button
            type="button"
            onClick={() => onChange("")}
            aria-label={`Clear ${label.toLowerCase()}`}
            className="absolute right-0.5 inline-flex h-[40px] w-[40px] items-center justify-center rounded-[8px] text-[var(--muted)] hover:bg-[var(--canvas)] hover:text-[var(--ink)]"
          >
            <X size={16} aria-hidden="true" />
          </button>
        )}
      </div>
    </FieldWrapper>
  );
});
