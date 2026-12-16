import { BookOpen, CheckSquare, ClipboardList, History, PackageCheck, User } from "lucide-react";
import type { StaffTicketDetail } from "../../services/staffService";
import { formatIstTimestamp, formatMoneyPaise } from "../../utils/formatters";
import { StatusBadge } from "../ui";

export interface StaffContextPanelProps {
  ticket: StaffTicketDetail | null;
}

export function StaffContextPanel({ ticket }: StaffContextPanelProps) {
  if (!ticket) {
    return (
      <div className="text-[14px] leading-[20px] text-[var(--muted)]">
        <p className="font-semibold text-[var(--ink)]">Customer &amp; Order Details</p>
        <p className="mt-1">Select a ticket from the inbox to view verified customer and order context.</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4" data-testid="staff-context-panel">
      {/* Customer Display Name Only */}
      <section className="rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--canvas)] p-3">
        <div className="flex items-center gap-2">
          <User size={15} className="shrink-0 text-[var(--action)]" aria-hidden="true" />
          <h2 className="text-[14px] leading-[20px] font-semibold text-[var(--ink)]">
            Customer
          </h2>
        </div>
        <p className="mt-1.5 text-[15px] leading-[22px] font-semibold text-[var(--ink)]">
          {ticket.customer_display_name}
        </p>
        <p className="text-[12px] leading-[16px] text-[var(--muted)]">
          Account ref: {ticket.customer_id} · Personal contact and payment fields hidden
        </p>
      </section>

      {/* Verified Order Facts */}
      {ticket.order_details ? (
        <section className="rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--panel)] p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[14px] leading-[20px] font-semibold text-[var(--ink)]">
              <PackageCheck size={15} className="text-[var(--action)]" aria-hidden="true" />
              <span>Verified Order Facts</span>
            </span>
            <StatusBadge tone="brand">{ticket.order_details.status.replace("_", " ")}</StatusBadge>
          </div>
          <dl className="mt-2.5 flex flex-col gap-1.5 text-[13px] leading-[18px]">
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[var(--muted)]">Order reference</dt>
              <dd className="font-mono font-semibold text-[var(--ink)]">
                {ticket.order_details.order_id}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[var(--muted)]">Product</dt>
              <dd className="font-medium text-[var(--ink)] text-right">
                {ticket.order_details.product_name}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[var(--muted)]">Amount</dt>
              <dd className="font-semibold text-[var(--ink)]">
                {formatMoneyPaise(ticket.order_details.amount_paise)}
              </dd>
            </div>
            <div>
              <dt className="text-[var(--muted)]">Last updated</dt>
              <dd className="font-medium text-[var(--ink)]">
                {formatIstTimestamp(ticket.order_details.updated_at)}
              </dd>
            </div>
            {ticket.order_details.eta && (
              <div>
                <dt className="text-[var(--muted)]">Estimated delivery</dt>
                <dd className="font-medium text-[var(--ink)]">
                  {formatIstTimestamp(ticket.order_details.eta)}
                </dd>
              </div>
            )}
          </dl>
        </section>
      ) : (
        <section className="rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--canvas)] p-3 text-[13px] leading-[18px] text-[var(--muted)]">
          No verified order linked to this ticket.
        </section>
      )}

      {/* Assistant Summary & Attempted Steps */}
      <section className="border-t border-[var(--line)] pt-3">
        <div className="flex items-center gap-1.5">
          <ClipboardList size={15} className="text-[var(--action)]" aria-hidden="true" />
          <h3 className="text-[13px] leading-[18px] font-semibold uppercase tracking-wide text-[var(--muted)]">
            Complaint Summary
          </h3>
        </div>
        <p className="mt-1.5 whitespace-pre-line text-[13px] leading-[19px] text-[var(--ink)]">
          {ticket.summary}
        </p>
        <p className="mt-1 text-[11px] leading-[16px] text-[var(--muted)]">
          Separates verified records, statements, recommendations, confirmed actions, and unknowns
        </p>

        {ticket.steps_attempted.length > 0 && (
          <div className="mt-3">
            <div className="flex items-center gap-1.5">
              <CheckSquare size={14} className="text-[var(--action)]" aria-hidden="true" />
              <p className="text-[12px] leading-[16px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                Intake Facts &amp; Actions
              </p>
            </div>
            <ul className="mt-1.5 flex flex-col gap-1 text-[13px] leading-[18px] text-[var(--ink)]">
              {ticket.steps_attempted.map((step) => (
                <li key={step} className="flex items-start gap-1.5">
                  <span aria-hidden="true">•</span>
                  <span>{step}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* Policy References */}
      {ticket.policy_references.length > 0 && (
        <section className="border-t border-[var(--line)] pt-3">
          <div className="flex items-center gap-1.5">
            <BookOpen size={15} className="text-[var(--action)]" aria-hidden="true" />
            <h3 className="text-[13px] leading-[18px] font-semibold uppercase tracking-wide text-[var(--muted)]">
              Policy References
            </h3>
          </div>
          <div className="mt-2 flex flex-col gap-2">
            {ticket.policy_references.map((ref) => (
              <div
                key={ref.id}
                className="rounded-[8px] border border-[var(--line)] bg-[var(--canvas)] p-2.5 text-[12px] leading-[17px]"
              >
                <p className="font-semibold text-[var(--pressed)]">
                  {ref.document} v{ref.version} · §{ref.section} ({ref.section_title})
                </p>
                <p className="mt-1 text-[var(--ink)]">{ref.excerpt}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Assignment & Audit History */}
      <section className="border-t border-[var(--line)] pt-3">
        <div className="flex items-center gap-1.5">
          <History size={15} className="text-[var(--action)]" aria-hidden="true" />
          <h3 className="text-[13px] leading-[18px] font-semibold uppercase tracking-wide text-[var(--muted)]">
            Case Audit History
          </h3>
        </div>
        <ol className="mt-2 flex flex-col gap-2 text-[12px] leading-[17px]">
          {ticket.events.map((evt) => (
            <li
              key={evt.id}
              className="rounded-[8px] border border-[var(--line)] bg-[var(--panel)] px-2.5 py-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-[var(--ink)]">{evt.action}</span>
                <span className="text-[11px] text-[var(--muted)]">{evt.actor_name}</span>
              </div>
              <p className="mt-0.5 text-[var(--ink)]">{evt.text}</p>
              <p className="mt-0.5 text-[11px] text-[var(--muted)]">
                {formatIstTimestamp(evt.created_at)}
              </p>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
