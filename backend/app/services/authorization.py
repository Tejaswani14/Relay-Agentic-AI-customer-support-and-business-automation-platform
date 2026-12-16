from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.app.models import Conversation, Order, Ticket
from backend.app.services.auth_service import AuthenticatedActor
from backend.app.services.security import ApiError


def ensure_role(actor: AuthenticatedActor, allowed_roles: tuple[str, ...]) -> AuthenticatedActor:
    """Verify the authenticated actor holds one of the permitted roles."""
    if actor.role not in allowed_roles:
        raise ApiError(403, "FORBIDDEN", "You do not have permission to perform this action.")
    return actor


def ensure_queue_membership(actor: AuthenticatedActor, queue_name: str) -> AuthenticatedActor:
    """Verify support staff membership in the requested support queue."""
    ensure_role(actor, ("staff",))
    if queue_name not in actor.queues:
        raise ApiError(
            403,
            "FORBIDDEN",
            "You are not authorized to access this support queue.",
        )
    return actor


def get_authorized_order(db: Session, actor: AuthenticatedActor, order_ref: str) -> Order:
    """
    Single shared order-access enforcement for API and future AI tools.

    - Shoppers receive indistinguishable 404 errors for nonexistent and foreign orders.
    - Support staff may only inspect orders linked to a ticket inside their authorized queues.
    - Administrators cannot directly access private shopper order records.
    """
    if actor.role == "admin":
        raise ApiError(
            403,
            "FORBIDDEN",
            "Administrators cannot browse individual customer orders.",
        )

    normalized_ref = order_ref.strip().upper()
    if actor.role == "shopper":
        order = db.scalar(
            select(Order).where(
                Order.order_id == normalized_ref,
                Order.customer_id == actor.actor_id,
            )
        )
        if order is None:
            raise ApiError(404, "NOT_FOUND", "Order not found.")
        return order

    if actor.role == "staff":
        if not actor.queues:
            raise ApiError(404, "NOT_FOUND", "Order not found.")
        order = db.scalar(
            select(Order)
            .join(Ticket, Ticket.order_id == Order.order_id)
            .where(
                Order.order_id == normalized_ref,
                Ticket.queue.in_(actor.queues),
            )
        )
        if order is None:
            raise ApiError(404, "NOT_FOUND", "Order not found.")
        return order

    raise ApiError(403, "FORBIDDEN", "Access denied.")


def get_authorized_conversation(
    db: Session,
    actor: AuthenticatedActor,
    conversation_id: str,
) -> Conversation:
    """Enforce conversation ownership for shoppers and ticket-queue scoping for staff."""
    if actor.role == "admin":
        raise ApiError(
            403,
            "FORBIDDEN",
            "Administrators cannot access private customer conversations.",
        )

    if actor.role == "shopper":
        conv = db.scalar(
            select(Conversation).where(
                Conversation.conversation_id == conversation_id,
                Conversation.customer_id == actor.actor_id,
            )
        )
        if conv is None:
            raise ApiError(404, "NOT_FOUND", "Conversation not found.")
        return conv

    if actor.role == "staff":
        if not actor.queues:
            raise ApiError(404, "NOT_FOUND", "Conversation not found.")
        conv = db.scalar(
            select(Conversation)
            .join(Ticket, Ticket.conversation_id == Conversation.conversation_id)
            .where(
                Conversation.conversation_id == conversation_id,
                Ticket.queue.in_(actor.queues),
            )
        )
        if conv is None:
            raise ApiError(404, "NOT_FOUND", "Conversation not found.")
        return conv

    raise ApiError(403, "FORBIDDEN", "Access denied.")


def get_authorized_ticket(
    db: Session,
    actor: AuthenticatedActor,
    ticket_id: str,
    *,
    require_assignee: bool = False,
) -> Ticket:
    """
    Enforce ticket visibility and mutation authority:
    - Shoppers can read only their own tickets and cannot perform staff mutations.
    - Support staff can view tickets in their assigned queues, and mutations require current ownership.
    - Administrators cannot inspect or mutate individual customer support tickets.
    """
    if actor.role == "admin":
        raise ApiError(
            403,
            "FORBIDDEN",
            "Administrators cannot access private support tickets.",
        )

    if actor.role == "shopper":
        if require_assignee:
            raise ApiError(403, "FORBIDDEN", "Only assigned support staff can modify this ticket.")
        ticket = db.scalar(
            select(Ticket).where(
                Ticket.ticket_id == ticket_id,
                Ticket.customer_id == actor.actor_id,
            )
        )
        if ticket is None:
            raise ApiError(404, "NOT_FOUND", "Ticket not found.")
        return ticket

    if actor.role == "staff":
        ticket = db.scalar(select(Ticket).where(Ticket.ticket_id == ticket_id))
        if ticket is None:
            raise ApiError(404, "NOT_FOUND", "Ticket not found.")
        if ticket.queue not in actor.queues:
            raise ApiError(
                403,
                "FORBIDDEN",
                "You are not authorized for this ticket's support queue.",
            )
        if require_assignee and ticket.assignee_id != actor.actor_id:
            raise ApiError(
                403,
                "FORBIDDEN",
                "Only the currently assigned representative can perform this action.",
            )
        return ticket

    raise ApiError(403, "FORBIDDEN", "Access denied.")
