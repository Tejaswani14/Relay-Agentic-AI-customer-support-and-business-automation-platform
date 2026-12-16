import type {
  ConversationDetailDto,
  ConversationSummaryDto,
  MessageItemDto,
  OrderLookupDto,
  PaginatedConversationsDto,
  SendMessageResponseDto,
} from "./apiContracts";
import { HttpApiError, relayHttpClient, type RelayHttpClient } from "./httpClient";
import type {
  ChatMessageRecord,
  ConfirmDraftInput,
  ConversationDetail,
  ConversationPage,
  ConversationSummary,
  FeedbackInput,
  OrderDetails,
  SendMessageInput,
  SupportQueue,
  SupportService,
  TicketRecord,
  UpdateDraftInput,
  UserSession,
} from "./supportService";

function mapOrderDto(dto: OrderLookupDto): OrderDetails {
  const totalQty = dto.items.reduce((acc, item) => acc + item.qty, 0);
  const summaryName =
    dto.items.length > 1
      ? `${dto.items[0].product_name} (+${dto.items.length - 1} more)`
      : (dto.items[0]?.product_name ?? "Order items");

  return {
    order_id: dto.order_id,
    customer_id: "",
    product_name: summaryName,
    quantity: totalQty,
    amount_paise: dto.total_paise,
    shipping_paise: dto.shipping_paise,
    payment_method: dto.payment_method,
    payment_status: dto.payment_status,
    items: dto.items.map((item) => ({
      line_id: item.line_id,
      product_name: item.product_name,
      qty: item.qty,
      unit_paise: item.unit_paise,
      line_total_paise: item.line_total_paise,
    })),
    status: dto.status,
    placed_at: dto.placed_at,
    shipped_at: dto.shipped_at,
    delivered_at: dto.delivered_at,
    cancelled_at: dto.cancelled_at,
    eta: dto.eta,
    updated_at: dto.updated_at,
  };
}

function mapMessageDto(dto: MessageItemDto): ChatMessageRecord {
  const role: "shopper" | "assistant" | "staff" =
    dto.sender_role === "system" ? "assistant" : dto.sender_role;
  return {
    id: dto.message_id,
    conversation_id: dto.conversation_id,
    sender_role: role,
    text: dto.text,
    sent_at: dto.sent_at,
    client_message_id: dto.client_message_id,
    delivery_state: dto.processing_status === "FAILED" ? "failed" : "sent",
    order_card: dto.order_card ? mapOrderDto(dto.order_card) : null,
  };
}

function mapSummaryDto(dto: ConversationSummaryDto): ConversationSummary {
  return {
    id: dto.conversation_id,
    title: dto.title,
    last_message_preview: dto.last_message_preview,
    state: dto.state,
    verified_order_id: dto.verified_order_id,
    ticket_id: dto.ticket_id,
    version: dto.version,
    created_at: dto.created_at,
    updated_at: dto.updated_at,
  };
}

function mapDetailDto(dto: ConversationDetailDto): ConversationDetail {
  return {
    id: dto.conversation_id,
    title: dto.title,
    state: dto.state,
    verified_order_id: dto.verified_order_id,
    ticket_id: dto.ticket_id,
    version: dto.version,
    created_at: dto.created_at,
    updated_at: dto.updated_at,
    messages: dto.messages.map(mapMessageDto),
    draft: dto.draft
      ? {
          id: dto.draft.draft_id,
          conversation_id: dto.conversation_id,
          version: dto.draft.version,
          category: dto.draft.category,
          queue: dto.draft.queue as SupportQueue,
          order_id: dto.draft.order_id,
          summary: dto.draft.summary,
          expires_at: dto.draft.expires_at,
          status:
            dto.draft.status === "PENDING" ||
            dto.draft.status === "CONFIRMED" ||
            dto.draft.status === "CANCELLED" ||
            dto.draft.status === "EXPIRED"
              ? dto.draft.status
              : "PENDING",
        }
      : null,
    next_cursor: dto.next_cursor,
  };
}

export class HttpShopperService implements SupportService {
  readonly isPrototypeMode = false;
  readonly isPersistenceOnlyMode = true;

  constructor(private readonly client: RelayHttpClient = relayHttpClient) {}

  onUnauthorized(listener: () => void): () => void {
    return this.client.onUnauthorized(listener);
  }

  async getSession(): Promise<UserSession | null> {
    try {
      const session = await this.client.request<UserSession>("/session", {
        method: "GET",
        allow401: true,
      });
      this.client.setCsrfToken(session.csrf_token ?? null);
      return session;
    } catch (err) {
      if (err instanceof HttpApiError && err.status === 401) {
        this.client.setCsrfToken(null);
        return null;
      }
      throw err;
    }
  }

  async signIn(email: string, password: string): Promise<UserSession> {
    const session = await this.client.request<UserSession>("/sessions", {
      method: "POST",
      body: { email: email.trim(), password },
      allow401: true,
    });
    this.client.setCsrfToken(session.csrf_token ?? null);
    return session;
  }

  async signOut(): Promise<void> {
    try {
      if (!this.client.getCsrfToken()) {
        const current = await this.getSession().catch(() => null);
        this.client.setCsrfToken(current?.csrf_token ?? null);
      }
      await this.client.request<void>("/sessions/current", {
        method: "DELETE",
        allow401: true,
      });
    } finally {
      this.client.setCsrfToken(null);
    }
  }

  async listConversationsPage(
    cursor?: string | null,
    limit = 25
  ): Promise<ConversationPage> {
    const params = new URLSearchParams({ limit: String(limit) });
    if (cursor) {
      params.set("cursor", cursor);
    }
    const page = await this.client.request<PaginatedConversationsDto>(
      `/conversations?${params.toString()}`,
      { method: "GET" }
    );
    return {
      items: page.items.map(mapSummaryDto),
      next_cursor: page.next_cursor,
    };
  }

  async listConversations(): Promise<ConversationSummary[]> {
    const page = await this.listConversationsPage(null, 25);
    return page.items;
  }

  async createConversation(idempotencyKey?: string): Promise<ConversationDetail> {
    const headers: Record<string, string> = {};
    if (idempotencyKey) {
      headers["Idempotency-Key"] = idempotencyKey;
    }
    const detail = await this.client.request<ConversationDetailDto>("/conversations", {
      method: "POST",
      body: {},
      headers,
    });
    return mapDetailDto(detail);
  }

  async getConversationPage(
    conversationId: string,
    cursor?: string | null,
    limit = 50
  ): Promise<ConversationDetail> {
    const params = new URLSearchParams({ limit: String(limit) });
    if (cursor) {
      params.set("cursor", cursor);
    }
    const detail = await this.client.request<ConversationDetailDto>(
      `/conversations/${encodeURIComponent(conversationId)}?${params.toString()}`,
      { method: "GET" }
    );
    return mapDetailDto(detail);
  }

  async getConversation(conversationId: string): Promise<ConversationDetail> {
    return this.getConversationPage(conversationId, null, 50);
  }

  async sendMessage(
    conversationId: string,
    input: SendMessageInput
  ): Promise<ConversationDetail> {
    await this.client.request<SendMessageResponseDto>(
      `/conversations/${encodeURIComponent(conversationId)}/messages`,
      {
        method: "POST",
        body: {
          client_message_id: input.client_message_id,
          text: input.text,
        },
      }
    );
    return this.getConversationPage(conversationId, null, 100);
  }

  async getOrder(orderRef: string): Promise<OrderDetails | null> {
    const cleaned = orderRef.trim().toUpperCase();
    if (!cleaned) return null;
    try {
      const dto = await this.client.request<OrderLookupDto>(
        `/orders/${encodeURIComponent(cleaned)}`,
        { method: "GET" }
      );
      return mapOrderDto(dto);
    } catch (err) {
      if (err instanceof HttpApiError && err.status === 404) {
        return null;
      }
      throw err;
    }
  }

  async requestSupportDraft(): Promise<ConversationDetail> {
    throw new HttpApiError(
      501,
      "NOT_IMPLEMENTED_YET",
      "Support ticket draft automation connects to the backend in Milestone 12."
    );
  }

  async updateDraft(_draftId: string, _input: UpdateDraftInput): Promise<ConversationDetail> {
    throw new HttpApiError(
      501,
      "NOT_IMPLEMENTED_YET",
      "Support ticket draft editing connects to the backend in Milestone 12."
    );
  }

  async confirmDraft(
    _draftId: string,
    _input: ConfirmDraftInput
  ): Promise<{ conversation: ConversationDetail; ticket: TicketRecord }> {
    throw new HttpApiError(
      501,
      "NOT_IMPLEMENTED_YET",
      "Ticket confirmation connects to the backend in Milestone 12."
    );
  }

  async submitFeedback(
    _conversationId: string,
    _messageId: string,
    _input: FeedbackInput
  ): Promise<ConversationDetail> {
    throw new HttpApiError(
      501,
      "NOT_IMPLEMENTED_YET",
      "Customer feedback persistence connects to the backend in Milestone 15."
    );
  }

  async listTickets(): Promise<TicketRecord[]> {
    return [];
  }

  async getTicket(): Promise<TicketRecord> {
    throw new HttpApiError(
      501,
      "NOT_IMPLEMENTED_YET",
      "Customer ticket endpoints connect to the backend in Milestone 12."
    );
  }
}

export const httpShopperService = new HttpShopperService();
