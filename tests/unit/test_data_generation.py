from __future__ import annotations

import shutil
from pathlib import Path

from scripts.common import DEFAULT_RULES_PATH, compute_shipping_paise, load_rules, parse_markdown_policy_sections
from scripts.generate import generate_dataset
from scripts.validate import validate_generated_files


def test_deterministic_small_generation_and_no_passwords(tmp_path: Path) -> None:
    gen_root = tmp_path / "generated"
    man_dir = tmp_path / "manifests"

    first = generate_dataset(profile="small", seed=42, generated_root=gen_root, manifests_dir=man_dir)
    first_hashes = (man_dir / "small_manifest.json").read_text(encoding="utf-8")

    second = generate_dataset(profile="small", seed=42, generated_root=gen_root, manifests_dir=man_dir)
    second_hashes = (man_dir / "small_manifest.json").read_text(encoding="utf-8")

    assert first.counts == second.counts
    assert first_hashes == second_hashes
    assert first.counts == {
        "users": 4,
        "shoppers": 2,
        "staff": 1,
        "admins": 1,
        "queues": 4,
        "queue_memberships": 4,
        "products": 2,
        "orders": 2,
        "order_items": 2,
        "payments": 2,
        "reviews": 0,
        "tickets": 0,
        "documents": 1,
        "active_document_versions": 1,
        "document_chunks": 3,
    }

    users_csv_text = (gen_root / "small" / "users.csv").read_text(encoding="utf-8")
    assert "password" not in users_csv_text.splitlines()[0].lower()

    validation = validate_generated_files(gen_root / "small", profile="small")
    assert validation.passed is True
    assert validation.issues == []


def test_shipping_threshold_boundary_and_policy_sections() -> None:
    rules, _ = load_rules(DEFAULT_RULES_PATH)
    assert compute_shipping_paise(99899, rules) == 4900
    assert compute_shipping_paise(99900, rules) == 0

    policy_path = Path("data/policies/10_delivery_help.md")
    sections = parse_markdown_policy_sections(policy_path.read_text(encoding="utf-8"))
    assert len(sections) == 3
    assert sections[2].section_number == "3"
    assert sections[2].section_title == "Marked delivered but not received"
    assert "check the delivery location" in sections[2].text


def test_negative_csv_validation_catches_corrupted_rows(tmp_path: Path) -> None:
    gen_root = tmp_path / "generated"
    man_dir = tmp_path / "manifests"
    generate_dataset(profile="small", seed=42, generated_root=gen_root, manifests_dir=man_dir)

    csv_dir = gen_root / "small"
    # Inject duplicate email and broken shipping calculation
    users_file = csv_dir / "users.csv"
    users_text = users_file.read_text(encoding="utf-8")
    users_file.write_text(
        users_text.replace("shopper0002@example.com", "shopper0001@example.com"),
        encoding="utf-8",
    )

    orders_file = csv_dir / "orders.csv"
    orders_file.write_text(
        orders_file.read_text(encoding="utf-8").replace(",4900,84800,", ",0,84800,"),
        encoding="utf-8",
    )

    # Corrupt payment amount_due mismatch
    payments_file = csv_dir / "payments.csv"
    bad_pay = payments_file.read_text(encoding="utf-8").replace("PAY002,ORD-2048,COD,PENDING,84800,0,0", "PAY002,ORD-2048,COD,PENDING,84800,0,500")
    payments_file.write_text(bad_pay, encoding="utf-8")

    # Add password column check failure
    bad_dir = tmp_path / "copied"
    shutil.copytree(csv_dir, bad_dir)
    result = validate_generated_files(bad_dir, profile="small")
    assert result.passed is False
    rules_hit = {issue.rule for issue in result.issues}
    assert "unique_email" in rules_hit
    assert "shipping_fee_rule" in rules_hit
    assert "payment_amounts_invariant" in rules_hit


def test_inspect_db_handles_missing_database_gracefully(tmp_path: Path, capsys) -> None:
    from scripts.inspect_db import inspect_database

    rc = inspect_database(tmp_path / "does_not_exist.db")
    captured = capsys.readouterr()
    assert rc == 1
    assert "does not exist" in captured.out
