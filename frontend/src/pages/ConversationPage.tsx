import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, BookOpen, CheckCircle2, Headphones, ThumbsDown, ThumbsUp, Ticket } from "lucide-react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { PolicyEvidencePanel } from "../components/shopper/PolicyEvidencePanel";
import { ShopperChatMessage } from "../components/shopper/ShopperChatMessage";
import { ShopperShell } from "../components/shopper/ShopperShell";
import { TicketDraftCard } from "../components/shopper/TicketDraftCard";
import {
  Button,
  Card,
  CardBody,
  ChatComposer,
  ErrorState,
  Notice,
  SkeletonCard,
  Spinner,
  StatusBadge,
  useToast,
} from "../components/ui";
import { HttpApiError } from "../services/httpClient";
import { useSupportApp } from "../services/ServiceContext";
import type { ChatMessageRecord, PolicyCitation } from "../services/supportService";

export function ConversationPage() {
  const { id = "" } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { pushToast } = useToast();
  const { service, session } = useSupportApp();

  const [composerText, setComposerText] = useState("");
  const [sending, setSending] = useState(false);
  const [failedMessage, setFailedMessage] = useState<ChatMessageRecord | null>(null);
  const [conflictMessage, setConflictMessage] = useState<string | null>(null);
  const [olderMessages, setOlderMessages] = useState<ChatMessageRecord[]>([]);
  const [olderNextCursor, setOlderNextCursor] = useState<string | null>(null);
  const [hasLoadedOlder, setHasLoadedOlder] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [draftAction, setDraftAction] = useState<"saving" | "cancelling" | "confirming" | null>(null);
  const [selectedCitation, setSelectedCitation] = useState<PolicyCitation | null>(null);
  const [evidenceDrawerOpen, setEvidenceDrawerOpen] = useState(false);
  const [showJumpToBottom, setShowJumpToBottom] = useState(false);

  const sendingRef = useRef(false);

  useEffect(() => {
    setSelectedCitation(null);
    setFailedMessage(null);
    setConflictMessage(null);
    setOlderMessages([]);
    setOlderNextCursor(null);
    setHasLoadedOlder(false);
  }, [id]);

  const timelineEndRef = useRef<HTMLDivElement | null>(null);
  const isNearBottomRef = useRef(true);
  const prevMessageCountRef = useRef(0);

  const convQueryKey = ["conversation", session?.actor_id, id];

  const {
    data: conversation,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: convQueryKey,
    queryFn: () =>
      service.getConversationPage ? service.getConversationPage(id) : service.getConversation(id),
    enabled: Boolean(session && id),
  });

  const { data: verifiedOrder = null } = useQuery({
    queryKey: ["order", session?.actor_id, conversation?.verified_order_id],
    queryFn: () => service.getOrder(conversation!.verified_order_id!),
    enabled: Boolean(session && conversation?.verified_order_id),
  });

  const { data: linkedTicket } = useQuery({
    queryKey: ["ticket", session?.actor_id, conversation?.ticket_id],
    queryFn: () => service.getTicket(conversation!.ticket_id!),
    enabled: Boolean(session && conversation?.ticket_id && service.isPrototypeMode),
  });

  const displayedMessages = useMemo(() => {
    if (!conversation) return [];
    const seen = new Set<string>();
    const combined: ChatMessageRecord[] = [];
    for (const msg of [...olderMessages, ...conversation.messages]) {
      if (!seen.has(msg.id)) {
        seen.add(msg.id);
        combined.push(msg);
      }
    }
    return combined;
  }, [conversation, olderMessages]);

  const olderCursor = hasLoadedOlder ? olderNextCursor : (conversation?.next_cursor ?? null);

  // Track the latest policy citation automatically if none manually chosen yet
  const latestCitation = useMemo(() => {
    if (!conversation) return null;
    for (let i = conversation.messages.length - 1; i >= 0; i -= 1) {
      const list = conversation.messages[i].citations;
      if (list && list.length > 0) return list[0];
    }
    return null;
  }, [conversation]);

  const activeCitation = selectedCitation ?? latestCitation;

  // Scroll preservation vs auto-scroll on new messages
  useEffect(() => {
    const handleScroll = () => {
      const distanceFromBottom =
        document.documentElement.scrollHeight -
        (window.scrollY + window.innerHeight);
      const near = distanceFromBottom < 140;
      isNearBottomRef.current = near;
      if (near) {
        setShowJumpToBottom(false);
      }
    };
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  useEffect(() => {
    const count = conversation?.messages.length ?? 0;
    if (count > prevMessageCountRef.current) {
      if (isNearBottomRef.current) {
        timelineEndRef.current?.scrollIntoView({ behavior: "smooth" });
      } else {
        setShowJumpToBottom(true);
      }
    }
    prevMessageCountRef.current = count;
  }, [conversation?.messages.length]);

  const refreshQueries = useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["conversation", session?.actor_id, id] }),
      queryClient.invalidateQueries({ queryKey: ["conversations", session?.actor_id] }),
      queryClient.invalidateQueries({ queryKey: ["tickets", session?.actor_id] }),
    ]);
  }, [id, queryClient, session?.actor_id]);

  const handleLoadOlder = async () => {
    if (!olderCursor || !service.getConversationPage || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const page = await service.getConversationPage(id, olderCursor);
      setOlderMessages((prev) => {
        const seen = new Set(prev.map((m) => m.id));
        const prepended = page.messages.filter((m) => !seen.has(m.id));
        return [...prepended, ...prev];
      });
      setOlderNextCursor(page.next_cursor ?? null);
      setHasLoadedOlder(true);
    } catch (err) {
      pushToast({
        tone: "error",
        title: "Could not load older messages",
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setLoadingOlder(false);
    }
  };

  const handleSend = async (retryCandidate?: ChatMessageRecord) => {
    const textToSend = retryCandidate ? retryCandidate.text : composerText.trim();
    if (!textToSend || sendingRef.current || !conversation) return;

    const clientMessageId = retryCandidate
      ? retryCandidate.client_message_id
      : crypto.randomUUID();

    sendingRef.current = true;
    setSending(true);
    setConflictMessage(null);
    if (!retryCandidate) {
      setFailedMessage(null);
    }

    try {
      const updated = await service.sendMessage(conversation.id, {
        client_message_id: clientMessageId,
        text: textToSend,
      });
      queryClient.setQueryData(convQueryKey, updated);
      const lastMsg = updated.messages[updated.messages.length - 1];
      if (lastMsg?.citations && lastMsg.citations.length > 0) {
        setSelectedCitation(lastMsg.citations[0]);
      }
      setFailedMessage(null);
      if (!retryCandidate) {
        setComposerText("");
      }
      await queryClient.invalidateQueries({
        queryKey: ["conversations", session?.actor_id],
      });
    } catch (err) {
      if (err instanceof HttpApiError && err.status === 409) {
        setConflictMessage(
          `${err.message} Send your message below as a new submission.`
        );
        setFailedMessage(null);
      } else {
        const optimisticFail: ChatMessageRecord = retryCandidate ?? {
          id: `failed-${clientMessageId}`,
          conversation_id: conversation.id,
          sender_role: "shopper",
          text: textToSend,
          sent_at: new Date().toISOString(),
          client_message_id: clientMessageId,
          delivery_state: "failed",
        };
        setFailedMessage(optimisticFail);
        if (!retryCandidate) {
          setComposerText("");
        }
      }
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  };

  const handleReportOrderIssue = async (orderId: string) => {
    if (!conversation) return;
    const updated = await service.requestSupportDraft(conversation.id, {
      order_id: orderId,
      category: "missing parcel",
    });
    queryClient.setQueryData(convQueryKey, updated);
    await refreshQueries();
    timelineEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  const handleSaveDraft = async (draftId: string, version: number, summary: string) => {
    setDraftAction("saving");
    try {
      const updated = await service.updateDraft(draftId, { version, summary });
      queryClient.setQueryData(convQueryKey, updated);
      pushToast({ tone: "success", title: "Ticket summary updated" });
    } catch (err) {
      pushToast({
        tone: "error",
        title: "Could not save draft",
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setDraftAction(null);
    }
  };

  const handleCancelDraft = async (draftId: string, version: number) => {
    setDraftAction("cancelling");
    try {
      const updated = await service.updateDraft(draftId, { version, cancel: true });
      queryClient.setQueryData(convQueryKey, updated);
      pushToast({ tone: "info", title: "Draft cancelled" });
    } catch (err) {
      pushToast({
        tone: "error",
        title: "Could not cancel draft",
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setDraftAction(null);
    }
  };

  const handleConfirmDraft = async (
    draftId: string,
    version: number,
    idempotencyKey: string
  ) => {
    setDraftAction("confirming");
    try {
      const { conversation: updated, ticket } = await service.confirmDraft(draftId, {
        version,
        idempotency_key: idempotencyKey,
      });
      queryClient.setQueryData(convQueryKey, updated);
      await refreshQueries();
      pushToast({
        tone: "success",
        title: `Ticket ${ticket.id} created`,
        description: `Assigned to ${ticket.queue} support.`,
      });
    } catch (err) {
      pushToast({
        tone: "error",
        title: "Could not create ticket",
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setDraftAction(null);
    }
  };

  const handleFeedback = async (messageId: string, helpful: boolean | null) => {
    if (!conversation) return;
    const updated = await service.submitFeedback(conversation.id, messageId, { helpful });
    queryClient.setQueryData(convQueryKey, updated);
  };

  const handleSelectCitation = (citation: PolicyCitation) => {
    setSelectedCitation(citation);
    if (window.innerWidth < 1280) {
      setEvidenceDrawerOpen(true);
    }
  };

  const isWaitingOrHuman =
    conversation?.state === "WAITING_FOR_REP" || conversation?.state === "HUMAN_ACTIVE";
  const isResolved = conversation?.state === "RESOLVED";

  const modeBadge = isResolved
    ? { label: "Resolved", tone: "success" as const }
    : isWaitingOrHuman
      ? { label: "Support queue", tone: "waiting" as const }
      : { label: "Support Assistant", tone: "brand" as const };

  return (
    <ShopperShell
      modeLabel={modeBadge.label}
      modeTone={modeBadge.tone}
      contextTitle="Policy Evidence & Order"
      contextOpen={evidenceDrawerOpen}
      onContextOpenChange={setEvidenceDrawerOpen}
      contextPanel={
        <PolicyEvidencePanel citation={activeCitation} verifiedOrder={verifiedOrder} />
      }
      headerActions={
        activeCitation ? (
          <div className="hidden sm:block xl:hidden">
            <Button
              variant="secondary"
              leftIcon={<BookOpen size={15} />}
              onClick={() => setEvidenceDrawerOpen(true)}
            >
              Evidence
            </Button>
          </div>
        ) : undefined
      }
    >
      <div className="mx-auto flex max-w-[760px] flex-col gap-5 pb-4">
        {isLoading && (
          <div className="flex flex-col gap-4">
            <SkeletonCard />
            <SkeletonCard />
          </div>
        )}

        {isError && (
          <ErrorState
            title="Could not open this conversation"
            message={
              error instanceof Error ? error.message : "Conversation could not be loaded."
            }
            onRetry={() => void refetch()}
          />
        )}

        {conversation && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] pb-3">
              <div className="min-w-0">
                <h1 className="truncate text-[20px] leading-[28px] font-semibold text-[var(--ink)]">
                  {conversation.title}
                </h1>
                <p className="text-[13px] leading-[18px] text-[var(--muted)]">
                  {isWaitingOrHuman
                    ? "Connected to ShopNest support queue. Automated replies are paused."
                    : "ShopNest customer care conversation"}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {conversation.verified_order_id && (
                  <StatusBadge tone="brand">{conversation.verified_order_id}</StatusBadge>
                )}
                {service.isPrototypeMode && !conversation.draft && !isWaitingOrHuman && !isResolved && (
                  <Button
                    variant="secondary"
                    leftIcon={<Headphones size={15} />}
                    onClick={() =>
                      void handleReportOrderIssue(conversation.verified_order_id ?? "")
                    }
                  >
                    Talk to support
                  </Button>
                )}
              </div>
            </div>

            {service.isPersistenceOnlyMode && !isWaitingOrHuman && !isResolved && (
              <Notice tone="info" title="Live database persistence active">
                Your messages are stored in SQLite and preserved across refreshes. Automated policy
                and AI replies connect in Milestones 11 and 14.
              </Notice>
            )}

            {conflictMessage && (
              <Notice tone="waiting" title="Submission conflict">
                {conflictMessage}
              </Notice>
            )}

            {olderCursor && (
              <div className="flex justify-center">
                <Button
                  variant="secondary"
                  loading={loadingOlder}
                  loadingLabel="Loading older messages…"
                  onClick={() => void handleLoadOlder()}
                >
                  Load older messages
                </Button>
              </div>
            )}

            {displayedMessages.length === 0 ? (
              <Notice tone="info" title="New conversation started">
                Ask about an order reference (for example, <strong>ORD-1042</strong>) or any
                ShopNest delivery, return, or refund question.
              </Notice>
            ) : (
              <div className="flex flex-col gap-5" aria-live="polite">
                {displayedMessages.map((msg) => (
                  <ShopperChatMessage
                    key={msg.id}
                    message={msg}
                    disableOrderActions={
                      !service.isPrototypeMode ||
                      Boolean(conversation.draft || isWaitingOrHuman || isResolved)
                    }
                    onSelectCitation={handleSelectCitation}
                    onReportOrderIssue={(orderId) => void handleReportOrderIssue(orderId)}
                    onFeedback={(messageId, helpful) => void handleFeedback(messageId, helpful)}
                  />
                ))}

                {failedMessage && (
                  <ShopperChatMessage
                    message={failedMessage}
                    onSelectCitation={handleSelectCitation}
                    onReportOrderIssue={(orderId) => void handleReportOrderIssue(orderId)}
                    onFeedback={() => {}}
                    onRetryFailedMessage={(failed) => void handleSend(failed)}
                  />
                )}

                {sending && (
                  <div
                    role="status"
                    className="flex items-center gap-2.5 self-start rounded-[var(--radius-panel)] border border-[var(--line)] bg-[var(--panel)] px-4 py-2.5 text-[14px] text-[var(--muted)] shadow-[var(--shadow-panel)]"
                  >
                    <Spinner
                      size="sm"
                      label={service.isPersistenceOnlyMode ? "Saving message" : "Preparing reply"}
                    />
                    <span>
                      {service.isPersistenceOnlyMode
                        ? "Saving message…"
                        : "Checking your order and ShopNest policy…"}
                    </span>
                  </div>
                )}
              </div>
            )}

            {conversation.draft && (
              <TicketDraftCard
                draft={conversation.draft}
                saving={draftAction === "saving"}
                cancelling={draftAction === "cancelling"}
                confirming={draftAction === "confirming"}
                onSaveSummary={handleSaveDraft}
                onCancelDraft={handleCancelDraft}
                onConfirmDraft={handleConfirmDraft}
              />
            )}

            {conversation.ticket_id && (
              <Card className="border-[var(--success-border)] bg-[var(--success-bg)]/50">
                <CardBody className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-start gap-3">
                    <CheckCircle2
                      size={20}
                      className="mt-0.5 shrink-0 text-[var(--success-ink)]"
                      aria-hidden="true"
                    />
                    <div>
                      <p className="text-[16px] leading-[24px] font-semibold text-[var(--ink)]">
                        Support ticket {conversation.ticket_id} submitted
                      </p>
                      <p className="text-[14px] leading-[20px] text-[var(--muted)]">
                        Your message history is attached. Any updates you send here go directly to
                        the assigned support queue.
                      </p>
                    </div>
                  </div>
                  <Link
                    to="/tickets"
                    className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-[var(--radius-control)] border border-[var(--field)] bg-[var(--panel)] px-4 text-[14px] font-semibold text-[var(--ink)] hover:bg-[var(--canvas)]"
                  >
                    <Ticket size={16} aria-hidden="true" />
                    <span>View in My Tickets</span>
                  </Link>
                </CardBody>
              </Card>
            )}

            <div ref={timelineEndRef} />

            {showJumpToBottom && (
              <div className="flex justify-center">
                <Button
                  variant="secondary"
                  leftIcon={<ArrowDown size={15} />}
                  className="shadow-[var(--shadow-overlay)]"
                  onClick={() => {
                    timelineEndRef.current?.scrollIntoView({ behavior: "smooth" });
                    setShowJumpToBottom(false);
                  }}
                >
                  New messages
                </Button>
              </div>
            )}

            {isResolved ? (
              <Notice
                tone="success"
                title="This case has been resolved"
                action={
                  <div className="flex flex-wrap items-center gap-2">
                    {linkedTicket && service.submitTicketFeedback && (
                      <>
                        <Button
                          variant={
                            linkedTicket.resolution_feedback === "helpful"
                              ? "primary"
                              : "secondary"
                          }
                          aria-pressed={linkedTicket.resolution_feedback === "helpful"}
                          leftIcon={<ThumbsUp size={15} />}
                          onClick={async () => {
                            await service.submitTicketFeedback?.(
                              linkedTicket.id,
                              linkedTicket.resolution_feedback === "helpful" ? null : true
                            );
                            await refreshQueries();
                            await queryClient.invalidateQueries({
                              queryKey: ["ticket", session?.actor_id, linkedTicket.id],
                            });
                          }}
                        >
                          Helpful
                        </Button>
                        <Button
                          variant={
                            linkedTicket.resolution_feedback === "not_helpful"
                              ? "destructiveFilled"
                              : "secondary"
                          }
                          aria-pressed={linkedTicket.resolution_feedback === "not_helpful"}
                          leftIcon={<ThumbsDown size={15} />}
                          onClick={async () => {
                            await service.submitTicketFeedback?.(
                              linkedTicket.id,
                              linkedTicket.resolution_feedback === "not_helpful" ? null : false
                            );
                            await refreshQueries();
                            await queryClient.invalidateQueries({
                              queryKey: ["ticket", session?.actor_id, linkedTicket.id],
                            });
                          }}
                        >
                          Not helpful
                        </Button>
                      </>
                    )}
                    <Button variant="primary" onClick={() => navigate("/help")}>
                      Start new chat
                    </Button>
                  </div>
                }
              >
                Need help with a different question? Rate this resolution or start a fresh
                conversation anytime.
              </Notice>
            ) : (
              <div className="sticky bottom-3 z-10 bg-[var(--canvas)]/95 pt-2 backdrop-blur-[2px]">
                <ChatComposer
                  value={composerText}
                  onChange={setComposerText}
                  onSubmit={() => void handleSend()}
                  sending={sending}
                  handoffActive={isWaitingOrHuman}
                  placeholder={
                    isWaitingOrHuman
                      ? "Add a follow-up note for your support representative…"
                      : "Message ShopNest support…"
                  }
                />
              </div>
            )}
          </>
        )}
      </div>
    </ShopperShell>
  );
}
