import { useEffect, useState } from "react";
import type { SupportQueue } from "../../services/supportService";
import { Button, ModalDialog, Notice, Select, Textarea } from "../ui";

export interface ReassignDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  currentQueue: SupportQueue;
  submitting?: boolean;
  onConfirm: (destinationQueue: SupportQueue, reason: string) => Promise<void>;
}

const QUEUE_OPTIONS: Array<{ value: SupportQueue; label: string }> = [
  { value: "Shipping", label: "Shipping" },
  { value: "Returns", label: "Returns" },
  { value: "Billing", label: "Billing" },
  { value: "General", label: "General" },
];

export function ReassignDialog({
  open,
  onOpenChange,
  currentQueue,
  submitting = false,
  onConfirm,
}: ReassignDialogProps) {
  const defaultDest =
    QUEUE_OPTIONS.find((q) => q.value !== currentQueue)?.value ?? "General";
  const [destination, setDestination] = useState<SupportQueue>(defaultDest);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | undefined>(undefined);

  useEffect(() => {
    if (open) {
      setDestination(defaultDest);
      setReason("");
      setError(undefined);
    }
  }, [open, defaultDest]);

  const handleSubmit = async () => {
    const trimmed = reason.trim();
    if (!trimmed) {
      setError("Please explain why this ticket is being transferred.");
      return;
    }
    setError(undefined);
    await onConfirm(destination, trimmed);
    onOpenChange(false);
  };

  return (
    <ModalDialog
      open={open}
      onOpenChange={(next) => {
        if (!submitting) onOpenChange(next);
      }}
      title="Reassign Ticket"
      description="Transferring returns this ticket to Open status and clears your assignment so another team can claim it."
      footer={
        <>
          <Button variant="quiet" disabled={submitting} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            variant="primary"
            loading={submitting}
            loadingLabel="Reassigning…"
            onClick={() => void handleSubmit()}
          >
            Confirm reassignment
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Select
          label="Destination department"
          value={destination}
          onValueChange={(val) => setDestination(val as SupportQueue)}
          options={QUEUE_OPTIONS}
        />

        <Textarea
          label="Reason for reassignment"
          value={reason}
          onChange={(e) => {
            setReason(e.target.value);
            if (error) setError(undefined);
          }}
          error={error}
          placeholder="e.g. Customer confirmed damage occurred before delivery; transferring to Billing for refund review."
          required
        />
      </div>
    </ModalDialog>
  );
}

export interface ResolveDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  ticketId: string;
  hasPublicReply: boolean;
  submitting?: boolean;
  onConfirm: (resolutionNote?: string) => Promise<void>;
}

export function ResolveDialog({
  open,
  onOpenChange,
  ticketId,
  hasPublicReply,
  submitting = false,
  onConfirm,
}: ResolveDialogProps) {
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | undefined>(undefined);

  useEffect(() => {
    if (open) {
      setNote("");
      setError(undefined);
    }
  }, [open]);

  const handleSubmit = async () => {
    const trimmed = note.trim();
    if (!hasPublicReply && !trimmed) {
      setError("A public reply or closing resolution note is required before resolving.");
      return;
    }
    setError(undefined);
    await onConfirm(trimmed || undefined);
    onOpenChange(false);
  };

  return (
    <ModalDialog
      open={open}
      onOpenChange={(next) => {
        if (!submitting) onOpenChange(next);
      }}
      title={`Resolve ${ticketId}?`}
      description="Resolving marks the ticket and linked conversation read-only and invites the shopper to rate the support experience."
      footer={
        <>
          <Button variant="quiet" disabled={submitting} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            variant="primary"
            loading={submitting}
            loadingLabel="Resolving…"
            onClick={() => void handleSubmit()}
          >
            Mark resolved
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {!hasPublicReply && (
          <Notice tone="waiting">
            No public staff reply has been sent on this ticket yet. Enter a closing message below so
            the shopper sees the resolution.
          </Notice>
        )}

        <Textarea
          label={hasPublicReply ? "Optional closing message to shopper" : "Closing resolution note"}
          value={note}
          onChange={(e) => {
            setNote(e.target.value);
            if (error) setError(undefined);
          }}
          error={error}
          required={!hasPublicReply}
          placeholder="Summarize the resolution or next steps for the customer…"
        />
      </div>
    </ModalDialog>
  );
}
