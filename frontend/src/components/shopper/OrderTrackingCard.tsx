import { AlertCircle, CheckCircle2, Clock, Package, Truck, XCircle } from "lucide-react";
import type { OrderDetails, OrderStatus } from "../../services/supportService";
import { formatIstTimestamp, formatMoneyPaise } from "../../utils/formatters";
import { Button, StatusBadge, type BadgeTone } from "../ui";

const STATUS_META: Record<OrderStatus, { label: string; tone: BadgeTone }> = {
  PLACED: { label: "Order placed", tone: "neutral" },
  PROCESSING: { label: "Preparing", tone: "waiting" },
  IN_TRANSIT: { label: "In transit", tone: "brand" },
  DELIVERED: { label: "Delivered", tone: "success" },
  CANCELLED: { label: "Cancelled", tone: "error" },
};

const TIMELINE_STEPS: Array<{ key: OrderStatus; label: string }> = [
  { key: "PLACED", label: "Placed" },
  { key: "PROCESSING", label: "Processing" },
  { key: "IN_TRANSIT", label: "Shipped" },
  { key: "DELIVERED", label: "Delivered" },
];

const STEP_INDEX: Record<OrderStatus, number> = {
  PLACED: 0,
  PROCESSING: 1,
  IN_TRANSIT: 2,
  DELIVERED: 3,
  CANCELLED: 0,
};

export interface OrderTrackingCardProps {
  order: OrderDetails;
  onReportIssue?: (orderId: string) => void;
  disableReportIssue?: boolean;
}

export function OrderTrackingCard({
  order,
  onReportIssue,
  disableReportIssue = false,
}: OrderTrackingCardProps) {
  const statusInfo = STATUS_META[order.status];
  const currentStep = STEP_INDEX[order.status];

  return (
    <div
      data-testid={`order-card-${order.order_id}`}
      className="mt-3 rounded-[var(--radius-panel)] border border-[var(--line)] bg-[var(--canvas)] p-4 text-[var(--ink)]"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Package size={17} className="shrink-0 text-[var(--action)]" aria-hidden="true" />
            <h3 className="text-[16px] leading-[24px] font-semibold text-[var(--ink)]">
              {order.product_name}
            </h3>
          </div>
          <p className="mt-0.5 text-[13px] leading-[18px] text-[var(--muted)]">
            Order <span className="font-mono font-semibold text-[var(--ink)]">{order.order_id}</span>
            {" · "}
            Qty {order.quantity}
            {" · "}
            <span className="font-semibold text-[var(--ink)]">
              {formatMoneyPaise(order.amount_paise)}
            </span>
          </p>
          {order.payment_method && (
            <p className="mt-0.5 text-[12px] leading-[16px] text-[var(--muted)]">
              Payment: <span className="font-medium text-[var(--ink)]">{order.payment_method}</span>
              {order.payment_status ? ` · ${order.payment_status}` : ""}
              {typeof order.shipping_paise === "number" && (
                <>
                  {" · Shipping "}
                  <span className="font-medium text-[var(--ink)]">
                    {order.shipping_paise === 0
                      ? "Free"
                      : formatMoneyPaise(order.shipping_paise)}
                  </span>
                </>
              )}
            </p>
          )}
        </div>
        <StatusBadge tone={statusInfo.tone}>{statusInfo.label}</StatusBadge>
      </div>

      {order.items && order.items.length > 1 && (
        <ul
          aria-label={`Items in order ${order.order_id}`}
          className="mt-3 flex flex-col gap-1 border-t border-[var(--line)] pt-3 text-[13px] leading-[18px]"
        >
          {order.items.map((item) => (
            <li key={item.line_id} className="flex justify-between gap-2">
              <span className="text-[var(--ink)]">
                {item.qty} × {item.product_name}
              </span>
              <span className="font-medium text-[var(--muted)]">
                {formatMoneyPaise(item.line_total_paise)}
              </span>
            </li>
          ))}
        </ul>
      )}

      {/* Visual Progress Timeline */}
      {order.status === "CANCELLED" ? (
        <div className="mt-4 flex items-center gap-2 rounded-[var(--radius-control)] border border-[var(--error-border)] bg-[var(--error-bg)] px-3 py-2 text-[13px] leading-[18px] text-[var(--error-ink)]">
          <XCircle size={16} className="shrink-0" aria-hidden="true" />
          <span>
            Cancelled on {formatIstTimestamp(order.cancelled_at ?? order.updated_at)}
          </span>
        </div>
      ) : (
        <ol
          aria-label={`Order ${order.order_id} progress`}
          className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4"
        >
          {TIMELINE_STEPS.map((step, index) => {
            const completed = index <= currentStep;
            const isCurrent = index === currentStep;
            return (
              <li
                key={step.key}
                className="flex items-center gap-2 rounded-[8px] border border-[var(--line)] bg-[var(--panel)] px-2.5 py-2"
              >
                {completed ? (
                  step.key === "IN_TRANSIT" && isCurrent ? (
                    <Truck size={15} className="shrink-0 text-[var(--action)]" aria-hidden="true" />
                  ) : (
                    <CheckCircle2
                      size={15}
                      className={
                        isCurrent ? "shrink-0 text-[var(--action)]" : "shrink-0 text-[var(--success-ink)]"
                      }
                      aria-hidden="true"
                    />
                  )
                ) : (
                  <Clock size={15} className="shrink-0 text-[var(--muted)]/60" aria-hidden="true" />
                )}
                <span
                  className={
                    completed
                      ? "text-[13px] leading-[18px] font-semibold text-[var(--ink)]"
                      : "text-[13px] leading-[18px] text-[var(--muted)]"
                  }
                >
                  {step.label}
                </span>
              </li>
            );
          })}
        </ol>
      )}

      <dl className="mt-3 grid gap-2 border-t border-[var(--line)] pt-3 text-[13px] leading-[18px] sm:grid-cols-2">
        {order.placed_at && (
          <div>
            <dt className="text-[var(--muted)]">Order placed</dt>
            <dd className="font-medium text-[var(--ink)]">{formatIstTimestamp(order.placed_at)}</dd>
          </div>
        )}
        {order.shipped_at && (
          <div>
            <dt className="text-[var(--muted)]">Shipped</dt>
            <dd className="font-medium text-[var(--ink)]">{formatIstTimestamp(order.shipped_at)}</dd>
          </div>
        )}
        {order.delivered_at && (
          <div>
            <dt className="text-[var(--muted)]">Delivered</dt>
            <dd className="font-medium text-[var(--ink)]">
              {formatIstTimestamp(order.delivered_at)}
            </dd>
          </div>
        )}
        <div>
          <dt className="text-[var(--muted)]">Last recorded update</dt>
          <dd className="font-medium text-[var(--ink)]">{formatIstTimestamp(order.updated_at)}</dd>
        </div>
        {order.eta && (
          <div>
            <dt className="text-[var(--muted)]">Estimated delivery</dt>
            <dd className="font-medium text-[var(--ink)]">{formatIstTimestamp(order.eta)}</dd>
          </div>
        )}
      </dl>

      {onReportIssue && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-3">
          <span className="text-[13px] leading-[18px] text-[var(--muted)]">
            Something wrong with this delivery?
          </span>
          <Button
            variant="secondary"
            disabled={disableReportIssue}
            leftIcon={<AlertCircle size={15} />}
            onClick={() => onReportIssue(order.order_id)}
          >
            Report an issue
          </Button>
        </div>
      )}
    </div>
  );
}
