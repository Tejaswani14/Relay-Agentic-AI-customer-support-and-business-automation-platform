from __future__ import annotations

from collections.abc import Callable
from datetime import datetime

from fastapi import APIRouter, Depends, File, Form, Query, Request, UploadFile, status
from sqlalchemy.orm import Session, sessionmaker

from backend.app.api.deps import (
    commit_db_session,
    get_clock,
    get_db,
    get_request_id,
    get_settings,
    get_write_db,
    get_write_session_factory,
    require_admin,
    require_csrf,
    require_read_csrf,
)
from backend.app.config import Settings
from backend.app.schemas.knowledge import (
    DocumentUploadResponse,
    DocumentVersionPreviewResponse,
    KnowledgeDocumentResponse,
    KnowledgeSearchResponse,
    PaginatedDocumentsResponse,
    PublishVersionRequest,
    RetireVersionRequest,
)
from backend.app.services.auth_service import AuthenticatedActor
from backend.app.services.authorization import ensure_role
from backend.app.services.knowledge_service import (
    get_document_detail,
    get_version_preview,
    list_documents,
    publish_document_version,
    retire_document_version,
    retry_failed_version,
    run_admin_knowledge_search,
    upload_and_process_document,
)
from backend.app.services.security import ApiError

router = APIRouter(prefix="/api/v1", tags=["knowledge"])


def require_admin_csrf(
    actor: AuthenticatedActor = Depends(require_csrf),
) -> AuthenticatedActor:
    """Enforce admin role and Origin + X-CSRF-Token inside an immediate-write transaction."""
    ensure_role(actor, ("admin",))
    return actor


def require_admin_read_csrf(
    actor: AuthenticatedActor = Depends(require_read_csrf),
) -> AuthenticatedActor:
    """Enforce admin role and Origin + X-CSRF-Token without holding a write lock during file parsing."""
    ensure_role(actor, ("admin",))
    return actor


async def _read_bounded_upload(upload: UploadFile, max_bytes: int) -> bytes:
    """Read upload stream safely up to max_bytes + 1 without buffering oversized payloads."""
    chunks: list[bytes] = []
    total = 0
    chunk_size = 64 * 1024
    try:
        while True:
            piece = await upload.read(chunk_size)
            if not piece:
                break
            total += len(piece)
            if total > max_bytes:
                max_mb = max_bytes / (1024 * 1024)
                raise ApiError(
                    413,
                    "FILE_TOO_LARGE",
                    f"File exceeds the maximum allowed upload size of {max_mb:.0f} MB.",
                )
            chunks.append(piece)
    finally:
        await upload.close()
    return b"".join(chunks)


@router.get("/documents", response_model=PaginatedDocumentsResponse)
def list_knowledge_documents(
    search: str | None = Query(default=None),
    status_filter: str | None = Query(default="ALL", alias="status"),
    category: str | None = Query(default="ALL"),
    sort: str = Query(default="updated_at"),
    order: str = Query(default="desc"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    _actor: AuthenticatedActor = Depends(require_admin),
    db: Session = Depends(get_db),
) -> PaginatedDocumentsResponse:
    """Return paginated knowledge catalog with aggregate counts for administrators."""
    return list_documents(
        db,
        search=search,
        status=status_filter,
        category=category,
        sort=sort,
        order=order,
        page=page,
        page_size=page_size,
    )


@router.get("/documents/search", response_model=KnowledgeSearchResponse)
def search_knowledge_documents(
    q: str = Query(default="", min_length=0, max_length=300),
    category: str | None = Query(default=None),
    limit: int = Query(default=5, ge=1, le=20),
    _actor: AuthenticatedActor = Depends(require_admin),
    db: Session = Depends(get_db),
) -> KnowledgeSearchResponse:
    """Test BM25 SQLite FTS5 retrieval strictly over currently ACTIVE published versions."""
    return run_admin_knowledge_search(db, query=q, category=category, limit=limit)


@router.get("/documents/{document_id}", response_model=KnowledgeDocumentResponse)
def get_knowledge_document(
    document_id: str,
    _actor: AuthenticatedActor = Depends(require_admin),
    db: Session = Depends(get_db),
) -> KnowledgeDocumentResponse:
    """Return a single knowledge document and all its versions."""
    return get_document_detail(db, document_id)


@router.get(
    "/documents/{document_id}/versions/{version_number}",
    response_model=DocumentVersionPreviewResponse,
)
def get_knowledge_version_preview(
    document_id: str,
    version_number: int,
    _actor: AuthenticatedActor = Depends(require_admin),
    db: Session = Depends(get_db),
) -> DocumentVersionPreviewResponse:
    """Return extracted text preview and ordered chunks for a document version."""
    return get_version_preview(
        db,
        document_id=document_id,
        version_number=version_number,
    )


@router.post(
    "/documents",
    response_model=DocumentUploadResponse,
    status_code=status.HTTP_201_CREATED,
)
async def upload_knowledge_document(
    request: Request,
    file: UploadFile = File(...),
    title: str = Form(...),
    category: str = Form(...),
    existing_document_id: str | None = Form(default=None),
    actor: AuthenticatedActor = Depends(require_admin_read_csrf),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
    clock: Callable[[], datetime] = Depends(get_clock),
    request_id: str = Depends(get_request_id),
) -> DocumentUploadResponse:
    """Upload, validate, extract, and chunk a Markdown or searchable PDF policy document."""
    raw_bytes = await _read_bounded_upload(file, settings.kb_max_upload_bytes)
    write_factory: sessionmaker[Session] = get_write_session_factory(request)
    return upload_and_process_document(
        db,
        write_factory,
        actor,
        settings,
        raw_filename=file.filename,
        raw_bytes=raw_bytes,
        title=title,
        category=category,
        existing_document_id=existing_document_id,
        clock=clock,
        request_id=request_id,
    )


@router.post(
    "/documents/{document_id}/versions/{version_number}/retry",
    response_model=KnowledgeDocumentResponse,
)
def retry_knowledge_version(
    request: Request,
    document_id: str,
    version_number: int,
    _actor: AuthenticatedActor = Depends(require_admin_read_csrf),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
    clock: Callable[[], datetime] = Depends(get_clock),
    request_id: str = Depends(get_request_id),
) -> KnowledgeDocumentResponse:
    """Retry extraction and chunking for a FAILED version without duplicating the version record."""
    write_factory: sessionmaker[Session] = get_write_session_factory(request)
    return retry_failed_version(
        db,
        write_factory,
        settings,
        document_id=document_id,
        version_number=version_number,
        clock=clock,
        request_id=request_id,
    )


@router.post(
    "/documents/{document_id}/versions/{version_number}/publish",
    response_model=KnowledgeDocumentResponse,
)
def publish_knowledge_version(
    document_id: str,
    version_number: int,
    payload: PublishVersionRequest,
    _actor: AuthenticatedActor = Depends(require_admin_csrf),
    db: Session = Depends(get_write_db),
    clock: Callable[[], datetime] = Depends(get_clock),
    request_id: str = Depends(get_request_id),
) -> KnowledgeDocumentResponse:
    """Atomically promote a READY version to ACTIVE and update SQLite FTS5."""
    doc = publish_document_version(
        db,
        document_id=document_id,
        version_number=version_number,
        expected_active_version=payload.expected_active_version,
        clock=clock,
    )
    commit_db_session(db, request_id=request_id)
    return doc


@router.post(
    "/documents/{document_id}/retire",
    response_model=KnowledgeDocumentResponse,
)
def retire_knowledge_version(
    document_id: str,
    payload: RetireVersionRequest,
    _actor: AuthenticatedActor = Depends(require_admin_csrf),
    db: Session = Depends(get_write_db),
    clock: Callable[[], datetime] = Depends(get_clock),
    request_id: str = Depends(get_request_id),
) -> KnowledgeDocumentResponse:
    """Retire the currently ACTIVE document version and remove it from FTS5 search."""
    doc = retire_document_version(
        db,
        document_id=document_id,
        version_number=payload.version,
        clock=clock,
    )
    commit_db_session(db, request_id=request_id)
    return doc
