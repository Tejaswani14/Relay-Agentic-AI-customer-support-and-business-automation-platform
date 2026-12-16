from __future__ import annotations

from typing import Literal

import httpx
from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse

from backend.app.config import Settings
from backend.app.database.session import check_database_readiness
from backend.app.schemas.health import ErrorResponse, HealthResponse

router = APIRouter(prefix="/api/v1", tags=["health"])


def resolve_effective_mode(settings: Settings) -> Literal["lite", "local_ai"]:
    """Return effective runtime mode, falling back to lite if local AI is unavailable."""
    if settings.ai_mode != "local_ai":
        return "lite"
    try:
        response = httpx.get(f"{settings.ollama_url}/api/tags", timeout=1.0)
        if response.status_code == 200:
            return "local_ai"
    except httpx.HTTPError:
        pass
    return "lite"


@router.get("/health", response_model=HealthResponse)
def get_health(request: Request) -> HealthResponse | JSONResponse:
    """Report database/FTS5 readiness and effective runtime mode."""
    settings: Settings = request.app.state.settings
    request_id: str = getattr(request.state, "request_id", "req-unknown")

    if not check_database_readiness(settings.database_url):
        error = ErrorResponse(
            code="SERVICE_UNAVAILABLE",
            message="Database is unavailable.",
            retryable=True,
            request_id=request_id,
        )
        return JSONResponse(
            status_code=503,
            content=error.model_dump(),
            headers={"X-Request-ID": request_id},
        )

    return HealthResponse(ready=True, mode=resolve_effective_mode(settings))
