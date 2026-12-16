from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient

from backend.app.config import Settings
from backend.app.main import create_app
from scripts.generate import generate_dataset
from scripts.seed import seed_database
from scripts.validate import validate_database

SAMPLES_DIR = Path(__file__).resolve().parents[2] / "data" / "sample_uploads"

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


def _setup_knowledge_app(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    db_file = tmp_path / "knowledge_api_test.db"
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
        session_secret="test-knowledge-api-secret-min16",
    )
    return db_url, gen_root, man_dir, settings, clock


def _sign_in(client: TestClient, email: str) -> str:
    res = client.post(
        "/api/v1/sessions",
        json={"email": email, "password": TEST_PASSWORDS[email]},
    )
    assert res.status_code == 200
    return res.json()["csrf_token"]


def test_knowledge_admin_rbac_and_csrf_guards(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    _db_url, _gen, _man, settings, clock = _setup_knowledge_app(tmp_path, monkeypatch)
    app = create_app(settings, clock=clock)

    with TestClient(app) as anon:
        assert anon.get("/api/v1/documents").status_code == 401
        assert anon.get("/api/v1/documents/search?q=delivery").status_code == 401

    with TestClient(app) as shopper:
        shopper_csrf = _sign_in(shopper, "shopper0001@example.com")
        assert shopper.get("/api/v1/documents").status_code == 403
        assert shopper.get("/api/v1/documents/search?q=delivery").status_code == 403
        upload_attempt = shopper.post(
            "/api/v1/documents",
            files={"file": ("p.md", b"# Policy\n\n## 1. Rule\nValid text.", "text/markdown")},
            data={"title": "Unauthorized", "category": "General"},
            headers={"X-CSRF-Token": shopper_csrf},
        )
        assert upload_attempt.status_code == 403

    with TestClient(app) as staff:
        _sign_in(staff, "staff001@example.com")
        assert staff.get("/api/v1/documents").status_code == 403

    with TestClient(app) as admin:
        _sign_in(admin, "admin@example.com")
        no_csrf = admin.post(
            "/api/v1/documents",
            files={"file": ("p.md", b"# Policy\n\n## 1. Rule\nValid text.", "text/markdown")},
            data={"title": "Missing CSRF", "category": "General"},
        )
        assert no_csrf.status_code == 403
        assert no_csrf.json()["code"] == "CSRF_FAILED"


def test_full_document_lifecycle_versioning_failure_recovery_retire_and_fts5(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    db_url, gen_root, man_dir, settings, clock = _setup_knowledge_app(tmp_path, monkeypatch)
    app = create_app(settings, clock=clock)

    with TestClient(app) as admin:
        csrf = _sign_in(admin, "admin@example.com")
        headers = {"X-CSRF-Token": csrf}

        # 1. Seeded catalog lists Delivery Help v1 active
        listing = admin.get("/api/v1/documents")
        assert listing.status_code == 200
        body = listing.json()
        assert body["counts"]["total_documents"] == 1
        assert body["counts"]["published_documents"] == 1
        assert body["items"][0]["document_id"] == "doc-delivery-help"

        # 2. Upload Returns Policy v1 (.md) -> READY, NOT in FTS5 yet
        v1_bytes = (SAMPLES_DIR / "returns_policy_v1.md").read_bytes()
        up_v1 = admin.post(
            "/api/v1/documents",
            files={"file": ("returns_policy_v1.md", v1_bytes, "text/markdown")},
            data={"title": "Returns and Exchange Policy", "category": "Returns & Refunds"},
            headers=headers,
        )
        assert up_v1.status_code == 201
        v1_doc = up_v1.json()["document"]
        doc_id = v1_doc["document_id"]
        assert v1_doc["active_version"] is None
        assert v1_doc["versions"][0]["status"] == "READY"
        assert v1_doc["versions"][0]["chunk_count"] == 3

        # Duplicate upload rejected cleanly (409 DUPLICATE_CONTENT)
        dup_up = admin.post(
            "/api/v1/documents",
            files={"file": ("returns_policy_v1.md", v1_bytes, "text/markdown")},
            data={"title": "Duplicate", "category": "Returns & Refunds"},
            headers=headers,
        )
        assert dup_up.status_code == 409
        assert dup_up.json()["code"] == "DUPLICATE_CONTENT"

        # Empty 0-byte upload rejected cleanly (422 EMPTY_FILE)
        zero_up = admin.post(
            "/api/v1/documents",
            files={"file": ("empty.md", b"", "text/markdown")},
            data={"title": "Zero Bytes", "category": "General"},
            headers=headers,
        )
        assert zero_up.status_code == 422
        assert zero_up.json()["code"] == "EMPTY_FILE"

        # Draft READY v1 must NOT appear in active FTS5 search
        pre_pub_search = admin.get("/api/v1/documents/search?q=innerwear clearance tags")
        assert pre_pub_search.status_code == 200
        assert pre_pub_search.json()["total"] == 0

        # 3. Publish v1 -> ACTIVE, indexed into FTS5
        pub_v1 = admin.post(
            f"/api/v1/documents/{doc_id}/versions/1/publish",
            json={"expected_active_version": None},
            headers=headers,
        )
        assert pub_v1.status_code == 200
        assert pub_v1.json()["active_version"] == 1

        # Re-publishing with stale expected_active_version=None returns 409
        stale_pub = admin.post(
            f"/api/v1/documents/{doc_id}/versions/1/publish",
            json={"expected_active_version": None},
            headers=headers,
        )
        assert stale_pub.status_code == 409
        assert stale_pub.json()["code"] == "STALE_ACTIVE_VERSION"

        post_pub_search = admin.get("/api/v1/documents/search?q=innerwear clearance tags")
        assert post_pub_search.status_code == 200
        hits = post_pub_search.json()["results"]
        assert len(hits) >= 1
        assert hits[0]["document_id"] == doc_id
        assert hits[0]["version_number"] == 1

        # 4. Upload v2 (.md) -> v1 stays ACTIVE until v2 published
        v2_bytes = (SAMPLES_DIR / "returns_policy_v2.md").read_bytes()
        up_v2 = admin.post(
            "/api/v1/documents",
            files={"file": ("returns_policy_v2.md", v2_bytes, "text/markdown")},
            data={
                "title": "Returns and Exchange Policy",
                "category": "Returns & Refunds",
                "existing_document_id": doc_id,
            },
            headers=headers,
        )
        assert up_v2.status_code == 201
        assert up_v2.json()["created_version_number"] == 2
        assert up_v2.json()["document"]["active_version"] == 1

        # 5. Upload scanned/image-only PDF as v3 -> records FAILED, keeps v1 ACTIVE
        scanned_bytes = (SAMPLES_DIR / "scanned_image_only.pdf").read_bytes()
        up_v3 = admin.post(
            "/api/v1/documents",
            files={"file": ("scanned_image_only.pdf", scanned_bytes, "application/pdf")},
            data={
                "title": "Returns and Exchange Policy",
                "category": "Returns & Refunds",
                "existing_document_id": doc_id,
            },
            headers=headers,
        )
        assert up_v3.status_code == 201
        v3_doc = up_v3.json()["document"]
        assert v3_doc["active_version"] == 1
        v3_ver = next(v for v in v3_doc["versions"] if v["version_number"] == 3)
        assert v3_ver["status"] == "FAILED"
        assert "Scanned or image-only PDFs" in (v3_ver["error_reason"] or "")

        # Retry failed v3 -> updates v3 in place without duplicating versions
        retry_v3 = admin.post(
            f"/api/v1/documents/{doc_id}/versions/3/retry",
            json={},
            headers=headers,
        )
        assert retry_v3.status_code == 200
        assert len(retry_v3.json()["versions"]) == 3

        # 6. Publish v2 -> retires v1 atomically, replaces FTS5 rows with v2
        pub_v2 = admin.post(
            f"/api/v1/documents/{doc_id}/versions/2/publish",
            json={"expected_active_version": 1},
            headers=headers,
        )
        assert pub_v2.status_code == 200
        assert pub_v2.json()["active_version"] == 2
        v1_after = next(v for v in pub_v2.json()["versions"] if v["version_number"] == 1)
        assert v1_after["status"] == "RETIRED"

        v2_search = admin.get("/api/v1/documents/search?q=outer parcel label 48 hours")
        assert v2_search.status_code == 200
        doc_hits = [h for h in v2_search.json()["results"] if h["document_id"] == doc_id]
        assert len(doc_hits) >= 1
        assert all(h["version_number"] == 2 for h in doc_hits)

        # 7. Upload & publish searchable PDF (shipping_policy.pdf) with page numbers
        pdf_bytes = (SAMPLES_DIR / "shipping_policy.pdf").read_bytes()
        up_pdf = admin.post(
            "/api/v1/documents",
            files={"file": ("shipping_policy.pdf", pdf_bytes, "application/pdf")},
            data={"title": "Shipping Policy Sample", "category": "Delivery"},
            headers=headers,
        )
        assert up_pdf.status_code == 201
        pdf_doc_id = up_pdf.json()["document"]["document_id"]
        preview = admin.get(f"/api/v1/documents/{pdf_doc_id}/versions/1")
        assert preview.status_code == 200
        assert any(c["page_number"] == 2 for c in preview.json()["chunks"])

        pub_pdf = admin.post(
            f"/api/v1/documents/{pdf_doc_id}/versions/1/publish",
            json={"expected_active_version": None},
            headers=headers,
        )
        assert pub_pdf.status_code == 200

        pdf_search = admin.get("/api/v1/documents/search?q=serviceable zones address changes&category=Delivery")
        assert pdf_search.status_code == 200
        assert any(
            h["document_id"] == pdf_doc_id and h["page_number"] == 2
            for h in pdf_search.json()["results"]
        )

        # Part 2 Example 2: "Non-Serviceable Zones" must NOT drag in Return Eligibility Exceptions
        ns_search = admin.get("/api/v1/documents/search?q=Non-Serviceable Zones")
        assert ns_search.status_code == 200
        ns_hits = ns_search.json()["results"]
        assert len(ns_hits) == 1
        assert ns_hits[0]["document_id"] == pdf_doc_id
        assert ns_hits[0]["page_number"] == 2

        # Part 2 Example 1: With no active Refund Policy, "UPI and Card Refund Timelines"
        # must return 0 results rather than Returns v2 "Pickup and Replacement Timelines".
        refund_missing = admin.get("/api/v1/documents/search?q=UPI and Card Refund Timelines")
        assert refund_missing.status_code == 200
        assert refund_missing.json()["total"] == 0

        # Malformed FTS punctuation query must never 500
        weird_search = admin.get("/api/v1/documents/search?q=??? \"NOT\" AND (₹999)*")
        assert weird_search.status_code == 200

        # 8. Retire Returns v2 -> immediately disappears from FTS5 search
        retire_v2 = admin.post(
            f"/api/v1/documents/{doc_id}/retire",
            json={"version": 2},
            headers=headers,
        )
        assert retire_v2.status_code == 200
        assert retire_v2.json()["active_version"] is None

        after_retire_search = admin.get("/api/v1/documents/search?q=innerwear clearance")
        assert after_retire_search.status_code == 200
        assert all(h["document_id"] != doc_id for h in after_retire_search.json()["results"])

    # 9. Persistence across backend restart + full DB integrity validation
    app_restarted = create_app(settings, clock=clock)
    with TestClient(app_restarted) as admin2:
        _sign_in(admin2, "admin@example.com")
        docs_after = admin2.get("/api/v1/documents").json()
        assert docs_after["counts"]["total_documents"] == 3
        pdf_after = admin2.get("/api/v1/documents/search?q=serviceable zones").json()
        assert pdf_after["total"] >= 1

    validation = validate_database(
        db_url,
        profile="small",
    )
    assert validation.passed, f"Validation failed: {validation.issues}"


def test_concurrent_publish_returns_one_success_and_one_conflict(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    db_url, _gen, _man, settings, clock = _setup_knowledge_app(tmp_path, monkeypatch)
    app = create_app(settings, clock=clock)

    with TestClient(app) as admin:
        csrf = _sign_in(admin, "admin@example.com")
        up = admin.post(
            "/api/v1/documents",
            files={
                "file": (
                    "refund_policy.md",
                    (SAMPLES_DIR / "refund_policy.md").read_bytes(),
                    "text/markdown",
                )
            },
            data={"title": "Refund Policy", "category": "Returns & Refunds"},
            headers={"X-CSRF-Token": csrf},
        )
        assert up.status_code == 201
        doc_id = up.json()["document"]["document_id"]

    def _publish_once() -> int:
        with TestClient(app) as client:
            token = _sign_in(client, "admin@example.com")
            res = client.post(
                f"/api/v1/documents/{doc_id}/versions/1/publish",
                json={"expected_active_version": None},
                headers={"X-CSRF-Token": token},
            )
            return res.status_code

    with ThreadPoolExecutor(max_workers=2) as pool:
        statuses = sorted(pool.map(lambda _: _publish_once(), range(2)))

    assert statuses == [200, 409]


def test_deterministic_retrieval_benchmark_improves_precision_and_no_answer() -> None:
    from scripts.evaluate_retrieval import run_retrieval_evaluation

    report = run_retrieval_evaluation()
    baseline = report["baseline_metrics"]
    improved = report["improved_metrics"]

    assert improved["hit_rate_at_1"] == 1.0
    assert improved["precision_at_3"] > baseline["precision_at_3"]
    assert improved["no_answer_accuracy"] == 1.0
    assert improved["incorrect_evidence_query_rate"] == 0.0
    assert improved["queries_passed"] == report["dataset_queries"]
