import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { AlertCircle, CheckCircle2, FileText, Layers, PlusCircle, UploadCloud } from "lucide-react";
import type {
  DocumentCategory,
  DocumentVersionRecord,
  KnowledgeDocumentRecord,
  UploadDocumentInput,
} from "../../services/adminService";
import {
  Button,
  ModalDialog,
  Notice,
  Select,
  StatusBadge,
  TextInput,
} from "../ui";
import { cn } from "../ui/cn";

const MAX_BYTES = 5 * 1024 * 1024;
const PIPELINE_STEPS = ["Upload", "Validation", "Staging", "Preview", "Ready"] as const;
const TITLE_NOISE_WORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "policy",
  "policies",
  "help",
  "guide",
  "test",
  "update",
  "draft",
  "new",
  "sample",
]);

export type UploadWorkflowMode = "new" | "new_version";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function normalizeTitleTokens(title: string): string[] {
  const cleaned = title
    .toLowerCase()
    .replace(/\bv\d+\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  const rawTokens = cleaned ? cleaned.split(/\s+/) : [];
  const meaningful = rawTokens.filter((tok) => tok.length >= 2 && !TITLE_NOISE_WORDS.has(tok));
  return meaningful.length > 0 ? meaningful : rawTokens;
}

function findSimilarDocument(
  candidateTitle: string,
  documents: KnowledgeDocumentRecord[]
): KnowledgeDocumentRecord | null {
  const trimmed = candidateTitle.trim().toLowerCase();
  if (trimmed.length < 3 || documents.length === 0) return null;

  const candidateTokens = new Set(normalizeTitleTokens(candidateTitle));
  let bestDoc: KnowledgeDocumentRecord | null = null;
  let bestScore = 0;

  for (const doc of documents) {
    const existingLower = doc.title.trim().toLowerCase();
    if (existingLower === trimmed) {
      return doc;
    }
    const existingTokens = new Set(normalizeTitleTokens(doc.title));
    if (candidateTokens.size === 0 || existingTokens.size === 0) continue;

    let overlap = 0;
    for (const tok of candidateTokens) {
      if (existingTokens.has(tok)) overlap += 1;
    }
    const union = new Set([...candidateTokens, ...existingTokens]).size;
    const jaccard = union > 0 ? overlap / union : 0;
    const containsMatch =
      existingLower.includes(trimmed) || trimmed.includes(existingLower);
    const score = containsMatch ? Math.max(jaccard, 0.75) : jaccard;
    if (score >= 0.5 && overlap >= 1 && score > bestScore) {
      bestScore = score;
      bestDoc = doc;
    }
  }

  return bestDoc;
}

export interface DocumentUploadModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  existingDocuments: KnowledgeDocumentRecord[];
  initialMode?: UploadWorkflowMode;
  initialDocumentId?: string | null;
  isPrototypeMode?: boolean;
  onUpload: (
    input: UploadDocumentInput
  ) => Promise<{ document: KnowledgeDocumentRecord; version: DocumentVersionRecord }>;
  onUploaded: (doc: KnowledgeDocumentRecord, version: number) => void;
}

export function DocumentUploadModal({
  open,
  onOpenChange,
  existingDocuments,
  initialMode = "new",
  initialDocumentId = null,
  isPrototypeMode = false,
  onUpload,
  onUploaded,
}: DocumentUploadModalProps) {
  const prototypeActive = import.meta.env.DEV && isPrototypeMode;
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [uploadMode, setUploadMode] = useState<UploadWorkflowMode>("new");
  const [dragActive, setDragActive] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileName, setFileName] = useState("");
  const [fileSize, setFileSize] = useState(0);
  const [contentText, setContentText] = useState("");
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<DocumentCategory>("Delivery");
  const [targetDocId, setTargetDocId] = useState<string>("");
  const [validationError, setValidationError] = useState<string | null>(null);
  const [pipelineStage, setPipelineStage] = useState<number>(-1);
  const [submitting, setSubmitting] = useState(false);

  const resetForm = (
    nextMode: UploadWorkflowMode = initialMode,
    nextDocId: string | null = initialDocumentId
  ) => {
    setSelectedFile(null);
    setFileName("");
    setFileSize(0);
    setContentText("");
    setValidationError(null);
    setPipelineStage(-1);
    setSubmitting(false);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }

    const matched =
      nextDocId ? existingDocuments.find((d) => d.id === nextDocId) ?? null : null;
    if (nextMode === "new_version" && existingDocuments.length > 0) {
      const target = matched ?? existingDocuments[0];
      setUploadMode("new_version");
      setTargetDocId(target.id);
      setTitle(target.title);
      setCategory(target.category);
    } else {
      setUploadMode("new");
      setTargetDocId("");
      setTitle("");
      setCategory("Delivery");
    }
  };

  useEffect(() => {
    if (open) {
      resetForm(initialMode, initialDocumentId);
    }
    // Intentionally sync only when dialog opens or requested target changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialMode, initialDocumentId]);

  const switchMode = (nextMode: UploadWorkflowMode, docIdOverride?: string) => {
    setValidationError(null);
    if (nextMode === "new_version") {
      if (existingDocuments.length === 0) return;
      const resolved =
        existingDocuments.find((d) => d.id === (docIdOverride ?? targetDocId)) ??
        existingDocuments[0];
      setUploadMode("new_version");
      setTargetDocId(resolved.id);
      setTitle(resolved.title);
      setCategory(resolved.category);
    } else {
      setUploadMode("new");
      setTargetDocId("");
      if (selectedFile) {
        const cleanTitle = fileName
          .replace(/\.(md|pdf)$/i, "")
          .replace(/^\d+[_-]/, "")
          .replace(/[_-]+/g, " ")
          .trim();
        setTitle(cleanTitle.charAt(0).toUpperCase() + cleanTitle.slice(1));
      } else {
        setTitle("");
      }
    }
  };

  const handleFile = async (file: File) => {
    setValidationError(null);
    const lower = file.name.toLowerCase();
    if (!lower.endsWith(".md") && !lower.endsWith(".pdf")) {
      setValidationError(
        "Unsupported file format. Please select a UTF-8 Markdown (.md) or text PDF (.pdf) file."
      );
      return;
    }
    if (file.size > MAX_BYTES) {
      setValidationError(
        `File size (${formatBytes(file.size)}) exceeds the 5 MB limit.`
      );
      return;
    }
    if (file.size === 0) {
      setValidationError("The selected file is 0 bytes.");
      return;
    }

    setSelectedFile(file);
    setFileName(file.name);
    setFileSize(file.size);

    if (uploadMode === "new" && !title) {
      const cleanTitle = file.name
        .replace(/\.(md|pdf)$/i, "")
        .replace(/^\d+[_-]/, "")
        .replace(/[_-]+/g, " ")
        .trim();
      setTitle(cleanTitle.charAt(0).toUpperCase() + cleanTitle.slice(1));
    }

    if (lower.endsWith(".md")) {
      const text = await file.text();
      setContentText(text);
    } else if (prototypeActive) {
      const rawText = await file.text().catch(() => "");
      const hasSampleText = !lower.includes("scan") && !lower.includes("empty");
      setContentText(
        hasSampleText
          ? rawText.replace(/[^\x20-\x7E\n\r]/g, " ").trim().length > 40
            ? rawText.replace(/[^\x20-\x7E\n\r]/g, " ").trim()
            : `## 1. ${title || "Policy Overview"}\nSimulated text preview extracted from ${file.name} during prototype mode.`
          : ""
      );
    } else {
      setContentText("");
    }
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragActive(false);
    const file = event.dataTransfer.files?.[0];
    if (file) {
      void handleFile(file);
    }
  };

  const selectedExisting =
    uploadMode === "new_version"
      ? existingDocuments.find((d) => d.id === targetDocId) ?? null
      : null;

  const similarExisting = useMemo(() => {
    if (uploadMode !== "new") return null;
    return findSimilarDocument(title, existingDocuments);
  }, [uploadMode, title, existingDocuments]);

  const handleSubmit = async () => {
    setValidationError(null);
    if (!fileName) {
      setValidationError("Please choose a .md or .pdf file to upload.");
      return;
    }
    if (uploadMode === "new_version" && !selectedExisting) {
      setValidationError("Please select an existing document to update with a new version.");
      return;
    }
    const effectiveTitle =
      uploadMode === "new_version" && selectedExisting
        ? selectedExisting.title
        : title.trim();
    const effectiveCategory =
      uploadMode === "new_version" && selectedExisting
        ? selectedExisting.category
        : category;

    if (!effectiveTitle) {
      setValidationError("Please enter a document title.");
      return;
    }

    setSubmitting(true);
    try {
      if (prototypeActive) {
        setPipelineStage(0);
        await new Promise((r) => setTimeout(r, 90));
        setPipelineStage(1);
        await new Promise((r) => setTimeout(r, 90));
        setPipelineStage(2);
      } else {
        setPipelineStage(1);
      }

      const { document, version } = await onUpload({
        file: selectedFile ?? undefined,
        file_name: fileName,
        file_size_bytes: fileSize,
        content_text: contentText,
        title: effectiveTitle,
        category: effectiveCategory,
        existing_document_id:
          uploadMode === "new_version" && selectedExisting ? selectedExisting.id : null,
      });

      if (prototypeActive) {
        setPipelineStage(3);
        await new Promise((r) => setTimeout(r, 80));
      }
      setPipelineStage(4);

      onUploaded(document, version.version);
      resetForm("new", null);
      onOpenChange(false);
    } catch (err) {
      setValidationError(err instanceof Error ? err.message : "Upload failed.");
      setPipelineStage(-1);
    } finally {
      setSubmitting(false);
    }
  };

  const nextVersionLabel = selectedExisting
    ? `Version ${selectedExisting.latest_version + 1} (update)`
    : "Version 1 (new document)";

  return (
    <ModalDialog
      open={open}
      onOpenChange={(next) => {
        if (!submitting) {
          if (!next) resetForm("new", null);
          onOpenChange(next);
        }
      }}
      title={
        uploadMode === "new_version" && selectedExisting
          ? `Upload New Version · ${selectedExisting.title}`
          : "Create New Knowledge Document"
      }
      description={
        uploadMode === "new_version"
          ? "Stage a replacement version for preview. The active version remains live until you explicitly publish the replacement."
          : "Stage a UTF-8 Markdown (.md) or searchable text PDF (.pdf) up to 5 MB for preview before publishing."
      }
      className="max-w-xl"
      footer={
        <>
          <Button
            variant="quiet"
            disabled={submitting}
            onClick={() => {
              resetForm("new", null);
              onOpenChange(false);
            }}
          >
            Cancel
          </Button>
          <Button
            variant="primary"
            loading={submitting}
            loadingLabel={
              uploadMode === "new_version" && selectedExisting
                ? `Uploading v${selectedExisting.latest_version + 1}…`
                : "Staging document…"
            }
            onClick={() => void handleSubmit()}
          >
            Stage for preview
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3.5">
        {/* Explicit Workflow Mode Switch */}
        <div
          role="group"
          aria-label="Upload mode"
          className="grid grid-cols-2 gap-2 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--canvas)] p-1"
        >
          <button
            type="button"
            disabled={submitting}
            aria-pressed={uploadMode === "new"}
            onClick={() => switchMode("new")}
            className={cn(
              "inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-[8px] px-3 py-1.5 text-[13px] font-semibold transition-colors",
              uploadMode === "new"
                ? "bg-[var(--panel)] text-[var(--ink)] shadow-[var(--shadow-panel)]"
                : "text-[var(--muted)] hover:text-[var(--ink)]"
            )}
          >
            <PlusCircle size={15} aria-hidden="true" />
            <span>Create New Document</span>
          </button>
          <button
            type="button"
            disabled={submitting || existingDocuments.length === 0}
            aria-pressed={uploadMode === "new_version"}
            onClick={() => switchMode("new_version")}
            className={cn(
              "inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-[8px] px-3 py-1.5 text-[13px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50",
              uploadMode === "new_version"
                ? "bg-[var(--tint)] text-[var(--pressed)] shadow-[var(--shadow-panel)]"
                : "text-[var(--muted)] hover:text-[var(--ink)]"
            )}
          >
            <Layers size={15} aria-hidden="true" />
            <span>Upload New Version</span>
          </button>
        </div>

        {uploadMode === "new_version" && selectedExisting ? (
          <div
            data-testid="new-version-target-summary"
            className="flex flex-col gap-2.5 rounded-[var(--radius-control)] border border-[var(--action)]/40 bg-[var(--tint)]/30 p-3 text-[13px] leading-[18px]"
          >
            <Select
              label="Target logical document"
              value={selectedExisting.id}
              onValueChange={(val) => switchMode("new_version", val)}
              options={existingDocuments.map((doc) => ({
                value: doc.id,
                label: `${doc.title} (${doc.category})`,
              }))}
            />
            <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 pt-1 text-[12px] sm:grid-cols-4">
              <div>
                <dt className="text-[var(--muted)]">Active</dt>
                <dd className="font-semibold text-[var(--ink)]">
                  {selectedExisting.active_version ? `v${selectedExisting.active_version}` : "None"}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--muted)]">Latest</dt>
                <dd className="font-semibold text-[var(--ink)]">
                  v{selectedExisting.latest_version}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--muted)]">Proposed next</dt>
                <dd className="font-semibold text-[var(--pressed)]">
                  v{selectedExisting.latest_version + 1}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--muted)]">Category</dt>
                <dd className="font-semibold text-[var(--ink)]">{selectedExisting.category}</dd>
              </div>
            </dl>
            <p className="text-[12px] text-[var(--muted)]">
              Existing document{" "}
              <strong className="text-[var(--ink)]">{selectedExisting.title}</strong> keeps its{" "}
              {selectedExisting.active_version
                ? `v${selectedExisting.active_version} active`
                : "current state"}{" "}
              until you explicitly publish v{selectedExisting.latest_version + 1}.
            </p>
          </div>
        ) : prototypeActive ? (
          <Notice tone="info">
            <strong>Simulated upload workflow:</strong> Upload → Validation → Staging → Preview →
            Ready → Publish. Real PDF parsing and FTS5 indexing connect in live backend mode.
          </Notice>
        ) : (
          <Notice tone="info">
            <strong>New logical document:</strong> Creates a separate policy record starting at v1
            in Ready state until explicitly published.
          </Notice>
        )}

        {/* Dropzone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={handleDrop}
          className={cn(
            "flex flex-col items-center justify-center rounded-[var(--radius-panel)] border-2 border-dashed p-4 text-center transition-colors",
            dragActive
              ? "border-[var(--action)] bg-[var(--tint)]/35"
              : "border-[var(--line)] bg-[var(--canvas)] hover:border-[var(--field)]"
          )}
        >
          <UploadCloud size={24} className="text-[var(--action)]" aria-hidden="true" />
          <p className="mt-1.5 text-[14px] leading-[20px] font-semibold text-[var(--ink)]">
            Drag and drop a .md or .pdf file here
          </p>
          <p className="mt-0.5 text-[12px] leading-[16px] text-[var(--muted)]">
            Maximum file size: 5 MB · UTF-8 Markdown or searchable PDF
          </p>
          <input
            ref={fileInputRef}
            type="file"
            accept=".md,.pdf,text/markdown,application/pdf"
            aria-label="Choose policy file"
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handleFile(file);
            }}
          />
          <Button
            variant="secondary"
            className="mt-2.5"
            onClick={() => fileInputRef.current?.click()}
          >
            Browse files
          </Button>
        </div>

        {fileName && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--panel)] px-3.5 py-2 text-[13px] leading-[18px]">
            <span className="inline-flex items-center gap-2 font-semibold text-[var(--ink)]">
              <FileText size={16} className="text-[var(--action)]" aria-hidden="true" />
              <span>{fileName}</span>
            </span>
            <div className="flex items-center gap-2">
              <span className="text-[var(--muted)]">{formatBytes(fileSize)}</span>
              <StatusBadge tone="brand">{nextVersionLabel}</StatusBadge>
            </div>
          </div>
        )}

        {uploadMode === "new" && (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <TextInput
                label="Document title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Delivery Help"
                required
              />

              <Select
                label="Category"
                value={category}
                onValueChange={(val) => setCategory(val as DocumentCategory)}
                options={[
                  { value: "Delivery", label: "Delivery" },
                  { value: "Returns & Refunds", label: "Returns & Refunds" },
                  { value: "Payments & Billing", label: "Payments & Billing" },
                  { value: "Orders & Warranty", label: "Orders & Warranty" },
                  { value: "General", label: "General" },
                ]}
              />
            </div>

            {similarExisting && (
              <Notice tone="waiting">
                <div className="flex flex-col gap-2">
                  <span>
                    A document with a similar title already exists (
                    <strong>{similarExisting.title}</strong> ·{" "}
                    {similarExisting.active_version
                      ? `v${similarExisting.active_version} active`
                      : `v${similarExisting.latest_version} latest`}
                    ). If you intended to update that policy instead of creating a separate
                    document, switch to Upload New Version.
                  </span>
                  <div>
                    <Button
                      variant="secondary"
                      onClick={() => switchMode("new_version", similarExisting.id)}
                    >
                      Switch to Upload New Version for {similarExisting.title}
                    </Button>
                  </div>
                </div>
              </Notice>
            )}
          </>
        )}

        {pipelineStage >= 0 && (
          <div
            aria-label={
              prototypeActive
                ? "Simulated upload workflow progress"
                : "Document upload workflow progress"
            }
            className="rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--canvas)] p-3"
          >
            <p className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-[var(--muted)]">
              {prototypeActive ? "Mock processing status" : "Processing pipeline status"}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {PIPELINE_STEPS.map((step, idx) => {
                const done = idx <= pipelineStage;
                return (
                  <span
                    key={step}
                    className={cn(
                      "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[12px] font-semibold",
                      done
                        ? "bg-[var(--tint)] text-[var(--pressed)]"
                        : "bg-[var(--disabled-bg)] text-[var(--muted)]"
                    )}
                  >
                    {done && <CheckCircle2 size={12} aria-hidden="true" />}
                    <span>{step}</span>
                  </span>
                );
              })}
            </div>
          </div>
        )}

        {validationError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-[var(--radius-control)] border border-[var(--error-border)] bg-[var(--error-bg)] p-3 text-[13px] leading-[18px] text-[var(--error-ink)]"
          >
            <AlertCircle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span>{validationError}</span>
          </div>
        )}
      </div>
    </ModalDialog>
  );
}
