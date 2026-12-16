from __future__ import annotations

from collections.abc import Callable
from datetime import datetime

from fastapi import APIRouter, Body, Depends, Header, Query, Response
from sqlalchemy.orm import Session

from backend.app.api.deps import (
    commit_db_session,
    get_clock,
    get_db,
    get_message_rate_limiter,
    get_request_id,
    get_response_engine,
    get_write_db,
    require_csrf,
    require_shopper,
)
from backend.app.schemas.conversations import (
    ConversationDetailResponse,
    CreateConversationRequest,
    PaginatedConversationsResponse,
    SendMessageRequest,
    SendMessageResponse,
)
from backend.app.services.auth_service import AuthenticatedActor
from backend.app.services.authorization import ensure_role
from backend.app.services.conversation_service import (
    create_conversation,
    get_conversation_detail,
    list_conversations,
    send_customer_message,
)
from backend.app.services.response_engine import ResponseEngine
from backend.app.services.security import AccountRateLimiter

router = APIRouter(prefix="/api/v1", tags=["conversations"])


def require_shopper_csrf(
    actor: AuthenticatedActor = Depends(require_csrf),
) -> AuthenticatedActor:
    """Enforce both active shopper role and valid Origin + X-CSRF-Token on writes."""
    ensure_role(actor, ("shopper",))
    return actor


@router.post("/conversations", response_model=ConversationDetailResponse)
def create_shopper_conversation(
    response: Response,
    _payload: CreateConversationRequest = Body(default_factory=CreateConversationRequest),
    actor: AuthenticatedActor = Depends(require_shopper_csrf),
    db: Session = Depends(get_write_db),
    clock: Callable[[], datetime] = Depends(get_clock),
    request_id: str = Depends(get_request_id),
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
) -> ConversationDetailResponse:
    """Create a new BOT_ACTIVE conversation (returns 201, or 200 on Idempotency-Key replay)."""
    detail, replayed = create_conversation(
        db,
        actor,
        idempotency_key=idempotency_key,
        clock=clock,
    )
    commit_db_session(db, request_id=request_id)
    response.status_code = 200 if replayed else 201
    return detail


@router.get("/conversations", response_model=PaginatedConversationsResponse)
def get_shopper_conversations(
    cursor: str | None = Query(default=None),
    limit: int = Query(default=25, ge=1, le=100),
    actor: AuthenticatedActor = Depends(require_shopper),
    db: Session = Depends(get_db),
) -> PaginatedConversationsResponse:
    """Return cursor-paginated non-empty conversations belonging to the signed-in shopper."""
    return list_conversations(db, actor, cursor=cursor, limit=limit)


@router.get("/conversations/{conversation_id}", response_model=ConversationDetailResponse)
def get_shopper_conversation_detail(
    conversation_id: str,
    cursor: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=100),
    actor: AuthenticatedActor = Depends(require_shopper),
    db: Session = Depends(get_db),
) -> ConversationDetailResponse:
    """Return an owned conversation and its chronological public messages."""
    return get_conversation_detail(db, actor, conversation_id, cursor=cursor, limit=limit)


@router.post("/conversations/{conversation_id}/messages", response_model=SendMessageResponse)
def post_shopper_message(
    conversation_id: str,
    payload: SendMessageRequest,
    actor: AuthenticatedActor = Depends(require_shopper_csrf),
    db: Session = Depends(get_write_db),
    clock: Callable[[], datetime] = Depends(get_clock),
    request_id: str = Depends(get_request_id),
    response_engine: ResponseEngine = Depends(get_response_engine),
    message_rate_limiter: AccountRateLimiter = Depends(get_message_rate_limiter),
) -> SendMessageResponse:
    """Persist a validated, idempotent shopper turn cleanly in SQLite."""
    result = send_customer_message(
        db,
        actor,
        conversation_id,
        client_message_id=payload.client_message_id,
        text=payload.text,
        response_engine=response_engine,
        rate_limiter=message_rate_limiter,
        clock=clock,
    )
    commit_db_session(db, request_id=request_id)
    return result
