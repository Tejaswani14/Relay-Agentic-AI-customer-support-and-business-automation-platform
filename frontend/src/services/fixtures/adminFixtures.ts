import type { KnowledgeDocumentRecord } from "../adminService";

export const INITIAL_DOCUMENTS: KnowledgeDocumentRecord[] = [
  {
    id: "DOC-01",
    title: "Delivery Help",
    category: "Delivery",
    active_version: 1,
    latest_version: 1,
    updated_at: "2026-06-01T08:00:00Z",
    versions: [
      {
        version: 1,
        status: "PUBLISHED",
        file_name: "10_delivery_help.md",
        file_size_bytes: 642,
        file_type: "md",
        checksum: "sha256-dh-v1-a1b2c3",
        section_headings: [
          "1. Find an order",
          "2. Delivery delay",
          "3. Marked delivered but not received",
        ],
        extracted_preview:
          "## 1. Find an order\nSign in and enter your order number. We show the latest recorded status.\n\n## 2. Delivery delay\nIf a recorded delivery estimate has passed, contact support with your order number. If no estimate is available, we cannot confirm a delivery date.\n\n## 3. Marked delivered but not received\nIf tracking shows delivered, check the delivery location and ask household members. If the parcel is still missing, contact support.",
        simulated_chunk_count: 3,
        error_message: null,
        created_at: "2026-06-01T07:55:00Z",
        published_at: "2026-06-01T08:00:00Z",
      },
    ],
  },
  {
    id: "DOC-02",
    title: "Returns Policy",
    category: "Returns & Refunds",
    active_version: 1,
    latest_version: 1,
    updated_at: "2026-06-02T09:15:00Z",
    versions: [
      {
        version: 1,
        status: "PUBLISHED",
        file_name: "02_returns.md",
        file_size_bytes: 780,
        file_type: "md",
        checksum: "sha256-ret-v1-d4e5f6",
        section_headings: [
          "1. 7-day return and exchange window",
          "2. Item condition and packaging",
          "3. Final-sale exclusions",
        ],
        extracted_preview:
          "## 1. 7-day return and exchange window\nDay of recorded delivery is day 0. Requests remain eligible until 23:59:59 IST on day 7.\n\n## 2. Item condition and packaging\nItems must be unused with original packaging intact.\n\n## 3. Final-sale exclusions\nFinal-sale items are ineligible for ordinary returns; damaged or missing parcels receive separate review.",
        simulated_chunk_count: 3,
        error_message: null,
        created_at: "2026-06-02T09:10:00Z",
        published_at: "2026-06-02T09:15:00Z",
      },
    ],
  },
  {
    id: "DOC-03",
    title: "Refunds Policy",
    category: "Returns & Refunds",
    active_version: 1,
    latest_version: 1,
    updated_at: "2026-06-02T10:30:00Z",
    versions: [
      {
        version: 1,
        status: "PUBLISHED",
        file_name: "03_refunds.md",
        file_size_bytes: 540,
        file_type: "md",
        checksum: "sha256-ref-v1-g7h8i9",
        section_headings: ["1. Approval after inspection", "2. Refund processing window"],
        extracted_preview:
          "## 1. Approval after inspection\nRefund timing begins once a returned item passes inspection and is approved.\n\n## 2. Refund processing window\nStandard refunds take 5 to 7 business days (Monday to Friday) to reach the original payment method.",
        simulated_chunk_count: 2,
        error_message: null,
        created_at: "2026-06-02T10:25:00Z",
        published_at: "2026-06-02T10:30:00Z",
      },
    ],
  },
  {
    id: "DOC-04",
    title: "Shipping Rates",
    category: "Delivery",
    active_version: 1,
    latest_version: 1,
    updated_at: "2026-06-03T06:45:00Z",
    versions: [
      {
        version: 1,
        status: "PUBLISHED",
        file_name: "04_shipping.md",
        file_size_bytes: 510,
        file_type: "md",
        checksum: "sha256-shp-v1-j1k2l3",
        section_headings: ["1. Standard shipping fee", "2. Free shipping threshold"],
        extracted_preview:
          "## 1. Standard shipping fee\nOrders with a merchandise subtotal below ₹999 incur a flat ₹49 shipping fee.\n\n## 2. Free shipping threshold\nOrders at or above ₹999 merchandise subtotal qualify for free standard shipping.",
        simulated_chunk_count: 2,
        error_message: null,
        created_at: "2026-06-03T06:40:00Z",
        published_at: "2026-06-03T06:45:00Z",
      },
    ],
  },
  {
    id: "DOC-05",
    title: "Order Cancellation",
    category: "Orders & Warranty",
    active_version: 1,
    latest_version: 2,
    updated_at: "2026-06-09T11:20:00Z",
    versions: [
      {
        version: 2,
        status: "READY",
        file_name: "05_cancellation_v2.md",
        file_size_bytes: 695,
        file_type: "md",
        checksum: "sha256-can-v2-m4n5o6",
        section_headings: [
          "1. Eligible pre-shipment statuses",
          "2. Orders already in transit",
        ],
        extracted_preview:
          "## 1. Eligible pre-shipment statuses\nOrders in PLACED or PROCESSING status may be reviewed for cancellation before dispatch.\n\n## 2. Orders already in transit\nOnce an order has shipped, cancellation is unavailable; use our 7-day return flow after delivery.",
        simulated_chunk_count: 2,
        error_message: null,
        created_at: "2026-06-09T11:20:00Z",
        published_at: null,
      },
      {
        version: 1,
        status: "PUBLISHED",
        file_name: "05_cancellation.md",
        file_size_bytes: 580,
        file_type: "md",
        checksum: "sha256-can-v1-p7q8r9",
        section_headings: ["1. Cancellation eligibility"],
        extracted_preview:
          "## 1. Cancellation eligibility\nCancellation requests are accepted only while orders remain in PLACED or PROCESSING status.",
        simulated_chunk_count: 1,
        error_message: null,
        created_at: "2026-06-01T09:00:00Z",
        published_at: "2026-06-01T09:05:00Z",
      },
    ],
  },
  {
    id: "DOC-06",
    title: "Warranty & Damage",
    category: "Orders & Warranty",
    active_version: 1,
    latest_version: 2,
    updated_at: "2026-06-09T13:10:00Z",
    versions: [
      {
        version: 2,
        status: "FAILED",
        file_name: "warranty_scanned_copy.pdf",
        file_size_bytes: 1843200,
        file_type: "pdf",
        checksum: "sha256-war-v2-scanerr",
        section_headings: [],
        extracted_preview: "",
        simulated_chunk_count: 0,
        error_message:
          "No searchable text found in uploaded PDF scan. Upload a text-based PDF or UTF-8 Markdown file; version 1 remains active.",
        created_at: "2026-06-09T13:10:00Z",
        published_at: null,
      },
      {
        version: 1,
        status: "PUBLISHED",
        file_name: "09_damage.md",
        file_size_bytes: 615,
        file_type: "md",
        checksum: "sha256-war-v1-s1t2u3",
        section_headings: ["1. 48-hour damage reporting", "2. Manufacturer warranty"],
        extracted_preview:
          "## 1. 48-hour damage reporting\nReport transit damage within 48 hours of recorded delivery. Later reports require specialist review.\n\n## 2. Manufacturer warranty\nWarranty coverage follows product-specific durations with proof of purchase.",
        simulated_chunk_count: 2,
        error_message: null,
        created_at: "2026-06-01T10:00:00Z",
        published_at: "2026-06-01T10:15:00Z",
      },
    ],
  },
  {
    id: "DOC-07",
    title: "Payment Methods",
    category: "Payments & Billing",
    active_version: null,
    latest_version: 1,
    updated_at: "2026-06-04T12:00:00Z",
    versions: [
      {
        version: 1,
        status: "RETIRED",
        file_name: "07_payments_legacy.md",
        file_size_bytes: 490,
        file_type: "md",
        checksum: "sha256-pay-v1-v4w5x6",
        section_headings: ["1. Accepted payment options"],
        extracted_preview:
          "## 1. Accepted payment options\nShopNest accepts UPI, cards, and Cash on Delivery. Support staff never ask for OTPs or PINs.",
        simulated_chunk_count: 1,
        error_message: null,
        created_at: "2026-06-01T11:00:00Z",
        published_at: "2026-06-01T11:10:00Z",
      },
    ],
  },
];

export interface AnalyticsConversationRecord {
  id: string;
  ist_date: string; // YYYY-MM-DD in Asia/Kolkata
  origin: "seed" | "live";
  effective_mode: "lite" | "local_ai";
  intent: "Order lookup" | "Policy question" | "Mixed" | "Human handoff" | "Other";
  issue:
    | "Missing parcel"
    | "Delivery delay"
    | "Return window"
    | "Refund status"
    | "Order cancellation"
    | "Payment issue";
  self_service_solved: boolean;
  escalated: boolean;
  unresolved: boolean;
  bot_turns: number;
  fallback_turns: number;
  feedback: "helpful" | "not_helpful" | null;
  latency_ms: number;
}

/**
 * Deterministic 36-conversation analytics baseline spanning 2026-06-01 through 2026-06-10.
 * All KPIs and chart series on /reports are computed directly from filtered subsets of this array.
 */
export const ANALYTICS_RECORDS: AnalyticsConversationRecord[] = [
  { id: "c01", ist_date: "2026-06-01", origin: "seed", effective_mode: "lite", intent: "Order lookup", issue: "Delivery delay", self_service_solved: true, escalated: false, unresolved: false, bot_turns: 2, fallback_turns: 0, feedback: "helpful", latency_ms: 420 },
  { id: "c02", ist_date: "2026-06-01", origin: "seed", effective_mode: "lite", intent: "Policy question", issue: "Return window", self_service_solved: true, escalated: false, unresolved: false, bot_turns: 2, fallback_turns: 0, feedback: "helpful", latency_ms: 380 },
  { id: "c03", ist_date: "2026-06-01", origin: "seed", effective_mode: "lite", intent: "Mixed", issue: "Missing parcel", self_service_solved: false, escalated: true, unresolved: false, bot_turns: 3, fallback_turns: 0, feedback: "helpful", latency_ms: 510 },
  { id: "c04", ist_date: "2026-06-02", origin: "seed", effective_mode: "lite", intent: "Policy question", issue: "Refund status", self_service_solved: true, escalated: false, unresolved: false, bot_turns: 1, fallback_turns: 0, feedback: null, latency_ms: 340 },
  { id: "c05", ist_date: "2026-06-02", origin: "seed", effective_mode: "lite", intent: "Human handoff", issue: "Payment issue", self_service_solved: false, escalated: true, unresolved: false, bot_turns: 2, fallback_turns: 0, feedback: "not_helpful", latency_ms: 490 },
  { id: "c06", ist_date: "2026-06-02", origin: "seed", effective_mode: "local_ai", intent: "Mixed", issue: "Missing parcel", self_service_solved: false, escalated: true, unresolved: false, bot_turns: 3, fallback_turns: 0, feedback: "helpful", latency_ms: 1850 },
  { id: "c07", ist_date: "2026-06-03", origin: "seed", effective_mode: "lite", intent: "Order lookup", issue: "Delivery delay", self_service_solved: true, escalated: false, unresolved: false, bot_turns: 2, fallback_turns: 0, feedback: "helpful", latency_ms: 410 },
  { id: "c08", ist_date: "2026-06-03", origin: "seed", effective_mode: "local_ai", intent: "Policy question", issue: "Return window", self_service_solved: true, escalated: false, unresolved: false, bot_turns: 2, fallback_turns: 0, feedback: "helpful", latency_ms: 1620 },
  { id: "c09", ist_date: "2026-06-03", origin: "seed", effective_mode: "lite", intent: "Other", issue: "Order cancellation", self_service_solved: false, escalated: false, unresolved: true, bot_turns: 2, fallback_turns: 1, feedback: "not_helpful", latency_ms: 680 },
  { id: "c10", ist_date: "2026-06-04", origin: "seed", effective_mode: "lite", intent: "Order lookup", issue: "Delivery delay", self_service_solved: true, escalated: false, unresolved: false, bot_turns: 1, fallback_turns: 0, feedback: "helpful", latency_ms: 350 },
  { id: "c11", ist_date: "2026-06-04", origin: "seed", effective_mode: "local_ai", intent: "Policy question", issue: "Refund status", self_service_solved: true, escalated: false, unresolved: false, bot_turns: 2, fallback_turns: 1, feedback: null, latency_ms: 2450 },
  { id: "c12", ist_date: "2026-06-04", origin: "seed", effective_mode: "lite", intent: "Mixed", issue: "Missing parcel", self_service_solved: false, escalated: true, unresolved: false, bot_turns: 4, fallback_turns: 0, feedback: "helpful", latency_ms: 560 },
  { id: "c13", ist_date: "2026-06-05", origin: "seed", effective_mode: "lite", intent: "Policy question", issue: "Return window", self_service_solved: true, escalated: false, unresolved: false, bot_turns: 2, fallback_turns: 0, feedback: "helpful", latency_ms: 395 },
  { id: "c14", ist_date: "2026-06-05", origin: "seed", effective_mode: "local_ai", intent: "Mixed", issue: "Order cancellation", self_service_solved: true, escalated: false, unresolved: false, bot_turns: 3, fallback_turns: 0, feedback: "helpful", latency_ms: 1940 },
  { id: "c15", ist_date: "2026-06-05", origin: "seed", effective_mode: "lite", intent: "Human handoff", issue: "Missing parcel", self_service_solved: false, escalated: true, unresolved: false, bot_turns: 2, fallback_turns: 0, feedback: null, latency_ms: 460 },
  { id: "c16", ist_date: "2026-06-06", origin: "seed", effective_mode: "lite", intent: "Order lookup", issue: "Delivery delay", self_service_solved: true, escalated: false, unresolved: false, bot_turns: 2, fallback_turns: 0, feedback: "helpful", latency_ms: 405 },
  { id: "c17", ist_date: "2026-06-06", origin: "seed", effective_mode: "local_ai", intent: "Policy question", issue: "Refund status", self_service_solved: true, escalated: false, unresolved: false, bot_turns: 2, fallback_turns: 0, feedback: "helpful", latency_ms: 1710 },
  { id: "c18", ist_date: "2026-06-06", origin: "seed", effective_mode: "lite", intent: "Other", issue: "Payment issue", self_service_solved: false, escalated: false, unresolved: true, bot_turns: 2, fallback_turns: 1, feedback: "not_helpful", latency_ms: 720 },
  { id: "c19", ist_date: "2026-06-07", origin: "seed", effective_mode: "lite", intent: "Mixed", issue: "Missing parcel", self_service_solved: false, escalated: true, unresolved: false, bot_turns: 3, fallback_turns: 0, feedback: "helpful", latency_ms: 530 },
  { id: "c20", ist_date: "2026-06-07", origin: "seed", effective_mode: "local_ai", intent: "Order lookup", issue: "Delivery delay", self_service_solved: true, escalated: false, unresolved: false, bot_turns: 2, fallback_turns: 0, feedback: "helpful", latency_ms: 1580 },
  { id: "c21", ist_date: "2026-06-07", origin: "seed", effective_mode: "lite", intent: "Policy question", issue: "Return window", self_service_solved: true, escalated: false, unresolved: false, bot_turns: 2, fallback_turns: 0, feedback: null, latency_ms: 390 },
  { id: "c22", ist_date: "2026-06-08", origin: "seed", effective_mode: "lite", intent: "Policy question", issue: "Refund status", self_service_solved: true, escalated: false, unresolved: false, bot_turns: 2, fallback_turns: 0, feedback: "helpful", latency_ms: 415 },
  { id: "c23", ist_date: "2026-06-08", origin: "seed", effective_mode: "local_ai", intent: "Mixed", issue: "Missing parcel", self_service_solved: false, escalated: true, unresolved: false, bot_turns: 4, fallback_turns: 1, feedback: "not_helpful", latency_ms: 3120 },
  { id: "c24", ist_date: "2026-06-08", origin: "live", effective_mode: "lite", intent: "Policy question", issue: "Return window", self_service_solved: true, escalated: false, unresolved: false, bot_turns: 2, fallback_turns: 0, feedback: "helpful", latency_ms: 365 },
  { id: "c25", ist_date: "2026-06-09", origin: "seed", effective_mode: "lite", intent: "Order lookup", issue: "Delivery delay", self_service_solved: true, escalated: false, unresolved: false, bot_turns: 1, fallback_turns: 0, feedback: "helpful", latency_ms: 355 },
  { id: "c26", ist_date: "2026-06-09", origin: "seed", effective_mode: "local_ai", intent: "Policy question", issue: "Order cancellation", self_service_solved: true, escalated: false, unresolved: false, bot_turns: 2, fallback_turns: 0, feedback: "helpful", latency_ms: 1890 },
  { id: "c27", ist_date: "2026-06-09", origin: "live", effective_mode: "lite", intent: "Mixed", issue: "Missing parcel", self_service_solved: false, escalated: true, unresolved: false, bot_turns: 3, fallback_turns: 0, feedback: "helpful", latency_ms: 475 },
  { id: "c28", ist_date: "2026-06-09", origin: "live", effective_mode: "lite", intent: "Order lookup", issue: "Missing parcel", self_service_solved: false, escalated: false, unresolved: true, bot_turns: 2, fallback_turns: 0, feedback: null, latency_ms: 430 },
  { id: "c29", ist_date: "2026-06-10", origin: "seed", effective_mode: "lite", intent: "Human handoff", issue: "Payment issue", self_service_solved: false, escalated: true, unresolved: false, bot_turns: 2, fallback_turns: 0, feedback: "helpful", latency_ms: 485 },
  { id: "c30", ist_date: "2026-06-10", origin: "seed", effective_mode: "local_ai", intent: "Mixed", issue: "Refund status", self_service_solved: true, escalated: false, unresolved: false, bot_turns: 3, fallback_turns: 0, feedback: "helpful", latency_ms: 2180 },
  { id: "c31", ist_date: "2026-06-10", origin: "live", effective_mode: "lite", intent: "Mixed", issue: "Missing parcel", self_service_solved: false, escalated: true, unresolved: false, bot_turns: 3, fallback_turns: 0, feedback: "helpful", latency_ms: 440 },
  { id: "c32", ist_date: "2026-06-10", origin: "live", effective_mode: "local_ai", intent: "Policy question", issue: "Return window", self_service_solved: true, escalated: false, unresolved: false, bot_turns: 2, fallback_turns: 0, feedback: null, latency_ms: 1760 },
  { id: "c33", ist_date: "2026-06-10", origin: "live", effective_mode: "lite", intent: "Order lookup", issue: "Delivery delay", self_service_solved: true, escalated: false, unresolved: false, bot_turns: 1, fallback_turns: 0, feedback: "helpful", latency_ms: 370 },
  { id: "c34", ist_date: "2026-06-10", origin: "live", effective_mode: "local_ai", intent: "Other", issue: "Order cancellation", self_service_solved: false, escalated: false, unresolved: true, bot_turns: 2, fallback_turns: 1, feedback: "not_helpful", latency_ms: 2890 },
  { id: "c35", ist_date: "2026-06-10", origin: "seed", effective_mode: "lite", intent: "Policy question", issue: "Refund status", self_service_solved: true, escalated: false, unresolved: false, bot_turns: 2, fallback_turns: 0, feedback: "helpful", latency_ms: 400 },
  { id: "c36", ist_date: "2026-06-10", origin: "live", effective_mode: "lite", intent: "Mixed", issue: "Missing parcel", self_service_solved: false, escalated: true, unresolved: false, bot_turns: 3, fallback_turns: 0, feedback: "helpful", latency_ms: 495 },
];
