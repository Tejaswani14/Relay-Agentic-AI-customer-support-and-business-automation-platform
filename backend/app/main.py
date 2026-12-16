from __future__ import annotations

from collections.abc import Callable
from contextlib import asynccontextmanager
from datetime import datetime
from pathlib import Path
from uuid import uuid4

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from sqlalchemy.exc import SQLAlchemyError

from backend.app.api.auth import router as auth_router
from backend.app.api.conversations import router as conversations_router
from backend.app.api.health import router as health_router
from backend.app.api.knowledge import router as knowledge_router
from backend.app.api.orders import router as orders_router
from backend.app.config import Settings, load_settings
from backend.app.database.session import (
    build_engine,
    build_session_factory,
    build_write_session_factory,
)
from backend.app.models.base import utc_now
from backend.app.schemas.health import ErrorResponse
from backend.app.services.response_engine import PersistenceOnlyResponseEngine, ResponseEngine
from backend.app.services.security import AccountRateLimiter, ApiError, LoginRateLimiter

_PROJECT_ROOT = Path(__file__).resolve().parents[2]
_FRONTEND_DIST = _PROJECT_ROOT / "frontend" / "dist"


def create_app(
    settings: Settings | None = None,
    *,
    clock: Callable[[], datetime] | None = None,
    response_engine: ResponseEngine | None = None,
) -> FastAPI:
    """Build and configure the FastAPI application instance."""
    resolved_settings = settings if settings is not None else load_settings()
    resolved_clock = clock if clock is not None else utc_now

    engine = build_engine(resolved_settings.database_url)
    session_factory = build_session_factory(engine)
    write_session_factory = build_write_session_factory(engine)
    rate_limiter = LoginRateLimiter(
        max_attempts=resolved_settings.login_rate_limit_attempts,
        window_seconds=resolved_settings.login_rate_limit_window_seconds,
        clock=resolved_clock,
    )
    message_rate_limiter = AccountRateLimiter(
        max_requests=resolved_settings.message_rate_limit_per_minute,
        window_seconds=60,
        clock=resolved_clock,
    )
    resolved_engine = response_engine if response_engine is not None else PersistenceOnlyResponseEngine()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        app.state.settings.upload_dir.mkdir(parents=True, exist_ok=True)
        try:
            yield
        finally:
            app.state.engine.dispose()

    application = FastAPI(
        title="Relay Support API",
        version="0.1.0",
        docs_url=None,
        redoc_url=None,
        lifespan=lifespan,
    )
    application.state.settings = resolved_settings
    application.state.engine = engine
    application.state.session_factory = session_factory
    application.state.write_session_factory = write_session_factory
    application.state.clock = resolved_clock
    application.state.rate_limiter = rate_limiter
    application.state.message_rate_limiter = message_rate_limiter
    application.state.response_engine = resolved_engine

    @application.middleware("http")
    async def attach_request_id(request: Request, call_next):
        request_id = f"req-{uuid4().hex[:12]}"
        request.state.request_id = request_id
        response = await call_next(request)
        response.headers["X-Request-ID"] = request_id
        return response

    @application.exception_handler(ApiError)
    async def handle_api_error(request: Request, exc: ApiError) -> JSONResponse:
        request_id: str = getattr(request.state, "request_id", "req-unknown")
        error = ErrorResponse(
            code=exc.code,
            message=exc.message,
            retryable=exc.retryable,
            request_id=request_id,
        )
        headers = {"X-Request-ID": request_id, **exc.headers}
        return JSONResponse(status_code=exc.status_code, content=error.model_dump(), headers=headers)

    @application.exception_handler(RequestValidationError)
    async def handle_validation_error(request: Request, _exc: RequestValidationError) -> JSONResponse:
        request_id: str = getattr(request.state, "request_id", "req-unknown")
        error = ErrorResponse(
            code="VALIDATION_ERROR",
            message="Please check the submitted fields and try again.",
            retryable=False,
            request_id=request_id,
        )
        return JSONResponse(
            status_code=422,
            content=error.model_dump(),
            headers={"X-Request-ID": request_id},
        )

    @application.exception_handler(SQLAlchemyError)
    async def handle_db_error(request: Request, _exc: SQLAlchemyError) -> JSONResponse:
        request_id: str = getattr(request.state, "request_id", "req-unknown")
        error = ErrorResponse(
            code="SERVICE_UNAVAILABLE",
            message="Authentication service is temporarily unavailable.",
            retryable=True,
            request_id=request_id,
        )
        return JSONResponse(
            status_code=503,
            content=error.model_dump(),
            headers={"X-Request-ID": request_id},
        )

    application.include_router(health_router)
    application.include_router(auth_router)
    application.include_router(orders_router)
    application.include_router(conversations_router)
    application.include_router(knowledge_router)

    @application.api_route("/api/{full_path:path}", methods=["GET", "POST", "PUT", "PATCH", "DELETE"])
    async def api_not_found(request: Request, full_path: str) -> JSONResponse:
        request_id: str = getattr(request.state, "request_id", "req-unknown")
        error = ErrorResponse(
            code="NOT_FOUND",
            message="API route not found.",
            retryable=False,
            request_id=request_id,
        )
        return JSONResponse(status_code=404, content=error.model_dump())

    @application.get("/{full_path:path}", include_in_schema=False)
    async def serve_spa(full_path: str):
        if _FRONTEND_DIST.is_dir():
            candidate = (_FRONTEND_DIST / full_path).resolve()
            dist_root = _FRONTEND_DIST.resolve()
            if full_path and candidate.is_file() and dist_root in candidate.parents:
                return FileResponse(candidate)
            index_file = _FRONTEND_DIST / "index.html"
            if index_file.is_file():
                return FileResponse(index_file)

        error = ErrorResponse(
            code="NOT_FOUND",
            message="Resource not found.",
            retryable=False,
            request_id="req-static",
        )
        return JSONResponse(status_code=404, content=error.model_dump())

    return application


app = create_app()
