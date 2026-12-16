from __future__ import annotations

import logging
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Literal
from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.app.api.health import resolve_effective_mode
from backend.app.config import Settings
from backend.app.models import QueueMembership, User, UserSession
from backend.app.models.base import utc_now
from backend.app.services.security import (
    ApiError,
    LoginRateLimiter,
    digest_session_token,
    generate_opaque_token,
    normalize_email,
    verify_csrf_token,
    verify_password,
)

logger = logging.getLogger("relay.auth")


@dataclass(frozen=True)
class AuthenticatedActor:
    """Server-verified identity and permissions derived strictly from the active session."""

    actor_id: str
    display_name: str
    email: str
    role: Literal["shopper", "staff", "admin"]
    queues: list[str]
    runtime_mode: Literal["lite", "local_ai"]
    csrf_token: str
    session_id: str
    expires_at: datetime
    last_seen_at: datetime


def _load_actor_queues(db: Session, user: User) -> list[str]:
    if user.role != "staff":
        return []
    rows = db.scalars(
        select(QueueMembership.queue_name)
        .where(QueueMembership.staff_id == user.user_id)
        .order_by(QueueMembership.queue_name)
    ).all()
    return list(rows)


def _to_authenticated_actor(
    db: Session,
    user: User,
    session_row: UserSession,
    runtime_mode: Literal["lite", "local_ai"],
) -> AuthenticatedActor:
    return AuthenticatedActor(
        actor_id=user.user_id,
        display_name=user.display_name,
        email=user.email,
        role=user.role,  # type: ignore[arg-type]
        queues=_load_actor_queues(db, user),
        runtime_mode=runtime_mode,
        csrf_token=session_row.csrf_token,
        session_id=session_row.session_id,
        expires_at=session_row.expires_at,
        last_seen_at=session_row.last_seen_at,
    )


def login_with_password(
    db: Session,
    settings: Settings,
    rate_limiter: LoginRateLimiter,
    *,
    email: str,
    password: str,
    client_key: str,
    previous_raw_token: str | None = None,
    clock: Callable[[], datetime] = utc_now,
    request_id: str = "req-auth",
) -> tuple[str, AuthenticatedActor]:
    """Authenticate email/password against Argon2id hash, rotate any old session, and create a new DB session."""
    normalized_email = normalize_email(email)
    rate_limiter.check_allowed(client_key, normalized_email)

    user = db.scalar(select(User).where(User.email == normalized_email))
    valid_hash = verify_password(user.password_hash if user else None, password)

    if user is None or not user.active or not valid_hash:
        rate_limiter.record_failure(client_key, normalized_email)
        logger.info("Authentication failed request_id=%s outcome=invalid_credentials", request_id)
        raise ApiError(
            401,
            "INVALID_CREDENTIALS",
            "Email or password did not match our records.",
        )

    now = clock()
    # Session rotation: revoke any prior active session tied to the incoming cookie
    if previous_raw_token:
        prev_digest = digest_session_token(previous_raw_token, settings.session_secret)
        prev_session = db.scalar(
            select(UserSession).where(
                UserSession.token_digest == prev_digest,
                UserSession.revoked_at.is_(None),
            )
        )
        if prev_session is not None:
            prev_session.revoked_at = now

    raw_token = generate_opaque_token()
    token_digest = digest_session_token(raw_token, settings.session_secret)
    csrf_token = generate_opaque_token()
    effective_mode = resolve_effective_mode(settings)

    new_session = UserSession(
        session_id=f"sess-{uuid4().hex}",
        token_digest=token_digest,
        user_id=user.user_id,
        csrf_token=csrf_token,
        runtime_mode=effective_mode,
        expires_at=now + timedelta(minutes=settings.session_absolute_timeout_minutes),
        last_seen_at=now,
        revoked_at=None,
        created_at=now,
    )
    db.add(new_session)
    db.flush()

    rate_limiter.reset(client_key, normalized_email)
    logger.info(
        "Authentication succeeded request_id=%s actor_id=%s role=%s",
        request_id,
        user.user_id,
        user.role,
    )
    return raw_token, _to_authenticated_actor(db, user, new_session, effective_mode)


def resolve_active_session(
    db: Session,
    settings: Settings,
    *,
    raw_token: str | None,
    clock: Callable[[], datetime] = utc_now,
    request_id: str = "req-session",
    update_activity: bool = True,
) -> AuthenticatedActor:
    """Validate opaque cookie digest, active status, idle timeout, and absolute expiration."""
    if not raw_token or not raw_token.strip():
        raise ApiError(401, "UNAUTHENTICATED", "Authentication required.")

    digest = digest_session_token(raw_token.strip(), settings.session_secret)
    session_row = db.scalar(select(UserSession).where(UserSession.token_digest == digest))
    if session_row is None or session_row.revoked_at is not None:
        raise ApiError(401, "UNAUTHENTICATED", "Your session is invalid or has ended.")

    now = clock()
    idle_limit = timedelta(minutes=settings.session_idle_timeout_minutes)
    if now >= session_row.expires_at or now > session_row.last_seen_at + idle_limit:
        if update_activity:
            session_row.revoked_at = now
            db.flush()
        logger.info("Session expired request_id=%s actor_id=%s", request_id, session_row.user_id)
        raise ApiError(401, "SESSION_EXPIRED", "Your session has expired. Please sign in again.")

    user = db.get(User, session_row.user_id)
    if user is None or not user.active:
        if update_activity:
            session_row.revoked_at = now
            db.flush()
        raise ApiError(401, "UNAUTHENTICATED", "Account is inactive or unavailable.")

    # Throttle activity timestamp writes to avoid unnecessary DB write transactions on polling.
    if update_activity and (now - session_row.last_seen_at).total_seconds() >= 60:
        session_row.last_seen_at = now
        db.flush()

    effective_mode = resolve_effective_mode(settings)
    return _to_authenticated_actor(db, user, session_row, effective_mode)


def logout_active_session(
    db: Session,
    settings: Settings,
    *,
    raw_token: str | None,
    csrf_header: str | None,
    clock: Callable[[], datetime] = utc_now,
    request_id: str = "req-logout",
) -> AuthenticatedActor:
    """Validate session & CSRF token, then permanently revoke the session row."""
    actor = resolve_active_session(
        db,
        settings,
        raw_token=raw_token,
        clock=clock,
        request_id=request_id,
    )
    if not verify_csrf_token(actor.csrf_token, csrf_header):
        raise ApiError(403, "CSRF_FAILED", "Security verification failed. Refresh and try again.")

    session_row = db.get(UserSession, actor.session_id)
    if session_row is not None and session_row.revoked_at is None:
        session_row.revoked_at = clock()
        db.flush()
    logger.info("Session revoked request_id=%s actor_id=%s", request_id, actor.actor_id)
    return actor


def cleanup_expired_sessions(
    db: Session,
    settings: Settings,
    *,
    clock: Callable[[], datetime] = utc_now,
) -> int:
    """Mark expired unrevoked sessions as revoked without deleting historical audit integrity."""
    now = clock()
    idle_cutoff = now - timedelta(minutes=settings.session_idle_timeout_minutes)
    stale = db.scalars(
        select(UserSession).where(
            UserSession.revoked_at.is_(None),
            (UserSession.expires_at <= now) | (UserSession.last_seen_at < idle_cutoff),
        )
    ).all()
    for row in stale:
        row.revoked_at = now
    if stale:
        db.flush()
    return len(stale)
