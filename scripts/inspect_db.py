from __future__ import annotations

import argparse
import sqlite3
from pathlib import Path
from urllib.parse import quote

DEFAULT_DB_PATH = Path("var/relay.db")


def format_inr_from_paise(paise: int) -> str:
    """Format integer paise into readable INR currency string."""
    rupees = paise / 100
    if paise % 100 == 0:
        return f"INR {int(rupees):,}"
    return f"INR {rupees:,.2f}"


def open_readonly_sqlite(db_path: Path) -> sqlite3.Connection:
    """Open an existing SQLite database strictly in read-only URI mode."""
    resolved = db_path.resolve()
    encoded = quote(resolved.as_posix(), safe="/:")
    uri = f"file:///{encoded.lstrip('/')}?mode=ro"
    conn = sqlite3.connect(uri, uri=True)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA query_only = ON")
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def inspect_database(db_path: Path = DEFAULT_DB_PATH) -> int:
    """Inspect SQLite database state safely without modifying records or printing secrets."""
    print(f"Database path: {db_path}")
    if not db_path.is_file():
        print("ERROR: Database file does not exist. Run Alembic migrations and seed scripts first.")
        return 1

    conn: sqlite3.Connection | None = None
    try:
        conn = open_readonly_sqlite(db_path)

        # Integrity & foreign-key checks
        integrity_rows = conn.execute("PRAGMA integrity_check").fetchall()
        integrity_ok = len(integrity_rows) == 1 and integrity_rows[0][0] == "ok"
        fk_violations = conn.execute("PRAGMA foreign_key_check").fetchall()

        # Alembic migration version
        has_alembic = conn.execute(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name='alembic_version'"
        ).fetchone()
        alembic_rev = (
            [r[0] for r in conn.execute("SELECT version_num FROM alembic_version").fetchall()]
            if has_alembic
            else []
        )

        # Classify tables cleanly
        all_tables = [
            r[0]
            for r in conn.execute(
                "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name"
            ).fetchall()
        ]
        fts_internal_tables = [
            t
            for t in all_tables
            if t == "document_chunks_fts" or t.startswith("document_chunks_fts_")
        ]
        app_tables = [
            t for t in all_tables if t != "alembic_version" and t not in fts_internal_tables
        ]

        print(f"Alembic version: {alembic_rev or ['<none>']}")
        print(f"SQLite integrity_check: {'ok' if integrity_ok else integrity_rows}")
        print(f"Foreign key violations: {len(fk_violations)}")

        print(f"\nApplication tables ({len(app_tables)}):")
        for table_name in app_tables:
            count = conn.execute(f'SELECT COUNT(*) FROM "{table_name}"').fetchone()[0]
            print(f"  - {table_name}: {count} row(s)")

        print(f"\nSQLite FTS5 virtual/internal tables ({len(fts_internal_tables)}):")
        for fts_name in fts_internal_tables:
            print(f"  - {fts_name}")

        # Safe users (never select password_hash)
        user_rows = conn.execute(
            "SELECT user_id, role, display_name, email, active, data_origin FROM users ORDER BY user_id"
        ).fetchall()
        print(f"\nUsers ({len(user_rows)} total, safe fields only):")
        for u in user_rows:
            status = "active" if u["active"] else "disabled"
            print(
                f"  - {u['user_id']} | {u['role']} | {u['display_name']} | {u['email']} | {status} | {u['data_origin']}"
            )

        # Orders + products + payments
        print("\nOrders & Payments:")
        order_rows = conn.execute(
            """
            SELECT
                o.order_id,
                o.customer_id,
                o.status AS order_status,
                o.shipping_paise,
                o.total_paise,
                GROUP_CONCAT(p.name || ' x' || oi.qty, ', ') AS products_summary,
                pay.method AS pay_method,
                pay.status AS pay_status,
                pay.paid_paise,
                pay.refunded_paise
            FROM orders o
            LEFT JOIN order_items oi ON oi.order_id = o.order_id
            LEFT JOIN products p ON p.product_id = oi.product_id
            LEFT JOIN payments pay ON pay.order_id = o.order_id
            GROUP BY o.order_id
            ORDER BY o.order_id
            """
        ).fetchall()
        for o in order_rows:
            print(
                f"  - {o['order_id']} ({o['customer_id']}): {o['order_status']} | "
                f"Items: {o['products_summary']} | Shipping: {format_inr_from_paise(o['shipping_paise'])} | "
                f"Total: {format_inr_from_paise(o['total_paise'])} | "
                f"Payment: {o['pay_method']} {o['pay_status']} "
                f"(paid {format_inr_from_paise(o['paid_paise'])}, refunded {format_inr_from_paise(o['refunded_paise'])})"
            )

        # Knowledge base summary (read-only)
        kb_docs = conn.execute(
            """
            SELECT
                d.document_id,
                d.title,
                d.category,
                d.data_origin,
                COUNT(dv.version_id) AS version_count,
                MAX(CASE WHEN dv.status = 'ACTIVE' THEN dv.version_number END) AS active_ver
            FROM documents d
            LEFT JOIN document_versions dv ON dv.document_id = d.document_id
            GROUP BY d.document_id
            ORDER BY d.created_at, d.document_id
            """
        ).fetchall()
        kb_status_rows = conn.execute(
            """
            SELECT status, COUNT(*) AS cnt
            FROM document_versions
            GROUP BY status
            ORDER BY status
            """
        ).fetchall()
        active_chunk_count = conn.execute(
            """
            SELECT COUNT(*)
            FROM document_chunks dc
            JOIN document_versions dv ON dv.version_id = dc.version_id
            WHERE dv.status = 'ACTIVE'
            """
        ).fetchone()[0]
        fts_total_count = conn.execute(
            "SELECT COUNT(*) FROM document_chunks_fts"
        ).fetchone()[0]
        fts_parity_ok = active_chunk_count == fts_total_count
        status_summary = ", ".join(f"{r['status']}={r['cnt']}" for r in kb_status_rows) or "none"
        print(f"\nKnowledge Base summary (FTS5 parity: {'OK' if fts_parity_ok else 'MISMATCH'}):")
        print(f"  - Versions by status: {status_summary}")
        print(f"  - Active chunks in SQL: {active_chunk_count} | Rows in document_chunks_fts: {fts_total_count}")
        for kd in kb_docs:
            active_label = f"v{kd['active_ver']} ACTIVE" if kd["active_ver"] is not None else "no active version"
            print(
                f"  - {kd['document_id']} | {kd['title']} ({kd['category']}, origin={kd['data_origin']}) | "
                f"versions={kd['version_count']} ({active_label})"
            )

        # FTS5 verification
        fts_hits = conn.execute(
            """
            SELECT f.chunk_id, f.document_id, f.version_id, f.section_title
            FROM document_chunks_fts f
            WHERE document_chunks_fts MATCH 'marked AND delivered'
            ORDER BY bm25(document_chunks_fts)
            """
        ).fetchall()
        print("\nFTS5 query ('marked AND delivered'):")
        for hit in fts_hits:
            print(
                f"  - chunk={hit['chunk_id']} | doc={hit['document_id']} | "
                f"version={hit['version_id']} | section={hit['section_title']}"
            )

        ok = integrity_ok and len(fk_violations) == 0 and fts_parity_ok and len(fts_hits) > 0
        print("\nINSPECTION RESULT:", "PASS" if ok else "FAIL")
        return 0 if ok else 1
    except sqlite3.Error as exc:
        print(f"ERROR inspecting database: {exc}")
        return 1
    finally:
        if conn is not None:
            conn.close()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Inspect Relay SQLite database safely (read-only).")
    parser.add_argument("--db", default=str(DEFAULT_DB_PATH), help="Path to SQLite database file.")
    args = parser.parse_args(argv)
    return inspect_database(Path(args.db))


if __name__ == "__main__":
    raise SystemExit(main())
