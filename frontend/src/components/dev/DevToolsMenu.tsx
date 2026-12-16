import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { BarChart3, Bug, RotateCcw, Wrench } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { useSupportApp } from "../../services/ServiceContext";
import { Button, Checkbox, ModalDialog, useToast } from "../ui";

export function DevToolsMenu() {
  const { service, adminService, staffService } = useSupportApp();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const { pushToast } = useToast();

  const [open, setOpen] = useState(false);
  const [failNextMsg, setFailNextMsg] = useState(
    Boolean(service.getSimulateNextSendFailure?.())
  );
  const [staleClaim, setStaleClaim] = useState(
    Boolean(staffService.getSimulateStaleClaim?.())
  );
  const [failNextReply, setFailNextReply] = useState(
    Boolean(staffService.getSimulateNextReplyFailure?.())
  );

  if (!import.meta.env.DEV || !service.isPrototypeMode) {
    return null;
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setFailNextMsg(Boolean(service.getSimulateNextSendFailure?.()));
          setStaleClaim(Boolean(staffService.getSimulateStaleClaim?.()));
          setFailNextReply(Boolean(staffService.getSimulateNextReplyFailure?.()));
          setOpen(true);
        }}
        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-[8px] border border-[var(--line)] bg-[var(--canvas)] px-2.5 py-1 text-[12px] leading-[16px] font-medium text-[var(--muted)] hover:border-[var(--field)] hover:text-[var(--ink)]"
      >
        <Wrench size={13} aria-hidden="true" />
        <span>Dev tools</span>
      </button>

      <ModalDialog
        open={open}
        onOpenChange={setOpen}
        title="Development Testing Controls"
        description="Available in local development only. Excluded from production builds."
        footer={
          <Button variant="secondary" onClick={() => setOpen(false)}>
            Close
          </Button>
        }
      >
        <div className="flex flex-col gap-3">
          {service.setSimulateNextSendFailure && (
            <div className="rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--canvas)] p-3">
              <Checkbox
                label="Simulate network error on next shopper message"
                description="Triggers a recoverable failed message bubble to test retry."
                checked={failNextMsg}
                onCheckedChange={(checked) => {
                  setFailNextMsg(checked);
                  service.setSimulateNextSendFailure?.(checked);
                  pushToast({
                    tone: "info",
                    title: checked
                      ? "Next shopper message will simulate an error"
                      : "Shopper error simulation disabled",
                  });
                }}
              />
            </div>
          )}

          {staffService.setSimulateStaleClaim && (
            <div className="rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--canvas)] p-3">
              <Checkbox
                label="Simulate stale claim conflict on next Claim"
                description="Simulates another employee claiming the ticket simultaneously (409)."
                checked={staleClaim}
                onCheckedChange={(checked) => {
                  setStaleClaim(checked);
                  staffService.setSimulateStaleClaim?.(checked);
                  pushToast({
                    tone: "info",
                    title: checked
                      ? "Next ticket claim will trigger stale conflict"
                      : "Stale claim simulation disabled",
                  });
                }}
              />
            </div>
          )}

          {staffService.setSimulateNextReplyFailure && (
            <div className="rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--canvas)] p-3">
              <Checkbox
                label="Simulate network error on next staff reply"
                description="Tests failed staff reply preservation and Retry action."
                checked={failNextReply}
                onCheckedChange={(checked) => {
                  setFailNextReply(checked);
                  staffService.setSimulateNextReplyFailure?.(checked);
                  pushToast({
                    tone: "info",
                    title: checked
                      ? "Next staff reply will simulate an error"
                      : "Staff reply error simulation disabled",
                  });
                }}
              />
            </div>
          )}

          {location.pathname.startsWith("/reports") && (
            <div className="flex items-center justify-between gap-3 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--canvas)] p-3">
              <div className="flex items-start gap-2.5">
                <BarChart3
                  size={16}
                  className="mt-0.5 shrink-0 text-[var(--muted)]"
                  aria-hidden="true"
                />
                <div>
                  <p className="text-[14px] leading-[20px] font-medium text-[var(--ink)]">
                    Test empty analytics range
                  </p>
                  <p className="text-[13px] leading-[18px] text-[var(--muted)]">
                    Applies a date range with zero matching records to inspect empty states.
                  </p>
                </div>
              </div>
              <Button
                variant="secondary"
                onClick={() => {
                  setOpen(false);
                  navigate("/reports?devEmptyRange=1");
                }}
              >
                Apply
              </Button>
            </div>
          )}

          {service.resetPrototype && (
            <div className="flex items-center justify-between gap-3 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--canvas)] p-3">
              <div className="flex items-start gap-2.5">
                <Bug size={16} className="mt-0.5 shrink-0 text-[var(--muted)]" aria-hidden="true" />
                <div>
                  <p className="text-[14px] leading-[20px] font-medium text-[var(--ink)]">
                    Reset prototype state
                  </p>
                  <p className="text-[13px] leading-[18px] text-[var(--muted)]">
                    Restores initial fixture conversations, documents, and tickets.
                  </p>
                </div>
              </div>
              <Button
                variant="secondary"
                leftIcon={<RotateCcw size={14} />}
                onClick={async () => {
                  await service.resetPrototype?.();
                  await adminService.resetAdminPrototype?.();
                  await queryClient.invalidateQueries();
                  setFailNextMsg(false);
                  setStaleClaim(false);
                  setFailNextReply(false);
                  setOpen(false);
                  pushToast({ tone: "success", title: "Prototype data reset" });
                }}
              >
                Reset
              </Button>
            </div>
          )}
        </div>
      </ModalDialog>
    </>
  );
}
