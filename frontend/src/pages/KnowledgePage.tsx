import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUpDown, BookOpen, Eye, Upload } from "lucide-react";
import { AdminShell } from "../components/admin/AdminShell";
import {
  DocumentPreviewDrawer,
  versionStatusBadge,
} from "../components/admin/DocumentPreviewDrawer";
import { DocumentUploadModal } from "../components/admin/DocumentUploadModal";
import {
  Button,
  DataTable,
  EmptyState,
  ErrorState,
  KpiCard,
  KpiGrid,
  Pagination,
  SearchField,
  Select,
  Tabs,
  useToast,
  type TableColumn,
} from "../components/ui";
import type { KnowledgeDocumentRecord } from "../services/adminService";
import { useSupportApp } from "../services/ServiceContext";
import { formatIstTimestamp } from "../utils/formatters";

type SortField = "title" | "category" | "updated_at";

export function KnowledgePage() {
  const { adminService, session } = useSupportApp();
  const queryClient = useQueryClient();
  const { pushToast } = useToast();

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [categoryFilter, setCategoryFilter] = useState("ALL");
  const [sortField, setSortField] = useState<SortField>("updated_at");
  const [sortAsc, setSortAsc] = useState(false);
  const [page, setPage] = useState(1);
  const pageSize = 5;

  const [uploadOpen, setUploadOpen] = useState(false);
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const [selectedVersion, setSelectedVersion] = useState<number | null>(null);
  const [previewDrawerOpen, setPreviewDrawerOpen] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);

  const {
    data: documents = [],
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ["admin-documents", session?.actor_id],
    queryFn: () => adminService.listDocuments(),
    enabled: Boolean(session && adminService.isPrototypeMode),
  });

  useEffect(() => {
    if (documents.length > 0 && !selectedDocId) {
      setSelectedDocId(documents[0].id);
    }
  }, [documents, selectedDocId]);

  const counts = useMemo(() => {
    const published = documents.filter((d) => d.active_version !== null).length;
    const ready = documents.filter((d) =>
      d.versions.some((v) => v.status === "READY" || v.status === "STAGED")
    ).length;
    const failed = documents.filter((d) =>
      d.versions.some((v) => v.status === "FAILED")
    ).length;
    return { total: documents.length, published, ready, failed };
  }, [documents]);

  const filteredAndSorted = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const list = documents.filter((doc) => {
      const latest = doc.versions[0];
      const matchesQuery =
        !query ||
        doc.title.toLowerCase().includes(query) ||
        doc.category.toLowerCase().includes(query) ||
        (latest?.file_name.toLowerCase().includes(query) ?? false);
      const matchesCategory = categoryFilter === "ALL" || doc.category === categoryFilter;
      const matchesStatus =
        statusFilter === "ALL" ||
        (statusFilter === "PUBLISHED" && doc.active_version !== null) ||
        (statusFilter === "READY" &&
          doc.versions.some((v) => v.status === "READY" || v.status === "STAGED")) ||
        (statusFilter === "FAILED" && doc.versions.some((v) => v.status === "FAILED")) ||
        (statusFilter === "RETIRED" &&
          doc.active_version === null &&
          latest?.status === "RETIRED");
      return matchesQuery && matchesCategory && matchesStatus;
    });

    return [...list].sort((a, b) => {
      const cmp = a[sortField].localeCompare(b[sortField]);
      return sortAsc ? cmp : -cmp;
    });
  }, [categoryFilter, documents, searchQuery, sortAsc, sortField, statusFilter]);

  const pagedRows = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filteredAndSorted.slice(start, start + pageSize);
  }, [filteredAndSorted, page]);

  const selectedDoc = documents.find((d) => d.id === selectedDocId) ?? null;

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortAsc((prev) => !prev);
    } else {
      setSortField(field);
      setSortAsc(true);
    }
  };

  const handlePublish = async (
    docId: string,
    version: number,
    expectedActive: number | null
  ) => {
    setActionBusy(true);
    try {
      const updated = await adminService.publishVersion(docId, version, expectedActive);
      await queryClient.invalidateQueries({ queryKey: ["admin-documents", session?.actor_id] });
      setSelectedDocId(updated.id);
      setSelectedVersion(version);
      pushToast({
        tone: "success",
        title: `${updated.title} v${version} published`,
        description: "Now active in prototype knowledge state.",
      });
    } catch (err) {
      pushToast({
        tone: "error",
        title: "Publish failed",
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setActionBusy(false);
    }
  };

  const handleRetire = async (docId: string, version: number) => {
    setActionBusy(true);
    try {
      const updated = await adminService.retireVersion(docId, version);
      await queryClient.invalidateQueries({ queryKey: ["admin-documents", session?.actor_id] });
      setSelectedDocId(updated.id);
      setSelectedVersion(version);
      pushToast({
        tone: "info",
        title: `${updated.title} v${version} retired`,
      });
    } catch (err) {
      pushToast({
        tone: "error",
        title: "Could not retire version",
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setActionBusy(false);
    }
  };

  const handleRetryFailed = async (docId: string, version: number) => {
    setActionBusy(true);
    try {
      const updated = await adminService.retryFailedVersion(docId, version);
      await queryClient.invalidateQueries({ queryKey: ["admin-documents", session?.actor_id] });
      setSelectedDocId(updated.id);
      setSelectedVersion(version);
      pushToast({
        tone: "success",
        title: "Version re-processed and ready for preview",
      });
    } catch (err) {
      pushToast({
        tone: "error",
        title: "Re-processing failed",
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setActionBusy(false);
    }
  };

  const columns: TableColumn<KnowledgeDocumentRecord>[] = [
    {
      key: "title",
      header: "Document",
      className: "px-3",
      render: (doc) => (
        <div className="min-w-[140px]">
          <p className="font-semibold text-[var(--ink)]">{doc.title}</p>
          <p className="font-mono text-[12px] text-[var(--muted)] truncate max-w-[170px]">
            {doc.versions[0]?.file_name}
          </p>
        </div>
      ),
    },
    {
      key: "category",
      header: "Category",
      className: "px-3 hidden 2xl:table-cell",
      render: (doc) => doc.category,
    },
    {
      key: "version",
      header: "Version",
      className: "px-3 whitespace-nowrap",
      render: (doc) => (
        <span className="tabular-nums text-[13px]">
          {doc.active_version ? `v${doc.active_version} active` : "None"} · v{doc.latest_version}
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      className: "px-3",
      render: (doc) => {
        const latest = doc.versions[0];
        return latest ? versionStatusBadge(latest.status) : null;
      },
    },
    {
      key: "updated",
      header: "Updated",
      className: "px-3",
      render: (doc) => (
        <span className="text-[12px] leading-[16px] text-[var(--muted)]">
          {formatIstTimestamp(doc.updated_at)}
        </span>
      ),
    },
    {
      key: "actions",
      header: "Preview",
      align: "right",
      className: "px-3",
      render: (doc) => (
        <Button
          variant="secondary"
          leftIcon={<Eye size={14} />}
          onClick={(e) => {
            e.stopPropagation();
            setSelectedDocId(doc.id);
            setSelectedVersion(doc.versions[0]?.version ?? null);
            if (window.innerWidth < 1280) {
              setPreviewDrawerOpen(true);
            }
          }}
        >
          Preview
        </Button>
      ),
    },
  ];

  return (
    <AdminShell
      title="Knowledge Base"
      compactTitle="Knowledge"
      contextTitle="Document Preview"
      contextOpen={previewDrawerOpen}
      onContextOpenChange={setPreviewDrawerOpen}
      contextPanel={
        adminService.isPrototypeMode ? (
          <DocumentPreviewDrawer
            document={selectedDoc}
            initialVersion={selectedVersion}
            busy={actionBusy}
            onPublish={handlePublish}
            onRetire={handleRetire}
            onRetryFailed={handleRetryFailed}
          />
        ) : undefined
      }
      headerActions={
        adminService.isPrototypeMode ? (
          <Button
            variant="primary"
            aria-label="Upload Document"
            leftIcon={<Upload size={16} />}
            onClick={() => setUploadOpen(true)}
          >
            <span className="sm:hidden">Upload</span>
            <span className="hidden sm:inline">Upload Document</span>
          </Button>
        ) : undefined
      }
    >
      <div className="flex flex-col gap-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-[28px] leading-[36px] font-semibold tracking-tight text-[var(--ink)]">
              Knowledge Base Management
            </h1>
            <p className="mt-1 text-[15px] leading-[22px] text-[var(--muted)]">
              Stage, preview, publish, and retire ShopNest support policies with version control.
            </p>
          </div>
        </div>

        {!adminService.isPrototypeMode ? (
          <EmptyState
            icon={<BookOpen size={22} />}
            title="Live Knowledge Base pipeline connects in Milestone 10"
            description="Your administrator session is authenticated against SQLite. Live policy upload, PDF/Markdown parsing, FTS5 indexing, and version management will connect in Milestone 10."
          />
        ) : (
          <>

        <KpiGrid>
          <KpiCard
            label="Total documents"
            value={String(counts.total)}
            denominatorLabel="policies"
            badgeText="Seeded catalog"
            badgeTone="neutral"
          />
          <KpiCard
            label="Published documents"
            value={String(counts.published)}
            denominatorLabel={`of ${counts.total}`}
            badgeText="Active"
            badgeTone="success"
          />
          <KpiCard
            label="Draft / Ready versions"
            value={String(counts.ready)}
            denominatorLabel="awaiting publish"
            badgeText="Staged"
            badgeTone="brand"
          />
          <KpiCard
            label="Failed uploads"
            value={String(counts.failed)}
            denominatorLabel="needs review"
            badgeText={counts.failed > 0 ? "Action needed" : "Healthy"}
            badgeTone={counts.failed > 0 ? "error" : "success"}
          />
        </KpiGrid>

        {/* Filters & Sort */}
        <div className="flex flex-col gap-3 rounded-[var(--radius-panel)] border border-[var(--line)] bg-[var(--panel)] p-3.5 shadow-[var(--shadow-panel)]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Tabs
              label="Filter documents by status"
              activeId={statusFilter}
              onChange={(next) => {
                setStatusFilter(next);
                setPage(1);
              }}
              tabs={[
                { id: "ALL", label: "All", count: counts.total },
                { id: "PUBLISHED", label: "Published", count: counts.published },
                { id: "READY", label: "Ready", count: counts.ready },
                { id: "FAILED", label: "Failed", count: counts.failed },
                {
                  id: "RETIRED",
                  label: "Retired",
                  count: documents.filter(
                    (d) => d.active_version === null && d.versions[0]?.status === "RETIRED"
                  ).length,
                },
              ]}
            />
          </div>

          <div className="grid gap-3 border-t border-[var(--line)] pt-3 sm:grid-cols-[1fr_190px_auto] sm:items-end">
            <SearchField
              label="Search documents"
              value={searchQuery}
              onChange={(val) => {
                setSearchQuery(val);
                setPage(1);
              }}
              placeholder="Search title or filename"
            />
            <Select
              label="Category"
              value={categoryFilter}
              onValueChange={(val) => {
                setCategoryFilter(val);
                setPage(1);
              }}
              options={[
                { value: "ALL", label: "All categories" },
                { value: "Delivery", label: "Delivery" },
                { value: "Returns & Refunds", label: "Returns & Refunds" },
                { value: "Payments & Billing", label: "Payments & Billing" },
                { value: "Orders & Warranty", label: "Orders & Warranty" },
                { value: "General", label: "General" },
              ]}
            />
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ["updated_at", "Updated"],
                  ["title", "Title"],
                  ["category", "Category"],
                ] as Array<[SortField, string]>
              ).map(([field, label]) => (
                <button
                  key={field}
                  type="button"
                  onClick={() => toggleSort(field)}
                  className="inline-flex min-h-[44px] items-center gap-1 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--canvas)] px-3 py-1.5 text-[13px] font-medium text-[var(--ink)] hover:border-[var(--field)]"
                >
                  <ArrowUpDown size={13} aria-hidden="true" />
                  <span>
                    {label} {sortField === field ? (sortAsc ? "↑" : "↓") : ""}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>

        {isError && (
          <ErrorState
            title="Unable to load knowledge documents"
            message={error instanceof Error ? error.message : "Retry in a moment."}
            onRetry={() => void refetch()}
          />
        )}

        <DataTable
          caption="ShopNest policy documents"
          columns={columns}
          rows={pagedRows}
          getRowKey={(doc) => doc.id}
          loading={isLoading}
          emptyTitle="No matching documents"
          emptyDescription="Adjust your search, status, or category filter, or upload a new policy document."
          onRowClick={(doc) => {
            setSelectedDocId(doc.id);
            setSelectedVersion(doc.versions[0]?.version ?? null);
            if (window.innerWidth < 1280) {
              setPreviewDrawerOpen(true);
            }
          }}
        />

        {filteredAndSorted.length > 0 && (
          <Pagination
            page={page}
            pageSize={pageSize}
            totalItems={filteredAndSorted.length}
            onPageChange={setPage}
          />
        )}
          </>
        )}
      </div>

      {adminService.isPrototypeMode && (
        <DocumentUploadModal
          open={uploadOpen}
          onOpenChange={setUploadOpen}
          existingDocuments={documents}
          onUpload={(input) => adminService.uploadDocument(input)}
          onUploaded={async (doc, verNum) => {
            await queryClient.invalidateQueries({ queryKey: ["admin-documents", session?.actor_id] });
            setSelectedDocId(doc.id);
            setSelectedVersion(verNum);
            if (window.innerWidth < 1280) {
              setPreviewDrawerOpen(true);
            }
            const uploadedVer = doc.versions.find((v) => v.version === verNum);
            pushToast({
              tone: uploadedVer?.status === "FAILED" ? "error" : "success",
              title:
                uploadedVer?.status === "FAILED"
                  ? `${doc.title} v${verNum} failed processing`
                  : `${doc.title} v${verNum} staged and ready`,
              description:
                uploadedVer?.status === "FAILED"
                  ? "Previous active version remains unchanged."
                  : "Inspect the preview panel before publishing.",
            });
          }}
        />
      )}
    </AdminShell>
  );
}
