import { ThumbsDown, ThumbsUp } from "lucide-react";
import type { ChatMessageRecord, PolicyCitation } from "../../services/supportService";
import { formatIstTimestamp } from "../../utils/formatters";
import { ChatMessage } from "../ui";
import { cn } from "../ui/cn";
import { OrderTrackingCard } from "./OrderTrackingCard";

export interface ShopperChatMessageProps {
  message: ChatMessageRecord;
  disableOrderActions?: boolean;
  onSelectCitation: (citation: PolicyCitation) => void;
  onReportOrderIssue: (orderId: string) => void;
  onFeedback: (messageId: string, helpful: boolean | null) => void;
  onRetryFailedMessage?: (message: ChatMessageRecord) => void;
}

export function ShopperChatMessage({
  message,
  disableOrderActions = false,
  onSelectCitation,
  onReportOrderIssue,
  onFeedback,
  onRetryFailedMessage,
}: ShopperChatMessageProps) {
  const showFeedback =
    message.sender_role !== "shopper" && message.delivery_state === "sent";

  return (
    <div className="flex flex-col gap-2">
      <ChatMessage
        senderRole={message.sender_role}
        senderLabel={
          message.sender_label ??
          (message.sender_role === "assistant"
            ? "Relay Support Assistant"
            : message.sender_role === "staff"
              ? "ShopNest Support Representative"
              : undefined)
        }
        text={message.text}
        timestamp={formatIstTimestamp(message.sent_at)}
        deliveryState={message.delivery_state}
        citations={message.citations?.map((c) => ({
          id: c.id,
          label: `${c.document} v${c.version} · §${c.section}`,
          document: c.document,
          version: c.version,
          section: c.section,
          excerpt: c.excerpt,
        }))}
        onSelectCitation={(chip) => {
          const full = message.citations?.find((c) => c.id === chip.id);
          if (full) onSelectCitation(full);
        }}
        onRetry={
          message.delivery_state === "failed" && onRetryFailedMessage
            ? () => onRetryFailedMessage(message)
            : undefined
        }
      />

      {message.order_card && (
        <div className="max-w-[min(100%,38rem)]">
          <OrderTrackingCard
            order={message.order_card}
            disableReportIssue={disableOrderActions}
            onReportIssue={onReportOrderIssue}
          />
        </div>
      )}

      {showFeedback && (
        <div className="flex items-center gap-1.5 text-[13px] leading-[18px] text-[var(--muted)]">
          <span>Was this helpful?</span>
          <button
            type="button"
            aria-label="Mark response helpful"
            aria-pressed={message.feedback === "helpful"}
            onClick={() =>
              onFeedback(message.id, message.feedback === "helpful" ? null : true)
            }
            className={cn(
              "inline-flex min-h-[36px] items-center gap-1 rounded-[8px] border px-2.5 py-1 text-[13px] font-medium transition-colors",
              message.feedback === "helpful"
                ? "border-[var(--success-border)] bg-[var(--success-bg)] text-[var(--success-ink)]"
                : "border-[var(--line)] bg-[var(--panel)] text-[var(--muted)] hover:text-[var(--ink)]"
            )}
          >
            <ThumbsUp size={14} aria-hidden="true" />
            <span>Yes</span>
          </button>
          <button
            type="button"
            aria-label="Mark response not helpful"
            aria-pressed={message.feedback === "not_helpful"}
            onClick={() =>
              onFeedback(message.id, message.feedback === "not_helpful" ? null : false)
            }
            className={cn(
              "inline-flex min-h-[36px] items-center gap-1 rounded-[8px] border px-2.5 py-1 text-[13px] font-medium transition-colors",
              message.feedback === "not_helpful"
                ? "border-[var(--error-border)] bg-[var(--error-bg)] text-[var(--error-ink)]"
                : "border-[var(--line)] bg-[var(--panel)] text-[var(--muted)] hover:text-[var(--ink)]"
            )}
          >
            <ThumbsDown size={14} aria-hidden="true" />
            <span>No</span>
          </button>
        </div>
      )}
    </div>
  );
}
