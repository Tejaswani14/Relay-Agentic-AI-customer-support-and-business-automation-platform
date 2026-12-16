import { useMemo, useState } from "react";
import {
  BarChart3,
  BookOpen,
  Check,
  FileText,
  HelpCircle,
  Inbox,
  Layers,
  MessageSquare,
  Package,
  Plus,
  RefreshCw,
  Settings,
  Trash2,
} from "lucide-react";
import { AppShell } from "../layouts/AppShell";
import {
  AccessibleIcon,
  BackButton,
  Breadcrumbs,
  Button,
  Card,
  CardBody,
  CardHeader,
  ChatComposer,
  ChatMessage,
  Checkbox,
  ConfirmDialog,
  DataTable,
  EmptyState,
  ErrorState,
  IconButton,
  KpiCard,
  KpiGrid,
  ModalDialog,
  NavItem,
  Notice,
  Pagination,
  PasswordInput,
  RadioGroup,
  SearchField,
  Select,
  Skeleton,
  SkeletonCard,
  Spinner,
  StatusBadge,
  Tabs,
  TextInput,
  Textarea,
  Tooltip,
  useToast,
  type ChatCitation,
  type TableColumn,
} from "../components/ui";
import { formatIstTimestamp } from "../utils/formatters";

interface SampleCaseRow {
  id: string;
  orderRef: string;
  queue: "Shipping" | "Returns" | "Billing" | "General";
  status: "OPEN" | "IN_PROGRESS" | "RESOLVED";
  updatedAt: string;
}

const SAMPLE_ROWS: SampleCaseRow[] = [
  { id: "TCK-101", orderRef: "ORD-1042", queue: "Shipping", status: "OPEN", updatedAt: "2026-06-10T10:15:00Z" },
  { id: "TCK-102", orderRef: "ORD-2048", queue: "Shipping", status: "IN_PROGRESS", updatedAt: "2026-06-10T09:40:00Z" },
  { id: "TCK-103", orderRef: "ORD-1019", queue: "Returns", status: "RESOLVED", updatedAt: "2026-06-09T16:20:00Z" },
  { id: "TCK-104", orderRef: "—", queue: "General", status: "OPEN", updatedAt: "2026-06-09T14:05:00Z" },
  { id: "TCK-105", orderRef: "ORD-1088", queue: "Billing", status: "IN_PROGRESS", updatedAt: "2026-06-09T11:12:00Z" },
  { id: "TCK-106", orderRef: "ORD-1091", queue: "Returns", status: "RESOLVED", updatedAt: "2026-06-08T18:00:00Z" },
];

const COLOR_SWATCHES = [
  { name: "Canvas", hex: "#F6F8FB", token: "--canvas", border: true },
  { name: "Panel", hex: "#FFFFFF", token: "--panel", border: true },
  { name: "Ink", hex: "#10233B", token: "--ink" },
  { name: "Muted", hex: "#475569", token: "--muted" },
  { name: "Primary Action", hex: "#0F766E", token: "--action" },
  { name: "Hover", hex: "#115E59", token: "--hover" },
  { name: "Pressed", hex: "#134E4A", token: "--pressed" },
  { name: "Selected Tint", hex: "#CCFBF1", token: "--tint", border: true },
  { name: "Divider Line", hex: "#E2E8F0", token: "--line", border: true },
  { name: "Input Edge", hex: "#64748B", token: "--field" },
  { name: "Focus Ring", hex: "#1D4ED8", token: "--focus" },
];

const SAMPLE_CITATIONS: ChatCitation[] = [
  {
    id: "dh-3",
    label: "Delivery Help v1 · §3",
    document: "Delivery Help",
    version: 1,
    section: "3",
    excerpt:
      "If tracking shows delivered, check the delivery location and ask household members. If the parcel is still missing, contact support.",
  },
];

export default function DesignSystemPreview() {
  const { pushToast } = useToast();

  // Interactive section navigation & controls state
  const [activeNav, setActiveNav] = useState("all");
  const [loadingButton, setLoadingButton] = useState(false);

  // Form controls state
  const [orderInput, setOrderInput] = useState("ORD-1042");
  const [passwordInput, setPasswordInput] = useState("ShopNestDemo!");
  const [searchValue, setSearchValue] = useState("");
  const [summaryText, setSummaryText] = useState(
    "Tracking shows delivered on 2026-06-09, but shopper checked doorway and household members and parcel is missing."
  );
  const [queueValue, setQueueValue] = useState("Shipping");
  const [confirmChecked, setConfirmChecked] = useState(true);
  const [modeChoice, setModeChoice] = useState("lite");

  // Table & tabs state
  const [statusTab, setStatusTab] = useState("ALL");
  const [tableLoading, setTableLoading] = useState(false);
  const [page, setPage] = useState(1);
  const pageSize = 3;

  // Dialogs & citations state
  const [infoModalOpen, setInfoModalOpen] = useState(false);
  const [destructiveModalOpen, setDestructiveModalOpen] = useState(false);
  const [activeCitation, setActiveCitation] = useState<ChatCitation | null>(SAMPLE_CITATIONS[0]);
  const [dialogStatusText, setDialogStatusText] = useState("No modal action committed yet.");

  // Chat preview state
  const [composerValue, setComposerValue] = useState("");
  const [messages, setMessages] = useState([
    {
      id: "m1",
      senderRole: "shopper" as const,
      text: "Where is ORD-1042? It says delivered but I didn't receive it.",
      timestamp: formatIstTimestamp("2026-06-09T10:02:00Z"),
      deliveryState: "sent" as const,
    },
    {
      id: "m2",
      senderRole: "assistant" as const,
      text: `Order ORD-1042 is recorded as delivered on ${formatIstTimestamp("2026-06-09T10:00:00Z")}. Please check the delivery location and ask household members. If the parcel is still missing, you can request support.`,
      timestamp: formatIstTimestamp("2026-06-09T10:02:00Z"),
      deliveryState: "sent" as const,
      citations: SAMPLE_CITATIONS,
    },
    {
      id: "m3",
      senderRole: "staff" as const,
      senderLabel: "Support queue · Shipping",
      text: "We have opened a carrier trace on ORD-1042 and will update this case thread.",
      timestamp: formatIstTimestamp("2026-06-09T10:05:00Z"),
      deliveryState: "sent" as const,
    },
  ]);

  const filteredRows = useMemo(() => {
    return SAMPLE_ROWS.filter((row) => {
      const matchesTab = statusTab === "ALL" || row.status === statusTab;
      const matchesQuery =
        searchValue.trim() === "" ||
        row.id.toLowerCase().includes(searchValue.toLowerCase()) ||
        row.orderRef.toLowerCase().includes(searchValue.toLowerCase()) ||
        row.queue.toLowerCase().includes(searchValue.toLowerCase());
      return matchesTab && matchesQuery;
    });
  }, [searchValue, statusTab]);

  const pagedRows = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filteredRows.slice(start, start + pageSize);
  }, [filteredRows, page]);

  const columns: TableColumn<SampleCaseRow>[] = [
    {
      key: "id",
      header: "Case ID",
      render: (row) => <span className="font-semibold text-[var(--ink)]">{row.id}</span>,
    },
    {
      key: "orderRef",
      header: "Order",
      render: (row) => <span className="font-mono text-[13px]">{row.orderRef}</span>,
    },
    {
      key: "queue",
      header: "Queue",
      render: (row) => row.queue,
    },
    {
      key: "status",
      header: "Status",
      render: (row) => {
        if (row.status === "RESOLVED") return <StatusBadge tone="success">Resolved</StatusBadge>;
        if (row.status === "IN_PROGRESS") return <StatusBadge tone="brand">In progress</StatusBadge>;
        return <StatusBadge tone="waiting">Open</StatusBadge>;
      },
    },
    {
      key: "updatedAt",
      header: "Last updated",
      align: "right",
      render: (row) => (
        <span className="text-[var(--muted)]">{formatIstTimestamp(row.updatedAt)}</span>
      ),
    },
  ];

  const handleSimulateLoading = () => {
    setLoadingButton(true);
    window.setTimeout(() => {
      setLoadingButton(false);
      pushToast({
        tone: "success",
        title: "Component state verified",
        description: "Primary button returned to idle cleanly.",
      });
    }, 900);
  };

  const handleSendSampleMessage = () => {
    const text = composerValue.trim();
    if (!text) return;
    setMessages((prev) => [
      ...prev,
      {
        id: `m-${prev.length + 1}`,
        senderRole: "shopper",
        text,
        timestamp: "Just now",
        deliveryState: "sent",
      },
    ]);
    setComposerValue("");
  };

  const sidebarContent = (
    <nav aria-label="Design system sections" className="flex flex-col gap-1">
      <p className="px-3 py-1 text-[13px] leading-[18px] font-semibold text-[var(--muted)] uppercase tracking-wide">
        Component Groups
      </p>
      <NavItem
        label="All components"
        icon={<Layers size={16} />}
        active={activeNav === "all"}
        onClick={() => setActiveNav("all")}
      />
      <NavItem
        label="Tokens & Type"
        icon={<FileText size={16} />}
        active={activeNav === "tokens"}
        onClick={() => setActiveNav("tokens")}
      />
      <NavItem
        label="Buttons & Forms"
        icon={<Settings size={16} />}
        active={activeNav === "forms"}
        onClick={() => setActiveNav("forms")}
      />
      <NavItem
        label="Data & Tables"
        icon={<BarChart3 size={16} />}
        badge={filteredRows.length}
        active={activeNav === "data"}
        onClick={() => setActiveNav("data")}
      />
      <NavItem
        label="Dialogs & Alerts"
        icon={<Inbox size={16} />}
        active={activeNav === "feedback"}
        onClick={() => setActiveNav("feedback")}
      />
      <NavItem
        label="Chat & Evidence"
        icon={<MessageSquare size={16} />}
        active={activeNav === "chat"}
        onClick={() => setActiveNav("chat")}
      />
    </nav>
  );

  const contextPanelContent = (
    <div className="flex flex-col gap-4">
      <div>
        <h2 className="text-[16px] leading-[24px] font-semibold text-[var(--ink)]">
          Evidence &amp; Context Rail
        </h2>
        <p className="mt-0.5 text-[13px] leading-[18px] text-[var(--muted)]">
          Desktop shows this 300px rail inline; tablet and mobile open it as an accessible drawer.
        </p>
      </div>

      {activeCitation ? (
        <div className="rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--canvas)] p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13px] leading-[18px] font-semibold text-[var(--pressed)]">
              {activeCitation.document} · v{activeCitation.version} §{activeCitation.section}
            </span>
            <StatusBadge tone="success">Published</StatusBadge>
          </div>
          <p className="mt-2 text-[14px] leading-[20px] text-[var(--ink)]">
            {activeCitation.excerpt}
          </p>
        </div>
      ) : (
        <EmptyState
          icon={<BookOpen size={18} />}
          title="No citation selected"
          description="Choose a citation chip inside a chat reply to inspect the source excerpt."
        />
      )}

      <div className="border-t border-[var(--line)] pt-3">
        <p className="text-[13px] leading-[18px] font-semibold text-[var(--ink)]">
          Order verification summary
        </p>
        <dl className="mt-2 grid grid-cols-2 gap-y-1.5 text-[13px] leading-[18px]">
          <dt className="text-[var(--muted)]">Reference</dt>
          <dd className="font-mono font-medium text-[var(--ink)]">ORD-1042</dd>
          <dt className="text-[var(--muted)]">Status</dt>
          <dd className="font-medium text-[var(--ink)]">DELIVERED</dd>
          <dt className="text-[var(--muted)]">Total</dt>
          <dd className="font-medium text-[var(--ink)]">₹1,499.00</dd>
        </dl>
      </div>
    </div>
  );

  const showSection = (id: string) => activeNav === "all" || activeNav === id;

  return (
    <AppShell
      title="Relay Design System"
      compactTitle="Relay UI"
      subtitle="ShopNest Support & Automation UI · Milestone 02"
      modeLabel="Dev preview only"
      modeTone="waiting"
      sidebar={sidebarContent}
      sidebarTitle="Design System"
      contextPanel={contextPanelContent}
      contextTitle="Evidence Drawer"
      headerActions={
        <div className="flex items-center gap-2">
          <Tooltip content="Reset all sample preview controls">
            <IconButton
              label="Reset preview controls"
              variant="secondary"
              icon={<RefreshCw size={18} />}
              onClick={() => {
                setActiveNav("all");
                setSearchValue("");
                setStatusTab("ALL");
                setPage(1);
                pushToast({ tone: "info", title: "Preview state reset" });
              }}
            />
          </Tooltip>
          <div className="hidden sm:block">
            <Button variant="primary" leftIcon={<Plus size={16} />} onClick={() => setInfoModalOpen(true)}>
              Open dialog
            </Button>
          </div>
        </div>
      }
      banner={
        <Notice tone="waiting" title="Development-only Design System Preview">
          This route is compiled only in Vite dev mode (<code>import.meta.env.DEV</code>) and excluded from
          production builds. Sample data shown below is illustrative UI fixture content.
        </Notice>
      }
    >
      <div className="flex flex-col gap-6">
        {/* Page Header */}
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Breadcrumbs
              items={[
                { label: "Relay", onClick: () => setActiveNav("all") },
                { label: "Milestone 02" },
                { label: "Design System" },
              ]}
            />
            {activeNav !== "all" && (
              <BackButton label="Show all sections" onClick={() => setActiveNav("all")} />
            )}
          </div>
          <h1 className="text-[28px] leading-[36px] font-semibold tracking-tight text-[var(--ink)]">
            Enterprise UI Foundations &amp; Accessible Controls
          </h1>
          <p className="max-w-[760px] text-[16px] leading-[24px] text-[var(--muted)]">
            Calm <code>#F6F8FB</code> canvas, crisp <code>#FFFFFF</code> surfaces, deep navy{" "}
            <code>#10233B</code> ink, teal <code>#0F766E</code> primary actions, 44px touch targets,
            and WCAG AA focus indicators.
          </p>
        </div>

        {/* 1. Tokens & Typography */}
        {showSection("tokens") && (
          <Card>
            <CardHeader
              title="Colour Tokens & Typography"
              description="Central CSS custom properties defined in styles/tokens.css"
            />
            <CardBody className="flex flex-col gap-6">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
                {COLOR_SWATCHES.map((swatch) => (
                  <div
                    key={swatch.token}
                    className="rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--panel)] p-2.5"
                  >
                    <div
                      className="h-10 w-full rounded-[8px]"
                      style={{
                        backgroundColor: swatch.hex,
                        border: swatch.border ? "1px solid var(--line)" : undefined,
                      }}
                    />
                    <p className="mt-2 text-[14px] leading-[20px] font-semibold text-[var(--ink)]">
                      {swatch.name}
                    </p>
                    <p className="font-mono text-[12px] leading-[16px] text-[var(--muted)]">
                      {swatch.hex} · {swatch.token}
                    </p>
                  </div>
                ))}
              </div>

              <div className="grid gap-3 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--canvas)] p-4">
                <p className="text-[28px] leading-[36px] font-semibold text-[var(--ink)]">
                  Page title — 28/36 px Semibold
                </p>
                <p className="text-[20px] leading-[28px] font-semibold text-[var(--ink)]">
                  Section heading — 20/28 px Semibold
                </p>
                <p className="text-[16px] leading-[24px] text-[var(--ink)]">
                  Body and chat message text — 16/24 px Regular
                </p>
                <p className="text-[14px] leading-[20px] font-medium text-[var(--muted)]">
                  Form label &amp; secondary button — 14/20 px Medium
                </p>
                <p className="text-[13px] leading-[18px] text-[var(--muted)]">
                  Metadata, timestamps &amp; sample denominators — 13/18 px Regular
                </p>
              </div>
            </CardBody>
          </Card>
        )}

        {/* 2. Buttons & Form Controls */}
        {showSection("forms") && (
          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader
                title="Buttons & Interaction States"
                description="44px minimum height, 10px corners, stable loading width"
              />
              <CardBody className="flex flex-col gap-4">
                <div className="flex flex-wrap items-center gap-3">
                  <Button
                    variant="primary"
                    loading={loadingButton}
                    loadingLabel="Creating ticket…"
                    onClick={handleSimulateLoading}
                  >
                    Confirm &amp; create
                  </Button>
                  <Button variant="secondary" leftIcon={<BookOpen size={16} />}>
                    View source
                  </Button>
                  <Button variant="quiet">Cancel</Button>
                  <Button
                    variant="destructive"
                    leftIcon={<Trash2 size={16} />}
                    onClick={() => setDestructiveModalOpen(true)}
                  >
                    Retire version
                  </Button>
                </div>

                <div className="flex flex-wrap items-center gap-3 border-t border-[var(--line)] pt-4">
                  <Button variant="primary" disabled>
                    Disabled primary
                  </Button>
                  <Tooltip content="Need help? Opens keyboard guidance">
                    <IconButton label="Help information" variant="secondary" icon={<HelpCircle size={18} />} />
                  </Tooltip>
                  <AccessibleIcon icon={Package} label="Verified parcel icon" className="text-[var(--action)]" />
                  <span className="text-[13px] leading-[18px] text-[var(--muted)]">
                    Accessible icon + tooltip trigger
                  </span>
                </div>
              </CardBody>
            </Card>

            <Card>
              <CardHeader
                title="Inputs, Select & Selection Controls"
                description="Crisp #64748B field boundaries with inline validation"
              />
              <CardBody className="flex flex-col gap-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <TextInput
                    label="Order reference"
                    value={orderInput}
                    onChange={(e) => setOrderInput(e.target.value)}
                    hint="Format: ORD-XXXX"
                    error={
                      orderInput.trim().length > 0 && !orderInput.startsWith("ORD-")
                        ? "Must start with ORD-"
                        : undefined
                    }
                    required
                  />
                  <PasswordInput
                    label="Account password"
                    value={passwordInput}
                    onChange={(e) => setPasswordInput(e.target.value)}
                    hint="Toggle visibility with eye button"
                  />
                </div>

                <Select
                  label="Support queue"
                  value={queueValue}
                  onValueChange={setQueueValue}
                  options={[
                    { value: "Shipping", label: "Shipping (Delayed or missing parcel)" },
                    { value: "Returns", label: "Returns (7-day return & exchange)" },
                    { value: "Billing", label: "Billing (Payments & refunds)" },
                    { value: "General", label: "General support" },
                  ]}
                />

                <Textarea
                  label="Editable ticket summary"
                  value={summaryText}
                  onChange={(e) => setSummaryText(e.target.value)}
                  rows={2}
                />

                <Checkbox
                  label="Share verified order context with support"
                  description="Confirmation creates one ticket in the selected queue."
                  checked={confirmChecked}
                  onCheckedChange={setConfirmChecked}
                />

                <RadioGroup
                  label="Runtime profile"
                  value={modeChoice}
                  onValueChange={setModeChoice}
                  orientation="horizontal"
                  options={[
                    { value: "lite", label: "Guided support (Lite)" },
                    { value: "local_ai", label: "Local AI (Ollama)" },
                  ]}
                />
              </CardBody>
            </Card>
          </div>
        )}

        {/* 3. KPI Cards, Status Badges, Table & Pagination */}
        {showSection("data") && (
          <Card>
            <CardHeader
              title="KPIs, Badges, Table & Pagination"
              description="Tabular numerals, explicit sample denominators, and accessible data tables"
              action={
                <Button
                  variant="secondary"
                  onClick={() => setTableLoading((prev) => !prev)}
                >
                  {tableLoading ? "Show loaded rows" : "Preview table skeleton"}
                </Button>
              }
            />
            <CardBody className="flex flex-col gap-5">
              <KpiGrid>
                <KpiCard
                  label="Handoff rate"
                  value="25.0%"
                  denominatorLabel="1 / 4 chats"
                  badgeText="Sample fixture"
                  badgeTone="brand"
                />
                <KpiCard
                  label="Helpful ratings"
                  value="66.7%"
                  denominatorLabel="2 / 3 ratings"
                  badgeText="Published"
                  badgeTone="success"
                />
                <KpiCard
                  label="Fallback turns"
                  value="0.0%"
                  denominatorLabel="0 / 12 bot turns"
                  badgeText="Lite mode"
                  badgeTone="waiting"
                />
                <KpiCard
                  label="Empty cohort metric"
                  value={null}
                  denominatorLabel="0 / 0 ratings"
                  badgeText="Zero denominator"
                  badgeTone="neutral"
                  footnote="Displays 'No data' instead of 0%."
                />
              </KpiGrid>

              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge tone="success">Published</StatusBadge>
                <StatusBadge tone="waiting">Waiting for rep</StatusBadge>
                <StatusBadge tone="error">Indexing failed</StatusBadge>
                <StatusBadge tone="brand">Bot active</StatusBadge>
                <StatusBadge tone="neutral">Retired</StatusBadge>
              </div>

              <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                <Tabs
                  label="Case status filter"
                  activeId={statusTab}
                  onChange={(next) => {
                    setStatusTab(next);
                    setPage(1);
                  }}
                  tabs={[
                    { id: "ALL", label: "All", count: SAMPLE_ROWS.length },
                    { id: "OPEN", label: "Open", count: 2 },
                    { id: "IN_PROGRESS", label: "In progress", count: 2 },
                    { id: "RESOLVED", label: "Resolved", count: 2 },
                  ]}
                />
                <div className="w-full sm:w-72">
                  <SearchField
                    label="Filter sample cases"
                    value={searchValue}
                    onChange={(next) => {
                      setSearchValue(next);
                      setPage(1);
                    }}
                    placeholder="Search ID, order, or queue…"
                  />
                </div>
              </div>

              <DataTable
                caption="Sample support queue table"
                columns={columns}
                rows={pagedRows}
                getRowKey={(row) => row.id}
                loading={tableLoading}
                emptyTitle="No matching sample cases"
                emptyDescription="Try clearing the search query or switching back to All statuses."
                onRowClick={(row) =>
                  pushToast({
                    tone: "info",
                    title: `Selected ${row.id}`,
                    description: `Queue: ${row.queue} · Order: ${row.orderRef}`,
                  })
                }
              />

              <Pagination
                page={page}
                pageSize={pageSize}
                totalItems={filteredRows.length}
                onPageChange={setPage}
              />
            </CardBody>
          </Card>
        )}

        {/* 4. Dialogs, Toasts, Skeletons, Empty & Error States */}
        {showSection("feedback") && (
          <Card>
            <CardHeader
              title="Dialogs, Notices, Toasts & Recovery States"
              description="Escape closes dialogs without committing; destructive dialogs focus Cancel first"
            />
            <CardBody className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center gap-3">
                <Button variant="primary" onClick={() => setInfoModalOpen(true)}>
                  Open ticket preview modal
                </Button>
                <Button variant="destructive" onClick={() => setDestructiveModalOpen(true)}>
                  Open destructive retire dialog
                </Button>
                <Button
                  variant="secondary"
                  onClick={() =>
                    pushToast({
                      tone: "info",
                      title: "Ticket draft saved",
                      description: "Inline summary updated (version 2).",
                    })
                  }
                >
                  Trigger info toast
                </Button>
                <Button
                  variant="secondary"
                  onClick={() =>
                    pushToast({
                      tone: "error",
                      title: "Version conflict detected",
                      description: "Refresh case before replying.",
                    })
                  }
                >
                  Trigger error toast
                </Button>
              </div>

              <p className="text-[14px] leading-[20px] text-[var(--muted)]" data-testid="dialog-status">
                Dialog state: <strong className="text-[var(--ink)]">{dialogStatusText}</strong>
              </p>

              <div className="grid gap-4 md:grid-cols-2">
                <Notice tone="success" title="Policy version v1 published">
                  Delivery Help §3 is active and ready for citation checks.
                </Notice>
                <ErrorState
                  title="Local AI unavailable — Guided support active"
                  message="Ollama did not respond within timeout. Returned verified excerpt from Delivery Help §3."
                  onRetry={() =>
                    pushToast({ tone: "info", title: "Retrying local health check…" })
                  }
                />
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <SkeletonCard />
                <div className="flex flex-col justify-between gap-3 rounded-[var(--radius-panel)] border border-[var(--line)] bg-[var(--panel)] p-4">
                  <div className="flex items-center gap-3">
                    <Spinner size="md" label="Checking order status" />
                    <span className="text-[14px] leading-[20px] font-medium text-[var(--ink)]">
                      Checking order ORD-1042…
                    </span>
                  </div>
                  <Skeleton className="h-4 w-full" />
                  <Skeleton className="h-4 w-4/5" />
                </div>
              </div>
            </CardBody>
          </Card>
        )}

        {/* 5. Chat Messages & Composer */}
        {showSection("chat") && (
          <Card>
            <CardHeader
              title="Chat Timeline & Composer"
              description="Plain-text bubbles, clickable policy citations, Enter to send, Shift+Enter for newline"
            />
            <CardBody className="flex flex-col gap-4">
              <div className="flex max-w-[760px] flex-col gap-4 rounded-[var(--radius-panel)] border border-[var(--line)] bg-[var(--canvas)] p-4">
                {messages.map((msg) => (
                  <ChatMessage
                    key={msg.id}
                    senderRole={msg.senderRole}
                    senderLabel={"senderLabel" in msg ? msg.senderLabel : undefined}
                    text={msg.text}
                    timestamp={msg.timestamp}
                    deliveryState={msg.deliveryState}
                    citations={"citations" in msg ? msg.citations : undefined}
                    onSelectCitation={(citation) => {
                      setActiveCitation(citation);
                      pushToast({
                        tone: "info",
                        title: `Opened ${citation.label}`,
                        description: "Excerpt shown in the Evidence rail.",
                      });
                    }}
                  />
                ))}
                <ChatMessage
                  senderRole="shopper"
                  text="This message failed while offline; input can be retried."
                  timestamp="10:06 UTC"
                  deliveryState="failed"
                  onRetry={() =>
                    pushToast({ tone: "info", title: "Retry action triggered" })
                  }
                />
              </div>

              <div className="max-w-[760px]">
                <ChatComposer
                  value={composerValue}
                  onChange={setComposerValue}
                  onSubmit={handleSendSampleMessage}
                  recipientLabel="Relay assistant (sample preview)"
                />
              </div>
            </CardBody>
          </Card>
        )}
      </div>

      {/* Standard Confirmation / Preview Modal */}
      <ModalDialog
        open={infoModalOpen}
        onOpenChange={setInfoModalOpen}
        title="Confirm support ticket"
        description="Review the verified order and summary before submitting to the Shipping queue."
        footer={
          <>
            <Button
              variant="quiet"
              onClick={() => {
                setInfoModalOpen(false);
                setDialogStatusText("Preview dialog cancelled without saving.");
              }}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              leftIcon={<Check size={16} />}
              onClick={() => {
                setInfoModalOpen(false);
                setDialogStatusText("Preview dialog confirmed.");
                pushToast({ tone: "success", title: "Preview confirmed" });
              }}
            >
              Confirm and create ticket
            </Button>
          </>
        }
      >
        <div className="rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--canvas)] p-3 text-[14px] leading-[20px]">
          <p>
            <strong>Queue:</strong> {queueValue}
          </p>
          <p className="mt-1">
            <strong>Order:</strong> {orderInput}
          </p>
          <p className="mt-1 text-[var(--muted)]">{summaryText}</p>
        </div>
      </ModalDialog>

      {/* Destructive Confirmation Dialog (Focuses Cancel first per PRD.md §1.2) */}
      <ConfirmDialog
        open={destructiveModalOpen}
        onOpenChange={setDestructiveModalOpen}
        title="Retire Delivery Help (Version 1)?"
        description="Retired policy versions remain attached to historical tickets but will no longer be retrieved for new answers."
        confirmLabel="Retire version"
        tone="destructive"
        onConfirm={() => {
          setDestructiveModalOpen(false);
          setDialogStatusText("Destructive confirmation accepted.");
          pushToast({ tone: "error", title: "Sample retire confirmed" });
        }}
      />
    </AppShell>
  );
}
