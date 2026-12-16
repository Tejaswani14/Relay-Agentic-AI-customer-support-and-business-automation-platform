from __future__ import annotations

import logging
from collections.abc import Callable, Iterator
from datetime import datetime, timedelta
from urllib.parse import urlparse

from fastapi import Depends, Header, Request
from sqlalchemy import update
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from backend.app.config import Settings
from backend.app.models.identity import UserSession
from backend.app.services.auth_service import AuthenticatedActor, resolve_active_session
from backend.app.services.authorization import ensure_queue_membership, ensure_role
from backend.app.services.response_engine import ResponseEngine
from backend.app.services.security import (
    AccountRateLimiter,
    ApiError,
    LoginRateLimiter,
    verify_csrf_token,
)

logger = logging.getLogger("relay.db")


def get_settings(request: Request) -> Settings:
    return request.app.state.settings


def get_clock(request: Request) -> Callable[[], datetime]:
    return request.app.state.clock


def get_rate_limiter(request: Request) -> LoginRateLimiter:
    return request.app.state.rate_limiter


def get_message_rate_limiter(request: Request) -> AccountRateLimiter:
    return request.app.state.message_rate_limiter


def get_response_engine(request: Request) -> ResponseEngine:
    return request.app.state.response_engine


def get_request_id(request: Request) -> str:
    return getattr(request.state, "request_id", "req-unknown")


def _managed_db_session(
    request: Request,
    session_factory,
    *,
    is_write_session: bool,
) -> Iterator[Session]:
    """Yield an explicit transactional database session and close it cleanly."""
    request_id = getattr(request.state, "request_id", "req-unknown")
    try:
        db: Session = session_factory()
        db.info["is_write_session"] = is_write_session
    except SQLAlchemyError as exc:
        logger.warning(
            "Database session open failed request_id=%s path=%s exc_type=%s",
            request_id,
            request.url.path,
            type(exc).__name__,
        )
        raise ApiError(
            503,
            "SERVICE_UNAVAILABLE",
            "Database service is unavailable.",
            retryable=True,
        ) from exc

    try:
        yield db
        if db.in_transaction():
            db.commit()
    except ApiError:
        db.rollback()
        raise
    except SQLAlchemyError as exc:
        db.rollback()
        logger.warning(
            "Database error request_id=%s path=%s exc_type=%s",
            request_id,
            request.url.path,
            type(exc).__name__,
        )
        raise ApiError(
            503,
            "SERVICE_UNAVAILABLE",
            "Database operation failed. Please retry shortly.",
            retryable=True,
        ) from exc
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


def get_db(request: Request) -> Iterator[Session]:
    """Yield a transactional database session for general / read routes."""
    yield from _managed_db_session(
        request,
        request.app.state.session_factory,
        is_write_session=False,
    )


def get_write_db(request: Request) -> Iterator[Session]:
    """
    Yield an immediate-write transactional session (`BEGIN IMMEDIATE` on SQLite)
    so concurrent writers serialize cleanly using busy_timeout without deadlocks.
    """
    factory = getattr(
        request.app.state,
        "write_session_factory",
        request.app.state.session_factory,
    )
    yield from _managed_db_session(request, factory, is_write_session=True)


def commit_db_session(db: Session, *, request_id: str = "req-unknown") -> None:
    """
    Commit pending writes synchronously before an HTTP response is sent.
    Prevents immediate follow-up requests from reading uncommitted WAL state.
    """
    try:
        if db.in_transaction():
            db.commit()
    except SQLAlchemyError as exc:
        db.rollback()
        logger.warning(
            "Database commit failed request_id=%s exc_type=%s",
            request_id,
            type(exc).__name__,
        )
        raise ApiError(
            503,
            "SERVICE_UNAVAILABLE",
            "Database operation failed. Please retry shortly.",
            retryable=True,
        ) from exc


def _extract_origin(url_value: str) -> str:
    parsed = urlparse(url_value.strip())
    if not parsed.scheme or not parsed.netloc:
        return ""
    return f"{parsed.scheme.lower()}://{parsed.netloc.lower()}"


def verify_request_origin(
    request: Request,
    settings: Settings = Depends(get_settings),
) -> None:
    """Validate browser Origin/Referer/Sec-Fetch-Site headers against configured allowed origins."""
    sec_fetch_site = request.headers.get("sec-fetch-site", "").strip().lower()
    if sec_fetch_site == "cross-site":
        raise ApiError(403, "INVALID_ORIGIN", "Cross-site request origin is not permitted.")

    allowed = {o.rstrip("/").lower() for o in settings.allowed_origins_list}
    server_origin = _extract_origin(str(request.url))
    if server_origin:
        allowed.add(server_origin)

    origin = request.headers.get("origin")
    if origin is not None:
        normalized_origin = origin.strip().rstrip("/").lower()
        if not normalized_origin or normalized_origin not in allowed:
            raise ApiError(403, "INVALID_ORIGIN", "Request origin is not permitted.")
        return

    referer = request.headers.get("referer")
    if referer is not None:
        ref_origin = _extract_origin(referer)
        if not ref_origin or ref_origin not in allowed:
            raise ApiError(403, "INVALID_ORIGIN", "Request origin is not permitted.")


def _bump_session_activity_isolated(
    request: Request,
    *,
    session_id: str,
    now: datetime,
) -> None:
    """Record throttled session activity in a short BEGIN IMMEDIATE write so GETs never deadlock."""
    write_factory = getattr(request.app.state, "write_session_factory", None)
    if write_factory is None:
        return
    cutoff = now - timedelta(seconds=60)
    write_db: Session = write_factory()
    try:
        write_db.execute(
            update(UserSession)
            .where(
                UserSession.session_id == session_id,
                UserSession.revoked_at.is_(None),
                UserSession.last_seen_at <= cutoff,
            )
            .values(last_seen_at=now)
        )
        write_db.commit()
    except SQLAlchemyError as exc:
        write_db.rollback()
        logger.warning(
            "Opportunistic session heartbeat skipped request_id=%s exc_type=%s",
            getattr(request.state, "request_id", "req-unknown"),
            type(exc).__name__,
        )
    finally:
        write_db.close()


def get_current_user(
    request: Request,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
    clock: Callable[[], datetime] = Depends(get_clock),
    request_id: str = Depends(get_request_id),
) -> AuthenticatedActor:
    """Resolve authenticated actor from HttpOnly session cookie (401 on missing/invalid/expired)."""
    raw_token = request.cookies.get(settings.session_cookie_name)
    actor = resolve_active_session(
        db,
        settings,
        raw_token=raw_token,
        clock=clock,
        request_id=request_id,
        update_activity=False,
    )
    now = clock()
    if (now - actor.last_seen_at).total_seconds() >= 60:
        _bump_session_activity_isolated(request, session_id=actor.session_id, now=now)
    return actor


def get_write_current_user(
    request: Request,
    db: Session = Depends(get_write_db),
    settings: Settings = Depends(get_settings),
    clock: Callable[[], datetime] = Depends(get_clock),
    request_id: str = Depends(get_request_id),
) -> AuthenticatedActor:
    """Resolve authenticated actor inside an immediate-write transaction."""
    raw_token = request.cookies.get(settings.session_cookie_name)
    return resolve_active_session(
        db,
        settings,
        raw_token=raw_token,
        clock=clock,
        request_id=request_id,
        update_activity=True,
    )


def require_csrf(
    request: Request,
    actor: AuthenticatedActor = Depends(get_write_current_user),
    settings: Settings = Depends(get_settings),
    x_csrf_token: str | None = Header(default=None, alias="X-CSRF-Token"),
) -> AuthenticatedActor:
    """Validate Origin and X-CSRF-Token on authenticated state-changing requests."""
    verify_request_origin(request, settings)
    if not verify_csrf_token(actor.csrf_token, x_csrf_token):
        raise ApiError(403, "CSRF_FAILED", "Security verification failed. Refresh and try again.")
    return actor


def require_read_csrf(
    request: Request,
    actor: AuthenticatedActor = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
    x_csrf_token: str | None = Header(default=None, alias="X-CSRF-Token"),
) -> AuthenticatedActor:
    """
    Validate Origin and X-CSRF-Token without holding a SQLite write lock.
    Use for endpoints that perform CPU/file parsing before opening a short write transaction.
    """
    verify_request_origin(request, settings)
    if not verify_csrf_token(actor.csrf_token, x_csrf_token):
        raise ApiError(403, "CSRF_FAILED", "Security verification failed. Refresh and try again.")
    return actor


def get_write_session_factory(request: Request):
    """Return the BEGIN IMMEDIATE sessionmaker for short explicit write transactions."""
    return getattr(
        request.app.state,
        "write_session_factory",
        request.app.state.session_factory,
    )


def require_shopper(actor: AuthenticatedActor = Depends(get_current_user)) -> AuthenticatedActor:
    return ensure_role(actor, ("shopper",))


def require_staff(actor: AuthenticatedActor = Depends(get_current_user)) -> AuthenticatedActor:
    return ensure_role(actor, ("staff",))


def require_admin(actor: AuthenticatedActor = Depends(get_current_user)) -> AuthenticatedActor:
    return ensure_role(actor, ("admin",))


def require_queue_membership(queue_name: str):
    """Dependency factory enforcing support staff membership in the specified queue."""

    def _dependency(actor: AuthenticatedActor = Depends(require_staff)) -> AuthenticatedActor:
        return ensure_queue_membership(actor, queue_name)

    return _dependency
