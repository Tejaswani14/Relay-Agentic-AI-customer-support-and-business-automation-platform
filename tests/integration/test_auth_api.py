from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from argon2 import PasswordHasher
from fastapi import APIRouter, Depends
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.app.api.deps import (
    get_db,
    require_admin,
    require_queue_membership,
    require_shopper,
    require_staff,
)
from backend.app.config import Settings
from backend.app.database.session import build_engine, build_session_factory, session_scope
from backend.app.main import create_app
from backend.app.models import QueueMembership, User, UserSession
from backend.app.services.auth_service import AuthenticatedActor
from backend.app.services.authorization import get_authorized_order
from scripts.generate import generate_dataset
from scripts.seed import seed_database

TEST_PASSWORDS = {
    "shopper0001@example.com": "Shopper1Pass!2026",
    "shopper0002@example.com": "Shopper2Pass!2026",
    "staff001@example.com": "Staff1Pass!2026",
    "admin@example.com": "Admin1Pass!2026",
}


class MutableClock:
    def __init__(self, start: datetime) -> None:
        self.now = start

    def __call__(self) -> datetime:
        return self.now

    def advance(self, **kwargs: int) -> None:
        self.now = self.now + timedelta(**kwargs)


def _setup_test_env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    db_file = tmp_path / "auth_test.db"
    db_url = f"sqlite:///{db_file.as_posix()}"
    monkeypatch.setenv("DATABASE_URL", db_url)

    gen_root = tmp_path / "generated"
    man_dir = tmp_path / "manifests"
    generate_dataset(profile="small", seed=42, generated_root=gen_root, manifests_dir=man_dir)

    cfg = Config("alembic.ini")
    cfg.set_main_option("sqlalchemy.url", db_url)
    command.upgrade(cfg, "head")

    seed_database(
        profile="small",
        database_url=db_url,
        generated_root=gen_root,
        manifests_dir=man_dir,
        credentials_path=tmp_path / "creds.json",
        explicit_passwords=TEST_PASSWORDS,
    )

    clock = MutableClock(datetime(2026, 6, 10, 12, 0, 0, tzinfo=timezone.utc))
    settings = Settings(
        _env_file=None,
        database_url=db_url,
        upload_dir=tmp_path / "uploads",
        ai_mode="lite",
        ollama_url="http://127.0.0.1:11434",
        session_secret="test-auth-secret-at-least-16-chars",
        session_idle_timeout_minutes=30,
        session_absolute_timeout_minutes=480,
        login_rate_limit_attempts=5,
        login_rate_limit_window_seconds=60,
    )
    return db_url, settings, clock


def _attach_test_rbac_routes(app) -> None:
    """Attach isolated test-only endpoints strictly inside test fixtures to verify RBAC deps."""
    test_router = APIRouter(prefix="/api/v1/_test")

    @test_router.get("/shopper-only")
    def _shopper_ep(actor: AuthenticatedActor = Depends(require_shopper)):
        return {"actor_id": actor.actor_id, "role": actor.role}

    @test_router.get("/staff-only")
    def _staff_ep(actor: AuthenticatedActor = Depends(require_staff)):
        return {"actor_id": actor.actor_id, "role": actor.role}

    @test_router.get("/admin-only")
    def _admin_ep(actor: AuthenticatedActor = Depends(require_admin)):
        return {"actor_id": actor.actor_id, "role": actor.role}

    @test_router.get("/queue-shipping")
    def _ship_ep(actor: AuthenticatedActor = Depends(require_queue_membership("Shipping"))):
        return {"actor_id": actor.actor_id, "queue": "Shipping"}

    @test_router.get("/orders/{order_ref}")
    def _order_ep(
        order_ref: str,
        actor: AuthenticatedActor = Depends(require_shopper),
        db: Session = Depends(get_db),
    ):
        order = get_authorized_order(db, actor, order_ref)
        return {"order_id": order.order_id, "customer_id": order.customer_id}

    prior_len = len(app.router.routes)
    app.include_router(test_router)
    added_routes = app.router.routes[prior_len:]
    app.router.routes[:] = added_routes + app.router.routes[:prior_len]


def test_login_all_seeded_roles_and_reject_invalid_inputs(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    _db_url, settings, clock = _setup_test_env(tmp_path, monkeypatch)
    app = create_app(settings, clock=clock)
    caplog.set_level(logging.INFO, logger="relay.auth")

    expected_actors = [
        ("shopper0001@example.com", "C001", "Aarav Mehta", "shopper", []),
        ("shopper0002@example.com", "C002", "Priya Nair", "shopper", []),
        ("staff001@example.com", "S001", "Rohan Verma", "staff", ["Billing", "General", "Returns", "Shipping"]),
        ("admin@example.com", "A001", "Meera Kapoor", "admin", []),
    ]

    with TestClient(app) as client:
        for email, actor_id, display_name, role, queues in expected_actors:
            res = client.post(
                "/api/v1/sessions",
                json={"email": f"  {email.upper()}  ", "password": TEST_PASSWORDS[email]},
            )
            assert res.status_code == 200
            body = res.json()
            assert body["actor_id"] == actor_id
            assert body["display_name"] == display_name
            assert body["email"] == email
            assert body["role"] == role
            assert body["queues"] == queues
            assert body["runtime_mode"] == "lite"
            assert body["csrf_token"]
            assert "password" not in res.text.lower()
            assert "argon2" not in res.text.lower()
            assert "session_id" not in body

            set_cookie = res.headers.get("set-cookie", "").lower()
            assert "httponly" in set_cookie
            assert "samesite=lax" in set_cookie
            assert "path=/" in set_cookie

        # Invalid password vs unknown email must return identical generic 401
        bad_pw = client.post(
            "/api/v1/sessions",
            json={"email": "shopper0001@example.com", "password": "WrongPassword!"},
        )
        unknown_email = client.post(
            "/api/v1/sessions",
            json={"email": "nobody@example.com", "password": "WrongPassword!"},
        )
        assert bad_pw.status_code == 401
        assert unknown_email.status_code == 401
        assert bad_pw.json()["code"] == unknown_email.json()["code"] == "INVALID_CREDENTIALS"
        assert bad_pw.json()["message"] == unknown_email.json()["message"]

        # Invalid payloads return safe 422 without leaking raw password
        for payload in (
            {},
            {"email": "not-an-email", "password": "abc"},
            {"email": "shopper0001@example.com", "password": "   "},
            {"email": "shopper0001@example.com", "password": "abc", "role": "admin"},
        ):
            r422 = client.post("/api/v1/sessions", json=payload)
            assert r422.status_code == 422
            assert r422.json()["code"] == "VALIDATION_ERROR"

    # Confirm sensitive data never appears in logs
    log_blob = "\n".join(rec.getMessage() for rec in caplog.records)
    for pw in TEST_PASSWORDS.values():
        assert pw not in log_blob
    assert "WrongPassword!" not in log_blob


def test_session_lifecycle_timeouts_rotation_deactivation_and_restart(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    db_url, settings, clock = _setup_test_env(tmp_path, monkeypatch)
    app1 = create_app(settings, clock=clock)

    with TestClient(app1) as client1:
        # Unauthenticated & bogus cookie rejected
        assert client1.get("/api/v1/session").status_code == 401
        client1.cookies.set(settings.session_cookie_name, "forged-cookie-value")
        assert client1.get("/api/v1/session").status_code == 401
        client1.cookies.clear()

        # Login 1
        r1 = client1.post(
            "/api/v1/sessions",
            json={"email": "shopper0001@example.com", "password": TEST_PASSWORDS["shopper0001@example.com"]},
        )
        assert r1.status_code == 200
        cookie_1 = r1.cookies.get(settings.session_cookie_name)
        csrf_1 = r1.json()["csrf_token"]
        assert cookie_1

        # Verify DB stores digest only, never raw cookie token
        engine = build_engine(db_url)
        try:
            with build_session_factory(engine)() as db:
                row = db.scalar(select(UserSession))
                assert row is not None
                assert row.token_digest != cookie_1
        finally:
            engine.dispose()

        # Session rotation: logging in again revokes old cookie and issues a fresh one
        r2 = client1.post(
            "/api/v1/sessions",
            json={"email": "shopper0001@example.com", "password": TEST_PASSWORDS["shopper0001@example.com"]},
        )
        assert r2.status_code == 200
        cookie_2 = r2.cookies.get(settings.session_cookie_name)
        csrf_2 = r2.json()["csrf_token"]
        assert cookie_2 and cookie_2 != cookie_1

        with TestClient(app1) as stale_client:
            stale_client.cookies.set(settings.session_cookie_name, cookie_1)
            assert stale_client.get("/api/v1/session").status_code == 401

        # Session persistence across backend restart (new FastAPI instance sharing same SQLite DB)
        app2 = create_app(settings, clock=clock)
        with TestClient(app2) as restarted_client:
            restarted_client.cookies.set(settings.session_cookie_name, cookie_2)
            assert restarted_client.get("/api/v1/session").status_code == 200

            # CSRF checks on logout
            assert restarted_client.delete("/api/v1/sessions/current").status_code == 403
            assert (
                restarted_client.delete(
                    "/api/v1/sessions/current", headers={"X-CSRF-Token": "wrong-csrf"}
                ).status_code
                == 403
            )
            logout_res = restarted_client.delete(
                "/api/v1/sessions/current", headers={"X-CSRF-Token": csrf_2}
            )
            assert logout_res.status_code == 204
            assert restarted_client.get("/api/v1/session").status_code == 401

        # Cannot reuse revoked cookie even manually
        with TestClient(app2) as replay_client:
            replay_client.cookies.set(settings.session_cookie_name, cookie_2)
            assert replay_client.get("/api/v1/session").status_code == 401

        # Idle timeout test (>30 min without activity)
        r_idle = client1.post(
            "/api/v1/sessions",
            json={"email": "shopper0002@example.com", "password": TEST_PASSWORDS["shopper0002@example.com"]},
        )
        assert r_idle.status_code == 200
        clock.advance(minutes=31)
        expired_res = client1.get("/api/v1/session")
        assert expired_res.status_code == 401
        assert expired_res.json()["code"] == "SESSION_EXPIRED"

        # Absolute expiration test (>480 min even when keeping active every 15 min)
        r_abs = client1.post(
            "/api/v1/sessions",
            json={"email": "shopper0002@example.com", "password": TEST_PASSWORDS["shopper0002@example.com"]},
        )
        assert r_abs.status_code == 200
        for _ in range(31):
            clock.advance(minutes=15)
            assert client1.get("/api/v1/session").status_code == 200
        clock.advance(minutes=20)
        abs_expired = client1.get("/api/v1/session")
        assert abs_expired.status_code == 401
        assert abs_expired.json()["code"] == "SESSION_EXPIRED"

        # Disabled account mid-session & future login rejected cleanly
        r_active = client1.post(
            "/api/v1/sessions",
            json={"email": "shopper0002@example.com", "password": TEST_PASSWORDS["shopper0002@example.com"]},
        )
        assert r_active.status_code == 200
        engine = build_engine(db_url)
        try:
            with session_scope(build_session_factory(engine)) as db:
                u2 = db.get(User, "C002")
                assert u2 is not None
                u2.active = False
        finally:
            engine.dispose()

        assert client1.get("/api/v1/session").status_code == 401
        disabled_login = client1.post(
            "/api/v1/sessions",
            json={"email": "shopper0002@example.com", "password": TEST_PASSWORDS["shopper0002@example.com"]},
        )
        assert disabled_login.status_code == 401
        assert disabled_login.json()["code"] == "INVALID_CREDENTIALS"


def test_rbac_routes_origin_rate_limit_https_cookie_and_db_unavailable(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    db_url, settings, clock = _setup_test_env(tmp_path, monkeypatch)
    engine = build_engine(db_url)
    try:
        with session_scope(build_session_factory(engine)) as db:
            db.add(
                User(
                    user_id="S002",
                    role="staff",
                    display_name="Billing Rep",
                    email="staff002@example.com",
                    password_hash=PasswordHasher().hash("Staff2Pass!2026"),
                    active=True,
                    data_origin="live",
                )
            )
            db.flush()
            db.add(QueueMembership(staff_id="S002", queue_name="Billing"))
    finally:
        engine.dispose()

    app = create_app(settings, clock=clock)
    _attach_test_rbac_routes(app)

    # Role access matrix
    with TestClient(app) as client_a, TestClient(app) as client_b, TestClient(app) as client_staff, TestClient(app) as client_partial_staff, TestClient(app) as client_admin:
        assert client_a.post("/api/v1/sessions", json={"email": "shopper0001@example.com", "password": TEST_PASSWORDS["shopper0001@example.com"]}).status_code == 200
        assert client_b.post("/api/v1/sessions", json={"email": "shopper0002@example.com", "password": TEST_PASSWORDS["shopper0002@example.com"]}).status_code == 200
        assert client_staff.post("/api/v1/sessions", json={"email": "staff001@example.com", "password": TEST_PASSWORDS["staff001@example.com"]}).status_code == 200
        assert client_partial_staff.post("/api/v1/sessions", json={"email": "staff002@example.com", "password": "Staff2Pass!2026"}).status_code == 200
        assert client_admin.post("/api/v1/sessions", json={"email": "admin@example.com", "password": TEST_PASSWORDS["admin@example.com"]}).status_code == 200

        # Shopper routes & isolation
        assert client_a.get("/api/v1/_test/shopper-only").status_code == 200
        assert client_a.get("/api/v1/_test/staff-only").status_code == 403
        assert client_a.get("/api/v1/_test/admin-only").status_code == 403
        assert client_a.get("/api/v1/_test/orders/ORD-1042").status_code == 200
        assert client_a.get("/api/v1/_test/orders/ORD-2048").status_code == 404
        assert client_b.get("/api/v1/_test/orders/ORD-2048").status_code == 200
        assert client_b.get("/api/v1/_test/orders/ORD-1042").status_code == 404

        # Staff routes & queue membership
        assert client_staff.get("/api/v1/_test/staff-only").status_code == 200
        assert client_staff.get("/api/v1/_test/queue-shipping").status_code == 200
        assert client_staff.get("/api/v1/_test/admin-only").status_code == 403
        assert client_partial_staff.get("/api/v1/_test/queue-shipping").status_code == 403

        # Admin routes
        assert client_admin.get("/api/v1/_test/admin-only").status_code == 200
        assert client_admin.get("/api/v1/_test/shopper-only").status_code == 403
        assert client_admin.get("/api/v1/_test/staff-only").status_code == 403

    # Origin validation, HTTPS Secure cookie flag, and login rate limiting
    with TestClient(app) as sec_client:
        bad_origin = sec_client.post(
            "/api/v1/sessions",
            headers={"Origin": "https://evil.example"},
            json={"email": "shopper0001@example.com", "password": TEST_PASSWORDS["shopper0001@example.com"]},
        )
        assert bad_origin.status_code == 403
        assert bad_origin.json()["code"] == "INVALID_ORIGIN"

        https_res = sec_client.post(
            "/api/v1/sessions",
            headers={"X-Forwarded-Proto": "https", "Origin": "http://127.0.0.1:5173"},
            json={"email": "shopper0001@example.com", "password": TEST_PASSWORDS["shopper0001@example.com"]},
        )
        assert https_res.status_code == 200
        assert "secure" in https_res.headers.get("set-cookie", "").lower()

        for _ in range(5):
            r_fail = sec_client.post(
                "/api/v1/sessions",
                json={"email": "admin@example.com", "password": "BadPassword!"},
            )
            assert r_fail.status_code == 401
        r_429 = sec_client.post(
            "/api/v1/sessions",
            json={"email": "admin@example.com", "password": TEST_PASSWORDS["admin@example.com"]},
        )
        assert r_429.status_code == 429
        assert r_429.json()["code"] == "RATE_LIMITED"
        assert "Retry-After" in r_429.headers

    # Database unavailable -> 503 without exposing paths
    bad_db_settings = Settings(
        _env_file=None,
        database_url=f"sqlite:///{(tmp_path / 'unmigrated.db').as_posix()}",
        upload_dir=tmp_path / "uploads2",
        session_secret="test-auth-secret-at-least-16-chars",
    )
    bad_app = create_app(bad_db_settings)
    with TestClient(bad_app) as bad_client:
        res_503 = bad_client.post(
            "/api/v1/sessions",
            json={"email": "shopper0001@example.com", "password": TEST_PASSWORDS["shopper0001@example.com"]},
        )
        assert res_503.status_code == 503
        assert res_503.json()["code"] == "SERVICE_UNAVAILABLE"
        assert str(tmp_path) not in res_503.text
