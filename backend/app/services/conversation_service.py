from __future__ import annotations

import base64
import hashlib
import json
from collections.abc import Callable
from datetime import datetime
from uuid import uuid4

from sqlalchemy import exists, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from backend.app.models import Conversation, Message, ReplayKey, Ticket, TicketDraft
from backend.app.models.base import format_utc_iso, parse_utc_iso, utc_now
from backend.app.schemas.conversations import (
    ConversationDetailResponse,
    ConversationDraftSummary,
    ConversationSummaryResponse,
    MessageResponse,
    PaginatedConversationsResponse,
    SendMessageResponse,
)
from backend.app.services.auth_service import AuthenticatedActor
from backend.app.services.authorization import get_authorized_conversation
from backend.app.services.response_engine import ResponseEngine
from backend.app.services.security import AccountRateLimiter, ApiError


def _encode_cursor(payload: dict[str, str]) -> str:
    raw = json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
    return base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")


def _decode_cursor(token: str) -> dict[str, str]:
    try:
        padded = token + "=" * (-len(token) % 4)
        decoded = json.loads(base64.urlsafe_b64decode(padded.encode("ascii")).decode("utf-8"))
        if not isinstance(decoded, dict):
            raise ValueError("Cursor payload is not an object")
        return {str(k): str(v) for k, v in decoded.items()}
    except Exception as exc:
        raise ApiError(422, "INVALID_CURSOR", "Invalid pagination cursor.") from exc


def _derive_title_from_text(text: str) -> str:
    single_line = " ".join(text.split())
    if len(single_line) <= 60:
        return single_line
    return f"{single_line[:57].rstrip()}..."


def _serialize_message(msg: Message) -> MessageResponse:
    source_ids: list[dict] = []
    if msg.source_ids_json:
        try:
            parsed = json.loads(msg.source_ids_json)
            if isinstance(parsed, list):
                source_ids = parsed
        except json.JSONDecodeError:
            source_ids = []

    return MessageResponse(
        message_id=msg.message_id,
        conversation_id=msg.conversation_id,
        sender_role=msg.sender_role,  # type: ignore[arg-type]
        text=msg.text,
        sent_at=format_utc_iso(msg.sent_at),
        client_message_id=msg.client_message_id,
        processing_status=msg.processing_status,  # type: ignore[arg-type]
        citations=source_ids,
        order_card=None,
        ai_metadata=None,
    )


def _serialize_draft(draft: TicketDraft | None) -> ConversationDraftSummary | None:
    if draft is None:
        return None
    return ConversationDraftSummary(
        draft_id=draft.draft_id,
        version=draft.version,
        category=draft.category,
        queue=draft.queue,
        order_id=draft.order_id,
        summary=draft.summary,
        status=draft.status,  # type: ignore[arg-type]
        expires_at=format_utc_iso(draft.expires_at),
    )


def create_conversation(
    db: Session,
    actor: AuthenticatedActor,
    *,
    idempotency_key: str | None = None,
    clock: Callable[[], datetime] = utc_now,
) -> tuple[ConversationDetailResponse, bool]:
    """Create a new BOT_ACTIVE conversation with optional idempotency replay protection."""
    scope = "POST:/api/v1/conversations"
    request_digest = hashlib.sha256(scope.encode("utf-8")).hexdigest()

    cleaned_key = idempotency_key.strip() if idempotency_key else None
    if cleaned_key:
        existing_replay = db.scalar(
            select(ReplayKey).where(
                ReplayKey.actor_id == actor.actor_id,
                ReplayKey.scope == scope,
                ReplayKey.idempotency_key == cleaned_key,
            )
        )
        if existing_replay is not None:
            if existing_replay.request_digest != request_digest:
                raise ApiError(
                    409,
                    "IDEMPOTENCY_CONFLICT",
                    "Idempotency key was already used with a different request.",
                )
            cached = json.loads(existing_replay.response_body_json)
            conv_id = cached["conversation_id"]
            return get_conversation_detail(db, actor, conv_id), True

    now = clock()
    conv = Conversation(
        conversation_id=f"conv-{uuid4().hex[:12]}",
        customer_id=actor.actor_id,
        title="New support conversation",
        state="BOT_ACTIVE",
        verified_order_id=None,
        version=1,
        data_origin="live",
        created_at=now,
        updated_at=now,
    )
    db.add(conv)
    db.flush()

    detail = ConversationDetailResponse(
        conversation_id=conv.conversation_id,
        title=conv.title,
        state="BOT_ACTIVE",
        version=conv.version,
        verified_order_id=None,
        ticket_id=None,
        draft=None,
        created_at=format_utc_iso(conv.created_at),
        updated_at=format_utc_iso(conv.updated_at),
        messages=[],
        next_cursor=None,
    )

    if cleaned_key:
        try:
            with db.begin_nested():
                db.add(
                    ReplayKey(
                        replay_id=f"rep-{uuid4().hex[:12]}",
                        actor_id=actor.actor_id,
                        scope=scope,
                        idempotency_key=cleaned_key,
                        request_digest=request_digest,
                        response_status=201,
                        response_body_json=json.dumps({"conversation_id": conv.conversation_id}),
                        created_at=now,
                    )
                )
                db.flush()
        except IntegrityError:
            winner = db.scalar(
                select(ReplayKey).where(
                    ReplayKey.actor_id == actor.actor_id,
                    ReplayKey.scope == scope,
                    ReplayKey.idempotency_key == cleaned_key,
                )
            )
            if winner is not None and winner.request_digest == request_digest:
                winner_id = json.loads(winner.response_body_json)["conversation_id"]
                return get_conversation_detail(db, actor, winner_id), True
            raise ApiError(409, "IDEMPOTENCY_CONFLICT", "Duplicate idempotency key conflict.")

    return detail, False


def list_conversations(
    db: Session,
    actor: AuthenticatedActor,
    *,
    cursor: str | None = None,
    limit: int = 25,
) -> PaginatedConversationsResponse:
    """List non-empty conversations owned by the authenticated shopper ordered by recent activity."""
    has_public_msg = exists(
        select(Message.message_id).where(
            Message.conversation_id == Conversation.conversation_id,
            Message.visibility == "public",
        )
    )
    has_draft = exists(
        select(TicketDraft.draft_id).where(
            TicketDraft.conversation_id == Conversation.conversation_id
        )
    )
    has_ticket = exists(
        select(Ticket.ticket_id).where(Ticket.conversation_id == Conversation.conversation_id)
    )

    stmt = select(Conversation).where(
        Conversation.customer_id == actor.actor_id,
        or_(has_public_msg, has_draft, has_ticket),
    )

    if cursor:
        parsed = _decode_cursor(cursor)
        if "u" not in parsed or "id" not in parsed:
            raise ApiError(422, "INVALID_CURSOR", "Invalid pagination cursor.")
        try:
            c_ts = parse_utc_iso(parsed["u"])
        except ValueError as exc:
            raise ApiError(422, "INVALID_CURSOR", "Invalid pagination cursor timestamp.") from exc
        c_id = parsed["id"]
        stmt = stmt.where(
            (Conversation.updated_at < c_ts)
            | ((Conversation.updated_at == c_ts) & (Conversation.conversation_id < c_id))
        )

    rows = db.scalars(
        stmt.order_by(Conversation.updated_at.desc(), Conversation.conversation_id.desc()).limit(
            limit + 1
        )
    ).all()

    has_more = len(rows) > limit
    page_rows = list(rows[:limit])

    if not page_rows:
        return PaginatedConversationsResponse(items=[], next_cursor=None)

    conv_ids = [c.conversation_id for c in page_rows]

    # Batch fetch latest public message previews & linked ticket IDs (zero N+1 queries)
    ticket_pairs = db.execute(
        select(Ticket.conversation_id, Ticket.ticket_id).where(Ticket.conversation_id.in_(conv_ids))
    ).all()
    ticket_by_conv = {cid: tid for cid, tid in ticket_pairs}

    msg_rows = db.scalars(
        select(Message)
        .where(Message.conversation_id.in_(conv_ids), Message.visibility == "public")
        .order_by(Message.sent_at.desc(), Message.message_id.desc())
    ).all()
    preview_by_conv: dict[str, str] = {}
    for m in msg_rows:
        if m.conversation_id not in preview_by_conv:
            preview_by_conv[m.conversation_id] = m.text

    items = [
        ConversationSummaryResponse(
            conversation_id=c.conversation_id,
            title=c.title,
            last_message_preview=preview_by_conv.get(c.conversation_id),
            state=c.state,  # type: ignore[arg-type]
            verified_order_id=c.verified_order_id,
            ticket_id=ticket_by_conv.get(c.conversation_id),
            version=c.version,
            created_at=format_utc_iso(c.created_at),
            updated_at=format_utc_iso(c.updated_at),
        )
        for c in page_rows
    ]

    next_cursor = (
        _encode_cursor(
            {
                "u": format_utc_iso(page_rows[-1].updated_at),
                "id": page_rows[-1].conversation_id,
            }
        )
        if has_more
        else None
    )
    return PaginatedConversationsResponse(items=items, next_cursor=next_cursor)


def get_conversation_detail(
    db: Session,
    actor: AuthenticatedActor,
    conversation_id: str,
    *,
    cursor: str | None = None,
    limit: int = 50,
) -> ConversationDetailResponse:
    """Return verified conversation metadata and chronological public messages (excluding internal notes)."""
    conv = get_authorized_conversation(db, actor, conversation_id)

    msg_stmt = select(Message).where(
        Message.conversation_id == conv.conversation_id,
        Message.visibility == "public",
    )

    if cursor:
        parsed = _decode_cursor(cursor)
        if "s" not in parsed or "id" not in parsed:
            raise ApiError(422, "INVALID_CURSOR", "Invalid pagination cursor.")
        try:
            c_ts = parse_utc_iso(parsed["s"])
        except ValueError as exc:
            raise ApiError(422, "INVALID_CURSOR", "Invalid pagination cursor timestamp.") from exc
        c_id = parsed["id"]
        msg_stmt = msg_stmt.where(
            (Message.sent_at > c_ts)
            | ((Message.sent_at == c_ts) & (Message.message_id > c_id))
        )

    msgs = db.scalars(
        msg_stmt.order_by(Message.sent_at.asc(), Message.message_id.asc()).limit(limit + 1)
    ).all()
    has_more = len(msgs) > limit
    page_msgs = list(msgs[:limit])

    ticket_id = db.scalar(
        select(Ticket.ticket_id).where(Ticket.conversation_id == conv.conversation_id)
    )
    pending_draft = db.scalar(
        select(TicketDraft)
        .where(
            TicketDraft.conversation_id == conv.conversation_id,
            TicketDraft.status == "PENDING",
        )
        .order_by(TicketDraft.created_at.desc())
    )

    next_cursor = (
        _encode_cursor(
            {
                "s": format_utc_iso(page_msgs[-1].sent_at),
                "id": page_msgs[-1].message_id,
            }
        )
        if has_more and page_msgs
        else None
    )

    return ConversationDetailResponse(
        conversation_id=conv.conversation_id,
        title=conv.title,
        state=conv.state,  # type: ignore[arg-type]
        version=conv.version,
        verified_order_id=conv.verified_order_id,
        ticket_id=ticket_id,
        draft=_serialize_draft(pending_draft),
        created_at=format_utc_iso(conv.created_at),
        updated_at=format_utc_iso(conv.updated_at),
        messages=[_serialize_message(m) for m in page_msgs],
        next_cursor=next_cursor,
    )


def send_customer_message(
    db: Session,
    actor: AuthenticatedActor,
    conversation_id: str,
    *,
    client_message_id: str,
    text: str,
    response_engine: ResponseEngine,
    rate_limiter: AccountRateLimiter,
    clock: Callable[[], datetime] = utc_now,
) -> SendMessageResponse:
    """
    Persist a shopper message with DB-backed idempotency (conversation_id + client_message_id),
    request digest verification, read-only enforcement on RESOLVED chats, and rate limiting.
    """
    conv = get_authorized_conversation(db, actor, conversation_id)

    trimmed = text.strip()
    request_digest = hashlib.sha256(trimmed.encode("utf-8")).hexdigest()

    existing_msg = db.scalar(
        select(Message).where(
            Message.conversation_id == conv.conversation_id,
            Message.client_message_id == client_message_id,
        )
    )
    if existing_msg is not None:
        if existing_msg.request_digest != request_digest:
            raise ApiError(
                409,
                "IDEMPOTENCY_CONFLICT",
                "This client message identifier was already used with different text.",
            )
        replay_status = (
            "HUMAN_QUEUE"
            if conv.state in ("WAITING_FOR_REP", "HUMAN_ACTIVE")
            else "STORED_NO_ENGINE"
        )
        return SendMessageResponse(
            conversation_id=conv.conversation_id,
            state=conv.state,  # type: ignore[arg-type]
            version=conv.version,
            title=conv.title,
            customer_message=_serialize_message(existing_msg),
            assistant_message=None,
            engine_status=replay_status,  # type: ignore[arg-type]
            replayed=True,
        )

    if conv.state == "RESOLVED":
        raise ApiError(
            409,
            "CONVERSATION_RESOLVED",
            "This conversation is resolved and read-only. Start a new conversation for further help.",
        )

    rate_limiter.check_and_record(actor.actor_id)

    now = clock()
    msg = Message(
        message_id=f"msg-{uuid4().hex[:12]}",
        conversation_id=conv.conversation_id,
        sender_role="shopper",
        sender_id=actor.actor_id,
        visibility="public",
        text=trimmed,
        sent_at=now,
        client_message_id=client_message_id,
        request_digest=request_digest,
        processing_status="COMPLETED",
        data_origin="live",
    )

    try:
        with db.begin_nested():
            db.add(msg)
            db.flush()
    except IntegrityError:
        winner = db.scalar(
            select(Message).where(
                Message.conversation_id == conv.conversation_id,
                Message.client_message_id == client_message_id,
            )
        )
        if winner is not None:
            if winner.request_digest != request_digest:
                raise ApiError(
                    409,
                    "IDEMPOTENCY_CONFLICT",
                    "This client message identifier was already used with different text.",
                )
            replay_status = (
                "HUMAN_QUEUE"
                if conv.state in ("WAITING_FOR_REP", "HUMAN_ACTIVE")
                else "STORED_NO_ENGINE"
            )
            return SendMessageResponse(
                conversation_id=conv.conversation_id,
                state=conv.state,  # type: ignore[arg-type]
                version=conv.version,
                title=conv.title,
                customer_message=_serialize_message(winner),
                assistant_message=None,
                engine_status=replay_status,  # type: ignore[arg-type]
                replayed=True,
            )
        raise

    if conv.title == "New support conversation":
        conv.title = _derive_title_from_text(trimmed)
    conv.updated_at = now
    conv.version += 1
    db.flush()

    engine_result = response_engine.process_turn(db, actor, conv, msg)

    return SendMessageResponse(
        conversation_id=conv.conversation_id,
        state=conv.state,  # type: ignore[arg-type]
        version=conv.version,
        title=conv.title,
        customer_message=_serialize_message(msg),
        assistant_message=(
            _serialize_message(engine_result.assistant_message)
            if engine_result.assistant_message is not None
            else None
        ),
        engine_status=engine_result.engine_status,
        replayed=False,
    )
