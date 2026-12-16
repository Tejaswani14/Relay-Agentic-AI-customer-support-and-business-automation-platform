import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  ExternalLink,
  MessageSquare,
  Package,
  ThumbsDown,
  ThumbsUp,
  Ticket,
} from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { ShopperShell } from "../components/shopper/ShopperShell";
import {
  BackButton,
  Button,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  ErrorState,
  SearchField,
  SkeletonCard,
  StatusBadge,
  Tabs,
  useToast,
} from "../components/ui";
import { useSupportApp } from "../services/ServiceContext";
import type { TicketRecord, TicketStatus } from "../services/supportService";
import { formatIstTimestamp } from "../utils/formatters";
import { cn } from "../components/ui/cn";

function ticketStatusBadge(status: TicketStatus) {
  if (status === "RESOLVED") return <StatusBadge tone="success">Resolved</StatusBadge>;
  if (status === "IN_PROGRESS") return <StatusBadge tone="brand">In Progress</StatusBadge>;
  return <StatusBadge tone="waiting">Open</StatusBadge>;
}

export function TicketsPage() {
  const { service, session } = useSupportApp();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { pushToast } = useToast();

  const [statusFilter, setStatusFilter] = useState("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mobileShowDetail, setMobileShowDetail] = useState(false);

  const {
    data: allTickets = [],
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ["tickets", session?.actor_id],
    queryFn: () => service.listTickets(),
    enabled: Boolean(session && service.isPrototypeMode),
  });

  const filteredTickets = allTickets.filter((ticket) => {
    const matchesStatus = statusFilter === "ALL" || ticket.status === statusFilter;
    const term = searchQuery.trim().toLowerCase();
    const matchesSearch =
      !term ||
      ticket.id.toLowerCase().includes(term) ||
      ticket.category.toLowerCase().includes(term) ||
      ticket.queue.toLowerCase().includes(term) ||
      (ticket.order_id?.toLowerCase().includes(term) ?? false);
    return matchesStatus && matchesSearch;
  });

  useEffect(() => {
    if (filteredTickets.length === 0) {
      setSelectedId(null);
      return;
    }
    if (!selectedId || !filteredTickets.some((t) => t.id === selectedId)) {
      setSelectedId(filteredTickets[0].id);
    }
  }, [filteredTickets, selectedId]);

  const selectedTicket: TicketRecord | null =
    filteredTickets.find((t) => t.id === selectedId) ?? null;

  const counts = {
    ALL: allTickets.length,
    OPEN: allTickets.filter((t) => t.status === "OPEN").length,
    IN_PROGRESS: allTickets.filter((t) => t.status === "IN_PROGRESS").length,
    RESOLVED: allTickets.filter((t) => t.status === "RESOLVED").length,
  };

  const handleSubmitTicketFeedback = async (ticketId: string, helpful: boolean | null) => {
    if (!service.submitTicketFeedback) return;
    await service.submitTicketFeedback(ticketId, helpful);
    await queryClient.invalidateQueries({ queryKey: ["tickets", session?.actor_id] });
    pushToast({
      tone: "success",
      title: helpful === null ? "Feedback cleared" : "Thank you for your feedback",
    });
  };

  return (
    <ShopperShell
      title="My Tickets"
      compactTitle="Tickets"
      modeLabel="Case Tracker"
      modeTone="neutral"
    >
      <div className="flex flex-col gap-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-[28px] leading-[36px] font-semibold tracking-tight text-[var(--ink)]">
              My Support Tickets
            </h1>
            <p className="mt-1 text-[15px] leading-[22px] text-[var(--muted)]">
              Track open requests, view representative replies, and revisit linked conversations.
            </p>
          </div>
          <Button variant="primary" onClick={() => navigate("/help")}>
            Ask Support Assistant
          </Button>
        </div>

        {!service.isPrototypeMode ? (
          <EmptyState
            icon={<Ticket size={22} />}
            title="Live support tickets connect in Milestone 12"
            description="Your signed-in session and SQLite chat history are active in Support Home. Ticket creation and live status tracking are scheduled for Milestone 12."
            action={
              <Button variant="primary" onClick={() => navigate("/help")}>
                Return to Support Home
              </Button>
            }
          />
        ) : (
          <>
            <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
              <Tabs
                label="Filter tickets by status"
                activeId={statusFilter}
                onChange={(next) => {
                  setStatusFilter(next);
                  setMobileShowDetail(false);
                }}
                tabs={[
                  { id: "ALL", label: "All", count: counts.ALL },
                  { id: "OPEN", label: "Open", count: counts.OPEN },
                  { id: "IN_PROGRESS", label: "In Progress", count: counts.IN_PROGRESS },
                  { id: "RESOLVED", label: "Resolved", count: counts.RESOLVED },
                ]}
              />
              <div className="w-full md:w-80">
                <SearchField
                  label="Search tickets"
                  value={searchQuery}
                  onChange={setSearchQuery}
                  placeholder="Search ID, order, or topic"
                />
              </div>
            </div>

            {isLoading && (
          <div className="grid gap-4 md:grid-cols-2">
            <SkeletonCard />
            <SkeletonCard />
          </div>
        )}

        {isError && (
          <ErrorState
            title="Unable to load your tickets"
            message={error instanceof Error ? error.message : "Please retry in a moment."}
            onRetry={() => void refetch()}
          />
        )}

        {!isLoading && !isError && allTickets.length === 0 && (
          <EmptyState
            icon={<Ticket size={22} />}
            title="You have no support tickets yet"
            description="When you confirm a support request from the assistant, it will appear here with live status updates and staff replies."
            action={
              <Button variant="primary" onClick={() => navigate("/help")}>
                Start a conversation
              </Button>
            }
          />
        )}

        {!isLoading && !isError && allTickets.length > 0 && filteredTickets.length === 0 && (
          <EmptyState
            icon={<Ticket size={22} />}
            title="No tickets match your filter"
            description="Try clearing the search box or switching to All tickets."
            action={
              <Button
                variant="secondary"
                onClick={() => {
                  setStatusFilter("ALL");
                  setSearchQuery("");
                }}
              >
                Show all tickets
              </Button>
            }
          />
        )}

        {!isLoading && !isError && filteredTickets.length > 0 && (
          <div className="grid gap-5 lg:grid-cols-[340px_1fr]">
            {/* Ticket List */}
            <div
              className={cn(
                "flex flex-col gap-2.5",
                mobileShowDetail && "hidden lg:flex"
              )}
              aria-label="Ticket list"
            >
              {filteredTickets.map((ticket) => {
                const selected = ticket.id === selectedTicket?.id;
                return (
                  <button
                    key={ticket.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(ticket.id);
                      setMobileShowDetail(true);
                    }}
                    aria-current={selected ? "true" : undefined}
                    className={cn(
                      "flex flex-col gap-2 rounded-[var(--radius-panel)] border p-4 text-left transition-colors",
                      selected
                        ? "border-[var(--action)] bg-[var(--tint)]/35 shadow-[var(--shadow-panel)]"
                        : "border-[var(--line)] bg-[var(--panel)] hover:border-[var(--field)]"
                    )}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-[13px] font-semibold text-[var(--ink)]">
                        {ticket.id}
                      </span>
                      {ticketStatusBadge(ticket.status)}
                    </div>
                    <p className="text-[15px] leading-[22px] font-semibold text-[var(--ink)]">
                      {ticket.category}
                    </p>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] leading-[18px] text-[var(--muted)]">
                      <span>
                        {ticket.queue}
                        {ticket.order_id ? ` · ${ticket.order_id}` : ""}
                      </span>
                      <span className="inline-flex items-center gap-1 font-medium text-[var(--action)]">
                        <span>View</span>
                        <ArrowRight size={13} aria-hidden="true" />
                      </span>
                    </div>
                    <p className="text-[12px] leading-[16px] text-[var(--muted)]">
                      Updated {formatIstTimestamp(ticket.updated_at)}
                    </p>
                  </button>
                );
              })}
            </div>

            {/* Ticket Detail */}
            {selectedTicket && (
              <div
                className={cn(
                  "flex flex-col gap-4",
                  !mobileShowDetail && "hidden lg:flex"
                )}
              >
                <div className="lg:hidden">
                  <BackButton
                    label="Back to ticket list"
                    onClick={() => setMobileShowDetail(false)}
                  />
                </div>

                <Card>
                  <CardHeader
                    title={`${selectedTicket.id} · ${selectedTicket.category}`}
                    description={`Submitted ${formatIstTimestamp(selectedTicket.created_at)}`}
                    action={ticketStatusBadge(selectedTicket.status)}
                  />
                  <CardBody className="flex flex-col gap-5">
                    <dl className="grid gap-3 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--canvas)] p-3.5 text-[14px] leading-[20px] sm:grid-cols-3">
                      <div>
                        <dt className="text-[13px] leading-[18px] text-[var(--muted)]">
                          Department
                        </dt>
                        <dd className="mt-0.5 font-semibold text-[var(--ink)]">
                          {selectedTicket.queue}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[13px] leading-[18px] text-[var(--muted)]">Order</dt>
                        <dd className="mt-0.5 flex items-center gap-1.5 font-semibold text-[var(--ink)]">
                          {selectedTicket.order_id ? (
                            <>
                              <Package size={14} className="text-[var(--action)]" aria-hidden="true" />
                              <span className="font-mono">{selectedTicket.order_id}</span>
                              {selectedTicket.product_name && (
                                <span className="font-normal text-[var(--muted)]">
                                  ({selectedTicket.product_name})
                                </span>
                              )}
                            </>
                          ) : (
                            "Not linked"
                          )}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[13px] leading-[18px] text-[var(--muted)]">
                          Assigned specialist
                        </dt>
                        <dd className="mt-0.5 font-semibold text-[var(--ink)]">
                          {selectedTicket.assignee_name ?? "Waiting for representative"}
                        </dd>
                      </div>
                    </dl>

                    <div>
                      <h2 className="text-[14px] leading-[20px] font-semibold text-[var(--ink)]">
                        Issue summary
                      </h2>
                      <p className="mt-1 whitespace-pre-wrap text-[15px] leading-[22px] text-[var(--muted)]">
                        {selectedTicket.summary}
                      </p>
                    </div>

                    {/* Support updates / staff replies */}
                    <div className="border-t border-[var(--line)] pt-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h2 className="text-[16px] leading-[24px] font-semibold text-[var(--ink)]">
                          Conversation &amp; Support Replies
                        </h2>
                        <Link
                          to={`/help/${selectedTicket.conversation_id}`}
                          className="inline-flex min-h-[36px] items-center gap-1.5 text-[13px] font-semibold text-[var(--action)] hover:underline"
                        >
                          <MessageSquare size={14} aria-hidden="true" />
                          <span>Open conversation</span>
                          <ExternalLink size={13} aria-hidden="true" />
                        </Link>
                      </div>

                      <div className="mt-3 flex flex-col gap-3">
                        {selectedTicket.conversation_messages.map((msg) => (
                          <div
                            key={msg.id}
                            className={cn(
                              "rounded-[var(--radius-control)] border p-3.5 text-[14px] leading-[20px]",
                              msg.sender_role === "staff"
                                ? "border-[var(--action)]/40 bg-[var(--tint)]/30"
                                : msg.sender_role === "shopper"
                                  ? "border-[var(--line)] bg-[var(--canvas)]"
                                  : "border-[var(--line)] bg-[var(--panel)]"
                            )}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] leading-[16px] text-[var(--muted)]">
                              <span className="font-semibold text-[var(--ink)]">
                                {msg.sender_role === "shopper"
                                  ? "You"
                                  : msg.sender_label ?? "Support Assistant"}
                              </span>
                              <span>{formatIstTimestamp(msg.sent_at)}</span>
                            </div>
                            <p className="mt-1.5 whitespace-pre-wrap text-[var(--ink)]">{msg.text}</p>
                          </div>
                        ))}
                      </div>

                      {selectedTicket.status === "RESOLVED" && (
                        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-control)] border border-[var(--success-border)] bg-[var(--success-bg)]/45 p-3.5">
                          <div>
                            <p className="text-[14px] leading-[20px] font-semibold text-[var(--ink)]">
                              This ticket is resolved
                            </p>
                            <p className="text-[13px] leading-[18px] text-[var(--muted)]">
                              How was the support you received?
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <Button
                              variant={
                                selectedTicket.resolution_feedback === "helpful"
                                  ? "primary"
                                  : "secondary"
                              }
                              aria-pressed={selectedTicket.resolution_feedback === "helpful"}
                              leftIcon={<ThumbsUp size={15} />}
                              onClick={() =>
                                void handleSubmitTicketFeedback(
                                  selectedTicket.id,
                                  selectedTicket.resolution_feedback === "helpful" ? null : true
                                )
                              }
                            >
                              Helpful
                            </Button>
                            <Button
                              variant={
                                selectedTicket.resolution_feedback === "not_helpful"
                                  ? "destructiveFilled"
                                  : "secondary"
                              }
                              aria-pressed={selectedTicket.resolution_feedback === "not_helpful"}
                              leftIcon={<ThumbsDown size={15} />}
                              onClick={() =>
                                void handleSubmitTicketFeedback(
                                  selectedTicket.id,
                                  selectedTicket.resolution_feedback === "not_helpful"
                                    ? null
                                    : false
                                )
                              }
                            >
                              Not helpful
                            </Button>
                          </div>
                        </div>
                      )}
                    </div>
                  </CardBody>
                </Card>
              </div>
            )}
          </div>
        )}
          </>
        )}
      </div>
    </ShopperShell>
  );
}
