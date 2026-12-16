import { lazy, Suspense, useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { BarChart3, RotateCcw, Table2 } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { AdminShell } from "../components/admin/AdminShell";
import {
  Button,
  Card,
  CardBody,
  DataTable,
  EmptyState,
  ErrorState,
  KpiCard,
  KpiGrid,
  Notice,
  Select,
  SkeletonCard,
  StatusBadge,
  TextInput,
} from "../components/ui";
import type { AnalyticsFilters } from "../services/adminService";
import { useSupportApp } from "../services/ServiceContext";

const ReportsChartsGrid = lazy(() =>
  import("../components/admin/ReportsChartsGrid").then((m) => ({
    default: m.ReportsChartsGrid,
  }))
);

const DEFAULT_FILTERS: AnalyticsFilters = {
  from: "2026-06-01",
  to: "2026-06-10",
  mode: "all",
  origin: "all",
};

function formatPercent(value: number | null): string | null {
  if (value === null) return null;
  return `${value.toFixed(1)}%`;
}

function formatLatency(ms: number | null): string | null {
  if (ms === null) return null;
  return ms >= 1000 ? `${(ms / 1000).toFixed(2)} s` : `${ms} ms`;
}

export function ReportsPage() {
  const { adminService, session } = useSupportApp();
  const [searchParams, setSearchParams] = useSearchParams();
  const [filters, setFilters] = useState<AnalyticsFilters>(DEFAULT_FILTERS);
  const [showDataTables, setShowDataTables] = useState(false);

  useEffect(() => {
    if (import.meta.env.DEV && searchParams.get("devEmptyRange") === "1") {
      setFilters((prev) => ({ ...prev, from: "2026-06-20", to: "2026-06-25" }));
    }
  }, [searchParams]);

  const {
    data: report,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ["admin-analytics", session?.actor_id, filters],
    queryFn: () => adminService.getAnalytics(filters),
    enabled: Boolean(session && adminService.isPrototypeMode),
  });

  const resetFilters = () => {
    setFilters(DEFAULT_FILTERS);
    if (searchParams.has("devEmptyRange")) {
      const next = new URLSearchParams(searchParams);
      next.delete("devEmptyRange");
      setSearchParams(next, { replace: true });
    }
  };

  return (
    <AdminShell
      title="AI & Support Reports"
      compactTitle="Reports"
      modeLabel="Analytics"
      modeTone="neutral"
      headerActions={
        adminService.isPrototypeMode ? (
          <Button
            variant="secondary"
            aria-label={showDataTables ? "Show charts" : "Accessible tables"}
            leftIcon={showDataTables ? <BarChart3 size={15} /> : <Table2 size={15} />}
            onClick={() => setShowDataTables((prev) => !prev)}
          >
            <span className="sm:hidden">{showDataTables ? "Charts" : "Tables"}</span>
            <span className="hidden sm:inline">
              {showDataTables ? "Show charts" : "Accessible tables"}
            </span>
          </Button>
        ) : undefined
      }
    >
      <div className="flex flex-col gap-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-[28px] leading-[36px] font-semibold tracking-tight text-[var(--ink)]">
              Performance &amp; Resolution Analytics
            </h1>
            <p className="mt-1 text-[15px] leading-[22px] text-[var(--muted)]">
              {adminService.isPrototypeMode
                ? "All metrics and charts below are calculated from the filtered prototype sample dataset."
                : "Administrator analytics and resolution reporting."}
            </p>
          </div>
          {adminService.isPrototypeMode && (
            <StatusBadge tone="waiting">Sample prototype dataset · IST dates</StatusBadge>
          )}
        </div>

        {!adminService.isPrototypeMode ? (
          <EmptyState
            icon={<BarChart3 size={22} />}
            title="Live analytics reporting connects in Milestone 15"
            description="Sample metrics and charts are excluded in live API mode so prototype data is never presented as real metrics. Database-backed reporting connects in Milestone 15."
          />
        ) : (
          <>

        {/* Filters */}
        <Card>
          <CardBody className="flex flex-col gap-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <TextInput
                label="From date"
                type="date"
                value={filters.from}
                onChange={(e) =>
                  setFilters((prev) => ({ ...prev, from: e.target.value }))
                }
              />
              <TextInput
                label="To date"
                type="date"
                value={filters.to}
                onChange={(e) =>
                  setFilters((prev) => ({ ...prev, to: e.target.value }))
                }
              />
              <Select
                label="Runtime mode"
                value={filters.mode}
                onValueChange={(value) =>
                  setFilters((prev) => ({
                    ...prev,
                    mode: value as AnalyticsFilters["mode"],
                  }))
                }
                options={[
                  { value: "all", label: "All modes" },
                  { value: "lite", label: "Lite (Guided support)" },
                  { value: "local_ai", label: "Local AI" },
                ]}
              />
              <Select
                label="Data origin"
                value={filters.origin}
                onValueChange={(value) =>
                  setFilters((prev) => ({
                    ...prev,
                    origin: value as AnalyticsFilters["origin"],
                  }))
                }
                options={[
                  { value: "all", label: "All sample records (Seed + Live tag)" },
                  { value: "seed", label: "Sample baseline (Seed tag)" },
                  { value: "live", label: "Simulated live sample (Live tag)" },
                ]}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[13px] text-[var(--muted)]">Quick range:</span>
                <Button
                  variant="quiet"
                  onClick={() =>
                    setFilters((prev) => ({ ...prev, from: "2026-06-01", to: "2026-06-10" }))
                  }
                >
                  All (1–10 Jun)
                </Button>
                <Button
                  variant="quiet"
                  onClick={() =>
                    setFilters((prev) => ({ ...prev, from: "2026-06-06", to: "2026-06-10" }))
                  }
                >
                  Last 5 days
                </Button>
              </div>
              <Button variant="secondary" leftIcon={<RotateCcw size={14} />} onClick={resetFilters}>
                Reset filters
              </Button>
            </div>
          </CardBody>
        </Card>

        {isLoading && (
          <KpiGrid>
            <SkeletonCard />
            <SkeletonCard />
            <SkeletonCard />
            <SkeletonCard />
          </KpiGrid>
        )}

        {isError && (
          <ErrorState
            title="Unable to load analytics"
            message={error instanceof Error ? error.message : "Retry in a moment."}
            onRetry={() => void refetch()}
          />
        )}

        {report && (
          <>
            <Notice tone="info">
              All records below—including entries tagged <strong>live</strong> for filter testing—are
              deterministic prototype sample data. Self-service resolution counts only explicit
              shopper-confirmed resolutions without a ticket. Response time (Mean and nearest-rank
              P95) measures <strong>first automated bot reply latency</strong> across identical
              samples (<code>n = {report.total_conversations}</code>). Zero denominators display{" "}
              <strong>No data</strong>.
            </Notice>

            {/* 8 KPI Cards */}
            <KpiGrid>
              <KpiCard
                label="Total conversations"
                value={String(report.total_conversations)}
                denominatorLabel="sample cohort"
                badgeText={
                  filters.origin === "all"
                    ? "Sample (All)"
                    : filters.origin === "live"
                      ? "Sample (Live tag)"
                      : "Sample (Seed tag)"
                }
                badgeTone="neutral"
              />
              <KpiCard
                label="Self-service resolution"
                value={formatPercent(report.self_service_rate)}
                denominatorLabel={`${report.self_service_solved_count} / ${report.total_conversations} chats`}
                badgeText="Explicit solved"
                badgeTone="success"
              />
              <KpiCard
                label="Human escalation rate"
                value={formatPercent(report.escalation_rate)}
                denominatorLabel={`${report.escalated_count} / ${report.total_conversations} chats`}
                badgeText="Handoffs"
                badgeTone="waiting"
              />
              <KpiCard
                label="Helpful feedback rate"
                value={formatPercent(report.helpful_rate)}
                denominatorLabel={`${report.helpful_count} / ${report.total_ratings} ratings`}
                badgeText="Helpful votes"
                badgeTone="brand"
              />
              <KpiCard
                label="Average first response"
                value={formatLatency(report.avg_latency_ms)}
                denominatorLabel={`first bot reply · n = ${report.total_conversations}`}
                badgeText="Mean"
                badgeTone="neutral"
              />
              <KpiCard
                label="P95 first response"
                value={formatLatency(report.p95_latency_ms)}
                denominatorLabel={`nearest-rank p95 · n = ${report.total_conversations}`}
                badgeText={
                  report.p95_latency_ms !== null && report.p95_latency_ms <= 10000
                    ? "Within 10s target"
                    : "Target check"
                }
                badgeTone={
                  report.p95_latency_ms !== null && report.p95_latency_ms <= 10000
                    ? "success"
                    : "neutral"
                }
              />
              <KpiCard
                label="Fallback rate"
                value={formatPercent(report.fallback_rate)}
                denominatorLabel={`${report.fallback_turns} / ${report.total_bot_turns} bot turns`}
                badgeText="Safe fallback"
                badgeTone="waiting"
              />
              <KpiCard
                label="Unresolved conversations"
                value={String(report.unresolved_count)}
                denominatorLabel={
                  report.unresolved_rate !== null
                    ? `${report.unresolved_rate.toFixed(1)}% of ${report.total_conversations}`
                    : "0 chats"
                }
                badgeText={report.unresolved_count > 0 ? "Needs review" : "Clear"}
                badgeTone={report.unresolved_count > 0 ? "error" : "success"}
              />
            </KpiGrid>

            {report.total_conversations === 0 ? (
              <EmptyState
                icon={<BarChart3 size={22} />}
                title="No data for selected filters"
                description="No prototype conversations matched this date range, mode, and origin combination."
                action={
                  <Button variant="primary" onClick={resetFilters}>
                    Reset filters
                  </Button>
                }
              />
            ) : showDataTables ? (
              <div className="flex flex-col gap-5">
                <DataTable
                  caption="Daily conversation volume and latency breakdown"
                  rows={report.daily_volume}
                  getRowKey={(r) => r.date}
                  columns={[
                    { key: "date", header: "Date (IST)", render: (r) => r.label },
                    { key: "total", header: "Total", align: "right", render: (r) => r.total },
                    { key: "ai", header: "AI solved", align: "right", render: (r) => r.ai_resolved },
                    {
                      key: "human",
                      header: "Human assisted",
                      align: "right",
                      render: (r) => r.human_assisted,
                    },
                    {
                      key: "unresolved",
                      header: "Unresolved",
                      align: "right",
                      render: (r) => r.unresolved,
                    },
                    {
                      key: "avg",
                      header: "Avg latency",
                      align: "right",
                      render: (r) => formatLatency(r.avg_ms) ?? "No data",
                    },
                    {
                      key: "p95",
                      header: "P95 latency",
                      align: "right",
                      render: (r) => formatLatency(r.p95_ms) ?? "No data",
                    },
                  ]}
                />

                <div className="grid gap-5 lg:grid-cols-2">
                  <DataTable
                    caption="Customer intent distribution"
                    rows={report.intent_distribution}
                    getRowKey={(r) => r.label}
                    columns={[
                      { key: "label", header: "Intent", render: (r) => r.label },
                      { key: "count", header: "Conversations", align: "right", render: (r) => r.count },
                    ]}
                  />
                  <DataTable
                    caption="Most common customer issues"
                    rows={report.issue_distribution}
                    getRowKey={(r) => r.label}
                    columns={[
                      { key: "label", header: "Issue topic", render: (r) => r.label },
                      { key: "count", header: "Conversations", align: "right", render: (r) => r.count },
                    ]}
                  />
                </div>
              </div>
            ) : (
              <Suspense
                fallback={
                  <KpiGrid>
                    <SkeletonCard />
                    <SkeletonCard />
                  </KpiGrid>
                }
              >
                <ReportsChartsGrid report={report} />
              </Suspense>
            )}
          </>
        )}
          </>
        )}
      </div>
    </AdminShell>
  );
}
