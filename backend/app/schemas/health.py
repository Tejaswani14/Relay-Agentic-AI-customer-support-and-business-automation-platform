from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict


class HealthResponse(BaseModel):
    """Public readiness and effective mode payload for GET /api/v1/health."""

    model_config = ConfigDict(extra="forbid")

    ready: bool
    mode: Literal["lite", "local_ai"]


class ErrorResponse(BaseModel):
    """Standard API error envelope."""

    model_config = ConfigDict(extra="forbid")

    code: str
    message: str
    retryable: bool
    request_id: str
