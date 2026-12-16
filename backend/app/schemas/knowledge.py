from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

ALLOWED_DOCUMENT_CATEGORIES = (
    "Delivery",
    "Returns & Refunds",
    "Payments & Billing",
    "Orders & Warranty",
    "General",
)

DocumentCategory = Literal[
    "Delivery",
    "Returns & Refunds",
    "Payments & Billing",
    "Orders & Warranty",
    "General",
]

DbDocumentVersionStatus = Literal[
    "STAGED",
    "INDEXING",
    "READY",
    "ACTIVE",
    "FAILED",
    "RETIRED",
]


class DocumentChunkResponse(BaseModel):
    """Persisted, ordered chunk belonging to a document version."""

    model_config = ConfigDict(extra="forbid")

    chunk_id: str
    chunk_index: int
    section_number: str | None
    section_title: str
    page_number: int | None
    token_count: int
    text: str


class DocumentVersionSummaryResponse(BaseModel):
    """Metadata and preview summary for a single document version."""

    model_config = ConfigDict(extra="forbid")

    version_id: str
    version_number: int
    source_filename: str
    content_type: Literal["text/markdown", "application/pdf"]
    file_size_bytes: int
    checksum_sha256: str
    status: DbDocumentVersionStatus
    error_reason: str | None
    chunk_count: int
    section_headings: list[str]
    preview_text: str
    published_at: str | None
    retired_at: str | None
    created_at: str
    updated_at: str


class DocumentVersionPreviewResponse(BaseModel):
    """Full extracted text, headings, and ordered chunks for a document version."""

    model_config = ConfigDict(extra="forbid")

    document_id: str
    document_title: str
    category: str
    version: DocumentVersionSummaryResponse
    chunks: list[DocumentChunkResponse]


class KnowledgeDocumentResponse(BaseModel):
    """Logical knowledge document with descending version history."""

    model_config = ConfigDict(extra="forbid")

    document_id: str
    title: str
    category: str
    audience: str
    active_version: int | None
    latest_version: int
    data_origin: str
    created_at: str
    updated_at: str
    versions: list[DocumentVersionSummaryResponse]


class KnowledgeCatalogCountsResponse(BaseModel):
    """Aggregate counts across the entire knowledge catalog for KPI cards."""

    model_config = ConfigDict(extra="forbid")

    total_documents: int
    published_documents: int
    ready_documents: int
    failed_documents: int
    retired_documents: int


class PaginatedDocumentsResponse(BaseModel):
    """Filtered, sorted, paginated knowledge documents list."""

    model_config = ConfigDict(extra="forbid")

    items: list[KnowledgeDocumentResponse]
    counts: KnowledgeCatalogCountsResponse
    total_filtered: int
    page: int
    page_size: int


class DocumentUploadResponse(BaseModel):
    """Response after multipart document upload and processing attempt."""

    model_config = ConfigDict(extra="forbid")

    document: KnowledgeDocumentResponse
    created_version_number: int


class PublishVersionRequest(BaseModel):
    """Request body for atomic version publication with optimistic concurrency guard."""

    model_config = ConfigDict(extra="forbid")

    expected_active_version: int | None = Field(default=None, ge=1)


class RetireVersionRequest(BaseModel):
    """Request body for retiring an active document version."""

    model_config = ConfigDict(extra="forbid")

    version: int = Field(..., ge=1)


class KnowledgeSearchResultItem(BaseModel):
    """Structured citation evidence returned from active FTS5 knowledge retrieval."""

    model_config = ConfigDict(extra="forbid")

    chunk_id: str
    document_id: str
    version_id: str
    version_number: int
    document_title: str
    category: str
    section_number: str | None
    section_title: str
    page_number: int | None
    chunk_index: int
    excerpt: str
    bm25_score: float


class KnowledgeSearchResponse(BaseModel):
    """Full-text knowledge retrieval output with active-only citation records."""

    model_config = ConfigDict(extra="forbid")

    query: str
    category: str | None
    retrieval_engine: Literal["sqlite_fts5_bm25"]
    total: int
    results: list[KnowledgeSearchResultItem]
