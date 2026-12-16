import { useEffect, useState } from "react";
import { CheckCircle2, ClipboardCheck, Pencil, X } from "lucide-react";
import type { TicketDraft } from "../../services/supportService";
import { formatIstTimestamp } from "../../utils/formatters";
import {
  Button,
  Card,
  CardBody,
  CardHeader,
  ConfirmDialog,
  Notice,
  StatusBadge,
  Textarea,
} from "../ui";

export interface TicketDraftCardProps {
  draft: TicketDraft;
  saving?: boolean;
  confirming?: boolean;
  cancelling?: boolean;
  onSaveSummary: (draftId: string, version: number, summary: string) => Promise<void>;
  onCancelDraft: (draftId: string, version: number) => Promise<void>;
  onConfirmDraft: (draftId: string, version: number, idempotencyKey: string) => Promise<void>;
}

export function TicketDraftCard({
  draft,
  saving = false,
  confirming = false,
  cancelling = false,
  onSaveSummary,
  onCancelDraft,
  onConfirmDraft,
}: TicketDraftCardProps) {
  const [editing, setEditing] = useState(false);
  const [summaryInput, setSummaryInput] = useState(draft.summary);
  const [editError, setEditError] = useState<string | undefined>(undefined);
  const [confirmDialogOpen, setConfirmDialogOpen] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());

  useEffect(() => {
    setSummaryInput(draft.summary);
    setEditing(false);
    setEditError(undefined);
    setIdempotencyKey(crypto.randomUUID());
  }, [draft.id, draft.version, draft.summary]);

  const busy = saving || confirming || cancelling;

  const handleSave = async () => {
    const trimmed = summaryInput.trim();
    if (!trimmed) {
      setEditError("Please enter a short description of the issue before saving.");
      return;
    }
    setEditError(undefined);
    await onSaveSummary(draft.id, draft.version, trimmed);
    setEditing(false);
  };

  return (
    <>
      <Card className="border-[var(--action)]/40">
        <CardHeader
          title="Support Ticket Draft"
          description="Review the details below. No ticket has been submitted yet."
          action={<StatusBadge tone="waiting">Draft ready</StatusBadge>}
        />
        <CardBody className="flex flex-col gap-4">
          <dl className="grid gap-3 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--canvas)] p-3.5 text-[14px] leading-[20px] sm:grid-cols-3">
            <div>
              <dt className="text-[13px] leading-[18px] text-[var(--muted)]">Issue category</dt>
              <dd className="mt-0.5 font-semibold text-[var(--ink)]">{draft.category}</dd>
            </div>
            <div>
              <dt className="text-[13px] leading-[18px] text-[var(--muted)]">Verified order</dt>
              <dd className="mt-0.5 font-mono font-semibold text-[var(--ink)]">
                {draft.order_id ?? "Not linked"}
              </dd>
            </div>
            <div>
              <dt className="text-[13px] leading-[18px] text-[var(--muted)]">Department</dt>
              <dd className="mt-0.5 font-semibold text-[var(--ink)]">{draft.queue}</dd>
            </div>
          </dl>

          {editing ? (
            <div className="flex flex-col gap-3">
              <Textarea
                label="Issue summary"
                value={summaryInput}
                onChange={(e) => {
                  setSummaryInput(e.target.value);
                  if (editError) setEditError(undefined);
                }}
                error={editError}
                hint="Describe what happened and what you have already checked."
                required
              />
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="primary"
                  loading={saving}
                  loadingLabel="Saving…"
                  onClick={() => void handleSave()}
                >
                  Save summary
                </Button>
                <Button
                  variant="quiet"
                  disabled={busy}
                  onClick={() => {
                    setSummaryInput(draft.summary);
                    setEditError(undefined);
                    setEditing(false);
                  }}
                >
                  Discard edit
                </Button>
              </div>
            </div>
          ) : (
            <div className="rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--panel)] p-3.5">
              <p className="text-[13px] leading-[18px] font-medium text-[var(--muted)]">
                Issue summary
              </p>
              <p className="mt-1 whitespace-pre-wrap text-[15px] leading-[22px] text-[var(--ink)]">
                {draft.summary}
              </p>
            </div>
          )}

          <Notice tone="info">
            Confirming shares this summary and your conversation history with ShopNest’s{" "}
            <strong>{draft.queue}</strong> team. Draft expires{" "}
            {formatIstTimestamp(draft.expires_at)}.
          </Notice>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-3">
            <div className="flex flex-wrap items-center gap-2">
              {!editing && (
                <Button
                  variant="secondary"
                  disabled={busy}
                  leftIcon={<Pencil size={15} />}
                  onClick={() => setEditing(true)}
                >
                  Edit summary
                </Button>
              )}
              <Button
                variant="quiet"
                loading={cancelling}
                loadingLabel="Cancelling…"
                disabled={busy}
                leftIcon={<X size={15} />}
                onClick={() => void onCancelDraft(draft.id, draft.version)}
              >
                Cancel
              </Button>
            </div>

            <Button
              variant="primary"
              disabled={editing || busy}
              loading={confirming}
              loadingLabel="Creating ticket…"
              leftIcon={<ClipboardCheck size={16} />}
              onClick={() => setConfirmDialogOpen(true)}
            >
              Confirm and create ticket
            </Button>
          </div>
        </CardBody>
      </Card>

      <ConfirmDialog
        open={confirmDialogOpen}
        onOpenChange={setConfirmDialogOpen}
        title="Submit support ticket?"
        description={`This creates one support case in the ${draft.queue} department and shares your conversation context with a representative.`}
        confirmLabel="Confirm and submit"
        loading={confirming}
        loadingLabel="Creating ticket…"
        onConfirm={() => {
          void onConfirmDraft(draft.id, draft.version, idempotencyKey).then(() => {
            setConfirmDialogOpen(false);
          });
        }}
        details={
          <div className="rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--canvas)] p-3 text-[14px] leading-[20px]">
            <p className="flex items-center gap-1.5 font-semibold text-[var(--ink)]">
              <CheckCircle2 size={16} className="text-[var(--action)]" aria-hidden="true" />
              <span>{draft.category}</span>
            </p>
            {draft.order_id && (
              <p className="mt-1 text-[var(--muted)]">
                Order: <span className="font-mono text-[var(--ink)]">{draft.order_id}</span>
              </p>
            )}
            <p className="mt-1.5 text-[var(--muted)]">{draft.summary}</p>
          </div>
        }
      />
    </>
  );
}
