from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import func, select

from backend.app.config import Settings
from backend.app.database.session import build_engine, build_session_factory, session_scope
from backend.app.main import create_app
from backend.app.models import Conversation, Message, ReplayKey
from backend.app.services.response_engine import EngineTurnResult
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


def _setup_app(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    db_file = tmp_path / "core_api_test.db"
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
        session_secret="test-core-api-secret-at-least-16-chars",
        message_rate_limit_per_minute=20,
    )
    return db_url, settings, clock


def _sign_in(client: TestClient, email: str) -> str:
    res = client.post(
        "/api/v1/sessions",
        json={"email": email, "password": TEST_PASSWORDS[email]},
    )
    assert res.status_code == 200
    return res.json()["csrf_token"]


def test_order_lookup_ownership_fields_and_auth(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    _db_url, settings, clock = _setup_app(tmp_path, monkeypatch)
    app = create_app(settings, clock=clock)

    with (
        TestClient(app) as anon,
        TestClient(app) as c1,
        TestClient(app) as c2,
        TestClient(app) as staff,
        TestClient(app) as admin,
    ):
        assert anon.get("/api/v1/orders/ORD-1042").status_code == 401

        _sign_in(c1, "shopper0001@example.com")
        _sign_in(c2, "shopper0002@example.com")
        _sign_in(staff, "staff001@example.com")
        _sign_in(admin, "admin@example.com")

        # Non-shopper roles blocked from shopper order endpoint
        assert staff.get("/api/v1/orders/ORD-1042").status_code == 403
        assert admin.get("/api/v1/orders/ORD-1042").status_code == 403

        # Shopper A -> ORD-1042
        r1042 = c1.get("/api/v1/orders/ORD-1042")
        assert r1042.status_code == 200
        d1042 = r1042.json()
        assert d1042["order_id"] == "ORD-1042"
        assert d1042["status"] == "DELIVERED"
        assert d1042["shipping_paise"] == 0
        assert d1042["total_paise"] == 149900
        assert d1042["payment_method"] == "UPI"
        assert d1042["payment_status"] == "PAID"
        assert d1042["delivered_at"] == "2026-06-09T10:00:00Z"
        assert d1042["eta"] is None
        assert len(d1042["items"]) == 1
        assert d1042["items"][0]["product_name"] == "Canvas Shoes"
        assert d1042["items"][0]["qty"] == 1
        assert "payment_id" not in r1042.text
        assert "customer_id" not in r1042.text

        # Shopper B -> ORD-2048
        r2048 = c2.get("/api/v1/orders/ORD-2048")
        assert r2048.status_code == 200
        d2048 = r2048.json()
        assert d2048["shipping_paise"] == 4900
        assert d2048["total_paise"] == 84800
        assert d2048["payment_method"] == "COD"
        assert d2048["payment_status"] == "PENDING"
        assert d2048["eta"] == "2026-06-12T12:00:00Z"
        assert d2048["items"][0]["product_name"] == "Laptop Sleeve"

        # Foreign order & nonexistent order produce identical 404
        c1_foreign = c1.get("/api/v1/orders/ORD-2048")
        c1_missing = c1.get("/api/v1/orders/ORD-9999")
        c2_foreign = c2.get("/api/v1/orders/ORD-1042")
        assert c1_foreign.status_code == c1_missing.status_code == c2_foreign.status_code == 404
        assert c1_foreign.json()["code"] == c1_missing.json()["code"] == "NOT_FOUND"
        assert c1_foreign.json()["message"] == c1_missing.json()["message"] == "Order not found."


def test_conversations_pagination_messages_idempotency_and_persistence(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    db_url, settings, clock = _setup_app(tmp_path, monkeypatch)
    app1 = create_app(settings, clock=clock)

    with TestClient(app1) as c1, TestClient(app1) as c2:
        csrf1 = _sign_in(c1, "shopper0001@example.com")
        csrf2 = _sign_in(c2, "shopper0002@example.com")

        # 1. Create conversation with idempotency retry -> same ID
        r_create1 = c1.post(
            "/api/v1/conversations",
            json={},
            headers={"X-CSRF-Token": csrf1, "Idempotency-Key": "create-key-1"},
        )
        assert r_create1.status_code == 201
        conv1_id = r_create1.json()["conversation_id"]
        assert r_create1.json()["state"] == "BOT_ACTIVE"
        assert r_create1.json()["verified_order_id"] is None
        assert r_create1.json()["version"] == 1

        r_create_replay = c1.post(
            "/api/v1/conversations",
            json={},
            headers={"X-CSRF-Token": csrf1, "Idempotency-Key": "create-key-1"},
        )
        assert r_create_replay.status_code == 200
        assert r_create_replay.json()["conversation_id"] == conv1_id

        # Empty conversation excluded from list
        assert c1.get("/api/v1/conversations").json()["items"] == []

        # 2. Send validated message + check title update, chronological order, & no fake AI
        clock.advance(seconds=10)
        msg_payload = {
            "client_message_id": "11111111-1111-4111-8111-111111111111",
            "text": "Where is ORD-1042?",
        }
        m1 = c1.post(
            f"/api/v1/conversations/{conv1_id}/messages",
            json=msg_payload,
            headers={"X-CSRF-Token": csrf1},
        )
        assert m1.status_code == 200
        b1 = m1.json()
        assert b1["replayed"] is False
        assert b1["title"] == "Where is ORD-1042?"
        assert b1["engine_status"] == "STORED_NO_ENGINE"
        assert b1["assistant_message"] is None
        assert b1["customer_message"]["processing_status"] == "COMPLETED"

        # Identical retry returns existing message cleanly without creating duplicate
        m1_retry = c1.post(
            f"/api/v1/conversations/{conv1_id}/messages",
            json=msg_payload,
            headers={"X-CSRF-Token": csrf1},
        )
        assert m1_retry.status_code == 200
        assert m1_retry.json()["replayed"] is True
        assert m1_retry.json()["customer_message"]["message_id"] == b1["customer_message"]["message_id"]

        # Same client_message_id with changed content -> 409 conflict
        m1_conflict = c1.post(
            f"/api/v1/conversations/{conv1_id}/messages",
            json={
                "client_message_id": "11111111-1111-4111-8111-111111111111",
                "text": "Changed text payload",
            },
            headers={"X-CSRF-Token": csrf1},
        )
        assert m1_conflict.status_code == 409
        assert m1_conflict.json()["code"] == "IDEMPOTENCY_CONFLICT"

        # Send 2 more messages & test detail pagination (ASC order)
        clock.advance(seconds=5)
        c1.post(
            f"/api/v1/conversations/{conv1_id}/messages",
            json={"client_message_id": "22222222-2222-4222-8222-222222222222", "text": "Second message"},
            headers={"X-CSRF-Token": csrf1},
        )
        clock.advance(seconds=5)
        c1.post(
            f"/api/v1/conversations/{conv1_id}/messages",
            json={"client_message_id": "33333333-3333-4333-8333-333333333333", "text": "Third message"},
            headers={"X-CSRF-Token": csrf1},
        )

        page1 = c1.get(f"/api/v1/conversations/{conv1_id}?limit=2")
        assert page1.status_code == 200
        p1 = page1.json()
        assert [m["text"] for m in p1["messages"]] == ["Where is ORD-1042?", "Second message"]
        assert p1["next_cursor"] is not None

        page2 = c1.get(f"/api/v1/conversations/{conv1_id}?limit=2&cursor={p1['next_cursor']}")
        p2 = page2.json()
        assert [m["text"] for m in p2["messages"]] == ["Third message"]
        assert p2["next_cursor"] is None

        # Create two more non-empty conversations and test history DESC pagination
        for idx in (2, 3):
            clock.advance(seconds=10)
            rc = c1.post("/api/v1/conversations", json={}, headers={"X-CSRF-Token": csrf1})
            cid = rc.json()["conversation_id"]
            c1.post(
                f"/api/v1/conversations/{cid}/messages",
                json={"client_message_id": f"conv{idx}-msg1-uuid", "text": f"Topic {idx}"},
                headers={"X-CSRF-Token": csrf1},
            )

        hist1 = c1.get("/api/v1/conversations?limit=2").json()
        assert len(hist1["items"]) == 2
        assert [item["title"] for item in hist1["items"]] == ["Topic 3", "Topic 2"]
        hist2 = c1.get(f"/api/v1/conversations?limit=2&cursor={hist1['next_cursor']}").json()
        assert len(hist2["items"]) == 1
        assert hist2["items"][0]["conversation_id"] == conv1_id

        # Customer isolation: C002 cannot view or write C001 conversation
        assert c2.get(f"/api/v1/conversations/{conv1_id}").status_code == 404
        assert c2.get("/api/v1/conversations/conv-does-not-exist").status_code == 404
        assert (
            c2.post(
                f"/api/v1/conversations/{conv1_id}/messages",
                json={"client_message_id": "cross-cust-uuid-1", "text": "Sneak in"},
                headers={"X-CSRF-Token": csrf2},
            ).status_code
            == 404
        )

    # 3. Verify persistence across backend restart
    app2 = create_app(settings, clock=clock)
    with TestClient(app2) as c1_restarted:
        c1_restarted.post(
            "/api/v1/sessions",
            json={"email": "shopper0001@example.com", "password": TEST_PASSWORDS["shopper0001@example.com"]},
        )
        reloaded = c1_restarted.get(f"/api/v1/conversations/{conv1_id}")
        assert reloaded.status_code == 200
        assert len(reloaded.json()["messages"]) == 3


def test_message_validation_resolved_rate_limit_security_and_concurrency(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    db_url, settings, clock = _setup_app(tmp_path, monkeypatch)
    app = create_app(settings, clock=clock)

    with TestClient(app) as client:
        csrf = _sign_in(client, "shopper0001@example.com")
        conv_id = client.post(
            "/api/v1/conversations", json={}, headers={"X-CSRF-Token": csrf}
        ).json()["conversation_id"]

        # Input validations -> 422
        for bad_body in (
            {"client_message_id": "valid-client-id-1", "text": ""},
            {"client_message_id": "valid-client-id-1", "text": "   \n\t  "},
            {"client_message_id": "valid-client-id-1", "text": "a" * 2001},
            {"client_message_id": "short", "text": "Valid message"},
            {"client_message_id": "valid-client-id-1", "text": "Valid", "state": "RESOLVED"},
        ):
            r422 = client.post(
                f"/api/v1/conversations/{conv_id}/messages",
                json=bad_body,
                headers={"X-CSRF-Token": csrf},
            )
            assert r422.status_code == 422

        # CSRF & Origin security checks
        assert client.post("/api/v1/conversations", json={}).status_code == 403
        assert (
            client.post(
                f"/api/v1/conversations/{conv_id}/messages",
                json={"client_message_id": "sec-id-12345", "text": "Missing CSRF"},
            ).status_code
            == 403
        )
        assert (
            client.post(
                f"/api/v1/conversations/{conv_id}/messages",
                json={"client_message_id": "sec-id-12345", "text": "Bad CSRF"},
                headers={"X-CSRF-Token": "wrong-token"},
            ).status_code
            == 403
        )
        assert (
            client.post(
                f"/api/v1/conversations/{conv_id}/messages",
                json={"client_message_id": "sec-id-12345", "text": "Evil origin"},
                headers={"X-CSRF-Token": csrf, "Origin": "https://evil.example"},
            ).status_code
            == 403
        )

        # Concurrent duplicate submissions across independent app connections create strictly ONE message
        app_worker_2 = create_app(settings, clock=clock)
        with TestClient(app_worker_2) as w2:
            w2.cookies.update(client.cookies)

            def _send_with(w: TestClient):
                return w.post(
                    f"/api/v1/conversations/{conv_id}/messages",
                    json={"client_message_id": "concurrent-uuid-01", "text": "Hello concurrently"},
                    headers={"X-CSRF-Token": csrf},
                )

            with ThreadPoolExecutor(max_workers=2) as pool:
                results = list(pool.map(_send_with, [client, w2]))
        assert all(r.status_code == 200 for r in results), [(r.status_code, r.text) for r in results]

        engine = build_engine(db_url)
        try:
            with build_session_factory(engine)() as db:
                count = db.scalar(
                    select(func.count())
                    .select_from(Message)
                    .where(
                        Message.conversation_id == conv_id,
                        Message.client_message_id == "concurrent-uuid-01",
                    )
                )
                assert count == 1
        finally:
            engine.dispose()

        # Per-account rate limit: 1 message already sent above, send 19 more -> 21st returns 429
        for n in range(19):
            ok = client.post(
                f"/api/v1/conversations/{conv_id}/messages",
                json={"client_message_id": f"rate-limit-uuid-{n:02d}", "text": f"Turn {n}"},
                headers={"X-CSRF-Token": csrf},
            )
            assert ok.status_code == 200

        r429 = client.post(
            f"/api/v1/conversations/{conv_id}/messages",
            json={"client_message_id": "rate-limit-uuid-over", "text": "Over limit"},
            headers={"X-CSRF-Token": csrf},
        )
        assert r429.status_code == 429
        assert r429.json()["code"] == "RATE_LIMITED"
        assert "Retry-After" in r429.headers

        # Resolved conversation becomes read-only (409)
        clock.advance(minutes=2)
        engine = build_engine(db_url)
        try:
            with session_scope(build_session_factory(engine)) as db:
                c = db.get(Conversation, conv_id)
                assert c is not None
                c.state = "RESOLVED"
        finally:
            engine.dispose()

        r_resolved = client.post(
            f"/api/v1/conversations/{conv_id}/messages",
            json={"client_message_id": "after-resolve-uuid", "text": "Should fail"},
            headers={"X-CSRF-Token": csrf},
        )
        assert r_resolved.status_code == 409
        assert r_resolved.json()["code"] == "CONVERSATION_RESOLVED"


def test_immediate_create_and_send_consecutive_empty_convs_and_concurrent_independent_writers(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    db_url, settings, clock = _setup_app(tmp_path, monkeypatch)
    high_limit_settings = settings.model_copy(update={"message_rate_limit_per_minute": 200})
    app = create_app(high_limit_settings, clock=clock)

    with TestClient(app) as c1, TestClient(create_app(high_limit_settings, clock=clock)) as c2:
        csrf1 = _sign_in(c1, "shopper0001@example.com")
        csrf2 = _sign_in(c2, "shopper0002@example.com")

        # Multiple consecutive empty conversations are each committed and immediately retrievable
        created_ids: list[str] = []
        for idx in range(3):
            r_create = c1.post(
                "/api/v1/conversations",
                json={},
                headers={"X-CSRF-Token": csrf1, "Idempotency-Key": f"idem-seq-{idx:02d}-abcd"},
            )
            assert r_create.status_code == 201
            cid = r_create.json()["conversation_id"]
            created_ids.append(cid)

            # Empty conversation is immediately visible to owner by direct GET and hidden from history
            detail = c1.get(f"/api/v1/conversations/{cid}")
            assert detail.status_code == 200
            assert detail.json()["messages"] == []
            assert c2.get(f"/api/v1/conversations/{cid}").status_code == 404

            # Independent DB connection immediately sees the committed conversation row
            eng = build_engine(db_url)
            try:
                with build_session_factory(eng)() as probe_db:
                    assert probe_db.get(Conversation, cid) is not None
            finally:
                eng.dispose()

        assert len(set(created_ids)) == 3
        assert c1.get("/api/v1/conversations").json()["items"] == []

        # Replaying with same Idempotency-Key returns 200 and creates zero extra conversations or replay keys
        replay = c1.post(
            "/api/v1/conversations",
            json={},
            headers={"X-CSRF-Token": csrf1, "Idempotency-Key": "idem-seq-00-abcd"},
        )
        assert replay.status_code == 200
        assert replay.json()["conversation_id"] == created_ids[0]

        # Advance clock >60s so session activity heartbeat triggers concurrently with reads/writes
        clock.advance(minutes=2)

        workers = [create_app(high_limit_settings, clock=clock) for _ in range(4)]
        clients = [TestClient(w) for w in workers]
        try:
            for cl in clients:
                cl.cookies.update(c1.cookies)

            # Concurrent GETs triggering isolated session heartbeat must never deadlock
            with ThreadPoolExecutor(max_workers=4) as pool:
                get_res = list(pool.map(lambda cl: cl.get(f"/api/v1/conversations/{created_ids[0]}"), clients))
            assert all(r.status_code == 200 for r in get_res)

            # Concurrent independent message submissions across separate app instances all succeed
            def _send_independent(idx: int):
                cl = clients[idx % 4]
                return cl.post(
                    f"/api/v1/conversations/{created_ids[0]}/messages",
                    json={"client_message_id": f"indep-msg-{idx:02d}-abcd", "text": f"Parallel note {idx}"},
                    headers={"X-CSRF-Token": csrf1},
                )

            with ThreadPoolExecutor(max_workers=4) as pool:
                post_res = list(pool.map(_send_independent, range(16)))
            assert all(r.status_code == 200 for r in post_res), [(r.status_code, r.text) for r in post_res]

            eng = build_engine(db_url)
            try:
                with build_session_factory(eng)() as verify_db:
                    msg_count = verify_db.scalar(
                        select(func.count())
                        .select_from(Message)
                        .where(Message.conversation_id == created_ids[0])
                    )
                    assert msg_count == 16
                    replay_count = verify_db.scalar(
                        select(func.count()).select_from(ReplayKey)
                    )
                    assert replay_count == 3
            finally:
                eng.dispose()
        finally:
            for cl in clients:
                cl.close()

        assert c2.get("/api/v1/conversations").json()["items"] == []
        _ = csrf2


def test_transient_db_failure_retry_replay_key_consistency_and_restart_persistence(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    db_url, settings, clock = _setup_app(tmp_path, monkeypatch)

    class FlakyOnceEngine:
        def __init__(self) -> None:
            self.calls = 0

        def process_turn(self, _db, _actor, conversation, _customer_message):
            self.calls += 1
            if self.calls == 1:
                from sqlalchemy.exc import OperationalError

                raise OperationalError("INSERT", {}, Exception("database is locked"))
            return EngineTurnResult(assistant_message=None, engine_status="STORED_NO_ENGINE")

    flaky_engine = FlakyOnceEngine()
    app = create_app(settings, clock=clock, response_engine=flaky_engine)  # type: ignore[arg-type]

    with TestClient(app) as client:
        csrf = _sign_in(client, "shopper0001@example.com")
        c_resp = client.post(
            "/api/v1/conversations",
            json={},
            headers={"X-CSRF-Token": csrf, "Idempotency-Key": "idem-flaky-conv-1"},
        )
        assert c_resp.status_code == 201
        conv_id = c_resp.json()["conversation_id"]

        # First attempt fails transiently with 503 and rolls back completely
        fail_resp = client.post(
            f"/api/v1/conversations/{conv_id}/messages",
            json={"client_message_id": "flaky-msg-uuid-01", "text": "Retry after 503"},
            headers={"X-CSRF-Token": csrf},
        )
        assert fail_resp.status_code == 503
        assert fail_resp.json()["retryable"] is True
        assert client.get(f"/api/v1/conversations/{conv_id}").json()["messages"] == []

        # Retry with same client_message_id succeeds cleanly and stores strictly 1 message
        ok_resp = client.post(
            f"/api/v1/conversations/{conv_id}/messages",
            json={"client_message_id": "flaky-msg-uuid-01", "text": "Retry after 503"},
            headers={"X-CSRF-Token": csrf},
        )
        assert ok_resp.status_code == 200
        assert ok_resp.json()["replayed"] is False

    # Survives full backend restart
    restarted = create_app(settings, clock=clock)
    with TestClient(restarted) as c_after:
        _sign_in(c_after, "shopper0001@example.com")
        detail = c_after.get(f"/api/v1/conversations/{conv_id}").json()
        assert [m["text"] for m in detail["messages"]] == ["Retry after 503"]
