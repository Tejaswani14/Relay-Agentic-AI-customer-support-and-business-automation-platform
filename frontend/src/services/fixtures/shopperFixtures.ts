import type {
  OrderDetails,
  PolicyCitation,
  TicketRecord,
  UserSession,
} from "../supportService";

export interface FixtureAccount {
  session: UserSession;
  password: string;
}

export const DEMO_PASSWORD = "ShopNestDemo!2026";

export const FIXTURE_ACCOUNTS: FixtureAccount[] = [
  {
    session: {
      actor_id: "C001",
      email: "shopper0001@example.com",
      display_name: "Aarav Mehta",
      role: "shopper",
      runtime_mode: "lite",
    },
    password: DEMO_PASSWORD,
  },
  {
    session: {
      actor_id: "C002",
      email: "shopper0002@example.com",
      display_name: "Priya Nair",
      role: "shopper",
      runtime_mode: "lite",
    },
    password: DEMO_PASSWORD,
  },
  {
    session: {
      actor_id: "A001",
      email: "admin@example.com",
      display_name: "Meera Kapoor",
      role: "admin",
      runtime_mode: "lite",
    },
    password: DEMO_PASSWORD,
  },
  {
    session: {
      actor_id: "S001",
      email: "staff001@example.com",
      display_name: "Rohan Verma",
      role: "staff",
      runtime_mode: "lite",
      queues: ["Shipping", "Returns", "Billing", "General"],
    },
    password: DEMO_PASSWORD,
  },
];

export const FIXTURE_ORDERS: OrderDetails[] = [
  {
    order_id: "ORD-1042",
    customer_id: "C001",
    product_name: "Canvas Shoes",
    quantity: 1,
    amount_paise: 149900,
    status: "DELIVERED",
    placed_at: "2026-06-07T08:00:00Z",
    shipped_at: "2026-06-08T06:30:00Z",
    delivered_at: "2026-06-09T10:00:00Z",
    cancelled_at: null,
    eta: null,
    updated_at: "2026-06-09T10:00:00Z",
  },
  {
    order_id: "ORD-2048",
    customer_id: "C002",
    product_name: "Laptop Sleeve",
    quantity: 1,
    amount_paise: 84800,
    status: "IN_TRANSIT",
    placed_at: "2026-06-08T09:15:00Z",
    shipped_at: "2026-06-09T11:00:00Z",
    delivered_at: null,
    cancelled_at: null,
    eta: "2026-06-12T18:00:00Z",
    updated_at: "2026-06-10T07:30:00Z",
  },
];

export const FIXTURE_POLICIES: Record<string, PolicyCitation> = {
  delivery_1: {
    id: "dh-1",
    document: "Delivery Help",
    version: 1,
    section: "1",
    section_title: "Find an order",
    excerpt: "Sign in and enter your order number. We show the latest recorded status.",
  },
  delivery_2: {
    id: "dh-2",
    document: "Delivery Help",
    version: 1,
    section: "2",
    section_title: "Delivery delay",
    excerpt:
      "If a recorded delivery estimate has passed, contact support with your order number. If no estimate is available, we cannot confirm a delivery date.",
  },
  delivery_3: {
    id: "dh-3",
    document: "Delivery Help",
    version: 1,
    section: "3",
    section_title: "Marked delivered but not received",
    excerpt:
      "If tracking shows delivered, check the delivery location and ask household members. If the parcel is still missing, contact support.",
  },
  returns_1: {
    id: "ret-1",
    document: "Returns Policy",
    version: 1,
    section: "1",
    section_title: "7-day return and exchange window",
    excerpt:
      "Eligible unused items in original packaging may be returned or exchanged within 7 calendar days from the recorded delivery date. Final-sale items are excluded from ordinary returns.",
  },
  refunds_1: {
    id: "ref-1",
    document: "Refunds Policy",
    version: 1,
    section: "1",
    section_title: "Refund processing timeline",
    excerpt:
      "Refund timing begins once a returned item passes inspection and is approved. Standard refunds take 5 to 7 business days (Monday to Friday) to reach your original payment method.",
  },
};

export const INITIAL_TICKETS_BY_CUSTOMER: Record<string, TicketRecord[]> = {
  // Per data.md §4.2: C001 starts with 0 historical tickets and creates one live.
  C001: [],
  C002: [
    {
      id: "TCK-0984",
      conversation_id: "conv-c002-1",
      customer_id: "C002",
      order_id: "ORD-2048",
      product_name: "Laptop Sleeve",
      category: "Delivery schedule inquiry",
      queue: "Shipping",
      status: "IN_PROGRESS",
      assignee_name: "Rohan Verma",
      summary: "Shopper requested confirmation on transit hub update for ORD-2048.",
      created_at: "2026-06-10T07:45:00Z",
      updated_at: "2026-06-10T08:15:00Z",
      resolved_at: null,
      events: [
        {
          id: "evt-1",
          ticket_id: "TCK-0984",
          actor_role: "shopper",
          actor_name: "Priya Nair",
          action: "CREATED",
          text: "Case submitted to Shipping queue.",
          created_at: "2026-06-10T07:45:00Z",
        },
        {
          id: "evt-2",
          ticket_id: "TCK-0984",
          actor_role: "staff",
          actor_name: "Rohan Verma",
          action: "CLAIMED",
          text: "Claimed case for Shipping review.",
          created_at: "2026-06-10T08:05:00Z",
        },
        {
          id: "evt-3",
          ticket_id: "TCK-0984",
          actor_role: "staff",
          actor_name: "Rohan Verma",
          action: "REPLIED",
          text: "Your Laptop Sleeve (ORD-2048) is in transit with an estimated delivery of 12 June 2026.",
          created_at: "2026-06-10T08:15:00Z",
        },
      ],
      conversation_messages: [
        {
          id: "c2-m1",
          conversation_id: "conv-c002-1",
          sender_role: "shopper",
          text: "Can support check when ORD-2048 will arrive?",
          sent_at: "2026-06-10T07:42:00Z",
          client_message_id: "c2-uuid-1",
          delivery_state: "sent",
        },
        {
          id: "c2-m2",
          conversation_id: "conv-c002-1",
          sender_role: "staff",
          sender_label: "Rohan Verma · Shipping Support",
          text: "Your Laptop Sleeve (ORD-2048) is in transit with an estimated delivery of 12 June 2026.",
          sent_at: "2026-06-10T08:15:00Z",
          client_message_id: "c2-uuid-2",
          delivery_state: "sent",
        },
      ],
    },
  ],
};
