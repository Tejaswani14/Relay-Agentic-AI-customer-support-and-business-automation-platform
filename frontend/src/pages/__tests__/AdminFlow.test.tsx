import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it } from "vitest";
import { AppRoutes } from "../../App";
import { ToastProvider, TooltipProvider } from "../../components/ui";
import { SupportAppProvider } from "../../services/ServiceContext";
import { mockAdminService } from "../../services/mockAdminService";
import { mockShopperService } from "../../services/mockShopperService";

function renderApp(initialEntries: string[] = ["/login"]) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <ToastProvider>
          <SupportAppProvider
            overrideService={mockShopperService}
            overrideAdminService={mockAdminService}
          >
            <MemoryRouter initialEntries={initialEntries}>
              <AppRoutes />
            </MemoryRouter>
          </SupportAppProvider>
        </ToastProvider>
      </TooltipProvider>
    </QueryClientProvider>
  );
}

describe("Milestone 04 Admin Prototype", () => {
  beforeEach(async () => {
    await mockShopperService.signOut();
    await mockShopperService.resetPrototype();
    await mockAdminService.resetAdminPrototype();
    Element.prototype.scrollIntoView = () => {};
  });

  it("blocks shopper accounts from admin routes and redirects admin to /knowledge", async () => {
    const user = userEvent.setup();

    // Sign in as shopper and attempt /knowledge -> redirected to /help
    await mockShopperService.signIn("shopper0001@example.com", "ShopNestDemo!2026");
    renderApp(["/knowledge"]);
    await screen.findByRole("heading", { name: /Welcome back, Aarav/i }, { timeout: 5000 });

    // Sign out and sign in as admin -> redirected to /knowledge
    await user.click(screen.getByRole("button", { name: "Sign out" }));
    await screen.findByRole("heading", { name: "ShopNest Support" }, { timeout: 5000 });

    await user.click(screen.getByRole("button", { name: /Knowledge Admin/i }));
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    await screen.findByRole("heading", { name: "Knowledge Base Management" }, { timeout: 5000 });
    await screen.findByText("Order Cancellation", {}, { timeout: 5000 });
  }, 15000);

  it("validates uploads, handles failed scans while preserving active versions, publishes, and retires", async () => {
    const user = userEvent.setup();
    await mockShopperService.signIn("admin@example.com", "ShopNestDemo!2026");
    renderApp(["/knowledge"]);

    await screen.findByRole("heading", { name: "Knowledge Base Management" }, { timeout: 5000 });

    // 1. Verify invalid file extension & >5MB rejection in upload modal
    await user.click(screen.getByRole("button", { name: "Upload Document" }));
    const fileInput = screen.getByLabelText("Choose policy file") as HTMLInputElement;

    const badExt = new File(["hello"], "notes.txt", { type: "text/plain" });
    fireEvent.change(fileInput, { target: { files: [badExt] } });
    await screen.findByText(/Unsupported file format/i);

    const hugeFile = new File(["x"], "big.md", { type: "text/markdown" });
    Object.defineProperty(hugeFile, "size", { value: 6 * 1024 * 1024 });
    fireEvent.change(fileInput, { target: { files: [hugeFile] } });
    await screen.findByText(/exceeds the 5 MB limit/i);

    // 2. Upload valid Markdown update for Delivery Help (v2)
    const mdText =
      "# Delivery Help\n## 1. Find an order\nSign in and check your status.\n\n## 3. Marked delivered but not received\nCheck around the doorway and ask household members before opening a Shipping ticket.";
    const validMd = new File([mdText], "10_delivery_help_v2.md", { type: "text/markdown" });
    Object.defineProperty(validMd, "text", { value: async () => mdText });
    fireEvent.change(fileInput, { target: { files: [validMd] } });
    await screen.findByText("10_delivery_help_v2.md");

    const titleInput = screen.getByLabelText(/Document title/i);
    await user.clear(titleInput);
    await user.type(titleInput, "Delivery Help");

    await user.click(screen.getByRole("button", { name: "Stage for preview" }));
    await screen.findByText(/Delivery Help v2 staged and ready/i, {}, { timeout: 4000 });

    // 3. Publish v2 with confirmation -> replaces v1 as active
    await user.click(screen.getByRole("button", { name: "Publish v2" }));
    await screen.findByRole("dialog", { name: /Publish Delivery Help \(Version 2\)/i });
    await user.click(screen.getByRole("button", { name: "Publish version" }));
    await screen.findByText(/Delivery Help v2 published/i);

    // 4. Duplicate upload rejected
    const dupRes = await mockAdminService
      .uploadDocument({
        file_name: "10_delivery_help_v2.md",
        file_size_bytes: 200,
        content_text:
          "# Delivery Help\n## 1. Find an order\nSign in and check your status.\n\n## 3. Marked delivered but not received\nCheck around the doorway and ask household members before opening a Shipping ticket.",
        title: "Delivery Help",
        category: "Delivery",
      })
      .catch((e: Error) => e);
    expect(dupRes).toBeInstanceOf(Error);
    expect((dupRes as Error).message).toMatch(/Duplicate content/i);

    // 5. Failed scanned PDF upload preserves v2 as active
    const failedUpload = await mockAdminService.uploadDocument({
      file_name: "delivery_scan.pdf",
      file_size_bytes: 250000,
      content_text: "",
      title: "Delivery Help",
      category: "Delivery",
    });
    expect(failedUpload.version.status).toBe("FAILED");
    expect(failedUpload.document.active_version).toBe(2);

    // 6. Retire v2 (focuses Cancel first)
    await user.click(screen.getByRole("button", { name: "v2 Active" }));
    await user.click(screen.getByRole("button", { name: "Retire v2" }));
    const cancelBtn = screen.getByRole("button", { name: "Cancel" });
    expect(cancelBtn).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Retire version" }));
    await screen.findByText(/Delivery Help v2 retired/i);
  }, 15000);

  it("computes analytics dynamically from dataset and handles mode, origin, and empty range filters", async () => {
    const user = userEvent.setup();
    await mockShopperService.signIn("admin@example.com", "ShopNestDemo!2026");
    renderApp(["/reports"]);

    await screen.findByRole(
      "heading",
      { name: /Performance & Resolution Analytics/i },
      { timeout: 12000 }
    );

    // Full 36-conversation baseline (21 explicit self-service solved)
    await screen.findByText("36");
    expect(screen.getByText("21 / 36 chats")).toBeInTheDocument();

    // Switch to empty range via Dev tools menu -> zero denominators display 'No data' + EmptyState
    await user.click(screen.getByRole("button", { name: /Dev tools/i }));
    await user.click(screen.getByRole("button", { name: "Apply" }));
    await screen.findByRole("heading", { name: "No data for selected filters" });
    expect(screen.getAllByText("No data").length).toBeGreaterThanOrEqual(4);

    // Reset filters -> returns to 36
    await user.click(screen.getAllByRole("button", { name: "Reset filters" })[0]);
    await screen.findByText("36");

    // Toggle accessible data tables view
    await user.click(screen.getByRole("button", { name: "Accessible tables" }));
    await screen.findByText("Daily conversation volume and latency breakdown");

    // Verify service-level filtering for live vs seed
    const liveReport = await mockAdminService.getAnalytics({
      from: "2026-06-01",
      to: "2026-06-10",
      mode: "all",
      origin: "live",
    });
    expect(liveReport.total_conversations).toBe(8);

    const localAiReport = await mockAdminService.getAnalytics({
      from: "2026-06-01",
      to: "2026-06-10",
      mode: "local_ai",
      origin: "all",
    });
    expect(localAiReport.total_conversations).toBe(11);
    await waitFor(() => expect(localAiReport.avg_latency_ms).toBeGreaterThan(1500));
  }, 25000);
});
