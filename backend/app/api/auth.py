from __future__ import annotations

from collections.abc import Callable
from datetime import datetime

from fastapi import APIRouter, Depends, Header, Request, Response
from sqlalchemy.orm import Session

from backend.app.api.deps import (
    commit_db_session,
    get_clock,
    get_current_user,
    get_rate_limiter,
    get_request_id,
    get_settings,
    get_write_db,
    verify_request_origin,
)
from backend.app.config import Settings
from backend.app.schemas.auth import LoginRequest, SessionResponse
from backend.app.services.auth_service import (
    AuthenticatedActor,
    login_with_password,
    logout_active_session,
)
from backend.app.services.security import LoginRateLimiter

router = APIRouter(prefix="/api/v1", tags=["auth"])


def _is_https_request(request: Request, settings: Settings) -> bool:
    if settings.session_cookie_secure:
        return True
    if request.url.scheme.lower() == "https":
        return True
    return request.headers.get("x-forwarded-proto", "").strip().lower() == "https"


def _actor_to_response(actor: AuthenticatedActor) -> SessionResponse:
    return SessionResponse(
        actor_id=actor.actor_id,
        display_name=actor.display_name,
        email=actor.email,
        role=actor.role,
        queues=actor.queues,
        runtime_mode=actor.runtime_mode,
        csrf_token=actor.csrf_token,
    )


@router.post("/sessions", response_model=SessionResponse)
def create_session(
    payload: LoginRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_write_db),
    settings: Settings = Depends(get_settings),
    clock: Callable[[], datetime] = Depends(get_clock),
    rate_limiter: LoginRateLimiter = Depends(get_rate_limiter),
    request_id: str = Depends(get_request_id),
) -> SessionResponse:
    """Authenticate email & password, rotate any existing session, and set HttpOnly cookie."""
    verify_request_origin(request, settings)

    client_key = request.client.host if request.client and request.client.host else "local"
    prev_cookie = request.cookies.get(settings.session_cookie_name)

    raw_token, actor = login_with_password(
        db,
        settings,
        rate_limiter,
        email=payload.email,
        password=payload.password,
        client_key=client_key,
        previous_raw_token=prev_cookie,
        clock=clock,
        request_id=request_id,
    )
    commit_db_session(db, request_id=request_id)

    response.set_cookie(
        key=settings.session_cookie_name,
        value=raw_token,
        httponly=True,
        samesite="lax",
        secure=_is_https_request(request, settings),
        path="/",
        max_age=settings.session_absolute_timeout_minutes * 60,
    )
    return _actor_to_response(actor)


@router.get("/session", response_model=SessionResponse)
def get_session(
    actor: AuthenticatedActor = Depends(get_current_user),
) -> SessionResponse:
    """Retrieve the active authenticated user's profile and permissions."""
    return _actor_to_response(actor)


@router.delete("/sessions/current", status_code=204)
def delete_current_session(
    request: Request,
    db: Session = Depends(get_write_db),
    settings: Settings = Depends(get_settings),
    clock: Callable[[], datetime] = Depends(get_clock),
    request_id: str = Depends(get_request_id),
    x_csrf_token: str | None = Header(default=None, alias="X-CSRF-Token"),
) -> Response:
    """Revoke the current server-side session after CSRF validation and clear the cookie."""
    verify_request_origin(request, settings)
    raw_token = request.cookies.get(settings.session_cookie_name)

    logout_active_session(
        db,
        settings,
        raw_token=raw_token,
        csrf_header=x_csrf_token,
        clock=clock,
        request_id=request_id,
    )
    commit_db_session(db, request_id=request_id)

    out = Response(status_code=204)
    out.delete_cookie(
        key=settings.session_cookie_name,
        path="/",
        httponly=True,
        samesite="lax",
        secure=_is_https_request(request, settings),
    )
    return out
