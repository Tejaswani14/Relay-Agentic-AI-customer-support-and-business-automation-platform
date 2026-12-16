from __future__ import annotations

import logging
import re
from collections.abc import Callable
from datetime import datetime
from pathlib import Path
from uuid import uuid4

from sqlalchemy import func, select, text
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session, sessionmaker

from backend.app.config import Settings
from backend.app.models.base import format_utc_iso, utc_now
from backend.app.models.knowledge import Document, DocumentChunk, DocumentVersion
from backend.app.rag.ingestion import (
    IngestionError,
    ProcessedDocumentResult,
    extract_and_chunk_document,
    preprocess_text,
    safe_storage_path,
    sha256_hex,
    validate_upload_bytes,
)
from backend.app.rag.retrieval import search_published_knowledge
from backend.app.schemas.knowledge import (
    ALLOWED_DOCUMENT_CATEGORIES,
    DocumentChunkResponse,
    DocumentUploadResponse,
    DocumentVersionPreviewResponse,
    DocumentVersionSummaryResponse,
    KnowledgeCatalogCountsResponse,
    KnowledgeDocumentResponse,
    KnowledgeSearchResponse,
    KnowledgeSearchResultItem,
    PaginatedDocumentsResponse,
)
from backend.app.services.auth_service import AuthenticatedActor
from backend.app.services.security import ApiError

logger = logging.getLogger("relay.knowledge")

_SLUG_RE = re.compile(r"[^a-z0-9]+")


def _slugify_title(title: str) -> str:
    slug = _SLUG_RE.sub("-", title.lower()).strip("-")
    return slug[:36] or "policy"


def _normalize_title(raw_title: str) -> str:
    cleaned = " ".join(preprocess_text(raw_title).split())
    if not cleaned:
        raise ApiError(422, "VALIDATION_ERROR", "Document title is required.")
    if len(cleaned) > 200:
        raise ApiError(422, "VALIDATION_ERROR", "Document title must be 200 characters or fewer.")
    return cleaned


def _normalize_category(raw_category: str) -> str:
    cleaned = raw_category.strip()
    if cleaned not in ALLOWED_DOCUMENT_CATEGORIES:
        allowed = ", ".join(ALLOWED_DOCUMENT_CATEGORIES)
        raise ApiError(422, "VALIDATION_ERROR", f"Invalid category. Choose one of: {allowed}.")
    return cleaned


def _build_section_headings(chunks: list[DocumentChunk]) -> list[str]:
    headings: list[str] = []
    seen: set[str] = set()
    for chunk in chunks:
        label = (
            f"{chunk.section_number}. {chunk.section_title}"
            if chunk.section_number
            else chunk.section_title
        )
        if chunk.page_number is not None:
            label = f"{label} (p.{chunk.page_number})"
        if label not in seen:
            seen.add(label)
            headings.append(label)
    return headings


def _build_preview_text(chunks: list[DocumentChunk], *, max_chars: int = 8000) -> str:
    if not chunks:
        return ""
    blocks: list[str] = []
    last_section: str | None = None
    for chunk in chunks:
        heading = (
            f"## {chunk.section_number}. {chunk.section_title}"
            if chunk.section_number
            else f"## {chunk.section_title}"
        )
        if heading != last_section:
            blocks.append(f"{heading}\n{chunk.text}")
            last_section = heading
        else:
            blocks.append(chunk.text)
    combined = "\n\n".join(blocks)
    if len(combined) <= max_chars:
        return combined
    return f"{combined[:max_chars].rstrip()}..."


def _serialize_version_summary(
    ver: DocumentVersion,
    chunks: list[DocumentChunk],
) -> DocumentVersionSummaryResponse:
    return DocumentVersionSummaryResponse(
        version_id=ver.version_id,
        version_number=ver.version_number,
        source_filename=ver.source_filename,
        content_type=ver.content_type,  # type: ignore[arg-type]
        file_size_bytes=ver.file_size_bytes,
        checksum_sha256=ver.checksum_sha256,
        status=ver.status,  # type: ignore[arg-type]
        error_reason=ver.error_reason,
        chunk_count=ver.chunk_count,
        section_headings=_build_section_headings(chunks),
        preview_text=_build_preview_text(chunks),
        published_at=format_utc_iso(ver.published_at) if ver.published_at else None,
        retired_at=format_utc_iso(ver.retired_at) if ver.retired_at else None,
        created_at=format_utc_iso(ver.created_at),
        updated_at=format_utc_iso(ver.updated_at),
    )


def _serialize_document(
    db: Session,
    doc: Document,
) -> KnowledgeDocumentResponse:
    versions = list(
        db.scalars(
            select(DocumentVersion)
            .where(DocumentVersion.document_id == doc.document_id)
            .order_by(DocumentVersion.version_number.desc())
        )
    )
    version_ids = [v.version_id for v in versions]
    chunks_by_version: dict[str, list[DocumentChunk]] = {vid: [] for vid in version_ids}
    if version_ids:
        all_chunks = list(
            db.scalars(
                select(DocumentChunk)
                .where(DocumentChunk.version_id.in_(version_ids))
                .order_by(DocumentChunk.version_id.asc(), DocumentChunk.chunk_index.asc())
            )
        )
        for chunk in all_chunks:
            chunks_by_version.setdefault(chunk.version_id, []).append(chunk)

    active_ver = next((v.version_number for v in versions if v.status == "ACTIVE"), None)
    latest_ver = versions[0].version_number if versions else 0
    return KnowledgeDocumentResponse(
        document_id=doc.document_id,
        title=doc.title,
        category=doc.category,
        audience=doc.audience,
        active_version=active_ver,
        latest_version=latest_ver,
        data_origin=doc.data_origin,
        created_at=format_utc_iso(doc.created_at),
        updated_at=format_utc_iso(doc.updated_at),
        versions=[
            _serialize_version_summary(v, chunks_by_version.get(v.version_id, []))
            for v in versions
        ],
    )


def _compute_catalog_counts(documents: list[KnowledgeDocumentResponse]) -> KnowledgeCatalogCountsResponse:
    published = sum(1 for d in documents if d.active_version is not None)
    ready = sum(
        1
        for d in documents
        if any(v.status in {"READY", "STAGED", "INDEXING"} for v in d.versions)
    )
    failed = sum(1 for d in documents if any(v.status == "FAILED" for v in d.versions))
    retired = sum(
        1
        for d in documents
        if d.active_version is None and d.versions and d.versions[0].status == "RETIRED"
    )
    return KnowledgeCatalogCountsResponse(
        total_documents=len(documents),
        published_documents=published,
        ready_documents=ready,
        failed_documents=failed,
        retired_documents=retired,
    )


def list_documents(
    db: Session,
    *,
    search: str | None = None,
    status: str | None = None,
    category: str | None = None,
    sort: str = "updated_at",
    order: str = "desc",
    page: int = 1,
    page_size: int = 20,
) -> PaginatedDocumentsResponse:
    """List knowledge documents with full-catalog counts, filtering, sorting, and pagination."""
    all_docs = list(db.scalars(select(Document).order_by(Document.updated_at.desc())))
    serialized_all = [_serialize_document(db, doc) for doc in all_docs]
    counts = _compute_catalog_counts(serialized_all)

    query = (search or "").strip().lower()
    normalized_status = (status or "ALL").strip().upper()
    if normalized_status == "PUBLISHED":
        normalized_status = "ACTIVE"
    normalized_category = (category or "ALL").strip()

    filtered: list[KnowledgeDocumentResponse] = []
    for doc in serialized_all:
        latest = doc.versions[0] if doc.versions else None
        if query:
            matches_query = (
                query in doc.title.lower()
                or query in doc.category.lower()
                or query in doc.document_id.lower()
                or (latest is not None and query in latest.source_filename.lower())
            )
            if not matches_query:
                continue
        if normalized_category and normalized_category.upper() != "ALL":
            if doc.category != normalized_category:
                continue
        if normalized_status != "ALL":
            if normalized_status == "ACTIVE" and doc.active_version is None:
                continue
            elif normalized_status == "READY" and not any(
                v.status in {"READY", "STAGED", "INDEXING"} for v in doc.versions
            ):
                continue
            elif normalized_status == "FAILED" and not any(
                v.status == "FAILED" for v in doc.versions
            ):
                continue
            elif normalized_status == "RETIRED" and not (
                doc.active_version is None and latest is not None and latest.status == "RETIRED"
            ):
                continue
        filtered.append(doc)

    reverse = order.strip().lower() != "asc"
    if sort == "title":
        filtered.sort(key=lambda d: (d.title.lower(), d.document_id), reverse=reverse)
    elif sort == "category":
        filtered.sort(key=lambda d: (d.category.lower(), d.title.lower()), reverse=reverse)
    else:
        filtered.sort(key=lambda d: (d.updated_at, d.document_id), reverse=reverse)

    bounded_size = max(1, min(page_size, 100))
    bounded_page = max(1, page)
    start = (bounded_page - 1) * bounded_size
    paged = filtered[start : start + bounded_size]

    return PaginatedDocumentsResponse(
        items=paged,
        counts=counts,
        total_filtered=len(filtered),
        page=bounded_page,
        page_size=bounded_size,
    )


def get_document_detail(db: Session, document_id: str) -> KnowledgeDocumentResponse:
    doc = db.get(Document, document_id)
    if doc is None:
        raise ApiError(404, "DOCUMENT_NOT_FOUND", "Knowledge document not found.")
    return _serialize_document(db, doc)


def get_version_preview(
    db: Session,
    *,
    document_id: str,
    version_number: int,
) -> DocumentVersionPreviewResponse:
    doc = db.get(Document, document_id)
    if doc is None:
        raise ApiError(404, "DOCUMENT_NOT_FOUND", "Knowledge document not found.")

    ver = db.scalar(
        select(DocumentVersion).where(
            DocumentVersion.document_id == document_id,
            DocumentVersion.version_number == version_number,
        )
    )
    if ver is None:
        raise ApiError(404, "VERSION_NOT_FOUND", f"Document version v{version_number} not found.")

    chunks = list(
        db.scalars(
            select(DocumentChunk)
            .where(DocumentChunk.version_id == ver.version_id)
            .order_by(DocumentChunk.chunk_index.asc())
        )
    )
    return DocumentVersionPreviewResponse(
        document_id=doc.document_id,
        document_title=doc.title,
        category=doc.category,
        version=_serialize_version_summary(ver, chunks),
        chunks=[
            DocumentChunkResponse(
                chunk_id=c.chunk_id,
                chunk_index=c.chunk_index,
                section_number=c.section_number,
                section_title=c.section_title,
                page_number=c.page_number,
                token_count=c.token_count,
                text=c.text,
            )
            for c in chunks
        ],
    )


def _check_duplicate_checksum(db: Session, checksum: str) -> None:
    existing = db.scalar(
        select(DocumentVersion).where(DocumentVersion.checksum_sha256 == checksum)
    )
    if existing is None:
        return
    parent_doc = db.get(Document, existing.document_id)
    doc_label = parent_doc.title if parent_doc else existing.document_id
    if existing.status == "FAILED":
        raise ApiError(
            409,
            "DUPLICATE_CONTENT",
            f"This exact file already failed processing as '{doc_label}' v{existing.version_number}. Use Retry Processing on that version or upload an updated file.",
        )
    raise ApiError(
        409,
        "DUPLICATE_CONTENT",
        f"Identical file content already exists in '{doc_label}' v{existing.version_number} ({existing.status}).",
    )


def _resolve_relative_storage_path(settings: Settings, stored_path_str: str) -> Path:
    candidate = Path(stored_path_str)
    if not candidate.is_absolute():
        candidate = (Path.cwd() / candidate).resolve()
    else:
        candidate = candidate.resolve()

    upload_root = settings.upload_dir.resolve()
    policies_root = (Path.cwd() / "data" / "policies").resolve()
    if candidate.is_relative_to(upload_root) or candidate.is_relative_to(policies_root):
        return candidate
    raise ApiError(500, "INVALID_STORAGE_PATH", "Stored document path is invalid.")


def upload_and_process_document(
    read_db: Session,
    write_session_factory: sessionmaker[Session],
    actor: AuthenticatedActor,
    settings: Settings,
    *,
    raw_filename: str | None,
    raw_bytes: bytes,
    title: str,
    category: str,
    existing_document_id: str | None = None,
    clock: Callable[[], datetime] = utc_now,
    request_id: str = "req-unknown",
) -> DocumentUploadResponse:
    """
    Validate, stage to upload_dir, parse/chunk outside DB write locks, then persist
    READY or FAILED document version atomically in SQLite.
    """
    clean_title = _normalize_title(title)
    clean_category = _normalize_category(category)
    target_doc_id = (existing_document_id or "").strip() or None

    try:
        safe_name, content_type, checksum = validate_upload_bytes(
            raw_filename,
            raw_bytes,
            max_upload_bytes=settings.kb_max_upload_bytes,
        )
    except IngestionError as exc:
        raise ApiError(exc.status_code, exc.code, exc.message) from exc

    # Fast pre-checks using read session before writing file to disk
    if target_doc_id is not None:
        existing_doc = read_db.get(Document, target_doc_id)
        if existing_doc is None:
            raise ApiError(404, "DOCUMENT_NOT_FOUND", "Target document for new version was not found.")
    _check_duplicate_checksum(read_db, checksum)

    ext = Path(safe_name).suffix.lower()
    storage_name = f"ver-{uuid4().hex[:16]}{ext}"
    staged_file = safe_storage_path(settings.upload_dir, storage_name)
    try:
        relative_stored_path = staged_file.relative_to(Path.cwd().resolve()).as_posix()
    except ValueError:
        relative_stored_path = str(staged_file)

    staged_file.write_bytes(raw_bytes)

    processed: ProcessedDocumentResult | None = None
    failure_reason: str | None = None
    try:
        processed = extract_and_chunk_document(
            raw_name=safe_name,
            raw_bytes=raw_bytes,
            document_title=clean_title,
            max_upload_bytes=settings.kb_max_upload_bytes,
            max_pdf_pages=settings.kb_max_pdf_pages,
            max_extracted_chars=settings.kb_max_extracted_chars,
            processing_timeout_seconds=settings.kb_processing_timeout_seconds,
            chunk_target_tokens=200,
            chunk_max_tokens=settings.kb_chunk_max_tokens,
            chunk_overlap_tokens=settings.kb_chunk_overlap_tokens,
        )
    except IngestionError as exc:
        failure_reason = exc.message
        logger.info(
            "Knowledge upload failed extraction request_id=%s code=%s",
            request_id,
            exc.code,
        )
    except Exception as exc:
        failure_reason = "Unexpected document parsing failure."
        logger.warning(
            "Knowledge upload unexpected extraction error request_id=%s exc_type=%s",
            request_id,
            type(exc).__name__,
        )

    now = clock()
    write_db: Session = write_session_factory()
    try:
        _check_duplicate_checksum(write_db, checksum)

        if target_doc_id is not None:
            doc = write_db.get(Document, target_doc_id)
            if doc is None:
                raise ApiError(404, "DOCUMENT_NOT_FOUND", "Target document for new version was not found.")
            doc.updated_at = now
        else:
            doc_id = f"doc-{_slugify_title(clean_title)}-{uuid4().hex[:6]}"
            doc = Document(
                document_id=doc_id,
                title=clean_title,
                category=clean_category,
                audience="customers",
                created_by=actor.actor_id,
                data_origin="live",
                seed_batch_id=None,
                created_at=now,
                updated_at=now,
            )
            write_db.add(doc)
            write_db.flush()

        current_max = write_db.scalar(
            select(func.coalesce(func.max(DocumentVersion.version_number), 0)).where(
                DocumentVersion.document_id == doc.document_id
            )
        )
        next_version_num = int(current_max or 0) + 1
        version_id = f"{doc.document_id}-v{next_version_num}-{uuid4().hex[:4]}"

        if processed is not None:
            version_row = DocumentVersion(
                version_id=version_id,
                document_id=doc.document_id,
                version_number=next_version_num,
                source_filename=safe_name,
                stored_path=relative_stored_path,
                content_type=content_type,
                file_size_bytes=len(raw_bytes),
                checksum_sha256=checksum,
                status="READY",
                error_reason=None,
                chunk_count=len(processed.chunks),
                published_at=None,
                retired_at=None,
                created_at=now,
                updated_at=now,
            )
            write_db.add(version_row)
            write_db.flush()

            for chunk in processed.chunks:
                write_db.add(
                    DocumentChunk(
                        chunk_id=f"{version_id}-c{chunk.chunk_index + 1}",
                        version_id=version_id,
                        document_id=doc.document_id,
                        chunk_index=chunk.chunk_index,
                        section_number=chunk.section_number,
                        section_title=chunk.section_title,
                        page_number=chunk.page_number,
                        token_count=chunk.token_count,
                        text=chunk.text,
                        checksum_sha256=chunk.checksum_sha256,
                        created_at=now,
                    )
                )
        else:
            version_row = DocumentVersion(
                version_id=version_id,
                document_id=doc.document_id,
                version_number=next_version_num,
                source_filename=safe_name,
                stored_path=relative_stored_path,
                content_type=content_type,
                file_size_bytes=len(raw_bytes),
                checksum_sha256=checksum,
                status="FAILED",
                error_reason=failure_reason or "Document processing failed.",
                chunk_count=0,
                published_at=None,
                retired_at=None,
                created_at=now,
                updated_at=now,
            )
            write_db.add(version_row)

        write_db.commit()
        response_doc = _serialize_document(write_db, doc)
        return DocumentUploadResponse(
            document=response_doc,
            created_version_number=next_version_num,
        )
    except ApiError:
        write_db.rollback()
        staged_file.unlink(missing_ok=True)
        raise
    except IntegrityError as exc:
        write_db.rollback()
        staged_file.unlink(missing_ok=True)
        raise ApiError(
            409,
            "DUPLICATE_CONTENT",
            "Identical document content or version number already exists.",
        ) from exc
    except SQLAlchemyError as exc:
        write_db.rollback()
        staged_file.unlink(missing_ok=True)
        logger.warning(
            "Knowledge upload DB write failed request_id=%s exc_type=%s",
            request_id,
            type(exc).__name__,
        )
        raise ApiError(
            503,
            "SERVICE_UNAVAILABLE",
            "Database operation failed while saving document. Please retry shortly.",
            retryable=True,
        ) from exc
    except Exception:
        write_db.rollback()
        staged_file.unlink(missing_ok=True)
        raise
    finally:
        write_db.close()


def retry_failed_version(
    read_db: Session,
    write_session_factory: sessionmaker[Session],
    settings: Settings,
    *,
    document_id: str,
    version_number: int,
    clock: Callable[[], datetime] = utc_now,
    request_id: str = "req-unknown",
) -> KnowledgeDocumentResponse:
    """Re-attempt extraction and chunking on a FAILED version without duplicating the version row."""
    doc = read_db.get(Document, document_id)
    if doc is None:
        raise ApiError(404, "DOCUMENT_NOT_FOUND", "Knowledge document not found.")

    ver = read_db.scalar(
        select(DocumentVersion).where(
            DocumentVersion.document_id == document_id,
            DocumentVersion.version_number == version_number,
        )
    )
    if ver is None:
        raise ApiError(404, "VERSION_NOT_FOUND", f"Document version v{version_number} not found.")
    if ver.status != "FAILED":
        raise ApiError(
            409,
            "INVALID_VERSION_STATE",
            f"Only FAILED versions can be retried (current status: {ver.status}).",
        )

    stored_path = _resolve_relative_storage_path(settings, ver.stored_path)
    if not stored_path.is_file():
        raise ApiError(
            404,
            "STAGED_FILE_MISSING",
            "Original uploaded file is no longer available on disk. Please upload a new file.",
        )
    raw_bytes = stored_path.read_bytes()

    processed: ProcessedDocumentResult | None = None
    failure_reason: str | None = None
    try:
        processed = extract_and_chunk_document(
            raw_name=ver.source_filename,
            raw_bytes=raw_bytes,
            document_title=doc.title,
            max_upload_bytes=settings.kb_max_upload_bytes,
            max_pdf_pages=settings.kb_max_pdf_pages,
            max_extracted_chars=settings.kb_max_extracted_chars,
            processing_timeout_seconds=settings.kb_processing_timeout_seconds,
            chunk_target_tokens=200,
            chunk_max_tokens=settings.kb_chunk_max_tokens,
            chunk_overlap_tokens=settings.kb_chunk_overlap_tokens,
        )
    except IngestionError as exc:
        failure_reason = exc.message

    now = clock()
    write_db: Session = write_session_factory()
    try:
        target_doc = write_db.get(Document, document_id)
        target_ver = write_db.scalar(
            select(DocumentVersion).where(
                DocumentVersion.document_id == document_id,
                DocumentVersion.version_number == version_number,
            )
        )
        if target_doc is None or target_ver is None:
            raise ApiError(404, "VERSION_NOT_FOUND", "Document version not found.")
        if target_ver.status != "FAILED":
            raise ApiError(
                409,
                "INVALID_VERSION_STATE",
                f"Version v{version_number} is no longer FAILED ({target_ver.status}).",
            )

        existing_chunks = list(
            write_db.scalars(
                select(DocumentChunk).where(DocumentChunk.version_id == target_ver.version_id)
            )
        )
        for chunk in existing_chunks:
            write_db.delete(chunk)
        write_db.flush()

        if processed is not None:
            target_ver.status = "READY"
            target_ver.error_reason = None
            target_ver.chunk_count = len(processed.chunks)
            target_ver.updated_at = now
            target_doc.updated_at = now
            for chunk in processed.chunks:
                write_db.add(
                    DocumentChunk(
                        chunk_id=f"{target_ver.version_id}-c{chunk.chunk_index + 1}",
                        version_id=target_ver.version_id,
                        document_id=target_doc.document_id,
                        chunk_index=chunk.chunk_index,
                        section_number=chunk.section_number,
                        section_title=chunk.section_title,
                        page_number=chunk.page_number,
                        token_count=chunk.token_count,
                        text=chunk.text,
                        checksum_sha256=chunk.checksum_sha256,
                        created_at=now,
                    )
                )
        else:
            target_ver.status = "FAILED"
            target_ver.error_reason = failure_reason or "Document processing failed."
            target_ver.chunk_count = 0
            target_ver.updated_at = now

        write_db.commit()
        return _serialize_document(write_db, target_doc)
    except ApiError:
        write_db.rollback()
        raise
    except SQLAlchemyError as exc:
        write_db.rollback()
        logger.warning(
            "Knowledge retry DB error request_id=%s exc_type=%s",
            request_id,
            type(exc).__name__,
        )
        raise ApiError(503, "SERVICE_UNAVAILABLE", "Database operation failed. Please retry shortly.", retryable=True) from exc
    finally:
        write_db.close()


def publish_document_version(
    db: Session,
    *,
    document_id: str,
    version_number: int,
    expected_active_version: int | None,
    clock: Callable[[], datetime] = utc_now,
) -> KnowledgeDocumentResponse:
    """
    Atomically promote a READY version to ACTIVE, retiring any prior ACTIVE version
    and replacing this document's rows in document_chunks_fts inside one transaction.
    """
    doc = db.get(Document, document_id)
    if doc is None:
        raise ApiError(404, "DOCUMENT_NOT_FOUND", "Knowledge document not found.")

    target = db.scalar(
        select(DocumentVersion).where(
            DocumentVersion.document_id == document_id,
            DocumentVersion.version_number == version_number,
        )
    )
    if target is None:
        raise ApiError(404, "VERSION_NOT_FOUND", f"Document version v{version_number} not found.")

    current_active = db.scalar(
        select(DocumentVersion).where(
            DocumentVersion.document_id == document_id,
            DocumentVersion.status == "ACTIVE",
        )
    )
    current_active_num = current_active.version_number if current_active else None
    if current_active_num != expected_active_version:
        raise ApiError(
            409,
            "STALE_ACTIVE_VERSION",
            f"Active version changed to v{current_active_num if current_active_num is not None else 'none'}. Refresh before publishing.",
        )

    if target.status != "READY":
        raise ApiError(
            422,
            "VERSION_NOT_READY",
            f"Only READY versions can be published (current status: {target.status}).",
        )

    chunks = list(
        db.scalars(
            select(DocumentChunk)
            .where(DocumentChunk.version_id == target.version_id)
            .order_by(DocumentChunk.chunk_index.asc())
        )
    )
    if not chunks:
        raise ApiError(422, "NO_INDEXABLE_CHUNKS", "This version has zero extracted chunks to index.")

    now = clock()

    # Clear all existing FTS5 index entries for this logical document before inserting the new active set.
    db.execute(
        text("DELETE FROM document_chunks_fts WHERE document_id = :doc_id"),
        {"doc_id": document_id},
    )

    if current_active is not None:
        current_active.status = "RETIRED"
        current_active.retired_at = now
        current_active.updated_at = now

    target.status = "ACTIVE"
    target.published_at = now
    target.retired_at = None
    target.updated_at = now
    doc.updated_at = now
    db.flush()

    for chunk in chunks:
        db.execute(
            text(
                """
                INSERT INTO document_chunks_fts (
                    chunk_id, document_id, version_id, doc_title, section_title, body
                ) VALUES (
                    :chunk_id, :document_id, :version_id, :doc_title, :section_title, :body
                )
                """
            ),
            {
                "chunk_id": chunk.chunk_id,
                "document_id": document_id,
                "version_id": target.version_id,
                "doc_title": doc.title,
                "section_title": chunk.section_title,
                "body": chunk.text,
            },
        )

    return _serialize_document(db, doc)


def retire_document_version(
    db: Session,
    *,
    document_id: str,
    version_number: int,
    clock: Callable[[], datetime] = utc_now,
) -> KnowledgeDocumentResponse:
    """Retire an ACTIVE document version and remove its chunks from SQLite FTS5."""
    doc = db.get(Document, document_id)
    if doc is None:
        raise ApiError(404, "DOCUMENT_NOT_FOUND", "Knowledge document not found.")

    target = db.scalar(
        select(DocumentVersion).where(
            DocumentVersion.document_id == document_id,
            DocumentVersion.version_number == version_number,
        )
    )
    if target is None:
        raise ApiError(404, "VERSION_NOT_FOUND", f"Document version v{version_number} not found.")

    if target.status != "ACTIVE":
        raise ApiError(
            409,
            "VERSION_NOT_ACTIVE",
            f"Only the currently active version can be retired (current status: {target.status}).",
        )

    now = clock()
    db.execute(
        text("DELETE FROM document_chunks_fts WHERE version_id = :version_id OR document_id = :doc_id"),
        {"version_id": target.version_id, "doc_id": document_id},
    )
    target.status = "RETIRED"
    target.retired_at = now
    target.updated_at = now
    doc.updated_at = now
    db.flush()

    return _serialize_document(db, doc)


def run_admin_knowledge_search(
    db: Session,
    *,
    query: str,
    category: str | None = None,
    limit: int = 5,
) -> KnowledgeSearchResponse:
    """Execute reusable FTS5 retrieval over ACTIVE documents for admin verification."""
    matches = search_published_knowledge(
        db,
        query=query,
        category=category,
        limit=limit,
    )
    return KnowledgeSearchResponse(
        query=query.strip(),
        category=category.strip() if category and category.strip() != "ALL" else None,
        retrieval_engine="sqlite_fts5_bm25",
        total=len(matches),
        results=[
            KnowledgeSearchResultItem(
                chunk_id=m.chunk_id,
                document_id=m.document_id,
                version_id=m.version_id,
                version_number=m.version_number,
                document_title=m.document_title,
                category=m.category,
                section_number=m.section_number,
                section_title=m.section_title,
                page_number=m.page_number,
                chunk_index=m.chunk_index,
                excerpt=m.excerpt,
                bm25_score=round(m.bm25_score, 4),
            )
            for m in matches
        ],
    )
