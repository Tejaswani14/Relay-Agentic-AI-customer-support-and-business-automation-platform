from __future__ import annotations

import re
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from backend.app.schemas.commerce import OrderLookupResponse

ConversationState = Literal[
    "BOT_ACTIVE",
    "DRAFT_PENDING",
    "WAITING_FOR_REP",
    "HUMAN_ACTIVE",
    "RESOLVED",
]
SenderRole = Literal["shopper", "assistant", "staff", "system"]
ProcessingStatus = Literal["PENDING", "COMPLETED", "FAILED"]
EngineStatus = Literal["STORED_NO_ENGINE", "HUMAN_QUEUE", "LITE_REPLIED", "LOCAL_AI_REPLIED"]

_CLIENT_MSG_ID_RE = re.compile(r"^[A-Za-z0-9._-]{8,64}$")


class CreateConversationRequest(BaseModel):
    """Empty JSON request accepted for POST /conversations (rejects unexpected keys)."""

    model_config = ConfigDict(extra="forbid")


class ConversationSummaryResponse(BaseModel):
    """Non-empty conversation list item for shopper history."""

    model_config = ConfigDict(extra="forbid")

    conversation_id: str
    title: str
    last_message_preview: str | None
    state: ConversationState
    verified_order_id: str | None
    ticket_id: str | None
    version: int
    created_at: str
    updated_at: str


class PaginatedConversationsResponse(BaseModel):
    """Cursor-paginated conversation history response."""

    model_config = ConfigDict(extra="forbid")

    items: list[ConversationSummaryResponse]
    next_cursor: str | None


class ConversationDraftSummary(BaseModel):
    """Pending editable ticket draft attached to a conversation, if any."""

    model_config = ConfigDict(extra="forbid")

    draft_id: str
    version: int
    category: str
    queue: str
    order_id: str | None
    summary: str
    status: Literal["PENDING", "CONFIRMED", "CANCELLED", "EXPIRED"]
    expires_at: str


class MessageResponse(BaseModel):
    """Public message item with placeholders prepared for citations, cards, and AI metadata."""

    model_config = ConfigDict(extra="forbid")

    message_id: str
    conversation_id: str
    sender_role: SenderRole
    text: str
    sent_at: str
    client_message_id: str
    processing_status: ProcessingStatus
    citations: list[dict[str, Any]]
    order_card: OrderLookupResponse | None
    ai_metadata: dict[str, Any] | None


class ConversationDetailResponse(BaseModel):
    """Authenticated shopper conversation timeline with cursor-paginated messages."""

    model_config = ConfigDict(extra="forbid")

    conversation_id: str
    title: str
    state: ConversationState
    version: int
    verified_order_id: str | None
    ticket_id: str | None
    draft: ConversationDraftSummary | None
    created_at: str
    updated_at: str
    messages: list[MessageResponse]
    next_cursor: str | None


class SendMessageRequest(BaseModel):
    """Shopper message submission validated strictly for length and client ID format."""

    model_config = ConfigDict(extra="forbid")

    client_message_id: str = Field(min_length=8, max_length=64)
    text: str = Field(min_length=1, max_length=2000)

    @field_validator("client_message_id")
    @classmethod
    def validate_client_id(cls, value: str) -> str:
        cleaned = value.strip()
        if not _CLIENT_MSG_ID_RE.match(cleaned):
            raise ValueError("Invalid client_message_id format.")
        return cleaned

    @field_validator("text")
    @classmethod
    def validate_text_non_whitespace(cls, value: str) -> str:
        if not value or not value.strip():
            raise ValueError("Message cannot be empty or whitespace only.")
        trimmed = value.strip()
        if len(trimmed) > 2000:
            raise ValueError("Message must not exceed 2,000 characters.")
        return trimmed


class SendMessageResponse(BaseModel):
    """Persisted turn response acknowledging saved customer message and engine status."""

    model_config = ConfigDict(extra="forbid")

    conversation_id: str
    state: ConversationState
    version: int
    title: str
    customer_message: MessageResponse
    assistant_message: MessageResponse | None
    engine_status: EngineStatus
    replayed: bool
