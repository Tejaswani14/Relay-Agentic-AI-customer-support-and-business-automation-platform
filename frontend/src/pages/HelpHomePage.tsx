import { useRef, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Headphones, PackageSearch, Receipt, RotateCcw } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { OrderTrackingCard } from "../components/shopper/OrderTrackingCard";
import { ShopperShell } from "../components/shopper/ShopperShell";
import {
  Button,
  Card,
  CardBody,
  ChatComposer,
  ErrorState,
  Notice,
  TextInput,
} from "../components/ui";
import { HttpApiError } from "../services/httpClient";
import { useSupportApp } from "../services/ServiceContext";
import type { OrderDetails } from "../services/supportService";

const QUICK_ACTIONS = [
  {
    id: "track",
    title: "Track my order",
    description: "Check recorded delivery status and updates for an order.",
    prompt: "I would like to track my order.",
    icon: PackageSearch,
    isHandoff: false,
  },
  {
    id: "returns",
    title: "Return or exchange",
    description: "Review our 7-day return and exchange eligibility rules.",
    prompt: "What is the ShopNest return or exchange policy?",
    icon: RotateCcw,
    isHandoff: false,
  },
  {
    id: "refund",
    title: "Refund status",
    description: "Learn when refunds start and how long processing takes.",
    prompt: "How long do refunds take after approval?",
    icon: Receipt,
    isHandoff: false,
  },
  {
    id: "support",
    title: "Talk to support",
    description: "Prepare a support ticket for a ShopNest representative.",
    prompt: "Talk to support",
    icon: Headphones,
    isHandoff: true,
  },
] as const;

export function HelpHomePage() {
  const { service, session } = useSupportApp();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [draftText, setDraftText] = useState("");
  const [sending, setSending] = useState(false);
  const [pendingConvId, setPendingConvId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [liveNotice, setLiveNotice] = useState<string | null>(null);

  const sendingRef = useRef(false);
  const pendingCreateKeyRef = useRef(crypto.randomUUID());
  const pendingMessageRef = useRef<{ text: string; clientMessageId: string } | null>(null);
  const lastAttemptRef = useRef<{ text: string; isHandoff: boolean }>({ text: "", isHandoff: false });
  const orderInputRef = useRef<HTMLInputElement | null>(null);
  const orderResultRef = useRef<HTMLDivElement | null>(null);

  const [orderLookupOpen, setOrderLookupOpen] = useState(!service.isPrototypeMode);
  const [orderRefInput, setOrderRefInput] = useState("");
  const [orderRefError, setOrderRefError] = useState<string | undefined>(undefined);
  const [orderLoading, setOrderLoading] = useState(false);
  const [trackedOrder, setTrackedOrder] = useState<OrderDetails | null>(null);
  const [orderNotFoundRef, setOrderNotFoundRef] = useState<string | null>(null);
  const [orderFetchError, setOrderFetchError] = useState<string | null>(null);

  const firstName = session?.display_name.split(" ")[0] ?? "there";

  const lookupOrder = async (refRaw: string) => {
    const trimmed = refRaw.trim().toUpperCase();
    if (!trimmed) {
      setOrderRefError("Enter an order reference, such as ORD-1042.");
      return;
    }
    setOrderRefError(undefined);
    setOrderLoading(true);
    setTrackedOrder(null);
    setOrderNotFoundRef(null);
    setOrderFetchError(null);

    try {
      const found = await service.getOrder(trimmed);
      if (!found) {
        setOrderNotFoundRef(trimmed);
      } else {
        setTrackedOrder(found);
        setTimeout(() => {
          orderResultRef.current?.scrollIntoView?.({ behavior: "smooth", block: "nearest" });
        }, 0);
      }
    } catch (err) {
      setOrderFetchError(
        err instanceof Error
          ? err.message
          : "Unable to check that order right now. Please try again."
      );
    } finally {
      setOrderLoading(false);
    }
  };

  const handleOrderLookupSubmit = (event: FormEvent) => {
    event.preventDefault();
    void lookupOrder(orderRefInput);
  };

  const startAndSend = async (text: string, isHandoff = false) => {
    const trimmed = text.trim();
    if (!trimmed || sendingRef.current) return;

    sendingRef.current = true;
    setSending(true);
    setErrorMessage(null);
    setLiveNotice(null);
    lastAttemptRef.current = { text: trimmed, isHandoff };
    let convId = pendingConvId;

    if (!pendingMessageRef.current || pendingMessageRef.current.text !== trimmed) {
      pendingMessageRef.current = {
        text: trimmed,
        clientMessageId: crypto.randomUUID(),
      };
    }

    try {
      if (!convId) {
        const created = await service.createConversation(pendingCreateKeyRef.current);
        convId = created.id;
        setPendingConvId(convId);
      }

      const updatedConv = isHandoff
        ? await service.requestSupportDraft(convId, { category: "Talk to support" })
        : await service.sendMessage(convId, {
            client_message_id: pendingMessageRef.current.clientMessageId,
            text: trimmed,
          });

      setDraftText("");
      setPendingConvId(null);
      pendingCreateKeyRef.current = crypto.randomUUID();
      pendingMessageRef.current = null;
      queryClient.setQueryData(["conversation", session?.actor_id, convId], updatedConv);
      await queryClient.invalidateQueries({ queryKey: ["conversations", session?.actor_id] });
      navigate(`/help/${convId}`);
    } catch (err) {
      if (err instanceof HttpApiError && err.status === 404) {
        setPendingConvId(null);
        pendingCreateKeyRef.current = crypto.randomUUID();
      }
      setErrorMessage(
        err instanceof Error ? err.message : "Could not send your message. Please try again."
      );
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  };

  const handleQuickAction = (item: (typeof QUICK_ACTIONS)[number]) => {
    if (!service.isPrototypeMode) {
      if (item.id === "track") {
        setOrderLookupOpen(true);
        setTimeout(() => orderInputRef.current?.focus(), 0);
        return;
      }
      if (item.isHandoff) {
        setLiveNotice(
          "Support ticket creation and human handoff will connect in Milestone 12. You can track orders above or save a message below in SQLite."
        );
        return;
      }
      setLiveNotice(
        "Automated policy replies connect in Milestones 11 and 14. Your message below will still be saved to your conversation history."
      );
      setDraftText(item.prompt);
      return;
    }

    void startAndSend(item.prompt, item.isHandoff);
  };

  return (
    <ShopperShell>
      <div className="mx-auto flex min-h-[calc(100vh-140px)] max-w-[760px] flex-col justify-between gap-6">
        <div className="flex flex-col gap-6 pt-4">
          <section aria-labelledby="welcome-heading">
            <h1
              id="welcome-heading"
              className="text-[28px] leading-[36px] font-semibold tracking-tight text-[var(--ink)]"
            >
              Welcome back, {firstName}
            </h1>
            <p className="mt-1.5 text-[16px] leading-[24px] text-[var(--muted)]">
              Ask about an order, check ShopNest return and refund policies, or start a support
              request.
            </p>
          </section>

          {liveNotice && (
            <Notice tone="info" title="Support assistant preview status">
              {liveNotice}
            </Notice>
          )}

          {errorMessage && (
            <ErrorState
              title="Message could not be sent"
              message={errorMessage}
              onRetry={() =>
                void startAndSend(
                  lastAttemptRef.current.text || draftText,
                  lastAttemptRef.current.isHandoff
                )
              }
            />
          )}

          <section aria-label="Quick support topics">
            <h2 className="mb-3 text-[14px] leading-[20px] font-semibold text-[var(--muted)]">
              How can we help today?
            </h2>
            <div className="grid gap-3 sm:grid-cols-2">
              {QUICK_ACTIONS.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    disabled={sending}
                    onClick={() => handleQuickAction(item)}
                    className="group flex min-h-[88px] flex-col justify-between rounded-[var(--radius-panel)] border border-[var(--line)] bg-[var(--panel)] p-4 text-left shadow-[var(--shadow-panel)] transition-colors hover:border-[var(--action)] hover:bg-[var(--tint)]/25 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-[var(--tint)] text-[var(--pressed)]">
                        <Icon size={18} aria-hidden="true" />
                      </div>
                      <ArrowRight
                        size={16}
                        className="mt-1 shrink-0 text-[var(--muted)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--action)]"
                        aria-hidden="true"
                      />
                    </div>
                    <div className="mt-3">
                      <p className="text-[16px] leading-[24px] font-semibold text-[var(--ink)]">
                        {item.title}
                      </p>
                      <p className="mt-0.5 text-[13px] leading-[18px] text-[var(--muted)]">
                        {item.description}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {!service.isPrototypeMode && orderLookupOpen && (
            <section aria-labelledby="order-lookup-heading">
              <Card>
                <CardBody className="flex flex-col gap-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h2
                        id="order-lookup-heading"
                        className="text-[18px] leading-[26px] font-semibold text-[var(--ink)]"
                      >
                        Track an order
                      </h2>
                      <p className="mt-0.5 text-[14px] leading-[20px] text-[var(--muted)]">
                        Look up verified order items, payment status, and delivery timestamps from
                        your account.
                      </p>
                    </div>
                  </div>

                  <form
                    onSubmit={handleOrderLookupSubmit}
                    noValidate
                    className="flex flex-col gap-3 sm:flex-row sm:items-start"
                  >
                    <div className="min-w-0 flex-1">
                      <TextInput
                        ref={orderInputRef}
                        label="Order reference"
                        value={orderRefInput}
                        onChange={(e) => {
                          setOrderRefInput(e.target.value);
                          if (orderRefError) setOrderRefError(undefined);
                        }}
                        error={orderRefError}
                        placeholder="e.g. ORD-1042"
                      />
                    </div>
                    <div className="sm:pt-[26px]">
                      <Button
                        type="submit"
                        variant="primary"
                        loading={orderLoading}
                        loadingLabel="Checking…"
                      >
                        Check order
                      </Button>
                    </div>
                  </form>

                  {orderFetchError && (
                    <ErrorState
                      title="Order lookup unavailable"
                      message={orderFetchError}
                      onRetry={() => void lookupOrder(orderRefInput)}
                    />
                  )}

                  {orderNotFoundRef && (
                    <Notice tone="waiting" title="Order not found">
                      We could not find an order matching{" "}
                      <span className="font-mono font-semibold">{orderNotFoundRef}</span> for this
                      account. Check the reference and try again.
                    </Notice>
                  )}

                  {trackedOrder && (
                    <div ref={orderResultRef} className="pb-2">
                      <OrderTrackingCard order={trackedOrder} />
                    </div>
                  )}
                </CardBody>
              </Card>
            </section>
          )}
        </div>

        <div className="sticky bottom-3 z-10 bg-[var(--canvas)]/95 pt-2 backdrop-blur-[2px]">
          <ChatComposer
            value={draftText}
            onChange={setDraftText}
            onSubmit={() => void startAndSend(draftText)}
            sending={sending}
            placeholder="Ask about an order (e.g. Where is ORD-1042?) or policy…"
          />
        </div>
      </div>
    </ShopperShell>
  );
}
