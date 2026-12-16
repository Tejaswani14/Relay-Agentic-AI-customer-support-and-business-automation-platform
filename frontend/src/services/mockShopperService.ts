import { formatIstTimestamp } from "../utils/formatters";
import {
  FIXTURE_ACCOUNTS,
  FIXTURE_ORDERS,
  FIXTURE_POLICIES,
} from "./fixtures/shopperFixtures";
import { clone, mockSharedStore } from "./mockSharedStore";
import type { StaffTicketDetail } from "./staffService";
import type {
  ConfirmDraftInput,
  ConversationDetail,
  ConversationSummary,
  FeedbackInput,
  OrderDetails,
  PolicyCitation,
  SendMessageInput,
  SupportQueue,
  SupportService,
  TicketDraft,
  TicketRecord,
  UpdateDraftInput,
  UserSession,
} from "./supportService";

const delay = (ms = 180) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function inferQueueAndCategory(
  text: string,
  order: OrderDetails | null
): { queue: SupportQueue; category: string } {
  const lower = text.toLowerCase();
  if (
    lower.includes("missing") ||
    lower.includes("not received") ||
    lower.includes("didn't get") ||
    lower.includes("isn't here") ||
    lower.includes("delay") ||
    lower.includes("parcel") ||
    (order?.status === "DELIVERED" && !lower.includes("return") && !lower.includes("refund"))
  ) {
    return {
      queue: "Shipping",
      category:
        order?.status === "DELIVERED"
          ? "Delivered parcel not received"
          : "Delivery & shipping assistance",
    };
  }
  if (lower.includes("return") || lower.includes("exchange")) {
    return { queue: "Returns", category: "Return or exchange request" };
  }
  if (lower.includes("refund") || lower.includes("payment") || lower.includes("billing")) {
    return { queue: "Billing", category: "Payment or refund inquiry" };
  }
  return { queue: "General", category: "General customer support" };
}

class MockShopperService implements SupportService {
  readonly isPrototypeMode = true;

  setSimulateNextSendFailure(enabled: boolean): void {
    mockSharedStore.simulateNextSendFailure = enabled;
  }

  getSimulateNextSendFailure(): boolean {
    return mockSharedStore.simulateNextSendFailure;
  }

  async resetPrototype(): Promise<void> {
    await delay(100);
    const active = mockSharedStore.session;
    mockSharedStore.reset();
    mockSharedStore.session = active;
  }

  async getSession(): Promise<UserSession | null> {
    await delay(60);
    return mockSharedStore.session ? clone(mockSharedStore.session) : null;
  }

  async signIn(email: string, password: string): Promise<UserSession> {
    await delay(200);
    const normalized = email.trim().toLowerCase();
    const match = FIXTURE_ACCOUNTS.find(
      (account) =>
        account.session.email.toLowerCase() === normalized &&
        account.password === password
    );
    if (!match) {
      throw new Error("Email or password did not match our records.");
    }
    mockSharedStore.session = clone(match.session);
    return clone(mockSharedStore.session);
  }

  async signOut(): Promise<void> {
    await delay(80);
    mockSharedStore.session = null;
  }

  async listConversations(): Promise<ConversationSummary[]> {
    await delay(100);
    const user = mockSharedStore.requireSession();
    const map = mockSharedStore.getUserConvMap(user.actor_id);
    return Array.from(map.values())
      .filter((conv) => conv.messages.length > 0 || conv.draft !== null)
      .map(({ messages: _m, draft: _d, ...summary }) => clone(summary))
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  }

  async createConversation(): Promise<ConversationDetail> {
    await delay(100);
    const user = mockSharedStore.requireSession();
    const id = `conv-${++mockSharedStore.convSeq}`;
    const now = new Date().toISOString();
    const detail: ConversationDetail = {
      id,
      title: "New support conversation",
      state: "BOT_ACTIVE",
      verified_order_id: null,
      ticket_id: null,
      updated_at: now,
      messages: [],
      draft: null,
    };
    mockSharedStore.getUserConvMap(user.actor_id).set(id, detail);
    return clone(detail);
  }

  async getConversation(conversationId: string): Promise<ConversationDetail> {
    await delay(100);
    const user = mockSharedStore.requireSession();
    const conv = mockSharedStore.getUserConvMap(user.actor_id).get(conversationId);
    if (!conv) {
      throw new Error("Conversation not found.");
    }
    return clone(conv);
  }

  async getOrder(orderRef: string): Promise<OrderDetails | null> {
    await delay(100);
    const user = mockSharedStore.requireSession();
    const normalized = orderRef.trim().toUpperCase();
    const found = FIXTURE_ORDERS.find(
      (order) => order.order_id === normalized && order.customer_id === user.actor_id
    );
    return found ? clone(found) : null;
  }

  async sendMessage(
    conversationId: string,
    input: SendMessageInput
  ): Promise<ConversationDetail> {
    await delay(220);
    const user = mockSharedStore.requireSession();
    const conv = mockSharedStore.getUserConvMap(user.actor_id).get(conversationId);
    if (!conv) {
      throw new Error("Conversation not found.");
    }
    if (conv.state === "RESOLVED") {
      throw new Error("This conversation is resolved. Please start a new conversation.");
    }

    const trimmed = input.text.trim();
    if (!trimmed || trimmed.length > 2000) {
      throw new Error("Message must be between 1 and 2,000 characters.");
    }

    const existingMsg = conv.messages.find(
      (msg) => msg.client_message_id === input.client_message_id
    );
    if (existingMsg && existingMsg.delivery_state === "sent") {
      return clone(conv);
    }

    if (mockSharedStore.simulateNextSendFailure) {
      mockSharedStore.simulateNextSendFailure = false;
      throw new Error("Connection interrupted before your message reached ShopNest support.");
    }

    const now = new Date().toISOString();
    if (existingMsg) {
      existingMsg.delivery_state = "sent";
      existingMsg.sent_at = now;
    } else {
      conv.messages.push({
        id: `msg-${++mockSharedStore.msgSeq}`,
        conversation_id: conv.id,
        sender_role: "shopper",
        text: trimmed,
        sent_at: now,
        client_message_id: input.client_message_id,
        delivery_state: "sent",
      });
    }

    if (conv.title === "New support conversation") {
      conv.title = trimmed.length > 42 ? `${trimmed.slice(0, 42)}…` : trimmed;
    }
    conv.updated_at = now;

    // Human-owned conversations append shopper message to shared ticket without invoking AI.
    if (conv.state === "WAITING_FOR_REP" || conv.state === "HUMAN_ACTIVE") {
      if (conv.ticket_id) {
        const ticket = mockSharedStore.tickets.get(conv.ticket_id);
        if (ticket) {
          ticket.conversation_messages = clone(conv.messages);
          ticket.updated_at = now;
          ticket.unread_by_staff = true;
          ticket.last_message_preview = trimmed;
        }
      }
      return clone(conv);
    }

    const replyTime = new Date(Date.now() + 200).toISOString();
    const lower = trimmed.toLowerCase();
    const refMatch = trimmed.match(/ORD-\d+/i);

    if (
      lower.includes("get me a person") ||
      lower.includes("talk to support") ||
      lower.includes("human") ||
      lower.includes("representative") ||
      lower.includes("agent") ||
      lower.includes("contact support")
    ) {
      return this.buildDraftTurn(conv, user.actor_id, trimmed, replyTime);
    }

    if (refMatch) {
      const requestedRef = refMatch[0].toUpperCase();
      const order = FIXTURE_ORDERS.find(
        (item) => item.order_id === requestedRef && item.customer_id === user.actor_id
      );

      if (!order) {
        conv.messages.push({
          id: `msg-${++mockSharedStore.msgSeq}`,
          conversation_id: conv.id,
          sender_role: "assistant",
          text: "We could not find an order matching that reference in your account. Please double-check the order number from your ShopNest order confirmation.",
          sent_at: replyTime,
          client_message_id: `bot-${mockSharedStore.msgSeq}`,
          delivery_state: "sent",
        });
        conv.updated_at = replyTime;
        return clone(conv);
      }

      conv.verified_order_id = order.order_id;
      const isMissingReport =
        lower.includes("not received") ||
        lower.includes("didn't get") ||
        lower.includes("did not get") ||
        lower.includes("missing") ||
        lower.includes("isn't here");

      if (order.status === "DELIVERED" && isMissingReport) {
        conv.messages.push({
          id: `msg-${++mockSharedStore.msgSeq}`,
          conversation_id: conv.id,
          sender_role: "assistant",
          text: `Your order ${order.order_id} (${order.product_name}) was marked delivered on ${formatIstTimestamp(
            order.delivered_at ?? order.updated_at
          )}. Please check around your delivery spot and ask anyone in your household if they collected it. If it still hasn't arrived, you can open a support ticket below.`,
          sent_at: replyTime,
          client_message_id: `bot-${mockSharedStore.msgSeq}`,
          delivery_state: "sent",
          order_card: clone(order),
          citations: [FIXTURE_POLICIES.delivery_3],
        });
      } else if (order.status === "DELIVERED") {
        conv.messages.push({
          id: `msg-${++mockSharedStore.msgSeq}`,
          conversation_id: conv.id,
          sender_role: "assistant",
          text: `Order ${order.order_id} (${order.product_name}) was marked delivered on ${formatIstTimestamp(
            order.delivered_at ?? order.updated_at
          )}.`,
          sent_at: replyTime,
          client_message_id: `bot-${mockSharedStore.msgSeq}`,
          delivery_state: "sent",
          order_card: clone(order),
        });
      } else {
        const etaLine = order.eta
          ? ` Estimated delivery is ${formatIstTimestamp(order.eta)}.`
          : "";
        conv.messages.push({
          id: `msg-${++mockSharedStore.msgSeq}`,
          conversation_id: conv.id,
          sender_role: "assistant",
          text: `Order ${order.order_id} (${order.product_name}) is currently ${order.status
            .replace("_", " ")
            .toLowerCase()}, last updated ${formatIstTimestamp(order.updated_at)}.${etaLine}`,
          sent_at: replyTime,
          client_message_id: `bot-${mockSharedStore.msgSeq}`,
          delivery_state: "sent",
          order_card: clone(order),
        });
      }
      conv.updated_at = replyTime;
      return clone(conv);
    }

    if (
      lower.includes("not received") ||
      lower.includes("isn't here") ||
      lower.includes("isnt here") ||
      lower.includes("didn't get") ||
      lower.includes("did not receive") ||
      lower.includes("missing") ||
      lower.includes("not here")
    ) {
      const rememberedOrder = conv.verified_order_id
        ? FIXTURE_ORDERS.find(
            (o) => o.order_id === conv.verified_order_id && o.customer_id === user.actor_id
          ) ?? null
        : null;

      const prefix = rememberedOrder
        ? `Order ${rememberedOrder.order_id} (${rememberedOrder.product_name}) shows as delivered on ${formatIstTimestamp(
            rememberedOrder.delivered_at ?? rememberedOrder.updated_at
          )}. `
        : "";

      conv.messages.push({
        id: `msg-${++mockSharedStore.msgSeq}`,
        conversation_id: conv.id,
        sender_role: "assistant",
        text: `${prefix}Please check around your delivery spot and ask anyone in your household if they collected it. If the parcel is still missing, select Report an issue or ask to talk to support.`,
        sent_at: replyTime,
        client_message_id: `bot-${mockSharedStore.msgSeq}`,
        delivery_state: "sent",
        order_card: rememberedOrder ? clone(rememberedOrder) : null,
        citations: [FIXTURE_POLICIES.delivery_3],
      });
      conv.updated_at = replyTime;
      return clone(conv);
    }

    if (lower.includes("return") || lower.includes("exchange")) {
      conv.messages.push({
        id: `msg-${++mockSharedStore.msgSeq}`,
        conversation_id: conv.id,
        sender_role: "assistant",
        text: "Eligible unused items in original packaging can be returned or exchanged within 7 calendar days of the recorded delivery date. Final-sale items are excluded from ordinary returns.",
        sent_at: replyTime,
        client_message_id: `bot-${mockSharedStore.msgSeq}`,
        delivery_state: "sent",
        citations: [FIXTURE_POLICIES.returns_1],
      });
      conv.updated_at = replyTime;
      return clone(conv);
    }

    if (lower.includes("refund")) {
      conv.messages.push({
        id: `msg-${++mockSharedStore.msgSeq}`,
        conversation_id: conv.id,
        sender_role: "assistant",
        text: "Refund processing begins after a returned item passes inspection and is approved. Standard refunds take 5 to 7 business days (Monday to Friday) to credit back to your original payment method.",
        sent_at: replyTime,
        client_message_id: `bot-${mockSharedStore.msgSeq}`,
        delivery_state: "sent",
        citations: [FIXTURE_POLICIES.refunds_1],
      });
      conv.updated_at = replyTime;
      return clone(conv);
    }

    if (lower.includes("track") || lower.includes("order") || lower.includes("where is")) {
      conv.messages.push({
        id: `msg-${++mockSharedStore.msgSeq}`,
        conversation_id: conv.id,
        sender_role: "assistant",
        text: "Please share your order reference (for example, ORD-1042) and I will check the latest recorded status for your account.",
        sent_at: replyTime,
        client_message_id: `bot-${mockSharedStore.msgSeq}`,
        delivery_state: "sent",
        citations: [FIXTURE_POLICIES.delivery_1],
      });
      conv.updated_at = replyTime;
      return clone(conv);
    }

    conv.messages.push({
      id: `msg-${++mockSharedStore.msgSeq}`,
      conversation_id: conv.id,
      sender_role: "assistant",
      text: "I can help track an order by reference (such as ORD-1042), share ShopNest return or refund policies, or prepare a support ticket for a representative.",
      sent_at: replyTime,
      client_message_id: `bot-${mockSharedStore.msgSeq}`,
      delivery_state: "sent",
    });
    conv.updated_at = replyTime;
    return clone(conv);
  }

  private extractIntakeAnalysis(conv: ConversationDetail, extraText = "") {
    const shopperMsgs = conv.messages
      .filter((m) => m.sender_role === "shopper")
      .map((m) => m.text.trim())
      .filter(Boolean);
    const allShopperText = extraText && !extraText.toLowerCase().includes("talk to support")
      ? [...shopperMsgs, extraText.trim()]
      : shopperMsgs;
    const combinedLower = allShopperText.join(" ").toLowerCase();

    const negatedPattern =
      /\b(not checked|haven't checked|have not checked|didn't check|did not check|not asked|haven't asked|have not asked|didn't ask|did not ask)\b/i;

    const confirmedLocationCheck =
      !negatedPattern.test(combinedLower) &&
      /\b(checked|looked|verified|inspected)\b[^.!?\n]*\b(spot|location|door|porch|gate|security|mail|lobby|building|reception|around)\b/i.test(
        combinedLower
      );

    const confirmedHouseholdCheck =
      !negatedPattern.test(combinedLower) &&
      /\b(asked|checked with|confirmed with)\b[^.!?\n]*\b(household|family|roommate|neighbour|neighbor|spouse|parents|anyone|others)\b/i.test(
        combinedLower
      );

    const assistantRecommendedDeliveryCheck = conv.messages.some(
      (m) => m.sender_role === "assistant" && m.citations?.some((c) => c.id === "dh-3")
    );

    const latestStatement =
      allShopperText.length > 0
        ? allShopperText[allShopperText.length - 1]
        : "Shopper requested to speak with a support representative.";

    return {
      latestStatement,
      confirmedLocationCheck,
      confirmedHouseholdCheck,
      assistantRecommendedDeliveryCheck,
    };
  }

  private buildDraftTurn(
    conv: ConversationDetail,
    actorId: string,
    triggerText: string,
    timestamp: string
  ): ConversationDetail {
    const order = conv.verified_order_id
      ? FIXTURE_ORDERS.find(
          (item) => item.order_id === conv.verified_order_id && item.customer_id === actorId
        ) ?? null
      : null;

    const historyText = conv.messages.map((m) => m.text).join(" ") + " " + triggerText;
    const { queue, category } = inferQueueAndCategory(historyText, order);
    const intake = this.extractIntakeAnalysis(conv, triggerText);

    const verifiedFactLine = order
      ? order.status === "DELIVERED"
        ? `Order ${order.order_id} (${order.product_name}) is recorded DELIVERED as of ${formatIstTimestamp(
            order.delivered_at ?? order.updated_at
          )}; physical receipt by customer is not confirmed by the scan.`
        : `Order ${order.order_id} (${order.product_name}) is recorded ${order.status.replace(
            "_",
            " "
          )} as of ${formatIstTimestamp(order.updated_at)}${
            order.eta ? ` (ETA ${formatIstTimestamp(order.eta)})` : " (no ETA recorded)"
          }.`
      : "No verified order linked yet.";

    const recommendationsLine = intake.assistantRecommendedDeliveryCheck
      ? "Advised checking the delivery location and asking household members (Delivery Help §3)."
      : order
        ? `Provided recorded status for ${order.order_id}; offered representative handoff.`
        : "Offered representative handoff.";

    const confirmedActions: string[] = [];
    if (intake.confirmedLocationCheck) {
      confirmedActions.push("Customer explicitly reported checking the delivery location.");
    }
    if (intake.confirmedHouseholdCheck) {
      confirmedActions.push("Customer explicitly reported asking household members.");
    }
    const confirmedActionsLine =
      confirmedActions.length > 0
        ? confirmedActions.join(" ")
        : "None explicitly confirmed by customer.";

    const unknowns: string[] = [];
    if (order?.status === "DELIVERED") {
      if (!intake.confirmedLocationCheck) {
        unknowns.push("whether the delivery location was checked");
      }
      if (!intake.confirmedHouseholdCheck) {
        unknowns.push("whether household members collected the parcel");
      }
      unknowns.push("physical parcel whereabouts");
    } else if (!order) {
      unknowns.push("associated order reference (if applicable)");
    } else {
      unknowns.push("exact courier handoff details beyond the latest recorded scan");
    }
    const unknownLine = unknowns.length > 0 ? `${unknowns.join("; ")}.` : "None identified.";

    const summary = [
      `Verified database facts: ${verifiedFactLine}`,
      `Customer statements: "${intake.latestStatement}"`,
      `Assistant recommendations: ${recommendationsLine}`,
      `Confirmed completed actions: ${confirmedActionsLine}`,
      `Unknown information: ${unknownLine}`,
    ].join("\n");

    const draft: TicketDraft = {
      id: `draft-${++mockSharedStore.draftSeq}`,
      conversation_id: conv.id,
      version: 1,
      category,
      queue,
      order_id: order?.order_id ?? null,
      summary,
      expires_at: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
      status: "PENDING",
    };

    conv.draft = draft;
    conv.state = "DRAFT_PENDING";
    conv.updated_at = timestamp;
    conv.messages.push({
      id: `msg-${++mockSharedStore.msgSeq}`,
      conversation_id: conv.id,
      sender_role: "assistant",
      text: "I've prepared a support request for you below. Feel free to edit the summary, then confirm when you're ready to send it to our team.",
      sent_at: timestamp,
      client_message_id: `bot-${mockSharedStore.msgSeq}`,
      delivery_state: "sent",
      citations:
        order?.status === "DELIVERED" ? [FIXTURE_POLICIES.delivery_3] : undefined,
    });
    return clone(conv);
  }

  async requestSupportDraft(
    conversationId: string,
    options?: { order_id?: string | null; category?: string }
  ): Promise<ConversationDetail> {
    await delay(140);
    const user = mockSharedStore.requireSession();
    const conv = mockSharedStore.getUserConvMap(user.actor_id).get(conversationId);
    if (!conv) {
      throw new Error("Conversation not found.");
    }
    if (options?.order_id) {
      const owned = FIXTURE_ORDERS.find(
        (o) => o.order_id === options.order_id && o.customer_id === user.actor_id
      );
      if (owned) {
        conv.verified_order_id = owned.order_id;
      }
    }
    return this.buildDraftTurn(
      conv,
      user.actor_id,
      options?.category ?? "talk to support",
      new Date().toISOString()
    );
  }

  async updateDraft(draftId: string, input: UpdateDraftInput): Promise<ConversationDetail> {
    await delay(120);
    const user = mockSharedStore.requireSession();
    const conv = Array.from(mockSharedStore.getUserConvMap(user.actor_id).values()).find(
      (c) => c.draft?.id === draftId
    );
    if (!conv || !conv.draft) {
      throw new Error("Ticket draft was not found.");
    }
    if (conv.draft.version !== input.version) {
      throw new Error("This draft changed. Please refresh before saving.");
    }

    const now = new Date().toISOString();
    if (input.cancel) {
      conv.draft = null;
      conv.state = "BOT_ACTIVE";
      conv.updated_at = now;
      conv.messages.push({
        id: `msg-${++mockSharedStore.msgSeq}`,
        conversation_id: conv.id,
        sender_role: "assistant",
        text: "Draft cancelled. No support ticket was created. Let me know if you would like to try another check or start a new request.",
        sent_at: now,
        client_message_id: `bot-${mockSharedStore.msgSeq}`,
        delivery_state: "sent",
      });
      return clone(conv);
    }

    if (input.summary !== undefined) {
      const trimmed = input.summary.trim();
      if (!trimmed) {
        throw new Error("Issue summary cannot be empty.");
      }
      conv.draft.summary = trimmed;
      conv.draft.version += 1;
      conv.updated_at = now;
    }
    return clone(conv);
  }

  async confirmDraft(
    draftId: string,
    input: ConfirmDraftInput
  ): Promise<{ conversation: ConversationDetail; ticket: TicketRecord }> {
    await delay(200);
    const user = mockSharedStore.requireSession();

    const replayKey = `${user.actor_id}:${draftId}:${input.idempotency_key}`;
    const existingReplayId = mockSharedStore.replayTickets.get(replayKey);
    if (existingReplayId) {
      const existing = mockSharedStore.tickets.get(existingReplayId)!;
      const conv = mockSharedStore.getUserConvMap(user.actor_id).get(existing.conversation_id)!;
      return {
        conversation: clone(conv),
        ticket: mockSharedStore.toShopperTicket(existing),
      };
    }

    const conv = Array.from(mockSharedStore.getUserConvMap(user.actor_id).values()).find(
      (c) => c.draft?.id === draftId
    );
    if (!conv || !conv.draft) {
      const existingTicket = Array.from(mockSharedStore.tickets.values()).find(
        (t) =>
          t.customer_id === user.actor_id &&
          t.events.some((e) => e.id === `confirm-${draftId}`)
      );
      if (existingTicket) {
        const linkedConv = mockSharedStore
          .getUserConvMap(user.actor_id)
          .get(existingTicket.conversation_id)!;
        return {
          conversation: clone(linkedConv),
          ticket: mockSharedStore.toShopperTicket(existingTicket),
        };
      }
      throw new Error("Draft not found or already cancelled.");
    }

    if (conv.draft.version !== input.version) {
      throw new Error("Draft version changed. Please save your edits and try again.");
    }
    if (new Date(conv.draft.expires_at).getTime() < Date.now()) {
      conv.draft.status = "EXPIRED";
      throw new Error("This draft expired after 15 minutes. Please request a fresh draft.");
    }

    const now = new Date().toISOString();
    const order = conv.draft.order_id
      ? FIXTURE_ORDERS.find(
          (o) => o.order_id === conv.draft!.order_id && o.customer_id === user.actor_id
        ) ?? null
      : null;

    const ticketId = `TCK-${mockSharedStore.ticketSeq++}`;
    const draftSnapshot = conv.draft;
    conv.draft = null;
    conv.state = "WAITING_FOR_REP";
    conv.ticket_id = ticketId;
    conv.updated_at = now;

    conv.messages.push({
      id: `msg-${++mockSharedStore.msgSeq}`,
      conversation_id: conv.id,
      sender_role: "assistant",
      sender_label: "Support queue",
      text: `Your support request ${ticketId} is now with our ${draftSnapshot.queue} team. Any follow-up messages you send here will go straight to them.`,
      sent_at: now,
      client_message_id: `bot-${mockSharedStore.msgSeq}`,
      delivery_state: "sent",
    });

    const policyMap = new Map<string, PolicyCitation>();
    for (const msg of conv.messages) {
      for (const c of msg.citations ?? []) {
        policyMap.set(c.id, clone(c));
      }
    }

    const intake = this.extractIntakeAnalysis(conv);
    const stepsAttempted: string[] = [];
    if (order) {
      stepsAttempted.push(
        `Verified database fact: Order ${order.order_id} (${order.product_name}) is ${order.status}.`
      );
    }
    if (policyMap.has("dh-3")) {
      stepsAttempted.push(
        "Assistant recommendation given: Delivery Help §3 (check delivery location & ask household members)."
      );
    }
    if (intake.confirmedLocationCheck) {
      stepsAttempted.push("Customer-confirmed action: Stated delivery location was checked.");
    }
    if (intake.confirmedHouseholdCheck) {
      stepsAttempted.push("Customer-confirmed action: Stated household members were asked.");
    }
    if (
      policyMap.has("dh-3") &&
      !intake.confirmedLocationCheck &&
      !intake.confirmedHouseholdCheck
    ) {
      stepsAttempted.push(
        "Unknown / unconfirmed: Customer has not confirmed checking delivery location or household members."
      );
    }

    const lastShopperMsg =
      [...conv.messages].reverse().find((m) => m.sender_role === "shopper")?.text ??
      draftSnapshot.summary;

    const ticketDetail: StaffTicketDetail = {
      id: ticketId,
      version: 1,
      conversation_id: conv.id,
      customer_id: user.actor_id,
      customer_display_name: user.display_name,
      order_id: draftSnapshot.order_id,
      product_name: order?.product_name ?? null,
      order_details: order ? clone(order) : null,
      category: draftSnapshot.category,
      queue: draftSnapshot.queue,
      status: "OPEN",
      assignee_id: null,
      assignee_name: null,
      summary: draftSnapshot.summary,
      steps_attempted: stepsAttempted,
      policy_references: Array.from(policyMap.values()),
      created_at: now,
      updated_at: now,
      resolved_at: null,
      resolution_feedback: null,
      unread_by_staff: true,
      last_message_preview: lastShopperMsg,
      internal_notes: [],
      events: [
        {
          id: `confirm-${draftId}`,
          ticket_id: ticketId,
          actor_role: "shopper",
          actor_name: user.display_name,
          action: "CREATED",
          text: `Case submitted to ${draftSnapshot.queue} queue.`,
          created_at: now,
        },
      ],
      conversation_messages: clone(conv.messages),
    };

    mockSharedStore.tickets.set(ticketId, ticketDetail);
    mockSharedStore.replayTickets.set(replayKey, ticketId);

    return {
      conversation: clone(conv),
      ticket: mockSharedStore.toShopperTicket(ticketDetail),
    };
  }

  async submitFeedback(
    conversationId: string,
    messageId: string,
    input: FeedbackInput
  ): Promise<ConversationDetail> {
    await delay(80);
    const user = mockSharedStore.requireSession();
    const conv = mockSharedStore.getUserConvMap(user.actor_id).get(conversationId);
    if (!conv) {
      throw new Error("Conversation not found.");
    }
    const msg = conv.messages.find((item) => item.id === messageId);
    if (msg) {
      msg.feedback =
        input.helpful === null ? null : input.helpful ? "helpful" : "not_helpful";
      if (conv.ticket_id) {
        const ticket = mockSharedStore.tickets.get(conv.ticket_id);
        if (ticket) {
          ticket.conversation_messages = clone(conv.messages);
        }
      }
    }
    return clone(conv);
  }

  async submitTicketFeedback(
    ticketId: string,
    helpful: boolean | null
  ): Promise<TicketRecord> {
    await delay(80);
    const user = mockSharedStore.requireSession();
    const ticket = mockSharedStore.tickets.get(ticketId);
    if (!ticket || ticket.customer_id !== user.actor_id) {
      throw new Error("Ticket not found.");
    }
    if (ticket.status !== "RESOLVED") {
      throw new Error("Case feedback is available once the ticket is resolved.");
    }
    ticket.resolution_feedback =
      helpful === null ? null : helpful ? "helpful" : "not_helpful";
    return mockSharedStore.toShopperTicket(ticket);
  }

  async listTickets(filters?: { status?: string; search?: string }): Promise<TicketRecord[]> {
    await delay(100);
    const user = mockSharedStore.requireSession();
    const statusFilter = filters?.status ?? "ALL";
    const search = filters?.search?.trim().toLowerCase() ?? "";

    return Array.from(mockSharedStore.tickets.values())
      .filter((t) => t.customer_id === user.actor_id)
      .filter((ticket) => {
        const matchesStatus = statusFilter === "ALL" || ticket.status === statusFilter;
        const matchesSearch =
          !search ||
          ticket.id.toLowerCase().includes(search) ||
          ticket.category.toLowerCase().includes(search) ||
          ticket.queue.toLowerCase().includes(search) ||
          (ticket.order_id?.toLowerCase().includes(search) ?? false);
        return matchesStatus && matchesSearch;
      })
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
      .map((t) => mockSharedStore.toShopperTicket(t));
  }

  async getTicket(ticketId: string): Promise<TicketRecord> {
    await delay(100);
    const user = mockSharedStore.requireSession();
    const ticket = mockSharedStore.tickets.get(ticketId);
    if (!ticket || ticket.customer_id !== user.actor_id) {
      throw new Error("Ticket not found.");
    }
    return mockSharedStore.toShopperTicket(ticket);
  }
}

export const mockShopperService = new MockShopperService();
