import {
  FIXTURE_ACCOUNTS,
  FIXTURE_ORDERS,
  FIXTURE_POLICIES,
} from "./fixtures/shopperFixtures";
import type { StaffTicketDetail } from "./staffService";
import type {
  ConversationDetail,
  TicketRecord,
  UserSession,
} from "./supportService";

export function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/**
 * Shared in-memory development store used by both mockShopperService and mockStaffService
 * so switching roles within the same browser session preserves all tickets, replies, and states.
 */
class MockSharedStore {
  session: UserSession | null = null;
  conversationsByUser = new Map<string, Map<string, ConversationDetail>>();
  tickets = new Map<string, StaffTicketDetail>();
  replayTickets = new Map<string, string>();
  replayReplies = new Set<string>();

  simulateNextSendFailure = false;
  simulateStaleClaim = false;
  simulateNextReplyFailure = false;

  convSeq = 100;
  ticketSeq = 1001;
  msgSeq = 500;
  draftSeq = 300;
  eventSeq = 800;

  constructor() {
    this.reset();
  }

  reset(): void {
    this.conversationsByUser.clear();
    this.tickets.clear();
    this.replayTickets.clear();
    this.replayReplies.clear();
    this.simulateNextSendFailure = false;
    this.simulateStaleClaim = false;
    this.simulateNextReplyFailure = false;

    this.convSeq = 100;
    this.ticketSeq = 1001;
    this.msgSeq = 500;
    this.draftSeq = 300;
    this.eventSeq = 800;

    for (const acc of FIXTURE_ACCOUNTS) {
      if (acc.session.role === "shopper") {
        this.conversationsByUser.set(acc.session.actor_id, new Map());
      }
    }

    // C001 has 0 historical tickets (creates missing-parcel ticket live in the demo).
    const c001Convs = this.conversationsByUser.get("C001")!;
    c001Convs.set("conv-prev-1", {
      id: "conv-prev-1",
      title: "Return window question",
      state: "BOT_ACTIVE",
      verified_order_id: null,
      ticket_id: null,
      updated_at: "2026-06-08T11:30:00Z",
      draft: null,
      messages: [
        {
          id: "prev-m1",
          conversation_id: "conv-prev-1",
          sender_role: "shopper",
          text: "How many days do I have to return unused shoes?",
          sent_at: "2026-06-08T11:29:00Z",
          client_message_id: "prev-uuid-1",
          delivery_state: "sent",
        },
        {
          id: "prev-m2",
          conversation_id: "conv-prev-1",
          sender_role: "assistant",
          text: "Eligible unused items in original packaging can be returned within 7 calendar days from the recorded delivery date.",
          sent_at: "2026-06-08T11:30:00Z",
          client_message_id: "prev-uuid-2",
          delivery_state: "sent",
          citations: [FIXTURE_POLICIES.returns_1],
          feedback: "helpful",
        },
      ],
    });

    // Deterministic sample staff inbox records for C002 (never pre-creating C001's missing parcel).
    const ord2048 = FIXTURE_ORDERS.find((o) => o.order_id === "ORD-2048")!;
    const c002Convs = this.conversationsByUser.get("C002")!;

    const seededTickets: Array<{
      ticket: StaffTicketDetail;
      convState: ConversationDetail["state"];
    }> = [
      {
        convState: "WAITING_FOR_REP",
        ticket: {
          id: "TCK-0981",
          version: 1,
          conversation_id: "conv-c002-open",
          customer_id: "C002",
          customer_display_name: "Priya Nair",
          order_id: null,
          product_name: null,
          order_details: null,
          category: "Return packaging eligibility",
          queue: "Returns",
          status: "OPEN",
          assignee_id: null,
          assignee_name: null,
          summary:
            "Shopper asked whether an opened accessory box still qualifies under the 7-day return rule.",
          steps_attempted: ["Reviewed Returns Policy §1 on 7-day eligibility"],
          policy_references: [FIXTURE_POLICIES.returns_1],
          created_at: "2026-06-09T09:10:00Z",
          updated_at: "2026-06-09T09:10:00Z",
          resolved_at: null,
          resolution_feedback: null,
          unread_by_staff: true,
          last_message_preview:
            "I opened the outer sleeve to inspect the zip—can I still return it?",
          internal_notes: [
            {
              id: "note-981-1",
              ticket_id: "TCK-0981",
              author_id: "SYSTEM",
              author_name: "Triage check",
              text: "Internal note: confirm item tags remain attached before approving return label.",
              created_at: "2026-06-09T09:10:00Z",
            },
          ],
          events: [
            {
              id: "evt-981-1",
              ticket_id: "TCK-0981",
              actor_role: "shopper",
              actor_name: "Priya Nair",
              action: "CREATED",
              text: "Case submitted to Returns queue.",
              created_at: "2026-06-09T09:10:00Z",
            },
          ],
          conversation_messages: [
            {
              id: "c2-open-1",
              conversation_id: "conv-c002-open",
              sender_role: "shopper",
              text: "I opened the outer sleeve to inspect the zip—can I still return it?",
              sent_at: "2026-06-09T09:08:00Z",
              client_message_id: "c2-open-u1",
              delivery_state: "sent",
            },
            {
              id: "c2-open-2",
              conversation_id: "conv-c002-open",
              sender_role: "assistant",
              text: "Eligible unused items in original packaging may be returned within 7 calendar days of delivery.",
              sent_at: "2026-06-09T09:09:00Z",
              client_message_id: "c2-open-u2",
              delivery_state: "sent",
              citations: [FIXTURE_POLICIES.returns_1],
            },
          ],
        },
      },
      {
        convState: "HUMAN_ACTIVE",
        ticket: {
          id: "TCK-0982",
          version: 2,
          conversation_id: "conv-c002-inprog",
          customer_id: "C002",
          customer_display_name: "Priya Nair",
          order_id: "ORD-2048",
          product_name: ord2048.product_name,
          order_details: clone(ord2048),
          category: "Delivery schedule inquiry",
          queue: "Shipping",
          status: "IN_PROGRESS",
          assignee_id: "S001",
          assignee_name: "Rohan Verma",
          summary: "Shopper requested confirmation on transit hub update for ORD-2048.",
          steps_attempted: ["Verified ORD-2048 status (IN_TRANSIT) and ETA"],
          policy_references: [FIXTURE_POLICIES.delivery_1],
          created_at: "2026-06-10T07:45:00Z",
          updated_at: "2026-06-10T08:15:00Z",
          resolved_at: null,
          resolution_feedback: null,
          unread_by_staff: false,
          last_message_preview:
            "Your Laptop Sleeve (ORD-2048) is in transit with an estimated delivery of 12 June 2026.",
          internal_notes: [],
          events: [
            {
              id: "evt-982-1",
              ticket_id: "TCK-0982",
              actor_role: "shopper",
              actor_name: "Priya Nair",
              action: "CREATED",
              text: "Case submitted to Shipping queue.",
              created_at: "2026-06-10T07:45:00Z",
            },
            {
              id: "evt-982-2",
              ticket_id: "TCK-0982",
              actor_role: "staff",
              actor_name: "Rohan Verma",
              action: "CLAIMED",
              text: "Claimed case in Shipping queue.",
              created_at: "2026-06-10T08:05:00Z",
            },
            {
              id: "evt-982-3",
              ticket_id: "TCK-0982",
              actor_role: "staff",
              actor_name: "Rohan Verma",
              action: "REPLIED",
              text: "Sent delivery status update to shopper.",
              created_at: "2026-06-10T08:15:00Z",
            },
          ],
          conversation_messages: [
            {
              id: "c2-m1",
              conversation_id: "conv-c002-inprog",
              sender_role: "shopper",
              text: "Can support check when ORD-2048 will arrive?",
              sent_at: "2026-06-10T07:42:00Z",
              client_message_id: "c2-uuid-1",
              delivery_state: "sent",
            },
            {
              id: "c2-m2",
              conversation_id: "conv-c002-inprog",
              sender_role: "staff",
              sender_label: "Rohan Verma · Shipping Support",
              text: "Your Laptop Sleeve (ORD-2048) is in transit with an estimated delivery of 12 June 2026.",
              sent_at: "2026-06-10T08:15:00Z",
              client_message_id: "c2-uuid-2",
              delivery_state: "sent",
            },
          ],
        },
      },
      {
        convState: "HUMAN_ACTIVE",
        ticket: {
          id: "TCK-0983",
          version: 2,
          conversation_id: "conv-c002-other",
          customer_id: "C002",
          customer_display_name: "Priya Nair",
          order_id: null,
          product_name: null,
          order_details: null,
          category: "UPI payment verification",
          queue: "Billing",
          status: "IN_PROGRESS",
          assignee_id: "S002",
          assignee_name: "Ananya Rao",
          summary: "Shopper requested confirmation for a pending UPI settlement.",
          steps_attempted: ["Shared Refunds Policy §1 timeline"],
          policy_references: [FIXTURE_POLICIES.refunds_1],
          created_at: "2026-06-10T06:00:00Z",
          updated_at: "2026-06-10T06:30:00Z",
          resolved_at: null,
          resolution_feedback: null,
          unread_by_staff: false,
          last_message_preview: "Checking payment gateway settlement reference.",
          internal_notes: [],
          events: [
            {
              id: "evt-983-1",
              ticket_id: "TCK-0983",
              actor_role: "shopper",
              actor_name: "Priya Nair",
              action: "CREATED",
              text: "Case submitted to Billing queue.",
              created_at: "2026-06-10T06:00:00Z",
            },
            {
              id: "evt-983-2",
              ticket_id: "TCK-0983",
              actor_role: "staff",
              actor_name: "Ananya Rao",
              action: "CLAIMED",
              text: "Claimed case in Billing queue.",
              created_at: "2026-06-10T06:30:00Z",
            },
          ],
          conversation_messages: [
            {
              id: "c2-other-1",
              conversation_id: "conv-c002-other",
              sender_role: "shopper",
              text: "My UPI app debited twice, can Billing confirm?",
              sent_at: "2026-06-10T05:58:00Z",
              client_message_id: "c2-other-u1",
              delivery_state: "sent",
            },
            {
              id: "c2-other-2",
              conversation_id: "conv-c002-other",
              sender_role: "staff",
              sender_label: "Ananya Rao · Billing Support",
              text: "Checking payment gateway settlement reference.",
              sent_at: "2026-06-10T06:30:00Z",
              client_message_id: "c2-other-u2",
              delivery_state: "sent",
            },
          ],
        },
      },
      {
        convState: "RESOLVED",
        ticket: {
          id: "TCK-0984",
          version: 3,
          conversation_id: "conv-c002-res",
          customer_id: "C002",
          customer_display_name: "Priya Nair",
          order_id: null,
          product_name: null,
          order_details: null,
          category: "Invoice download question",
          queue: "General",
          status: "RESOLVED",
          assignee_id: "S001",
          assignee_name: "Rohan Verma",
          summary: "Shopper needed GST invoice copy for an earlier order.",
          steps_attempted: ["Directed shopper to account invoice section"],
          policy_references: [],
          created_at: "2026-06-08T10:00:00Z",
          updated_at: "2026-06-08T11:00:00Z",
          resolved_at: "2026-06-08T11:00:00Z",
          resolution_feedback: "helpful",
          unread_by_staff: false,
          last_message_preview:
            "Glad that helped—your invoice is always available under your ShopNest order summary.",
          internal_notes: [],
          events: [
            {
              id: "evt-984-1",
              ticket_id: "TCK-0984",
              actor_role: "shopper",
              actor_name: "Priya Nair",
              action: "CREATED",
              text: "Case submitted to General queue.",
              created_at: "2026-06-08T10:00:00Z",
            },
            {
              id: "evt-984-2",
              ticket_id: "TCK-0984",
              actor_role: "staff",
              actor_name: "Rohan Verma",
              action: "RESOLVED",
              text: "Resolved after guiding shopper to invoice download.",
              created_at: "2026-06-08T11:00:00Z",
            },
          ],
          conversation_messages: [
            {
              id: "c2-res-1",
              conversation_id: "conv-c002-res",
              sender_role: "shopper",
              text: "Where can I download my tax invoice?",
              sent_at: "2026-06-08T09:58:00Z",
              client_message_id: "c2-res-u1",
              delivery_state: "sent",
            },
            {
              id: "c2-res-2",
              conversation_id: "conv-c002-res",
              sender_role: "staff",
              sender_label: "Rohan Verma · General Support",
              text: "Glad that helped—your invoice is always available under your ShopNest order summary.",
              sent_at: "2026-06-08T11:00:00Z",
              client_message_id: "c2-res-u2",
              delivery_state: "sent",
            },
          ],
        },
      },
    ];

    for (const item of seededTickets) {
      this.tickets.set(item.ticket.id, clone(item.ticket));
      c002Convs.set(item.ticket.conversation_id, {
        id: item.ticket.conversation_id,
        title: item.ticket.category,
        state: item.convState,
        verified_order_id: item.ticket.order_id,
        ticket_id: item.ticket.id,
        updated_at: item.ticket.updated_at,
        draft: null,
        messages: clone(item.ticket.conversation_messages),
      });
    }
  }

  requireSession(): UserSession {
    if (!this.session) {
      throw new Error("Please sign in to continue.");
    }
    return this.session;
  }

  getUserConvMap(actorId: string): Map<string, ConversationDetail> {
    let map = this.conversationsByUser.get(actorId);
    if (!map) {
      map = new Map();
      this.conversationsByUser.set(actorId, map);
    }
    return map;
  }

  toShopperTicket(detail: StaffTicketDetail): TicketRecord {
    // Strip internal_notes and internal reassignment/claim audit specifics from shopper view.
    return clone({
      id: detail.id,
      conversation_id: detail.conversation_id,
      customer_id: detail.customer_id,
      order_id: detail.order_id,
      product_name: detail.product_name,
      category: detail.category,
      queue: detail.queue,
      status: detail.status,
      assignee_name: detail.assignee_name,
      summary: detail.summary,
      created_at: detail.created_at,
      updated_at: detail.updated_at,
      resolved_at: detail.resolved_at,
      resolution_feedback: detail.resolution_feedback ?? null,
      events: detail.events.filter(
        (evt) => evt.action === "CREATED" || evt.action === "REPLIED" || evt.action === "RESOLVED"
      ),
      conversation_messages: detail.conversation_messages,
    });
  }
}

export const mockSharedStore = new MockSharedStore();
