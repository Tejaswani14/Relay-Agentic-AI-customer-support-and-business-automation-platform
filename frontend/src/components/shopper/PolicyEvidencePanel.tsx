import { BookOpen, FileText, PackageCheck } from "lucide-react";
import type { OrderDetails, PolicyCitation } from "../../services/supportService";
import { formatIstTimestamp, formatMoneyPaise } from "../../utils/formatters";
import { EmptyState, StatusBadge } from "../ui";

export interface PolicyEvidencePanelProps {
  citation: PolicyCitation | null;
  verifiedOrder: OrderDetails | null;
}

export function PolicyEvidencePanel({
  citation,
  verifiedOrder,
}: PolicyEvidencePanelProps) {
  return (
    <div className="flex flex-col gap-4">
      <div>
        <div className="flex items-center gap-2">
          <BookOpen size={17} className="shrink-0 text-[var(--action)]" aria-hidden="true" />
          <h2 className="text-[16px] leading-[24px] font-semibold text-[var(--ink)]">
            Policy Evidence
          </h2>
        </div>
        <p className="mt-0.5 text-[13px] leading-[18px] text-[var(--muted)]">
          Verified ShopNest policy passage supporting this conversation.
        </p>
      </div>

      {citation ? (
        <div
          data-testid="policy-evidence-card"
          className="rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--canvas)] p-3.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[14px] leading-[20px] font-semibold text-[var(--ink)]">
              <FileText size={15} className="shrink-0 text-[var(--action)]" aria-hidden="true" />
              <span>{citation.document}</span>
            </span>
            <StatusBadge tone="success">Version {citation.version}</StatusBadge>
          </div>
          <p className="mt-2 text-[13px] leading-[18px] font-semibold text-[var(--pressed)]">
            Section {citation.section} · {citation.section_title}
          </p>
          <blockquote className="mt-2 border-l-2 border-[var(--action)] pl-3 text-[14px] leading-[20px] text-[var(--ink)]">
            {citation.excerpt}
          </blockquote>
        </div>
      ) : (
        <EmptyState
          icon={<BookOpen size={18} />}
          title="No policy selected"
          description="Select a policy reference link inside a reply to view the exact section and excerpt."
        />
      )}

      {verifiedOrder && (
        <div
          data-testid="verified-order-record"
          className="rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--panel)] p-3.5"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[14px] leading-[20px] font-semibold text-[var(--ink)]">
              <PackageCheck size={16} className="shrink-0 text-[var(--action)]" aria-hidden="true" />
              <span>Verified Order Record</span>
            </span>
            <StatusBadge tone="brand">Order record</StatusBadge>
          </div>
          <dl className="mt-2.5 flex flex-col gap-2 text-[13px] leading-[18px]">
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[var(--muted)]">Order reference</dt>
              <dd className="font-mono font-semibold text-[var(--ink)]">
                {verifiedOrder.order_id}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[var(--muted)]">Item</dt>
              <dd className="font-medium text-[var(--ink)] text-right">
                {verifiedOrder.product_name}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[var(--muted)]">Total</dt>
              <dd className="font-medium text-[var(--ink)]">
                {formatMoneyPaise(verifiedOrder.amount_paise)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[var(--muted)]">Recorded status</dt>
              <dd className="font-medium text-[var(--ink)]">
                {verifiedOrder.status.replace("_", " ")}
              </dd>
            </div>
            <div>
              <dt className="text-[var(--muted)]">Last updated</dt>
              <dd className="font-medium text-[var(--ink)]">
                {formatIstTimestamp(verifiedOrder.updated_at)}
              </dd>
            </div>
            {verifiedOrder.eta && (
              <div>
                <dt className="text-[var(--muted)]">Estimated delivery</dt>
                <dd className="font-medium text-[var(--ink)]">
                  {formatIstTimestamp(verifiedOrder.eta)}
                </dd>
              </div>
            )}
          </dl>
        </div>
      )}
    </div>
  );
}
