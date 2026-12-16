from __future__ import annotations

import csv
import hashlib
import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any

PROJECT_ROOT = Path(__file__).resolve().parents[1]
DEFAULT_RULES_PATH = PROJECT_ROOT / "data" / "config" / "rules.json"
DEFAULT_POLICIES_DIR = PROJECT_ROOT / "data" / "policies"
DEFAULT_GENERATED_DIR = PROJECT_ROOT / "data" / "generated"
DEFAULT_MANIFESTS_DIR = PROJECT_ROOT / "data" / "manifests"
DEFAULT_SNAPSHOT_ISO = "2026-06-10T12:00:00Z"
GENERATOR_VERSION = "0.6.0"

PROFILE_EXPECTATIONS: dict[str, dict[str, int]] = {
    "small": {
        "shoppers": 2,
        "staff": 1,
        "admins": 1,
        "queues": 4,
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
}


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def sha256_file(path: Path) -> str:
    return sha256_bytes(path.read_bytes())


def load_rules(rules_path: Path = DEFAULT_RULES_PATH) -> tuple[dict[str, Any], str]:
    raw_bytes = rules_path.read_bytes()
    return json.loads(raw_bytes.decode("utf-8")), sha256_bytes(raw_bytes)


def compute_shipping_paise(subtotal_paise: int, rules: dict[str, Any]) -> int:
    threshold = int(rules["free_shipping_threshold_paise"])
    fee = int(rules["shipping_fee_paise"])
    return fee if subtotal_paise < threshold else 0


def parse_bool_str(value: str) -> bool:
    normalized = value.strip().lower()
    if normalized == "true":
        return True
    if normalized == "false":
        return False
    raise ValueError(f"Invalid boolean CSV value: {value!r}")


def format_bool_str(value: bool) -> str:
    return "true" if value else "false"


def csv_nullable(value: str | None) -> str | None:
    if value is None or value == "":
        return None
    return value


def write_csv(path: Path, fieldnames: list[str], rows: list[dict[str, Any]]) -> str:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=fieldnames, lineterminator="\n")
        writer.writeheader()
        for row in rows:
            serialized = {
                k: "" if row.get(k) is None else str(row[k])
                for k in fieldnames
            }
            writer.writerow(serialized)
    return sha256_file(path)


def read_csv(path: Path) -> list[dict[str, str]]:
    if not path.is_file():
        return []
    with path.open("r", encoding="utf-8", newline="") as handle:
        return list(csv.DictReader(handle))


@dataclass(frozen=True)
class ParsedSection:
    section_number: str
    section_title: str
    text: str
    token_count: int


def parse_markdown_policy_sections(markdown_text: str) -> list[ParsedSection]:
    """Split an authored Markdown policy into section-level chunks."""
    sections: list[ParsedSection] = []
    current_num: str | None = None
    current_title: str | None = None
    body_lines: list[str] = []

    def _flush() -> None:
        if current_num is None or current_title is None:
            return
        body = "\n".join(body_lines).strip()
        full_text = f"## {current_num}. {current_title}\n{body}".strip()
        sections.append(
            ParsedSection(
                section_number=current_num,
                section_title=current_title,
                text=full_text,
                token_count=len(full_text.split()),
            )
        )

    for line in markdown_text.splitlines():
        stripped = line.strip()
        if stripped.startswith("## "):
            _flush()
            header_body = stripped.removeprefix("## ").strip()
            if "." in header_body:
                num_part, title_part = header_body.split(".", 1)
                current_num = num_part.strip()
                current_title = title_part.strip()
            else:
                current_num = str(len(sections) + 1)
                current_title = header_body
            body_lines = []
        elif current_num is not None:
            body_lines.append(line.rstrip())

    _flush()
    return sections
