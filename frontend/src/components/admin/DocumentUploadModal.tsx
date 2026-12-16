import { useRef, useState, type DragEvent } from "react";
import { AlertCircle, CheckCircle2, FileText, UploadCloud } from "lucide-react";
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

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export interface DocumentUploadModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  existingDocuments: KnowledgeDocumentRecord[];
  onUpload: (
    input: UploadDocumentInput
  ) => Promise<{ document: KnowledgeDocumentRecord; version: DocumentVersionRecord }>;
  onUploaded: (doc: KnowledgeDocumentRecord, version: number) => void;
}

export function DocumentUploadModal({
  open,
  onOpenChange,
  existingDocuments,
  onUpload,
  onUploaded,
}: DocumentUploadModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [dragActive, setDragActive] = useState(false);
  const [fileName, setFileName] = useState("");
  const [fileSize, setFileSize] = useState(0);
  const [contentText, setContentText] = useState("");
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<DocumentCategory>("Delivery");
  const [targetDocId, setTargetDocId] = useState<string>("NEW");
  const [validationError, setValidationError] = useState<string | null>(null);
  const [pipelineStage, setPipelineStage] = useState<number>(-1);
  const [submitting, setSubmitting] = useState(false);

  const resetForm = () => {
    setFileName("");
    setFileSize(0);
    setContentText("");
    setTitle("");
    setCategory("Delivery");
    setTargetDocId("NEW");
    setValidationError(null);
    setPipelineStage(-1);
    setSubmitting(false);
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

    setFileName(file.name);
    setFileSize(file.size);

    if (!title) {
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
    } else {
      // Prototype simulation: real PDF text extraction via pypdf connects in Milestone 10.
      const rawText = await file.text().catch(() => "");
      const hasSampleText = !lower.includes("scan") && !lower.includes("empty");
      setContentText(
        hasSampleText
          ? rawText.replace(/[^\x20-\x7E\n\r]/g, " ").trim().length > 40
            ? rawText.replace(/[^\x20-\x7E\n\r]/g, " ").trim()
            : `## 1. ${title || "Policy Overview"}\nSimulated text preview extracted from ${file.name} during prototype mode.`
          : ""
      );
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

  const handleSubmit = async () => {
    setValidationError(null);
    if (!fileName) {
      setValidationError("Please choose a .md or .pdf file to upload.");
      return;
    }
    if (!title.trim()) {
      setValidationError("Please enter a document title.");
      return;
    }

    setSubmitting(true);
    try {
      setPipelineStage(0); // Upload
      await new Promise((r) => setTimeout(r, 90));
      setPipelineStage(1); // Validation
      await new Promise((r) => setTimeout(r, 90));
      setPipelineStage(2); // Staging

      const { document, version } = await onUpload({
        file_name: fileName,
        file_size_bytes: fileSize,
        content_text: contentText,
        title: title.trim(),
        category,
        existing_document_id: targetDocId === "NEW" ? null : targetDocId,
      });

      setPipelineStage(3); // Preview
      await new Promise((r) => setTimeout(r, 80));
      setPipelineStage(4); // Ready (or Failed inside preview)

      onUploaded(document, version.version);
      resetForm();
      onOpenChange(false);
    } catch (err) {
      setValidationError(err instanceof Error ? err.message : "Upload failed.");
      setPipelineStage(-1);
    } finally {
      setSubmitting(false);
    }
  };

  const selectedExisting =
    targetDocId === "NEW"
      ? null
      : existingDocuments.find((d) => d.id === targetDocId) ?? null;
  const nextVersionLabel = selectedExisting
    ? `Version ${selectedExisting.latest_version + 1} (update)`
    : "Version 1 (new document)";

  return (
    <ModalDialog
      open={open}
      onOpenChange={(next) => {
        if (!submitting) {
          if (!next) resetForm();
          onOpenChange(next);
        }
      }}
      title="Upload Knowledge Document"
      description="Stage a UTF-8 Markdown (.md) or searchable text PDF (.pdf) up to 5 MB for preview before publishing."
      className="max-w-xl"
      footer={
        <>
          <Button
            variant="quiet"
            disabled={submitting}
            onClick={() => {
              resetForm();
              onOpenChange(false);
            }}
          >
            Cancel
          </Button>
          <Button
            variant="primary"
            loading={submitting}
            loadingLabel="Staging document…"
            onClick={() => void handleSubmit()}
          >
            Stage for preview
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Notice tone="info">
          <strong>Simulated upload workflow:</strong> Upload → Validation → Staging → Preview →
          Ready → Publish. Real PDF parsing and FTS5 indexing connect in Milestone 10.
        </Notice>

        {/* Dropzone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={handleDrop}
          className={cn(
            "flex flex-col items-center justify-center rounded-[var(--radius-panel)] border-2 border-dashed p-5 text-center transition-colors",
            dragActive
              ? "border-[var(--action)] bg-[var(--tint)]/35"
              : "border-[var(--line)] bg-[var(--canvas)] hover:border-[var(--field)]"
          )}
        >
          <UploadCloud size={26} className="text-[var(--action)]" aria-hidden="true" />
          <p className="mt-2 text-[14px] leading-[20px] font-semibold text-[var(--ink)]">
            Drag and drop a .md or .pdf file here
          </p>
          <p className="mt-0.5 text-[13px] leading-[18px] text-[var(--muted)]">
            Maximum file size: 5 MB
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
            className="mt-3"
            onClick={() => fileInputRef.current?.click()}
          >
            Browse files
          </Button>
        </div>

        {fileName && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--panel)] px-3.5 py-2.5 text-[13px] leading-[18px]">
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

        <div className="grid gap-3 sm:grid-cols-2">
          <Select
            label="Target document"
            value={targetDocId}
            onValueChange={(val) => {
              setTargetDocId(val);
              const existing = existingDocuments.find((d) => d.id === val);
              if (existing) {
                setTitle(existing.title);
                setCategory(existing.category);
              }
            }}
            options={[
              { value: "NEW", label: "Create new document" },
              ...existingDocuments.map((doc) => ({
                value: doc.id,
                label: `Update: ${doc.title} (v${doc.latest_version})`,
              })),
            ]}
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

        <TextInput
          label="Document title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="e.g. Delivery Help"
          required
        />

        {pipelineStage >= 0 && (
          <div
            aria-label="Simulated upload workflow progress"
            className="rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--canvas)] p-3"
          >
            <p className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-[var(--muted)]">
              Mock processing status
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
