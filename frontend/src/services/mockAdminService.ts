import type {
  AdminService,
  AnalyticsFilters,
  AnalyticsReport,
  DailyAnalyticsPoint,
  DocumentVersionRecord,
  KnowledgeDocumentRecord,
  UploadDocumentInput,
} from "./adminService";
import { ANALYTICS_RECORDS, INITIAL_DOCUMENTS } from "./fixtures/adminFixtures";

const delay = (ms = 180) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function computeChecksum(text: string): string {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `sha256-sim-${(hash >>> 0).toString(16).padStart(8, "0")}`;
}

function extractMarkdownHeadings(text: string, fallbackTitle: string): string[] {
  const headings = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => /^#{1,3}\s+/.test(line))
    .map((line) => line.replace(/^#{1,3}\s+/, "").trim())
    .filter(Boolean);
  return headings.length > 0 ? headings.slice(0, 6) : [`1. ${fallbackTitle}`];
}

function nearestRankP95(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.max(0, Math.ceil(0.95 * sorted.length) - 1);
  return sorted[index];
}

function shortDateLabel(isoDate: string): string {
  const [, month, day] = isoDate.split("-");
  const months = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun",
    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
  ];
  const mIdx = Number(month) - 1;
  return `${Number(day)} ${months[mIdx] ?? month}`;
}

class MockAdminService implements AdminService {
  readonly isPrototypeMode = true;
  private documents: KnowledgeDocumentRecord[] = [];
  private docSeq = 8;

  constructor() {
    this.seedInitialState();
  }

  private seedInitialState(): void {
    this.documents = clone(INITIAL_DOCUMENTS);
    this.docSeq = 8;
  }

  async resetAdminPrototype(): Promise<void> {
    await delay(80);
    this.seedInitialState();
  }

  async listDocuments(): Promise<KnowledgeDocumentRecord[]> {
    await delay(140);
    return clone(this.documents).sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  }

  async uploadDocument(
    input: UploadDocumentInput
  ): Promise<{ document: KnowledgeDocumentRecord; version: DocumentVersionRecord }> {
    await delay(220);

    const fileName = input.file_name.trim();
    const lower = fileName.toLowerCase();
    const ext = lower.endsWith(".md") ? "md" : lower.endsWith(".pdf") ? "pdf" : null;
    if (!ext) {
      throw new Error("Unsupported file type. Upload a UTF-8 Markdown (.md) or text PDF (.pdf) file.");
    }
    if (input.file_size_bytes <= 0) {
      throw new Error("Uploaded file is empty.");
    }
    if (input.file_size_bytes > MAX_UPLOAD_BYTES) {
      throw new Error("File exceeds the 5 MB maximum upload limit.");
    }

    const title = input.title.trim();
    if (!title) {
      throw new Error("Document title is required.");
    }

    const content = input.content_text.trim();
    const looksLikeScanOrEmpty =
      lower.includes("scan") || lower.includes("empty") || content.length < 15;

    const checksum = computeChecksum(`${fileName}:${content || input.file_size_bytes}`);
    const duplicate = this.documents.some((doc) =>
      doc.versions.some((ver) => ver.checksum === checksum && ver.status !== "FAILED")
    );
    if (duplicate && !looksLikeScanOrEmpty) {
      throw new Error("Duplicate content detected: an identical document version already exists.");
    }

    const now = new Date().toISOString();
    let targetDoc = input.existing_document_id
      ? this.documents.find((d) => d.id === input.existing_document_id)
      : this.documents.find(
          (d) => d.title.toLowerCase() === title.toLowerCase()
        );

    const nextVersionNumber = targetDoc ? targetDoc.latest_version + 1 : 1;

    const simulatedChunks = looksLikeScanOrEmpty
      ? 0
      : Math.max(1, Math.min(12, Math.ceil(content.length / 420)));

    const newVersion: DocumentVersionRecord = {
      version: nextVersionNumber,
      status: looksLikeScanOrEmpty ? "FAILED" : "READY",
      file_name: fileName,
      file_size_bytes: input.file_size_bytes,
      file_type: ext,
      checksum,
      section_headings: looksLikeScanOrEmpty
        ? []
        : extractMarkdownHeadings(content, title),
      extracted_preview: looksLikeScanOrEmpty ? "" : content.slice(0, 1400),
      simulated_chunk_count: simulatedChunks,
      error_message: looksLikeScanOrEmpty
        ? "No searchable text could be extracted from this upload. Ensure the PDF contains selectable text or upload UTF-8 Markdown."
        : null,
      created_at: now,
      published_at: null,
    };

    if (!targetDoc) {
      targetDoc = {
        id: `DOC-${String(this.docSeq++).padStart(2, "0")}`,
        title,
        category: input.category,
        active_version: null,
        latest_version: nextVersionNumber,
        updated_at: now,
        versions: [newVersion],
      };
      this.documents.unshift(targetDoc);
    } else {
      targetDoc.latest_version = nextVersionNumber;
      targetDoc.updated_at = now;
      targetDoc.category = input.category;
      targetDoc.versions.unshift(newVersion);
    }

    return {
      document: clone(targetDoc),
      version: clone(newVersion),
    };
  }

  async retryFailedVersion(
    documentId: string,
    version: number
  ): Promise<KnowledgeDocumentRecord> {
    await delay(200);
    const doc = this.documents.find((d) => d.id === documentId);
    if (!doc) throw new Error("Document not found.");
    const ver = doc.versions.find((v) => v.version === version);
    if (!ver) throw new Error("Document version not found.");
    if (ver.status !== "FAILED") {
      throw new Error("Only failed versions can be resubmitted.");
    }

    // If the file itself was a simulated non-text scan, keep it failed with clear guidance.
    if (ver.file_name.toLowerCase().includes("scan")) {
      throw new Error(
        "Re-processing failed again: no searchable text in scanned PDF. Upload a text-based PDF or Markdown replacement."
      );
    }

    ver.status = "READY";
    ver.error_message = null;
    ver.simulated_chunk_count = Math.max(1, ver.simulated_chunk_count);
    doc.updated_at = new Date().toISOString();
    return clone(doc);
  }

  async publishVersion(
    documentId: string,
    version: number,
    expectedActiveVersion: number | null
  ): Promise<KnowledgeDocumentRecord> {
    await delay(200);
    const doc = this.documents.find((d) => d.id === documentId);
    if (!doc) throw new Error("Document not found.");
    if (doc.active_version !== expectedActiveVersion) {
      throw new Error("Active version changed concurrently. Refresh and retry.");
    }

    const target = doc.versions.find((v) => v.version === version);
    if (!target) throw new Error("Target version not found.");
    if (target.status !== "READY") {
      throw new Error("Only READY versions can be published.");
    }

    const now = new Date().toISOString();
    for (const ver of doc.versions) {
      if (ver.status === "PUBLISHED") {
        ver.status = "RETIRED";
      }
    }
    target.status = "PUBLISHED";
    target.published_at = now;
    doc.active_version = target.version;
    doc.updated_at = now;
    return clone(doc);
  }

  async retireVersion(documentId: string, version: number): Promise<KnowledgeDocumentRecord> {
    await delay(180);
    const doc = this.documents.find((d) => d.id === documentId);
    if (!doc) throw new Error("Document not found.");
    const target = doc.versions.find((v) => v.version === version);
    if (!target) throw new Error("Version not found.");

    target.status = "RETIRED";
    if (doc.active_version === version) {
      doc.active_version = null;
    }
    doc.updated_at = new Date().toISOString();
    return clone(doc);
  }

  async getAnalytics(filters: AnalyticsFilters): Promise<AnalyticsReport> {
    await delay(150);

    const rows = ANALYTICS_RECORDS.filter((row) => {
      if (filters.from && row.ist_date < filters.from) return false;
      if (filters.to && row.ist_date > filters.to) return false;
      if (filters.mode !== "all" && row.effective_mode !== filters.mode) return false;
      if (filters.origin !== "all" && row.origin !== filters.origin) return false;
      return true;
    });

    const total = rows.length;
    const selfServiceCount = rows.filter((r) => r.self_service_solved).length;
    const escalatedCount = rows.filter((r) => r.escalated).length;
    const unresolvedCount = rows.filter((r) => r.unresolved).length;

    const helpfulCount = rows.filter((r) => r.feedback === "helpful").length;
    const notHelpfulCount = rows.filter((r) => r.feedback === "not_helpful").length;
    const totalRatings = helpfulCount + notHelpfulCount;

    const totalBotTurns = rows.reduce((sum, r) => sum + r.bot_turns, 0);
    const fallbackTurns = rows.reduce((sum, r) => sum + r.fallback_turns, 0);
    const latencies = rows.map((r) => r.latency_ms);
    const avgLatency =
      latencies.length > 0
        ? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length)
        : null;
    const p95Latency = nearestRankP95(latencies);

    // Group daily points sorted ascending by date
    const byDate = new Map<string, typeof rows>();
    for (const r of rows) {
      const list = byDate.get(r.ist_date) ?? [];
      list.push(r);
      byDate.set(r.ist_date, list);
    }
    const dailyVolume: DailyAnalyticsPoint[] = Array.from(byDate.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, dayRows]) => {
        const dayLatencies = dayRows.map((d) => d.latency_ms);
        return {
          date,
          label: shortDateLabel(date),
          total: dayRows.length,
          ai_resolved: dayRows.filter((d) => d.self_service_solved).length,
          human_assisted: dayRows.filter((d) => d.escalated).length,
          unresolved: dayRows.filter((d) => d.unresolved).length,
          avg_ms:
            dayLatencies.length > 0
              ? Math.round(
                  dayLatencies.reduce((acc, v) => acc + v, 0) / dayLatencies.length
                )
              : null,
          p95_ms: nearestRankP95(dayLatencies),
        };
      });

    const intentOrder = [
      "Order lookup",
      "Policy question",
      "Mixed",
      "Human handoff",
      "Other",
    ] as const;
    const intentDistribution = intentOrder
      .map((intent) => ({
        label: intent,
        count: rows.filter((r) => r.intent === intent).length,
      }))
      .filter((entry) => total > 0 && entry.count > 0);

    const issueCounts = new Map<string, number>();
    for (const r of rows) {
      issueCounts.set(r.issue, (issueCounts.get(r.issue) ?? 0) + 1);
    }
    const issueDistribution = Array.from(issueCounts.entries())
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => b.count - a.count);

    const noFeedbackCount = rows.filter((r) => r.feedback === null).length;
    const feedbackDistribution =
      total === 0
        ? []
        : [
            { label: "Helpful", count: helpfulCount },
            { label: "Not helpful", count: notHelpfulCount },
            { label: "No rating", count: noFeedbackCount },
          ];

    return {
      total_conversations: total,
      self_service_solved_count: selfServiceCount,
      self_service_rate: total > 0 ? (selfServiceCount / total) * 100 : null,
      escalated_count: escalatedCount,
      escalation_rate: total > 0 ? (escalatedCount / total) * 100 : null,
      helpful_count: helpfulCount,
      not_helpful_count: notHelpfulCount,
      total_ratings: totalRatings,
      helpful_rate: totalRatings > 0 ? (helpfulCount / totalRatings) * 100 : null,
      avg_latency_ms: avgLatency,
      p95_latency_ms: p95Latency,
      fallback_turns: fallbackTurns,
      total_bot_turns: totalBotTurns,
      fallback_rate: totalBotTurns > 0 ? (fallbackTurns / totalBotTurns) * 100 : null,
      unresolved_count: unresolvedCount,
      unresolved_rate: total > 0 ? (unresolvedCount / total) * 100 : null,
      daily_volume: dailyVolume,
      intent_distribution: intentDistribution,
      issue_distribution: issueDistribution,
      feedback_distribution: feedbackDistribution,
    };
  }
}

export const mockAdminService = new MockAdminService();
