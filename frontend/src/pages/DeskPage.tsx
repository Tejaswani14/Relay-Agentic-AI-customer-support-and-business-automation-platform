import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowRightLeft,
  CheckCircle2,
  Lock,
  RefreshCw,
  ShieldAlert,
  UserCheck,
} from "lucide-react";
import {
  ReassignDialog,
  ResolveDialog,
} from "../components/staff/ReassignResolveDialogs";
import { StaffContextPanel } from "../components/staff/StaffContextPanel";
import { StaffShell, type DeskViewFilter, type StaffCounts } from "../components/staff/StaffShell";
import {
  BackButton,
  Button,
  Card,
  CardBody,
  ChatComposer,
  ChatMessage,
  EmptyState,
  ErrorState,
  Notice,
  SearchField,
  Select,
  SkeletonCard,
  StatusBadge,
  Tabs,
  Textarea,
  useToast,
} from "../components/ui";
import { cn } from "../components/ui/cn";
import { useSupportApp } from "../services/ServiceContext";
import { StaleVersionError, type StaffTicketDetail } from "../services/staffService";
import type { SupportQueue, TicketStatus } from "../services/supportService";
import { formatIstTimestamp } from "../utils/formatters";

function statusBadge(status: TicketStatus) {
  if (status === "RESOLVED") return <StatusBadge tone="success">Resolved</StatusBadge>;
  if (status === "IN_PROGRESS") return <StatusBadge tone="brand">In Progress</StatusBadge>;
  return <StatusBadge tone="waiting">Open</StatusBadge>;
}

export function DeskPage() {
  const { staffService, session } = useSupportApp();
  const queryClient = useQueryClient();
  const { pushToast } = useToast();

  const [viewFilter, setViewFilter] = useState<DeskViewFilter>("ALL");
  const [queueFilter, setQueueFilter] = useState<"ALL" | SupportQueue>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [sortOrder, setSortOrder] = useState<"OLDEST" | "NEWEST">("OLDEST");

  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [mobileShowThread, setMobileShowThread] = useState(false);
  const [contextDrawerOpen, setContextDrawerOpen] = useState(false);
  const [workspaceTab, setWorkspaceTab] = useState<"public" | "internal">("public");

  const [replyText, setReplyText] = useState("");
  const [failedReply, setFailedReply] = useState<{
    text: string;
    clientReplyId: string;
  } | null>(null);
  const [noteText, setNoteText] = useState("");
  const [claiming, setClaiming] = useState(false);
  const [sendingReply, setSendingReply] = useState(false);
  const [savingNote, setSavingNote] = useState(false);
  const [reassignOpen, setReassignOpen] = useState(false);
  const [resolveOpen, setResolveOpen] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [conflictBanner, setConflictBanner] = useState<string | null>(null);

  const {
    data: allTickets = [],
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ["staff-tickets", session?.actor_id],
    queryFn: () => staffService.listTickets(),
    enabled: Boolean(session && staffService.isPrototypeMode),
  });

  const counts: StaffCounts = useMemo(() => {
    const mine = allTickets.filter((t) => t.assignee_id === session?.actor_id).length;
    const unassigned = allTickets.filter((t) => t.assignee_id === null).length;
    const open = allTickets.filter((t) => t.status === "OPEN").length;
    const inProgress = allTickets.filter((t) => t.status === "IN_PROGRESS").length;
    const resolved = allTickets.filter((t) => t.status === "RESOLVED").length;
    return {
      all: allTickets.length,
      mine,
      unassigned,
      open,
      inProgress,
      resolved,
    };
  }, [allTickets, session?.actor_id]);

  const filteredTickets = useMemo(() => {
    const term = searchQuery.trim().toLowerCase();
    return allTickets
      .filter((t) => (queueFilter === "ALL" ? true : t.queue === queueFilter))
      .filter((t) => {
        if (viewFilter === "MINE") return t.assignee_id === session?.actor_id;
        if (viewFilter === "UNASSIGNED") return t.assignee_id === null;
        if (viewFilter === "OPEN") return t.status === "OPEN";
        if (viewFilter === "IN_PROGRESS") return t.status === "IN_PROGRESS";
        if (viewFilter === "RESOLVED") return t.status === "RESOLVED";
        return true;
      })
      .filter((t) => {
        if (!term) return true;
        return (
          t.id.toLowerCase().includes(term) ||
          t.category.toLowerCase().includes(term) ||
          t.customer_display_name.toLowerCase().includes(term) ||
          (t.order_id?.toLowerCase().includes(term) ?? false)
        );
      })
      .sort((a, b) => {
        if (sortOrder === "NEWEST") {
          return b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id);
        }
        const rank: Record<TicketStatus, number> = {
          OPEN: 0,
          IN_PROGRESS: 1,
          RESOLVED: 2,
        };
        const statusCmp = rank[a.status] - rank[b.status];
        if (statusCmp !== 0) return statusCmp;
        return a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id);
      });
  }, [allTickets, queueFilter, searchQuery, session?.actor_id, sortOrder, viewFilter]);

  useEffect(() => {
    if (filteredTickets.length === 0) {
      setSelectedTicketId(null);
      return;
    }
    if (!selectedTicketId || !filteredTickets.some((t) => t.id === selectedTicketId)) {
      setSelectedTicketId(filteredTickets[0].id);
    }
  }, [filteredTickets, selectedTicketId]);

  const { data: activeTicketDetail } = useQuery({
    queryKey: ["staff-ticket-detail", session?.actor_id, selectedTicketId],
    queryFn: () => staffService.getTicket(selectedTicketId!),
    enabled: Boolean(session && selectedTicketId),
  });

  const activeTicket: StaffTicketDetail | null =
    activeTicketDetail ??
    filteredTickets.find((t) => t.id === selectedTicketId) ??
    null;

  useEffect(() => {
    setConflictBanner(null);
    setFailedReply(null);
    setReplyText("");
    setNoteText("");
    setWorkspaceTab("public");
  }, [selectedTicketId]);

  const refreshDesk = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["staff-tickets", session?.actor_id] }),
      queryClient.invalidateQueries({
        queryKey: ["staff-ticket-detail", session?.actor_id, selectedTicketId],
      }),
    ]);
  };

  const handleClaim = async () => {
    if (!activeTicket || claiming) return;
    setClaiming(true);
    setConflictBanner(null);
    try {
      const updated = await staffService.claimTicket(activeTicket.id, activeTicket.version);
      queryClient.setQueryData(
        ["staff-ticket-detail", session?.actor_id, updated.id],
        updated
      );
      await refreshDesk();
      pushToast({
        tone: "success",
        title: `Claimed ${updated.id}`,
        description: "You can now send a public reply to the customer.",
      });
    } catch (err) {
      if (err instanceof StaleVersionError) {
        setConflictBanner(err.message);
        await refreshDesk();
        pushToast({
          tone: "error",
          title: "Claim conflict",
          description: err.message,
        });
      } else {
        pushToast({
          tone: "error",
          title: "Could not claim ticket",
          description: err instanceof Error ? err.message : undefined,
        });
      }
    } finally {
      setClaiming(false);
    }
  };

  const handleSendPublicReply = async (retryCandidate?: {
    text: string;
    clientReplyId: string;
  }) => {
    if (!activeTicket || sendingReply) return;
    const text = (retryCandidate ? retryCandidate.text : replyText).trim();
    if (!text) return;

    const clientReplyId = retryCandidate
      ? retryCandidate.clientReplyId
      : crypto.randomUUID();
    setSendingReply(true);

    try {
      const updated = await staffService.sendPublicReply(activeTicket.id, {
        expected_version: activeTicket.version,
        text,
        client_reply_id: clientReplyId,
      });
      queryClient.setQueryData(
        ["staff-ticket-detail", session?.actor_id, updated.id],
        updated
      );
      if (!retryCandidate) {
        setReplyText("");
      }
      setFailedReply(null);
      await refreshDesk();
    } catch (err) {
      setFailedReply({ text, clientReplyId });
      if (!retryCandidate) {
        setReplyText("");
      }
      pushToast({
        tone: "error",
        title: "Reply could not be sent",
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSendingReply(false);
    }
  };

  const handleAddInternalNote = async () => {
    if (!activeTicket || savingNote || !noteText.trim()) return;
    setSavingNote(true);
    try {
      const updated = await staffService.addInternalNote(activeTicket.id, {
        expected_version: activeTicket.version,
        text: noteText.trim(),
      });
      queryClient.setQueryData(
        ["staff-ticket-detail", session?.actor_id, updated.id],
        updated
      );
      setNoteText("");
      await refreshDesk();
      pushToast({ tone: "info", title: "Internal note saved" });
    } catch (err) {
      pushToast({
        tone: "error",
        title: "Could not save note",
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSavingNote(false);
    }
  };

  const handleReassign = async (destinationQueue: SupportQueue, reason: string) => {
    if (!activeTicket) return;
    setActionBusy(true);
    try {
      const updated = await staffService.reassignTicket(activeTicket.id, {
        expected_version: activeTicket.version,
        destination_queue: destinationQueue,
        reason,
      });
      queryClient.setQueryData(
        ["staff-ticket-detail", session?.actor_id, updated.id],
        updated
      );
      await refreshDesk();
      pushToast({
        tone: "info",
        title: `${updated.id} transferred to ${destinationQueue}`,
        description: "Case returned to Open status.",
      });
    } catch (err) {
      pushToast({
        tone: "error",
        title: "Reassignment failed",
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setActionBusy(false);
    }
  };

  const handleResolve = async (resolutionNote?: string) => {
    if (!activeTicket) return;
    setActionBusy(true);
    try {
      const updated = await staffService.resolveTicket(activeTicket.id, {
        expected_version: activeTicket.version,
        resolution_note: resolutionNote,
      });
      queryClient.setQueryData(
        ["staff-ticket-detail", session?.actor_id, updated.id],
        updated
      );
      await refreshDesk();
      pushToast({
        tone: "success",
        title: `${updated.id} marked resolved`,
      });
    } catch (err) {
      pushToast({
        tone: "error",
        title: "Could not resolve ticket",
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setActionBusy(false);
    }
  };

  const isAssignedToMe =
    activeTicket?.status === "IN_PROGRESS" &&
    activeTicket?.assignee_id === session?.actor_id;
  const isClaimable =
    activeTicket?.status === "OPEN" && activeTicket?.assignee_id === null;
  const hasPublicStaffReply = Boolean(
    activeTicket?.conversation_messages.some((m) => m.sender_role === "staff")
  );

  return (
    <StaffShell
      activeView={viewFilter}
      onSelectView={(next) => {
        setViewFilter(next);
        setMobileShowThread(false);
      }}
      activeQueue={queueFilter}
      onSelectQueue={(next) => {
        setQueueFilter(next);
        setMobileShowThread(false);
      }}
      counts={counts}
      contextTitle="Customer & Order Details"
      contextOpen={contextDrawerOpen}
      onContextOpenChange={setContextDrawerOpen}
      contextPanel={
        staffService.isPrototypeMode ? <StaffContextPanel ticket={activeTicket} /> : undefined
      }
      headerActions={
        staffService.isPrototypeMode && activeTicket ? (
          <div className="flex items-center gap-2">
            <div className="hidden sm:block">
              <Button
                variant="quiet"
                aria-label="Refresh inbox"
                leftIcon={<RefreshCw size={15} />}
                onClick={() => void refreshDesk()}
              >
                Refresh
              </Button>
            </div>
          </div>
        ) : undefined
      }
    >
      {!staffService.isPrototypeMode ? (
        <EmptyState
          icon={<UserCheck size={22} />}
          title="Live support desk APIs connect in Milestone 13"
          description={`Signed in as ${session?.display_name ?? "support staff"}${
            session?.queues && session.queues.length > 0
              ? ` with access to ${session.queues.join(", ")} queues`
              : ""
          }. Live ticket claiming, customer replies, reassignment, and resolution are scheduled for Milestone 13.`}
        />
      ) : (
        <div className="grid gap-4 lg:min-h-0 lg:flex-1 lg:grid-cols-[290px_1fr] xl:grid-cols-[300px_1fr]">
        {/* Ticket Inbox Column */}
        <section
          aria-label="Ticket inbox"
          className={cn(
            "flex min-h-0 flex-col gap-3",
            mobileShowThread && "hidden lg:flex"
          )}
        >
          <div className="flex flex-col gap-2.5 rounded-[var(--radius-panel)] border border-[var(--line)] bg-[var(--panel)] p-3 shadow-[var(--shadow-panel)]">
            <SearchField
              label="Search inbox"
              value={searchQuery}
              onChange={setSearchQuery}
              placeholder="Search ticket, order, or issue"
            />
            <Select
              label="Sort order"
              value={sortOrder}
              onValueChange={(val) => setSortOrder(val as "OLDEST" | "NEWEST")}
              options={[
                { value: "OLDEST", label: "Oldest first (FIFO)" },
                { value: "NEWEST", label: "Newest first" },
              ]}
            />
          </div>

          {isLoading && (
            <div className="flex flex-col gap-3">
              <SkeletonCard />
              <SkeletonCard />
            </div>
          )}

          {isError && (
            <ErrorState
              title="Unable to load inbox"
              message={error instanceof Error ? error.message : "Retry in a moment."}
              onRetry={() => void refetch()}
            />
          )}

          {!isLoading && !isError && filteredTickets.length === 0 && (
            <EmptyState
              title="No tickets in this view"
              description="Adjust your status, department, or search filters to view other cases."
              action={
                <Button
                  variant="secondary"
                  onClick={() => {
                    setViewFilter("ALL");
                    setQueueFilter("ALL");
                    setSearchQuery("");
                  }}
                >
                  Clear filters
                </Button>
              }
            />
          )}

          {!isLoading && !isError && filteredTickets.length > 0 && (
            <div className="flex max-h-[calc(100vh-270px)] lg:max-h-none lg:min-h-0 lg:flex-1 flex-col gap-2 overflow-y-auto pr-1">
              {filteredTickets.map((ticket) => {
                const selected = ticket.id === activeTicket?.id;
                return (
                  <button
                    key={ticket.id}
                    type="button"
                    onClick={() => {
                      setSelectedTicketId(ticket.id);
                      setMobileShowThread(true);
                    }}
                    aria-current={selected ? "true" : undefined}
                    className={cn(
                      "flex flex-col gap-1.5 rounded-[var(--radius-panel)] border p-3.5 text-left transition-colors",
                      selected
                        ? "border-[var(--action)] bg-[var(--tint)]/35 shadow-[var(--shadow-panel)]"
                        : "border-[var(--line)] bg-[var(--panel)] hover:border-[var(--field)]"
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-mono text-[13px] font-semibold text-[var(--ink)]">
                        {ticket.unread_by_staff && (
                          <span
                            aria-label="Unread update"
                            className="h-2 w-2 rounded-full bg-[var(--action)]"
                          />
                        )}
                        <span>{ticket.id}</span>
                      </span>
                      {statusBadge(ticket.status)}
                    </div>

                    <p className="text-[14px] leading-[20px] font-semibold text-[var(--ink)]">
                      {ticket.category}
                    </p>

                    <p className="line-clamp-2 text-[13px] leading-[18px] text-[var(--muted)]">
                      {ticket.last_message_preview}
                    </p>

                    <div className="mt-0.5 flex flex-wrap items-center justify-between gap-1 text-[12px] leading-[16px] text-[var(--muted)]">
                      <span className="font-medium text-[var(--ink)]">
                        {ticket.customer_display_name}
                        {ticket.order_id ? ` · ${ticket.order_id}` : ""}
                      </span>
                      <span>{ticket.queue}</span>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-1 border-t border-[var(--line)] pt-1.5 text-[11px] leading-[16px] text-[var(--muted)]">
                      <span>{ticket.assignee_name ?? "Unassigned"}</span>
                      <span>{formatIstTimestamp(ticket.updated_at)}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Active Ticket Workspace */}
        <section
          aria-label="Selected ticket workspace"
          className={cn(
            "flex min-w-0 min-h-0 flex-col gap-3",
            !mobileShowThread && "hidden lg:flex"
          )}
        >
          {mobileShowThread && (
            <div className="lg:hidden">
              <BackButton
                label="Back to inbox"
                onClick={() => setMobileShowThread(false)}
              />
            </div>
          )}

          {!activeTicket ? (
            <EmptyState
              title="Select a ticket"
              description="Choose a case from the inbox list to review its conversation and claim or reply."
            />
          ) : (
            <>
              {conflictBanner && (
                <ErrorState
                  title="Claim conflict"
                  message={conflictBanner}
                  retryLabel="Dismiss"
                  onRetry={() => setConflictBanner(null)}
                />
              )}

              {/* Ticket Header & Lifecycle Actions */}
              <Card className="shrink-0">
                <CardBody className="flex flex-col gap-2.5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[14px] font-semibold text-[var(--muted)]">
                          {activeTicket.id}
                        </span>
                        {statusBadge(activeTicket.status)}
                        <StatusBadge tone="neutral">{activeTicket.queue}</StatusBadge>
                      </div>
                      <h1 className="mt-1 text-[20px] leading-[28px] font-semibold text-[var(--ink)]">
                        {activeTicket.category}
                      </h1>
                      <p className="text-[13px] leading-[18px] text-[var(--muted)]">
                        Customer: <strong className="text-[var(--ink)]">{activeTicket.customer_display_name}</strong>
                        {" · "}
                        Assignee:{" "}
                        <strong className="text-[var(--ink)]">
                          {activeTicket.assignee_name ?? "Unassigned"}
                        </strong>
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {isClaimable && (
                        <Button
                          variant="primary"
                          loading={claiming}
                          loadingLabel="Claiming…"
                          leftIcon={<UserCheck size={16} />}
                          onClick={() => void handleClaim()}
                        >
                          Claim Ticket
                        </Button>
                      )}

                      {isAssignedToMe && (
                        <>
                          <Button
                            variant="secondary"
                            disabled={actionBusy}
                            leftIcon={<ArrowRightLeft size={15} />}
                            onClick={() => setReassignOpen(true)}
                          >
                            Reassign
                          </Button>
                          <Button
                            variant="primary"
                            disabled={actionBusy}
                            leftIcon={<CheckCircle2 size={16} />}
                            onClick={() => setResolveOpen(true)}
                          >
                            Resolve
                          </Button>
                        </>
                      )}
                    </div>
                  </div>

                  {activeTicket.status === "IN_PROGRESS" && !isAssignedToMe && (
                    <Notice tone="info">
                      Currently handled by <strong>{activeTicket.assignee_name}</strong>. Only the
                      assigned representative can reply, reassign, or resolve this case.
                    </Notice>
                  )}

                  {activeTicket.status === "RESOLVED" && (
                    <Notice tone="success" title="Case resolved">
                      Resolved on{" "}
                      {formatIstTimestamp(activeTicket.resolved_at ?? activeTicket.updated_at)}.
                      History is preserved read-only.
                    </Notice>
                  )}
                </CardBody>
              </Card>

              {/* Public Conversation vs Internal Notes Tabs */}
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
                <Tabs
                  label="Ticket workspace view"
                  activeId={workspaceTab}
                  onChange={(next) => setWorkspaceTab(next as "public" | "internal")}
                  tabs={[
                    {
                      id: "public",
                      label: "Customer Conversation",
                      count: activeTicket.conversation_messages.length,
                    },
                    {
                      id: "internal",
                      label: "Internal Notes",
                      count: activeTicket.internal_notes.length,
                    },
                  ]}
                />
                <span className="text-[12px] leading-[16px] text-[var(--muted)]">
                  Automated bot replies are paused during human support
                </span>
              </div>

              {workspaceTab === "public" ? (
                <>
                  <div className="flex min-h-[220px] flex-1 flex-col gap-4 overflow-y-auto rounded-[var(--radius-panel)] border border-[var(--line)] bg-[var(--panel)] p-4 shadow-[var(--shadow-panel)]">
                    {activeTicket.conversation_messages.map((msg) => (
                      <ChatMessage
                        key={msg.id}
                        senderRole={msg.sender_role}
                        senderLabel={
                          msg.sender_role === "shopper"
                            ? `${activeTicket.customer_display_name} (Customer)`
                            : msg.sender_label ?? "Support Assistant (Intake)"
                        }
                        text={msg.text}
                        timestamp={formatIstTimestamp(msg.sent_at)}
                        deliveryState={msg.delivery_state}
                      />
                    ))}

                    {failedReply && (
                      <ChatMessage
                        senderRole="staff"
                        senderLabel={`${session?.display_name ?? "Support"} · ${activeTicket.queue} Support`}
                        text={failedReply.text}
                        timestamp={formatIstTimestamp(new Date().toISOString())}
                        deliveryState="failed"
                        onRetry={() => void handleSendPublicReply(failedReply)}
                      />
                    )}
                  </div>

                  <div className="shrink-0">
                    {isAssignedToMe ? (
                      <ChatComposer
                        value={replyText}
                        onChange={setReplyText}
                        onSubmit={() => void handleSendPublicReply()}
                        sending={sendingReply}
                        placeholder={`Send a public reply to ${activeTicket.customer_display_name}…`}
                      />
                    ) : (
                      <div className="flex items-center gap-2 rounded-[var(--radius-panel)] border border-[var(--line)] bg-[var(--canvas)] px-4 py-3 text-[14px] text-[var(--muted)]">
                        <Lock size={16} className="shrink-0" aria-hidden="true" />
                        <span>
                          {isClaimable
                            ? "Claim this ticket to enable public customer replies."
                            : activeTicket.status === "RESOLVED"
                              ? "Resolved tickets are read-only."
                              : `Assigned to ${activeTicket.assignee_name}; reply disabled.`}
                        </span>
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <Card className="min-h-0 flex-1 overflow-y-auto">
                  <CardBody className="flex flex-col gap-4">
                    <Notice tone="waiting">
                      <span className="inline-flex items-center gap-1.5">
                        <ShieldAlert size={15} className="shrink-0" aria-hidden="true" />
                        <span>
                          <strong>Internal only:</strong> Notes below are visible only to ShopNest
                          support staff and are never shown to shoppers.
                        </span>
                      </span>
                    </Notice>

                    {activeTicket.internal_notes.length === 0 ? (
                      <p className="text-[14px] text-[var(--muted)]">No internal notes added yet.</p>
                    ) : (
                      <div className="flex flex-col gap-2.5">
                        {activeTicket.internal_notes.map((note) => (
                          <div
                            key={note.id}
                            className="rounded-[var(--radius-control)] border border-[var(--waiting-border)] bg-[var(--waiting-bg)]/35 p-3 text-[14px] leading-[20px]"
                          >
                            <div className="flex items-center justify-between gap-2 text-[12px] text-[var(--muted)]">
                              <strong className="text-[var(--ink)]">{note.author_name}</strong>
                              <span>{formatIstTimestamp(note.created_at)}</span>
                            </div>
                            <p className="mt-1 whitespace-pre-wrap text-[var(--ink)]">{note.text}</p>
                          </div>
                        ))}
                      </div>
                    )}

                    {isAssignedToMe && (
                      <div className="flex flex-col gap-2 border-t border-[var(--line)] pt-3">
                        <Textarea
                          label="Add internal note"
                          value={noteText}
                          onChange={(e) => setNoteText(e.target.value)}
                          placeholder="Record carrier trace IDs or handoff notes for teammates…"
                        />
                        <div className="flex justify-end">
                          <Button
                            variant="secondary"
                            loading={savingNote}
                            loadingLabel="Saving note…"
                            disabled={!noteText.trim()}
                            onClick={() => void handleAddInternalNote()}
                          >
                            Save internal note
                          </Button>
                        </div>
                      </div>
                    )}
                  </CardBody>
                </Card>
              )}
            </>
          )}
        </section>
      </div>
      )}

      {staffService.isPrototypeMode && activeTicket && (
        <>
          <ReassignDialog
            open={reassignOpen}
            onOpenChange={setReassignOpen}
            currentQueue={activeTicket.queue}
            submitting={actionBusy}
            onConfirm={handleReassign}
          />
          <ResolveDialog
            open={resolveOpen}
            onOpenChange={setResolveOpen}
            ticketId={activeTicket.id}
            hasPublicReply={hasPublicStaffReply}
            submitting={actionBusy}
            onConfirm={handleResolve}
          />
        </>
      )}
    </StaffShell>
  );
}
