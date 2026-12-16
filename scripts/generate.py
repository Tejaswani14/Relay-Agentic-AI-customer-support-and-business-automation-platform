from __future__ import annotations

import argparse
import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from backend.app.models.base import format_utc_iso, parse_utc_iso
from scripts.common import (
    DEFAULT_GENERATED_DIR,
    DEFAULT_MANIFESTS_DIR,
    DEFAULT_POLICIES_DIR,
    DEFAULT_RULES_PATH,
    DEFAULT_SNAPSHOT_ISO,
    GENERATOR_VERSION,
    PROFILE_EXPECTATIONS,
    compute_shipping_paise,
    format_bool_str,
    load_rules,
    parse_markdown_policy_sections,
    sha256_bytes,
    write_csv,
)


@dataclass(frozen=True)
class GenerationSummary:
    profile: str
    seed: int
    snapshot_at: str
    output_dir: Path
    manifest_path: Path
    counts: dict[str, int]


def generate_dataset(
    *,
    profile: str = "small",
    seed: int = 42,
    as_of: str = DEFAULT_SNAPSHOT_ISO,
    rules_path: Path = DEFAULT_RULES_PATH,
    policies_dir: Path = DEFAULT_POLICIES_DIR,
    generated_root: Path = DEFAULT_GENERATED_DIR,
    manifests_dir: Path = DEFAULT_MANIFESTS_DIR,
) -> GenerationSummary:
    """Deterministically generate synthetic CSV exports and manifest for the target profile."""
    if profile != "small":
        raise ValueError(
            f"Unsupported profile {profile!r} in Milestone 06. Only 'small' is enabled before Milestone 15."
        )

    snapshot_dt = parse_utc_iso(as_of)
    snapshot_iso = format_utc_iso(snapshot_dt)
    rules, rules_hash = load_rules(rules_path)
    out_dir = generated_root / profile
    out_dir.mkdir(parents=True, exist_ok=True)
    manifests_dir.mkdir(parents=True, exist_ok=True)

    # 1. Users (no password fields in CSV exports; Argon2id hashes are generated at seed time).
    users_rows = [
        {
            "user_id": "A001",
            "role": "admin",
            "display_name": "Meera Kapoor",
            "email": "admin@example.com",
            "active": "true",
            "data_origin": "seed",
            "created_at": "2026-06-01T08:00:00Z",
            "updated_at": "2026-06-01T08:00:00Z",
        },
        {
            "user_id": "C001",
            "role": "shopper",
            "display_name": "Aarav Mehta",
            "email": "shopper0001@example.com",
            "active": "true",
            "data_origin": "seed",
            "created_at": "2026-06-01T08:00:00Z",
            "updated_at": "2026-06-01T08:00:00Z",
        },
        {
            "user_id": "C002",
            "role": "shopper",
            "display_name": "Priya Nair",
            "email": "shopper0002@example.com",
            "active": "true",
            "data_origin": "seed",
            "created_at": "2026-06-01T08:05:00Z",
            "updated_at": "2026-06-01T08:05:00Z",
        },
        {
            "user_id": "S001",
            "role": "staff",
            "display_name": "Rohan Verma",
            "email": "staff001@example.com",
            "active": "true",
            "data_origin": "seed",
            "created_at": "2026-06-01T08:00:00Z",
            "updated_at": "2026-06-01T08:00:00Z",
        },
    ]

    # 2. Queues & staff queue memberships
    queue_descriptions = {
        "Shipping": "Delivery tracking updates, transit delays, and missing delivered parcels.",
        "Returns": "Return eligibility, pickup requests, exchanges, and final-sale inquiries.",
        "Billing": "Payment confirmations, failed charges, COD settlements, and approved refunds.",
        "General": "Account questions, invoices, and uncategorised customer requests.",
    }
    queues_rows = [
        {
            "queue_name": queue_name,
            "description": queue_descriptions[queue_name],
            "created_at": "2026-06-01T08:00:00Z",
        }
        for queue_name in rules["queues"]
    ]
    queue_memberships_rows = [
        {
            "staff_id": "S001",
            "queue_name": queue_name,
            "created_at": "2026-06-01T08:00:00Z",
        }
        for queue_name in rules["queues"]
    ]

    # 3. Products (money in integer paise)
    products_rows = [
        {
            "product_id": "P001",
            "sku": "SN-SHOE-001",
            "name": "Canvas Shoes",
            "category": "Shoes",
            "price_paise": 149900,
            "returnable": format_bool_str(True),
            "exchangeable": format_bool_str(True),
            "warranty_months": 6,
            "active": format_bool_str(True),
            "data_origin": "seed",
            "created_at": "2026-06-01T08:00:00Z",
            "updated_at": "2026-06-01T08:00:00Z",
        },
        {
            "product_id": "P002",
            "sku": "SN-BAG-001",
            "name": "Laptop Sleeve",
            "category": "Bags",
            "price_paise": 79900,
            "returnable": format_bool_str(True),
            "exchangeable": format_bool_str(True),
            "warranty_months": 12,
            "active": format_bool_str(True),
            "data_origin": "seed",
            "created_at": "2026-06-01T08:00:00Z",
            "updated_at": "2026-06-01T08:00:00Z",
        },
    ]

    # 4. Orders, order_items, and payments
    ord1042_sub = 149900 * 1
    ord1042_ship = compute_shipping_paise(ord1042_sub, rules)
    ord1042_total = ord1042_sub + ord1042_ship

    ord2048_sub = 79900 * 1
    ord2048_ship = compute_shipping_paise(ord2048_sub, rules)
    ord2048_total = ord2048_sub + ord2048_ship

    orders_rows = [
        {
            "order_id": "ORD-1042",
            "customer_id": "C001",
            "status": "DELIVERED",
            "placed_at": "2026-06-06T08:00:00Z",
            "shipped_at": "2026-06-07T09:30:00Z",
            "delivered_at": "2026-06-09T10:00:00Z",
            "cancelled_at": None,
            "eta": None,
            "updated_at": "2026-06-09T10:00:00Z",
            "shipping_paise": ord1042_ship,
            "total_paise": ord1042_total,
            "data_origin": "seed",
        },
        {
            "order_id": "ORD-2048",
            "customer_id": "C002",
            "status": "IN_TRANSIT",
            "placed_at": "2026-06-08T10:00:00Z",
            "shipped_at": "2026-06-09T11:00:00Z",
            "delivered_at": None,
            "cancelled_at": None,
            "eta": "2026-06-12T12:00:00Z",
            "updated_at": "2026-06-10T06:00:00Z",
            "shipping_paise": ord2048_ship,
            "total_paise": ord2048_total,
            "data_origin": "seed",
        },
    ]

    order_items_rows = [
        {
            "line_id": "L001",
            "order_id": "ORD-1042",
            "product_id": "P001",
            "qty": 1,
            "unit_paise": 149900,
            "returnable_at_sale": format_bool_str(True),
            "exchangeable_at_sale": format_bool_str(True),
            "data_origin": "seed",
        },
        {
            "line_id": "L002",
            "order_id": "ORD-2048",
            "product_id": "P002",
            "qty": 1,
            "unit_paise": 79900,
            "returnable_at_sale": format_bool_str(True),
            "exchangeable_at_sale": format_bool_str(True),
            "data_origin": "seed",
        },
    ]

    payments_rows = [
        {
            "payment_id": "PAY001",
            "order_id": "ORD-1042",
            "method": "UPI",
            "status": "PAID",
            "amount_due_paise": ord1042_total,
            "paid_paise": ord1042_total,
            "refunded_paise": 0,
            "paid_at": "2026-06-06T08:01:00Z",
            "refunded_at": None,
            "data_origin": "seed",
        },
        {
            "payment_id": "PAY002",
            "order_id": "ORD-2048",
            "method": "COD",
            "status": "PENDING",
            "amount_due_paise": ord2048_total,
            "paid_paise": 0,
            "refunded_paise": 0,
            "paid_at": None,
            "refunded_at": None,
            "data_origin": "seed",
        },
    ]

    # 5. Policy document & chunks (10_delivery_help.md only for small profile)
    delivery_policy_path = policies_dir / "10_delivery_help.md"
    if not delivery_policy_path.is_file():
        raise FileNotFoundError(f"Required policy source not found: {delivery_policy_path}")
    policy_bytes = delivery_policy_path.read_bytes()
    policy_text = policy_bytes.decode("utf-8")
    policy_checksum = sha256_bytes(policy_bytes)
    sections = parse_markdown_policy_sections(policy_text)

    documents_rows = [
        {
            "document_id": "doc-delivery-help",
            "title": "Delivery Help",
            "category": "Delivery",
            "audience": "customers",
            "created_by": "A001",
            "data_origin": "seed",
            "created_at": "2025-01-01T00:00:00Z",
            "updated_at": "2025-01-01T00:00:00Z",
        }
    ]
    document_versions_rows = [
        {
            "version_id": "doc-delivery-help-v1",
            "document_id": "doc-delivery-help",
            "version_number": 1,
            "source_filename": "10_delivery_help.md",
            "stored_path": "data/policies/10_delivery_help.md",
            "content_type": "text/markdown",
            "file_size_bytes": len(policy_bytes),
            "checksum_sha256": policy_checksum,
            "status": "ACTIVE",
            "error_reason": None,
            "chunk_count": len(sections),
            "published_at": "2025-01-01T00:00:00Z",
            "retired_at": None,
            "created_at": "2025-01-01T00:00:00Z",
            "updated_at": "2025-01-01T00:00:00Z",
        }
    ]
    document_chunks_rows = [
        {
            "chunk_id": f"dh-{sec.section_number}",
            "version_id": "doc-delivery-help-v1",
            "document_id": "doc-delivery-help",
            "chunk_index": idx,
            "section_number": sec.section_number,
            "section_title": sec.section_title,
            "page_number": None,
            "token_count": sec.token_count,
            "text": sec.text,
            "checksum_sha256": sha256_bytes(sec.text.encode("utf-8")),
            "created_at": "2025-01-01T00:00:00Z",
        }
        for idx, sec in enumerate(sections)
    ]

    # Write CSV files sorted deterministically
    file_hashes: dict[str, str] = {}
    file_specs: list[tuple[str, list[str], list[dict[str, Any]]]] = [
        (
            "users.csv",
            ["user_id", "role", "display_name", "email", "active", "data_origin", "created_at", "updated_at"],
            sorted(users_rows, key=lambda r: r["user_id"]),
        ),
        ("queues.csv", ["queue_name", "description", "created_at"], queues_rows),
        (
            "queue_memberships.csv",
            ["staff_id", "queue_name", "created_at"],
            queue_memberships_rows,
        ),
        (
            "products.csv",
            [
                "product_id",
                "sku",
                "name",
                "category",
                "price_paise",
                "returnable",
                "exchangeable",
                "warranty_months",
                "active",
                "data_origin",
                "created_at",
                "updated_at",
            ],
            sorted(products_rows, key=lambda r: r["product_id"]),
        ),
        (
            "orders.csv",
            [
                "order_id",
                "customer_id",
                "status",
                "placed_at",
                "shipped_at",
                "delivered_at",
                "cancelled_at",
                "eta",
                "updated_at",
                "shipping_paise",
                "total_paise",
                "data_origin",
            ],
            sorted(orders_rows, key=lambda r: r["order_id"]),
        ),
        (
            "order_items.csv",
            [
                "line_id",
                "order_id",
                "product_id",
                "qty",
                "unit_paise",
                "returnable_at_sale",
                "exchangeable_at_sale",
                "data_origin",
            ],
            sorted(order_items_rows, key=lambda r: r["line_id"]),
        ),
        (
            "payments.csv",
            [
                "payment_id",
                "order_id",
                "method",
                "status",
                "amount_due_paise",
                "paid_paise",
                "refunded_paise",
                "paid_at",
                "refunded_at",
                "data_origin",
            ],
            sorted(payments_rows, key=lambda r: r["payment_id"]),
        ),
        ("reviews.csv", ["review_id", "line_id", "customer_id", "rating", "reviewed_at", "comment", "data_origin"], []),
        ("tickets.csv", ["ticket_id", "draft_id", "conversation_id", "customer_id", "order_id", "category", "queue", "status", "assignee_id", "summary", "created_at", "updated_at", "resolved_at", "data_origin"], []),
        (
            "documents.csv",
            ["document_id", "title", "category", "audience", "created_by", "data_origin", "created_at", "updated_at"],
            documents_rows,
        ),
        (
            "document_versions.csv",
            [
                "version_id",
                "document_id",
                "version_number",
                "source_filename",
                "stored_path",
                "content_type",
                "file_size_bytes",
                "checksum_sha256",
                "status",
                "error_reason",
                "chunk_count",
                "published_at",
                "retired_at",
                "created_at",
                "updated_at",
            ],
            document_versions_rows,
        ),
        (
            "document_chunks.csv",
            [
                "chunk_id",
                "version_id",
                "document_id",
                "chunk_index",
                "section_number",
                "section_title",
                "page_number",
                "token_count",
                "text",
                "checksum_sha256",
                "created_at",
            ],
            document_chunks_rows,
        ),
    ]

    for filename, cols, rows in file_specs:
        file_hashes[filename] = write_csv(out_dir / filename, cols, rows)

    counts = {
        "users": len(users_rows),
        "shoppers": sum(1 for u in users_rows if u["role"] == "shopper"),
        "staff": sum(1 for u in users_rows if u["role"] == "staff"),
        "admins": sum(1 for u in users_rows if u["role"] == "admin"),
        "queues": len(queues_rows),
        "queue_memberships": len(queue_memberships_rows),
        "products": len(products_rows),
        "orders": len(orders_rows),
        "order_items": len(order_items_rows),
        "payments": len(payments_rows),
        "reviews": 0,
        "tickets": 0,
        "documents": len(documents_rows),
        "active_document_versions": len(document_versions_rows),
        "document_chunks": len(document_chunks_rows),
    }

    batch_id = f"batch-{profile}-seed{seed}-{snapshot_iso.replace(':', '').replace('-', '')}"
    manifest = {
        "batch_id": batch_id,
        "profile": profile,
        "seed": seed,
        "snapshot_at": snapshot_iso,
        "generator_version": GENERATOR_VERSION,
        "rules_hash": rules_hash,
        "file_hashes": file_hashes,
        "expected_counts": PROFILE_EXPECTATIONS[profile],
        "counts": counts,
        "rejected_rows": 0,
    }
    manifest_path = manifests_dir / f"{profile}_manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2, sort_keys=True) + "\n", encoding="utf-8")

    return GenerationSummary(
        profile=profile,
        seed=seed,
        snapshot_at=snapshot_iso,
        output_dir=out_dir,
        manifest_path=manifest_path,
        counts=counts,
    )


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Generate Relay deterministic synthetic CSV fixtures.")
    parser.add_argument("--profile", default="small", choices=["small", "full"])
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--as-of", default=DEFAULT_SNAPSHOT_ISO)
    args = parser.parse_args(argv)

    summary = generate_dataset(profile=args.profile, seed=args.seed, as_of=args.as_of)
    print(f"Generated {summary.profile} profile at {summary.output_dir}")
    print(f"Manifest written to {summary.manifest_path}")
    print(json.dumps(summary.counts, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
