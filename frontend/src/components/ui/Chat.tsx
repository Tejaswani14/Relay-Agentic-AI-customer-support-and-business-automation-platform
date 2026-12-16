import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { ArrowUp, BookOpen, RefreshCw, ShieldCheck, User, UserCheck, Users } from "lucide-react";
import { cn } from "./cn";
import { Button, IconButton } from "./Button";
import { Spinner } from "./FeedbackStates";

export interface ChatCitation {
  id: string;
  label: string;
  document: string;
  version: number;
  section: string;
  excerpt: string;
}

export interface ChatMessageProps {
  senderRole: "shopper" | "assistant" | "staff" | "system";
  senderLabel?: string;
  text: string;
  timestamp: string;
  deliveryState?: "sending" | "sent" | "failed";
  citations?: ChatCitation[];
  onSelectCitation?: (citation: ChatCitation) => void;
  onRetry?: () => void;
}

export function ChatMessage({
  senderRole,
  senderLabel,
  text,
  timestamp,
  deliveryState = "sent",
  citations,
  onSelectCitation,
  onRetry,
}: ChatMessageProps) {
  const isShopper = senderRole === "shopper";
  const isStaff = senderRole === "staff";

  const resolvedSender =
    senderLabel ??
    (isShopper ? "You" : isStaff ? "Support representative" : "Relay · Guided support");

  return (
    <article
      aria-label={`${resolvedSender} at ${timestamp}`}
      className={cn("flex flex-col gap-1.5", isShopper ? "items-end" : "items-start")}
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px] leading-[18px] text-[var(--muted)]">
        <span className="inline-flex items-center gap-1 font-medium text-[var(--ink)]">
          {isShopper ? (
            <User size={13} aria-hidden="true" />
          ) : isStaff ? (
            <UserCheck size={13} className="text-[var(--action)]" aria-hidden="true" />
          ) : (
            <ShieldCheck size={13} className="text-[var(--action)]" aria-hidden="true" />
          )}
          <span>{resolvedSender}</span>
        </span>
        <span aria-hidden="true">·</span>
        <time>{timestamp}</time>
      </div>

      <div
        className={cn(
          "max-w-[min(100%,38rem)] rounded-[var(--radius-panel)] border px-4 py-3 text-[16px] leading-[24px] whitespace-pre-wrap break-words",
          isShopper
            ? "border-[#99F6E4] bg-[var(--tint)] text-[var(--pressed)]"
            : "border-[var(--line)] bg-[var(--panel)] text-[var(--ink)] shadow-[var(--shadow-panel)]",
          deliveryState === "sending" && "opacity-75 border-dashed",
          deliveryState === "failed" && "border-[var(--error-border)] bg-[var(--error-bg)] text-[var(--error-ink)]"
        )}
      >
        <p>{text}</p>

        {citations && citations.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2 border-t border-[var(--line)] pt-2.5">
            {citations.map((citation) => (
              <button
                key={citation.id}
                type="button"
                onClick={() => onSelectCitation?.(citation)}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-[8px] border border-[var(--line)] bg-[var(--canvas)] px-2.5 py-1 text-[13px] leading-[18px] font-medium text-[var(--ink)] hover:border-[var(--action)] hover:bg-[var(--tint)]/50"
              >
                <BookOpen size={14} className="text-[var(--action)]" aria-hidden="true" />
                <span>{citation.label}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {deliveryState === "sending" && (
        <span className="inline-flex items-center gap-1.5 text-[13px] leading-[18px] text-[var(--muted)]">
          <Spinner size="sm" label="Sending message" />
          <span>Sending…</span>
        </span>
      )}

      {deliveryState === "failed" && (
        <div className="flex items-center gap-2 text-[13px] leading-[18px] text-[var(--error-ink)]">
          <span>Message failed to send.</span>
          {onRetry && (
            <Button
              variant="quiet"
              onClick={onRetry}
              leftIcon={<RefreshCw size={14} />}
              className="min-h-[36px] px-2 text-[13px] text-[var(--error-ink)]"
            >
              Retry
            </Button>
          )}
        </div>
      )}
    </article>
  );
}

export interface ChatComposerProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  handoffActive?: boolean;
  handoffLabel?: string;
  recipientLabel?: string;
  placeholder?: string;
  disabled?: boolean;
  sending?: boolean;
  maxLength?: number;
}

export function ChatComposer({
  value,
  onChange,
  onSubmit,
  handoffActive = false,
  handoffLabel = "Support queue — messages go directly to a representative",
  placeholder = "Message ShopNest support…",
  disabled = false,
  sending = false,
  maxLength = 2000,
}: ChatComposerProps) {
  const [composing, setComposing] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const trimmed = value.trim();
  const overLimit = value.length > maxLength;
  const canSend = trimmed.length > 0 && !overLimit && !disabled && !sending;

  const syncHeight = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    const next = Math.min(el.scrollHeight, 160);
    el.style.height = `${Math.max(next, 44)}px`;
    el.style.overflowY = el.scrollHeight > 160 ? "auto" : "hidden";
  }, []);

  useEffect(() => {
    syncHeight();
  }, [syncHeight, value]);

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey) {
      if (composing || event.nativeEvent.isComposing || event.keyCode === 229) {
        return;
      }
      event.preventDefault();
      if (canSend) {
        onSubmit();
      }
    }
  };

  return (
    <div
      className={cn(
        "rounded-[16px] border bg-[var(--panel)] px-3.5 py-2.5 shadow-[var(--shadow-panel)] transition-shadow",
        handoffActive
          ? "border-[var(--waiting-border)]"
          : "border-[var(--line)] focus-within:border-[var(--action)] focus-within:ring-2 focus-within:ring-[var(--focus)]/20"
      )}
    >
      {handoffActive && (
        <div className="mb-2 flex items-center gap-2 rounded-[8px] bg-[var(--waiting-bg)] px-2.5 py-1 text-[12px] leading-[16px] font-semibold text-[var(--waiting-ink)]">
          <Users size={14} className="shrink-0" aria-hidden="true" />
          <span>{handoffLabel}</span>
        </div>
      )}

      <div className="flex items-end gap-2.5">
        <label htmlFor="chat-composer-input" className="sr-only">
          Message input
        </label>
        <textarea
          ref={textareaRef}
          id="chat-composer-input"
          rows={1}
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={handleKeyDown}
          onCompositionStart={() => setComposing(true)}
          onCompositionEnd={() => setComposing(false)}
          placeholder={placeholder}
          className="min-h-[44px] max-h-[160px] flex-1 resize-none bg-transparent py-2 text-[16px] leading-[24px] text-[var(--ink)] placeholder:text-[var(--muted)] focus:outline-none disabled:cursor-not-allowed"
        />
        <IconButton
          variant="primary"
          label={sending ? "Sending message" : "Send message"}
          tooltip={sending ? "Sending…" : "Send message (Enter)"}
          disabled={!canSend}
          onClick={onSubmit}
          className="rounded-full"
          icon={sending ? <Spinner size="sm" label="Sending" /> : <ArrowUp size={18} />}
        />
      </div>

      <div className="mt-1 flex items-center justify-between text-[12px] leading-[16px] text-[var(--muted)]">
        <span>Enter to send · Shift+Enter for new line</span>
        <span className={cn("tabular-nums", overLimit && "font-semibold text-[var(--error-ink)]")}>
          {value.length}/{maxLength}
        </span>
      </div>
    </div>
  );
}
