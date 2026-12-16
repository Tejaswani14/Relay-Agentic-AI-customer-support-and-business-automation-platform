import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "../../App";
import { ToastProvider, TooltipProvider } from "../../components/ui";
import { HttpAdminService } from "../../services/httpAdminService";
import { RelayHttpClient } from "../../services/httpClient";
import { HttpShopperService } from "../../services/httpShopperService";
import { SupportAppProvider } from "../../services/ServiceContext";

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "X-Request-ID": `req-${status}` },
  });
}

describe("Milestone 10 Live Knowledge Base UI", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("loads SQLite documents, uploads FormData multipart files, publishes, and searches active FTS5 passages", async () => {
    const csrf = "csrf-admin-live";
    let uploadedPublished = false;
    let capturedUploadTitle = "";

    const docs: Array<Record<string, unknown>> = [
      {
        document_id: "doc-delivery-help",
        title: "Delivery Help",
        category: "Delivery",
        audience: "customers",
        active_version: 1,
        latest_version: 1,
        data_origin: "seed",
        created_at: "2025-01-01T00:00:00Z",
        updated_at: "2025-01-01T00:00:00Z",
        versions: [
          {
            version_id: "doc-delivery-help-v1",
            version_number: 1,
            source_filename: "10_delivery_help.md",
            content_type: "text/markdown",
            file_size_bytes: 540,
            checksum_sha256: "seedsha1",
            status: "ACTIVE",
            error_reason: null,
            chunk_count: 3,
            section_headings: ["1. Standard Delivery Timelines"],
            preview_text: "## 1. Standard Delivery Timelines\nOrders dispatch within 1 business day.",
            published_at: "2025-01-01T00:00:00Z",
            retired_at: null,
            created_at: "2025-01-01T00:00:00Z",
            updated_at: "2025-01-01T00:00:00Z",
          },
        ],
      },
    ];

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = (init?.method ?? "GET").toUpperCase();
      const headers = (init?.headers ?? {}) as Record<string, string>;

      if (url === "/api/v1/session" && method === "GET") {
        return json(200, {
          actor_id: "A001",
          display_name: "Meera Kapoor",
          email: "admin@example.com",
          role: "admin",
          queues: [],
          runtime_mode: "lite",
          csrf_token: csrf,
        });
      }

      if (url.startsWith("/api/v1/documents/search") && method === "GET") {
        return json(200, {
          query: "return window",
          category: null,
          retrieval_engine: "sqlite_fts5_bm25",
          total: uploadedPublished ? 1 : 0,
          results: uploadedPublished
            ? [
                {
                  chunk_id: "doc-returns-v1-c1",
                  document_id: "doc-returns",
                  version_id: "doc-returns-v1",
                  version_number: 1,
                  document_title: "Returns Policy",
                  category: "Returns & Refunds",
                  section_number: "1",
                  section_title: "Return Window",
                  page_number: null,
                  chunk_index: 0,
                  excerpt: "Customers may request returns within 7 calendar days.",
                  bm25_score: -1.85,
                },
              ]
            : [],
        });
      }

      if (url.startsWith("/api/v1/documents?") && method === "GET") {
        return json(200, {
          items: docs,
          counts: {
            total_documents: docs.length,
            published_documents: docs.filter((d) => d.active_version !== null).length,
            ready_documents: docs.some((d) => d.document_id === "doc-returns" && !uploadedPublished)
              ? 1
              : 0,
            failed_documents: 0,
            retired_documents: 0,
          },
          total_filtered: docs.length,
          page: 1,
          page_size: 100,
        });
      }

      if (url === "/api/v1/documents/doc-delivery-help/versions/1" && method === "GET") {
        return json(200, {
          document_id: "doc-delivery-help",
          document_title: "Delivery Help",
          category: "Delivery",
          version: (docs[0].versions as Array<Record<string, unknown>>)[0],
          chunks: [
            {
              chunk_id: "dh-1",
              chunk_index: 0,
              section_number: "1",
              section_title: "Standard Delivery Timelines",
              page_number: null,
              token_count: 14,
              text: "Orders dispatch within 1 business day.",
            },
          ],
        });
      }

      if (url === "/api/v1/documents/doc-returns/versions/1" && method === "GET") {
        return json(200, {
          document_id: "doc-returns",
          document_title: "Returns Policy",
          category: "Returns & Refunds",
          version: (docs[1].versions as Array<Record<string, unknown>>)[0],
          chunks: [
            {
              chunk_id: "doc-returns-v1-c1",
              chunk_index: 0,
              section_number: "1",
              section_title: "Return Window",
              page_number: null,
              token_count: 12,
              text: "Customers may request returns within 7 calendar days.",
            },
          ],
        });
      }

      if (url === "/api/v1/documents" && method === "POST") {
        expect(headers["X-CSRF-Token"]).toBe(csrf);
        expect(headers["Content-Type"]).toBeUndefined();
        expect(init?.body).toBeInstanceOf(FormData);
        const bodyForm = init?.body as FormData;
        capturedUploadTitle = String(bodyForm.get("title"));

        const created = {
          document_id: "doc-returns",
          title: capturedUploadTitle,
          category: String(bodyForm.get("category")),
          audience: "customers",
          active_version: null,
          latest_version: 1,
          data_origin: "live",
          created_at: "2026-06-10T12:05:00Z",
          updated_at: "2026-06-10T12:05:00Z",
          versions: [
            {
              version_id: "doc-returns-v1",
              version_number: 1,
              source_filename: "returns_v1.md",
              content_type: "text/markdown",
              file_size_bytes: 92,
              checksum_sha256: "livechecksum",
              status: "READY",
              error_reason: null,
              chunk_count: 1,
              section_headings: ["1. Return Window"],
              preview_text: "## 1. Return Window\nCustomers may request returns within 7 calendar days.",
              published_at: null,
              retired_at: null,
              created_at: "2026-06-10T12:05:00Z",
              updated_at: "2026-06-10T12:05:00Z",
            },
          ],
        };
        docs.unshift(created);
        return json(201, { document: created, created_version_number: 1 });
      }

      if (url === "/api/v1/documents/doc-returns/versions/1/publish" && method === "POST") {
        expect(headers["X-CSRF-Token"]).toBe(csrf);
        uploadedPublished = true;
        docs[0].active_version = 1;
        ((docs[0].versions as Array<Record<string, unknown>>)[0]).status = "ACTIVE";
        ((docs[0].versions as Array<Record<string, unknown>>)[0]).published_at =
          "2026-06-10T12:06:00Z";
        return json(200, docs[0]);
      }

      return json(404, { code: "NOT_FOUND", message: "Not mocked", retryable: false });
    });

    vi.stubGlobal("fetch", fetchMock);
    Element.prototype.scrollIntoView = () => {};

    const client = new RelayHttpClient();
    const shopperSvc = new HttpShopperService(client);
    const adminSvc = new HttpAdminService(client);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const user = userEvent.setup();

    render(
      <QueryClientProvider client={qc}>
        <TooltipProvider>
          <ToastProvider>
            <SupportAppProvider
              overrideService={shopperSvc}
              overrideAdminService={adminSvc}
            >
              <MemoryRouter initialEntries={["/knowledge"]}>
                <AppRoutes />
              </MemoryRouter>
            </SupportAppProvider>
          </ToastProvider>
        </TooltipProvider>
      </QueryClientProvider>
    );

    // Wait for seeded SQLite document + live chunk list
    await screen.findByText(/SQLite \+ FTS5/i, undefined, { timeout: 5000 });
    expect((await screen.findAllByText("Delivery Help", undefined, { timeout: 5000 })).length).toBeGreaterThan(0);
    await screen.findByText(/#1 · 1\. Standard Delivery Timelines/i);
    expect(screen.queryByText(/Simulated chunk count/i)).not.toBeInTheDocument();

    // Open Upload modal and upload a real Markdown File via FormData
    await user.click(screen.getByRole("button", { name: "Upload Document" }));
    const fileInput = await screen.findByLabelText("Choose policy file");
    const sampleFile = new File(
      ["# Returns Policy\n\n## 1. Return Window\nCustomers may request returns within 7 calendar days."],
      "returns_v1.md",
      { type: "text/markdown" }
    );
    await user.upload(fileInput, sampleFile);

    const titleInput = screen.getByLabelText(/Document title/i);
    await user.clear(titleInput);
    await user.type(titleInput, "Returns Policy");
    await user.click(screen.getByRole("button", { name: "Stage for preview" }));

    await screen.findByText(/Returns Policy v1 staged and ready/i, undefined, { timeout: 5000 });
    expect(capturedUploadTitle).toBe("Returns Policy");

    // Publish v1 via confirmation dialog inside preview drawer
    await user.click(screen.getByRole("button", { name: "Publish v1" }));
    await user.click(await screen.findByRole("button", { name: "Publish version" }));
    await waitFor(() => expect(uploadedPublished).toBe(true));
    await screen.findByText(/Returns Policy v1 published/i);

    // Close preview drawer (open automatically at <1280px test viewport width) before main page search
    const closePreviewBtn = screen.queryByRole("button", { name: "Close document preview" });
    if (closePreviewBtn) {
      await user.click(closePreviewBtn);
    }
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    // Test Active Policy Retrieval search against FTS5 endpoint
    await user.type(screen.getByLabelText("Test search query"), "return window");
    await user.click(screen.getByRole("button", { name: "Search policies" }));
    await screen.findByText(/1 matching passage/i);
    expect(screen.getByText(/Section 1: Return Window/i)).toBeInTheDocument();
  }, 20000);

  it("uploads a new version of an existing document without increasing logical document count and warns on similar new-document titles", async () => {
    const csrf = "csrf-admin-ver";
    let capturedExistingId: string | null = null;
    const docs: Array<Record<string, unknown>> = [
      {
        document_id: "doc-delivery-help",
        title: "Delivery Help",
        category: "Delivery",
        audience: "customers",
        active_version: 1,
        latest_version: 1,
        data_origin: "seed",
        created_at: "2025-01-01T00:00:00Z",
        updated_at: "2025-01-01T00:00:00Z",
        versions: [
          {
            version_id: "doc-delivery-help-v1",
            version_number: 1,
            source_filename: "10_delivery_help.md",
            content_type: "text/markdown",
            file_size_bytes: 540,
            checksum_sha256: "seedsha1",
            status: "ACTIVE",
            error_reason: null,
            chunk_count: 3,
            section_headings: ["1. Find an order"],
            preview_text: "## 1. Find an order\nSign in and check status.",
            published_at: "2025-01-01T00:00:00Z",
            retired_at: null,
            created_at: "2025-01-01T00:00:00Z",
            updated_at: "2025-01-01T00:00:00Z",
          },
        ],
      },
    ];

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = (init?.method ?? "GET").toUpperCase();
      if (url === "/api/v1/session" && method === "GET") {
        return json(200, {
          actor_id: "A001",
          display_name: "Meera Kapoor",
          email: "admin@example.com",
          role: "admin",
          queues: [],
          runtime_mode: "lite",
          csrf_token: csrf,
        });
      }
      if (url.startsWith("/api/v1/documents?") && method === "GET") {
        return json(200, {
          items: docs,
          counts: {
            total_documents: docs.length,
            published_documents: 1,
            ready_documents: 0,
            failed_documents: 0,
            retired_documents: 0,
          },
          total_filtered: docs.length,
          page: 1,
          page_size: 100,
        });
      }
      if (url.startsWith("/api/v1/documents/doc-delivery-help/versions/") && method === "GET") {
        const verNum = Number(url.split("/").pop());
        const verObj = (docs[0].versions as Array<Record<string, unknown>>).find(
          (v) => v.version_number === verNum
        );
        return json(200, {
          document_id: "doc-delivery-help",
          document_title: "Delivery Help",
          category: "Delivery",
          version: verObj,
          chunks: [
            {
              chunk_id: `dh-v${verNum}-c1`,
              chunk_index: 0,
              section_number: "1",
              section_title: "Find an order",
              page_number: null,
              token_count: 10,
              text: "Sign in and check status.",
            },
          ],
        });
      }
      if (url === "/api/v1/documents" && method === "POST") {
        const bodyForm = init?.body as FormData;
        capturedExistingId = bodyForm.get("existing_document_id") as string | null;
        expect(capturedExistingId).toBe("doc-delivery-help");
        const v2 = {
          version_id: "doc-delivery-help-v2",
          version_number: 2,
          source_filename: "delivery_v2.md",
          content_type: "text/markdown",
          file_size_bytes: 95,
          checksum_sha256: "v2sha",
          status: "READY",
          error_reason: null,
          chunk_count: 1,
          section_headings: ["1. Find an order"],
          preview_text: "## 1. Find an order\nUpdated v2 guidance.",
          published_at: null,
          retired_at: null,
          created_at: "2026-06-10T12:10:00Z",
          updated_at: "2026-06-10T12:10:00Z",
        };
        docs[0].latest_version = 2;
        (docs[0].versions as Array<Record<string, unknown>>).unshift(v2);
        return json(201, { document: docs[0], created_version_number: 2 });
      }
      return json(404, { code: "NOT_FOUND", message: "Not mocked", retryable: false });
    });

    vi.stubGlobal("fetch", fetchMock);
    Element.prototype.scrollIntoView = () => {};

    const client = new RelayHttpClient();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const user = userEvent.setup();

    render(
      <QueryClientProvider client={qc}>
        <TooltipProvider>
          <ToastProvider>
            <SupportAppProvider
              overrideService={new HttpShopperService(client)}
              overrideAdminService={new HttpAdminService(client)}
            >
              <MemoryRouter initialEntries={["/knowledge"]}>
                <AppRoutes />
              </MemoryRouter>
            </SupportAppProvider>
          </ToastProvider>
        </TooltipProvider>
      </QueryClientProvider>
    );

    expect((await screen.findAllByText("Delivery Help", undefined, { timeout: 5000 })).length).toBeGreaterThan(0);

    // 1. Trigger explicit "Upload New Version" from Document Preview panel
    await user.click(await screen.findByRole("button", { name: "Upload New Version" }));
    const summary = await screen.findByTestId("new-version-target-summary");
    expect(summary).toHaveTextContent("v1");
    expect(summary).toHaveTextContent("v2");
    expect(summary).toHaveTextContent("Delivery");

    const fileInput = screen.getByLabelText("Choose policy file");
    await user.upload(
      fileInput,
      new File(["# Delivery Help\n## 1. Find an order\nUpdated v2 guidance."], "delivery_v2.md", {
        type: "text/markdown",
      })
    );
    await user.click(screen.getByRole("button", { name: "Stage for preview" }));

    await screen.findByText(/Delivery Help v2 staged and ready/i, undefined, { timeout: 5000 });
    expect(capturedExistingId).toBe("doc-delivery-help");
    // Logical document count remains 1, active version remains v1, latest version becomes v2
    expect(docs).toHaveLength(1);
    await screen.findByText(/v1 active · v2/i);

    // Close preview drawer if opened at narrow width, then verify similarity warning on "Create New Document"
    const closePreviewBtn = screen.queryByRole("button", { name: "Close document preview" });
    if (closePreviewBtn) {
      await user.click(closePreviewBtn);
    }
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    await user.click(screen.getByRole("button", { name: "Upload Document" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog.className).toContain("max-h-[calc(100dvh-2rem)]");
    const newTitleInput = screen.getByLabelText(/Document title/i);
    await user.type(newTitleInput, "Delivery Help v3");
    await screen.findByText(/A document with a similar title already exists/i);
    await user.click(screen.getByRole("button", { name: /Switch to Upload New Version for Delivery Help/i }));
    await screen.findByTestId("new-version-target-summary");
  }, 20000);
});
