from __future__ import annotations

import io
from pathlib import Path

import pytest
from pypdf import PdfWriter

from backend.app.rag.ingestion import (
    IngestionError,
    chunk_sections,
    estimate_tokens,
    extract_and_chunk_document,
    safe_storage_path,
    sanitize_source_filename,
)
from backend.app.rag.retrieval import build_safe_fts5_query

SAMPLES_DIR = Path(__file__).resolve().parents[2] / "data" / "sample_uploads"


def test_markdown_ingestion_preserves_rules_headings_and_currency() -> None:
    md_bytes = (SAMPLES_DIR / "returns_policy_v2.md").read_bytes()
    result = extract_and_chunk_document(
        raw_name="returns_policy_v2.md",
        raw_bytes=md_bytes,
        document_title="Returns Policy",
        max_upload_bytes=5 * 1024 * 1024,
        max_pdf_pages=50,
        max_extracted_chars=200_000,
        processing_timeout_seconds=10.0,
    )

    assert result.content_type == "text/markdown"
    assert len(result.sections) == 4
    assert [s.section_number for s in result.sections] == ["1", "2", "3", "4"]
    combined = "\n".join(c.text for c in result.chunks)
    assert "₹49" in combined
    assert "48 hours" in combined
    assert "not eligible" in combined


def test_searchable_pdf_extraction_preserves_pages_and_amounts() -> None:
    pdf_bytes = (SAMPLES_DIR / "shipping_policy.pdf").read_bytes()
    result = extract_and_chunk_document(
        raw_name="shipping_policy.pdf",
        raw_bytes=pdf_bytes,
        document_title="Shipping Policy",
        max_upload_bytes=5 * 1024 * 1024,
        max_pdf_pages=50,
        max_extracted_chars=200_000,
        processing_timeout_seconds=10.0,
    )

    assert result.content_type == "application/pdf"
    assert result.page_count == 2
    assert any(c.page_number == 1 for c in result.chunks)
    assert any(c.page_number == 2 for c in result.chunks)
    combined = "\n".join(c.text for c in result.chunks)
    assert "INR 49" in combined
    assert "INR 999" in combined
    assert "not eligible" in combined


def test_validation_rejects_empty_oversized_binary_and_bad_extensions(tmp_path: Path) -> None:
    with pytest.raises(IngestionError) as empty_exc:
        extract_and_chunk_document(
            raw_name="empty.md",
            raw_bytes=b"",
            document_title="Empty",
            max_upload_bytes=1024 * 1024,
            max_pdf_pages=10,
            max_extracted_chars=50_000,
            processing_timeout_seconds=5.0,
        )
    assert empty_exc.value.code == "EMPTY_FILE"

    with pytest.raises(IngestionError) as whitespace_exc:
        extract_and_chunk_document(
            raw_name="empty_invalid.md",
            raw_bytes=(SAMPLES_DIR / "empty_invalid.md").read_bytes(),
            document_title="Blank",
            max_upload_bytes=1024 * 1024,
            max_pdf_pages=10,
            max_extracted_chars=50_000,
            processing_timeout_seconds=5.0,
        )
    assert whitespace_exc.value.code == "EMPTY_EXTRACTED_TEXT"

    with pytest.raises(IngestionError) as ext_exc:
        extract_and_chunk_document(
            raw_name="payload.exe",
            raw_bytes=b"hello world",
            document_title="Exe",
            max_upload_bytes=1024 * 1024,
            max_pdf_pages=10,
            max_extracted_chars=50_000,
            processing_timeout_seconds=5.0,
        )
    assert ext_exc.value.code == "INVALID_FILE_TYPE"

    with pytest.raises(IngestionError) as size_exc:
        extract_and_chunk_document(
            raw_name="big.md",
            raw_bytes=b"a" * 2048,
            document_title="Big",
            max_upload_bytes=1024,
            max_pdf_pages=10,
            max_extracted_chars=50_000,
            processing_timeout_seconds=5.0,
        )
    assert size_exc.value.code == "FILE_TOO_LARGE"
    assert size_exc.value.status_code == 413

    with pytest.raises(IngestionError) as enc_exc:
        extract_and_chunk_document(
            raw_name="bad.md",
            raw_bytes=b"\xff\xfe\x00\x00not-utf8",
            document_title="Bad Encoding",
            max_upload_bytes=1024 * 1024,
            max_pdf_pages=10,
            max_extracted_chars=50_000,
            processing_timeout_seconds=5.0,
        )
    assert enc_exc.value.code == "INVALID_ENCODING"

    assert sanitize_source_filename("../../secret/../../policy.md") == "policy.md"
    with pytest.raises(IngestionError):
        safe_storage_path(tmp_path, "../escape.md")


def test_pdf_error_cases_corrupt_encrypted_scanned_and_page_limit() -> None:
    # Corrupt magic header
    with pytest.raises(IngestionError) as bad_magic:
        extract_and_chunk_document(
            raw_name="fake.pdf",
            raw_bytes=b"Not really a pdf file at all",
            document_title="Fake",
            max_upload_bytes=1024 * 1024,
            max_pdf_pages=10,
            max_extracted_chars=50_000,
            processing_timeout_seconds=5.0,
        )
    assert bad_magic.value.code == "INVALID_PDF_CONTENT"

    # Corrupt PDF body with magic prefix
    with pytest.raises(IngestionError) as corrupt_body:
        extract_and_chunk_document(
            raw_name="broken.pdf",
            raw_bytes=b"%PDF-1.4\n%%%broken-xref-garbage",
            document_title="Broken",
            max_upload_bytes=1024 * 1024,
            max_pdf_pages=10,
            max_extracted_chars=50_000,
            processing_timeout_seconds=5.0,
        )
    assert corrupt_body.value.code == "CORRUPTED_PDF"

    # Encrypted PDF built via pypdf
    writer = PdfWriter()
    writer.add_blank_page(width=200, height=200)
    writer.encrypt("secret-pass")
    buf = io.BytesIO()
    writer.write(buf)
    with pytest.raises(IngestionError) as enc_pdf:
        extract_and_chunk_document(
            raw_name="locked.pdf",
            raw_bytes=buf.getvalue(),
            document_title="Locked",
            max_upload_bytes=1024 * 1024,
            max_pdf_pages=10,
            max_extracted_chars=50_000,
            processing_timeout_seconds=5.0,
        )
    assert enc_pdf.value.code == "ENCRYPTED_PDF"

    # Scanned image-only PDF
    with pytest.raises(IngestionError) as scanned_pdf:
        extract_and_chunk_document(
            raw_name="scanned_image_only.pdf",
            raw_bytes=(SAMPLES_DIR / "scanned_image_only.pdf").read_bytes(),
            document_title="Scanned",
            max_upload_bytes=1024 * 1024,
            max_pdf_pages=10,
            max_extracted_chars=50_000,
            processing_timeout_seconds=5.0,
        )
    assert scanned_pdf.value.code == "SCANNED_PDF_UNSUPPORTED"

    # Page limit exceeded on 2-page shipping_policy.pdf
    with pytest.raises(IngestionError) as page_limit:
        extract_and_chunk_document(
            raw_name="shipping_policy.pdf",
            raw_bytes=(SAMPLES_DIR / "shipping_policy.pdf").read_bytes(),
            document_title="Limit",
            max_upload_bytes=1024 * 1024,
            max_pdf_pages=1,
            max_extracted_chars=50_000,
            processing_timeout_seconds=5.0,
        )
    assert page_limit.value.code == "PDF_PAGE_LIMIT_EXCEEDED"


def test_deterministic_chunking_splits_long_sections_with_overlap() -> None:
    sentences = [
        f"Policy sentence number {i} specifies ₹{100 + i} threshold and 7 business days SLA."
        for i in range(1, 55)
    ]
    long_markdown = "# Long Policy\n\n## 1. Extended Rules\n\n" + " ".join(sentences)

    first = extract_and_chunk_document(
        raw_name="long.md",
        raw_bytes=long_markdown.encode("utf-8"),
        document_title="Long Policy",
        max_upload_bytes=1024 * 1024,
        max_pdf_pages=10,
        max_extracted_chars=500_000,
        processing_timeout_seconds=5.0,
        chunk_target_tokens=200,
        chunk_max_tokens=220,
        chunk_overlap_tokens=30,
    )
    second = extract_and_chunk_document(
        raw_name="long.md",
        raw_bytes=long_markdown.encode("utf-8"),
        document_title="Long Policy",
        max_upload_bytes=1024 * 1024,
        max_pdf_pages=10,
        max_extracted_chars=500_000,
        processing_timeout_seconds=5.0,
        chunk_target_tokens=200,
        chunk_max_tokens=220,
        chunk_overlap_tokens=30,
    )

    assert len(first.chunks) >= 3
    assert [c.text for c in first.chunks] == [c.text for c in second.chunks]
    assert [c.checksum_sha256 for c in first.chunks] == [c.checksum_sha256 for c in second.chunks]
    assert all(c.text.strip() for c in first.chunks)
    assert all(estimate_tokens(c.text) <= 220 for c in first.chunks)
    assert [c.chunk_index for c in first.chunks] == list(range(len(first.chunks)))
    # Consecutive chunks retain sentence overlap from the prior chunk
    assert first.chunks[0].text.split(".")[-2].strip() in first.chunks[1].text


def test_fts5_query_sanitizer_handles_special_chars_and_operators() -> None:
    assert build_safe_fts5_query("") is None
    assert build_safe_fts5_query("   ?!()*^   ") is None
    safe = build_safe_fts5_query('"refund" AND NOT (damaged*) : ₹49?')
    assert safe is not None
    assert '"refund"' in safe
    assert '"damaged"' in safe
    assert '"49"' in safe
    # Reserved operators become literal quoted tokens rather than raw FTS syntax
    assert " NOT " not in safe
    assert " AND " not in safe


def test_fts5_preserves_compounds_negations_and_cod_variants() -> None:
    non_serv = build_safe_fts5_query("Non-Serviceable Zones")
    assert non_serv is not None
    assert '"non serviceable"' in non_serv
    # Prefix "non" must not appear as a standalone OR term matching "non-returnable"
    assert '"non"' not in non_serv

    not_elig = build_safe_fts5_query("items not eligible for return")
    assert not_elig is not None
    assert '"not eligible"' in not_elig

    cod = build_safe_fts5_query("COD refund")
    assert cod is not None
    assert '"cash on delivery"' in cod

