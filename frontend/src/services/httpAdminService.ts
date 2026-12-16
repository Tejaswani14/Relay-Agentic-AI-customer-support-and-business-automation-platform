import type {
  AdminService,
  AnalyticsFilters,
  AnalyticsReport,
  DocumentCategory,
  DocumentVersionPreviewData,
  DocumentVersionRecord,
  DocumentVersionStatus,
  KnowledgeDocumentRecord,
  KnowledgeSearchData,
  UploadDocumentInput,
} from "./adminService";
import type {
  DbDocumentVersionStatusDto,
  DocumentUploadDto,
  DocumentVersionPreviewDto,
  DocumentVersionSummaryDto,
  KnowledgeDocumentDto,
  KnowledgeSearchDto,
  PaginatedDocumentsDto,
} from "./apiContracts";
import { HttpApiError, relayHttpClient, type RelayHttpClient } from "./httpClient";

function mapVersionStatus(status: DbDocumentVersionStatusDto): DocumentVersionStatus {
  if (status === "ACTIVE") return "PUBLISHED";
  if (status === "INDEXING") return "PROCESSING";
  return status;
}

function mapVersionDto(dto: DocumentVersionSummaryDto): DocumentVersionRecord {
  return {
    version: dto.version_number,
    status: mapVersionStatus(dto.status),
    file_name: dto.source_filename,
    file_size_bytes: dto.file_size_bytes,
    file_type: dto.content_type === "application/pdf" ? "pdf" : "md",
    checksum: dto.checksum_sha256,
    section_headings: dto.section_headings,
    extracted_preview: dto.preview_text,
    simulated_chunk_count: dto.chunk_count,
    error_message: dto.error_reason,
    created_at: dto.created_at,
    published_at: dto.published_at,
  };
}

function mapDocumentDto(dto: KnowledgeDocumentDto): KnowledgeDocumentRecord {
  return {
    id: dto.document_id,
    title: dto.title,
    category: dto.category as DocumentCategory,
    active_version: dto.active_version,
    latest_version: dto.latest_version,
    updated_at: dto.updated_at,
    versions: dto.versions.map(mapVersionDto),
  };
}

export class HttpAdminService implements AdminService {
  readonly isPrototypeMode = false;

  constructor(private readonly client: RelayHttpClient) {}

  async listDocuments(): Promise<KnowledgeDocumentRecord[]> {
    const response = await this.client.request<PaginatedDocumentsDto>(
      "/documents?page=1&page_size=100"
    );
    return response.items.map(mapDocumentDto);
  }

  async uploadDocument(
    input: UploadDocumentInput
  ): Promise<{ document: KnowledgeDocumentRecord; version: DocumentVersionRecord }> {
    if (!input.file) {
      throw new HttpApiError(
        422,
        "VALIDATION_ERROR",
        "Please select a Markdown (.md) or PDF (.pdf) file to upload."
      );
    }

    const formData = new FormData();
    formData.append("file", input.file, input.file_name);
    formData.append("title", input.title.trim());
    formData.append("category", input.category);
    if (input.existing_document_id) {
      formData.append("existing_document_id", input.existing_document_id);
    }

    const response = await this.client.request<DocumentUploadDto>("/documents", {
      method: "POST",
      body: formData,
      timeoutMs: 30000,
    });

    const mappedDoc = mapDocumentDto(response.document);
    const createdVersion =
      mappedDoc.versions.find((v) => v.version === response.created_version_number) ??
      mappedDoc.versions[0];
    return { document: mappedDoc, version: createdVersion };
  }

  async retryFailedVersion(docId: string, version: number): Promise<KnowledgeDocumentRecord> {
    const dto = await this.client.request<KnowledgeDocumentDto>(
      `/documents/${encodeURIComponent(docId)}/versions/${version}/retry`,
      { method: "POST", body: {}, timeoutMs: 30000 }
    );
    return mapDocumentDto(dto);
  }

  async publishVersion(
    docId: string,
    version: number,
    expectedActiveVersion: number | null
  ): Promise<KnowledgeDocumentRecord> {
    const dto = await this.client.request<KnowledgeDocumentDto>(
      `/documents/${encodeURIComponent(docId)}/versions/${version}/publish`,
      {
        method: "POST",
        body: { expected_active_version: expectedActiveVersion },
      }
    );
    return mapDocumentDto(dto);
  }

  async retireVersion(docId: string, version: number): Promise<KnowledgeDocumentRecord> {
    const dto = await this.client.request<KnowledgeDocumentDto>(
      `/documents/${encodeURIComponent(docId)}/retire`,
      {
        method: "POST",
        body: { version },
      }
    );
    return mapDocumentDto(dto);
  }

  async getVersionPreview(docId: string, version: number): Promise<DocumentVersionPreviewData> {
    const dto = await this.client.request<DocumentVersionPreviewDto>(
      `/documents/${encodeURIComponent(docId)}/versions/${version}`
    );
    return {
      document_id: dto.document_id,
      document_title: dto.document_title,
      category: dto.category,
      version: mapVersionDto(dto.version),
      chunks: dto.chunks,
    };
  }

  async searchKnowledge(
    query: string,
    category = "ALL",
    limit = 6
  ): Promise<KnowledgeSearchData> {
    const params = new URLSearchParams();
    params.set("q", query);
    if (category && category !== "ALL") {
      params.set("category", category);
    }
    params.set("limit", String(limit));
    return this.client.request<KnowledgeSearchDto>(`/documents/search?${params.toString()}`);
  }

  async getAnalytics(_filters: AnalyticsFilters): Promise<AnalyticsReport> {
    throw new HttpApiError(
      501,
      "NOT_IMPLEMENTED_YET",
      "Live analytics reporting connects in Milestone 15."
    );
  }
}

export const httpAdminService = new HttpAdminService(relayHttpClient);
