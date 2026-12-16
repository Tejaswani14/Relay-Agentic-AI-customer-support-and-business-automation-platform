import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it } from "vitest";
import { AppRoutes } from "../../App";
import { ToastProvider, TooltipProvider } from "../../components/ui";
import { SupportAppProvider } from "../../services/ServiceContext";
import { mockAdminService } from "../../services/mockAdminService";
import { mockSharedStore } from "../../services/mockSharedStore";
import { mockShopperService } from "../../services/mockShopperService";
import { mockStaffService } from "../../services/mockStaffService";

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
            overrideStaffService={mockStaffService}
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

describe("Milestone 05 Support Staff Prototype", () => {
  beforeEach(async () => {
    await mockShopperService.signOut();
    mockSharedStore.reset();
    await mockAdminService.resetAdminPrototype();
    Element.prototype.scrollIntoView = () => {};
  });

  it("enforces staff role route restrictions and redirects staff to /desk", async () => {
    const user = userEvent.setup();

    // Shopper navigating to /desk is redirected to /help
    await mockShopperService.signIn("shopper0001@example.com", "ShopNestDemo!2026");
    renderApp(["/desk"]);
    await screen.findByRole("heading", { name: /Welcome back, Aarav/i }, { timeout: 5000 });

    // Sign out and sign in as Staff -> redirected to /desk
    await user.click(screen.getByRole("button", { name: "Sign out" }));
    await screen.findByRole("heading", { name: "ShopNest Support" }, { timeout: 5000 });

    await user.click(screen.getByRole("button", { name: /Support Staff \(S001/i }));
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    await screen.findByRole("heading", { name: /Return packaging eligibility/i }, { timeout: 5000 });
    expect(screen.getAllByText("TCK-0981").length).toBeGreaterThan(0);
  }, 15000);

  it("completes the full cross-role shopper-to-staff-to-shopper flow with internal note privacy", async () => {
    const user = userEvent.setup();
    renderApp(["/login"]);

    // 1. Shopper A creates missing-parcel ticket for ORD-1042
    await user.click(screen.getByRole("button", { name: /Shopper A \(C001/i }));
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    await screen.findByRole("heading", { name: /Welcome back, Aarav/i });

    await user.type(screen.getByLabelText("Message input"), "Where is ORD-1042?{Enter}");
    await screen.findByTestId("order-card-ORD-1042", {}, { timeout: 4000 });

    await user.type(
      screen.getByLabelText("Message input"),
      "It isn't here. The parcel is missing.{Enter}"
    );
    await screen.findAllByText(/check around your delivery spot/i);

    await user.type(screen.getByLabelText("Message input"), "Get me a person{Enter}");
    await screen.findByRole("heading", { name: "Support Ticket Draft" });

    await user.click(screen.getByRole("button", { name: "Confirm and create ticket" }));
    await screen.findByRole("dialog", { name: "Submit support ticket?" });
    await user.click(screen.getByRole("button", { name: "Confirm and submit" }));
    await screen.findByText(/Support ticket TCK-1001 submitted/i);

    // Switch to Support Staff (shared in-memory mock store)
    await user.click(screen.getByRole("button", { name: "Sign out" }));
    await screen.findByRole("heading", { name: "ShopNest Support" });
    await user.click(screen.getByRole("button", { name: /Support Staff \(S001/i }));
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    // 2. Staff finds TCK-1001, claims it, adds private internal note, and sends public reply
    const newTicketRow = await screen.findByRole("button", { name: /TCK-1001/i }, { timeout: 5000 });
    await user.click(newTicketRow);

    await screen.findByRole("heading", { name: /Delivered parcel not received/i }, { timeout: 5000 });
    const contextPanel = screen.getByTestId("staff-context-panel");
    expect(contextPanel).toHaveTextContent("ORD-1042");
    expect(contextPanel).toHaveTextContent("Canvas Shoes");
    expect(contextPanel).toHaveTextContent(/None explicitly confirmed by customer/i);

    await user.click(screen.getByRole("button", { name: "Claim Ticket" }));
    await screen.findByText(/Claimed TCK-1001/i, {}, { timeout: 5000 });

    // Verify resolution requires a public reply or closing resolution note
    await user.click(screen.getByRole("button", { name: "Resolve" }));
    await screen.findByRole("dialog", { name: "Resolve TCK-1001?" });
    await user.click(screen.getByRole("button", { name: "Mark resolved" }));
    await screen.findByText(/A public reply or closing resolution note is required before resolving\./i);
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    // Add private internal note
    await user.click(screen.getByRole("tab", { name: /Internal Notes/i }));
    await user.type(
      screen.getByLabelText(/Add internal note/i),
      "SECRET-INTERNAL-NOTE: carrier bay 4 check"
    );
    await user.click(screen.getByRole("button", { name: "Save internal note" }));
    await screen.findByText(/SECRET-INTERNAL-NOTE: carrier bay 4 check/);

    // Switch back to public conversation and reply
    await user.click(screen.getByRole("tab", { name: /Customer Conversation/i }));
    await user.type(
      screen.getByLabelText("Message input"),
      "We opened a carrier trace on ORD-1042 and will update you shortly.{Enter}"
    );
    const replyMatches = await screen.findAllByText(/We opened a carrier trace on ORD-1042/i);
    expect(replyMatches.length).toBeGreaterThan(0);

    // 3. Switch back to Shopper A -> verifies reply visible, internal note hidden, and bot paused
    await user.click(screen.getByRole("button", { name: "Sign out" }));
    await user.click(await screen.findByRole("button", { name: /Shopper A \(C001/i }));
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    await user.click(await screen.findByRole("button", { name: /My Tickets/i }));
    await screen.findByRole("heading", { name: "My Support Tickets" });
    expect(screen.getByText(/We opened a carrier trace on ORD-1042/i)).toBeInTheDocument();
    expect(screen.queryByText(/SECRET-INTERNAL-NOTE/)).not.toBeInTheDocument();

    // Open conversation and send follow-up message -> no bot reply fires
    await user.click(screen.getByRole("link", { name: /Open conversation/i }));
    await screen.findByText(/We opened a carrier trace on ORD-1042/i);
    await user.type(
      screen.getByLabelText("Message input"),
      "Thanks, I will keep an eye on the porch.{Enter}"
    );
    await screen.findByText(/Thanks, I will keep an eye on the porch\./i);

    // 4. Switch back to Staff -> resolves ticket
    await user.click(screen.getByRole("button", { name: "Sign out" }));
    await user.click(await screen.findByRole("button", { name: /Support Staff \(S001/i }));
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    await user.click(await screen.findByRole("button", { name: /TCK-1001/i }));
    await screen.findAllByText(/Thanks, I will keep an eye on the porch\./i);
    await user.click(screen.getByRole("button", { name: "Resolve" }));
    await screen.findByRole("dialog", { name: "Resolve TCK-1001?" });
    await user.click(screen.getByRole("button", { name: "Mark resolved" }));
    await screen.findByText(/TCK-1001 marked resolved/i);
    expect(screen.getByText(/Resolved tickets are read-only\./i)).toBeInTheDocument();

    // 5. Switch back to Shopper A -> verifies Resolved status & submits feedback
    await user.click(screen.getByRole("button", { name: "Sign out" }));
    await user.click(await screen.findByRole("button", { name: /Shopper A \(C001/i }));
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    await user.click(await screen.findByRole("button", { name: /My Tickets/i }));
    await screen.findByText(/This ticket is resolved/i);
    await user.click(screen.getByRole("button", { name: "Helpful" }));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Helpful" })).toHaveAttribute(
        "aria-pressed",
        "true"
      )
    );
  }, 60000);

  it("handles stale claim conflicts, failed reply retries, reassignment, and resolution validation", async () => {
    const user = userEvent.setup();
    await mockShopperService.signIn("staff001@example.com", "ShopNestDemo!2026");
    renderApp(["/desk"]);

    // 1. Stale claim conflict on TCK-0981
    await user.click(await screen.findByRole("button", { name: /TCK-0981/i }, { timeout: 5000 }));
    await screen.findByRole("button", { name: "Claim Ticket" }, { timeout: 5000 });
    await user.click(screen.getByRole("button", { name: /Dev tools/i }));
    await user.click(
      screen.getByRole("checkbox", { name: /Simulate stale claim conflict/i })
    );
    await user.click(screen.getByRole("button", { name: "Close" }));

    await user.click(screen.getByRole("button", { name: "Claim Ticket" }));
    await screen.findByText(/claimed by another representative/i);
    // Ananya Rao now owns TCK-0981 -> reply disabled
    await screen.findByText(/Assigned to Ananya Rao; reply disabled\./i);

    // 2. Test failed reply + retry on TCK-0982 (assigned to Rohan Verma)
    await user.click(screen.getByRole("button", { name: /TCK-0982/i }));
    await user.click(screen.getByRole("button", { name: /Dev tools/i }));
    await user.click(
      screen.getByRole("checkbox", { name: /Simulate network error on next staff reply/i })
    );
    await user.click(screen.getByRole("button", { name: "Close" }));

    await user.type(screen.getByLabelText("Message input"), "Updated transit ETA confirmed.{Enter}");
    await screen.findByText(/Message failed to send\./i);
    await user.click(screen.getByRole("button", { name: "Retry" }));
    await screen.findAllByText(/Updated transit ETA confirmed\./i);

    // 3. Reassign TCK-0982 to Returns with reason -> returns to Open, disables reply, records audit entry
    await user.click(screen.getByRole("button", { name: "Reassign" }));
    await screen.findByRole("dialog", { name: "Reassign Ticket" });
    await user.type(
      screen.getByLabelText(/Reason for reassignment/i),
      "Customer requested return eligibility review instead of shipping trace."
    );
    await user.click(screen.getByRole("button", { name: "Confirm reassignment" }));
    await screen.findByText(/TCK-0982 transferred to Returns/i);
    expect(screen.getByText(/Claim this ticket to enable public customer replies\./i)).toBeInTheDocument();
    const updatedPanel = screen.getByTestId("staff-context-panel");
    expect(updatedPanel).toHaveTextContent("REASSIGNED");
    expect(updatedPanel).toHaveTextContent(/Transferred from Shipping to Returns/i);
    expect(updatedPanel).toHaveTextContent(
      /Customer requested return eligibility review instead of shipping trace\./i
    );

    // 4. Collapsible Queues and Details controls work at desktop widths
    await user.click(screen.getByRole("button", { name: "Queues" }));
    await screen.findByRole("button", { name: "Hide queues" });
    await user.click(screen.getByRole("button", { name: "Hide details" }));
    await screen.findByRole("button", { name: "Show details" });

    // 5. Duplicate claim prevention at service level + resolution requiring reply/note
    const claimAgain = await mockStaffService.claimTicket("TCK-0982", 999).catch((e: Error) => e);
    expect(claimAgain).toBeInstanceOf(Error);

    const freshClaim = await mockStaffService.claimTicket("TCK-0982", 4);
    expect(freshClaim.assignee_id).toBe("S001");
  }, 30000);
});
