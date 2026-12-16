export type UserRole = "shopper" | "staff" | "admin";

export type OrderStatus =
  | "PLACED"
  | "PROCESSING"
  | "IN_TRANSIT"
  | "DELIVERED"
  | "CANCELLED";

export type SupportQueue = "Shipping" | "Returns" | "Billing" | "General";

export type ConversationState =
  | "BOT_ACTIVE"
  | "DRAFT_PENDING"
  | "WAITING_FOR_REP"
  | "HUMAN_ACTIVE"
  | "RESOLVED";

export type TicketStatus = "OPEN" | "IN_PROGRESS" | "RESOLVED";

export interface UserSession {
  actor_id: string;
  email: string;
  display_name: string;
  role: UserRole;
  runtime_mode: "lite" | "local_ai";
  queues?: SupportQueue[];
  csrf_token?: string;
}

export interface OrderLineItem {
  line_id: string;
  product_name: string;
  qty: number;
  unit_paise: number;
  line_total_paise: number;
}

export interface OrderDetails {
  order_id: string;
  customer_id: string;
  product_name: string;
  quantity: number;
  amount_paise: number;
  shipping_paise?: number;
  payment_method?: "UPI" | "CARD" | "COD" | null;
  payment_status?: "PENDING" | "PAID" | "FAILED" | "REFUNDED" | "VOID" | null;
  items?: OrderLineItem[];
  status: OrderStatus;
  placed_at: string;
  shipped_at: string | null;
  delivered_at: string | null;
  cancelled_at: string | null;
  eta: string | null;
  updated_at: string;
}

export interface PolicyCitation {
  id: string;
  document: string;
  version: number;
  section: string;
  section_title: string;
  excerpt: string;
}

export interface TicketDraft {
  id: string;
  conversation_id: string;
  version: number;
  category: string;
  queue: SupportQueue;
  order_id: string | null;
  summary: string;
  expires_at: string;
  status: "PENDING" | "CANCELLED" | "CONFIRMED" | "EXPIRED";
}

export interface ChatMessageRecord {
  id: string;
  conversation_id: string;
  sender_role: "shopper" | "assistant" | "staff";
  sender_label?: string;
  text: string;
  sent_at: string;
  client_message_id: string;
  delivery_state: "sending" | "sent" | "failed";
  citations?: PolicyCitation[];
  order_card?: OrderDetails | null;
  feedback?: "helpful" | "not_helpful" | null;
}

export interface ConversationSummary {
  id: string;
  title: string;
  last_message_preview?: string | null;
  state: ConversationState;
  verified_order_id: string | null;
  ticket_id: string | null;
  version?: number;
  created_at?: string;
  updated_at: string;
}

export interface ConversationDetail extends ConversationSummary {
  messages: ChatMessageRecord[];
  draft: TicketDraft | null;
  next_cursor?: string | null;
}

export interface ConversationPage {
  items: ConversationSummary[];
  next_cursor: string | null;
}

export interface TicketEventRecord {
  id: string;
  ticket_id: string;
  actor_role: "shopper" | "staff" | "system";
  actor_name: string;
  action: "CREATED" | "CLAIMED" | "REPLIED" | "REASSIGNED" | "RESOLVED";
  text: string;
  created_at: string;
}

export interface TicketRecord {
  id: string;
  conversation_id: string;
  customer_id: string;
  order_id: string | null;
  product_name: string | null;
  category: string;
  queue: SupportQueue;
  status: TicketStatus;
  assignee_name: string | null;
  summary: string;
  created_at: string;
  updated_at: string;
  resolved_at: string | null;
  resolution_feedback?: "helpful" | "not_helpful" | null;
  events: TicketEventRecord[];
  conversation_messages: ChatMessageRecord[];
}

export interface SendMessageInput {
  client_message_id: string;
  text: string;
}

export interface UpdateDraftInput {
  version: number;
  summary?: string;
  cancel?: boolean;
}

export interface ConfirmDraftInput {
  version: number;
  idempotency_key: string;
}

export interface FeedbackInput {
  helpful: boolean | null;
}

export interface SupportService {
  readonly isPrototypeMode: boolean;
  readonly isPersistenceOnlyMode?: boolean;
  getSession(): Promise<UserSession | null>;
  signIn(email: string, password: string): Promise<UserSession>;
  signOut(): Promise<void>;
  listConversations(): Promise<ConversationSummary[]>;
  listConversationsPage?(cursor?: string | null, limit?: number): Promise<ConversationPage>;
  createConversation(idempotencyKey?: string): Promise<ConversationDetail>;
  getConversation(conversationId: string): Promise<ConversationDetail>;
  getConversationPage?(
    conversationId: string,
    cursor?: string | null,
    limit?: number
  ): Promise<ConversationDetail>;
  sendMessage(conversationId: string, input: SendMessageInput): Promise<ConversationDetail>;
  getOrder(orderRef: string): Promise<OrderDetails | null>;
  requestSupportDraft(
    conversationId: string,
    options?: { order_id?: string | null; category?: string }
  ): Promise<ConversationDetail>;
  updateDraft(draftId: string, input: UpdateDraftInput): Promise<ConversationDetail>;
  confirmDraft(
    draftId: string,
    input: ConfirmDraftInput
  ): Promise<{ conversation: ConversationDetail; ticket: TicketRecord }>;
  submitFeedback(
    conversationId: string,
    messageId: string,
    input: FeedbackInput
  ): Promise<ConversationDetail>;
  submitTicketFeedback?(ticketId: string, helpful: boolean | null): Promise<TicketRecord>;
  listTickets(filters?: { status?: string; search?: string }): Promise<TicketRecord[]>;
  getTicket(ticketId: string): Promise<TicketRecord>;
  setSimulateNextSendFailure?(enabled: boolean): void;
  getSimulateNextSendFailure?(): boolean;
  resetPrototype?(): Promise<void>;
  onUnauthorized?(listener: () => void): () => void;
}
