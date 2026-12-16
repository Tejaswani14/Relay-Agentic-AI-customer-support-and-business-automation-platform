from __future__ import annotations

import argparse
import json
import secrets
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from argon2 import PasswordHasher
from sqlalchemy import inspect, select, text
from sqlalchemy.orm import Session

from backend.app.database.session import build_engine, build_session_factory, session_scope
from backend.app.models import (
    Document,
    DocumentChunk,
    DocumentVersion,
    Order,
    OrderItem,
    Payment,
    Product,
    Queue,
    QueueMembership,
    SeedBatch,
    User,
)
from backend.app.models.base import parse_utc_iso, utc_now
from scripts.common import (
    DEFAULT_GENERATED_DIR,
    DEFAULT_MANIFESTS_DIR,
    DEFAULT_RULES_PATH,
    DEFAULT_SNAPSHOT_ISO,
    PROJECT_ROOT,
    csv_nullable,
    parse_bool_str,
    read_csv,
)
from scripts.validate import validate_database_session, validate_generated_files

_PH = PasswordHasher()


@dataclass(frozen=True)
class SeedResult:
    database_url: str
    profile: str
    batch_id: str
    inserted: dict[str, int]
    skipped: dict[str, int]
    credentials_file: Path | None


def _ensure_migrated(engine) -> None:
    inspector = inspect(engine)
    tables = set(inspector.get_table_names())
    required = {"alembic_version", "users", "orders", "documents", "document_chunks_fts"}
    missing = required - tables
    if missing:
        raise RuntimeError(
            f"Database is not migrated (missing tables: {sorted(missing)}). "
            "Run `alembic upgrade head` before seeding."
        )


def _load_or_create_credentials(
    user_rows: list[dict[str, str]],
    credentials_path: Path,
    explicit_passwords: dict[str, str] | None = None,
) -> dict[str, str]:
    if explicit_passwords is not None:
        return dict(explicit_passwords)

    existing: dict[str, str] = {}
    if credentials_path.is_file():
        loaded = json.loads(credentials_path.read_text(encoding="utf-8"))
        if isinstance(loaded, dict):
            for email, entry in loaded.items():
                if isinstance(entry, dict) and isinstance(entry.get("password"), str):
                    existing[email] = entry["password"]

    output_payload: dict[str, dict[str, str]] = {}
    resolved: dict[str, str] = {}
    for row in user_rows:
        email = row["email"]
        pwd = existing.get(email) or secrets.token_urlsafe(16)
        resolved[email] = pwd
        output_payload[email] = {
            "user_id": row["user_id"],
            "role": row["role"],
            "display_name": row["display_name"],
            "password": pwd,
        }

    credentials_path.parent.mkdir(parents=True, exist_ok=True)
    credentials_path.write_text(json.dumps(output_payload, indent=2) + "\n", encoding="utf-8")
    return resolved


def _verify_or_insert(
    session: Session,
    model_cls: Any,
    pk: Any,
    new_obj: Any,
    compare_fields: list[str],
    table_key: str,
    inserted: dict[str, int],
    skipped: dict[str, int],
) -> None:
    existing = session.get(model_cls, pk)
    if existing is None:
        session.add(new_obj)
        inserted[table_key] = inserted.get(table_key, 0) + 1
        return

    for field in compare_fields:
        if getattr(existing, field) != getattr(new_obj, field):
            raise RuntimeError(
                f"Conflicting existing record in {table_key} for ID {pk!r}: field {field!r} differs "
                f"(existing={getattr(existing, field)!r}, incoming={getattr(new_obj, field)!r}). "
                "Refusing to overwrite existing data."
            )
    skipped[table_key] = skipped.get(table_key, 0) + 1


def seed_database(
    *,
    profile: str = "small",
    database_url: str = "sqlite:///./var/relay.db",
    generated_root: Path = DEFAULT_GENERATED_DIR,
    manifests_dir: Path = DEFAULT_MANIFESTS_DIR,
    rules_path: Path = DEFAULT_RULES_PATH,
    credentials_path: Path | None = PROJECT_ROOT / "var" / ".local_seed_credentials.json",
    explicit_passwords: dict[str, str] | None = None,
    force_fail_after_insert: bool = False,
) -> SeedResult:
    """Validate CSV exports and idempotently seed SQLite inside one rollback-safe transaction."""
    if profile != "small":
        raise ValueError(f"Unsupported profile {profile!r} for Milestone 06 seeding.")

    csv_dir = generated_root / profile
    manifest_path = manifests_dir / f"{profile}_manifest.json"
    if not manifest_path.is_file():
        raise FileNotFoundError(
            f"Manifest missing at {manifest_path}. Run `python -m scripts.generate --profile {profile}` first."
        )
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    snapshot_iso = manifest["snapshot_at"]

    csv_validation = validate_generated_files(
        csv_dir, profile=profile, rules_path=rules_path, as_of=snapshot_iso
    )
    if not csv_validation.passed:
        raise ValueError(
            f"CSV validation failed with {len(csv_validation.issues)} issues: {csv_validation.issues}"
        )

    users_csv = read_csv(csv_dir / "users.csv")
    queues_csv = read_csv(csv_dir / "queues.csv")
    memberships_csv = read_csv(csv_dir / "queue_memberships.csv")
    products_csv = read_csv(csv_dir / "products.csv")
    orders_csv = read_csv(csv_dir / "orders.csv")
    items_csv = read_csv(csv_dir / "order_items.csv")
    payments_csv = read_csv(csv_dir / "payments.csv")
    docs_csv = read_csv(csv_dir / "documents.csv")
    versions_csv = read_csv(csv_dir / "document_versions.csv")
    chunks_csv = read_csv(csv_dir / "document_chunks.csv")

    passwords_by_email = _load_or_create_credentials(
        users_csv,
        credentials_path or (PROJECT_ROOT / "var" / ".local_seed_credentials.json"),
        explicit_passwords=explicit_passwords,
    )

    engine = build_engine(database_url)
    inserted: dict[str, int] = {}
    skipped: dict[str, int] = {}

    try:
        _ensure_migrated(engine)
        session_factory = build_session_factory(engine)
        batch_id = manifest["batch_id"]

        with session_scope(session_factory) as session:
            # 1. Seed batch metadata
            batch_obj = SeedBatch(
                batch_id=batch_id,
                profile=profile,
                seed=int(manifest["seed"]),
                snapshot_at=parse_utc_iso(snapshot_iso),
                generator_version=manifest["generator_version"],
                rules_hash=manifest["rules_hash"],
                counts_json=json.dumps(manifest["counts"], sort_keys=True),
                data_origin="seed",
                created_at=utc_now(),
            )
            _verify_or_insert(
                session,
                SeedBatch,
                batch_id,
                batch_obj,
                ["profile", "seed", "snapshot_at", "rules_hash"],
                "seed_batches",
                inserted,
                skipped,
            )
            session.flush()

            # 2. Queues
            for row in queues_csv:
                obj = Queue(
                    queue_name=row["queue_name"],
                    description=row["description"],
                    created_at=parse_utc_iso(row["created_at"]),
                )
                _verify_or_insert(
                    session,
                    Queue,
                    row["queue_name"],
                    obj,
                    ["queue_name", "description"],
                    "queues",
                    inserted,
                    skipped,
                )
            session.flush()

            # 3. Users (generate per-user salted Argon2id password hashes; never overwrite existing hashes)
            for row in users_csv:
                raw_pw = passwords_by_email[row["email"]]
                obj = User(
                    user_id=row["user_id"],
                    role=row["role"],
                    display_name=row["display_name"],
                    email=row["email"].lower(),
                    password_hash=_PH.hash(raw_pw),
                    active=parse_bool_str(row["active"]),
                    data_origin=row["data_origin"],
                    seed_batch_id=batch_id,
                    created_at=parse_utc_iso(row["created_at"]),
                    updated_at=parse_utc_iso(row["updated_at"]),
                )
                _verify_or_insert(
                    session,
                    User,
                    row["user_id"],
                    obj,
                    ["role", "display_name", "email", "active"],
                    "users",
                    inserted,
                    skipped,
                )
            session.flush()

            # 4. Queue memberships
            for row in memberships_csv:
                existing_m = session.scalar(
                    select(QueueMembership).where(
                        QueueMembership.staff_id == row["staff_id"],
                        QueueMembership.queue_name == row["queue_name"],
                    )
                )
                if existing_m is None:
                    session.add(
                        QueueMembership(
                            staff_id=row["staff_id"],
                            queue_name=row["queue_name"],
                            created_at=parse_utc_iso(row["created_at"]),
                        )
                    )
                    inserted["queue_memberships"] = inserted.get("queue_memberships", 0) + 1
                else:
                    skipped["queue_memberships"] = skipped.get("queue_memberships", 0) + 1
            session.flush()

            # 5. Products
            for row in products_csv:
                obj = Product(
                    product_id=row["product_id"],
                    sku=row["sku"],
                    name=row["name"],
                    category=row["category"],
                    price_paise=int(row["price_paise"]),
                    returnable=parse_bool_str(row["returnable"]),
                    exchangeable=parse_bool_str(row["exchangeable"]),
                    warranty_months=int(row["warranty_months"]),
                    active=parse_bool_str(row["active"]),
                    data_origin=row["data_origin"],
                    seed_batch_id=batch_id,
                    created_at=parse_utc_iso(row["created_at"]),
                    updated_at=parse_utc_iso(row["updated_at"]),
                )
                _verify_or_insert(
                    session,
                    Product,
                    row["product_id"],
                    obj,
                    ["sku", "name", "category", "price_paise", "returnable", "exchangeable", "warranty_months"],
                    "products",
                    inserted,
                    skipped,
                )
            session.flush()

            # 6. Orders
            for row in orders_csv:
                obj = Order(
                    order_id=row["order_id"],
                    customer_id=row["customer_id"],
                    status=row["status"],
                    placed_at=parse_utc_iso(row["placed_at"]),
                    shipped_at=parse_utc_iso(row["shipped_at"]) if csv_nullable(row["shipped_at"]) else None,
                    delivered_at=parse_utc_iso(row["delivered_at"]) if csv_nullable(row["delivered_at"]) else None,
                    cancelled_at=parse_utc_iso(row["cancelled_at"]) if csv_nullable(row["cancelled_at"]) else None,
                    eta=parse_utc_iso(row["eta"]) if csv_nullable(row["eta"]) else None,
                    updated_at=parse_utc_iso(row["updated_at"]),
                    shipping_paise=int(row["shipping_paise"]),
                    total_paise=int(row["total_paise"]),
                    data_origin=row["data_origin"],
                    seed_batch_id=batch_id,
                )
                _verify_or_insert(
                    session,
                    Order,
                    row["order_id"],
                    obj,
                    ["customer_id", "status", "shipping_paise", "total_paise"],
                    "orders",
                    inserted,
                    skipped,
                )
            session.flush()

            # 7. Order items
            for row in items_csv:
                obj = OrderItem(
                    line_id=row["line_id"],
                    order_id=row["order_id"],
                    product_id=row["product_id"],
                    qty=int(row["qty"]),
                    unit_paise=int(row["unit_paise"]),
                    returnable_at_sale=parse_bool_str(row["returnable_at_sale"]),
                    exchangeable_at_sale=parse_bool_str(row["exchangeable_at_sale"]),
                    data_origin=row["data_origin"],
                    seed_batch_id=batch_id,
                )
                _verify_or_insert(
                    session,
                    OrderItem,
                    row["line_id"],
                    obj,
                    ["order_id", "product_id", "qty", "unit_paise"],
                    "order_items",
                    inserted,
                    skipped,
                )
            session.flush()

            # 8. Payments
            for row in payments_csv:
                obj = Payment(
                    payment_id=row["payment_id"],
                    order_id=row["order_id"],
                    method=row["method"],
                    status=row["status"],
                    amount_due_paise=int(row["amount_due_paise"]),
                    paid_paise=int(row["paid_paise"]),
                    refunded_paise=int(row["refunded_paise"]),
                    paid_at=parse_utc_iso(row["paid_at"]) if csv_nullable(row["paid_at"]) else None,
                    refunded_at=parse_utc_iso(row["refunded_at"]) if csv_nullable(row["refunded_at"]) else None,
                    data_origin=row["data_origin"],
                    seed_batch_id=batch_id,
                )
                _verify_or_insert(
                    session,
                    Payment,
                    row["payment_id"],
                    obj,
                    ["order_id", "method", "status", "amount_due_paise", "paid_paise", "refunded_paise"],
                    "payments",
                    inserted,
                    skipped,
                )
            session.flush()

            # 9. Documents, Versions, Chunks, and FTS5 rows
            doc_titles = {row["document_id"]: row["title"] for row in docs_csv}
            for row in docs_csv:
                obj = Document(
                    document_id=row["document_id"],
                    title=row["title"],
                    category=row["category"],
                    audience=row["audience"],
                    created_by=csv_nullable(row["created_by"]),
                    data_origin=row["data_origin"],
                    seed_batch_id=batch_id,
                    created_at=parse_utc_iso(row["created_at"]),
                    updated_at=parse_utc_iso(row["updated_at"]),
                )
                _verify_or_insert(
                    session,
                    Document,
                    row["document_id"],
                    obj,
                    ["title", "category", "audience"],
                    "documents",
                    inserted,
                    skipped,
                )
            session.flush()

            for row in versions_csv:
                obj = DocumentVersion(
                    version_id=row["version_id"],
                    document_id=row["document_id"],
                    version_number=int(row["version_number"]),
                    source_filename=row["source_filename"],
                    stored_path=row["stored_path"],
                    content_type=row["content_type"],
                    file_size_bytes=int(row["file_size_bytes"]),
                    checksum_sha256=row["checksum_sha256"],
                    status=row["status"],
                    error_reason=csv_nullable(row["error_reason"]),
                    chunk_count=int(row["chunk_count"]),
                    published_at=parse_utc_iso(row["published_at"]) if csv_nullable(row["published_at"]) else None,
                    retired_at=parse_utc_iso(row["retired_at"]) if csv_nullable(row["retired_at"]) else None,
                    created_at=parse_utc_iso(row["created_at"]),
                    updated_at=parse_utc_iso(row["updated_at"]),
                )
                _verify_or_insert(
                    session,
                    DocumentVersion,
                    row["version_id"],
                    obj,
                    ["document_id", "version_number", "checksum_sha256", "status", "chunk_count"],
                    "document_versions",
                    inserted,
                    skipped,
                )
            session.flush()

            for row in chunks_csv:
                obj = DocumentChunk(
                    chunk_id=row["chunk_id"],
                    version_id=row["version_id"],
                    document_id=row["document_id"],
                    chunk_index=int(row["chunk_index"]),
                    section_number=row["section_number"],
                    section_title=row["section_title"],
                    page_number=int(row["page_number"]) if csv_nullable(row["page_number"]) else None,
                    token_count=int(row["token_count"]),
                    text=row["text"],
                    checksum_sha256=row["checksum_sha256"],
                    created_at=parse_utc_iso(row["created_at"]),
                )
                _verify_or_insert(
                    session,
                    DocumentChunk,
                    row["chunk_id"],
                    obj,
                    ["version_id", "document_id", "section_number", "checksum_sha256"],
                    "document_chunks",
                    inserted,
                    skipped,
                )

                fts_exists = session.execute(
                    text("SELECT 1 FROM document_chunks_fts WHERE chunk_id = :cid LIMIT 1"),
                    {"cid": row["chunk_id"]},
                ).first()
                if fts_exists is None:
                    session.execute(
                        text(
                            """
                            INSERT INTO document_chunks_fts
                            (chunk_id, document_id, version_id, doc_title, section_title, body)
                            VALUES (:chunk_id, :document_id, :version_id, :doc_title, :section_title, :body)
                            """
                        ),
                        {
                            "chunk_id": row["chunk_id"],
                            "document_id": row["document_id"],
                            "version_id": row["version_id"],
                            "doc_title": doc_titles.get(row["document_id"], "Policy"),
                            "section_title": row["section_title"],
                            "body": row["text"],
                        },
                    )
                    inserted["document_chunks_fts"] = inserted.get("document_chunks_fts", 0) + 1
                else:
                    skipped["document_chunks_fts"] = skipped.get("document_chunks_fts", 0) + 1

            session.flush()

            if force_fail_after_insert:
                raise RuntimeError("Simulated mid-seed transaction failure for rollback verification.")

            # Validate full SQLite integrity before committing
            db_validation = validate_database_session(
                session,
                profile=profile,
                rules_path=rules_path,
                as_of=snapshot_iso,
                target_label=database_url,
            )
            if not db_validation.passed:
                raise RuntimeError(
                    f"Database validation failed before commit: {db_validation.issues}"
                )

        return SeedResult(
            database_url=database_url,
            profile=profile,
            batch_id=batch_id,
            inserted=inserted,
            skipped=skipped,
            credentials_file=credentials_path if explicit_passwords is None else None,
        )
    finally:
        engine.dispose()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Idempotently seed Relay SQLite database.")
    parser.add_argument("--profile", default="small", choices=["small"])
    parser.add_argument("--db", default="var/relay.db")
    args = parser.parse_args(argv)

    db_url = args.db if "://" in args.db else f"sqlite:///{Path(args.db).as_posix()}"
    res = seed_database(profile=args.profile, database_url=db_url)
    print(f"Seed completed for {res.database_url} (batch={res.batch_id})")
    print("Inserted:", json.dumps(res.inserted, sort_keys=True))
    print("Skipped:", json.dumps(res.skipped, sort_keys=True))
    if res.credentials_file:
        print(f"Local demo credentials stored outside Git at {res.credentials_file}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
