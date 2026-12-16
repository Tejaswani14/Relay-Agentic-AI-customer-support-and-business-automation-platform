from __future__ import annotations

import hashlib
import hmac
import secrets
from collections import defaultdict
from collections.abc import Callable
from datetime import datetime, timedelta
from threading import Lock

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError

from backend.app.models.base import utc_now

_PH = PasswordHasher()
# Precomputed dummy Argon2id hash so unknown-email checks pay constant-time cost.
_DUMMY_ARGON2_HASH = _PH.hash("relay-dummy-constant-time-verification-secret")


class ApiError(Exception):
    """Domain/HTTP error rendered into the standard Relay ErrorResponse envelope."""

    def __init__(
        self,
        status_code: int,
        code: str,
        message: str,
        *,
        retryable: bool = False,
        headers: dict[str, str] | None = None,
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message
        self.retryable = retryable
        self.headers = headers or {}


def normalize_email(email: str) -> str:
    return email.strip().lower()


def verify_password(stored_hash: str | None, plain_password: str) -> bool:
    """Verify a plaintext password against a stored Argon2id hash (constant-time fallback)."""
    target_hash = stored_hash or _DUMMY_ARGON2_HASH
    try:
        verified = _PH.verify(target_hash, plain_password)
        return bool(verified and stored_hash is not None)
    except (VerifyMismatchError, VerificationError, InvalidHashError):
        return False


def generate_opaque_token() -> str:
    """Return a 256-bit URL-safe random token for opaque cookies or CSRF tokens."""
    return secrets.token_urlsafe(32)


def digest_session_token(raw_token: str, session_secret: str) -> str:
    """Compute keyed SHA-256 HMAC digest so raw session tokens are never stored in SQLite."""
    return hmac.new(
        session_secret.encode("utf-8"),
        raw_token.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()


def verify_csrf_token(expected_token: str, provided_token: str | None) -> bool:
    if not expected_token or not provided_token:
        return False
    return secrets.compare_digest(expected_token, provided_token.strip())


class LoginRateLimiter:
    """Sliding-window rate limiter keyed by client host and normalized account email."""

    def __init__(
        self,
        max_attempts: int = 5,
        window_seconds: int = 60,
        clock: Callable[[], datetime] = utc_now,
    ) -> None:
        self.max_attempts = max_attempts
        self.window = timedelta(seconds=window_seconds)
        self.clock = clock
        self._failures: dict[str, list[datetime]] = defaultdict(list)
        self._lock = Lock()

    def _prune(self, key: str, now: datetime) -> list[datetime]:
        cutoff = now - self.window
        recent = [ts for ts in self._failures.get(key, []) if ts > cutoff]
        if recent:
            self._failures[key] = recent
        else:
            self._failures.pop(key, None)
        return recent

    def _keys(self, client_key: str, email: str) -> tuple[str, str]:
        return f"acct:{client_key}:{email}", f"ip:{client_key}"

    def check_allowed(self, client_key: str, email: str) -> None:
        now = self.clock()
        acct_key, ip_key = self._keys(client_key, email)
        with self._lock:
            acct_recent = self._prune(acct_key, now)
            ip_recent = self._prune(ip_key, now)
            if len(acct_recent) >= self.max_attempts or len(ip_recent) >= self.max_attempts * 3:
                retry_after = max(1, int(self.window.total_seconds()))
                raise ApiError(
                    429,
                    "RATE_LIMITED",
                    "Too many login attempts. Please wait a minute and try again.",
                    retryable=True,
                    headers={"Retry-After": str(retry_after)},
                )

    def record_failure(self, client_key: str, email: str) -> None:
        now = self.clock()
        acct_key, ip_key = self._keys(client_key, email)
        with self._lock:
            self._prune(acct_key, now)
            self._prune(ip_key, now)
            self._failures[acct_key].append(now)
            self._failures[ip_key].append(now)

    def reset(self, client_key: str, email: str) -> None:
        acct_key, _ = self._keys(client_key, email)
        with self._lock:
            self._failures.pop(acct_key, None)


class AccountRateLimiter:
    """Sliding-window per-account write rate limiter (e.g. 20 messages/minute/account)."""

    def __init__(
        self,
        max_requests: int = 20,
        window_seconds: int = 60,
        clock: Callable[[], datetime] = utc_now,
    ) -> None:
        self.max_requests = max_requests
        self.window = timedelta(seconds=window_seconds)
        self.clock = clock
        self._events: dict[str, list[datetime]] = defaultdict(list)
        self._lock = Lock()

    def check_and_record(self, actor_id: str) -> None:
        now = self.clock()
        cutoff = now - self.window
        with self._lock:
            recent = [ts for ts in self._events.get(actor_id, []) if ts > cutoff]
            if len(recent) >= self.max_requests:
                retry_after = max(1, int(self.window.total_seconds()))
                raise ApiError(
                    429,
                    "RATE_LIMITED",
                    "Message rate limit reached. Please wait a moment before sending more messages.",
                    retryable=True,
                    headers={"Retry-After": str(retry_after)},
                )
            recent.append(now)
            self._events[actor_id] = recent
