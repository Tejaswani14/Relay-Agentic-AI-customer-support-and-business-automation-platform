import { clone, mockSharedStore } from "./mockSharedStore";
import {
  StaleVersionError,
  type StaffService,
  type StaffTicketDetail,
  type StaffTicketFilter,
} from "./staffService";
import type { ChatMessageRecord, SupportQueue } from "./supportService";

const delay = (ms = 140) => new Promise<void>((resolve) => setTimeout(resolve, ms));

class MockStaffService implements StaffService {
  readonly isPrototypeMode = true;

  setSimulateStaleClaim(enabled: boolean): void {
    mockSharedStore.simulateStaleClaim = enabled;
  }

  getSimulateStaleClaim(): boolean {
    return mockSharedStore.simulateStaleClaim;
  }

  setSimulateNextReplyFailure(enabled: boolean): void {
    mockSharedStore.simulateNextReplyFailure = enabled;
  }

  getSimulateNextReplyFailure(): boolean {
    return mockSharedStore.simulateNextReplyFailure;
  }

  private requireStaff() {
    const user = mockSharedStore.requireSession();
    if (user.role !== "staff") {
      throw new Error("Support representative access required.");
    }
    return user;
  }

  private syncToShopperConversation(ticket: StaffTicketDetail, convState: "WAITING_FOR_REP" | "HUMAN_ACTIVE" | "RESOLVED"): void {
    const convMap = mockSharedStore.getUserConvMap(ticket.customer_id);
    const conv = convMap.get(ticket.conversation_id);
    if (conv) {
      conv.state = convState;
      conv.updated_at = ticket.updated_at;
      conv.messages = clone(ticket.conversation_messages);
    }
  }

  async listTickets(filters?: StaffTicketFilter): Promise<StaffTicketDetail[]> {
    await delay(120);
    const staff = this.requireStaff();
    const allowedQueues = new Set(staff.queues ?? ["Shipping", "Returns", "Billing", "General"]);

    const status = filters?.status ?? "ALL";
    const queue = filters?.queue ?? "ALL";
    const assignment = filters?.assignment ?? "ALL";
    const search = filters?.search?.trim().toLowerCase() ?? "";
    const sort = filters?.sort ?? "OLDEST";

    const list = Array.from(mockSharedStore.tickets.values())
      .filter((ticket) => allowedQueues.has(ticket.queue))
      .filter((ticket) => (status === "ALL" ? true : ticket.status === status))
      .filter((ticket) => (queue === "ALL" ? true : ticket.queue === queue))
      .filter((ticket) => {
        if (assignment === "MINE") return ticket.assignee_id === staff.actor_id;
        if (assignment === "UNASSIGNED") return ticket.assignee_id === null;
        return true;
      })
      .filter((ticket) => {
        if (!search) return true;
        return (
          ticket.id.toLowerCase().includes(search) ||
          ticket.category.toLowerCase().includes(search) ||
          ticket.customer_display_name.toLowerCase().includes(search) ||
          (ticket.order_id?.toLowerCase().includes(search) ?? false)
        );
      })
      .sort((a, b) => {
        if (sort === "NEWEST") {
          return b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id);
        }
        return a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id);
      });

    return list.map(clone);
  }

  async getTicket(ticketId: string): Promise<StaffTicketDetail> {
    await delay(100);
    const staff = this.requireStaff();
    const ticket = mockSharedStore.tickets.get(ticketId);
    const allowedQueues = new Set(staff.queues ?? ["Shipping", "Returns", "Billing", "General"]);
    if (!ticket || !allowedQueues.has(ticket.queue)) {
      throw new Error("Ticket not found or outside your assigned queues.");
    }
    ticket.unread_by_staff = false;
    return clone(ticket);
  }

  async claimTicket(ticketId: string, expectedVersion: number): Promise<StaffTicketDetail> {
    await delay(180);
    const staff = this.requireStaff();
    const ticket = mockSharedStore.tickets.get(ticketId);
    if (!ticket) {
      throw new Error("Ticket not found.");
    }

    if (mockSharedStore.simulateStaleClaim) {
      mockSharedStore.simulateStaleClaim = false;
      ticket.version += 1;
      ticket.status = "IN_PROGRESS";
      ticket.assignee_id = "S002";
      ticket.assignee_name = "Ananya Rao";
      ticket.updated_at = new Date().toISOString();
      ticket.events.push({
        id: `evt-${++mockSharedStore.eventSeq}`,
        ticket_id: ticket.id,
        actor_role: "staff",
        actor_name: "Ananya Rao",
        action: "CLAIMED",
        text: `Case claimed in ${ticket.queue} queue.`,
        created_at: ticket.updated_at,
      });
      this.syncToShopperConversation(ticket, "HUMAN_ACTIVE");
      throw new StaleVersionError(
        "This case was claimed by another representative. The inbox has been refreshed."
      );
    }

    if (ticket.status !== "OPEN" || ticket.assignee_id !== null || ticket.version !== expectedVersion) {
      throw new StaleVersionError("This case changed before your claim completed.");
    }

    const now = new Date().toISOString();
    ticket.status = "IN_PROGRESS";
    ticket.assignee_id = staff.actor_id;
    ticket.assignee_name = staff.display_name;
    ticket.version += 1;
    ticket.updated_at = now;
    ticket.unread_by_staff = false;
    ticket.events.push({
      id: `evt-${++mockSharedStore.eventSeq}`,
      ticket_id: ticket.id,
      actor_role: "staff",
      actor_name: staff.display_name,
      action: "CLAIMED",
      text: `Claimed in ${ticket.queue} queue.`,
      created_at: now,
    });

    this.syncToShopperConversation(ticket, "HUMAN_ACTIVE");
    return clone(ticket);
  }

  async sendPublicReply(
    ticketId: string,
    input: { expected_version: number; text: string; client_reply_id: string }
  ): Promise<StaffTicketDetail> {
    await delay(200);
    const staff = this.requireStaff();
    const ticket = mockSharedStore.tickets.get(ticketId);
    if (!ticket) {
      throw new Error("Ticket not found.");
    }

    const replayKey = `${ticketId}:${input.client_reply_id}`;
    if (mockSharedStore.replayReplies.has(replayKey)) {
      return clone(ticket);
    }

    if (ticket.status !== "IN_PROGRESS") {
      throw new Error("Claim this ticket before sending a public reply.");
    }
    if (ticket.assignee_id !== staff.actor_id) {
      throw new Error("Only the currently assigned representative can reply.");
    }
    if (ticket.version !== input.expected_version) {
      throw new StaleVersionError();
    }

    const trimmed = input.text.trim();
    if (!trimmed) {
      throw new Error("Reply text cannot be empty.");
    }

    if (mockSharedStore.simulateNextReplyFailure) {
      mockSharedStore.simulateNextReplyFailure = false;
      throw new Error("Unable to send reply due to a temporary network error.");
    }

    const now = new Date().toISOString();
    const staffMsg: ChatMessageRecord = {
      id: `msg-${++mockSharedStore.msgSeq}`,
      conversation_id: ticket.conversation_id,
      sender_role: "staff",
      sender_label: `${staff.display_name} · ${ticket.queue} Support`,
      text: trimmed,
      sent_at: now,
      client_message_id: input.client_reply_id,
      delivery_state: "sent",
    };

    ticket.conversation_messages.push(staffMsg);
    ticket.version += 1;
    ticket.updated_at = now;
    ticket.last_message_preview = trimmed;
    ticket.events.push({
      id: `evt-${++mockSharedStore.eventSeq}`,
      ticket_id: ticket.id,
      actor_role: "staff",
      actor_name: staff.display_name,
      action: "REPLIED",
      text: "Sent public reply to shopper.",
      created_at: now,
    });

    mockSharedStore.replayReplies.add(replayKey);
    this.syncToShopperConversation(ticket, "HUMAN_ACTIVE");
    return clone(ticket);
  }

  async addInternalNote(
    ticketId: string,
    input: { expected_version: number; text: string }
  ): Promise<StaffTicketDetail> {
    await delay(140);
    const staff = this.requireStaff();
    const ticket = mockSharedStore.tickets.get(ticketId);
    if (!ticket) {
      throw new Error("Ticket not found.");
    }
    if (ticket.status !== "IN_PROGRESS" || ticket.assignee_id !== staff.actor_id) {
      throw new Error("Only the assigned representative can add internal notes.");
    }
    if (ticket.version !== input.expected_version) {
      throw new StaleVersionError();
    }
    const trimmed = input.text.trim();
    if (!trimmed) {
      throw new Error("Internal note cannot be empty.");
    }

    const now = new Date().toISOString();
    ticket.internal_notes.push({
      id: `note-${++mockSharedStore.eventSeq}`,
      ticket_id: ticket.id,
      author_id: staff.actor_id,
      author_name: staff.display_name,
      text: trimmed,
      created_at: now,
    });
    ticket.version += 1;
    ticket.updated_at = now;
    return clone(ticket);
  }

  async reassignTicket(
    ticketId: string,
    input: { expected_version: number; destination_queue: SupportQueue; reason: string }
  ): Promise<StaffTicketDetail> {
    await delay(180);
    const staff = this.requireStaff();
    const ticket = mockSharedStore.tickets.get(ticketId);
    if (!ticket) {
      throw new Error("Ticket not found.");
    }
    if (ticket.status !== "IN_PROGRESS" || ticket.assignee_id !== staff.actor_id) {
      throw new Error("Only the assigned representative can reassign this ticket.");
    }
    if (ticket.version !== input.expected_version) {
      throw new StaleVersionError();
    }
    const reason = input.reason.trim();
    if (!reason) {
      throw new Error("A reassignment reason is required.");
    }

    const now = new Date().toISOString();
    const previousQueue = ticket.queue;
    ticket.queue = input.destination_queue;
    ticket.status = "OPEN";
    ticket.assignee_id = null;
    ticket.assignee_name = null;
    ticket.version += 1;
    ticket.updated_at = now;
    ticket.unread_by_staff = true;
    ticket.events.push({
      id: `evt-${++mockSharedStore.eventSeq}`,
      ticket_id: ticket.id,
      actor_role: "staff",
      actor_name: staff.display_name,
      action: "REASSIGNED",
      text: `Transferred from ${previousQueue} to ${input.destination_queue}. Reason: ${reason}`,
      created_at: now,
    });

    this.syncToShopperConversation(ticket, "WAITING_FOR_REP");
    return clone(ticket);
  }

  async resolveTicket(
    ticketId: string,
    input: { expected_version: number; resolution_note?: string }
  ): Promise<StaffTicketDetail> {
    await delay(180);
    const staff = this.requireStaff();
    const ticket = mockSharedStore.tickets.get(ticketId);
    if (!ticket) {
      throw new Error("Ticket not found.");
    }
    if (ticket.status !== "IN_PROGRESS" || ticket.assignee_id !== staff.actor_id) {
      throw new Error("Only the assigned representative can resolve this ticket.");
    }
    if (ticket.version !== input.expected_version) {
      throw new StaleVersionError();
    }

    const hasPublicStaffReply = ticket.conversation_messages.some(
      (msg) => msg.sender_role === "staff"
    );
    const note = input.resolution_note?.trim() ?? "";
    if (!hasPublicStaffReply && !note) {
      throw new Error(
        "Send a public reply or provide a resolution note before resolving this ticket."
      );
    }

    const now = new Date().toISOString();
    if (note) {
      ticket.conversation_messages.push({
        id: `msg-${++mockSharedStore.msgSeq}`,
        conversation_id: ticket.conversation_id,
        sender_role: "staff",
        sender_label: `${staff.display_name} · ${ticket.queue} Support`,
        text: note,
        sent_at: now,
        client_message_id: `resolve-${mockSharedStore.msgSeq}`,
        delivery_state: "sent",
      });
      ticket.last_message_preview = note;
    }

    ticket.status = "RESOLVED";
    ticket.resolved_at = now;
    ticket.updated_at = now;
    ticket.version += 1;
    ticket.events.push({
      id: `evt-${++mockSharedStore.eventSeq}`,
      ticket_id: ticket.id,
      actor_role: "staff",
      actor_name: staff.display_name,
      action: "RESOLVED",
      text: note ? `Resolved: ${note}` : "Marked resolved after public reply.",
      created_at: now,
    });

    this.syncToShopperConversation(ticket, "RESOLVED");
    return clone(ticket);
  }
}

export const mockStaffService = new MockStaffService();
