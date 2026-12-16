import type { ConversationState, OrderStatus, TicketStatus } from "./supportService";

/**
 * Standard backend API error envelope returned across all Relay endpoints.
 */
export interface ApiErrorPayload {
  code: string;
  message: string;
  retryable: boolean;
  request_id: string;
}

export type PaymentMethodDto = "UPI" | "CARD" | "COD";
export type PaymentStatusDto = "PENDING" | "PAID" | "FAILED" | "REFUNDED" | "VOID";
export type MessageSenderRoleDto = "shopper" | "assistant" | "staff" | "system";
export type MessageProcessingStatusDto = "PENDING" | "COMPLETED" | "FAILED";
export type EngineStatusDto =
  | "STORED_NO_ENGINE"
  | "HUMAN_QUEUE"
  | "LITE_REPLIED"
  | "LOCAL_AI_REPLIED";

export interface OrderItemSummaryDto {
  line_id: string;
  product_id: string;
  sku: string;
  product_name: string;
  category: string;
  qty: number;
  unit_paise: number;
  line_total_paise: number;
  returnable_at_sale: boolean;
  exchangeable_at_sale: boolean;
}

export interface OrderLookupDto {
  order_id: string;
  status: OrderStatus;
  items: OrderItemSummaryDto[];
  shipping_paise: number;
  total_paise: number;
  payment_method: PaymentMethodDto | null;
  payment_status: PaymentStatusDto | null;
  placed_at: string;
  shipped_at: string | null;
  delivered_at: string | null;
  cancelled_at: string | null;
  eta: string | null;
  updated_at: string;
}

export interface ConversationSummaryDto {
  conversation_id: string;
  title: string;
  last_message_preview: string | null;
  state: ConversationState;
  verified_order_id: string | null;
  ticket_id: string | null;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface PaginatedConversationsDto {
  items: ConversationSummaryDto[];
  next_cursor: string | null;
}

export interface ConversationDraftSummaryDto {
  draft_id: string;
  version: number;
  category: string;
  queue: string;
  order_id: string | null;
  summary: string;
  status: "PENDING" | "CONFIRMED" | "CANCELLED" | "EXPIRED" | TicketStatus;
  expires_at: string;
}

export interface MessageItemDto {
  message_id: string;
  conversation_id: string;
  sender_role: MessageSenderRoleDto;
  text: string;
  sent_at: string;
  client_message_id: string;
  processing_status: MessageProcessingStatusDto;
  citations: Array<Record<string, unknown>>;
  order_card: OrderLookupDto | null;
  ai_metadata: Record<string, unknown> | null;
}

export interface ConversationDetailDto {
  conversation_id: string;
  title: string;
  state: ConversationState;
  version: number;
  verified_order_id: string | null;
  ticket_id: string | null;
  draft: ConversationDraftSummaryDto | null;
  created_at: string;
  updated_at: string;
  messages: MessageItemDto[];
  next_cursor: string | null;
}

export interface SendMessageRequestDto {
  client_message_id: string;
  text: string;
}

export interface SendMessageResponseDto {
  conversation_id: string;
  state: ConversationState;
  version: number;
  title: string;
  customer_message: MessageItemDto;
  assistant_message: MessageItemDto | null;
  engine_status: EngineStatusDto;
  replayed: boolean;
}
