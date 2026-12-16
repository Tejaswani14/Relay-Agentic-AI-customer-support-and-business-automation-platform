from __future__ import annotations

from dataclasses import dataclass
from typing import Protocol

from sqlalchemy.orm import Session

from backend.app.models import Conversation, Message
from backend.app.schemas.conversations import EngineStatus
from backend.app.services.auth_service import AuthenticatedActor


@dataclass(frozen=True)
class EngineTurnResult:
    """Structured result from the configured support response engine."""

    assistant_message: Message | None
    engine_status: EngineStatus


class ResponseEngine(Protocol):
    """Clean extension boundary for Milestone 11 (Lite) and Milestone 14 (Local AI)."""

    def process_turn(
        self,
        db: Session,
        actor: AuthenticatedActor,
        conversation: Conversation,
        customer_message: Message,
    ) -> EngineTurnResult:
        ...


class PersistenceOnlyResponseEngine:
    """
    Milestone 08 response engine placeholder:
    - Never fabricates an AI answer or invokes fake mock logic.
    - Respects human handoff pause states cleanly.
    - Leaves persisted customer message cleanly marked COMPLETED.
    """

    def process_turn(
        self,
        db: Session,
        actor: AuthenticatedActor,
        conversation: Conversation,
        customer_message: Message,
    ) -> EngineTurnResult:
        if conversation.state in ("WAITING_FOR_REP", "HUMAN_ACTIVE"):
            return EngineTurnResult(assistant_message=None, engine_status="HUMAN_QUEUE")
        return EngineTurnResult(assistant_message=None, engine_status="STORED_NO_ENGINE")
