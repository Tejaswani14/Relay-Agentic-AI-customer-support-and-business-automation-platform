export type DocumentCategory =
  | "Delivery"
  | "Returns & Refunds"
  | "Payments & Billing"
  | "Orders & Warranty"
  | "General";

export type DocumentVersionStatus =
  | "PUBLISHED"
  | "READY"
  | "PROCESSING"
  | "STAGED"
  | "FAILED"
  | "RETIRED";

export interface DocumentChunkItem {
  chunk_id: string;
  chunk_index: number;
  section_number: string | null;
  section_title: string;
  page_number: number | null;
  token_count: number;
  text: string;
}

export interface DocumentVersionRecord {
  version: number;
  status: DocumentVersionStatus;
  file_name: string;
  file_size_bytes: number;
  file_type: "md" | "pdf";
  checksum: string;
  section_headings: string[];
  extracted_preview: string;
  simulated_chunk_count: number;
  error_message: string | null;
  created_at: string;
  published_at: string | null;
}

export interface DocumentVersionPreviewData {
  document_id: string;
  document_title: string;
  category: string;
  version: DocumentVersionRecord;
  chunks: DocumentChunkItem[];
}

export interface KnowledgeSearchHit {
  chunk_id: string;
  document_id: string;
  version_id: string;
  version_number: number;
  document_title: string;
  category: string;
  section_number: string | null;
  section_title: string;
  page_number: number | null;
  chunk_index: number;
  excerpt: string;
  bm25_score: number;
}

export interface KnowledgeSearchData {
  query: string;
  category: string | null;
  retrieval_engine: "sqlite_fts5_bm25";
  total: number;
  results: KnowledgeSearchHit[];
}

export interface KnowledgeDocumentRecord {
  id: string;
  title: string;
  category: DocumentCategory;
  active_version: number | null;
  latest_version: number;
  updated_at: string;
  versions: DocumentVersionRecord[];
}

export interface UploadDocumentInput {
  file?: File;
  file_name: string;
  file_size_bytes: number;
  content_text: string;
  title: string;
  category: DocumentCategory;
  existing_document_id?: string | null;
}

export interface AnalyticsFilters {
  from: string;
  to: string;
  mode: "all" | "lite" | "local_ai";
  origin: "all" | "seed" | "live";
}

export interface DailyAnalyticsPoint {
  date: string;
  label: string;
  total: number;
  ai_resolved: number;
  human_assisted: number;
  unresolved: number;
  avg_ms: number | null;
  p95_ms: number | null;
}

export interface LabelCountPoint {
  label: string;
  count: number;
}

export interface AnalyticsReport {
  total_conversations: number;
  self_service_solved_count: number;
  self_service_rate: number | null;
  escalated_count: number;
  escalation_rate: number | null;
  helpful_count: number;
  not_helpful_count: number;
  total_ratings: number;
  helpful_rate: number | null;
  avg_latency_ms: number | null;
  p95_latency_ms: number | null;
  fallback_turns: number;
  total_bot_turns: number;
  fallback_rate: number | null;
  unresolved_count: number;
  unresolved_rate: number | null;
  daily_volume: DailyAnalyticsPoint[];
  intent_distribution: LabelCountPoint[];
  issue_distribution: LabelCountPoint[];
  feedback_distribution: LabelCountPoint[];
}

export interface AdminService {
  readonly isPrototypeMode: boolean;
  listDocuments(): Promise<KnowledgeDocumentRecord[]>;
  uploadDocument(
    input: UploadDocumentInput
  ): Promise<{ document: KnowledgeDocumentRecord; version: DocumentVersionRecord }>;
  retryFailedVersion(documentId: string, version: number): Promise<KnowledgeDocumentRecord>;
  publishVersion(
    documentId: string,
    version: number,
    expectedActiveVersion: number | null
  ): Promise<KnowledgeDocumentRecord>;
  retireVersion(documentId: string, version: number): Promise<KnowledgeDocumentRecord>;
  getVersionPreview?(documentId: string, version: number): Promise<DocumentVersionPreviewData>;
  searchKnowledge?(
    query: string,
    category?: string,
    limit?: number
  ): Promise<KnowledgeSearchData>;
  getAnalytics(filters: AnalyticsFilters): Promise<AnalyticsReport>;
  resetAdminPrototype?(): Promise<void>;
}
