from __future__ import annotations

from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from argon2 import PasswordHasher

from backend.app.database.session import build_engine, build_session_factory, session_scope
from backend.app.models import Conversation, Order, QueueMembership, Ticket, User
from backend.app.services.auth_service import AuthenticatedActor
from backend.app.services.authorization import (
    ensure_queue_membership,
    ensure_role,
    get_authorized_conversation,
    get_authorized_order,
    get_authorized_ticket,
)
from backend.app.services.security import (
    ApiError,
    LoginRateLimiter,
    digest_session_token,
    generate_opaque_token,
    normalize_email,
    verify_csrf_token,
    verify_password,
)
from scripts.generate import generate_dataset
from scripts.seed import seed_database


def _actor(role: str, actor_id: str, queues: list[str] | None = None) -> AuthenticatedActor:
    now = datetime(2026, 6, 10, 12, 0, tzinfo=timezone.utc)
    return AuthenticatedActor(
        actor_id=actor_id,
        display_name=actor_id,
        email=f"{actor_id.lower()}@example.com",
        role=role,  # type: ignore[arg-type]
        queues=queues or [],
        runtime_mode="lite",
        csrf_token="csrf-test",
        session_id="sess-test",
        expires_at=now + timedelta(hours=8),
        last_seen_at=now,
    )


def test_security_hashing_tokens_and_rate_limiter() -> None:
    ph = PasswordHasher()
    pw_hash = ph.hash("StrongDemoPass!2026")

    assert normalize_email("  Aarav@Example.COM ") == "aarav@example.com"
    assert verify_password(pw_hash, "StrongDemoPass!2026") is True
    assert verify_password(pw_hash, "wrong-password") is False
    assert verify_password(None, "anything") is False

    token = generate_opaque_token()
    assert len(token) >= 32
    d1 = digest_session_token(token, "local-secret-1234567890")
    d2 = digest_session_token(token, "local-secret-1234567890")
    assert d1 == d2
    assert token not in d1

    assert verify_csrf_token("abc", "abc") is True
    assert verify_csrf_token("abc", "def") is False
    assert verify_csrf_token("abc", None) is False

    current = [datetime(2026, 6, 10, 12, 0, tzinfo=timezone.utc)]
    limiter = LoginRateLimiter(max_attempts=3, window_seconds=60, clock=lambda: current[0])

    for _ in range(3):
        limiter.check_allowed("127.0.0.1", "c001@example.com")
        limiter.record_failure("127.0.0.1", "c001@example.com")

    with pytest.raises(ApiError) as exc_info:
        limiter.check_allowed("127.0.0.1", "c001@example.com")
    assert exc_info.value.status_code == 429
    assert exc_info.value.code == "RATE_LIMITED"

    current[0] = current[0] + timedelta(seconds=61)
    limiter.check_allowed("127.0.0.1", "c001@example.com")


def test_rbac_and_ownership_service_enforcement(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    db_file = tmp_path / "rbac.db"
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
    )

    engine = build_engine(db_url)
    try:
        session_factory = build_session_factory(engine)
        with session_scope(session_factory) as db:
            # Add partial staff user S002 (Billing only) + ticket on ORD-1042 assigned to S001
            db.add(
                User(
                    user_id="S002",
                    role="staff",
                    display_name="Ananya Rao",
                    email="staff002@example.com",
                    password_hash=PasswordHasher().hash("TempPass!2026"),
                    active=True,
                    data_origin="live",
                )
            )
            db.flush()
            db.add(QueueMembership(staff_id="S002", queue_name="Billing"))
            db.add(
                Conversation(
                    conversation_id="conv-1",
                    customer_id="C001",
                    state="HUMAN_ACTIVE",
                    verified_order_id="ORD-1042",
                )
            )
            db.flush()
            db.add(
                Ticket(
                    ticket_id="TCK-1001",
                    conversation_id="conv-1",
                    customer_id="C001",
                    order_id="ORD-1042",
                    category="Missing parcel",
                    queue="Shipping",
                    status="IN_PROGRESS",
                    assignee_id="S001",
                    summary="Order missing",
                )
            )
            db.flush()

            shopper_a = _actor("shopper", "C001")
            shopper_b = _actor("shopper", "C002")
            staff_s001 = _actor("staff", "S001", ["Shipping", "Returns", "Billing", "General"])
            staff_s002 = _actor("staff", "S002", ["Billing"])
            admin = _actor("admin", "A001")

            ensure_role(admin, ("admin",))
            ensure_queue_membership(staff_s001, "Shipping")
            with pytest.raises(ApiError) as q_err:
                ensure_queue_membership(staff_s002, "Shipping")
            assert q_err.value.status_code == 403

            # Order access rules
            assert get_authorized_order(db, shopper_a, "ORD-1042").customer_id == "C001"
            with pytest.raises(ApiError) as foreign_err:
                get_authorized_order(db, shopper_b, "ORD-1042")
            with pytest.raises(ApiError) as missing_err:
                get_authorized_order(db, shopper_b, "ORD-9999")
            assert foreign_err.value.status_code == missing_err.value.status_code == 404
            assert foreign_err.value.message == missing_err.value.message

            # Staff accesses ORD-1042 ONLY if linked to a ticket in their queue
            assert get_authorized_order(db, staff_s001, "ORD-1042").order_id == "ORD-1042"
            with pytest.raises(ApiError) as no_q_order:
                get_authorized_order(db, staff_s002, "ORD-1042")
            assert no_q_order.value.status_code == 404

            # Admin denied private orders, conversations, and tickets
            with pytest.raises(ApiError) as adm_order:
                get_authorized_order(db, admin, "ORD-1042")
            with pytest.raises(ApiError) as adm_conv:
                get_authorized_conversation(db, admin, "conv-1")
            with pytest.raises(ApiError) as adm_tck:
                get_authorized_ticket(db, admin, "TCK-1001")
            assert adm_order.value.status_code == adm_conv.value.status_code == adm_tck.value.status_code == 403

            # Ticket queue and assignee locking
            assert get_authorized_ticket(db, shopper_a, "TCK-1001").ticket_id == "TCK-1001"
            assert get_authorized_ticket(db, staff_s001, "TCK-1001", require_assignee=True).ticket_id == "TCK-1001"
            with pytest.raises(ApiError) as wrong_rep:
                get_authorized_ticket(db, staff_s002, "TCK-1001")
            assert wrong_rep.value.status_code == 403
            with pytest.raises(ApiError) as wrong_shopper_tck:
                get_authorized_ticket(db, shopper_b, "TCK-1001")
            assert wrong_shopper_tck.value.status_code == 404
    finally:
        engine.dispose()
