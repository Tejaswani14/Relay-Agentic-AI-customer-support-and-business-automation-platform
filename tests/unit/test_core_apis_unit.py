from __future__ import annotations

from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import func, select

from backend.app.database.session import build_engine, build_session_factory, session_scope
from backend.app.models import Conversation, Message, Order, OrderItem, Payment, Product
from backend.app.services.auth_service import AuthenticatedActor
from backend.app.services.conversation_service import (
    _derive_title_from_text,
    create_conversation,
    get_conversation_detail,
    list_conversations,
    send_customer_message,
)
from backend.app.services.order_service import lookup_shopper_order
from backend.app.services.response_engine import PersistenceOnlyResponseEngine
from backend.app.services.security import AccountRateLimiter, ApiError
from scripts.generate import generate_dataset
from scripts.seed import seed_database


def _shopper_actor(actor_id: str) -> AuthenticatedActor:
    now = datetime(2026, 6, 10, 12, 0, tzinfo=timezone.utc)
    return AuthenticatedActor(
        actor_id=actor_id,
        display_name=actor_id,
        email=f"{actor_id.lower()}@example.com",
        role="shopper",
        queues=[],
        runtime_mode="lite",
        csrf_token="csrf-unit",
        session_id="sess-unit",
        expires_at=now + timedelta(hours=8),
        last_seen_at=now,
    )


def test_title_derivation_and_multi_item_order_lookup(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    assert _derive_title_from_text("  Where is   ORD-1042? ") == "Where is ORD-1042?"
    long_text = "Where is my order ORD-1042 because courier tracking has not updated since Monday?"
    derived = _derive_title_from_text(long_text)
    assert len(derived) <= 60
    assert derived.endswith("...")

    db_file = tmp_path / "multi_order.db"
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
        sf = build_session_factory(engine)
        with session_scope(sf) as db:
            now = datetime(2026, 6, 10, 12, 0, tzinfo=timezone.utc)
            db.add(
                Order(
                    order_id="ORD-3001",
                    customer_id="C001",
                    status="PROCESSING",
                    placed_at=now,
                    updated_at=now,
                    shipping_paise=0,
                    total_paise=309700,
                    data_origin="live",
                )
            )
            db.flush()
            db.add_all(
                [
                    OrderItem(
                        line_id="L301",
                        order_id="ORD-3001",
                        product_id="P001",
                        qty=1,
                        unit_paise=149900,
                        returnable_at_sale=True,
                        exchangeable_at_sale=True,
                        data_origin="live",
                    ),
                    OrderItem(
                        line_id="L302",
                        order_id="ORD-3001",
                        product_id="P002",
                        qty=2,
                        unit_paise=79900,
                        returnable_at_sale=True,
                        exchangeable_at_sale=True,
                        data_origin="live",
                    ),
                ]
            )
            db.add(
                Payment(
                    payment_id="PAY301",
                    order_id="ORD-3001",
                    method="CARD",
                    status="PAID",
                    amount_due_paise=309700,
                    paid_paise=309700,
                    refunded_paise=0,
                    paid_at=now,
                    data_origin="live",
                )
            )
            db.flush()

            dto = lookup_shopper_order(db, _shopper_actor("C001"), "ord-3001")
            assert dto.order_id == "ORD-3001"
            assert len(dto.items) == 2
            assert dto.items[0].product_name == "Canvas Shoes"
            assert dto.items[1].product_name == "Laptop Sleeve"
            assert dto.items[1].qty == 2
            assert dto.items[1].line_total_paise == 159800
            assert dto.shipping_paise == 0
            assert dto.total_paise == 309700
            assert dto.eta is None
    finally:
        engine.dispose()


def test_message_rollback_and_internal_note_exclusion(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    db_file = tmp_path / "msg_unit.db"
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
        sf = build_session_factory(engine)
        actor = _shopper_actor("C001")
        with session_scope(sf) as db:
            conv, _ = create_conversation(db, actor)
            db.add(
                Message(
                    message_id="msg-internal-1",
                    conversation_id=conv.conversation_id,
                    sender_role="staff",
                    sender_id="S001",
                    visibility="internal",
                    text="SECRET STAFF NOTE",
                    sent_at=datetime(2026, 6, 10, 12, 1, tzinfo=timezone.utc),
                    client_message_id="int-uuid-1",
                    processing_status="COMPLETED",
                    data_origin="live",
                )
            )
            db.flush()
            conv_id = conv.conversation_id

        with session_scope(sf) as db:
            # Internal-only messages do not expose private notes or show empty history
            history = list_conversations(db, actor)
            assert history.items == []

            detail = get_conversation_detail(db, actor, conv_id)
            assert detail.messages == []

        # Force mid-turn failure inside response engine -> entire message transaction rolls back
        class BrokenEngine:
            def process_turn(self, *_args, **_kwargs):
                raise RuntimeError("Simulated mid-turn engine crash")

        with pytest.raises(RuntimeError, match="Simulated mid-turn engine crash"):
            with session_scope(sf) as db:
                send_customer_message(
                    db,
                    actor,
                    conv_id,
                    client_message_id="client-uuid-rollback-1",
                    text="Should roll back cleanly",
                    response_engine=BrokenEngine(),  # type: ignore[arg-type]
                    rate_limiter=AccountRateLimiter(),
                )

        with session_scope(sf) as db:
            public_count = (
                db.scalar(
                    select(func.count())
                    .select_from(Message)
                    .where(
                        Message.conversation_id == conv_id,
                        Message.visibility == "public",
                    )
                )
                or 0
            )
            assert public_count == 0
            stored_conv = db.get(Conversation, conv_id)
            assert stored_conv is not None and stored_conv.version == 1
    finally:
        engine.dispose()
