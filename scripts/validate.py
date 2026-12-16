from __future__ import annotations

import argparse
import csv
import json
from dataclasses import asdict, dataclass
from datetime import datetime
from pathlib import Path
from typing import Any

from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from backend.app.database.session import build_engine, build_session_factory
from backend.app.models import (
    Conversation,
    Document,
    DocumentChunk,
    DocumentVersion,
    Order,
    OrderItem,
    Payment,
    Product,
    Queue,
    QueueMembership,
    Review,
    Ticket,
    TicketEvent,
    User,
)
from backend.app.models.base import parse_utc_iso
from scripts.common import (
    DEFAULT_GENERATED_DIR,
    DEFAULT_RULES_PATH,
    DEFAULT_SNAPSHOT_ISO,
    PROFILE_EXPECTATIONS,
    compute_shipping_paise,
    load_rules,
    parse_bool_str,
    read_csv,
)

VALID_ROLES = {"shopper", "staff", "admin"}
VALID_ORDER_STATUSES = {"PLACED", "PROCESSING", "IN_TRANSIT", "DELIVERED", "CANCELLED"}
VALID_PAYMENT_METHODS = {"UPI", "CARD", "COD"}
VALID_PAYMENT_STATUSES = {"PENDING", "PAID", "FAILED", "REFUNDED", "VOID"}
VALID_TICKET_STATUSES = {"OPEN", "IN_PROGRESS", "RESOLVED"}
MAX_DOCUMENT_BYTES = 5 * 1024 * 1024


@dataclass(frozen=True)
class ValidationIssue:
    table: str
    record_id: str
    rule: str
    expected: str
    actual: str


@dataclass(frozen=True)
class ValidationResult:
    target: str
    passed: bool
    checks_run: int
    counts: dict[str, int]
    issues: list[ValidationIssue]

    def to_dict(self) -> dict[str, Any]:
        return {
            "target": self.target,
            "passed": self.passed,
            "checks_run": self.checks_run,
            "counts": self.counts,
            "issues": [asdict(i) for i in self.issues],
        }


def _check_timeline(
    issues: list[ValidationIssue],
    record_id: str,
    status: str,
    placed_at: datetime,
    shipped_at: datetime | None,
    delivered_at: datetime | None,
    cancelled_at: datetime | None,
    snapshot_dt: datetime,
) -> None:
    if placed_at > snapshot_dt:
        issues.append(
            ValidationIssue(
                "orders", record_id, "placed_before_snapshot", f"<= {snapshot_dt.isoformat()}", placed_at.isoformat()
            )
        )
    if status in {"PLACED", "PROCESSING"}:
        if shipped_at is not None or delivered_at is not None or cancelled_at is not None:
            issues.append(
                ValidationIssue(
                    "orders",
                    record_id,
                    "early_status_no_ship_delivery_cancel",
                    "NULL shipped_at/delivered_at/cancelled_at",
                    f"shipped={shipped_at}, delivered={delivered_at}, cancelled={cancelled_at}",
                )
            )
    elif status == "IN_TRANSIT":
        if shipped_at is None or delivered_at is not None or cancelled_at is not None:
            issues.append(
                ValidationIssue(
                    "orders",
                    record_id,
                    "in_transit_timestamps",
                    "non-null shipped_at, null delivered_at and cancelled_at",
                    f"shipped={shipped_at}, delivered={delivered_at}, cancelled={cancelled_at}",
                )
            )
        elif not (placed_at <= shipped_at <= snapshot_dt):
            issues.append(
                ValidationIssue(
                    "orders",
                    record_id,
                    "in_transit_timeline_order",
                    "placed_at <= shipped_at <= snapshot",
                    f"{placed_at.isoformat()} / {shipped_at.isoformat()}",
                )
            )
    elif status == "DELIVERED":
        if shipped_at is None or delivered_at is None or cancelled_at is not None:
            issues.append(
                ValidationIssue(
                    "orders",
                    record_id,
                    "delivered_timestamps_present",
                    "non-null shipped_at and delivered_at, null cancelled_at",
                    f"shipped={shipped_at}, delivered={delivered_at}, cancelled={cancelled_at}",
                )
            )
        elif not (placed_at <= shipped_at <= delivered_at <= snapshot_dt):
            issues.append(
                ValidationIssue(
                    "orders",
                    record_id,
                    "delivered_timeline_order",
                    "placed <= shipped <= delivered <= snapshot",
                    f"{placed_at.isoformat()} / {shipped_at.isoformat()} / {delivered_at.isoformat()}",
                )
            )
    elif status == "CANCELLED":
        if cancelled_at is None or shipped_at is not None or delivered_at is not None:
            issues.append(
                ValidationIssue(
                    "orders",
                    record_id,
                    "cancelled_timestamps",
                    "non-null cancelled_at, null shipped_at and delivered_at",
                    f"shipped={shipped_at}, delivered={delivered_at}, cancelled={cancelled_at}",
                )
            )
        elif not (placed_at <= cancelled_at <= snapshot_dt):
            issues.append(
                ValidationIssue(
                    "orders",
                    record_id,
                    "cancelled_timeline_order",
                    "placed <= cancelled <= snapshot",
                    f"{placed_at.isoformat()} / {cancelled_at.isoformat()}",
                )
            )


def validate_generated_files(
    profile_dir: Path,
    *,
    profile: str = "small",
    rules_path: Path = DEFAULT_RULES_PATH,
    as_of: str = DEFAULT_SNAPSHOT_ISO,
) -> ValidationResult:
    """Validate generated CSV exports before seeding into SQLite."""
    rules, _ = load_rules(rules_path)
    snapshot_dt = parse_utc_iso(as_of)
    issues: list[ValidationIssue] = []
    checks_run = 0

    # Verify shipping calculation boundary directly (99899 vs 99900 paise)
    checks_run += 1
    if compute_shipping_paise(99899, rules) != 4900 or compute_shipping_paise(99900, rules) != 0:
        issues.append(
            ValidationIssue(
                "rules",
                "shipping_threshold",
                "free_shipping_boundary",
                "4900 below 99900, 0 at 99900",
                f"got ({compute_shipping_paise(99899, rules)}, {compute_shipping_paise(99900, rules)})",
            )
        )

    users = read_csv(profile_dir / "users.csv")
    queues = read_csv(profile_dir / "queues.csv")
    memberships = read_csv(profile_dir / "queue_memberships.csv")
    products = read_csv(profile_dir / "products.csv")
    orders = read_csv(profile_dir / "orders.csv")
    order_items = read_csv(profile_dir / "order_items.csv")
    payments = read_csv(profile_dir / "payments.csv")
    reviews = read_csv(profile_dir / "reviews.csv")
    tickets = read_csv(profile_dir / "tickets.csv")
    documents = read_csv(profile_dir / "documents.csv")
    versions = read_csv(profile_dir / "document_versions.csv")
    chunks = read_csv(profile_dir / "document_chunks.csv")

    # Security check: CSV exports must never store plaintext passwords or password hashes.
    checks_run += 1
    users_csv_path = profile_dir / "users.csv"
    if users_csv_path.is_file():
        with users_csv_path.open("r", encoding="utf-8", newline="") as handle:
            reader = csv.reader(handle)
            headers = next(reader, [])
            for forbidden in ("password", "password_hash"):
                if forbidden in headers:
                    issues.append(
                        ValidationIssue("users.csv", "header", "no_passwords_in_csv", "absent", forbidden)
                    )

    # Users uniqueness & validity
    checks_run += 1
    user_by_id: dict[str, dict[str, str]] = {}
    seen_emails: set[str] = set()
    for row in users:
        uid = row.get("user_id", "").strip()
        email = row.get("email", "").strip().lower()
        role = row.get("role", "").strip()
        name = row.get("display_name", "").strip()
        if not uid or not email or not name or role not in VALID_ROLES:
            issues.append(ValidationIssue("users", uid or "<missing>", "required_and_role", "valid user", str(row)))
        if uid in user_by_id:
            issues.append(ValidationIssue("users", uid, "unique_user_id", "unique", uid))
        user_by_id[uid] = row
        if email in seen_emails:
            issues.append(ValidationIssue("users", uid, "unique_email", "unique", email))
        seen_emails.add(email)

    # Queues and memberships
    checks_run += 1
    queue_names = {q.get("queue_name", "").strip() for q in queues}
    for req_q in rules["queues"]:
        if req_q not in queue_names:
            issues.append(ValidationIssue("queues", req_q, "required_queue", req_q, "missing"))
    for m in memberships:
        sid = m.get("staff_id", "").strip()
        qname = m.get("queue_name", "").strip()
        if sid not in user_by_id or user_by_id[sid].get("role") != "staff":
            issues.append(ValidationIssue("queue_memberships", sid, "staff_role_required", "role=staff", str(user_by_id.get(sid, {}).get("role"))))
        if qname not in queue_names:
            issues.append(ValidationIssue("queue_memberships", sid, "valid_queue", str(sorted(queue_names)), qname))

    # Products
    checks_run += 1
    product_ids: set[str] = set()
    seen_skus: set[str] = set()
    for p in products:
        pid = p.get("product_id", "").strip()
        sku = p.get("sku", "").strip()
        price = int(p.get("price_paise", "-1"))
        if pid in product_ids:
            issues.append(ValidationIssue("products", pid, "unique_product_id", "unique", pid))
        if sku in seen_skus:
            issues.append(ValidationIssue("products", pid, "unique_sku", "unique", sku))
        if price < 0:
            issues.append(ValidationIssue("products", pid, "non_negative_price", ">= 0", str(price)))
        parse_bool_str(p.get("returnable", ""))
        parse_bool_str(p.get("exchangeable", ""))
        product_ids.add(pid)
        seen_skus.add(sku)

    # Orders
    checks_run += 1
    order_by_id: dict[str, dict[str, str]] = {}
    for o in orders:
        oid = o.get("order_id", "").strip()
        cid = o.get("customer_id", "").strip()
        status = o.get("status", "").strip()
        if oid in order_by_id:
            issues.append(ValidationIssue("orders", oid, "unique_order_id", "unique", oid))
        order_by_id[oid] = o
        if cid not in user_by_id or user_by_id[cid].get("role") != "shopper":
            issues.append(ValidationIssue("orders", oid, "shopper_owner_required", "role=shopper", str(user_by_id.get(cid, {}).get("role"))))
        if status not in VALID_ORDER_STATUSES:
            issues.append(ValidationIssue("orders", oid, "valid_status", str(sorted(VALID_ORDER_STATUSES)), status))
        else:
            _check_timeline(
                issues,
                oid,
                status,
                parse_utc_iso(o["placed_at"]),
                parse_utc_iso(o["shipped_at"]) if o.get("shipped_at") else None,
                parse_utc_iso(o["delivered_at"]) if o.get("delivered_at") else None,
                parse_utc_iso(o["cancelled_at"]) if o.get("cancelled_at") else None,
                snapshot_dt,
            )

    # Order items & sums
    checks_run += 1
    subtotals: dict[str, int] = {}
    for item in order_items:
        lid = item.get("line_id", "").strip()
        oid = item.get("order_id", "").strip()
        pid = item.get("product_id", "").strip()
        qty = int(item.get("qty", "0"))
        unit = int(item.get("unit_paise", "-1"))
        if oid not in order_by_id:
            issues.append(ValidationIssue("order_items", lid, "valid_order_fk", "existing order", oid))
        if pid not in product_ids:
            issues.append(ValidationIssue("order_items", lid, "valid_product_fk", "existing product", pid))
        if qty < 1 or unit < 0:
            issues.append(ValidationIssue("order_items", lid, "positive_qty_and_price", "qty>=1, unit>=0", f"{qty}, {unit}"))
        subtotals[oid] = subtotals.get(oid, 0) + qty * unit

    checks_run += 1
    for oid, o in order_by_id.items():
        if oid not in subtotals:
            issues.append(ValidationIssue("orders", oid, "has_order_items", ">=1 item", "0"))
            continue
        sub = subtotals[oid]
        exp_ship = compute_shipping_paise(sub, rules)
        actual_ship = int(o["shipping_paise"])
        actual_total = int(o["total_paise"])
        if actual_ship != exp_ship:
            issues.append(ValidationIssue("orders", oid, "shipping_fee_rule", str(exp_ship), str(actual_ship)))
        if actual_total != sub + actual_ship:
            issues.append(ValidationIssue("orders", oid, "total_equals_sub_plus_ship", str(sub + actual_ship), str(actual_total)))

    # Payments
    checks_run += 1
    paid_orders: set[str] = set()
    for pay in payments:
        pay_id = pay.get("payment_id", "").strip()
        oid = pay.get("order_id", "").strip()
        method = pay.get("method", "").strip()
        pstatus = pay.get("status", "").strip()
        due = int(pay.get("amount_due_paise", "-1"))
        paid = int(pay.get("paid_paise", "-1"))
        refunded = int(pay.get("refunded_paise", "-1"))
        if oid in paid_orders or oid not in order_by_id:
            issues.append(ValidationIssue("payments", pay_id, "unique_valid_order", "1:1 order", oid))
            continue
        paid_orders.add(oid)
        total = int(order_by_id[oid]["total_paise"])
        if method not in VALID_PAYMENT_METHODS or pstatus not in VALID_PAYMENT_STATUSES:
            issues.append(ValidationIssue("payments", pay_id, "valid_enum", "valid method/status", f"{method}/{pstatus}"))
        if due != total or paid not in (0, total) or refunded not in (0, paid) or refunded > paid:
            issues.append(
                ValidationIssue(
                    "payments",
                    pay_id,
                    "payment_amounts_invariant",
                    f"due={total}, paid in (0,{total}), refunded in (0,paid)",
                    f"due={due}, paid={paid}, refunded={refunded}",
                )
            )
    if len(paid_orders) != len(order_by_id):
        issues.append(ValidationIssue("payments", "coverage", "one_payment_per_order", str(len(order_by_id)), str(len(paid_orders))))

    # Documents & versions & chunks
    checks_run += 1
    active_by_doc: dict[str, int] = {}
    version_chunk_expected: dict[str, int] = {}
    for v in versions:
        vid = v["version_id"]
        did = v["document_id"]
        size = int(v["file_size_bytes"])
        if size <= 0 or size > MAX_DOCUMENT_BYTES:
            issues.append(ValidationIssue("document_versions", vid, "max_file_size", f"<= {MAX_DOCUMENT_BYTES}", str(size)))
        if v["status"] == "ACTIVE":
            active_by_doc[did] = active_by_doc.get(did, 0) + 1
            if active_by_doc[did] > 1:
                issues.append(ValidationIssue("document_versions", vid, "single_active_version", "1 ACTIVE", str(active_by_doc[did])))
        version_chunk_expected[vid] = int(v["chunk_count"])

    actual_chunk_counts: dict[str, int] = {}
    for c in chunks:
        vid = c["version_id"]
        actual_chunk_counts[vid] = actual_chunk_counts.get(vid, 0) + 1
    for vid, exp_count in version_chunk_expected.items():
        if actual_chunk_counts.get(vid, 0) != exp_count:
            issues.append(ValidationIssue("document_chunks", vid, "chunk_count_matches", str(exp_count), str(actual_chunk_counts.get(vid, 0))))

    counts = {
        "shoppers": sum(1 for u in users if u["role"] == "shopper"),
        "staff": sum(1 for u in users if u["role"] == "staff"),
        "admins": sum(1 for u in users if u["role"] == "admin"),
        "queues": len(queues),
        "products": len(products),
        "orders": len(orders),
        "order_items": len(order_items),
        "payments": len(payments),
        "reviews": len(reviews),
        "tickets": len(tickets),
        "documents": len(documents),
        "active_document_versions": sum(1 for v in versions if v["status"] == "ACTIVE"),
        "document_chunks": len(chunks),
    }

    checks_run += 1
    if profile in PROFILE_EXPECTATIONS:
        for key, exp_val in PROFILE_EXPECTATIONS[profile].items():
            if counts.get(key) != exp_val:
                issues.append(ValidationIssue("profile_counts", key, f"{profile}_expected_count", str(exp_val), str(counts.get(key))))

    return ValidationResult(
        target=str(profile_dir),
        passed=len(issues) == 0,
        checks_run=checks_run,
        counts=counts,
        issues=issues,
    )


def validate_database_session(
    session: Session,
    *,
    profile: str | None = "small",
    rules_path: Path = DEFAULT_RULES_PATH,
    as_of: str = DEFAULT_SNAPSHOT_ISO,
    target_label: str = "sqlite_session",
) -> ValidationResult:
    """Execute SQL + ORM integrity, ownership, financial, timeline, FTS5, and count validations."""
    rules, _ = load_rules(rules_path)
    snapshot_dt = parse_utc_iso(as_of)
    issues: list[ValidationIssue] = []
    checks_run = 0

    # 1. Foreign key pragma enabled & clean check
    checks_run += 1
    fk_on = session.execute(text("PRAGMA foreign_keys")).scalar_one()
    if fk_on != 1:
        issues.append(ValidationIssue("sqlite", "PRAGMA foreign_keys", "foreign_keys_enabled", "1", str(fk_on)))
    fk_violations = session.execute(text("PRAGMA foreign_key_check")).fetchall()
    for row in fk_violations:
        issues.append(ValidationIssue(str(row[0]), str(row[1]), "foreign_key_check", "valid FK", str(tuple(row))))

    # 2. Data.md SQL check #1: missing lines, wrong shipping or incorrect order totals
    checks_run += 1
    bad_orders = session.execute(
        text(
            """
            WITH sums AS (
              SELECT order_id, SUM(qty * unit_paise) AS subtotal
              FROM order_items GROUP BY order_id
            )
            SELECT o.order_id, o.shipping_paise, o.total_paise, s.subtotal
            FROM orders o LEFT JOIN sums s USING(order_id)
            WHERE s.subtotal IS NULL
               OR o.shipping_paise <> CASE WHEN s.subtotal < :threshold THEN :fee ELSE 0 END
               OR o.total_paise <> s.subtotal + o.shipping_paise
            """
        ),
        {"threshold": rules["free_shipping_threshold_paise"], "fee": rules["shipping_fee_paise"]},
    ).fetchall()
    for row in bad_orders:
        issues.append(
            ValidationIssue(
                "orders",
                str(row[0]),
                "line_sum_shipping_total_sql",
                "valid lines + shipping threshold + total",
                f"shipping={row[1]}, total={row[2]}, subtotal={row[3]}",
            )
        )

    # 3. Data.md SQL check #2: missing payment, wrong original amount or impossible refund
    checks_run += 1
    bad_payments = session.execute(
        text(
            """
            SELECT o.order_id, p.payment_id, p.amount_due_paise, p.paid_paise, p.refunded_paise
            FROM orders o LEFT JOIN payments p USING(order_id)
            WHERE p.payment_id IS NULL OR p.amount_due_paise <> o.total_paise
               OR p.paid_paise NOT IN (0, o.total_paise)
               OR p.refunded_paise NOT IN (0, p.paid_paise)
            """
        )
    ).fetchall()
    for row in bad_payments:
        issues.append(
            ValidationIssue(
                "payments",
                str(row[1] or row[0]),
                "payment_consistency_sql",
                "1:1 valid payment/refund amounts",
                f"order={row[0]}, due={row[2]}, paid={row[3]}, refunded={row[4]}",
            )
        )

    # 4. Data.md SQL check #3: wrong owner on ticket or conversation
    checks_run += 1
    bad_ticket_owners = session.execute(
        text(
            """
            SELECT t.ticket_id FROM tickets t
            JOIN conversations c USING(conversation_id)
            LEFT JOIN orders o ON o.order_id = t.order_id
            WHERE t.customer_id <> c.customer_id
               OR (t.order_id IS NOT NULL AND t.customer_id <> o.customer_id)
            """
        )
    ).fetchall()
    for row in bad_ticket_owners:
        issues.append(ValidationIssue("tickets", str(row[0]), "ticket_ownership_sql", "matching customer_id", str(row[0])))

    # 5. Data.md SQL check #4: incorrectly linked or premature reviews
    checks_run += 1
    bad_reviews = session.execute(
        text(
            """
            SELECT r.review_id FROM reviews r JOIN order_items i USING(line_id)
            JOIN orders o ON o.order_id = i.order_id
            WHERE r.customer_id <> o.customer_id OR o.status <> 'DELIVERED'
               OR o.delivered_at IS NULL OR r.reviewed_at <= o.delivered_at
            """
        )
    ).fetchall()
    for row in bad_reviews:
        issues.append(ValidationIssue("reviews", str(row[0]), "review_after_delivery_sql", "delivered order owner & timestamp", str(row[0])))

    # 6. Users Argon2id hash & email uniqueness check
    checks_run += 1
    users = session.scalars(select(User)).all()
    user_map = {u.user_id: u for u in users}
    for u in users:
        if not u.password_hash.startswith("$argon2"):
            issues.append(ValidationIssue("users", u.user_id, "argon2_password_hash", "$argon2...", u.password_hash[:12]))
        if not u.email or "@" not in u.email:
            issues.append(ValidationIssue("users", u.user_id, "valid_email", "non-empty email", u.email))

    # 7. Orders ownership & timelines
    checks_run += 1
    orders = session.scalars(select(Order)).all()
    for o in orders:
        owner = user_map.get(o.customer_id)
        if owner is None or owner.role != "shopper":
            issues.append(ValidationIssue("orders", o.order_id, "shopper_owner", "role=shopper", str(owner.role if owner else None)))
        _check_timeline(issues, o.order_id, o.status, o.placed_at, o.shipped_at, o.delivered_at, o.cancelled_at, snapshot_dt)

    # 8. Queue memberships (staff role + S001 coverage)
    checks_run += 1
    memberships = session.scalars(select(QueueMembership)).all()
    s001_queues: set[str] = set()
    for m in memberships:
        staff_user = user_map.get(m.staff_id)
        if staff_user is None or staff_user.role != "staff":
            issues.append(ValidationIssue("queue_memberships", str(m.id), "staff_role_only", "role=staff", str(staff_user.role if staff_user else None)))
        if m.staff_id == "S001":
            s001_queues.add(m.queue_name)
    if "S001" in user_map and s001_queues != set(rules["queues"]):
        issues.append(ValidationIssue("queue_memberships", "S001", "demo_staff_all_queues", str(sorted(rules["queues"])), str(sorted(s001_queues))))

    # 9. Document versions + FTS5 active index parity
    checks_run += 1
    all_doc_versions = session.scalars(select(DocumentVersion)).all()
    for dv in all_doc_versions:
        actual_count = session.scalar(
            select(func.count()).select_from(DocumentChunk).where(DocumentChunk.version_id == dv.version_id)
        ) or 0
        if actual_count != dv.chunk_count:
            issues.append(ValidationIssue("document_versions", dv.version_id, "chunk_count_matches_rows", str(actual_count), str(dv.chunk_count)))
        if dv.status == "FAILED" and actual_count != 0:
            issues.append(ValidationIssue("document_versions", dv.version_id, "failed_version_zero_chunks", "0", str(actual_count)))
    active_versions = [v for v in all_doc_versions if v.status == "ACTIVE"]
    active_doc_ids = [v.document_id for v in active_versions]
    if len(active_doc_ids) != len(set(active_doc_ids)):
        issues.append(ValidationIssue("document_versions", "active", "single_active_per_doc", "unique document_id", str(active_doc_ids)))
    active_chunk_ids = {
        c.chunk_id
        for v in active_versions
        for c in session.scalars(select(DocumentChunk).where(DocumentChunk.version_id == v.version_id)).all()
    }
    fts_rows = session.execute(text("SELECT chunk_id FROM document_chunks_fts")).fetchall()
    fts_chunk_ids = {r[0] for r in fts_rows}
    if active_chunk_ids != fts_chunk_ids:
        issues.append(ValidationIssue("document_chunks_fts", "parity", "fts_matches_active_chunks", str(sorted(active_chunk_ids)), str(sorted(fts_chunk_ids))))

    # 10. Tickets lifecycle & events consistency
    checks_run += 1
    tickets = session.scalars(select(Ticket)).all()
    for t in tickets:
        if t.status == "OPEN" and t.assignee_id is not None:
            issues.append(ValidationIssue("tickets", t.ticket_id, "open_unassigned", "NULL assignee_id", str(t.assignee_id)))
        if t.status in {"IN_PROGRESS", "RESOLVED"} and not t.assignee_id:
            issues.append(ValidationIssue("tickets", t.ticket_id, "claimed_requires_assignee", "staff assignee_id", "NULL"))
        if t.status == "RESOLVED" and t.resolved_at is None:
            issues.append(ValidationIssue("tickets", t.ticket_id, "resolved_timestamp_required", "non-null resolved_at", "NULL"))

    counts = {
        "shoppers": sum(1 for u in users if u.role == "shopper" and u.data_origin == "seed"),
        "staff": sum(1 for u in users if u.role == "staff" and u.data_origin == "seed"),
        "admins": sum(1 for u in users if u.role == "admin" and u.data_origin == "seed"),
        "queues": session.scalar(select(func.count()).select_from(Queue)) or 0,
        "products": session.scalar(
            select(func.count()).select_from(Product).where(Product.data_origin == "seed")
        )
        or 0,
        "orders": sum(1 for o in orders if o.data_origin == "seed"),
        "order_items": session.scalar(
            select(func.count()).select_from(OrderItem).where(OrderItem.data_origin == "seed")
        )
        or 0,
        "payments": session.scalar(
            select(func.count()).select_from(Payment).where(Payment.data_origin == "seed")
        )
        or 0,
        "reviews": session.scalar(
            select(func.count()).select_from(Review).where(Review.data_origin == "seed")
        )
        or 0,
        "tickets": sum(1 for t in tickets if t.data_origin == "seed"),
        "documents": session.scalar(
            select(func.count()).select_from(Document).where(Document.data_origin == "seed")
        )
        or 0,
        "active_document_versions": session.scalar(
            select(func.count())
            .select_from(DocumentVersion)
            .join(Document, Document.document_id == DocumentVersion.document_id)
            .where(DocumentVersion.status == "ACTIVE", Document.data_origin == "seed")
        )
        or 0,
        "document_chunks": session.scalar(
            select(func.count())
            .select_from(DocumentChunk)
            .join(Document, Document.document_id == DocumentChunk.document_id)
            .where(Document.data_origin == "seed")
        )
        or 0,
    }

    checks_run += 1
    if profile and profile in PROFILE_EXPECTATIONS:
        for key, exp_val in PROFILE_EXPECTATIONS[profile].items():
            if counts.get(key) != exp_val:
                issues.append(ValidationIssue("profile_counts", key, f"{profile}_expected_count", str(exp_val), str(counts.get(key))))

    return ValidationResult(
        target=target_label,
        passed=len(issues) == 0,
        checks_run=checks_run,
        counts=counts,
        issues=issues,
    )


def validate_database(
    database_url: str,
    *,
    profile: str | None = "small",
    rules_path: Path = DEFAULT_RULES_PATH,
    as_of: str = DEFAULT_SNAPSHOT_ISO,
) -> ValidationResult:
    """Open a read/check session against SQLite URL and run full DB validation."""
    engine = build_engine(database_url)
    try:
        session_factory = build_session_factory(engine)
        with session_factory() as session:
            return validate_database_session(
                session,
                profile=profile,
                rules_path=rules_path,
                as_of=as_of,
                target_label=database_url,
            )
    finally:
        engine.dispose()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Validate Relay generated CSV files and/or SQLite DB.")
    parser.add_argument("--profile", default="small", choices=["small"])
    parser.add_argument("--db", default=None, help="Optional SQLite DB path or URL to validate.")
    parser.add_argument("--as-of", default=DEFAULT_SNAPSHOT_ISO)
    args = parser.parse_args(argv)

    csv_dir = DEFAULT_GENERATED_DIR / args.profile
    csv_report = validate_generated_files(csv_dir, profile=args.profile, as_of=args.as_of)
    print("CSV Validation:", json.dumps(csv_report.to_dict(), indent=2))
    if not csv_report.passed:
        return 1

    if args.db:
        db_url = args.db if "://" in args.db else f"sqlite:///{Path(args.db).as_posix()}"
        db_report = validate_database(db_url, profile=args.profile, as_of=args.as_of)
        print("Database Validation:", json.dumps(db_report.to_dict(), indent=2))
        if not db_report.passed:
            return 1

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
