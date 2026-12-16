import type {
  OrderDetails,
  PolicyCitation,
  SupportQueue,
  TicketRecord,
  TicketStatus,
} from "./supportService";

export interface InternalNoteRecord {
  id: string;
  ticket_id: string;
  author_id: string;
  author_name: string;
  text: string;
  created_at: string;
}

export interface StaffTicketDetail extends TicketRecord {
  version: number;
  assignee_id: string | null;
  customer_display_name: string;
  order_details: OrderDetails | null;
  steps_attempted: string[];
  policy_references: PolicyCitation[];
  internal_notes: InternalNoteRecord[];
  unread_by_staff: boolean;
  last_message_preview: string;
}

export interface StaffTicketFilter {
  status?: "ALL" | TicketStatus;
  queue?: "ALL" | SupportQueue;
  assignment?: "ALL" | "MINE" | "UNASSIGNED";
  search?: string;
  sort?: "OLDEST" | "NEWEST";
}

export class StaleVersionError extends Error {
  readonly code = "STALE_VERSION";

  constructor(message = "This case changed. Refresh before continuing.") {
    super(message);
    this.name = "StaleVersionError";
  }
}

export interface StaffService {
  readonly isPrototypeMode: boolean;
  listTickets(filters?: StaffTicketFilter): Promise<StaffTicketDetail[]>;
  getTicket(ticketId: string): Promise<StaffTicketDetail>;
  claimTicket(ticketId: string, expectedVersion: number): Promise<StaffTicketDetail>;
  sendPublicReply(
    ticketId: string,
    input: { expected_version: number; text: string; client_reply_id: string }
  ): Promise<StaffTicketDetail>;
  addInternalNote(
    ticketId: string,
    input: { expected_version: number; text: string }
  ): Promise<StaffTicketDetail>;
  reassignTicket(
    ticketId: string,
    input: { expected_version: number; destination_queue: SupportQueue; reason: string }
  ): Promise<StaffTicketDetail>;
  resolveTicket(
    ticketId: string,
    input: { expected_version: number; resolution_note?: string }
  ): Promise<StaffTicketDetail>;
  setSimulateStaleClaim?(enabled: boolean): void;
  getSimulateStaleClaim?(): boolean;
  setSimulateNextReplyFailure?(enabled: boolean): void;
  getSimulateNextReplyFailure?(): boolean;
}
