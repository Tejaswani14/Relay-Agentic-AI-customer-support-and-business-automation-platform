import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "../../App";
import { ToastProvider, TooltipProvider } from "../../components/ui";
import { RelayHttpClient } from "../../services/httpClient";
import { HttpShopperService } from "../../services/httpShopperService";
import { SupportAppProvider } from "../../services/ServiceContext";

interface FakeUserRecord {
  actor_id: string;
  email: string;
  password: string;
  display_name: string;
  role: "shopper" | "staff" | "admin";
  queues: Array<"Shipping" | "Returns" | "Billing" | "General">;
}

const TEST_USERS: FakeUserRecord[] = [
  {
    actor_id: "C001",
    email: "shopper-a@test.local",
    password: "ValidPassword1",
    display_name: "Aarav Mehta",
    role: "shopper",
    queues: [],
  },
  {
    actor_id: "C002",
    email: "shopper-b@test.local",
    password: "ValidPassword2",
    display_name: "Priya Nair",
    role: "shopper",
    queues: [],
  },
  {
    actor_id: "S001",
    email: "staff-1@test.local",
    password: "ValidPassword3",
    display_name: "Rohan Verma",
    role: "staff",
    queues: ["Shipping", "Returns", "Billing", "General"],
  },
  {
    actor_id: "A001",
    email: "admin-1@test.local",
    password: "ValidPassword4",
    display_name: "Meera Kapoor",
    role: "admin",
    queues: [],
  },
];

const TEST_ORDERS: Record<string, { owner: string; payload: Record<string, unknown> }> = {
  "ORD-1042": {
    owner: "C001",
    payload: {
      order_id: "ORD-1042",
      status: "DELIVERED",
      subtotal_paise: 149900,
      shipping_paise: 0,
      total_paise: 149900,
      payment_method: "UPI",
      payment_status: "PAID",
      placed_at: "2026-06-05T10:00:00Z",
      shipped_at: "2026-06-06T12:00:00Z",
      delivered_at: "2026-06-09T10:00:00Z",
      cancelled_at: null,
      eta: null,
      updated_at: "2026-06-09T10:00:00Z",
      items: [
        {
          line_id: "line-1",
          product_name: "Canvas Shoes",
          qty: 1,
          unit_paise: 149900,
          line_total_paise: 149900,
        },
      ],
    },
  },
  "ORD-2048": {
    owner: "C002",
    payload: {
      order_id: "ORD-2048",
      status: "IN_TRANSIT",
      subtotal_paise: 79900,
      shipping_paise: 4900,
      total_paise: 84800,
      payment_method: "COD",
      payment_status: "PENDING",
      placed_at: "2026-06-08T09:00:00Z",
      shipped_at: "2026-06-09T11:00:00Z",
      delivered_at: null,
      cancelled_at: null,
      eta: "2026-06-12T12:30:00Z",
      updated_at: "2026-06-09T11:00:00Z",
      items: [
        {
          line_id: "line-2",
          product_name: "Laptop Sleeve",
          qty: 1,
          unit_paise: 79900,
          line_total_paise: 79900,
        },
      ],
    },
  },
};

function createBackendSimulator() {
  let activeUser: FakeUserRecord | null = null;
  let activeCsrf = "";
  let failNextOrderLookup = false;
  let failNextMessageSend = false;
  let expireSessionOnNextCall = false;
  let createConversationCalls = 0;

  interface StoredMessage {
    message_id: string;
    conversation_id: string;
    sender_role: "shopper" | "assistant" | "staff" | "system";
    text: string;
    sent_at: string;
    client_message_id: string;
    processing_status: "COMPLETE" | "STORED_NO_ENGINE";
    citations: Array<Record<string, unknown>>;
    order_card: null;
    ai_metadata: null;
  }

  interface StoredConversation {
    conversation_id: string;
    customer_id: string;
    title: string;
    state: "BOT_ACTIVE" | "DRAFT_PENDING" | "WAITING_FOR_REP" | "HUMAN_ACTIVE" | "RESOLVED";
    version: number;
    verified_order_id: string | null;
    ticket_id: string | null;
    created_at: string;
    updated_at: string;
    messages: StoredMessage[];
  }

  const conversations: StoredConversation[] = [];

  const json = (status: number, body: unknown) =>
    new Response(body === undefined ? null : JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    });

  const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
    const rawUrl = String(input);
    const method = (init?.method ?? "GET").toUpperCase();
    const headers = (init?.headers ?? {}) as Record<string, string>;

    if (rawUrl === "/api/v1/sessions" && method === "POST") {
      const payload = JSON.parse(String(init?.body ?? "{}")) as {
        email?: string;
        password?: string;
      };
      const matched = TEST_USERS.find(
        (u) =>
          u.email.toLowerCase() === (payload.email ?? "").trim().toLowerCase() &&
          u.password === payload.password
      );
      if (!matched) {
        return json(401, {
          code: "INVALID_CREDENTIALS",
          message: "Invalid email or password.",
          retryable: false,
          request_id: "req-login-401",
        });
      }
      activeUser = matched;
      activeCsrf = `csrf-${matched.actor_id}`;
      return json(200, {
        actor_id: matched.actor_id,
        display_name: matched.display_name,
        email: matched.email,
        role: matched.role,
        queues: matched.queues,
        runtime_mode: "lite",
        csrf_token: activeCsrf,
      });
    }

    if (rawUrl === "/api/v1/session" && method === "GET") {
      if (!activeUser || expireSessionOnNextCall) {
        activeUser = null;
        return json(401, {
          code: "UNAUTHENTICATED",
          message: "Session missing or expired.",
          retryable: false,
          request_id: "req-sess-401",
        });
      }
      return json(200, {
        actor_id: activeUser.actor_id,
        display_name: activeUser.display_name,
        email: activeUser.email,
        role: activeUser.role,
        queues: activeUser.queues,
        runtime_mode: "lite",
        csrf_token: activeCsrf,
      });
    }

    if (rawUrl === "/api/v1/sessions/current" && method === "DELETE") {
      if (!activeUser) {
        return json(401, { code: "UNAUTHENTICATED", message: "No active session", retryable: false });
      }
      if (headers["X-CSRF-Token"] !== activeCsrf) {
        return json(403, { code: "CSRF_FAILED", message: "Invalid CSRF token", retryable: false });
      }
      activeUser = null;
      activeCsrf = "";
      return new Response(null, { status: 204 });
    }

    if (!activeUser || expireSessionOnNextCall) {
      expireSessionOnNextCall = false;
      activeUser = null;
      return json(401, {
        code: "UNAUTHENTICATED",
        message: "Your session expired.",
        retryable: false,
        request_id: "req-expired-401",
      });
    }

    if (method !== "GET" && headers["X-CSRF-Token"] !== activeCsrf) {
      return json(403, {
        code: "CSRF_FAILED",
        message: "Invalid CSRF header.",
        retryable: false,
      });
    }

    if (rawUrl.startsWith("/api/v1/orders/") && method === "GET") {
      if (failNextOrderLookup) {
        failNextOrderLookup = false;
        return json(503, {
          code: "DATABASE_UNAVAILABLE",
          message: "Order service temporarily unavailable.",
          retryable: true,
          request_id: "req-ord-503",
        });
      }
      const ref = decodeURIComponent(rawUrl.replace("/api/v1/orders/", ""));
      const record = TEST_ORDERS[ref];
      if (!record || record.owner !== activeUser.actor_id) {
        return json(404, {
          code: "NOT_FOUND",
          message: "Order not found.",
          retryable: false,
          request_id: "req-ord-404",
        });
      }
      return json(200, record.payload);
    }

    if (rawUrl === "/api/v1/conversations" && method === "POST") {
      createConversationCalls += 1;
      const newConv: StoredConversation = {
        conversation_id: `conv-live-${createConversationCalls}`,
        customer_id: activeUser.actor_id,
        title: "New conversation",
        state: "BOT_ACTIVE",
        version: 1,
        verified_order_id: null,
        ticket_id: null,
        created_at: "2026-06-10T09:00:00Z",
        updated_at: "2026-06-10T09:00:00Z",
        messages: [],
      };
      conversations.unshift(newConv);
      return json(201, {
        ...newConv,
        draft: null,
        next_cursor: null,
      });
    }

    if (rawUrl.startsWith("/api/v1/conversations?") || rawUrl === "/api/v1/conversations") {
      if (method === "GET") {
        const url = new URL(rawUrl, "http://localhost");
        const cursor = url.searchParams.get("cursor");
        const owned = conversations.filter(
          (c) => c.customer_id === activeUser!.actor_id && c.messages.length > 0
        );
        const startIdx = cursor ? owned.findIndex((c) => c.conversation_id === cursor) + 1 : 0;
        const pageSize = 2;
        const slice = owned.slice(startIdx, startIdx + pageSize);
        const hasMore = startIdx + pageSize < owned.length;
        return json(200, {
          items: slice.map((c) => ({
            conversation_id: c.conversation_id,
            title: c.title,
            last_message_preview: c.messages[c.messages.length - 1]?.text ?? null,
            state: c.state,
            verified_order_id: c.verified_order_id,
            ticket_id: c.ticket_id,
            version: c.version,
            created_at: c.created_at,
            updated_at: c.updated_at,
          })),
          next_cursor: hasMore ? slice[slice.length - 1].conversation_id : null,
        });
      }
    }

    const msgMatch = rawUrl.match(/^\/api\/v1\/conversations\/([^/]+)\/messages$/);
    if (msgMatch && method === "POST") {
      const convId = decodeURIComponent(msgMatch[1]);
      const conv = conversations.find(
        (c) => c.conversation_id === convId && c.customer_id === activeUser!.actor_id
      );
      if (!conv) {
        return json(404, { code: "NOT_FOUND", message: "Conversation not found.", retryable: false });
      }
      if (failNextMessageSend) {
        failNextMessageSend = false;
        return json(503, {
          code: "PERSISTENCE_TEMP_ERROR",
          message: "Temporary write failure. Please retry.",
          retryable: true,
        });
      }
      const body = JSON.parse(String(init?.body ?? "{}")) as {
        client_message_id: string;
        text: string;
      };
      const existing = conv.messages.find((m) => m.client_message_id === body.client_message_id);
      if (existing) {
        if (existing.text !== body.text) {
          return json(409, {
            code: "IDEMPOTENCY_CONFLICT",
            message: "client_message_id reused with different content.",
            retryable: false,
          });
        }
        return json(200, {
          conversation_id: conv.conversation_id,
          state: conv.state,
          version: conv.version,
          title: conv.title,
          customer_message: existing,
          assistant_message: null,
          engine_status: "STORED_NO_ENGINE",
          replayed: true,
        });
      }
      const createdMsg: StoredMessage = {
        message_id: `msg-${conv.messages.length + 1}`,
        conversation_id: conv.conversation_id,
        sender_role: "shopper",
        text: body.text,
        sent_at: "2026-06-10T09:01:00Z",
        client_message_id: body.client_message_id,
        processing_status: "STORED_NO_ENGINE",
        citations: [],
        order_card: null,
        ai_metadata: null,
      };
      conv.messages.push(createdMsg);
      if (conv.messages.length === 1) {
        conv.title = body.text.slice(0, 60);
      }
      return json(200, {
        conversation_id: conv.conversation_id,
        state: conv.state,
        version: conv.version,
        title: conv.title,
        customer_message: createdMsg,
        assistant_message: null,
        engine_status: "STORED_NO_ENGINE",
        replayed: false,
      });
    }

    const detailMatch = rawUrl.match(/^\/api\/v1\/conversations\/([^/?]+)(\?.*)?$/);
    if (detailMatch && method === "GET") {
      const convId = decodeURIComponent(detailMatch[1]);
      const conv = conversations.find(
        (c) => c.conversation_id === convId && c.customer_id === activeUser!.actor_id
      );
      if (!conv) {
        return json(404, {
          code: "NOT_FOUND",
          message: "Conversation not found.",
          retryable: false,
        });
      }
      const url = new URL(rawUrl, "http://localhost");
      const cursor = url.searchParams.get("cursor");
      let returnedMessages = conv.messages;
      let nextCursor: string | null = null;
      if (conv.messages.length > 2) {
        if (!cursor) {
          returnedMessages = conv.messages.slice(-2);
          nextCursor = returnedMessages[0].message_id;
        } else {
          const idx = conv.messages.findIndex((m) => m.message_id === cursor);
          returnedMessages = idx > 0 ? conv.messages.slice(0, idx) : [];
          nextCursor = null;
        }
      }
      return json(200, {
        conversation_id: conv.conversation_id,
        title: conv.title,
        state: conv.state,
        version: conv.version,
        verified_order_id: conv.verified_order_id,
        ticket_id: conv.ticket_id,
        draft: null,
        created_at: conv.created_at,
        updated_at: conv.updated_at,
        messages: returnedMessages,
        next_cursor: nextCursor,
      });
    }

    if (rawUrl.startsWith("/api/v1/documents?") || rawUrl === "/api/v1/documents") {
      if (method === "GET") {
        if (activeUser.role !== "admin") {
          return json(403, { code: "FORBIDDEN", message: "Admin required", retryable: false });
        }
        return json(200, {
          items: [
            {
              document_id: "doc-delivery-help",
              title: "Delivery Help",
              category: "Delivery",
              audience: "customers",
              active_version: 1,
              latest_version: 1,
              data_origin: "seed",
              created_at: "2025-01-01T00:00:00Z",
              updated_at: "2025-01-01T00:00:00Z",
              versions: [
                {
                  version_id: "doc-delivery-help-v1",
                  version_number: 1,
                  source_filename: "10_delivery_help.md",
                  content_type: "text/markdown",
                  file_size_bytes: 512,
                  checksum_sha256: "abc123",
                  status: "ACTIVE",
                  error_reason: null,
                  chunk_count: 3,
                  section_headings: ["1. Standard Delivery Timelines"],
                  preview_text: "## 1. Standard Delivery Timelines\nOrders dispatch within 1 business day.",
                  published_at: "2025-01-01T00:00:00Z",
                  retired_at: null,
                  created_at: "2025-01-01T00:00:00Z",
                  updated_at: "2025-01-01T00:00:00Z",
                },
              ],
            },
          ],
          counts: {
            total_documents: 1,
            published_documents: 1,
            ready_documents: 0,
            failed_documents: 0,
            retired_documents: 0,
          },
          total_filtered: 1,
          page: 1,
          page_size: 100,
        });
      }
    }

    if (rawUrl === "/api/v1/documents/doc-delivery-help/versions/1" && method === "GET") {
      return json(200, {
        document_id: "doc-delivery-help",
        document_title: "Delivery Help",
        category: "Delivery",
        version: {
          version_id: "doc-delivery-help-v1",
          version_number: 1,
          source_filename: "10_delivery_help.md",
          content_type: "text/markdown",
          file_size_bytes: 512,
          checksum_sha256: "abc123",
          status: "ACTIVE",
          error_reason: null,
          chunk_count: 3,
          section_headings: ["1. Standard Delivery Timelines"],
          preview_text: "## 1. Standard Delivery Timelines\nOrders dispatch within 1 business day.",
          published_at: "2025-01-01T00:00:00Z",
          retired_at: null,
          created_at: "2025-01-01T00:00:00Z",
          updated_at: "2025-01-01T00:00:00Z",
        },
        chunks: [
          {
            chunk_id: "dh-1",
            chunk_index: 0,
            section_number: "1",
            section_title: "Standard Delivery Timelines",
            page_number: null,
            token_count: 18,
            text: "Orders dispatch within 1 business day.",
          },
        ],
      });
    }

    return json(501, { code: "NOT_IMPLEMENTED", message: "Not wired yet", retryable: false });
  });

  return {
    fetchMock,
    seedSession: (role: FakeUserRecord["role"]) => {
      const user = TEST_USERS.find((u) => u.role === role)!;
      activeUser = user;
      activeCsrf = `csrf-${user.actor_id}`;
    },
    seedOwnedConversation: (customerId: string, count: number) => {
      for (let i = 1; i <= count; i += 1) {
        const convId = `conv-seed-${customerId}-${i}`;
        conversations.push({
          conversation_id: convId,
          customer_id: customerId,
          title: `Seeded topic ${i}`,
          state: "BOT_ACTIVE",
          version: 1,
          verified_order_id: null,
          ticket_id: null,
          created_at: `2026-06-0${i}T08:00:00Z`,
          updated_at: `2026-06-0${i}T08:00:00Z`,
          messages: [
            {
              message_id: `seed-msg-${i}-1`,
              conversation_id: convId,
              sender_role: "shopper",
              text: `First seeded question ${i}`,
              sent_at: `2026-06-0${i}T08:00:00Z`,
              client_message_id: `seed-client-${i}-1`,
              processing_status: "STORED_NO_ENGINE",
              citations: [],
              order_card: null,
              ai_metadata: null,
            },
          ],
        });
      }
    },
    seedLongConversation: (convId: string, customerId: string) => {
      conversations.unshift({
        conversation_id: convId,
        customer_id: customerId,
        title: "Long paged thread",
        state: "BOT_ACTIVE",
        version: 1,
        verified_order_id: null,
        ticket_id: null,
        created_at: "2026-06-10T08:00:00Z",
        updated_at: "2026-06-10T08:05:00Z",
        messages: [
          {
            message_id: "m-1",
            conversation_id: convId,
            sender_role: "shopper",
            text: "Older message one",
            sent_at: "2026-06-10T08:00:00Z",
            client_message_id: "c-1",
            processing_status: "COMPLETE",
            citations: [],
            order_card: null,
            ai_metadata: null,
          },
          {
            message_id: "m-2",
            conversation_id: convId,
            sender_role: "shopper",
            text: "Recent message two",
            sent_at: "2026-06-10T08:02:00Z",
            client_message_id: "c-2",
            processing_status: "COMPLETE",
            citations: [],
            order_card: null,
            ai_metadata: null,
          },
          {
            message_id: "m-3",
            conversation_id: convId,
            sender_role: "shopper",
            text: "Latest message three",
            sent_at: "2026-06-10T08:05:00Z",
            client_message_id: "c-3",
            processing_status: "COMPLETE",
            citations: [],
            order_card: null,
            ai_metadata: null,
          },
        ],
      });
    },
    setFailNextOrderLookup: (value: boolean) => {
      failNextOrderLookup = value;
    },
    setFailNextMessageSend: (value: boolean) => {
      failNextMessageSend = value;
    },
    triggerExpireOnNextCall: () => {
      expireSessionOnNextCall = true;
    },
    getCreateConversationCalls: () => createConversationCalls,
  };
}

function renderLiveApp(initialEntries: string[], httpService: HttpShopperService) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return {
    queryClient,
    ...render(
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <ToastProvider>
            <SupportAppProvider overrideService={httpService}>
              <MemoryRouter initialEntries={initialEntries}>
                <AppRoutes />
              </MemoryRouter>
            </SupportAppProvider>
          </ToastProvider>
        </TooltipProvider>
      </QueryClientProvider>
    ),
  };
}

describe("Milestone 09 Live Backend Integration", () => {
  beforeEach(() => {
    Element.prototype.scrollIntoView = () => {};
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    localStorage.clear();
    sessionStorage.clear();
  });

  it("handles real login, session restore, order lookup isolation, and 503 retry", async () => {
    const backend = createBackendSimulator();
    vi.stubGlobal("fetch", backend.fetchMock);
    const client = new RelayHttpClient();
    const httpService = new HttpShopperService(client);
    const user = userEvent.setup();

    renderLiveApp(["/help"], httpService);

    // Unauthenticated user is redirected to /login (wait for session check)
    await screen.findByLabelText(/Email address/i);

    // Invalid login renders normalized error + requestId
    await user.type(screen.getByLabelText(/Email address/i), "shopper-a@test.local");
    await user.type(screen.getByLabelText(/Password/i, { selector: "input" }), "WrongPassword");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    await screen.findByText(/Invalid email or password\./i);
    expect(screen.getByText(/req-login-401/)).toBeInTheDocument();

    // Valid Shopper A login redirects to /help with live API status and order lookup
    await user.clear(screen.getByLabelText(/Password/i, { selector: "input" }));
    await user.type(screen.getByLabelText(/Password/i, { selector: "input" }), "ValidPassword1");
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    await screen.findByRole("heading", { name: /Welcome back, Aarav/i }, { timeout: 4000 });
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);

    // Live order lookup handles 503 retry, 404 foreign order, and authorized ORD-1042
    backend.setFailNextOrderLookup(true);
    await user.type(screen.getByLabelText(/Order reference/i), "ORD-1042");
    await user.click(screen.getByRole("button", { name: "Check order" }));
    await screen.findByText(/Order service temporarily unavailable\./i);
    await user.click(screen.getByRole("button", { name: "Retry" }));

    await screen.findByText("Canvas Shoes");
    expect(screen.getByText("₹1,499")).toBeInTheDocument();
    expect(screen.getByText("UPI")).toBeInTheDocument();
    expect(screen.getByText("Free")).toBeInTheDocument();

    await user.clear(screen.getByLabelText(/Order reference/i));
    await user.type(screen.getByLabelText(/Order reference/i), "ORD-2048");
    await user.click(screen.getByRole("button", { name: "Check order" }));
    await screen.findByText(/Order not found/i);

    // Sign out clears session & redirects to login
    await user.click(screen.getByRole("button", { name: "Sign out" }));
    await screen.findByLabelText(/Email address/i);

    // Sign in as Shopper B to verify ORD-2048 works cleanly
    await user.type(screen.getByLabelText(/Email address/i), "shopper-b@test.local");
    await user.type(screen.getByLabelText(/Password/i, { selector: "input" }), "ValidPassword2");
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    await screen.findByRole("heading", { name: /Welcome back, Priya/i });
    await user.type(screen.getByLabelText(/Order reference/i), "ORD-2048");
    await user.click(screen.getByRole("button", { name: "Check order" }));
    await screen.findByText("Laptop Sleeve");
    expect(screen.getByText("₹848")).toBeInTheDocument();
  }, 20000);

  it("prevents duplicate conversation on retry, reuses client_message_id, paginates, and shows honest persistence notice", async () => {
    const backend = createBackendSimulator();
    backend.seedSession("shopper");
    backend.seedOwnedConversation("C001", 3);
    backend.seedLongConversation("conv-long", "C001");
    vi.stubGlobal("fetch", backend.fetchMock);

    const client = new RelayHttpClient();
    const httpService = new HttpShopperService(client);
    const user = userEvent.setup();

    renderLiveApp(["/help"], httpService);

    await screen.findByRole("heading", { name: /Welcome back, Aarav/i }, { timeout: 4000 });

    // Sidebar pagination loads initial 2 items and reveals Load more
    await user.click(await screen.findByRole("button", { name: "Load more" }));
    await screen.findByText("Seeded topic 3");

    // Simulate failed first message after conversation creation, then retry without duplicate creation
    backend.setFailNextMessageSend(true);
    const homeInput = screen.getByPlaceholderText(/Ask about an order/i);
    await user.type(homeInput, "Where is my parcel now?{Enter}");
    await screen.findByText(/Message could not be sent/i);
    expect(backend.getCreateConversationCalls()).toBe(1);

    await user.click(screen.getByRole("button", { name: "Retry" }));
    await screen.findByText("Live database persistence active", undefined, { timeout: 4000 });
    expect(backend.getCreateConversationCalls()).toBe(1);
    expect(screen.getAllByText("Where is my parcel now?").length).toBeGreaterThan(0);

    // Retry failed in-thread message reuses the exact same client_message_id
    backend.setFailNextMessageSend(true);
    const chatInput = screen.getByPlaceholderText(/Message ShopNest support/i);
    await user.type(chatInput, "Please check again{Enter}");
    await screen.findByRole("button", { name: "Retry" });

    const failedPostCall = backend.fetchMock.mock.calls.find(
      ([url, init]) =>
        String(url).includes("/messages") &&
        JSON.parse(String(init?.body)).text === "Please check again"
    );
    const firstClientId = JSON.parse(String(failedPostCall?.[1]?.body)).client_message_id;

    await user.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => {
      const retryCalls = backend.fetchMock.mock.calls.filter(
        ([url, init]) =>
          String(url).includes("/messages") &&
          JSON.parse(String(init?.body)).text === "Please check again"
      );
      expect(retryCalls).toHaveLength(2);
      expect(JSON.parse(String(retryCalls[1]?.[1]?.body)).client_message_id).toBe(firstClientId);
    });

    // Open long paged conversation and load older messages
    await user.click(screen.getByText("Long paged thread"));
    await screen.findByRole("button", { name: "Load older messages" });
    expect(screen.queryByText("Older message one")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Load older messages" }));
    await screen.findByText("Older message one");
  }, 20000);

  it("enforces role boundaries and displays honest milestone boundaries for Admin, Staff, and Tickets in live mode", async () => {
    const backend = createBackendSimulator();
    vi.stubGlobal("fetch", backend.fetchMock);
    const client = new RelayHttpClient();
    const httpService = new HttpShopperService(client);
    const user = userEvent.setup();

    // Admin signs in -> redirected to /knowledge with live SQLite + FTS5 Knowledge Base
    const firstRender = renderLiveApp(["/login"], httpService);
    await screen.findByLabelText(/Email address/i);
    await user.type(screen.getByLabelText(/Email address/i), "admin-1@test.local");
    await user.type(screen.getByLabelText(/Password/i, { selector: "input" }), "ValidPassword4");
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    await screen.findByText(/SQLite \+ FTS5/i, undefined, { timeout: 5000 });
    expect(
      (await screen.findAllByText("Delivery Help", undefined, { timeout: 5000 })).length
    ).toBeGreaterThan(0);
    await user.click(screen.getByRole("button", { name: "AI Reports" }));
    await screen.findByText(
      /Live analytics reporting connects in Milestone 15/i,
      undefined,
      { timeout: 5000 }
    );
    await user.click(screen.getByRole("button", { name: "Sign out" }));

    // Staff signs in -> redirected to /desk with Milestone 13 boundary and queues list
    await screen.findByLabelText(/Email address/i);
    await user.type(screen.getByLabelText(/Email address/i), "staff-1@test.local");
    await user.type(screen.getByLabelText(/Password/i, { selector: "input" }), "ValidPassword3");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    await screen.findByText(
      /Live support desk APIs connect in Milestone 13/i,
      undefined,
      { timeout: 5000 }
    );
    expect(screen.getByText(/Shipping, Returns, Billing, General/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Sign out" }));
    firstRender.unmount();

    // Expired session mid-flight forces clean logout + cache clear back to /login
    backend.seedSession("shopper");
    backend.seedOwnedConversation("C001", 1);
    const restoredClient = new RelayHttpClient();
    const restoredService = new HttpShopperService(restoredClient);
    const shopperRender = renderLiveApp(["/knowledge"], restoredService);
    // Shopper is blocked from /knowledge and redirected to /help
    await screen.findByRole("heading", { name: /Welcome back, Aarav/i }, { timeout: 4000 });

    await user.click(screen.getByRole("button", { name: "My Tickets" }));
    await screen.findByText(/Live support tickets connect in Milestone 12/i, undefined, {
      timeout: 5000,
    });
    await user.click(screen.getByRole("button", { name: "Return to Support Home" }));
    await screen.findByRole("heading", { name: /Welcome back, Aarav/i }, { timeout: 4000 });

    backend.triggerExpireOnNextCall();
    await user.type(screen.getByLabelText(/Order reference/i), "ORD-1042");
    await user.click(screen.getByRole("button", { name: "Check order" }));

    await screen.findByLabelText(/Email address/i);
    expect(shopperRender.queryClient.getQueryCache().getAll()).toHaveLength(0);
  }, 20000);

  it("prevents rapid duplicate sends on /help, preserves typed text, and rotates client_message_id if edited after failure", async () => {
    const backend = createBackendSimulator();
    backend.seedSession("shopper");
    vi.stubGlobal("fetch", backend.fetchMock);

    const client = new RelayHttpClient();
    const httpService = new HttpShopperService(client);
    const user = userEvent.setup();

    renderLiveApp(["/help"], httpService);
    await screen.findByRole("heading", { name: /Welcome back, Aarav/i }, { timeout: 4000 });

    // Force first message send failure after conversation creation
    backend.setFailNextMessageSend(true);
    const input = screen.getByLabelText("Message input");
    await user.type(input, "Initial typed draft{Enter}");
    await screen.findByText(/Message could not be sent/i);
    // Typed text remains preserved in composer
    expect(screen.getByLabelText("Message input")).toHaveValue("Initial typed draft");
    expect(backend.getCreateConversationCalls()).toBe(1);

    // Edit text after failure -> gets fresh client_message_id and rapid double-click sends only once
    await user.type(screen.getByLabelText("Message input"), " edited");
    const sendBtn = screen.getByRole("button", { name: "Send message" });
    await Promise.all([user.click(sendBtn), user.click(sendBtn)]);
    await screen.findByText("Live database persistence active", undefined, { timeout: 4000 });
    expect(backend.getCreateConversationCalls()).toBe(1);
    expect(screen.getAllByText("Initial typed draft edited").length).toBeGreaterThan(0);

    const msgCalls = backend.fetchMock.mock.calls.filter(([url]) =>
      String(url).includes("/messages")
    );
    expect(msgCalls).toHaveLength(2);
    const firstId = JSON.parse(String(msgCalls[0]?.[1]?.body)).client_message_id;
    const secondId = JSON.parse(String(msgCalls[1]?.[1]?.body)).client_message_id;
    expect(firstId).not.toBe(secondId);
  }, 20000);
});
