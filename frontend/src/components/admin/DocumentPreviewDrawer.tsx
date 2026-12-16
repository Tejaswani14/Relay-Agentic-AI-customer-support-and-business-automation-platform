import { useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, FileText, Trash2, Upload } from "lucide-react";
import type {
  DocumentChunkItem,
  DocumentVersionRecord,
  DocumentVersionStatus,
  KnowledgeDocumentRecord,
} from "../../services/adminService";
import { formatIstTimestamp } from "../../utils/formatters";
import {
  Button,
  ConfirmDialog,
  ErrorState,
  Notice,
  StatusBadge,
  type BadgeTone,
} from "../ui";
import { cn } from "../ui/cn";

export function versionStatusBadge(status: DocumentVersionStatus, isPrototypeMode = false) {
  const map: Record<DocumentVersionStatus, { label: string; tone: BadgeTone }> = {
    PUBLISHED: { label: "Published", tone: "success" },
    READY: { label: "Ready", tone: "brand" },
    PROCESSING: {
      label: import.meta.env.DEV && isPrototypeMode ? "Processing (simulated)" : "Processing",
      tone: "waiting",
    },
    STAGED: { label: "Staged", tone: "waiting" },
    FAILED: { label: "Failed", tone: "error" },
    RETIRED: { label: "Retired", tone: "neutral" },
  };
  const item = map[status];
  return <StatusBadge tone={item.tone}>{item.label}</StatusBadge>;
}

export interface DocumentPreviewDrawerProps {
  document: KnowledgeDocumentRecord | null;
  initialVersion?: number | null;
  busy?: boolean;
  isPrototypeMode?: boolean;
  chunks?: DocumentChunkItem[];
  chunksLoading?: boolean;
  onVersionChange?: (version: number) => void;
  onUploadNewVersion?: (documentId: string) => void;
  onPublish: (documentId: string, version: number, expectedActive: number | null) => Promise<void>;
  onRetire: (documentId: string, version: number) => Promise<void>;
  onRetryFailed: (documentId: string, version: number) => Promise<void>;
}

export function DocumentPreviewDrawer({
  document,
  initialVersion,
  busy = false,
  isPrototypeMode = false,
  chunks = [],
  chunksLoading = false,
  onVersionChange,
  onUploadNewVersion,
  onPublish,
  onRetire,
  onRetryFailed,
}: DocumentPreviewDrawerProps) {
  const prototypeActive = import.meta.env.DEV && isPrototypeMode;
  const [selectedVersionNum, setSelectedVersionNum] = useState<number | null>(null);
  const [publishConfirmOpen, setPublishConfirmOpen] = useState(false);
  const [retireConfirmOpen, setRetireConfirmOpen] = useState(false);

  useEffect(() => {
    if (!document) {
      setSelectedVersionNum(null);
      return;
    }
    setSelectedVersionNum(initialVersion ?? document.versions[0]?.version ?? null);
  }, [document, initialVersion]);

  if (!document) {
    return (
      <div className="flex flex-col gap-2 text-[14px] leading-[20px] text-[var(--muted)]">
        <p className="font-semibold text-[var(--ink)]">Document Preview</p>
        <p>Select a document row from the table to inspect sections, chunks, and version history.</p>
      </div>
    );
  }

  const version: DocumentVersionRecord | undefined =
    document.versions.find((v) => v.version === selectedVersionNum) ?? document.versions[0];

  if (!version) return null;

  return (
    <>
      <div className="flex flex-col gap-4" data-testid="document-preview-panel">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="text-[12px] leading-[16px] font-semibold uppercase tracking-wide text-[var(--muted)]">
              {document.category}
            </p>
            <h2 className="mt-0.5 text-[18px] leading-[26px] font-semibold text-[var(--ink)]">
              {document.title}
            </h2>
          </div>
          {versionStatusBadge(version.status, isPrototypeMode)}
        </div>

        {/* Version Switcher */}
        <div>
          <p className="mb-1.5 text-[12px] font-semibold uppercase tracking-wide text-[var(--muted)]">
            Versions ({document.versions.length})
          </p>
          <div className="flex flex-wrap gap-1.5">
            {document.versions.map((ver) => {
              const active = ver.version === version.version;
              return (
                <button
                  key={ver.version}
                  type="button"
                  onClick={() => {
                    setSelectedVersionNum(ver.version);
                    onVersionChange?.(ver.version);
                  }}
                  className={cn(
                    "inline-flex min-h-[36px] items-center gap-1.5 rounded-[8px] border px-2.5 py-1 text-[13px] font-semibold transition-colors",
                    active
                      ? "border-[var(--action)] bg-[var(--tint)] text-[var(--pressed)]"
                      : "border-[var(--line)] bg-[var(--panel)] text-[var(--ink)] hover:border-[var(--field)]"
                  )}
                >
                  <span>v{ver.version}</span>{" "}
                  <span className="text-[11px] font-normal text-[var(--muted)]">
                    {ver.status === "PUBLISHED"
                      ? "Active"
                      : ver.status === "FAILED"
                        ? "Failed"
                        : ver.status === "READY"
                          ? "Ready"
                          : ver.status === "PROCESSING"
                            ? "Processing"
                            : ver.status === "STAGED"
                              ? "Staged"
                              : "Retired"}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Metadata */}
        <dl className="grid grid-cols-2 gap-2.5 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--canvas)] p-3 text-[13px] leading-[18px]">
          <div>
            <dt className="text-[var(--muted)]">Source file</dt>
            <dd className="mt-0.5 truncate font-mono font-medium text-[var(--ink)]">
              {version.file_name}
            </dd>
          </div>
          <div>
            <dt className="text-[var(--muted)]">
              {prototypeActive ? "Simulated chunk count" : "Indexed chunks"}
            </dt>
            <dd className="mt-0.5 font-semibold text-[var(--ink)]">
              {prototypeActive
                ? `${version.simulated_chunk_count} (prototype)`
                : version.simulated_chunk_count}
            </dd>
          </div>
          <div className="col-span-2">
            <dt className="text-[var(--muted)]">
              {version.published_at ? "Published date" : "Staged date"}
            </dt>
            <dd className="mt-0.5 font-medium text-[var(--ink)]">
              {formatIstTimestamp(version.published_at ?? version.created_at)}
            </dd>
          </div>
        </dl>

        {version.status === "FAILED" && (
          <ErrorState
            title={prototypeActive ? "Simulated processing failed" : "Document processing failed"}
            message={
              version.error_message ??
              "This upload failed validation. Previous published versions remain active."
            }
            retryLabel="Retry processing"
            onRetry={() => void onRetryFailed(document.id, version.version)}
          />
        )}

        {version.status !== "FAILED" && (
          <>
            <div>
              <p className="mb-1.5 text-[13px] font-semibold text-[var(--ink)]">
                Section headings
              </p>
              <ul className="flex flex-col gap-1 text-[13px] leading-[18px] text-[var(--muted)]">
                {version.section_headings.map((heading) => (
                  <li key={heading} className="flex items-start gap-1.5">
                    <FileText
                      size={14}
                      className="mt-0.5 shrink-0 text-[var(--action)]"
                      aria-hidden="true"
                    />
                    <span>{heading}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <p className="mb-1.5 text-[13px] font-semibold text-[var(--ink)]">
                {prototypeActive ? "Sample extracted text" : "Extracted text preview"}
              </p>
              <pre className="max-h-56 overflow-y-auto whitespace-pre-wrap rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--canvas)] p-3 font-sans text-[13px] leading-[20px] text-[var(--ink)]">
                {version.extracted_preview}
              </pre>
            </div>

            {!prototypeActive && (
              <div>
                <p className="mb-1.5 text-[13px] font-semibold text-[var(--ink)]">
                  Indexed chunks ({chunksLoading ? "…" : chunks.length})
                </p>
                {chunksLoading ? (
                  <p className="text-[12px] text-[var(--muted)]">Loading chunk breakdown…</p>
                ) : (
                  <div className="flex max-h-56 flex-col gap-2 overflow-y-auto pr-1">
                    {chunks.map((chunk) => (
                      <div
                        key={chunk.chunk_id}
                        className="rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--panel)] p-2.5 text-[12px] leading-[18px]"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-1 font-semibold text-[var(--ink)]">
                          <span>
                            #{chunk.chunk_index + 1} ·{" "}
                            {chunk.section_number
                              ? `${chunk.section_number}. ${chunk.section_title}`
                              : chunk.section_title}
                          </span>
                          <span className="font-mono text-[11px] font-normal text-[var(--muted)]">
                            {chunk.page_number ? `p.${chunk.page_number} · ` : ""}
                            {chunk.token_count} tok
                          </span>
                        </div>
                        <p className="mt-1 whitespace-pre-wrap text-[var(--muted)]">{chunk.text}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {document.active_version !== null && version.version !== document.active_version && (
          <Notice tone="info">
            Version {document.active_version} is currently active for customer answers.
          </Notice>
        )}

        {/* Action controls */}
        <div className="flex flex-wrap gap-2 border-t border-[var(--line)] pt-3">
          {onUploadNewVersion && (
            <Button
              variant="secondary"
              disabled={busy}
              leftIcon={<Upload size={15} />}
              onClick={() => onUploadNewVersion(document.id)}
            >
              Upload New Version
            </Button>
          )}

          {version.status === "READY" && (
            <Button
              variant="primary"
              disabled={busy}
              leftIcon={<CheckCircle2 size={16} />}
              onClick={() => setPublishConfirmOpen(true)}
            >
              Publish v{version.version}
            </Button>
          )}

          {version.status === "PUBLISHED" && (
            <Button
              variant="destructive"
              disabled={busy}
              leftIcon={<Trash2 size={15} />}
              onClick={() => setRetireConfirmOpen(true)}
            >
              Retire v{version.version}
            </Button>
          )}
        </div>
      </div>

      {/* Publish confirmation */}
      <ConfirmDialog
        open={publishConfirmOpen}
        onOpenChange={setPublishConfirmOpen}
        title={`Publish ${document.title} (Version ${version.version})?`}
        description={
          document.active_version
            ? `Version ${version.version} will replace Version ${document.active_version} as the active policy for new support answers.`
            : `Version ${version.version} will become active for customer policy answers.`
        }
        confirmLabel="Publish version"
        loading={busy}
        loadingLabel="Publishing…"
        onConfirm={() => {
          void onPublish(document.id, version.version, document.active_version).then(() => {
            setPublishConfirmOpen(false);
          });
        }}
        details={
          <div className="rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--canvas)] p-3 text-[13px] leading-[18px]">
            <p className="font-semibold text-[var(--ink)]">
              {document.title} · v{version.version}
            </p>
            <p className="mt-1 text-[var(--muted)]">
              {prototypeActive ? "Simulated chunk count" : "Indexed chunks"}:{" "}
              {version.simulated_chunk_count} · Sections: {version.section_headings.length}
            </p>
          </div>
        }
      />

      {/* Destructive Retire confirmation (focuses Cancel first) */}
      <ConfirmDialog
        open={retireConfirmOpen}
        onOpenChange={setRetireConfirmOpen}
        title={`Retire ${document.title} (Version ${version.version})?`}
        description="Retired versions remain linked to past cases for auditing but will no longer appear in new customer replies."
        confirmLabel="Retire version"
        tone="destructive"
        loading={busy}
        loadingLabel="Retiring…"
        onConfirm={() => {
          void onRetire(document.id, version.version).then(() => {
            setRetireConfirmOpen(false);
          });
        }}
        details={
          <div className="flex items-start gap-2 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--canvas)] p-3 text-[13px]">
            <AlertCircle size={15} className="mt-0.5 shrink-0 text-[var(--error-ink)]" />
            <span>
              {document.title} v{version.version} will have no active replacement until another
              version is published.
            </span>
          </div>
        }
      />
    </>
  );
}
