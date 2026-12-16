from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from argon2 import PasswordHasher
from sqlalchemy import func, inspect, select, text
from sqlalchemy.exc import IntegrityError

from backend.app.database.session import build_engine, build_session_factory, session_scope
from backend.app.models import (
    Conversation,
    DocumentChunk,
    DocumentVersion,
    Order,
    OrderItem,
    Payment,
    QueueMembership,
    Review,
    Ticket,
    User,
)
from scripts.generate import generate_dataset
from scripts.seed import seed_database
from scripts.validate import validate_database, validate_database_session


def _alembic_cfg(db_url: str) -> Config:
    cfg = Config("alembic.ini")
    cfg.set_main_option("sqlalchemy.url", db_url)
    return cfg


def test_alembic_upgrade_downgrade_upgrade_cycle(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    db_file = tmp_path / "mig_cycle.db"
    db_url = f"sqlite:///{db_file.as_posix()}"
    monkeypatch.setenv("DATABASE_URL", db_url)

    cfg = _alembic_cfg(db_url)
    command.upgrade(cfg, "head")

    engine = build_engine(db_url)
    try:
        tables = set(inspect(engine).get_table_names())
        expected = {
            "users",
            "sessions",
            "queues",
            "queue_memberships",
            "products",
            "orders",
            "order_items",
            "payments",
            "reviews",
            "conversations",
            "messages",
            "ticket_drafts",
            "tickets",
            "ticket_events",
            "feedback",
            "documents",
            "document_versions",
            "document_chunks",
            "document_chunks_fts",
            "ai_logs",
            "replay_keys",
            "seed_batches",
        }
        assert expected.issubset(tables)
    finally:
        engine.dispose()

    command.downgrade(cfg, "base")
    engine_after_down = build_engine(db_url)
    try:
        remaining = set(inspect(engine_after_down).get_table_names())
        assert "users" not in remaining
        assert "document_chunks_fts" not in remaining
    finally:
        engine_after_down.dispose()

    command.upgrade(cfg, "head")
    engine_reup = build_engine(db_url)
    try:
        assert "document_chunks_fts" in set(inspect(engine_reup).get_table_names())
    finally:
        engine_reup.dispose()


def test_seed_idempotency_persistence_and_fts5_search(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    db_file = tmp_path / "seed_test.db"
    db_url = f"sqlite:///{db_file.as_posix()}"
    monkeypatch.setenv("DATABASE_URL", db_url)

    gen_root = tmp_path / "generated"
    man_dir = tmp_path / "manifests"
    creds_path = tmp_path / "creds.json"
    generate_dataset(profile="small", seed=42, generated_root=gen_root, manifests_dir=man_dir)
    command.upgrade(_alembic_cfg(db_url), "head")

    res1 = seed_database(
        profile="small",
        database_url=db_url,
        generated_root=gen_root,
        manifests_dir=man_dir,
        credentials_path=creds_path,
    )
    assert res1.inserted["users"] == 4
    assert res1.inserted["document_chunks_fts"] == 3

    # Repeat seed must insert zero rows and skip all existing seeded records
    res2 = seed_database(
        profile="small",
        database_url=db_url,
        generated_root=gen_root,
        manifests_dir=man_dir,
        credentials_path=creds_path,
    )
    assert res2.inserted == {}
    assert res2.skipped["users"] == 4
    assert res2.skipped["orders"] == 2
    assert res2.skipped["document_chunks_fts"] == 3

    # Open a brand-new engine connection to prove disk persistence, Argon2id hashes, and FTS5
    validation = validate_database(db_url, profile="small")
    assert validation.passed is True
    assert validation.issues == []

    engine = build_engine(db_url)
    try:
        session_factory = build_session_factory(engine)
        with session_factory() as session:
            c001 = session.get(User, "C001")
            ord1042 = session.get(Order, "ORD-1042")
            ord2048 = session.get(Order, "ORD-2048")
            assert c001 is not None
            assert c001.password_hash.startswith("$argon2")
            assert PasswordHasher().verify(
                c001.password_hash,
                __import__("json").loads(creds_path.read_text())["shopper0001@example.com"]["password"],
            )
            assert ord1042 is not None and ord1042.shipping_paise == 0 and ord1042.total_paise == 149900
            assert ord2048 is not None and ord2048.shipping_paise == 4900 and ord2048.total_paise == 84800

            fts_hits = session.execute(
                text(
                    """
                    SELECT chunk_id, section_title
                    FROM document_chunks_fts
                    WHERE document_chunks_fts MATCH 'marked AND delivered'
                    ORDER BY bm25(document_chunks_fts)
                    """
                )
            ).fetchall()
            assert len(fts_hits) == 1
            assert fts_hits[0][0] == "dh-3"
    finally:
        engine.dispose()


def test_transaction_rollback_and_foreign_key_enforcement(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    db_file = tmp_path / "rollback.db"
    db_url = f"sqlite:///{db_file.as_posix()}"
    monkeypatch.setenv("DATABASE_URL", db_url)

    gen_root = tmp_path / "generated"
    man_dir = tmp_path / "manifests"
    generate_dataset(profile="small", seed=42, generated_root=gen_root, manifests_dir=man_dir)
    command.upgrade(_alembic_cfg(db_url), "head")

    with pytest.raises(RuntimeError, match="Simulated mid-seed transaction failure"):
        seed_database(
            profile="small",
            database_url=db_url,
            generated_root=gen_root,
            manifests_dir=man_dir,
            credentials_path=tmp_path / "creds.json",
            force_fail_after_insert=True,
        )

    # Confirm complete rollback -> zero rows left in users, orders, and document_chunks_fts
    engine = build_engine(db_url)
    try:
        session_factory = build_session_factory(engine)
        with session_factory() as session:
            assert (session.scalar(select(func.count()).select_from(User)) or 0) == 0
            assert (session.scalar(select(func.count()).select_from(Order)) or 0) == 0
            assert session.execute(text("SELECT count(*) FROM document_chunks_fts")).scalar_one() == 0

            # Foreign key enforcement on every connection
            with pytest.raises(IntegrityError):
                session.add(
                    Order(
                        order_id="ORD-BAD-FK",
                        customer_id="NO_SUCH_USER",
                        status="PLACED",
                        placed_at=datetime(2026, 6, 1, 8, 0, tzinfo=timezone.utc),
                        updated_at=datetime(2026, 6, 1, 8, 0, tzinfo=timezone.utc),
                        shipping_paise=4900,
                        total_paise=4900,
                        data_origin="live",
                    )
                )
                session.commit()
    finally:
        engine.dispose()


def test_negative_db_integrity_and_business_rule_checks(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    db_file = tmp_path / "negative_db.db"
    db_url = f"sqlite:///{db_file.as_posix()}"
    monkeypatch.setenv("DATABASE_URL", db_url)

    gen_root = tmp_path / "generated"
    man_dir = tmp_path / "manifests"
    generate_dataset(profile="small", seed=42, generated_root=gen_root, manifests_dir=man_dir)
    command.upgrade(_alembic_cfg(db_url), "head")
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
        with session_scope(session_factory) as session:
            # 1. Partial unique index prevents second ACTIVE version for same document
            with pytest.raises(IntegrityError):
                session.add(
                    DocumentVersion(
                        version_id="doc-delivery-help-v2",
                        document_id="doc-delivery-help",
                        version_number=2,
                        source_filename="dup.md",
                        stored_path="data/policies/dup.md",
                        content_type="text/markdown",
                        file_size_bytes=128,
                        checksum_sha256="b" * 64,
                        status="ACTIVE",
                        chunk_count=0,
                    )
                )
                session.flush()
            session.rollback()

            # 2. Check constraint prevents refund > paid on payments
            with pytest.raises(IntegrityError):
                pay = session.get(Payment, "PAY002")
                assert pay is not None
                pay.refunded_paise = 500
                session.flush()
            session.rollback()

            # 3. Validator catches premature review on IN_TRANSIT order & wrong customer
            session.add(
                Review(
                    review_id="REV-BAD",
                    line_id="L002",
                    customer_id="C001",
                    rating=5,
                    reviewed_at=datetime(2026, 6, 9, 8, 0, tzinfo=timezone.utc),
                    comment="Reviewed before delivery!",
                    data_origin="live",
                )
            )
            # 4. Validator catches ticket owner mismatch with conversation
            session.add(
                Conversation(
                    conversation_id="conv-mismatch",
                    customer_id="C001",
                    state="WAITING_FOR_REP",
                )
            )
            session.add(
                Ticket(
                    ticket_id="TCK-BAD",
                    conversation_id="conv-mismatch",
                    customer_id="C002",
                    category="Billing",
                    queue="Billing",
                    status="IN_PROGRESS",
                    assignee_id=None,
                    summary="Mismatched owner",
                )
            )
            # 5. Validator catches shopper assigned a staff queue membership
            session.add(QueueMembership(staff_id="C001", queue_name="Shipping"))
            session.flush()

            report = validate_database_session(session, profile=None)
            assert report.passed is False
            rules_hit = {i.rule for i in report.issues}
            assert "review_after_delivery_sql" in rules_hit
            assert "ticket_ownership_sql" in rules_hit
            assert "claimed_requires_assignee" in rules_hit
            assert "staff_role_only" in rules_hit
    finally:
        engine.dispose()
