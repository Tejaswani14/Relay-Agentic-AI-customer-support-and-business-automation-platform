from __future__ import annotations

import hashlib
import io
import re
import time
import unicodedata
from dataclasses import dataclass
from pathlib import Path

from pypdf import PdfReader
from pypdf.errors import FileNotDecryptedError, PdfReadError, PdfStreamError

ALLOWED_EXTENSIONS = {".md", ".pdf"}
EXTENSION_CONTENT_TYPES = {
    ".md": "text/markdown",
    ".pdf": "application/pdf",
}

_NUMBERED_HEADING_RE = re.compile(
    r"^(?:#{1,6}\s+)?(?:section\s+)?(\d+(?:\.\d+)*)[.):\-]\s+(.+?)\s*$",
    re.IGNORECASE,
)
_MD_HEADING_RE = re.compile(r"^(#{1,6})\s+(.+?)\s*$")
_WORD_TOKEN_RE = re.compile(r"\S+")
_ALNUM_RE = re.compile(r"[0-9A-Za-z\u0900-\u097F]")
_SENTENCE_SPLIT_RE = re.compile(r"(?<=[.!?])\s+(?=[A-Z0-9₹(\[\"'“])")


class IngestionError(Exception):
    """Typed document upload, validation, extraction, or chunking error."""

    def __init__(self, code: str, message: str, *, status_code: int = 422) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code


@dataclass(frozen=True)
class ExtractedSection:
    section_number: str | None
    section_title: str
    page_number: int | None
    text: str


@dataclass(frozen=True)
class ChunkRecord:
    chunk_index: int
    section_number: str | None
    section_title: str
    page_number: int | None
    token_count: int
    text: str
    checksum_sha256: str


@dataclass(frozen=True)
class ProcessedDocumentResult:
    source_filename: str
    content_type: str
    file_size_bytes: int
    checksum_sha256: str
    page_count: int | None
    sections: list[ExtractedSection]
    chunks: list[ChunkRecord]
    extracted_preview: str


def sha256_hex(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def estimate_tokens(text: str) -> int:
    """Estimate token count deterministically from whitespace-delimited tokens."""
    return len(_WORD_TOKEN_RE.findall(text))


def sanitize_source_filename(raw_name: str | None) -> str:
    """Extract a clean basename without path traversal segments for display metadata."""
    cleaned = unicodedata.normalize("NFC", (raw_name or "").replace("\\", "/")).strip()
    basename = Path(cleaned).name.strip()
    basename = re.sub(r"[\x00-\x1f\x7f<>:\"|?*]", "", basename)
    if not basename:
        raise IngestionError("INVALID_FILENAME", "Uploaded file must have a valid filename.")
    return basename[:240]


def safe_storage_path(upload_dir: Path, storage_name: str) -> Path:
    """Resolve a generated internal filename inside upload_dir, blocking path traversal."""
    root = upload_dir.resolve()
    root.mkdir(parents=True, exist_ok=True)
    candidate = (root / storage_name).resolve()
    if not candidate.is_relative_to(root):
        raise IngestionError("INVALID_STORAGE_PATH", "Resolved upload path is outside storage root.", status_code=500)
    return candidate


def preprocess_text(raw: str) -> str:
    """
    Normalize text cleanly for KB chunking while preserving amounts, percentages,
    headings, list markers, dates, and policy exclusions (e.g. 'not eligible').
    """
    text = unicodedata.normalize("NFC", raw.lstrip("\ufeff"))
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    text = "".join(
        ch if (ch in {"\n", "\t"} or ord(ch) >= 32) else ""
        for ch in text
    )
    lines = [line.rstrip() for line in text.split("\n")]
    normalized = "\n".join(lines)
    normalized = re.sub(r"\n{3,}", "\n\n", normalized)
    return normalized.strip()


def validate_upload_bytes(
    raw_name: str | None,
    raw_bytes: bytes,
    *,
    max_upload_bytes: int,
) -> tuple[str, str, str]:
    """
    Validate extension, size, non-empty content, and content-type signature.
    Returns `(safe_filename, content_type, sha256_digest)`.
    """
    safe_name = sanitize_source_filename(raw_name)
    ext = Path(safe_name).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise IngestionError(
            "INVALID_FILE_TYPE",
            "Only UTF-8 Markdown (.md) and searchable PDF (.pdf) files are supported.",
            status_code=422,
        )

    if len(raw_bytes) == 0:
        raise IngestionError(
            "EMPTY_FILE",
            "The uploaded file is empty and contains no readable content.",
            status_code=422,
        )

    if len(raw_bytes) > max_upload_bytes:
        max_mb = max_upload_bytes / (1024 * 1024)
        raise IngestionError(
            "FILE_TOO_LARGE",
            f"File exceeds the maximum allowed upload size of {max_mb:.0f} MB.",
            status_code=413,
        )

    content_type = EXTENSION_CONTENT_TYPES[ext]
    if content_type == "application/pdf":
        header_window = raw_bytes[:1024]
        if b"%PDF-" not in header_window:
            raise IngestionError(
                "INVALID_PDF_CONTENT",
                "File content does not appear to be a valid PDF document.",
                status_code=422,
            )
    else:
        if b"\x00" in raw_bytes:
            raise IngestionError(
                "INVALID_ENCODING",
                "Markdown files must contain valid UTF-8 text without binary bytes.",
                status_code=422,
            )
        try:
            raw_bytes.decode("utf-8")
        except UnicodeDecodeError as exc:
            raise IngestionError(
                "INVALID_ENCODING",
                "Markdown files must be encoded as valid UTF-8.",
                status_code=422,
            ) from exc

    return safe_name, content_type, sha256_hex(raw_bytes)


def _split_numbered_heading(heading_text: str) -> tuple[str | None, str]:
    match = _NUMBERED_HEADING_RE.match(heading_text.strip())
    if match:
        return match.group(1), match.group(2).strip()
    return None, heading_text.strip()


def parse_markdown_sections(raw_text: str, *, fallback_title: str) -> list[ExtractedSection]:
    """Extract ordered, section-aware content blocks from Markdown text."""
    cleaned = preprocess_text(raw_text)
    if not cleaned or not _ALNUM_RE.search(cleaned):
        raise IngestionError(
            "EMPTY_EXTRACTED_TEXT",
            "Markdown file does not contain usable policy text.",
        )

    lines = cleaned.split("\n")
    sections: list[ExtractedSection] = []
    doc_heading: str | None = None
    current_num: str | None = None
    current_title: str | None = None
    buffer: list[str] = []

    def _flush() -> None:
        body = preprocess_text("\n".join(buffer))
        buffer.clear()
        if not body:
            return
        title = current_title or doc_heading or fallback_title or "Overview"
        sections.append(
            ExtractedSection(
                section_number=current_num,
                section_title=title[:180],
                page_number=None,
                text=body,
            )
        )

    for line in lines:
        heading_match = _MD_HEADING_RE.match(line.strip())
        if heading_match:
            hashes, raw_title = heading_match.groups()
            level = len(hashes)
            if level == 1 and not sections and current_title is None and not buffer:
                doc_heading = raw_title.strip()
                continue
            _flush()
            sec_num, sec_title = _split_numbered_heading(raw_title)
            current_num = sec_num
            current_title = sec_title or doc_heading or fallback_title or "Section"
        else:
            buffer.append(line)

    _flush()

    if not sections:
        raise IngestionError(
            "EMPTY_EXTRACTED_TEXT",
            "Markdown file contains headings only and no body content to index.",
        )

    auto_counter = 1
    normalized_sections: list[ExtractedSection] = []
    for sec in sections:
        sec_num = sec.section_number
        if sec_num is None:
            sec_num = str(auto_counter)
        auto_counter += 1
        normalized_sections.append(
            ExtractedSection(
                section_number=sec_num,
                section_title=sec.section_title,
                page_number=sec.page_number,
                text=sec.text,
            )
        )
    return normalized_sections


def _looks_like_pdf_heading(line: str) -> tuple[bool, str | None, str]:
    stripped = line.strip()
    if not stripped or len(stripped) > 95:
        return False, None, stripped
    numbered = _NUMBERED_HEADING_RE.match(stripped)
    if numbered:
        sec_num, sec_title = numbered.groups()
        # Avoid false positives on numbered list steps like "1. Wait for pickup tomorrow."
        if len(sec_title) <= 75 and not sec_title.endswith((".", "!", "?", ";", ",")):
            return True, sec_num, sec_title
    if (
        len(stripped) <= 65
        and not stripped.startswith(("-", "*", "•"))
        and not stripped.endswith((".", "!", "?", ";", ",", ":"))
        and _ALNUM_RE.search(stripped)
    ):
        words = stripped.split()
        if 1 <= len(words) <= 8 and (
            stripped.isupper()
            or sum(1 for w in words if w[:1].isupper()) >= max(1, len(words) - 1)
        ):
            return True, None, stripped
    return False, None, stripped


def extract_pdf_sections(
    raw_bytes: bytes,
    *,
    fallback_title: str,
    max_pages: int,
    max_chars: int,
    timeout_seconds: float,
) -> tuple[list[ExtractedSection], int]:
    """Extract ordered section-aware text from a searchable PDF using pypdf."""
    started = time.monotonic()
    try:
        reader = PdfReader(io.BytesIO(raw_bytes), strict=False)
    except FileNotDecryptedError as exc:
        raise IngestionError(
            "ENCRYPTED_PDF",
            "Encrypted or password-protected PDF files cannot be processed. Please upload an unlocked PDF or Markdown file.",
        ) from exc
    except (PdfReadError, PdfStreamError, ValueError, EOFError, KeyError, TypeError) as exc:
        raise IngestionError(
            "CORRUPTED_PDF",
            "Unable to read PDF structure. The file may be corrupted or unsupported.",
        ) from exc

    if reader.is_encrypted:
        raise IngestionError(
            "ENCRYPTED_PDF",
            "Encrypted or password-protected PDF files cannot be processed. Please upload an unlocked PDF or Markdown file.",
        )

    page_count = len(reader.pages)
    if page_count == 0:
        raise IngestionError("CORRUPTED_PDF", "PDF contains zero pages.")
    if page_count > max_pages:
        raise IngestionError(
            "PDF_PAGE_LIMIT_EXCEEDED",
            f"PDF has {page_count} pages, exceeding the limit of {max_pages} pages.",
        )

    page_texts: list[tuple[int, str]] = []
    total_chars = 0
    for idx, page in enumerate(reader.pages):
        if (time.monotonic() - started) > timeout_seconds:
            raise IngestionError(
                "PROCESSING_TIMEOUT",
                "PDF text extraction exceeded processing limits. Try splitting the document into smaller files.",
            )
        try:
            raw_page_text = page.extract_text() or ""
        except FileNotDecryptedError as exc:
            raise IngestionError(
                "ENCRYPTED_PDF",
                "Encrypted PDF pages cannot be read. Please upload an unlocked PDF.",
            ) from exc
        except (PdfReadError, PdfStreamError, ValueError, KeyError, TypeError, RecursionError) as exc:
            raise IngestionError(
                "CORRUPTED_PDF",
                f"PDF extraction failed on page {idx + 1}. The file may be corrupted.",
            ) from exc

        cleaned_page = preprocess_text(raw_page_text)
        if cleaned_page:
            total_chars += len(cleaned_page)
            if total_chars > max_chars:
                raise IngestionError(
                    "EXTRACTED_TEXT_TOO_LARGE",
                    f"Extracted PDF text exceeds the {max_chars:,} character processing limit.",
                )
            page_texts.append((idx + 1, cleaned_page))

    combined_text = "\n".join(text for _, text in page_texts)
    if len(_ALNUM_RE.findall(combined_text)) < 12:
        raise IngestionError(
            "SCANNED_PDF_UNSUPPORTED",
            "No extractable text found. Scanned or image-only PDFs require OCR and are not supported; please upload a searchable text PDF or a UTF-8 Markdown (.md) file.",
        )

    sections: list[ExtractedSection] = []
    doc_heading: str | None = None
    current_num: str | None = None
    current_title: str | None = None
    current_page: int = page_texts[0][0]
    buffer: list[str] = []

    def _flush_pdf_section() -> None:
        body = preprocess_text("\n".join(buffer))
        buffer.clear()
        if not body or not _ALNUM_RE.search(body):
            return
        title = current_title or doc_heading or fallback_title or f"Page {current_page}"
        sections.append(
            ExtractedSection(
                section_number=current_num,
                section_title=title[:180],
                page_number=current_page,
                text=body,
            )
        )

    for page_num, page_text in page_texts:
        lines = page_text.split("\n")
        for line in lines:
            is_heading, num, heading_title = _looks_like_pdf_heading(line)
            if is_heading:
                if not sections and current_title is None and not buffer and num is None:
                    doc_heading = heading_title
                    current_page = page_num
                    continue
                _flush_pdf_section()
                current_num = num
                current_title = heading_title
                current_page = page_num
            else:
                if not buffer and current_title is None:
                    current_page = page_num
                buffer.append(line)

    _flush_pdf_section()

    if not sections:
        sections = [
            ExtractedSection(
                section_number=str(idx + 1),
                section_title=f"{fallback_title or 'Document'} (Page {page_num})"[:180],
                page_number=page_num,
                text=text,
            )
            for idx, (page_num, text) in enumerate(page_texts)
        ]
    else:
        sections = [
            ExtractedSection(
                section_number=sec.section_number or str(idx + 1),
                section_title=sec.section_title,
                page_number=sec.page_number,
                text=sec.text,
            )
            for idx, sec in enumerate(sections)
        ]

    return sections, page_count


def _split_long_block(block: str, max_tokens: int) -> list[str]:
    """Split an oversized paragraph into sentences or word slices bounded by max_tokens."""
    if estimate_tokens(block) <= max_tokens:
        return [block.strip()]

    sentences = [s.strip() for s in _SENTENCE_SPLIT_RE.split(block.strip()) if s.strip()]
    units: list[str] = []
    for sentence in sentences:
        if estimate_tokens(sentence) <= max_tokens:
            units.append(sentence)
        else:
            words = sentence.split()
            for idx in range(0, len(words), max_tokens):
                units.append(" ".join(words[idx : idx + max_tokens]))
    return units


def _tail_overlap_units(units: list[str], overlap_tokens: int) -> list[str]:
    if overlap_tokens <= 0 or not units:
        return []
    selected: list[str] = []
    running = 0
    for unit in reversed(units):
        toks = estimate_tokens(unit)
        if selected and running + toks > overlap_tokens:
            break
        selected.append(unit)
        running += toks
        if running >= overlap_tokens:
            break
    selected.reverse()
    return selected


def chunk_sections(
    sections: list[ExtractedSection],
    *,
    target_tokens: int = 200,
    max_tokens: int = 220,
    overlap_tokens: int = 30,
) -> list[ChunkRecord]:
    """
    Create deterministic, section-aware chunks.
    Short sections remain intact; longer sections split near 180-220 tokens
    at paragraph/sentence boundaries with ~30 tokens of tail overlap.
    """
    chunks: list[ChunkRecord] = []
    seen_fingerprints: set[tuple[str | None, str, int | None, str]] = set()

    for sec in sections:
        section_tokens = estimate_tokens(sec.text)
        raw_section_chunks: list[str] = []

        if section_tokens <= max_tokens:
            raw_section_chunks.append(sec.text)
        else:
            paragraphs = [p.strip() for p in re.split(r"\n{2,}", sec.text) if p.strip()]
            units: list[str] = []
            for para in paragraphs:
                units.extend(_split_long_block(para, max_tokens=max_tokens))

            current_units: list[str] = []
            current_tokens = 0
            for unit in units:
                unit_tokens = estimate_tokens(unit)
                if current_units and (current_tokens + unit_tokens > max_tokens or (
                    current_tokens >= target_tokens and current_tokens + unit_tokens > target_tokens
                )):
                    chunk_text = "\n\n".join(current_units).strip()
                    if chunk_text:
                        raw_section_chunks.append(chunk_text)
                    overlap = _tail_overlap_units(current_units, overlap_tokens=overlap_tokens)
                    # Guard against overlap reproducing identical content forever
                    if overlap and sum(estimate_tokens(u) for u in overlap) + unit_tokens > max_tokens:
                        overlap = []
                    current_units = [*overlap, unit]
                    current_tokens = sum(estimate_tokens(u) for u in current_units)
                else:
                    current_units.append(unit)
                    current_tokens += unit_tokens

            if current_units:
                tail_text = "\n\n".join(current_units).strip()
                if tail_text and (not raw_section_chunks or tail_text != raw_section_chunks[-1]):
                    raw_section_chunks.append(tail_text)

        for chunk_text in raw_section_chunks:
            cleaned_chunk = chunk_text.strip()
            if not cleaned_chunk:
                continue
            fingerprint = (sec.section_number, sec.section_title, sec.page_number, cleaned_chunk)
            if fingerprint in seen_fingerprints:
                continue
            seen_fingerprints.add(fingerprint)
            chunks.append(
                ChunkRecord(
                    chunk_index=len(chunks),
                    section_number=sec.section_number,
                    section_title=sec.section_title,
                    page_number=sec.page_number,
                    token_count=max(1, estimate_tokens(cleaned_chunk)),
                    text=cleaned_chunk,
                    checksum_sha256=sha256_hex(cleaned_chunk.encode("utf-8")),
                )
            )

    if not chunks:
        raise IngestionError("EMPTY_EXTRACTED_TEXT", "Document produced zero indexable chunks.")

    return chunks


def extract_and_chunk_document(
    *,
    raw_name: str | None,
    raw_bytes: bytes,
    document_title: str,
    max_upload_bytes: int,
    max_pdf_pages: int,
    max_extracted_chars: int,
    processing_timeout_seconds: float,
    chunk_target_tokens: int = 200,
    chunk_max_tokens: int = 220,
    chunk_overlap_tokens: int = 30,
) -> ProcessedDocumentResult:
    """Validate an uploaded file, extract structured sections, and generate deterministic chunks."""
    safe_name, content_type, digest = validate_upload_bytes(
        raw_name,
        raw_bytes,
        max_upload_bytes=max_upload_bytes,
    )

    page_count: int | None = None
    if content_type == "text/markdown":
        decoded = raw_bytes.decode("utf-8")
        sections = parse_markdown_sections(decoded, fallback_title=document_title)
    else:
        sections, page_count = extract_pdf_sections(
            raw_bytes,
            fallback_title=document_title,
            max_pages=max_pdf_pages,
            max_chars=max_extracted_chars,
            timeout_seconds=processing_timeout_seconds,
        )

    chunks = chunk_sections(
        sections,
        target_tokens=chunk_target_tokens,
        max_tokens=chunk_max_tokens,
        overlap_tokens=chunk_overlap_tokens,
    )

    preview_parts: list[str] = []
    for sec in sections:
        prefix = f"{sec.section_number}. " if sec.section_number else ""
        page_tag = f" (Page {sec.page_number})" if sec.page_number is not None else ""
        preview_parts.append(f"## {prefix}{sec.section_title}{page_tag}\n{sec.text}")
    extracted_preview = "\n\n".join(preview_parts)

    return ProcessedDocumentResult(
        source_filename=safe_name,
        content_type=content_type,
        file_size_bytes=len(raw_bytes),
        checksum_sha256=digest,
        page_count=page_count,
        sections=sections,
        chunks=chunks,
        extracted_preview=extracted_preview,
    )
